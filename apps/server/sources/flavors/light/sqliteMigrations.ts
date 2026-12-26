import { RELAY_RUNTIME_IRREVERSIBLE_MIGRATIONS } from '@happier-dev/cli-common/firstPartyRuntime/server';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBooleanEnv } from '@/config/env';
import { assertForwardRecoveryCapableUpdater } from '@/app/runtime/updaterMigrationAdmission';
import { expandHomeDirPath } from '@happier-dev/cli-common/path';
import {
  readSqliteMigrationCatalog,
  type SqliteMigrationCatalogEntry,
} from '@happier-dev/cli-common/firstPartyRuntime/sqliteMigrationCatalog';
import {
  isLegacyTransactionWrapperStatement,
  isSafeMissingMigrationReconciliationStatement,
  splitMigrationStatements,
} from '@/migrations/missingMigrationReconciliation';
import { prepareSqliteMigration } from './qualifiedConnectedAccountsV4SqliteMigration';

type SqliteMigration = SqliteMigrationCatalogEntry;

type AppliedMigrationRecord = Readonly<{
  name: string;
  checksum: string;
}>;

type MaybePromise<T> = T | Promise<T>;

export type SqliteMigrationBindValue =
  | string
  | number
  | bigint
  | null
  | Uint8Array;

export type SqliteMigrationExecutor = Readonly<{
  exec: (sql: string) => MaybePromise<void>;
  queryRows?: (
    sql: string,
    params?: ReadonlyArray<SqliteMigrationBindValue>,
  ) => MaybePromise<ReadonlyArray<Readonly<Record<string, unknown>>>>;
  run?: (
    sql: string,
    params?: ReadonlyArray<SqliteMigrationBindValue>,
  ) => MaybePromise<void>;
  queryTableNames: () => MaybePromise<Set<string>>;
  queryAppliedMigrations: () => MaybePromise<ReadonlyArray<AppliedMigrationRecord>>;
  insertAppliedMigration: (params: { name: string; checksum: string }) => MaybePromise<void>;
}>;

type CloseableSqliteMigrationExecutor = SqliteMigrationExecutor & Readonly<{
  close: () => void;
}>;

function normalizeSqlError(error: unknown): string {
  return String((error as { message?: string })?.message ?? error ?? '').toLowerCase();
}

function isLikelyAlreadyAppliedError(error: unknown): boolean {
  const message = normalizeSqlError(error);
  return message.includes('already exists') || message.includes('duplicate column') || message.includes('duplicate');
}

function isLikelyNestedTransactionWrapperError(error: unknown): boolean {
  const message = normalizeSqlError(error);
  return (
    message.includes('cannot start a transaction within a transaction') ||
    message.includes('already a transaction') ||
    message.includes('transaction is active')
  );
}

function migrationTemporarilyDisablesForeignKeys(sql: string): boolean {
  return (
    /^\s*PRAGMA\s+foreign_keys\s*=\s*OFF\s*;\s*$/im.test(sql) &&
    /^\s*PRAGMA\s+foreign_keys\s*=\s*ON\s*;\s*$/im.test(sql)
  );
}

function normalizeChecksum(value: string): string {
  return String(value ?? '').trim().toLowerCase();
}

function createChecksumMismatchError(migration: SqliteMigration, appliedChecksum: string): Error {
  return new Error(
    `[sqlite-migrations] checksum mismatch for applied migration ${migration.name}: recorded=${normalizeChecksum(appliedChecksum) || '<empty>'} current=${migration.checksum}`,
  );
}

function createUnsafeAlreadyAppliedMigrationError(migration: SqliteMigration, originalError: unknown): Error {
  const details = String((originalError as { message?: string })?.message ?? originalError ?? '').trim();
  return new Error(
    details
      ? `[sqlite-migrations] migration ${migration.name} cannot be marked applied safely: ${details}`
      : `[sqlite-migrations] migration ${migration.name} cannot be marked applied safely`,
  );
}

function mapAppliedMigrations(rows: ReadonlyArray<AppliedMigrationRecord>): Map<string, string> {
  const applied = new Map<string, string>();
  for (const row of rows) {
    const name = String(row.name ?? '').trim();
    if (!name) {
      continue;
    }
    applied.set(name, normalizeChecksum(row.checksum));
  }
  return applied;
}

function ensureAppliedMigrationChecksum(migration: SqliteMigration, appliedChecksums: ReadonlyMap<string, string>): void {
  const appliedChecksum = appliedChecksums.get(migration.name);
  if (appliedChecksum == null) {
    return;
  }
  if (appliedChecksum !== migration.checksum) {
    throw createChecksumMismatchError(migration, appliedChecksum);
  }
}

async function canSafelyRecordAlreadyAppliedMigration(params: Readonly<{
  migration: SqliteMigration;
  executor: SqliteMigrationExecutor;
}>): Promise<boolean> {
  const statements = splitMigrationStatements(params.migration.sql);
  let probedStatements = 0;

  await params.executor.exec('BEGIN');
  try {
    for (let index = 0; index < statements.length; index += 1) {
      const statement = statements[index]!;
      if (isLegacyTransactionWrapperStatement(statement)) {
        continue;
      }
      if (!isSafeMissingMigrationReconciliationStatement(statement)) {
        return false;
      }
      probedStatements += 1;
      const savepointName = `legacy_probe_${index + 1}`;
      await params.executor.exec(`SAVEPOINT ${savepointName}`);
      try {
        await params.executor.exec(statement);
        try {
          await params.executor.exec(`ROLLBACK TO SAVEPOINT ${savepointName}`);
        } catch {
          // best-effort cleanup; the outer rollback remains authoritative
        }
        try {
          await params.executor.exec(`RELEASE SAVEPOINT ${savepointName}`);
        } catch {
          // best-effort cleanup; the outer rollback remains authoritative
        }
      } catch {
        try {
          await params.executor.exec(`ROLLBACK TO SAVEPOINT ${savepointName}`);
        } catch {
          // best-effort cleanup; the outer rollback remains authoritative
        }
        try {
          await params.executor.exec(`RELEASE SAVEPOINT ${savepointName}`);
        } catch {
          // best-effort cleanup; the outer rollback remains authoritative
        }
        return false;
      }
    }
  } finally {
    try {
      await params.executor.exec('ROLLBACK');
    } catch {
      // the probe never commits; ignore only an already-ended transaction
    }
  }

  return probedStatements > 0;
}

export function resolveSqliteDatabaseFilePath(databaseUrl: string): string {
  const raw = String(databaseUrl ?? '').trim();
  if (!raw) return '';
  if (!raw.startsWith('file:')) return '';
  const value = raw.slice('file:'.length);
  if (!value) return '';
  const valueWithoutQuery = value.replace(/[?#].*$/, '');
  const shouldPreserveRelativePath =
    !valueWithoutQuery.startsWith('/') &&
    !valueWithoutQuery.startsWith('//') &&
    !/^[A-Za-z]:[\\/]/.test(valueWithoutQuery);
  if (shouldPreserveRelativePath) {
    return valueWithoutQuery;
  }
  try {
    const url = new URL(raw);
    // For file: URLs, pathname is already decoded and starts with / on unix.
    if (url.protocol !== 'file:') return '';
    return fileURLToPath(url);
  } catch {
    // Prisma accepts file:/path and file:relative forms; treat them as best-effort paths.
    return valueWithoutQuery.startsWith('//') ? valueWithoutQuery.replace(/^\/+/, '/') : valueWithoutQuery;
  }
}

export function resolveSqliteMigrationBusyTimeoutMs(databaseUrl: string): number {
  const raw = String(databaseUrl ?? '').trim();
  const queryStart = raw.indexOf('?');
  if (queryStart < 0) return 0;
  const fragmentStart = raw.indexOf('#', queryStart);
  const query = raw.slice(queryStart + 1, fragmentStart >= 0 ? fragmentStart : undefined);
  const socketTimeoutSecondsRaw = new URLSearchParams(query).get('socket_timeout');
  if (socketTimeoutSecondsRaw == null) return 0;
  if (!/^\d+$/.test(socketTimeoutSecondsRaw)) {
    throw new Error(`[sqlite-migrations] invalid DATABASE_URL socket_timeout: ${socketTimeoutSecondsRaw}`);
  }
  const socketTimeoutSeconds = Number(socketTimeoutSecondsRaw);
  if (!Number.isSafeInteger(socketTimeoutSeconds) || socketTimeoutSeconds > 600) {
    throw new Error(`[sqlite-migrations] invalid DATABASE_URL socket_timeout: ${socketTimeoutSecondsRaw}`);
  }
  return socketTimeoutSeconds * 1_000;
}

export async function listSqliteMigrations(migrationsDir: string): Promise<SqliteMigration[]> {
  return await readSqliteMigrationCatalog(migrationsDir);
}

export function shouldAutoMigrateSqliteOnStart(env: NodeJS.ProcessEnv): boolean {
  return parseBooleanEnv(env.HAPPIER_SQLITE_AUTO_MIGRATE ?? env.HAPPY_SQLITE_AUTO_MIGRATE, false);
}

export function resolveSqliteMigrationsDir(env: NodeJS.ProcessEnv, dataDir: string): string {
  const explicit = expandHomeDirPath(
    String(env.HAPPIER_SQLITE_MIGRATIONS_DIR ?? env.HAPPY_SQLITE_MIGRATIONS_DIR ?? '').trim(),
    env,
  );
  if (explicit) return explicit;
  const base = String(dataDir ?? '').trim();
  return base ? join(base, 'migrations', 'sqlite') : '';
}

async function createBunSqliteExecutor(params: {
  databasePath: string;
  busyTimeoutMs: number;
}): Promise<CloseableSqliteMigrationExecutor> {
  const mod = await import('bun:sqlite');
  const Database = mod?.Database;
  if (!Database) {
    throw new Error('bun:sqlite Database is unavailable (expected Bun runtime)');
  }
  const db = new Database(params.databasePath);
  db.exec(`PRAGMA busy_timeout=${params.busyTimeoutMs};`);
  // Must be set before the first table is created. Existing databases retain their configured
  // auto-vacuum mode; converting those requires an explicit full VACUUM maintenance operation.
  db.exec('PRAGMA auto_vacuum=INCREMENTAL;');
  return Object.freeze({
    exec: (sql: string) => {
      db.exec(sql);
    },
    queryRows: (sql: string, values: ReadonlyArray<SqliteMigrationBindValue> = []) => {
      return db.query(sql).all(...values) as ReadonlyArray<
        Readonly<Record<string, unknown>>
      >;
    },
    run: (sql: string, values: ReadonlyArray<SqliteMigrationBindValue> = []) => {
      db.query(sql).run(...values);
    },
    queryTableNames: () => {
      const rows = db.query(`SELECT name FROM sqlite_master WHERE type='table'`).all();
      const set = new Set<string>();
      for (const row of rows) {
        const name = String(row?.name ?? '').trim();
        if (name) set.add(name);
      }
      return set;
    },
    queryAppliedMigrations: () => {
      const rows = db.query(
        `SELECT migration_name, checksum FROM _prisma_migrations WHERE rolled_back_at IS NULL AND finished_at IS NOT NULL`,
      ).all();
      const result: AppliedMigrationRecord[] = [];
      for (const row of rows) {
        const name = String(row?.migration_name ?? '').trim();
        if (!name) continue;
        result.push({
          name,
          checksum: String((row as { checksum?: string }).checksum ?? ''),
        });
      }
      return result;
    },
    insertAppliedMigration: ({ name, checksum }: { name: string; checksum: string }) => {
      db.query(
        `INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, applied_steps_count) VALUES (?, ?, CURRENT_TIMESTAMP, ?, 1)`,
      ).run(randomUUID(), checksum, name);
    },
    close: () => {
      if (typeof db.close === 'function') {
        db.close();
      }
    },
  });
}

export async function applySqliteMigrations(params: Readonly<{
  executor: SqliteMigrationExecutor;
  migrationsDir: string;
  onMigrationStart?: (name: string) => void;
}>): Promise<{ applied: string[] }> {
  await params.executor.exec(
    [
      'CREATE TABLE IF NOT EXISTS _prisma_migrations (',
      '  id TEXT PRIMARY KEY,',
      '  checksum TEXT NOT NULL,',
      '  finished_at DATETIME,',
      '  migration_name TEXT NOT NULL,',
      '  logs TEXT,',
      '  rolled_back_at DATETIME,',
      '  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,',
      '  applied_steps_count INTEGER NOT NULL DEFAULT 0',
      ');',
    ].join('\n'),
  );

  const migrations = await listSqliteMigrations(params.migrationsDir);
  const appliedChecksums = mapAppliedMigrations(await params.executor.queryAppliedMigrations());
  const applied = new Set(appliedChecksums.keys());
  const existingTables = await params.executor.queryTableNames();
  const hasCoreTables = existingTables.has('Account') || existingTables.has('account') || existingTables.has('accounts');
  const legacyMode = applied.size === 0 && hasCoreTables;

  const appliedNow: string[] = [];
  for (const migration of migrations) {
    if (applied.has(migration.name)) {
      ensureAppliedMigrationChecksum(migration, appliedChecksums);
      continue;
    }
    params.onMigrationStart?.(migration.name);
    const temporarilyDisablesForeignKeys = migrationTemporarilyDisablesForeignKeys(migration.sql);
    if (temporarilyDisablesForeignKeys) {
      // SQLite ignores PRAGMA foreign_keys changes inside a transaction. Honor
      // the migration's explicit table-rebuild directive before BEGIN, then
      // restore its requested ON state after the transaction is settled.
      await params.executor.exec('PRAGMA foreign_keys=OFF');
    }
    try {
      await params.executor.exec('BEGIN');
      try {
        const migrationSql = await prepareSqliteMigration(
          migration.name,
          migration.sql,
          params.executor,
        );
        // Compatibility-marker migrations may intentionally contain only comments.
        // Record those markers in the ledger, but never pass an empty string to
        // Bun's SQLite executor (which rejects it as an invalid SQL statement).
        const executableMigrationSql = migrationSql
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*--.*$/gm, '')
          .trim();
        if (executableMigrationSql) {
          await params.executor.exec(migrationSql);
        }
        await params.executor.insertAppliedMigration({ name: migration.name, checksum: migration.checksum });
        await params.executor.exec('COMMIT');
        appliedNow.push(migration.name);
        applied.add(migration.name);
        appliedChecksums.set(migration.name, migration.checksum);
      } catch (error) {
        try {
          await params.executor.exec('ROLLBACK');
        } catch {
          // ignore only a transaction that the migration SQL already ended
        }
        const canBackfillMissingMigrationRecord = legacyMode || applied.size > 0;
        if (
          canBackfillMissingMigrationRecord &&
          (isLikelyAlreadyAppliedError(error) || isLikelyNestedTransactionWrapperError(error))
        ) {
          const safeMissingRecordBackfill = await canSafelyRecordAlreadyAppliedMigration({
            migration,
            executor: params.executor,
          });
          if (!safeMissingRecordBackfill) {
            throw createUnsafeAlreadyAppliedMigrationError(migration, error);
          }
          await params.executor.insertAppliedMigration({ name: migration.name, checksum: migration.checksum });
          appliedNow.push(migration.name);
          applied.add(migration.name);
          appliedChecksums.set(migration.name, migration.checksum);
          continue;
        }
        throw error;
      }
    } catch (error) {
      throw Object.assign(new Error(
        `[sqlite-migrations] migrationName=${migration.name} failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      ), { code: 'ESQLITEMIGRATIONFAILED', migrationName: migration.name });
    } finally {
      if (temporarilyDisablesForeignKeys) {
        await params.executor.exec('PRAGMA foreign_keys=ON');
      }
    }
  }

  return { applied: appliedNow };
}

export async function applySqliteMigrationsFromEnvironment(params: Readonly<{
  env: NodeJS.ProcessEnv;
  dataDir: string;
}>): Promise<{ applied: string[]; usesSampleMasterSecret: boolean }> {
  if (typeof (globalThis as { Bun?: unknown }).Bun === 'undefined') {
    throw new Error('[sqlite-migrations] explicit SQLite migration requires the Bun runtime');
  }
  const migrationsDir = resolveSqliteMigrationsDir(params.env, params.dataDir);
  if (!migrationsDir || !existsSync(migrationsDir)) {
    throw new Error(`SQLite migrations directory is missing: ${migrationsDir || '<empty>'}`);
  }
  const databaseUrl = String(params.env.DATABASE_URL ?? '').trim();
  const dbPath = resolveSqliteDatabaseFilePath(databaseUrl);
  if (!dbPath) {
    throw new Error('SQLite auto-migrate requires DATABASE_URL=file:... to be set');
  }
  await mkdir(dirname(dbPath), { recursive: true }).catch(() => {});

  const executor = await createBunSqliteExecutor({
    databasePath: dbPath,
    busyTimeoutMs: resolveSqliteMigrationBusyTimeoutMs(databaseUrl),
  });
  try {
    const irreversibleMigrations = RELAY_RUNTIME_IRREVERSIBLE_MIGRATIONS.filter(({ name }) => existsSync(join(migrationsDir, name)));
    if (irreversibleMigrations.length > 0) {
      // Admission describes the database before the entire staged deployment.
      // Bootstrap has no prior runtime/data to restore; legacy schemas without
      // a ledger are still existing databases and must remain protected.
      const tables = await executor.queryTableNames();
      const appliedMigrations = mapAppliedMigrations(tables.has('_prisma_migrations')
        ? await executor.queryAppliedMigrations()
        : []);
      const hasPendingIrreversibleMigration = irreversibleMigrations.some(({ name }) => !appliedMigrations.has(name));
      const hasExistingSchema = [...tables].some((name) => name !== '_prisma_migrations' && !name.startsWith('sqlite_'));
      if (hasPendingIrreversibleMigration && (appliedMigrations.size > 0 || hasExistingSchema)) {
        assertForwardRecoveryCapableUpdater(params.env);
      }
    }
    const { deployServerMigrations } = await import("@/migrations/deployServerMigrations");
    const { results, usesSampleMasterSecret } = await deployServerMigrations({
      migrationsDir,
      provider: "sqlite",
      databaseUrl,
      env: params.env,
      deploy: (stage, progress) => applySqliteMigrations({ executor, migrationsDir: stage.migrationsDir, onMigrationStart: progress?.startStep }),
    });
    return { applied: results.flatMap(result => result.applied), usesSampleMasterSecret };
  } finally {
    executor.close();
  }
}

export async function applySqliteMigrationsIfNeeded(params: Readonly<{
  env: NodeJS.ProcessEnv;
  dataDir: string;
}>): Promise<{ applied: string[]; usesSampleMasterSecret?: boolean }> {
  if (typeof (globalThis as { Bun?: unknown }).Bun === 'undefined') {
    return { applied: [] };
  }
  if (!shouldAutoMigrateSqliteOnStart(params.env)) {
    return { applied: [] };
  }
  return await applySqliteMigrationsFromEnvironment(params);
}
