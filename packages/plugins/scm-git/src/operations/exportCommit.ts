const EXPORT_LS_TREE_ROW_RE = /^(\d{6}) (blob|commit) ([a-f0-9]+)\t([\s\S]+)$/u;
const EXPORT_UTF8_FATAL_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
import { chmodSync, closeSync, openSync, symlinkSync, writeSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, posix, resolve, sep } from 'node:path';
import { TextDecoder } from 'node:util';
import type { WorkspaceIntegrationHandlers } from '@happier-dev/plugin-sdk/scm/backend';
import { SCM_OPERATION_ERROR_CODES } from '@happier-dev/plugin-sdk/scm';
import { mapGitScmErrorCode } from '@happier-dev/plugin-sdk/scm/backend';

import { getScmCommandIndeterminateErrorCode, runScmCommand } from '../runtime.js';
import { fetchGitSourceRef, fetchVerifiedGitCommitRef } from './materializeGitWorkspaceCheckout.js';

const commitShaPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const refuse = (code: string) => Object.assign(new Error(code), { code });

export const fetchGitCommitRef: NonNullable<WorkspaceIntegrationHandlers['fetchCommitRef']> = async input => {
    const cwd = input.context.detection.rootPath ?? input.context.cwd;
    input.context.assertFilesystemPathAuthorized?.(cwd);
    try {
        await fetchVerifiedGitCommitRef({ repoRoot: cwd, cloneUrl: input.cloneUrl, ref: input.ref,
            expectedCommitSha: input.expectedCommitSha, signal: input.signal });
    } catch (error) {
        input.signal?.throwIfAborted();
        if (error instanceof Error && !('code' in error)) {
            throw Object.assign(error, { code: 'errorCode' in error ? error.errorCode : 'git_selection_unavailable' });
        }
        throw error;
    }
};

export const resolveGitCommitRef: NonNullable<WorkspaceIntegrationHandlers['resolveCommitRef']> = async input => {
    const { cloneUrl, published } = input;
    if (!cloneUrl) {
        if (published) throw refuse('git_selection_unavailable');
        return resolveLocalGitCommitRef(input);
    }
    const cwd = input.context.detection.rootPath ?? input.context.cwd;
    input.context.assertFilesystemPathAuthorized?.(cwd);
    const local = published ? refuse(SCM_OPERATION_ERROR_CODES.REMOTE_NOT_FOUND) : await resolveLocalGitCommitRef(input).catch(error => {
        if (error instanceof Error && 'code' in error && error.code === SCM_OPERATION_ERROR_CODES.NOT_FOUND) return error;
        throw error;
    });
    // A commit id names the same commit everywhere; only a branch can have moved at the remote.
    if (typeof local === 'string' && input.ref.length >= 7 && local.startsWith(input.ref.toLowerCase())) return local;
    const pushed = await fetchGitSourceRef({ repoRoot: cwd, cloneUrl, completeHistory: published, signal: input.signal,
        ref: input.ref.startsWith('refs/') ? input.ref : `refs/heads/${input.ref}` })
        .then(fetched => fetched.commitSha, async error => {
            input.signal?.throwIfAborted();
            if (!(error instanceof Error) || error.message.includes("couldn't find remote ref")) return null;
            const code = 'errorCode' in error ? error.errorCode : mapGitScmErrorCode(error.message);
            // The checkout's own branch stands in only when it was never pushed: otherwise it may be an older commit.
            if (typeof local === 'string' && (code === SCM_OPERATION_ERROR_CODES.REMOTE_NOT_FOUND
                || !await isKnownRemoteBranch(cwd, input.ref, input.signal))) return null;
            throw Object.assign(error, { code });
        });
    input.signal?.throwIfAborted();
    if (typeof local !== 'string') {
        if (pushed) return pushed;
        throw local;
    }
    // Never pushed: the checkout's own branch is what there is.
    if (!pushed) return local;
    const behind = await runScmCommand({ bin: 'git', cwd, signal: input.signal,
        args: ['--no-replace-objects', 'merge-base', '--is-ancestor', local, pushed] });
    input.signal?.throwIfAborted();
    return behind.success ? pushed : local;
};

async function isKnownRemoteBranch(cwd: string, ref: string, signal?: AbortSignal): Promise<boolean> {
    const listed = await runScmCommand({ bin: 'git', cwd, signal,
        args: ['for-each-ref', '--format=%(refname)', `refs/remotes/*/${ref.replace(/^refs\/heads\//u, '')}`] });
    return listed.success && listed.stdout.trim() !== '';
}

const resolveLocalGitCommitRef: NonNullable<WorkspaceIntegrationHandlers['resolveCommitRef']> = async input => {
    input.signal?.throwIfAborted();
    if (!input.ref.trim() || input.ref.includes('\0')) throw refuse('git_selection_unavailable');
    const cwd = input.context.detection.rootPath ?? input.context.cwd;
    input.context.assertFilesystemPathAuthorized?.(cwd);
    if (commitShaPattern.test(input.ref)) {
        // An unpeeled rev-parse accepts a hexadecimal object name even when the object is absent.
        const object = await runScmCommand({ bin: 'git', cwd,
            args: ['--no-replace-objects', 'cat-file', '--batch-check=%(objecttype)'],
            stdin: `${input.ref}\n`, signal: input.signal });
        input.signal?.throwIfAborted();
        if (object.success && !object.stderr.trim()) {
            const type = object.stdout.trim();
            if (type === 'commit') return input.ref;
            if (type === `${input.ref} missing`) throw refuse(SCM_OPERATION_ERROR_CODES.NOT_FOUND);
        }
        throw refuse(getScmCommandIndeterminateErrorCode(object) ?? 'git_selection_unavailable');
    }
    const result = await runScmCommand({ bin: 'git', cwd,
        args: ['rev-parse', '--verify', '--quiet', '--end-of-options', `${input.ref}^{commit}`], signal: input.signal });
    input.signal?.throwIfAborted();
    const sha = result.stdout.trim();
    if (!result.success || !commitShaPattern.test(sha)) {
        const indeterminate = getScmCommandIndeterminateErrorCode(result);
        // Peeling also fails for an existing ref whose object is missing. Only a
        // missing unpeeled name permits fallback; corruption keeps the local refusal.
        if (!indeterminate && !result.success && result.exitCode === 1 && !sha && !result.stderr.trim()) {
            const unpeeled = await runScmCommand({ bin: 'git', cwd,
                args: ['rev-parse', '--verify', '--quiet', '--end-of-options', input.ref], signal: input.signal });
            input.signal?.throwIfAborted();
            const unpeeledIndeterminate = getScmCommandIndeterminateErrorCode(unpeeled);
            if (!unpeeledIndeterminate && !unpeeled.success && unpeeled.exitCode === 1
                && !unpeeled.stdout.trim() && !unpeeled.stderr.trim()) throw refuse(SCM_OPERATION_ERROR_CODES.NOT_FOUND);
            throw refuse(unpeeledIndeterminate ?? 'git_selection_unavailable');
        }
        throw refuse(indeterminate ?? 'git_selection_unavailable');
    }
    return sha;
};

/** Export object-database bytes through the existing entries/blob materializer. */
export const exportGitCommit: NonNullable<WorkspaceIntegrationHandlers['exportCommit']> = async input => {
    input.signal?.throwIfAborted();
    if (!commitShaPattern.test(input.commitSha)) throw refuse('git_selection_unavailable');
    const cwd = input.context.detection.rootPath ?? input.context.cwd;
    input.context.assertFilesystemPathAuthorized?.(cwd);
    // Export the admitted objects themselves, never a local refs/replace view.
    const type = await runScmCommand({ bin: 'git', cwd, args: ['--no-replace-objects', 'cat-file', '-t', input.commitSha], signal: input.signal });
    input.signal?.throwIfAborted();
    if (!type.success || type.stdout.trim() !== 'commit') {
        throw refuse(getScmCommandIndeterminateErrorCode(type) ?? 'git_selection_unavailable');
    }

    const summary = await runScmCommand({ bin: 'git', cwd,
        args: ['--no-replace-objects', 'show', '-s', '--format=%s', input.commitSha, '--'], signal: input.signal });
    input.signal?.throwIfAborted();

    const rows: Array<{ mode: string; objectId: string; path: string }> = [];
    let pending = '';
    let listingFailure: unknown;
    // A filename which cannot round-trip as UTF-8 must refuse rather than name another file.
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const tree = await runScmCommand({ bin: 'git', cwd, args: ['--no-replace-objects', 'ls-tree', '-r', '-z', '--full-tree', input.commitSha], signal: input.signal,
        stdoutConsumer(chunk) {
            try {
                pending += decoder.decode(chunk, { stream: true });
                let end: number;
                while ((end = pending.indexOf('\0')) >= 0) {
                    const line = pending.slice(0, end);
                    pending = pending.slice(end + 1);
                    const match = EXPORT_LS_TREE_ROW_RE.exec(line);
                    if (!match || match[2] !== 'blob' || (match[1] !== '100644' && match[1] !== '100755' && match[1] !== '120000')) throw refuse('unsupported');
                    rows.push({ mode: match[1], objectId: match[3], path: match[4] });
                }
                return 'continue';
            } catch (error) {
                // The host stream runner owns process cleanup and reports consumer
                // failures as command results; retain this leaf's typed refusal.
                listingFailure = error;
                return 'stop';
            }
        },
    });
    input.signal?.throwIfAborted();
    if (listingFailure) throw listingFailure;
    if (!tree.success || pending || decoder.decode()) {
        throw refuse(getScmCommandIndeterminateErrorCode(tree) ?? 'git_selection_unavailable');
    }

    await mkdir(input.artifactDirectory, { recursive: true });
    const root = await mkdtemp(join(input.artifactDirectory, 'happier-commit-'));
    const dispose = async () => { await rm(root, { recursive: true, force: true }); };
    let openFd: number | null = null;
    try {
        const entries: Array<{ relativePath: string; sourcePath: string }> = [];
        if (rows.length > 0) {
            // Mirror gitFileAtRevision's repository-root and per-path authorization checks
            // before streaming all pinned blobs in one constant-spawn `cat-file --batch` pass.
            input.context.assertFilesystemPathAuthorized?.(resolve(cwd));
            for (const row of rows) {
                const normalized = posix.normalize(row.path.split(sep).join('/'));
                input.context.assertFilesystemPathAuthorized?.(resolve(cwd, normalized));
            }
            const stdin = `${rows.map(row => row.objectId).join('\n')}\n`;
            let rowIndex = 0;
            let state: 'header' | 'body' | 'newline' = 'header';
            let headerBuf: Buffer = Buffer.alloc(0);
            let remaining = 0;
            let currentSourcePath = '';
            let currentRow: { mode: string; objectId: string; path: string } | null = null;
            let symlinkChunks: Buffer[] = [];
            let streamFailure: unknown;

            const finishBlob = () => {
                const row = currentRow!;
                if (row.mode === '120000') {
                    const target = EXPORT_UTF8_FATAL_DECODER.decode(Buffer.concat(symlinkChunks));
                    symlinkChunks = [];
                    symlinkSync(target, currentSourcePath);
                } else {
                    if (openFd !== null) {
                        closeSync(openFd);
                        openFd = null;
                    }
                    if (row.mode === '100755') chmodSync(currentSourcePath, 0o700);
                }
                entries.push({ relativePath: row.path, sourcePath: currentSourcePath });
                currentRow = null;
            };

            const batch = await runScmCommand({
                bin: 'git',
                cwd,
                args: ['--no-replace-objects', 'cat-file', '--batch'],
                stdin,
                // Streamed commit bytes are written straight to disk; do not truncate valid commits.
                maxOutputBytes: Number.MAX_SAFE_INTEGER,
                signal: input.signal,
                stdoutConsumer(chunk) {
                    try {
                        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
                        let offset = 0;
                        while (offset < buf.length) {
                            if (state === 'header') {
                                const nl = buf.indexOf(0x0a, offset);
                                if (nl < 0) {
                                    headerBuf = headerBuf.length === 0
                                        ? Buffer.from(buf.subarray(offset))
                                        : Buffer.concat([headerBuf, buf.subarray(offset)]);
                                    // A git cat-file --batch header line is "<oid> <type> <size>" (< 128 bytes).
                                    if (headerBuf.length > 512) throw refuse('blob_unavailable');
                                    break;
                                }
                                const lineBuf = headerBuf.length === 0
                                    ? buf.subarray(offset, nl)
                                    : Buffer.concat([headerBuf, buf.subarray(offset, nl)]);
                                headerBuf = Buffer.alloc(0);
                                offset = nl + 1;
                                if (rowIndex >= rows.length) throw refuse('blob_unavailable');
                                const row = rows[rowIndex]!;
                                const line = lineBuf.toString('utf8').replace(/\r$/u, '');
                                const match = /^([a-f0-9]+) blob (\d+)$/u.exec(line);
                                if (!match || match[1] !== row.objectId) throw refuse('blob_unavailable');
                                const sizeBytes = Number(match[2]);
                                if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) throw refuse('blob_unavailable');
                                // Scratch names never inherit repository path or link traversal semantics.
                                currentRow = row;
                                currentSourcePath = join(root, String(rowIndex));
                                remaining = sizeBytes;
                                if (row.mode === '120000') {
                                    symlinkChunks = [];
                                } else {
                                    openFd = openSync(currentSourcePath, 'wx', row.mode === '100755' ? 0o700 : 0o600);
                                }
                                if (remaining === 0) {
                                    finishBlob();
                                    state = 'newline';
                                } else {
                                    state = 'body';
                                }
                            } else if (state === 'body') {
                                const take = Math.min(remaining, buf.length - offset);
                                if (currentRow!.mode === '120000') {
                                    symlinkChunks.push(Buffer.from(buf.subarray(offset, offset + take)));
                                } else {
                                    let written = 0;
                                    while (written < take) {
                                        written += writeSync(openFd!, buf, offset + written, take - written);
                                    }
                                }
                                offset += take;
                                remaining -= take;
                                if (remaining === 0) {
                                    finishBlob();
                                    state = 'newline';
                                }
                            } else {
                                if (buf[offset] !== 0x0a) throw refuse('blob_unavailable');
                                offset += 1;
                                rowIndex += 1;
                                state = 'header';
                            }
                        }
                        return 'continue';
                    } catch (error) {
                        streamFailure = error;
                        return 'stop';
                    }
                },
            });
            input.signal?.throwIfAborted();
            if (streamFailure) throw streamFailure;
            if (!batch.success || batch.stoppedEarly || rowIndex !== rows.length || state !== 'header' || headerBuf.length !== 0) {
                throw refuse(getScmCommandIndeterminateErrorCode(batch) ?? 'blob_unavailable');
            }
        }
        input.signal?.throwIfAborted();
        return { commitSha: input.commitSha, ...(summary.success ? { commitSubject: summary.stdout.trimEnd() } : {}), entries, dispose };
    } catch (error) {
        if (openFd !== null) {
            try { closeSync(openFd); } catch {}
            openFd = null;
        }
        await dispose();
        throw error;
    }
};
