import { clearTimeout, setTimeout } from 'node:timers';
import type { RpcHandlerRegistrar } from '@/api/rpc/types';
import { resolveBackgroundSearchThreadCount } from '@/processes/backgroundProcessPriority';
import { run as runRipgrep } from '@/integrations/ripgrep/index';
import type { FilesystemAccessPolicy } from './fileSystem/accessPolicy/filesystemAccessPolicy';
import { authorizeFilesystemPath } from './fileSystem/accessPolicy/filesystemPathAuthorization';
import { DaemonWorkspaceFileListRequestSchema, WORKSPACE_FILE_LIST_MAX_RESPONSE_UTF8_BYTES } from '@happier-dev/protocol/machines/workspaceFiles';
import type { DaemonWorkspaceFileListResponse } from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { isSafeRelativeWorkspacePath, workspaceFileExclusionArguments } from './workspaceFilePaths';
import { logger } from '@/ui/logger';
import { expandHomeDirPath } from '@/utils/path/expandHomeDirPath';
import { currentWorkspaceSource } from '@/workspaces/source/workspaceSource';
import { listWorkspaceFolders } from './workspaceFolderList';


function escapeRipgrepGlob(input: string): string {
    return input
        .replace(/\\/g, '\\\\')
        .replace(/\*/g, '\\*')
        .replace(/\?/g, '\\?')
        .replace(/\[/g, '\\[')
        .replace(/\]/g, '\\]')
        .replace(/\{/g, '\\{')
        .replace(/\}/g, '\\}');
}

function buildWorkspaceFileListArguments(
    query: string | undefined,
    includeHidden: boolean,
    maxDepth: number | undefined,
    glob: string | undefined,
): string[] {
    const args = [
        '--no-config',
        '--files',
        '--threads',
        String(resolveBackgroundSearchThreadCount()),
        ...(includeHidden ? ['--hidden'] : []),
        ...(maxDepth === undefined ? [] : ['--max-depth', String(maxDepth)]),
        // Native line buffering flushes each filename before traversal completes.
        '--line-buffered',
    ];
    const trimmed = query?.trim();
    if (trimmed) {
        const needle = escapeRipgrepGlob(trimmed).replace(/\s+/g, '*');
        // A filename query also names directories. Include their descendants so
        // the UI can project matching folders from the same canonical file list.
        args.push('--iglob', `*${needle}*`, '--iglob', `**/*${needle}*/**`);
    }
    if (glob !== undefined) args.push('--glob', glob);
    // Keep exclusions authoritative after the positive globs.
    args.push(...workspaceFileExclusionArguments('--iglob'));
    return args;
}

function selectBoundedPaths(input: Readonly<{
    stdout: string;
    stdoutTruncated: boolean;
    limit?: number;
}>): Readonly<{ paths: string[]; truncated: boolean }> {
    const rawPaths = input.stdout.split('\n');
    // A byte limit or deadline can bisect the final record. Even a normal exit
    // cannot make an unterminated path a complete native filename record.
    const trailingRecord = rawPaths.pop() ?? '';

    const paths: string[] = [];
    let serializedBytes = Buffer.byteLength(JSON.stringify({ ok: true, paths: [], truncated: false }), 'utf8');
    let truncated = input.stdoutTruncated || trailingRecord.length > 0;
    for (const rawPath of rawPaths) {
        const path = process.platform === 'win32' ? rawPath.replace(/\r$/u, '') : rawPath;
        const normalized = path.replace(/\\/g, '/').replace(/^\.\//u, '');
        if (!isSafeRelativeWorkspacePath(normalized)) {
            truncated = true;
            continue;
        }
        if (input.limit !== undefined && paths.length >= input.limit) {
            truncated = true;
            break;
        }
        const nextBytes = Buffer.byteLength(JSON.stringify(normalized), 'utf8') + (paths.length > 0 ? 1 : 0);
        if (serializedBytes + nextBytes > WORKSPACE_FILE_LIST_MAX_RESPONSE_UTF8_BYTES) {
            truncated = true;
            break;
        }
        paths.push(normalized);
        serializedBytes += nextBytes;
    }
    return { paths, truncated };
}

function isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
}

export function registerWorkspaceFileListHandler(
    rpcHandlerManager: RpcHandlerRegistrar,
    workingDirectory: string,
    opts?: Readonly<{ accessPolicy?: FilesystemAccessPolicy }>,
): void {
    const accessPolicy = opts?.accessPolicy ?? { kind: 'osUser' };
    rpcHandlerManager.registerHandler<unknown, DaemonWorkspaceFileListResponse>(
        RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST,
        async (raw, context) => {
            const parsed = DaemonWorkspaceFileListRequestSchema.safeParse(raw);
            if (!parsed.success) return { ok: false, errorCode: 'invalid_request' };

            // Native Session launch resolves a home spelling in its selected executor.
            const rootPath = currentWorkspaceSource().kind === 'local'
                ? expandHomeDirPath(parsed.data.rootPath)
                : parsed.data.rootPath;
            const authorization = authorizeFilesystemPath({
                targetPath: rootPath,
                defaultDirectory: workingDirectory,
                accessPolicy,
            });
            if (!authorization.valid) return { ok: false, errorCode: 'path_not_allowed' };

            const budgetDeadlineAtMs = parsed.data.budgetMs === undefined ? undefined
                : (context?.requestStartedAtMs ?? Date.now()) + parsed.data.budgetMs;
            const rpcDeadlineAtMs = context?.deadlineAtMs;
            let listController: AbortController | undefined;
            let onCallerAbort: (() => void) | undefined;
            let rpcDeadlineTimer: ReturnType<typeof setTimeout> | undefined;
            let effectiveSignal = context?.signal;
            if (rpcDeadlineAtMs !== undefined) {
                const controller = new AbortController();
                listController = controller;
                effectiveSignal = controller.signal;
                onCallerAbort = () => {
                    controller.abort(context?.signal?.reason ?? Object.assign(new Error('Workspace file list aborted'), { name: 'AbortError' }));
                };
                if (context?.signal?.aborted) onCallerAbort();
                else context?.signal?.addEventListener('abort', onCallerAbort, { once: true });
                const armRpcDeadline = () => {
                    if (controller.signal.aborted) return;
                    const remainingMs = rpcDeadlineAtMs - Date.now();
                    if (remainingMs <= 0) {
                        controller.abort(Object.assign(new Error('Workspace file list RPC deadline expired'), {
                            name: 'AbortError', code: 'WORKSPACE_FILE_LIST_DEADLINE_EXPIRED',
                        }));
                        return;
                    }
                    rpcDeadlineTimer = setTimeout(armRpcDeadline, Math.min(2_147_483_647, remainingMs));
                    if (typeof rpcDeadlineTimer === 'object' && rpcDeadlineTimer !== null && 'unref' in rpcDeadlineTimer) {
                        (rpcDeadlineTimer as NodeJS.Timeout).unref();
                    }
                };
                armRpcDeadline();
            }
            try {
                effectiveSignal?.throwIfAborted();
                if (parsed.data.resultType === 'folder') {
                    const startedAtMs = Date.now();
                    const folders = await listWorkspaceFolders({
                        rootPath: authorization.resolvedPath,
                        query: parsed.data.query ?? '',
                        includeHidden: parsed.data.includeHidden === true,
                        ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit }),
                        ...(parsed.data.maxDepth === undefined ? {} : { maxDepth: parsed.data.maxDepth }),
                        ...(budgetDeadlineAtMs === undefined ? {} : { deadlineAtMs: budgetDeadlineAtMs }),
                        ...(effectiveSignal ? { signal: effectiveSignal } : {}),
                    });
                    // Counts only: what the page cost and whether it is complete; never paths.
                    logger.infoFile('[WORKSPACE FILE LIST] Folder search', { scannedDirectories: folders.scannedDirectories,
                        matched: folders.paths.length, truncated: folders.truncated, elapsedMs: Date.now() - startedAtMs });
                    return { ok: true, paths: folders.paths, truncated: folders.truncated };
                }
                const result = await runRipgrep(buildWorkspaceFileListArguments(
                    parsed.data.query,
                    parsed.data.includeHidden === true,
                    parsed.data.maxDepth,
                    parsed.data.glob,
                ), {
                    cwd: authorization.resolvedPath,
                    ...(effectiveSignal ? { signal: effectiveSignal } : {}),
                    scheduling: 'background',
                    maxStdoutBytes: WORKSPACE_FILE_LIST_MAX_RESPONSE_UTF8_BYTES,
                    // Reuse the operation's payload boundary for native diagnostics;
                    // only OS codes are retained in the file log, never paths/prose.
                    maxStderrBytes: WORKSPACE_FILE_LIST_MAX_RESPONSE_UTF8_BYTES,
                    terminateOnStdoutLimit: true,
                    ...(budgetDeadlineAtMs === undefined ? {} : { deadlineAtMs: budgetDeadlineAtMs }),
                });
                effectiveSignal?.throwIfAborted();
                if (result.deadlineExceeded) logger.infoFile('[WORKSPACE FILE LIST] Budget exhausted');
                if (result.exitCode === 127) return { ok: false, errorCode: 'ripgrep_unavailable' };
                const osErrorCodes = [...new Set([...result.stderr.matchAll(/\(os error (\d+)\)/gu)]
                    .map(match => Number(match[1])).filter(Number.isSafeInteger))].sort((a, b) => a - b);
                const traversalIncomplete = result.exitCode === 2 && osErrorCodes.length > 0;
                if (traversalIncomplete) logger.infoFile('[WORKSPACE FILE LIST] Traversal incomplete', {
                    exitCode: result.exitCode, osErrorCodes,
                });
                const isEmptyResult = result.exitCode === 1 && result.stdout.length === 0;
                const bounded = selectBoundedPaths({
                    stdout: result.stdout,
                    // Exit 2 includes traversal failures (for example an unreadable
                    // sibling). Usable paths remain valid, but coverage is partial.
                    stdoutTruncated: result.stdoutTruncated === true || result.exitCode === 2,
                    limit: parsed.data.limit,
                });
                if (result.exitCode !== 0 && !isEmptyResult && !result.stdoutTruncated) {
                    if (result.exitCode !== 2 || (bounded.paths.length === 0 && !traversalIncomplete)) {
                        return { ok: false, errorCode: 'ripgrep_failed', exitCode: result.exitCode };
                    }
                }
                return {
                    ok: true,
                    ...bounded,
                };
            } catch (error) {
                if (effectiveSignal?.aborted || context?.signal?.aborted || isAbortError(error)) {
                    if (isAbortError(error)) throw error;
                    const reason = listController?.signal.reason ?? context?.signal?.reason;
                    throw isAbortError(reason) ? reason : Object.assign(new Error('Workspace file list aborted'), { name: 'AbortError' });
                }
                if (error instanceof Error && 'code' in error && (error.code === 'WORKSPACE_ROOT_NOT_FOUND'
                    || (parsed.data.resultType === 'folder' && (error.code === 'ENOENT' || error.code === 'ENOTDIR')))) {
                    return { ok: false, errorCode: 'root_not_found' };
                }
                if (parsed.data.resultType === 'folder') {
                    return { ok: false, errorCode: error instanceof Error && 'code' in error
                        && (error.code === 'EACCES' || error.code === 'EPERM') ? 'path_not_allowed' : 'ripgrep_failed' };
                }
                return { ok: false, errorCode: 'ripgrep_unavailable' };
            } finally {
                if (rpcDeadlineTimer !== undefined) clearTimeout(rpcDeadlineTimer);
                if (onCallerAbort) context?.signal?.removeEventListener('abort', onCallerAbort);
            }
        },
    );
}
