import { afterEach, expect, it, vi } from 'vitest';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { answerExternalActionAccountForHome } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { ingestPluginManifestV2 } from '@happier-dev/protocol/plugins/manifest/ingest';
import { PluginProjectedActionV2Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { createHealthCheckSourceInstanceIdV1 } from '@happier-dev/plugin-sdk';
import { plugin as healthPlugin } from '../../../../../../packages/plugins/machine-services/src/manifest';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { HEALTH_CHECK_NOW_ACTION_REF, HEALTH_REMOVE_ACTION_REF } from '../../../../../../packages/plugins/machine-services/src/actionIds';
import { healthResultProjectionAt } from '../../../../../../packages/plugins/machine-services/src/healthResultProjection';
import { publishCommittedAppShellPluginUiProjection } from '@/components/appShell/plugins/committedPluginUiProjection';
import { EMPTY_PLUGIN_UI_PROJECTION } from '@/sync/domains/plugins/ui/projection';
import { PLUGIN_UI_CONTRIBUTION_ORIGIN_KEY } from '@/sync/domains/plugins/ui/projectionUnion';
import { AutomationDefinitionDetailSchema, AutomationDefinitionListItemSchema } from '@happier-dev/protocol/automations/automationApiV3';
import { AutomationSourceSelectorIdV1Schema } from '@happier-dev/protocol/automations/automationOccurrenceV1';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { sealAutomationTriggerDefinitionStoredEnvelopeV1 } from '@happier-dev/protocol/automations/automationTriggerDefinitionStoredContent';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1, HEALTH_CHECK_EVENT_REFS_V1 } from '@happier-dev/protocol/deployments/healthCheckV1';
import type { HealthCheckSourceConfigV1 } from '@happier-dev/plugin-sdk';
import { HealthCheckResultV1Schema } from '@happier-dev/protocol/deployments/healthCheckV1';
import type { ManagedConfiguredCheckRow } from '@/components/store/inventory/managedOperationalInventory';
import { createAutomationDefinitionSummary } from '@/sync/domains/automations/automationDefinitionProjection';

import { act, renderScreen, standardCleanup } from '@/dev/testkit';
import {
  createProviderSettingsAccountHarness,
  createProviderSettingsHarness,
  installProviderSettingsRpcBoundary,
} from '@/dev/testkit/harness/providerSettingsHarness';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';

vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);
// Keep real menu items and selection while rendering the platform popover inline.
vi.mock('@/components/ui/popover', async original => (await import('@/dev/testkit/mocks/popover'))
  .createInlinePopoverModuleMock(original));
// The window size is the environment adapter: one case draws the Check page on a phone.
const device = vi.hoisted(() => ({ phone: false }));
vi.mock('@/utils/platform/responsive', async original => {
  const actual = await original<typeof import('@/utils/platform/responsive')>();
  return { ...actual, useDeviceType: () => device.phone ? 'phone' as const : actual.useDeviceType() };
});
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal'))
  .createModalModuleMock({ renderCustomModals: true }).module);

// The real sync owner under the canonical Account/RPC boundary (the saved Check's edit seed is read through it).
const rpc = createProviderSettingsHarness({ machines: [] });
installProviderSettingsRpcBoundary(rpc);
const account = createProviderSettingsAccountHarness();
await loadSyncSingletonForTests();
const { ItemList } = await import('@/components/ui/lists/ItemList');
const { Item } = await import('@/components/ui/lists/Item');
const { ServiceCheckDetail } = await import('./ServiceCheckDetail');
const { ServiceCheckPageBody } = await import('./ServiceCheckPage');
const { ServiceCheckList } = await import('./ServiceCheckList');
const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');
const { SelectableRow } = await import('@/components/ui/lists/SelectableRow');
const { t } = await import('@/text');
const { storage } = await import('@/sync/domains/state/storageStore');

afterEach(async () => {
  device.phone = false;
  standardCleanup();
  await account.reset();
  rpc.reset();
});

const NOW = Date.UTC(2026, 10, 15, 10, 0, 0);

// LIVE-FID-1115: opening a Check whose recent results hold a failure crashed the app ("Happier UI theme is
// unavailable") because a result's state word used the plugin-ui Status outside any plugin-ui scope.
it('shows the fix without a response time for retained connection refusals in Checks', async () => {
  const remedy = 'Start the service or correct its port so the check can connect.';
  const row = {
    kind: 'configuredCheck',
    key: 'check-1',
    scope: { serverId: 'server-1', accountId: 'account-1' },
    automationId: 'automation-1',
    triggerId: 'trigger-1',
    native: {
      name: 'acme-api availability',
      templateVersion: 1,
      enabled: true,
      triggers: [],
    },
    definitionFacts: { kind: 'loading' },
    lastResults: {
      kind: 'available',
      checks: healthResultProjectionAt({ v: 1, members: [], checks: [
        {
          checkId: 'c1',
          failingSince: NOW - 60_000,
          failureStreak: 1,
          result: {
            status: 'down',
            observedAt: NOW - 60_000,
            latencyMs: 4,
            cause: {
              kind: 'http', vantage: 'sameMachine', observerMachineId: 'observer',
              reason: 'connection', requiredFact: 'reachableHealthEndpoint', remedy,
            },
            evidence: { v: 1, items: [] },
          },
        },
      ] }, NOW).checks,
    },
  } as never;

  const screen = await renderScreen(
    <ServiceCheckDetail row={row} nowMs={NOW} />,
  );

  const result = screen.findHostByTestId(
    `services.check.result.${NOW - 60_000}`,
  );
  expect(result).toBeTruthy();
  expect(screen.getTextContent()).toContain('Down');
  expect(screen.getTextContent()).toContain(remedy);
  expect(screen.getTextContent()).toContain('1 check ago');
  expect(screen.getTextContent()).toContain('1 check in a row');
  expect(screen.getTextContent()).not.toContain('4 ms');
  expect(screen.getTextContent()).not.toContain('connection ·');
});

it.each([
  { kind: 'uptime-kuma', title: 'Uptime Kuma', config: { monitorId: '7' } },
  { kind: 'gatus', title: 'Gatus', config: { endpointGroup: '', endpointName: 'Shop' } },
] as const)('explains why a saved $title check has no result before its first delivery', async ({ kind, title, config }) => {
  const source: HealthCheckSourceConfigV1 = {
    v: 1, subject: { kind: 'machineService', machineId: 'observer', serviceId: 'shop' },
    checks: [{ checkId: 'shop', kind: { pluginId: healthPlugin.manifest.id, localId: kind },
      binding: { kind: 'healthCheck' }, config: { ...(kind === 'gatus' ? { endpointGroup: '', endpointName: 'Shop' } : { monitorId: '7' }), webhookEndpointId: 'wh_ep_AAAAAAAAAAAAAAAAAAAAAA', observingSince: NOW - 60_000 }, periodMs: 60_000, consecutiveFailuresBeforeAlerting: 2 }],
  };
  const get = vi.fn(async () => null);
  const kit = await createPluginTestkit({ manifest: healthPlugin.manifest, module: healthPlugin, services: {
    healthChecks: { readSource: async () => source } as never, storage: { account: { kv: { get } as never, collection: {} as never } } as unknown as NonNullable<Parameters<typeof createPluginTestkit>[0]['services']>['storage'],
  } });
  try {
    const result = HealthCheckResultV1Schema.parse(await kit.invokeAction(`health/${kind}`, {
      sourceInstanceId: 'health:shop', checkId: 'shop',
    }, { chosenMachine: { machineId: 'observer', installationId: 'installation' } }));
    const row = {
      kind: 'configuredCheck', key: 'check-monitor', scope: { serverId: 'server-1', accountId: 'account-1' },
      automationId: 'automation-1', triggerId: 'trigger-1',
      native: { name: 'Availability', templateVersion: 1, enabled: true, triggers: [] },
      definitionFacts: { kind: 'available', observerMachineId: 'observer',
        checks: [{ checkId: 'shop', name: title, targetLabel: null, titleTarget: null, periodMs: 60_000, domainId: null }] },
      lastResults: { kind: 'available', checks: [{ checkId: 'shop', result }] },
    } as unknown as ManagedConfiguredCheckRow;
    const screen = await renderScreen(<ServiceCheckDetail row={row} nowMs={NOW} />);
    expect(screen.getTextContent()).toContain(`Waiting for ${title}`);
    expect(result.cause?.reason).toBe('monitor_observation_missing');
    expect(screen.findByTestId(`services.check.result.${result.observedAt}`)).not.toBeNull();
    const list = await renderScreen(<ServiceCheckList testID="checks" rows={[row]} scope={row.scope}
      selection={{ selectedKey: null, onSelect: () => {}, onSelectedRow: () => {} }} accessibilityLabel="Checks" />);
    expect(list.getTextContent()).toContain(`Waiting for ${title}`);
    expect(get).toHaveBeenCalledTimes(1);
  } finally { await kit.dispose(); }
});

it('describes the last passing result as stale until its observer returns', async () => {
  const observer = createMachineFixture({ id: 'observer-1', active: false, activeAt: Date.now() - 3_600_000, storageMode: 'plain' });
  const scope = await account.restore({ machines: [observer] });
  const setPresence = (active: boolean) => storage.getState().applyMachineActivityUpdates([
    { id: observer.id, active, activeAt: Date.now() - (active ? 0 : 3_600_000) },
  ], { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
  setPresence(false);
  const row = {
    kind: 'configuredCheck',
    key: 'check-offline',
    scope,
    automationId: 'automation-1',
    triggerId: 'trigger-1',
    native: { name: 'Availability', templateVersion: 1, enabled: true, triggers: [] },
    definitionFacts: { kind: 'available', observerMachineId: observer.id,
      checks: [{ checkId: 'c1', name: 'HTTP', targetLabel: 'app', periodMs: 60_000, domainId: null }] },
    lastResults: { kind: 'available', checks: [{ checkId: 'c1',
      result: { status: 'up', observedAt: NOW - 86_400_000, evidence: { kind: 'none' } } }] },
  } as never;
  const screen = await renderScreen(<ServiceCheckDetail row={row} nowMs={NOW} />);
  expect(screen.getTextContent()).toMatch(/Not checked since.*Nov/);
  await act(async () => { setPresence(true); });
  expect(screen.getTextContent()).not.toContain('Not checked since');
  expect(screen.getTextContent()).toMatch(/Passing.*checked/i);
});

// MONITOR-ACCEPT-1116: the 30-day strip's left edge is its oldest day; a check younger than the window says when its
// checks began instead of labelling the oldest slot with the first observed day.
it('labels the 30-day strip from its oldest day and says when a young check began', async () => {
  const DAY = 86_400_000;
  const today = Math.floor(NOW / DAY) * DAY;
  const day = (ago: number) => ({ dayStartAt: today - ago * DAY, up: 10, down: 0, degraded: 0, unknown: 0, uptimePercent: 100 });
  const row = {
    kind: 'configuredCheck',
    key: 'check-2',
    scope: { serverId: 'server-1', accountId: 'account-1' },
    automationId: 'automation-2',
    triggerId: 'trigger-2',
    native: { name: 'acme-api availability', templateVersion: 1, enabled: true, triggers: [] },
    definitionFacts: { kind: 'loading' },
    lastResults: {
      kind: 'available',
      checks: [
        {
          checkId: 'c1',
          result: { status: 'up', observedAt: NOW - 60_000, latencyMs: 4, evidence: { kind: 'none' } },
          history: { lastObservedAt: NOW - 60_000, uptimePercent: 100, days: [day(3), day(2), day(1), day(0)] },
        },
      ],
    },
  } as never;

  // Inside the list its hosts (the details pane and the Check page) draw it in, so section actions stand.
  const screen = await renderScreen(<ItemList><ServiceCheckDetail row={row} nowMs={NOW} /></ItemList>);

  const text = screen.getTextContent();
  // Nov 15 minus 29 days is Oct 17: the oldest slot; the first checked day is Nov 12.
  expect(text).toContain('Oct 17');
  expect(text).toContain('no checks before Nov 12');
});


it('keeps Address editing on the Check page when the saved source needs recovery', async () => {
  const { router } = await import('expo-router');
  vi.mocked(router.push).mockClear();
  const id = 'service-address-check';
  const triggerId = '33333333-3333-4333-8333-333333333331';
  const scope = await account.restore({ httpAnswers: {
    ['GET /v3/automations/' + id]: { status: 404, body: { error: 'not_found' } },
  } });
  const native = createAutomationDefinitionSummary(AutomationDefinitionListItemSchema.parse({
    id, name: 'Storefront', description: null, enabled: true,
    targetType: null, existingSessionId: null, templateVersion: 1, lastRunAt: null,
    createdAt: 1, updatedAt: 1, assignments: [], observationOnly: { kind: 'observationOnly', templateVersion: 1 },
    triggers: [{ id: triggerId, kind: 'pluginEvent', revision: 1, enabled: true, createdAt: 1, updatedAt: 1,
      eventRef: HEALTH_CHECK_EVENT_REFS_V1.status, sourceSelectorId: '22222222-2222-4222-8222-222222222222',
      sourceContractVersion: 1, observation: { kind: 'checkpointedPull', watcher: null },
      sourceStatus: null, sourceCatalogStatus: null }],
  }));
  const row: ManagedConfiguredCheckRow = {
    kind: 'configuredCheck', key: id, scope, automationId: id, triggerId, native,
    definitionFacts: { kind: 'available', observerMachineId: null, checks: [{ checkId: 'readiness', name: 'HTTP',
      targetLabel: 'https://storefront.test/health', titleTarget: null, periodMs: 60_000, domainId: null, keyFlow: null }] },
    lastResults: { kind: 'available', checks: [] },
  };
  const screen = await renderScreen(<ServiceCheckDetail row={row} nowMs={NOW} />);
  try {
    await screen.pressByTestIdAsync('services.check.settings.address');
    expect(router.push).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      const rows = screen.findAllByType(Item).filter(item => item.props.title === 'Address');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.props.mode).toBe('info');
      expect(screen.getTextContent()).toContain('https://storefront.test/health');
      expect(screen.getTextContent()).toMatch(/couldn’t (?:be reached|read this check)/i);
      expect(screen.findByTestId('services.check.settings.recovery-action')).not.toBeNull();
    });
  } finally {
    await screen.unmount();
  }
});

async function restoreSavedHttpCheck(onDelete?: () => void, runs = false, second?: Readonly<{ checkId: string; config: HealthCheckSourceConfigV1['checks'][number]['config'] }>) {
  const id = 'service-observer-offline';
  const checkId = 'readiness';
  const triggerId = AutomationTriggerIdSchema.parse('33333333-3333-4333-8333-333333333332');
  const sourceSelectorId = AutomationSourceSelectorIdV1Schema.parse('22222222-2222-4222-8222-222222222222');
  const observer = createMachineFixture({ id: 'observer-5a9e', active: false, activeAt: Date.now() - 3_600_000, storageMode: 'plain' });
  const endpoint = 'http://127.0.0.1:59458/health';
  const eventRef = HEALTH_CHECK_EVENT_REFS_V1.status;
  const trigger = {
    id: triggerId, kind: 'pluginEvent', revision: 1, enabled: true, createdAt: 1, updatedAt: 1,
    eventRef, sourceSelectorId, sourceContractVersion: 1, sourceStatus: null, sourceCatalogStatus: null,
    observation: { kind: 'checkpointedPull', watcher: {
      machineId: observer.id, machineInstallationId: 'observer-installation',
      pluginId: eventRef.pluginId, materializationId: 'machine-services-observer',
    } },
  };
  const summary = AutomationDefinitionListItemSchema.parse({
    id, name: 'Storefront', description: null, enabled: true,
    targetType: null, existingSessionId: null, templateVersion: 1, lastRunAt: null,
    createdAt: 1, updatedAt: 1, assignments: [], observationOnly: { kind: 'observationOnly', templateVersion: 1 },
    triggers: [trigger],
  });
  const detail = AutomationDefinitionDetailSchema.parse({ ...summary, triggers: [{
    ...trigger,
    triggerDefinitionEnvelope: JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({
      mode: 'plain',
      binding: { v: 1, automationId: id, triggerId, triggerRevision: 1, triggerKind: 'pluginEvent', eventRef, sourceSelectorId },
      definition: { v: 1, sourceInstanceId: 'saved-http-source', displayLabel: 'Saved health checks', filter: null,
        maximumObservationAgeMs: null, sourceConfig: { v: 1,
          subject: { kind: 'machineService', machineId: observer.id, serviceId: 'systemd:qa-health' },
          checks: [{ checkId, kind: { pluginId: HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1, localId: 'http' },
            binding: { kind: 'healthCheck' }, config: { endpoint, expectStatus: 200 }, periodMs: 60_000,
            consecutiveFailuresBeforeAlerting: 1 },
          ...(second ? [{ checkId: second.checkId, kind: { pluginId: HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1, localId: 'certificate' },
            binding: { kind: 'healthCheck' }, config: second.config, periodMs: 60_000, consecutiveFailuresBeforeAlerting: 1 }] : [])],
        },
      },
    })),
  }] });
  const scope = await account.restore({ ...(runs ? { currentAccount: true, serverIdentityId: 'srv_saved_http_check' } : {}), machines: [observer], httpAnswers: {
    ['GET /v3/automations/' + id]: { body: detail },
    ...(onDelete ? { ['DELETE /v3/automations/' + id]: { select: () => {
      onDelete();
      return { body: { ok: true } };
    } } } : {}),
  } });
  storage.getState().applyMachineActivityUpdates([{ id: observer.id, active: false, activeAt: Date.now() - 3_600_000 }],
    { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
  const row: ManagedConfiguredCheckRow = {
    kind: 'configuredCheck', key: id, scope, automationId: id, triggerId,
    native: createAutomationDefinitionSummary(summary),
    definitionFacts: { kind: 'available', observerMachineId: observer.id, checks: [{ checkId, name: 'HTTP',
      targetLabel: endpoint, titleTarget: null, periodMs: 60_000, domainId: null, keyFlow: null }] },
    lastResults: { kind: 'available', checks: [] },
  };
  return { row, scope, observer, endpoint, checkId };
}

it('keeps saved Check settings readable with the observing Machine offline and links to that Machine', async () => {
  const { router } = await import('expo-router');
  vi.mocked(router.push).mockClear();
  const { row, scope, observer, endpoint } = await restoreSavedHttpCheck();
  const screen = await renderScreen(<ServiceCheckDetail row={row} nowMs={NOW} />);
  try {
    await vi.waitFor(() => expect(screen.findByTestId('services.check.settings.from')).not.toBeNull());
    // Presence still describes the last observed state and points to the Machine.
    await vi.waitFor(() => expect(screen.findByTestId('services.check.offline')).not.toBeNull());
    await screen.pressByTestIdAsync('services.check.settings.from');
    await vi.waitFor(() => expect(screen.findByTestId('automation-event-watcher-picker')).not.toBeNull());
    expect(screen.getTextContent()).toMatch(/choose a machine/i);
    for (const field of ['expect', 'alert', 'address'] as const) {
      await screen.pressByTestIdAsync(`services.check.settings.${field}`);
      expect(router.push).not.toHaveBeenCalled();
      await vi.waitFor(() => {
        const row = screen.findAllByType(Item).find(item => item.props.testID === `services.check.settings.${field}`);
        expect(row?.props.mode).toBe('info');
        expect(screen.getTextContent()).toMatch(/is offline/i);
        expect(screen.findByTestId('services.check.settings.recovery-action')).not.toBeNull();
      });
    }
    expect(screen.findAllByType(Item).filter(item => item.props.title === 'Address')).toHaveLength(1);
    expect(screen.getTextContent()).toContain(endpoint);
    expect(screen.getTextContent()).not.toContain('automations.form.trigger.watcherMachineOffline');
    expect(screen.getTextContent()).not.toContain('happier.machine.services/health-status');
    await screen.pressByTestIdAsync('services.check.settings.recovery-action');
    expect(router.push).toHaveBeenCalledWith(machinePageHref({ door: 'rail', target: { machineId: observer.id, serverId: scope.serverId } }));

    // The account read still owns the saved settings when the Machine returns but cannot serve the editor.
    await act(async () => {
      storage.getState().applyMachineActivityUpdates([{ id: observer.id, active: true, activeAt: Date.now() }],
        { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
    });
    await vi.waitFor(() => {
      const recovery = screen.findByTestId('services.check.settings.recovery');
      expect(recovery).not.toBeNull();
      expect(screen.getTextContent()).toContain(endpoint);
      expect(screen.getTextContent()).toMatch(/editing this check.*unavailable.*saved value/i);
      expect(screen.getTextContent()).toContain('tester.local');
    });
  } finally {
    await screen.unmount();
  }
});

it('settles one exact saved HTTP Action and displays the newer result from its ready observer', async () => {
  const { row, scope, observer, checkId } = await restoreSavedHttpCheck(undefined, true);
  const parsed = ingestPluginManifestV2(healthPlugin.manifest);
  if (!parsed.ok) throw new Error('Expected the bundled Machine Services declaration');
  const manifest = parsed.manifest;
  const actions = manifest.contributes.actions.filter(action => action.id === HEALTH_CHECK_NOW_ACTION_REF.localId);
  expect(actions).toHaveLength(1);
  const occurrenceId = 'ready-health-observer-occurrence';
  const unpublish = publishCommittedAppShellPluginUiProjection(() => ({
    ...EMPTY_PLUGIN_UI_PROJECTION,
    actionsById: Object.fromEntries(actions.map(action => {
      const { inputSchema: _input, resultSchema: _result, ...projected } = action;
      const declaration = PluginProjectedActionV2Schema.parse({ ...projected, pluginId: manifest.id, occurrenceId, available: true });
      return [`${manifest.id}/${action.id}`, { ...declaration, [PLUGIN_UI_CONTRIBUTION_ORIGIN_KEY]: {
        machineId: observer.id, serverId: scope.serverId, executionOrigin: null, phase: 'current', interactionEnabled: true,
      } }];
    })),
  }));
  const requests = vi.fn();
  const result = HealthCheckResultV1Schema.parse({ status: 'down', observedAt: NOW, latencyMs: 11,
    cause: { kind: 'http', vantage: 'sameMachine', observerMachineId: observer.id, expectStatus: 503, httpStatus: 200 },
    evidence: { v: 1, items: [{ source: { kind: 'alert', label: 'HTTP' }, author: { kind: 'process' }, text: 'HTTP 200' }] } });
  const previous = HealthCheckResultV1Schema.parse({ ...result, observedAt: NOW - 60_000 });
  const savedRow: ManagedConfiguredCheckRow = { ...row,
    lastResults: { kind: 'available', checks: [{ checkId, result: previous }] } };
  const phase = 'rpc.admission.caller_input_authorization';
  let refuse = false;
  await answerExternalActionAccountForHome(account.home, scope.serverId, {
    actionId: 'action.invoke', machineId: observer.id, installationId: 'observer-installation', tokenEpoch: 0,
    machine: { ...observer, active: true, activeAt: Date.now() }, requesterInvocation: 'optional',
    failure: () => refuse ? {
      errorCode: RPC_ERROR_CODES.FORBIDDEN, error: 'Invalid RPC caller input authorization', effectAttempted: false,
      failureCause: { phase, errorClass: 'Error', errorCode: RPC_ERROR_CODES.FORBIDDEN, httpStatus: null },
    } : null,
    execute: (input, context) => {
      requests(context.target.machineId, input);
      return result;
    },
  });
  const screen = await renderScreen(<ServiceCheckDetail row={savedRow} nowMs={NOW} renderHeader={actions => actions} />);
  try {
    await vi.waitFor(() => expect(screen.findByTestId('services.check.checkNow')).not.toBeNull());
    expect(screen.findByTestId('services.check.offline')).not.toBeNull();
    // An offline Machine is refused before anything is sent, so its return is what makes the press count.
    storage.getState().applyMachineActivityUpdates([{ id: observer.id, active: true, activeAt: Date.now() }],
      { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
    await vi.waitFor(() => expect(screen.findByTestId('services.check.offline')).toBeNull());
    await screen.pressByTestIdAsync('services.check.checkNow');
    await vi.waitFor(() => {
      expect(requests).toHaveBeenCalledExactlyOnceWith(observer.id, expect.objectContaining({
        action: HEALTH_CHECK_NOW_ACTION_REF, input: { sourceInstanceId: createHealthCheckSourceInstanceIdV1({
        kind: 'machineService', machineId: observer.id, serviceId: 'systemd:qa-health',
      }), checkId } }));
      expect(screen.findByTestId('services.check.checkNow.pending')).toBeNull();
      expect(screen.findByTestId('services.check.checkNow.failed')).toBeNull();
      expect(screen.findByTestId(`services.check.result.${NOW}`)).not.toBeNull();
    });
    refuse = true;
    await screen.pressByTestIdAsync('services.check.checkNow');
    await vi.waitFor(() => expect(screen.findByTestId('services.check.checkNow.failed-details-toggle')).not.toBeNull());
    await screen.pressByTestIdAsync('services.check.checkNow.failed-details-toggle');
    expect(screen.getTextContent()).toContain(phase);
  } finally {
    await screen.unmount();
    unpublish();
  }
});

it('keeps a check after declining deletion and removes it after confirming', async () => {
  const { Modal, ModalProvider } = await import('@/modal');
  const confirm = vi.mocked(Modal.confirm);
  const { router } = await import('expo-router');
  const { installRealActionExecutorModuleLoader } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
  const removed = vi.fn();
  const { row } = await restoreSavedHttpCheck(removed);
  const disposeLoader = await installRealActionExecutorModuleLoader();
  const replace = vi.mocked(router.replace);
  replace.mockClear();
  const screen = await renderScreen(<ModalProvider><ServiceCheckDetail row={row} nowMs={NOW}
    renderHeader={actions => actions} /></ModalProvider>);
  try {
    const chooseDelete = async (approved: boolean) => {
      confirm.mockResolvedValue(approved);
      await screen.pressByTestIdAsync('services.check.menu');
      await vi.waitFor(() => expect(screen.findByTestId('services.check.menu.delete')).not.toBeNull());
      await screen.pressByTestIdAsync('services.check.menu.delete');
      await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
      confirm.mockClear();
    };
    await vi.waitFor(() => expect(screen.findByTestId('services.check.settings.address')).not.toBeNull());
    await chooseDelete(false);
    expect(removed).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    await chooseDelete(true);
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/monitoring'));
    expect(removed).toHaveBeenCalledOnce();
    expect(storage.getState().automations[row.automationId]).toBeUndefined();
  } finally {
    await screen.unmount();
    disposeLoader();
  }
});

it('names the check and asks once when its source holds another one', async () => {
  const k = 'projects.deployments.services' as const;
  const { Modal, ModalProvider } = await import('@/modal');
  const { installRealActionExecutorModuleLoader } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
  const confirm = vi.mocked(Modal.confirm).mockResolvedValue(true);
  const { router } = await import('expo-router');
  vi.mocked(router.replace).mockClear();
  const second = { checkId: 'certificate', config: {} };
  const { row, scope, observer } = await restoreSavedHttpCheck(undefined, true, second);
  const parsed = ingestPluginManifestV2(healthPlugin.manifest);
  if (!parsed.ok) throw new Error('Expected the bundled Machine Services declaration');
  const manifest = parsed.manifest;
  const { inputSchema: _input, resultSchema: _result, changesAccount: _changes, ...projected } = manifest.contributes.actions
    .find(action => action.id === HEALTH_REMOVE_ACTION_REF.localId)!;
  const unpublish = publishCommittedAppShellPluginUiProjection(() => ({
    ...EMPTY_PLUGIN_UI_PROJECTION,
    actionsById: { [`${manifest.id}/${projected.id}`]: {
      ...PluginProjectedActionV2Schema.parse({ ...projected, pluginId: manifest.id, occurrenceId: 'remove-check', available: true }),
      [PLUGIN_UI_CONTRIBUTION_ORIGIN_KEY]: {
        machineId: observer.id, serverId: scope.serverId, executionOrigin: null, phase: 'current', interactionEnabled: true,
      },
    } },
  }));
  storage.getState().applyMachineActivityUpdates([{ id: observer.id, active: true, activeAt: Date.now() }],
    { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
  const requests = vi.fn();
  await answerExternalActionAccountForHome(account.home, scope.serverId, {
    actionId: 'action.invoke', machineId: observer.id, installationId: 'observer-installation', tokenEpoch: 0,
    machine: { ...observer, active: true, activeAt: Date.now() }, requesterInvocation: 'optional',
    failure: () => null,
    execute: input => { requests(input); return { status: 'removed' }; },
  });
  const current = captureActiveServerAccountScopeLifetime()!.scope;
  const shared: ManagedConfiguredCheckRow = { ...row, scope: current, checkId: second.checkId, definitionFacts: { kind: 'available', observerMachineId: observer.id,
    checks: [{ checkId: second.checkId, name: 'Certificate', targetLabel: null, titleTarget: null, periodMs: 60_000, domainId: null, keyFlow: null }] } };
  const disposeLoader = await installRealActionExecutorModuleLoader();
  const screen = await renderScreen(<ModalProvider><ServiceCheckDetail row={shared} checkId={second.checkId} nowMs={NOW}
    renderHeader={actions => actions} /></ModalProvider>);
  try {
    await vi.waitFor(() => expect(screen.findByTestId('services.check.settings.from')).not.toBeNull());
    await screen.pressByTestIdAsync('services.check.menu');
    await vi.waitFor(() => expect(screen.findByTestId('services.check.menu.delete')).not.toBeNull());
    await screen.pressByTestIdAsync('services.check.menu.delete');
    await vi.waitFor(() => expect(requests).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      action: HEALTH_REMOVE_ACTION_REF, input: expect.objectContaining({ checkId: second.checkId }) })));
    expect(confirm).toHaveBeenCalledExactlyOnceWith(t(`${k}.deleteCheck`), 'Certificate',
      { confirmText: t('common.delete'), destructive: true });
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith('/monitoring'));
  } finally {
    confirm.mockReset();
    await screen.unmount();
    disposeLoader();
    unpublish();
  }
});

// The Check page is pushed on a phone, so its header's actions fold into the bar's one "⋯" (DG-4).
it('lists Check now, Edit and Delete as worded rows of the one phone menu', async () => {
  device.phone = true;
  const { row, checkId } = await restoreSavedHttpCheck();
  const screen = await renderScreen(
    <DestinationInstanceHost tabId="check" ref={{ kind: 'settings', params: {} }} pathname="/projects/deployments/check"
      focused visible phone navigation={{ push: () => {}, replace: () => {}, back: () => {} }}>
      <ServiceCheckPageBody row={row} checkId={checkId} />
    </DestinationInstanceHost>,
  );
  try {
    await vi.waitFor(() => expect(screen.findByTestId('services.check.settings.address')).not.toBeNull());
    const trigger = 'page-header-actions.trigger';
    if (screen.findByTestId(trigger)) {
      await screen.pressByTestIdAsync(trigger);
      // DropdownMenu defers opening until the triggering press has finished.
      await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 0)); });
    }
    const k = 'projects.deployments.services';
    const titles = new Map(screen.findAllByType(SelectableRow as never).map(item => [item.props.testID, item.props.title]));
    expect(titles.get('services.check.checkNow'), 'Check now is a row in the phone header menu').toBe(t(`${k}.checkNow`));
    expect(titles.get('services.check.menu.edit')).toBe(t(`${k}.editCheck`));
    expect(titles.get('services.check.menu.delete')).toBe(t(`${k}.deleteCheck`));
    expect(screen.findByTestId('services.check.menu'), 'no second "⋯" inside the bar\'s menu').toBeNull();
  } finally {
    await screen.unmount();
  }
});

it('uses current Date.now() instead of stale observation time when nowMs prop is omitted', async () => {
  const DAY = 86_400_000;
  const today = Math.floor(NOW / DAY) * DAY;
  const yesterday = today - DAY;
  const dateNowSpy = vi.spyOn(Date, 'now').mockReturnValue(NOW);
  const row = {
    kind: 'configuredCheck',
    key: 'check-yesterday',
    scope: { serverId: 'server-1', accountId: 'account-1' },
    automationId: 'automation-yesterday',
    triggerId: 'trigger-yesterday',
    native: { name: 'acme-api availability', templateVersion: 1, enabled: true, triggers: [] },
    definitionFacts: { kind: 'loading' },
    lastResults: {
      kind: 'available',
      checks: [
        {
          checkId: 'c1',
          result: { status: 'up', observedAt: yesterday + 60_000, latencyMs: 4, evidence: { kind: 'none' } },
          history: {
            lastObservedAt: yesterday + 60_000,
            uptimePercent: 100,
            days: [{ dayStartAt: yesterday, up: 10, down: 0, degraded: 0, unknown: 0, uptimePercent: 100 }],
          },
        },
      ],
    },
  } as never;

  const screen = await renderScreen(<ItemList><ServiceCheckDetail row={row} /></ItemList>);
  try {
    const text = screen.getTextContent();
    // Current day is Nov 15 (Date.now() === NOW), so the 30-day strip starts on Oct 17, not Oct 16 (yesterday's window).
    expect(text).toContain('Oct 17');
    expect(text).not.toContain('Oct 16');
  } finally {
    dateNowSpy.mockRestore();
    await screen.unmount();
  }
});
