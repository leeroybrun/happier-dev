import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createGitScmBackendRuntimeRegistration } from '../../../../../packages/plugins/scm-git/src/backend';
import { createRegisteredScmBackendAdapter } from './registeredScmBackendAdapter';
import { createHostScmCommandRunner, runWithScmCommandRunner } from '../runtime';
import { scmWorktreeMutationActivity } from '../worktreeMutationActivity';
import { createScmBackendRegistry } from '../registry';
import { createScmHostingProviderRegistry } from '../hostingProviders/registry';
import { createStorageCategoryCatalog } from '@/storage/categoryCatalog';
import { createStorageService } from '@/storage/storageService';
import { createStoragePolicyFixture } from '@/storage/storagePolicy.testkit';
import { registerDaemonStorageRpcHandlers } from '@/rpc/handlers/storage';
import type { RpcHandlerContext, RpcHandlerMap } from '@/api/rpc/types';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { localWorkspaceSource } from '@/workspaces/source/localWorkspaceSource';
import { runWithWorkspaceSource, type WorkspaceChildProcess } from '@/workspaces/source/workspaceSource';
import { readStorageWorktrees } from '@/daemon/resources/readStorageWorktrees';
import { createStorageWorktreeOperations } from '@/storage/worktrees/storageWorktreeOperations';
import { MachineStorageWatchResultV1Schema } from '@happier-dev/protocol/storage/storageV1';
import { canonicalAbsolutePathsEqual } from '@/utils/path/expandHomeDirPath';

const roots: string[] = [];
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, {
    cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' },
}).trim();
function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return { promise, resolve };
}
async function fixture() {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'happier-scm-activity-')));
    roots.push(root);
    git(root, 'init', '-b', 'main');
    git(root, 'config', 'user.name', 'Worktree activity fixture');
    git(root, 'config', 'user.email', 'worktree@example.invalid');
    await writeFile(join(root, '.gitignore'), '.dev/\ntrash/\n');
    await writeFile(join(root, 'file'), 'original');
    git(root, 'add', '.');
    git(root, 'commit', '-m', 'initial');
    const first = join(root, '.dev', 'worktree', 'first');
    const second = join(root, '.dev', 'worktree', 'second');
    git(root, 'worktree', 'add', '-b', 'first', first);
    git(root, 'worktree', 'add', '-b', 'second', second);
    const payload = join(root, 'trash', 'entry', 'payload');
    await mkdir(join(root, 'trash', 'entry'), { recursive: true });
    const registration = createGitScmBackendRuntimeRegistration();
    const hostingRegistry = createScmHostingProviderRegistry({ providers: [], runtimeRegistrations: [] });
    const backend = createRegisteredScmBackendAdapter({
        definition: { id: 'git', kind: 'git' }, qualifiedId: 'happier.scm.git/git',
        executableDefinition: registration.runtime!, registration,
        hostingProviderRuntimeServices: { resolveScmHostingProviderRegistry: async () => hostingRegistry },
    });
    const context = { cwd: root, projectKey: root, detection: { isRepo: true, rootPath: root, mode: '.git' as const } };
    return { root, first, second, payload, backend, context };
}
beforeAll(() => console.info('SCM activity fixture runtime:', process.platform, process.version,
    execFileSync('git', ['--version'], { encoding: 'utf8' }).trim()));
afterEach(async () => {
    vi.unstubAllEnvs();
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('registered worktree mutation activity', () => {
    it.each(['refresh', 'watch', 'watch followed by immediate return', 'overlapping watch'] as const)('retires the in-flight Git pipeline when the last Storage %s reader cancels', async lastReader => {
        const f = await fixture();
        await writeFile(join(f.first, 'file'), 'feature part one');
        git(f.first, 'commit', '-am', 'feature part one');
        await writeFile(join(f.first, 'file'), 'feature part two');
        git(f.first, 'commit', '-am', 'feature part two');
        git(f.root, 'merge', '--squash', 'first');
        git(f.root, 'commit', '-m', 'squash first');
        git(f.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(f.root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');

        const registry = createScmBackendRegistry([f.backend]);
        const service = createStorageService({
            scmRegistry: registry,
            resourcesPolicy: await createStoragePolicyFixture(),
            catalog: {
                happyHomeDir: join(f.root, 'home'), activeServerDir: join(f.root, 'server'), tempRoot: join(f.root, 'tmp'),
                readProjects: () => ({ status: 'ready', projects: [{ repositoryRoot: f.root }] }),
                readInUsePaths: () => ({ reliable: true, paths: [] }),
                readWorktrees: () => readStorageWorktrees({ cwds: [f.root], registry }),
                worktreeOperations: createStorageWorktreeOperations({ happyHomeDir: join(f.root, 'home'), registry }),
            },
            readVolumes: () => [],
        });
        const remote = createServer();
        const requestStarted = deferred();
        let socketClosed = false;
        remote.on('request', request => {
            requestStarted.resolve();
            request.socket.once('close', () => { socketClosed = true; });
        });
        const controller = new AbortController();
        const watchControllers = [new AbortController(), new AbortController(), new AbortController()];
        const children = new Set<WorkspaceChildProcess>();
        const returning = new AbortController();
        const terminationStarted = deferred();
        const allowTermination = deferred();
        let retiring: ReadonlySet<WorkspaceChildProcess> | undefined;
        let overlappingProcesses = false;
        let restarted = false;
        const watches: Promise<unknown>[] = [];
        let refresh: Promise<unknown> | undefined;
        try {
            remote.listen(0, '127.0.0.1');
            await once(remote, 'listening');
            const address = remote.address();
            if (!address || typeof address === 'string') throw new Error('Expected the Git test remote to listen on TCP');
            const source: typeof localWorkspaceSource = { ...localWorkspaceSource, spawn(request) {
                const isBasePatch = request.args.includes('log') && request.args.includes('-p');
                // Stall the OS producer at a real Git HTTP helper. The Storage
                // catalog, backend, pipeline and cancellation path stay real.
                if (retiring) {
                    overlappingProcesses ||= [...retiring].some(child => children.has(child));
                    restarted ||= isBasePatch;
                }
                const child = localWorkspaceSource.spawn(isBasePatch && !retiring ? {
                    ...request, args: ['ls-remote', `http://127.0.0.1:${address.port}/repo.git`],
                    env: { ...request.env, GIT_ALLOW_PROTOCOL: 'http' },
                } : request);
                if (isBasePatch && lastReader === 'watch followed by immediate return' && !retiring) {
                    const terminate = child.terminateTree.bind(child);
                    Object.assign(child, { async terminateTree() {
                        if (retiring?.has(child)) {
                            terminationStarted.resolve();
                            await allowTermination.promise;
                        }
                        return terminate();
                    } });
                }
                if (isBasePatch || request.args.includes('patch-id')) {
                    children.add(child);
                    child.once('close', () => children.delete(child));
                }
                return child;
            } };
            const first = lastReader === 'refresh' ? undefined : await runWithWorkspaceSource(source, () => service.summary());
            const pending = runWithWorkspaceSource(source, () => service.refresh({ signal: controller.signal }));
            let settled = false;
            refresh = pending.catch(() => undefined).finally(() => { settled = true; });
            await Promise.race([requestStarted.promise, pending.then(() => {
                throw new Error('Storage refresh completed before the Git producer made its request');
            })]);
            expect(children.size).toBeGreaterThanOrEqual(2);
            if (first) {
                const target = { serverId: 'home', machineId: 'machine', installationId: 'install', custodianAccountId: 'owner' };
                const context: Omit<RpcHandlerContext, 'signal'> = {
                    machineAdmission: { ...target, actorAccountId: 'owner', role: 'manage', encryptionMode: 'plain' },
                    verifyMachineAdmissionCurrent: async () => true,
                };
                const handlers: RpcHandlerMap = new Map();
                registerDaemonStorageRpcHandlers({ registerHandler: (method, handler) => { handlers.set(method, handler); } }, {
                    target: () => target, getService: async () => service, readOwnSessionIds: () => new Set(),
                    reconcileTarget: () => {}, dispose: service.dispose,
                });
                const watch = (signal: AbortSignal, sinceRevision: number) => runWithWorkspaceSource(source, () =>
                    handlers.get(RPC_METHODS.DAEMON_STORAGE_WATCH)!(
                        { machineId: target.machineId, sinceRevision, storageOpen: true }, { ...context, signal }));
                for (const watcher of watchControllers.slice(0, 2)) {
                    watches.push(watch(watcher.signal, first.revision).catch((error: unknown) => error));
                }
                // Admission joins the real producer before this turn of the event loop ends.
                await new Promise<void>(resolve => setImmediate(resolve));
                expect((await service.summary()).measurement).toEqual({ status: 'measuring', hasMeasured: false });
                watchControllers[0]!.abort();
                await watches[0];
                expect(children.size).toBeGreaterThanOrEqual(2);
                controller.abort();
                await expect.poll(() => settled, { timeout: 4_000 }).toBe(true);
                expect(children.size).toBeGreaterThanOrEqual(2);
                if (lastReader === 'overlapping watch') {
                    const overlapping = watch(watchControllers[2]!.signal, first.revision);
                    watches.push(overlapping.catch((error: unknown) => error));
                    await new Promise<void>(resolve => setImmediate(resolve));
                    watchControllers[1]!.abort();
                    await watches[1];
                    expect(children.size).toBeGreaterThanOrEqual(2);
                    watchControllers[2]!.abort();
                    await expect(overlapping).rejects.toMatchObject({ rpcErrorCode: 'RPC_FORBIDDEN' });
                }
                if (lastReader === 'watch followed by immediate return') retiring = new Set(children);
                watchControllers[1]!.abort();
                if (retiring) {
                    // Return after cancellation has started, while the old Git process is still open.
                    await terminationStarted.promise;
                    const snapshot = await runWithWorkspaceSource(source, () => service.summary());
                    let revision = snapshot.revision;
                    let replyPromise = watch(returning.signal, revision).then(MachineStorageWatchResultV1Schema.parse);
                    watches.push(replyPromise.catch((error: unknown) => error));
                    await vi.waitFor(() => expect(service.revision()).toBeGreaterThan(snapshot.revision));
                    expect([...retiring].some(child => children.has(child))).toBe(true);
                    allowTermination.resolve();
                    for (;;) {
                        const reply = await replyPromise;
                        if (reply.changed) {
                            expect(reply.summary.measurement?.status).not.toBe('failed');
                            if (reply.summary.measurement?.status === 'ready') break;
                            revision = reply.summary.revision;
                        }
                        replyPromise = watch(returning.signal, revision).then(MachineStorageWatchResultV1Schema.parse);
                    }
                    expect(restarted).toBe(true);
                    expect(overlappingProcesses).toBe(false);
                }
                await watches[1];
            }
            controller.abort();
            await expect.poll(() => settled, { timeout: 4_000 }).toBe(true);
            await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
            expect(children.size).toBe(0);
            await expect.poll(() => socketClosed).toBe(true);
        } finally {
            allowTermination.resolve();
            controller.abort();
            for (const watcher of watchControllers) watcher.abort();
            returning.abort();
            await Promise.allSettled([...children].map(child => child.terminateTree()));
            remote.closeAllConnections();
            remote.close();
            await refresh;
            await Promise.all(watches);
            service.dispose();
        }
    }, 15_000);

    it.each(['direct', 'delegated Exec'] as const)('reports a local squash match to Storage when the patch exceeds the SCM capture budget (%s)', async mode => {
        const f = await fixture();
        const feature = join(f.first, 'feature.txt');
        const firstPart = 'first patch line\n'.repeat(1_000);
        await writeFile(feature, firstPart);
        git(f.first, 'add', 'feature.txt');
        git(f.first, 'commit', '-m', 'first feature part');
        await writeFile(feature, firstPart + 'second patch line\n');
        git(f.first, 'commit', '-am', 'second feature part');
        git(f.root, 'merge', '--squash', 'first');
        git(f.root, 'commit', '-m', 'squash first');
        git(f.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(f.root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
        await writeFile(join(f.second, 'feature.txt'), firstPart + 'different patch line\n');
        git(f.second, 'add', 'feature.txt');
        git(f.second, 'commit', '-m', 'near miss');
        const captureBudget = 4_096;
        expect(Buffer.byteLength(git(f.root, 'log', '-1', '-p'))).toBeGreaterThan(captureBudget);

        const registry = createScmBackendRegistry([f.backend]);
        vi.stubEnv('HAPPIER_SCM_MAX_OUTPUT_BYTES', String(captureBudget));
        const runner = mode === 'delegated Exec' ? createHostScmCommandRunner({
            agentIsolation: { read: () => ({ enabled: false, status: { kind: 'effective', platform: 'linux',
                agentUser: 'happier-agent' }, workspaceRoots: [] }) },
            isCurrent: () => true,
        }) : undefined;
        const worktrees = await runWithScmCommandRunner(runner, () => readStorageWorktrees({ cwds: [f.root], registry }));

        expect(worktrees.find(worktree => canonicalAbsolutePathsEqual(worktree.path, f.first))?.facts).toMatchObject({
            mergedIntoDefault: true, mergedByPatchId: true, mergeStatus: 'merged_patch_id',
        });
        expect(worktrees.find(worktree => canonicalAbsolutePathsEqual(worktree.path, f.second))?.facts).toMatchObject({
            mergedIntoDefault: false, mergedByPatchId: false, mergeStatus: 'unmerged',
        });
        const main = worktrees.find(worktree => canonicalAbsolutePathsEqual(worktree.path, f.root));
        expect(main?.facts?.retention?.losses?.unpushedBranches).toEqual([
            { name: 'first', ahead: 2, mergedByPatchId: true },
            { name: 'second', ahead: 1 },
        ]);
    });

    it('binds the maintenance idle requirement to both current and recovered SCM owner adapters', async () => {
        const f = await fixture();
        const registry = createScmBackendRegistry([f.backend]);
        const catalog = createStorageCategoryCatalog({
            happyHomeDir: join(f.root, 'home'), activeServerDir: join(f.root, 'server'), tempRoot: join(f.root, 'tmp'),
            scmRegistry: registry,
            readWorktrees: () => readStorageWorktrees({ cwds: [f.root], registry }),
            worktreeOperations: createStorageWorktreeOperations({ happyHomeDir: join(f.root, 'home'), registry }),
        });
        const item = (await catalog.discover()).find(value => value.path === f.first);
        if (!item) throw new Error('Expected registered worktree');
        const adapter = await catalog.resolveAdapter(item);
        expect(adapter.requiresIdle).toBe(true);
        expect((await catalog.adapterForEntry('worktrees', adapter.ownerData)).requiresIdle).toBe(true);
    });

    it('stays busy across active and queued native mutations, then notifies idle without interrupting either', async () => {
        const f = await fixture();
        const firstEntered = deferred(); const releaseFirst = deferred();
        const secondEntered = deferred(); const releaseSecond = deferred();
        const observed: boolean[] = [];
        const unsubscribe = scmWorktreeMutationActivity.subscribe(() => observed.push(scmWorktreeMutationActivity.isIdle()));
        const unsubscribeBrokenObserver = scmWorktreeMutationActivity.subscribe(() => { throw new Error('observer failed'); });
        const retiring = f.backend.worktreeRetire!({ context: { ...f.context,
            beforeFilesystemMutation: async () => { firstEntered.resolve(); await releaseFirst.promise; },
        }, request: { worktreePath: f.first, targetPath: f.payload, entryId: 'entry' } });
        let removing: ReturnType<typeof f.backend.worktreeRemove> | undefined;
        try {
            await firstEntered.promise;
            expect(scmWorktreeMutationActivity.isIdle()).toBe(false);
            removing = f.backend.worktreeRemove({ context: { ...f.context,
                beforeFilesystemMutation: async () => { secondEntered.resolve(); await releaseSecond.promise; },
            }, request: { worktreePath: f.second, confirmed: true, authorizationToken: 'remove-worktree' } });
            releaseFirst.resolve();
            expect(await retiring).toMatchObject({ success: true });
            await secondEntered.promise;
            expect(scmWorktreeMutationActivity.isIdle()).toBe(false);
            expect(observed).not.toContain(true);
            releaseSecond.resolve();
            expect(await removing).toMatchObject({ success: true });
            expect(scmWorktreeMutationActivity.isIdle()).toBe(true);
            expect(observed).toEqual([false, true]);
            expect(git(f.root, 'worktree', 'list', '--porcelain')).toContain('locked happier-trash:entry');
            expect(git(f.root, 'show-ref', '--verify', 'refs/heads/second')).toContain('refs/heads/second');
        } finally {
            releaseFirst.resolve(); releaseSecond.resolve();
            await Promise.allSettled([retiring, ...(removing ? [removing] : [])]);
            unsubscribe(); unsubscribeBrokenObserver();
        }
    });

    it('observes native create, prune and reinstate lifetimes and becomes idle after a rejected filesystem guard', async () => {
        const f = await fixture();
        const checkout = f.backend.workspaceIntegration!.createWorkspaceCheckout!({ context: f.context,
            workspaceCheckoutCreation: { kind: 'git_worktree', sourcePath: f.root, displayName: 'workspace-created', baseRef: 'main', branchMode: 'new' },
        });
        try {
            expect(scmWorktreeMutationActivity.isIdle()).toBe(false);
            expect(await checkout).toMatchObject({ created: true, branchName: 'workspace-created' });
        } finally { await checkout; }
        const created = f.backend.worktreeCreate({ context: f.context, request: { displayName: 'created', baseRef: 'main' } });
        try {
            expect(scmWorktreeMutationActivity.isIdle()).toBe(false);
            expect(await created).toMatchObject({ success: true });
        } finally { await created; }
        const pruned = f.backend.worktreePrune({ context: f.context, request: {} });
        try {
            expect(scmWorktreeMutationActivity.isIdle()).toBe(false);
            expect(await pruned).toMatchObject({ success: true });
        } finally { await pruned; }
        expect(await f.backend.worktreeRetire!({ context: f.context,
            request: { worktreePath: f.first, targetPath: f.payload, entryId: 'entry' },
        })).toMatchObject({ success: true });
        const failure = new Error('changed since review');
        await expect(f.backend.worktreeReinstate!({ context: { ...f.context, beforeFilesystemMutation: async () => {
            expect(scmWorktreeMutationActivity.isIdle()).toBe(false);
            throw failure;
        } }, request: { worktreePath: f.payload, targetPath: f.first, entryId: 'entry' } })).rejects.toBe(failure);
        expect(scmWorktreeMutationActivity.isIdle()).toBe(true);
        expect(git(f.root, 'worktree', 'list', '--porcelain')).toContain('locked happier-trash:entry');
        expect(await f.backend.worktreeReinstate!({ context: f.context,
            request: { worktreePath: f.payload, targetPath: f.first, entryId: 'entry' },
        })).toMatchObject({ success: true });
        expect(git(f.first, 'status', '--porcelain')).toBe('');
        expect(scmWorktreeMutationActivity.isIdle()).toBe(true);
    });
});
