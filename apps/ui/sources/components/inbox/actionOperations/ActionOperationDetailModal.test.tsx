import * as React from 'react';
import { View } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { act, createSessionFixture, flushHookEffects, pressTestInstanceAsync, standardCleanup } from '@/dev/testkit';
import { renderAccountScreen as renderScreen } from '@/dev/testkit/render/renderAccountScreen';
import { BROWSER_VIEW_OPEN_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsBrowser';
import { DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { actionOperationStore } from '@/sync/domains/actionOperations/actionOperationStore';
import { createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import {
    ACTION_OPERATION_RPC_METHODS_V2, ActionOperationGetV2RequestSchema, ActionOperationSnapshotV1Schema,
    projectActionOperationListSnapshotV1, type ActionOperationSnapshotV1,
} from '@happier-dev/protocol/actions/operations/v1';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { PROJECT_STARTER_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectStartersActionIdsV1';
import { createScmOperationUnknownOutcome, SCM_OPERATION_ERROR_CODES } from '@happier-dev/protocol/scm';
import { MACHINE_SETUP_APPLY_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { PluginProjectedActionV2Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { ActionOperationRpc } from '@/sync/ops/actionOperations';
import { WorkspaceEmbeddedTerminalPane } from '@/components/projects/panes/details/views/WorkspaceEmbeddedTerminalPane';

const routerPush = vi.hoisted(() => vi.fn());
const resumeRpc = vi.hoisted(() => ({ signals: [] as (AbortSignal | undefined)[] }));
const starterReceiptRpc = vi.hoisted(() => ({ read: null as ((request: Parameters<ActionOperationRpc>[0]) => unknown) | null }));
// The RPC transport is the external boundary; modal, operation projection and resume adapter stay real.
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', () => ({
    machineRpcWithServerScope: (request: Parameters<ActionOperationRpc>[0]) => {
        if (starterReceiptRpc.read && request.method === ACTION_OPERATION_RPC_METHODS_V2.get) {
            return Promise.resolve(starterReceiptRpc.read(request));
        }
        const { signal } = request;
        resumeRpc.signals.push(signal);
        return new Promise((_resolve, reject) => signal?.addEventListener('abort',
            () => reject(new Error('aborted')), { once: true }));
    },
}));

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    const { actionOperationInboxTranslations } = await import('@/text/translations/actionOperationInboxTranslations');
    return createTextModuleMock({ translate: (key, params) => {
        if (key === 'workflows.run.attempt') return `Attempt ${String(params?.attempt)}`;
        if (key === 'projects.scripts.setup.step') return `Step ${String(params?.n)}`;
        if (key === 'machinePresets.setup.commandStoppedWithExit') return `${String(params?.step)} exited with code ${String(params?.code)}`;
        if (key === 'inbox.actionOperations.warning.tailnetLogoutDescription') {
            return actionOperationInboxTranslations.actionOperations.warning.tailnetLogoutDescription({ node: String(params?.node) });
        }
        return key;
    } });
});
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ router: { push: routerPush } }).module;
});

// Browser focus and dismissal listeners require a DOM; keep the shell, portal and modal owners real.
vi.mock('@/utils/web/radixCjs', async importOriginal => {
    const actual = await importOriginal<typeof import('@/utils/web/radixCjs')>();
    const Inline = (props: Readonly<{ children?: React.ReactNode }>) => props.children;
    return { ...actual, requireRadixDismissableLayer: () => ({ Root: Inline, Branch: Inline }),
        requireRadixFocusScope: () => ({ Root: Inline }) };
});

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
installDisconnectedServerSocketBoundary();
const { buildSessionListRenderableFromSession } = await import('@/sync/domains/session/listing/sessionListRenderable');
const { consumeActionOperationSnapshotPush } = await import('@/sync/domains/actionOperations/consumeActionOperationSnapshotPush');
const { getActionOperation } = await import('@/sync/ops/actionOperations');
const { storage } = await import('@/sync/domains/state/storageStore');
const initialState = storage.getState();

beforeEach(async () => { await homes.reset(); storage.setState(initialState, true); });
afterEach(async () => {
    standardCleanup();
    routerPush.mockReset();
    storage.setState(initialState, true);
    actionOperationStore.reset();
    resumeRpc.signals.length = 0;
    starterReceiptRpc.read = null;
    await homes.reset();
});

const { ActionOperationDetailModal } = await import('./ActionOperationDetailModal');

describe('ActionOperationDetailModal', () => {
    it('opens the exact held Project setup review inside the operation detail', async () => {
        const serverId = await homes.addHome({ name: 'Setup Home', serverUrl: 'https://modal-setup.test', accountId: 'account-1' });
        const snapshot = ActionOperationSnapshotV1Schema.parse({
            version: 1, operationId: 'team-source-setup', revision: 1, actionId: 'projects.prepare',
            state: 'accepted', scope: { accountId: 'account-1', machineId: 'machine-1' },
            title: 'Set up a project', createdAt: 100, cancellation: 'supported',
            domainRef: { kind: 'projectCommand', purpose: 'setup', serverId, machineId: 'machine-1',
                workspaceRefId: 'checkout', cwd: '/repo',
                sourceWorkspace: { serverId, machineId: 'machine-1', workspaceId: 'checkout', rootPath: '/repo' } },
            setupReview: { kind: 'pendingApproval', code: 'project_setup_consent_required',
                reviewedEffectDigest: 'reviewed', reviewedEffect: {} },
        });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [snapshot] });
        const setChrome = vi.fn();
        const screen = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId={snapshot.operationId} onClose={vi.fn()} setChrome={setChrome} />);

        expect(screen.findByTestId('project-setup-session-review:team-source-setup')).not.toBeNull();
        expect(screen.findByTestId('action-operation-cancel')).toBeNull();
        // The open review leads the dialog, named after its project, as a sheet on a phone: no status pill, Machine,
        // elapsed time, output or Collapse restate what its question and its own Run setup / Deny already say.
        const text = screen.getTextContent();
        expect(text).not.toContain('inbox.actionOperations.elapsed');
        expect(text).not.toContain('inbox.actionOperations.machine');
        expect(text).not.toContain('projects.scripts.output.title');
        expect(screen.findByTestId('action-operation-collapse')).toBeNull();
        expect(setChrome).toHaveBeenLastCalledWith(expect.objectContaining({
            title: 'inbox.actionOperations.setupReviewTitle', phonePresentation: 'sheet',
        }));
    });

    it('keeps the ordinary detail for a live Project preparation without an open setup review', async () => {
        // Parity for every other consumer: without an open review, the status, Machine, elapsed time, output and
        // Collapse render exactly as before, in a centred card titled by the operation.
        const serverId = await homes.addHome({ name: 'Setup Home', serverUrl: 'https://modal-setup-plain.test', accountId: 'account-1' });
        const snapshot = ActionOperationSnapshotV1Schema.parse({
            version: 1, operationId: 'team-source-setup-running', revision: 1, actionId: 'projects.prepare',
            state: 'running', scope: { accountId: 'account-1', machineId: 'machine-1' },
            title: 'Set up a project', createdAt: 100, startedAt: 110, cancellation: 'supported',
            domainRef: { kind: 'projectCommand', purpose: 'setup', serverId, machineId: 'machine-1',
                workspaceRefId: 'checkout', cwd: '/repo',
                sourceWorkspace: { serverId, machineId: 'machine-1', workspaceId: 'checkout', rootPath: '/repo' } },
        });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [snapshot] });
        const setChrome = vi.fn();
        const screen = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId={snapshot.operationId} onClose={vi.fn()} setChrome={setChrome} />);
        try {
            const text = screen.getTextContent();
            expect(text).toContain('inbox.actionOperations.elapsed');
            expect(text).toContain('inbox.actionOperations.machine');
            expect(text).toContain('projects.scripts.output.title');
            expect(screen.findByTestId('action-operation-collapse')).not.toBeNull();
            const chrome = setChrome.mock.lastCall?.[0];
            expect(chrome).toMatchObject({ title: 'actionPresentation.titles.projects_prepare' });
            expect(chrome).not.toHaveProperty('phonePresentation');
        } finally { await screen.unmount(); }
    });

    it('shows the full localized sandbox refusal and the recovery command on a failed Browser open', async () => {
        const serverId = 'browser-home';
        const snapshot = ActionOperationSnapshotV1Schema.parse({
            version: 1, operationId: 'failed-browser-open', revision: 2, actionId: BROWSER_VIEW_OPEN_ACTION_ID_V1,
            state: 'failed', scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Open a page in the Browser',
            createdAt: 100, startedAt: 110, settledAt: 120, cancellation: 'unsupported',
            error: { errorCode: 'sandbox_unavailable', error: 'Managed Chromium sandbox is unavailable. '
                + 'Run happier browser sandbox install on this machine to allow use of the managed browser.' },
        });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [snapshot] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId={snapshot.operationId} onClose={vi.fn()} />);
        try {
            const failure = screen.root.findAll(node => node.props?.testID === 'action-operation-failure' && 'titleLines' in node.props)[0];
            expect(failure?.props.title).toBe('browserShell.unavailable.sandboxUnavailable');
            expect(failure?.props.titleLines).toBe(0);
            expect(screen.getTextContent()).toContain('happier browser sandbox install');
            expect(screen.findByProps({ accessibilityLabel: 'common.copy' })).toBeTruthy();
        } finally { await screen.unmount(); }
    });

    it('opens the exact Workflow recovery from a failed Machine Setup receipt', async () => {
        const serverId = 'setup-home';
        const onClose = vi.fn();
        const snapshot = ActionOperationSnapshotV1Schema.parse({
            version: 1, operationId: 'failed-setup', revision: 2, actionId: MACHINE_SETUP_APPLY_ACTION_ID_V1,
            state: 'failed', scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Apply machine setup',
            createdAt: 100, startedAt: 110, settledAt: 120, cancellation: 'unsupported',
            error: { errorCode: 'machine_setup_setup_failed', error: 'Setup failed',
                setupRetry: { runId: '5b423e3b-62a0-47ba-b4e1-93fe5895a517', invocationId: 'b7ea2558-7e4c-4e56-8439-4678c89f21c2' } },
        });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [snapshot] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId={snapshot.operationId} onClose={onClose} />);
        try {
            await screen.pressByTestIdAsync('action-operation-retry-setup');
            expect(routerPush).toHaveBeenCalledExactlyOnceWith(
                '/workflows/runs/5b423e3b-62a0-47ba-b4e1-93fe5895a517?invocationId=b7ea2558-7e4c-4e56-8439-4678c89f21c2&serverId=setup-home',
            );
            expect(onClose).toHaveBeenCalledOnce();
        } finally { await screen.unmount(); }
    });

    it('shows the failed Setup step and opens the exact child terminal from the combined receipt', async () => {
        const serverId = 'setup-home';
        const parent = ActionOperationSnapshotV1Schema.parse({
            version: 1, operationId: 'failed-combined-setup', revision: 2, actionId: MACHINE_SETUP_APPLY_ACTION_ID_V1,
            state: 'failed', scope: { accountId: 'account-1', machineId: 'controller' }, title: 'Apply machine setup',
            createdAt: 100, startedAt: 110, settledAt: 120, cancellation: 'unsupported',
            error: { errorCode: 'machine_setup_setup_failed', error: 'machine_setup_setup_failed', details: {
                kind: 'finiteCommand', phase: 'setup', step: 22, exitCode: 1, signal: null,
                failedSetupOperation: { operationId: 'failed-native-setup', terminalId: 'failed-script-output', serverId, machineId: 'guest' },
            } },
        });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [parent] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId={parent.operationId} onClose={() => {}} />);
        try {
            expect(screen.getTextContent()).toContain('Step 23 exited with code 1');
            expect(screen.tree.findAllByType(WorkspaceEmbeddedTerminalPane)).toHaveLength(0);
            await screen.pressByTestIdAsync('action-operation-setup-output.header');
            expect(screen.tree.findByType(WorkspaceEmbeddedTerminalPane).props).toMatchObject({
                scopeId: 'project-command:setup-home:failed-native-setup',
                serverId, machineId: 'guest', attachedTerminalId: 'failed-script-output',
            });
        } finally { await screen.unmount(); }
    });

    it('reads Account Agent actions for a guest setup failure whose Machine cannot execute them', async () => {
        const serverUrl = 'https://failed-guest-setup.test';
        const accountId = 'account-1';
        const serverIdentityId = 'srv_failed_guest_setup';
        const serverId = await homes.addHome({ name: 'Guest Home', serverUrl, accountId,
            serverIdentityId, currentAccount: true });
        const [{ TRIAGE_FAILURE_TEST_BINDING }, { createPluginPagePlacementFixture }, { EMPTY_PLUGIN_UI_PROJECTION },
            { publishCommittedAppShellPluginUiProjection }, { registerCurrentUiContextActionPort },
            { AgentActionButton }] = await Promise.all([
            import('@/dev/testkit/harness/triageFailureActionBoundary'),
            import('@/dev/testkit/fixtures/pluginPageProjectionFixture'),
            import('@/sync/domains/plugins/ui/projection'),
            import('@/components/appShell/plugins/committedPluginUiProjection'),
            import('@/components/appShell/currentUiContext/currentUiContextActionRuntime'),
            import('@happier-dev/plugin-ui/components'),
        ]);
        const connection = await restoreServerAccountForTest({ serverUrl, serverIdentityId, accountId,
            credentials: { token: createAccountTokenForTests(accountId, { currentAccount: true }) },
            configureSocket: configureConnectedServerSocketBoundary, request: homes.request,
        });
        const placement = createPluginPagePlacementFixture({ pluginId: TRIAGE_FAILURE_TEST_BINDING.pluginId,
            localId: 'triage', title: 'Triage', targetKind: 'app' });
        // The Account, not the failed Machine, holds the plugin whose page answers this Action.
        const { pluginId, action: localId } = TRIAGE_FAILURE_TEST_BINDING;
        const failureAction = { ...PluginProjectedActionV2Schema.parse({ id: localId, pluginId, title: 'Investigate a native failure',
            scopes: ['global'], surfaces: ['ui'], dangerLevel: 'safe', occurrenceId: 'account-triage', available: true,
            execution: { target: 'client', client: { artifactId: 'triage-mounted-ui-action-native', exportName: 'activate' }, platforms: ['web'] } }),
            hostAccountOrigin: { serverId, accountId, custodyId: 'account-triage', sourceCustody: {
                kind: 'bundled_first_party' as const, packagedRuntime: { kind: 'cli_version_root' as const, versionRootId: 'fixture' } } } };
        const unpublish = publishCommittedAppShellPluginUiProjection(() => ({ ...EMPTY_PLUGIN_UI_PROJECTION,
            actionsById: { [`${pluginId}/${localId}`]: failureAction },
            surfacePlacementsById: { [placement.id]: { ...placement, failureActions: { action: TRIAGE_FAILURE_TEST_BINDING.action } } } }));
        const readCatalog = vi.fn();
        // Only the plugin's mounted executable is a fixture. The real Account
        // owner and Action front door still decide its scope and target.
        const unregisterPort = registerCurrentUiContextActionPort((surface, hostAction) => surface === 'ui' ? {
            readCurrentUiContext: () => null, resolveCurrentUiCommand: () => null, subscribe: () => () => {},
            async invokeAction({ action, input }) {
                const target = hostAction?.context?.externalActionTarget;
                readCatalog(input, target);
                if (action.pluginId !== TRIAGE_FAILURE_TEST_BINDING.pluginId
                    || action.localId !== TRIAGE_FAILURE_TEST_BINDING.action || target) {
                    return { ok: false, code: 'unavailable', errorCode: 'rpc_method_not_available' };
                }
                return { ok: true, result: { kind: 'actions', actions: [{
                    actionId: 'investigate', label: 'Investigate on the Account', launchMode: 'review', startable: true,
                }] } };
            },
        } : null);
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            const snapshot = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'failed-guest-setup', revision: 1,
                actionId: MACHINE_SETUP_APPLY_ACTION_ID_V1, state: 'failed',
                scope: { accountId, machineId: 'guest-without-action-invoke' }, title: 'Apply machine setup',
                createdAt: 100, startedAt: 110, settledAt: 120, cancellation: 'unsupported',
                error: { errorCode: 'machine_setup_setup_failed', error: 'Setup failed' },
            });
            actionOperationStore.mergeSnapshots({ serverId, snapshots: [snapshot] });
            const modal = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId={snapshot.operationId} onClose={() => {}} />);
            screen = modal;
            await vi.waitFor(async () => {
                await flushHookEffects();
                expect(modal.findAllByType(AgentActionButton).map(button => button.props.title)).toContain('Investigate on the Account');
            });
            expect(readCatalog).toHaveBeenCalledWith(expect.objectContaining({ kind: 'readAgentActions',
                context: { kind: 'failure', subject: { kind: 'managedMachineOperation', operation: {
                    serverId, machineId: 'guest-without-action-invoke', operationId: snapshot.operationId,
                } } },
            }), undefined);
            expect(modal.findByTestId('investigation.agentActions.unavailable')).toBeNull();
        } finally {
            await screen?.unmount();
            unregisterPort();
            unpublish();
            await connection.dispose();
        }
    });

    it('lists every failed attempt of the work item that the Inbox folded into one row', async () => {
        const attempt = (operationId: string, settledAt: number) => ActionOperationSnapshotV1Schema.parse({
            version: 1, operationId, revision: 1, actionId: 'session.spawn_new', state: 'failed',
            scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Create session',
            createdAt: settledAt - 10, startedAt: settledAt - 5, settledAt, cancellation: 'unsupported',
            error: { errorCode: 'failed', error: 'Failed' },
        });
        actionOperationStore.mergeSnapshots({ serverId: 'attempts-home', snapshots: [attempt('try-1', 100), attempt('try-3', 300), attempt('try-2', 200)] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId="attempts-home" operationId="try-3" onClose={() => {}} />);
        try {
            expect(['try-3', 'try-2', 'try-1'].map(id => screen.findByTestId(`action-operation-attempt.${id}`) !== null))
                .toEqual([true, true, true]);
            // FIN-DESIGN-ACCEPT-5 M: each attempt reads by its ordinal, newest (the third) first.
            expect(['try-3', 'try-2', 'try-1'].map(id => screen.findAll(node => node.props.testID === `action-operation-attempt.${id}` && 'title' in node.props)[0]?.props.title))
                .toEqual(['Attempt 3', 'Attempt 2', 'Attempt 1']);
        } finally { await screen.unmount(); }
    });

    it.each(['ready', 'outcomeUnknown'] as const)('reopens the selected Home’s %s Starter after Details was closed', async (kind) => {
        const [{ AppPaneModalProvider }, { renderScreen: renderRoot, waitForTestEvent }, { openActionOperationDetail }] = await Promise.all([
            import('@/components/appShell/providers/AppPaneModalProvider'), import('@/dev/testkit'), import('./openActionOperationDetail'),
        ]);
        const ownHome = await homes.addHome({ name: 'Project Home', serverUrl: 'https://starter-operation.test',
            accountId: 'project-owner', serverIdentityId: `srv_${'a'.repeat(32)}`, currentAccount: false, active: false });
        const otherHome = await homes.addHome({ name: 'Other Home', serverUrl: 'https://other-starter-operation.test',
            accountId: 'other-owner', serverIdentityId: `srv_${'b'.repeat(32)}`, currentAccount: true });
        const machineId = 'builder';
        const operationId = 'starter-operation';
        const repositoryUrl = 'https://github.com/account/bakery';
        const directory = '/apps/bakery';
        const commit = 'a'.repeat(40);
        const ready = { kind: 'created', projectId: 'bakery', sourceId: 'bakery-source', repositoryUrl,
            workspace: { serverId: ownHome, workspaceId: 'bakery-checkout', machineId, rootPath: directory },
            sessionHandoff: { machineId, directory, initialMessage: 'Build the bakery site' } };
        const uncertain = { kind: 'partial', phase: 'publish', code: SCM_OPERATION_ERROR_CODES.REMOTE_NETWORK_FAILED,
            directory, repositoryUrl,
            outcome: createScmOperationUnknownOutcome({ kind: 'remote_ref', remote: 'origin', branch: 'main', expectedOid: commit }),
            resume: { directory, repositoryUrl, publishPending: true, commit, repository: {
                provider: { id: 'happier.scm.forge.github/github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
                repository: { nameWithOwner: 'account/bakery' }, protocol: 'https',
            } },
        };
        const receipt = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId, revision: 3,
            actionId: PROJECT_STARTER_CREATE_ACTION_ID_V1, state: 'succeeded', scope: { accountId: 'project-owner', machineId },
            title: 'Create a Project', createdAt: 100, startedAt: 110, settledAt: 120, cancellation: 'unsupported',
            result: kind === 'ready' ? ready : uncertain,
        });
        const receipts = new Map<string, ActionOperationSnapshotV1>([[ownHome, receipt], [otherHome,
            ActionOperationSnapshotV1Schema.parse({ ...receipt, scope: { accountId: 'other-owner', machineId },
                result: kind === 'ready' ? uncertain : { ...ready, workspace: { ...ready.workspace, serverId: otherHome } } }),
        ]]);
        starterReceiptRpc.read = ({ serverId, accountId, machineId: targetMachine, payload }) => {
            const result = serverId ? receipts.get(serverId) : undefined;
            const request = ActionOperationGetV2RequestSchema.parse(payload);
            return result && result.scope.accountId === accountId && result.scope.machineId === targetMachine
                && request.operationId === operationId
                ? { kind: 'found', operation: result } : { kind: 'not_found' };
        };
        for (const [serverId, operation] of receipts) {
            actionOperationStore.mergeSnapshots({ serverId, snapshots: [projectActionOperationListSnapshotV1(operation)] });
        }
        // The real Activity entrypoint gets the full receipt from the Machine transport.
        const screen = await renderRoot(<AppPaneModalProvider><View testID="inbox-page" /></AppPaneModalProvider>);
        try {
            const address = { serverId: ownHome, operationId };
            await act(async () => openActionOperationDetail(address));
            await waitForTestEvent(screen.subscribe, () => expect(screen.findByTestId('action-operation-done')).not.toBeNull());
            await screen.pressByTestIdAsync('action-operation-done');
            await waitForTestEvent(screen.subscribe, () => expect(screen.findByTestId('action-operation-done')).toBeNull());
            await act(async () => openActionOperationDetail(address));
            await waitForHomeGovernance(() => expect(screen.findByTestId('action-operation-continue-starter')).not.toBeNull());
            await screen.pressByTestIdAsync('action-operation-continue-starter');
            const expected = kind === 'ready' ? 'newApp.startBuilding' : 'newApp.unknown';
            const unexpected = kind === 'ready' ? 'newApp.unknown' : 'newApp.startBuilding';
            await waitForHomeGovernance(() => expect(screen.findByTestId(expected)).not.toBeNull());
            expect(screen.findByTestId(unexpected)).toBeNull();
            expect(screen.findByTestId('newApp.create')).toBeNull();
            expect(screen.findByTestId('newApp.retry')).toBeNull();
            expect(screen.findByTestId('newApp.back')).toBeNull();
            if (kind === 'outcomeUnknown') {
                expect(screen.getTextContent()).toContain('newApp.checkRepository');
            } else {
                await screen.pressByTestIdAsync('newApp.startBuilding');
                await waitForHomeGovernance(() => expect(homes.requests).toContainEqual(expect.objectContaining({
                    serverId: ownHome, method: 'POST', path: `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`,
                    input: expect.objectContaining({ key: { kind: 'workspace-ref', serverId: ownHome, id: ready.workspace.workspaceId } }),
                })));
            }
        } finally { await screen.unmount(); }
    });

    it('keeps the Account investigation owner when Inbox opens a failed operation in the shell modal', async () => {
        const [{ AppPaneModalProvider }, { renderScreen: renderRoot }, { openActionOperationDetail }, { AccountNoticeInvestigationBoundary }] = await Promise.all([
            import('@/components/appShell/providers/AppPaneModalProvider'), import('@/dev/testkit'),
            import('./openActionOperationDetail'), import('@/hooks/inbox/AccountNoticeInvestigationProvider'),
        ]);
        const snapshot = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'modal-setup-failure', revision: 1,
            actionId: MACHINE_SETUP_APPLY_ACTION_ID_V1, state: 'failed',
            scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Apply machine setup',
            createdAt: 100, startedAt: 110, settledAt: 120, cancellation: 'unsupported',
            error: { errorCode: 'content_unavailable', error: 'Setup could not start' },
        });
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [snapshot] });
        // The real shell portal is above Inbox's existing boundary, just as on the loaded app.
        const screen = await renderRoot(<AppPaneModalProvider><AccountNoticeInvestigationBoundary>
            <View testID="inbox-page" />
        </AccountNoticeInvestigationBoundary></AppPaneModalProvider>);
        try {
            await act(async () => { openActionOperationDetail({ serverId: 'home-a', operationId: snapshot.operationId }); });
            const { waitForTestEvent } = await import('@/dev/testkit');
            await waitForTestEvent(screen.subscribe, () => expect(screen.findByTestId('action-operation-investigate')).not.toBeNull());
        } finally { await screen.unmount(); }
    });

    it.each([
        { kind: 'backup', failed: true }, { kind: 'managed-install', failed: true },
        { kind: 'machine-setup', failed: true }, { kind: 'machine-setup-before-execution', failed: true },
        { kind: 'backup', failed: false },
    ] as const)('offers the shared investigation only for a failed receipt ($kind, failed=$failed)', async ({ kind, failed }) => {
        const snapshot = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'retained-failure', revision: 1,
            actionId: kind === 'backup' ? DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 : kind.startsWith('machine-setup') ? MACHINE_SETUP_APPLY_ACTION_ID_V1 : 'machines.managed.acquire', state: failed ? 'failed' : 'succeeded',
            scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Retained failure',
            createdAt: 100, startedAt: 110, settledAt: 120, cancellation: 'unsupported',
            ...(failed ? { error: { errorCode: 'native_failed', error: 'Native operation failed' } } : {}),
            ...(kind === 'managed-install' ? { domainRef: { kind: 'managedMachine', id: 'removed-managed-resource' } }
                : kind === 'machine-setup' ? { domainRef: { kind: 'machineSetup', serverId: 'home-a', machineId: 'machine-1', terminalId: 'install-output' } } : {}),
        });
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [snapshot] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId="home-a" operationId={snapshot.operationId} onClose={() => {}} />);
        try {
            expect(screen.findByTestId('action-operation-investigate') !== null).toBe(failed);
            expect(screen.findByTestId('action-operation-retry-setup')).toBeNull();
        } finally { await screen.unmount(); }
    });

    it.each(['plain', 'e2ee'] as const)('shows the pushed Software Apply outcome after the daemon loses its receipt (%s)', async mode => {
        const homeId = 'home-a';
        const serverId = homeId;
        const active = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'software-apply', revision: 1,
            actionId: MACHINE_SETUP_APPLY_ACTION_ID_V1, state: 'running',
            scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Install Software',
            createdAt: 100, startedAt: 110, cancellation: 'supported',
            domainRef: { kind: 'machineSetup', serverId: homeId, machineId: 'machine-1', terminalId: 'install-output' } });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [active] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId={active.operationId} onClose={() => {}} />);
        const terminal = ActionOperationSnapshotV1Schema.parse({ ...active, revision: 2, state: 'succeeded', settledAt: 200,
            domainRef: { ...active.domainRef, exitCode: 0 } });
        // Only the daemon RPC boundary has restarted. Its typed terminal push,
        // qualified reader, store, selector and mounted modal remain real.
        // RPC returns untyped wire data; getActionOperation validates the response.
        const rpc: ActionOperationRpc = async <Response,>() => ({ kind: 'not_found' } as Response);
        await act(async () => consumeActionOperationSnapshotPush({
            update: { type: 'action-operation-updated', machineId: 'machine-1', content: mode === 'plain'
                ? { t: 'plain', v: terminal } : { t: 'encrypted', c: 'sealed-terminal' } },
            accountEncryptionMode: mode, accountId: 'account-1', sourceServerId: serverId,
            openSnapshot: () => terminal,
            readSnapshot: operationId => getActionOperation({ serverId, accountId: 'account-1', machineId: 'machine-1',
                operationId, requireCurrentDomainFacts: true, rpc }),
        }));
        expect(screen.getTextContent()).toContain('inbox.actionOperations.status.succeeded');
        expect(screen.getTextContent()).not.toContain('inbox.actionOperations.observation.unavailable');
        expect([...actionOperationStore.getSnapshot().operationsByKey.values()]).toMatchObject([{ serverId, snapshot: terminal }]);
    });

    it('shows a Setup operation\u2019s reviewed steps as the Setup checklist', async () => {
        const operation = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'setup-steps', revision: 1,
            actionId: MACHINE_SETUP_APPLY_ACTION_ID_V1, state: 'running', scope: { accountId: 'account-1', machineId: 'machine-1' },
            title: 'Set up', createdAt: 100, startedAt: 110, cancellation: 'supported',
            domainRef: { kind: 'machineSetup', serverId: 'home-a', machineId: 'machine-1', steps: [
                { planIndex: 0, stepId: 'docker', label: { key: 'x', fallback: 'Install Docker' }, state: 'succeeded' },
                { planIndex: 0, stepId: 'firewall', label: { key: 'y', fallback: 'Open the firewall' }, state: 'running' },
            ] } });
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [operation] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId="home-a" operationId="setup-steps" onClose={() => {}} />);
        expect(screen.findByTestId('action-operation-setup-steps')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Install Docker');
        expect(screen.getTextContent()).toContain('Open the firewall');
        await screen.unmount();
    });

    it('shows a Project setup’s reviewed commands on the same Setup checklist, the running init opening its terminal in place (E U2)', async () => {
        const operation = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'project-setup-steps', revision: 1,
            actionId: 'projects.prepare', state: 'running', scope: { accountId: 'account-1', machineId: 'machine-1' },
            title: 'Set up a project', createdAt: 100, startedAt: 110, cancellation: 'supported',
            domainRef: { kind: 'projectCommand', purpose: 'setup', serverId: 'home-a', machineId: 'machine-1',
                workspaceRefId: 'checkout', cwd: '/repo', steps: [
                    { index: 0, source: { kind: 'command', command: 'pnpm install' }, state: 'succeeded', exitCode: 0 },
                    { index: 1, source: { kind: 'command', command: './scripts/init.sh' }, state: 'running', terminalId: 'init-terminal' },
                    { index: 2, source: { kind: 'command', command: 'pnpm db:migrate' }, state: 'pending' },
                ] } });
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [operation] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId="home-a" operationId="project-setup-steps" onClose={() => {}} />);
        const steps = screen.findByTestId('action-operation-setup-steps');
        expect(steps).not.toBeNull();
        const text = screen.getTextContent();
        expect(text).toContain('pnpm install');
        expect(text).toContain('./scripts/init.sh');
        expect(text).toContain('pnpm db:migrate');
        await screen.unmount();
    });

    it('marks the step a Setup waits on as needing the person, asking its password question once above', async () => {
        const operation = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'setup-waits', revision: 1,
            actionId: MACHINE_SETUP_APPLY_ACTION_ID_V1, state: 'running', scope: { accountId: 'account-1', machineId: 'machine-1' },
            title: 'Set up', createdAt: 100, startedAt: 110, cancellation: 'supported',
            domainRef: { kind: 'machineSetup', serverId: 'home-a', machineId: 'machine-1',
                setupTask: { id: 'task-1', taskKind: 'machine.setup.apply.v1', prompt: { kind: 'sudo.password', adminUsername: 'ops' } },
                steps: [
                    { planIndex: 0, stepId: 'redis', label: { key: 'x', fallback: 'Redis 7' }, state: 'succeeded' },
                    { planIndex: 0, stepId: 'postgres', label: { key: 'y', fallback: 'Postgres 17' }, state: 'running' },
                ] } });
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [operation] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId="home-a" operationId="setup-waits" onClose={() => {}} />);
        const steps = screen.findByTestId('action-operation-setup-steps')!;
        const text = (node: typeof steps) => node.findAll(child => typeof child.children?.[0] === 'string')
            .map(child => child.children[0] as string);
        expect(text(steps)).toContain('inbox.needsYou');
        expect(text(steps)).not.toContain('common.running');
        expect(screen.findHostByTestId('action-operation-sudo-password')).not.toBeNull();
        expect(text(steps)).not.toContain('inbox.actionOperations.sudo.passwordFor');
        await screen.unmount();
    });

    it('acknowledges the active operation settling while its detail remains open', async () => {
        const active = { version: 1 as const, operationId: 'settles-open', revision: 1, actionId: 'session.spawn_new',
            state: 'running' as const, scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Create session',
            createdAt: 100, startedAt: 110, cancellation: 'unsupported' as const };
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [active] });
        await renderScreen(<ActionOperationDetailModal serverId="home-a" operationId="settles-open" onClose={() => {}} />);
        await act(async () => actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [{ ...active,
            revision: 2, state: 'failed', settledAt: 200, error: { errorCode: 'internal_error', error: 'Failed' } }] }));
        expect([...actionOperationStore.getSnapshot().seenAtByOperationKey.values()]).toMatchObject([{ revision: 2 }]);
    });

    it('does not acknowledge terminal outcomes from mounting the detail component', async () => {
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [{
            version: 1, operationId: 'mount-only', revision: 1, actionId: 'session.spawn_new', state: 'failed',
            scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Create session',
            createdAt: 100, settledAt: 200, cancellation: 'unsupported',
        }] });
        await renderScreen(<ActionOperationDetailModal serverId="home-a" operationId="mount-only" onClose={() => {}} />);
        expect(actionOperationStore.getSnapshot().seenAtByOperationKey.size).toBe(0);
    });


    it('cancels an unanswered handoff resume when its modal closes', async () => {
        const serverId = await homes.addHome({ name: 'Recovery Home', serverUrl: 'https://modal-recovery.test', accountId: 'account-1' });
        actionOperationStore.mergeSnapshots({ serverId, snapshots: [{
            version: 1, operationId: 'handoff-operation', revision: 3, actionId: 'session.handoff', state: 'running',
            scope: { accountId: 'account-1', machineId: 'machine-1', sessionId: 'session-1' },
            title: 'Hand off session', createdAt: 1_000, startedAt: 1_100,
            progress: { kind: 'phase', phase: 'awaiting_user_resume', label: 'Resume' },
            domainRef: { kind: 'handoff', id: 'handoff-1', targetMachineId: 'machine-2' }, cancellation: 'unsupported',
        }] });
        const screen = await renderScreen(<ActionOperationDetailModal serverId={serverId} operationId="handoff-operation" onClose={vi.fn()} />);
        await screen.pressByTestIdAsync('action-operation-resume-handoff');
        await vi.waitFor(() => expect(resumeRpc.signals).toHaveLength(1));
        await screen.unmount();
        expect(resumeRpc.signals[0]?.aborted).toBe(true);
    });
    it('shows the preferred source session title when the full session is not loaded', async () => {
        const session = createSessionFixture({
            id: 'session-1',
            serverId: 'home-a',
            encryptionMode: 'plain',
            metadata: {
                ...createSessionFixture().metadata!,
                path: '/workspace/dev',
                summary: { text: 'Stabilize CI and Nightly Releases', updatedAt: 123 },
            },
        });
        storage.setState({ sessionListRowsByServerId: { 'home-a': {
            [session.id]: buildSessionListRenderableFromSession(session),
        } } });
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [{
            version: 1,
            operationId: 'fork-operation',
            revision: 2,
            actionId: 'session.fork',
            state: 'succeeded',
            scope: { accountId: 'account-1', machineId: 'machine-1', sessionId: 'session-1' },
            title: 'Fork session',
            createdAt: 1_000,
            settledAt: 2_000,
            cancellation: 'unsupported',
        }] });

        const { ActionOperationDetailModal } = await import('./ActionOperationDetailModal');
        const setChrome = vi.fn();
        const screen = await renderScreen(
            <ActionOperationDetailModal
                serverId="home-a"
                operationId="fork-operation"
                onClose={vi.fn()}
                setChrome={setChrome}
            />,
        );

        expect(screen.getTextContent()).toContain('Stabilize CI and Nightly Releases');
        expect(screen.getTextContent()).not.toContain('session-1');
        // The title band names the operation; the raw action id is never shown in it.
        const chrome = setChrome.mock.calls.at(-1)?.[0];
        expect(chrome?.title).toBe('Fork session');
        expect(chrome?.subtitle).toBeUndefined();
    });

    it('shows the leftover tailnet node beside a completed managed guest Delete', async () => {
        const node = 'deleted-guest.tailnet.fixture.ts.net';
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [{
            version: 1, operationId: 'guest-delete', revision: 3, actionId: 'machines.managed.delete', state: 'succeeded',
            scope: { accountId: 'account-1', machineId: 'machine-1' }, title: 'Delete guest',
            createdAt: 1_000, startedAt: 1_100, settledAt: 2_000, cancellation: 'unsupported',
            domainRef: { kind: 'managedMachine', id: 'managed-guest' },
            result: { kind: 'accepted', managedId: 'managed-guest', intentRevision: 2,
                machineReferences: { homeId: 'home', machineId: 'enrolled-guest', coverage: 'complete', references: [], unavailable: [] },
                warning: { code: 'tailscale_logout_unconfirmed', node } },
        }] });

        const screen = await renderScreen(<ActionOperationDetailModal
            serverId="home-a" operationId="guest-delete" onClose={vi.fn()} setChrome={vi.fn()} />);

        expect(screen.getTextContent()).toContain(node);
    });

    it('renders the successful handoff cleanup warning and semantic phase', async () => {
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [{
            version: 1,
            operationId: 'handoff-operation',
            revision: 3,
            actionId: 'session.handoff',
            state: 'succeeded',
            scope: { accountId: 'account-1', machineId: 'machine-1', sessionId: 'session-1' },
            title: 'Hand off session',
            createdAt: 1_000,
            startedAt: 1_100,
            settledAt: 2_000,
            progress: { kind: 'phase', phase: 'cleaning_source', label: 'Cleaning up source' },
            result: {
                handoffId: 'handoff-1',
                status: 'completed',
                warning: { code: 'source_cleanup_failed', message: 'cleanup_failed' },
            },
            domainRef: { kind: 'handoff', id: 'handoff-1' },
            cancellation: 'unsupported',
        }] });

        const { ActionOperationDetailModal } = await import('./ActionOperationDetailModal');
        const screen = await renderScreen(
            <ActionOperationDetailModal
                serverId="home-a"
                operationId="handoff-operation"
                onClose={vi.fn()}
                setChrome={vi.fn()}
            />,
        );

        expect(screen.findByTestId('action-operation-warning')).not.toBeNull();
        expect(screen.findByTestId('action-operation-field.phase')).not.toBeNull();
        expect(screen.findByTestId('action-operation-cancel')).toBeNull();
    });

    it('renders the standard validated plugin result and error summaries', async () => {
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [{
            version: 1,
            operationId: 'plugin-operation',
            revision: 2,
            actionId: 'acme.preview/deploy',
            state: 'succeeded',
            scope: { accountId: 'account-1', machineId: 'machine-1' },
            title: 'Deploy preview',
            createdAt: 1_000,
            startedAt: 1_100,
            settledAt: 2_000,
            result: { published: true, url: 'https://preview.example' },
            cancellation: 'unsupported',
        }] });

        const { ActionOperationDetailModal } = await import('./ActionOperationDetailModal');
        const screen = await renderScreen(
            <ActionOperationDetailModal
                serverId="home-a"
                operationId="plugin-operation"
                onClose={vi.fn()}
                setChrome={vi.fn()}
            />,
        );

        expect(screen.findByTestId('action-operation-result.published')).not.toBeNull();
        expect(screen.findByTestId('action-operation-result.url')).not.toBeNull();
    });

    it('opens the spawned session only through the explicit completion action', async () => {
        actionOperationStore.mergeSnapshots({ serverId: 'home-a', snapshots: [{
            version: 1,
            operationId: 'spawn-operation',
            revision: 2,
            actionId: 'session.spawn_new',
            state: 'succeeded',
            scope: { accountId: 'account-1', machineId: 'machine-1' },
            title: 'Create session',
            createdAt: 1_000,
            startedAt: 1_100,
            settledAt: 2_000,
            result: { type: 'success', disposition: 'created', sessionId: 'spawned-session' },
            domainRef: { kind: 'spawnAttempt', id: 'spawn-attempt-1' },
            cancellation: 'unsupported',
        }] });
        const onClose = vi.fn();

        const { ActionOperationDetailModal } = await import('./ActionOperationDetailModal');
        const screen = await renderScreen(
            <ActionOperationDetailModal
                serverId="home-a"
                operationId="spawn-operation"
                onClose={onClose}
                setChrome={vi.fn()}
            />,
        );

        expect(routerPush).not.toHaveBeenCalled();
        await pressTestInstanceAsync(screen.findByTestId('action-operation-open-session'));
        expect(routerPush).toHaveBeenCalledWith('/session/spawned-session?serverId=home-a');
        expect(onClose).toHaveBeenCalledOnce();
    });

    it('does not adopt active-Home context or navigation for an unqualified legacy operation', async () => {
        const wrongSession = createSessionFixture({
            id: 'session-1',
            serverId: 'home-a',
            encryptionMode: 'plain',
            metadata: { ...createSessionFixture().metadata!, summary: { text: 'Wrong active-Home session', updatedAt: 123 } },
        });
        storage.setState({ sessions: { [wrongSession.id]: wrongSession }, sessionListRowsByServerId: { 'home-a': {
            [wrongSession.id]: buildSessionListRenderableFromSession(wrongSession),
        } } });
        actionOperationStore.mergeSnapshots({
            serverId: null,
            snapshots: [{
                version: 1,
                operationId: 'legacy-fork',
                revision: 2,
                actionId: 'session.fork',
                state: 'succeeded',
                scope: { accountId: 'account-1', machineId: 'machine-1', sessionId: 'session-1' },
                title: 'Fork session',
                createdAt: 1_000,
                startedAt: 1_100,
                settledAt: 2_000,
                result: { childSessionId: 'child-session' },
                cancellation: 'unsupported',
            }],
        });

        const { ActionOperationDetailModal } = await import('./ActionOperationDetailModal');
        const screen = await renderScreen(
            <ActionOperationDetailModal
                serverId={null}
                operationId="legacy-fork"
                onClose={vi.fn()}
                setChrome={vi.fn()}
            />,
        );

        expect(screen.getTextContent()).not.toContain('Wrong active-Home session');
        expect(screen.getTextContent()).not.toContain('session-1');
        expect(screen.findByTestId('action-operation-open-session')).toBeNull();
    });
});
