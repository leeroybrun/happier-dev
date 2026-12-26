import { createHash } from 'node:crypto';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDeploymentReadControllerV1,
  type DeploymentReadTransportV1,
} from '@happier-dev/deployments';
import { createDeploymentEnvironmentDetailV1, createDeploymentTargetLinkHeaderV1, createDeploymentReceiptDetailV1 } from '@happier-dev/deployments/testing/v1';
import {
  createDeploymentEnvironmentHeaderV1,
} from '@happier-dev/protocol/testing/deploymentHeaderFixturesV1';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { ActionOperationSnapshotV1Schema } from '@happier-dev/protocol/actions/operations/v1';
import {
  act,
  standardCleanup,
  waitForTestEvent,
} from '@/dev/testkit';
import { ApprovalTechnicalDetails } from '@/components/approvals/ActionApprovalFieldsCard';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { measureMountedCollections } from '@/dev/testkit/render/renderInCollectionLayout';
import { renderAccountScreen as renderScreen } from '@/dev/testkit/render/renderAccountScreen';
import { initializeRealAppRuntimeForTests } from '@/dev/testkit/harness/realAppRuntimeHarness';
import { answerExternalActionAccountForHome } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import {
  createHomeGovernanceHarness,
  installHomeGovernanceBoundaries,
  waitForHomeGovernance,
} from '@/dev/testkit/harness/homeGovernanceHarness';

vi.mock('react-native', async () => {
  const { createReactNativeWebMock } =
    await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock();
});
vi.mock('react-native-unistyles', async () => {
  const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
  return createUnistylesMock();
});
// Portal measurement and native menu SDKs are browser boundaries; the trigger editor stays real.
vi.mock('@/utils/web/radixCjs', async () => (await import('@/dev/testkit/mocks/radixCjs')).createRadixCjsModuleMock());
vi.mock('@/components/ui/popover', async (importOriginal) => (await import('@/dev/testkit/mocks/popover'))
  .createInlinePopoverModuleMock(importOriginal, { maxHeight: 640, maxWidth: 280, placement: 'bottom' }));
const routerMock = await vi.hoisted(async () => {
  const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
  return createExpoRouterMock();
});
vi.mock('expo-router', () => routerMock.module);
// The exact controller RPC is the network boundary; its protocol reader stays real.
const machineProjectionReplies = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', () => ({
  machineRpcWithServerScope: vi.fn(async (params: { machineId: string; method: string }) => {
    const { RPC_METHODS } = await import('@happier-dev/protocol/rpc');
    if (params.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE
      && machineProjectionReplies.has(params.machineId)) return machineProjectionReplies.get(params.machineId);
    throw new Error('controller_unavailable');
  }),
}));
vi.mock('@/modal', async () => {
  const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
  return createModalModuleMock({ renderCustomModals: true }).module;
});
afterEach(standardCleanup);
afterEach(async () => {
  (await import('./inlineAddDraft')).forgetInlineAddDraftsForTest();
  // The modal presentation boundary outlives individual screen mounts.
  (await import('@/modal')).Modal.hideAll();
  machineProjectionReplies.clear();
  (await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs')).clearDaemonMergedProjectionCacheForTests();
});
// Previews read through the Home's real Action transport; the harness owns only its HTTP boundary.
const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
const { captureLazyActionAccountContext } = await import(
  '@/sync/ops/actions/actionAccountContext'
);

const { DeploymentEnvironmentDetail } =
  await import('./DeploymentEnvironmentDetail');
const { invokeScopeAction } = await import('@/sync/ops/actions/scopeActionFamily');
// The app shell's provider owns the column Action; the test mounts the same one around the page.
const { PresentedDetailNavigationProvider } = await import('@/components/appShell/rightSidebar/usePresentedDetailNavigation');
const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
afterEach(() => actionOperationStore.reset());

const scope = {
  serverId: 'home',
  accountId: 'account-owner',
  projectSourceId: 'source-app',
};
const shown = { mounted: true, visible: true, focused: true };
const noReview = { pendingId: null, request: () => {}, open: () => {} };
type Detail = ReturnType<typeof createDeploymentEnvironmentDetailV1>;
type Transport = Partial<DeploymentReadTransportV1>;

it('detail-navigation.T1/T6 Environment exposes its six canonical pages and selects once without acquiring secrets or deploying', async () => {
  const { DEPLOYMENT_ENVIRONMENT_TABS_V1 } = await import('@happier-dev/deployments');
  const navigate = vi.fn();
  const deploy = vi.fn();
  const reads = vi.fn(async () => ({ ok: true as const, value: createDeploymentEnvironmentDetailV1() }));
  const { screen, controller, settle } = await renderTab('variables', createDeploymentEnvironmentDetailV1(),
    { readEnvironment: reads }, { onNavigate: navigate, deploy });
  try {
    expect(await settle('project-deployments.environment')).not.toBeNull();
    const before = reads.mock.calls.length;
    const requestsBefore = homes.requests.length;
    expect(await invokeScopeAction('shell.column.get', { column: 'main' })).toMatchObject({
      activeTab: 'variables', tabs: [...DEPLOYMENT_ENVIRONMENT_TABS_V1],
      items: expect.arrayContaining([{ id: 'variables', label: expect.any(String), available: true, pageKind: 'environment', placement: 'pinned' }]),
    });
    await invokeScopeAction('shell.column.set', { column: 'main', visible: true, tab: 'variables' });
    expect(navigate).not.toHaveBeenCalled();
    await invokeScopeAction('shell.column.set', { column: 'main', visible: true, tab: 'settings' });
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ tab: 'settings', section: null });
    expect(reads).toHaveBeenCalledTimes(before);
    expect(homes.requests).toHaveLength(requestsBefore);
    expect(deploy).not.toHaveBeenCalled();
  } finally { await screen.unmount(); controller.retire(); }
});

function domain(
  id: string,
  hostname: string,
  state: 'active' | 'failed' | 'removing' | 'pending',
  target: Record<string, unknown> = {},
) {
  return {
    domain: {
      v: 1 as const,
      id,
      environmentId: 'environment-staging',
      targetLinkId: 'target-a',
      revision: 1,
      state,
      contentArtifactId: `content-${id}`,
      contentHeaderVersion: 1,
      contentBodyVersion: 1,
      createdByAccountId: 'account-owner',
      createdAtMs: 1,
      updatedAtMs: 1,
    },
    title: hostname,
    content: {
      hostname,
      target: { service: 'web', containerPort: 3000, ...target },
      healthCheck: { path: '/', expectStatus: 200 },
    },
  };
}

/** The network boundary only; the shared controller, tab hooks and page composition run for real. */
/** An Environment whose stored template runs one PostgreSQL database, the thing Backups copies. */
function withDatabase(detail: ReturnType<typeof createDeploymentEnvironmentDetailV1>) {
  return { ...detail, content: { ...detail.content, template: {
    templateRef: { sourceId: 'apps', itemId: 'postgres', version: '17', ref: { kind: 'content' as const, digest: `sha256:${'a'.repeat(64)}` } },
    definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}` },
    services: ['postgres'], data: [{ engine: 'postgres' as const, version: '17', service: 'postgres', port: 5432 }],
  } } } as ReturnType<typeof createDeploymentEnvironmentDetailV1>;
}

async function publishBundledBackupDestination(account: Awaited<ReturnType<typeof captureLazyActionAccountContext>>, machineId: string) {
  const { PLUGIN_MANIFEST } = await import('../../../../../../packages/plugins/backup-destinations/src/manifest');
  const { BackupDestinationContributionV1Schema } = await import('@happier-dev/protocol/plugins/contributions/backupDestinations');
  const definition = BackupDestinationContributionV1Schema.parse(PLUGIN_MANIFEST.contributes.backupDestinations?.find(row => row.id === 's3'));
  const destination = { id: `${PLUGIN_MANIFEST.id}/${definition.id}`, pluginId: PLUGIN_MANIFEST.id,
    pluginVersion: PLUGIN_MANIFEST.version, definition };
  const { DaemonContributionRegistryProjectionDescribeResponseSchema } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
  machineProjectionReplies.set(machineId,
    DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1, projection: { v: 2, generation: 1,
      familiesById: { backupDestinations: { family: 'backupDestinations', entriesById: { [destination.id]: destination } } } } }));
  const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
  const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
  const { storage } = await import('@/sync/domains/state/storageStore');
  storage.setState({ endpointStatus: 'online' });
  await publishMachineInventoryForTest(account.accountLifetime.scope, [createMachineFixture({
    id: machineId, active: true, activeAt: Date.now(), daemonStateVersion: 1 })]);
  return destination;
}

async function renderTab(
  tab: string,
  detail: Detail,
  transport: Transport = {},
  extra: Record<string, unknown> = {},
) {
  const receipt = createDeploymentReceiptDetailV1();
  const controller = createDeploymentReadControllerV1({
    scope: { ...scope, serverId: detail.environment.serverId,
      accountId: typeof extra.accountId === 'string' ? extra.accountId : scope.accountId },
    transport: {
      listEnvironments: async () => ({
        ok: true,
        value: { items: [], nextCursor: null },
      }),
      readEnvironment: async () => ({ ok: true, value: detail }),
      listHistory: async () => ({
        ok: true,
        value: { ok: true, items: [], nextCursor: null },
      }),
      readReceipt: async () => ({ ok: true, value: receipt }),
      ...transport,
    },
  });
  // A test that needs contributed plugin families (backup destinations) supplies the projection it would read.
  const { pluginUiProjection, ...detailProps } = extra as Record<string, unknown> & Readonly<{
    pluginUiProjection?: Readonly<{ value: object; serverId: string; accountLifetime: unknown }>;
  }>;
  const { AppShellPluginUiProjectionValueProvider } = await import('@/components/appShell/plugins/AppShellPluginUiProjection');
  // Sheets the page opens (Backups setup) render through the canonical modal testkit host.
  const { ModalProvider } = await import('@/modal');
  const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
  const { AccountNoticeInvestigationBoundary } = await import('@/hooks/inbox/AccountNoticeInvestigationProvider');
  const page = (selectedTab: string, demand = shown) => (
    <ModalProvider>
    <PresentedDetailNavigationProvider>
      <DeploymentEnvironmentDetail
        controller={controller}
        environmentId={detail.environment.id}
        demand={demand}
        accountId="account-owner"
        serverId="home"
        phone={false}
        deploy={null}
        review={noReview}
        onOpenReceipt={() => {}}
        destination={{ tab: selectedTab as never, section: null }}
        {...detailProps}
      />
    </PresentedDetailNavigationProvider>
    </ModalProvider>
  );
  const element = (selectedTab: string, demand = shown) => pluginUiProjection ? (
    <AppShellPluginUiProjectionValueProvider value={{ pluginUiProjection: pluginUiProjection.value as never,
      pluginBrowserProjection: null, phase: 'current', interactionEnabled: true, machineId: null,
      serverId: pluginUiProjection.serverId, platform: 'web', accountLifetime: pluginUiProjection.accountLifetime as never,
      clientExecutableActivation: { status: 'ready' }, reloadClientExecutables: () => {},
      reloadConnectedAccountProjection: () => {} }}>
      {page(selectedTab, demand)}
    </AppShellPluginUiProjectionValueProvider>
  ) : page(selectedTab, demand);
  const screen = await renderScreen(element(tab));
  // Bounded, so a row that never renders fails its assertion instead of hanging the file.
  const settle = async (testID: string) => {
    await act(async () => {
      await Promise.race([
        waitForTestEvent(
          screen.subscribe,
          () => screen.findByTestId(testID),
          (node) => node !== null,
        ),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    });
    return screen.findByTestId(testID);
  };
  return { screen, controller, settle, updateTab: (next: string, demand = shown) => screen.update(
    <AppPaneProvider><AccountNoticeInvestigationBoundary>{element(next, demand)}</AccountNoticeInvestigationBoundary></AppPaneProvider>,
  ) };
}

describe('Environment → Domains', () => {
  it('leads with the missing Cloudflare connection before asking for a Tunnel hostname', async () => {
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { profileDefaults } = await import('@/sync/domains/profiles/profile');
    const previous = storage.getState();
    storage.setState({ profileScope: scope, profile: { ...profileDefaults, id: scope.accountId, connectedAccountsV4: [] } });
    const base = createDeploymentEnvironmentDetailV1();
    const detail = { ...base, content: { ...base.content, ingress: undefined } };
    const { screen, controller, settle } = await renderTab('domains', detail,
      { listDomains: async () => ({ ok: true, value: { items: [], nextCursor: null } }) },
      { domainActions: { addDomain: vi.fn(), inspectPlatformTarget: vi.fn(), verifyDomain: vi.fn(), removeDomain: vi.fn() } });
    const id = 'project-deployments.environment.domains.add';
    try {
      expect(await settle(id)).not.toBeNull();
      await screen.pressByTestIdAsync(id);
      await screen.pressByTestIdAsync(`${id}.ingress.mode:cloudflare`);
      expect(await settle(`${id}.ingress.connect.add`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.save`)?.props.accessibilityState?.disabled).toBe(true);
      expect(screen.findByTestId(`${id}.needs`)).toBeNull();
    } finally {
      await screen.unmount();
      controller.retire();
      storage.setState({ profileScope: previous.profileScope, profile: previous.profile });
    }
  });

  it('shows missing recorded ingress and leaves automatic placement to the Domain owner', async () => {
    const base = createDeploymentEnvironmentDetailV1();
    const detail = { ...base, content: { ...base.content, ingress: undefined } };
    const addDomain = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id,
      revision: detail.environment.revision + 1, domain: domain('new', 'docs.happier.dev', 'pending').domain }));
    const { screen, controller, settle } = await renderTab('domains', detail,
      { listDomains: async () => ({ ok: true, value: { items: [], nextCursor: null } }) },
      { domainActions: { addDomain, inspectPlatformTarget: vi.fn(), verifyDomain: vi.fn(), removeDomain: vi.fn() } });
    const id = 'project-deployments.environment.domains.add';
    try {
      expect(await settle(id)).not.toBeNull();
      await screen.pressByTestIdAsync(id);
      // The choice names the place visitors reach (PAGE-ACCEPT-85 D3); no topology paragraph above it.
      expect(screen.findByTestId(`${id}.ingress.notRecorded`)).toBeNull();
      await act(async () => {
        screen.changeTextByTestId(`${id}.host`, 'docs.happier.dev');
        screen.changeTextByTestId(`${id}.service`, 'web');
        screen.changeTextByTestId(`${id}.port`, '3000');
      });
      await screen.pressByTestIdAsync(`${id}.ingress.mode:cloudflare`);
      await screen.pressByTestIdAsync(`${id}.save`);
      expect(addDomain).not.toHaveBeenCalled();
      await screen.pressByTestIdAsync(`${id}.ingress.mode:environment`);
      await screen.pressByTestIdAsync(`${id}.save`);
      expect(addDomain).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: {
        hostname: 'docs.happier.dev', target: { service: 'web', containerPort: 3000 },
      } }), { confirmed: true });
    } finally { await screen.unmount(); controller.retire(); }
  });
  it.each((['provider', 'admission'] as const).flatMap(boundary =>
    (['zones', 'tunnels'] as const).map(kind => ({ boundary, kind }))))(
    'shows the $kind owner cause and remedy after a $boundary refusal', async ({ boundary, kind }) => {
    const base = createDeploymentEnvironmentDetailV1();
    const detail = { ...base, content: { ...base.content, ingress: { kind: 'cloudflareTunnel' as const } } };
    const credentialRef = { service: { pluginId: 'happier.deploy.cloudflare', localId: 'cloudflare' }, accountId: 'work' };
    const reason = boundary === 'provider' ? 'network_unavailable' : 'credential_unavailable';
    const recovery = { requiredFact: boundary === 'provider' ? 'cloudflareConnection' : 'connectedAccountCredential',
      remedy: boundary === 'provider'
        ? 'The Cloudflare request could not reach the provider. Restore the connection and find zones again.'
        : 'The selected connection has no usable credential. Reconnect it before finding zones.' };
    const inspectPlatformTarget = vi.fn(async (_action: string, input: Record<string, unknown>) =>
      kind === 'tunnels' && input.zoneId === undefined
      ? { ok: true as const, value: { kind: 'ready', zones: [{ zoneId: 'zone', name: 'happier.dev' }], options: [] } }
      : boundary === 'provider'
      ? { ok: true as const, value: { kind: 'unavailable', options: [], reason, ...recovery } }
      : { ok: false as const, code: reason, details: recovery,
          failureCause: { phase: 'execution_authorization', errorClass: 'Error' as const,
            errorCode: 'credential_unavailable', httpStatus: null } });
    const addDomain = vi.fn();
    const { screen, controller, settle } = await renderTab('domains', detail,
      { listDomains: async () => ({ ok: true, value: { items: [], nextCursor: null } }) },
      { domainActions: { addDomain, inspectPlatformTarget, verifyDomain: vi.fn(), removeDomain: vi.fn() } });
    const id = 'project-deployments.environment.domains.add';
    try {
      expect(await settle(id)).not.toBeNull();
      await screen.pressByTestIdAsync(id);
      const { ConnectedAccountPurposeTargetChooser } = await import('@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser');
      await act(async () => {
        screen.changeTextByTestId(`${id}.host`, 'docs.happier.dev');
        screen.findAllByType(ConnectedAccountPurposeTargetChooser)[0]!.props.onChange({ kind: 'account', account: credentialRef }, null);
      });
      expect(inspectPlatformTarget).not.toHaveBeenCalled();
      await screen.pressByTestIdAsync(`${id}.ingress.zones.read`);
      if (kind === 'tunnels') await screen.pressByTestIdAsync(`${id}.ingress.read`);
      const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
      const failure = screen.findAllByType(SurfaceStateCard).find(node => node.props.testID === `${id}.ingress.${kind}.error`);
      expect(failure?.props).toMatchObject({ title: recovery.remedy, diagnosticCode: reason });
      expect(screen.findByTestId(`${id}.ingress.zoneId`)).toBeNull();
      expect(addDomain).not.toHaveBeenCalled();
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each([1, 2, 0, 'unavailable'] as const)('requires the named ingress choice and preserves it in Add (%s eligible)', async count => {
    const base = createDeploymentEnvironmentDetailV1();
    const detail = { ...base, content: { ...base.content, ingress: { kind: 'cloudflareTunnel' as const } } };
    const link = detail.targetLinks[0]!.targetLink;
    const credentialRef = { service: { pluginId: 'happier.deploy.cloudflare', localId: 'cloudflare' },
      accountId: 'work' };
    const selection = (tunnelId: string, hostname: string) => ({ provider: { kind: 'builtin' as const, id: 'cloudflareNamed' },
      config: { hostname, controller: { accountId: 'cf-account', zoneId: 'cf-zone',
        connector: { imageRef: 'cloudflare/cloudflared:2026.10', version: '2026.10' },
        tunnel: { kind: 'adopt', tunnelId, name: tunnelId }, owned: [], dnsOwnership: [] } },
      credentialRefs: [{ purpose: 'tunnel.manage', credentialRef: { kind: 'connectedAccount' as const, account: credentialRef } }] });
    const existing = domain('existing', 'old.happier.dev', 'active');
    const options = typeof count === 'number' ? Array.from({ length: count }, (_, i) => ({
      label: `Tunnel ${i}`, selection: selection(`tunnel-${i}`, 'docs.happier.dev'),
    })) : [];
    const inspectPlatformTarget = vi.fn(async (_action: string, input: Record<string, unknown>) => ({ ok: true as const,
      value: input.zoneId === undefined
        ? { kind: 'unavailable', options: [], reason: 'zone_list_unavailable', connectorDiscovery: { kind: 'unavailable', reason: 'connector_discovery_unavailable' } }
        : count === 'unavailable'
          ? { kind: 'unavailable', options: [], reason: 'denied', connectorDiscovery: { kind: 'unavailable', reason: 'connector_discovery_unavailable' } }
          : { kind: 'ready', options, connectorDiscovery: { kind: 'unavailable', reason: 'connector_discovery_unavailable' } } }));
    const addDomain = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id,
      revision: detail.environment.revision + 1, domain: domain('new', 'docs.happier.dev', 'pending').domain }));
    const { screen, controller, settle } = await renderTab('domains', detail,
      { listDomains: async () => ({ ok: true, value: { items: [existing], nextCursor: null } }) },
      { domainActions: { addDomain, inspectPlatformTarget, verifyDomain: vi.fn(), removeDomain: vi.fn() } });
    const id = 'project-deployments.environment.domains.add';
    try {
      expect(await settle(`${id}`)).not.toBeNull();
      expect(inspectPlatformTarget).not.toHaveBeenCalled();
      await screen.pressByTestIdAsync(id);
      const { ConnectedAccountPurposeTargetChooser } = await import('@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser');
      await act(async () => {
        screen.changeTextByTestId(`${id}.host`, 'docs.happier.dev');
        screen.changeTextByTestId(`${id}.service`, 'web');
        screen.changeTextByTestId(`${id}.port`, '3000');
        const chooser = screen.findAllByType(ConnectedAccountPurposeTargetChooser)[0];
        chooser?.props.onChange({ kind: 'account', account: credentialRef }, null);
      });
      await screen.pressByTestIdAsync(`${id}.advanced.header`);
      await act(async () => {
        for (const [field, value] of Object.entries({ accountId: 'cf-account',
          imageRef: 'cloudflare/cloudflared:2026.10', version: '2026.10' })) {
          const input = screen.findByTestId(`${id}.ingress.${field}`);
          if (input) screen.changeTextByTestId(`${id}.ingress.${field}`, value);
        }
      });
      await screen.pressByTestIdAsync(`${id}.save`);
      expect(addDomain).not.toHaveBeenCalled();
      expect(inspectPlatformTarget).not.toHaveBeenCalled();
      await screen.pressByTestIdAsync(`${id}.ingress.zones.read`);
      expect(inspectPlatformTarget).toHaveBeenNthCalledWith(1,
        'happier.deploy.cloudflare/actions/cloudflare-named/selections-read',
        { credentialRef, accountId: 'cf-account', hostname: 'docs.happier.dev',
          connector: { imageRef: 'cloudflare/cloudflared:2026.10', version: '2026.10' } }, { signal: expect.any(AbortSignal) });
      expect(screen.findByTestId(`${id}.ingress.zoneId`)).not.toBeNull();
      await act(async () => screen.changeTextByTestId(`${id}.ingress.zoneId`, 'cf-zone'));
      expect(screen.findByTestId(`${id}.ingress.read`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.ingress.read`);
      expect(inspectPlatformTarget).toHaveBeenNthCalledWith(2,
        'happier.deploy.cloudflare/actions/cloudflare-named/selections-read',
        { credentialRef, accountId: 'cf-account', zoneId: 'cf-zone', hostname: 'docs.happier.dev',
          connector: { imageRef: 'cloudflare/cloudflared:2026.10', version: '2026.10' } }, { signal: expect.any(AbortSignal) });
      if (count === 2) {
        await screen.pressByTestIdAsync(`${id}.save`);
        expect(addDomain).not.toHaveBeenCalled();
        const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
        const picker = screen.findAllByType(DropdownMenu).find(node => node.props.testID === `${id}.ingress.tunnel`)!;
        await act(async () => picker.props.onSelect('1'));
      }
      if (count === 1) {
        await act(async () => screen.changeTextByTestId(`${id}.host`, 'changed.happier.dev'));
        await screen.pressByTestIdAsync(`${id}.save`);
        expect(addDomain).not.toHaveBeenCalled();
        await act(async () => screen.changeTextByTestId(`${id}.host`, 'docs.happier.dev'));
      }
      await screen.pressByTestIdAsync(`${id}.save`);
      if (count === 0 || count === 'unavailable') {
        expect(addDomain).not.toHaveBeenCalled();
        expect(screen.findByTestId(`${id}.host`)?.props.value).toBe('docs.happier.dev');
      } else {
        expect(addDomain).toHaveBeenCalledExactlyOnceWith({ environmentId: detail.environment.id,
          expectedRevision: detail.environment.revision, targetLinkId: link.id, expectedTargetLinkRevision: link.revision,
          content: { hostname: 'docs.happier.dev', target: { service: 'web', containerPort: 3000 },
            ingress: options[count === 2 ? 1 : 0]!.selection } }, { confirmed: true });
      }
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each([1, 2, 0])('uses listed zones and prefills only a unique zone (%s zones)', async count => {
    const base = createDeploymentEnvironmentDetailV1();
    const detail = { ...base, content: { ...base.content, ingress: { kind: 'cloudflareTunnel' as const } } };
    const credentialRef = { service: { pluginId: 'happier.deploy.cloudflare', localId: 'cloudflare' }, accountId: 'work' };
    const zones = Array.from({ length: count }, (_, index) => ({ zoneId: `zone-${index}`, name: `zone-${index}.dev` }));
    const defaults = { accountId: 'cf-account', connector: { imageRef: 'cloudflare/cloudflared:2026.10.0', version: '2026.10.0' } };
    const ingress = { provider: { kind: 'builtin', id: 'cloudflareNamed' },
      config: { hostname: 'docs.happier.dev', controller: { accountId: 'cf-account', zoneId: `zone-${count === 2 ? 1 : 0}`,
        connector: defaults.connector,
        tunnel: { kind: 'adopt', tunnelId: 'tunnel-0', name: 'Tunnel' }, owned: [], dnsOwnership: [] } },
      credentialRefs: [{ purpose: 'tunnel.manage', credentialRef: { kind: 'connectedAccount', account: credentialRef } }] };
    const inspectPlatformTarget = vi.fn(async (_action: string, input: Record<string, unknown>) => ({ ok: true as const,
      value: input.zoneId === undefined ? { kind: 'ready', defaults, zones, options: [],
        connectorDiscovery: { kind: 'unavailable', reason: 'connector_discovery_unavailable' } }
        : { kind: 'ready', defaults, options: [{ label: 'Tunnel', selection: ingress }],
          connectorDiscovery: { kind: 'unavailable', reason: 'connector_discovery_unavailable' } } }));
    const addDomain = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id,
      revision: detail.environment.revision + 1, domain: domain('new', 'docs.happier.dev', 'pending').domain }));
    const { screen, controller, settle } = await renderTab('domains', detail,
      { listDomains: async () => ({ ok: true, value: { items: [], nextCursor: null } }) },
      { domainActions: { addDomain, inspectPlatformTarget, verifyDomain: vi.fn(), removeDomain: vi.fn() } });
    const id = 'project-deployments.environment.domains.add';
    try {
      expect(await settle(id)).not.toBeNull();
      await screen.pressByTestIdAsync(id);
      const { ConnectedAccountPurposeTargetChooser } = await import('@/components/settings/connectedServices/account/ConnectedAccountPurposeTargetChooser');
      await act(async () => {
        screen.changeTextByTestId(`${id}.host`, 'docs.happier.dev');
        screen.changeTextByTestId(`${id}.service`, 'web');
        screen.changeTextByTestId(`${id}.port`, '3000');
        screen.findAllByType(ConnectedAccountPurposeTargetChooser)[0]!.props.onChange({ kind: 'account', account: credentialRef }, null);
      });
      expect(screen.findByTestId(`${id}.ingress.accountId`)).toBeNull();
      expect(screen.findByTestId(`${id}.ingress.imageRef`)).toBeNull();
      expect(screen.findByTestId(`${id}.ingress.version`)).toBeNull();
      await screen.pressByTestIdAsync(`${id}.ingress.zones.read`);
      expect(inspectPlatformTarget).toHaveBeenNthCalledWith(1,
        'happier.deploy.cloudflare/actions/cloudflare-named/selections-read',
        { credentialRef, hostname: 'docs.happier.dev' }, { signal: expect.any(AbortSignal) });
      expect(inspectPlatformTarget).toHaveBeenCalledTimes(count === 1 ? 2 : 1);
      expect(screen.findByTestId(`${id}.ingress.zoneId`)).toBeNull();
      if (count === 1) {
        await screen.pressByTestIdAsync(`${id}.advanced.header`);
        expect(screen.findByTestId(`${id}.ingress.accountId`)?.props.value).toBe(defaults.accountId);
        expect(screen.findByTestId(`${id}.ingress.imageRef`)?.props.value).toBe(defaults.connector.imageRef);
        expect(screen.findByTestId(`${id}.ingress.version`)?.props.value).toBe(defaults.connector.version);
        await screen.pressByTestIdAsync(`${id}.advanced.header`);
      }
      if (count !== 1) {
        expect(screen.findByTestId(`${id}.ingress.read`)).toBeNull();
        await screen.pressByTestIdAsync(`${id}.save`);
        expect(addDomain).not.toHaveBeenCalled();
      }
      if (count === 0) return;
      if (count === 2) {
        const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
        const zonePicker = screen.findAllByType(DropdownMenu).find(node => node.props.testID === `${id}.ingress.zone`)!;
        await act(async () => zonePicker.props.onSelect('zone-1'));
        await screen.pressByTestIdAsync(`${id}.ingress.read`);
      }
      expect(inspectPlatformTarget).toHaveBeenCalledTimes(2);
      expect(inspectPlatformTarget).toHaveBeenLastCalledWith(
        'happier.deploy.cloudflare/actions/cloudflare-named/selections-read', expect.objectContaining({ zoneId: `zone-${count === 2 ? 1 : 0}` }), { signal: expect.any(AbortSignal) });
      await screen.pressByTestIdAsync(`${id}.save`);
      expect(addDomain).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: expect.objectContaining({ ingress }) }), { confirmed: true });
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each(['empty', 'partial', 'denied'] as const)('keeps the Domains read state truthful while Add is open (%s)', async state => {
    const id = 'project-deployments.environment.domains';
    const { screen, controller, settle } = await renderTab('domains', createDeploymentEnvironmentDetailV1(), {
      listDomains: async () => state === 'denied'
        ? { ok: false, failure: { code: 'deployment_access_denied', retryable: false } }
        : { ok: true, value: { items: [], nextCursor: null, coverage: state === 'partial' ? 'partial' : 'complete' } },
    }, { domainActions: { addDomain: vi.fn(), verifyDomain: vi.fn(), removeDomain: vi.fn() } });
    const readState = state === 'partial' ? 'error' : state;
    try {
      expect(await settle(`${id}.${readState}`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.add`);
      expect(screen.findByTestId(`${id}.add.host`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.empty`)).toBeNull();
      if (state !== 'empty') expect(screen.findByTestId(`${id}.${readState}`)).not.toBeNull();
      if (state === 'partial') expect(screen.findAllByType(ApprovalTechnicalDetails)).toHaveLength(1);
      if (state === 'denied') expect(screen.findAllByType(SurfaceStateCard)
        .find(node => node.props.testID === `${id}.denied`)?.props.diagnosticCode).toBe('deployment_access_denied');
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('restores an Add draft on the same Account and keeps it out of another Account on the same Home', async () => {
    const id = 'project-deployments.environment.domains';
    const detail = createDeploymentEnvironmentDetailV1();
    const actions = { addDomain: vi.fn(), verifyDomain: vi.fn(), removeDomain: vi.fn() };
    const mount = (accountId: string) => renderTab('domains', detail, {
      listDomains: async () => ({ ok: true, value: { items: [], nextCursor: null } }),
    }, { accountId, domainActions: actions });
    const original = await mount(scope.accountId);
    try {
      expect(await original.settle(`${id}.add`)).not.toBeNull();
      await original.screen.pressByTestIdAsync(`${id}.add`);
      await act(async () => original.screen.changeTextByTestId(`${id}.add.host`, 'draft.happier.dev'));
    } finally { await original.screen.unmount(); original.controller.retire(); }

    const other = await mount('another-account');
    try {
      expect(await other.settle(id)).not.toBeNull();
      expect(other.screen.findByTestId(`${id}.add`)).not.toBeNull();
      expect(other.screen.findByTestId(`${id}.add.host`)).toBeNull();
    } finally { await other.screen.unmount(); other.controller.retire(); }

    const reopened = await mount(scope.accountId);
    try {
      expect((await reopened.settle(`${id}.add.host`))?.props.value).toBe('draft.happier.dev');
    } finally { await reopened.screen.unmount(); reopened.controller.retire(); }
  });

  it.each([true, false])('shows partial Domain coverage with retained rows=%s instead of absence', async populated => {
    const { screen, controller, settle } = await renderTab('domains', createDeploymentEnvironmentDetailV1(), {
      listDomains: async () => ({ ok: true, value: { items: populated ? [domain('d1', 'api.happier.dev', 'active')] : [],
        nextCursor: null, coverage: 'partial' } }),
    });
    const id = 'project-deployments.environment.domains';
    try {
      expect(await settle(`${id}.error`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.empty`)).toBeNull();
      if (populated) expect(screen.findByTestId(`${id}.d1`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.error.retry`)).not.toBeNull();
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each([true, false])('shows incomplete history alongside retained receipts=%s', async populated => {
    const receipt = createDeploymentReceiptDetailV1();
    const { screen, controller, settle } = await renderTab('history', createDeploymentEnvironmentDetailV1(), {
      listHistory: async () => ({ ok: true, value: { ok: true, items: populated ? [receipt.deployment] : [],
        nextCursor: null, coverage: 'partial' } }),
    });
    try {
      expect(await settle('project-deployments.environment.history.error')).not.toBeNull();
      if (populated) expect(screen.findByTestId(`project-deployments.receipt.row.${receipt.deployment.id}`)).not.toBeNull();
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('adds, verifies a pending DNS attachment and removes an address through the same Domain Actions an agent calls', async () => {
    const base = createDeploymentEnvironmentDetailV1();
    const detail = { ...base, content: { ...base.content, ingress: { kind: 'edgeCaddy' as const, edgeMachineId: 'controller-machine' } } };
    const link = detail.targetLinks[0]!.targetLink;
    const ok = (revision: number, id: string) => ({ ok: true as const, environmentId: detail.environment.id, revision,
      domain: domain(id, 'x', 'active').domain });
    const addDomain = vi.fn(async (_input: unknown) => ok(detail.environment.revision + 1, 'new'));
    const verifyDomain = vi.fn(async (_input: unknown) => ok(detail.environment.revision, 'd1'));
    const removeDomain = vi.fn(async (_input: unknown) => ok(detail.environment.revision + 1, 'd1'));
    const { screen, controller, settle } = await renderTab('domains', detail, {
      listDomains: async () => ({ ok: true, value: { items: [domain('d1', 'api.happier.dev', 'pending')], nextCursor: null } }),
    }, { domainActions: { addDomain, verifyDomain, removeDomain } });
    const id = 'project-deployments.environment.domains';
    try {
      expect(await settle(`${id}.d1`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.add`);
      expect(await settle(`${id}.add.host`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.add.advanced.header`);
      await act(async () => {
        screen.changeTextByTestId(`${id}.add.host`, 'Docs.Happier.dev');
        screen.changeTextByTestId(`${id}.add.service`, 'web');
        screen.changeTextByTestId(`${id}.add.port`, '3000');
        screen.changeTextByTestId(`${id}.add.path`, '/docs');
      });
      await screen.pressByTestIdAsync(`${id}.add.save`);
      expect(addDomain).toHaveBeenCalledExactlyOnceWith({
        environmentId: detail.environment.id, expectedRevision: detail.environment.revision,
        targetLinkId: link.id, expectedTargetLinkRevision: link.revision,
        content: { hostname: 'docs.happier.dev', target: { service: 'web', containerPort: 3000, path: '/docs' } },
      }, { confirmed: true });
      // A settled add closes the form and gives the section its Add button back.
      expect(await settle(`${id}.add`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.add.host`)).toBeNull();
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      const rowMenu = () => screen.findAllByType(DropdownMenu).find((node) => node.props.popoverAccessibilityLabel === 'api.happier.dev');
      expect(rowMenu()?.props.items.map((item: { id: string }) => item.id)).toEqual(['verify', 'remove']);
      await act(async () => rowMenu()!.props.onSelect('verify'));
      expect(verifyDomain).toHaveBeenCalledExactlyOnceWith({ environmentId: detail.environment.id, domainId: 'd1',
        expectedRevision: detail.environment.revision, expectedDomainRevision: 1 });
      expect(await settle(`${id}.d1.menu`)).not.toBeNull();
      const { Modal } = await import('@/modal');
      const confirm = vi.mocked(Modal.confirm);
      confirm.mockClear();
      confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      await act(async () => rowMenu()!.props.onSelect('remove'));
      expect(confirm).toHaveBeenCalledExactlyOnceWith('Remove domain', 'api.happier.dev',
        { confirmText: 'Remove', destructive: true });
      expect(removeDomain).not.toHaveBeenCalled();
      await act(async () => rowMenu()!.props.onSelect('remove'));
      expect(removeDomain).toHaveBeenCalledExactlyOnceWith({ environmentId: detail.environment.id, domainId: 'd1',
        expectedRevision: detail.environment.revision, expectedDomainRevision: 1 }, { confirmed: true });
    } finally {
      await screen.unmount();
      controller.retire();
    }
  });

  it('says beside a finished removal that the firewall still lets a port through', async () => {
    const detail = createDeploymentEnvironmentDetailV1();
    const removeDomain = vi.fn(async (_input: unknown) => ({ ok: true as const, environmentId: detail.environment.id,
      revision: detail.environment.revision + 1, domain: domain('d1', 'x', 'active').domain,
      nativeCleanupWarnings: [{ machineId: 'machine-a', code: 'firewall_permit_removal_failed' as const }] }));
    const { screen, controller, settle } = await renderTab('domains', detail, {
      listDomains: async () => ({ ok: true, value: { items: [domain('d1', 'api.happier.dev', 'active')], nextCursor: null } }),
    }, { domainActions: { addDomain: vi.fn(), verifyDomain: vi.fn(), removeDomain } });
    const id = 'project-deployments.environment.domains';
    try {
      expect(await settle(`${id}.d1`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.cleanupWarning`)).toBeNull();
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      vi.mocked((await import('@/modal')).Modal.confirm).mockResolvedValueOnce(true);
      await act(async () => screen.findAllByType(DropdownMenu)
        .find((node) => node.props.popoverAccessibilityLabel === 'api.happier.dev')!.props.onSelect('remove'));
      expect(await settle(`${id}.cleanupWarning`)).not.toBeNull();
      expect(screen.getTextContent()).toContain('firewall');
      expect(screen.getTextContent()).not.toContain('deployment artifacts');
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each(['not_found', 'unavailable'] as const)('settles a lost removal only for typed %s, with recovery and its reason', async outcome => {
    const { machineRpcWithServerScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc');
    const rpc = vi.mocked(machineRpcWithServerScope);
    if (outcome === 'not_found') rpc.mockResolvedValueOnce({ kind: 'not_found' });
    else rpc.mockRejectedValueOnce(new Error('controller_unavailable'));
    const detail = createDeploymentEnvironmentDetailV1();
    const address = { serverId: 'home', machineId: 'controller-machine', operationId: 'lost-remove-root' };
    const base = domain('d1', 'api.happier.dev', 'active');
    const item = { ...base, domain: { ...base.domain, state: 'removing' as const, operationAddress: address } };
    const removeDomain = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id,
      revision: detail.environment.revision + 1, domain: item.domain }));
    const { screen, controller, settle } = await renderTab('domains', detail,
      { listDomains: async () => ({ ok: true, value: { items: [item], nextCursor: null } }) },
      { domainActions: { addDomain: vi.fn(), verifyDomain: vi.fn(), removeDomain } });
    const id = 'project-deployments.environment.domains.d1';
    try {
      expect(await settle(id)).not.toBeNull();
      await act(async () => {});
      if (outcome === 'unavailable') {
        expect(screen.getTextContent()).toContain('Removing');
        expect(screen.findByTestId(`${id}.menu`)).toBeNull();
        expect(screen.find(node => node.props.testID === id && node.props.contentBesidePressable === true)
          .findAllByType(ApprovalTechnicalDetails)).toHaveLength(0);
      } else {
        expect(screen.findByTestId(`${id}.menu`)).not.toBeNull();
        expect(screen.getTextContent()).not.toContain('Removing');
        const row = screen.find(node => node.props.testID === id && node.props.contentBesidePressable === true);
        const details = row.findAllByType(ApprovalTechnicalDetails);
        expect(details).toHaveLength(1);
        expect(details[0]!.props.lines.map(line => line.value)).toEqual(expect.arrayContaining(
          ['not_found'],
        ));
        const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
        const menu = screen.findAllByType(DropdownMenu).find(node => node.props.popoverAccessibilityLabel === item.content.hostname)!;
        expect(menu.props.items.map((entry: { id: string }) => entry.id)).toEqual(['remove']);
        vi.mocked((await import('@/modal')).Modal.confirm).mockResolvedValueOnce(true);
        await act(async () => menu.props.onSelect('remove'));
        expect(removeDomain).toHaveBeenCalledExactlyOnceWith({ environmentId: detail.environment.id, domainId: 'd1',
          expectedRevision: detail.environment.revision, expectedDomainRevision: item.domain.revision }, { confirmed: true });
      }
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each(['failed', 'cancelled'] as const)('keeps an unresolved removal busy, then shows the exact %s operation and permits a fresh Remove', async state => {
    const detail = createDeploymentEnvironmentDetailV1();
    const address = { serverId: 'home', machineId: 'controller-machine', operationId: 'remove-root' };
    const item = domain('d1', 'api.happier.dev', 'removing');
    const snapshot = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: address.operationId,
      revision: 1, actionId: 'deployments.domains.remove', state: 'running',
      scope: { accountId: scope.accountId, machineId: address.machineId }, title: 'Remove deployment domain',
      createdAt: 1, startedAt: 2, cancellation: 'supported' });
    const reads = vi.fn(async () => ({ ok: true as const, value: {
      items: [{ ...item, domain: { ...item.domain, operationAddress: address } }], nextCursor: null,
    } }));
    const removeDomain = vi.fn(async () => ({ ok: true as const, environmentId: detail.environment.id,
      revision: detail.environment.revision + 1, domain: item.domain }));
    const verifyDomain = vi.fn();
    actionOperationStore.mergeSnapshots({ serverId: 'home', snapshots: [snapshot] });
    const { screen, controller, settle } = await renderTab('domains', detail, { listDomains: reads },
      { domainActions: { addDomain: vi.fn(), verifyDomain, removeDomain } });
    const id = 'project-deployments.environment.domains.d1';
    try {
      expect(await settle(id)).not.toBeNull();
      expect(screen.getTextContent()).toContain('Removing');
      expect(screen.findByTestId(`${id}.menu`)).toBeNull();
      const before = reads.mock.calls.length;
      // A different newer removal must not unlock this row or trigger collection reads.
      await act(async () => actionOperationStore.mergeSnapshots({ serverId: 'home', snapshots: [
        ActionOperationSnapshotV1Schema.parse({ ...snapshot, operationId: 'unrelated-removal',
          createdAt: 10, startedAt: 11, settledAt: 12, state: 'cancelled' }),
      ] }));
      expect(screen.findByTestId(`${id}.menu`)).toBeNull();
      expect(reads).toHaveBeenCalledTimes(before);
      await act(async () => actionOperationStore.mergeSnapshots({ serverId: 'home', snapshots: [
        ActionOperationSnapshotV1Schema.parse({ ...snapshot, revision: 2, state, settledAt: 3,
          ...(state === 'failed' ? { error: { errorCode: 'required_fact_unavailable', error: 'required_fact_unavailable',
            details: { environmentId: detail.environment.id, domainId: 'd1', step: 'native_execution',
              requiredFact: 'publicCaddyListener', remedy: 'Restore the public listener, then retry Remove.', operation: address } } } : {}),
        }),
      ] }));
      expect(await settle(`${id}.menu`)).not.toBeNull();
      expect(screen.getTextContent()).not.toContain('Removing');
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      const menu = screen.findAllByType(DropdownMenu).find(node => node.props.popoverAccessibilityLabel === item.content.hostname)!;
      expect(menu.props.items.map((entry: { id: string }) => entry.id)).toEqual(['remove']);
      if (state === 'failed') {
        const row = screen.find(node => node.props.testID === id && node.props.contentBesidePressable === true);
        const details = row.findAllByType(ApprovalTechnicalDetails);
        expect(details).toHaveLength(1);
        expect(details[0]!.props.lines.map(line => line.value)).toEqual(expect.arrayContaining(
          ['required_fact_unavailable', 'publicCaddyListener', 'Restore the public listener, then retry Remove.'],
        ));
      }
      vi.mocked((await import('@/modal')).Modal.confirm).mockResolvedValueOnce(true);
      await act(async () => menu.props.onSelect('remove'));
      expect(removeDomain).toHaveBeenCalledExactlyOnceWith({ environmentId: detail.environment.id, domainId: 'd1',
        expectedRevision: detail.environment.revision, expectedDomainRevision: 1 }, { confirmed: true });
      expect(verifyDomain).not.toHaveBeenCalled();
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('shows the exact failed Add while its Domain is pending and keeps the normal Domain actions available', async () => {
    const detail = createDeploymentEnvironmentDetailV1();
    const address = { serverId: 'home', machineId: 'controller-machine', operationId: 'add-root' };
    const item = domain('d1', 'api.happier.dev', 'pending');
    const snapshot = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: address.operationId,
      revision: 2, actionId: 'deployments.domains.add', state: 'failed',
      scope: { accountId: scope.accountId, machineId: address.machineId }, title: 'Add deployment domain',
      createdAt: 1, startedAt: 2, settledAt: 3, cancellation: 'supported',
      error: { errorCode: 'required_fact_unavailable', error: 'required_fact_unavailable',
        details: { environmentId: detail.environment.id, domainId: 'd1', step: 'native_execution',
          requiredFact: 'publicCaddyListener', remedy: 'Restore the public listener, then retry Add.', operation: address } },
    });
    actionOperationStore.mergeSnapshots({ serverId: 'home', snapshots: [snapshot] });
    const { screen, controller, settle } = await renderTab('domains', detail, {
      listDomains: async () => ({ ok: true, value: { items: [{ ...item,
        domain: { ...item.domain, operationAddress: address } }], nextCursor: null } }),
    }, { domainActions: { addDomain: vi.fn(), verifyDomain: vi.fn(), removeDomain: vi.fn() } });
    try {
      const id = 'project-deployments.environment.domains.d1';
      expect(await settle(id)).not.toBeNull();
      expect(screen.getTextContent()).toContain('Failed');
      const row = screen.find(node => node.props.testID === id && node.props.contentBesidePressable === true);
      const details = row.findAllByType(ApprovalTechnicalDetails);
      expect(details).toHaveLength(1);
      expect(details[0]!.props.lines.map(line => line.value)).toEqual(expect.arrayContaining(
        ['required_fact_unavailable', 'publicCaddyListener', 'Restore the public listener, then retry Add.'],
      ));
      expect(screen.findByTestId('project-deployments.environment.domains.d1.adopt')).toBeNull();
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      const menu = screen.findAllByType(DropdownMenu).find(node => node.props.popoverAccessibilityLabel === item.content.hostname)!;
      expect(menu.props.items.map((entry: { id: string }) => entry.id)).toEqual(['verify', 'remove']);
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('stays read-only where the page cannot write', async () => {
    const { screen, controller, settle } = await renderTab('domains', createDeploymentEnvironmentDetailV1(), {
      listDomains: async () => ({ ok: true, value: { items: [domain('d1', 'api.happier.dev', 'active')], nextCursor: null } }),
    });
    try {
      expect(await settle('project-deployments.environment.domains.d1')).not.toBeNull();
      expect(screen.findByTestId('project-deployments.environment.domains.add')).toBeNull();
      expect(screen.findByTestId('project-deployments.environment.domains.d1.menu')).toBeNull();
    } finally {
      await screen.unmount();
      controller.retire();
    }
  });

  it('lists each address with where it leads, says a failing one failed, and pages only on request', async () => {
    const cursors: (string | undefined)[] = [];
    const { screen, controller, settle } = await renderTab(
      'domains',
      createDeploymentEnvironmentDetailV1(),
      {
        listDomains: async (_scope, _environmentId, query) => {
          cursors.push(query.cursor);
          return query.cursor
            ? {
                ok: true,
                value: {
                  items: [domain('d3', 'status.happier.dev', 'active')],
                  nextCursor: null,
                },
              }
            : {
                ok: true,
                value: {
                  items: [
                    domain('d1', 'api.happier.dev', 'active'),
                    domain('d2', 'www.happier.dev', 'failed', {
                      redirectTo: 'happier.dev',
                    }),
                  ],
                  nextCursor: 'two',
                },
              };
        },
      },
    );
    try {
      expect(
        await settle('project-deployments.environment.domains.d1'),
      ).not.toBeNull();
      const text = screen.getTextContent();
      expect(text).toContain('api.happier.dev');
      expect(text).toContain('web:3000');
      expect(text).toContain('happier.dev');
      expect(
        screen.findByTestId('project-deployments.environment.domains.empty'),
      ).toBeNull();
      expect(cursors).toEqual([undefined]);
      await screen.pressByTestIdAsync(
        'project-deployments.environment.domains.next',
      );
      expect(
        await settle('project-deployments.environment.domains.d3'),
      ).not.toBeNull();
      expect(cursors).toEqual([undefined, 'two']);
    } finally {
      controller.retire();
    }
  });

  it('says a refused read is refused, and an unavailable one failed with Retry that reads again', async () => {
    let reads = 0;
    const refused = await renderTab(
      'domains',
      createDeploymentEnvironmentDetailV1(),
      {
        listDomains: async () => ({
          ok: false,
          failure: { code: 'deployment_access_denied', retryable: false },
        }),
      },
    );
    try {
      expect(
        await refused.settle('project-deployments.environment.domains.denied'),
      ).not.toBeNull();
      expect(
        refused.screen.findByTestId(
          'project-deployments.environment.domains.empty',
        ),
      ).toBeNull();
    } finally {
      refused.controller.retire();
    }
    const failed = await renderTab(
      'domains',
      createDeploymentEnvironmentDetailV1(),
      {
        listDomains: async () => {
          reads += 1;
          return {
            ok: false,
            failure: { code: 'deployment_unavailable', retryable: true },
          };
        },
      },
    );
    try {
      expect(
        await failed.settle('project-deployments.environment.domains.error'),
      ).not.toBeNull();
      const before = reads;
      const disclosure = failed.screen.findAllByTestId('approvals.technical-details')
        .find(node => typeof node.props.onExpandedChange === 'function');
      expect(disclosure).toBeDefined();
      await act(async () => disclosure!.props.onExpandedChange(true));
      expect(failed.screen.getTextContent()).toContain('deploymentActionResult');
      await failed.screen.pressByTestIdAsync(
        'project-deployments.environment.domains.error.retry',
      );
      expect(reads).toBeGreaterThan(before);
    } finally {
      failed.controller.retire();
    }
  });
});

it('opens the Domains add form straight from Add an address on the Overview', async () => {
  await homes.reset();
  const serverId = await homes.addHome({ name: 'Address from Overview', serverUrl: 'https://address-from-overview.test',
    accountId: scope.accountId, currentAccount: true });
  const onNavigate = vi.fn();
  const { screen, controller, settle, updateTab } = await renderTab('overview', createDeploymentEnvironmentDetailV1(),
    { listDomains: async () => ({ ok: true, value: { items: [], nextCursor: null } }) },
    { serverId, onNavigate, domainActions: { addDomain: vi.fn(), verifyDomain: vi.fn(), removeDomain: vi.fn() } });
  const add = 'project-deployments.environment.serving.addAddress';
  try {
    expect(await settle(add)).not.toBeNull();
    await screen.pressByTestIdAsync(add);
    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith({ tab: 'domains', section: null }));
    await updateTab('domains');
    expect(await settle('project-deployments.environment.domains.add.save'), screen.getTextContent()).not.toBeNull();
  } finally { await screen.unmount(); controller.retire(); await homes.reset(); }
});

it.each(['reader', 'deployer'] as const)('shows readable environment details and only admitted changes for a %s', async role => {
  await homes.reset();
  const serverId = await homes.addHome({ name: 'Team environment', serverUrl: 'https://team-environment.test',
    accountId: scope.accountId, currentAccount: true });
  const account = await captureLazyActionAccountContext(serverId);
  const base = createDeploymentEnvironmentDetailV1();
  const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment,
    capabilities: { ...base.environment.capabilities, role, deploy: role === 'deployer', manage: false,
      editData: false, manageBindings: false, manageTargets: false, delete: false } } });
  const domainActions = { addDomain: vi.fn(), verifyDomain: vi.fn(), removeDomain: vi.fn() };
  const views: Array<Awaited<ReturnType<typeof renderTab>>> = [];
  const domainsId = 'project-deployments.environment.domains';
  try {
    const overview = await renderTab('overview', detail,
      { listDomains: async () => ({ ok: true, value: { items: [], nextCursor: null } }) },
      { serverId, lifetime: account.accountLifetime, domainActions });
    views.push(overview);
    const previews = await overview.settle('project-deployments.environment.overview.previews');
    expect(previews).not.toBeNull();
    expect.soft(previews?.props.onPress).toBeUndefined();
    expect.soft(overview.screen.findByTestId('project-deployments.environment.serving.addAddress')).toBeNull();
    const { t } = await import('@/text');
    expect.soft(overview.screen.getTextContent()).not.toContain(t('projects.deployments.dataAdd'));
    await overview.updateTab('domains');
    expect(await overview.settle(`${domainsId}.empty`)).not.toBeNull();
    expect(overview.screen.getTextContent()).toContain(t('projects.deployments.domainsEmpty'));
    expect.soft(overview.screen.findByTestId(`${domainsId}.add`)).toBeNull();
    expect.soft(overview.screen.findByTestId(`${domainsId}.add.host`)).toBeNull();

    const populated = await renderTab('domains', detail,
      { listDomains: async () => ({ ok: true, value: {
        items: [domain('d1', 'api.happier.dev', 'pending')], nextCursor: null,
      } }) }, { serverId, domainActions });
    views.push(populated);
    expect(await populated.settle(`${domainsId}.d1`)).not.toBeNull();
    expect(populated.screen.getTextContent()).toContain('api.happier.dev');
    const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
    const menu = populated.screen.findAllByType(DropdownMenu)
      .find(node => node.props.popoverAccessibilityLabel === 'api.happier.dev');
    expect.soft(menu?.props.items.map((entry: { id: string }) => entry.id) ?? [])
      .toEqual(role === 'deployer' ? ['verify'] : []);
  } finally {
    for (const { screen, controller } of views) { await screen.unmount(); controller.retire(); }
    account.dispose();
    await homes.reset();
  }
});

describe('Environment → Overview before the first deploy', () => {
  it('says the Machine builds the first deploy when a Machine is linked, even without a Compose path', async () => {
    const { createDeploymentTargetLinkHeaderV1 } = await import('@happier-dev/deployments/testing/v1');
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({
      content: { ...base.content, definition: { kind: 'repository', ref: 'main' } } as never,
      targetLinks: [{ targetLink: createDeploymentTargetLinkHeaderV1({ activeDeploymentId: undefined }),
        content: base.targetLinks[0]!.content }],
    });
    const { screen, controller, settle } = await renderTab('overview', detail);
    try {
      const none = await settle('project-deployments.environment.serving.none');
      expect(none).not.toBeNull();
      const { t } = await import('@/text');
      const text = screen.getTextContent();
      expect(text).not.toContain(t('projects.deployments.platformLink.nothingDeployedBody'));
    } finally {
      await screen.unmount();
      controller.retire();
    }
  });
});

describe('Environment → manager edits', () => {
  it.each([false, true])('reviews adoption of the known Domain tunnel through the real Add Action (prepared=%s)', async prepared => {
    await homes.reset();
    const homeId = `srv_${'c'.repeat(32)}`;
    const serverId = await homes.addHome({ name: 'Tunnel recovery', serverUrl: 'https://tunnel-recovery.test',
      serverIdentityId: homeId, accountId: scope.accountId, currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId: homeId, revision: 7 } });
    const link = detail.targetLinks[0]!.targetLink;
    const tunnelId = 'known-tunnel';
    const item = domain('recover-domain', 'app.example.test', 'pending');
    const address = { serverId: homeId, machineId: detail.environment.controllerMachineId, operationId: 'failed-domain-add' };
    const recovery = { kind: 'adopt' as const, tunnelId };
    const content = { ...item.content, ingress: { provider: { kind: 'builtin' as const, id: 'cloudflareNamed' },
      config: { hostname: item.content.hostname, controller: { accountId: 'cloudflare-account', zoneId: 'zone',
        tunnel: { kind: 'create', name: 'App tunnel' }, owned: [], dnsOwnership: [],
        connector: { imageRef: 'cloudflare/cloudflared:2026.10', version: '2026.10' } } },
      credentialRefs: [{ purpose: 'tunnel.manage', credentialRef: { kind: 'connectedAccount' as const,
        account: { service: { pluginId: 'happier.deploy.cloudflare', localId: 'cloudflare' }, accountId: 'work' } } }] },
      ...(prepared ? { cloudflarePreparation: { tunnelId, owned: [], dnsOwnership: [] } } : {}) };
    const header = { ...item.domain, targetLinkId: link.id, revision: 3, contentBodyVersion: prepared ? 2 : 1,
      operationAddress: address };
    const snapshot = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: address.operationId,
      revision: 2, actionId: 'deployments.domains.add', state: 'failed', scope: {
        accountId: scope.accountId, machineId: address.machineId }, title: 'Add deployment domain',
      createdAt: 1, startedAt: 2, settledAt: 3, cancellation: 'supported', error: {
        errorCode: 'outcome_unknown', error: 'outcome_unknown', details: { environmentId: detail.environment.id,
          domainId: header.id, step: 'native_execution', requiredFact: 'cloudflarePreparation',
          remedy: 'Review the retained tunnel.', tunnelId, recovery } } });
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
      body: { ok: true, environment: detail.environment, targetLinks: [link] },
    });
    const received: unknown[] = [];
    await answerExternalActionAccountForHome(homes, serverId, { actionId: 'deployments.domains.add',
      machineId: detail.environment.controllerMachineId, installationId: 'installation-a', tokenEpoch: 0,
      execute: input => { received.push(input); return { ok: true, environmentId: detail.environment.id,
        revision: 8, domain: { ...header, state: 'active', revision: 4 } }; } });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('domains', detail, {
      listDomains: async () => ({ ok: true, value: { items: [{ ...item, domain: header, content }], nextCursor: null } }),
    }, { serverId, domainActions: actions });
    await act(async () => actionOperationStore.mergeSnapshots({ serverId: homeId, snapshots: [snapshot] }));
    const id = `project-deployments.environment.domains.${header.id}.adopt`;
    try {
      expect(await settle(`project-deployments.environment.domains.${header.id}`)).not.toBeNull();
      expect(screen.findAllHostsByTestId('approvals.technical-details')).toHaveLength(1);
      expect(await settle(id), screen.getTextContent()).not.toBeNull();
      expect(received).toEqual([]);
      await screen.pressByTestIdAsync(id);
      await vi.waitFor(() => expect(received, screen.getTextContent()).toHaveLength(1), { timeout: 10_000 });
      expect(received[0]).toMatchObject({ environmentId: detail.environment.id, domainId: header.id,
        expectedRevision: 7, expectedDomainRevision: 3, targetLinkId: link.id, expectedTargetLinkRevision: link.revision });
      if (prepared) {
        expect(received[0]).toMatchObject({ contentArtifactId: header.contentArtifactId,
          contentHeaderVersion: header.contentHeaderVersion, contentBodyVersion: 2 });
        expect(received[0]).not.toHaveProperty('content');
      } else {
        expect(received[0]).toMatchObject({ content: { hostname: content.hostname, ingress: { config: {
          controller: { tunnel: { kind: 'adopt', tunnelId, name: 'App tunnel' } },
        } } } });
        expect(received[0]).not.toHaveProperty('recovery');
      }
    } finally { await screen.unmount(); controller.retire(); account.dispose(); }
  });

  it.each(['neverDeployed', 'deployed', 'failed'] as const)('offers first-Machine replacement only before deployment history exists (%s)', async state => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'First Machine', serverUrl: 'https://first-machine.test',
      accountId: scope.accountId, currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const link = createDeploymentTargetLinkHeaderV1({ state: state === 'deployed' ? 'deployed' : 'configured',
      activeDeploymentId: state === 'deployed' ? 'deployment-a' : undefined });
    const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId },
      targetLinks: [{ targetLink: link, content: base.targetLinks[0]!.content }] });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('settings', detail, {
      listHistory: async () => ({ ok: true, value: { ok: true, items: state === 'failed'
        ? [{ ...createDeploymentReceiptDetailV1().deployment, targetLinkId: link.id, state: 'failed' as const }]
        : [], nextCursor: null } }),
    }, {
      serverId, disposition: actions, lifetime: account.accountLifetime,
    });
    const id = 'project-deployments.environment.settings.servers-build.change';
    try {
      expect(await settle('project-deployments.environment.settings.servers-build')).not.toBeNull();
      if (state !== 'neverDeployed') expect(screen.findByTestId(id)).toBeNull();
      else {
        expect(await settle(id)).not.toBeNull();
        await screen.pressByTestIdAsync(id);
        expect(await settle('project-deployments.link')).not.toBeNull();
      }
      expect(homes.requestsFor('/v1/actions/deployments.targets.link')).toHaveLength(0);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); }
  });

  it.each([false, true])('saves fleet ingress through the real Environment Action without saving a suggestion on mount (%s)', async hasEdgeFacts => {
    await (await import('@/dev/testkit/harness/syncSingletonLoader')).loadSyncSingletonForTests();
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Fleet ingress', serverUrl: 'https://fleet-ingress.test',
      serverIdentityId: 'srv_fleet_ingress', accountId: scope.accountId, currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const link = createDeploymentTargetLinkHeaderV1({ machines: ['machine-a', 'machine-b'], members: [
      { machineId: 'machine-a', installationId: 'installation-a', state: 'active' },
      { machineId: 'machine-b', installationId: 'installation-b', state: 'active' },
    ] });
    const detail = createDeploymentEnvironmentDetailV1({
      environment: { ...base.environment, serverId },
      targetLinks: [{ targetLink: link, content: base.targetLinks[0]!.content }],
    });
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { MachineReachabilityObservationV1Schema } = await import('@happier-dev/protocol/machines/reachability/machineReachabilityPostureV1');
    const reachability = (edge: boolean) => MachineReachabilityObservationV1Schema.parse({
      revision: 0, management: { daemon: 'ready', providers: [], publicSsh: 'unknown' },
      privateNetworks: [{ provider: { kind: 'builtin', id: 'tailscale' }, networkIdentity: 'fleet-network',
        displayName: null, dnsName: null, addresses: [edge ? '100.64.0.11' : '100.64.0.10'], state: 'ready',
        interfaceName: 'tailscale0', sourceRanges: ['100.64.0.0/10'], magicDnsEnabled: false }],
      ingress: edge ? [{ revision: 0, provider: { kind: 'builtin', id: 'caddy' }, exposure: 'public',
        inboundPorts: [{ port: 443, protocol: 'tcp', exposure: 'public' }],
        https: { hostname: 'custom', ports: [443], paths: true }, state: 'ready', remedies: [] }] : [],
    });
    await publishMachineInventoryForTest({ serverId, accountId: scope.accountId }, [
      createMachineFixture({ id: 'machine-a', installationId: 'installation-a',
        ...(hasEdgeFacts ? { daemonState: { reachability: reachability(false) } } : {}) }),
      createMachineFixture({ id: 'machine-b', installationId: 'installation-b',
        ...(hasEdgeFacts ? { daemonState: { reachability: reachability(true) } } : {}) }),
    ]);
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
      body: { ok: true, environment: detail.environment, targetLinks: [link] },
    });
    const effects: unknown[] = [];
    await answerExternalActionAccountForHome(homes, serverId, {
      actionId: 'deployments.environments.update', machineId: detail.environment.controllerMachineId,
      installationId: 'installation-a', tokenEpoch: 0,
      execute: input => { effects.push(input); return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision + 1 }; },
    });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, {
      serverId, environmentActions: actions, lifetime: account.accountLifetime,
    });
    const id = 'project-deployments.environment.settings.servers-build.ingress';
    try {
      expect(await settle('project-deployments.environment.settings.servers-build')).not.toBeNull();
      expect(await settle(id)).not.toBeNull();
      expect(effects).toEqual([]);
      const { SessionMachineField } = await import('@/components/sessions/new/placement/SessionPlacementChips');
      const picker = () => screen.findAllByType(SessionMachineField).find(node => node.props.testID === id)!;
      // Nothing is saved on mount: the suggested edge is the field's placeholder until chosen.
      expect(picker().props.machineId).toBeNull();
      const { t } = await import('@/text');
      const choose = t('projects.deployments.settingsSections.fleetIngressChoose');
      expect(picker().props.placeholder === choose).toBe(!hasEdgeFacts);
      if (!hasEdgeFacts) {
        await publishMachineInventoryForTest({ serverId, accountId: scope.accountId }, [
          createMachineFixture({ id: 'machine-a', installationId: 'installation-a',
            daemonState: { reachability: reachability(false) } }),
          createMachineFixture({ id: 'machine-b', installationId: 'installation-b',
            daemonState: { reachability: reachability(true) } }),
        ]);
        await vi.waitFor(() => expect(picker().props.placeholder).not.toBe(choose));
        expect(effects).toEqual([]);
      }
      await act(async () => picker().props.onSelectMachine(picker().props.machines.find((machine: { id: string }) => machine.id === 'machine-b')));
      await vi.waitFor(() => expect(effects).toHaveLength(1));
      expect(effects[0]).toMatchObject({ environmentId: detail.environment.id,
        patch: { ingress: { kind: 'edgeCaddy', edgeMachineId: 'machine-b' } } });
      await act(async () => picker().props.defaultChoice.onChoose());
      await vi.waitFor(() => expect(effects).toHaveLength(2));
      expect(effects[1]).toMatchObject({ patch: { ingress: { kind: 'cloudflareTunnel' } } });
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('moves the controller and the build Machine, and changes who may deploy, through the Environment Actions', async () => {
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { SessionMachineField } = await import('@/components/sessions/new/placement/SessionPlacementChips');
    const machineB = createMachineFixture({ id: 'machine-b', installationId: 'installation-b' });
    await publishMachineInventoryForTest({ serverId: scope.serverId, accountId: scope.accountId }, [
      createMachineFixture({ id: 'machine-a', installationId: 'installation-a' }),
      machineB,
    ]);
    const detail = createDeploymentEnvironmentDetailV1();
    const settled = { ok: true as const, environmentId: detail.environment.id, revision: detail.environment.revision + 1 };
    const setController = vi.fn(async (..._args: unknown[]) => settled);
    const updateEnvironment = vi.fn(async (..._args: unknown[]) => settled);
    const environmentActions = { setController, updateEnvironment };
    const picker = (screen: Awaited<ReturnType<typeof renderTab>>['screen'], testID: string) =>
      screen.findAllByType(SessionMachineField).find((node) => node.props.testID === testID);
    const settings = await renderTab('settings', detail, {}, { environmentActions });
    try {
      expect(await settings.settle('project-deployments.environment.settings.controller')).not.toBeNull();
      const controllerPicker = picker(settings.screen, 'project-deployments.environment.settings.controller.machine');
      // New Session's Machine picker lists this Home's Machines; the field holds the current controller.
      expect(controllerPicker?.props.machineId).toBe('machine-a');
      await act(async () => controllerPicker!.props.onSelectMachine(machineB));
      expect(setController).toHaveBeenCalledExactlyOnceWith(detail.environment, 'machine-b');
      await act(async () => picker(settings.screen, 'project-deployments.environment.settings.servers-build.buildsOn')!
        .props.onSelectMachine(machineB));
      expect(updateEnvironment).toHaveBeenCalledExactlyOnceWith(detail.environment, { buildMachineId: 'machine-b' });
      // How it deploys (review/howitdeploys): rollout, restore-on-fail and kept-for-rollback save through the same Action.
      const { SegmentedChoiceItem } = await import('@/components/ui/lists/SegmentedChoiceItem');
      const { FieldValueItem } = await import('@/components/ui/forms/FieldValueItem');
      const { Item } = await import('@/components/ui/lists/Item');
      const rolloutId = 'project-deployments.environment.settings.rollout';
      const rollout = settings.screen.findAllByType(SegmentedChoiceItem).find((node) => node.props.testID === `${rolloutId}.rollout`);
      await act(async () => rollout!.props.onChange('startFirst'));
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { ownServer: { rollout: 'startFirst' } });
      const restore = settings.screen.findAllByType(Item).find((node) => node.props.testID === `${rolloutId}.restore`)!.props.rightElement;
      await act(async () => restore.props.onValueChange(!restore.props.value));
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment,
        { ownServer: { autoRestorePreviousRelease: !restore.props.value } });
      const kept = settings.screen.findAllByType(FieldValueItem).find((node) => node.props.testID === `${rolloutId}.kept`);
      await act(async () => { kept!.props.onCommit('3'); });
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { retainPreviousDeployments: 3 });
      const { DeploymentEnvironmentUpdateInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
      // An agent sends the same patches to the same Action.
      for (const call of updateEnvironment.mock.calls) {
        expect(DeploymentEnvironmentUpdateInputV1Schema.safeParse({ serverId: 'srv', environmentId: detail.environment.id,
          expectedRevision: 1, contentArtifactId: detail.environment.contentArtifactId,
          contentHeaderVersion: detail.environment.contentHeaderVersion, contentBodyVersion: detail.environment.contentBodyVersion,
          patch: call[1] }).success).toBe(true);
      }
    } finally {
      await settings.screen.unmount();
      settings.controller.retire();
    }
    const permissions = await renderTab('permissions', detail, {}, { environmentActions });
    try {
      expect(await permissions.settle('project-deployments.environment.permissions')).not.toBeNull();
      const { SegmentedChoiceItem } = await import('@/components/ui/lists/SegmentedChoiceItem');
      const deployers = permissions.screen.findAllByType(SegmentedChoiceItem)
        .find((node) => node.props.testID === 'project-deployments.environment.permissions.deployers');
      expect(deployers?.props.options.map((option: { id: string }) => option.id)).toEqual(['managers', 'members']);
      await act(async () => deployers!.props.onChange('members'));
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { deployerMode: 'members' });
    } finally {
      await permissions.screen.unmount();
      permissions.controller.retire();
    }
  });

  it('keeps the settings read-only for a viewer who is not a manager', async () => {
    const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
    const base = createDeploymentEnvironmentDetailV1();
    const detail = { ...base, environment: { ...base.environment,
      capabilities: { ...base.environment.capabilities, role: 'deployer' as const } } };
    const environmentActions = { setController: vi.fn(), updateEnvironment: vi.fn() };
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { environmentActions });
    try {
      expect(await settle('project-deployments.environment.settings.controller')).not.toBeNull();
      expect(screen.findAllByType(DropdownMenu).filter((node) =>
        String(node.props.testID ?? '').startsWith('project-deployments.environment.settings'))).toHaveLength(0);
    } finally {
      await screen.unmount();
      controller.retire();
    }
  });
});

describe('Environment → Settings: checks, backups, previews', () => {
  const backup = {
    configRevision: 1,
    destinationRef: { pluginId: 'happier.backups-s3', localId: 'open' },
    occurrenceId: 'nightly',
    config: {},
    credentialBindings: [],
    ownership: { environmentId: 'environment-staging', prefix: 'staging/' },
    sources: [
      {
        kind: 'dump' as const,
        sourceId: 'db',
        service: 'postgres',
        consistency: 'logical' as const,
      },
    ],
    retention: { kind: 'keep' as const, last: 7 },
  };

  it.each(['reader', 'deployer'] as const)('shows configured backup facts and admitted operations for a %s', async role => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Team backups', serverUrl: 'https://team-backups.test',
      accountId: scope.accountId, currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, backup }, environment: {
      ...base.environment, capabilities: { ...base.environment.capabilities, role, deploy: role === 'deployer',
        manage: false, editData: false, manageBindings: false, manageTargets: false, delete: false },
    } });
    const { screen, controller, settle } = await renderTab('settings', detail, {}, {
      serverId, lifetime: account.accountLifetime, restore: vi.fn(),
      environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() },
    });
    const id = 'project-deployments.environment.settings.backups';
    try {
      expect(await settle(`${id}.sources`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.retention`)).not.toBeNull();
      expect.soft(screen.findByTestId(`${id}.retention.change`)).toBeNull();
      expect.soft(screen.findByTestId(`${id}.prune.run`)).toBeNull();
      expect.soft(Boolean(screen.findByTestId(`${id}.operations.run`))).toBe(role === 'deployer');
      expect.soft(Boolean(screen.findByTestId(`${id}.operations.restore`))).toBe(role === 'deployer');
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('shows unavailable nightly backup schedule discovery instead of a known Off', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Schedule unavailable', serverUrl: 'https://schedule-unavailable.test',
      serverIdentityId: 'srv_schedule_unavailable', accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, backup } });
    homes.answer(serverId, 'POST /v3/automations/query', { status: 503, body: { error: 'storage_unavailable' } });
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() } });
    const id = 'project-deployments.environment.settings.backups';
    const { t } = await import('@/text');
    const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
    try {
      expect(await settle(`${id}.schedule`)).not.toBeNull();
      await vi.waitFor(() => expect(homes.requestsFor('/v3/automations/query')).not.toHaveLength(0));
      await vi.waitFor(() => {
        const subtitle = screen.findAllByProps({ testID: `${id}.schedule` })[0]?.props.subtitle;
        // One message: the row names the schedule and the failure line says, in product words, that it couldn't be read
        // (68eb39182b2: a read, not a refused change); the code stays in Details.
        expect(subtitle).toBeUndefined();
        expect(screen.findAllByType(SurfaceStateCard).find(node => node.props.testID === `${id}.schedule.failed`)?.props)
          .toMatchObject({ title: t('projects.deployments.settingsSections.scheduleReadFailed'), diagnosticCode: 'storage_unavailable' });
      });
      expect(screen.findByTestId(`${id}.schedule.on`)).toBeNull();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('shows a refused nightly backup schedule creation without changing the known Off state', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Schedule creation', serverUrl: 'https://schedule-creation.test',
      serverIdentityId: 'srv_schedule_creation', accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, backup } });
    const { createMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } =
      await import('@/dev/testkit/fixtures/machineFixtures');
    homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
      body: await createMachineReadBatchResponseFixture(body, id =>
        // A Machine that may hold the person's sign-in says it is Full (4e865e0a31a); the creation itself is what the Home refuses.
        createPlainMachineRowFixture({ id, accountId: 'account-owner',
          machine: createMachineFixture({ id, activeAt: Date.now(), accessClass: 'full' }) })).json(),
    }) });
    homes.answer(serverId, 'POST /v3/automations', { status: 403, body: { error: 'approval_required' } });
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() } });
    const id = 'project-deployments.environment.settings.backups';
    const { t } = await import('@/text');
    const { presentActionFailureOutcome } = await import('@/components/tools/shell/approvals/approvalFailureOutcome');
    const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
    const subtitle = () => screen.findAllByProps({ testID: `${id}.schedule` })[0]?.props.subtitle;
    try {
      expect(await settle(`${id}.schedule.on`)).not.toBeNull();
      const off = t('projects.deployments.settingsSections.scheduleOff');
      expect(subtitle()).toBe(off);
      // The Home refuses the person's schedule creation before storing an Automation.
      await screen.pressByTestIdAsync(`${id}.schedule.on`);
      const failure = presentActionFailureOutcome({ errorCode: 'approval_required', error: 'approval_required' }, 'deployment');
      await vi.waitFor(() => expect(screen.findAllByType(SurfaceStateCard).find(node => node.props.testID === `${id}.schedule.failed`)?.props,
        JSON.stringify(homes.requests.slice(-6).map(request => request.path)))
        .toMatchObject({ title: failure.reason, diagnosticCode: 'approval_required' }), { timeout: 10_000 });
      expect(subtitle()).toBe(off);
      expect(screen.findByTestId(`${id}.schedule.on`)).not.toBeNull();
      expect(homes.requests.filter(request => request.method === 'POST' && request.path.split('?')[0] === '/v3/automations'))
        .toHaveLength(1);
      expect(homes.artifacts(serverId).list()).toEqual([]);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('backs up and verifies an exact snapshot through the real store and Action front door, showing the destination and result', async () => {
    await homes.reset();
    const serverIdentityId = 'srv_backups';
    const serverId = await homes.addHome({ name: 'Backups', serverUrl: 'https://backups.test',
      serverIdentityId, accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const destination = await publishBundledBackupDestination(account, base.environment.controllerMachineId);
    const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId }, content: { ...base.content,
      backup: { ...backup, destinationRef: { pluginId: destination.pluginId, localId: destination.definition.id },
        config: { bucket: 'team-recovery', prefix: 'staging/', region: 'eu-central-1' } } } });
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
      body: { ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink) },
    });
    const snapshot = { snapshotId: 'a'.repeat(64), treeId: 'b'.repeat(64), hostname: 'db-host',
      time: '2026-11-06T10:00:00Z', paths: ['/database.dump'], tags: [] };
    const manifest = { schemaVersion: 1, environmentId: detail.environment.id, sourceId: 'db', kind: 'dump',
      configRevision: 1, repositoryId: 'c'.repeat(64), snapshot, totalBytesProcessed: 123,
      totalFilesProcessed: 1, producerChecksumSha256: 'd'.repeat(64) };
    const effects: Array<{ actionId: string; input: unknown }> = [];
    let destinationTests = 0;
    const { DEPLOYMENT_BACKUP_ACTION_IDS_V1 } = await import('@happier-dev/protocol/deployments/deploymentActionIdsV1');
    for (const actionId of DEPLOYMENT_BACKUP_ACTION_IDS_V1) {
      // Only the remote transport/native boundary is substituted; the UI's real Action executor runs.
      await answerExternalActionAccountForHome(homes, serverId, { actionId, machineId: 'machine-a',
        installationId: 'installation-a', tokenEpoch: 0,
        failure: result => {
          const code = result && typeof result === 'object' ? Reflect.get(result, 'errorCode') : null;
          return typeof code === 'string' ? { errorCode: code, error: code } : null;
        }, execute: input => {
        effects.push({ actionId, input });
        if (actionId === 'deployments.backups.test' && destinationTests++ > 0) {
          return { errorCode: destinationTests === 2 ? 'backup_required' : 'secret_missing' };
        }
        const result = actionId === 'deployments.backups.run' ? { kind: 'verified', operationId: 'backup-operation', manifests: [manifest] }
          : actionId === 'deployments.backups.test' ? { kind: 'failed', step: 'repository', reason: 'repository_password_incorrect',
            nativeExitCode: 12, remedy: 'review_credentials' }
          : actionId === 'deployments.backups.history' ? { kind: 'history', environmentId: detail.environment.id, configRevision: 1,
            ...(effects.some(effect => effect.actionId === 'deployments.backups.run') ? {
              lastSuccessfulBackup: { operationId: 'backup-operation', completedAt: Date.parse('2026-11-06T10:01:00Z'),
                configRevision: 1, snapshotIds: [snapshot.snapshotId] },
              history: { entries: [{ operationId: 'backup-operation', action: 'backup', state: 'succeeded', configRevision: 1,
                startedAt: Date.parse('2026-11-06T10:00:00Z'), completedAt: Date.parse('2026-11-06T10:01:00Z'),
                snapshotIds: [snapshot.snapshotId] }] },
            } : { history: { entries: [{ operationId: 'nightly-failed', action: 'backup', state: 'failed', configRevision: 1,
              startedAt: Date.parse('2026-11-06T02:00:00Z'), completedAt: Date.parse('2026-11-06T02:01:00Z'), snapshotIds: [],
              code: 'backup_repository_missing', step: 'repository' }] } }) }
          : actionId === 'deployments.backups.prune' ? { kind: 'pruned', environmentId: detail.environment.id, configRevision: 1,
            forgottenSnapshotIds: ['f'.repeat(64), 'e'.repeat(64)] }
          : actionId === 'deployments.backups.inventory' ? { kind: 'inventory', environmentId: detail.environment.id,
            configRevision: 1, repositoryId: manifest.repositoryId, snapshots: [{ snapshot, source: { sourceId: 'db', kind: 'dump' },
              verification: { kind: 'verified', backupOperationId: 'backup-operation', configRevision: 1 } },
              { snapshot: { ...snapshot, snapshotId: 'e'.repeat(64), time: new Date(Date.parse(snapshot.time) + 60_000).toISOString() }, source: null,
                verification: { kind: 'unknown', reason: 'captureReceiptUnavailable' } }] }
          : { kind: 'verified', operationId: 'verify-operation', backupOperationId: 'backup-operation', environmentId: detail.environment.id,
            configRevision: 1, repositoryId: manifest.repositoryId, snapshotId: snapshot.snapshotId,
            level: Reflect.get(input as object, 'level'), verified: true };
        return result;
      } });
    }
    const { DeploymentBackupConfigureInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const { DeploymentBackupConfigurationV1Schema } = await import('@happier-dev/deployments/contracts/v1');
    await answerExternalActionAccountForHome(homes, serverId, {
      machineId: detail.environment.controllerMachineId, actionId: 'deployments.backups.configure', tokenEpoch: 0,
      installationId: 'installation-a',
      execute: (input, context) => {
        expect(context.target.machineId).toBe(detail.environment.controllerMachineId);
        const parsed = DeploymentBackupConfigureInputV1Schema.parse(input);
        effects.push({ actionId: 'deployments.backups.configure', input: parsed });
        return { kind: 'configured', environmentId: detail.environment.id, revision: detail.environment.revision + 1,
          configuration: DeploymentBackupConfigurationV1Schema.parse(Reflect.get(parsed, 'configuration')) };
      },
    });
    const { createDeploymentActions } = await import('./deploymentActions');
    const actions = createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      serverId, environmentActions: actions });
    const id = 'project-deployments.environment.settings.backups';
    try {
      expect(await settle(`${id}.operations.run`)).not.toBeNull();
      const { Item } = await import('@/components/ui/lists/Item');
      // The saved destination reads as its descriptor-declared values on the row (lab d7), not as a disabled form.
      await vi.waitFor(() => {
        const where = String(screen.findAllByType(Item).find(row => row.props.testID === `${id}.destination`)?.props.subtitle ?? '');
        expect(where).toContain('team-recovery');
        expect(where).toContain('staging/');
      });
      // Opening Settings reads only the recorded history (the owner's facts); it runs and verifies nothing.
      // The latest backup failed, so its reason stands above the older ones it may have lost.
      const { readDeploymentFailureRecoveryText } = await import('./deploymentRecoveryText');
      await vi.waitFor(() => expect(screen.getTextContent()).toContain(readDeploymentFailureRecoveryText('backup_repository_missing').remedy));
      expect(effects.map((effect) => effect.actionId)).toEqual(['deployments.backups.history']);
      // One list: each recorded run once, newest first; a failed run offers no checks.
      expect(screen.findByTestId(`${id}.history.nightly-failed`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.history.nightly-failed.more`)).toBeNull();
      await screen.pressByTestIdAsync(`${id}.operations.run`);
      expect(await settle(`${id}.result`)).not.toBeNull();
      expect(effects.find(effect => effect.actionId === 'deployments.backups.run')).toMatchObject({ actionId: 'deployments.backups.run', input: {
        serverId: serverIdentityId, environmentId: detail.environment.id, expectedRevision: 1, configRevision: 1,
        machineId: 'machine-a', installationId: 'installation-a', targetLinkId: 'target-link', deploymentId: 'deployment-a',
      } });
      const { formatAsOfTime } = await import('@/utils/time/formatAsOfTime');
      await vi.waitFor(() => expect(screen.findAllByProps({ testID: `${id}.status`,
        detail: formatAsOfTime(Date.parse('2026-11-06T10:01:00Z')) })).not.toHaveLength(0));
      expect(effects.filter(effect => effect.actionId === 'deployments.backups.history')).toHaveLength(2);
      // A recorded backup is checked from its own row by its run and snapshot, without reading the inventory.
      expect(await settle(`${id}.history.backup-operation.more`)).not.toBeNull();
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      const checks = () => screen.findAllByType(DropdownMenu).find(node => (node.props.items as Array<{ id: string }>)
        .some(item => item.id === 'manifestReadBack'))!;
      expect(checks().props.items.map((item: { id: string }) => item.id)).toEqual(['manifestReadBack', 'repositoryCheck']);
      await act(async () => checks().props.onSelect('manifestReadBack'));
      const lastVerify = () => effects.filter(effect => effect.actionId === 'deployments.backups.verify').at(-1);
      await vi.waitFor(() => expect(lastVerify()).toMatchObject({ input: {
        backupOperationId: 'backup-operation', snapshotId: snapshot.snapshotId, level: 'manifestReadBack',
      } }));
      await act(async () => checks().props.onSelect('repositoryCheck'));
      await vi.waitFor(() => expect(lastVerify()).toMatchObject({ input: { level: 'repositoryCheck' } }));
      expect(effects.some(effect => effect.actionId === 'deployments.backups.inventory')).toBe(false);
      expect(screen.getTextContent()).toContain('Repository check');
      // Test probes the saved destination read-only and names what to check (lab d7d/destfail).
      await screen.pressByTestIdAsync(`${id}.destination.test`);
      expect(effects.at(-1)).toMatchObject({ actionId: 'deployments.backups.test', input: {
        environmentId: detail.environment.id, configRevision: 1, targetLinkId: 'target-link', deploymentId: 'deployment-a' } });
      expect(screen.getTextContent()).toContain("The repository password doesn't match");
      await screen.pressByTestIdAsync(`${id}.destination.test`);
      expect(screen.getTextContent()).toContain('Configure and run a backup');
      await screen.pressByTestIdAsync(`${id}.destination.test`);
      expect(screen.getTextContent()).toContain('A required secret is missing');
      // Remove old backups now forgets what is past the saved counts, through the agent's prune Action.
      await screen.pressByTestIdAsync(`${id}.prune.run`);
      expect(effects.at(-1)).toMatchObject({ actionId: 'deployments.backups.prune', input: {
        retention: { kind: 'keep', last: 7 }, configRevision: 1, machineId: 'machine-a' } });
      expect(screen.getTextContent()).toContain('Removed 2 old backups');
      // Keep counts are edited in place and saved through the same Configure owner (lab database/keep).
      await screen.pressByTestIdAsync(`${id}.retention.change`);
      await act(async () => {
        screen.changeTextByTestId(`${id}.retention.last.input`, '');
        screen.changeTextByTestId(`${id}.retention.daily.input`, '14');
        screen.changeTextByTestId(`${id}.retention.weekly.input`, '8');
      });
      await screen.pressByTestIdAsync(`${id}.retention.save`);
      await vi.waitFor(() => expect(effects.filter(effect => effect.actionId === 'deployments.backups.configure')).toHaveLength(1));
      expect(effects.at(-1)).toMatchObject({ actionId: 'deployments.backups.configure', input: {
        intent: 'save', environmentId: detail.environment.id, expectedRevision: detail.environment.revision,
        configuration: { ...detail.content.backup, retention: { kind: 'keep', daily: 14, weekly: 8 } },
      } });
      // History and missed schedules belong to the Database page (P9), never a second list here.
      expect(screen.findByTestId(`${id}.history`)).toBeNull();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('does not count an unchecked database paused by the backup owner as a failed check', async () => {
    const { DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 } = await import('@happier-dev/protocol/deployments/deploymentActionIdsV1');
    const { projectDeploymentHealthFactsV1 } = await import('@happier-dev/deployments');
    const { t } = await import('@/text');
    const detail = createDeploymentEnvironmentDetailV1();
    const link = detail.targetLinks[0]!.targetLink;
    const member = link.members[0]!;
    const snapshot = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'backup-run',
      revision: 1, actionId: DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1, state: 'running',
      scope: { accountId: scope.accountId, machineId: member.machineId }, title: 'Back up', createdAt: 1, startedAt: 2,
      cancellation: 'supported', domainRef: { kind: 'deployment', serverId: detail.environment.serverId,
        environmentId: detail.environment.id, deploymentId: link.activeDeploymentId,
        expectedDown: { operation: 'backup', targetLinkId: link.id, machineId: member.machineId,
          installationId: member.installationId, serviceIds: ['app/database'], domains: [] } } });
    actionOperationStore.mergeSnapshots({ serverId: detail.environment.serverId, snapshots: [snapshot] });
    let updateHealth: ((afterBackup: boolean) => void) | undefined;
    const { screen, controller, settle } = await renderTab('settings', detail, {
      observeEnvironmentHealth: (_scope, _detail, publish) => {
        updateHealth = afterBackup => {
          const observedAt = afterBackup ? 200 : 100;
          const services = [
            { serviceId: 'app/web', name: 'web', state: afterBackup ? 'down' : 'up', reason: null, observedAt },
            { serviceId: 'app/database', name: 'database', state: afterBackup ? 'unknown' : 'down',
              reason: afterBackup ? 'running_unverified' : 'stopped', observedAt },
          ] as const;
          const settledHealth = afterBackup ? projectDeploymentHealthFactsV1({ environment: detail.environment, targetLink: link,
            observations: [{
              environmentId: detail.environment.id, targetLinkId: link.id, targetLinkRevision: link.revision,
              machineId: member.machineId, installationId: member.installationId, role: 'runtime',
              source: { kind: 'native' }, observedAtMs: observedAt,
              services: services.map(service => ({ serviceId: service.serviceId, name: service.name,
                observation: { status: service.state, observedAtMs: service.observedAt,
                  ...(service.reason === null ? {} : { reason: service.reason }) },
              })),
            }],
          }) : undefined;
          publish({ environmentId: detail.environment.id, status: 'ready',
            ...(settledHealth ? { leadingCause: settledHealth.leadingCause } : {}),
            members: [{ machineId: member.machineId, installationId: member.installationId, status: 'ready', services }],
          }, settledHealth?.aggregate);
        };
        updateHealth(false);
        return () => {};
      },
    });
    const id = `project-deployments.environment.settings.checks-alerts.member.${member.machineId}`;
    try {
      expect(await settle(id)).not.toBeNull();
      expect(screen.getTextContent()).toContain(t('projects.deployments.checksServices', { count: 1 }));
      expect(screen.getTextContent()).toContain(t('projects.deployments.checksBackingUp'));
      expect(screen.getTextContent()).not.toContain(t('projects.deployments.healthDown'));
      await act(async () => {
        actionOperationStore.mergeSnapshots({ serverId: detail.environment.serverId, snapshots: [
          ActionOperationSnapshotV1Schema.parse({ ...snapshot, revision: 2, state: 'succeeded', settledAt: 3 }),
        ] });
        updateHealth?.(true);
      });
      expect(screen.getTextContent()).not.toContain(t('projects.deployments.checksBackingUp'));
      expect(screen.getTextContent()).toContain(t('projects.deployments.checksFailing', { names: 'web' }));
      expect(screen.getTextContent()).toContain(t('projects.deployments.checksServices', { count: 1 }));
      // The failing member's State renders (it crashed the page outside the plugin-ui scope, r28 live), in the
      // Environment's own health word, not a third one (R19-D2).
      expect(screen.getTextContent()).toContain(t('projects.deployments.healthDown'));
      expect(screen.getTextContent()).not.toContain(t('projects.deployments.healthUnhealthy'));
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('says once that health is not checked, and lists no Machine row for services without a check (UI-FIDELITY-R4 R4-5)', async () => {
    const { projectDeploymentHealthFactsV1 } = await import('@happier-dev/deployments');
    const { t } = await import('@/text');
    const detail = createDeploymentEnvironmentDetailV1();
    const link = detail.targetLinks[0]!.targetLink;
    const member = link.members[0]!;
    const services = [{ serviceId: 'app/web', name: 'web', state: 'unknown', reason: 'running_unverified', observedAt: 100 }] as const;
    const { screen, controller, settle } = await renderTab('settings', detail, {
      observeEnvironmentHealth: (_scope, _detail, publish) => {
        const settled = projectDeploymentHealthFactsV1({ environment: detail.environment, targetLink: link, observations: [{
          environmentId: detail.environment.id, targetLinkId: link.id, targetLinkRevision: link.revision,
          machineId: member.machineId, installationId: member.installationId, role: 'runtime', source: { kind: 'native' },
          observedAtMs: 100, services: services.map(service => ({ serviceId: service.serviceId, name: service.name,
            observation: { status: service.state, observedAtMs: service.observedAt, reason: service.reason } })),
        }] });
        publish({ environmentId: detail.environment.id, status: 'ready', leadingCause: settled.leadingCause,
          members: [{ machineId: member.machineId, installationId: member.installationId, status: 'ready', services }] },
        settled.aggregate);
        return () => {};
      },
    });
    const id = 'project-deployments.environment.settings.checks-alerts';
    try {
      expect(await settle(`${id}.health`)).not.toBeNull();
      // The Health row says it in the Overview's own words.
      await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('projects.deployments.monitoring.notChecked')));
      // No service declares a check, so there is no Machine row of checks to wait for or open.
      expect(screen.findByTestId(`${id}.member.${member.machineId}`)).toBeNull();
      expect(screen.getTextContent()).not.toContain(t('projects.deployments.checksNoServices'));
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each([
    { deploy: 'never deployed', activeDeploymentId: undefined, failed: false },
    { deploy: 'deployed', activeDeploymentId: 'deployment-a', failed: true },
  ])('a health read that has nothing to read is a failure only once the Environment is deployed ($deploy, UI-FIDELITY-R5 D4)', async ({ activeDeploymentId, failed }) => {
    const base = createDeploymentEnvironmentDetailV1();
    const targetLinks = base.targetLinks.map(row => ({ ...row, targetLink: { ...row.targetLink, activeDeploymentId } }));
    // No Machine observes this Environment, so the read controller itself settles its health feed as unavailable.
    const { screen, controller, settle } = await renderTab('settings', createDeploymentEnvironmentDetailV1({ targetLinks }));
    const { t } = await import('@/text');
    const id = 'project-deployments.environment.settings.checks-alerts';
    try {
      expect(await settle(`${id}.health`)).not.toBeNull();
      await act(async () => {});
      expect(screen.getTextContent().includes(t('projects.deployments.checksErrorTitle'))).toBe(failed);
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each(['finite', 'live'] as const)('shows selected service health in Checks (%s)', async (mode) => {
    const { installHostResourceWatchSocket } = await import('./resourceWatchSocket.testFixture');
    const { createDeploymentReadTransport } = await import('./deploymentReadTransport');
    const { RPC_METHODS } = await import('@happier-dev/protocol/rpc');
    const { t } = await import('@/text');
    const { formatServiceCheckMoment } = await import('./formatServiceCheckMoment');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Selected health', serverUrl: 'https://selected-health.test',
      serverIdentityId: 'srv_selected_health', accountId: 'account-owner', currentAccount: true });
    homes.answer(serverId, 'POST /v3/automations/query', { select: input => ({
      body: typeof input === 'object' && input !== null && 'savedHealthWatchers' in input
        ? { savedHealthWatchers: [], nextCursor: null } : { automations: [], nextCursor: null } }) });
    const base = createDeploymentEnvironmentDetailV1();
    const machineId = base.environment.controllerMachineId;
    const installationId = 'installation-a';
    const targetLink = createDeploymentTargetLinkHeaderV1({ environmentId: base.environment.id, activeDeploymentId: 'deployment-a',
      machines: [machineId], members: [{ machineId, installationId, state: 'active' }] });
    const detail = createDeploymentEnvironmentDetailV1({
      environment: { ...base.environment, serverId, runtimeTargetLinkId: targetLink.id }, targetLinks: [{ targetLink }],
    });
    const bytes = Buffer.from(JSON.stringify({ kind: 'snapshot', services: [{
      serviceId: 'app/web', name: 'Web', authority: 'project', lifecyclePurpose: 'deployment',
      generation: 'generation', state: 'healthy', environmentId: detail.environment.id,
      capabilities: { start: true, stop: true, restart: true, logs: true, accounting: false },
      health: { status: 'up', freshness: 'current', observedAtMs: 100 },
      deployment: { deploymentId: 'deployment-a', installationId, service: { kind: 'deployment',
        machineId, environmentId: detail.environment.id, environmentInstanceId: 'app', composeService: 'web', serviceId: 'app/web' } },
    }] }));
    const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    const actionId = 'machines.services.list';
    let reads = 0;
    let readAt = 0;
    const { machineProjection } = await answerExternalActionAccountForHome(homes, serverId, {
      machineId, installationId, actionId, tokenEpoch: 0, requesterInvocation: 'optional',
      machine: { presenceProtocolVersion: 1 },
      execute(input, { resourceContinuation }) {
        expect(input).toMatchObject({ environmentId: detail.environment.id });
        if (resourceContinuation?.method !== RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ) {
          throw new Error('Expected the selected Services Resource read');
        }
        reads += 1;
        readAt = Date.now();
        return { ok: true, resource: resourceContinuation.params.resource, contentType: 'application/json',
          bytesBase64: bytes.toString('base64'), digest };
      },
    });
    installHostResourceWatchSocket({ actionId, digest: () => digest,
      ...(mode === 'finite' ? { openFailure: 'admission_unavailable' } : {}) });
    const account = await captureLazyActionAccountContext(serverId);
    // The local inventory can hold an earlier offline verdict while the admitted read succeeds.
    await publishMachineInventoryForTest(account.accountLifetime.scope, [mode === 'finite'
      ? { ...machineProjection, activity: undefined, active: false } : machineProjection]);
    const { observeEnvironmentHealth } = createDeploymentReadTransport(account.accountLifetime);
    const { screen, controller, updateTab } = await renderTab('settings', detail, { observeEnvironmentHealth },
      { lifetime: account.accountLifetime, serverId });
    const id = 'project-deployments.environment.settings.checks-alerts';
    const passing = t('projects.deployments.checksAllPassing');
    const member = () => screen.findByTestId(`${id}.member.${machineId}`);
    const health = () => screen.findByTestId(`${id}.health`);
    const assertRead = () => {
      expect(member()).not.toBeNull();
      const lastChecked = t('projects.deployments.monitoring.checkedAt', { time: formatServiceCheckMoment(readAt) });
      const summary = screen.getTextContent(member()!);
      expect(summary).toContain(passing);
      if (mode === 'finite') {
        expect(summary).toContain(lastChecked);
        expect(screen.getTextContent(health()!)).toContain(lastChecked);
      } else {
        expect(summary).not.toContain(lastChecked);
        expect(screen.getTextContent(health()!)).not.toContain(lastChecked);
      }
    };
    try {
      await waitForHomeGovernance(assertRead);
      if (mode === 'live') return;
      // The update helper adds its navigation providers on the first update.
      await updateTab('settings');
      await waitForHomeGovernance(assertRead);
      await updateTab('domains');
      await waitForHomeGovernance(() => expect(Boolean(member())).toBe(false));
      const beforeReopen = reads;
      await updateTab('settings');
      await waitForHomeGovernance(() => expect(reads).toBeGreaterThan(beforeReopen));
      await waitForHomeGovernance(assertRead);
      await updateTab('settings', { ...shown, focused: false });
      const beforeFocus = reads;
      await updateTab('settings');
      await waitForHomeGovernance(() => expect(reads).toBeGreaterThan(beforeFocus));
      await waitForHomeGovernance(assertRead);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('leaves an app on a platform without a failed service health read, or a Retry that cannot help', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Platform health', serverUrl: 'https://platform-health.test',
      serverIdentityId: 'srv_platform_health', accountId: 'account-owner', currentAccount: true });
    // No saved check of the person's own, and none shared with them.
    homes.answer(serverId, 'POST /v3/automations/query', { select: input => ({
      body: typeof input === 'object' && input !== null && 'savedHealthWatchers' in input
        ? { savedHealthWatchers: [], nextCursor: null } : { automations: [], nextCursor: null } }) });
    const account = await captureLazyActionAccountContext(serverId);
    const targetLink = createDeploymentTargetLinkHeaderV1({ targetKind: 'workers', machines: [], members: [],
      source: { kind: 'plugin', contribution: { pluginId: 'happier.deploy.cloudflare', localId: 'workers' } } });
    const detail = createDeploymentEnvironmentDetailV1({
      environment: createDeploymentEnvironmentHeaderV1({ serverId, runtimeTargetLinkId: targetLink.id }), targetLinks: [{ targetLink }] });
    const { createDeploymentReadTransport } = await import('./deploymentReadTransport');
    const { observeEnvironmentHealth } = createDeploymentReadTransport(account.accountLifetime);
    const { screen, controller, settle } = await renderTab('settings', detail, { observeEnvironmentHealth },
      { lifetime: account.accountLifetime });
    const { t } = await import('@/text');
    const id = 'project-deployments.environment.settings.checks-alerts';
    try {
      expect(await settle(`${id}.health`)).not.toBeNull();
      await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(t('projects.deployments.monitoring.notChecked')));
      expect(controller.scope.serverId).toBe(serverId);
      expect(screen.findByTestId(`${id}.error`)).toBeNull();
      // Nor a line about services that could still report: no computer runs any.
      expect(screen.findByTestId(`${id}.empty`)).toBeNull();
      expect(screen.findByTestId(`${id}.loading`)).toBeNull();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('opens the health-check trigger editor for this Environment on its controller without creating a trigger', async () => {
    const { PluginEventAutomationEditor } = await import('@/components/automations/editor/PluginEventAutomationEditor');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { createHydratedPlainMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Checks', serverUrl: 'https://checks.test',
      serverIdentityId: 'srv_checks', accountId: 'account-owner', currentAccount: true });
    // No check saved yet: Add check reads the saved ones before it opens the form.
    homes.answer(serverId, 'POST /v3/automations/query', { body: { automations: [], attached: [], nextCursor: null, skippedNotSharedCount: 0 } });
    const account = await captureLazyActionAccountContext(serverId);
    const detail = createDeploymentEnvironmentDetailV1();
    // The Home could run the check too; the form opens on the controller because that computer is online.
    await publishMachineInventoryForTest(account.accountLifetime.scope, [createHydratedPlainMachineFixture({
      id: detail.environment.controllerMachineId!, accountId: 'account-owner', machine: { active: true, activeAt: Date.now() } })]);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() } });
    const id = 'project-deployments.environment.settings.checks-alerts';
    try {
      expect(await settle(`${id}.add`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.add`);
      await waitForHomeGovernance(() => expect(screen.findAllByType(PluginEventAutomationEditor)).toHaveLength(1));
      expect(screen.findByType(PluginEventAutomationEditor).props).toMatchObject({
        serverId: account.accountLifetime.scope.serverId, authoringMachineId: detail.environment.controllerMachineId,
        newSourceSetup: { seed: { monitoringMachineId: detail.environment.controllerMachineId,
          setupInput: { v: 1, subject: { kind: 'environment', environmentId: detail.environment.id } } } },
      });
      expect(homes.requestsFor('/v1/actions/workflow.trigger.add')).toEqual([]);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('saves a mounted Preview toggle after one confirmation of the controller enrollment children', async () => {
    await homes.reset();
    const homeId = `srv_${'8'.repeat(32)}`;
    const serverId = await homes.addHome({ name: 'Mounted Preview review', serverUrl: 'https://mounted-preview-review.test',
      serverIdentityId: homeId, accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const template = { v: 1 as const, enabled: false, forkPreviews: 'off' as const,
      repository: { kind: 'github' as const, deployment: 'https://github.com', repository: 'owner/app' },
      runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [] };
    let detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId: homeId },
      content: { ...base.content, previewTemplate: template } });
    const artifactHeader = { kind: 'deployment-environment.v1', title: detail.content.name };
    const seeded = await account.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
      header: artifactHeader, body: JSON.stringify(detail.content) });
    detail = { ...detail, environment: { ...detail.environment,
      contentHeaderVersion: seeded.revision.headerVersion, contentBodyVersion: seeded.revision.bodyVersion } };
    const initialDetail = detail;
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`, { select: () => ({ body: {
      ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink),
    } }) });
    const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
    const { createActionExecutorBoundaryFixture } = await import('@/dev/testkit/fixtures/actionExecutorBoundary');
    const { ActionExecuteFailureSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
    const { resolveInvocationAuthority } = await import('@happier-dev/protocol/actions/invocationAuthority');
    const { createApprovalArtifact } = await import('@/sync/ops/actions/approvalArtifactWriter');
    const { resolveActionsSettingsV1FromState } = await import('@/sync/domains/settings/actionsSettings');
    const { DeploymentActionInputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const { createPreviewEnrollmentForHost } = await import('../../../../../cli/src/deployments/previewEnrollment');
    const { normalizePluginManifestV2 } = await import('../../../../../cli/src/plugins/manifest/normalize');
    const { projectLoadedPluginContributes } = await import('../../../../../cli/src/plugins/projection/registry/fullProjection');
    const { createResolvedContributionRegistry } = await import('../../../../../cli/src/plugins/projection/registry/createResolvedContributionRegistry');
    const { createPluginRuntimeOccurrenceId } = await import('../../../../../cli/src/plugins/runtime/runtimeSlots');
    const { PLUGIN_MANIFEST } = await import('../../../../../../packages/plugins/scm-github/src/manifest');
    const { GITHUB_CONNECTED_ACCOUNT_SERVICE } = await import('../../../../../../packages/plugins/scm-github/src/observations/githubProviderContracts');
    const manifest = normalizePluginManifestV2(PLUGIN_MANIFEST);
    const contributes = createResolvedContributionRegistry({
      ...projectLoadedPluginContributes({ loadResult: { loadedPlugins: [{ pluginId: manifest.id, manifest, pluginRootPath: '/github',
        manifestPath: '/github/plugin.json', daemonEntryPath: '/github/daemon.js', devDaemonEntryPath: null,
        sourceSpec: { kind: 'package', locator: manifest.id, trustPolicy: 'local_trusted', installPolicy: 'copy' } }], diagnosticsByPluginId: {} },
      provenance: 'external' }),
      occurrenceIdsByPluginId: { [manifest.id]: createPluginRuntimeOccurrenceId(manifest.id) },
    });
    const watcherAccount = { service: GITHUB_CONNECTED_ACCOUNT_SERVICE, accountId: 'fixture-github' };
    let connected = false;
    // The controller's real enrollment owner prepares its workflow effects; the
    // Home HTTP/Artifact fixture below is the persistent storage boundary.
    const enrollment = createPreviewEnrollmentForHost({ serverId: homeId,
      machineId: detail.environment.controllerMachineId,
      readEnvironment: async () => ({ ...detail, targetLinks: detail.targetLinks.map(row => row.targetLink) }),
      listEnvironments: async () => ({ ok: true, items: [], nextCursor: null, coverage: 'complete' }),
      acquirePluginRuntimeRegistryLease: async () => ({ registry: { contributes }, release: async () => {} }),
      listActionFormConnectedAccountOptions: async () => connected ? [{ value: watcherAccount, label: 'Fixture GitHub' }] : [],
    });
    let effects = 0;
    const admissions: Array<Readonly<{ input: unknown; requestId?: string; reviewDigest?: string }>> = [];
    const { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 } = await import('@happier-dev/protocol/automations/automationActionTriggerV1');
    const { createUiActionAutomationPortV1 } = await import('@/sync/ops/actions/actionAutomations');
    homes.answer(serverId, `GET ${AUTOMATION_ACTION_INDEX_HTTP_PATH_V1}`, { body: { v: 1, rows: [] } });
    const receiver = createActionExecutor(createActionExecutorBoundaryFixture({
      actionAutomations: createUiActionAutomationPortV1(account),
      resolveEnvironmentApprovalScope: async () => ({ scope: { kind: 'environment', environmentId: detail.environment.id } }),
      prepareHostReviewedChildren: async ({ actionId, input, context }) => actionId === 'deployments.environments.update'
        ? enrollment.prepare(DeploymentActionInputSchemasV1[actionId].parse(input), context) : null,
      deploymentAction: async (_actionId, raw, context) => {
        const input = DeploymentActionInputSchemasV1['deployments.environments.update'].parse(raw);
        if (input.mode === 'preview') {
          if (input.previewWatcher === 'options' && input.patch?.previewTemplate) {
            const watcher = await enrollment.watchOptions(input.patch.previewTemplate, context);
            if (!watcher || 'ok' in watcher) return watcher ?? { ok: false, error: 'source_unavailable', errorCode: 'source_unavailable' };
            return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision, previewWatcher: watcher };
          }
          return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision,
            forkEligibility: { kind: 'eligible' } };
        }
        if (!input.patch?.previewTemplate) throw new Error('Expected reviewed Preview template update');
        expect(input.patch.previewTemplate).toEqual({ ...template, enabled: true });
        expect(input.previewWatcher).toEqual(watcherAccount);
        const content = { ...detail.content, previewTemplate: input.patch.previewTemplate };
        const saved = await account.updateArtifactDocument({ artifactId: detail.environment.contentArtifactId,
          expectedRevision: { headerVersion: detail.environment.contentHeaderVersion, bodyVersion: detail.environment.contentBodyVersion },
          header: artifactHeader, body: JSON.stringify(content) });
        if (!saved.ok) throw new Error(saved.errorCode);
        detail = createDeploymentEnvironmentDetailV1({ ...detail,
          environment: { ...detail.environment, revision: detail.environment.revision + 1,
            contentHeaderVersion: saved.revision.headerVersion, contentBodyVersion: saved.revision.bodyVersion }, content });
        effects += 1;
        return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision };
      },
      approvalsCreate: ({ request }) => createApprovalArtifact({ request, accountId: account.accountId,
        read: id => account.readArtifact(id, { fresh: true, ownerOnly: true }),
        create: async (artifactId, header, body, idScope) =>
          (await account.createArtifactDocument({ artifactId, header, body, idScope })).artifact }),
    }));
    const boundary = await answerExternalActionAccountForHome(homes, serverId, {
      machineId: detail.environment.controllerMachineId, actionId: 'deployments.environments.update', tokenEpoch: 0,
      deploymentSource: { id: detail.environment.projectSourceId, revision: 1 },
      failure: result => { const parsed = ActionExecuteFailureSchema.safeParse(result); return parsed.success ? parsed.data : null; },
      execute: async (input, transport) => {
        if (!('authentication' in transport.authorization.binding)) throw new Error('Expected signed Home Account admission');
        const receivingAccount = await captureLazyActionAccountContext(serverId);
        try {
          const authority = resolveInvocationAuthority({ credential: transport.authorization.binding.authentication.kind,
            surface: transport.invocation.surface, actionId: 'deployments.environments.update' });
          if (!(typeof input === 'object' && input !== null && 'mode' in input)) admissions.push({ input,
            requestId: transport.requestId, reviewDigest: transport.invocation.presentUserConfirmation?.reviewDigest });
          const result = await receiver.execute('deployments.environments.update', input, {
            surface: transport.invocation.surface, authority, actionCaller: transport.invocation.caller,
            actionsSettings: resolveActionsSettingsV1FromState({ settings: await receivingAccount.readSettings() }),
            presentUserConfirmation: transport.invocation.presentUserConfirmation,
            serverId, serverIdentityId: homeId, runtimeAccountId: account.accountId,
            externalActionTarget: transport.target, externalActionExecutionAuthorization: transport.authorization,
            originalActionEnvelope: transport.envelope, actionRequestId: transport.requestId,
            signExternalActionApprovalInput: ({ actionId, input: reviewed, target, requesterConfirmation, sessionTargetsV1 }) =>
              boundary.signApprovalInput({ authorizationToken: transport.authorization.token, actionId, input: reviewed, target,
                ...(requesterConfirmation ? { requesterConfirmation } : {}), ...(sessionTargetsV1 ? { sessionTargetsV1 } : {}) }),
          });
          return result.ok ? result.result : result;
        } finally { receivingAccount.dispose(); }
      },
    });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const transport = (await import('./deploymentReadTransport')).createDeploymentReadTransport(account.accountLifetime);
    const { Modal } = await import('@/modal');
    vi.mocked(Modal.show).mockClear();
    const mounted = await renderTab('settings', detail, { readEnvironment: transport.readEnvironment },
      { serverId, environmentActions: actions, lifetime: account.accountLifetime });
    let reloaded: Awaited<ReturnType<typeof renderTab>> | undefined;
    let mountedDisposed = false;
    const id = 'project-deployments.environment.settings.previews.template';
    try {
      expect(await mounted.settle(`${id}.enabled`)).not.toBeNull();
      expect(Modal.show).not.toHaveBeenCalled();
      expect(effects).toBe(0);
      await mounted.screen.pressByTestIdAsync(`${id}.enabled`);
      expect(await mounted.settle(`${id}.watcher.connect`), mounted.screen.getTextContent()).not.toBeNull();
      expect(admissions).toEqual([]);
      expect(effects).toBe(0);
      connected = true;
      await mounted.screen.pressByTestIdAsync(`${id}.enabled`);
      expect(await mounted.settle('actions.confirmation-review.decision-approve')).not.toBeNull();
      await act(async () => {});
      expect(effects).toBe(0);
      const reviews = vi.mocked(Modal.show).mock.calls.filter(([config]) => config.chrome?.testID === 'actions.confirmation-review.modal');
      expect(reviews).toHaveLength(1);
      expect(reviews[0]?.[0].props).toMatchObject({ actionId: 'deployments.environments.update',
        preview: { summary: expect.any(String) } });
      expect(JSON.stringify(reviews[0]?.[0].props?.preview)).toContain('workflow.trigger.add');
      await mounted.screen.pressByTestIdAsync('actions.confirmation-review.decision-approve');
      await vi.waitFor(() => expect(effects).toBe(1));
      // The controller refuses before effects, then admits the exact carried
      // review after the person answers it once on the mounted UI host.
      expect(admissions).toHaveLength(2);
      expect(admissions[0]?.requestId).toEqual(expect.any(String));
      expect(detail.content.previewTemplate?.enabled).toBe(true);
      await mounted.screen.unmount(); mounted.controller.retire(); mountedDisposed = true;
      reloaded = await renderTab('settings', initialDetail, { readEnvironment: transport.readEnvironment },
        { serverId, environmentActions: actions, lifetime: account.accountLifetime });
      const enabled = await reloaded.settle(`${id}.enabled`);
      expect(enabled, reloaded.screen.getTextContent()).not.toBeNull();
      const { Switch } = await import('@/components/ui/forms/Switch');
      expect(enabled!.findByType(Switch).props.value).toBe(true);
      expect(effects).toBe(1);
      expect(homes.artifacts(serverId).list().map(row => row.id)).toEqual([detail.environment.contentArtifactId]);
      expect(homes.requestsFor('/v1/actions/approval.request.create')).toHaveLength(0);
    } finally {
      await reloaded?.screen.unmount(); reloaded?.controller.retire();
      if (!mountedDisposed) { await mounted.screen.unmount(); mounted.controller.retire(); }
      account.dispose(); await homes.reset();
    }
  });

  it('keeps saying how long ago a preview changed while Settings stays open', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Preview ages', serverUrl: 'https://preview-ages.test', accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, previewTemplate: {
      v: 1, enabled: true, forkPreviews: 'off', repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/shop' },
      runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [] } } });
    const changedAtMs = Date.UTC(2026, 0, 1);
    const preview = createDeploymentEnvironmentHeaderV1({ serverId, id: 'preview-17', purpose: 'preview', previewRepositoryId: 'repository',
      previewTemplateEnvironmentId: detail.environment.id, previewPullRequestId: 'pr:17', previewTargetLinkId: 'target', updatedAtMs: changedAtMs });
    await account.createArtifactDocument({ artifactId: preview.contentArtifactId,
      header: { kind: 'deployment-environment.v1', title: 'Preview 17' }, body: '{}' });
    homes.answer(serverId, '/v1/deployments/environments', { body: { ok: true, items: [preview], nextCursor: null } });
    const { formatRelativeTime } = await import('@/utils/time/formatShortRelativeTime');
    vi.useFakeTimers({ now: changedAtMs, shouldAdvanceTime: true });
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime });
    const id = 'project-deployments.environment.settings.previews.preview-17';
    try {
      expect(await settle(id)).not.toBeNull();
      expect(screen.getTextContent()).toContain(formatRelativeTime(changedAtMs, changedAtMs));
      await act(async () => { await vi.advanceTimersByTimeAsync(60 * 60_000); });
      expect(screen.getTextContent()).toContain(formatRelativeTime(changedAtMs, changedAtMs + 60 * 60_000));
    } finally { await screen.unmount(); vi.useRealTimers(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('shows the preview template it carries: on, where previews run, their address, data and that forks get none', async () => {
    const base = createDeploymentEnvironmentDetailV1();
    const runtimeLinkId = base.environment.runtimeTargetLinkId ?? base.targetLinks[0]!.targetLink.id;
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, previewTemplate: {
      v: 1, enabled: true, forkPreviews: 'off',
      repository: { kind: 'github', deployment: 'https://github.example/enterprise', repository: 'owner/app' },
      runtimeTargetLinkId: runtimeLinkId,
      domain: { domainId: 'wildcard', templateSlug: 'app', hostnamePattern: 'pr-{number}.preview.happier.dev' },
      bindingBlueprints: [],
      data: [{ kind: 'managed', dataTargetLinkId: 'neon-link', ownership: 'providerNative',
        parentBranchRef: { providerProjectId: 'neon-project', branchId: 'main' } }],
    } } });
    const settled = { ok: true as const, environmentId: detail.environment.id, revision: detail.environment.revision + 1 };
    const updateEnvironment = vi.fn(async (..._args: unknown[]) => settled);
    const { screen, controller, settle } = await renderTab('settings', detail, {},
      { environmentActions: { setController: vi.fn(), updateEnvironment } });
    const id = 'project-deployments.environment.settings.previews.template';
    const template = detail.content.previewTemplate!;
    try {
      expect(await settle(`${id}.enabled`)).not.toBeNull();
      const text = screen.getTextContent();
      expect(text).toContain('On for new pull requests');
      expect(text).toContain('A branch of the database');
      // The template runs on this Environment's own runtime link: the production-target warning shows.
      expect(text).toContain('Previews share the production target');
      expect(screen.findByTestId(`${id}.forks`)).not.toBeNull();
      // A manager edits the template; each change saves the whole template once through environments.update.
      await screen.pressByTestIdAsync(`${id}.enabled`);
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { previewTemplate: { ...template, enabled: false } });
      const { FieldValueItem } = await import('@/components/ui/forms/FieldValueItem');
      const address = screen.findAllByType(FieldValueItem).find((node) => node.props.testID === `${id}.address`)!;
      expect(address.props.value).toBe('pr-{number}.preview.happier.dev');
      await act(async () => { address.props.onCommit('pr-{number}.staging.happier.dev'); });
      await screen.pressByTestIdAsync(`${id}.domain.save`);
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { previewTemplate: { ...template,
        domain: { ...template.domain!, hostnamePattern: 'pr-{number}.staging.happier.dev' } } });
      const { SegmentedChoiceItem } = await import('@/components/ui/lists/SegmentedChoiceItem');
      const data = screen.findAllByType(SegmentedChoiceItem).find((node) => node.props.testID === `${id}.data`)!;
      // Its own database needs a catalog data choice this template never had, so it isn't offered as if it could save.
      expect(data.props.options.find((option: { id: string }) => option.id === 'own')).toMatchObject({ disabled: true });
      await act(async () => data.props.onChange('none'));
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { previewTemplate: { ...template, data: [] } });
      const { DeploymentEnvironmentUpdateInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
      // An agent sends the same patch to the same Action.
      for (const call of updateEnvironment.mock.calls) {
        expect(DeploymentEnvironmentUpdateInputV1Schema.safeParse({ serverId: 'srv', environmentId: detail.environment.id,
          expectedRevision: 1, contentArtifactId: detail.environment.contentArtifactId,
          contentHeaderVersion: detail.environment.contentHeaderVersion, contentBodyVersion: detail.environment.contentBodyVersion,
          patch: call[1] }).success).toBe(true);
      }
    } finally { await screen.unmount(); controller.retire(); }
  });

  it.each([
    { kind: 'eligible' as const },
    { kind: 'ineligible' as const, reason: 'production_workload' as const },
    { kind: 'unavailable' as const, reason: 'inventory_incomplete' as const },
  ])('prepares fork opt-in through the canonical Action before offering it ($kind)', async forkEligibility => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Fork preview policy', serverUrl: 'https://fork-preview-policy.test',
      serverIdentityId: `srv_${'7'.repeat(32)}`, accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const template = { v: 1 as const, enabled: true, forkPreviews: 'off' as const,
      repository: { kind: 'github' as const, deployment: 'https://github.com', repository: 'acme/shop' },
      runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [] };
    const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId },
      content: { ...base.content, previewTemplate: template } });
    const requests: unknown[] = [];
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { DeploymentActionInputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`,
      { body: { ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink) } });
    await answerExternalActionAccountForHome(homes, serverId, { machineId: detail.environment.controllerMachineId,
      actionId: 'deployments.environments.update', tokenEpoch: 0, execute: raw => {
        const input = DeploymentActionInputSchemasV1['deployments.environments.update'].parse(raw);
        requests.push(input);
        expect(input.patch?.previewTemplate).toEqual({ ...template, forkPreviews: 'approveEachCommit' });
        return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision,
          ...(input.mode === 'preview' ? { forkEligibility } : {}) };
      } });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('settings', detail, {},
      { environmentActions: actions, lifetime: account.accountLifetime });
    const id = 'project-deployments.environment.settings.previews.template.forkPolicy';
    try {
      expect(await settle(id)).not.toBeNull();
      const { SegmentedChoiceItem } = await import('@/components/ui/lists/SegmentedChoiceItem');
      const picker = () => screen.findAllByType(SegmentedChoiceItem).find(node => node.props.testID === id)!;
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]).toMatchObject({ mode: 'preview' });
      expect(template.forkPreviews).toBe('off');
      await vi.waitFor(() => expect(picker().props.options.find((option: { id: string }) => option.id === 'approveEachCommit')?.disabled)
        .toBe(forkEligibility.kind !== 'eligible'));
      if (forkEligibility.kind === 'eligible') {
        await act(async () => picker().props.onChange('approveEachCommit'));
        await vi.waitFor(() => expect(requests).toHaveLength(2));
        expect(requests[1]).not.toHaveProperty('mode');
      } else expect(requests).toHaveLength(1);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('prepares fork placement only when placement facts change, not unrelated template edits', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Fork placement edits', serverUrl: 'https://fork-placement-edits.test',
      serverIdentityId: `srv_${'6'.repeat(32)}`, accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const alternateRuntimeId = `${base.environment.runtimeTargetLinkId}-alternate`;
    const initial = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId },
      targetLinks: [...base.targetLinks, { ...base.targetLinks[0]!,
        targetLink: { ...base.targetLinks[0]!.targetLink, id: alternateRuntimeId } }],
      content: { ...base.content, previewTemplate: { v: 1, enabled: true, forkPreviews: 'off',
        repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/shop' },
        runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [] } } });
    const requests: unknown[] = [];
    let refuseNext = false;
    homes.answer(serverId, `GET /v1/deployments/environments/${initial.environment.id}`,
      { body: { ok: true, environment: initial.environment, targetLinks: initial.targetLinks.map(row => row.targetLink) } });
    await answerExternalActionAccountForHome(homes, serverId, { machineId: initial.environment.controllerMachineId,
      actionId: 'deployments.environments.update', tokenEpoch: 0, execute: raw => {
        requests.push(raw);
        if (refuseNext) { refuseNext = false; return { ok: false, error: 'deployment_unavailable' }; }
        return { ok: true, environmentId: initial.environment.id, revision: initial.environment.revision,
          forkEligibility: { kind: 'eligible' } };
      }, failure: result => result && typeof result === 'object' && 'ok' in result && result.ok === false
        && 'error' in result && typeof result.error === 'string' ? { errorCode: result.error, error: result.error } : null });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, initial.environment.projectSourceId);
    const { PreviewTemplateRows } = await import('./DeploymentPreviewTemplateRows');
    const controller = createDeploymentReadControllerV1({ scope: { ...scope, serverId }, transport: {
      listEnvironments: async () => ({ ok: true, value: { items: [], nextCursor: null } }),
      readEnvironment: async () => ({ ok: true, value: initial }),
      listHistory: async () => ({ ok: true, value: { ok: true, items: [], nextCursor: null } }),
      readReceipt: async () => ({ ok: true, value: createDeploymentReceiptDetailV1() }),
    } });
    const readInitial = { ...initial, runtimeTargetLink: null, memberVersions: {}, secretRevisions: [], builtInUrls: [] };
    let changeDetail: React.Dispatch<React.SetStateAction<typeof readInitial>> = () => {};
    function Harness() {
      const [detail, setDetail] = React.useState(readInitial);
      changeDetail = setDetail;
      return <PreviewTemplateRows detail={detail} controller={controller} demand={shown} machineName={id => id}
        onSave={() => {}} saving={false} inspect={null} prepareDefaults={null}
        prepareForkPolicy={actions.preparePreviewForkPolicy} lifetime={account.accountLifetime} testID="fork-placement" />;
    }
    const screen = await renderScreen(<Harness />);
    try {
      const { SegmentedChoiceItem } = await import('@/components/ui/lists/SegmentedChoiceItem');
      const prepared = () => expect(screen.findAllByType(SegmentedChoiceItem).find(node => node.props.testID === 'fork-placement.forkPolicy')
        ?.props.options.find((option: { id: string }) => option.id === 'approveEachCommit')?.disabled).toBe(false);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      await vi.waitFor(prepared);
      await act(async () => changeDetail(detail => ({ ...detail, content: { ...detail.content,
        previewTemplate: { ...detail.content.previewTemplate!, bindingBlueprints: [{ purpose: 'variable', name: 'PUBLIC_URL',
          phase: 'runtime', source: { kind: 'deploymentFact', fact: 'primaryUrl' } }] } } })));
      await vi.waitFor(prepared);
      expect(requests).toHaveLength(1);
      await act(async () => changeDetail(detail => ({ ...detail, content: { ...detail.content,
        previewTemplate: { ...detail.content.previewTemplate!, domain: { domainId: 'preview-domain', templateSlug: 'app',
          hostnamePattern: 'pr-{number}.example.test' }, data: [...detail.content.previewTemplate!.data] } } })));
      await vi.waitFor(prepared);
      expect(requests).toHaveLength(1);
      await act(async () => changeDetail(detail => ({ ...detail, environment: { ...detail.environment, buildMachineId: 'builder-b' } })));
      await vi.waitFor(() => expect(requests).toHaveLength(2));
      await act(async () => changeDetail(detail => ({ ...detail, environment: { ...detail.environment, protection: 'production' } })));
      await vi.waitFor(() => expect(requests).toHaveLength(3));
      await act(async () => changeDetail(detail => ({ ...detail, content: { ...detail.content,
        previewTemplate: { ...detail.content.previewTemplate!, runtimeTargetLinkId: alternateRuntimeId } } })));
      await vi.waitFor(() => expect(requests).toHaveLength(4));
      await act(async () => changeDetail(detail => ({ ...detail, targetLinks: detail.targetLinks.map(row => ({ ...row,
        targetLink: { ...row.targetLink, revision: row.targetLink.revision + 1 } })) })));
      await vi.waitFor(() => expect(requests).toHaveLength(5));
      refuseNext = true;
      await act(async () => changeDetail(detail => ({ ...detail, environment: { ...detail.environment, buildMachineId: 'builder-c' } })));
      await vi.waitFor(() => expect(screen.findByTestId('fork-placement.forkPolicy.retry')).not.toBeNull());
      expect(requests).toHaveLength(6);
      await screen.pressByTestIdAsync('fork-placement.forkPolicy.retry');
      await vi.waitFor(() => expect(requests).toHaveLength(7));
      await vi.waitFor(prepared);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('offers a managed branch for an unseeded template with a linked database, without reading provider branches before selection', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Preview database', serverUrl: 'https://preview-database.test', accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, previewTemplate: {
      v: 1, enabled: true, forkPreviews: 'off', repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/shop' },
      runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [],
    } }, targetLinks: [...base.targetLinks, { targetLink: createDeploymentTargetLinkHeaderV1({ id: 'managed-data', role: 'data',
      targetKind: 'managed', machines: [], members: [], source: { kind: 'plugin', contribution: { pluginId: 'com.example.database', localId: 'database' } } }),
      content: { providerIdentity: { providerAccountId: 'organization', providerResourceId: 'project', providerEnvironment: 'main' },
        providerEnvironment: { kind: 'native', selection: { branchId: 'main' } }, credentialPrincipal: { kind: 'account', accountId: 'account-owner',
          purpose: { consumer: { pluginId: 'com.example.database', localId: 'link' }, purpose: 'database.manage' },
          target: { kind: 'account', account: { service: { pluginId: 'com.example.database', localId: 'database' }, accountId: 'token' } } } } }] });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { environmentActions: actions, lifetime: account.accountLifetime });
    const id = 'project-deployments.environment.settings.previews.template';
    try {
      expect(await settle(`${id}.data`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.branch.parent`)).toBeNull();
      // The rendered segment is pressable: choosing it opens the parent picker.
      await screen.pressByTestIdAsync(`${id}.data:branch`);
      expect(await settle(`${id}.branch.parent`)).not.toBeNull();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it.each(['empty', 'capture'] as const)('authors an unseeded native preview with %s data and a localized template title through the existing intent writer', async mode => {
    await homes.reset();
    // The app entry initializes sync before a Saved Secret catalog consumer mounts.
    await (await import('@/dev/testkit/harness/syncSingletonLoader')).loadSyncSingletonForTests();
    const serverUrl = 'https://native-preview-intent.test';
    const serverIdentityId = 'srv_native_intent';
    const serverId = await homes.addHome({ name: 'Native intent', serverUrl, serverIdentityId,
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const { readFile } = await import('node:fs/promises');
    const { DeploymentTemplateV1Schema } = await import('@happier-dev/protocol/registries');
    const { deriveMarketplaceSourceId } = await import('@happier-dev/protocol/marketplace');
    const { createPromptLibraryCatalogBoundary } = await import('@/dev/testkit/harness/promptLibraryCatalogBoundary');
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { storage } = await import('@/sync/domains/state/storage');
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const { DeploymentActionInputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const { DeploymentBackupActionInputSchemasV1, DeploymentBackupInventoryResultV1Schema } = await import('@happier-dev/protocol/deployments/deploymentBackupActionsV1');
    const { DeploymentBackupConfigurationV1Schema } = await import('@happier-dev/deployments/contracts/v1');
    const { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 } = await import('@happier-dev/deployment-protocol');
    const { SavedSecretCatalogEntryV1Schema } = await import('@happier-dev/protocol/account/settings/savedSecretCatalogV1');
    const { SharedSavedSecretListOutputV1Schema } = await import('@happier-dev/protocol/account/settings/savedSecretResourceActionsV1');
    const { getSavedSecretCatalogSnapshot } = await import('@/sync/store/settings/savedSecretCatalogSnapshot');
    const { PLUGIN_MANIFEST } = await import('../../../../../../packages/plugins/backup-destinations/src/manifest');
    const { PluginProjectionV2Schema } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
    const { DaemonContributionRegistryProjectionDescribeResponseSchema } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
    const catalogUrl = `${serverUrl}/apps.json`;
    const sourceId = deriveMarketplaceSourceId(catalogUrl);
    const catalog = createPromptLibraryCatalogBoundary({ records: [{ key: 'registry-sources', value: { v: 2,
      sources: [{ id: sourceId, title: 'Apps', url: catalogUrl, format: 'happier-catalog', kinds: ['app'], enabled: true, addedAt: 1 }],
      disabledSourceIds: [] } }] });
    for (const path of ['/v1/account/entity-rows/prompt-library', '/v1/account/entity-rows/prompt-library/registry-sources']) {
      homes.answer(serverId, path, { body: await (await catalog.handle(path))!.json() });
    }
    const bundled: unknown = JSON.parse(await readFile(new URL('../../../../../../packages/plugins/deployment-templates/resources/registry/apps.json', import.meta.url), 'utf8'));
    if (!bundled || typeof bundled !== 'object' || !('apps' in bundled) || !Array.isArray(bundled.apps)) throw new Error('Expected bundled catalog');
    const entry: unknown = bundled.apps.find((row: { itemId: string }) => row.itemId === 'postgresql');
    if (!entry || typeof entry !== 'object' || !('app' in entry)) throw new Error('Expected canonical PostgreSQL');
    const app = { ...DeploymentTemplateV1Schema.parse(entry.app),
      title: { key: 'preview.databaseTitle', fallback: 'Localized PostgreSQL template' } };
    homes.answer(serverId, '/apps.json', { body: { schemaVersion: 1, apps: [{ itemId: 'postgresql', app }] } });
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId: serverIdentityId }, content: { ...base.content,
      previewTemplate: { v: 1, enabled: true, forkPreviews: 'off', repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/shop' },
        runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [] } } });
    const destination = PLUGIN_MANIFEST.contributes.backupDestinations!.find(row => row.id === 'local')!;
    const backup = DeploymentBackupConfigurationV1Schema.parse({ configRevision: 1,
      destinationRef: { pluginId: PLUGIN_MANIFEST.id, localId: destination.id }, occurrenceId: destination.id,
      config: { path: '/source-backups' }, sources: [{ kind: 'dump', sourceId: 'source-postgres', service: 'postgres', consistency: 'logical' }],
      credentialBindings: [{ purpose: 'backupDestination', configKey: 'destination', role: 'repositoryPassword' }],
      ownership: { environmentId: 'source-data', prefix: 'source' }, retention: { kind: 'keepEverything' } });
    const sourceLink = createDeploymentTargetLinkHeaderV1({ id: 'source-runtime', environmentId: 'source-data',
      contentArtifactId: 'source-runtime-content', activeDeploymentId: 'source-deploy' });
    const sourceDetail = createDeploymentEnvironmentDetailV1({
      environment: { ...base.environment, id: 'source-data', serverId: serverIdentityId, projectSourceId: 'another-project',
        runtimeTargetLinkId: sourceLink.id, contentArtifactId: 'source-data-content' },
      targetLinks: [{ targetLink: sourceLink, content: base.targetLinks[0]!.content }],
      content: { ...base.content, name: 'Shared PostgreSQL', backup, template: {
        templateRef: { sourceId: 'source-catalog', itemId: 'postgres', version: '1', ref: { kind: 'version', version: '1' } },
        definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` }, services: ['postgres'],
        data: [{ engine: 'postgres', service: 'postgres' }] } },
    });
    await account.createArtifactDocument({ artifactId: sourceDetail.environment.contentArtifactId,
      header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: sourceDetail.content.name }, body: JSON.stringify(sourceDetail.content) });
    await account.createArtifactDocument({ artifactId: sourceLink.contentArtifactId,
      header: { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, title: 'Source runtime' }, body: JSON.stringify(base.targetLinks[0]!.content) });
    homes.answer(serverId, '/v1/deployments/environments', { select: (_body, request) => {
      expect(new URL(request.url).searchParams.has('projectSourceId')).toBe(false);
      return { body: { ok: true, items: [sourceDetail.environment], nextCursor: null } };
    } });
    for (const row of [detail, sourceDetail]) homes.answer(serverId, `GET /v1/deployments/environments/${row.environment.id}`,
      { body: { ok: true, environment: row.environment, targetLinks: row.targetLinks.map(link => link.targetLink) } });
    const ref = formatSharedSavedSecretRefV1('preview-backup-password');
    const secret = SavedSecretCatalogEntryV1Schema.parse({ ref, source: 'shared_resource', relationship: 'owner',
      name: 'Preview backup password', kind: 'apiKey', encryptionMode: 'plain', ownerAccountId: 'account-owner', revision: 7,
      materialStatus: 'ready', audience: { accounts: [], teams: [], groups: [] }, capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } });
    homes.answer(serverId, '/v1/account/saved-secrets/resources', { body: SharedSavedSecretListOutputV1Schema.parse({ resources: [secret] }) });
    const machineId = detail.environment.controllerMachineId;
    storage.setState({ settingsScope: account.accountLifetime.scope, profileScope: account.accountLifetime.scope, endpointStatus: 'online' });
    storage.getState().activateProfileScope(account.accountLifetime.scope);
    await publishMachineInventoryForTest(account.accountLifetime.scope, [createMachineFixture({ id: machineId, activeAt: Date.now() })]);
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    machineProjectionReplies.set(machineId, DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
      projection: PluginProjectionV2Schema.parse({ v: 2, generation: 1, familiesById: { backupDestinations: {
        family: 'backupDestinations', entriesById: { [`${PLUGIN_MANIFEST.id}/${destination.id}`]: {
          id: `${PLUGIN_MANIFEST.id}/${destination.id}`, pluginId: PLUGIN_MANIFEST.id, pluginVersion: PLUGIN_MANIFEST.version, definition: destination } } } } }) }));
    const snapshotId = 'c'.repeat(64);
    let inventoryReads = 0;
    await answerExternalActionAccountForHome(homes, serverId, { machineId, installationId: sourceLink.members[0]!.installationId,
      actionId: 'deployments.backups.inventory', tokenEpoch: 0,
      execute: raw => {
        const input = DeploymentBackupActionInputSchemasV1['deployments.backups.inventory'].parse(raw);
        expect(input).toMatchObject({ environmentId: sourceDetail.environment.id, targetLinkId: sourceLink.id, deploymentId: 'source-deploy' });
        inventoryReads++;
        return DeploymentBackupInventoryResultV1Schema.parse({ kind: 'inventory', environmentId: sourceDetail.environment.id, configRevision: 1, repositoryId: 'a'.repeat(64), snapshots: [
          { source: { sourceId: 'source-postgres', kind: 'dump' }, snapshot: { snapshotId, treeId: 'd'.repeat(64),
            hostname: 'source', time: '2026-11-09T10:00:00Z', paths: ['dump'], tags: [] },
            verification: { kind: 'verified', backupOperationId: 'source-capture', configRevision: 1 } } ] });
      } });
    const saved: Readonly<{ data?: unknown }>[] = [];
    await answerExternalActionAccountForHome(homes, serverId, { machineId, installationId: sourceLink.members[0]!.installationId,
      actionId: 'deployments.environments.update', tokenEpoch: 0,
      execute: raw => {
        const input = DeploymentActionInputSchemasV1['deployments.environments.update'].parse(raw);
        if (input.mode !== 'preview' && input.patch?.previewTemplate) saved.push(input.patch.previewTemplate);
        return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision + 1,
          ...(input.mode === 'preview' ? { forkEligibility: { kind: 'unavailable', reason: 'placement_unavailable' } } : {}) };
      } });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { serverId, environmentActions: actions, lifetime: account.accountLifetime });
    const id = 'project-deployments.environment.settings.previews.template';
    const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
    const diagnostics = () => JSON.stringify({
      rendered: screen.getTextContent().slice(-3500), inventoryReads,
      paths: homes.requests.map(request => request.path).slice(-12),
      failures: screen.findAllByType(SurfaceStateCard).map(node => ({ testID: node.props.testID, code: node.props.diagnosticCode })),
      secretCatalog: getSavedSecretCatalogSnapshot(account.accountLifetime.scope),
    });
    try {
      expect(await settle(`${id}.data`)).not.toBeNull();
      expect(inventoryReads).toBe(0);
      await screen.pressByTestIdAsync(`${id}.data:own`);
      expect(await settle(`${id}.native.picker`)).not.toBeNull();
      const rowId = `store.kind.app.row.app|${sourceId}|postgresql`;
      expect(await settle(rowId)).not.toBeNull();
      await screen.pressByTestIdAsync(rowId);
      await waitForHomeGovernance(async () => { await act(async () => {});
        expect(screen.getTextContent()).toContain('Localized PostgreSQL template'); });
      if (mode === 'empty') {
        expect(await settle(`${id}.native.empty.save`)).not.toBeNull();
        expect(inventoryReads).toBe(0);
        await screen.pressByTestIdAsync(`${id}.native.empty.save`);
        await vi.waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0]!.data).toEqual([{ kind: 'template', templateRef: expect.objectContaining({
          sourceId, itemId: 'postgresql', version: expect.any(String) }), dataExportNames: Object.keys(app.exports ?? {}) }]);
        expect(inventoryReads).toBe(0);
        expect(homes.requests.filter(request => /\/v1\/actions\/deployments\.(templates\.instantiate|backups\.(configure|run|restore))($|\/)/.test(request.path))).toEqual([]);
        return;
      }
      expect(await settle(`${id}.native.source:source-data`), diagnostics()).not.toBeNull();
      expect(inventoryReads).toBe(0);
      await screen.pressByTestIdAsync(`${id}.native.source:source-data`);
      expect(await settle(`${id}.native.capture`), diagnostics()).not.toBeNull();
      expect(inventoryReads).toBe(1);
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      const captures = screen.findAllByType(DropdownMenu).find(node => node.props.testID === `${id}.native.capture`)!;
      await act(async () => captures.props.onSelect(snapshotId));
      expect(await settle(`${id}.native.backup.path.input`), diagnostics()).not.toBeNull();
      expect(screen.findByTestId(`${id}.native.backup.test`)).toBeNull();
      expect(screen.findByTestId(`${id}.native.backup.initialize`)).toBeNull();
      expect(saved).toEqual([]);
      await act(async () => screen.changeTextByTestId(`${id}.native.backup.path.input`, '/preview-backups'));
      await act(async () => screen.changeTextByTestId(`${id}.native.backup.prefix`, 'pull-requests'));
      await screen.pressByTestIdAsync(`${id}.native.backup.role.repositoryPassword.choose`);
      const { SavedSecretChoiceList } = await import('@/components/secrets/SavedSecretChoiceList');
      const secretChoices = screen.findByType(SavedSecretChoiceList);
      const secretRow = `${secretChoices.props.testIDPrefix}:saved:${ref}`;
      expect(await settle(secretRow), diagnostics()).not.toBeNull();
      await screen.pressByTestIdAsync(secretRow);
      await screen.pressByTestIdAsync(`${id}.native.backup.save`);
      await vi.waitFor(() => expect(saved, diagnostics()).toHaveLength(1));
      expect(saved[0]!.data).toEqual([{ kind: 'template', templateRef: expect.objectContaining({ sourceId, itemId: 'postgresql', version: expect.any(String) }),
        dataExportNames: Object.keys(app.exports ?? {}), copyFrom: { environmentId: sourceDetail.environment.id, targetLinkId: sourceLink.id,
          deploymentId: 'source-deploy', snapshotId, backupOperationId: 'source-capture' },
        destinationBackup: { configuration: { configRevision: 1, destinationRef: { pluginId: PLUGIN_MANIFEST.id, localId: 'local' }, occurrenceId: 'local',
          config: { path: '/preview-backups' }, sources: [{ kind: 'dump', sourceId: JSON.stringify(['dump', app.data!.service]), service: app.data!.service, consistency: 'logical' }],
          credentialBindings: [{ purpose: 'backupDestination', configKey: 'destination', role: 'repositoryPassword' }], retention: { kind: 'keepEverything' } },
          prefix: 'pull-requests', bindings: [{ purpose: 'backupDestination', configKey: 'destination', role: 'repositoryPassword',
            source: { kind: 'secret', ref, resourceRevision: 7 } }] } }]);
      expect(homes.requests.filter(request => /\/v1\/actions\/deployments\.(templates\.instantiate|backups\.(configure|run|restore))($|\/)/.test(request.path))).toEqual([]);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it.each(['saved', 'initial'] as const)('opens the database catalog for an unseeded native preview choice (%s)', async phase => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Native preview database', serverUrl: 'https://native-preview-database.test', serverIdentityId: 'srv_native_entry',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1({ environment: { ...createDeploymentEnvironmentHeaderV1(), serverId } });
    const detail = phase === 'initial' ? base : createDeploymentEnvironmentDetailV1({ environment: base.environment, content: { ...base.content, previewTemplate: {
      v: 1, enabled: true, forkPreviews: 'off', repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/shop' },
      runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [],
    } } });
    homes.answer(serverId, `GET /v1/projects/sources/${detail.environment.projectSourceId}`, { body: { ok: true, canManage: true,
      source: { id: detail.environment.projectSourceId, revision: 1, name: 'shop', owner: { kind: 'account', accountId: 'account-owner' }, audience: [],
        createdByAccountId: 'account-owner',
        repository: { provider: { id: 'happier.scm.forge.github/github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
          repository: { nameWithOwner: 'acme/shop' }, protocol: 'https' } } } });
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
      body: { ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink) },
    });
    await answerExternalActionAccountForHome(homes, serverId, { machineId: detail.environment.controllerMachineId,
      actionId: 'deployments.environments.update', tokenEpoch: 0, execute: async raw => {
        const { DeploymentActionInputSchemasV1 } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
        const input = DeploymentActionInputSchemasV1['deployments.environments.update'].parse(raw);
        expect(input.mode).toBe('preview');
        if (input.previewWatcher === 'options') {
          const service = { pluginId: 'happier.scm.forge.github', localId: 'github' };
          return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision,
            previewWatcher: { service, options: [{ value: { service, accountId: 'fixture-github' }, label: 'Fixture GitHub' }] } };
        }
        return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision,
          creationDefaults: { values: { retainPreviousDeployments: 1, previewDatabase: 'own' },
            sources: { retainPreviousDeployments: 'builtin', previewDatabase: 'account' } },
          forkEligibility: { kind: 'unavailable', reason: 'placement_unavailable' } };
      } });
    const actions = (await import('./deploymentActions')).createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { serverId, environmentActions: actions, lifetime: account.accountLifetime });
    const id = 'project-deployments.environment.settings.previews.template';
    try {
      if (phase === 'initial') {
        expect(await settle(`${id}.setup`)).not.toBeNull();
        await screen.pressByTestIdAsync(`${id}.setup`);
      }
      expect(await settle(`${id}.data`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.data:own`);
      expect(await settle(`${id}.native.picker`)).not.toBeNull();
      if (phase === 'initial') {
        // Dismissal is the native modal boundary; the real setup draft and segmented control remain mounted.
        const { Modal } = await import('@/modal');
        await act(async () => Modal.hideAll());
        expect(screen.findByTestId(`${id}.native.picker`)).toBeNull();
        expect(screen.findByTestId(`${id}.setup.save`)?.props.disabled).toBe(true);
        await screen.pressByTestIdAsync(`${id}.data:own`);
        expect(await settle(`${id}.native.picker`)).not.toBeNull();
      }
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('opens Configure Previews runtime and first-address choices beyond four links', async () => {
    const base = createDeploymentEnvironmentDetailV1();
    const links = Array.from({ length: 5 }, (_, index) => ({ ...base.targetLinks[0]!, targetLink:
      createDeploymentTargetLinkHeaderV1({ id: `runtime-${index}`, machines: [`machine-${index}`],
        members: [{ machineId: `machine-${index}`, installationId: `installation-${index}`, state: 'active' }] }) }));
    const template = { v: 1 as const, enabled: true, forkPreviews: 'off' as const,
      repository: { kind: 'github' as const, deployment: 'https://github.com', repository: 'acme/shop' },
      runtimeTargetLinkId: 'runtime-0', domain: null, bindingBlueprints: [], data: [] };
    const detail = createDeploymentEnvironmentDetailV1({ targetLinks: links,
      environment: { ...base.environment, runtimeTargetLinkId: 'runtime-0' },
      content: { ...base.content, previewTemplate: template } });
    const updateEnvironment = vi.fn(async (..._args: unknown[]) => ({ ok: true as const,
      environmentId: detail.environment.id, revision: detail.environment.revision + 1 }));
    const { screen, controller, settle } = await renderTab('settings', detail,
      { listDomains: async () => ({ ok: true, value: { items: [domain('wildcard', '*.preview.example', 'active')], nextCursor: null } }) },
      { environmentActions: { setController: vi.fn(), updateEnvironment } });
    const id = 'project-deployments.environment.settings.previews.template';
    try {
      expect(await settle(`${id}.enabled`)).not.toBeNull();
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      await vi.waitFor(() => expect(screen.findAllByType(DropdownMenu).some(node => node.props.testID === `${id}.runsOn`)).toBe(true));
      const runtime = screen.findAllByType(DropdownMenu).find(node => node.props.testID === `${id}.runsOn`);
      expect(runtime).toBeDefined();
      await act(async () => runtime!.props.onSelect('runtime-4'));
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { previewTemplate: { ...template, runtimeTargetLinkId: 'runtime-4' } });
      await settle(`${id}.domain`);
      const chooseDomain = screen.findAllByType(DropdownMenu).find(node => node.props.testID === `${id}.domain`)!;
      await act(async () => chooseDomain.props.onSelect('wildcard'));
      const { FieldValueItem } = await import('@/components/ui/forms/FieldValueItem');
      const slug = screen.findAllByType(FieldValueItem).find(node => node.props.testID === `${id}.slug`)!;
      await act(async () => slug.props.onCommit('shop'));
      await screen.pressByTestIdAsync(`${id}.domain.save`);
      expect(updateEnvironment).toHaveBeenLastCalledWith(detail.environment, { previewTemplate: { ...template,
        domain: { domainId: 'wildcard', templateSlug: 'shop', hostnamePattern: 'pr-{number}-{template-slug}' } } });
    } finally { await screen.unmount(); controller.retire(); }
  });

  it('opens Configure Previews from Overview at the canonical Settings section for a repository', async () => {
    const tab = 'overview';
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Preview navigation', serverUrl: 'https://preview-navigation.test',
      accountId: 'account-owner', currentAccount: true });
    const onNavigate = vi.fn();
    const { screen, controller, settle } = await renderTab(tab, createDeploymentEnvironmentDetailV1(), {}, { serverId, onNavigate });
    try {
      const id = `project-deployments.environment.${tab}.previews`;
      expect(await settle(id)).not.toBeNull();
      await screen.pressByTestIdAsync(id);
      await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith({ tab: 'settings', section: 'previews' }));
    } finally { await screen.unmount(); controller.retire(); await homes.reset(); }
  });

  it.each(['none', 'own'] as const)('opens Configure Previews defaults once and saves the reviewed explicit choices (%s)', async previewDatabase => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Previews setup', serverUrl: 'https://previews-setup.test',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const detail = createDeploymentEnvironmentDetailV1();
    homes.answer(serverId, `GET /v1/projects/sources/${detail.environment.projectSourceId}`, { body: { ok: true, canManage: true,
      source: { id: detail.environment.projectSourceId, revision: 1, name: 'shop', owner: { kind: 'account', accountId: 'account-owner' }, audience: [],
        createdByAccountId: 'account-owner',
        repository: { provider: { id: 'happier.scm.forge.github/github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
          repository: { nameWithOwner: 'acme/shop' }, protocol: 'https' } } } });
    const settled = { ok: true as const, environmentId: detail.environment.id, revision: detail.environment.revision + 1 };
    const prepareConfigurationDefaults = vi.fn(async () => ({ values: { retainPreviousDeployments: 1, previewDatabase },
      sources: { retainPreviousDeployments: 'builtin' as const, previewDatabase: 'account' as const } }));
    const updateEnvironment = vi.fn(async (..._args: unknown[]) => settled);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      environmentActions: { setController: vi.fn(), updateEnvironment, prepareConfigurationDefaults } });
    const id = 'project-deployments.environment.settings.previews.template';
    try {
      expect(await settle(`${id}.setup`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.setup`);
      await vi.waitFor(() => expect(prepareConfigurationDefaults).toHaveBeenCalledWith(detail.environment, 'previews'));
      expect(updateEnvironment).not.toHaveBeenCalled();
      await settle(`${id}.setup.save`);
      if (previewDatabase === 'own') {
        expect(await settle(`${id}.data.default`)).not.toBeNull();
        await screen.pressByTestIdAsync(`${id}.setup.save`);
        expect(updateEnvironment).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync(`${id}.data:none`);
      }
      await screen.pressByTestIdAsync(`${id}.setup.save`);
      expect(prepareConfigurationDefaults).toHaveBeenCalledTimes(1);
      expect(updateEnvironment).toHaveBeenCalledExactlyOnceWith(detail.environment, { previewTemplate: expect.objectContaining({
        v: 1, enabled: true, forkPreviews: 'off', runtimeTargetLinkId: detail.environment.runtimeTargetLinkId,
        repository: expect.objectContaining({ kind: 'github', repository: 'acme/shop' }), domain: null, data: [] }) });
      const { DeploymentEnvironmentUpdateInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
      expect(DeploymentEnvironmentUpdateInputV1Schema.safeParse({ serverId: 'srv', environmentId: detail.environment.id,
        expectedRevision: 1, contentArtifactId: detail.environment.contentArtifactId,
        contentHeaderVersion: detail.environment.contentHeaderVersion, contentBodyVersion: detail.environment.contentBodyVersion,
        patch: updateEnvironment.mock.calls[0]![1] }).success).toBe(true);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('shows missing preview enrollment again after the Settings page remounts', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Preview enrollment', serverUrl: 'https://preview-enrollment.test',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ environment: { ...base.environment, serverId },
      content: { ...base.content, previewTemplate: {
        v: 1, enabled: true, forkPreviews: 'off',
        repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/app' },
        runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [],
      } } });
    // Only the persisted Account collection is synthetic; the real Workflow Action and subscribed read hook run.
    homes.answer(serverId, 'GET /v3/automations', { body: { automations: [], nextCursor: null } });
    const { screen, controller, settle, updateTab } = await renderTab('settings', detail, {},
      { serverId, lifetime: account.accountLifetime });
    const warning = 'project-deployments.environment.settings.preview-enrollment';
    try {
      expect(await settle(warning)).not.toBeNull();
      expect(screen.findByTestId(warning)?.props.action).toBeUndefined();
      // Settings asks its Home for this Environment's own enrollment, not for the Account's whole Workflow list.
      expect(homes.requests.filter(request => request.path.split('?')[0] === '/v3/automations/query')
        .map(request => request.input)).toContainEqual(expect.objectContaining({
        deploymentPreviewEnrollment: { serverId, environmentId: detail.environment.id } }));
      await updateTab('overview');
      await updateTab('settings');
      expect(await settle(warning)).not.toBeNull();
      expect(homes.requestsFor('/v1/actions/deployments.environments.update')).toHaveLength(0);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('keeps unsaved preview blueprints when switching Environment pages', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Preview draft', serverUrl: 'https://preview-draft.test',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, previewTemplate: {
      v: 1, enabled: true, forkPreviews: 'off',
      repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/app' },
      runtimeTargetLinkId: base.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [],
    } } });
    const { createDeploymentActions } = await import('./deploymentActions');
    const actions = createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const { screen, controller, settle, updateTab } = await renderTab('settings', detail, {},
      { serverId, lifetime: account.accountLifetime, environmentActions: actions });
    try {
      const id = 'project-deployments.environment.variables';
      expect(await settle(id)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.add`);
      await vi.waitFor(() => expect(screen.findHostByTestId(`${id}.add.plain`)).not.toBeNull());
      const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
      const menu = screen.findAllByType(DropdownMenu).find(node => node.props.items?.some((item: { id: string }) => item.id === 'plain'))!;
      await act(async () => menu.props.onSelect('plain'));
      await act(async () => {
        screen.changeTextByTestId(`${id}.add.name`, 'PREVIEW_MODE');
        screen.changeTextByTestId(`${id}.add.value`, 'true');
      });
      await screen.pressByTestIdAsync(`${id}.add.save`);
      await updateTab('overview');
      await updateTab('settings');
      const { measureMountedCollections } = await import('@/dev/testkit/render/renderInCollectionLayout');
      await measureMountedCollections(screen);
      expect(await settle('project-deployments.environment.variable.PREVIEW_MODE')).not.toBeNull();
      expect(homes.requestsFor('/v1/actions/deployments.environments.update')).toHaveLength(0);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('says a stored definition needs a repository before previews, instead of an empty section', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Stored previews', serverUrl: 'https://stored-previews.test',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content,
      definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}`,
        document: 'services:\n  web:\n    image: nginx\n', profiles: [], services: ['web'] } } });
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() } });
    const id = 'project-deployments.environment.settings.previews.template';
    try {
      expect(await settle(`${id}.needsRepository`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.setup`)).toBeNull();
      // One message: no empty preview list under the reason.
      for (const state of ['empty', 'error', 'loading', 'denied']) {
        expect(screen.findByTestId(`project-deployments.environment.settings.previews.${state}`)).toBeNull();
      }
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('sets up backups from the Environment controller even when the Account-selected old origin has no destinations', async () => {
    await homes.reset();
    await initializeRealAppRuntimeForTests();
    installHomeGovernanceBoundaries(homes);
    const { restoreServerAccountForTest, configureConnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
    const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
    const serverUrl = 'https://backup-setup.test';
    const serverIdentityId = `srv_${'6'.repeat(32)}`;
    const accountId = 'account-owner';
    const serverId = await homes.addHome({ name: 'Backup setup', serverUrl, serverIdentityId, accountId, currentAccount: true });
    const { installSavedSecretCatalogHttpBoundary } = await import('@/dev/testkit/harness/savedSecretEditorHttpHarness');
    const { SavedSecretCatalogEntryV1Schema } = await import('@happier-dev/protocol/account/settings/savedSecretCatalogV1');
    const credentialRoles = ['repositoryPassword', 'accessKeyId', 'secretAccessKey'] as const;
    installSavedSecretCatalogHttpBoundary({ home: homes, serverId, resources: credentialRoles.map(role => ({
      resourceId: role, encryptionMode: 'plain', recipientEnvelope: null,
      storedContent: { t: 'plain', v: { v: 1, name: role, kind: 'apiKey', value: 'fixture-value' } },
      entry: SavedSecretCatalogEntryV1Schema.parse({ ref: formatSharedSavedSecretRefV1(role), source: 'shared_resource',
        relationship: 'owner', name: role, kind: 'apiKey', revision: 1, materialStatus: 'ready',
        capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } }),
    })) });
    const connection = await restoreServerAccountForTest({ serverUrl, serverIdentityId, accountId,
      credentials: { token: createAccountTokenForTests(accountId, { currentAccount: true }) },
      configureSocket: configureConnectedServerSocketBoundary, request: homes.request });
    const account = await captureLazyActionAccountContext(serverId);
    const detail = withDatabase(createDeploymentEnvironmentDetailV1());
    const machineId = detail.environment.controllerMachineId;
    if (machineId === null) throw new Error('Expected the backup setup fixture to have an Environment controller');
    const { createDeploymentActions } = await import('./deploymentActions');
    const { DeploymentBackupConfigureInputV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
    const { DeploymentBackupConfigurationV1Schema } = await import('@happier-dev/deployments/contracts/v1');
    const actions = createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    const configureInputs: Array<ReturnType<typeof DeploymentBackupConfigureInputV1Schema.parse>> = [];
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
      body: { ok: true, environment: detail.environment, targetLinks: [] },
    });
    await answerExternalActionAccountForHome(homes, serverId, {
      machineId, actionId: 'deployments.environments.update', tokenEpoch: 0,
      execute: input => {
        expect(input).toMatchObject({ mode: 'preview', defaultsFor: 'backups' });
        expect(input).not.toHaveProperty('patch');
        return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision,
          creationDefaults: { values: { retainPreviousDeployments: 1, backupRetention: { kind: 'keep', daily: 7, weekly: 4 } }, sources: {} },
          backupSourceChoices: [{ kind: 'dump', sourceId: 'postgres', service: 'postgres', consistency: 'logical' }] };
      },
    });
    await answerExternalActionAccountForHome(homes, serverId, {
      machineId, actionId: 'deployments.backups.configure', tokenEpoch: 0,
      execute: input => {
        const parsed = DeploymentBackupConfigureInputV1Schema.parse(input);
        configureInputs.push(parsed);
        expect(parsed.intent).toBe('save');
        return { kind: 'configured', environmentId: detail.environment.id, revision: detail.environment.revision + 1,
          configuration: DeploymentBackupConfigurationV1Schema.parse(Reflect.get(parsed, 'configuration')) };
      },
    });
    const { EMPTY_PLUGIN_UI_PROJECTION } = await import('@/sync/domains/plugins/ui/projection');
    // The descriptor the backup-destinations family publishes; its identity and fields must reach Configure unchanged.
    const destination = { id: 'example.storage/bucket-store', pluginId: 'example.storage', pluginVersion: '1.0.0',
      definition: { id: 'bucket-store', title: 'Bucket store', resticTransport: 's3', locality: 'unknown',
        credentialRoles: [{ role: 'repositoryPassword' }, { role: 'accessKeyId' }, { role: 'secretAccessKey' },
          { role: 'sessionToken', optional: true }],
        configSchema: { type: 'object', additionalProperties: false, required: ['endpoint', 'bucket', 'prefix'],
          properties: { endpoint: { type: 'string', minLength: 1 }, bucket: { type: 'string', minLength: 1 },
            prefix: { type: 'string' }, region: { type: 'string', minLength: 1 },
            // Recorded bundled S3 shape: the composable union has no top-level type.
            addressing: { anyOf: [{ const: 'auto', type: 'string' }, { const: 'dns', type: 'string' }, { const: 'path', type: 'string' }] },
            enabled: { type: 'boolean' }, attempts: { type: 'integer' },
            advanced: { type: 'object', additionalProperties: false, properties: { label: { type: 'string' } } } } },
        actions: { test: { kind: 'hostAction', actionId: 'deployments.backups.test' },
          open: { pluginId: 'example.storage', localId: 'bucket-store/open' } } } };
    const { DaemonContributionRegistryProjectionDescribeResponseSchema } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
    const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { storage } = await import('@/sync/domains/state/storageStore');
    const sourceCustody = { kind: 'development', registeredRootId: '/plugins/backup-destinations' };
    const executionOrigin = { serverIdentityId: getServerProfileById(serverId)!.serverIdentityId,
      sourceRef: { machineId, pluginId: destination.pluginId, sourceCustody } };
    const response = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
      projection: { v: 2, generation: 1, installedPackagesById: { [destination.pluginId]: {
        id: destination.pluginId, displayName: 'Backup destinations', version: '1.0.0', enabled: true,
        source: { kind: 'path', locator: '/plugins/backup-destinations' }, sourceCustody, executionOrigin,
        occurrenceId: 'backup-destinations:22' } }, familiesById: { backupDestinations: {
        family: 'backupDestinations', entriesById: { [destination.id]: { ...destination, executionOrigin,
          occurrenceId: 'backup-destinations:22' } } } } } });
    machineProjectionReplies.set(machineId, response);
    storage.setState({ endpointStatus: 'online' });
    await publishMachineInventoryForTest(account.accountLifetime.scope, [createMachineFixture({ id: machineId,
      active: true, activeAt: Date.now(), daemonStateVersion: 1 })]);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      environmentActions: actions,
      // #99: the Account selected an older bundled Machine with no destination family.
      serverId,
      pluginUiProjection: { value: EMPTY_PLUGIN_UI_PROJECTION,
        serverId, accountLifetime: account.accountLifetime } });
    const id = 'project-deployments.environment.settings.backups.setup';
    try {
      expect(await settle(id)).not.toBeNull();
      await vi.waitFor(() => expect(screen.findByTestId(`${id}.start`)).not.toBeNull());
      expect(screen.findByTestId(`${id}.store`)).toBeNull();
      await screen.pressByTestIdAsync(`${id}.start`);
      // Configure renders the controller descriptor directly, including its optional transport settings.
      expect(await settle(`${id}.save`)).not.toBeNull();
      const { HappierInputField } = await import('@happier-dev/plugin-ui/presentation');
      const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
      const field = (name: string) => screen.findAllByType(HappierInputField).find((node) => node.props.field.path === name)!;
      expect(field('addressing')?.props.options.map((option: { value: string }) => option.value)).toEqual(['auto', 'dns', 'path']);
      await act(async () => {
        field('endpoint').props.onChange('http://minio.internal:9000');
      });
      await act(async () => { field('bucket').props.onChange('acme-backups'); });
      await act(async () => { field('prefix').props.onChange('shop/'); });
      await act(async () => { field('region').props.onChange('eu-central-1'); });
      await act(async () => { field('addressing').props.onChange('path'); });
      await act(async () => { field('enabled').props.onChange(false); });
      await act(async () => { field('attempts').props.onChange(3); });
      await act(async () => { field('advanced').props.onChange({ label: 'QA' }); });
      // The descriptor marks the session token optional: it is labeled so and left out of the required bindings.
      expect(screen.findByTestId(`${id}.role.sessionToken`)).not.toBeNull();
      expect(screen.getTextContent()).toContain('Optional');
      await act(async () => { field('attempts').props.onChange('invalid integer'); });
      expect(screen.findAllByType(RoundButton).find(node => node.props.testID === `${id}.save`)?.props.disabled).toBe(true);
      expect(configureInputs).toEqual([]);
      await act(async () => { field('attempts').props.onChange(3); });
      expect(screen.findByTestId(`${id}.incomplete`)).not.toBeNull();
      expect(screen.findAllByType(RoundButton).find(node => node.props.testID === `${id}.save`)?.props.disabled).toBe(true);
      expect(configureInputs).toEqual([]);
      for (const role of credentialRoles) {
        await screen.pressByTestIdAsync(`${id}.role.${role}.choose`);
        const { refreshSavedSecretCatalog } = await import('@/sync/engine/settings/savedSecretCatalogEngine');
        await act(async () => refreshSavedSecretCatalog(account.accountLifetime.scope, { includeMaterial: false }));
        await measureMountedCollections(screen);
        const choice = `saved-secret-picker:saved:${formatSharedSavedSecretRefV1(role)}`;
        expect(await settle(choice)).not.toBeNull();
        await screen.pressByTestIdAsync(choice);
        expect(configureInputs).toEqual([]);
      }
      expect(screen.findAllByType(RoundButton).find(node => node.props.testID === `${id}.save`)?.props.disabled).toBe(false);
      await screen.pressByTestIdAsync(`${id}.save`);
      await vi.waitFor(() => expect(configureInputs).toHaveLength(1));
      // Save looks at the place first, with everything that was chosen.
      expect(configureInputs[0]).toMatchObject({ intent: 'test', environmentId: detail.environment.id,
        expectedRevision: detail.environment.revision, configuration: {
          destinationRef: { pluginId: 'example.storage', localId: 'bucket-store' },
          config: { endpoint: 'http://minio.internal:9000', bucket: 'acme-backups', prefix: 'shop/', region: 'eu-central-1',
            addressing: 'path', enabled: false, attempts: 3, advanced: { label: 'QA' } },
          credentialBindings: [
            { purpose: 'backupDestination', configKey: 'destination', role: 'repositoryPassword' },
            { purpose: 'backupDestination', configKey: 'destination', role: 'accessKeyId' },
            { purpose: 'backupDestination', configKey: 'destination', role: 'secretAccessKey' }],
          sources: [{ kind: 'dump', sourceId: 'postgres', service: 'postgres', consistency: 'logical' }],
          ownership: { environmentId: detail.environment.id, prefix: '' },
          retention: { kind: 'keep', daily: 7, weekly: 4 },
        } });
      expect(configureInputs[0]).toMatchObject({ backupBindings: credentialRoles.map(role => ({
        purpose: 'backupDestination', configKey: 'destination', role,
        source: { kind: 'secret', ref: formatSharedSavedSecretRefV1(role), resourceRevision: 1 },
      })) });
      expect(screen.findByTestId(`${id}.needsBinding`)).toBeNull();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await connection.dispose(); await homes.reset(); }
  });

  it('keeps backup configuration unsaveable when the controller offers no database sources', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'No database', serverUrl: 'https://no-database.test',
      serverIdentityId: 'srv_no_database', accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const detail = createDeploymentEnvironmentDetailV1();
    await publishBundledBackupDestination(account, detail.environment.controllerMachineId);
    const { createDeploymentActions } = await import('./deploymentActions');
    const actions = createDeploymentActions(account.accountLifetime, detail.environment.projectSourceId);
    homes.answer(serverId, `GET /v1/deployments/environments/${detail.environment.id}`, {
      body: { ok: true, environment: detail.environment, targetLinks: [] },
    });
    await answerExternalActionAccountForHome(homes, serverId, {
      machineId: detail.environment.controllerMachineId, actionId: 'deployments.environments.update', tokenEpoch: 0,
      execute: input => {
        expect(input).toMatchObject({ mode: 'preview', defaultsFor: 'backups' });
        return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision,
          creationDefaults: { values: { retainPreviousDeployments: 1 }, sources: {} }, backupSourceChoices: [] };
      },
    });
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      serverId, environmentActions: actions });
    const id = 'project-deployments.environment.settings.backups.setup';
    try {
      expect(await settle(`${id}.start`)).not.toBeNull();
      await screen.pressByTestIdAsync(`${id}.start`);
      expect(await settle(`${id}.save`)).not.toBeNull();
      const { t } = await import('@/text');
      const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
      expect(screen.getTextContent()).toContain(t('projects.deployments.settingsSections.setupNoDatabaseTitle'));
      expect(screen.getTextContent()).toContain(t('projects.deployments.settingsSections.setupNoDatabaseBody'));
      const { HappierInputField } = await import('@happier-dev/plugin-ui/presentation');
      // Valid destination fields still cannot make a backup without a controller-provided source.
      for (const [path, value] of Object.entries({ endpoint: 'http://minio.internal:9000', bucket: 'acme-backups', prefix: 'shop/' })) {
        await act(async () => screen.findAllByType(HappierInputField)
          .find(node => node.props.field.path === path)!.props.onChange(value));
      }
      expect(screen.findAllByType(RoundButton).find(node => node.props.testID === `${id}.save`)?.props.disabled).toBe(true);
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('leads to the Store for backup storage when no destination is available, in plain words', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'No destination', serverUrl: 'https://no-destination.test',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const detail = withDatabase(createDeploymentEnvironmentDetailV1());
    const machineId = detail.environment.controllerMachineId;
    if (machineId === null) throw new Error('Expected the backup routing fixture to have an Environment controller');
    const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
    const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { DaemonContributionRegistryProjectionDescribeResponseSchema } = await import('@happier-dev/protocol/daemon/contributionRegistryProjection');
    machineProjectionReplies.set(machineId,
      DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
        projection: { v: 2, generation: 1 } }));
    storage.setState({ endpointStatus: 'online' });
    await publishMachineInventoryForTest(account.accountLifetime.scope, [createMachineFixture({
      id: machineId, active: true, activeAt: Date.now(), daemonStateVersion: 1 })]);
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      serverId, environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() } });
    const id = 'project-deployments.environment.settings.backups.setup';
    try {
      expect(await settle(`${id}.store`)).not.toBeNull();
      routerMock.spies.push.mockClear();
      await screen.pressByTestIdAsync(`${id}.store`);
      expect(String(JSON.stringify(routerMock.spies.push.mock.calls[0]?.[0]))).toContain('view=search');
      expect(screen.findByTestId(`${id}.start`)).toBeNull();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('names the credentials a saved S3 destination still needs and offers its nightly schedule', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Backup credentials', serverUrl: 'https://backup-credentials.test',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, backup: { ...backup,
      destinationRef: { pluginId: 'happier.backup.destinations', localId: 's3' },
      config: { endpoint: 'https://s3.example.com', bucket: 'acme-backups', prefix: 'shop/' },
      credentialBindings: [{ purpose: 'backupDestination', configKey: 'destination', role: 'accessKeyId' },
        { purpose: 'backupDestination', configKey: 'destination', role: 'secretAccessKey' },
        { purpose: 'backupDestination', configKey: 'destination', role: 'repositoryPassword' }] } } });
    const { screen, controller, settle } = await renderTab('settings', detail, {}, { lifetime: account.accountLifetime,
      environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() } });
    const id = 'project-deployments.environment.settings.backups';
    try {
      expect(await settle(`${id}.credential.accessKeyId`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.credential.secretAccessKey`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.credential.repositoryPassword`)).not.toBeNull();
      expect(screen.findByTestId(`${id}.schedule`)).not.toBeNull();
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('keeps both template databases addressable and opens the in-place Add sheet', async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Data', serverUrl: 'https://data-card.test',
      accountId: 'account-owner', currentAccount: true });
    const account = await captureLazyActionAccountContext(serverId);
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, template: {
      templateRef: { sourceId: 'apps', itemId: 'postgres', version: '17', ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } },
      definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}` },
      services: ['database', 'mysql'], data: [
        { engine: 'postgres', version: '17', service: 'database', port: 5432 },
        { engine: 'mysql', version: '8.4', service: 'mysql', port: 3306 },
      ],
    } } });
    const openDatabase = vi.fn();
    const { screen, controller, settle } = await renderTab('overview', detail, {}, {
      serverId, lifetime: account.accountLifetime, onOpenDatabase: openDatabase,
    });
    try {
      expect(await settle('project-deployments.environment.data')).not.toBeNull();
      expect(screen.getTextContent()).toContain('PostgreSQL');
      expect(screen.getTextContent()).toContain('5432');
      expect(screen.getTextContent()).toContain('MySQL');
      expect(screen.findByTestId('project-deployments.environment.data.database.database')).not.toBeNull();
      expect(screen.findByTestId('project-deployments.environment.data.database.mysql')).not.toBeNull();
      await screen.pressByTestIdAsync('project-deployments.environment.data.database.database');
      await screen.pressByTestIdAsync('project-deployments.environment.data.database.mysql');
      expect(openDatabase.mock.calls).toEqual([['database'], ['mysql']]);
      routerMock.spies.push.mockClear();
      const { Modal } = await import('@/modal');
      vi.mocked(Modal.show).mockClear();
      await screen.pressByTestIdAsync('project-deployments.environment.data.add');
      // P10: Add opens its sheet over the Environment, in place; it never leaves for Store.
      expect(routerMock.spies.push).not.toHaveBeenCalled();
      await vi.waitFor(() =>
        expect(vi.mocked(Modal.show).mock.calls.map(([config]) => config.chrome?.testID)).toEqual(['project-deployments.add.modal']),
      );
      expect(screen.getTextContent()).toContain('Variables');
    } finally { await screen.unmount(); controller.retire(); account.dispose(); await homes.reset(); }
  });

  it('shows the services the Machine reports, the saved backup configuration and that its status is not read', async () => {
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({
      content: { ...base.content, backup },
    });
    const { screen, controller, settle } = await renderTab('settings', detail, {
      observeEnvironmentHealth: (_scope, observed, publish) => {
        publish({
          environmentId: observed.environment.id,
          status: 'ready',
          members: [
            {
              machineId: 'machine-a',
              installationId: 'installation-a',
              status: 'ready',
              services: [
                {
                  serviceId: 'web',
                  name: 'web',
                  state: 'down',
                  observedAt: 1,
                  reason: null,
                },
                {
                  serviceId: 'worker',
                  name: 'worker',
                  state: 'up',
                  observedAt: 1,
                  reason: null,
                },
              ],
            },
          ],
        });
        return () => {};
      },
    });
    try {
      expect(
        await settle(
          'project-deployments.environment.settings.checks-alerts.member.machine-a',
        ),
      ).not.toBeNull();
      expect(screen.getTextContent()).toContain('web not passing');
      // The checks are set up on that Machine's Services page (P50 health setup lives there).
      routerMock.spies.push.mockClear();
      await screen.pressByTestIdAsync('project-deployments.environment.settings.checks-alerts.member.machine-a');
      expect(JSON.stringify(routerMock.spies.push.mock.calls[0]?.[0])).toContain('/machines/machine-a');
      expect(
        screen.findByTestId(
          'project-deployments.environment.settings.backups.sources',
        ),
      ).not.toBeNull();
      expect(
        screen.findByTestId(
          'project-deployments.environment.settings.backups.status',
        ),
      ).not.toBeNull();
      expect(
        screen.findByTestId(
          'project-deployments.environment.settings.backups.empty',
        ),
      ).toBeNull();
    } finally {
      controller.retire();
    }
  });

  it('keeps Backups to configuration where a Database page owns the backup operations, and links to it (owner 2026-11-17)', async () => {
    const id = 'project-deployments.environment.settings.backups';
    const base = createDeploymentEnvironmentDetailV1();
    const template = {
      templateRef: { sourceId: 'apps', itemId: 'postgres', version: '17', ref: { kind: 'content' as const, digest: `sha256:${'a'.repeat(64)}` } },
      definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}` },
      services: ['database'], data: [{ engine: 'postgres' as const, version: '17', service: 'database', port: 5432 }],
    };
    const withPage = createDeploymentEnvironmentDetailV1({ content: { ...base.content, template,
      backup: { ...backup, sources: [{ ...backup.sources[0]!, service: 'database' }] } } });
    const openDatabase = vi.fn();
    const view = await renderTab('settings', withPage, {}, { onOpenDatabase: openDatabase });
    try {
      expect(await view.settle(`${id}.database.database`)).not.toBeNull();
      expect(view.screen.findByTestId(`${id}.sources`)).not.toBeNull();
      expect(view.screen.findByTestId(`${id}.schedule`)).not.toBeNull();
      // The operations and the history live on the Database page only.
      expect(view.screen.findByTestId(`${id}.status`)).toBeNull();
      expect(view.screen.findByTestId(`${id}.drill`)).toBeNull();
      await view.screen.pressByTestIdAsync(`${id}.database.database`);
      expect(openDatabase.mock.calls).toEqual([['database']]);
    } finally { await view.screen.unmount(); view.controller.retire(); }

    // A database the backups don't copy is named with the way to add it, and the copies of the other data keep their operations here.
    const outside = await renderTab('settings', createDeploymentEnvironmentDetailV1({ content: { ...base.content, backup, template } }), {},
      { onOpenDatabase: openDatabase, environmentActions: { setController: vi.fn(), updateEnvironment: vi.fn() } });
    try {
      expect(await outside.settle(`${id}.missing`)).not.toBeNull();
      const { t } = await import('@/text');
      const row = outside.screen.findAllByProps({ testID: `${id}.missing` })[0];
      expect(row?.props.title).toBe(t('projects.deployments.notBackedUp'));
      expect(row?.props.subtitle).toContain('database');
      expect(outside.screen.findByTestId(`${id}.database.database`)).toBeNull();
      expect(outside.screen.findByTestId(`${id}.status`)).not.toBeNull();
    } finally { await outside.screen.unmount(); outside.controller.retire(); }

    // Without a Database page (no template data) the operations have no other home and stay here.
    const withoutPage = createDeploymentEnvironmentDetailV1({ content: { ...base.content, backup } });
    const plain = await renderTab('settings', withoutPage, {}, { onOpenDatabase: openDatabase });
    try {
      expect(await plain.settle(`${id}.status`)).not.toBeNull();
      // A copy can't take a folder backup, so no restore drill is offered for it.
      expect(plain.screen.findByTestId(`${id}.drill`)).toBeNull();
      expect(plain.screen.findByTestId(`${id}.database.database`)).toBeNull();
    } finally { await plain.screen.unmount(); plain.controller.retire(); }
  });

  it('says nothing is set up for an unconfigured backup, and names the pull request and template of a preview', async () => {
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({
      environment: createDeploymentEnvironmentHeaderV1({
        purpose: 'preview',
        previewTemplateEnvironmentId: 'environment-production',
        previewRepositoryId: 'source-app',
        previewPullRequestId: 'PR_kwDOdurable',
        previewTargetLinkId: 'target-a',
      }),
      content: { ...base.content, previewProvenance: {
        v: 1, templateEnvironmentId: 'environment-production', runtimeTargetLinkId: 'target-a',
        repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/app' },
        pullRequestId: 'PR_kwDOdurable', pullRequestNumber: 142, author: { id: 'author', login: 'author' },
        headRepository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/app' },
      } },
    });
    const { screen, controller, settle } = await renderTab(
      'settings',
      detail,
      {},
      {
        environmentTitle: (id: string) =>
          id === 'environment-production' ? 'Production API' : null,
      },
    );
    try {
      expect(
        await settle('project-deployments.environment.settings.backups.empty'),
      ).not.toBeNull();
      expect(
        screen.findByTestId(
          'project-deployments.environment.settings.backups.status',
        ),
      ).toBeNull();
      expect(
        screen.findByTestId(
          'project-deployments.environment.settings.previews.of',
        ),
      ).not.toBeNull();
      const text = screen.getTextContent();
      // The number people know the pull request by, never the provider's own id for it.
      expect(text).toContain('Preview of pull request 142');
      expect(text).not.toContain('PR_kwDOdurable');
      expect(text).toContain('Production API');
    } finally {
      controller.retire();
    }
  });

  it('lists the previews made from a template Environment, pages them on request and settles empty, refused and unavailable', async () => {
    await homes.reset();
    const serverId = await homes.addHome({
      name: 'Previews',
      serverUrl: 'https://settings-previews.test',
      accountId: 'account-owner',
    });
    const account = await captureLazyActionAccountContext(serverId);
    const preview = (pullRequest: string) =>
      createDeploymentEnvironmentHeaderV1({
        id: `environment-preview-${pullRequest}`,
        contentArtifactId: `content-preview-${pullRequest}`,
        serverId,
        purpose: 'preview',
        previewRepositoryId: 'source-app',
        previewTemplateEnvironmentId: 'environment-staging',
        previewPullRequestId: pullRequest,
        previewTargetLinkId: 'target-a',
      });
    const first = preview('142');
    const second = preview('145');
    for (const [header, title] of [
      [first, 'pr-142 · Keep the cart after sign-in'],
      [second, 'pr-145 · Faster project search'],
    ] as const) {
      await account.createArtifactDocument({
        artifactId: header.contentArtifactId,
        header: { kind: 'deployment-environment.v1', title },
        body: '{}',
      });
    }
    const path = '/v1/deployments/environments';
    let response: unknown = {
      ok: true,
      items: [first],
      nextCursor: 'previews-two',
    };
    homes.answer(serverId, path, { select: () => ({ body: response }) });
    const selections = () =>
      homes.requests
        .filter((request) => request.path.split('?')[0] === path)
        .map((request) => new URLSearchParams(request.path.split('?')[1]));
    const templateBase = createDeploymentEnvironmentDetailV1();
    const templateDetail = createDeploymentEnvironmentDetailV1({ content: { ...templateBase.content, previewTemplate: {
      v: 1, enabled: true, forkPreviews: 'off',
      repository: { kind: 'github', deployment: 'https://github.example/enterprise', repository: 'owner/app' },
      runtimeTargetLinkId: templateBase.environment.runtimeTargetLinkId ?? 'target-link', domain: null, bindingBlueprints: [], data: [],
    } } });
    const { screen, controller, settle } = await renderTab(
      'settings',
      templateDetail,
      {},
      { lifetime: account.accountLifetime },
    );
    const rows = 'project-deployments.environment.settings.previews';
    try {
      expect(await settle(`${rows}.${first.id}`)).not.toBeNull();
      expect(screen.getTextContent()).toContain('Keep the cart after sign-in');
      expect(screen.findByTestId(`${rows}.notListed`)).toBeNull();
      routerMock.spies.push.mockClear();
      await screen.pressByTestIdAsync(`${rows}.${first.id}`);
      expect(routerMock.spies.push.mock.calls.at(-1)?.[0]).toMatchObject({
        pathname: '/deployments/[projectSourceId]',
        params: { projectSourceId: first.projectSourceId, serverId, deploymentEnvironment: first.id },
      });
      expect(selections()[0]?.get('previewTemplateEnvironmentId')).toBe(
        'environment-staging',
      );
      response = { ok: true, items: [second], nextCursor: null };
      await screen.pressByTestIdAsync(`${rows}.next`);
      expect(await settle(`${rows}.${second.id}`)).not.toBeNull();
      expect(selections().at(-1)?.get('cursor')).toBe('previews-two');
      expect(screen.findByTestId(`${rows}.previous`)).not.toBeNull();
    } finally {
      controller.retire();
    }

    account.dispose();
    // Each settled state reads under its own Home, so no earlier page stands in for it.
    for (const [answer, state] of [
      [{ ok: true, items: [], nextCursor: null }, 'empty'],
      [{ ok: false, error: 'deployment_access_denied' }, 'denied'],
      [{ ok: false, error: 'deployment_unavailable' }, 'error'],
    ] as const) {
      const stateHome = await homes.addHome({
        name: `Previews ${state}`,
        serverUrl: `https://settings-previews-${state}.test`,
        accountId: 'account-owner',
      });
      const stateAccount = await captureLazyActionAccountContext(stateHome);
      homes.answer(stateHome, path, { select: () => ({ body: answer }) });
      const settled = await renderTab(
        'settings',
        templateDetail,
        {},
        { lifetime: stateAccount.accountLifetime },
      );
      try {
        expect(await settled.settle(`${rows}.${state}`)).not.toBeNull();
      } finally {
        settled.controller.retire();
        stateAccount.dispose();
      }
    }
    await homes.reset();
  });
});

describe('Environment → Variables: Saved Secret names', () => {
  it('names a Saved Secret row by the secret it binds', async () => {
    const { seedSavedSecretCatalogForTest } = await import('@/dev/testkit/harness/savedSecretEditorHttpHarness');
    const ref = formatSharedSavedSecretRefV1('stripe-live');
    const base = createDeploymentEnvironmentDetailV1();
    const detail = createDeploymentEnvironmentDetailV1({ content: { ...base.content, bindings: [{ purpose: 'variable',
      name: 'STRIPE_SECRET_KEY', phase: 'runtime', source: { kind: 'secret', ref, resourceRevision: 2 } }] } });
    const lifetime = { scope: { serverId: 'home', accountId: 'account-owner' }, isCurrent: () => true,
      onRetire: () => ({ dispose: () => {} }) };
    await seedSavedSecretCatalogForTest(lifetime.scope, [{ ref, name: 'Stripe live key', revision: 2 }]);
    const { screen, controller, settle } = await renderTab('variables', detail, {}, { lifetime });
    try {
      expect(await settle('project-deployments.environment.variables.sealed')).not.toBeNull();
      expect(screen.getTextContent()).toContain('Stripe live key');
    } finally {
      controller.retire();
    }
  });
});

describe('Environment → Variables: secrets linked into a Team Environment', () => {
  const secret = {
    purpose: 'variable' as const,
    name: 'STRIPE_SECRET_KEY',
    phase: 'runtime' as const,
    source: {
      kind: 'secret' as const,
      ref: formatSharedSavedSecretRefV1('stripe-live'),
      resourceRevision: 2,
    },
  };

  it.each([
    ['team', { kind: 'team' as const, teamId: 'team-acme' }, true],
    [
      'account',
      { kind: 'account' as const, accountId: 'account-owner' },
      false,
    ],
  ])(
    'says who can read linked secrets only for a Team Environment (%s)',
    async (_name, owner, team) => {
      const base = createDeploymentEnvironmentDetailV1();
      const detail = createDeploymentEnvironmentDetailV1({
        environment: createDeploymentEnvironmentHeaderV1({ owner }),
        content: { ...base.content, bindings: [secret] },
      });
      const lifetime = {
        scope: { serverId: 'home', accountId: 'account-owner' },
        isCurrent: () => true,
        onRetire: () => ({ dispose: () => {} }),
      };
      const { screen, controller, settle } = await renderTab(
        'variables',
        detail,
        {},
        { lifetime },
      );
      try {
        const line = await settle(
          'project-deployments.environment.variables.sealed',
        );
        expect(line).not.toBeNull();
        const text = screen.getTextContent();
        expect(text.includes('Team environment')).toBe(team);
      } finally {
        controller.retire();
      }
    },
  );
});


it('Variables presents only this Environment’s pending ref-only secret request and retires it when settled', async () => {
  await homes.reset();
  await initializeRealAppRuntimeForTests();
  installHomeGovernanceBoundaries(homes);
  const { ApprovalRequestV2Schema } = await import('@happier-dev/protocol/approvals/approvalRequestV1');
  const { buildApprovalRequestArtifactHeaderV1, deriveDeploymentEnvironmentApprovalSubjectKeyV1 } = await import('@happier-dev/protocol/approvals/approvalArtifactHeaderV1');
  const { storage } = await import('@/sync/domains/state/storage');
  const { approvalArtifactSubjectIndexedKindV1 } = await import('@happier-dev/protocol/approvals/approvalArtifactKindV1');
  const { restoreServerAccountForTest, configureConnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
  const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
  const serverUrl = 'https://environment-approval.test';
  const serverIdentityId = `srv_${'7'.repeat(32)}`;
  const home = await homes.addHome({ name: 'Environment approval', serverUrl, serverIdentityId,
    accountId: scope.accountId, currentAccount: true });
  const connection = await restoreServerAccountForTest({ serverUrl, serverIdentityId, accountId: scope.accountId,
    credentials: { token: createAccountTokenForTests(scope.accountId, { currentAccount: true }) },
    configureSocket: configureConnectedServerSocketBoundary, request: homes.request });
  const account = await captureLazyActionAccountContext(home);
  const accountScope = account.accountLifetime.scope;
  const detail = createDeploymentEnvironmentDetailV1();
  const request = (environmentId: string) => ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
    actionId: 'deployments.bindings.set', summary: 'Choose deployment credential', requestedSurface: 'agent',
    actionArgs: { serverId: home, environmentId, expectedRevision: 1,
      set: [{ purpose: 'variable', name: 'API_TOKEN', phase: 'runtime', source: { kind: 'secret', ref: 'person_selects' } }], remove: [] },
    createdBy: { surface: 'agent', sessionId: 'session' }, executionOriginV1: { v: 1, actionId: 'deployments.bindings.set',
      requestId: 'request', authority: 'account_automation', surface: 'agent', serverId: home, accountId: 'account-owner',
      caller: { kind: 'session', sessionId: 'session', starterDepth: 0, turnDepth: 0 } } });
  const row = (id: string, approval: ReturnType<typeof request>) => ({ id, sourceServerId: home, ownerAccountId: 'account-owner',
    access: 'owner' as const, isDecrypted: true as const, title: approval.summary,
    header: buildApprovalRequestArtifactHeaderV1(approval), rawHeader: buildApprovalRequestArtifactHeaderV1(approval),
    body: JSON.stringify(approval), headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 });
  const selected = row('selected-secret', request(detail.environment.id));
  const other = row('other-secret', request('another-environment'));
  const { createPlainArtifactHttpFixture } = await import('@/dev/testkit/harness/artifactStoreBoundary');
  const artifacts = homes.artifacts(home);
  for (const artifact of [selected, other]) artifacts.replaceStoredRow(createPlainArtifactHttpFixture(artifact, accountScope.accountId));
  const indexedKind = approvalArtifactSubjectIndexedKindV1(deriveDeploymentEnvironmentApprovalSubjectKeyV1({
    environmentId: detail.environment.id,
  }));
  const indexedReads: URL[] = [];
  const bodyReads: string[][] = [];
  homes.answer(home, 'GET /v1/artifacts', { select: async (_input, request) => {
    const url = new URL(request.url);
    if (JSON.parse(url.searchParams.get('kinds') ?? '[]').includes(indexedKind)) indexedReads.push(url);
    const response = await artifacts.handle(url.pathname + url.search, { method: 'GET' });
    if (!response) throw new Error('Expected Artifact list boundary');
    return { body: await response.json() };
  } });
  homes.answer(home, 'POST /v1/artifacts/read', { select: async input => {
    const request = input as { artifactIds: string[]; projection?: 'headers' };
    if (request.projection !== 'headers') bodyReads.push(request.artifactIds);
    const response = await artifacts.handle('/v1/artifacts/read', { method: 'POST', body: JSON.stringify(input) });
    if (!response) throw new Error('Expected Artifact read boundary');
    return { body: await response.json() };
  } });
  for (const artifact of [selected, other]) {
    const path = `/v1/artifacts/${artifact.id}`;
    homes.answer(home, `GET ${path}`, { select: async () => {
      bodyReads.push([artifact.id]);
      const response = await artifacts.handle(path, { method: 'GET' });
      if (!response) throw new Error('Expected Artifact detail boundary');
      return { body: await response.json() };
    } });
  }
  await act(async () => { storage.setState({ isDataReady: true, profileScope: accountScope }); });
  expect(storage.getState().settingsScope).toEqual(accountScope);
  expect(storage.getState().artifacts[selected.id]).toBeUndefined();
  const { screen, controller, settle } = await renderTab('variables', detail, {}, { lifetime: account.accountLifetime, serverId: home });
  try {
    expect(await settle('project-deployments.environment.secret-request.selected-secret')).not.toBeNull();
    expect(indexedReads).toHaveLength(1);
    expect(JSON.parse(indexedReads[0]!.searchParams.get('kinds')!)).toEqual([indexedKind]);
    expect(screen.findByTestId('project-deployments.environment.secret-request.other-secret')).toBeNull();
    expect(bodyReads).toEqual([]);
    await screen.pressByTestIdAsync('project-deployments.environment.secret-request.selected-secret.review');
    await vi.waitFor(() => expect(bodyReads).toEqual([[selected.id]]));
    const settled = { ...request(detail.environment.id), status: 'canceled' as const };
    const header = buildApprovalRequestArtifactHeaderV1(settled);
    await act(async () => { storage.getState().updateArtifact({ ...selected, header, rawHeader: header,
      body: JSON.stringify(settled), headerVersion: 2, bodyVersion: 2 }); });
    expect(screen.findByTestId('project-deployments.environment.secret-request.selected-secret')).toBeNull();
    expect(screen.findByTestId('approvals.in-place')).toBeNull();
  } finally { await screen.unmount(); controller.retire(); account.dispose(); await connection.dispose(); await homes.reset(); }
});
