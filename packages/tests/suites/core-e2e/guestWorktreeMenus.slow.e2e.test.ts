import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { act, ModalProvider, projectSetupStorage, renderScreen } from '@happier-tests/ui-action-client';
import { createScmCapabilities, type ScmWorkingSnapshot } from '@happier-dev/protocol/scm';
import React from 'react';
import { SCM_WORKTREE_REMOVE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/scmActionIdsV1';
import { ActionOperationListV1ResponseSchema } from '@happier-dev/protocol/actions/operations/v1';
import { OpenProjectResultV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { expect, it, vi } from 'vitest';

import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { createRunDirs } from '../../src/testkit/runDir';
import { addFriend, setUsername } from '../../src/testkit/socialFriends';
import { waitFor } from '../../src/testkit/timing';
import { execGit, initGitRepo } from '../../src/testkit/uiE2e/gitRepoFixtures';

it('removes worktrees from the App for the custodian and an encrypted Full guest', async () => {
    const run = createRunDirs({ runLabel: 'core' });
    const home = await startProjectDaemonFixture({
        testDir: run.testDir(`guest-worktree-${randomUUID()}`),
        personActionSurface: 'coreAction',
        dbProvider: 'sqlite',
        serverEnv: { HAPPIER_FEATURE_SOCIAL_FRIENDS__ENABLED: '1', HAPPIER_FEATURE_SOCIAL_FRIENDS__ALLOW_USERNAME: '1' },
    });
    try {
        const owner = await home.createAccount('ada');
        const guest = await home.createAccount('ben');
        const machine = await home.enrollDaemon(owner);
        const ownerId = readAccountIdFromToken(owner.credentials.token);
        const guestId = readAccountIdFromToken(guest.credentials.token);
        if (!ownerId || !guestId) throw new Error('Missing fixture Account IDs');
        const baseUrl = home.server.baseUrl;
        await setUsername(baseUrl, owner.credentials.token, 'worktree_owner');
        await setUsername(baseUrl, guest.credentials.token, 'worktree_guest');
        await addFriend(baseUrl, owner.credentials.token, guestId);
        await addFriend(baseUrl, guest.credentials.token, ownerId);
        await owner.withPersonActionClient(async execute => {
            expect(await execute('machines.access.grant.set', {
                ...machine.target, principal: { kind: 'account', accountId: guestId }, level: 'view', accessClass: 'full',
            })).toMatchObject({ ok: true, result: { kind: 'saved' } });
            expect(await execute('machines.access.prepareKeys', machine.target))
                .toMatchObject({ ok: true, result: { kind: 'prepared' } });
        });

        const [
            { GitBranchButton }, { WorkspaceSourceControlBranchMenu }, { Modal },
            { createSessionFixture }, { createMachineFixture }, { installNativeRuntimeFetchBoundary },
        ] = await Promise.all([
            import('../../../../apps/ui/sources/components/sessions/panes/git/branches/GitBranchButton'),
            import('../../../../apps/ui/sources/components/projects/scm/WorkspaceSourceControlBranchMenu'),
            import('../../../../apps/ui/sources/modal'),
            import('../../../../apps/ui/sources/dev/testkit/fixtures/sessionFixtures'),
            import('../../../../apps/ui/sources/dev/testkit/fixtures/machineFixtures'),
            import('../../../../apps/ui/sources/dev/testkit/harness/nativeRuntimeFetch'),
        ]);
        const show = vi.spyOn(Modal, 'show');
        const alert = vi.spyOn(Modal, 'alert');
        const restoreTransfer = installNativeRuntimeFetchBoundary();
        try {
            for (const [person, account] of [['ben', guest], ['ada', owner]] as const) {
                for (const menu of ['session', 'project'] as const) {
                    const label = `${person}-${menu}`;
                    await account.withPersonActionClient(async execute => {
                        const store = projectSetupStorage.getState();
                        const serverId = store.profileScope?.serverId;
                        if (!serverId) throw new Error(`${label}: App Account has no Home`);
                        const { machineId } = machine.target;
                        const repository = join(machine.workspaceDir, label);
                        const sessionId = `worktree-menu-${label}`;
                        store.applySessions([createSessionFixture({ id: sessionId, serverId, active: true,
                            metadata: { path: repository, host: 'worktree-fixture', machineId },
                        })]);
                        store.applyMachines([createMachineFixture({ id: machineId, activeAt: Date.now() })],
                            true, { sourceServerId: serverId });
                        await initGitRepo({ repoDir: repository });
                        execGit(repository, ['commit', '--allow-empty', '-m', 'Initial']);
                        const noCommand = join(machine.workspaceDir, `${label}-without-command`);
                        execGit(repository, ['worktree', 'add', '-b', 'without-command', noCommand]);
                        const marker = join(machine.workspaceDir, `${label}-teardown`);
                        await mkdir(join(repository, '.happier'));
                        await writeFile(join(repository, '.happier/project.json'), JSON.stringify({ version: 1, workspace: {
                            teardown: [{ kind: 'command', command: 'sh ./cleanup.sh' }],
                        } }));
                        await writeFile(join(repository, 'cleanup.sh'), `printf done >> "${marker}"\n`);
                        execGit(repository, ['add', '.happier/project.json', 'cleanup.sh']);
                        execGit(repository, ['commit', '-m', 'Track teardown']);
                        const open = async (directory: string) => {
                            const result = await execute('projects.open', { ...machine.target,
                                source: { kind: 'folder', path: directory }, materialization: { kind: 'attach' },
                            });
                            if (!result.ok) throw new Error(`${label} open: ${result.errorCode}`);
                            const project = OpenProjectResultV1Schema.parse(result.result);
                            if (project.kind !== 'opened') throw new Error(`${label} Project: ${project.kind}`);
                        };
                        const pressRemove = async (path: string, branch: string, expectReview: boolean, uncommitted?: string) => {
                            const snapshot: ScmWorkingSnapshot = {
                                repo: { isRepo: true, rootPath: repository, backendId: 'git', mode: '.git', remotes: [],
                                    worktrees: [{ path: repository, branch: 'main', isCurrent: true, isMain: true }, { path, branch, isCurrent: false }] },
                                branch: { head: 'main', upstream: null, ahead: 0, behind: 0, detached: false },
                                capabilities: createScmCapabilities({ worktreeCreate: true }),
                                totals: { includedFiles: 0, pendingFiles: 0, untrackedFiles: 0, includedAdded: 0, includedRemoved: 0, pendingAdded: 0, pendingRemoved: 0 },
                                fetchedAt: Date.now(), projectKey: label, hasConflicts: false, entries: [], stashCount: 0,
                            };
                            const screen = await renderScreen(React.createElement(ModalProvider, null, menu === 'session'
                                ? React.createElement(GitBranchButton, { sessionId, serverId, snapshot })
                                : React.createElement(WorkspaceSourceControlBranchMenu, { serverId, machineId,
                                    rootPath: repository, currentBranch: 'main', snapshot, onRefreshSnapshot: async () => {} })));
                            try {
                                show.mockClear();
                                alert.mockClear();
                                const checkFailure = () => {
                                    if (alert.mock.calls.length) {
                                        throw new Error(`${label} ${branch}: ${alert.mock.calls[0]?.slice(0, 2).join(' — ')}`);
                                    }
                                };
                                await screen.pressByTestIdAsync('scm-branch-menu-trigger');
                                await screen.pressByTestIdAsync(`dropdown-option-${`worktree:remove:${path}`.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
                                const approveRemoval = 'actions.confirmation-review.decision-approve';
                                await waitFor(() => {
                                    checkFailure();
                                    return Boolean(screen.findHostByTestId(approveRemoval));
                                }, { timeoutMs: 30_000, failFast: true, context: `${label} ${branch} removal confirmation` });
                                expect(show).toHaveBeenCalledTimes(1);
                                await screen.pressByTestIdAsync(approveRemoval);
                                if (uncommitted) {
                                    await waitFor(() => {
                                        checkFailure();
                                        return show.mock.calls.length === 2 && Boolean(screen.findHostByTestId(approveRemoval));
                                    }, { timeoutMs: 30_000, failFast: true, context: `${label} ${branch} question about uncommitted changes` });
                                    expect(JSON.stringify(screen.tree.toJSON())).toContain('Uncommitted changes that are lost: 1.');
                                    expect(await readFile(uncommitted, 'utf8')).toBe('not committed');
                                    await screen.pressByTestIdAsync(approveRemoval);
                                }
                                if (expectReview) {
                                    let reviewTestId: string | undefined;
                                    await waitFor(async () => {
                                        checkFailure();
                                        const result = await execute('action.operations.list', machine.target);
                                        if (!result.ok) throw new Error(`${label} operations: ${result.errorCode}`);
                                        const row = ActionOperationListV1ResponseSchema.parse(result.result).items.find(
                                            item => item.actionId === SCM_WORKTREE_REMOVE_ACTION_ID_V1 && item.setupReview);
                                        reviewTestId = row && `project-setup-session-review:${row.operationId}`;
                                        return Boolean(reviewTestId && screen.findHostByTestId(`${reviewTestId}-approve`));
                                    }, { timeoutMs: 30_000, failFast: true, context: `${label} App consent for the held teardown` });
                                    await expect(access(path)).resolves.toBeUndefined();
                                    await expect(access(marker)).rejects.toMatchObject({ code: 'ENOENT' });
                                    expect(show).toHaveBeenCalledTimes(2);
                                    await screen.pressByTestIdAsync(`${reviewTestId}.scope:untilChanged`);
                                    await screen.pressByTestIdAsync(`${reviewTestId}-approve`);
                                }
                                await waitFor(async () => {
                                    checkFailure();
                                    return await access(path).then(() => false, () => true);
                                }, { timeoutMs: 30_000, failFast: true, context: `${label} ${branch} worktree removed` });
                                expect(show).toHaveBeenCalledTimes(expectReview || uncommitted ? 2 : 1);
                            } finally {
                                await act(async () => { screen.tree.unmount(); });
                            }
                        };
                        const checkout = join(machine.workspaceDir, `${label}-tracked`);
                        execGit(repository, ['worktree', 'add', '-b', 'tracked', checkout]);
                        await open(checkout);
                        expect(await execute('actions.policy.set', {
                            actionId: 'projects.prepare', audience: 'ui', mode: 'ask_first',
                        })).toMatchObject({ ok: true, result: { mode: 'ask_first' } });
                        await open(noCommand);
                        const uncommitted = join(noCommand, 'draft.txt');
                        await writeFile(uncommitted, 'not committed');
                        await pressRemove(noCommand, 'without-command', false, uncommitted);
                        await expect(access(marker)).rejects.toMatchObject({ code: 'ENOENT' });
                        await pressRemove(checkout, 'tracked', true);
                        expect(await readFile(marker, 'utf8')).toBe('done');
                        execGit(repository, ['worktree', 'add', checkout, 'tracked']);
                        await open(checkout);
                        await pressRemove(checkout, 'tracked', false);
                        expect(await readFile(marker, 'utf8')).toBe('donedone');
                    });
                }
            }
        } finally {
            restoreTransfer();
            show.mockRestore();
            alert.mockRestore();
        }
    } finally { await home.stop(); }
});
