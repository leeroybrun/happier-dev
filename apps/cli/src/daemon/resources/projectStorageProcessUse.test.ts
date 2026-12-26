import * as childProcess from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProcessCustodyFixture } from '@/testkit/processCustodyFixture';
import { createProcessOwnershipRuntime } from '@/daemon/processes/ownership/processOwnershipRuntime';
import { createActivityLog } from '@/daemon/guard/activityLog';
import { createMachineResourceSummary } from '@/daemon/resources/machineResourceSummary';
import { createMachineVitalsSampler } from '@/daemon/vitals/createMachineVitalsSampler';
import { createMinuteHistoryStore } from '@/daemon/vitals/history/minuteHistoryStore';
import { createStorageService } from '@/storage/storageService';
import { projectStorageProcessUse } from './projectStorageProcessUse';
import { createStoragePolicyFixture } from '@/storage/storagePolicy.testkit';
import { readLinuxProcFile } from '@/processes/census/linuxProcfs';
import type { ProcessOwnerRef } from '@/daemon/processes/ownership/types';
import { createGitScmBackendRuntimeRegistration } from '../../../../../packages/plugins/scm-git/src/backend';
import { createRegisteredScmBackendAdapter } from '@/scm/pluginBackends/registeredScmBackendAdapter';
import { createHostScmHostingProviderRuntimeServices } from '@/scm/hostingProviders/runtimeServices';
import { createScmBackendRegistry } from '@/scm/registry';
import { readStorageWorktrees } from './readStorageWorktrees';
import { createStorageWorktreeOperations } from '@/storage/worktrees/storageWorktreeOperations';
import { execFileWithDeadline } from '@happier-dev/cli-common/process';
import type { StorageWorktree } from '@/storage/categories/types';

// Child fixture processes run the actual test host executable; the custody fixture swaps execPath.
const testHostExecutable = process.execPath;
const execute = promisify(childProcess.execFile);
let scratch: string;
let disposeNative: (() => Promise<void>) | undefined;

describe.skipIf(process.platform !== 'linux' && process.platform !== 'darwin')('Storage in-use facts from the process ownership census', () => {
    beforeAll(async () => {
        scratch = await realpath(await mkdtemp(join(tmpdir(), 'happier-storage-process-use-')));
        disposeNative = await createProcessCustodyFixture({ repoRoot: resolve(__dirname, '../../../../..') });
    });
    afterAll(async () => {
        await disposeNative?.();
        if (scratch) await rm(scratch, { recursive: true, force: true });
    });

    it.each(process.platform === 'linux' ? ['same-principal', 'container', 'orphan', 'omitted', 'dirty', 'held'] : ['same-principal'])(
        'protects ordinary cwd descendants and refuses cleanup with unavailable %s evidence', async incompleteEvidence => {
        const home = join(scratch, incompleteEvidence, 'home');
        const server = join(home, 'servers', 'fixture');
        const ordinary = join(home, 'cache', 'ordinary');
        const repo = join(home, 'repository');
        const held = join(repo, '.dev', 'worktree', 'unused');
        const unregistered = join(repo, '.dev', 'worktree', 'ordinary');
        await mkdir(ordinary, { recursive: true });
        await mkdir(repo, { recursive: true });
        await mkdir(server, { recursive: true });
        await writeFile(join(ordinary, 'bytes'), Buffer.alloc(8192, 1));
        await execute('git', ['init', '-b', 'main', repo]);
        await writeFile(join(repo, 'bytes'), 'tracked input');
        await execute('git', ['-C', repo, 'add', 'bytes']);
        await execute('git', ['-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'fixture']);
        await execute('git', ['-C', repo, 'worktree', 'add', '-b', 'unused', held]);
        const remote = join(scratch, `remote-${incompleteEvidence}.git`);
        await execute('git', ['init', '--bare', '-b', 'main', remote]);
        await execute('git', ['-C', repo, 'remote', 'add', 'origin', remote]);
        await execute('git', ['-C', repo, 'push', '-u', 'origin', 'main']);
        // Leave the already-merged child branch without a tracking upstream.
        await execute('git', ['-C', repo, 'remote', 'set-head', 'origin', '-a']);
        await mkdir(unregistered);
        const registration = createGitScmBackendRuntimeRegistration();
        const registry = createScmBackendRegistry([createRegisteredScmBackendAdapter({ definition: { id: 'git', kind: 'git' },
            qualifiedId: 'happier.scm.git/git', executableDefinition: registration.runtime!, registration,
            hostingProviderRuntimeServices: createHostScmHostingProviderRuntimeServices({ contributes: {}, scmHostingProvidersById: new Map() }) })]);
        let ambientOwner: ProcessOwnerRef = { kind: 'happier' };
        let workspacePath: string | undefined;
        let rootPid: number | undefined;
        let enumerations = 0;
        let unreadableEnvironPid: number | undefined;
        let managedContainerActive = false;
        let omittedProcessActive = false;
        const censusPids = new Set([process.pid]);
        const foreignPid = 2_000_000_000;
        const omittedPid = foreignPid + 1;
        let latestWorktrees: readonly StorageWorktree[] = [];
        const ownership = createProcessOwnershipRuntime({ daemonScopeKey: 'fixture-scope', listRoots: snapshot => {
            const row = snapshot.rows.find(row => row.pid === (rootPid ?? ambient.pid));
            if (!row) return [];
            return [{ owner: ambientOwner, pid: row.pid, start: row.start, live: true,
                ownerCreatedAtMs: 0, workspacePath }, ...(managedContainerActive ? [{
                    owner: { kind: 'container' as const, serverId: 'server', machineId: 'machine', serviceId: 'production/web',
                        containerId: 'a'.repeat(64), composeProject: 'production', composeService: 'web' },
                    pid: row.pid, start: row.start, live: true, ownerCreatedAtMs: 0,
                    containment: { kind: 'linux_container' as const, prefix: '/fixture-container' },
                }] : [])];
        },
            // Observe only this fixture's real processes at the OS boundary.
            // Unrelated shared-host processes may have unreadable custody fields.
            censusDependencies: process.platform === 'linux' ? { linuxBoundary: {
                readFile: async (path, encoding) => {
                    if (path === `/proc/${omittedPid}/stat`) throw Object.assign(new Error('process identity denied'), { code: 'EACCES' });
                    if (path === `/proc/${foreignPid}/stat`) return `${foreignPid} (foreign) S 1 1 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 4096 1`;
                    if (path === `/proc/${foreignPid}/status`) return `Uid:\t${process.getuid?.() === 0 ? 1001 : 0}\n`;
                    if (path === `/proc/${unreadableEnvironPid}/environ`) throw Object.assign(new Error('same-principal environ denied'), { code: 'EACCES' });
                    if (managedContainerActive && path === `/proc/${ambient.pid}/cgroup`) return '0::/fixture-container\n';
                    if (path === `/proc/${foreignPid}/cgroup`) throw Object.assign(new Error('foreign cgroup denied'), { code: 'EACCES' });
                    return readLinuxProcFile(path, encoding);
                }, readlink,
                readdir: async path => {
                    const entries = await readdir(path);
                    if (path !== '/proc') return entries;
                    enumerations++;
                    return [...entries.filter(entry => censusPids.has(Number(entry))), String(foreignPid), ...(omittedProcessActive ? [String(omittedPid)] : [])];
                },
            } } : { execFile: (file, args, options) => execFileWithDeadline(file,
                args[0] === 'process-census' ? [...args, `--pids=${[...censusPids].join(',')}`] : args, options) },
        });
        const sampler = createMachineVitalsSampler({ readers: { read: async () => ({ state: 'unavailable', reason: 'helper_missing' }) },
            historyStore: await createMinuteHistoryStore({ directory: join(server, 'history') }) });
        const resourceSummary = createMachineResourceSummary({ sampler, readNearlyFull: () => null, onError: error => { throw error; } });
        const actor = { accountId: 'owner', kind: 'person' as const, custodianAccountId: 'owner', assertCurrent: async () => {}, assertCurrentAuthority: async () => {} };
        const service = createStorageService({ machineId: 'machine', custodianAccountId: 'owner', homeDir: scratch, scmRegistry: registry,
            activityLog: await createActivityLog({ activeServerDir: server, resourceSummary }),
            catalog: { happyHomeDir: home, activeServerDir: server, tempRoot: join(scratch, 'absent-temp'),
                readProjects: () => ({ status: 'ready', projects: [{ repositoryRoot: repo }] }),
                readWorktrees: async () => latestWorktrees = await readStorageWorktrees({ cwds: [repo], happyHomeDir: home, registry }),
                worktreeOperations: createStorageWorktreeOperations({ happyHomeDir: home, registry }),
                readInUsePaths: async () => projectStorageProcessUse(await ownership.readOwners({ freshness: 'shared' })) },
            resourcesPolicy: await createStoragePolicyFixture(),
            readVolumes: () => [{ id: 'fixture', label: 'Fixture', mount: scratch, totalBytes: 1_000_000, availableBytes: 500_000 }] });
        let holder: ReturnType<typeof childProcess.spawn> | undefined;
        const ambient = childProcess.spawn(testHostExecutable, ['-e', "process.send('ready'); setInterval(() => {}, 60_000);"],
            { cwd: home, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
        await once(ambient, 'message');
        censusPids.add(ambient.pid!);
        try {
            const ambientOwnership = await ownership.readOwners({ freshness: 'fresh' });
            expect(ambientOwnership.status === 'ok' && ambientOwnership.rows.find(row => row.pid === ambient.pid)?.level).toBe('proven');
            if (process.platform === 'linux') {
                expect(ambientOwnership.status === 'ok' && ambientOwnership.snapshot.partial)
                    .toContainEqual({ pid: foreignPid, missing: ['cgroup'] });
                expect(ambientOwnership.status === 'ok' && ambientOwnership.rows.find(row => row.pid === foreignPid)?.level).toBe('not_happier');
            }
            expect(projectStorageProcessUse(ambientOwnership).reliable).toBe(true);
            await service.refresh({ actor });
            const ordinaryItem = (await service.categoryList('caches')).items.find(item => item.path === ordinary)!;
            // Ordinary folders inside a live cwd remain in use; only a known
            // unused child worktree may be released from the parent's cwd.
            expect(ordinaryItem.verdict, JSON.stringify(ordinaryItem.reason)).toBe('keep');
            const worktrees = (await service.categoryList('worktrees')).items;
            expect(worktrees.find(item => item.path === unregistered)).toMatchObject({ verdict: 'keep' });
            const item = worktrees.find(item => item.path === held)!;
            expect(item.verdict, JSON.stringify({ reason: item.reason,
                worktree: latestWorktrees.find(worktree => worktree.path === held) })).toBe('safe');
            expect(latestWorktrees.find(worktree => worktree.path === held)).toMatchObject({
                facts: { upstream: null, mergedIntoDefault: true }, pullRequestState: null,
            });
            // Parent cwd exemptions apply to the SCM-proven child, including
            // terminal and Session workspaces, never its ordinary sibling.
            ambientOwner = { kind: 'terminal', terminalId: 'plain-terminal' };
            workspacePath = home;
            expect((await service.itemsCheck([{ itemId: item.itemId, path: held }], { actor })).items[0])
                .toMatchObject({ verdict: 'safe' });
            expect((await service.itemsCheck([{ itemId: ordinaryItem.itemId, path: ordinary }], { actor })).items[0])
                .toMatchObject({ verdict: 'keep' });
            workspacePath = undefined;
            const collected = await service.pileSet({ machineId: 'machine', add: [{ itemId: item.itemId, path: held }] }, { actor });
            holder = childProcess.spawn(testHostExecutable, ['-e', "process.send('ready'); setInterval(() => {}, 60_000);"],
                { cwd: held, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
            await once(holder, 'message');
            censusPids.add(holder.pid!);
            const owners = await ownership.readOwners({ freshness: 'fresh' });
            expect(owners.status === 'ok' && owners.rows.find(row => row.pid === holder!.pid)?.level).toBe('not_happier');

            const beforeReview = enumerations;
            const review = await service.itemsCheck(collected.items, { actor });
            expect(review.items[0]).toMatchObject({ verdict: 'keep' });
            expect(review.items[0]?.loses).toContainEqual({ code: 'in_use', detail: { path: held } });
            if (process.platform === 'linux') expect(enumerations - beforeReview).toBe(1);

            holder.kill('SIGKILL');
            await once(holder, 'exit');
            censusPids.delete(holder.pid!);
            holder = undefined;
            const released = await service.itemsCheck(collected.items, { actor });
            expect(released.items[0]).toMatchObject({ verdict: 'safe' });

            ambientOwner = { kind: 'session', sessionId: 'live-session' };
            workspacePath = home;
            const workspaceHeld = await service.itemsCheck(collected.items, { actor });
            expect(workspaceHeld.items[0]).toMatchObject({ verdict: 'safe' });
            expect((await service.itemsCheck([{ itemId: ordinaryItem.itemId, path: ordinary }], { actor })).items[0])
                .toMatchObject({ verdict: 'keep' });
            workspacePath = undefined;
            expect((await service.itemsCheck(collected.items, { actor })).items[0]).toMatchObject({ verdict: 'safe' });
            holder = childProcess.spawn(testHostExecutable, ['-e', "process.send('ready'); setInterval(() => {}, 60_000);"],
                { cwd: held, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
            await once(holder, 'message');
            censusPids.add(holder.pid!);
            rootPid = holder.pid;
            const sessionCwdHeld = await service.itemsCheck(collected.items, { actor });
            expect(sessionCwdHeld.items[0]).toMatchObject({ verdict: 'keep' });
            expect(sessionCwdHeld.items[0]?.loses).toContainEqual({ code: 'in_use', detail: { path: held, sessionId: 'live-session' } });
            holder.kill('SIGKILL'); await once(holder, 'exit'); censusPids.delete(holder.pid!); holder = undefined;
            // An explicit input file remains a real dependency even when the
            // process's workspace is only the parent of this candidate.
            holder = childProcess.spawn(testHostExecutable, ['-e', "process.send('ready'); setInterval(() => {}, 60_000);", join(held, 'bytes')],
                { cwd: home, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
            await once(holder, 'message');
            censusPids.add(holder.pid!);
            rootPid = holder.pid;
            workspacePath = home;
            const argumentHeld = await service.itemsCheck(collected.items, { actor });
            expect(argumentHeld.items[0]?.loses).toContainEqual({ code: 'in_use', detail: { path: join(held, 'bytes'), sessionId: 'live-session' } });
            holder.kill('SIGKILL'); await once(holder, 'exit'); censusPids.delete(holder.pid!); holder = undefined;
            rootPid = ambient.pid;
            workspacePath = home;
            let unusedChild = await service.itemsCheck(collected.items, { actor });
            expect(unusedChild.items[0]).toMatchObject({ verdict: 'safe' });
            const expectedHeldBytes = incompleteEvidence === 'dirty' ? 'dirty input' : 'tracked input';
            if (incompleteEvidence === 'dirty') {
                await writeFile(join(held, 'bytes'), expectedHeldBytes);
                unusedChild = await service.itemsCheck(collected.items, { actor });
                expect(unusedChild.items[0]).toMatchObject({ verdict: 'keep', reason: { code: 'changed_files' } });
            }
            if (incompleteEvidence === 'held') {
                holder = childProcess.spawn(testHostExecutable, ['-e', "process.send('ready'); setInterval(() => {}, 60_000);"],
                    { cwd: held, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
                await once(holder, 'message');
                censusPids.add(holder.pid!);
                expect((await service.itemsCheck(collected.items, { actor })).items[0])
                    .toMatchObject({ verdict: 'keep', reason: { code: 'in_use' } });
            }
            if (incompleteEvidence === 'orphan') {
                // Preserve the checkout bytes while removing only this fixture's
                // Git registration, so the real SCM owner discovers an orphan.
                await rm(join(repo, '.git', 'worktrees', 'unused'), { recursive: true });
                unusedChild = await service.itemsCheck(collected.items, { actor });
                expect(unusedChild.items[0]).toMatchObject({ verdict: 'caution', reason: { code: 'not_rebuildable' } });
            }
            if (process.platform === 'linux' && incompleteEvidence === 'same-principal') {
                // The exact child has no matching cwd/argument hold. Missing observations
                // must still survive ownership and projection into cleanup admission.
                holder = childProcess.spawn(testHostExecutable, ['-e', "process.send('ready'); setInterval(() => {}, 60_000);"],
                    { cwd: home, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
                await once(holder, 'message');
                censusPids.add(holder.pid!);
                expect((await service.itemsCheck(collected.items, { actor })).items[0]).toMatchObject({ verdict: 'safe' });
                unreadableEnvironPid = holder.pid;
                const unreadable = await ownership.readOwners({ freshness: 'fresh' });
                expect(unreadable.status === 'ok' && unreadable.rows.find(row => row.pid === holder!.pid)?.level).toBe('unknown');
                const unreadableUse = projectStorageProcessUse(unreadable);
                expect([...unreadableUse.paths, ...(unreadableUse.cwdPaths ?? [])]).not.toContain(held);
                const unreadableReview = await service.itemsCheck(collected.items, { actor });
                expect(unreadableReview.items[0]).toMatchObject({ verdict: 'check', reason: { code: 'facts_unavailable' } });
                expect((await service.deleteNow({ machineId: 'machine', items: unreadableReview.items.map(item => ({
                    ref: item.ref, expect: item.expect,
                })) }, { actor })).outcomes).toMatchObject([{ status: 'skipped', reason: { code: 'facts_unavailable' } }]);
                expect(await readFile(join(held, 'bytes'), 'utf8')).toBe(expectedHeldBytes);
                unreadableEnvironPid = undefined;
                expect((await service.itemsCheck(collected.items, { actor })).items[0]).toMatchObject({ verdict: 'safe' });
                holder.kill('SIGKILL'); await once(holder, 'exit'); censusPids.delete(holder.pid!); holder = undefined;
            }
            if (process.platform === 'linux' && incompleteEvidence !== 'same-principal') {
                // An unreadable cgroup cannot rule out membership in a managed
                // container merely because the process has another host UID.
                managedContainerActive = incompleteEvidence === 'container';
                omittedProcessActive = !managedContainerActive;
                const containerUnknown = await ownership.readOwners({ freshness: 'fresh' });
                const containerUse = projectStorageProcessUse(containerUnknown);
                const observedPaths = [...containerUse.paths, ...(containerUse.cwdPaths ?? [])];
                if (incompleteEvidence === 'held') expect(observedPaths).toContain(held);
                else expect(observedPaths).not.toContain(held);
                const containerReview = await service.itemsCheck(collected.items, { actor });
                expect(containerReview.items[0]).toMatchObject(incompleteEvidence === 'dirty'
                    ? { verdict: 'keep', reason: { code: 'changed_files' } }
                    : incompleteEvidence === 'held' ? { verdict: 'keep', reason: { code: 'in_use' } }
                    : { verdict: 'check', reason: { code: 'facts_unavailable' } });
                if (managedContainerActive) {
                    expect(containerUnknown.status === 'ok' && containerUnknown.rows.find(row => row.pid === foreignPid)?.level).toBe('unknown');
                } else {
                    expect(containerUnknown.status === 'ok' && containerUnknown.snapshot.partial)
                        .toContainEqual({ pid: omittedPid, missing: ['start'] });
                }
                expect((await service.deleteNow({ machineId: 'machine', items: containerReview.items.map(item => ({
                    ref: item.ref, expect: item.expect,
                })) }, { actor })).outcomes).toMatchObject([{ status: 'skipped', reason: { code: 'facts_unavailable' } }]);
                expect(await readFile(join(held, 'bytes'), 'utf8')).toBe(expectedHeldBytes);
                managedContainerActive = false;
                omittedProcessActive = false;
                expect((await service.itemsCheck(collected.items, { actor })).items[0])
                    .toMatchObject({ verdict: incompleteEvidence === 'orphan' ? 'caution' : incompleteEvidence === 'dirty' || incompleteEvidence === 'held' ? 'keep' : 'safe' });
            }
            if (holder) {
                holder.kill('SIGKILL'); await once(holder, 'exit'); censusPids.delete(holder.pid!); holder = undefined;
            }
            const removed = await service.deleteNow({ machineId: 'machine', items: unusedChild.items.map(item => ({
                ref: item.ref, expect: item.expect,
            })) }, { actor });
            expect(removed.outcomes).toEqual([{ itemId: item.itemId, status: 'deleted' }]);
            expect(await readFile(join(ordinary, 'bytes'))).toEqual(Buffer.alloc(8192, 1));
        } finally {
            holder?.kill('SIGKILL');
            ambient.kill('SIGKILL');
            await once(ambient, 'exit');
            service.dispose(); resourceSummary.stop(); await sampler.stop();
        }
    });
});

// Constructed census observations exercise the real ownership resolver; no internal owner is mocked.
describe('Storage process census scope', () => {
    it('preserves unknown ownership and incomplete same-principal observations while excluding proven foreign processes', async () => {
        const ownership = createProcessOwnershipRuntime({ daemonScopeKey: 'fixture-scope', platform: 'linux', listRoots: () => [] });
        const self = { pid: process.pid, ppid: null, start: { startTimeMs: 1 },
            principal: { kind: 'uid' as const, value: '1000' }, name: 'daemon', memory: null, cpuTimeUs: null };
        const target = { ...self, pid: process.pid + 1, name: 'target' };
        // Same-UID PR_SET_DUMPABLE=0 host processes (e.g. Chromium, ssh-agent) cannot expose cwd/exe/environ.
        const nonDumpable = await ownership.resolveSnapshot({ status: 'ok', capturedAtMs: 1,
            rows: [self, target], partial: [{ pid: target.pid, missing: ['cwd', 'exe', 'environ'] }] });
        expect(projectStorageProcessUse(nonDumpable).reliable).toBe(false);
        // Unidentified principal still fails closed.
        const unidentified = await ownership.resolveSnapshot({ status: 'ok', capturedAtMs: 1,
            rows: [self, { ...target, principal: null }], partial: [{ pid: target.pid, missing: ['environ', 'cwd'] }] });
        expect(projectStorageProcessUse(unidentified).reliable).toBe(false);
        const omitted = await ownership.resolveSnapshot({ status: 'ok', capturedAtMs: 1,
            rows: [self], partial: [{ pid: target.pid, missing: ['start'] }] });
        expect(projectStorageProcessUse(omitted).reliable).toBe(false);
        const container = createProcessOwnershipRuntime({ daemonScopeKey: 'fixture-scope', platform: 'linux', listRoots: () => [{
            owner: { kind: 'container', serverId: 'server', machineId: 'machine', serviceId: 'production/web', containerId: 'a'.repeat(64), composeProject: 'production', composeService: 'web' },
            pid: target.pid, start: target.start, live: true, ownerCreatedAtMs: 0,
            containment: { kind: 'linux_container', prefix: '/container' },
        }] });
        const relevant = await container.resolveSnapshot({ status: 'ok', capturedAtMs: 1,
            rows: [self, { ...target, principal: { kind: 'uid', value: '2000' }, cgroup: '/container' }],
            partial: [{ pid: target.pid, missing: ['cwd'] }] });
        expect(relevant.status === 'ok' && relevant.rows.find(row => row.pid === target.pid)?.level).toBe('proven');
        expect(projectStorageProcessUse(relevant).reliable).toBe(false);
    });
});
