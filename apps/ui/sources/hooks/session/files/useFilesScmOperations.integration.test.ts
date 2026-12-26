import * as React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react-test-renderer';

const {
    modalAlert,
    modalConfirm,
    modalPrompt,
    showScmCommitMessageEditorModal,
    invalidateFromMutationAndAwait,
    trackingCapture,
} = vi.hoisted(() => ({
    modalAlert: vi.fn(),
    modalConfirm: vi.fn(),
    modalPrompt: vi.fn(),
    showScmCommitMessageEditorModal: vi.fn(),
    invalidateFromMutationAndAwait: vi.fn(async () => {}),
    trackingCapture: vi.fn(),
}));

vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({
        spies: {
            alert: modalAlert,
            confirm: modalConfirm,
            prompt: modalPrompt,
        },
    }).module;
});

vi.mock('@/components/sessions/files/commit/showScmCommitMessageEditorModal', () => ({
    showScmCommitMessageEditorModal,
}));

vi.mock('@/scm/scmStatusSync', () => ({
    scmStatusSync: {
        invalidateFromMutationAndAwait,
    },
}));

vi.mock('@/track', () => ({
    tracking: {
        capture: trackingCapture,
    },
}));

import { renderHook } from '@/dev/testkit';
import { installScmHookActionHome } from '@/dev/testkit/harness/scmHookActionHome';
import { createGitSessionRpcHarness, git, initBareRemote, initRepo } from '@/sync/ops/__tests__/gitRepoHarness';
import { createSaplingSessionRpcHarness, initSaplingRepo, runSapling } from '@/sync/ops/__tests__/saplingRepoHarness';
import { normalizeWorkingSnapshotForUi } from '@/scm/scmRepositoryService';
import { SCM_OPERATION_ERROR_CODES } from '@happier-dev/protocol/scm/operationError';
import { ScmCommitCreateRequestSchema, ScmCommitCreateResponseSchema } from '@happier-dev/protocol/scm';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const actionHome = await installScmHookActionHome();
const { rpc: mockSessionRPC } = actionHome;
const { useFilesScmOperations } = await import('./useFilesScmOperations');
const { sessionScmStatusSnapshot } = await import('@/sync/ops');
const { projectManager } = await import('@/sync/runtime/orchestration/projectManager');
const { storage } = await import('@/sync/domains/state/storage');
afterEach(() => actionHome.stop());
afterAll(() => actionHome.dispose());

const initialStorageState = storage.getInitialState();

type HookProps = Parameters<typeof useFilesScmOperations>[0];

function mountHook(props: HookProps) {
    return renderHook((hookProps: HookProps) => useFilesScmOperations(hookProps), {
        initialProps: props,
    });
}

describe('useFilesScmOperations integration', () => {
    beforeEach(async () => {
        storage.setState(initialStorageState, true);
        projectManager.clear();
        await actionHome.start();
        // These cases exercise remote mechanics after the person has chosen how to confirm pushes.
        storage.getState().applySettingsLocal({ scmGitRepoPreferredBackend: 'git', scmRemoteConfirmPolicy: 'never' });
        modalAlert.mockReset();
        modalConfirm.mockReset();
        modalPrompt.mockReset();
        showScmCommitMessageEditorModal.mockReset();
        invalidateFromMutationAndAwait.mockReset();
        invalidateFromMutationAndAwait.mockImplementation(async () => {});
        trackingCapture.mockReset();
        modalConfirm.mockResolvedValue(true);
        modalPrompt.mockResolvedValue('feat: hook integration commit');
        showScmCommitMessageEditorModal.mockResolvedValue('feat: hook integration commit');
    });

    it('creates a commit then pushes successfully against a real remote', async () => {
        const remote = mkdtempSync(join(tmpdir(), 'happier-ui-hook-remote-'));
        initBareRemote(remote);

        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-workspace-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        git(workspace, ['add', 'a.txt']);
        git(workspace, ['commit', '-m', 'base']);
        git(workspace, ['remote', 'add', 'origin', remote]);
        const branch = git(workspace, ['rev-parse', '--abbrev-ref', 'HEAD']);
        git(workspace, ['push', '-u', 'origin', branch]);

        writeFileSync(join(workspace, 'a.txt'), 'base\nupdate\n');
        git(workspace, ['add', 'a.txt']);

        const sessionId = 'session-hook-1';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const loadCommitHistory = vi.fn(async () => {});

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData,
            loadCommitHistory,
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(git(workspace, ['log', '-1', '--pretty=%s'])).toBe('feat: hook integration commit');

        const localHeadAfterCommit = git(workspace, ['rev-parse', 'HEAD']);
        expect(git(workspace, ['rev-parse', `origin/${branch}`])).not.toBe(localHeadAfterCommit);

        await act(async () => {
            await hook.getCurrent().runRemoteOperation('push');
        });

        expect(git(workspace, ['rev-parse', `origin/${branch}`])).toBe(localHeadAfterCommit);
        expect(invalidateFromMutationAndAwait).toHaveBeenCalledTimes(1);
        expect(loadCommitHistory).toHaveBeenNthCalledWith(1, { reset: true });
        expect(loadCommitHistory).toHaveBeenNthCalledWith(2, { reset: true });
        expect(refreshScmData).toHaveBeenCalledTimes(1);
        expect(modalConfirm).not.toHaveBeenCalled();
        expect(modalAlert).not.toHaveBeenCalled();

        const operationLog = storage.getState().getSessionProjectScmOperationLog(sessionId);
        expect(operationLog.some((entry) => entry.operation === 'commit' && entry.status === 'success')).toBe(true);
        expect(operationLog.some((entry) => entry.operation === 'push' && entry.status === 'success')).toBe(true);

        await hook.unmount();
    });

    it('creates a commit from an explicit draft message without opening the modal editor', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-draftcommit-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        git(workspace, ['add', 'a.txt']);
        git(workspace, ['commit', '-m', 'base']);

        writeFileSync(join(workspace, 'a.txt'), 'base\nupdate\n');
        git(workspace, ['add', 'a.txt']);

        const sessionId = 'session-hook-draft-1';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const loadCommitHistory = vi.fn(async () => {});

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData,
            loadCommitHistory,
        });

        await act(async () => {
            const current = hook.getCurrent();
            await current.createCommitFromMessage('feat: draft commit');
        });

        expect(git(workspace, ['log', '-1', '--pretty=%s'])).toBe('feat: draft commit');
        expect(showScmCommitMessageEditorModal).not.toHaveBeenCalled();
        expect(modalAlert).not.toHaveBeenCalled();
        expect(invalidateFromMutationAndAwait).not.toHaveBeenCalled();
        expect(loadCommitHistory).toHaveBeenCalledWith({ reset: true });
        expect(refreshScmData).toHaveBeenCalledTimes(1);

        await hook.unmount();
    });

    it('does not auto-run commit message generation when opening commit editor (Generate must be explicit)', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-commitgen-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        git(workspace, ['add', 'a.txt']);
        git(workspace, ['commit', '-m', 'base']);

        writeFileSync(join(workspace, 'a.txt'), 'base\nupdate\n');
        git(workspace, ['add', 'a.txt']);

        const sessionId = 'session-hook-commitgen';
        actionHome.publishCheckout(sessionId, workspace);
        storage.getState().applySettingsLocal({
            scmCommitMessageGeneratorEnabled: true,
            scmCommitMessageGeneratorBackendId: 'claude',
        });

        const gitHarness = createGitSessionRpcHarness(workspace);
        mockSessionRPC.mockImplementation(async (sid: string, method: string, request: unknown) => {
            return await gitHarness(sid, method, request);
        });

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        showScmCommitMessageEditorModal.mockResolvedValue('chore: typed commit message');

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(mockSessionRPC.mock.calls.some((call) => call[1] === SESSION_RPC_METHODS.EXECUTION_RUN_START)).toBe(false);
        expect(git(workspace, ['log', '-1', '--pretty=%s'])).toBe('chore: typed commit message');

        await hook.unmount();
    });

    it('creates an atomic commit from pending changes without touching live index staging', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-commit-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        git(workspace, ['add', 'a.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base\natomic\n');

        const sessionId = 'session-hook-atomic-1';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const loadCommitHistory = vi.fn(async () => {});

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData,
            loadCommitHistory,
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        const commitCall = mockSessionRPC.mock.calls.find((call) => call[1] === RPC_METHODS.SCM_COMMIT_CREATE);
        expect(ScmCommitCreateRequestSchema.parse(commitCall?.[2]).scope).toEqual({ kind: 'all-pending' });
        expect(git(workspace, ['log', '-1', '--pretty=%s'])).toBe('feat: hook integration commit');
        expect(git(workspace, ['show', '--pretty=', '--name-only', 'HEAD'])).toContain('a.txt');
        expect(git(workspace, ['diff', '--name-only'])).toBe('');
        expect(modalAlert).not.toHaveBeenCalled();

        await hook.unmount();
    });

    it('creates all-pending atomic commit with unstaged, pre-staged, and untracked changes', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-commit-mixed-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\n');
        git(workspace, ['add', 'a.txt', 'b.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\nnext-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\nnext-b\n');
        writeFileSync(join(workspace, 'c.txt'), 'new-c\n');
        git(workspace, ['add', 'b.txt']);

        const sessionId = 'session-hook-atomic-mixed';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        const commitCall = mockSessionRPC.mock.calls.find((call) => call[1] === RPC_METHODS.SCM_COMMIT_CREATE);
        expect(ScmCommitCreateRequestSchema.parse(commitCall?.[2]).scope).toEqual({ kind: 'all-pending' });

        const committedPaths = git(workspace, ['show', '--pretty=', '--name-only', 'HEAD'])
            .split('\n')
            .map((path) => path.trim())
            .filter(Boolean)
            .sort();
        expect(committedPaths).toEqual(['a.txt', 'b.txt', 'c.txt']);
        expect(git(workspace, ['diff', '--name-only'])).toBe('');
        expect(git(workspace, ['diff', '--cached', '--name-only'])).toBe('');

        await hook.unmount();
    });

    it('creates a path-scoped atomic commit when commit selection paths are present', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-selection-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\n');
        git(workspace, ['add', 'a.txt', 'b.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\nchanged-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\nchanged-b\n');

        const sessionId = 'session-hook-atomic-selection';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        storage.getState().markSessionProjectScmCommitSelectionPaths(sessionId, ['a.txt']);

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        const commitCall = mockSessionRPC.mock.calls.find((call) => call[1] === RPC_METHODS.SCM_COMMIT_CREATE);
        expect(ScmCommitCreateRequestSchema.parse(commitCall?.[2]).scope).toEqual({ kind: 'paths', include: ['a.txt'] });
        expect(git(workspace, ['show', '--pretty=', '--name-only', 'HEAD'])).toBe('a.txt');
        expect(git(workspace, ['diff', '--name-only'])).toBe('b.txt');
        expect(storage.getState().getSessionProjectScmCommitSelectionPaths(sessionId)).toEqual([]);

        await hook.unmount();
    });

    it('creates path-scoped atomic commit without consuming unrelated pre-staged repository state', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-selection-prestaged-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\n');
        git(workspace, ['add', 'a.txt', 'b.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\nchanged-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\nchanged-b\n');
        git(workspace, ['add', 'b.txt']);

        const sessionId = 'session-hook-atomic-selection-prestaged';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        storage.getState().markSessionProjectScmCommitSelectionPaths(sessionId, ['a.txt']);

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(git(workspace, ['show', '--pretty=', '--name-only', 'HEAD'])).toBe('a.txt');
        expect(git(workspace, ['diff', '--cached', '--name-only'])).toBe('b.txt');

        await hook.unmount();
    });

    it('keeps the created commit and offers to retry a failed refresh', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-selection-refresh-fail-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\n');
        git(workspace, ['add', 'a.txt', 'b.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\nchanged-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\nchanged-b\n');

        const sessionId = 'session-hook-atomic-selection-refresh-fail';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        storage.getState().markSessionProjectScmCommitSelectionPaths(sessionId, ['a.txt']);
        const refreshScmData = vi.fn(async () => {
            throw new Error('refresh failed');
        });

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData,
            loadCommitHistory: vi.fn(async () => {}),
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(git(workspace, ['show', '--pretty=', '--name-only', 'HEAD'])).toBe('a.txt');
        expect(storage.getState().getSessionProjectScmCommitSelectionPaths(sessionId)).toEqual([]);
        expect(modalAlert).not.toHaveBeenCalled();
        const log = storage.getState().getSessionProjectScmOperationLog(sessionId);
        expect(log.find(entry => entry.operation === 'refresh')).toMatchObject({
            status: 'failed',
            outcome: {
                kind: 'effect_applied_with_warning',
                errorCode: SCM_OPERATION_ERROR_CODES.REPOSITORY_REFRESH_FAILED,
                effect: { kind: 'commit', commitSha: git(workspace, ['rev-parse', 'HEAD']) },
                nextActions: [{ kind: 'refresh' }],
            },
        });

        await hook.unmount();
    });

    it('reports the created commit when its final index sync fails', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-selection-partial-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\n');
        git(workspace, ['add', 'a.txt', 'b.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\nchanged-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\nchanged-b\n');

        const sessionId = 'session-hook-atomic-selection-partial';
        actionHome.publishCheckout(sessionId, workspace);
        const gitHarness = createGitSessionRpcHarness(workspace);
        let createdCommitSha: string | undefined;
        mockSessionRPC.mockImplementation(async (rpcSessionId: string, method: string, request: unknown) => {
            const response = await gitHarness(rpcSessionId, method, request);
            if (method !== RPC_METHODS.SCM_COMMIT_CREATE) return response;
            const commit = ScmCommitCreateResponseSchema.parse(response);
            expect(commit).toMatchObject({ success: true, commitSha: expect.any(String) });
            createdCommitSha = commit.commitSha;
            return {
                success: false,
                errorCode: SCM_OPERATION_ERROR_CODES.INDEX_RECONCILIATION_FAILED,
                error: 'failed to synchronize live index from isolated index',
                commitSha: createdCommitSha,
            };
        });

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        storage.getState().markSessionProjectScmCommitSelectionPaths(sessionId, ['a.txt']);

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(modalAlert).not.toHaveBeenCalled();
        expect(storage.getState().getSessionProjectScmCommitSelectionPaths(sessionId)).toEqual([]);

        const operationLog = storage.getState().getSessionProjectScmOperationLog(sessionId);
        const lastCommitOperation = operationLog.filter((entry) => entry.operation === 'commit').at(-1);
        expect(lastCommitOperation).toMatchObject({
            status: 'failed',
            outcome: {
                kind: 'effect_applied_with_warning',
                errorCode: SCM_OPERATION_ERROR_CODES.INDEX_RECONCILIATION_FAILED,
                effect: { kind: 'commit', commitSha: git(workspace, ['rev-parse', 'HEAD']) },
            },
        });
        expect(lastCommitOperation?.detail).toContain('failed to synchronize live index');
        expect(git(workspace, ['show', '--pretty=', '--name-only', 'HEAD'])).toBe('a.txt');

        await hook.unmount();
    });

    it('creates an atomic commit from virtual line-selection patches', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-patch-selection-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        git(workspace, ['add', 'a.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base\nline-one\nline-two\n');

        const sessionId = 'session-hook-atomic-patch-selection';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        storage.getState().upsertSessionProjectScmCommitSelectionPatch(sessionId, {
            path: 'a.txt',
            patch: [
                'diff --git a/a.txt b/a.txt',
                'index df967b9..9f0e218 100644',
                '--- a/a.txt',
                '+++ b/a.txt',
                '@@ -1 +1,2 @@',
                ' base',
                '+line-one',
                '',
            ].join('\n'),
        });
        expect(storage.getState().getSessionProjectScmCommitSelectionPatches(sessionId)).toMatchObject([{ path: 'a.txt' }]);

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        const commitCall = mockSessionRPC.mock.calls.find((call) => call[1] === RPC_METHODS.SCM_COMMIT_CREATE);
        expect(ScmCommitCreateRequestSchema.parse(commitCall?.[2]).patches).toEqual([
            expect.objectContaining({ path: 'a.txt' }),
        ]);
        expect(git(workspace, ['show', '--pretty=', 'HEAD'])).toContain('+line-one');
        expect(git(workspace, ['show', '--pretty=', 'HEAD'])).not.toContain('+line-two');
        expect(storage.getState().getSessionProjectScmCommitSelectionPatches(sessionId)).toEqual([]);

        await hook.unmount();
    });

    it('creates atomic patch commit without consuming unrelated pre-staged repository state', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-atomic-patch-prestaged-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\n');
        git(workspace, ['add', 'a.txt', 'b.txt']);
        git(workspace, ['commit', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base\nline-one\nline-two\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\nline-b\n');
        git(workspace, ['add', 'b.txt']);

        const sessionId = 'session-hook-atomic-patch-selection-prestaged';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        storage.getState().upsertSessionProjectScmCommitSelectionPatch(sessionId, {
            path: 'a.txt',
            patch: [
                'diff --git a/a.txt b/a.txt',
                'index df967b9..9f0e218 100644',
                '--- a/a.txt',
                '+++ b/a.txt',
                '@@ -1 +1,2 @@',
                ' base',
                '+line-one',
                '',
            ].join('\n'),
        });
        expect(storage.getState().getSessionProjectScmCommitSelectionPatches(sessionId)).toMatchObject([{ path: 'a.txt' }]);

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(git(workspace, ['show', '--pretty=', '--name-only', 'HEAD'])).toBe('a.txt');
        expect(git(workspace, ['show', '--pretty=', 'HEAD'])).toContain('+line-one');
        expect(git(workspace, ['show', '--pretty=', 'HEAD'])).not.toContain('+line-two');
        expect(git(workspace, ['diff', '--cached', '--name-only'])).toBe('b.txt');

        await hook.unmount();
    });

    it('fetches remote updates and refreshes repository data', async () => {
        const remote = mkdtempSync(join(tmpdir(), 'happier-ui-hook-fetch-remote-'));
        initBareRemote(remote);

        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-fetch-workspace-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        git(workspace, ['add', 'a.txt']);
        git(workspace, ['commit', '-m', 'base']);
        git(workspace, ['remote', 'add', 'origin', remote]);
        const branch = git(workspace, ['rev-parse', '--abbrev-ref', 'HEAD']);
        git(workspace, ['push', '-u', 'origin', branch]);

        const other = mkdtempSync(join(tmpdir(), 'happier-ui-hook-fetch-other-'));
        git(other, ['clone', remote, '.']);
        git(other, ['config', 'user.email', 'other@example.com']);
        git(other, ['config', 'user.name', 'Other User']);
        writeFileSync(join(other, 'remote.txt'), 'remote\n');
        git(other, ['add', 'remote.txt']);
        git(other, ['commit', '-m', 'remote update']);
        git(other, ['push', 'origin', branch]);
        const remoteHead = git(other, ['rev-parse', 'HEAD']);

        const sessionId = 'session-hook-2';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const loadCommitHistory = vi.fn(async () => {});

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData,
            loadCommitHistory,
        });

        await act(async () => {
            await hook.getCurrent().runRemoteOperation('fetch');
        });

        expect(git(workspace, ['rev-parse', `origin/${branch}`])).toBe(remoteHead);
        expect(refreshScmData).toHaveBeenCalledTimes(1);
        expect(loadCommitHistory).not.toHaveBeenCalled();
        expect(invalidateFromMutationAndAwait).not.toHaveBeenCalled();
        expect(modalConfirm).not.toHaveBeenCalled();
        expect(modalAlert).not.toHaveBeenCalled();

        const operationLog = storage.getState().getSessionProjectScmOperationLog(sessionId);
        expect(operationLog.some((entry) => entry.operation === 'fetch' && entry.status === 'success')).toBe(true);

        await hook.unmount();
    });

    it('offers fetch in the Git outcome after non-fast-forward push rejection', async () => {
        const remote = mkdtempSync(join(tmpdir(), 'happier-ui-hook-push-rejected-remote-'));
        initBareRemote(remote);

        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-push-rejected-workspace-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'base.txt'), 'base\n');
        git(workspace, ['add', 'base.txt']);
        git(workspace, ['commit', '-m', 'base']);
        git(workspace, ['remote', 'add', 'origin', remote]);
        const branch = git(workspace, ['rev-parse', '--abbrev-ref', 'HEAD']);
        git(workspace, ['push', '-u', 'origin', branch]);

        writeFileSync(join(workspace, 'local.txt'), 'local\n');
        git(workspace, ['add', 'local.txt']);
        git(workspace, ['commit', '-m', 'local change']);

        const other = mkdtempSync(join(tmpdir(), 'happier-ui-hook-push-rejected-other-'));
        git(other, ['clone', remote, '.']);
        git(other, ['config', 'user.email', 'other@example.com']);
        git(other, ['config', 'user.name', 'Other User']);
        writeFileSync(join(other, 'remote.txt'), 'remote\n');
        git(other, ['add', 'remote.txt']);
        git(other, ['commit', '-m', 'remote change']);
        git(other, ['push', 'origin', branch]);
        const remoteHead = git(other, ['rev-parse', 'HEAD']);

        const sessionId = 'session-hook-3';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const loadCommitHistory = vi.fn(async () => {});

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData,
            loadCommitHistory,
        });

        await act(async () => {
            await hook.getCurrent().runRemoteOperation('push');
        });

        expect(modalConfirm).not.toHaveBeenCalled();
        expect(storage.getState().getSessionProjectScmOperationLog(sessionId).find(entry => entry.operation === 'push')).toMatchObject({
            status: 'failed',
            outcome: {
                kind: 'needs_input',
                errorCode: SCM_OPERATION_ERROR_CODES.REMOTE_NON_FAST_FORWARD,
                nextActions: [{ kind: 'choose_reconcile' }],
            },
        });
        await act(async () => {
            await hook.getCurrent().runRemoteOperation('fetch');
        });
        expect(refreshScmData).toHaveBeenCalledTimes(1);
        expect(loadCommitHistory).not.toHaveBeenCalled();
        expect(invalidateFromMutationAndAwait).not.toHaveBeenCalled();
        expect(git(workspace, ['rev-parse', `origin/${branch}`])).toBe(remoteHead);

        const operationLog = storage.getState().getSessionProjectScmOperationLog(sessionId);
        expect(operationLog.some((entry) => entry.operation === 'push' && entry.status === 'failed')).toBe(true);
        expect(operationLog.some((entry) => entry.operation === 'fetch' && entry.status === 'success')).toBe(true);

        await hook.unmount();
    });

    it('skips pull/push confirmation when remote confirm policy is never', async () => {
        const remote = mkdtempSync(join(tmpdir(), 'happier-ui-hook-confirm-never-remote-'));
        initBareRemote(remote);

        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-confirm-never-workspace-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base\n');
        git(workspace, ['add', 'a.txt']);
        git(workspace, ['commit', '-m', 'base']);
        git(workspace, ['remote', 'add', 'origin', remote]);
        const branch = git(workspace, ['rev-parse', '--abbrev-ref', 'HEAD']);
        git(workspace, ['push', '-u', 'origin', branch]);

        writeFileSync(join(workspace, 'ahead.txt'), 'ahead\n');
        git(workspace, ['add', 'ahead.txt']);
        git(workspace, ['commit', '-m', 'ahead']);

        const sessionId = 'session-hook-confirm-never';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
        });

        await act(async () => {
            await hook.getCurrent().runRemoteOperation('push');
        });

        expect(modalConfirm).not.toHaveBeenCalled();

        await hook.unmount();
    });

    it('auto-fetches after push rejection when push reject policy is auto_fetch', async () => {
        const remote = mkdtempSync(join(tmpdir(), 'happier-ui-hook-auto-fetch-remote-'));
        initBareRemote(remote);

        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-auto-fetch-workspace-'));
        initRepo(workspace);
        writeFileSync(join(workspace, 'base.txt'), 'base\n');
        git(workspace, ['add', 'base.txt']);
        git(workspace, ['commit', '-m', 'base']);
        git(workspace, ['remote', 'add', 'origin', remote]);
        const branch = git(workspace, ['rev-parse', '--abbrev-ref', 'HEAD']);
        git(workspace, ['push', '-u', 'origin', branch]);

        writeFileSync(join(workspace, 'local.txt'), 'local\n');
        git(workspace, ['add', 'local.txt']);
        git(workspace, ['commit', '-m', 'local change']);

        const other = mkdtempSync(join(tmpdir(), 'happier-ui-hook-auto-fetch-other-'));
        git(other, ['clone', remote, '.']);
        git(other, ['config', 'user.email', 'other@example.com']);
        git(other, ['config', 'user.name', 'Other User']);
        writeFileSync(join(other, 'remote.txt'), 'remote\n');
        git(other, ['add', 'remote.txt']);
        git(other, ['commit', '-m', 'remote change']);
        git(other, ['push', 'origin', branch]);
        const remoteHead = git(other, ['rev-parse', 'HEAD']);

        const sessionId = 'session-hook-auto-fetch';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createGitSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected git snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'auto_fetch',
            refreshScmData,
            loadCommitHistory: vi.fn(async () => {}),
        });

        await act(async () => {
            await hook.getCurrent().runRemoteOperation('push');
        });

        expect(modalConfirm).not.toHaveBeenCalled();
        expect(refreshScmData).toHaveBeenCalledTimes(1);
        expect(git(workspace, ['rev-parse', `origin/${branch}`])).toBe(remoteHead);

        await hook.unmount();
    });

    it('creates a commit through sapling backend and refreshes commit history', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-sapling-workspace-'));
        initSaplingRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'hello\n');

        const sessionId = 'session-hook-sapling-1';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createSaplingSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected sapling snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const loadCommitHistory = vi.fn(async () => {});

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData,
            loadCommitHistory,
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(runSapling(workspace, ['status', '--root-relative'])).toBe('');
        expect(invalidateFromMutationAndAwait).not.toHaveBeenCalled();
        expect(loadCommitHistory).toHaveBeenCalledWith({ reset: true });
        expect(refreshScmData).toHaveBeenCalledTimes(1);
        expect(modalAlert).not.toHaveBeenCalled();

        const operationLog = storage.getState().getSessionProjectScmOperationLog(sessionId);
        expect(operationLog.some((entry) => entry.operation === 'commit' && entry.status === 'success')).toBe(true);

        await hook.unmount();
    });

    it('creates a path-scoped atomic commit through sapling backend when selection paths exist', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-sapling-selection-workspace-'));
        initSaplingRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\n');
        runSapling(workspace, ['commit', '-A', '-m', 'base']);
        writeFileSync(join(workspace, 'a.txt'), 'base-a\nnext-a\n');
        writeFileSync(join(workspace, 'b.txt'), 'base-b\nnext-b\n');

        const sessionId = 'session-hook-sapling-selection';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createSaplingSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected sapling snapshot');
        }

        storage.getState().markSessionProjectScmCommitSelectionPaths(sessionId, ['a.txt']);

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        const commitCall = mockSessionRPC.mock.calls.find((call) => call[1] === RPC_METHODS.SCM_COMMIT_CREATE);
        expect(ScmCommitCreateRequestSchema.parse(commitCall?.[2]).scope).toEqual({ kind: 'paths', include: ['a.txt'] });
        expect(runSapling(workspace, ['status', '--root-relative'])).toContain('M b.txt');
        expect(storage.getState().getSessionProjectScmCommitSelectionPaths(sessionId)).toEqual([]);

        await hook.unmount();
    });

    it('creates a directory-scoped atomic commit through sapling backend when selection paths contain folders', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-sapling-dir-selection-workspace-'));
        initSaplingRepo(workspace);
        mkdirSync(join(workspace, 'src'), { recursive: true });
        mkdirSync(join(workspace, 'docs'), { recursive: true });
        writeFileSync(join(workspace, 'src', 'b.txt'), 'base\n');
        writeFileSync(join(workspace, 'docs', 'c.txt'), 'base\n');
        runSapling(workspace, ['commit', '-A', '-m', 'base']);
        writeFileSync(join(workspace, 'src', 'b.txt'), 'base\nnext-src\n');
        writeFileSync(join(workspace, 'docs', 'c.txt'), 'base\nnext-docs\n');

        const sessionId = 'session-hook-sapling-dir-selection';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createSaplingSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected sapling snapshot');
        }

        storage.getState().markSessionProjectScmCommitSelectionPaths(sessionId, ['src']);

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'atomic',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData: vi.fn(async () => {}),
            loadCommitHistory: vi.fn(async () => {}),
        });

        await act(async () => {
            await hook.getCurrent().createCommit();
        });

        expect(runSapling(workspace, ['status', '--root-relative'])).toContain('M docs/c.txt');
        expect(storage.getState().getSessionProjectScmCommitSelectionPaths(sessionId)).toEqual([]);

        await hook.unmount();
    });

    it('refuses push for a Sapling checkout without push capability before invoking the daemon', async () => {
        const workspace = mkdtempSync(join(tmpdir(), 'happier-ui-hook-sapling-push-'));
        initSaplingRepo(workspace);
        writeFileSync(join(workspace, 'a.txt'), 'hello\n');
        runSapling(workspace, ['commit', '-A', '-m', 'init']);

        const sessionId = 'session-hook-sapling-2';
        actionHome.publishCheckout(sessionId, workspace);
        mockSessionRPC.mockImplementation(createSaplingSessionRpcHarness(workspace));

        const snapshotResponse = await sessionScmStatusSnapshot(sessionId, {});
        expect(snapshotResponse.success).toBe(true);
        if (!snapshotResponse.success || !snapshotResponse.snapshot) {
            throw new Error('expected sapling snapshot');
        }

        const refreshScmData = vi.fn(async () => {});
        const loadCommitHistory = vi.fn(async () => {});

        const hook = await mountHook({
            sessionId,
            sessionPath: workspace,
            scmSnapshot: normalizeWorkingSnapshotForUi(snapshotResponse.snapshot, `local:${workspace}`),
            scmWriteEnabled: true,
            scmCommitStrategy: 'git_staging',
            scmPushRejectPolicy: 'prompt_fetch',
            refreshScmData,
            loadCommitHistory,
        });

        await act(async () => {
            await hook.getCurrent().runRemoteOperation('push');
        });

        expect(modalAlert).toHaveBeenCalledTimes(1);
        expect(modalAlert.mock.calls[0]?.[1]).toBe('This operation is not supported by the active source control backend.');
        expect(mockSessionRPC.mock.calls.some(([, method]) => method === RPC_METHODS.SCM_REMOTE_PUSH)).toBe(false);
        expect(modalConfirm).not.toHaveBeenCalled();
        expect(refreshScmData).not.toHaveBeenCalled();
        expect(loadCommitHistory).not.toHaveBeenCalled();

        const operationLog = storage.getState().getSessionProjectScmOperationLog(sessionId);
        expect(operationLog.some((entry) => entry.operation === 'push')).toBe(false);

        await hook.unmount();
    });
});
