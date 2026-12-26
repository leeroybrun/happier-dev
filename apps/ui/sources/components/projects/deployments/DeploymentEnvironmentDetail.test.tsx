// @vitest-environment jsdom
import * as React from 'react';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  createDeploymentReadControllerV1,
  projectDeploymentReceiptFactsV1,
  projectDeploymentReceiptHistoryEntryV1,
  type DeploymentEnvironmentTabV1,
  type DeploymentReadTransportV1,
} from '@happier-dev/deployments';
import { createDeploymentEnvironmentDetailV1, createDeploymentReceiptDetailV1, createDeploymentTargetLinkHeaderV1 } from '@happier-dev/deployments/testing/v1';
import { createDeploymentEnvironmentHeaderV1, createDeploymentReceiptHeaderV1, type MachineBackedDeploymentEnvironmentHeaderFixtureV1 } from '@happier-dev/protocol/testing/deploymentHeaderFixturesV1';
import { createDeploymentSecretVariableBindingV1 } from '@happier-dev/deployment-protocol/testing/v1';

function createOpenedReceiptHeaderV1(overrides?: Parameters<typeof createDeploymentReceiptHeaderV1>[0]) {
  const header = createDeploymentReceiptHeaderV1(overrides);
  return { ...header, contentArtifactId: header.contentArtifactId ?? 'artifact-receipt' };
}
import { DeploymentOwnServerContentV1Schema } from '@happier-dev/deployments/contracts/v1';
import { act, standardCleanup, waitForTestEvent } from '@/dev/testkit';
import { renderAccountScreen as renderScreen } from '@/dev/testkit/render/renderAccountScreen';
import type { DeploymentReadLogs } from './useDeploymentStepLog';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';

// The log viewport's recycler depends on native layout; render its rows deterministically at that boundary.
vi.mock('@legendapp/list/react-native', async () =>
    (await import('@/dev/testkit/mocks/legendList')).createLegendListModuleMock({ renderItems: true }));

vi.mock('react-native', async () => {
  const { createReactNativeWebMock } =
    await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock();
});
vi.mock('react-native-unistyles', async () => {
  const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
  return createUnistylesMock();
});
// Test Renderer keeps the real menus while substituting browser portal and focus primitives.
vi.mock('@/utils/web/reactDomCjs', async () =>
  (await import('@/dev/testkit/mocks/reactDomCjs')).createReactDomCjsRendererMock());
vi.mock('@/utils/web/radixCjs', async () =>
  (await import('@/dev/testkit/mocks/radixCjs')).createRadixCjsModuleMock());
const routerMock = await vi.hoisted(async () => {
  const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
  return createExpoRouterMock();
});
vi.mock('expo-router', () => routerMock.module);
const device = vi.hoisted(() => ({ current: null as 'phone' | 'tablet' | null }));
vi.mock('@/utils/platform/responsive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/platform/responsive')>();
  return { ...actual, useDeviceType: () => device.current ?? actual.useDeviceType() };
});
afterEach(() => { device.current = null; });
vi.mock('@/modal', async () => {
  const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
  return createModalModuleMock({ renderCustomModals: true }).module;
});
afterEach(() => { routerMock.resetParams(); routerMock.spies.setParams.mockClear(); });
afterEach(async () => {
  const { Modal } = await import('@/modal');
  await act(async () => { Modal.hideAll(); });
  await standardCleanup();
  // Machines stay in the store, and the newest presence wins: an online row left here outlives a later test's offline one.
  const { storage } = await import('@/sync/domains/state/storageStore');
  storage.getState().applyMachines([], true, { sourceServerId: scope.serverId });
});

// Navigation now uses the real mounted Action front door and its captured Home binding.
const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
installDisconnectedServerSocketBoundary();
await loadSyncSingletonForTests();

async function restoreDeploymentPlatformFixtureHome(serverUrl: string, serverIdentityId: string): Promise<string> {
  const token = homes.findByServerUrl(serverUrl)?.token;
  if (!token) throw new Error('Expected credentials for the platform fixture Home');
  const { configureConnectedServerSocketBoundary, restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
  const connection = await restoreServerAccountForTest({
    serverUrl, serverIdentityId, credentials: { token }, request: homes.request,
    configureSocket: configureConnectedServerSocketBoundary,
  });
  onTestFinished(() => connection.dispose());
  return connection.serverId;
}

const contributedFailureRead = vi.hoisted(() => ({ answer: null as (() => Promise<ActionExecuteResult>) | null }));
// Adapt Metro's synchronous loading boundary; the Action executor remains real.
vi.mock('@/sync/ops/actions/frontDoorRuntimeActionExecutor', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/sync/ops/actions/frontDoorRuntimeActionExecutor')>();
  const { createFrontDoorActionExecuteForVitest } = await import('@/dev/testkit/harness/frontDoorActionExecutorBoundary');
  const { createTriageFailureFrontDoorForTest } = await import('@/dev/testkit/harness/triageFailureActionBoundary');
  const adapted = { ...original, createFrontDoorActionExecute: createFrontDoorActionExecuteForVitest(original) };
  return { ...original, createFrontDoorActionExecute: createTriageFailureFrontDoorForTest(adapted, {
    invoke: request => request.action.localId === 'actions/read-v1' && contributedFailureRead.answer
      ? contributedFailureRead.answer()
      : adapted.createFrontDoorActionExecute()('action.invoke', { action: request.action, input: request.input }, request.context),
  }) };
});

const { ActivitySpinner } = await import('@/components/ui/feedback/ActivitySpinner');
const { ProjectDeploymentsView } = await import('./ProjectDeploymentsBody');
const { DeploymentEnvironmentDetail } =
  await import('./DeploymentEnvironmentDetail');
const { DeploymentReceiptDetail } = await import('./DeploymentReceiptDetail');
const { DeployOutcomeBanner } = await import('./DeploymentEnvironmentDetail');
const { useDeploymentChangePress } = await import('./deploymentActionOutcome');
const { SectionActionButton } = await import('@/components/ui/lists/SectionActionButton');
const { HappyError } = await import('@/utils/errors/errors');

it('lets a refused backup press request a fresh review from its failure banner', async () => {
  let attempts = 0;
  const reviews: string[] = [];
  const review = { pendingId: 'fresh-backup-review', open() {}, request: (id: string) => { reviews.push(id); } };
  const settled = () => {};
  // The caller's Action boundary settles stale first, then returns a newly minted review.
  const run = async () => {
    attempts += 1;
    if (attempts === 1) return { ok: false as const, error: 'approval_stale' };
    throw new HappyError('approval_request_created', false, { code: 'approval_request_created', details: {
      kind: 'approval_request_created', artifactId: 'fresh-backup-review', actionId: 'deployments.backups.run',
    } });
  };
  function BackupRecovery() {
    const change = useDeploymentChangePress(review, settled);
    return <>
      <SectionActionButton testID="backup.run" title="Back up now" destination onPress={() => change.press(run)} />
      {change.outcome ? <DeployOutcomeBanner controller={change.banner}
        machine="Backup machine" copy="setting" /> : null}
    </>;
  }
  const screen = await renderScreen(<BackupRecovery />);
  await screen.pressByTestIdAsync('backup.run');
  expect(attempts).toBe(1);
  expect(reviews).toEqual([]);
  await screen.pressByTestIdAsync('project-deployments.outcome.refused.other.action');
  expect(attempts).toBe(2);
  expect(reviews).toEqual(['fresh-backup-review']);
  expect(screen.findByTestId('project-deployments.outcome.approval')).not.toBeNull();
});

it('says where a settings change that saved sent secrets', async () => {
  const answers = [
    async () => ({ ok: true as const, secretRecipients: [{ machineId: 'team-server', owner: { accountId: 'ada', displayName: 'Ada' } }] }),
    async () => ({ ok: true as const, secretRecipients: [{ machineId: 'mine', owner: 'you' as const }] }),
  ];
  const settled = vi.fn();
  function BuildMachine() {
    const change = useDeploymentChangePress(null, settled);
    return <>
      <SectionActionButton testID="build.choose" title="Builds on" destination onPress={() => change.press(answers.shift()!)} />
      {change.outcome ? <DeployOutcomeBanner controller={change.banner} machine="Studio" copy="setting" /> : null}
    </>;
  }
  const screen = await renderScreen(<BuildMachine />);
  await screen.pressByTestIdAsync('build.choose');
  expect(screen.getTextContent()).toContain('Secrets were sent to a computer of Ada.');
  await screen.pressByTestIdAsync('build.choose');
  expect(screen.getTextContent()).not.toContain('Secrets were sent');
  // Both saved: the page re-reads what the change moved.
  expect(settled).toHaveBeenCalledTimes(2);
});

it('keeps an unconfirmed settings write on the setting that submitted it', async () => {
  const openRecovery = vi.fn();
  const screen = await renderScreen(<DeployOutcomeBanner machine={null} copy="setting" controller={{
    outcome: { kind: 'refused', reason: 'other', code: 'outcome_unknown' },
    pending: false, openReview: null, async retry() {}, openRecovery,
  }} />);
  const banner = screen.findByTestId('project-deployments.outcome.refused.other');
  expect(banner).not.toBeNull();
  const action = screen.findByTestId('project-deployments.outcome.refused.other.action');
  if (action) await screen.pressByTestIdAsync('project-deployments.outcome.refused.other.action');
  expect(openRecovery).not.toHaveBeenCalledWith('history', undefined);
});

async function waitForContent(screen: Awaited<ReturnType<typeof renderScreen>>, testID: string) {
  await waitForHomeGovernance(async () => {
    await act(async () => {});
    const visibleIds = [...new Set(screen.root.findAll(node => typeof node.type === 'string' && typeof node.props.testID === 'string')
      .map(node => node.props.testID))];
    expect(screen.findByTestId(testID), visibleIds.join(', ')).not.toBeNull();
  });
}
async function selectEnvironmentTab(screen: Awaited<ReturnType<typeof renderScreen>>, tab: DeploymentEnvironmentTabV1) {
  await act(async () => {});
  const testID = `project-deployments.environment.tab:${tab}`;
  await screen.pressByTestIdAsync(testID);
  await waitForHomeGovernance(async () => {
    await act(async () => {});
    expect(screen.findHostByTestId(testID)?.props.accessibilityState?.selected).toBe(true);
  });
}

const scope = {
  serverId: 'home',
  accountId: 'account-owner',
  projectSourceId: 'source-app',
};
// The HTTP fixtures belong to the same Home as the real captured Action credential.
type EnvironmentHeaderFixture = ReturnType<typeof createDeploymentEnvironmentHeaderV1>;
type EnvironmentDetailFixture = ReturnType<typeof createDeploymentEnvironmentDetailV1>;
type OpenedEnvironmentDetailFixture = Omit<EnvironmentDetailFixture, 'content'> & {
  content: NonNullable<EnvironmentDetailFixture['content']>;
};
type MachineBackedEnvironmentDetailFixture = OpenedEnvironmentDetailFixture & {
  environment: MachineBackedDeploymentEnvironmentHeaderFixtureV1;
};

function environmentHeaderForHome(overrides?: Partial<MachineBackedDeploymentEnvironmentHeaderFixtureV1>): MachineBackedDeploymentEnvironmentHeaderFixtureV1;
function environmentHeaderForHome(overrides: Partial<EnvironmentHeaderFixture>): EnvironmentHeaderFixture;
function environmentHeaderForHome(overrides: Parameters<typeof createDeploymentEnvironmentHeaderV1>[0] = {}) {
  return createDeploymentEnvironmentHeaderV1({ ...overrides, serverId: scope.serverId });
}
function environmentDetailForHome(overrides?: Partial<MachineBackedEnvironmentDetailFixture>): MachineBackedEnvironmentDetailFixture;
function environmentDetailForHome(overrides: Partial<OpenedEnvironmentDetailFixture>): OpenedEnvironmentDetailFixture;
function environmentDetailForHome(overrides: Partial<OpenedEnvironmentDetailFixture> = {}) {
  const detail = createDeploymentEnvironmentDetailV1(overrides);
  return { ...detail, environment: environmentHeaderForHome(detail.environment) };
}
type TeardownControllerBoundary = Extract<Parameters<typeof import('@/dev/testkit/harness/externalActionAccountHttpBoundary').createExternalActionAccountHttpBoundary>[0],
  { requesterInvocation?: 'required' }>;

/** Home's HTTP boundary keeps requester custody, authorization and crypto real. */
async function answerTeardownController(machineId: string, execute: TeardownControllerBoundary['execute'],
  failure?: TeardownControllerBoundary['failure']) {
  const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
  return answerExternalActionAccountForHome(homes, scope.serverId, { machineId, actionId: 'deployments.teardown',
    tokenEpoch: 0, requesterInvocation: 'required', ...(failure ? { failure } : {}), execute });
}

const shown = { mounted: true, visible: true, focused: true };

it('opens just the missing Railpack start override in the failed deployment card', async () => {
  const { createDeploymentActions } = await import('./deploymentActions');
  const base = environmentDetailForHome();
  const detail = environmentDetailForHome({ content: { ...base.content,
    definition: { kind: 'repository', ref: 'main', railpack: { root: 'apps/web', port: 3000 } },
  } });
  const failed = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
    id: 'railpack-failed', targetLinkId: detail.environment.runtimeTargetLinkId!, state: 'failed', operation: 'deploy',
  }) });
  const receipt = { ...failed, content: DeploymentOwnServerContentV1Schema.parse({ ...failed.content,
    failure: { code: 'railpack_missing_start', phase: 'build' },
  }) };
  const { controller } = controllerFor({ detail, history: [receipt] });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
    demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false}
    deploy={createDeploymentActions(lifetime, scope.projectSourceId).deploy} review={noReview}
    onOpenReceipt={() => {}} lifetime={lifetime} />);
  try {
    await waitForContent(screen, 'project-deployments.environment.run');
    const start = 'project-deployments.environment.run.railpack.start';
    expect(screen.findByTestId(start)?.props.autoFocus).toBe(true);
    expect(screen.findByTestId('project-deployments.environment.run.railpack.port')).toBeNull();
  } finally { await screen.unmount(); controller.retire(); }
});

it.each([{ phone: false, receiptPage: false, stored: false }, { phone: true, receiptPage: false, stored: false },
  { phone: false, receiptPage: true, stored: false }, { phone: true, receiptPage: true, stored: false },
  { phone: true, receiptPage: true, stored: true }])(
  'shows the exact latest pending deployment and its operation with %o', async ({ phone, receiptPage, stored }) => {
  const { DeploymentPendingDeployIntentV1Schema } = await import('@happier-dev/protocol/deployments/storedAppInputV1');
  const { deriveAutomationManualOccurrenceKeyV1 } = await import('@happier-dev/protocol/automations/automationOccurrenceV1');
  const { Modal } = await import('@/modal');
  const base = environmentDetailForHome();
  const intent = DeploymentPendingDeployIntentV1Schema.parse({ sourceIntent: stored
    ? { kind: 'stored', contentRevision: 7, composeDigest: `sha256:${'b'.repeat(64)}`,
        document: 'services: { web: { image: nginx } }', profiles: [], services: ['web'] }
    : { kind: 'repository', projectSourceId: base.environment.projectSourceId, sourceRevision: 1, sha: 'b'.repeat(40) },
    requestKey: 'latest-request', targetLinkId: base.environment.runtimeTargetLinkId, actionOperationId: 'latest-operation',
    ...(stored ? {} : { triggerOccurrence: { automationId: 'push-automation', triggerId: 'push', triggerRevision: 1,
      occurrenceKey: deriveAutomationManualOccurrenceKeyV1({ automationId: 'push-automation', idempotencyKey: 'latest-push' }) } }) });
  const admission = { requesterAccountId: scope.accountId, serverId: scope.serverId, requestKey: intent.requestKey,
    actionOperationId: intent.actionOperationId, environmentRevision: 1,
    controller: { machineId: base.environment.controllerMachineId, installationId: 'installation-a' } };
  const detail = { ...base, pendingDeployment: { status: 'ready' as const, intent, admission } };
  const receipt = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ state: 'running' }) });
  const { controller } = controllerFor({ detail, receipt });
  const screen = await renderScreen(receiptPage
    ? <DeploymentReceiptDetail controller={controller} environmentId={detail.environment.id} deploymentId={receipt.deployment.id}
        environmentName={detail.content.name} demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={phone}
        rollback={null} cancel={null} deploy={null} readLogs={null} linkPath={null}
        onBack={() => {}} review={noReview} onOpenReceipt={() => {}} />
    : <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={phone} deploy={null}
        review={noReview} onOpenReceipt={() => {}} />);
  try {
    await waitForContent(screen, 'project-deployments.environment.pending');
    const text = screen.getTextContent();
    if (intent.sourceIntent.kind === 'repository') expect(text).toContain(intent.sourceIntent.sha);
    else if (intent.sourceIntent.kind === 'stored') {
      expect(text).toContain(String(intent.sourceIntent.contentRevision));
      expect(text).toContain(intent.sourceIntent.composeDigest);
    }
    const show = vi.spyOn(Modal, 'show');
    await screen.pressByTestIdAsync('project-deployments.environment.pending');
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ props: { serverId: scope.serverId, operationId: intent.actionOperationId } }));
    show.mockRestore();
  } finally { await act(async () => { controller.retire(); }); }
});
const noReview = { pendingId: null, request: () => {}, open: () => {} };

async function answerDeploymentSource(detail: ReturnType<typeof environmentDetailForHome>, respondAfter?: Promise<void>) {
  const { ProjectSourcesReadOutputV1Schema } = await import('@happier-dev/protocol/projects/sources/projectSourceV1');
  const sourceId = detail.environment.projectSourceId;
  homes.answer(scope.serverId, `GET /v1/projects/sources/${encodeURIComponent(sourceId)}`, {
    respondAfter,
    body: ProjectSourcesReadOutputV1Schema.parse({ ok: true, source: { id: sourceId, revision: 1, name: 'My app', owner: { kind: 'account', accountId: scope.accountId }, audience: [], createdByAccountId: scope.accountId,
      repository: { provider: { id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
        repository: { nameWithOwner: 'owner/app' }, protocol: 'https' } }, canManage: true }) });
}

// These neighboring flows start with an existing checkout; only the fresh-deploy cases below need Open.
async function answerExistingDeploymentCheckout(detail: MachineBackedEnvironmentDetailFixture, respondAfter?: Promise<void>) {
  const { createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
  const sourceId = detail.environment.projectSourceId;
  await answerDeploymentSource(detail, respondAfter);
  homes.answer(scope.serverId, 'POST /v1/account/project-rows/list', { body: createPlainProjectAccountRowListFixture({
    workspaceRefs: [{ id: 'existing-checkout', serverId: scope.serverId, machineId: detail.environment.controllerMachineId,
      rootPath: '/workspace/app', label: null, createdAtMs: 1, lastOpenedAtMs: null, source: { sourceId, revision: 1 } }],
  }) });
}

it('reuses a checkout registered on another client before its row hint reaches this UI', async () => {
  const { sync } = await import('@/sync/sync');
  const { disconnectActiveServerConnection, restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
  const { storage } = await import('@/sync/domains/state/storage');
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const { createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
  const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
  const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
  const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
  const { prepareDeploymentSourceCheckout } = await import('./prepareDeploymentSourceCheckout');
  const detail = environmentDetailForHome();
  const machineId = detail.environment.controllerMachineId;
  const installationId = detail.targetLinks[0]!.targetLink.members[0]!.installationId;
  const source = {
    id: detail.environment.projectSourceId, revision: 1, name: 'My app', owner: { kind: 'account' as const, accountId: scope.accountId }, audience: [], createdByAccountId: scope.accountId,
    repository: { provider: { id: 'github', kind: 'github' as const, displayName: 'GitHub', baseUrl: 'https://github.com' },
      repository: { nameWithOwner: 'owner/app' }, protocol: 'https' as const },
  };
  const checkout = { id: 'externally-opened', serverId: scope.serverId, machineId,
    rootPath: '/home/me/src/app', label: null, createdAtMs: 1, lastOpenedAtMs: null, source: { sourceId: source.id, revision: source.revision } };
  let registered = false;
  homes.answer(scope.serverId, '/v2/cursor', { body: { cursor: '0' } });
  homes.answer(scope.serverId, 'POST /v1/account/project-rows/list', {
    select: () => ({ body: createPlainProjectAccountRowListFixture({ workspaceRefs: registered ? [checkout] : [] }) }),
  });
  try {
    await restoreConnectionToActiveServer({ token: homes.findByServerUrl('https://environment-navigation.test')!.token! });
    storage.getState().activateProjectAccountRowsScope(scope);
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: machineId, installationId, activeAt: Date.now(),
      metadata: { host: 'devbox', platform: 'linux', homeDir: '/home/me', happyHomeDir: '/home/me/.happier', happyCliVersion: '0.0.0' } })]);
    let openRequests = 0;
    await answerExternalActionAccountForHome(homes, scope.serverId, { machineId, installationId, actionId: 'projects.open',
      tokenEpoch: 0, requesterInvocation: 'optional',
      execute: () => {
        openRequests++;
        return { kind: 'refused', code: 'destination_exists', effectAttempted: false };
      } });
    const owner = await sync.projectAccountRowsOwnerFor(scope);
    expect((await owner?.read())?.workspaceRefs).toEqual([]);
    registered = true;  // The CLI Open committed this row, but no socket hint was delivered.
    const account = await captureLazyActionAccountContext(scope.serverId);
    try {
      const listsBefore = homes.requests.length;
      await prepareDeploymentSourceCheckout(account.accountLifetime, detail, async () => source, 'upload');
      expect((await owner?.read())?.workspaceRefs).toEqual([expect.objectContaining({ id: checkout.id })]);
      await prepareDeploymentSourceCheckout(account.accountLifetime, detail, async () => source, 'upload');
      expect(homes.requests.slice(listsBefore).filter(request => request.path === '/v1/account/project-rows/list')).toHaveLength(1);
      expect(openRequests).toBe(0);
    } finally { account.dispose(); }
  } finally {
    await disconnectActiveServerConnection();
  }
});

it.each(['opened', 'occupied', 'unsupported-forge', 'declined'] as const)('prepares a fresh first deploy through reviewed Open checkout (%s)', async openResult => {
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
  const { createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
  const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
  const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
  const { OpenProjectInputV1Schema } = await import('@happier-dev/protocol/projects/openProjectV1');
  const { createDeploymentActions } = await import('./deploymentActions');
  const { Modal, ModalProvider } = await import('@/modal');
  const account = await captureLazyActionAccountContext(scope.serverId);
  const base = environmentDetailForHome();
  const detail = { ...base,
    targetLinks: base.targetLinks.map(row => ({ ...row, targetLink: { ...row.targetLink, state: 'configured' as const, activeDeploymentId: undefined } })) };
  const machineId = detail.environment.controllerMachineId;
  const installationId = detail.targetLinks[0]!.targetLink.members[0]!.installationId;
  await publishMachineInventoryForTest(scope, [createMachineFixture({ id: machineId, installationId, activeAt: Date.now(),
    metadata: { host: 'devbox', platform: 'linux', homeDir: '/home/me', happyHomeDir: '/home/me/.happier', happyCliVersion: '0.0.0' } })]);
  const source = { id: detail.environment.projectSourceId, revision: 1, name: 'My app', owner: { kind: 'account' as const, accountId: scope.accountId }, audience: [], createdByAccountId: scope.accountId,
    repository: { provider: { id: 'github', kind: 'github' as const, displayName: 'GitHub', baseUrl: 'https://github.com' },
      repository: { nameWithOwner: 'owner/app' }, protocol: 'https' as const } };
  homes.answer(scope.serverId, 'POST /v1/account/project-rows/list', { body: createPlainProjectAccountRowListFixture() });
  // First deploy reads the current Source from the Home, through the real Source controller.
  homes.answer(scope.serverId, `GET /v1/projects/sources/${source.id}?serverId=${encodeURIComponent(scope.serverId)}`, {
    body: { ok: true, source: { ...source, revision: 2 }, canManage: true } });
  const effects: string[] = [];
  const sourceRevisions: number[] = [];
  const attemptedDestinations: string[] = [];
  const reviewDigest = 'R'.repeat(43);
  await answerExternalActionAccountForHome(homes, scope.serverId, { machineId, installationId, actionId: 'projects.open', tokenEpoch: 0, requesterInvocation: 'optional',
    failure: result => typeof result === 'object' && result !== null && 'reviewRequired' in result
      ? { errorCode: 'action_interactive_review_required', error: 'action_interactive_review_required',
          details: { review: { actionArgs: result.reviewRequired, preview: { summary: `Clone /home/me/src/app on ${machineId}` } }, reviewDigest } } : null,
    execute: (raw, context) => {
      const input = OpenProjectInputV1Schema.parse(raw);
      if (input.source.kind === 'source') sourceRevisions.push(input.source.revision);
      expect(input).toMatchObject({ machineId, source: { kind: 'source', id: source.id },
        materialization: { kind: 'clone', destinationParentPath: '/home/me/src' } });
      if (input.materialization.kind !== 'clone') throw new Error('Expected checkout clone');
      const directory = input.materialization.destinationDirectoryName;
      // The native receiver requires its destination review, exactly as manual Open does.
      if (directory === 'app' && context.invocation?.presentUserConfirmation?.reviewDigest !== reviewDigest) return { reviewRequired: input };
      attemptedDestinations.push(directory);
      effects.push('open');
      if (openResult === 'unsupported-forge') return { kind: 'refused', code: 'INVALID_REQUEST', effectAttempted: false,
        remediation: { kind: 'unsupported_provider', providerDisplayName: 'QA fixture forge' },
        failureCause: { phase: 'projects.open', errorClass: 'Error', errorCode: 'INVALID_REQUEST', httpStatus: null } };
      return openResult === 'occupied' && directory !== 'app-3' ? { kind: 'refused', code: 'destination_exists', effectAttempted: false } : {
        kind: 'opened', workspace: { serverId: scope.serverId, machineId, workspaceId: 'checkout', rootPath: `/home/me/src/${directory}` },
        directory: `/home/me/src/${directory}`, setup: 'approvalRequired' };
    } });
  await answerExternalActionAccountForHome(homes, scope.serverId, { machineId, installationId,
    deploymentSource: { id: source.id, revision: 2 }, actionId: 'deployments.deploy', tokenEpoch: 0,
    execute: () => { effects.push('deploy'); return { ok: true, environmentId: detail.environment.id,
      revision: 1, deploymentId: 'first-deploy', deploymentRevision: 1, state: 'succeeded',
    } satisfies import('@happier-dev/protocol/deployments/deploymentActionsV1').DeploymentReceiptAcceptedResultV1; } });
  homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
    body: { ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink) } });
  vi.mocked(Modal.confirm).mockResolvedValue(true);
  const { controller } = controllerFor({ detail, history: [] });
  const actions = createDeploymentActions(account.accountLifetime, source.id);
  const openedReceipts: string[] = [];
  try {
    const screen = await renderScreen(<ModalProvider>
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={actions.deploy} review={noReview}
        onOpenReceipt={id => openedReceipts.push(id)} lifetime={account.accountLifetime} />
    </ModalProvider>);
    await waitForContent(screen, 'project-deployments.environment.deploy');
    act(() => { screen.pressByTestId('project-deployments.environment.deploy'); });
    await waitForHomeGovernance(async () => {
      await act(async () => {});
      expect(screen.findByTestId('actions.confirmation-review.decision-approve'), JSON.stringify({ effects,
        outcomes: screen.findAllByType(DeployOutcomeBanner).map(node => node.props.controller?.outcome) })).not.toBeNull();
    });
    expect(sourceRevisions[0]).toBe(2);
    expect(effects).toEqual([]);
    await screen.pressByTestIdAsync(openResult === 'declined' ? 'actions.confirmation-review.decision-reject' : 'actions.confirmation-review.decision-approve');
    await waitForHomeGovernance(() => {
      expect(effects, JSON.stringify(screen.findAllByType(DeployOutcomeBanner).map(node => node.props.controller?.outcome)))
        .toEqual(openResult === 'occupied' ? ['open', 'open', 'open', 'deploy']
          : openResult === 'opened' ? ['open', 'deploy'] : openResult === 'declined' ? [] : ['open']);
      if (openResult === 'occupied') expect(attemptedDestinations).toEqual(['app', 'app-2', 'app-3']);
      // The Overview stays where the person is: its banner offers the receipt, the page never jumps there (R17-D7).
      if (openResult === 'opened' || openResult === 'occupied') expect(openedReceipts).toEqual([]);
      // Cancel on the review is the person's answer, not a failed deploy.
      else if (openResult === 'declined') expect(screen.findByTestId('project-deployments.outcome.refused.other')).toBeNull();
      else expect(screen.findByTestId('project-deployments.outcome.refused.other')).not.toBeNull();
      if (openResult === 'unsupported-forge') {
        expect(openedReceipts).toEqual([]);
        expect(screen.findAllByType(DeployOutcomeBanner)[0]?.props.controller.outcome.failure).toMatchObject({
          errorCode: 'deployment_source_clone_failed', effectAttempted: false,
          failureCause: { phase: 'projects.open', errorCode: 'INVALID_REQUEST' },
        });
        expect(screen.getTextContent()).toMatch(/could not clone.*QA fixture forge/i);
      }
    });
  } finally { account.dispose(); await act(async () => { controller.retire(); }); }
});

it.each(['update_available', 'removed_from_source', 'unchecked', 'cold', 'settings_first'] as const)(
  'opens the owning review or source repair from the Environment catalog notice (%s)', async state => {
    const serverId = scope.serverId;
    await homes.switchAccount(serverId, scope.accountId, { currentAccount: true });
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { createPromptLibraryCatalogBoundary } = await import('@/dev/testkit/harness/promptLibraryCatalogBoundary');
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { storage } = await import('@/sync/domains/state/storage');
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const { BUILT_IN_REGISTRY_SOURCES_V1, checkRegistryAppUpdatesV1, REGISTRY_ACTION_INPUT_SCHEMAS_V1 } = await import('@happier-dev/protocol/registries');
    const { createUiRegistryHttpV1 } = await import('@/registries/registryHttpV1');
    const { ModalProvider } = await import('@/modal');
    const source = { id: `catalog-${state}`, title: 'Application source', format: 'happier-catalog' as const,
      kinds: ['app' as const], url: `https://catalog-${state}.test/apps.json`, enabled: true, addedAt: 1 };
    const catalog = createPromptLibraryCatalogBoundary({ records: [{ key: 'registry-sources', value: { v: 2,
      sources: [source], disabledSourceIds: BUILT_IN_REGISTRY_SOURCES_V1.map(row => row.id) } }] });
    for (const path of ['/v1/account/entity-rows/prompt-library', '/v1/account/entity-rows/prompt-library/registry-sources'])
      homes.answer(serverId, path, { body: await (await catalog.handle(path))!.json() });
    const base = environmentDetailForHome();
    const definition = { kind: 'stored' as const, document: 'services:\n  app:\n    image: nginx:1\n',
      contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['app'] };
    const member = base.targetLinks[0]!.targetLink.members[0]!;
    const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId, controllerMachineId: member.machineId }, content: {
      ...base.content, definition, template: { templateRef: { sourceId: source.id, itemId: 'app', version: '1',
        ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } },
        definition: { kind: 'stored', contentRevision: definition.contentRevision, composeDigest: definition.composeDigest }, services: ['app'] },
    } });
    const upstreamHttp = createUiRegistryHttpV1(async () => state === 'unchecked' ? new Response(null, { status: 401 })
      : Response.json({ schemaVersion: 1, apps: state === 'removed_from_source' ? [] : [{ itemId: 'app', app: {
        schemaVersion: 1, title: 'App', compose: { document: 'services:\n  app:\n    image: nginx:2\n', profiles: [], services: ['app'] },
        variables: [], generatedSecrets: [], domains: [], volumes: [],
      } }] }));
    const observedChecks: string[] = [];
    let observedVersion: string | undefined;
    const boundaryTrace: string[] = [];
    const boundary = await answerExternalActionAccountForHome(homes, serverId, { actionId: 'registries.updates.check',
      machineId: member.machineId, installationId: member.installationId, tokenEpoch: 0, requesterInvocation: 'none', execute: async raw => {
        const input = REGISTRY_ACTION_INPUT_SCHEMAS_V1['registries.updates.check'].parse(raw);
        if (input.kind !== 'app') throw new Error('Expected app update demand');
        // The remote host is the process boundary; its real finite registry checker decides the observation.
        const checked = await checkRegistryAppUpdatesV1({ http: upstreamHttp }, { environments: input.environments,
          readEnvironment: async () => detail, readSources: async () => [{ ...source, origin: { kind: 'user' }, removable: true }] });
        observedChecks.push(...checked.results.map(result => result.upstream.state === 'unchecked'
          ? `${result.upstream.state}:${result.upstream.reason.state}` : result.upstream.state));
        for (const { upstream } of checked.results) {
          if (upstream.state === 'update_available' && upstream.latest?.kind === 'content') observedVersion = upstream.latest.digest;
        }
        return checked;
      } });
    const handle = boundary.handle.bind(boundary);
    boundary.handle = async (url, init) => {
      const request = `${init?.method ?? 'GET'} ${url.pathname}`;
      try {
        const response = await handle(url, init);
        boundaryTrace.push(`${request}:${response?.status ?? 'unhandled'}`);
        return response;
      } catch (error) {
        const issues = error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues)
          ? error.issues.map(issue => issue && typeof issue === 'object'
            ? { code: 'code' in issue ? issue.code : null, path: 'path' in issue ? issue.path : null } : null) : [];
        boundaryTrace.push(`${request}:${error instanceof Error ? error.name : 'unknown'}:${JSON.stringify(issues)}`);
        throw error;
      }
    };
    const account = await captureLazyActionAccountContext(serverId);
    storage.setState({ settingsScope: account.accountLifetime.scope, profileScope: account.accountLifetime.scope });
    storage.getState().activateProfileScope(account.accountLifetime.scope);
    let releaseMachineList: () => void = () => {};
    const publishMachine = () => publishMachineInventoryForTest(account.accountLifetime.scope, [createMachineFixture({
      id: member.machineId, installationId: member.installationId, activeAt: Date.now(),
    })]);
    if (state === 'cold') {
      const respondAfter = new Promise<void>(resolve => { releaseMachineList = resolve; });
      homes.answer(serverId, 'GET /v1/machines', { body: [boundary.machine], respondAfter });
      storage.getState().applyMachines([], true, {
        sourceServerId: account.accountLifetime.scope.serverId, sourceAccountId: account.accountLifetime.scope.accountId,
      });
      storage.setState(state => ({ machineListStatusByServerId: {
        ...state.machineListStatusByServerId, [account.accountLifetime.scope.serverId]: 'loading',
      } }));
    } else await publishMachine();
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    const { controller } = controllerFor({ detail });
    function CatalogPage() {
      const [tab, setTab] = React.useState<DeploymentEnvironmentTabV1>(state === 'settings_first' ? 'settings' : 'overview');
      return <ModalProvider><DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={account.accountLifetime}
        destination={{ tab, section: null }} onNavigate={destination => setTab(destination.tab)} /></ModalProvider>;
    }
    const screen = await renderScreen(<CatalogPage />);
    try {
      const banner = 'project-deployments.environment.attention.catalogUpdate';
      if (state === 'settings_first') {
        await waitForContent(screen, 'project-deployments.environment.settings.lead');
        await act(async () => {});
        expect(observedChecks).toEqual([]);
        await selectEnvironmentTab(screen, 'overview');
      }
      if (state === 'cold') {
        await waitForContent(screen, 'project-deployments.environment.header');
        expect(screen.findByTestId(`${banner}.loading`), JSON.stringify({
          visible: screen.getTextContent(),
          inventory: storage.getState().machineListStatusByServerId[account.accountLifetime.scope.serverId],
          observedChecks,
          boundaryTrace,
        })).not.toBeNull();
        expect(screen.findByTestId(`${banner}.action`)).toBeNull();
        expect(observedChecks).toEqual([]);
        releaseMachineList();
        await act(publishMachine);
      }
      await waitForHomeGovernance(() => expect(observedChecks, JSON.stringify({ boundaryTrace,
        requests: [...new Set(homes.requests.map(request => `${request.method} ${request.path.split('?')[0]}`))] }))
        .toContain(state === 'unchecked' ? 'unchecked:auth_failed' : state === 'cold' || state === 'settings_first' ? 'update_available' : state));
      await waitForContent(screen, `${banner}.action`);
      await screen.pressByTestIdAsync(`${banner}.action`);
      await waitForContent(screen, state === 'update_available' || state === 'cold' || state === 'settings_first' ? 'project-deployments.add.review' : 'project-deployments.template.sources.view');
      if (state === 'update_available') {
        // The review opens on the version the notice found, never on whatever the source holds by then.
        const { DeploymentAddReview } = await import('./DeploymentAddReview');
        expect(observedVersion).toMatch(/^sha256:/);
        expect(screen.findAllByType(DeploymentAddReview)[0]?.props.item).toMatchObject({
          sourceId: source.id, itemId: 'app', version: observedVersion,
        });
      }
      expect(homes.artifacts(serverId).list()).toEqual([]);
    } finally {
      releaseMachineList();
      await screen.unmount();
      controller.retire();
      account.dispose();
    }
  },
);

// PAGE-ACCEPT-176 R13-D4 (lab rdEnv-envOv): what runs leads under the facts; the Definition is one section with one
// Compose file row (the deployed revision is compared from there), never a second "Deployed definition" document row.
it.each(['manager', 'deployer', 'reader'] as const)(
  'mounts Deploy on push for a %s only with Environment manage and deploys through its Home identity',
  async role => {
    const { SubjectTriggersSection } = await import('@/components/workflows/triggers/SubjectTriggersSection');
    const { buildDeploymentPushRequest } = await import('@/components/workflows/triggers/deploymentPushSetup');
    const { GITHUB_EVENT_SETUP_ACTIONS_V1, GITHUB_MANAGED_PUSH_EVENT_LOCAL_ID_V1 } = await import(
      '@happier-dev/protocol/automations/event-setup-result');
    const { DEPLOYMENT_DEPLOY_ACTION_ID_V1 } = await import('@happier-dev/protocol/deployments/deploymentActionIdsV1');
    const { DeploymentDeployActionInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const { bindWorkflowActionInputV1 } = await import('@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1');
    const { executeDeploymentAction } = await import('@happier-dev/protocol/actions/executor/deploymentAction');
    const base = environmentDetailForHome();
    const profileId = 'local-profile';
    const homeId = 'srv_workflow_home';
    const manage = role === 'manager';
    const detail = { ...base, environment: { ...base.environment, serverId: homeId,
      capabilities: { role, manage, deploy: role !== 'reader', read: true, editData: false,
        manageBindings: manage, manageTargets: manage, delete: manage } } };
    const { controller } = controllerFor({ detail, homeId });
    const lifetime = { scope: { ...scope, serverId: profileId }, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={profileId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    try {
      await waitForHomeGovernance(() => expect(screen.findAllByType(SubjectTriggersSection)).toHaveLength(1));
      const [section] = screen.findAllByType(SubjectTriggersSection);
      const setup: Parameters<typeof buildDeploymentPushRequest>[0] | undefined = section?.props.pushSetup;
      if (!manage) {
        expect(setup).toBeUndefined();
        return;
      }
      if (!setup) throw new Error('Expected the Environment Push starter');
      const eventRef = { pluginId: GITHUB_EVENT_SETUP_ACTIONS_V1.pluginId, localId: GITHUB_MANAGED_PUSH_EVENT_LOCAL_ID_V1 };
      const request = buildDeploymentPushRequest(setup, { kind: 'pluginEvent', enabled: true, eventRef,
        sourceInstanceId: 'github:repository:123', sourceContractVersion: 1, sourceConfig: {},
        displayLabel: 'Repository', filter: null, maximumObservationAgeMs: null,
        observationTransport: { kind: 'checkpointedPull',
          watcherMaterializationRef: { machineId: setup.project.machineId, materializationId: 'github', pluginId: eventRef.pluginId } } });
      const [leaf] = request.target.definition.blocks;
      if (!leaf || leaf.kind !== 'action' || leaf.actionId !== DEPLOYMENT_DEPLOY_ACTION_ID_V1) {
        throw new Error('Expected the Deploy on push Action');
      }
      const sha = 'a'.repeat(40);
      const input = DeploymentDeployActionInputV1Schema.parse(bindWorkflowActionInputV1(leaf.input, {
        inputs: { ...request.inputs, sha, requestKey: 'push-1' },
      }, leaf.id, 'run'));
      const deploymentAction = vi.fn<NonNullable<import('@happier-dev/protocol/actions').ActionExecutorDeps['deploymentAction']>>()
        .mockResolvedValue({ ok: false, errorCode: 'deployment_image_unavailable', error: 'deployment_image_unavailable' });
      const result = await executeDeploymentAction(DEPLOYMENT_DEPLOY_ACTION_ID_V1, input, {
        surface: 'agent', authority: 'account_automation', serverId: profileId, serverIdentityId: homeId,
      }, { deploymentAction });
      expect(result).toMatchObject({ ok: false, errorCode: 'deployment_image_unavailable' });
      expect(deploymentAction.mock.calls.map(([actionId, args]) => [actionId, args])).toEqual([
        [DEPLOYMENT_DEPLOY_ACTION_ID_V1, { serverId: homeId, environmentId: detail.environment.id,
          targetLinkId: detail.environment.runtimeTargetLinkId, sha, requestKey: 'push-1', whenBusy: 'supersede' }],
      ]);
    } finally {
      await screen.unmount();
      await act(async () => { controller.retire(); });
    }
  },
);

it('says what Railpack built under What runs on a Railpack Environment, never the Compose file (BAG Q8)', async () => {
  const { t } = await import('@/text');
  const { ItemGroup } = await import('@/components/ui/lists/ItemGroup');
  const base = environmentDetailForHome();
  const detail = environmentDetailForHome({ content: { ...base.content,
    definition: { kind: 'repository', ref: 'main', railpack: { root: 'apps/web', port: 3000 } } } });
  const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
  const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId! }) });
  const { controller } = controllerFor({ detail, receipt: serving });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  try {
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    await waitForContent(screen, 'project-deployments.environment.services');
    const section = screen.findAllByType(ItemGroup).find(node => node.props.testID === 'project-deployments.environment.services');
    // A Railpack Environment has no Compose file to name.
    expect(section?.props.description).toBeTruthy();
    expect(String(section?.props.description)).not.toContain('Compose');
  } finally { controller.retire(); }
});

it('leads the deployed Overview with what runs, then one Definition with one Compose file row', async () => {
  const { t } = await import('@/text');
  const base = environmentDetailForHome();
  const definition = { kind: 'stored' as const, document: 'services: {app: {image: nginx:2}}', composeDigest: `sha256:${'b'.repeat(64)}`,
    contentRevision: 3, profiles: [], services: ['app'] };
  const detail = environmentDetailForHome({ content: { ...base.content, definition } });
  const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
  const fixture = createDeploymentReceiptDetailV1();
  const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId! }), content: { ...fixture.content,
    sourceIntent: { ...definition, document: 'services: {app: {image: nginx:1}}', contentRevision: 2, composeDigest: `sha256:${'a'.repeat(64)}` } } });
  const { controller } = controllerFor({ detail, receipt: serving });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  try {
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    await waitForContent(screen, 'project-deployments.environment.services');
    await waitForContent(screen, 'project-deployments.environment.definition');
    const text = screen.getTextContent();
    expect(text.indexOf(t('projects.deployments.overviewStatus.whatRunsTitle')))
      .toBeLessThan(text.indexOf(t('projects.deployments.overviewStatus.definitionTitle')));
    // One Compose file row on the page (the deployed document no longer repeats it in a second section).
    const { Item } = await import('@/components/ui/lists/Item');
    expect(screen.findAllByType(Item).filter(node => node.props.title === t('projects.deployments.composeFile'))).toHaveLength(1);
    expect(screen.findByTestId('project-deployments.receipt.definition')).toBeNull();
  } finally { controller.retire(); }
});

it.each(['detail', 'insights'] as const)('opens shared Capture from %s with private Environment content unavailable', async surface => {
  const { AppPresentationPlatformProvider } = await import('@/components/ui/presentation/AppPresentationPlatformProvider');
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const { TelemetryCaptureFixtureProvider } = await import('@/dev/testkit/fixtures/telemetryCaptureFixtures');
  const { DeploymentInsights } = await import('./DeploymentInsights');
  const account = await captureLazyActionAccountContext(scope.serverId);
  const detail = environmentDetailForHome();
  const environmentId = detail.environment.id;
  const projectSourceId = detail.environment.projectSourceId;
  const serverId = 'srv_environment_navigation';
  const collectorMachineId = 'collector-selected-for-shared-source';
  const unavailable = { ok: false as const, error: 'deployment_content_unavailable' as const };
  homes.answer(scope.serverId, `GET /v1/deployments/environments/${environmentId}`, { status: 409, body: unavailable });
  homes.answer(scope.serverId, 'POST /v1/deployments/environments/access', { body: { ok: true, items: [
    { environmentId, read: true, deploy: false, telemetryRoute: { projectSourceId, collectorMachineId } },
  ] } });
  const { controller } = controllerFor({ detail, readEnvironment: async () => ({
    ok: false, failure: { code: unavailable.error, retryable: false },
  }) });
  const invoke: import('./telemetryCaptureReads').TelemetryCaptureInvoke = async request => {
    expect(request.collectorMachineId).toBe(collectorMachineId);
    expect(request.input).toMatchObject({ source: { kind: 'environment', serverId, environmentId } });
    return { ok: true, source: { kind: 'environment', serverId, environmentId }, items: [
      { serviceName: 'qa', method: 'GET', route: '/source-a-only', requestCount: 1, errorCount: 0,
        errorRate: 0, totalDurationMs: 1, databaseTimeMs: 0 },
    ] };
  };
  const screen = await renderScreen(<AppPresentationPlatformProvider><TelemetryCaptureFixtureProvider invoke={invoke}>
    {surface === 'detail'
      ? <DeploymentEnvironmentDetail controller={controller} environmentId={environmentId} demand={shown}
          accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} review={noReview}
          destination={{ tab: 'telemetry', section: null }} onOpenReceipt={() => {}} lifetime={account.accountLifetime} />
      : <DeploymentInsights lifetime={account.accountLifetime} placement="page"
          subPath={`environment/${projectSourceId}/${environmentId}/errors`} columnVisible open={() => {}} />}
  </TelemetryCaptureFixtureProvider></AppPresentationPlatformProvider>);
  try {
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('/source-a-only'));
    expect(screen.findByTestId('project-deployments.telemetry.menu')).toBeNull();
  } finally { await screen.unmount(); controller.retire(); account.dispose(); }
});

it('waits for the serving receipt to confirm delivery of managed telemetry before asking for first data', async () => {
  const { AppPresentationPlatformProvider } = await import('@/components/ui/presentation/AppPresentationPlatformProvider');
  const { TelemetryCaptureFixtureProvider } = await import('@/dev/testkit/fixtures/telemetryCaptureFixtures');
  const { createDeferred } = await import('@/dev/testkit');
  const { t } = await import('@/text');
  const collectorId = 'collector';
  const detail = environmentDetailForHome({ environment: environmentHeaderForHome({ telemetryMachineId: collectorId }) });
  const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
  if (!servingId) throw new Error('Expected a serving receipt in the fixture');
  const settledAtMs = Date.UTC(2026, 11, 9, 12, 30);
  const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'succeeded', settledAtMs }) });
  const receipt = createDeferred<Awaited<ReturnType<DeploymentReadTransportV1['readReceipt']>>>();
  const { controller } = controllerFor({ detail, receipt: serving, readReceipt: () => receipt.promise });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const source = { kind: 'environment', serverId: scope.serverId, environmentId: detail.environment.id };
  const invoke = vi.fn(async ({ actionId }: { actionId: string }) => actionId.endsWith('/capture/status')
    ? { ok: true, source, coverage: { lostObservations: 0, reason: null }, lastReceivedAt: null }
    : { ok: true, source, items: [] });
  const screen = await renderScreen(<AppPresentationPlatformProvider><TelemetryCaptureFixtureProvider invoke={invoke}>
    <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
      accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} review={noReview}
      onOpenReceipt={() => {}} lifetime={lifetime} />
    </TelemetryCaptureFixtureProvider></AppPresentationPlatformProvider>);
  try {
    await selectEnvironmentTab(screen, 'telemetry');
    await waitForContent(screen, 'project-deployments.telemetry.collector');
    expect(invoke.mock.calls.map(([call]) => call.actionId)).toEqual(['happier.telemetry/actions/capture/endpoints/list']);
    await act(async () => receipt.resolve({ ok: true, value: { ...serving, content: {
      ...serving.content, machineResults: serving.content.machineResults.map(member => ({ ...member, currentDeploymentId: servingId,
        telemetryMachineId: collectorId, telemetryTokenHash: 'a'.repeat(64) })),
    } } }));
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(t('deploymentTelemetry.recording.waiting')));
    const banner = screen.findByTestId('project-deployments.telemetry.collector')?.props.children;
    expect(banner).toContain(t('projects.deployments.services.columnLastDeploy'));
    expect(banner).toContain(new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(settledAtMs));
    expect(banner).toContain(`${t('deploymentTelemetry.sheet.requests')} ${t('deploymentTelemetry.state.on')}`);
  } finally { await screen.unmount(); controller.retire(); }
});

it.each([false, true])('offers the existing telemetry setup for a flagged serving service (%s)', async flagged => {
  const { AppPresentationPlatformProvider } = await import('@/components/ui/presentation/AppPresentationPlatformProvider');
  const { TelemetryCaptureFixtureProvider } = await import('@/dev/testkit/fixtures/telemetryCaptureFixtures');
  const { t } = await import('@/text');
  const collectorId = 'collector';
  const base = environmentDetailForHome({ environment: environmentHeaderForHome({ telemetryMachineId: collectorId }) });
  const detail = { ...base, content: { ...base.content, template: {
    templateRef: { sourceId: 'apps', itemId: 'shop', version: '1', ref: { kind: 'content' as const, digest: `sha256:${'a'.repeat(64)}` } },
    definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}` },
    services: ['api', 'worker', 'database'], data: [{ engine: 'postgres' as const, service: 'database', port: 5432 }],
  } } };
  const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
  if (!servingId) throw new Error('Expected a serving receipt in the fixture');
  const fixture = createDeploymentReceiptDetailV1();
  const serving = createDeploymentReceiptDetailV1({ deployment: { ...fixture.deployment, id: servingId },
    content: { ...fixture.content, machineResults: fixture.content.machineResults.map(member => ({ ...member,
      activation: 'succeeded', currentDeploymentId: servingId, telemetryMachineId: collectorId, telemetryTokenHash: 'a'.repeat(64),
      telemetrySampling: [{ service: 'api', provenance: 'managed' as const },
        // The template's database declares no OTLP keys either; it is never asked to send telemetry.
        { service: 'database', declaresNoOtlpKeys: true as const },
        ...(flagged ? [{ service: 'worker', declaresNoOtlpKeys: true as const }] : [])],
    })) } });
  const { controller } = controllerFor({ detail, receipt: serving });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const source = { kind: 'environment', serverId: scope.serverId, environmentId: detail.environment.id };
  const invoke = vi.fn(async ({ actionId }: { actionId: string }) => actionId.endsWith('/capture/status')
    ? { ok: true, source, coverage: { lostObservations: 0, reason: null }, lastReceivedAt: 1_700_000_000_000 }
    : { ok: true, source, items: [] });
  const screen = await renderScreen(<AppPresentationPlatformProvider><TelemetryCaptureFixtureProvider invoke={invoke}>
    <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
      accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} review={noReview}
      onOpenReceipt={() => {}} lifetime={lifetime} />
    </TelemetryCaptureFixtureProvider></AppPresentationPlatformProvider>);
  try {
    await selectEnvironmentTab(screen, 'telemetry');
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(t('deploymentTelemetry.recording.receiving', {
      time: new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(1_700_000_000_000),
    })));
    const requests = screen.findByTestId('project-deployments.telemetry.readiness.requests');
    const handoff = screen.findByTestId('project-deployments.telemetry.requests.add-telemetry');
    if (flagged) {
      expect(requests?.findAll(node => typeof node.props.children === 'string' && node.props.children.includes('worker'))).not.toHaveLength(0);
      expect(requests?.findAll(node => typeof node.props.children === 'string' && node.props.children.includes('api'))).toHaveLength(0);
      expect(requests?.findAll(node => typeof node.props.children === 'string' && node.props.children.includes('database'))).toHaveLength(0);
      expect(handoff).not.toBeNull();
    } else {
      expect(handoff).toBeNull();
    }
  } finally { await screen.unmount(); controller.retire(); }
});

it('shows redeploy pending instead of Receiving after rotating the native telemetry credential until redeploy', async () => {
  const { AppPresentationPlatformProvider } = await import('@/components/ui/presentation/AppPresentationPlatformProvider');
  const { TelemetryCaptureFixtureProvider } = await import('@/dev/testkit/fixtures/telemetryCaptureFixtures');
  const { createDeploymentVariableBindingV1 } = await import('@happier-dev/deployment-protocol/testing/v1');
  const { t } = await import('@/text');
  const collectorId = 'collector';
  const previousSecret = {
    ...createDeploymentVariableBindingV1({
      phase: 'runtime', name: 'OTEL_EXPORTER_OTLP_HEADERS',
      source: { kind: 'secret', ref: 'happier:shared-secret:v1:previous-telemetry-secret', resourceRevision: 1 },
    }),
    managedBy: 'telemetry' as const,
    valueFormat: 'otelAuthorizationHeader' as const,
  };
  const rotatedSecret = {
    ...createDeploymentVariableBindingV1({
      phase: 'runtime', name: 'OTEL_EXPORTER_OTLP_HEADERS',
      source: { kind: 'secret', ref: 'happier:shared-secret:v1:rotated-telemetry-secret', resourceRevision: 1 },
    }),
    managedBy: 'telemetry' as const,
    valueFormat: 'otelAuthorizationHeader' as const,
  };
  const baseDetail = environmentDetailForHome({ environment: environmentHeaderForHome({ telemetryMachineId: collectorId }) });
  const detail = {
    ...baseDetail,
    content: { ...baseDetail.content, bindings: [rotatedSecret] },
  };
  const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
  if (!servingId) throw new Error('Expected a serving receipt in the fixture');
  const fixture = createDeploymentReceiptDetailV1();
  if (fixture.content.sourceIntent.kind !== 'repository') throw new Error('Expected repository fixture');
  const makeReceipt = (deploymentId: string, binding: typeof previousSecret, tokenHash: string) => createDeploymentReceiptDetailV1({
    deployment: { ...fixture.deployment, id: deploymentId },
    content: {
      ...fixture.content,
      machineResults: fixture.content.machineResults.map(member => ({
        ...member, activation: 'succeeded', currentDeploymentId: deploymentId,
        telemetryMachineId: collectorId, telemetryTokenHash: tokenHash,
      })),
      ownServer: {
        approvedInputBasis: {
          v: 1, environmentId: detail.environment.id, environmentRevision: detail.environment.revision,
          targetLinkId: fixture.deployment.targetLinkId, targetLinkRevision: 1, sourceIntent: fixture.content.sourceIntent,
          manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
          services: ['app'], profiles: [], members: [{ machineId: 'machine-a', installationId: 'installation-a' }],
          bindings: [binding], images: fixture.content.images,
        },
      },
    },
  });
  const preRedeploy = makeReceipt(servingId, previousSecret, 'a'.repeat(64));
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const source = { kind: 'environment', serverId: scope.serverId, environmentId: detail.environment.id };
  const invoke = vi.fn(async ({ actionId }: { actionId: string }) => actionId.endsWith('/capture/status')
    ? { ok: true, source, coverage: { lostObservations: 0, reason: null }, lastReceivedAt: 1_700_000_000_000 }
    : { ok: true, source, items: [] });
  const receivingText = t('deploymentTelemetry.recording.receiving', {
    time: new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(1_700_000_000_000),
  });

  // Before redeploy: serving receipt still holds the pre-rotation credential on the same collector.
  const before = controllerFor({ detail, receipt: preRedeploy });
  const screenBefore = await renderScreen(<AppPresentationPlatformProvider><TelemetryCaptureFixtureProvider invoke={invoke}>
    <DeploymentEnvironmentDetail controller={before.controller} environmentId={detail.environment.id} demand={shown}
      accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} review={noReview}
      onOpenReceipt={() => {}} lifetime={lifetime} />
    </TelemetryCaptureFixtureProvider></AppPresentationPlatformProvider>);
  try {
    await selectEnvironmentTab(screenBefore, 'telemetry');
    await waitForContent(screenBefore, 'project-deployments.telemetry.collector');
    expect(screenBefore.getTextContent()).toContain(t('deploymentTelemetry.recording.nextDeploy'));
    expect(screenBefore.getTextContent()).not.toContain(receivingText);
  } finally { await screenBefore.unmount(); before.controller.retire(); }

  // After redeploy: serving receipt holds the rotated credential on the same collector.
  const redeployed = makeReceipt(servingId, rotatedSecret, 'b'.repeat(64));
  const after = controllerFor({ detail, receipt: redeployed });
  const screenAfter = await renderScreen(<AppPresentationPlatformProvider><TelemetryCaptureFixtureProvider invoke={invoke}>
    <DeploymentEnvironmentDetail controller={after.controller} environmentId={detail.environment.id} demand={shown}
      accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} review={noReview}
      onOpenReceipt={() => {}} lifetime={lifetime} />
    </TelemetryCaptureFixtureProvider></AppPresentationPlatformProvider>);
  try {
    await selectEnvironmentTab(screenAfter, 'telemetry');
    await waitForHomeGovernance(() => expect(screenAfter.getTextContent()).toContain(receivingText));
    expect(screenAfter.getTextContent()).not.toContain(t('deploymentTelemetry.recording.nextDeploy'));
  } finally { await screenAfter.unmount(); after.controller.retire(); }
});

it.each([true, false])('shows app-controlled telemetry only for a serving member (serving: %s)', async current => {
  const { AppPresentationPlatformProvider } = await import('@/components/ui/presentation/AppPresentationPlatformProvider');
  const { ModalProvider } = await import('@/modal');
  const { t } = await import('@/text');
  const detail = environmentDetailForHome({ environment: environmentHeaderForHome({ telemetryMachineId: 'collector' }) });
  const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
  if (!servingId) throw new Error('Expected a serving receipt in the fixture');
  const fixture = createDeploymentReceiptDetailV1();
  const serving = createDeploymentReceiptDetailV1({ deployment: { ...fixture.deployment, id: servingId },
    content: { ...fixture.content, machineResults: fixture.content.machineResults.map(member => ({ ...member,
      currentDeploymentId: current ? servingId : 'previous-deployment',
      telemetrySampling: [{ service: 'app', provenance: 'authored', collectorOrigin: 'appOwned' }],
    })) } });
  const { controller } = controllerFor({ detail, receipt: serving });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const screen = await renderScreen(<AppPresentationPlatformProvider><ModalProvider>
    <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
      accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} review={noReview}
      onOpenReceipt={() => {}} lifetime={lifetime} />
    </ModalProvider></AppPresentationPlatformProvider>);
  try {
    await waitForContent(screen, 'project-deployments.environment.services');
    await selectEnvironmentTab(screen, 'telemetry');
    const collector = screen.findByTestId('project-deployments.telemetry.app-collector');
    if (current) expect(collector?.props.children).toContain('app');
    else expect(collector).toBeNull();
    await screen.pressByTestIdAsync('project-deployments.telemetry.menu');
    await waitForContent(screen, 'project-deployments.telemetry.menu.settings');
    await screen.pressByTestIdAsync('project-deployments.telemetry.menu.settings');
    await waitForContent(screen, 'project-deployments.telemetry.sampling');
    if (current) expect(screen.getTextContent()).toContain(t('deploymentTelemetry.sheet.samplingAuthored'));
    else expect(screen.getTextContent()).not.toContain(t('deploymentTelemetry.sheet.samplingAuthored'));
    expect(screen.getTextContent().includes(t('deploymentTelemetry.sheet.samplingUnset'))).toBe(!current);
  } finally { await screen.unmount(); controller.retire(); }
});

it.each(['move', 'managed'] as const)('opens the existing database %s review from a failed stateful Receipt', async remedy => {
  const { ModalProvider } = await import('@/modal');
  const base = environmentDetailForHome();
  const targetLinks = base.targetLinks.map(link => ({
    ...link, targetLink: { ...link.targetLink,
      predecessorTargetLinkId: 'incumbent-target',
      machines: [...link.targetLink.machines, 'second'],
      members: [...link.targetLink.members, { machineId: 'second', installationId: 'second-install', state: 'joining' as const }],
    },
  }));
  const detail = { ...base, targetLinks, content: { ...base.content,
    template: {
      templateRef: { sourceId: 'apps', itemId: 'postgres', version: '17', ref: { kind: 'content' as const, digest: `sha256:${'a'.repeat(64)}` } },
      definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}` },
      services: ['database', 'other'], data: [
        { engine: 'postgres' as const, service: 'database', port: 5432 },
        { engine: 'postgres' as const, service: 'other', port: 5432 },
      ],
    },
    backup: {
      configRevision: 1, occurrenceId: 'backup:repository', destinationRef: { pluginId: 'happier.backup.destinations', localId: 'local' },
      config: { path: '/fixture/backup' }, credentialBindings: [], ownership: { environmentId: base.environment.id, prefix: 'fixture' },
      sources: [{ kind: 'dump' as const, sourceId: 'database', service: 'database', consistency: 'logical' as const }],
      retention: { kind: 'keepEverything' as const },
    },
  } };
  const failed = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
    id: 'stateful-refusal', targetLinkId: detail.environment.runtimeTargetLinkId!, state: 'failed',
  }) });
  const receipt = { ...failed, content: DeploymentOwnServerContentV1Schema.parse({ ...failed.content,
    failure: { code: 'stateful_service_multi_machine', phase: 'activate', statefulService: 'database' },
  }) };
  const { controller } = controllerFor({ detail, history: [receipt] });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id, deployment: receipt.deployment.id });
  const screen = await renderScreen(<ModalProvider><ProjectDeploymentsView controller={controller}
    demand={shown} accountId={scope.accountId} serverId={scope.serverId} sourceId={scope.projectSourceId} lifetime={lifetime} />
  </ModalProvider>);
  try {
    const recover = 'project-deployments.receipt.outcome.failed.recovery';
    await waitForContent(screen, recover);
    await screen.pressByTestIdAsync(recover);
    const id = remedy === 'move' ? 'project-deployments.environment.databaseRecovery.move:database'
      : 'project-deployments.environment.databaseRecovery.managed';
    await waitForContent(screen, id);
    expect(screen.findByTestId('project-deployments.environment.databaseRecovery.move:other')).toBeNull();
    await screen.pressByTestIdAsync(id);
    if (remedy === 'move') {
      await waitForContent(screen, 'project-deployments.move.source.servers');
      expect(screen.findByTestId('project-deployments.move.copy')?.props.disabled).toBe(true);
    } else {
      await waitForContent(screen, 'managed-data');
    }
  } finally { await screen.unmount(); controller.retire(); }
});

// ENV-REINSTALL-1123 (owner 11-23): a reinstalled Machine keeps its Environment. The read's `runtimeReinstall` is the
// trigger; the Overview offers one "Reinstall on this Machine", or says why it can't when someone else controls it.
it.each([true, false])('offers Reinstall on this Machine from the read, with what stays and which secrets re-seal (available: %s)', async available => {
  const { t } = await import('@/text');
  const { ModalProvider } = await import('@/modal');
  const base = environmentDetailForHome();
  const runtime = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink;
  const machineId = runtime.machines[0]!;
  const detail = { ...base, runtimeReinstall: { reason: 'machine_installation_replaced' as const,
    machines: [{ machineId, retiredInstallationId: 'retired-installation', currentInstallationId: 'current-installation' }],
    available, actionIds: ['deployments.targets.link', 'deployments.bindings.set', 'deployments.deploy'] as ['deployments.targets.link', 'deployments.bindings.set', 'deployments.deploy'],
    savedSecrets: { reseal: ['secret-kept'], reenter: ['secret-lost'] } } };
  const { controller } = controllerFor({ detail });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const { createDeploymentActions } = await import('./deploymentActions');
  const actions = createDeploymentActions(lifetime, scope.projectSourceId);
  try {
    const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} disposition={actions} />
    </ModalProvider>);
    await waitForContent(screen, 'project-deployments.environment.reinstall');
    const action = 'project-deployments.environment.reinstall.action';
    if (!available) {
      expect(screen.findByTestId(action)).toBeNull();
      expect(screen.getTextContent()).toContain(t('projects.deployments.overviewStatus.reinstallUnavailable'));
      return;
    }
    await screen.pressByTestIdAsync(action);
    await waitForContent(screen, 'project-deployments.reinstall.confirm');
    expect(screen.findByTestId('project-deployments.reinstall.reseal.secret-kept')).not.toBeNull();
    expect(screen.findByTestId('project-deployments.reinstall.reenter.secret-lost')).not.toBeNull();
    expect(screen.findByTestId('project-deployments.reinstall.fact.backups')).not.toBeNull();
  } finally { controller.retire(); }
});

it.each(['succeeded', 'refused'] as const)('continues settled Reinstall into ordinary Deploy (%s)', async settlement => {
  const { ModalProvider } = await import('@/modal');
  const { createDeploymentActions } = await import('./deploymentActions');
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
  const { DeploymentActionInputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
  const base = environmentDetailForHome();
  const runtime = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink;
  const machineId = runtime.machines[0]!;
  const installationId = 'current-installation';
  const targetLinkId = 'replacement-link';
  const environmentId = base.environment.id;
  const detail = { ...base, content: { ...base.content, definition: { kind: 'stored' as const,
    document: 'services: {app: {image: nginx:1}}', composeDigest: `sha256:${'a'.repeat(64)}`,
    contentRevision: 1, profiles: [], services: ['app'],
  } }, runtimeReinstall: { reason: 'machine_installation_replaced' as const,
    machines: [{ machineId, retiredInstallationId: runtime.members[0]!.installationId, currentInstallationId: installationId }],
    available: true, actionIds: ['deployments.targets.link', 'deployments.bindings.set', 'deployments.deploy'] as ['deployments.targets.link', 'deployments.bindings.set', 'deployments.deploy'],
    savedSecrets: { reseal: [], reenter: [] } } };
  const { controller } = controllerFor({ detail });
  const account = await captureLazyActionAccountContext(scope.serverId);
  const actions = createDeploymentActions(account.accountLifetime, scope.projectSourceId);
  const effects: string[] = [];
  const receipts: string[] = [];
  const openRecovery = vi.fn();
  const reviewDigest = 'R'.repeat(43);
  const placement = { machineId, installationId, tokenEpoch: 0,
    deploymentSource: { id: detail.environment.projectSourceId, revision: 1 } };
  const answerHomeRead = (revision: number, linked: boolean) => {
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${environmentId}`, { body: {
      ok: true, environment: { ...detail.environment, revision, ...(linked ? { runtimeTargetLinkId: targetLinkId } : {}) },
      targetLinks: linked ? [{ ...runtime, id: targetLinkId,
        members: [{ machineId, installationId, state: 'active' }], activeDeploymentId: undefined }] : [runtime],
    } });
  };
  answerHomeRead(detail.environment.revision, false);
  await answerExternalActionAccountForHome(homes, scope.serverId, { ...placement, actionId: 'deployments.targets.link',
    execute: raw => {
      expect(DeploymentActionInputSchemasV1['deployments.targets.link'].parse(raw)).toMatchObject({
        environmentId, replacesLinkId: runtime.id, machines: [{ machineId, installationId }],
      });
      effects.push('link');
      answerHomeRead(detail.environment.revision + 1, true);
      return { ok: true, environmentId, revision: detail.environment.revision + 1, targetLinkId, targetLinkRevision: 1 };
    },
  });
  await answerExternalActionAccountForHome(homes, scope.serverId, { ...placement, actionId: 'deployments.bindings.set',
    execute: raw => {
      expect(DeploymentActionInputSchemasV1['deployments.bindings.set'].parse(raw)).toMatchObject({
        environmentId, expectedRevision: detail.environment.revision + 1, set: [], remove: [],
      });
      effects.push('seal');
      answerHomeRead(detail.environment.revision + 2, true);
      return { ok: true, environmentId, revision: detail.environment.revision + 2 };
    },
  });
  await answerExternalActionAccountForHome(homes, scope.serverId, { ...placement, actionId: 'deployments.deploy',
    requesterInvocation: 'optional',
    failure: result => result && typeof result === 'object' && 'reviewRequired' in result
      ? { errorCode: 'action_interactive_review_required', error: 'action_interactive_review_required',
          details: { review: { actionArgs: result.reviewRequired, preview: { summary: 'Deploy to the replaced installation' } }, reviewDigest } }
      : result && typeof result === 'object' && 'errorCode' in result && result.errorCode === 'secret_missing'
        ? { errorCode: result.errorCode, error: result.errorCode }
        : null,
    execute: (raw, ctx) => {
      const input = DeploymentActionInputSchemasV1['deployments.deploy'].parse(raw);
      expect(input).toMatchObject({ environmentId, targetLinkId });
      if (ctx.invocation?.presentUserConfirmation?.reviewDigest !== reviewDigest) {
        effects.push('review');
        return { reviewRequired: input };
      }
      effects.push('deploy');
      if (settlement === 'refused') return { errorCode: 'secret_missing' };
      return { ok: true, environmentId, revision: detail.environment.revision + 2,
        deploymentId: 'reinstall-receipt', deploymentRevision: 1, state: 'succeeded' };
    },
  });
  let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
  try {
    screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
      environmentId={environmentId} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={actions.deploy} review={{ ...noReview, openRecovery }} onOpenReceipt={id => receipts.push(id)}
      lifetime={account.accountLifetime} disposition={actions} />
    </ModalProvider>);
    await waitForContent(screen, 'project-deployments.environment.reinstall.action');
    await screen.pressByTestIdAsync('project-deployments.environment.reinstall.action');
    await waitForContent(screen, 'project-deployments.reinstall.confirm');
    act(() => { screen!.pressByTestId('project-deployments.reinstall.confirm'); });
    await waitForHomeGovernance(async () => {
      await act(async () => {});
      if (screen!.findByTestId('project-deployments.reinstall.refused-details-toggle')) {
        await screen!.pressByTestIdAsync('project-deployments.reinstall.refused-details-toggle');
        throw new Error(`Reinstall refused: ${screen!.findByTestId('project-deployments.reinstall.refused-details-code')?.props.children}`);
      }
      expect(effects).toEqual(['link', 'seal', 'review']);
      expect(screen!.findByTestId('actions.confirmation-review.decision-approve')).not.toBeNull();
    });
    await screen.pressByTestIdAsync('actions.confirmation-review.decision-approve');
    await waitForHomeGovernance(() => {
      expect(effects).toEqual(['link', 'seal', 'review', 'deploy']);
      // The Overview never opens the receipt by itself after its Deploy (R17-D7).
      expect(receipts).toEqual([]);
    });
    if (settlement === 'refused') {
      // A lagging Environment read can still carry the pre-relink notice. Keep the new Deploy remedy visible.
      const remedy = 'project-deployments.outcome.refused.other.action';
      await waitForHomeGovernance(() => expect(screen!.findByTestId(remedy)).not.toBeNull());
      await screen.pressByTestIdAsync(remedy);
      expect(openRecovery).toHaveBeenCalledWith('variables', undefined);
    }
  } finally { await screen?.unmount(); controller.retire(); account.dispose(); }
});

// Deploy from CI closes the Overview (pfc-redesign r4 dEnvOv KEEP, owner-approved 11-13).
it.each(['repository', 'stored'] as const)('opens CI token setup only for a %s Environment', async kind => {
  const { ModalProvider } = await import('@/modal');
  const base = environmentDetailForHome();
  const detail = environmentDetailForHome({ content: { ...base.content,
    definition: kind === 'repository' ? { kind, ref: 'main', compose: { path: 'compose.yaml', profiles: [], services: ['app'] } }
      : { kind, document: 'services: {app: {image: nginx:1}}', composeDigest: `sha256:${'a'.repeat(64)}`,
        contentRevision: 1, profiles: [], services: ['app'] },
  } });
  const { controller } = controllerFor({ detail });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  try {
    const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} /></ModalProvider>);
    await waitForContent(screen, 'project-deployments.environment.services');
    if (kind === 'stored') {
      expect(screen.findByTestId('project-deployments.environment.ci')).toBeNull();
    } else {
      expect(screen.findByTestId('project-deployments.environment.ci')).not.toBeNull();
      await screen.pressByTestIdAsync('project-deployments.environment.ci');
      await waitForContent(screen, 'project-deployments.environment.ci.sheet');
    }
  } finally { await act(async () => { controller.retire(); }); }
});

it('keeps a hyphenated Machine name whole inside the What runs sentence (QA-DEPLOY #37)', async () => {
  const { createMachineFixture, createMachineMetadataFixture } = await import('@/dev/testkit');
  const { keepNamesWhole } = await import('@/utils/text/keepNamesWhole');
  const { storage } = await import('@/sync/domains/state/storage');
  const detail = environmentDetailForHome();
  // The fixture's runtime, build and controller Machine are one Machine.
  const machineIds = [detail.environment.controllerMachineId];
  const { controller } = controllerFor({ detail });
  storage.setState({ profileScope: { serverId: scope.serverId, accountId: scope.accountId } });
  storage.getState().applyMachines(machineIds.map(id => createMachineFixture({ id, installationId: `${id}-install`,
    metadata: createMachineMetadataFixture({ host: 'NLDW4-5-40-40' }) })), true,
  { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
    demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone deploy={null}
    review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
  try {
    await waitForContent(screen, 'project-deployments.environment.services');
    const section = screen.root.findAll(node => node.props.testID === 'project-deployments.environment.services'
      && typeof node.props.description === 'string')[0];
    const description = String(section?.props.description ?? '');
    expect(description).toContain('NLDW4');
    // The sentence wraps between words at 320, never inside the name; the header fact keeps the name as stored.
    expect(description).toContain(keepNamesWhole('NLDW4-5-40-40'));
    expect(description).not.toContain('NLDW4-5-40-40');
  } finally { await screen.unmount(); await act(async () => { controller.retire(); }); }
});

it('shows the declared login username and first-admin warning; the serving images stay on the receipt (PAGE-ACCEPT-176 D6)', async () => {
  const base = environmentDetailForHome();
  const detail = environmentDetailForHome({ content: { ...base.content,
    template: { templateRef: { sourceId: 'catalog', itemId: 'app', version: '1',
      ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } },
      definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` }, services: ['app'],
      firstRunSetup: true, loginFields: { username: 'APP_USER', password: 'APP_PASSWORD' } },
    bindings: [{ purpose: 'variable', name: 'APP_USER', phase: 'runtime', source: { kind: 'value', value: 'owner' } }],
  } });
  const receipt = createDeploymentReceiptDetailV1();
  const { controller } = controllerFor({ detail, receipt });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  try {
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    await waitForContent(screen, 'project-deployments.environment.services');
    const username = screen.findHostByTestId('project-deployments.environment.services.login.username');
    expect(username).not.toBeNull();
    expect(screen.getTextContent()).toContain('owner');
    expect(screen.findByTestId('project-deployments.environment.services.firstRun')).not.toBeNull();
    expect(screen.findHostByTestId('project-deployments.environment.services.image:app')).toBeNull();
    expect(screen.getTextContent()).not.toContain(`sha256:${'b'.repeat(64)}`);
    // No admitted address means no speculative external link; the existing Domains tab is the remedy.
    await screen.pressByTestIdAsync('project-deployments.environment.services.firstRun.domains');
    await waitForHomeGovernance(async () => {
      await act(async () => {});
      expect(screen.findHostByTestId('project-deployments.environment.tab:domains')?.props.accessibilityState?.selected).toBe(true);
    });
  } finally { await act(async () => { controller.retire(); }); }
});

beforeEach(async () => {
  installHomeGovernanceBoundaries(homes);
  scope.serverId = await homes.addHome({ name: 'Environment navigation', serverUrl: 'https://environment-navigation.test',
    accountId: scope.accountId, serverIdentityId: 'srv_environment_navigation', currentAccount: true });
  const { resolveServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');
  const resolution = await resolveServerCredentialAccountScope(scope.serverId);
  if (resolution.kind !== 'bound') throw new Error('Expected the Environment Account scope');
  scope.serverId = resolution.scope.serverId;
});

it.each(['current', 'predecessor-only', 'unlinked', 'edited-primary', 'other-service'] as const)('uses the serving receipt address for first sign-in (%s)', async selection => {
  const base = environmentDetailForHome();
  const detail = { ...base, environment: { ...base.environment,
    runtimeTargetLinkId: selection === 'unlinked' ? undefined : base.environment.runtimeTargetLinkId },
    content: { ...base.content,
      definition: selection === 'edited-primary' && base.content.definition.kind === 'repository' && base.content.definition.compose
        ? { ...base.content.definition, compose: { ...base.content.definition.compose, primaryService: 'draft' } } : base.content.definition,
      template: { templateRef: { sourceId: 'catalog', itemId: 'app', version: '1',
      ref: { kind: 'content' as const, digest: `sha256:${'a'.repeat(64)}` } },
      definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
      services: ['app'], firstRunSetup: true as const } } };
  const address = (id: string, targetLinkId: string, hostname: string, service = 'app') => ({
    domain: { v: 1 as const, id, environmentId: detail.environment.id, targetLinkId, revision: 1, state: 'active' as const,
      contentArtifactId: `content-${id}`, contentHeaderVersion: 1, contentBodyVersion: 1,
      createdByAccountId: scope.accountId, createdAtMs: 1, updatedAtMs: 1 },
    title: hostname, content: { hostname, target: { service, containerPort: 3000 } },
  });
  const serves = selection === 'current' || selection === 'edited-primary';
  const runtimeLinkId = base.environment.runtimeTargetLinkId!;
  const items = [address('previous', 'previous-link', 'previous.example.test'),
    // The app's sign-in is at its primary service, never at another service's Domain.
    ...(selection === 'edited-primary' || selection === 'other-service' ? [address('draft', runtimeLinkId, 'draft.example.test', 'draft')] : []),
    ...(serves ? [address('current', runtimeLinkId, 'current.example.test')] : [])];
  const { controller } = controllerFor({ detail, listDomains: async () => ({ ok: true, value: { items, nextCursor: null } }) });
  const observedDomains = controller.acquireDomains(detail.environment.id, {}, { mounted: false, visible: false, focused: false });
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
    demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
    review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
  try {
    const { DeploymentAdminLogin } = await import('./DeploymentAdminLogin');
    await waitForHomeGovernance(() => {
      // An Environment with no active deployment defers the Domains read until the Domains tab opens.
      expect(observedDomains.getSnapshot().status).toBe(selection === 'unlinked' ? 'idle' : 'ready');
      expect(screen.findAllByType(DeploymentAdminLogin)[0]?.props.servingUrl ?? null)
        .toBe(serves ? 'https://current.example.test/' : null);
    });
    expect(screen.findByTestId('project-deployments.environment.services.firstRun.open') !== null).toBe(serves);
  } finally { await screen.unmount(); observedDomains.release(); controller.retire(); }
});

/** The network boundary only; the shared controller, projections and page composition run for real. */
function controllerFor<TDetail extends OpenedEnvironmentDetailFixture = MachineBackedEnvironmentDetailFixture>(
  input: Readonly<{
    detail?: TDetail;
    homeId?: string;
    receipt?: ReturnType<typeof createDeploymentReceiptDetailV1>;
    history?: readonly ReturnType<typeof createDeploymentReceiptDetailV1>[];
    destinations?: readonly ReturnType<typeof createDeploymentEnvironmentHeaderV1>[];
    onListEnvironments?: () => void;
    onListHistory?: () => void;
    listEnvironments?: DeploymentReadTransportV1['listEnvironments'];
    listDomains?: DeploymentReadTransportV1['listDomains'];
    observeEnvironmentHealth?: DeploymentReadTransportV1['observeEnvironmentHealth'];
    /** A read that has not answered yet (the serving receipt still loading). */
    readReceipt?: DeploymentReadTransportV1['readReceipt'];
    /** The Environment as it changes while the page is open (a deploy that finished). */
    readEnvironment?: DeploymentReadTransportV1['readEnvironment'];
  }>,
) {
  const detail = input.detail ?? environmentDetailForHome();
  const receipt = input.receipt ?? createDeploymentReceiptDetailV1();
  const retained = input.history ?? [receipt];
  const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
  const servingBase = createDeploymentReceiptDetailV1();
  if (servingBase.content.sourceIntent.kind !== 'repository') throw new Error('Expected repository fixture');
  const servingIntent = { ...servingBase.content.sourceIntent, sha: 'f'.repeat(40) };
  const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId ?? 'not-serving' }),
    content: { ...servingBase.content, sourceIntent: servingIntent, ownServer: { approvedInputBasis: {
      v: 1, environmentId: detail.environment.id, environmentRevision: detail.environment.revision,
      targetLinkId: servingBase.deployment.targetLinkId, targetLinkRevision: 1, sourceIntent: servingIntent,
      manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
      services: ['app'], profiles: [], members: [{ machineId: 'machine-a', installationId: 'installation-a' }],
      bindings: [], images: servingBase.content.images,
    } } } });
  const transport: DeploymentReadTransportV1 = {
    listDomains: input.listDomains ?? (async () => ({ ok: true, value: { items: [], nextCursor: null } })),
    listEnvironments: input.listEnvironments ?? (async () => { input.onListEnvironments?.(); return ({
      ok: true,
      value: {
        items: [
          { environment: detail.environment, title: detail.content.name },
          ...(input.destinations ?? []).map(environment => ({ environment, title: environment.id })),
        ],
        nextCursor: null,
      },
    }); }),
    readEnvironment: input.readEnvironment ?? (async () => ({ ok: true, value: detail })),
    ...(input.observeEnvironmentHealth ? { observeEnvironmentHealth: input.observeEnvironmentHealth } : {}),
    listHistory: async () => {
      input.onListHistory?.();
      return {
        ok: true,
        value: { ok: true, items: [...retained, ...(servingId && !retained.some(row => row.deployment.id === servingId) ? [serving] : [])]
          .map(row => {
            // The real transport's per-row projection: revision title, source, the recorded failure and captured actor.
            const entry = projectDeploymentReceiptHistoryEntryV1(row);
            return { ...row.deployment, source: entry.source, failure: entry.failure, ...(entry.actor ? { actor: entry.actor } : {}),
              ...(entry.historyTitle ? { title: entry.historyTitle } : {}) };
          }), nextCursor: null },
      };
    },
    readReceipt: input.readReceipt ?? (async (_scope, _environmentId, id) => ({ ok: true,
      value: retained.find(row => row.deployment.id === id) ?? (id === receipt.deployment.id ? receipt : serving) })),
  };
  return {
    controller: createDeploymentReadControllerV1({ scope: input.homeId ? { ...scope, serverId: input.homeId } : scope, transport }),
    detail,
    receipt,
  };
}

describe('A removed Environment (PAGE-ACCEPT-100 D17)', () => {
  it('says it is gone instead of drawing a live page, using accurate copy when it had past deployments', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, environment: { ...base.environment, deletedAtMs: 1_700_000_000_000 } };
    const { controller } = controllerFor({ detail });
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={{ mounted: true, visible: true, focused: true }} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={{ pendingId: null, request: () => {}, open: () => {} }} onOpenReceipt={() => {}} />,
    );
    try {
      await waitForTestEvent(screen.subscribe, () => screen.findByTestId('project-deployments.environment.removed'),
        (node) => node !== null);
      expect(screen.findByTestId('project-deployments.environment.serving.none')).toBeNull();
      expect(screen.findByTestId('project-deployments.environment.data')).toBeNull();
      expect(screen.getTextContent()).toContain('Its services, route and release folders are gone. Past deployments stay in history.');
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('does not claim services, route, and release folders are gone when the removed Environment never deployed', async () => {
    const base = environmentDetailForHome();
    const detail = {
      ...base,
      environment: { ...base.environment, deletedAtMs: 1_700_000_000_000 },
      targetLinks: base.targetLinks.map((entry) => ({
        ...entry,
        targetLink: { ...entry.targetLink, activeDeploymentId: undefined, state: 'configured' as const },
      })),
    };
    const { controller } = controllerFor({ detail, history: [] });
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={{ mounted: true, visible: true, focused: true }} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={{ pendingId: null, request: () => {}, open: () => {} }} onOpenReceipt={() => {}} />,
    );
    try {
      await waitForTestEvent(screen.subscribe, () => screen.findByTestId('project-deployments.environment.removed'),
        (node) => node !== null);
      await waitForTestEvent(screen.subscribe, () => screen.getTextContent(),
        (text) => text.includes('It was removed before anything was deployed.'));
      expect(screen.getTextContent()).not.toContain('Its services, route and release folders are gone');
    } finally { await screen.unmount(); controller.retire(); }
  });
});

describe('Project deployments page', () => {
  it.each([
    { phone: false, stored: false, ready: false }, { phone: true, stored: false, ready: false },
    { phone: false, stored: true, ready: false }, { phone: true, stored: true, ready: false },
    // Once Deploy leads, the Environment's agent actions are a titled section of their own, never a bare control (QA-DEPLOY #36).
    { phone: false, stored: false, ready: true }, { phone: true, stored: false, ready: true },
  ])('shows the Environment catalog action with a serving deployment (phone=$phone, stored=$stored, ready=$ready)', async ({ phone, stored, ready }) => {
    const { createDeferred } = await import('@/dev/testkit');
    const catalogAnswer = createDeferred<void>();
    const { configureConnectedServerSocketBoundary, restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const { answerSourceDeclaredAccountPluginForHome, prepareSourceDeclaredAccountPluginsForTest } = await import('@/dev/testkit/harness/portableAccountPlugin');
    const { answerTriageFailureCatalogForHome } = await import('@/dev/testkit/harness/triageFailureActionBoundary');
    const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
    const { TRIAGE_PLUGIN } = await import('../../../../../../packages/plugins/triage/src/definition');
    const { createTestkitAccountKv } = await import('../../../../../../packages/plugins/triage/src/settings/testkit/accountKv.test-support');
    const { administerTriageAction } = await import('../../../../../../packages/plugins/triage/src/actions/actionsCatalog');
    const { TRIAGE_ACTIONS_ACCOUNT_KV_KEY_V1 } = await import('../../../../../../packages/plugins/triage/src/settings/actions');
    const serverUrl = 'https://environment-navigation.test';
    const serverIdentityId = 'srv_environment_navigation';
    const catalog = createTestkitAccountKv();
    const created = await administerTriageAction({ v: 1, kind: 'create', expectedRevision: 'absent',
      label: 'Set it up', enabled: true, appliesTo: ['deploymentEnvironment'], profileId: null,
      workspaceMode: 'repository', target: { kind: 'agent', promptInvocationId: 'environment-setup', delivery: 'compose' } },
    { catalog: catalog.catalog(TRIAGE_ACTIONS_ACCOUNT_KV_KEY_V1), mintActionId: () => 'environment.set-up' });
    expect(created.status).toBe('applied');
    answerSourceDeclaredAccountPluginForHome(homes, scope.serverId, TRIAGE_PLUGIN.manifest.id);
    const installTriage = await prepareSourceDeclaredAccountPluginsForTest([{ manifest: TRIAGE_PLUGIN.manifest,
      activate: TRIAGE_PLUGIN.activateAccount, packageName: '@happier-dev/plugins-triage' }]);
    const connection = await restoreServerAccountForTest({ serverUrl, serverIdentityId,
      accountId: scope.accountId, credentials: { token: createAccountTokenForTests(scope.accountId, { currentAccount: true }) },
      configureSocket: configureConnectedServerSocketBoundary, request: homes.request });
    let installed: Awaited<ReturnType<typeof installTriage>> | undefined;
    let controller: ReturnType<typeof controllerFor>['controller'] | undefined;
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      const lifetime = captureActiveServerAccountScopeLifetime();
      if (!lifetime) throw new Error('Expected the Environment Account lifetime');
      installed = await installTriage({ accountLifetime: lifetime, publishProjection: true });
      const base = environmentDetailForHome();
      const detail = stored ? environmentDetailForHome({ content: { ...base.content, definition: {
        kind: 'stored', document: 'services:\n  app:\n    image: app:tested\n', contentRevision: 1,
        composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['app'],
      } } }) : base;
      expect(detail.targetLinks.some(row => row.targetLink.activeDeploymentId)).toBe(true);
      const entry = await catalog.kv.get(TRIAGE_ACTIONS_ACCOUNT_KV_KEY_V1);
      if (!entry) throw new Error('Expected a configured Triage catalog row');
      const catalogPath = answerTriageFailureCatalogForHome(homes, scope.serverId, entry, catalogAnswer.promise);
      ({ controller } = controllerFor({ detail }));
      screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={phone}
        deploy={ready ? vi.fn(async () => { throw new Error('Deploy is not invoked by this presentation test'); }) : null}
        review={noReview} onOpenReceipt={() => {}} />);
      const { AgentActionButton } = await import('@happier-dev/plugin-ui/components');
      await waitForHomeGovernance(() => {
        expect(homes.requestsFor(catalogPath)).toContainEqual(expect.objectContaining({ method: 'GET', serverUrl }));
        expect(screen!.findByTestId('investigation.agentActions.loading-action')).not.toBeNull();
        expect(screen!.findAllByType(AgentActionButton)).toHaveLength(0);
      });
      await act(async () => catalogAnswer.resolve());
      await waitForHomeGovernance(async () => {
        await act(async () => {});
        expect(screen!.findAllByType(AgentActionButton).map(button => ({ title: button.props.title,
          launchMode: button.props.launchMode, startUnavailableReason: button.props.startUnavailableReason,
          disabled: button.props.disabled === true })))
          .toContainEqual({ title: 'Set it up', launchMode: 'review', startUnavailableReason: undefined, disabled: false });
        expect(screen!.root.findAll(node => typeof node.type === 'string' && node.props.role === 'button'
          && node.props.accessibilityLabel === 'Set it up').length).toBeGreaterThan(0);
      });
      const sections = screen.root.findAll(node => node.props.testID === 'project-deployments.environment.agentActions'
        && typeof node.props.title === 'string');
      if (ready) {
        expect(sections).toHaveLength(1);
        expect(sections[0]!.props.description).toEqual(expect.any(String));
        expect(sections[0]!.findAllByType(AgentActionButton).map(button => button.props.title)).toContain('Set it up');
      } else {
        expect(sections).toHaveLength(0);
      }
    } finally {
      catalogAnswer.resolve();
      await screen?.unmount();
      await act(async () => { controller?.retire(); });
      await installed?.dispose();
      await connection.dispose();
    }
  });

  it('omits owner-only app-source catalog check and Set it up agent actions when capabilities.manage is false', async () => {
    const base = environmentDetailForHome();
    const detail = {
      ...base,
      environment: {
        ...base.environment,
        capabilities: { ...base.environment.capabilities, manage: false, manageBindings: false, manageTargets: false, deploy: false },
      },
      content: {
        ...base.content,
        template: {
          templateRef: { sourceId: 'src-missing', itemId: 'postgres', version: '1.0.0',
            ref: { kind: 'content' as const, digest: `sha256:${'c'.repeat(64)}` } },
          definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
          services: ['database'],
          data: [{ service: 'database', engine: 'postgres' as const, port: 5432 }],
        },
      },
    };
    const { controller } = controllerFor({ detail });
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} />);
    try {
      await waitForContent(screen, 'project-deployments.environment.menu');
      const { DeploymentEnvironmentAgentActions } = await import('./DeploymentEnvironmentAgentActions');
      expect(screen.findAllByType(DeploymentEnvironmentAgentActions)).toHaveLength(0);
      expect(screen.findByTestId('project-deployments.environment.attention.catalogUpdate')).toBeNull();
      expect(screen.findByTestId('project-deployments.environment.attention.catalogUpdate.loading')).toBeNull();
    } finally {
      await screen.unmount();
      await act(async () => { controller.retire(); });
    }
  });

  it('draws no setup control and opens no prompt-only authoring until the person has a record for Environments', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, content: { ...base.content, definition: { kind: 'repository' as const, ref: 'main' } },
      targetLinks: base.targetLinks.map(row => ({ ...row, targetLink: { ...row.targetLink, activeDeploymentId: undefined } })) };
    const { controller } = controllerFor({ detail });
    try {
      // Setup runs only through a configured record ("Set it up", declared by its subject owner) and
      // sessions/run-configured-v1; this Home's catalog has none, so nothing stands in for it.
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(screen, 'project-deployments.environment.menu');
      const { AgentActionButton } = await import('@happier-dev/plugin-ui/components');
      const { InvestigationAgentActionButtons } = await import('@/components/inbox/detail/InvestigationAgentActionButtons');
      await waitForHomeGovernance(async () => {
        expect(screen.findAllByType(InvestigationAgentActionButtons).every(node => !node.props.pending)).toBe(true);
        expect(screen.findAllByType(AgentActionButton)).toHaveLength(0);
      });
      expect(screen.findByTestId('project-deployments.environment.prepare')).toBeNull();
      await screen.unmount();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('does not offer missing-compose preparation when the Environment already declares compose', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: undefined } })) };
    const { controller } = controllerFor({ detail });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(screen, 'project-deployments.environment.menu');
      expect(screen.findByTestId('project-deployments.environment.prepare')).toBeNull();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each(['explicit primary', 'wizard repository', 'wizard multiple services', 'wizard missing services', 'stored definition', 'folder definition', 'named volume', 'template database'] as const)('handles App Move and its local-data refusal from the Environment menu (%s)', async origin => {
    const { ModalProvider } = await import('@/modal');
    const { storage } = await import('@/sync/domains/state/storage');
    const { createMachineFixture } = await import('@/dev/testkit');
    const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
    const { Switch } = await import('@/components/ui/forms/Switch');
    const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
    const environment = environmentDetailForHome();
    const original = createDeploymentReceiptDetailV1();
    const storedDefinition = { kind: 'stored' as const, document: 'services: {web: {image: nginx:1}}',
      contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['web'] };
    const repositoryIntent = { kind: 'repository' as const, projectSourceId: environment.environment.projectSourceId,
      sourceRevision: 1, sha: 'a'.repeat(40), compose: { path: 'compose.yaml', profiles: [], services: [],
        ...(origin === 'explicit primary' ? { primaryService: 'web' } : {}) } };
    const sourceIntent = origin === 'stored definition' ? storedDefinition
      : origin === 'folder definition'
        ? { kind: 'folder' as const, workspaceId: 'workspace-a', manifestFingerprint: `sha256:${'d'.repeat(64)}`,
            fileCount: 1, totalBytes: 128, excludedPaths: [], compose: { path: 'compose.yaml', profiles: [], services: ['web'] } }
        : repositoryIntent;
    const wizardDetail = { ...environment, content: { ...environment.content,
      definition: origin === 'stored definition'
        ? storedDefinition
        : origin === 'folder definition'
          ? { kind: 'folder' as const, workspaceId: 'workspace-a' }
          : { kind: 'repository' as const, ref: 'main', compose: repositoryIntent.compose },
      ...(origin === 'template database' ? { template: {
        templateRef: { sourceId: 'apps', itemId: 'postgres', version: '17', ref: { kind: 'version' as const, version: '17' } },
        definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}` },
        services: ['database'], data: [{ engine: 'postgres' as const, service: 'database' }],
      } } : {}) } };
    const wizardReceipt = createDeploymentReceiptDetailV1({ deployment: { ...original.deployment,
      id: environment.targetLinks[0]!.targetLink.activeDeploymentId! }, content: { ...original.content, sourceIntent,
      ownServer: origin === 'wizard missing services' ? undefined : { approvedInputBasis: { v: 1, environmentId: environment.environment.id, environmentRevision: 1,
        targetLinkId: original.deployment.targetLinkId, targetLinkRevision: 1, sourceIntent,
        manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
        services: origin === 'wizard multiple services' ? ['web', 'worker'] : ['web'], profiles: [], members: [{ machineId: 'machine-a', installationId: 'installation-a' }],
        bindings: [], images: original.content.images }, ...(origin === 'named volume' ? { sources: [{ machineId: 'machine-a',
          installationId: 'installation-a', deploymentId: environment.targetLinks[0]!.targetLink.activeDeploymentId!, role: 'runtime',
          manifestFingerprint: 'manifest', manifestEntries: [], rootFingerprint: 'root', sharedBinds: [],
          namedVolumes: [{ volume: 'data', physicalName: 'app_data' }] }] } : {}) } } });
    const { controller, detail } = controllerFor({ detail: wizardDetail, receipt: wizardReceipt });
    storage.setState({ profileScope: { serverId: scope.serverId, accountId: scope.accountId } });
    storage.getState().applyMachines([createMachineFixture({ id: 'destination', installationId: 'destination-install' })], true,
      { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const hasLocalData = origin === 'named volume' || origin === 'template database';
    if (hasLocalData) routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id });
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      screen = await renderScreen(<ModalProvider>{hasLocalData
        ? <ProjectDeploymentsView controller={controller} demand={shown} accountId={scope.accountId}
            serverId={scope.serverId} sourceId={scope.projectSourceId} lifetime={lifetime} />
        : <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
            demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
            review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />}</ModalProvider>);
      await waitForContent(screen, 'project-deployments.environment.serving');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.settings');
      if (origin === 'folder definition' || origin === 'wizard missing services') {
        expect(screen.findByTestId('project-deployments.environment.menu.move')).toBeNull();
        return;
      }
      if (hasLocalData) {
        expect(screen.getTextContent()).toMatch(/keeps data on its current Machine/i);
        await screen.pressByTestIdAsync('project-deployments.environment.menu.move');
        await waitForContent(screen, 'project-deployments.environment.databaseRecovery.managed');
        if (origin === 'template database') {
          await waitForContent(screen, 'project-deployments.environment.databaseRecovery.move:database');
        }
        expect(screen.findByTestId('project-deployments.move.confirm')).toBeNull();
        return;
      }
      await waitForContent(screen, 'project-deployments.environment.menu.move');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.move');
      await waitForContent(screen, 'project-deployments.move');
      // What keeps running on the old Machine may keep costing: the review says so before the move.
      expect(screen.findByTestId('project-deployments.move.costs')).not.toBeNull();
      const confirm = () => screen!.findAllByType(RoundButton).find(button => button.props.testID === 'project-deployments.move.confirm')!;
      expect(confirm().props.disabled).toBe(true);
      const { SessionMachineField } = await import('@/components/sessions/new/placement/SessionPlacementChips');
      const picker = screen.findAllByType(SessionMachineField).find(field => field.props.testID === 'project-deployments.move.destination')!;
      expect(picker, 'the deployed service set makes a wizard repository movable').toBeDefined();
      await act(async () => { picker.props.onSelectMachine(picker.props.machines.find((machine: { id: string }) => machine.id === 'destination')); });
      expect(confirm().props.disabled).toBe(true);
      const choice = screen.findAllByType(Switch).find(control => control.props.value === false)!;
      await act(async () => { choice.props.onValueChange(true); });
      if (origin === 'wizard multiple services') {
        expect(confirm().props.disabled).toBe(true);
        const service = screen.findAllByType(DropdownMenu).find(menu => menu.props.testID === 'project-deployments.move.service')!;
        expect(service.props.items.map((item: { id: string }) => item.id)).toEqual(['web', 'worker']);
        await act(async () => { service.props.onSelect('worker'); });
      }
      expect(confirm().props.disabled).toBe(false);
      await screen.pressByTestIdAsync('project-deployments.move.cancel');
      expect(screen.findByTestId('project-deployments.move')).toBeNull();
    } finally { await screen?.unmount(); await act(async () => { controller.retire(); }); }
  });

  it.each(['Move', 'Add server', 'Remove server'] as const)('starts %s through the saved Workflow owner and opens the admitted Run with the exact serving source', async operation => {
    const { ModalProvider } = await import('@/modal');
    const { createMachineFixture } = await import('@/dev/testkit');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
    const { Switch } = await import('@/components/ui/forms/Switch');
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { createWorkflowDefinitionActions, getActionSpec } = await import('@happier-dev/protocol/actions');
    const { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } = await import('@happier-dev/protocol/actions/actionCatalog');
    const { ActionIdSchema } = await import('@happier-dev/protocol/actions/actionIds');
    const { createWorkflowAccountRunActionOwner } = await import('@happier-dev/protocol/actions/executor/workflowRunActions');
    const { createDeploymentMoveWorkflowV1 } = await import('@happier-dev/protocol/workflows/builtins/deploymentMoveV1');
    const { createDeploymentFleetWorkflowV1 } = await import('@happier-dev/protocol/workflows/builtins/deploymentFleetV1');
    const { WorkflowRunStartRequestV1Schema } = await import('@happier-dev/protocol/workflows/actionsV1');
    const { WorkflowRunAdmissionPreparationResultV1Schema, WorkflowRunRecipientCensusResponseV1Schema } = await import('@happier-dev/protocol/workflows/workflowRunKeyV1');
    const { openWorkflowAcceptedSnapshotStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } = await import('@happier-dev/protocol/workflows/workflowStoredContentV1');
    const { resolveWorkflowRunDataKeyV1 } = await import('@happier-dev/protocol/workflows/workflowRunDataKeyV1');
    const { createWorkflowRunSummaryFixture } = await import('@/dev/testkit/fixtures/workflowRunFixtures');
    const { resolveAbsolutePath } = await import('@/utils/path/pathUtils');
    const { createWorkflowRunRoute } = await import('@/sync/domains/workflows/workflowRunRoute');
    const base = environmentDetailForHome();
    const targetLinkId = base.targetLinks[0]!.targetLink.id;
    const hostname = 'fleet.example.test';
    const cloudflare = { service: { pluginId: 'happier.deploy.cloudflare', localId: 'cloudflare' }, accountId: 'fleet-cloudflare' };
    const { controller, detail } = controllerFor({ detail: { ...base,
      targetLinks: base.targetLinks.map(row => ({ ...row, targetLink: { ...row.targetLink,
        activeDeploymentId: 'serving-move-deployment',
        ...(operation === 'Remove server' ? { machines: [...row.targetLink.machines, 'existing-member'],
          members: [...row.targetLink.members, { machineId: 'existing-member', installationId: 'existing-install', state: 'active' as const }] } : {}),
      } })),
    }, ...(operation === 'Add server' ? { listDomains: async () => ({ ok: true, value: { nextCursor: null, items: [{
      domain: { v: 1, id: 'fleet-domain', environmentId: base.environment.id, targetLinkId, revision: 1,
        state: 'active', contentArtifactId: 'fleet-domain-content', contentHeaderVersion: 1, contentBodyVersion: 1,
        createdByAccountId: scope.accountId, createdAtMs: 1, updatedAtMs: 1, observedAtMs: 1 },
      title: hostname, content: {
        hostname, target: { service: 'app', containerPort: 3000 },
        ingress: { provider: { kind: 'builtin', id: 'cloudflareNamed' },
          config: { hostname, controller: { accountId: 'cloudflare-account', zoneId: 'fleet-zone',
            tunnel: { kind: 'adopt', tunnelId: 'fleet-tunnel', name: 'fleet' },
            connector: { imageRef: 'cloudflared', version: 'test' }, owned: [], dnsOwnership: [] } },
          credentialRefs: [{ purpose: 'tunnel.manage', credentialRef: { kind: 'connectedAccount', account: cloudflare } }] },
        cloudflarePreparation: { tunnelId: 'fleet-tunnel', owned: [{ hostname, expectedService: 'http://caddy' }],
          dnsOwnership: [{ hostname, recordId: 'fleet-dns' }] },
      },
    }] } }) } : {}) });
    const captured = await captureLazyActionAccountContext(scope.serverId);
    const definitions = createWorkflowDefinitionActions({ artifactStore: captured.workflowArtifacts,
      encodeListCursor: captured.encodeArtifactListCursor, assertDefinitionWriteAllowed: () => { throw new Error('Run admission does not rewrite the saved definition'); } });
    const encryption = { kind: 'available' as const, witness: { mode: 'plain' as const, version: 1, contentKeyFingerprint: null } };
    const census = (runId: unknown) => WorkflowRunRecipientCensusResponseV1Schema.parse({ runId,
      ownerAccountId: scope.accountId, visibleTeamId: null, encryptionMode: 'plain', access: 'owner',
      ownerAccountCurrentness: encryption.witness, dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [] });
    const admissions: Readonly<Record<string, unknown>>[] = [];
    const owner = createWorkflowAccountRunActionOwner({ definitions, resolveAccountId: async () => scope.accountId,
      resolveEncryption: async () => encryption, normalizeAbsolutePath: resolveAbsolutePath,
      randomBytes: () => { throw new Error('A plain Account does not require encryption keys'); },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
      storage: { execute: async operation => {
        if (operation.operation === 'get' && operation.prepareAdmission !== undefined) return WorkflowRunAdmissionPreparationResultV1Schema.parse({ run: null, keyCensus: census(operation.runId) });
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation === 'run-key.census') return census(operation.runId);
        if (operation.operation === 'admit') { admissions.push(operation); return { kind: 'created', run: createWorkflowRunSummaryFixture({
          id: String(operation.runId), ownerAccountId: scope.accountId, machineId: 'machine-a', state: 'queued',
          sourceArtifactId: String(operation.sourceArtifactId), origin: { kind: 'direct' } }) }; }
        throw new Error(`Unexpected Run storage operation: ${operation.operation}`);
      } },
    });
    // A Run start reads the Machine's published access first (92ad22d3f83); an own Machine is custodied by this Account.
    const ownReadyAccess = { custodian: { accountId: scope.accountId, displayName: 'Test Account' },
      role: 'manage' as const, resourceMode: 'plain' as const, accessState: 'ready' as const };
    await answerExternalActionAccountForHome(homes, scope.serverId, { actionId: 'workflow.run.start', machineId: 'machine-a', tokenEpoch: 0,
      execute: input => owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse(input),
        context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
          externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } }) });
    await publishMachineInventoryForTest(scope, [
      createMachineFixture({ id: 'machine-a', installationId: 'installation-a', activeAt: Date.now(), access: ownReadyAccess }),
      createMachineFixture({ id: 'destination', installationId: 'destination-install', activeAt: Date.now() }),
      createMachineFixture({ id: 'existing-member', installationId: 'existing-install', activeAt: Date.now() }),
    ]);
    if (operation === 'Add server') {
      const { AccountProfileSchema } = await import('@happier-dev/protocol');
      const { storage } = await import('@/sync/domains/state/storage');
      storage.getState().applyProfileForScope(scope, AccountProfileSchema.parse({
        id: scope.accountId, connectedAccountsV4: [{
          ref: cloudflare, status: 'connected', authenticationModeId: 'token', revisionSemantics: 'revisioned',
          credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa', configurationReady: true, configurationRevision: null,
          scopes: ['Tunnel', 'DNS'],
        }],
      }));
    }
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.environment.menu');
      if (operation === 'Move') {
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.move');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.move');
      await waitForContent(screen, 'project-deployments.move');
      const { SessionMachineField } = await import('@/components/sessions/new/placement/SessionPlacementChips');
      const picker = screen.findAllByType(SessionMachineField).find(field => field.props.testID === 'project-deployments.move.destination')!;
      await act(async () => { picker.props.onSelectMachine(picker.props.machines.find((machine: { id: string }) => machine.id === 'destination')); });
      const choice = screen.findAllByType(Switch).find(control => control.props.value === false)!;
      await act(async () => { choice.props.onValueChange(true); });
      await screen.pressByTestIdAsync('project-deployments.move.confirm');
      } else {
        await screen.pressByTestIdAsync('project-deployments.environment.tab:settings');
        await waitForContent(screen, 'project-deployments.environment.settings.servers-build.manage');
        if (operation === 'Add server') {
          await waitForHomeGovernance(() => expect(screen!.getTextContent()).toContain(hostname));
        }
        await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.manage');
        await waitForContent(screen, 'project-deployments.fleet');
        if (operation === 'Add server') {
          const { SessionMachineField } = await import('@/components/sessions/new/placement/SessionPlacementChips');
          const destination = screen.findAllByType(SessionMachineField).find(field => field.props.testID === 'project-deployments.fleet.destination')!;
          await act(async () => { destination.props.onSelectMachine(destination.props.machines.find((machine: { id: string }) => machine.id === 'destination')); });
          await waitForHomeGovernance(() => {
            const ingress = screen!.findAllByType(SessionMachineField).find(field => field.props.testID === 'project-deployments.environment.settings.servers-build.ingress');
            expect(ingress?.props.defaultChoice.selected).toBe(true);
          });
        } else await screen.pressByTestIdAsync('project-deployments.fleet.remove.existing-member');
        await screen.pressByTestIdAsync('project-deployments.fleet.confirm');
      }
      await waitForHomeGovernance(() => expect(admissions).toHaveLength(1));
      const admitted = admissions[0]!;
      const runId = String(admitted.runId);
      const key = await resolveWorkflowRunDataKeyV1({ encryption, census: census(runId) });
      if (key.kind !== 'available') throw new Error('Admitted Move key is unavailable');
      const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ ...key.encryption.runCrypto,
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: scope.accountId, runId },
        envelope: parseWorkflowStoredContentEnvelopeV1(String(admitted.acceptedEnvelope)) });
      expect(opened).toMatchObject({ kind: 'available', content: {
        source: { kind: 'saved', definitionId: admitted.sourceArtifactId },
        authoredDefinition: operation === 'Move' ? createDeploymentMoveWorkflowV1()
          : createDeploymentFleetWorkflowV1(operation === 'Add server' ? 'add' : 'remove', {
            deployCurrentRelease: operation === 'Add server', configureIngress: operation === 'Add server' }),
        inputs: operation === 'Move' ? { noLocalData: true, move: { sourceIntent: { kind: 'repository', sha: 'f'.repeat(40) },
          destinationMachineId: 'destination', destinationInstallationId: 'destination-install' } }
          : { fleet: operation === 'Add server' ? { sourceIntent: { kind: 'repository', sha: 'f'.repeat(40) },
              ingress: { kind: 'cloudflareTunnel' }, machines: [
                { machineId: 'machine-a', installationId: 'installation-a' },
                { machineId: 'destination', installationId: 'destination-install' }] }
            : { removedMachineId: 'existing-member', machines: [{ machineId: 'machine-a', installationId: 'installation-a' }] } },
      } });
      await waitForHomeGovernance(() => expect(routerMock.spies.push).toHaveBeenLastCalledWith(createWorkflowRunRoute(runId, 'srv_environment_navigation')));
      expect(screen.findByTestId('project-deployments.move')).toBeNull();
    } finally { captured.dispose(); await screen?.unmount(); await act(async () => { controller.retire(); }); }
  });

  it('offers Duplicate from the loaded Environment without opening another editor owner', async () => {
    const { ModalProvider } = await import('@/modal');
    const { controller, detail } = controllerFor({});
    let selected: EnvironmentDetailFixture | undefined;
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} onDuplicate={value => { selected = value; }} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.duplicate');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.duplicate');
      await waitForHomeGovernance(() => expect(selected).toMatchObject(detail));
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('offers Pin in the Environment page menu (Services column Pinned, owner 2026-11-15 13:34Z)', async () => {
    const { ModalProvider } = await import('@/modal');
    const { controller, detail } = controllerFor({});
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.pin');
      const menu = screen.root.findAll((node) => Array.isArray(node.props.items)
        && node.props.items.some((item: { id?: string }) => item.id === 'pin'))[0];
      expect(menu?.props.items[0]).toMatchObject({ id: 'pin', title: 'Pin' });
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each(['standard', 'preview'] as const)(
    'promotes the serving repository revision to Production from a %s Environment', async purpose => {
      const { ModalProvider } = await import('@/modal');
      const base = environmentDetailForHome();
      const live = base.targetLinks[0]!.targetLink.activeDeploymentId!;
      const detail = { ...base, environment: environmentHeaderForHome({ ...base.environment, purpose, protection: 'nonProduction',
        ...(purpose === 'preview' ? { previewTemplateEnvironmentId: 'production',
          previewRepositoryId: base.environment.projectSourceId, previewPullRequestId: 'pr:12',
          previewTargetLinkId: base.environment.runtimeTargetLinkId! } : {}) }) };
      const destination = environmentHeaderForHome({ id: 'production', protection: 'production',
        projectSourceId: detail.environment.projectSourceId,
        capabilities: { ...detail.environment.capabilities, role: 'deployer', manage: false } });
      const nonProduction = environmentHeaderForHome({ id: 'other-staging', projectSourceId: detail.environment.projectSourceId });
      const list = vi.fn();
      const { controller } = controllerFor({ detail, destinations: [destination, nonProduction], onListEnvironments: list });
      const request = vi.fn();
      const { HappyError } = await import('@/utils/errors/errors');
      type Promote = NonNullable<React.ComponentProps<typeof DeploymentEnvironmentDetail>['promote']>;
      const promote = vi.fn<Promote>(async () => {
        throw new HappyError('approval_request_created', false, { code: 'approval_request_created',
          details: { kind: 'approval_request_created', actionId: 'deployments.promote', artifactId: 'promotion-review' } });
      });
      let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
      try {
        screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
          demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} promote={promote}
          review={{ ...noReview, request }} onOpenReceipt={() => {}} /></ModalProvider>);
        await waitForContent(screen, 'project-deployments.environment.menu');
        expect(list).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('project-deployments.environment.menu');
        await waitForContent(screen, 'project-deployments.environment.menu.deployProduction');
        await screen.pressByTestIdAsync('project-deployments.environment.menu.deployProduction');
        await waitForContent(screen, 'project-deployments.promote.destination:production');
        expect(list).toHaveBeenCalledTimes(1);
        expect(screen.findByTestId('project-deployments.promote.destination:other-staging')).toBeNull();
        await act(async () => { await screen!.pressByTestIdAsync('project-deployments.promote.destination:production'); });
        await act(async () => { await screen!.pressByTestIdAsync('project-deployments.promote.confirm'); });
        await waitForHomeGovernance(() => expect(request).toHaveBeenCalledWith('promotion-review'));
        expect(promote.mock.calls.map(([input]) => input)).toEqual([{
          environmentId: destination.id, sourceEnvironmentId: detail.environment.id, sourceDeploymentId: live, artifact: 'image',
        }]);
      } finally { await screen?.unmount(); await act(async () => { controller.retire(); }); }
    });

  it('opens Production creation when Promote has no destination', async () => {
    const { ModalProvider } = await import('@/modal');
    const { controller, detail } = controllerFor({ destinations: [] });
    const createProduction = vi.fn();
    const promote = vi.fn(async () => ({ ok: true as const, environmentId: 'production', revision: 1, deploymentId: 'promoted', deploymentRevision: 1, state: 'succeeded' as const }));
    const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} promote={promote}
      review={noReview} onOpenReceipt={() => {}} onCreateProduction={createProduction} /></ModalProvider>);
    try {
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.deployProduction');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.deployProduction');
      await waitForContent(screen, 'project-deployments.promote.destination.empty.action');
      await screen.pressByTestIdAsync('project-deployments.promote.destination.empty.action');
      expect(createProduction).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
      expect(promote).not.toHaveBeenCalled();
    } finally { await screen.unmount(); await act(async () => { controller.retire(); }); }
  });

  it.each(['review', 'refusal', 'receipt', 'retained'] as const)(
    'opens promotion from the native stored receipt and preserves the destination controller’s %s', async response => {
    // Designed confirmation binds the real current Account and stable Home identity.
    const serverIdentityId = `srv_${'8'.repeat(32)}`;
    scope.serverId = await homes.addHome({ name: 'Promotion', serverUrl: 'https://promotion-navigation.test',
      accountId: scope.accountId, currentAccount: true, serverIdentityId });
    const previousPromotionRequests = homes.requestsFor('/v1/actions/deployments.promote').length;
    const promotionInputs: unknown[] = [];
    const { Modal, ModalProvider } = await import('@/modal');
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { createDeploymentActions } = await import('./deploymentActions');
    const base = environmentDetailForHome();
    const definition = { kind: 'stored' as const, document: 'services:\n  app:\n    image: app:tested\n',
      contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['app'] };
    const detail = environmentDetailForHome({ content: { ...base.content, definition },
      ...(response === 'retained' ? { targetLinks: [] } : {}) });
    const baseReceipt = createDeploymentReceiptDetailV1();
    const sourceReceipt = createDeploymentReceiptDetailV1({ content: { ...baseReceipt.content, sourceIntent: definition } });
    const destination = environmentHeaderForHome({ id: 'production', protection: 'production' });
    const viewOnly = environmentHeaderForHome({ id: 'view-only', capabilities: { ...destination.capabilities,
      role: 'reader', deploy: false, manage: false } });
    const list = vi.fn();
    const { controller, receipt } = controllerFor({ detail, receipt: sourceReceipt, destinations: [destination, viewOnly], onListEnvironments: list });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const actions = createDeploymentActions(lifetime, scope.projectSourceId);
    homes.answer(scope.serverId, 'GET /v1/deployments/environments/production', { body: { ok: true,
      environment: destination, targetLinks: [] } });
    await answerExternalActionAccountForHome(homes, scope.serverId, { actionId: 'deployments.promote', machineId: 'machine-a',
      tokenEpoch: 0, deploymentSource: { id: scope.projectSourceId, revision: 1 }, execute: input => {
      promotionInputs.push(input);
      return response === 'review'
        ? { kind: 'approval_request_created', actionId: 'deployments.promote', artifactId: 'promotion-review' }
        : response === 'refusal' ? { ok: false, error: 'deployment_access_denied' }
        : { ok: true, environmentId: 'production', deploymentId: 'promoted-receipt', revision: 2,
            deploymentRevision: 1, state: 'succeeded' };
    } });
    const request = vi.fn();
    const openPromoted = vi.fn();
    const review = { ...noReview, request };
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentReceiptDetail controller={controller} environmentId={detail.environment.id} deploymentId={receipt.deployment.id}
            environmentName="Staging" demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false}
            rollback={null} cancel={null} deploy={null} promote={actions.promote} readLogs={null} linkPath={null}
            onBack={() => {}} review={review} onOpenReceipt={() => {}} onOpenPromotionReceipt={openPromoted} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.receipt.header');
      expect(list, 'closed promotion loads no destination inventory').not.toHaveBeenCalled();
      await act(async () => { await screen.pressByTestIdAsync('project-deployments.receipt.menu'); });
      await waitForContent(screen, 'project-deployments.receipt.promote');
      await act(async () => { await screen.pressByTestIdAsync('project-deployments.receipt.promote'); });
      await waitForContent(screen, 'project-deployments.promote.destination:production');
      expect(screen.findByTestId(`project-deployments.promote.destination:${detail.environment.id}`)).toBeNull();
      expect(screen.findByTestId('project-deployments.promote.destination:view-only')).toBeNull();
      await act(async () => { await screen.pressByTestIdAsync('project-deployments.promote.destination:production'); });
      expect(screen.findByTestId('project-deployments.promote.artifact:rebuild')).toBeNull();
      expect(screen.findByTestId('project-deployments.promote.destination:production')?.props['aria-checked']).toBe(true);
      await act(async () => { await screen.pressByTestIdAsync('project-deployments.promote.confirm'); });
      const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
      await waitForHomeGovernance(() => expect(homes.requestsFor('/v1/actions/deployments.promote'),
        screen.findAllByType(SurfaceStateCard).map(node => node.props.diagnosticCode).filter(Boolean).join(', ')).toHaveLength(previousPromotionRequests + 1));
      await waitForHomeGovernance(() => expect(promotionInputs).toEqual([{ serverId: serverIdentityId, environmentId: 'production',
        sourceEnvironmentId: detail.environment.id, sourceDeploymentId: receipt.deployment.id, artifact: 'image' }]));
      if (response === 'review') {
        await waitForHomeGovernance(() => expect(request, screen.getTextContent()).toHaveBeenCalledWith('promotion-review'));
        await waitForHomeGovernance(async () => {
          await act(async () => {});
          expect(screen.findByTestId('project-deployments.promote')).toBeNull();
        });
      } else if (response === 'refusal') {
        await waitForContent(screen, 'project-deployments.promote.refused');
        expect(screen.getTextContent()).not.toContain('deployment_access_denied');
        await screen.pressByTestIdAsync('project-deployments.promote.refused.details');
        expect(screen.getTextContent()).toContain('deployment_access_denied');
        expect(screen.findByTestId('project-deployments.promote.destination:production')?.props['aria-checked']).toBe(true);
        expect(request).not.toHaveBeenCalled();
      } else {
        await waitForHomeGovernance(() => expect(openPromoted).toHaveBeenCalledWith('production', 'promoted-receipt'));
        await waitForHomeGovernance(async () => {
          await act(async () => {});
          expect(screen.findByTestId('project-deployments.promote')).toBeNull();
        });
      }
      expect(homes.requestsFor('/v1/actions/deployments.promote')).toHaveLength(previousPromotionRequests + 1);
    } finally { await act(async () => { Modal.hideAll(); controller.retire(); }); }
  });

  it.each([
    { target: 'vercel-preview', promotion: /Send production traffic to this Vercel deployment/, rollbackAvailable: false },
    { target: 'vercel-production', promotion: /Send production traffic to this Vercel deployment/, rollbackAvailable: true },
    { target: 'workers', promotion: /Send all traffic to this Cloudflare Worker version/, rollbackAvailable: true },
    { target: 'pages-preview', promotion: null, rollbackAvailable: false },
    { target: 'pages-production', promotion: null, rollbackAvailable: true },
    { target: 'railway', promotion: null, rollbackAvailable: true },
  ])('presents declared rollout Actions from the $target receipt', async ({ target, promotion, rollbackAvailable }) => {
    const vercel = target.startsWith('vercel');
    const workers = target === 'workers';
    const railway = target === 'railway';
    const { Modal, ModalProvider } = await import('@/modal');
    const { manifest, activateAccount } = vercel
      ? await import('../../../../../../packages/plugins/deploy-vercel/src/index')
      : railway ? await import('../../../../../../packages/plugins/deploy-railway/src/index')
      : await import('../../../../../../packages/plugins/deploy-cloudflare/src/index');
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { installPortableAccountPluginReleaseForTest } = await import('@/dev/testkit/harness/portableAccountPlugin');
    const { createDeploymentActions } = await import('./deploymentActions');
    scope.serverId = await homes.addHome({ name: target, serverUrl: `https://${target}.test`,
      serverIdentityId: `srv_${'7'.repeat(32)}`, accountId: scope.accountId, currentAccount: true });
    const { accountLifetime: lifetime } = await captureLazyActionAccountContext(scope.serverId);
    const installed = await installPortableAccountPluginReleaseForTest({ manifest, activate: activateAccount,
      accountLifetime: lifetime, publishProjection: true });
    const selection: Record<string, string> = railway ? { projectId: 'account', environmentId: 'environment', serviceId: 'project' }
      : workers ? { kind: 'script', scriptName: 'app' } : target.endsWith('preview')
      ? { kind: 'preview', gitBranch: 'main' } : { kind: 'production' };
    const providerEnvironment = { kind: 'native' as const, selection };
    const source = { kind: 'plugin' as const, contribution: { pluginId: manifest.id, localId: vercel || railway ? 'runtime' : workers ? 'workers' : 'pages' } };
    const base = environmentDetailForHome();
    const native = createDeploymentReceiptDetailV1();
    const sourceIntent = native.content.sourceIntent;
    if (sourceIntent.kind !== 'repository') throw new Error('Expected repository fixture');
    const credentialPrincipal = { kind: 'account' as const, accountId: scope.accountId,
      purpose: { consumer: { pluginId: manifest.id, localId: 'inspect' }, purpose: 'deploy.manage' },
      target: { kind: 'account' as const, account: { service: { pluginId: manifest.id, localId: 'account' }, accountId: 'connected' } } };
    const providerIdentity = { providerAccountId: 'account', providerResourceId: 'project',
      providerEnvironment: railway ? 'environment' : workers ? 'script:app' : selection.kind === 'production' ? 'production' : 'preview:main' };
    const makeReceipt = (id: string, sha: string) => createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id, state: 'succeeded' }),
      content: { machines: [], images: [], machineResults: [], steps: [], sourceMethod: 'upload',
        sourceIntent: { ...sourceIntent, sha },
        platform: { targetLinkRevision: 1, credentialPrincipal, providerIdentity, providerEnvironment,
          observation: { v: 1, state: 'succeeded', providerDeploymentId: `provider-${id}`, observedAtMs: 1000 } } },
    });
    const serving = makeReceipt('serving', 'b'.repeat(40));
    const retained = makeReceipt('retained', 'a'.repeat(40));
    const detail = environmentDetailForHome({ targetLinks: base.targetLinks.map(row => ({
      targetLink: { ...row.targetLink, source, activeDeploymentId: serving.deployment.id, machines: [], members: [],
        targetKind: railway ? 'railway' : vercel ? 'vercel' : workers ? 'cloudflare-workers' : 'cloudflare-pages' },
      content: { credentialPrincipal, providerIdentity, providerEnvironment },
    })) });
    const { controller } = controllerFor({ detail, receipt: serving, history: [serving, retained] });
    const actions = createDeploymentActions(lifetime, scope.projectSourceId);
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentReceiptDetail controller={controller} environmentId={detail.environment.id}
        deploymentId={serving.deployment.id} environmentName={target} demand={shown} lifetime={lifetime}
        accountId={scope.accountId} serverId={scope.serverId} phone={false} onBack={() => {}}
        rollback={actions.rollback} cancel={null} deploy={null} promote={actions.promote} readLogs={null} linkPath={null}
        review={noReview} onOpenReceipt={() => {}} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.receipt.header');
      await act(async () => { await screen.pressByTestIdAsync('project-deployments.receipt.menu'); });
      await waitForContent(screen, 'project-deployments.receipt.menu.environment');
      if (promotion) await waitForContent(screen, 'project-deployments.receipt.promote');
      expect(screen.findByTestId('project-deployments.receipt.promote') !== null).toBe(promotion !== null);
      expect(screen.findByTestId('project-deployments.receipt.rollback') !== null).toBe(rollbackAvailable);
      if (promotion) {
        await screen.pressByTestIdAsync('project-deployments.receipt.promote');
        await waitForContent(screen, 'project-deployments.promote');
        expect(screen.getTextContent()).toMatch(promotion);
        expect(screen.getTextContent()).not.toMatch(/reuse the images.*stored Compose/i);
      }
    } finally { await act(async () => { Modal.hideAll(); controller.retire(); await installed.dispose(); }); }
  });

  it.each(['without retained images', 'without provider Promote'] as const)('hides promotion for a receipt %s', async kind => {
    const previousPromotionRequests = homes.requestsFor('/v1/actions/deployments.promote').length;
    const base = environmentDetailForHome();
    const detail = kind === 'without provider Promote' ? environmentDetailForHome({ targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, source: { kind: 'plugin', contribution: { pluginId: 'vercel', localId: 'project' } },
        targetKind: 'vercel', machines: [], members: [] } })) }) : base;
    const baseReceipt = createDeploymentReceiptDetailV1();
    const sourceReceipt = kind === 'without provider Promote' ? createDeploymentReceiptDetailV1({ content: {
      sourceIntent: { kind: 'stored', document: 'services:\n  app:\n    image: app:tested\n', contentRevision: 1,
        composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['app'] },
      sourceMethod: 'upload', machines: [], images: [], machineResults: [], steps: [],
      platform: { credentialPrincipal: { kind: 'account', accountId: scope.accountId, purpose: {
        consumer: { pluginId: 'happier.deployment-vercel', localId: 'targets-inspect-v1' }, purpose: 'deploy.manage' },
        target: { kind: 'account', account: { service: { pluginId: 'happier.machine-vercel', localId: 'vercel' }, accountId: 'connected' } } },
        providerIdentity: { providerAccountId: 'team', providerResourceId: 'project', providerEnvironment: 'production' },
        providerEnvironment: { kind: 'native', selection: { kind: 'production' } }, targetLinkRevision: 1, observation: { v: 1, state: 'queued', observedAtMs: 1000 } },
    } }) : createDeploymentReceiptDetailV1({ content: { ...baseReceipt.content, images: [] } });
    const { controller, receipt } = controllerFor({ detail, receipt: sourceReceipt });
    const { createDeploymentActions } = await import('./deploymentActions');
    const promote = createDeploymentActions({ scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) }, scope.projectSourceId).promote;
    try {
      const screen = await renderScreen(<>
        <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
          accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
          review={noReview} onOpenReceipt={() => {}} />
        <DeploymentReceiptDetail controller={controller} environmentId={detail.environment.id} deploymentId={receipt.deployment.id}
          environmentName="Staging" demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false}
          rollback={null} cancel={null} deploy={null} promote={promote} readLogs={null} linkPath={null}
          onBack={() => {}} review={noReview} onOpenReceipt={() => {}} />
      </>);
      await waitForContent(screen, 'project-deployments.environment.serving.receipt');
      await waitForContent(screen, 'project-deployments.receipt.header');
      await act(async () => { await screen.pressByTestIdAsync('project-deployments.receipt.menu'); });
      await waitForContent(screen, 'project-deployments.receipt.menu.environment');
      expect(screen.findByTestId('project-deployments.receipt.promote')).toBeNull();
      expect(screen.findByTestId('project-deployments.environment.promote')).toBeNull();
      expect(homes.requestsFor('/v1/actions/deployments.promote')).toHaveLength(previousPromotionRequests);
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each(['history', 'stop'] as const)('keeps Delete open with the running deployment cause and actionable %s remedy', async remedy => {
    const detail = environmentDetailForHome();
    const running = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'running-deploy', state: 'running' }) });
    const { controller } = controllerFor({ detail, receipt: { ...running, cancellable: true } });
    const { ModalProvider } = await import('@/modal');
    const { createDeploymentActions } = await import('./deploymentActions');
    const { readDeploymentRefusalRecoveryV1 } = await import('@happier-dev/protocol/deployments/deploymentFailureRecoveryV1');
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const deletionPath = `/v1/deployments/environments/${detail.environment.id}/delete`;
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { body: {
      ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink),
    } });
    homes.answer(scope.serverId, `POST ${deletionPath}`, { status: 409, body: {
      ok: false, error: 'deployment_in_progress', deploymentId: 'running-deploy', href: '/retained-receipt',
    } });
    const onDeleted = vi.fn();
    const onNavigate = vi.fn();
    const deleteRequestsBefore = homes.requestsFor(deletionPath).length;
    const stopRequestsBefore = homes.requestsFor(`/v1/deployments/environments/${detail.environment.id}/deployments/running-deploy/transitions`).length;
    const actions = createDeploymentActions(lifetime, scope.projectSourceId);
    homes.answer(scope.serverId, `POST /v1/deployments/environments/${detail.environment.id}/deployments/running-deploy/transitions`, { body: {
      ok: true, environmentId: detail.environment.id, revision: detail.environment.revision,
      deploymentId: 'running-deploy', deploymentRevision: 2, state: 'running',
    } });
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime}
        disposition={actions} cancel={actions.cancel} onNavigate={onNavigate} onDeleted={onDeleted} />
      </ModalProvider>);
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.delete');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.delete');
      await waitForContent(screen, 'project-deployments.disposition.confirm');
      await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
      await waitForHomeGovernance(() => {
        expect(screen.findByTestId('project-deployments.disposition.refused')).not.toBeNull();
      });
      expect(screen.getTextContent()).toContain(readDeploymentRefusalRecoveryV1('deployment_in_progress')!.remedy);
      expect(onDeleted).not.toHaveBeenCalled();
      expect(homes.requestsFor(deletionPath)).toHaveLength(deleteRequestsBefore + 1);
      await waitForContent(screen, `project-deployments.disposition.${remedy}`);
      await screen.pressByTestIdAsync(`project-deployments.disposition.${remedy}`);
      if (remedy === 'history') {
        expect(onNavigate).toHaveBeenCalledWith({ tab: 'history', section: null });
        expect(screen.findByTestId('project-deployments.disposition')).toBeNull();
      } else {
        await waitForHomeGovernance(() => expect(homes.requestsFor(`/v1/deployments/environments/${detail.environment.id}/deployments/running-deploy/transitions`)).toHaveLength(stopRequestsBefore + 1));
        expect(homes.requestsFor(`/v1/deployments/environments/${detail.environment.id}/deployments/running-deploy/transitions`).at(-1)?.input)
          .toMatchObject({ kind: 'cancel', deploymentId: 'running-deploy', expectedReceiptRevision: running.deployment.revision });
      }
      expect(homes.requestsFor(deletionPath)).toHaveLength(deleteRequestsBefore + 1);
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('unlinks a platform target without Machine wording and starts on Detach (COR4B ui-44)', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(item => ({ ...item, targetLink: { ...item.targetLink,
      activeDeploymentId: undefined, source: { kind: 'plugin' as const, contribution: { pluginId: 'vercel', localId: 'project' } },
      targetKind: 'vercel', machines: [], members: [] } })) };
    const { controller } = controllerFor({ detail, history: [] });
    const { ModalProvider } = await import('@/modal');
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const { createDeploymentActions } = await import('./deploymentActions');
    const actions = createDeploymentActions(lifetime, scope.projectSourceId);
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} disposition={actions} />
      </ModalProvider>);
      await selectEnvironmentTab(screen, 'settings');
      await waitForContent(screen, 'project-deployments.environment.settings.servers-build.unlink');
      await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.unlink');
      await waitForContent(screen, 'project-deployments.disposition.confirm');
      // Happier cannot stop a provider's workload from here: unlinking is all there is, so nothing is chosen or listed.
      expect(screen.findByTestId('project-deployments.disposition.choice:remove')).toBeNull();
      expect(screen.findByTestId('project-deployments.disposition.choice:detach')).toBeNull();
      expect(screen.findByTestId('project-deployments.disposition.fact.stops')).toBeNull();
      expect(screen.findByTestId('project-deployments.disposition.fact.costs')).toBeNull();
      expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false);
      // The confirm names the kept choice: Unlink keeps the project running on vercel, nothing is deleted.
      expect(screen.getTextContent()).toMatch(/keeps running on vercel.*cost/);
      expect(screen.getTextContent()).not.toMatch(/Delete at vercel|Stop and remove/i);
      // The sheet's own sentences (ui-44), not the Settings page behind it.
      expect(screen.getTextContent()).not.toMatch(/recorded on a machine|Unlink a machine|services on a machine|cor4b-prod on a machine/i);
      await screen.pressByTestIdAsync('project-deployments.disposition.cancel');
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each([
    { origin: 'created' as const, starts: 'remove', recovery: false },
    { origin: undefined, starts: 'detach', recovery: false },
    { origin: 'created' as const, starts: 'detach', recovery: true },
  ])('reviews the provider disposition (origin $origin, recovery $recovery, starts on $starts)', async ({ origin, starts, recovery }) => {
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { installPortableAccountPluginReleaseForTest } = await import('@/dev/testkit/harness/portableAccountPlugin');
    const { createDeploymentTargetsTestPlugin, DEPLOYMENT_TARGETS_TEST_EXECUTION } = await import('./deploymentPlatformTargetPlugin.testFixture');
    const { createDeploymentReadTransport } = await import('./deploymentReadTransport');
    const { createDeploymentActions } = await import('./deploymentActions');
    const { ModalProvider } = await import('@/modal');
    const authored = createDeploymentTargetsTestPlugin('com.example.provider-delete', undefined, { teardown: true, database: true });
    const serverUrl = `https://provider-delete-${origin ?? 'linked'}.test`;
    const serverIdentityId = `srv_provider_delete_${origin ?? 'linked'}`;
    await homes.addHome({ name: 'Provider delete', serverUrl, serverIdentityId, accountId: scope.accountId, currentAccount: true });
    scope.serverId = await restoreDeploymentPlatformFixtureHome(serverUrl, serverIdentityId);
    const context = await captureLazyActionAccountContext(scope.serverId);
    const installed = await installPortableAccountPluginReleaseForTest({ manifest: authored.manifest,
      activate: api => authored.activateAccount(api, DEPLOYMENT_TARGETS_TEST_EXECUTION.account),
      accountLifetime: context.accountLifetime, publishProjection: true });
    const base = environmentDetailForHome();
    const database = createDeploymentTargetLinkHeaderV1({ id: 'linked-database', role: 'data', targetKind: 'database',
      contentArtifactId: 'artifact-linked-database', machines: [], members: [],
      source: { kind: 'plugin', contribution: { pluginId: authored.manifest.id, localId: 'database' } } });
    const linkedDatabase = { targetLink: database, content: { data: { engine: 'postgres' as const }, preparedNative: { projectName: 'shop-orders' } } };
    const detail = { ...base, targetLinks: [...base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: undefined,
        source: { kind: 'plugin' as const, contribution: { pluginId: authored.manifest.id, localId: 'beta' } },
        targetKind: 'beta', machines: [], members: [] },
      content: { ...(origin ? { providerResourceOrigin: origin } : {}),
        credentialPrincipal: { kind: 'account' as const, accountId: scope.accountId,
          purpose: { consumer: { pluginId: authored.manifest.id, localId: 'inspect-beta' }, purpose: 'beta.manage' },
          target: { kind: 'account' as const, account: { service: { pluginId: 'com.example.cloud', localId: 'cloud-account' }, accountId: 'selected' } } },
        providerIdentity: { providerAccountId: 'cloud', providerResourceId: 'prj_7Hq2', providerEnvironment: 'production' },
        providerEnvironment: { kind: 'native' as const, selection: { kind: 'production' } }, preparedNative: { projectName: 'acme-web' } },
    })), linkedDatabase] };
    await context.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
      header: { kind: 'deployment-environment.v1', title: detail.content.name }, body: JSON.stringify(detail.content) });
    for (const row of detail.targetLinks) await context.createArtifactDocument({ artifactId: row.targetLink.contentArtifactId,
      header: { kind: 'deployment-target-link.v1', title: 'acme-web' }, body: JSON.stringify(row.content) });
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { body: { ok: true,
      environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink) } });
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}/deployments`,
      { body: { ok: true, items: [], nextCursor: null } });
    // The Domains the removal retires are a separate Action read; this Environment has none.
    const controller = createDeploymentReadControllerV1({ scope, transport: { ...createDeploymentReadTransport(context.accountLifetime),
      listDomains: async () => ({ ok: true as const, value: { items: [], nextCursor: null } }) } });
    const actions = createDeploymentActions(context.accountLifetime, scope.projectSourceId);
    const teardown = vi.fn(async (_input: Parameters<typeof actions.teardown>[0]) => ({ ok: true as const, environmentId: detail.environment.id,
      revision: detail.environment.revision, deploymentId: 'provider-teardown', deploymentRevision: 1, state: 'queued' as const }));
    const targetLinkId = detail.targetLinks[0]!.targetLink.id;
    const unlink = vi.fn<typeof actions.unlink>(async () => ({ ok: true, targetLinkId,
      targetLinkRevision: detail.targetLinks[0]!.targetLink.revision + 1, environmentId: detail.environment.id,
      revision: detail.environment.revision + 1, detached: true }));
    const onOpened = vi.fn();
    const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={context.accountLifetime}
      detachReview={recovery ? { targetLinkId, onOpened } : undefined}
      disposition={{ ...actions, teardown, unlink } as never} /></ModalProvider>);
    try {
      await vi.waitFor(() => {
        const header = screen.findByTestId('project-deployments.environment.header');
        expect(header?.findAll(node => node.props.children === 'acme-web').length ?? 0).toBeGreaterThan(0);
      }, { timeout: 15_000 });
      if (recovery) {
        await waitForContent(screen, 'project-deployments.disposition.confirm');
        expect(onOpened).toHaveBeenCalledOnce();
        expect(screen.findByTestId('project-deployments.disposition.choice:detach')).toBeNull();
        expect(unlink).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
        expect(unlink).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
          environmentId: detail.environment.id, targetLinkId, detachKeepRunning: true,
        }), expect.objectContaining({ confirmed: true }));
        expect(teardown).not.toHaveBeenCalled();
        return;
      }
      // The Account's declarations name the platform once they are read; the review offers Delete from them.
      await vi.waitFor(() => expect(screen.getTextContent()).toContain('Beta runtime'), { timeout: 15_000 });
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.delete');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.delete');
      await waitForContent(screen, 'project-deployments.disposition.confirm');
      // The removal owner picks the start: Happier-created resources start on Delete, linked ones on Unlink.
      await vi.waitFor(() => expect(screen.findByTestId(`project-deployments.disposition.choice:${starts}`)
        ?.props.accessibilityState).toMatchObject({ selected: true }));
      expect(screen.getTextContent()).not.toMatch(/a machine/i);
      // Neither choice touches the linked database: it stays at its provider, with its data and costs.
      const { t } = await import('@/text');
      expect(screen.getTextContent()).toContain(t('projects.deployments.factKeepsRunningValue', { machine: 'Managed Postgres' }));
      if (starts === 'detach') {
        // A linked provider resource can outlive removal of the Happier Environment.
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false);
        expect(screen.findByTestId('project-deployments.disposition.choice:remove')).toBeNull();
        expect(screen.findByTestId('project-deployments.disposition.resourceConfirmation')).toBeNull();
        const deletionPath = `/v1/deployments/environments/${detail.environment.id}/delete`;
        homes.answer(scope.serverId, `POST ${deletionPath}`, { body: { ok: true,
          environmentId: detail.environment.id, revision: detail.environment.revision + 1, detached: true } });
        await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
        await waitForHomeGovernance(() => expect(homes.requestsFor(deletionPath).at(-1)?.input).toMatchObject({
          environmentId: detail.environment.id, detachKeepRunning: true,
        }));
        expect(teardown).not.toHaveBeenCalled();
        return;
      }
      // Delete names the provider's own consequence and stays disabled until the resource name is typed.
      expect(screen.getTextContent()).toContain('Delete this Beta project and its deployments?');
      expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(true);
      await act(async () => screen.findByTestId('project-deployments.disposition.resourceConfirmation')!.props.onChangeText('acme-we'));
      expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(true);
      await act(async () => screen.findByTestId('project-deployments.disposition.resourceConfirmation')!.props.onChangeText('acme-web'));
      await vi.waitFor(() => expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false));
      await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
      await vi.waitFor(() => expect(teardown).toHaveBeenCalledTimes(1));
      // Deleting the Environment deletes its provider resource first, then removes the Environment.
      expect(teardown.mock.calls[0]![0]).toMatchObject({ targetLinkId: detail.environment.runtimeTargetLinkId,
        providerRemoval: 'delete', removeEnvironment: true });
    } finally { await screen.unmount(); controller.retire(); await installed.dispose(); }
  });

  it('offers removal when the target has never deployed', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(item => ({ ...item,
      targetLink: { ...item.targetLink, state: 'configured' as const, activeDeploymentId: undefined } })) };
    const { controller } = controllerFor({ detail, history: [] });
    const { ModalProvider } = await import('@/modal');
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const { createDeploymentActions } = await import('./deploymentActions');
    const actions = createDeploymentActions(lifetime, scope.projectSourceId);
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} disposition={actions} />
      </ModalProvider>);
      await selectEnvironmentTab(screen, 'settings');
      await waitForContent(screen, 'project-deployments.environment.settings.servers-build.unlink');
      await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.unlink');
      // The retained Machine association can still be detached even with no deployed workload.
      expect(screen.findByTestId('project-deployments.disposition.choice:detach')).not.toBeNull();
      expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false);
      await screen.pressByTestIdAsync('project-deployments.disposition.cancel');
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each([
    { removed: false, neverDeployed: false, inventoryFailure: null, running: false, fromMenu: false },
    { removed: true, neverDeployed: false, inventoryFailure: null, running: true, fromMenu: false },
    { removed: true, neverDeployed: false, inventoryFailure: null, running: false, fromMenu: false },
    { removed: true, neverDeployed: false, inventoryFailure: null, running: true, fromMenu: true },
    { removed: true, neverDeployed: true, inventoryFailure: null, running: false, fromMenu: false },
    { removed: true, neverDeployed: false, inventoryFailure: 'transport', running: false, fromMenu: false },
    { removed: true, neverDeployed: false, inventoryFailure: 'offline', running: false, fromMenu: true },
    { removed: true, neverDeployed: false, inventoryFailure: 'read', running: false, fromMenu: false },
    { removed: true, neverDeployed: false, inventoryFailure: 'envelope', running: false, fromMenu: false },
    { removed: true, neverDeployed: false, inventoryFailure: 'detach', running: false, fromMenu: false },
  ])('consumes the root Environment-removal result from Stop and remove (removed $removed, never deployed $neverDeployed, inventory failure $inventoryFailure, running $running, menu $fromMenu)', async ({ removed, neverDeployed, inventoryFailure, running, fromMenu }) => {
    const detach = inventoryFailure === 'detach';
    const settingsRemoval = removed && !neverDeployed && !inventoryFailure && running && !fromMenu;
    const homeIdentity = `srv_${'d'.repeat(32)}`;
    scope.serverId = await homes.addHome({ name: 'Idle removal', serverUrl: 'https://idle-removal.test',
      serverIdentityId: homeIdentity, accountId: scope.accountId, currentAccount: true });
    const base = environmentDetailForHome();
    const detail = running ? base : { ...base, targetLinks: base.targetLinks.map(item => ({ ...item,
      targetLink: { ...item.targetLink, state: 'configured' as const, activeDeploymentId: undefined } })) };
    let deleted = false;
    let finishRefresh: (() => void) | undefined;
    const { controller } = controllerFor({ detail, ...(neverDeployed ? { history: [] } : {}),
      ...(detach ? { listEnvironments: async (_scope, _query, { signal }) => {
        if (!deleted) return { ok: true as const, value: { items: [{ environment: detail.environment, title: detail.content.name }], nextCursor: null } };
        // Keep the pre-delete rail visible while Home's collection refresh is in flight.
        return new Promise<Awaited<ReturnType<DeploymentReadTransportV1['listEnvironments']>>>(resolve => {
          finishRefresh = () => resolve({ ok: true, value: { items: [], nextCursor: null } });
          signal.addEventListener('abort', () => resolve({ ok: false, failure: { code: 'cancelled', retryable: false } }), { once: true });
        });
      } } : {}) });
    const { ModalProvider } = await import('@/modal');
    const { t } = await import('@/text');
    const { DeploymentTeardownActionInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const { ActionExecuteFailureSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { body: {
      ok: true, environment: { ...detail.environment, serverId: homeIdentity },
      targetLinks: detail.targetLinks.map(item => item.targetLink),
    } });
    const deletionPath = `/v1/deployments/environments/${detail.environment.id}/delete`;
    if (detach) await answerDeploymentSource(detail);
    if (neverDeployed || detach) homes.answer(scope.serverId, `POST ${deletionPath}`, { select: body => {
      expect(body).toMatchObject({ environmentId: detail.environment.id,
        expectedRevision: detail.environment.revision,
        ...(detach ? { detachKeepRunning: true } : { teardownDeploymentIds: [] }) });
      if (!detach) expect(body).not.toHaveProperty('detachKeepRunning', true);
      deleted = true;
      return { body: { ok: true, environmentId: detail.environment.id,
        revision: detail.environment.revision + 1, detached: detach } };
    } });
    const machineId = detail.environment.controllerMachineId!;
    let inventoryReads = 0;
    await answerTeardownController(machineId, raw => {
      const input = DeploymentTeardownActionInputV1Schema.parse(raw);
      if ('mode' in input && input.mode === 'preview') {
        inventoryReads += 1;
        if (neverDeployed) return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
        if (inventoryFailure && inventoryReads === 1) return inventoryFailure === 'transport'
          ? { ok: false, errorCode: 'machine_rpc_unavailable', error: 'machine_rpc_unavailable',
              failureCause: { phase: 'dispatch', errorClass: 'Error', errorCode: 'ECONNREFUSED', httpStatus: null } }
          // Cut 61: the preview's rejected Error becomes action_failed, with target_unavailable as its reason.
          : inventoryFailure === 'offline' ? { ok: false, errorCode: 'action_failed', error: 'target_unavailable' }
          : inventoryFailure === 'read' ? { ok: false, error: 'deployment_content_unavailable' }
            : { ok: false, errorCode: 'invalid_encrypted_envelope', error: 'invalid_encrypted_envelope', effectAttempted: false };
        if (inventoryFailure) return { ok: true, kind: 'preview', volumes: [] };
        return { ok: true, kind: 'preview', volumes: [{ name: 'app_data', machineId }, { name: 'app_logs', machineId }] };
      }
      if (neverDeployed) return { ok: false, error: 'target_unavailable' };
      if (removed && !neverDeployed && !inventoryFailure) expect(input).toMatchObject({ volumes: [
        { machineId, name: 'app_data', disposition: 'delete', confirmation: 'app_data' },
        { machineId, name: 'app_logs', disposition: 'keep' },
      ] });
      return removed ? { ok: true, environmentId: detail.environment.id,
        revision: detail.environment.revision + 2, deploymentId: 'teardown-removed', deploymentRevision: 2, state: 'succeeded', environmentRemoved: true }
        : { ok: false, errorCode: 'deployment_domain_native_unavailable', error: 'deployment_domain_native_unavailable' };
    }, result => {
      const failure = ActionExecuteFailureSchema.safeParse(result);
      return failure.success ? failure.data : null;
    });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const { createDeploymentActions } = await import('./deploymentActions');
    const done = vi.fn();
    try {
      if (detach) routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id });
      const screen = await renderScreen(<ModalProvider>{detach ? <ProjectDeploymentsView controller={controller}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} lifetime={lifetime}
        sourceId={scope.projectSourceId} actions={createDeploymentActions(lifetime, scope.projectSourceId)} /> : <DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime}
        destination={settingsRemoval ? { tab: 'settings', section: null } : undefined}
        disposition={createDeploymentActions(lifetime, scope.projectSourceId)} onDeleted={done}
        project={{ name: 'Team Wiki', onOpen: () => {} }} />}
      </ModalProvider>);
      if (detach) await act(async () => {
        screen.findByTestId('project-deployments.layout')?.props.onLayout({ nativeEvent: { layout: { width: 1200, height: 800 } } });
      });
      if (settingsRemoval) {
        await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.unlink');
        await screen.pressByTestIdAsync('project-deployments.disposition.choice:remove');
      } else {
        await waitForContent(screen, 'project-deployments.environment.menu');
        await screen.pressByTestIdAsync('project-deployments.environment.menu');
        await waitForContent(screen, 'project-deployments.environment.menu.delete');
        await screen.pressByTestIdAsync('project-deployments.environment.menu.delete');
        if (running) {
          await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.disposition.choice:remove'), screen.getTextContent()).not.toBeNull());
          await screen.pressByTestIdAsync('project-deployments.disposition.choice:remove');
        }
      }
      if (removed && !neverDeployed && !inventoryFailure) {
        await waitForHomeGovernance(() => expect(screen.findByTestId(`project-deployments.disposition.volume.${machineId}.app_data:delete`)).not.toBeNull());
        await screen.pressByTestIdAsync(`project-deployments.disposition.volume.${machineId}.app_data:delete`);
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(true);
        await act(async () => {
          screen.findByTestId(`project-deployments.disposition.volume.${machineId}.app_data.confirmation`)?.props.onChangeText('app');
        });
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(true);
        await act(async () => {
          screen.findByTestId(`project-deployments.disposition.volume.${machineId}.app_data.confirmation`)?.props.onChangeText('app_data');
        });
        // The irreversible fact is said with the others before the confirm: which volume goes, with its data.
        expect(screen.findByTestId('project-deployments.disposition.fact.deletes')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('projects.deployments.factDeletesValue', { names: 'app_data', count: 1 }));
      }
      if (inventoryFailure) {
        const errorId = 'project-deployments.disposition.volumes.error';
        await waitForContent(screen, errorId);
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(true);
        if (inventoryFailure === 'offline') expect(screen.getTextContent()).toContain(t('errors.machineNotAnswering'));
        await screen.pressByTestIdAsync(`${errorId}-details-toggle`);
        expect(screen.getTextContent()).toContain(inventoryFailure === 'transport' ? 'machine_rpc_unavailable'
          : inventoryFailure === 'offline' ? 'target_unavailable'
          : inventoryFailure === 'read' ? 'deployment_content_unavailable' : 'invalid_encrypted_envelope');
        if (inventoryFailure === 'offline') {
          expect(screen.getTextContent()).toContain('action_failed');
          expect(screen.getTextContent()).toContain('deployment.teardown.preview');
        }
        if (inventoryFailure === 'transport') expect(screen.getTextContent()).toContain('ECONNREFUSED');
        expect(inventoryReads).toBe(1);
        if (detach) {
          await screen.pressByTestIdAsync('project-deployments.disposition.choice:detach');
        } else {
          await screen.pressByTestIdAsync('project-deployments.disposition.volumes.retry');
          await waitForHomeGovernance(() => expect(screen.findByTestId(errorId)).toBeNull());
          expect(inventoryReads).toBe(2);
        }
      }
      await waitForHomeGovernance(() => {
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false);
      });
      if (neverDeployed) {
        // Nothing deployed: no empty Data card, no "stops its services" choice (PAGE-ACCEPT-176 R10-D13), nothing to
        // detach and no history to keep (R14-D9).
        expect(screen.findByTestId('project-deployments.disposition.volumes.empty')).toBeNull();
        expect(screen.findByTestId('project-deployments.disposition.fact.keeps')).toBeNull();
        expect(screen.findByTestId('project-deployments.disposition.choice:detach')).toBeNull();
        expect(screen.getTextContent()).not.toContain('Stop and remove');
      }
      const previousTeardowns = homes.requestsFor('/v1/actions/deployments.teardown').length;
      const previousDeletions = homes.requestsFor(deletionPath).length;
      const { Modal } = await import('@/modal');
      vi.mocked(Modal.alertAsync).mockClear();
      await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
      await waitForHomeGovernance(() => {
        if (detach) expect(screen.findByTestId('project-deployments.environment') === null,
          'Deleted Environment detail closes while the collection refresh is pending').toBe(true);
        else if (removed) expect(done, screen.getTextContent()).toHaveBeenCalledOnce();
        else expect(screen.findByTestId('project-deployments.disposition.refused')).not.toBeNull();
        expect(homes.requestsFor('/v1/actions/deployments.teardown')).toHaveLength(previousTeardowns + (neverDeployed || detach ? 0 : 1));
      });
      expect(homes.requestsFor(deletionPath)).toHaveLength(previousDeletions + (neverDeployed || detach ? 1 : 0));
      expect(homes.requestsFor(`/v1/deployments/environments/${detail.environment.id}/targets/target-link/unlink`)).toHaveLength(0);
      // After a removal that deleted data, the person is told what went before the page leaves the Environment.
      if (removed && !neverDeployed && !inventoryFailure) {
        // Named with its Project, so two Productions read apart (R21-D7).
        expect(vi.mocked(Modal.alertAsync).mock.calls.map(call => call[0]))
          .toEqual([t('projects.deployments.removedOutcomeTitle', { name: t('projects.deployments.environmentInProject',
            { project: 'Team Wiki', environment: detail.content.name }) })]);
        expect(String(vi.mocked(Modal.alertAsync).mock.calls[0]?.[1]))
          .toContain(t('projects.deployments.removedOutcomeDeleted', { names: 'app_data', count: 1 }));
        // The kept volume is named too (R20-D4): its data is still on the Machine.
        expect(String(vi.mocked(Modal.alertAsync).mock.calls[0]?.[1]))
          .toContain(t('projects.deployments.removedOutcomeKept', { names: 'app_logs' }));
      }
      if (removed) expect(screen.findByTestId('project-deployments.disposition')).toBeNull();
      else {
        expect(done).not.toHaveBeenCalled();
        expect(screen.findByTestId('project-deployments.disposition')).not.toBeNull();
      }
      if (detach) {
        await waitForHomeGovernance(() => expect(finishRefresh).toBeTypeOf('function'));
        await act(async () => { finishRefresh?.(); });
        await waitForContent(screen, 'project-deployments.empty');
        expect(screen.findByTestId('project-deployments.environment')).toBeNull();
      }
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('shows an accessible refusal when Delete returns only a typed cleanup code', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(item => ({ ...item,
      targetLink: { ...item.targetLink, state: 'configured' as const, activeDeploymentId: undefined } })) };
    const { controller } = controllerFor({ detail, history: [] });
    const { ModalProvider } = await import('@/modal');
    const { createDeploymentActions } = await import('./deploymentActions');
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const actions = createDeploymentActions(lifetime, scope.projectSourceId);
    const deleteEnvironment = vi.fn(async () => ({ ok: false as const, error: 'deployment_teardown_required' as const }));
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime}
        disposition={{ ...actions, deleteEnvironment }} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.delete');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.delete');
      await waitForHomeGovernance(() =>
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false));
      await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
      await waitForHomeGovernance(() => {
        expect(deleteEnvironment).toHaveBeenCalledOnce();
        expect(screen.getTextContent()).toContain('Review Stop and remove before deleting it');
        expect(screen.findAllByProps({ accessibilityRole: 'alert' }).some(alert =>
          alert.findAllByProps({ testID: 'project-deployments.disposition.refused' }).length > 0)).toBe(true);
      });
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('shows the stored definition on Overview in the kept order (dEnvOv KEEP item 3, owner-approved 11-13)', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, content: { ...base.content, definition: {
      kind: 'stored' as const, contentRevision: 4, composeDigest: `sha256:${'a'.repeat(64)}`,
      document: 'services:\n  app:\n    image: nginx:2\n', profiles: [], services: ['app'],
    } } };
    const { controller } = controllerFor({ detail });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(screen, 'project-deployments.environment.definition');
      expect(screen.findByTestId('project-deployments.environment.definition')).not.toBeNull();
      await screen.unmount();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each([false, true].flatMap(phone => ['edit', 'move'].map(entry => ({ phone, entry }))))(
    'opens the one stored editor from Overview without saving or deploying (phone=$phone entry=$entry)', async ({ phone, entry }) => {
    const base = environmentDetailForHome();
    const definition = { kind: 'stored' as const, contentRevision: 4, composeDigest: `sha256:${'a'.repeat(64)}`,
      document: 'services:\n  app:\n    image: nginx:2\n', profiles: [], services: ['app'] };
    const detail = { ...base, content: { ...base.content, definition } };
    const { controller } = controllerFor({ detail });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const { createDeploymentActions } = await import('./deploymentActions');
    const beforeUpdates = homes.requestsFor('/v1/actions/deployments.environments.update').length;
    const beforeDeploys = homes.requestsFor('/v1/actions/deployments.deploy').length;
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={phone} deploy={null}
        review={noReview} onOpenReceipt={() => {}} lifetime={lifetime}
        environmentActions={createDeploymentActions(lifetime, detail.environment.projectSourceId)} />);
      await waitForContent(screen, 'project-deployments.environment.header');
      const summary = screen.findByTestId('project-deployments.environment.definition');
      expect(summary).not.toBeNull();
      const { t } = await import('@/text');
      expect(screen.getTextContent()).toContain(t('projects.deployments.overviewStatus.definitionStoredDescription', { revision: 4 }));
      expect(screen.findByTestId('project-deployments.environment.definition.repositoryRequired')).not.toBeNull();
      expect(screen.findByTestId('project-deployments.environment.definition.move')).not.toBeNull();
      // Merely reading the definition does not mount an editable copy of the document.
      expect(screen.findByTestId('project-deployments.definition.document')).toBeNull();
      await screen.pressByTestIdAsync(`project-deployments.environment.definition.${entry}`);
      await waitForContent(screen, 'project-deployments.environment.moveRepository.open');
      await waitForContent(screen, 'project-deployments.definition.document');
      expect(screen.findByTestId('project-deployments.definition.document')?.props.value).toBe(definition.document);
      expect(homes.requestsFor('/v1/actions/deployments.environments.update')).toHaveLength(beforeUpdates);
      expect(homes.requestsFor('/v1/actions/deployments.deploy')).toHaveLength(beforeDeploys);
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('edits stored Compose through the public update Action while retaining selectors and public files', async () => {
    scope.serverId = await homes.addHome({ name: 'Stored editor', serverUrl: 'https://stored-editor.test',
      accountId: scope.accountId, currentAccount: true, serverIdentityId: `srv_${'c'.repeat(32)}` });
    const base = environmentDetailForHome();
    const definition = { kind: 'stored' as const, contentRevision: 3, composeDigest: `sha256:${'a'.repeat(64)}`,
      document: 'services:\n  app:\n    image: nginx:1\n', profiles: ['web'], services: ['app'], primaryService: 'app',
      publicFiles: [{ path: 'index.html', content: 'Hello' }] };
    const detail = { ...base, content: { ...base.content, definition } };
    const { controller } = controllerFor({ detail });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const { createDeploymentActions } = await import('./deploymentActions');
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { DeploymentActionInputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    let submitted: unknown;
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
      body: { ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink) },
    });
    await answerExternalActionAccountForHome(homes, scope.serverId, { machineId: detail.environment.controllerMachineId,
      actionId: 'deployments.environments.update', tokenEpoch: 0, execute: raw => {
        submitted = DeploymentActionInputSchemasV1['deployments.environments.update'].parse(raw);
        return { ok: false, error: 'deployment_conflict' };
      } });
    try {
      let navigate: (tab: DeploymentEnvironmentTabV1) => void = () => {};
      const actions = createDeploymentActions(lifetime, detail.environment.projectSourceId);
      function EditorPage() {
        const [tab, setTab] = React.useState<DeploymentEnvironmentTabV1>('settings');
        navigate = setTab;
        return <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
          demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
          destination={{ tab, section: null }} environmentActions={actions}
          review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />;
      }
      const screen = await renderScreen(<EditorPage />);
      await waitForContent(screen, 'project-deployments.environment.settings.lead');
      const field = screen.findByTestId('project-deployments.definition.document');
      expect(field).not.toBeNull();
      expect(submitted).toBeUndefined();
      const document = definition.document.replace('nginx:1', 'nginx:2');
      await act(async () => { field?.props.onChangeText(document); });
      await act(async () => { navigate('overview'); });
      await act(async () => { navigate('settings'); });
      expect(screen.findByTestId('project-deployments.definition.document')?.props.value).toBe(document);
      await screen.pressByTestIdAsync('project-deployments.definition.save');
      await waitForHomeGovernance(() => expect(submitted, screen.getTextContent()).toEqual(expect.objectContaining({
        environmentId: detail.environment.id, expectedRevision: detail.environment.revision,
        patch: { definition: { from: 'compose', document, profiles: ['web'], services: ['app'], primaryService: 'app',
          publicFiles: definition.publicFiles } },
      })));
      expect(screen.findByTestId('project-deployments.definition.document')?.props.value).toBe(document);
      await screen.pressByTestIdAsync('project-deployments.definition.cancel');
      expect(screen.findByTestId('project-deployments.definition.document')?.props.value).toBe(definition.document);
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('shows stored Compose without an edit control to a viewer', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, environment: { ...base.environment,
      capabilities: { ...base.environment.capabilities, role: 'reader' as const, manage: false, deploy: false } },
      content: { ...base.content, definition: { kind: 'stored' as const, contentRevision: 3,
        composeDigest: `sha256:${'a'.repeat(64)}`, document: 'services:\n  app:\n    image: nginx:1\n', profiles: [], services: ['app'] } } };
    const { controller } = controllerFor({ detail });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        destination={{ tab: 'settings', section: null }} review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(screen, 'project-deployments.environment.settings.lead');
      expect(screen.findByTestId('project-deployments.definition.document')?.props.editable).toBe(false);
      expect(screen.findByTestId('project-deployments.definition.save')).toBeNull();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('says a stored definition needs a repository once on Overview, and keeps the Previews reason in Settings', async () => {
    const { t } = await import('@/text');
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ content: { ...base.content, definition: { kind: 'stored',
      contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`, document: 'services: {app: {image: nginx:1}}',
      profiles: [], services: ['app'] } } });
    const { controller } = controllerFor({ detail });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    try {
      const settings = 'project-deployments.environment.settings.previews.template.needsRepository';
      // The definition section already says pull request previews follow a repository; Overview does not say it again
      // as a Previews section (PAGE-ACCEPT-176 R10-D9).
      await waitForContent(screen, 'project-deployments.environment.definition.repositoryRequired');
      expect(screen.findByTestId('project-deployments.environment.overview.previewsSection')).toBeNull();
      const needsRepository = t('projects.deployments.settingsSections.previewsNeedRepository');
      await selectEnvironmentTab(screen, 'settings');
      await waitForContent(screen, settings);
      expect(screen.findByTestId(settings)?.findAll(node => node.children.includes(needsRepository)).length).toBeGreaterThan(0);
    } finally { await screen.unmount(); controller.retire(); }
  });

  /** Brings the shared minute clock to the mocked time; other pages in this file may have left it running on real time. */
  const wakeSharedClock = async () => {
    const { sessionListRuntimeClock } = await import('@/hooks/session/sessionListRuntimeClock');
    const wake = {};
    await act(async () => {
      sessionListRuntimeClock.requestWake(wake, 0);
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    sessionListRuntimeClock.clearWake(wake);
  };

  it('moves History ages on while the page stays open', async () => {
    const { t } = await import('@/text');
    const openedAt = new Date(2026, 10, 19, 12, 0).getTime();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(openedAt);
    const receipt = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
      id: 'just-settled', state: 'succeeded', settledAtMs: openedAt - 5_000 }) });
    const { controller, detail } = controllerFor({ receipt, history: [receipt] });
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      destination={{ tab: 'history', section: null }} review={noReview} onOpenReceipt={() => {}} />);
    try {
      const row = 'project-deployments.receipt.row.just-settled';
      const says = (text: string) => screen.findByTestId(row)?.findAll(node => node.children.includes(text)).length ?? 0;
      await waitForContent(screen, row);
      await wakeSharedClock();
      expect(says(t('time.justNow'))).toBeGreaterThan(0);
      clock.mockReturnValue(openedAt + 43 * 60_000);
      await wakeSharedClock();
      expect(says(t('time.minutesAgo', { count: 43 }))).toBeGreaterThan(0);
    } finally {
      await screen.unmount(); clock.mockRestore(); await act(async () => { controller.retire(); });
    }
  });

  it('uses the History day heading for a receipt just across a calendar-day boundary', async () => {
    const { t } = await import('@/text');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 10, 19, 0, 5).getTime());
    const receipt = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
      id: 'previous-week', state: 'succeeded', settledAtMs: new Date(2026, 10, 13, 23, 55).getTime(),
    }) });
    const { controller, detail } = controllerFor({ receipt, history: [receipt] });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        destination={{ tab: 'history', section: null }} review={noReview} onOpenReceipt={() => {}} />);
      try {
        const row = 'project-deployments.receipt.row.previous-week';
        await waitForContent(screen, row);
        await wakeSharedClock();
        const day = t('sessionHistory.daysAgo', { count: 6 });
        expect(screen.findByTestId('project-deployments.environment.history.day.2026-11-13')).not.toBeNull();
        expect(screen.findByTestId(row)?.findAll(node => node.children.includes(day)).length).toBeGreaterThan(0);
      } finally { await screen.unmount(); }
    } finally { clock.mockRestore(); await act(async () => { controller.retire(); }); }
  });

  it('reads a Compose file stored as JSON as YAML in the editor, unchanged until someone edits it', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, content: { ...base.content, definition: { kind: 'stored' as const, contentRevision: 1,
      composeDigest: `sha256:${'a'.repeat(64)}`, document: '{"services":{"app":{"image":"nginx:1"}}}', profiles: [], services: ['app'] } } };
    const { controller } = controllerFor({ detail });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const { createDeploymentActions } = await import('./deploymentActions');
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        destination={{ tab: 'settings', section: null }} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime}
        environmentActions={createDeploymentActions(lifetime, detail.environment.projectSourceId)} />);
      await waitForContent(screen, 'project-deployments.environment.settings.lead');
      expect(screen.findByTestId('project-deployments.definition.document')?.props.value).toBe('services:\n  app:\n    image: nginx:1\n');
      expect(screen.findByTestId('project-deployments.definition.save')?.props.disabled).toBe(true);
      expect(screen.findByTestId('project-deployments.definition.cancel')).toBeNull();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('keeps an unsaved Variables edit across Settings and counts a renamed Saved-secret reference as an added secret', async () => {
    const base = environmentDetailForHome();
    const binding = createDeploymentSecretVariableBindingV1({ name: 'ORIGINAL', phase: 'runtime', resourceId: 'saved', resourceRevision: 1 });
    const detail = { ...base, content: { ...base.content, bindings: [binding] } };
    const { controller } = controllerFor({ detail });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
      await selectEnvironmentTab(screen, 'variables');
      await waitForContent(screen, 'project-deployments.environment.variables.mode:bulk');
      await screen.pressByTestIdAsync('project-deployments.environment.variables.mode:bulk');
      const field = screen.findByTestId('project-deployments.environment.variables.bulk.text');
      await act(async () => { field?.props.onChangeText(field.props.value.replace('ORIGINAL', 'RENAMED')); });
      const { t } = await import('@/text');
      const summary = screen.findByTestId('project-deployments.environment.variables.bulk.diff');
      expect(summary?.findAll(node => node.children.includes(t('projects.deployments.bulkAddedSecrets', { count: 1 }))).length).toBeGreaterThan(0);
      expect(summary?.findAll(node => node.children.includes(t('projects.deployments.bulkAddedPlain', { count: 1 }))).length).toBe(0);
      await selectEnvironmentTab(screen, 'settings');
      await waitForContent(screen, 'project-deployments.environment.settings.lead');
      await selectEnvironmentTab(screen, 'variables');
      await waitForContent(screen, 'project-deployments.environment.variables.mode:bulk');
      await screen.pressByTestIdAsync('project-deployments.environment.variables.mode:bulk');
      expect(screen.findByTestId('project-deployments.environment.variables.bulk.text')?.props.value).toContain('RENAMED');
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('shows the running Secret revision in Variables and sends its Deploy through the page approval continuation', async () => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', activeAt: Date.now() })]);
    const base = environmentDetailForHome();
    const binding = createDeploymentSecretVariableBindingV1({ name: 'TOKEN', phase: 'runtime', resourceId: 'credential', resourceRevision: 2 });
    const detail = { ...base, content: { ...base.content, bindings: [binding] },
      savedSecretRevisions: [{ resourceId: 'credential', revision: 2 }] };
    await answerExistingDeploymentCheckout(detail);
    const original = createDeploymentReceiptDetailV1();
    const receipt = createDeploymentReceiptDetailV1({ content: { ...original.content, ownServer: { approvedInputBasis: {
      v: 1, environmentId: detail.environment.id, environmentRevision: 1,
      targetLinkId: original.deployment.targetLinkId, targetLinkRevision: 1, sourceIntent: original.content.sourceIntent,
      manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
      services: ['app'], profiles: [], members: [{ machineId: 'machine-a', installationId: 'installation-a' }], images: [],
      bindings: [{ ...binding, source: { ...binding.source, resourceRevision: 1 } }],
    } } } });
    const { controller } = controllerFor({ detail, receipt });
    const { HappyError } = await import('@/utils/errors/errors');
    const deploy = vi.fn(async () => {
      throw new HappyError('approval_request_created', false, { code: 'approval_request_created',
        details: { kind: 'approval_request_created', artifactId: 'secret-approval', actionId: 'deployments.deploy' } });
    });
    const requested = vi.fn();
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={deploy}
      review={{ pendingId: 'secret-approval', request: requested, open: () => {} }} onOpenReceipt={() => {}} lifetime={lifetime} />);
    try {
      await selectEnvironmentTab(screen, 'variables');
      const notice = 'project-deployments.environment.variables.rotated';
      await waitForContent(screen, notice);
      expect(deploy).not.toHaveBeenCalled();
      await screen.pressByTestIdAsync(`${notice}.action`);
      expect(deploy).toHaveBeenCalledExactlyOnceWith({ environmentId: detail.environment.id, targetLinkId: 'target-link' });
      expect(requested).toHaveBeenCalledExactlyOnceWith('secret-approval');
      expect(screen.findByTestId('project-deployments.outcome.approval')).not.toBeNull();
      expect(screen.findByTestId(`${notice}.action`)).toBeNull();
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('says on each variable whose reference moved or could not be checked, and stops after the next deploy (P42-C12)', async () => {
    const { createDeferred } = await import('@/dev/testkit');
    const { t } = await import('@/text');
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { DEPLOYMENT_DRIFT_READ_ACTION_ID_V1 } = await import('@happier-dev/protocol/deployments/deploymentActionIdsV1');
    const base = environmentDetailForHome();
    const source = (name: string) => ({ kind: 'reference' as const, environmentId: 'data-environment', export: name, via: 'auto' as const });
    const names = ['DATABASE_URL', 'CACHE_URL', 'QUEUE_URL', 'SEARCH_URL'] as const;
    const detail = { ...base, content: { ...base.content, bindings: [
      ...names.map(name => ({ purpose: 'variable' as const, name, phase: 'runtime' as const,
        // The running release still points at another service under this name; its fact says nothing about this one.
        source: source(name === 'SEARCH_URL' ? 'search-v2' : name) })),
      { purpose: 'variable' as const, name: 'LOG_LEVEL', phase: 'runtime' as const, source: { kind: 'value' as const, value: 'info' } },
    ] } };
    const link = detail.targetLinks[0]!.targetLink;
    const { machineId, installationId } = link.members[0]!;
    const original = createDeploymentReceiptDetailV1();
    const receiptFor = (id: string) => createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id, targetLinkId: link.id }),
      content: { ...original.content, ownServer: { approvedInputBasis: {
        v: 1, environmentId: detail.environment.id, environmentRevision: detail.environment.revision,
        targetLinkId: link.id, targetLinkRevision: link.revision, sourceIntent: original.content.sourceIntent,
        manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
        services: ['app'], profiles: [], members: [{ machineId, installationId }], bindings: [], images: [],
      }, referenceAddresses: names.map(name => (
        { name, phase: 'runtime' as const, source: source(name), address: 'held-address:5432', machineId, installationId })) } },
    });
    const running = receiptFor(link.activeDeploymentId!);
    const redeployed = receiptFor('deployment-after-redeploy');
    let current: typeof detail = detail;
    const { controller } = controllerFor({ detail, receipt: running, history: [running, redeployed],
      readEnvironment: async () => ({ ok: true, value: current }) });
    // Deploy needs the Machine online and a checkout of the source on it.
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: machineId, activeAt: Date.now() })]);
    await answerExistingDeploymentCheckout(detail);
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { select: () => ({ body: {
      ok: true, environment: current.environment, targetLinks: current.targetLinks.map(row => row.targetLink),
    } }) });
    const held = createDeferred<void>();
    let reads = 0;
    let offline = false;
    await answerExternalActionAccountForHome(homes, scope.serverId, {
      machineId, installationId, actionId: DEPLOYMENT_DRIFT_READ_ACTION_ID_V1, tokenEpoch: 0,
      requesterInvocation: 'required',
      execute: async input => {
        const read = ++reads;
        if (read === 1) await held.promise;
        if (offline) return { ok: false, error: 'deployment_unavailable' };
        const deploymentId = current.targetLinks[0]!.targetLink.activeDeploymentId!;
        const placement = { environmentId: detail.environment.id, deploymentId, targetLinkId: link.id, machineId, installationId };
        expect(input).toMatchObject({ ...placement, projection: 'referenceFacts' });
        const status = (changed: string) => deploymentId === redeployed.deployment.id ? 'unchanged' : changed;
        return { ok: true, ...placement, revision: detail.environment.revision, projection: 'referenceFacts', referenceFacts: [
          { name: 'DATABASE_URL', phase: 'runtime', status: status('redeploy_required') },
          { name: 'CACHE_URL', phase: 'runtime', status: status('unknown') },
          { name: 'QUEUE_URL', phase: 'runtime', status: 'unchanged' },
          { name: 'SEARCH_URL', phase: 'runtime', status: status('redeploy_required') },
        ] };
      },
    });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const deploy = vi.fn(async () => {
      throw new HappyError('approval_canceled', false, { code: 'approval_canceled' });
    });
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={deploy}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    const word = (name: string) => {
      const node = screen.findHostByTestId(`project-deployments.environment.variable.${name}.reference`);
      return node ? String(node.props.children) : null;
    };
    const changed = t('projects.deployments.editors.reviewAddressChanged');
    const unchecked = t('projects.deployments.editors.referenceUnchecked');
    const changedNotice = 'project-deployments.environment.variables.referenceChanged';
    const uncheckedNotice = 'project-deployments.environment.variables.referenceUnchecked';
    const said = () => [...names, 'LOG_LEVEL'].map(word);
    try {
      expect(reads).toBe(0);
      await selectEnvironmentTab(screen, 'variables');
      await waitForHomeGovernance(() => expect(reads).toBe(1));
      // While the facts load the page claims nothing, not even that it is looking.
      expect(said()).toEqual([null, null, null, null, null]);
      expect([changedNotice, uncheckedNotice].map(id => screen.findByTestId(id))).toEqual([null, null]);
      await act(async () => { held.resolve(); });
      await waitForHomeGovernance(() => expect(said()).toEqual([changed, unchecked, null, null, null]));
      expect(screen.getTextContent()).not.toContain('held-address:5432');
      // The notice offers the page's own Deploy; what could not be read is never called changed.
      await screen.pressByTestIdAsync(`${changedNotice}.action`);
      await waitForHomeGovernance(() => expect(deploy).toHaveBeenCalledOnce());

      // A second opening reads again; a Machine that doesn't answer leaves every reference unchecked.
      await selectEnvironmentTab(screen, 'history');
      expect(reads).toBe(1);
      offline = true;
      await selectEnvironmentTab(screen, 'variables');
      await waitForHomeGovernance(() => expect(said()).toEqual([unchecked, unchecked, unchecked, null, null]));
      expect(reads).toBe(2);
      expect(screen.findByTestId(changedNotice)).toBeNull();
      offline = false;
      await screen.pressByTestIdAsync(`${uncheckedNotice}-action`);
      await waitForHomeGovernance(() => expect(said()).toEqual([changed, unchecked, null, null, null]));
      expect(reads).toBe(3);

      // The next deploy holds the new addresses: the same open page reads it once and has nothing left to say.
      current = { ...detail, targetLinks: detail.targetLinks.map(row => row.targetLink.id === link.id
        ? { ...row, targetLink: { ...row.targetLink, activeDeploymentId: redeployed.deployment.id } } : row) };
      await act(async () => { await controller.refreshDemanded(); });
      await waitForHomeGovernance(() => expect(reads).toBe(4));
      await waitForHomeGovernance(() => expect(said()).toEqual([null, null, null, null, null]));
      expect([changedNotice, uncheckedNotice].map(id => screen.findByTestId(id))).toEqual([null, null]);
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('names a rotated secret and a changed address in one notice', async () => {
    const { t } = await import('@/text');
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { DEPLOYMENT_DRIFT_READ_ACTION_ID_V1 } = await import('@happier-dev/protocol/deployments/deploymentActionIdsV1');
    const base = environmentDetailForHome();
    const secret = createDeploymentSecretVariableBindingV1({ name: 'TOKEN', phase: 'runtime', resourceId: 'credential', resourceRevision: 2 });
    const source = { kind: 'reference' as const, environmentId: 'data-environment', export: 'DATABASE_URL', via: 'auto' as const };
    const detail = { ...base, content: { ...base.content, bindings: [secret,
      { purpose: 'variable' as const, name: 'DATABASE_URL', phase: 'runtime' as const, source }] },
      savedSecretRevisions: [{ resourceId: 'credential', revision: 2 }] };
    const link = detail.targetLinks[0]!.targetLink;
    const { machineId, installationId } = link.members[0]!;
    const original = createDeploymentReceiptDetailV1();
    const running = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: link.activeDeploymentId!, targetLinkId: link.id }),
      content: { ...original.content, ownServer: { approvedInputBasis: {
        v: 1, environmentId: detail.environment.id, environmentRevision: detail.environment.revision,
        targetLinkId: link.id, targetLinkRevision: link.revision, sourceIntent: original.content.sourceIntent,
        manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
        services: ['app'], profiles: [], members: [{ machineId, installationId }], images: [],
        bindings: [{ ...secret, source: { ...secret.source, resourceRevision: 1 } }],
      }, referenceAddresses: [{ name: 'DATABASE_URL', phase: 'runtime' as const, source, address: 'held-address:5432', machineId, installationId }] } },
    });
    const { controller } = controllerFor({ detail, receipt: running });
    await answerDeploymentSource(detail);
    // The read reaches the member Machine through the Home, as in the P42-C12 case.
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: machineId, activeAt: Date.now() })]);
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { select: () => ({ body: {
      ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink),
    } }) });
    await answerExternalActionAccountForHome(homes, scope.serverId, {
      machineId, installationId, actionId: DEPLOYMENT_DRIFT_READ_ACTION_ID_V1, tokenEpoch: 0, requesterInvocation: 'required',
      execute: async () => ({ ok: true, environmentId: detail.environment.id, deploymentId: link.activeDeploymentId, targetLinkId: link.id,
        machineId, installationId, revision: detail.environment.revision, projection: 'referenceFacts',
        referenceFacts: [{ name: 'DATABASE_URL', phase: 'runtime', status: 'redeploy_required' }] }),
    });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    try {
      await selectEnvironmentTab(screen, 'variables');
      await waitForContent(screen, 'project-deployments.environment.variable.DATABASE_URL.reference');
      // One deploy settles both, so one notice says both; the row only says which.
      const notice = screen.findByTestId('project-deployments.environment.variables.rotated');
      expect(screen.getTextContent()).toContain(t('projects.deployments.editors.rotatedAndAddressTitle'));
      expect(notice).not.toBeNull();
      expect(screen.findByTestId('project-deployments.environment.variables.referenceChanged')).toBeNull();
      expect(String(screen.findHostByTestId('project-deployments.environment.variable.DATABASE_URL.reference')!.props.children))
        .toBe(t('projects.deployments.editors.reviewAddressChanged'));
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('reads no reference facts when no variable points at another service', async () => {
    const detail = environmentDetailForHome();
    const readReferenceFacts = vi.fn();
    const { controller } = controllerFor({ detail });
    await answerDeploymentSource(detail);
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { DEPLOYMENT_DRIFT_READ_ACTION_ID_V1 } = await import('@happier-dev/protocol/deployments/deploymentActionIdsV1');
    const { machineId, installationId } = detail.targetLinks[0]!.targetLink.members[0]!;
    await answerExternalActionAccountForHome(homes, scope.serverId, { machineId, installationId,
      actionId: DEPLOYMENT_DRIFT_READ_ACTION_ID_V1, tokenEpoch: 0, requesterInvocation: 'required',
      execute: input => { readReferenceFacts(input); return { ok: false, error: 'deployment_unavailable' }; } });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
      review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
    try {
      await selectEnvironmentTab(screen, 'variables');
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.variables')).not.toBeNull());
      await act(async () => {});
      expect(readReferenceFacts).not.toHaveBeenCalled();
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each(['empty', 'pending', 'failed'] as const)('opens an exact Environment even when it is absent from the current collection page (%s)', async rail => {
    const detail = environmentDetailForHome();
    let detailReads = 0;
    const controller = createDeploymentReadControllerV1({ scope, transport: {
      listEnvironments: async (_scope, _query, options) => rail === 'pending'
        ? new Promise(resolve => options.signal.addEventListener('abort', () => resolve({ ok: false,
            failure: { code: 'cancelled', retryable: false } }), { once: true }))
        : rail === 'failed' ? { ok: false, failure: { code: 'offline', retryable: true } }
        : { ok: true, value: { items: [], nextCursor: null } },
      readEnvironment: async () => { detailReads++; return { ok: true, value: detail }; },
      listHistory: async () => ({ ok: true, value: { ok: true, items: [], nextCursor: null } }),
      readReceipt: async () => ({ ok: false, failure: { code: 'not_found', retryable: false } }),
    } });
    routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id,
      deploymentTab: 'settings', deploymentSection: 'controller' });
    try {
      const screen = await renderScreen(<ProjectDeploymentsView controller={controller} demand={shown}
        accountId="account-owner" serverId={scope.serverId} lifetime={null} sourceId="source-app" />);
      await act(async () => { await waitForTestEvent(screen.subscribe,
        () => screen.findByTestId('project-deployments.environment.settings.controller'), node => node !== null); });
      expect(screen.findByTestId('project-deployments.environment.settings.controller')).not.toBeNull();
      expect(detailReads).toBe(1);
      expect(screen.findByTestId('project-deployments.empty')).toBeNull();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('gives a phone a way back to the list on the standalone deployments route, where no Project bar hosts Back', async () => {
    device.current = 'phone';
    const { controller, detail } = controllerFor({});
    routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id });
    try {
      const screen = await renderScreen(<ProjectDeploymentsView controller={controller} demand={shown}
        accountId="account-owner" serverId={scope.serverId} lifetime={null} sourceId="source-app" />);
      await waitForContent(screen, 'project-deployments.environment.back');
      await screen.pressByTestIdAsync('project-deployments.environment.back');
      await waitForHomeGovernance(async () => {
        await act(async () => {});
        expect(screen.findByTestId('project-deployments.environment.back')).toBeNull();
      });
    } finally { controller.retire(); }
  });

  it('opens the Environment, tab and Settings section a link names, and keeps the URL on each tab change', async () => {
    const { controller, detail } = controllerFor({});
    routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id,
      deploymentTab: 'settings', deploymentSection: 'controller' });
    routerMock.spies.setParams.mockClear();
    try {
      const screen = await renderScreen(<ProjectDeploymentsView controller={controller} demand={shown}
        accountId="account-owner" serverId={scope.serverId} lifetime={null} sourceId="source-app" />);
      await waitForContent(screen, 'project-deployments.environment.settings.controller');
      await selectEnvironmentTab(screen, 'history');
      await waitForContent(screen, 'project-deployments.environment.history');
      expect(routerMock.spies.setParams).toHaveBeenLastCalledWith(expect.objectContaining({
        deploymentTab: 'history', deploymentSection: undefined }));
      expect(screen.findByTestId('project-deployments.environment.history')).not.toBeNull();
    } finally { controller.retire(); }
  });

  it('says a failed deploy in the rail without naming a Machine this Home does not know', async () => {
    const { controller, detail } = controllerFor({});
    const failed = createDeploymentReceiptHeaderV1({ id: 'failed-release', state: 'failed' });
    const runtimeTargetLink = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink;
    if (!runtimeTargetLink?.machines[0]) throw new Error('Expected an own-server Machine in the rail fixture');
    const transport: DeploymentReadTransportV1 = {
      listEnvironments: async () => ({ ok: true, value: { items: [
        { environment: detail.environment, title: detail.content.name, currentDeployment: failed,
          runtimeTargetLink: { ...runtimeTargetLink, activeDeploymentId: undefined } }], nextCursor: null } }),
      readEnvironment: async () => ({ ok: true, value: detail }),
      listHistory: async () => ({ ok: true, value: { ok: true, items: [failed], nextCursor: null } }),
      readReceipt: async () => ({ ok: false, errorCode: 'not_found' }) as never,
    };
    controller.retire();
    const railController = createDeploymentReadControllerV1({ scope, transport });
    try {
      const screen = await renderScreen(<ProjectDeploymentsView controller={railController} demand={shown}
        accountId="account-owner" serverId={scope.serverId} lifetime={null} sourceId="source-app"
        workspaceRef={{ id: 'checkout-a', serverId: scope.serverId, machineId: 'checkout-machine', rootPath: '/source',
          label: null, createdAtMs: 1, lastOpenedAtMs: null, source: { sourceId: scope.projectSourceId, revision: 1 } }} />);
      await act(async () => {
        screen.findByTestId('project-deployments.layout')?.props.onLayout({ nativeEvent: { layout: { width: 1200, height: 800 } } });
      });
      const rowId = `project-deployments.rail.row.${detail.environment.id}`;
      await waitForContent(screen, rowId);
      const row = screen.findByTestId(rowId)!;
      const text = row.findAll(node => typeof node.type === 'string' && typeof node.props.children === 'string')
        .map(node => node.props.children).join(' ');
      expect(text).toContain('Failed');
      expect(text).not.toContain(runtimeTargetLink.machines[0]!);
      await screen.pressByTestIdAsync(rowId);
      await waitForContent(screen, 'project-deployments.environment');
    } finally { railController.retire(); }
  });

  it.each([
    ['succeeded', true],
    ['running_unverified', true],
    ['queued', false],
    ['running', false],
    ['failed', false],
    ['cancelled', false],
    ['outcome_unknown', false],
  ] as const)('offers rollback for a retained %s receipt: %s', async (state, eligible) => {
    const base = createDeploymentReceiptDetailV1();
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'retained-release', state,
        ...(['queued', 'running', 'outcome_unknown'].includes(state) ? { settledAtMs: undefined } : {}),
      }),
      content: base.content,
    });
    const { controller, detail } = controllerFor({ receipt });
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail cancel={null} deploy={null} phone={false} linkPath={null} serverId={scope.serverId} readLogs={null} controller={controller}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} environmentName="Staging"
        demand={shown} accountId="account-owner" onBack={() => {}} rollback={async () => ({ ok: true,
          environmentId: detail.environment.id, revision: 1, deploymentId: 'rollback-result', deploymentRevision: 1, state: 'queued' })}
        review={noReview} onOpenReceipt={() => {}} />);
      expect(screen.findByTestId('project-deployments.receipt.rollback') !== null).toBe(eligible);
    } finally { controller.retire(); }
  });

  it('names who acted in Recent activity from the captured actor, never from the requester (owner ruling 11-15)', async () => {
    const base = environmentDetailForHome();
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
    if (!servingId) throw new Error('Expected a serving receipt in the fixture');
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'succeeded' }) });
    const plain = createDeploymentReceiptDetailV1();
    // Both earlier attempts were requested by the viewer: one by their agent, one with no captured actor at all.
    const byAgent = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'agent-attempt', state: 'succeeded', requestedByAccountId: scope.accountId }),
      content: { ...plain.content, actor: { actorKind: 'agent', sessionId: 'session-agent',
        onBehalfOf: { serverId: scope.serverId, accountId: scope.accountId } } } as typeof plain.content });
    const unknown = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'unknown-attempt', state: 'succeeded', requestedByAccountId: scope.accountId }) });
    const { controller, detail } = controllerFor({ receipt: serving, history: [serving, byAgent, unknown], detail: base });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} />);
      await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('(your session)'));
      const text = screen.getTextContent();
      // The agent acted for the viewer, so it is not "You"; the receipt with no captured actor names nobody.
      expect(text).toContain('An agent (your session)');
      expect(text).not.toMatch(/\bYou\b/);
      expect(text).not.toContain('by you');
    } finally { controller.retire(); }
  });

  // PAGE-ACCEPT-176 R12-D3: the headline facts appeared only once the serving receipt answered, inserting 48 px above
  // Definition. What the Environment read already knows (health, rollout) holds the strip's place from the first paint.
  it('keeps the headline facts in place while the serving receipt still reads', async () => {
    const { controller, detail } = controllerFor({ readReceipt: () => new Promise(() => {}) });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId="account-owner" serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />);
      // R18-D7: the Serving now card itself holds its place (its frame, label and cells), so it is not inserted above
      // the facts when the receipt answers.
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.serving.card')).not.toBeNull());
      expect(screen.findByTestId('project-deployments.environment.facts.health')).not.toBeNull();
      expect(screen.getTextContent()).toContain('Serving now');
      expect(screen.findByTestId('project-deployments.environment.serving.cells.version')).not.toBeNull();
      expect(screen.findByTestId('project-deployments.environment.serving.cells.deployed')).not.toBeNull();
    } finally { controller.retire(); }
  });

  it('names the Pages revision built by the provider consistently on Overview and the Receipt', async () => {
    const base = environmentDetailForHome();
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
    if (!servingId) throw new Error('Expected a serving Receipt in the fixture');
    const builtSha = 'b'.repeat(40);
    const baseSourceIntent = createDeploymentReceiptDetailV1().content.sourceIntent;
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'succeeded' }),
      content: {
        sourceIntent: baseSourceIntent.kind === 'folder' ? { kind: 'repository', projectSourceId: 'source-app', sourceRevision: 1, sha: 'a'.repeat(40) } : baseSourceIntent,
        sourceMethod: 'gitIntegration', commitSubject: 'Commit requested before the provider built',
        machines: [], images: [], machineResults: [], steps: [],
        platform: {
          targetLinkRevision: 1,
          credentialPrincipal: { kind: 'account', accountId: 'account-owner',
            purpose: { consumer: { pluginId: 'happier.deploy-cloudflare', localId: 'deploy' }, purpose: 'deploy' },
            target: { kind: 'account', account: { service: { pluginId: 'happier.deploy-cloudflare', localId: 'account' }, accountId: 'provider' } } },
          providerIdentity: { providerAccountId: 'provider', providerResourceId: 'project', providerEnvironment: 'production' },
          providerEnvironment: { kind: 'native', selection: { kind: 'production' } },
          preparedNative: { projectName: 'project', pages: { projectMode: 'gitIntegration', productionBranch: 'main' } },
          observation: { v: 1, state: 'succeeded', observedAtMs: 1, builtSha },
        },
      },
    });
    const { controller, detail } = controllerFor({ receipt, detail: base });
    try {
      const overview = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(overview, 'project-deployments.environment.serving.cells.version');
      expect(projectDeploymentReceiptHistoryEntryV1(receipt).source).toEqual({ kind: 'repository', sha: builtSha });
      const servingText = () => overview.findByTestId('project-deployments.environment.serving.receipt')
        ?.findAll(node => typeof node.type === 'string' && typeof node.props.children === 'string')
        .map(node => node.props.children).join(' ');
      await waitForHomeGovernance(() => expect(servingText()).toContain(builtSha.slice(0, 7)));
      expect(servingText()).not.toContain(receipt.content.commitSubject);
      await overview.unmount();
      const opened = await renderScreen(<DeploymentReceiptDetail cancel={null} deploy={null} phone={false} linkPath={null} environmentName="Staging"
        serverId={scope.serverId} readLogs={null} controller={controller} environmentId={detail.environment.id}
        deploymentId={receipt.deployment.id} demand={shown} accountId={scope.accountId} onBack={() => {}}
        rollback={null} review={noReview} onOpenReceipt={() => {}} />);
      await waitForHomeGovernance(() => {
        expect(opened.getTextContent()).toContain(builtSha.slice(0, 7));
        expect(opened.getTextContent()).not.toContain(receipt.content.commitSubject);
      });
    } finally { controller.retire(); }
  });

  it.each(['degraded', 'passing', 'deploying', 'deployingWithoutAnObservation'] as const)('uses one history read for Recent activity and current health (%s)', async phase => {
    const base = environmentDetailForHome();
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
    if (!servingId) throw new Error('Expected a serving receipt in the fixture');
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: phase === 'degraded' ? 'succeeded' : 'running_unverified', requestedAtMs: 4, startedAtMs: 5, settledAtMs: 6 }) });
    const earlier = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'earlier-attempt', state: 'running_unverified', requestedAtMs: 1, startedAtMs: 2, settledAtMs: 3 }) });
    const deploying = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'working-attempt', state: 'running', requestedAtMs: 7, startedAtMs: 8, settledAtMs: undefined }),
    });
    const listHistory = vi.fn();
    const inProgress = phase === 'deploying' || phase === 'deployingWithoutAnObservation';
    const { controller, detail } = controllerFor({ receipt: serving, history: inProgress ? [deploying, serving, earlier] : [serving, earlier], onListHistory: listHistory, detail: { ...base, healthAggregate: phase === 'deployingWithoutAnObservation' ? undefined : {
      v: 1, environmentId: base.environment.id, targetLinkId: base.environment.runtimeTargetLinkId!,
      protection: base.environment.protection, status: phase === 'passing' ? 'up' : phase === 'deploying' ? 'down' : 'degraded',
      n: 3, down: phase === 'passing' ? 0 : phase === 'deploying' ? 3 : 1, degraded: 0, unknown: 0,
      members: [], affectedMachineIds: [], edgeUnreachable: false, authoritativeRecovery: false,
    } } });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId="account-owner" serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />);
      expect(screen.findByTestId('project-deployments.environment.facts.health')).not.toBeNull();
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.receipt.row.earlier-attempt')).not.toBeNull());
      const healthFact = screen.findByTestId('project-deployments.environment.facts.health');
      const healthWord = {
        degraded: 'Degraded',
        passing: 'Passing',
        deploying: 'Down',
        // Health never reads "—" (UI-FIDELITY-R2 N1): with no observation it says "Not checked".
        deployingWithoutAnObservation: 'Not checked',
      }[phase];
      expect(healthFact?.findAll(node => node.props.children === healthWord).length).toBeGreaterThan(0);
      // A running deploy is the deploy card's own state (lab siaR3 Q8), never a banner beside it.
      expect(screen.findByTestId('project-deployments.environment.run') !== null).toBe(inProgress);
      expect(screen.findByTestId('project-deployments.environment.attention.deploying')).toBeNull();
      expect(screen.findByTestId('session-list-attention-indicator-deployment-earlier-attempt-running_unverified')).toBeNull();
      const recentRowIds = screen.findAll(node => typeof node.props.testID === 'string'
        && node.props.testID.startsWith('project-deployments.receipt.row.') && typeof node.props.onPress === 'function')
        .map(row => row.props.testID);
      expect([...new Set(recentRowIds)].slice(0, inProgress ? 3 : 2)).toEqual([
        ...(inProgress ? ['project-deployments.receipt.row.working-attempt'] : []),
        `project-deployments.receipt.row.${servingId}`,
        'project-deployments.receipt.row.earlier-attempt',
      ]);
      expect(listHistory).toHaveBeenCalledTimes(1);
      await screen.pressByTestIdAsync('project-deployments.environment.recent.history');
      expect(screen.findByTestId('project-deployments.environment.history')).not.toBeNull();
      // History is the whole record, the serving version included.
      await waitForHomeGovernance(() => expect(screen.findByTestId(`project-deployments.receipt.row.${servingId}`)).not.toBeNull());
    } finally { controller.retire(); }
  });

  it('says Not checked and offers Add a check when nothing watches a serving Environment (monitoring-1115 a2)', async () => {
    const base = environmentDetailForHome();
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
    if (!servingId) throw new Error('Expected a serving receipt in the fixture');
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'succeeded' }) });
    const { controller, detail } = controllerFor({ receipt: serving, history: [serving], detail: { ...base, healthAggregate: {
      v: 1, environmentId: base.environment.id, targetLinkId: base.environment.runtimeTargetLinkId!,
      protection: base.environment.protection, status: 'unknown', n: 0, down: 0, degraded: 0, unknown: 0,
      members: [], affectedMachineIds: [], edgeUnreachable: false, authoritativeRecovery: false,
    } } });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId="account-owner" serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(screen, 'project-deployments.environment.facts.health');
      const healthFact = screen.findByTestId('project-deployments.environment.facts.health');
      expect(healthFact?.findAll(node => node.props.children === 'Not checked').length).toBeGreaterThan(0);
      expect(healthFact?.findAll(node => node.props.children === '—').length).toBe(0);
      await screen.pressByTestIdAsync('project-deployments.environment.facts.addCheck');
      await waitForContent(screen, 'project-deployments.environment.settings.checks-alerts');
    } finally { controller.retire(); }
  });

  it('says a failed attempt\'s cause in words and keeps one serving version and its Health fact', async () => {
    const detail = environmentDetailForHome();
    const servingId = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.activeDeploymentId;
    if (!servingId) throw new Error('Expected a serving receipt in the fixture');
    const base = createDeploymentReceiptDetailV1();
    const { commitSubject: _subject, ...withoutSubject } = base.content;
    const serving = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'running_unverified' }), content: withoutSubject });
    const failed = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'failed-attempt', state: 'failed' }),
      content: { ...withoutSubject, failure: { code: 'machine_target_not_current', phase: 'admission' } } });
    const { controller } = controllerFor({ detail, receipt: serving, history: [serving, failed] });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId="account-owner" serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.receipt.row.failed-attempt')).not.toBeNull());
      const text = screen.getTextContent();
      expect(text).not.toContain('machine_target_not_current');
      expect(text).toContain('The deploy couldn’t start');
      const servingRow = screen.findByTestId('project-deployments.environment.serving.receipt');
      const servingText = JSON.stringify(servingRow?.findAll(node => typeof node.type === 'string' && typeof node.props.children === 'string')
        .map(node => node.props.children));
      expect(servingText.split('aaaaaaa').length - 1).toBe(1);
      // The serving receipt records the deployment outcome. It cannot diagnose the unread current health.
      expect(screen.findByTestId('project-deployments.environment.serving.notice.running_unverified')).toBeNull();
      // Unread health is never an empty value: the one Health owner says Not checked (UI-FIDELITY-R2 N1).
      const healthFact = screen.findByTestId('project-deployments.environment.facts.health');
      expect(healthFact?.findAll(node => typeof node.type === 'string' && node.props.children === '—').length).toBe(0);
      expect(healthFact?.findAll(node => node.props.children === 'Not checked').length).toBeGreaterThan(0);
    } finally { controller.retire(); }
  });

  it.each([[true, false], [false, true]] as const)('offers Prepare with an agent once: not on the Overview while the Environments list beside it offers it (list %s)', async (listOffers, onOverview) => {
    const { ModalProvider } = await import('@/modal');
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ content: { ...base.content,
      definition: { kind: 'repository', ref: 'main', compose: { path: 'compose.yaml', profiles: [], services: ['app'] } } } });
    const { controller } = controllerFor({ detail });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    try {
      const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        review={noReview} onOpenReceipt={() => {}} lifetime={lifetime} preparationInList={listOffers} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.environment.menu');
      expect(screen.findByTestId('project-deployments.prepare.open') !== null).toBe(onOverview);
      await screen.unmount();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('names the Project the hosting page carries in the meta line, even without a checkout, and opens it', async () => {
    const { controller, detail } = controllerFor({});
    const open = vi.fn();
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
        onOpenReceipt={() => {}} project={{ name: 'billing-api', onOpen: open }} />);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.header')).not.toBeNull());
      expect(screen.getTextContent()).toContain('billing-api');
      // The meta fact is a link (the header owner's pressable inside the fact).
      const link = screen.findByTestId('project-deployments.environment.project')
        ?.findAll(node => node.props.accessibilityRole === 'link' && typeof node.props.onPress === 'function')[0];
      await act(async () => { link?.props.onPress(); });
      expect(open).toHaveBeenCalledTimes(1);
    } finally { controller.retire(); }
  });

  it('shows the version the runtime link serves and opens its receipt', async () => {
    const base = environmentDetailForHome();
    const current = base.targetLinks[0]!;
    const { controller, detail, receipt } = controllerFor({ detail: {
      ...base, targetLinks: [{ ...current, targetLink: { ...current.targetLink,
        id: 'retained-predecessor', activeDeploymentId: undefined } }, current],
    } });
    const open = vi.fn();
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail
        controller={controller}
        environmentId={detail.environment.id}
        demand={shown}
        accountId="account-owner"
        serverId={scope.serverId}
        phone={false}
        deploy={null}
        review={noReview}
        onOpenReceipt={open}
      />,
    );
    expect(screen.getTextContent()).toContain(detail.content.name);
    // The serving row names the exact commit the receipt deployed, not the latest history row.
    expect(screen.getTextContent()).toContain('a'.repeat(7));
    expect(
      screen.findByTestId('project-deployments.environment.serving.none'),
    ).toBeNull();
    await screen.pressByTestIdAsync(
      'project-deployments.environment.serving.receipt',
    );
    expect(open).toHaveBeenCalledWith(receipt.deployment.id);
    controller.retire();
  });


  it('owner 11-28: a Domain serving the maintenance page says so above every tab, and the header ⋯ offers turning it off', async () => {
    const { t } = await import('@/text');
    const detail = environmentDetailForHome();
    const runtime = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)!.targetLink;
    const { controller } = controllerFor({ detail, listDomains: async () => ({ ok: true as const, value: { items: [{
      domain: { v: 1 as const, id: 'app-domain', environmentId: detail.environment.id, targetLinkId: runtime.id, revision: 1,
        state: 'active' as const, contentArtifactId: 'domain-content', contentHeaderVersion: 1, contentBodyVersion: 1,
        createdByAccountId: 'account-owner', createdAtMs: 1, updatedAtMs: 1 },
      title: 'shop.example.test',
      content: { hostname: 'shop.example.test', target: { service: 'app', containerPort: 3000 }, maintenancePage: true },
    }], nextCursor: null } }) });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null} review={noReview}
      onOpenReceipt={() => {}} lifetime={lifetime} />);
    try {
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.attention.maintenance')).toBeTruthy());
      expect(screen.getTextContent()).toContain('shop.example.test');
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      const menu = screen.findAllByType(DropdownMenu).find(node => node.props.items.some((item: { id: string }) => item.id === 'settings'));
      const maintenance = menu?.props.items.find((item: { id: string }) => item.id === 'maintenance');
      expect(maintenance?.title).toBe(t('projects.deployments.maintenance.turnOffMenu'));
    } finally { await screen.unmount(); controller.retire(); }
  });

  describe('the first deploy ends on the live address (FIRST-DEPLOY-URL-1112)', () => {
    const liveDomains = (targetLinkId: string): DeploymentReadTransportV1['listDomains'] => async () => ({ ok: true as const, value: {
      items: [{
        domain: { v: 1 as const, id: 'app-domain', environmentId: 'ignored', targetLinkId, revision: 1, state: 'active' as const,
          contentArtifactId: 'domain-content', contentHeaderVersion: 1, contentBodyVersion: 1,
          createdByAccountId: 'account-owner', createdAtMs: 1, updatedAtMs: 1 },
        title: 'shop.example.test', content: { hostname: 'shop.example.test', target: { service: 'app', containerPort: 3000 } },
      }], nextCursor: null } });
    const servingFixture = (earlier: boolean) => {
      const detail = environmentDetailForHome();
      const runtime = detail.targetLinks.find(row => row.targetLink.id === detail.environment.runtimeTargetLinkId)!.targetLink;
      const serving = createDeploymentReceiptDetailV1({
        deployment: createOpenedReceiptHeaderV1({ id: runtime.activeDeploymentId!, targetLinkId: runtime.id, state: 'succeeded' }) });
      const older = createDeploymentReceiptDetailV1({
        deployment: createOpenedReceiptHeaderV1({ id: 'earlier-deploy', targetLinkId: runtime.id, state: 'succeeded' }) });
      return controllerFor({ detail, receipt: serving, history: earlier ? [serving, older] : [serving],
        listDomains: liveDomains(runtime.id) });
    };
    const openButton = async (screen: Awaited<ReturnType<typeof renderScreen>>) => {
      const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
      return screen.findAllByType(RoundButton).find(button => button.props.testID === 'project-deployments.environment.live.open');
    };

    it('leads with the address once the first deploy serves, with Open as the one primary', async () => {
      const { controller, detail } = servingFixture(false);
      try {
        const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
          demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
          onOpenReceipt={() => {}} />);
        await waitForHomeGovernance(async () => expect(await openButton(screen)).toBeDefined());
        expect(screen.getTextContent()).toContain('shop.example.test');
        expect((await openButton(screen))?.props.display ?? 'default').toBe('default');
      } finally { controller.retire(); }
    });

    it('keeps Open beside Deploy once the Environment has deployed before', async () => {
      const { controller, detail } = servingFixture(true);
      try {
        const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
          demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
          onOpenReceipt={() => {}} />);
        await waitForHomeGovernance(async () => expect(await openButton(screen)).toBeDefined());
        expect((await openButton(screen))?.props.display).toBe('secondary');
      } finally { controller.retire(); }
    });

    it('stays on the failure and its recovery when the first deploy fails, with what it tried to run', async () => {
      const base = environmentDetailForHome();
      const detail = environmentDetailForHome({ targetLinks: base.targetLinks.map(link => ({
        ...link, targetLink: { ...link.targetLink, activeDeploymentId: undefined } })) });
      const runtimeId = detail.environment.runtimeTargetLinkId!;
      const failed = createDeploymentReceiptDetailV1({
        deployment: createOpenedReceiptHeaderV1({ id: 'first-failed', targetLinkId: runtimeId, state: 'failed' }) });
      const { controller } = controllerFor({ detail, receipt: failed, history: [failed], listDomains: liveDomains(runtimeId) });
      try {
        const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
          demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
          onOpenReceipt={() => {}} />);
        // The card stays on the failure (lab siaR3 q8c): its title and the receipt in place, no address, no banner.
        await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.run')).not.toBeNull());
        expect(screen.findByTestId('project-deployments.environment.attention.latestFailed')).toBeNull();
        expect(screen.findByTestId('project-deployments.environment.run.receipt')).not.toBeNull();
        expect(await openButton(screen)).toBeUndefined();
        // Nothing has ever served, but the failed deploy ran: its receipt keeps the facts and What runs under the card,
        // naming the service that did not start (lab siaR3 q8c, DESIGN-ACCEPT-OWNED-1202 §1 b).
        await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.facts')).not.toBeNull());
        expect(screen.findByTestId('project-deployments.environment.services')).not.toBeNull();
        const { t } = await import('@/text');
        expect(screen.getTextContent()).toContain(t('projects.deployments.overviewStatus.serviceDidntStart'));
      } finally { controller.retire(); }
    });
  });

  it('marks only the service a failed first deploy names, and says the others stopped', async () => {
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ targetLinks: base.targetLinks.map(link => ({
      ...link, targetLink: { ...link.targetLink, activeDeploymentId: undefined } })) });
    const runtimeId = detail.environment.runtimeTargetLinkId!;
    const fixture = createDeploymentReceiptDetailV1();
    const failed = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'first-failed', targetLinkId: runtimeId, state: 'failed' }),
      content: { ...fixture.content, ownServer: { approvedInputBasis: {
        v: 1, environmentId: detail.environment.id, environmentRevision: 1, targetLinkId: runtimeId, targetLinkRevision: 1,
        sourceIntent: fixture.content.sourceIntent, manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project',
        toolVersion: '2.40.1', services: ['db', 'web'], profiles: [], bindings: [],
        members: [{ machineId: 'machine-a', installationId: 'installation-a' }], images: [] } },
        failure: { code: 'native_failed', phase: 'activate', nativeActivation: { service: 'db', exitStatus: 1 } } } });
    const { controller } = controllerFor({ detail, receipt: failed, history: [failed] });
    const { t } = await import('@/text');
    try {
      for (const phone of [false, true]) {
        const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
          demand={shown} accountId="account-owner" serverId={scope.serverId} phone={phone} deploy={null} review={noReview}
          onOpenReceipt={() => {}} />);
        try {
          await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.services')).not.toBeNull());
          const text = screen.getTextContent();
          expect(text.split(t('projects.deployments.overviewStatus.serviceDidntStart'))).toHaveLength(2);
          expect(text).toContain(t('machineServices.state.stopped'));
        } finally { await screen.unmount(); }
      }
    } finally { controller.retire(); }
  });

  // Its next try keeps the facts and What runs in place while it runs (DESIGN-ACCEPT-OWNED-1202 §1 b, d: no drop and return).
  it('keeps what a never-served Environment runs under the card while its next deploy runs', async () => {
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ targetLinks: base.targetLinks.map(link => ({
      ...link, targetLink: { ...link.targetLink, activeDeploymentId: undefined } })) });
    const runtimeId = detail.environment.runtimeTargetLinkId!;
    const failed = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'first-failed', targetLinkId: runtimeId, state: 'failed', requestedAtMs: 1 }) });
    const retry = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'retry-running', targetLinkId: runtimeId, state: 'running', requestedAtMs: 2,
        settledAtMs: undefined }) });
    const { controller } = controllerFor({ detail, receipt: retry, history: [retry, failed] });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
        onOpenReceipt={() => {}} />);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.facts')).not.toBeNull());
      expect(screen.findByTestId('project-deployments.environment.services')).not.toBeNull();
      const { t } = await import('@/text');
      // Running, nothing has failed to start yet.
      expect(screen.getTextContent()).not.toContain(t('projects.deployments.overviewStatus.serviceDidntStart'));
    } finally { controller.retire(); }
  });

  it('offers Cancel on the running deploy card while its receipt can still stop, beside Open receipt (R10 D11)', async () => {
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ targetLinks: base.targetLinks.map(link => ({
      ...link, targetLink: { ...link.targetLink, activeDeploymentId: undefined } })) });
    const runtimeId = detail.environment.runtimeTargetLinkId!;
    const running = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'redeploy-running', targetLinkId: runtimeId, state: 'running', requestedAtMs: 2,
        settledAtMs: undefined }) });
    const stoppable = { ...running, cancellable: true };
    const { controller } = controllerFor({ detail, receipt: stoppable, history: [stoppable] });
    const cancel = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id, revision: 2,
      deploymentId: running.deployment.id, deploymentRevision: 2, state: 'cancelled' as const }));
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
        cancel={cancel as never} onOpenReceipt={() => {}} />);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.run.cancel'),
        screen.getTextContent()).not.toBeNull());
      expect(screen.findByTestId('project-deployments.environment.run.receipt')).not.toBeNull();
      await screen.pressByTestIdAsync('project-deployments.environment.run.cancel');
      await waitForHomeGovernance(() => expect(cancel).toHaveBeenCalledWith(expect.objectContaining({
        environmentId: running.deployment.environmentId, deploymentId: running.deployment.id })));
    } finally { controller.retire(); }
  });

  it('holds Deploy while a deploy still runs, whoever started it (R8 N9)', async () => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', activeAt: Date.now() })]);
    const detail = environmentDetailForHome();
    const running = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'another-client-running', targetLinkId: detail.environment.runtimeTargetLinkId!,
        state: 'running', requestedAtMs: 2, settledAtMs: undefined }) });
    const { controller } = controllerFor({ detail, receipt: running, history: [running] });
    const deploy = vi.fn();
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={noReview}
        onOpenReceipt={() => {}} />);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.run.receipt'),
        screen.getTextContent()).not.toBeNull());
      expect(screen.findByTestId('project-deployments.environment.deploy')?.props.disabled).toBe(true);
    } finally { controller.retire(); }
  });

  it('says nothing is deployed when the runtime link has no active receipt, and who can deploy for a reader', async () => {
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({
      environment: environmentHeaderForHome({
        capabilities: {
          ...base.environment.capabilities,
          role: 'reader',
          deploy: false,
        },
      }),
      targetLinks: base.targetLinks.map((link) => ({
        ...link,
        targetLink: { ...link.targetLink, activeDeploymentId: undefined },
      })),
    });
    const { controller } = controllerFor({ detail });
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail
        controller={controller}
        environmentId={detail.environment.id}
        demand={shown}
        accountId="account-owner"
        serverId={scope.serverId}
        phone={false}
        deploy={null}
        review={noReview}
        onOpenReceipt={() => {}}
      />,
    );
    expect(
      screen.findByTestId('project-deployments.environment.serving.none'),
    ).not.toBeNull();
    expect(
      screen.findByTestId('project-deployments.environment.serving.receipt'),
    ).toBeNull();
    expect(screen.getTextContent()).toContain(
      'Only managers of this environment can deploy here.',
    );
    controller.retire();
  });

  it('never says nothing is deployed while the only deploy could not be confirmed', async () => {
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ targetLinks: base.targetLinks.map((link) => ({
      ...link, targetLink: { ...link.targetLink, activeDeploymentId: undefined } })) });
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ state: 'outcome_unknown', settledAtMs: undefined }) });
    const { controller } = controllerFor({ detail, receipt });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(screen, 'project-deployments.environment.attention.latestUnknown');
      expect(screen.findByTestId('project-deployments.environment.serving.none')).toBeNull();
    } finally { controller.retire(); }
  });

  it('keeps an unknown outcome nonterminal: one notice and no retry on the receipt', async () => {
    const settled = createDeploymentReceiptDetailV1();
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({
        state: 'outcome_unknown',
        settledAtMs: undefined,
      }),
      content: {
        ...settled.content,
        machineResults: settled.content.machineResults.map((result) => ({
          ...result,
          activation: 'outcome_unknown',
          health: 'unknown',
        })),
      },
    });
    const { controller, detail } = controllerFor({ receipt });
    const screen = await renderScreen(
      <DeploymentReceiptDetail cancel={null} deploy={null} phone={false} linkPath={null} serverId={scope.serverId} readLogs={null}
        controller={controller}
        environmentId={detail.environment.id}
        deploymentId={receipt.deployment.id}
        environmentName="Staging"
        demand={shown}
        accountId="account-owner"
        onBack={() => {}}
        rollback={null}
        review={noReview}
        onOpenReceipt={() => {}}
      />,
    );
    expect(
      screen.findByTestId(
        'project-deployments.receipt.notice.outcome_unknown',
      ),
    ).not.toBeNull();
    expect(
      screen.findByTestId('project-deployments.receipt.notice.succeeded'),
    ).toBeNull();
    expect(screen.getTextContent()).not.toContain('Deploy again');
    // Its next action: look at what runs on the one Machine it deployed to.
    routerMock.spies.push.mockClear();
    await screen.pressByTestIdAsync('project-deployments.receipt.notice.outcome_unknown.action');
    expect(routerMock.spies.push).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(routerMock.spies.push.mock.calls[0]![0])).toContain(`/machines/${receipt.content.machines[0]}`);
    controller.retire();
  });
  it('explains a failed deploy from its recorded facts: cause, what it left, the masked log tail and a rollback to the incumbent', async () => {
    const base = createDeploymentReceiptDetailV1();
    const environment = environmentDetailForHome();
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ state: 'failed' }),
      content: {
        ...base.content,
        failure: { code: 'native_activate_failed', phase: 'activate' },
        commitSubject: 'Repair worker startup',
        machineResults: base.content.machineResults.map((result) => ({
          ...result, activation: 'failed' as const, health: 'unhealthy' as const, restoration: 'failed' as const,
        })),
        ownServer: {
          approvedInputBasis: {
            v: 1, environmentId: environment.environment.id, environmentRevision: 1,
            targetLinkId: base.deployment.targetLinkId, targetLinkRevision: 1, sourceIntent: base.content.sourceIntent,
            manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
            services: ['app'], profiles: [], members: [{ machineId: 'machine-a', installationId: 'installation-a' }],
            bindings: [], images: [], ownServer: { rollout: 'recreate', autoRestorePreviousRelease: true },
          },
          rollbackTarget: { deploymentId: 'last-good', revision: { kind: 'repository', sha: 'b'.repeat(40) } },
          stageLogs: [{ machineId: 'machine-a', installationId: 'installation-a', relativePath: '.happier/deploy.log',
            excerpt: { text: 'Error: connect ECONNREFUSED [REDACTED]', truncated: true } }],
        },
      } as never,
    });
    if (base.content.sourceIntent.kind !== 'repository') throw new Error('Expected repository fixture');
    const incumbent = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'last-good',
      requestedAtMs: 900, startedAtMs: 901, settledAtMs: 902 }),
      content: { ...base.content, sourceIntent: { ...base.content.sourceIntent, sha: 'b'.repeat(40) } } });
    const { controller, detail } = controllerFor({ receipt, detail: environment, history: [receipt, incumbent] });
    const rollback = vi.fn(async () => ({ ok: false as const, error: 'deployment_conflict' }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail cancel={null} deploy={null} phone={false} linkPath={null} serverId={scope.serverId} readLogs={null} controller={controller}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} environmentName="Staging"
        demand={shown} accountId="account-owner" onBack={() => {}} rollback={rollback as never}
        review={noReview} onOpenReceipt={() => {}} />);
      await act(async () => { await waitForTestEvent(screen.subscribe,
        () => screen.findByTestId('project-deployments.receipt.outcome.failed.action'), node => node !== null); });
      const text = screen.getTextContent();
      expect(screen.findByTestId('project-deployments.receipt.outcome.failed')).not.toBeNull();
      expect(text).toContain('Repair worker startup');
      expect(text).toContain('ECONNREFUSED');
      // The incumbent is named by its own identity; there is no #N ordinal to invent.
      expect(text).toContain('b'.repeat(7));
      expect(screen.findByTestId('project-deployments.receipt.rollback')).toBeNull();
      await screen.pressByTestIdAsync('project-deployments.receipt.outcome.failed.action');
      expect(rollback).toHaveBeenCalledWith({ environmentId: detail.environment.id, deploymentId: 'last-good' },
        expect.objectContaining({ actionRequestId: expect.any(String) }));
    } finally { controller.retire(); }
  });

  it('does not invent a cause, log tail or rollback target for a failed receipt that recorded none', async () => {
    const base = createDeploymentReceiptDetailV1();
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ state: 'failed' }),
      content: base.content,
    });
    const { controller, detail } = controllerFor({ receipt });
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail cancel={null} deploy={null} phone={false} linkPath={null} serverId={scope.serverId} readLogs={null} controller={controller}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} environmentName="Staging"
        demand={shown} accountId="account-owner" onBack={() => {}} rollback={async () => ({ ok: false, error: 'deployment_conflict' })}
        review={noReview} onOpenReceipt={() => {}} />);
      await act(async () => { await waitForTestEvent(screen.subscribe,
        () => screen.findByTestId('project-deployments.receipt.outcome.failed'), node => node !== null); });
      expect(screen.findByTestId('project-deployments.receipt.rollback')).toBeNull();
      await waitForContent(screen, 'investigation.agentActions.unavailable');
      expect(screen.getTextContent()).toContain('Retry');
      expect(screen.findByTestId('project-deployments.receipt.log')).toBeNull();
    } finally { controller.retire(); }
  });

  it('offers rollback of the retained serving predecessor rather than treating it as the current runtime', async () => {
    const base = environmentDetailForHome();
    const current = base.targetLinks[0]!;
    const old = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'old-deployment' }) });
    const { controller, detail } = controllerFor({ receipt: old, detail: {
      ...base, targetLinks: [{ ...current, targetLink: { ...current.targetLink,
        id: 'retained-predecessor', activeDeploymentId: old.deployment.id } }, current],
    } });
    const screen = await renderScreen(
      <DeploymentReceiptDetail cancel={null} deploy={null} phone={false} linkPath={null} serverId={scope.serverId} readLogs={null} controller={controller} environmentId={detail.environment.id}
        deploymentId={old.deployment.id} environmentName="Staging" demand={shown} accountId="account-owner"
        onBack={() => {}} rollback={async () => ({ ok: false, error: 'deployment_unavailable' })}
        review={noReview} onOpenReceipt={() => {}} />,
    );
    expect(screen.findByTestId('project-deployments.receipt.rollback')).not.toBeNull();
    controller.retire();
  });
  it('deploys the runtime link by ids and hands a held review to the page\'s approval continuation', async () => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', activeAt: Date.now() })]);
    const { controller, detail } = controllerFor({});
    const { HappyError } = await import('@/utils/errors/errors');
    const deploy = vi.fn(async () => {
      throw new HappyError('approval_request_created', false, {
        code: 'approval_request_created',
        details: { kind: 'approval_request_created', artifactId: 'approval-a', actionId: 'deployments.deploy' },
      });
    });
    const requested: string[] = [];
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail
        controller={controller}
        environmentId={detail.environment.id}
        demand={shown}
        accountId="account-owner"
        serverId={scope.serverId}
        phone={false}
        deploy={deploy}
        review={{ pendingId: 'approval-a', request: (id) => requested.push(id), open: () => {} }}
        onOpenReceipt={() => {}}
      />,
    );
    await screen.pressByTestIdAsync('project-deployments.environment.deploy');
    expect(deploy).toHaveBeenCalledWith({ environmentId: detail.environment.id, targetLinkId: 'target-link' });
    expect(requested).toEqual(['approval-a']);
    // While that review is open, the page says so and offers it again instead of a second Deploy.
    expect(screen.findByTestId('project-deployments.outcome.approval')).not.toBeNull();
    controller.retire();
  });

  it.each(['saved', 'refused'] as const)('Deploy first saves the Variables edits beside it, and starts only once they are %s', async (answer) => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', activeAt: Date.now() })]);
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({
      environment: environmentHeaderForHome({ capabilities: { ...base.environment.capabilities, manageBindings: true } }),
      content: { ...base.content,
        definition: { kind: 'stored', document: 'services:\n  web:\n    image: nginx\n', contentRevision: 1,
          composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: [] },
        bindings: [{ purpose: 'variable', name: 'LOG_LEVEL', phase: 'runtime', source: { kind: 'value', value: 'info' } }] },
    });
    const { controller } = controllerFor({ detail });
    const lifetime = { scope: { serverId: scope.serverId, accountId: scope.accountId }, isCurrent: () => true,
      onRetire: () => ({ dispose: () => {} }) };
    const calls: string[] = [];
    const setBindings = async (input: { environmentId: string; expectedRevision: number }) => {
      calls.push('save');
      return answer === 'saved' ? { ok: true as const, environmentId: input.environmentId, revision: input.expectedRevision + 1 }
        : { ok: false as const, error: 'deployment_access_denied' };
    };
    const deploy = async () => { calls.push('deploy'); return { ok: true as const, deploymentId: 'deployment-new' }; };
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy as never} review={noReview} onOpenReceipt={() => {}}
        lifetime={lifetime as never} setBindings={setBindings as never} />,
    );
    await selectEnvironmentTab(screen, 'variables');
    const readRow = () => screen.findAll(node => node.props.testID === 'project-deployments.environment.variable.LOG_LEVEL'
      && Array.isArray(node.props.secondaryActions))[0];
    await vi.waitFor(() => expect(readRow()).toBeDefined());
    await act(async () => readRow()!.props.onSecondaryAction('both'));
    await screen.pressByTestIdAsync('project-deployments.environment.deploy');
    await vi.waitFor(() => expect(calls).toEqual(answer === 'saved' ? ['save', 'deploy'] : ['save']));
    if (answer === 'refused') await vi.waitFor(() => expect(screen.findAllByType(DeployOutcomeBanner)
      .map(node => node.props.controller?.outcome)).toContainEqual(expect.objectContaining({ kind: 'refused', code: 'deployment_access_denied' })));
    controller.retire();
  });

  it('opens Overview, which shows the steps, when Deploy is pressed on another tab', async () => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', activeAt: Date.now() })]);
    const { controller, detail } = controllerFor({});
    // The deploy does not answer: the steps have to show while it runs.
    const deploy = vi.fn(() => new Promise<never>(() => {}));
    const onNavigate = vi.fn();
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={noReview}
        destination={{ tab: 'history', section: null }} onNavigate={onNavigate} onOpenReceipt={() => {}} />,
    );
    await screen.pressByTestIdAsync('project-deployments.environment.deploy');
    expect(deploy).toHaveBeenCalledOnce();
    await act(async () => { await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ tab: 'overview' }))); });
    controller.retire();
  });

  it('offers a running target Detach first, and Stop and remove as one teardown of the link it shows', async () => {
    const { controller, detail } = controllerFor({});
    const { ModalProvider } = await import('@/modal');
    const lifetime = { scope: { serverId: scope.serverId, accountId: scope.accountId }, isCurrent: () => true,
      onRetire: () => ({ dispose: () => {} }) };
    const unlink = vi.fn(async (input: Readonly<{ targetLinkId: string }>) =>
      ({ ok: true as const, environmentId: detail.environment.id, revision: 2, targetLinkId: input.targetLinkId, detached: true }));
    const teardown = vi.fn(async (input: Readonly<{ mode?: string }>) => input.mode === 'preview'
      ? { ok: true as const, kind: 'preview' as const, volumes: [] }
      : { ok: true as const, environmentId: detail.environment.id, revision: 3,
        deploymentId: 'teardown-1', deploymentRevision: 1, state: 'running' as const });
    const disposition = { deleteEnvironment: vi.fn(), unlink, teardown };
    const render = () => renderScreen(
      <ModalProvider>
        <DeploymentEnvironmentDetail
          controller={controller}
          environmentId={detail.environment.id}
          demand={shown}
          accountId="account-owner"
          serverId={scope.serverId}
          phone={false}
          deploy={null}
          review={noReview}
          lifetime={lifetime as never}
          disposition={disposition as never}
          onOpenReceipt={() => {}}
        />
      </ModalProvider>,
    );
    const screen = await render();
    await selectEnvironmentTab(screen, 'settings');
    await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.unlink');
    // Opening runs nothing; the choice that stops nothing leads, and Stop and remove can be chosen.
    expect(screen.findByTestId('project-deployments.disposition')).not.toBeNull();
    expect(unlink).not.toHaveBeenCalled();
    expect(screen.findByTestId('project-deployments.disposition.choice:remove')?.props.accessibilityState)
      .toMatchObject({ disabled: false, selected: false });
    expect(screen.findByTestId('project-deployments.disposition.choice:detach')?.props.accessibilityState)
      .toMatchObject({ disabled: false, selected: true });
    await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
    // The review is the confirmation of this exact Action: the front door must not ask a second time.
    expect(unlink).toHaveBeenCalledWith(expect.objectContaining({
      environmentId: detail.environment.id, targetLinkId: 'target-link', detachKeepRunning: true,
    }), expect.objectContaining({ confirmed: true }));
    await waitForHomeGovernance(async () => {
      await act(async () => {});
      expect(screen.findByTestId('project-deployments.disposition'), screen.getTextContent()).toBeNull();
    });
    // Stop and remove: one teardown request for the link the sheet showed; the UI builds no candidate.
    await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.unlink');
    await screen.pressByTestIdAsync('project-deployments.disposition.choice:remove');
    await waitForHomeGovernance(() => {
      expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false);
    });
    await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
    expect(teardown).toHaveBeenCalledWith(expect.objectContaining({ environmentId: detail.environment.id,
      targetLinkId: 'target-link', reason: 'manual' }), expect.anything());
    // Still running: nothing is removed yet and the sheet hands over to the receipt.
    expect(unlink).toHaveBeenCalledTimes(1);
    controller.retire();
  });

  it.each([
    { variant: 'started-failed', startedAtMs: 1001, expectsTeardown: true },
    { variant: 'unstarted-failed', startedAtMs: undefined, expectsTeardown: false },
  ] as const)('matches server disposition custody on failed first deploy ($variant) for Unlink and Delete (DR4 D27)', async ({ startedAtMs, expectsTeardown }) => {
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(item => ({ ...item,
      targetLink: { ...item.targetLink, state: 'configured' as const, activeDeploymentId: undefined } })) };
    const failedFirst = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({
        id: 'failed-first', targetLinkId: detail.targetLinks[0]!.targetLink.id, operation: 'deploy', state: 'failed',
        requestedAtMs: 1000, startedAtMs, settledAtMs: 1002,
      }),
    });
    const { controller } = controllerFor({ detail, history: [failedFirst] });
    const { ModalProvider } = await import('@/modal');
    const lifetime = { scope: { serverId: scope.serverId, accountId: scope.accountId }, isCurrent: () => true,
      onRetire: () => ({ dispose() {} }) };
    const deleteEnvironment = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id, revision: 2, detached: false }));
    const unlink = vi.fn(async (input: Readonly<{ targetLinkId: string }>) =>
      ({ ok: true as const, environmentId: detail.environment.id, revision: 2, targetLinkId: input.targetLinkId, detached: false }));
    const teardown = vi.fn(async (input: Readonly<{ mode?: string }>) => input.mode === 'preview'
      ? { ok: true as const, kind: 'preview' as const, volumes: [] }
      : { ok: true as const, environmentId: detail.environment.id, revision: 3,
        deploymentId: 'teardown-1', deploymentRevision: 1, state: 'running' as const });
    const disposition = { deleteEnvironment, unlink, teardown };
    const screen = await renderScreen(
      <ModalProvider>
        <DeploymentEnvironmentDetail
          controller={controller}
          environmentId={detail.environment.id}
          demand={shown}
          accountId="account-owner"
          serverId={scope.serverId}
          phone={false}
          deploy={null}
          review={noReview}
          lifetime={lifetime as never}
          disposition={disposition as never}
          onOpenReceipt={() => {}}
        />
      </ModalProvider>,
    );
    try {
      await selectEnvironmentTab(screen, 'settings');
      await waitForContent(screen, 'project-deployments.environment.settings.servers-build.unlink');
      await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.unlink');
      await waitForContent(screen, 'project-deployments.disposition.confirm');
      if (expectsTeardown) {
        expect(screen.getTextContent()).toContain('Stop and remove');
      } else {
        expect(screen.getTextContent()).not.toContain('Stop and remove');
      }
      await waitForHomeGovernance(() => {
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false);
      });
      await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
      if (expectsTeardown) {
        await waitForHomeGovernance(() => {
          expect(teardown).toHaveBeenCalledWith(expect.objectContaining({
            environmentId: detail.environment.id, targetLinkId: 'target-link', reason: 'manual',
          }), expect.anything());
        });
        expect(unlink).not.toHaveBeenCalled();
      } else {
        await waitForHomeGovernance(() => {
          expect(unlink).toHaveBeenCalledWith(expect.objectContaining({
            environmentId: detail.environment.id, targetLinkId: 'target-link',
          }), expect.objectContaining({ confirmed: true }));
        });
        expect(teardown).not.toHaveBeenCalled();
      }
      await waitForHomeGovernance(async () => {
        await act(async () => {});
        expect(screen.findByTestId('project-deployments.disposition')).toBeNull();
      });

      // Menu -> Delete Environment must follow the exact same canonical disposition fact.
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.delete');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.delete');
      await waitForContent(screen, 'project-deployments.disposition.confirm');
      if (expectsTeardown) {
        expect(screen.getTextContent()).toContain('Stop and remove');
      } else {
        expect(screen.getTextContent()).not.toContain('Stop and remove');
      }
      await waitForHomeGovernance(() => {
        expect(screen.findByTestId('project-deployments.disposition.confirm')?.props.disabled).toBe(false);
      });
      await screen.pressByTestIdAsync('project-deployments.disposition.confirm');
      if (expectsTeardown) {
        await waitForHomeGovernance(() => {
          expect(teardown).toHaveBeenCalledWith(expect.objectContaining({
            environmentId: detail.environment.id, targetLinkId: 'target-link', reason: 'manual', removeEnvironment: true,
          }), expect.anything());
        });
        expect(deleteEnvironment).not.toHaveBeenCalled();
      } else {
        await waitForHomeGovernance(() => {
          expect(deleteEnvironment).toHaveBeenCalledWith(expect.objectContaining({
            environmentId: detail.environment.id, teardownDeploymentIds: [],
          }), expect.objectContaining({ confirmed: true }));
        });
        expect(teardown).not.toHaveBeenCalled();
      }
    } finally {
      await act(async () => { controller.retire(); });
    }
  });

  it('says Health through its one owner where nothing is deployed, never a claim about deploys (UI-FIDELITY-R2 N4)', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(item => ({ ...item,
      targetLink: { ...item.targetLink, activeDeploymentId: undefined } })) };
    const { controller } = controllerFor({ detail, observeEnvironmentHealth: (_scope, admitted, publish) => {
      publish({ environmentId: admitted.environment.id, status: 'ready', members: [] });
      return () => {};
    } });
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
      onOpenReceipt={() => {}} />);
    try {
      await selectEnvironmentTab(screen, 'settings');
      await waitForContent(screen, 'project-deployments.environment.settings.checks-alerts.health');
      const health = screen.findByTestId('project-deployments.environment.settings.checks-alerts.health');
      expect(health?.findAll(node => node.props.label === 'Not checked').length).toBeGreaterThan(0);
      expect(screen.getTextContent()).not.toContain('after the first deploy');
      expect(screen.findByTestId('project-deployments.environment.settings.checks-alerts.error')).toBeNull();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each([['machine-backed', true], ['hosted', false]] as const)(
    'offers controller-based check setup only with a controller (%s)', async (placement, expected) => {
      const base = environmentDetailForHome();
      const detail = placement === 'machine-backed' ? base : {
        ...base,
        environment: environmentHeaderForHome({ ...base.environment, controllerMachineId: null,
          buildMachineId: undefined, runtimeTargetLinkId: undefined }),
        targetLinks: [],
      };
      const { controller } = controllerFor({ detail });
      const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
      const { createDeploymentActions } = await import('./deploymentActions');
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        destination={{ tab: 'settings', section: null }} review={noReview} onOpenReceipt={() => {}} lifetime={lifetime}
        environmentActions={createDeploymentActions(lifetime, detail.environment.projectSourceId)} />);
      try {
        const checksId = 'project-deployments.environment.settings.checks-alerts';
        await waitForContent(screen, checksId);
        expect(screen.findByTestId(`${checksId}.add`) !== null).toBe(expected);
      } finally {
        await screen.unmount();
        controller.retire();
      }
    },
  );

  it('shares through the Happier network without joining another network and preserves an explicit joined-network choice', async () => {
    scope.serverId = await homes.addHome({ name: 'Private sharing', serverUrl: 'https://private-sharing.test',
      serverIdentityId: 'srv_private-sharing', accountId: scope.accountId, currentAccount: true });
    const base = environmentDetailForHome();
    const stored = environmentDetailForHome({ content: { ...base.content,
      definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`,
        document: 'services:\n  postgres:\n    image: postgres:17\n    expose:\n      - "5432"\n', profiles: [], services: [] },
    } });
    const { controller, detail } = controllerFor({ detail: stored });
    const { storage } = await import('@/sync/domains/state/storage');
    const { createMachineFixture } = await import('@/dev/testkit');
    const { MachineReachabilityObservationV1Schema } = await import('@happier-dev/protocol/machines/reachability/machineReachabilityPostureV1');
    const network = { provider: { pluginId: 'happier.access.tailscale', localId: 'tailscale' },
      networkIdentity: 'shop-net', displayName: 'Shop network', dnsName: null,
      addresses: ['100.80.0.12'], state: 'ready', interfaceName: 'tailscale0', sourceRanges: ['100.64.0.0/10'], magicDnsEnabled: false };
    const reachability = MachineReachabilityObservationV1Schema.parse({ revision: 1,
      management: { daemon: 'ready', providers: [], publicSsh: 'closed' }, privateNetworks: [network], ingress: [] });
    storage.setState({ profileScope: { serverId: scope.serverId, accountId: scope.accountId } });
    storage.getState().applyMachines([createMachineFixture({ id: 'machine-a', installationId: 'installation-a' })], true,
      { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { DeploymentActionInputSchemasV1, DeploymentActionOutputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const updates: Array<ReturnType<typeof DeploymentActionInputSchemasV1['deployments.environments.update']['parse']>> = [];
    await answerExternalActionAccountForHome(homes, scope.serverId, { machineId: 'machine-a', installationId: 'installation-a',
      actionId: 'deployments.environments.update', tokenEpoch: 0, execute: input => {
        updates.push(DeploymentActionInputSchemasV1['deployments.environments.update'].parse(input));
        return DeploymentActionOutputSchemasV1['deployments.environments.update'].parse({ ok: true, environmentId: detail.environment.id, revision: 2 });
      } });
    homes.answer(scope.serverId, `/v1/deployments/environments/${detail.environment.id}`, { body: {
      ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink),
    } });
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const account = await captureLazyActionAccountContext(scope.serverId);
    const { createDeploymentActions } = await import('./deploymentActions');
    const actions = createDeploymentActions(account.accountLifetime, scope.projectSourceId);
    const { ModalProvider } = await import('@/modal');
    const deploy = vi.fn();
    const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      destination={{ tab: 'settings', section: 'servers-build' }}
      phone={false} deploy={deploy} review={noReview} lifetime={account.accountLifetime}
      environmentActions={actions} onOpenReceipt={() => {}} /></ModalProvider>);
    const id = 'project-deployments.environment.privateSharing';
    try {
      await waitForContent(screen, 'project-deployments.environment.settings.servers-build');
      expect(screen.findByTestId(`${id}.add`)).not.toBeNull();
      const fill = async (hostPort: string) => {
        // Ports, scheme and export name wait under Advanced (PAGE-ACCEPT-176 R7-D1).
        if (!screen.findByTestId(`${id}.hostPort`)) await screen.pressByTestIdAsync(`${id}.advanced.header`);
        await act(async () => {
          screen.findByTestId(`${id}.hostPort`)!.props.onChangeText(hostPort);
          screen.findByTestId(`${id}.containerPort`)!.props.onChangeText('5432');
        });
      };
      const saved = async (count: number) => { await screen.pressByTestIdAsync(`${id}.save`);
        await waitForHomeGovernance(() => expect(updates, JSON.stringify({ text: screen.getTextContent(),
          refusals: screen.root.findAll(node => node.props.testID === `${id}.refused`)
            .map(node => node.props.diagnosticCode).filter(Boolean) })).toHaveLength(count)); };
      const document = (index: number) => { const definition = updates[index]!.patch?.definition;
        return definition && 'document' in definition ? definition.document : ''; };
      // The deployed forwarding owner supports Happier-network exports without a joined network.
      await screen.pressByTestIdAsync(`${id}.add`);
      // The default view asks what is shared and who may use it, and says what sharing does; no networking fields
      // (PAGE-ACCEPT-176 R7-D1).
      await waitForHomeGovernance(() => expect(screen.findByTestId(`${id}.outcome`)).not.toBeNull());
      expect(screen.findByTestId(`${id}.hostPort`)).toBeNull();
      expect(screen.findByTestId(`${id}.scheme`)).toBeNull();
      expect(screen.getTextContent()).not.toMatch(/Happier’s firewall is on/i);
      await waitForHomeGovernance(() => {
        expect(screen.findByTestId(`${id}.needs`), screen.getTextContent()).toBeNull();
      });
      await screen.pressByTestIdAsync(`${id}.review`);
      expect(screen.findByTestId(`${id}.save`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.reviewAddress`)).toBeNull();
      expect(updates).toHaveLength(0);
      await screen.pressByTestIdAsync(`${id}.edit`);
      await screen.pressByTestIdAsync(`${id}.advanced.header`);
      // The port the stored Compose service declares fills Container port (PAGE-ACCEPT-176 D29).
      await waitForHomeGovernance(() => expect(screen.findByTestId(`${id}.containerPort`)?.props.value).toBe('5432'));
      expect(screen.findByTestId(`${id}.scheme`)).toBeNull();
      const schemeFact = screen.findHostByTestId(`${id}.schemeFact`);
      expect(schemeFact?.findAll(node => typeof node.type === 'string' && node.props.children === 'postgres').length)
        .toBeGreaterThan(0);
      expect(screen.findByTestId(`${id}.hostPort`)?.props.value).toBe('');
      expect(screen.findByTestId(`${id}.networkMissing`)).toBeNull();
      expect(screen.findByTestId(`${id}.reach:happierNetwork`)?.props.accessibilityState)
        .toMatchObject({ disabled: false, selected: true });
      expect(screen.findByTestId(`${id}.address`)).toBeNull();
      expect(screen.findByTestId(`${id}.needs`)).toBeNull();
      await screen.pressByTestIdAsync(`${id}.review`);
      expect(updates).toHaveLength(0);
      expect(screen.findByTestId(`${id}.reviewAddress`)).toBeNull();
      await saved(1);
      expect(updates[0]!.patch?.ownServer?.serviceExports).toEqual([{ key: 'postgres', service: 'postgres',
        containerPort: 5432, scheme: 'postgres', exposure: 'loopback', transport: { kind: 'iroh' } }]);
      const { parse } = await import('yaml');
      expect(parse(document(0))).toMatchObject({ services: { postgres: {
        ports: [{ target: 5432, host_ip: '127.0.0.1', protocol: 'tcp' }],
      } } });
      expect(document(0)).not.toContain('published:');
      await screen.pressByTestIdAsync(`${id}.add`);
      // A joined network arrives without replacing the default; it remains an explicit choice.
      await act(async () => { storage.getState().applyMachines([createMachineFixture({ id: 'machine-a', installationId: 'installation-a',
        daemonState: { status: 'running', reachability } })], true,
        { sourceServerId: scope.serverId, sourceAccountId: scope.accountId }); });
      expect(screen.findByTestId(`${id}.networkMissing`)).toBeNull();
      expect(screen.findByTestId(`${id}.address`)).toBeNull();
      await screen.pressByTestIdAsync(`${id}.reach:network:shop-net`);
      expect(screen.findByTestId(`${id}.address`)).not.toBeNull();
      expect(screen.getTextContent()).toMatch(/While Happier’s firewall is on, only this network/i);
      expect(screen.findByTestId(`${id}.hostPort`)).toBeNull();
      await fill('15432');
      await screen.pressByTestIdAsync(`${id}.review`);
      expect(updates).toHaveLength(1);
      expect(screen.getTextContent()).toContain('100.80.0.12');
      expect(screen.getTextContent()).toContain('15432');
      await saved(2);
      expect(updates[1]!.patch?.ownServer?.serviceExports).toEqual([{ key: 'postgres', service: 'postgres',
        containerPort: 5432, scheme: 'postgres', exposure: 'privateNetwork', privateNetwork: 'shop-net' }]);
      expect(updates[1]!.patch?.definition).toMatchObject({ from: 'compose' });
      expect(document(1)).toContain('100.80.0.12');
      expect(document(1)).toMatch(/published: ['"]?15432/u);
      expect(deploy).not.toHaveBeenCalled();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); }
  });

  it('links a Machine from where Deploy says it needs one, in a sheet that makes the link', async () => {
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: [] };
    const { controller } = controllerFor({ detail });
    const { ModalProvider } = await import('@/modal');
    const { storage } = await import('@/sync/domains/state/storage');
    const { createMachineFixture } = await import('@/dev/testkit');
    storage.setState({ profileScope: { serverId: scope.serverId, accountId: scope.accountId } });
    storage.getState().applyMachines([createMachineFixture({ id: 'machine-b', installationId: 'installation-b' })], true,
      { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
    const lifetime = { scope: { serverId: scope.serverId, accountId: scope.accountId }, isCurrent: () => true,
      onRetire: () => ({ dispose: () => {} }) };
    const link = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id, revision: 2,
      targetLinkId: 'new-link', targetLinkRevision: 1 }));
    const disposition = { deleteEnvironment: vi.fn(), unlink: vi.fn(), teardown: vi.fn(), link };
    const screen = await renderScreen(
      <ModalProvider>
        <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
          accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview}
          lifetime={lifetime as never} disposition={disposition as never} onOpenReceipt={() => {}} />
      </ModalProvider>,
    );
    try {
      await screen.pressByTestIdAsync('project-deployments.environment.unavailable.noTarget.action');
      await waitForContent(screen, 'project-deployments.link');
      expect(link).not.toHaveBeenCalled();
      await screen.pressByTestIdAsync('project-deployments.link.confirm');
      expect(link).toHaveBeenCalledWith(expect.objectContaining({
        environmentId: detail.environment.id, targetId: 'own-server', role: 'runtime',
        machines: [{ machineId: 'machine-b', installationId: 'installation-b' }],
      }), expect.objectContaining({ confirmed: true }));
      expect(screen.findByTestId('project-deployments.link')).toBeNull();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each([['upload', false], [undefined, false], ['upload', true]] as const)(
    'reopens a protected platform method before Send (recorded=%s, Pages=%s)', async (recorded, pages) => {
    const { ArtifactReadBatchHttpInputV1Schema } = await import('@happier-dev/protocol/artifacts/artifactAccessV1');
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { installPortableAccountPluginReleaseForTest } = await import('@/dev/testkit/harness/portableAccountPlugin');
    const { createDeploymentTargetsTestPlugin, DEPLOYMENT_TARGETS_TEST_EXECUTION } = await import('./deploymentPlatformTargetPlugin.testFixture');
    const { createDeploymentReadTransport } = await import('./deploymentReadTransport');
    const authored = createDeploymentTargetsTestPlugin('com.example.retained-method', undefined, { upload: true });
    const serverUrl = 'https://retained-method.test';
    const serverIdentityId = 'srv_retained_method';
    await homes.addHome({ name: 'Retained method', serverUrl, serverIdentityId, accountId: scope.accountId, currentAccount: true });
    scope.serverId = await restoreDeploymentPlatformFixtureHome(serverUrl, serverIdentityId);
    const context = await captureLazyActionAccountContext(scope.serverId);
    const installed = await installPortableAccountPluginReleaseForTest({ manifest: authored.manifest,
      activate: api => authored.activateAccount(api, DEPLOYMENT_TARGETS_TEST_EXECUTION.account),
      accountLifetime: context.accountLifetime, publishProjection: true });
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: undefined,
        source: { kind: 'plugin' as const, contribution: { pluginId: authored.manifest.id, localId: 'beta' } },
        targetKind: 'beta', machines: [], members: [] },
      content: { credentialPrincipal: { kind: 'account' as const, accountId: scope.accountId,
        purpose: { consumer: { pluginId: authored.manifest.id, localId: 'inspect-beta' }, purpose: 'beta.manage' },
        target: { kind: 'account' as const, account: { service: { pluginId: 'com.example.cloud', localId: 'cloud-account' }, accountId: 'selected' } } },
        providerIdentity: { providerAccountId: 'cloud', providerResourceId: 'site', providerEnvironment: 'production' },
        providerEnvironment: { kind: 'native' as const, selection: { kind: 'production' } }, ...(recorded ? { sourceMethod: recorded } : {}),
        ...(pages ? { preparedNative: { projectName: 'site', pages: { projectMode: 'directUpload' as const, productionBranch: 'main' } } } : {}) },
    })) };
    let releaseSource = () => {};
    const sourceResponse = new Promise<void>(resolve => { releaseSource = resolve; });
    await answerExistingDeploymentCheckout(detail, sourceResponse);
    await context.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
      header: { kind: 'deployment-environment.v1', title: detail.content.name }, body: JSON.stringify(detail.content) });
    for (const row of detail.targetLinks) await context.createArtifactDocument({ artifactId: row.targetLink.contentArtifactId,
      header: { kind: 'deployment-target-link.v1', title: 'Upload site' }, body: JSON.stringify(row.content) });
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { body: { ok: true,
      environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink) } });
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}/deployments`,
      { body: { ok: true, items: [], nextCursor: null } });
    const beforeRead = homes.requests.length;
    const controller = createDeploymentReadControllerV1({ scope, transport: createDeploymentReadTransport(context.accountLifetime) });
    const deploy = vi.fn(async () => { throw Object.assign(new Error('content unavailable'), { code: 'deployment_content_unavailable' }); });
    const grantUrl = 'https://dash.cloudflare.com/?to=/cloud/workers-and-pages/create/pages';
    const repository = { kind: 'github' as const, deployment: 'https://github.com', repository: 'owner/app' };
    const checkPlatformTarget = vi.fn(async () => ({ kind: 'needsGitAccess' as const, grantUrl, provider: {
      ...detail.targetLinks[0]!.content, sourceMethod: 'gitIntegration' as const,
      repositoryAccess: { status: 'needsGitAccess' as const, repository, grantUrl },
    } }));
    // Serving now leads under the attention slot (dEnvOv KEEP, owner-approved 11-13); how a platform Environment deploys,
    // rarely changed, follows it (R10 D10).
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
      demand={shown} lifetime={context.accountLifetime} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={deploy}
      platformLink={pages ? { checkPlatformTarget, inspectPlatformTarget: vi.fn(), link: vi.fn() } : null} review={noReview} onOpenReceipt={() => {}} />);
    try {
      await waitForContent(screen, 'project-deployments.environment.sourceMethod');
      const order = screen.root.findAll(node => node.props.testID === 'project-deployments.environment.serving'
        || node.props.testID === 'project-deployments.environment.sourceMethod').map(node => node.props.testID);
      expect(order.indexOf('project-deployments.environment.serving')).toBeLessThan(order.indexOf('project-deployments.environment.sourceMethod'));
      expect(order.indexOf('project-deployments.environment.serving')).toBeGreaterThanOrEqual(0);
      await act(async () => { screen.pressByTestId('project-deployments.environment.deploy'); });
      if (recorded === 'upload') {
        await vi.waitFor(() => expect(homes.requests.slice(beforeRead).some(request =>
          request.path.split('?')[0] === `/v1/projects/sources/${detail.environment.projectSourceId}`)).toBe(true));
        expect(screen.findByTestId('project-deployments.outcome.refused.other')).toBeNull();
        expect(deploy).not.toHaveBeenCalled();
        await act(async () => releaseSource());
      }
      await waitForHomeGovernance(() => expect(deploy, JSON.stringify({ text: screen.getTextContent(),
        requests: homes.requests.slice(beforeRead).map(request => `${request.method} ${request.path}`) })).toHaveBeenLastCalledWith({ environmentId: detail.environment.id,
        targetLinkId: detail.environment.runtimeTargetLinkId, sourceMethod: recorded ?? 'gitIntegration' }));
      expect(homes.requests.slice(beforeRead).filter(request =>
        request.path.split('?')[0] === `/v1/projects/sources/${detail.environment.projectSourceId}`)).toHaveLength(1);
      const protectedReads = homes.requests.slice(beforeRead)
        .filter(request => request.path === '/v1/artifacts/read')
        .map(request => ArtifactReadBatchHttpInputV1Schema.parse(request.input))
        .filter(request => !('projection' in request) && request.artifactIds.includes(detail.environment.contentArtifactId));
      expect(protectedReads)
        .toEqual([{ artifactIds: [detail.environment.contentArtifactId, detail.targetLinks[0]!.targetLink.contentArtifactId] }]);
      expect(checkPlatformTarget).not.toHaveBeenCalled();
      if (recorded) {
        const { SegmentedChoiceItem } = await import('@/components/ui/lists/SegmentedChoiceItem');
        const method = () => screen.root.findAllByType(SegmentedChoiceItem)
          .find(node => node.props.testID === 'project-deployments.environment.sourceMethod')!;
        await act(async () => method().props.onChange('gitIntegration'));
        if (pages) {
          await waitForContent(screen, 'project-deployments.platform.needsGitAccess');
          expect(checkPlatformTarget).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            projectSourceId: detail.environment.projectSourceId, environmentId: detail.environment.id,
            target: { pluginId: authored.manifest.id, localId: 'beta' },
            fields: expect.objectContaining({ sourceMethod: 'gitIntegration', preparedNative: detail.targetLinks[0]!.content.preparedNative }),
          }));
          expect(method().props.value).toBe('upload');
          return;
        }
        await vi.waitFor(() => expect(method().props.value).toBe('gitIntegration'));
        await screen.pressByTestIdAsync('project-deployments.environment.deploy');
        await vi.waitFor(() => expect(deploy).toHaveBeenLastCalledWith({ environmentId: detail.environment.id,
          targetLinkId: detail.environment.runtimeTargetLinkId, sourceMethod: 'gitIntegration' }));
      }
    } finally { releaseSource(); await screen.unmount(); controller.retire(); await installed.dispose(); context.dispose(); }
  });

  it('deploys a linked platform target through the same Action input, and shows the target\'s typed refusal', async () => {
    const base = environmentDetailForHome();
    const plugin = environmentDetailForHome({
      targetLinks: base.targetLinks.map((link) => ({ ...link, targetLink: { ...link.targetLink,
        source: { kind: 'plugin' as const, contribution: { pluginId: 'vercel', localId: 'project' } },
        targetKind: 'vercel', machines: [], members: [], machineId: 'machine-a', installationId: 'installation-a' } })),
    });
    const first = controllerFor({ detail: plugin });
    const deploy = vi.fn(async () => { throw Object.assign(new Error('unsupported'), { code: 'unsupported' }); });
    const pluginScreen = await renderScreen(
      <DeploymentEnvironmentDetail controller={first.controller} environmentId={plugin.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={noReview} onOpenReceipt={() => {}} />,
    );
    expect(pluginScreen.findByTestId('project-deployments.environment.unavailable.noTarget')).toBeNull();
    await pluginScreen.pressByTestIdAsync('project-deployments.environment.deploy');
    expect(deploy).toHaveBeenCalledWith({ environmentId: plugin.environment.id, targetLinkId: plugin.environment.runtimeTargetLinkId });
    expect(pluginScreen.findByTestId('project-deployments.outcome.refused.unsupported')).not.toBeNull();
    first.controller.retire();

    const second = controllerFor({});
    const ownServer = await renderScreen(
      <DeploymentEnvironmentDetail controller={second.controller} environmentId={second.detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={noReview} onOpenReceipt={() => {}} />,
    );
    await ownServer.pressByTestIdAsync('project-deployments.environment.deploy');
    expect(ownServer.findByTestId('project-deployments.outcome.refused.unsupported')).not.toBeNull();
    second.controller.retire();
  });

  it('redeploys an image Environment from its current source so the tag resolves again', async () => {
    const { ModalProvider } = await import('@/modal');
    const base = environmentDetailForHome();
    const sourceIntent = {
      kind: 'stored' as const, document: 'services:\n  app:\n    image: registry.example/app:latest\n',
      contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['app'],
    };
    const detail = environmentDetailForHome({ content: { ...base.content, definition: sourceIntent } });
    const activeId = detail.targetLinks[0]!.targetLink.activeDeploymentId!;
    const receiptBase = createDeploymentReceiptDetailV1();
    const receipt = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: activeId, state: 'succeeded' }),
      content: { ...receiptBase.content, sourceIntent, images: [{ service: 'app', platform: 'linux/amd64',
        registryReference: `registry.example/app@sha256:${'b'.repeat(64)}`,
        manifestDigest: `sha256:${'b'.repeat(64)}`, configDigest: `sha256:${'c'.repeat(64)}` }] } });
    const { controller } = controllerFor({ detail, receipt });
    const deploy = vi.fn(async () => { throw Object.assign(new Error('unsupported'), { code: 'unsupported' }); });
    const screen = await renderScreen(<ModalProvider>
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={deploy} review={noReview} onOpenReceipt={() => {}} />
    </ModalProvider>);
    try {
      await act(async () => { await controller.refreshDemanded(); });
      expect(screen.findByTestId('project-deployments.environment.deploy.more')).not.toBeNull();
      await screen.pressByTestIdAsync('project-deployments.environment.deploy.more');
      await waitForContent(screen, 'project-deployments.environment.deploy.more.redeploy');
      await screen.pressByTestIdAsync('project-deployments.environment.deploy.more.redeploy');
      await waitForHomeGovernance(() => expect(deploy).toHaveBeenCalledExactlyOnceWith({
        environmentId: detail.environment.id, targetLinkId: detail.environment.runtimeTargetLinkId,
      }));
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('shows the Action permissions remedy on a refused Deploy', async () => {
    const { controller, detail } = controllerFor({});
    const deploy = vi.fn(async () => { throw new HappyError('action_not_allowed', false, { code: 'action_not_allowed' }); });
    try {
      const screen = await renderScreen(
        <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
          accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={noReview} onOpenReceipt={() => {}} />,
      );
      await screen.pressByTestIdAsync('project-deployments.environment.deploy');
      await vi.waitFor(() => expect(screen.getTextContent()).toContain('Review the permissions with the owner'));
    } finally { controller.retire(); }
  });

  it('names the Compose file a refused revision lacks once, without the generic Source setup in its Details', async () => {
    const detail = environmentDetailForHome();
    const { controller } = controllerFor({ detail });
    // The daemon's file boundary refuses with these typed details (nativeComposeSource.ts).
    const deploy = vi.fn(async () => { throw new HappyError('deployment_source_unavailable', false, { code: 'deployment_source_unavailable',
      details: { kind: 'deploymentSourceFileUnavailable', path: 'compose.yaml', reason: 'absent' } }); });
    const { readDeploymentFailureRecoveryV1 } = await import('@happier-dev/protocol/deployments/deploymentFailureRecoveryV1');
    const generic = readDeploymentFailureRecoveryV1('deployment_source_unavailable').remedy;
    try {
      const screen = await renderScreen(
        <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
          accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={noReview} onOpenReceipt={() => {}} />,
      );
      await screen.pressByTestIdAsync('project-deployments.environment.deploy');
      const banner = 'project-deployments.outcome.railpack';
      await vi.waitFor(() => expect(screen.findByTestId(banner)).not.toBeNull());
      if (screen.findByTestId(`${banner}.details`)) await screen.pressByTestIdAsync(`${banner}.details`);
      const text = screen.getTextContent();
      expect(text).toContain('compose.yaml');
      expect(text).not.toContain(generic);
    } finally { controller.retire(); }
  });

  it.each([['compose.yaml', 'noComposeFile'], ['deploy/compose.yaml', 'source_file_missing']] as const)(
    'builds a repository without its Compose file (%s) automatically from the refused Deploy', async (path, sentence) => {
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ content: { ...base.content,
      definition: { kind: 'repository', ref: 'main', compose: { path, profiles: [], services: [] } } } });
    const { controller } = controllerFor({ detail });
    await answerExistingDeploymentCheckout(detail);
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', installationId: 'installation-a', activeAt: Date.now() })]);
    homes.answer(scope.serverId, `/v1/deployments/environments/${detail.environment.id}`, { body: {
      ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink),
    } });
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { DeploymentActionInputSchemasV1, DeploymentActionOutputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const saved: unknown[] = [];
    await answerExternalActionAccountForHome(homes, scope.serverId, { machineId: 'machine-a', installationId: 'installation-a',
      actionId: 'deployments.environments.update', tokenEpoch: 0, execute: input => {
        saved.push(DeploymentActionInputSchemasV1['deployments.environments.update'].parse(input).patch);
        return DeploymentActionOutputSchemasV1['deployments.environments.update'].parse({ ok: true, environmentId: detail.environment.id, revision: 2 });
      } });
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const account = await captureLazyActionAccountContext(scope.serverId);
    // A daemon keeps only the cause's phase on the refusal, without the path.
    const deploy = vi.fn(async () => { throw new HappyError('deployment_source_unavailable', false, { code: 'deployment_source_unavailable',
      failureCause: { phase: 'deployment.source.compose_file.absent', errorClass: 'Error', errorCode: null, httpStatus: null } }); });
    const { ModalProvider } = await import('@/modal');
    const screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId} phone={false}
      deploy={deploy} review={noReview} lifetime={account.accountLifetime} onOpenReceipt={() => {}} /></ModalProvider>);
    try {
      await screen.pressByTestIdAsync('project-deployments.environment.deploy');
      const fix = 'project-deployments.environment.run.railpack.fix';
      const { t } = await import('@/text');
      await vi.waitFor(() => expect(screen.getTextContent()).toContain(sentence === 'noComposeFile'
        ? t('projects.deployments.preparation.railpack.noComposeFile', { path }) : t('deploymentRecovery.remedy.source_file_missing', { path })));
      await screen.pressByTestIdAsync(fix);
      await vi.waitFor(() => expect(deploy, screen.getTextContent()).toHaveBeenCalledTimes(2));
      expect(saved).toEqual([{ definition: { from: 'repository', ref: 'main', railpack: {} } }]);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); }
  });

  it.each([
    ['nothing deployed yet', false, null, undefined],
    ['only an older receipt', true, null, undefined],
    ['the refusal naming its failed receipt', true, 'failed-release', true],
    ['an admitted receipt without logs', true, 'failed-release', false],
  ] as const)('opens "Read deployment logs" on the failed step\'s own receipt, never a dead control (%s)', async (_name, older, failedId, logsAvailable) => {
    const base = environmentDetailForHome();
    // A platform target with nothing serving: logs exist only on a receipt the refusal names.
    const platform = environmentDetailForHome({
      targetLinks: base.targetLinks.map(({ targetLink: { activeDeploymentId: _serving, ...targetLink }, ...link }) => ({ ...link, targetLink: { ...targetLink,
        source: { kind: 'plugin' as const, contribution: { pluginId: 'vercel', localId: 'project' } },
        targetKind: 'vercel', machines: [], members: [], machineId: 'machine-a', installationId: 'installation-a' } })),
    });
    const link = platform.targetLinks[0]!.targetLink;
    const previous = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
      environmentId: platform.environment.id, targetLinkId: link.id,
    }) });
    const { controller } = controllerFor({ detail: platform, history: older ? [previous] : [] });
    const opened: unknown[][] = [];
    const review = { ...noReview, openRecovery: (...args: unknown[]) => { opened.push(args); } };
    // The controller's refusal names the receipt whose step failed when one was recorded.
    const deploy = vi.fn(async () => { throw new HappyError('native_failed', false, { code: 'native_failed', details: failedId ? {
      serverId: platform.environment.serverId, environmentId: platform.environment.id, targetLinkId: link.id,
      deploymentId: failedId, logsAvailable, failure: { code: 'native_failed', phase: 'build' },
    } : undefined }); });
    const { t } = await import('@/text');
    try {
      const screen = await renderScreen(
        <DeploymentEnvironmentDetail controller={controller} environmentId={platform.environment.id} demand={shown}
          accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={review} destination={{ tab: 'history', section: null }} onOpenReceipt={() => {}} />,
      );
      if (older) await waitForContent(screen, `project-deployments.receipt.row.${previous.deployment.id}`);
      await screen.pressByTestIdAsync('project-deployments.environment.deploy');
      const banner = 'project-deployments.outcome.refused.other';
      await vi.waitFor(() => expect(screen.findByTestId(banner)).not.toBeNull());
      if (failedId && logsAvailable) {
        await screen.pressByTestIdAsync(`${banner}.action`);
        expect(opened).toEqual([['logs', { deploymentId: failedId }]]);
      } else {
        // This attempt recorded no step to inspect: no dead control, and the banner says why.
        expect(screen.findByTestId(`${banner}.action`)).toBeNull();
        expect(screen.getTextContent()).not.toContain('Open the deployment logs');
        const details = screen.findByTestId(`${banner}.details`);
        if (details) await screen.pressByTestIdAsync(`${banner}.details`);
        expect(screen.getTextContent()).not.toMatch(/read (the )?deployment logs/i);
        if (failedId) expect(screen.getTextContent()).not.toContain(t('projects.deployments.refusedBeforeLogs'));
        else expect(screen.getTextContent()).toContain(t('projects.deployments.refusedBeforeLogs'));
      }
    } finally { controller.retire(); }
  });

  it('shows a registry lookup refusal on Deploy with one Compose action and no new receipt', async () => {
    const detail = environmentDetailForHome();
    const { controller } = controllerFor({ detail });
    const opened = vi.fn();
    const onOpenReceipt = vi.fn();
    const deploy = vi.fn(async () => { throw new HappyError('native_failed', false, {
      code: 'native_failed', requestId: 'request-registry-lookup',
      details: { kind: 'deploymentImageResolutionFailure', service: 'web', reference: 'registry.example.invalid/field-notes:missing',
        reason: 'deployment_image_not_found' },
    }); });
    try {
      const screen = await renderScreen(
        <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
          accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy}
          review={{ ...noReview, openRecovery: opened }} onOpenReceipt={onOpenReceipt} />,
      );
      await screen.pressByTestIdAsync('project-deployments.environment.deploy');
      const banner = 'project-deployments.outcome.refused.other';
      await vi.waitFor(() => expect(screen.findByTestId(banner)).not.toBeNull());
      await screen.pressByTestIdAsync(`${banner}.details`);
      expect(screen.getTextContent()).toContain('request-registry-lookup');
      expect(screen.getTextContent()).toContain('registry.example.invalid/field-notes:missing');
      expect(screen.getTextContent()).toContain('service web');
      expect(screen.getTextContent()).not.toMatch(/read (the )?deployment logs/i);
      await screen.pressByTestIdAsync(`${banner}.action`);
      expect(opened).toHaveBeenCalledExactlyOnceWith('source', undefined);
      expect(onOpenReceipt).not.toHaveBeenCalled();
    } finally { controller.retire(); }
  });

  it('opens the runtime Machine\'s own setup for a missing deployment tool, in words, never the raw remedy code', async () => {
    const detail = environmentDetailForHome();
    const { controller } = controllerFor({ detail });
    const opened: unknown[][] = [];
    const review = { ...noReview, openRecovery: (...args: unknown[]) => { opened.push(args); } };
    // The Machine's missing-tool resolution answers with its typed remedy code, not a sentence (QA136-FORGE SOURCE-REVIEW).
    const deploy = vi.fn(async () => { throw new HappyError('plugin_exec_system_tool_unavailable', false, {
      code: 'plugin_exec_system_tool_unavailable',
      details: { kind: 'systemToolUnavailable', remedy: 'install_on_machine_and_add_to_daemon_path' } }); });
    try {
      const screen = await renderScreen(
        <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
          accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy} review={review} onOpenReceipt={() => {}} />,
      );
      await screen.pressByTestIdAsync('project-deployments.environment.deploy');
      const banner = 'project-deployments.outcome.refused.other';
      await vi.waitFor(() => expect(screen.findByTestId(banner)).not.toBeNull());
      // Details stay closed: what reads is the sentence, not the code.
      expect(screen.getTextContent()).not.toContain('install_on_machine_and_add_to_daemon_path');
      await screen.pressByTestIdAsync(`${banner}.action`);
      // The fixture's one runtime Machine.
      expect(opened).toEqual([['machines', { machineId: 'machine-a' }]]);
    } finally { controller.retire(); }
  });

  it('offers no "Read deployment logs" on a failed receipt: its failed step\'s logs are right under the card', async () => {
    const base = createDeploymentReceiptDetailV1();
    const failure = { code: 'native_failed', phase: 'build' as const };
    const failed = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'failed-release', state: 'failed' }),
      content: DeploymentOwnServerContentV1Schema.parse({ ...base.content, failure }),
    });
    const { controller, detail } = controllerFor({ receipt: failed, history: [failed] });
    routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id, deployment: failed.deployment.id });
    try {
      const screen = await renderScreen(<ProjectDeploymentsView controller={controller} demand={shown}
        accountId="account-owner" serverId={scope.serverId} lifetime={null} sourceId="source-app" />);
      await waitForContent(screen, 'project-deployments.receipt.outcome.failed');
      expect(screen.findByTestId('project-deployments.receipt.outcome.failed.recovery')).toBeNull();
    } finally { controller.retire(); }
  });

  it('says a failed read failed and offers Retry: the serving receipt and the first History page', async () => {
    const { controller: base, detail } = controllerFor({});
    base.retire();
    let receiptReads = 0;
    let historyReads = 0;
    const transport: DeploymentReadTransportV1 = {
      listEnvironments: async () => ({ ok: true, value: { items: [], nextCursor: null } }),
      readEnvironment: async () => ({ ok: true, value: detail }),
      listHistory: async () => { historyReads += 1; return { ok: false, failure: { code: 'deployment_unavailable', retryable: true } }; },
      readReceipt: async () => { receiptReads += 1; return { ok: false, failure: { code: 'deployment_unavailable', retryable: true } }; },
    };
    const controller = createDeploymentReadControllerV1({ scope, transport });
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />,
    );
    expect(screen.findByTestId('project-deployments.environment.serving.error')).not.toBeNull();
    const before = receiptReads;
    await screen.pressByTestIdAsync('project-deployments.environment.serving.error.retry');
    expect(receiptReads).toBeGreaterThan(before);
    await selectEnvironmentTab(screen, 'history');
    expect(screen.findByTestId('project-deployments.environment.history.error')).not.toBeNull();
    expect(screen.getTextContent()).not.toContain('No deployments yet');
    expect(historyReads).toBeGreaterThan(0);
    controller.retire();
  });

  it('keeps a superseded "Running, not verified" History row quiet; only what serves now says it (PAGE-ACCEPT-176 D17)', async () => {
    const { controller: base, detail, receipt } = controllerFor({});
    base.retire();
    const past = { ...receipt.deployment, id: 'deployment-superseded', state: 'running_unverified' as const, title: 'Deployed' };
    const transport: DeploymentReadTransportV1 = {
      listEnvironments: async () => ({ ok: true, value: { items: [], nextCursor: null } }),
      readEnvironment: async () => ({ ok: true, value: detail }),
      listHistory: async () => ({ ok: true, value: { ok: true, items: [past], nextCursor: null } }),
      readReceipt: async () => ({ ok: true, value: receipt }),
    };
    const controller = createDeploymentReadControllerV1({ scope, transport });
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />,
    );
    await selectEnvironmentTab(screen, 'history');
    const rowId = `project-deployments.receipt.row.${past.id}`;
    await waitForContent(screen, rowId);
    const { Item } = await import('@/components/ui/lists/Item');
    expect(screen.findAllByType(Item).find(row => row.props.testID === rowId)?.props.subtitle).toBeUndefined();
    controller.retire();
  });

  it('pages History on request only: one read per page, Older reads the next cursor, Newer returns', async () => {
    const { controller: base, detail, receipt } = controllerFor({});
    base.retire();
    const queries: Pick<Parameters<DeploymentReadTransportV1['listHistory']>[2], 'attemptsOnly' | 'cursor'>[] = [];
    const transport: DeploymentReadTransportV1 = {
      listEnvironments: async () => ({ ok: true, value: { items: [], nextCursor: null } }),
      readEnvironment: async () => ({ ok: true, value: detail }),
      listHistory: async (_scope, _id, query) => {
        queries.push({ attemptsOnly: query.attemptsOnly, cursor: query.cursor });
        return { ok: true, value: { ok: true, items: [receipt.deployment], nextCursor: query.cursor ? null : 'page-2' } };
      },
      readReceipt: async () => ({ ok: true, value: receipt }),
    };
    const controller = createDeploymentReadControllerV1({ scope, transport });
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />,
    );
    expect(queries).toEqual([{ attemptsOnly: true, cursor: undefined }]);
    await selectEnvironmentTab(screen, 'history');
    expect(queries).toEqual([{ attemptsOnly: true, cursor: undefined }, { attemptsOnly: undefined, cursor: undefined }]);
    expect(screen.findByTestId('project-deployments.environment.history.newer')).toBeNull();
    await screen.pressByTestIdAsync('project-deployments.environment.history.older');
    expect(queries).toEqual([
      { attemptsOnly: true, cursor: undefined },
      { attemptsOnly: undefined, cursor: undefined },
      { attemptsOnly: undefined, cursor: 'page-2' },
    ]);
    expect(screen.findByTestId('project-deployments.environment.history.older')).toBeNull();
    expect(screen.findByTestId('project-deployments.environment.history.newer')).not.toBeNull();
    controller.retire();
  });

  it.each(['saved', 'refused'] as const)('Deploy first saves the Compose file edited beside it, and starts only once it is %s', async (answer) => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', activeAt: Date.now() })]);
    const base = environmentDetailForHome();
    const detail = environmentDetailForHome({ content: { ...base.content,
      definition: { kind: 'stored', document: 'services:\n  web:\n    image: nginx:1\n', contentRevision: 1,
        composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: [] } } });
    const { controller } = controllerFor({ detail });
    const calls: unknown[] = [];
    const environmentActions = { updateEnvironment: async (_environment: unknown, patch: { definition?: { from: string; document?: string } }) => {
      calls.push(patch.definition?.document);
      return answer === 'saved' ? { ok: true as const, environmentId: detail.environment.id, revision: 2 }
        : { ok: false as const, error: 'deployment_access_denied' };
    } };
    const deploy = async () => { calls.push('deploy'); return { ok: true as const, deploymentId: 'deployment-new' }; };
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={deploy as never} review={noReview} onOpenReceipt={() => {}}
        environmentActions={environmentActions as never} />,
    );
    try {
      await selectEnvironmentTab(screen, 'settings');
      await waitForContent(screen, 'project-deployments.definition.document');
      const document = 'services:\n  web:\n    image: nginx:2\n';
      await act(async () => screen.findByTestId('project-deployments.definition.document')!.props.onChangeText(document));
      await screen.pressByTestIdAsync('project-deployments.environment.deploy');
      await vi.waitFor(() => expect(calls).toEqual(answer === 'saved' ? [document, 'deploy'] : [document]));
      if (answer === 'refused') await vi.waitFor(() => expect(screen.findAllByType(DeployOutcomeBanner)
        .map(node => node.props.controller?.outcome)).toContainEqual(expect.objectContaining({ kind: 'refused', code: 'deployment_access_denied' })));
    } finally { await act(async () => { controller.retire(); }); }
  });

  // The editor's own test covers the Both pair; this proves the page's one write.
  it('changes a variable to Both and saves the pair in one bindings write', async () => {
    const base = environmentDetailForHome();
    const runtime = { purpose: 'variable' as const, name: 'LOG_LEVEL', phase: 'runtime' as const,
      source: { kind: 'value' as const, value: 'info' } };
    const detail = environmentDetailForHome({
      environment: environmentHeaderForHome({
        capabilities: { ...base.environment.capabilities, manageBindings: true },
      }),
      content: { ...base.content, bindings: [runtime] },
    });
    const { controller } = controllerFor({ detail });
    const lifetime = { scope: { serverId: scope.serverId, accountId: scope.accountId }, isCurrent: () => true,
      onRetire: () => ({ dispose: () => {} }) };
    const setBindings = vi.fn(async (input: { environmentId: string; expectedRevision: number; set: readonly unknown[]; remove: readonly unknown[] }) =>
      ({ ok: true as const, environmentId: input.environmentId, revision: input.expectedRevision + 1 }));
    const screen = await renderScreen(
      <DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
        accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}}
        lifetime={lifetime as never} setBindings={setBindings as never} />,
    );
    await selectEnvironmentTab(screen, 'variables');
    expect(screen.findByTestId('project-deployments.environment.variables.save')).toBeNull();
    const readRow = () => screen.findAll(node => node.props.testID === 'project-deployments.environment.variable.LOG_LEVEL'
      && Array.isArray(node.props.secondaryActions))[0];
    await vi.waitFor(() => expect(readRow()).toBeDefined());
    await act(async () => readRow()!.props.onSecondaryAction('both'));
    await screen.pressByTestIdAsync('project-deployments.environment.variables.save');
    expect(setBindings).toHaveBeenCalledTimes(1);
    const written = setBindings.mock.calls[0]![0];
    expect(written.expectedRevision).toBe(detail.environment.revision);
    expect(written.set).toContainEqual(expect.objectContaining({ ...runtime, phase: 'build' }));
    expect(written.remove).toEqual([]);
    controller.retire();
  });
});

describe('Deployment receipt header actions', () => {
  const running = (cancellable: boolean | undefined) => {
    const base = createDeploymentReceiptDetailV1();
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'running-release', state: 'running', revision: 4, settledAtMs: undefined }),
      content: base.content,
    });
    return cancellable === undefined ? receipt : { ...receipt, cancellable };
  };
  const receiptProps = {
    environmentName: 'Staging', demand: shown, accountId: 'account-owner', onBack: () => {},
    rollback: null, cancel: null, deploy: null, review: noReview, onOpenReceipt: () => {}, phone: false, linkPath: null,
    serverId: scope.serverId, readLogs: null,
  } as const;

  it.each([[true, true], [false, false], [undefined, false]] as const)(
    'offers Cancel on a running receipt only when the receipt read says it is cancellable (%s)', async (cancellable, offered) => {
      const { controller, detail, receipt } = controllerFor({ receipt: running(cancellable) as never });
      try {
        const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
          environmentId={detail.environment.id} deploymentId={receipt.deployment.id}
          cancel={async () => ({ ok: false as const, error: 'deployment_conflict' }) as never} deploy={null} />);
        await act(async () => { await waitForTestEvent(screen.subscribe,
          () => screen.findByTestId('project-deployments.receipt.header'), node => node !== null); });
        expect(screen.findByTestId('project-deployments.receipt.cancel') !== null).toBe(offered);
      } finally { controller.retire(); }
    });

  it.each([
    [undefined, 'Cancellation requested'],
    ['pending_controller', 'Waiting for the computer to confirm cancellation.'],
  ] as const)('shows the accepted cancellation on the receipt (%s)', async (cancellation, message) => {
    const { controller, detail, receipt } = controllerFor({ receipt: running(true) as never });
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id}
        cancel={async () => ({ ok: true, deploymentId: receipt.deployment.id, cancellation }) as never} />);
      await act(async () => { await waitForTestEvent(screen.subscribe,
        () => screen.findByTestId('project-deployments.receipt.cancel'), node => node !== null); });
      await screen.pressByTestIdAsync('project-deployments.receipt.cancel');
      expect(screen.getTextContent()).toContain(message);
    } finally { controller.retire(); }
  });

  it('cancels with the receipt revision it showed, and says a refusal where Cancel was pressed', async () => {
    const { controller, detail, receipt } = controllerFor({ receipt: running(true) as never });
    const cancel = vi.fn(async () => ({ ok: false as const, error: 'deployment_conflict' }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} cancel={cancel as never} deploy={null} />);
      await act(async () => { await waitForTestEvent(screen.subscribe,
        () => screen.findByTestId('project-deployments.receipt.cancel'), node => node !== null); });
      await screen.pressByTestIdAsync('project-deployments.receipt.cancel');
      expect(cancel).toHaveBeenCalledWith({ environmentId: detail.environment.id, deploymentId: 'running-release',
        expectedReceiptRevision: 4 });
      expect(screen.findByTestId('project-deployments.outcome.refused.other')).not.toBeNull();
    } finally { controller.retire(); }
  });

  it('shows a rollback request without claiming it has started before the Home returns its approval', async () => {
    const { createDeferred } = await import('@/dev/testkit');
    const { t } = await import('@/text');
    const base = environmentDetailForHome();
    const current = base.targetLinks[0]!;
    const old = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'old-deployment' }) });
    const { controller, detail } = controllerFor({ receipt: old, detail: {
      ...base, targetLinks: [{ ...current, targetLink: { ...current.targetLink,
        id: 'retained-predecessor', activeDeploymentId: old.deployment.id } }, current],
    } });
    const approval = new HappyError('approval_request_created', false, { code: 'approval_request_created',
      details: { kind: 'approval_request_created', actionId: 'deployments.rollback', artifactId: 'rollback-review' } });
    const reply = createDeferred<never>();
    const rollback = vi.fn<NonNullable<React.ComponentProps<typeof DeploymentReceiptDetail>['rollback']>>()
      .mockImplementationOnce(() => reply.promise)
      .mockRejectedValueOnce(approval);
    const request = vi.fn();
    const openReceipt = vi.fn();
    const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
      serverId={scope.serverId} environmentId={detail.environment.id} deploymentId={old.deployment.id}
      rollback={rollback} review={{ ...noReview, request }} onOpenReceipt={openReceipt} />);
    try {
      await waitForContent(screen, 'project-deployments.receipt.rollback');
      await screen.pressByTestIdAsync('project-deployments.receipt.rollback');
      const operation = rollback.mock.calls[0]?.[1];
      expect(operation).toMatchObject({ actionRequestId: expect.any(String), rollbackResponseRecovery: {} });
      expect(rollback).toHaveBeenCalledExactlyOnceWith({ environmentId: detail.environment.id, deploymentId: old.deployment.id }, operation);
      expect(screen.findByTestId('project-deployments.receipt.rollingBack')).toBeNull();
      expect(screen.getTextContent()).toContain(t('projects.deployments.receipt.requestingRollback'));
      expect(request).not.toHaveBeenCalled();
      await act(async () => { reply.reject(new HappyError('rollback_response_unavailable', false, {
        code: 'rollback_response_unavailable',
      })); });
      expect(screen.getTextContent()).toContain(t('projects.deployments.receipt.rollbackResponseUnavailable'));
      await screen.pressByTestIdAsync('project-deployments.receipt.rollback');
      expect(rollback).toHaveBeenCalledTimes(2);
      expect(rollback.mock.calls[1]?.[1]).toBe(operation);
      await waitForHomeGovernance(() => expect(request).toHaveBeenCalledExactlyOnceWith('rollback-review'));
      expect(openReceipt).not.toHaveBeenCalled();
    } finally {
      reply.reject(approval);
      await screen.unmount();
      controller.retire();
    }
  });

  it.each(['machine_target_not_current', 'target_unavailable'] as const)(
    'keeps a refused rollback’s typed code behind Details (%s)', async code => {
    const base = environmentDetailForHome();
    const current = base.targetLinks[0]!;
    const old = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'old-deployment' }) });
    const { controller, detail } = controllerFor({ receipt: old, detail: {
      ...base, targetLinks: [{ ...current, targetLink: { ...current.targetLink,
        id: 'retained-predecessor', activeDeploymentId: old.deployment.id } }, current],
    } });
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={old.deployment.id} cancel={null} deploy={null}
        rollback={async () => ({ ok: false as const, error: code,
          ...(code === 'target_unavailable' ? { details: { diagnostic: {
            reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine',
          } } } : {}),
        }) as never} />);
      await act(async () => { await waitForTestEvent(screen.subscribe,
        () => screen.findByTestId('project-deployments.receipt.rollback'), node => node !== null); });
      await screen.pressByTestIdAsync('project-deployments.receipt.rollback');
      const banner = 'project-deployments.outcome.refused.other';
      expect(screen.findByTestId(banner)).not.toBeNull();
      expect(screen.getTextContent()).not.toContain(code);
      if (code === 'target_unavailable') {
        const { t } = await import('@/text');
        expect(screen.getTextContent()).toContain(t('errors.machineNotAnswering'));
        expect(screen.getTextContent()).not.toContain('reconnect_machine');
      }
      await screen.pressByTestIdAsync(`${banner}.details`);
      expect(screen.getTextContent()).toContain(code);
    } finally { controller.retire(); }
  });

  it.each(['failed', 'outcome_unknown'] as const)('retries a failed teardown through the teardown Action instead of deploying its source again (%s)', async state => {
    const { ModalProvider } = await import('@/modal');
    const homeIdentity = `srv_${'e'.repeat(32)}`;
    scope.serverId = await homes.addHome({ name: 'Teardown retry', serverUrl: 'https://teardown-retry.test',
      serverIdentityId: homeIdentity, accountId: scope.accountId, currentAccount: true });
    const detail = environmentDetailForHome();
    const link = detail.targetLinks[0]!.targetLink;
    const { machineId, installationId } = link.members[0]!;
    const member = { machineId, installationId };
    const base = createDeploymentReceiptDetailV1();
    const storedIntent = { kind: 'stored' as const, document: 'services:\n  app:\n    image: app:tested\n',
      contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['app'] };
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'failed-teardown', operation: 'teardown', state,
        requestKey: 'teardown-retry-original' }),
      content: { ...base.content, sourceIntent: state === 'outcome_unknown' ? storedIntent : base.content.sourceIntent,
        teardown: { reason: 'decommission', targetLinkRevision: link.revision,
        machines: [member], resources: [{ id: 'retained-workload', kind: 'workload', machineId: member.machineId,
          ownership: 'owned', disposition: 'remove' }], proofs: [{ ...member, step: 'removeTarget',
          state, reason: state === 'outcome_unknown' ? 'removal_unproved' : 'native_route_unavailable', resources: [] }] } },
    });
    const { controller } = controllerFor({ detail, receipt });
    const { createDeploymentActions } = await import('./deploymentActions');
    await answerDeploymentSource(detail);
    homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { body: {
      ok: true, environment: { ...detail.environment, serverId: homeIdentity },
      targetLinks: detail.targetLinks.map(row => row.targetLink),
    } });
    const beforeTeardowns = homes.requestsFor('/v1/actions/deployments.teardown').length;
    const beforeDeploys = homes.requestsFor('/v1/actions/deployments.deploy').length;
    await answerTeardownController(detail.environment.controllerMachineId, input => {
      expect(input).toMatchObject({ environmentId: detail.environment.id,
        targetLinkId: receipt.deployment.targetLinkId, requestKey: receipt.deployment.requestKey, reason: receipt.content.teardown!.reason });
      return { ok: true, environmentId: detail.environment.id, revision: 4,
        deploymentId: receipt.deployment.id, deploymentRevision: 1, state: 'running' };
    });
    const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    routerMock.module.router.setParams({ deploymentEnvironment: detail.environment.id, deployment: receipt.deployment.id });
    try {
      const screen = await renderScreen(<ModalProvider><ProjectDeploymentsView controller={controller} demand={shown} lifetime={lifetime}
        serverId={scope.serverId} accountId={scope.accountId} sourceId={scope.projectSourceId}
        actions={createDeploymentActions(lifetime, scope.projectSourceId)} /></ModalProvider>);
      await waitForContent(screen, 'project-deployments.receipt.deployAgain');
      const { Modal } = await import('@/modal');
      vi.mocked(Modal.confirm).mockClear();
      await screen.pressByTestIdAsync('project-deployments.receipt.deployAgain');
      await waitForHomeGovernance(() => {
        const requests = homes.requestsFor('/v1/actions/deployments.teardown').length - beforeTeardowns
          + homes.requestsFor('/v1/actions/deployments.deploy').length - beforeDeploys;
        expect(requests > 0 || screen.findByTestId('project-deployments.outcome.refused.other') !== null).toBe(true);
      });
      if (screen.findByTestId('project-deployments.outcome.refused.other.details')) {
        await screen.pressByTestIdAsync('project-deployments.outcome.refused.other.details');
      }
      await waitForHomeGovernance(() => {
        const teardowns = homes.requestsFor('/v1/actions/deployments.teardown').length - beforeTeardowns;
        const deploys = homes.requestsFor('/v1/actions/deployments.deploy').length - beforeDeploys;
        expect(teardowns + deploys, screen.getTextContent()).toBeGreaterThan(0);
        expect({ teardowns, deploys }).toEqual({ teardowns: 1, deploys: 0 });
      });
      expect(Modal.confirm).not.toHaveBeenCalled();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('deploys a failed receipt\'s own commit again through the Environment\'s runtime link', async () => {
    const base = createDeploymentReceiptDetailV1();
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: 'failed-release', state: 'failed' }),
      content: base.content,
    });
    const { controller, detail } = controllerFor({ receipt });
    const deploy = vi.fn(async () => ({ ok: false as const, error: 'deployment_conflict' }));
    const sha = base.content.sourceIntent.kind === 'repository' ? base.content.sourceIntent.sha : null;
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} cancel={null} deploy={deploy as never} />);
      await act(async () => { await waitForTestEvent(screen.subscribe,
        () => screen.findByTestId('project-deployments.receipt.outcome.failed.action'), node => node !== null); });
      await screen.pressByTestIdAsync('project-deployments.receipt.outcome.failed.action');
      expect(sha).not.toBeNull();
      expect(deploy).toHaveBeenCalledWith({ environmentId: detail.environment.id, targetLinkId: 'target-link', sha });
    } finally { controller.retire(); }
  });
});

describe('Deployment receipt step logs', () => {
  const receiptProps = {
    environmentName: 'Staging', demand: shown, accountId: 'account-owner', onBack: () => {},
    rollback: null, cancel: null, deploy: null, review: noReview, onOpenReceipt: () => {}, phone: false, linkPath: null,
    serverId: 'home',
  } as const;
  const page = (text: string) => ({ kind: 'page' as const, page: { sourceRevision: 'source-a', text,
    nextCursor: { sourceRevision: 'source-a', token: String(text.length) }, truncated: false } });
  /** The admitted Logs read echoes the read target it was asked for. */
  const logsRead = (input: Parameters<DeploymentReadLogs>[0], text: string) => ({ ok: true as const, kind: 'build' as const,
    environmentId: input.environmentId, deploymentId: input.deploymentId, targetLinkId: input.targetLinkId,
    machineId: input.machineId, installationId: input.installationId, logs: page(text) });
  /** A native receipt whose sink recorded each step's range in the one masked operation file (DEP-43). */
  const withStepLogs = (state: 'failed' | 'running') => {
    const base = createDeploymentReceiptDetailV1();
    const steps = state === 'failed'
      ? [{ id: 'source', label: 'Sync', state: 'succeeded' as const, durationMs: 4_000 },
        { id: 'activate', label: 'Roll out', state: 'failed' as const, durationMs: 14_000 },
        { id: 'route', label: 'Route', state: 'skipped' as const }]
      : [{ id: 'source', label: 'Sync', state: 'succeeded' as const, durationMs: 4_000 },
        { id: 'build', label: 'Build', state: 'running' as const },
        { id: 'activate', label: 'Roll out', state: 'pending' as const }];
    return createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: `${state}-release`, state,
        ...(state === 'running' ? { settledAtMs: undefined } : {}) }),
      content: { ...base.content, steps, machineResults: [], ownServer: {
        approvedInputBasis: {
          v: 1, environmentId: 'environment-a', environmentRevision: 1, targetLinkId: 'target-link', targetLinkRevision: 1,
          sourceIntent: base.content.sourceIntent, manifestFingerprint: 'manifest', configInputDigests: [],
          physicalProjectName: 'app', toolVersion: '2.40.1', services: ['web'], profiles: [],
          members: [{ machineId: 'machine-a', installationId: 'installation-a' }], bindings: [], images: [],
        },
        stageLogs: [{ machineId: 'machine-a', installationId: 'installation-a', relativePath: '.happier/deploy.log',
          excerpt: { text: 'operation tail', truncated: true },
          steps: [{ ref: 'source', range: { start: 0, end: 40 } },
            { ref: state === 'failed' ? 'activate' : 'build', range: { start: 40, end: null } }] }],
      } } as never,
    });
  };
  const settle = (screen: Awaited<ReturnType<typeof renderScreen>>, testID: string) => act(async () => {
    await waitForTestEvent(screen.subscribe, () => screen.findByTestId(testID), node => node !== null);
  });

  it('reads a failed Receipt’s recorded cause even when its live logs need the Machine online', async () => {
    const { createMachineFixture, createMachineMetadataFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const runtime = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const { t } = await import('@/text');
    const previousRuntime = runtime.getAppliedActiveServerSnapshot();
    const previousAvailable = runtime.isAppliedActiveServerRuntimeAvailable();
    const base = withStepLogs('failed');
    const receipt = createDeploymentReceiptDetailV1({
      deployment: base.deployment,
      content: { ...base.content, steps: [], failure: { code: 'native_activate_failed', phase: 'activate', failureCause: {
        phase: 'deployment.native.activate', errorClass: 'HttpStatusError', errorCode: 'upstream_error', httpStatus: 503,
      } } },
    });
    const { controller, detail } = controllerFor({ receipt });
    const readLogs = vi.fn<DeploymentReadLogs>(async () => { throw new HappyError('action_failed', false, { code: 'action_failed' }); });
    runtime.publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
    try {
      const name = 'Deploy host';
      await publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'machine-a', active: false, activeAt: 1,
        metadata: createMachineMetadataFixture({ displayName: name }) })]);
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps} serverId={scope.serverId}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs} />);
      try {
        await settle(screen, 'project-deployments.receipt.outcome.failed');
        const banner = screen.findByTestId('project-deployments.receipt.outcome.failed')!;
        const bannerText = banner.findAll(node => typeof node.type === 'string')
          .flatMap(node => node.children.filter(child => typeof child === 'string')).join(' ');
        expect.soft(bannerText).toContain(t('errors.serverError'));
        const log = 'project-deployments.receipt.steps.log';
        await waitForHomeGovernance(() => {
          expect(screen.findByTestId(`${log}.offline`)).not.toBeNull();
          expect(screen.getTextContent()).toContain(t('machineServices.logs.needMachineOnline', { machine: name }));
        });
        expect(screen.findByTestId(`${log}.error`)).toBeNull();
      } finally { await screen.unmount(); }
    } finally {
      controller.retire();
      runtime.publishAppliedActiveServerSnapshot(previousRuntime, previousAvailable);
    }
  });

  it.each([false, true])('shows the running deploy in Build logs with a serving deployment: %s', async (hasServing) => {
    const base = environmentDetailForHome();
    const detail = hasServing ? base : { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: undefined } })) };
    const receipt = withStepLogs('running');
    const { controller } = controllerFor({ detail, receipt, history: [receipt] });
    const readLogs = vi.fn<DeploymentReadLogs>(async input => logsRead(input, 'current deploy output'));
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} readLogs={readLogs} />);
      await waitForContent(screen, 'project-deployments.environment.menu');
      // The deploy card's band (lab siaR3 Q8) reads the running step's newest lines on the Overview itself.
      await waitForContent(screen, 'project-deployments.environment.run.log.log.lines');
      expect(readLogs.mock.calls.map(([input]) => input.ref)).toEqual(['build']);
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.logs');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.logs');
      await waitForContent(screen, 'environment-logs.header');
      await screen.pressByTestIdAsync('environment-logs.view:build');
      await waitForContent(screen, 'environment-logs.build.steps.log.lines');
      expect(screen.findByTestId('environment-logs.empty')).toBeNull();
      expect(screen.getTextContent()).toContain('current deploy output');
      expect(readLogs.mock.calls[0]?.[0]).toMatchObject({ deploymentId: receipt.deployment.id, ref: 'build', tail: true });
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('says what built a Railpack deploy and the image it made on the receipt line, and when it went live whole (BAG Q8)', async () => {
    const { t } = await import('@/text');
    const running = withStepLogs('running');
    const ownServer = running.content.ownServer;
    if (!ownServer) throw new Error('Expected the native receipt’s build details');
    const digest = `sha256:3f9c${'0'.repeat(56)}0e21`;
    const receipt = createDeploymentReceiptDetailV1({ ...running,
      deployment: createOpenedReceiptHeaderV1({ ...running.deployment, state: 'succeeded', startedAtMs: 1_000, settledAtMs: 61_000 }),
      content: { ...running.content, steps: running.content.steps.map(step => ({ ...step, state: 'succeeded' as const })),
        ownServer: { ...ownServer, railpackBuilds: [{
          service: 'web', platform: 'linux/amd64', root: 'apps/web', framework: 'node', start: 'npm start', port: 3000,
          railpackVersion: '0.44.0', frontend: 'ghcr.io/railwayapp/railpack-frontend:v0.44.0', manifestDigest: digest,
          plan: { steps: [{ name: 'install', secretNames: [] }], secretNames: [] } }] } },
    });
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: receipt.deployment.id } })) };
    const { controller } = controllerFor({ detail, receipt, history: [receipt] });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} />);
      await waitForContent(screen, 'project-deployments.environment.serving.built');
      const line = screen.findByTestId('project-deployments.environment.serving.built')!;
      const textOf = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value) ? value.map(textOf).join('')
        : React.isValidElement<{ children?: unknown }>(value) ? textOf(value.props.children) : '';
      const words = line.findAll(node => node.props?.variant === 'meta').map(node => textOf(node.props.children)).join(' ');
      // The digest says what it is (the image Railpack made), shortened as an id is: never twelve bare hex characters.
      expect(words).toContain(t('projects.deployments.overviewStatus.builtWithRailpack', { version: '0.44.0' }));
      expect(words).toContain(t('projects.deployments.overviewStatus.imageDigest', { digest: '3f9c…0e21' }));
      expect(words).not.toContain('3f9c00000000');
      // When it went live is the Deployed value; how long it took is the cell's second line, so neither is cut.
      const deployed = screen.findByTestId('project-deployments.environment.serving.cells.deployed')!;
      const texts = deployed.findAll(node => typeof node.props?.children === 'string').map(node => node.props.children as string);
      expect(texts.some(text => text.includes(t('projects.deployments.took', { duration: '1 min' }).slice(1)))).toBe(true);
      expect(texts.some(text => text.includes('·'))).toBe(false);
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('reads no log on an Overview whose latest deploy settled: the card folds its log into the receipt line', async () => {
    const running = withStepLogs('running');
    const receipt = createDeploymentReceiptDetailV1({ ...running,
      deployment: createOpenedReceiptHeaderV1({ ...running.deployment, state: 'succeeded', settledAtMs: 2_000 }),
      content: { ...running.content, steps: running.content.steps.map(step => ({ ...step, state: 'succeeded' as const })) },
    });
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: receipt.deployment.id } })) };
    const { controller } = controllerFor({ detail, receipt, history: [receipt] });
    const readLogs = vi.fn<DeploymentReadLogs>(async input => logsRead(input, 'settled output'));
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} readLogs={readLogs} />);
      await waitForContent(screen, 'project-deployments.environment.serving.built');
      expect(screen.findByTestId('project-deployments.environment.run')).toBeNull();
      expect(readLogs).not.toHaveBeenCalled();
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('says a settled deploy as status: "Last deploy" over its step strip, never a step name as a command (UI-FIDELITY-R2 N2)', async () => {
    const { t } = await import('@/text');
    const running = withStepLogs('running');
    const receipt = createDeploymentReceiptDetailV1({ ...running,
      deployment: createOpenedReceiptHeaderV1({ ...running.deployment, state: 'succeeded', settledAtMs: 2_000 }),
      content: { ...running.content, steps: running.content.steps.map(step => ({ ...step, state: 'succeeded' as const })) },
    });
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: receipt.deployment.id } })) };
    const { controller } = controllerFor({ detail, receipt, history: [receipt] });
    try {
      for (const phone of [false, true]) {
        const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
          environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
          phone={phone} deploy={null} review={noReview} onOpenReceipt={() => {}} readLogs={null} />);
        await waitForContent(screen, 'project-deployments.environment.serving.steps');
        const line = screen.findByTestId('project-deployments.environment.serving.built')!;
        const textOf = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value) ? value.map(textOf).join('')
          : React.isValidElement<{ children?: unknown }>(value) ? textOf(value.props.children) : '';
        const words = line.findAll(node => node.props?.variant === 'meta').map(node => textOf(node.props.children)).join(' ');
        expect(words).toContain(t('projects.deployments.overviewStatus.lastDeploySteps', { count: receipt.content.steps.length }));
        // Each step is a track in the strip, never a word in the status line.
        for (const step of receipt.content.steps) {
          expect(words).not.toContain(step.label);
          expect(screen.findByTestId(`project-deployments.environment.serving.steps.${step.id}${phone ? '.dot' : ''}`)).not.toBeNull();
        }
        await screen.unmount();
      }
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('names the Machine a platform upload was built on in the settled card, as its receipt does (R9 D1)', async () => {
    const { t } = await import('@/text');
    const { storage } = await import('@/sync/domains/state/storage');
    const { createMachineFixture, createMachineMetadataFixture } = await import('@/dev/testkit');
    const native = createDeploymentReceiptDetailV1();
    const sourceIntent = native.content.sourceIntent;
    if (sourceIntent.kind !== 'repository') throw new Error('Expected repository fixture');
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ state: 'succeeded', settledAtMs: 2_000, acceptedExecution: { v: 1,
        controller: { machineId: 'build-box', installationId: 'build-box-install' } } }),
      content: { machines: [], images: [], machineResults: [], sourceMethod: 'upload', sourceIntent,
        steps: [{ id: 'build', label: 'Build', state: 'succeeded' }],
        platform: { targetLinkRevision: 1, credentialPrincipal: { kind: 'account', accountId: scope.accountId,
          purpose: { consumer: { pluginId: 'acme.platform', localId: 'inspect' }, purpose: 'deploy' },
          target: { kind: 'account', account: { service: { pluginId: 'acme.platform', localId: 'account' }, accountId: 'profile' } } },
          providerIdentity: { providerAccountId: 'account', providerResourceId: 'project', providerEnvironment: 'production' },
          providerEnvironment: { kind: 'native', selection: { kind: 'production' } },
          observation: { v: 1, state: 'succeeded', observedAtMs: 1, providerDeploymentId: 'provider-1',
            uploadProvenance: { sourceManifestFingerprint: 'manifest', build: { location: 'controller', image: 'node@sha256:pin',
              toolchain: { name: 'wrangler', version: '4' }, outputManifestFingerprint: 'output' } } } } },
    });
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: receipt.deployment.id } })) };
    storage.setState({ profileScope: { serverId: scope.serverId, accountId: scope.accountId } });
    storage.getState().applyMachines([createMachineFixture({ id: 'build-box', installationId: 'build-box-install',
      metadata: createMachineMetadataFixture({ host: 'NLDW6-3-11-20' }) })], true,
    { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
    const { controller } = controllerFor({ detail, receipt, history: [receipt] });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} readLogs={null} />);
      await waitForContent(screen, 'project-deployments.environment.serving.built');
      const line = screen.getTextContent();
      expect(line).toContain(t('projects.deployments.overviewStatus.builtOn', { platform: 'NLDW6‑3‑11‑20' }));
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('keeps a running deploy that records no steps visibly at work, naming its revision once (DR4 D3, D4)', async () => {
    const { deploymentRevisionLabelV1 } = await import('@happier-dev/deployments');
    const { t } = await import('@/text');
    const stepped = withStepLogs('running');
    // An image-only Compose deploy: no steps, one operation log that wrote two lines and then nothing new.
    const receipt = createDeploymentReceiptDetailV1({ ...stepped, content: { ...stepped.content, steps: [],
      ownServer: { ...stepped.content.ownServer!, stageLogs: stepped.content.ownServer!.stageLogs!.map(({ steps: _steps, ...log }) => log) },
    } as never });
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: undefined } })) };
    const { controller } = controllerFor({ detail, receipt, history: [receipt] });
    const readLogs = vi.fn<DeploymentReadLogs>(async input => logsRead(input, 'Exporting exact source\nMaterializing exact source'));
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} readLogs={readLogs} />);
      await waitForContent(screen, 'project-deployments.environment.run.log.log.lines');
      // The band's last row says the deploy is still at work while its log stands still.
      expect(screen.findByTestId('project-deployments.environment.run.log.log.working')).not.toBeNull();
      const card = screen.findByTestId('project-deployments.environment.serving.card')!;
      const strings = card.findAll(node => typeof node.props?.children === 'string').map(node => node.props.children as string);
      const label = deploymentRevisionLabelV1(projectDeploymentReceiptHistoryEntryV1(receipt).source!);
      // The title names the revision ("Deploying aaaaaaa"); with no commit subject no line beneath repeats it.
      expect(strings.some(text => text.includes(label))).toBe(true);
      expect(strings.filter(text => text.startsWith(label))).toEqual([]);
      expect(strings).toContain(t('projects.deployments.overviewStatus.runLogWaiting'));
    } finally { await act(async () => { controller.retire(); }); }
  });

  it('ends a settled card whose receipt recorded no steps and pulled its images in a receipt line (DR4 D5)', async () => {
    const { t } = await import('@/text');
    const running = withStepLogs('running');
    const receipt = createDeploymentReceiptDetailV1({ ...running,
      deployment: createOpenedReceiptHeaderV1({ ...running.deployment, state: 'succeeded', settledAtMs: 2_000 }),
      content: { ...running.content, steps: [], images: running.content.images.map(image => ({ ...image,
        registryReference: `docker.io/library/nginx@${image.manifestDigest}` })) },
    });
    const base = environmentDetailForHome();
    const detail = { ...base, targetLinks: base.targetLinks.map(row => ({ ...row,
      targetLink: { ...row.targetLink, activeDeploymentId: receipt.deployment.id } })) };
    const { controller } = controllerFor({ detail, receipt, history: [receipt] });
    try {
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
        environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
        phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} readLogs={null} />);
      await waitForContent(screen, 'project-deployments.environment.serving.built');
      expect(screen.findByTestId('project-deployments.environment.serving.log')).not.toBeNull();
      expect(screen.getTextContent()).toContain(t('projects.deployments.overviewStatus.pulledServices', { services: 'app' }));
    } finally { await act(async () => { controller.retire(); }); }
  });

  it.each(['succeeded', 'failed', 'cancelled'] as const)('stops retained step activity when the receipt is %s', async (state) => {
    const base = withStepLogs('running');
    const receipt = createDeploymentReceiptDetailV1({ ...base,
      deployment: createOpenedReceiptHeaderV1({ ...base.deployment, state, settledAtMs: 2_000 }),
    });
    for (const readable of [true, false]) {
      const { controller, detail } = controllerFor({ receipt });
      const readLogs = readable ? async (input: Parameters<DeploymentReadLogs>[0]) => logsRead(input, 'retained log') : null;
      try {
        const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
          environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs} />);
        await settle(screen, 'project-deployments.receipt.step-row-build-status-slot');
        expect(screen.findByTestId('project-deployments.receipt.step-row-build-status-slot')!
          .findAllByType(ActivitySpinner)).toHaveLength(0);
        expect(screen.findByTestId('project-deployments.receipt.steps.follow')).toBeNull();
        await screen.unmount();
      } finally { controller.retire(); }
    }
  });

  it.each([true, false])('uses operation log availability when retained receipt steps are empty (logs=%s)', async (available) => {
    const base = withStepLogs('failed');
    const receipt = createDeploymentReceiptDetailV1({
      deployment: { ...base.deployment, state: 'running_unverified' },
      content: { ...base.content, steps: [], machineResults: [{ machineId: 'machine-a',
        installationId: 'installation-a', activation: 'succeeded', health: 'unverified', steps: [] }],
        ownServer: { ...base.content.ownServer!, stageLogs: available ? base.content.ownServer!.stageLogs : [] } },
    });
    const { controller, detail } = controllerFor({ receipt });
    // The Action transport boundary returns the same masked operation page as the live read.
    const readLogs = vi.fn(async () => ({ ok: true as const, logs: page('retained masked build lines') }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs as never} />);
      await settle(screen, available ? 'project-deployments.receipt.steps' : 'project-deployments.receipt.header');
      // The receipt's only log is the page's content: it opens on arrival, with no disclosure row to press.
      expect(screen.findByTestId('project-deployments.receipt.step-row-build-log.machine-a.installation-a')).toBeNull();
      if (available) {
        await settle(screen, 'project-deployments.receipt.steps.log.lines');
        expect(screen.getTextContent()).toContain('retained masked build lines');
        expect(readLogs.mock.calls[0]).toEqual([{ kind: 'build', environmentId: receipt.deployment.environmentId,
          deploymentId: receipt.deployment.id, targetLinkId: receipt.deployment.targetLinkId,
          machineId: 'machine-a', installationId: 'installation-a', tail: true }]);
      } else {
        // No steps and no log: the block is left out rather than drawn empty (lab d3).
        const block = screen.findByTestId('project-deployments.receipt.steps');
        expect(block?.findAll((node) => typeof node.type === 'string') ?? []).toHaveLength(0);
        expect(screen.findByTestId('project-deployments.receipt.steps.toolbar')).toBeNull();
      }
    } finally { controller.retire(); }
  });

  it('opens the first of several logs on arrival when the receipt recorded no steps', async () => {
    const base = withStepLogs('failed');
    const stageLog = base.content.ownServer!.stageLogs![0]!;
    const receipt = createDeploymentReceiptDetailV1({
      deployment: { ...base.deployment, state: 'running_unverified' },
      content: { ...base.content, steps: [], machineResults: [], ownServer: { ...base.content.ownServer!,
        stageLogs: [stageLog, { ...stageLog, machineId: 'machine-b', installationId: 'installation-b' }] } },
    });
    const { controller, detail } = controllerFor({ receipt });
    const readLogs = vi.fn(async (_input: Readonly<Record<string, unknown>>) => ({ ok: true as const, logs: page('first machine lines') }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs as never} />);
      await settle(screen, 'project-deployments.receipt.steps.log.lines');
      expect(readLogs).toHaveBeenCalledTimes(1);
      expect(readLogs.mock.calls[0]![0]).toMatchObject({ machineId: 'machine-a', installationId: 'installation-a' });
      expect(screen.findByTestId('project-deployments.receipt.step-row-build-log.machine-b.installation-b')).not.toBeNull();
    } finally { controller.retire(); }
  });

  it('opens the failed step\'s own masked log by its ref, and another step reads only its own', async () => {
    const { controller, detail, receipt } = controllerFor({ receipt: withStepLogs('failed') });
    const readLogs = vi.fn(async (input: { ref?: string }) => ({ ok: true as const, logs: page(`lines of ${input.ref}`) }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs as never} />);
      await settle(screen, 'project-deployments.receipt.steps.log.lines');
      expect(readLogs).toHaveBeenCalledTimes(1);
      expect(readLogs.mock.calls[0]![0]).toMatchObject({ kind: 'build', ref: 'activate', tail: true,
        machineId: 'machine-a', installationId: 'installation-a', deploymentId: 'failed-release' });
      expect(screen.getTextContent()).toContain('lines of activate');
      // The step refs supersede the operation tail; the operation log is never shown in their place.
      expect(screen.findByTestId('project-deployments.receipt.log')).toBeNull();
      await screen.pressByTestIdAsync('project-deployments.receipt.step-row-source');
      await act(async () => { await waitForTestEvent(screen.subscribe, () => screen.getTextContent(),
        text => text.includes('lines of source')); });
      expect(readLogs.mock.calls.map(([input]) => input.ref)).toEqual(['activate', 'source']);
      // A step without a ref of its own is a plain row: nothing to open, nothing read.
      const route = screen.findByTestId('project-deployments.receipt.step-row-route')!;
      expect(route.props.onPress ?? route.props.onClick).toBeUndefined();
      expect(readLogs).toHaveBeenCalledTimes(2);
    } finally { controller.retire(); }
  });

  it('narrows to the failed steps from the receipt\'s own step states', async () => {
    const { controller, detail, receipt } = controllerFor({ receipt: withStepLogs('failed') });
    const readLogs = vi.fn(async () => ({ ok: true as const, logs: page('masked') }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs as never} />);
      await settle(screen, 'project-deployments.receipt.steps.filter:failed');
      expect(screen.findByTestId('project-deployments.receipt.step-row-source')).not.toBeNull();
      await screen.pressByTestIdAsync('project-deployments.receipt.steps.filter:failed');
      expect(screen.findByTestId('project-deployments.receipt.step-row-source')).toBeNull();
      expect(screen.findByTestId('project-deployments.receipt.step-row-route')).toBeNull();
      expect(screen.findByTestId('project-deployments.receipt.step-row-activate')).not.toBeNull();
      // Nothing to follow once the deploy settled.
      expect(screen.findByTestId('project-deployments.receipt.steps.follow')).toBeNull();
    } finally { controller.retire(); }
  });

  it.each([
    ['unavailable', { kind: 'unavailable' as const, reason: 'unavailable' as const }, 'project-deployments.receipt.steps.log.unavailable'],
    ['source-changed', { kind: 'source-changed' as const, sourceRevision: 'source-b' }, 'project-deployments.receipt.steps.log.sourceChanged'],
  ] as const)('says when the step log is %s and reads it again on request', async (_kind, answer, testID) => {
    const { controller, detail, receipt } = controllerFor({ receipt: withStepLogs('failed') });
    let next: unknown = answer;
    const readLogs = vi.fn(async () => ({ ok: true as const, logs: next }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs as never} />);
      await settle(screen, testID);
      next = page('read again');
      await screen.pressByTestIdAsync(`${testID}-action`);
      await settle(screen, 'project-deployments.receipt.steps.log.lines');
      expect(readLogs).toHaveBeenCalledTimes(2);
      expect(screen.getTextContent()).toContain('read again');
    } finally { controller.retire(); }
  });

  it('follows only a running step, and Follow turns off and on', async () => {
    const { controller, detail, receipt } = controllerFor({ receipt: withStepLogs('running') });
    const readLogs = vi.fn(async (input: { ref?: string }) => ({ ok: true as const, logs: page(`lines of ${input.ref}`) }));
    try {
      const screen = await renderScreen(<DeploymentReceiptDetail controller={controller} {...receiptProps}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} readLogs={readLogs as never} />);
      await settle(screen, 'project-deployments.receipt.steps.follow');
      expect(screen.findByTestId('project-deployments.receipt.step-row-build-status-slot')!
        .findAllByType(ActivitySpinner)).toHaveLength(1);
      expect(readLogs.mock.calls[0]![0]).toMatchObject({ ref: 'build', tail: true });
      const follow = () => screen.findByTestId('project-deployments.receipt.steps.follow')!;
      const following = follow().props.accessibilityLabel;
      await screen.pressByTestIdAsync('project-deployments.receipt.steps.follow');
      expect(follow().props.accessibilityLabel).not.toBe(following);
      await screen.pressByTestIdAsync('project-deployments.receipt.steps.follow');
      expect(follow().props.accessibilityLabel).toBe(following);
      // A finished step's log cannot grow: opening it offers no Follow.
      await screen.pressByTestIdAsync('project-deployments.receipt.step-row-source');
      await act(async () => { await waitForTestEvent(screen.subscribe, () => screen.getTextContent(),
        text => text.includes('lines of source')); });
      expect(screen.findByTestId('project-deployments.receipt.steps.follow')).toBeNull();
    } finally { controller.retire(); }
  });
});

describe('Environment Overview attention and status (L-A, DEPLOY-COMPOSE P1)', () => {
  const render = (controller: ReturnType<typeof createDeploymentReadControllerV1>, detail: { environment: { id: string } }, onOpenReceipt = (_id: string) => {}) =>
    renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id} demand={shown}
      accountId="account-owner" serverId={scope.serverId} phone={false} deploy={null} review={noReview} onOpenReceipt={onOpenReceipt} />);
  const healthOf = (base: ReturnType<typeof environmentDetailForHome>, status: 'down' | 'degraded') => ({
    v: 1 as const, environmentId: base.environment.id, targetLinkId: base.environment.runtimeTargetLinkId!,
    protection: base.environment.protection, status, n: 1, down: status === 'down' ? 1 : 0, degraded: status === 'degraded' ? 1 : 0,
    unknown: 0, members: [], affectedMachineIds: [], edgeUnreachable: false, authoritativeRecovery: false,
  });

  it('names a stopped web service before an unrelated failing check, and states Environment health once', async () => {
    const { projectDeploymentHealthFactsV1 } = await import('@happier-dev/deployments');
    const base = environmentDetailForHome();
    const runtime = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink;
    const member = runtime.members[0]!;
    const input = { environment: base.environment, targetLink: runtime, observations: [{
      environmentId: base.environment.id, targetLinkId: runtime.id, targetLinkRevision: runtime.revision,
      machineId: member.machineId, installationId: member.installationId, role: 'runtime' as const,
      source: { kind: 'native' as const }, observedAtMs: 1, services: [{ serviceId: 'web', name: 'web',
        observation: { status: 'down' as const, observedAtMs: 1, expectedDown: 'stop' as const } }],
    }], savedChecks: [{ environmentId: base.environment.id, sourceInstanceId: 'source-1', automationId: 'automation-http',
      triggerId: 'trigger-http', checkId: 'check-http', name: 'HTTP · another port', status: 'down' as const }] };
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
      id: runtime.activeDeploymentId!, state: 'succeeded',
    }) });
    const facts = projectDeploymentHealthFactsV1(input);
    const { controller, detail } = controllerFor({ receipt: serving, history: [serving], detail: base,
      observeEnvironmentHealth: (_scope, _detail, publish) => {
        publish({ environmentId: base.environment.id, status: 'ready', members: [], leadingCause: facts.leadingCause }, facts.aggregate);
        return () => {};
      } });
    try {
      const screen = await render(controller, detail);
      await waitForContent(screen, 'project-deployments.environment.attention.unhealthy');
      expect(screen.getTextContent()).toContain('web stopped');
      expect(screen.getTextContent()).not.toContain('HTTP · another port');
      expect(screen.getTextContent()).toContain('Degraded');
      // The banner carries the next step for its cause: the stopped service's own page, where it can be started (R19-D2).
      routerMock.spies.push.mockClear();
      await screen.pressByTestIdAsync('project-deployments.environment.attention.unhealthy.action');
      expect(routerMock.spies.push).toHaveBeenCalledTimes(1);
      const href = JSON.stringify(routerMock.spies.push.mock.calls[0]![0]);
      expect(href).toContain(member.machineId);
      expect(href).toContain('web');

      await selectEnvironmentTab(screen, 'settings');
      const checksId = 'project-deployments.environment.settings.checks-alerts';
      await waitForContent(screen, checksId);
      const checksText = screen.findByTestId(checksId)!.findAll(node => typeof node.props?.children === 'string')
        .map(node => node.props.children as string).join(' ');
      expect(checksText).toContain('web stopped');
      expect(checksText).toContain('Degraded');
    } finally { controller.retire(); }
  });

  // PAGE-ACCEPT-176 R18-D1: a failing saved check made the banner say "Open a service's logs…", the wrong next step.
  // The banner opens the failing check itself.
  it('opens the failing saved check from the unhealthy banner', async () => {
    const base = environmentDetailForHome();
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink.activeDeploymentId!;
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'succeeded' }) });
    const { controller, detail } = controllerFor({ receipt: serving, history: [serving],
      detail: { ...base, healthAggregate: { ...healthOf(base, 'degraded'), degraded: 0, failingSavedChecks: [{
        sourceInstanceId: 'source-1', automationId: 'automation-http', triggerId: 'trigger-http', checkId: 'check-http',
        name: 'HTTP · Staging', status: 'down' as const }] } } });
    try {
      const screen = await render(controller, detail);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.attention.unhealthy')).not.toBeNull());
      routerMock.spies.push.mockClear();
      await screen.pressByTestIdAsync('project-deployments.environment.attention.unhealthy.action');
      expect(routerMock.spies.push).toHaveBeenCalledTimes(1);
      const href = JSON.stringify(routerMock.spies.push.mock.calls[0]![0]);
      expect(href).toContain('automation-http');
      expect(href).toContain('trigger-http');
    } finally { controller.retire(); }
  });

  it('shows one notice when several things are wrong: the failed latest deploy, which opens its receipt', async () => {
    const base = environmentDetailForHome();
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink.activeDeploymentId!;
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'running_unverified' }) });
    const failed = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'latest-failed', state: 'failed' }),
      content: { ...serving.content, failure: { code: 'machine_target_not_current', phase: 'admission' } } });
    const { controller, detail } = controllerFor({ receipt: serving, history: [failed, serving],
      detail: { ...base, healthAggregate: healthOf(base, 'degraded') } });
    const opened: string[] = [];
    try {
      const screen = await render(controller, detail, id => { opened.push(id); });
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.run')).not.toBeNull());
      expect(screen.findByTestId('project-deployments.environment.attention.latestFailed')).toBeNull();
      expect(screen.findByTestId('project-deployments.environment.attention.unhealthy')).toBeNull();
      expect(screen.findByTestId('project-deployments.environment.serving.notice.running_unverified')).toBeNull();
      await screen.pressByTestIdAsync('project-deployments.environment.run.receipt');
      expect(opened).toEqual(['latest-failed']);
    } finally { controller.retire(); }
  });

  it.each([
    { definition: 'repository', operation: 'deploy', title: 'Deploying', offersQueued: true },
    { definition: 'stored', operation: 'rollback', title: 'Rolling back to', offersQueued: false },
  ] as const)('names a running $operation and its version, and offers Deploy when finished only for a repository ($definition)',
    async ({ definition, operation, title, offersQueued }) => {
    const base = environmentDetailForHome();
    const detail = definition === 'stored' ? { ...base, content: { ...base.content, definition: { kind: 'stored' as const,
      document: 'services:\n  app:\n    image: nginx:1\n', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`,
      profiles: [], services: ['app'] } } } : base;
    const running = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'running-now', state: 'running', operation, settledAtMs: undefined }) });
    const runtimeMachineId = `machine-running-${operation}`;
    const targetLinks = detail.targetLinks.map(row => ({ ...row, targetLink: {
      ...row.targetLink, machines: [runtimeMachineId],
      members: row.targetLink.members.map(member => ({ ...member, machineId: runtimeMachineId })),
    } }));
    const { controller } = controllerFor({ detail: { ...detail, targetLinks }, receipt: running, history: [running] });
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const openReceipt = vi.fn();
    try {
      await publishMachineInventoryForTest(scope, [createMachineFixture({ id: runtimeMachineId, active: true, activeAt: Date.now() })]);
      const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller} environmentId={detail.environment.id}
        demand={shown} accountId="account-owner" serverId={scope.serverId} phone={false} deploy={vi.fn()}
        review={noReview} onOpenReceipt={openReceipt} />);
      // The deploy card carries the running deploy (lab siaR3 Q8): History's title for it, its ways forward in place.
      const card = 'project-deployments.environment.run';
      await waitForContent(screen, card);
      expect(screen.findByTestId('project-deployments.environment.attention.deploying')).toBeNull();
      const text = screen.findByTestId(`${card}.title`)!.findAll(node => typeof node.props?.children === 'string')
        .map(node => node.props.children as string).join(' ');
      expect(text).toMatch(new RegExp(`${title} [0-9a-f]{7}`));
      expect(text).not.toContain('A deploy is running');
      expect(screen.findByTestId(`${card}.deployWhenFinished`) !== null).toBe(offersQueued);
      await screen.pressByTestIdAsync(`${card}.receipt`);
      expect(openReceipt).toHaveBeenCalledWith(running.deployment.id);
    } finally { controller.retire(); }
  });

  it('keeps the open deploy receipt below the offline notice while Home still shows it running', async () => {
    const { createMachineFixture, createMachineMetadataFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const base = environmentDetailForHome();
    const machineId = base.targetLinks.find(row =>
      row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink.machines[0]!;
    const running = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
      id: 'open-deploy', state: 'running', settledAtMs: undefined,
    }) });
    const { controller, detail } = controllerFor({ detail: base, receipt: running });
    const opened: string[] = [];
    await publishMachineInventoryForTest(scope, [
      createMachineFixture({ id: machineId, active: false, activeAt: 1,
        metadata: createMachineMetadataFixture({ displayName: 'Build box' }) }),
    ]);
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={vi.fn()} review={noReview} onOpenReceipt={id => { opened.push(id); }} />);
    const card = 'project-deployments.environment.run';
    try {
      await waitForContent(screen, 'project-deployments.environment.offline');
      expect(screen.findByTestId(card)).not.toBeNull();
      const words = screen.getTextContent();
      expect(words).toMatch(/Build box isn.t answering[\s\S]*Deploying [0-9a-f]{7}/);
      await screen.pressByTestIdAsync(`${card}.receipt`);
      expect(opened).toEqual(['open-deploy']);
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('says jobs and alerts are paused while the controller is offline, and nothing when its presence is unknown', async () => {
    const base = environmentDetailForHome();
    for (const [state, shownNotice] of [['paused', true], ['unknown', false]] as const) {
      const { controller, detail } = controllerFor({ detail: { ...base,
        controller: { machineId: base.environment.controllerMachineId, state } } });
      try {
        const screen = await render(controller, detail);
        await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.serving')).not.toBeNull());
        expect(screen.findByTestId('project-deployments.environment.attention.controllerPaused') !== null).toBe(shownNotice);
      } finally { controller.retire(); }
    }
  });

  it('waits for the runtime Machine name before announcing that it is offline', async () => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { t } = await import('@/text');
    const { controller, detail } = controllerFor({});
    const machineId = detail.targetLinks.find(row =>
      row.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink.machines[0];
    if (!machineId) throw new Error('Expected a single runtime Machine');
    const machine = createMachineFixture({ id: machineId, active: false, activeAt: 1 });
    await publishMachineInventoryForTest(scope, [{ ...machine, metadata: null, availability: undefined }]);
    const screen = await renderScreen(<DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={vi.fn()} review={noReview} onOpenReceipt={() => {}} />);
    const notice = 'project-deployments.environment.offline';
    try {
      await waitForContent(screen, 'project-deployments.environment.serving');
      expect(screen.findByTestId(notice)).toBeNull();
      await act(async () => {
        await publishMachineInventoryForTest(scope, [{ ...machine, metadata: { ...machine.metadata!, displayName: 'Build box' } }]);
      });
      await waitForContent(screen, notice);
      expect(screen.getTextContent()).toContain(t('projects.deployments.machineOffline', { machine: 'Build box' }));
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('says in the Health fact that nothing checks it, with Add a check, and no banner above the deploy card', async () => {
    const base = environmentDetailForHome();
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink.activeDeploymentId!;
    const serving = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'running_unverified' }),
    });
    const { controller, detail } = controllerFor({ detail: { ...base, healthAggregate: {
      v: 1, environmentId: base.environment.id, targetLinkId: base.environment.runtimeTargetLinkId!,
      protection: base.environment.protection, status: 'unknown', n: 1, down: 0, degraded: 0, unknown: 1,
      members: [{ machineId: 'machine-1', roles: ['runtime'], status: 'unknown',
        evidence: [{ role: 'runtime', source: 'native', status: 'unknown', reason: 'running_unverified' }] }],
      affectedMachineIds: [], edgeUnreachable: false, authoritativeRecovery: false,
    } }, receipt: serving });
    const screen = await render(controller, detail);
    try {
      await waitForContent(screen, 'project-deployments.environment.facts.health');
      expect(screen.findByTestId('project-deployments.environment.serving.notice.running_unverified')).toBeNull();
      const { t } = await import('@/text');
      const health = screen.getTextContent();
      expect(health).toContain(t('projects.deployments.monitoring.notChecked'));
      expect(screen.findByTestId('project-deployments.environment.facts.addCheck')).not.toBeNull();
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('shows a reason for Environment and receipt agent actions on a known offline Controller', async () => {
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const runtime = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const previousRuntime = runtime.getAppliedActiveServerSnapshot();
    const previousAvailable = runtime.isAppliedActiveServerRuntimeAvailable();
    const base = environmentDetailForHome();
    const receipt = createDeploymentReceiptDetailV1({
      deployment: createOpenedReceiptHeaderV1({ state: 'failed' }),
    });
    const { controller, detail } = controllerFor({ detail: base, receipt });
    const { t } = await import('@/text');
    const machineId = detail.environment.controllerMachineId;
    runtime.publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
    try {
      await publishMachineInventoryForTest(scope, [createMachineFixture({ id: machineId, active: false, activeAt: 1 })]);
      const overview = await render(controller, detail);
      try {
        await waitForContent(overview, 'investigation.agentActions.unavailable');
        expect(overview.getTextContent()).toContain(t('inbox.work.healthNotice.agentActionsNeedMachine'));
        expect(overview.findByTestId('investigation.agentActions.unavailable-action')?.props.accessibilityLabel)
          .toBe(t('common.retry'));
      } finally { await overview.unmount(); }
      const failed = await renderScreen(<DeploymentReceiptDetail controller={controller}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} environmentName={detail.content.name} demand={shown}
        accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        rollback={null} cancel={null} linkPath={null} readLogs={null} onBack={() => {}} review={noReview} onOpenReceipt={() => {}} />);
      try {
        await waitForContent(failed, 'investigation.agentActions.unavailable');
        // A receipt's controller is evidence, not the viewer's execution placement (2610b176c06): its Agent actions
        // read the viewer's own catalog, so they never follow that Machine's presence.
        expect(failed.getTextContent()).not.toContain(t('inbox.work.healthNotice.agentActionsNeedMachine'));
        expect(failed.getTextContent()).toContain(t('inbox.work.healthNotice.agentActionsUnavailable'));
        expect(failed.findByTestId('project-deployments.receipt.investigate')).toBeNull();
        const retry = 'investigation.agentActions.unavailable-action';
        expect(failed.findByTestId(retry)?.props.accessibilityLabel).toBe(t('common.retry'));
        await failed.pressByTestIdAsync(retry);
        expect(failed.getTextContent()).not.toContain(t('inbox.work.healthNotice.agentActionsNeedMachine'));
        await act(async () => {
          await publishMachineInventoryForTest(scope, [createMachineFixture({ id: machineId, active: true, activeAt: Date.now() })]);
        });
        await waitForHomeGovernance(() => {
          expect(failed.getTextContent()).toContain(t('inbox.work.healthNotice.agentActionsUnavailable'));
          expect(failed.getTextContent()).toContain(t('common.retry'));
        });
      } finally { await failed.unmount(); }
    } finally {
      controller.retire();
      runtime.publishAppliedActiveServerSnapshot(previousRuntime, previousAvailable);
    }
  });

  it.each([
    { page: 'Receipt', state: 'loading', reason: 'agentActionsLoading' },
    { page: 'Receipt', state: 'plugin_action_generation_retired', reason: 'agentActionsUnavailable' },
    { page: 'Receipt', state: 'agent_unavailable', reason: 'agentActionsNeedAgent' },
    { page: 'Receipt', state: 'empty', reason: 'agentActionsNotConfigured' },
    { page: 'Environment', state: 'loading', reason: 'agentActionsLoading' },
    { page: 'Environment', state: 'cold-declarations', reason: 'agentActionsLoading' },
    { page: 'Environment', state: 'contributed_action_unavailable', reason: 'agentActionsUnavailable' },
    { page: 'Environment', state: 'plugin_action_execution_failed', reason: null },
  ] as const)('$page shows a quiet agent catalog $state reason with Retry (a failed receipt holds Investigate instead while it reads)', async ({ page, state, reason }) => {
    const { createDeferred } = await import('@/dev/testkit');
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { TRIAGE_FAILURE_TEST_BINDING } = await import('@/dev/testkit/harness/triageFailureActionBoundary');
    const { createPluginPagePlacementFixture } = await import('@/dev/testkit/fixtures/pluginPageProjectionFixture');
    const { EMPTY_PLUGIN_UI_PROJECTION } = await import('@/sync/domains/plugins/ui/projection');
    const { publishCommittedAppShellPluginUiProjection } = await import('@/components/appShell/plugins/committedPluginUiProjection');
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const runtime = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const { AgentActionButton } = await import('@happier-dev/plugin-ui/components');
    const { t } = await import('@/text');
    const previousRuntime = runtime.getAppliedActiveServerSnapshot();
    const previousAvailable = runtime.isAppliedActiveServerRuntimeAvailable();
    const base = environmentDetailForHome();
    const receipt = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ state: 'failed' }) });
    const { controller, detail } = controllerFor({ detail: base, receipt });
    const machineId = detail.environment.controllerMachineId;
    const placement = createPluginPagePlacementFixture({ pluginId: TRIAGE_FAILURE_TEST_BINDING.pluginId, localId: 'triage', title: 'Triage', targetKind: 'app' });
    let declarationPending = state === 'cold-declarations';
    let publishDeclaration = () => {};
    const unpublish = publishCommittedAppShellPluginUiProjection(() => declarationPending ? null : ({
      ...EMPTY_PLUGIN_UI_PROJECTION,
      surfacePlacementsById: { [placement.id]: { ...placement, failureActions: { action: TRIAGE_FAILURE_TEST_BINDING.action } } },
    }), undefined, listener => { publishDeclaration = listener; return () => {}; }, undefined, undefined, undefined, undefined, undefined, () => declarationPending);
    const heldRead = createDeferred<ActionExecuteResult>();
    const available: ActionExecuteResult = { ok: true, result: { v: 1, kind: 'choices', defaultActionId: 'investigate',
      actions: [{ label: 'Investigate', forSubject: true, selection: { configuredActionId: 'investigate',
        sessionChoice: { kind: 'configured' }, agentChoice: { kind: 'configured' }, delivery: 'configured' } }] } };
    let reads = 0;
    let retry = false;
    contributedFailureRead.answer = async () => {
      reads++;
      if (retry || state === 'cold-declarations') return available;
      if (state === 'loading') return heldRead.promise;
      if (state === 'empty') return { ok: true, result: { v: 1, kind: 'choices', defaultActionId: null, actions: [] } };
      return { ok: false, errorCode: state, error: state };
    };
    runtime.publishAppliedActiveServerSnapshot(getActiveServerSnapshot(), true);
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      await publishMachineInventoryForTest(scope, [createMachineFixture({ id: machineId, active: true, activeAt: Date.now() })]);
      screen = page === 'Environment' ? await render(controller, detail) : await renderScreen(<DeploymentReceiptDetail controller={controller}
        environmentId={detail.environment.id} deploymentId={receipt.deployment.id} environmentName={detail.content.name} demand={shown}
        accountId={scope.accountId} serverId={scope.serverId} phone={false} deploy={null}
        rollback={null} cancel={null} linkPath={null} readLogs={null} onBack={() => {}} review={noReview} onOpenReceipt={() => {}} />);
      const mounted = screen;
      await waitForContent(mounted, page === 'Receipt' ? 'project-deployments.receipt.outcome.failed' : 'project-deployments.environment.menu');
      if (state === 'cold-declarations') {
        expect(mounted.findByTestId('investigation.agentActions.loading')).not.toBeNull();
        expect(mounted.findByTestId('investigation.agentActions.unavailable')).toBeNull();
        expect(reads).toBe(0);
        await act(async () => { declarationPending = false; publishDeclaration(); });
        await waitForHomeGovernance(() => expect(mounted.findAllByType(AgentActionButton)
          .map(button => button.props.title)).toEqual(['Investigate']));
        expect(reads).toBe(1);
        return;
      }
      await waitForHomeGovernance(() => expect(reads).toBeGreaterThan(0));
      if (page === 'Receipt' && state === 'loading') {
        // A failed receipt offers the default record: Investigate keeps its place, pending, while the catalog reads, and
        // no loading line with Retry stands in for it (R10 D7).
        await waitForHomeGovernance(() => expect(mounted.findAllByType(AgentActionButton)
          .map(button => [button.props.title, button.props.pending === true])).toEqual([['Investigate', true]]));
        expect(mounted.findByTestId('investigation.agentActions.loading')).toBeNull();
        await act(async () => { heldRead.resolve(available); });
        await waitForHomeGovernance(() => expect(mounted.findAllByType(AgentActionButton)
          .map(button => [button.props.title, button.props.pending === true])).toEqual([['Investigate', false]]));
        return;
      }
      const line = `investigation.agentActions.${state === 'loading' ? 'loading' : 'unavailable'}`;
      await waitForHomeGovernance(() => {
        expect(mounted.findByTestId(line)).not.toBeNull();
        expect(mounted.getTextContent()).toContain(reason === null
          ? 'The Machine couldn’t run the agent action catalog.' : t(`inbox.work.healthNotice.${reason}`));
        if (state === 'plugin_action_execution_failed') {
          expect(mounted.getTextContent()).not.toContain(state);
          expect(reads).toBe(1);
        }
      });
      expect(mounted.findByTestId(`${line}-action`)?.props.accessibilityLabel).toBe(t('common.retry'));
      expect(mounted.findAllByType(AgentActionButton)).toHaveLength(0);
      expect(mounted.findByTestId('project-deployments.receipt.investigate')).toBeNull();
      retry = true;
      await mounted.pressByTestIdAsync(`${line}-action`);
      await waitForHomeGovernance(() => {
        expect(mounted.findAllByType(AgentActionButton).map(button => [button.props.title, Boolean(button.props.disabled)]))
          .toEqual([['Investigate', false]]);
      });
      expect(mounted.findByTestId(line)).toBeNull();
    } finally {
      heldRead.resolve(available);
      await screen?.unmount();
      contributedFailureRead.answer = null;
      unpublish();
      controller.retire();
      runtime.publishAppliedActiveServerSnapshot(previousRuntime, previousAvailable);
    }
  });

  it('offers Roll back… only when an earlier version served (D11)', async () => {
    const base = environmentDetailForHome();
    const undeployed = environmentDetailForHome({ targetLinks: base.targetLinks.map(link => ({ ...link,
      targetLink: { ...link.targetLink, activeDeploymentId: undefined } })) });
    const { controller: empty } = controllerFor({ detail: undeployed, history: [] });
    try {
      const screen = await render(empty, undeployed);
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.settings');
      expect(screen.findByTestId('project-deployments.environment.menu.history')).toBeNull();
    } finally { empty.retire(); }
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink.activeDeploymentId!;
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'succeeded' }) });
    const earlier = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: 'earlier-good', state: 'running_unverified' }) });
    const { controller, detail } = controllerFor({ detail: base, receipt: serving, history: [serving, earlier] });
    try {
      const screen = await render(controller, detail);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.receipt.row.earlier-good')).not.toBeNull());
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.history');
    } finally { controller.retire(); }
  });

  it('opens and closes the Logs companion from the header ⋯ only while Logs is offered (ruling 11-08 option a)', async () => {
    const base = environmentDetailForHome();
    const unlinked = { ...base, environment: { ...base.environment, runtimeTargetLinkId: undefined }, targetLinks: [] };
    const { controller: none } = controllerFor({ detail: unlinked, history: [] });
    try {
      const screen = await render(none, unlinked);
      await waitForContent(screen, 'project-deployments.environment.menu');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.settings');
      expect(screen.findByTestId('project-deployments.environment.menu.logs')).toBeNull();
    } finally { none.retire(); }
    const servingId = base.targetLinks.find(row => row.targetLink.id === base.environment.runtimeTargetLinkId)!.targetLink.activeDeploymentId!;
    const serving = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({ id: servingId, state: 'succeeded' }) });
    const { controller, detail } = controllerFor({ detail: base, receipt: serving, history: [serving] });
    try {
      const screen = await render(controller, detail);
      await waitForContent(screen, 'project-deployments.environment.menu');
      expect(screen.findByTestId('environment-logs.header')).toBeNull();
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.logs');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.logs');
      await waitForContent(screen, 'environment-logs.header');
      await screen.pressByTestIdAsync('project-deployments.environment.menu');
      await waitForContent(screen, 'project-deployments.environment.menu.logs');
      await screen.pressByTestIdAsync('project-deployments.environment.menu.logs');
      await waitForHomeGovernance(() => expect(screen.findByTestId('environment-logs.header')).toBeNull());
    } finally { controller.retire(); }
  });

  it('lists several servers with a sentence only for the one down and the one joining (Lab 1 A)', async () => {
    const base = environmentDetailForHome();
    const runtimeId = base.environment.runtimeTargetLinkId!;
    const members = [
      { machineId: 'srv-a', installationId: 'inst-a', state: 'active' as const },
      { machineId: 'srv-b', installationId: 'inst-b', state: 'active' as const },
      { machineId: 'srv-c', installationId: 'inst-c', state: 'joining' as const },
    ];
    const detail = { ...base, targetLinks: base.targetLinks.map(link => link.targetLink.id === runtimeId ? { ...link,
      targetLink: { ...link.targetLink, machines: members.map(m => m.machineId), members } } : link),
      healthAggregate: { ...healthOf(base, 'down'), n: 3, down: 1, members: [
        { machineId: 'srv-a', roles: ['runtime' as const], status: 'up' as const, evidence: [{ role: 'runtime' as const, status: 'up' as const, source: 'native' as const }] },
        { machineId: 'srv-b', roles: ['runtime' as const], status: 'down' as const, evidence: [{ role: 'runtime' as const, status: 'down' as const, source: 'native' as const }] },
      ] } };
    const { controller } = controllerFor({ detail });
    try {
      const screen = await render(controller, detail);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.servers')).not.toBeNull());
      const rowText = (id: string) => JSON.stringify(screen.findByTestId(`project-deployments.environment.servers.${id}`)
        ?.findAll(node => typeof node.props.children === 'string').map(node => node.props.children));
      expect(rowText('srv-a')).not.toContain('Down');
      expect(rowText('srv-b')).toContain('Down');
      expect(rowText('srv-c')).toContain('not counted as down');
      expect(screen.getTextContent()).toContain('1 of 3 down');
    } finally { controller.retire(); }
  });

  it('keeps a single-server Environment free of a Servers section', async () => {
    const { controller, detail } = controllerFor({});
    try {
      const screen = await render(controller, detail);
      await waitForHomeGovernance(() => expect(screen.findByTestId('project-deployments.environment.serving')).not.toBeNull());
      expect(screen.findByTestId('project-deployments.environment.servers')).toBeNull();
    } finally { controller.retire(); }
  });
});

describe('passes the selected fleet failure policy and manages runtime membership', () => {
it.each(['rollbackAll', 'keepPartial'] as const)('passes the selected fleet failure policy into the real deploy Action (%s)', async policy => {
  const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
  const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
  const { DeploymentDeployIntentInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentDeployIntentV1');
  const { createDeploymentActions } = await import('./deploymentActions');
  const { ModalProvider } = await import('@/modal');
  const base = environmentDetailForHome();
  const link = base.targetLinks[0]!.targetLink;
  const second = { machineId: 'machine-b', installationId: 'installation-b', state: 'active' as const };
  const fleet = { ...link, machines: [...link.machines, second.machineId], members: [...link.members, second] };
  const { controller, detail } = controllerFor({ detail: { ...base,
    // Fleet policy is independent of repository preparation; this also exercises stored deploys without Open.
    content: { ...base.content, definition: { kind: 'stored', document: 'services:\n  app:\n    image: app:tested\n',
      contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`, profiles: [], services: ['app'] } },
    targetLinks: [{ ...base.targetLinks[0]!, targetLink: fleet }] } });
  await publishMachineInventoryForTest(scope, fleet.members.map(member => createMachineFixture({
    id: member.machineId, installationId: member.installationId, activeAt: Date.now(),
  })));
  // The Action front door resolves the controller independently through the Home metadata boundary.
  homes.answer(scope.serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { body: {
    ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink),
  } });
  const context = await captureLazyActionAccountContext(scope.serverId);
  const received: unknown[] = [];
  await answerExternalActionAccountForHome(homes, scope.serverId, { machineId: detail.environment.controllerMachineId,
    installationId: link.members[0]!.installationId,
    deploymentSource: { id: detail.environment.projectSourceId, revision: 1 },
    actionId: 'deployments.deploy', tokenEpoch: 0, execute: raw => {
      received.push(DeploymentDeployIntentInputV1Schema.parse(raw));
      return { ok: false, error: 'deployment_conflict' };
    } });
  const actions = createDeploymentActions(context.accountLifetime, detail.environment.projectSourceId);
  let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
  try {
    screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={actions.deploy} review={noReview} onOpenReceipt={() => {}} lifetime={context.accountLifetime} /></ModalProvider>);
    await waitForContent(screen, 'project-deployments.environment.servers');
    await screen.pressByTestIdAsync(`project-deployments.environment.failurePolicy:${policy}`);
    await screen.pressByTestIdAsync('project-deployments.environment.deploy');
    await waitForHomeGovernance(() => expect(received, JSON.stringify({ text: screen?.getTextContent(),
      requests: [...new Set(homes.requests.map(request => `${request.method} ${request.path.split('?')[0]}`))],
    })).toContainEqual(expect.objectContaining({
      environmentId: detail.environment.id, targetLinkId: fleet.id, onFailure: policy,
    })));
  } finally { await screen?.unmount(); controller.retire(); context.dispose(); }
});


it('opens fleet membership review from a single serving server without replacing its placement', async () => {
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const { ModalProvider } = await import('@/modal');
  const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
  const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
  const { controller, detail } = controllerFor({});
  const member = detail.targetLinks[0]!.targetLink.members[0]!;
  await publishMachineInventoryForTest(scope, [createMachineFixture({ id: member.machineId,
    installationId: member.installationId, activeAt: Date.now() }), createMachineFixture({ id: 'joining-machine',
    installationId: 'joining-installation', activeAt: Date.now() })]);
  const context = await captureLazyActionAccountContext(scope.serverId);
  let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
  try {
    screen = await renderScreen(<ModalProvider><DeploymentEnvironmentDetail controller={controller}
      environmentId={detail.environment.id} demand={shown} accountId={scope.accountId} serverId={scope.serverId}
      phone={false} deploy={null} review={noReview} onOpenReceipt={() => {}} lifetime={context.accountLifetime}
      destination={{ tab: 'settings', section: 'servers-build' }} /></ModalProvider>);
    await waitForContent(screen, 'project-deployments.environment.settings.servers-build.manage');
    await screen.pressByTestIdAsync('project-deployments.environment.settings.servers-build.manage');
    await waitForContent(screen, 'project-deployments.fleet');
    expect(screen.findByTestId('project-deployments.fleet.add')).not.toBeNull();
    expect(screen.findByTestId('project-deployments.environment.settings.servers-build.ingress')).not.toBeNull();
    expect(screen.findByTestId(`project-deployments.fleet.remove.${member.machineId}`)).not.toBeNull();
    expect(screen.findByTestId('project-deployments.link')).toBeNull();
  } finally { await screen?.unmount(); controller.retire(); context.dispose(); }
});

it('renders the Environment page Server header fact with plain prefix and clickable Machine link (deploy-flow-final-1203 f-g1)', async () => {
  const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
  const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
  const { machinePageHref } = await import('@/components/machines/page/machinePageHref');
  const { controller, detail } = controllerFor({});
  const machineId = detail.targetLinks[0]!.targetLink.members[0]!.machineId;
  await publishMachineInventoryForTest(scope, [
    createMachineFixture({ id: machineId, activeAt: Date.now(), metadata: { displayName: 'vps-1' } as never }),
  ]);
  routerMock.spies.push.mockClear();
  const screen = await renderScreen(
    <DeploymentEnvironmentDetail
      controller={controller}
      environmentId={detail.environment.id}
      demand={shown}
      accountId={scope.accountId}
      serverId={scope.serverId}
      phone={false}
      deploy={null}
      review={noReview}
      onOpenReceipt={() => {}}
      describeMachineCaretaker={(id) => (id === machineId ? 'Happier Cloud' : null)}
    />,
  );
  try {
    const linkTestID = `project-deployments.environment.server.${machineId}`;
    await waitForContent(screen, linkTestID);
    expect(screen.getTextContent()).toContain('Server:');
    expect(screen.getTextContent()).toContain('vps-1 · looked after by Happier Cloud');
    const serverNode = screen.findByTestId(linkTestID)!;
    const pressable = typeof serverNode.props?.onPress === 'function'
      ? serverNode
      : serverNode.findAll((node) => typeof node.props?.onPress === 'function')[0]!;
    await act(async () => {
      pressable.props.onPress();
    });
    expect(routerMock.spies.push).toHaveBeenCalledWith(machinePageHref({
      door: 'rail',
      target: { machineId, serverId: scope.serverId },
    }));
  } finally {
    await screen.unmount();
    controller.retire();
  }
});

it('preserves controllerMachineId: null when opening Use a platform for a Home-hosted Environment (ODEPLOY-FIX-W2C-PLATFORMS)', async () => {
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const { installPortableAccountPluginReleaseForTest } = await import('@/dev/testkit/harness/portableAccountPlugin');
  const { createDeploymentTargetsTestPlugin, DEPLOYMENT_TARGETS_TEST_EXECUTION } = await import('./deploymentPlatformTargetPlugin.testFixture');
  const { DeploymentHostedCredentialField } = await import('./DeploymentHostedCredentialField');
  const { ModalProvider, Modal } = await import('@/modal');
  const authored = createDeploymentTargetsTestPlugin('com.example.hosted-detail-platform', undefined, { emptyChoices: true });
  scope.serverId = await restoreDeploymentPlatformFixtureHome('https://environment-navigation.test', 'srv_environment_navigation');
  const context = await captureLazyActionAccountContext(scope.serverId);
  const installed = await installPortableAccountPluginReleaseForTest({
    manifest: authored.manifest,
    activate: api => authored.activateAccount(api, DEPLOYMENT_TARGETS_TEST_EXECUTION.account),
    accountLifetime: context.accountLifetime,
    publishProjection: true,
  });
  const base = createDeploymentEnvironmentDetailV1({
    environment: createDeploymentEnvironmentHeaderV1({
      serverId: scope.serverId,
      controllerMachineId: null,
      runtimeTargetLinkId: undefined,
    }),
    targetLinks: [],
  });
  const detail = {
    ...base,
    // Created for this platform, not linked yet; the plugin declares another one first.
    content: { ...base.content, definition: { kind: 'repository' as const, ref: 'main' },
      intendedPlatform: { pluginId: 'com.example.hosted-detail-platform', localId: 'beta' } },
  };
  const { controller } = controllerFor({ detail });
  let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
  try {
    screen = await renderScreen(
      <ModalProvider>
        <DeploymentEnvironmentDetail
          controller={controller}
          environmentId={detail.environment.id}
          demand={shown}
          accountId={scope.accountId}
          serverId={scope.serverId}
          phone={false}
          deploy={null}
          disposition={{ deleteEnvironment: vi.fn(), unlink: vi.fn(), teardown: vi.fn(), link: vi.fn(), setBindings: vi.fn() }}
          platformLink={{ checkPlatformTarget: vi.fn(), inspectPlatformTarget: vi.fn(), link: vi.fn() }}
          review={noReview}
          onOpenReceipt={() => {}}
          lifetime={context.accountLifetime}
        />
      </ModalProvider>,
    );
    await waitForContent(screen, 'project-deployments.environment.unavailable.noTarget.action');
    await screen.pressByTestIdAsync('project-deployments.environment.unavailable.noTarget.action');
    await waitForContent(screen, 'project-deployments.platform.choice');
    const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
    expect(screen.findAllByType(DropdownMenu).find(node => node.props.testID === 'project-deployments.platform.choice')!.props.selectedId)
      .toBe('com.example.hosted-detail-platform/beta');
    // Home-hosted Environments (controllerMachineId: null) use a saved Home token and never enable Machine-only Create new.
    expect(screen.findAllByType(DeploymentHostedCredentialField).length).toBeGreaterThan(0);
    expect(screen.findByTestId('project-deployments.platform.mode')).toBeNull();
  } finally {
    await act(async () => Modal.hideAll());
    await screen?.unmount();
    controller.retire();
    installed.dispose();
    context.dispose();
  }
});

it('passes the Environment overflow menu into PageHeader\'s canonical menu slot (ORCH-TOP #4)', async () => {
  const { PageHeader } = await import('@/components/ui/layout/PageHeader');
  const { PageHeaderMenu } = await import('@/components/ui/layout/PageHeaderEntityParts');
  const detail = environmentDetailForHome();
  const { controller } = controllerFor({ detail });
  let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
  try {
    screen = await renderScreen(
      <DeploymentEnvironmentDetail
        controller={controller}
        environmentId={detail.environment.id}
        demand={shown}
        accountId={scope.accountId}
        serverId={scope.serverId}
        phone={false}
        deploy={null}
        review={noReview}
        onOpenReceipt={() => {}}
      />,
    );
    await waitForContent(screen, 'project-deployments.environment.menu');
    const header = screen.findAllByType(PageHeader).find(node => node.props.testID === 'project-deployments.environment.header');
    expect(header).toBeDefined();
    expect(React.isValidElement(header!.props.menu)).toBe(true);
    expect(screen.findAllByType(PageHeaderMenu).find(node => node.props.triggerTestID === 'project-deployments.environment.menu')).toBeDefined();
    expect(header!.findByProps({ triggerTestID: 'project-deployments.environment.menu' })).toBeDefined();
    expect(header!.props.actions).toBeUndefined();
    await screen.pressByTestIdAsync('project-deployments.environment.menu');
    await waitForContent(screen, 'project-deployments.environment.menu.settings');
  } finally {
    await screen?.unmount();
    controller.retire();
  }
});

});
