import { statSync } from 'node:fs';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { openSqliteDatabaseSync } from '@happier-dev/plugin-sdk/fs';
import type {
    DatabaseFailureCauseV1,
    DatabaseOperationInputV1,
    DatabaseOperationResultV1,
} from '@happier-dev/plugin-sdk/database';
import { fitDatabaseOperationResult } from '@happier-dev/databases/result-envelope';
import { DatabaseStatementError, executeSqliteOperation, registerSqliteOperationFunctions, SqliteOperationError, type SqliteExecutionOptions, type SqliteNativeValue, type SqliteQuery } from '@happier-dev/databases/sqlite/operations';

// Every opened file starts this entry again: import only what executing SQLite needs.
export type SqliteWorkerRequest = { kind: 'execute'; input: DatabaseOperationInputV1; cancellation: SharedArrayBuffer } | { kind: 'close' };
export type SqliteWorkerResponse = { kind: 'ready' } | { kind: 'result'; result: DatabaseOperationResultV1 }
    | { kind: 'closed' } | { kind: 'open_error'; nativeErrorCode?: string };
export type SqliteWorkerData = { kind: 'happier.database-workbench.sqlite'; filePath: string; readOnly: boolean };

export function cancelled(): DatabaseOperationResultV1 { return { ok: false, status: 'cancelled', code: 'database_cancelled' }; }
export function connectionUnavailable(): DatabaseOperationResultV1 {
    return { ok: false, status: 'failed', code: 'database_connection_unavailable', reason: 'Reopen the database connection' };
}

function sqliteNativeErrorCode(error: unknown): string | undefined {
    if (!(error instanceof Error)) return undefined;
    if ('errcode' in error && typeof error.errcode === 'number') return String(error.errcode);
    if ('code' in error && typeof error.code === 'string') return error.code;
    return undefined;
}

function openNativeSqliteConnection(filePath: string, options: { readOnly: boolean }) {
    // User-selected files are not daemon storage. Do not chmod them or create a missing database.
    const openedFile = statSync(filePath, { bigint: true });
    if (!openedFile.isFile()) throw new Error('The selected SQLite database is not a file');
    const db = openSqliteDatabaseSync(filePath, { readOnly: options.readOnly });
    // Bun follows SQLite's disabled-by-default FK setting; Node enables it.
    // Workbench mutations honor the same declared constraints on both providers.
    let setup: { database: string; dbstat: boolean; utf16Encoding: SqliteExecutionOptions['utf16Encoding'] };
    try {
        db.exec('PRAGMA foreign_keys=ON');
        const facts = db.prepare("SELECT file,EXISTS(SELECT 1 FROM pragma_module_list WHERE name='dbstat'),(SELECT encoding FROM pragma_encoding) FROM pragma_database_list WHERE name='main'").values()[0];
        const filename = facts?.[0];
        if (typeof filename !== 'string' || !filename) throw new Error('SQLite did not report the selected database filename');
        const encoding = facts[2];
        const utf16Encoding = encoding === 'UTF-16le' || encoding === 'UTF-16be' ? encoding : undefined;
        setup = { database: filename, dbstat: facts[1] === 1n, utf16Encoding };
        registerSqliteOperationFunctions(db);
    }
    catch (error) { db.close(); throw error; }
    const databaseIdentity = JSON.stringify({ filePath: setup.database });
    let closed = false;
    const close = () => { if (!closed) { db.close(); closed = true; } };
    const stillNamesOpenedFile = () => {
        try {
            const current = statSync(filePath, { bigint: true });
            return current.isFile() && current.dev === openedFile.dev && current.ino === openedFile.ino;
        } catch { return false; }
    };
    return {
        execute(input: DatabaseOperationInputV1, cancellation: Int32Array): DatabaseOperationResultV1 {
            const controller = new AbortController(); const signal = controller.signal;
            // Native calls may finish before observing this one local abort fact.
            // Cleanup uses db.exec directly so cancellation cannot prevent rollback.
            const observeCancellation = () => { if (Atomics.load(cancellation, 0) !== 0) controller.abort(); };
            const checkCancellation = () => { observeCancellation(); signal.throwIfAborted(); };
            observeCancellation();
            if (signal.aborted) return cancelled();
            if (closed) return connectionUnavailable();
            // SQLite can keep answering from an unlinked file. Retire that handle before the demand reopens the path.
            if (!stillNamesOpenedFile()) {
                close();
                return connectionUnavailable();
            }
            const query: SqliteQuery = statement => {
                checkCancellation();
                const prepared = db.prepare(statement.text, statement); const columns = prepared.columns();
                checkCancellation();
                // Keep optional change metadata absent instead of replaying RETURNING writes.
                if (columns.length) {
                    const rows = prepared.values(...statement.values) as SqliteNativeValue[][];
                    checkCancellation(); return { columns, rows, changes: null };
                }
                const result = prepared.run(...statement.values);
                checkCancellation();
                if (!result || typeof result !== 'object' || !('changes' in result) || (typeof result.changes !== 'number' && typeof result.changes !== 'bigint')) throw new Error('SQLite did not return an affected-row count');
                return { columns, rows: [], changes: BigInt(result.changes) };
            };
            const write = input.operation === 'edits.apply' || (input.operation === 'statement.run' && input.mode === 'write') || (input.operation === 'statement.explain' && input.accessMode === 'write');
            let transaction = false;
            try {
                if (!options.readOnly) db.exec(`PRAGMA query_only=${write ? 'OFF' : 'ON'}`);
                db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN'); transaction = true;
                const executionOptions: SqliteExecutionOptions = {
                    utf16Encoding: setup.utf16Encoding,
                    ...(input.operation === 'stats.read' ? { stats: {
                        database: setup.database, dbstat: setup.dbstat,
                        intervalBasis: { databaseIdentity,
                            bindingKey: JSON.stringify({ target: input.target, databaseIdentity }),
                            selectionKey: JSON.stringify(input.request) },
                    } } : {}),
                };
                const raw = executeSqliteOperation(input, query, executionOptions);
                const result = input.operation === 'rows.read' ? raw : fitDatabaseOperationResult(input, raw);
                checkCancellation();
                db.exec(!result.ok || (input.operation === 'statement.explain' && input.accessMode === 'write') ? 'ROLLBACK' : 'COMMIT'); transaction = false;
                return result;
            } catch (error) {
                if (transaction) { try { db.exec('ROLLBACK'); } catch { close(); } }
                observeCancellation();
                if (signal.aborted) return cancelled();
                if (error instanceof SqliteOperationError) return error.failure;
                if (error instanceof DatabaseStatementError) return { ok: false, status: 'failed', code: error.code, reason: error.reason };
                const nativeCode = sqliteNativeErrorCode(error) ?? 'SQLITE_ERROR';
                const message = error instanceof Error ? error.message : 'SQLite operation failed';
                const constraint = input.operation === 'edits.apply' ? /^UNIQUE constraint failed: index '(.*)'$/su.exec(message)?.[1] : undefined;
                const cause: DatabaseFailureCauseV1 = { source: 'engine', code: nativeCode, message,
                    ...(constraint && { constraint }),
                    ...(error instanceof Error && 'statementIndex' in error && typeof error.statementIndex === 'number' ? { statementIndex: error.statementIndex } : {}) };
                return { ok: false, status: 'failed', code: 'database_engine_error', cause };
            } finally { if (!closed && !options.readOnly) db.exec('PRAGMA query_only=OFF'); }
        },
        close,
    };
}

const sqliteWorkerData = workerData as SqliteWorkerData | undefined;
if (!isMainThread && sqliteWorkerData?.kind === 'happier.database-workbench.sqlite') {
    const port = parentPort!;
    try {
        const connection = openNativeSqliteConnection(sqliteWorkerData.filePath, { readOnly: sqliteWorkerData.readOnly });
        port.on('message', (request: SqliteWorkerRequest) => {
            if (request.kind === 'execute') port.postMessage({ kind: 'result', result: connection.execute(request.input, new Int32Array(request.cancellation)) } satisfies SqliteWorkerResponse);
            else { connection.close(); port.postMessage({ kind: 'closed' } satisfies SqliteWorkerResponse); port.close(); }
        });
        port.postMessage({ kind: 'ready' } satisfies SqliteWorkerResponse);
    } catch (error) {
        port.postMessage({ kind: 'open_error', nativeErrorCode: sqliteNativeErrorCode(error) } satisfies SqliteWorkerResponse);
        port.close();
    }
}
