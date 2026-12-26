import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { MachineReachabilityInspectResultV1Schema, MachineReachabilityPlanV1Schema, MachineServiceRowV1Schema } from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { resolveInvocationAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionRequestEnvelopeV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createHostResourceFollowSocketBoundary, type HostResourceFollowPage } from '@/dev/testkit/harness/hostResourceFollowSocketBoundary';
import { createHydratedPlainMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createMachineFixture, createDeferred, renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import { act } from 'react-test-renderer';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import type { MachineNetworkModel } from './useMachineNetwork';

const personAsked = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ spies: { confirm: personAsked } }).module);
const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
// The services list follows its Resource over an ephemeral Home socket; the receiving daemon's half is the shared testkit.
let readFollowBaseline: () => HostResourceFollowPage = () => { throw new Error('No Resource is being followed'); };
const follow = createHostResourceFollowSocketBoundary({ readBaseline: () => readFollowBaseline() });
installDisconnectedServerSocketBoundary(follow.configure);
const { inspectMachineNetwork, configureMachineNetwork } = await import('./networkActions');
const { createReceivingExecutorMachineActionBoundary, servedMachineActionRelayInstallationPublicKey, servedMachineActionRelayInstallationRecipient } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
const { createActionExecutorBoundaryFixture } = await import('@/dev/testkit/fixtures/actionExecutorBoundary');
const { useMachineNetwork } = await import('./useMachineNetwork');
const { storage } = await import('@/sync/domains/state/storageStore');
const baseline = storage.getState();
let serverId: string;
const requests: Array<ReturnType<typeof ExternalActionRequestEnvelopeV1Schema.parse> & Readonly<{ actionId: string }>> = [];
let execution: unknown;
function readEnvelope(body: unknown) {
  // The real transport posts a bare envelope for an own non-finite UI target;
  // requester/foreign placement carries the same envelope in the authorized wrapper.
  const direct = ExternalActionRequestEnvelopeV1Schema.safeParse(body);
  return direct.success ? direct.data : ExternalActionRequestEnvelopeV1Schema.parse(
    ExternalActionExecutionAuthorizationRequestV1Schema.parse(body).envelope,
  );
}
beforeEach(async () => {
  await homes.reset();
  requests.length = 0;
  personAsked.mockClear();
  serverId = await homes.addHome({ name: 'Network actions', serverUrl: 'https://network-actions.test',
    serverIdentityId: 'srv_network_actions', accountId: 'network-owner', currentAccount: true });
  const row = { ...createPlainMachineRowFixture({ id: 'network-machine', accountId: 'network-owner' }), installationId: 'installation-a',
    installationPublicKey: await servedMachineActionRelayInstallationPublicKey() };
  homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
    body: await createMachineReadBatchResponseFixture(body, () => row).json(),
  }) });
  for (const actionId of ['machines.reachability.inspect', 'machines.reachability.configure']) {
    const path = `/v1/actions/${actionId}`;
    homes.answer(serverId, `${path}/execution-authorization`, { select: body => {
      const envelope = readEnvelope(body);
      return { body: { v: 1, token: 'network-action-proof', installationRecipient: servedMachineActionRelayInstallationRecipient('installation-a'), binding: {
        serverIdentityId: 'srv_network_actions', accountId: 'network-owner', authentication: { kind: 'account', tokenEpoch: 0 },
        actionId, requestId: envelope.requestId, target: { kind: 'machine', machineId: 'network-machine' },
        machineId: 'network-machine', installationId: 'installation-a', custodianAccountId: 'network-owner', accountEncryptionMode: 'plain',
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
      } } };
    } });
    homes.answer(serverId, path, { select: async body => {
      const envelope = readEnvelope(body);
      requests.push({ actionId, ...envelope });
      return { body: { v: 1, actionId, requestId: envelope.requestId, execution: await execution } };
    } });
  }
});
afterEach(async () => { standardCleanup(); await homes.reset(); storage.setState(baseline, true); });

const posture = { revision: 3, management: { providers: [], publicSsh: { kind: 'closed' } },
  defaultServiceIngress: { kind: 'none' } } as const;
const observed = MachineReachabilityInspectResultV1Schema.parse({ machineId: 'network-machine', metadataVersion: 4, posture, selections: [], observation: {
  revision: 7, management: { daemon: 'ready', providers: [], publicSsh: 'unknown' }, privateNetworks: [], ingress: [],
} });
const plan = MachineReachabilityPlanV1Schema.parse({ reviewedPlanDigest: 'a'.repeat(64), basis: {
  machineId: observed.machineId, installationId: 'installation-a', currentSelections: [],
  currentPostureRevision: 2, change: { kind: 'posture', posture }, occurrences: [], recipePlans: [],
} });

describe('M-P21E Network adapters through the real public Action owner', () => {
  it('consumes effective service bindings only while visible and follows a real binding change without another native inspect', async () => {
    const row = MachineServiceRowV1Schema.parse({ serviceId: 'web', name: 'Web', authority: 'project', lifecyclePurpose: 'deployment',
      environmentId: 'shop-production',
      generation: 'generation-a', state: 'running', watchId: 'watch-web', watchRevision: 'revision-a',
      capabilities: { start: true, stop: true, restart: true, logs: true, accounting: true },
      configuration: { ports: [{ target: 8080, published: '49153', bindAddress: '127.0.0.1', protocol: 'tcp' }] },
    });
    let services = { kind: 'snapshot' as const, services: [row] };
    let reads = 0;
    const content = () => {
      const bytes = Buffer.from(JSON.stringify(services));
      return { contentType: 'application/json', bytesBase64: bytes.toString('base64'),
        digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}` };
    };
    // Substitute only the Home HTTP Resource wire; Action admission, Resource
    // demand/delivery and the service/Network hooks remain production code.
    readFollowBaseline = content;
    const actionId = 'machines.services.list';
    const path = `/v1/actions/${actionId}`;
    homes.answer(serverId, `${path}/execution-authorization`, { select: body => {
      const envelope = readEnvelope(body);
      return { body: { v: 1, token: 'network-services-proof', installationRecipient: servedMachineActionRelayInstallationRecipient('installation-a'), binding: {
        serverIdentityId: 'srv_network_actions', accountId: 'network-owner', authentication: { kind: 'account', tokenEpoch: 0 },
        actionId, requestId: envelope.requestId, target: { kind: 'machine', machineId: 'network-machine' },
        machineId: 'network-machine', installationId: 'installation-a', custodianAccountId: 'network-owner', accountEncryptionMode: 'plain',
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
      } } };
    } });
    homes.answer(serverId, path, { select: async (body, request) => {
      const envelope = readEnvelope(body);
      const continuation = envelope.resourceContinuation;
      let result: unknown = services;
      if (continuation?.method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ) {
        reads++;
        result = { ok: true, resource: continuation.params.resource, ...content() };
      }
      return { body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result } } };
    } });
    execution = { ok: true, result: observed };
    const hook = await renderHook(({ enabled, needsManage }: { enabled: boolean; needsManage: boolean }) => useMachineNetwork({
      serverId, machineId: observed.machineId, enabled, reachable: true, needsManage,
    }), { initialProps: { enabled: true, needsManage: true } });
    try {
      await flushHookEffects();
      expect(hook.getCurrent().state).toBe('needsManage');
      expect(reads).toBe(0);
      expect(requests).toHaveLength(0);
      await hook.rerender({ enabled: false, needsManage: false });
      await flushHookEffects();
      expect(reads).toBe(0);
      expect(requests).toHaveLength(0);
      await hook.rerender({ enabled: true, needsManage: false });
      await vi.waitFor(() => expect(hook.getCurrent()).toHaveProperty('services.rows', [row]));
      expect(reads).toBe(1);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      services = { ...services, services: [{ ...row, configuration: { ports: [{ target: 8080, published: '49154',
        bindAddress: '0.0.0.0', protocol: 'tcp' }] } }] };
      await vi.waitFor(() => expect(follow.opened).toBeGreaterThan(0));
      await act(async () => { follow.invalidate(content().digest); });
      await vi.waitFor(() => expect(hook.getCurrent()).toHaveProperty('services.rows', services.services));
      expect(reads).toBe(2);
      expect(requests).toHaveLength(1);
      await hook.rerender({ enabled: false, needsManage: false });
      await flushHookEffects();
      expect(reads).toBe(2);
      expect(requests).toHaveLength(1);
    } finally { await hook.unmount(); }
  });

  it('inspects and prepares the exact addressed Machine even when the active Home changes', async () => {
    await homes.addHome({ name: 'Other', serverUrl: 'https://other-network.test', accountId: 'other', currentAccount: true });
    execution = { ok: true, result: { ...observed, plan } };
    const target = { serverId, machineId: observed.machineId };
    const context = { expectedAccountId: 'network-owner' };
    expect(await inspectMachineNetwork(target, plan.basis.change, context)).toMatchObject({ ok: true, result: { plan } });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ actionId: 'machines.reachability.inspect',
      target: { kind: 'machine', machineId: observed.machineId },
      input: { serverId: 'srv_network_actions', machineId: observed.machineId, change: plan.basis.change } });
  });

  it('configures only the reviewed owned-field basis through the same Action executor', async () => {
    execution = { ok: true, result: { ...observed, status: 'applied' } };
    expect(await configureMachineNetwork(serverId, plan, { expectedAccountId: 'network-owner' }))
      .toMatchObject({ ok: true, result: { status: 'applied', machineId: observed.machineId } });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ actionId: 'machines.reachability.configure',
      target: { kind: 'machine', machineId: observed.machineId }, input: { serverId: 'srv_network_actions', machineId: observed.machineId,
        change: plan.basis.change, reviewedPlanBasis: plan.basis, reviewedPlanDigest: plan.reviewedPlanDigest } });
  });

  it.each([
    ['nothing', { actions: {} }, 0],
    ['Ask', { actions: { 'machines.reachability.configure': { enabled: true, approvalRequiredSurfaces: ['ui'] } } }, 1],
    ['Ask for this computer', { actions: {}, scopedApprovalPreferences: [{ actionId: 'machines.reachability.configure',
      scope: { kind: 'machine', machineId: 'network-machine' }, approvalRequiredSurfaces: ['ui'], approvalWaivedSurfaces: [] }] }, 1],
  ] as const)('takes Apply as the yes, and asks again only for the person\'s own Ask (saved: %s)', async (_name, saved, questions) => {
    const actionsSettingsV1 = normalizeActionsSettingsV1({ v: 1, ...saved });
    homes.answer(serverId, '/v2/account/settings', { body: { content: { t: 'plain', v: { actionsSettingsV1 } }, version: 1 } });
    storage.getState().applySettingsForScope({ serverId, accountId: 'network-owner' }, { ...storage.getState().settings, actionsSettingsV1 }, 1);
    storage.setState({ settings: { ...storage.getState().settings, actionsSettingsV1 } });
    // The daemon hosts the real executor: an unconfirmed press comes back as its own review.
    const actionId = 'machines.reachability.configure' as const;
    const applied = vi.fn(async () => ({ ...observed, status: 'applied' as const }));
    const receiver = createActionExecutor(createActionExecutorBoundaryFixture({ machineReachabilityAction: applied,
      actionAutomations: { select: async () => ({ status: 'ready', subjects: [], before: [], after: [] }), settle: async () => {} } }));
    const daemon = await createReceivingExecutorMachineActionBoundary({ serverId, serverUrl: 'https://network-actions.test',
      serverIdentityId: 'srv_network_actions', accountId: 'network-owner', machineId: 'network-machine', installationId: 'installation-a', actionId,
      receiver });
    for (const path of ['POST /v1/machines/read-batch', `/v1/actions/${actionId}/execution-authorization`, `/v1/actions/${actionId}`]) {
      homes.answer(serverId, path, { select: async (body, request) => {
        // The person's own press without a confirmation travels bare; the Home relays it to the same receiver.
        const bare = path === `/v1/actions/${actionId}` ? ExternalActionRequestEnvelopeV1Schema.safeParse(body).data : undefined;
        if (bare && !new Headers(request.init?.headers).has(EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER)) return { body: {
          v: 1, actionId, requestId: bare.requestId, execution: await receiver.execute(actionId, bare.input, {
            surface: 'ui', authority: resolveInvocationAuthority({ credential: 'account', surface: 'ui', actionId }), actionsSettings: actionsSettingsV1,
            interactivePresentation: 'unavailable', serverId, serverIdentityId: 'srv_network_actions', runtimeAccountId: 'network-owner',
            actionRequestId: bare.requestId, externalActionTarget: bare.target }) } };
        const response = await daemon.handle(new URL(request.url), request.init);
        return { status: response!.status, body: await response!.json() };
      } });
    }
    expect(await configureMachineNetwork(serverId, plan, { expectedAccountId: 'network-owner' })).toMatchObject({ ok: true, result: { status: 'applied' } });
    expect(applied).toHaveBeenCalledTimes(1);
    expect(personAsked).toHaveBeenCalledTimes(questions);
  });

  it('keeps controller refusal details and unknown native outcomes visible without a retry', async () => {
    const refused = { ok: false, errorCode: 'machine_unavailable', error: 'unavailable',
      details: { machineId: 'controller-c', role: 'controller' } };
    execution = refused;
    expect(await inspectMachineNetwork({ serverId, machineId: observed.machineId }, undefined,
      { expectedAccountId: 'network-owner' })).toMatchObject(refused);
    expect(requests).toHaveLength(1);
    execution = { ok: true, result: { ...observed, status: 'outcome_unknown', errorCode: 'native_result_unknown' } };
    expect(await configureMachineNetwork(serverId, plan, { expectedAccountId: 'network-owner' }))
      .toMatchObject({ ok: true, result: { status: 'outcome_unknown', errorCode: 'native_result_unknown' } });
    expect(requests).toHaveLength(2);
  });

  it('returns the canonical pending approval instead of reporting configure as applied or resubmitting it', async () => {
    execution = { ok: true, result: { kind: 'approval_request_created',
      artifactId: 'network-approval', actionId: 'machines.reachability.configure' } };
    expect(await configureMachineNetwork(serverId, plan, { expectedAccountId: 'network-owner' })).toEqual(execution);
    expect(requests).toHaveLength(1);
  });

  it('never demands the Manage-only inspect for a Use grantee and settles on needs-Manage', async () => {
    execution = { ok: true, result: observed };
    const hook = await renderHook(() => useMachineNetwork({
      serverId, machineId: observed.machineId, enabled: true, reachable: true, needsManage: true,
    }));
    try {
      await flushHookEffects();
      await act(async () => { await hook.getCurrent().refresh(); });
      expect(requests).toHaveLength(0);
      expect(hook.getCurrent()).toMatchObject({ state: 'needsManage', failure: null, read: { kind: 'unrequested' } });
    } finally { await hook.unmount(); }
  });

  it('cancels the retained Security Network inspect on hide and reads once on return', async () => {
    const [{ MachineSecurityTab }, { MachineNetworkSection }, { MachinePageStateContext }, { RetainedPanelSurface },
      { useManagedEnrolledMachine }] = await Promise.all([
      import('../MachineSecurityTab'),
      import('./MachineNetworkSection'),
      import('../../page/machinePageContext'),
      import('@/components/ui/panels/RetainedPanelSurface'),
      import('@/components/settings/machines/managed/ManagedMachineSections'),
    ]);
    const actionId = 'machines.reachability.inspect';
    const signals: AbortSignal[] = [];
    homes.answer(serverId, `/v1/actions/${actionId}`, { select: async (body, request) => {
      signals.push(request.signal!);
      return { body: { v: 1, actionId, requestId: readEnvelope(body).requestId, execution: await execution } };
    } });
    const machine = createHydratedPlainMachineFixture({ id: observed.machineId, accountId: 'network-owner' });
    const held = createDeferred<unknown>();
    const fresh = createDeferred<unknown>();
    function Page({ presented }: { presented: boolean }) {
      const managedEnrolled = useManagedEnrolledMachine({ serverId, enrolledMachineId: undefined });
      return createElement(MachinePageStateContext.Provider, { value: {
        target: { machine, machineId: machine.id, serverId, requestedServerId: serverId, activeServerId: serverId,
          machineName: 'Network Machine', machineSentenceName: 'Network Machine',
          isServerSwitching: false, isHydratingMachine: false, switchReady: true },
        managedEnrolled,
        refreshKey: 0,
        reload: async () => {},
      } }, createElement(RetainedPanelSurface, { isActive: presented, suspendWhenHidden: true, children:
        createElement(MachineSecurityTab, { serverId, machineId: machine.id, machineName: 'Network Machine', online: true,
          params: { id: 'security', page: 'network' }, setParams: () => {} }) }));
    }
    const page = (presented: boolean) => createElement(Page, { presented });
    execution = { ok: true, result: observed };
    const screen = await renderScreen(page(true));
    const network = (): MachineNetworkModel => screen.root.findByType(MachineNetworkSection).props.network;
    try {
      await vi.waitFor(() => expect(network().facts.observation?.revision).toBe(7));
      execution = held.promise;
      const refresh = network().refresh();
      await vi.waitFor(() => expect(signals).toHaveLength(2));

      await screen.update(page(false));
      expect(signals[1]?.aborted).toBe(true);
      held.resolve({ ok: true, result: { ...observed, observation: { ...observed.observation, revision: 8 } } });
      await act(async () => { await refresh; await network().refresh(); });
      expect(signals).toHaveLength(2);
      expect(network().facts.observation?.revision).toBe(7);

      execution = fresh.promise;
      await screen.update(page(true));
      await vi.waitFor(() => expect(signals).toHaveLength(3));
      expect(signals[2]?.aborted).toBe(false);
      expect(network().facts.observation?.revision).toBe(7);
      await act(async () => {
        fresh.resolve({ ok: true, result: { ...observed, observation: { ...observed.observation, revision: 9 } } });
        await network().refresh();
      });
      expect(network().facts.observation?.revision).toBe(9);
      expect(signals).toHaveLength(3);

      execution = { ok: true, result: { kind: 'approval_request_created', artifactId: 'inspect-approval', actionId } };
      void network().refresh();
      await vi.waitFor(() => expect(network().approval?.artifactId).toBe('inspect-approval'));
      const approval = network().approval;
      await screen.update(page(false));
      expect(approval?.signal?.aborted).toBe(true);
      expect(signals).toHaveLength(4);
    } finally {
      held.resolve({ ok: true, result: observed });
      fresh.resolve({ ok: true, result: observed });
      await screen.unmount();
    }
  });

  it('reads only on visible demand and reconnect, keeps pushed facts, and joins explicit in-flight refreshes', async () => {
    const base = createMachineFixture({ id: observed.machineId, daemonState: { status: 'running', reachability: observed.observation } });
    const machine = { ...base, metadata: { ...base.metadata!, reachabilityPosture: plan.basis.change.kind === 'posture'
      ? plan.basis.change.posture : undefined, accessProviderSelections: [] } };
    storage.getState().applyMachines([machine], true, { sourceServerId: serverId });
    const held = createDeferred<unknown>();
    const reconnected = createDeferred<unknown>();
    execution = held.promise;
    const hook = await renderHook((props: { enabled: boolean; reachable: boolean }) => useMachineNetwork({
      serverId, machineId: observed.machineId, needsManage: false, ...props,
    }), { initialProps: { enabled: false, reachable: true } });
    try {
      expect(requests).toHaveLength(0);
      await hook.rerender({ enabled: true, reachable: true });
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      expect(hook.getCurrent()).toMatchObject({ state: 'ready', refreshing: true, read: { kind: 'pending' } });
      expect(hook.getCurrent().facts.observation?.management.publicSsh).toBe('unknown');
      const first = hook.getCurrent().refresh();
      const second = hook.getCurrent().refresh();
      expect(second).toBe(first);
      await act(async () => {
        storage.getState().applyMachines([{ ...machine, metadataVersion: machine.metadataVersion + 1,
          metadata: { ...machine.metadata, host: 'renamed-without-network-change' } }], false, { sourceServerId: serverId });
      });
      expect(requests).toHaveLength(1);
      held.resolve({ ok: true, result: observed });
      await act(async () => { await first; });
      expect(hook.getCurrent()).toMatchObject({ state: 'ready', refreshing: false, read: { kind: 'settled' } });
      await hook.rerender({ enabled: true, reachable: false });
      expect(hook.getCurrent()).toMatchObject({ stale: true, refreshing: false });
      expect(hook.getCurrent().facts.observation?.management.publicSsh).toBe('unknown');
      execution = reconnected.promise;
      await hook.rerender({ enabled: true, reachable: true });
      await vi.waitFor(() => expect(requests).toHaveLength(2));
      await act(async () => {
        const refresh = hook.getCurrent().refresh();
        reconnected.resolve({ ok: true, result: observed });
        await refresh;
      });
      expect(hook.getCurrent().read.kind).toBe('settled');
      await hook.rerender({ enabled: false, reachable: true });
      expect(requests).toHaveLength(2);
    } finally {
      held.resolve({ ok: true, result: observed });
      reconnected.resolve({ ok: true, result: observed });
      await hook.unmount();
    }
  });
});
