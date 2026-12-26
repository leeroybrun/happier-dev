import { once } from 'node:events';
import { createExecutionRunAccountSettingsSnapshotResolver } from '@/api/machine/resolveExecutionRunAccountSettingsSnapshot';
import { getActiveAccountSettingsSnapshot, resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { projectProviderAccountUsageSnapshotToAuthGroupRuntimeState } from '@/daemon/connectedServices/accountGroups/quotas/projection';
import { reconcileMemberRuntimeStateWithFreshQuotaEvidence } from '@/daemon/connectedServices/accountGroups/state/memberRuntimeState';
import { readProviderLimitFailure } from '@/providers/broker/providerLimitFailure';
import { createPluginHttpFixture } from '@happier-dev/plugin-sdk/testing';
import { connectedApiKey } from '../../../../../packages/plugins/openrouter/src/auth/connectedAccountRuntime';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { ConnectedServiceBindingsV2Schema, convertBackendTargetRefV2ToV1, ProviderContributionV1Schema, type QualifiedConnectedAccountRef } from '@happier-dev/protocol';
import { QualifiedConnectedAccountGroupV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { QualifiedConnectedAccountListResponseV4Schema } from '@happier-dev/protocol';
import { PROVIDER_CONNECTIONS_ROWS_ROUTE_V1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { resolveProviderConnectedAccountDeclarationsV1 } from '@happier-dev/protocol/providers/contributions';

import { selectHostRequesterExecutionIdentity } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2 } from '@/daemon/connectedServices/accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { createConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { applyConnectedAccountRequestAuthRecovery } from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthRecovery';
import { createPurposeTargetResolver } from '@/daemon/connectedServices/purposeBindings/resolveTarget';
import { CONNECTED_ACCOUNT_EXHAUSTED_HEADER, createConnectedAccountRequestAuthService } from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthService';
import { createDaemonQualifiedRequestAuthCallbacks } from '@/daemon/connectedServices/requestAuth/createDaemonQualifiedRequestAuthCallbacks';
import { createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator } from '@/daemon/connectedServices/runtimeAuth/createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator';
import { withConfiguredDaemonTestHome } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { createConnectedServicesBrokerSourceMemberSelect, createConnectedServicesBrokerSourceOpen } from '@/providers/broker/connectedServicesSource';
import { createPrivateProviderBrokerStreamLifetime } from '@/providers/broker/daemonProviderBrokerRuntime';
import { createProviderConnectionHttpTransport } from '@/providers/broker/providerConnectionHttpTransport';
import { createTeamCredentialBrokerSourceOwner } from '@/providers/broker/teamCredentialBrokerSourceOwner';
import { plainShare } from '@/providers/broker/teamCredentialShareAdmission.testkit';
import { createManagedProviderExplicitStartCustody } from '@/providers/connections/publicManagedRuntimeStart';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { ProviderModelBindingSourceV1Schema } from '@happier-dev/protocol/providers/binding-compatibility';
import { ExecutionRunHostBridge } from '@/agent/runtime/bridges/executionRun/ExecutionRunHostBridge';
import { createExecutionRunManagedProviderEndpointPreparer } from '@/agent/runtime/bridges/executionRun/runtime/managedProvider';
import { createDaemonAccountConnectionManagedConsumerOpen } from '@/daemon/providers/accountConnectionManagedConsumerComposition';
import { createRuntimeProviderModelManagementServices } from '@/providers/modelManagement/runtimeServices';
import { TeamCredentialProviderModelCatalogEntryV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { resolveCliEngineRegistry } from '@/agent/runtime/registry/engineRegistry';
import { PROVIDER_BROKER_ENDPOINT_PATH_HEADER, PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH } from '@/providers/broker/providerBrokerPrivateProtocol';
import { SessionTeamCredentialBindingRejectedError } from '@/api/session/sessionCreationInitialAccess';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol';
import { openSessionTeamCredentialProviderBinding } from '@/providers/broker/sessionTeamCredentialProviderBinding';
import { resolveProviderSourceFacts } from '@/providers/registry/sourceFacts';
import { createManagedRunLaunchFixture } from './managedRunLaunch.testkit';
import { prepareProviderLaunch } from './prepareLaunch';

const service = { pluginId: 'acme.shared-registry', localId: 'accounts' };
const provider = { pluginId: 'acme.shared-registry', localId: 'gateway' };
const purpose = { consumer: provider, purpose: 'upstream' };
const revisions: Readonly<Record<string, string>> = {
  first: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
  second: 'csr_bbbbbbbbbbbbbbbbbbbbbb',
  third: 'csr_cccccccccccccccccccccc',
};
const homeToken = `fixture.${Buffer.from(JSON.stringify({ sub: 'owner' })).toString('base64url')}.fixture`;
const spentCredit = JSON.stringify({ error: { code: 402, message: 'Insufficient credits',
  metadata: { limit_source: 'openrouter_credits', remedy_hint: 'Add credits' } } });

function dailyRefusal(resetAtMs: number) {
  return JSON.stringify({ error: { code: 403, message: 'Key limit exceeded (daily limit).',
    metadata: { limit_source: 'openrouter_key_limit', scope: 'key_limit', reason: 'daily',
      resets_at: new Date(resetAtMs).toISOString() } } });
}

/** The Home's saved pool. Only its persistence is substituted. */
function createSavedPool(accountIds: readonly string[], firstMemberState: object = {}) {
  let active = 'first';
  let borrowed = false;
  let generation = 1;
  let stateRevision = 1;
  const memberStates = new Map<string, unknown>([['first', firstMemberState]]);
  const turnedOff = new Set<string>();
  const readGroup = async () => QualifiedConnectedAccountGroupV4Schema.parse({
    v: 1, ref: { service, groupId: 'source-pool' }, incarnation: 'pool-incarnation', displayName: 'Pool',
    policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, autoSwitch: true },
    activeConnectedAccountId: borrowed ? null : active, ...(borrowed ? { activeTeamCredentialMemberKey: 'team-member' } : {}), generation, runtimeStateRevision: stateRevision, state: {}, createdAt: 1, updatedAt: 1,
    members: [...accountIds.map(connectedAccountId => ({ connectedAccountId })),
      { memberKey: 'team-member', teamCredential: { teamId: 'team', resourceId: 'team-account' } },
    ].map((member, priority) => ({ v: 1, ...member, priority, enabled: !('connectedAccountId' in member && turnedOff.has(member.connectedAccountId)), state: 'connectedAccountId' in member ? memberStates.get(member.connectedAccountId) ?? {} : {}, createdAt: 1, updatedAt: 1 })),
  });
  return {
    readGroup,
    /** The owner presses "Make active" on the Account borrowed from a Team. */
    makeBorrowedActive: () => { borrowed = true; generation += 1; },
    makeOwnActive: () => { borrowed = false; generation += 1; },
    turnOff: (accountId: string) => { turnedOff.add(accountId); generation += 1; },
    listAccounts: async () => QualifiedConnectedAccountListResponseV4Schema.parse({ service,
      accounts: accountIds.map(accountId => ({ ref: { service, accountId }, status: 'connected', authenticationModeId: 'manual',
        revisionSemantics: 'revisioned', credentialRevision: revisions[accountId], configurationReady: true,
        configurationRevision: null, scopes: [] })) }),
    updateRuntimeState: async ({ patch }: Readonly<{ patch: Readonly<{ runtimeState: Readonly<{
      memberStates?: readonly Readonly<{ connectedAccountId: string; state: unknown }>[] }> }> }>) => {
      for (const member of patch.runtimeState.memberStates ?? []) memberStates.set(member.connectedAccountId, member.state);
      stateRevision += 1;
      return await readGroup();
    },
    setActiveAccount: async ({ mutation }: Readonly<{ mutation: Readonly<{ connectedAccountId: string; expectedGeneration: number }> }>) => {
      expect(mutation.expectedGeneration).toBe(generation);
      active = mutation.connectedAccountId;
      generation += 1;
      return await readGroup();
    },
  };
}

const unused = async (): Promise<never> => { throw new Error('Unrelated Account operation'); };

/** The pool owner's Machine: real purpose, request-auth and switch owners around one vendor. */
async function openPoolHost(homeDir: string, alternateModel = false, promoteBeforeRecording = false, anthropic = false, managedDailyResetAtMs?: number) {
  const vendorKeys: (string | undefined)[] = [];
  const spent = new Set([alternateModel ? 'Bearer key-second' : 'Bearer key-first']);
  const vendor = (authorization: string | undefined) => {
    vendorKeys.push(authorization);
    return spent.has(authorization!)
      ? { status: 402, body: spentCredit } : { status: 200, body: 'answered' };
  };
  const pool = createSavedPool(alternateModel ? ['first', 'second', 'third'] : ['first', 'second'],
    alternateModel ? { modelUnavailableUntilMsByModelId: { example: Date.now() + 60_000 } } : {});
  const owner = createConnectedAccountPurposeBindingOwner({
    store: { read: async () => ({ v: 1, bindings: [] }), update: unused, subscribe: () => ({ dispose() {} }) },
    selectTarget: unused, projectTargetAccounts: unused, assertTargetAccountMaterializable: unused,
    resolveTarget: createPurposeTargetResolver({ available: true, readGroup: pool.readGroup,
      resolveService: async () => ({ service, authentication: { defaultModeId: 'manual', modes: [{ id: 'manual', kind: 'manual',
        outcomeReconciliation: 'none', fields: [{ id: 'key', title: 'Key', schema: { type: 'string' }, secret: true }] }] } }),
      listAccounts: async () => (await pool.listAccounts()).accounts }),
    resolveCredentialRevision: async (account: QualifiedConnectedAccountRef) => revisions[account.accountId]!,
    materializeAccount: async request => {
      request.credentialRevisionBasis?.captureCredentialRevision(revisions[request.account.accountId]!);
      return { kind: 'httpHeaders' as const, headers: { authorization: `Bearer key-${request.account.accountId}` } };
    },
  });
  const switching = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({ token: homeToken, nowMs: Date.now,
    api: pool, applyGeneration: async () => ({ ok: true }) });
  const quotaGroups: Array<string | undefined> = [];
  const requestAuth = createConnectedAccountRequestAuthService({
    // The Session belongs to the Machine's own Account.
    ...createDaemonQualifiedRequestAuthCallbacks({ withSessionAccountContext: async (_sessionId, operation) => await operation(null),
      assertSessionAccountCurrent: async () => {} }),
    refreshAfterAuthFailure: unused,
    reportQuotaFailure: async ({ resolved, failure, signal }) => {
      quotaGroups.push(resolved.group?.groupId);
      const recovery = await applyConnectedAccountRequestAuthRecovery({ resolved, failure, signal, refreshCredential: unused,
        recordTemporaryRetry: async () => ({ status: 'recorded' }),
        switchAfterClassifiedFailure: async input => {
          if (promoteBeforeRecording) {
            // The refusal was validated against B's request while A was still active.
            await pool.setActiveAccount({ mutation: { connectedAccountId: 'second', expectedGeneration: resolved.group!.generation } });
          }
          return await switching.switchAfterClassifiedFailure(input);
        } });
      if (recovery.effect === 'stale_context') return { status: 'stale_context' };
      return { status: 'current_unchanged',
        ...('accountExhausted' in recovery && recovery.accountExhausted ? { accountExhausted: true } : {}),
      };
    },
  });

  // The managed gateway process asks for each request's credential and reports
  // the vendor's refusal, as its own transport tests cover.
  let finishLongAnswer = () => {};
  const managedGateway = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += String(chunk);
    const subject = fixture.gateway!.requestAuthRegistry.authenticate(request.headers['x-fixture-capability']);
    if (!subject) { response.writeHead(403).end(); return; }
    const material = await requestAuth.lookupRequestAuth({ subject, purpose }).catch(() => null);
    if (!material) { response.writeHead(503).end(); return; }
    if (body.includes('long answer')) {
      vendorKeys.push(material.headers.authorization);
      response.writeHead(200).write('begun ');
      finishLongAnswer = () => { response.end('finished'); };
      return;
    }
    const answer = vendor(material.headers.authorization);
    const accountId = material.credentialContext.account.accountId;
    const refusalBody = answer.status === 402 && managedDailyResetAtMs !== undefined
      ? dailyRefusal(managedDailyResetAtMs + (accountId === 'first' ? 0 : 3_600_000)) : null;
    const normalizedFailure = await readProviderLimitFailure({
      status: refusalBody ? 403 : answer.status, headers: {}, readBody: async () => refusalBody ?? answer.body,
    });
    if (normalizedFailure) {
      const outcome = await requestAuth.reportQuotaFailure({
        subject, request: { credentialContext: material.credentialContext, normalizedFailure },
      }).catch(() => undefined);
      if (outcome?.accountExhausted) response.setHeader(CONNECTED_ACCOUNT_EXHAUSTED_HEADER, accountId);
    }
    response.writeHead(answer.status).end(refusalBody ?? answer.body);
  });
  managedGateway.listen(0, '127.0.0.1');
  await once(managedGateway, 'listening');
  const address = managedGateway.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP gateway');
  const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
    physicalGateway: true, sourceEnvelopeTransport: 'cpx-v1',
    ...(managedDailyResetAtMs !== undefined ? { requireBoundUpstream: true } : {}),
    ...(anthropic ? { agentProviderProtocol: 'anthropic', acceptedCredentialFormats: ['raw'] } : {}),
    upstreamUrl: `http://127.0.0.1:${address.port}/responses`,
    ...(alternateModel ? { observedAccountCatalog: true as const }
      : { connectedAccountModels: [{ id: 'example', name: 'Example' }] }), resumableConversation: true,
    agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }),
      requesterIdentity: selectHostRequesterExecutionIdentity({ hostHomeServerIdentityId: 'home', hostAccountAgent: {
        accountId: 'owner', custodianAccountId: 'owner', machineId: 'machine', installationId: 'installation' } }) } });
  return { vendorKeys, vendor, spent, pool, owner, requestAuth, fixture, quotaGroups, finishLongAnswer: () => finishLongAnswer(),
    accountAuthority: { readCredentials: async () => ({ token: homeToken, encryption: null }), connectedAccountsOwner: owner,
      operationAuthority: fixture.gateway!.operationAuthority.forPurposeBindingOwner(owner) },
    async close() {
      await fixture.cleanup();
      managedGateway.closeAllConnections();
      await new Promise<void>(resolve => managedGateway.close(() => resolve()));
    } };
}

it.each([
  { gateway: 'managed', kind: 'session', alternate: false },
  { gateway: 'managed', kind: 'execution_run', alternate: false },
  { gateway: 'direct', kind: 'session', alternate: false },
  { gateway: 'direct', kind: 'session', alternate: false, dailyLimit: 'replay' },
  { gateway: 'direct', kind: 'session', alternate: false, dailyLimit: 'exhausted' },
  { gateway: 'managed', kind: 'session', alternate: false, dailyLimit: 'exhausted' },
  { gateway: 'managed', kind: 'session', alternate: false, dailyLimit: 'restored' },
  { gateway: 'direct', kind: 'execution_run', alternate: false },
  { gateway: 'managed', kind: 'session', alternate: true },
  { gateway: 'direct', kind: 'session', alternate: true },
  { gateway: 'direct', kind: 'session', alternate: true, promoteBeforeRecording: true },
] as const)('moves to another pool account when the model source runs out of credit ($gateway, $kind, alternate=$alternate, late=$promoteBeforeRecording, daily limit=$dailyLimit)', async scenario => {
  await withConfiguredDaemonTestHome({ prefix: 'pool-model-source-' }, async ({ homeDir }) => {
    const { gateway: route, kind, alternate } = scenario;
    const promoteBeforeRecording = 'promoteBeforeRecording' in scenario;
    const dailyLimit = 'dailyLimit' in scenario ? scenario.dailyLimit : null;
    const resetAtMs = Date.now() + 60 * 60 * 1000;
    const answerMessage = { type: 'message', role: 'assistant', content: [{ type: 'text', text: 'answered' }] };
    const { vendorKeys, vendor, spent, pool, owner, requestAuth, fixture, accountAuthority, quotaGroups, close } = await openPoolHost(
      homeDir, alternate, promoteBeforeRecording, route === 'direct' && dailyLimit !== null,
      route === 'managed' && dailyLimit !== null ? resetAtMs : undefined);
    if (dailyLimit === 'exhausted' || dailyLimit === 'restored') spent.add('Bearer key-second');
    let lease = fixture.lease;
    if (route === 'direct') {
      const contributes = lease.registry.contributes;
      lease = { ...lease, registry: { ...lease.registry, contributes: { ...contributes,
        providersByContributionKey: new Map([...contributes.providersByContributionKey!].map(([key, value]) => {
          const { managedRuntime: _managedRuntime, ...declared } = value.definition;
          const definition = ProviderContributionV1Schema.parse({ ...declared,
            ...(dailyLimit === null ? {} : {
              endpointTemplates: declared.endpointTemplates.map(endpoint => ({ ...endpoint, protocol: 'anthropic', baseUrl: 'https://example.test/api' })),
              ...(declared.credential ? { credential: { ...declared.credential, transports: declared.credential.transports.map(
                transport => ({ ...transport, protocols: ['anthropic'] })) } } : {}),
              compatibilityOverrides: declared.compatibilityOverrides?.map(override => ({ ...override, protocol: 'anthropic' })),
            }),
            requestAuthUses: declared.requestAuthUses?.map(use => ({ ...use,
              materialization: { ...use.materialization, origin: 'https://example.test' } })) });
          return [key, { ...value, definition,
            connectedAccountDeclarations: resolveProviderConnectedAccountDeclarationsV1({ identity: value.identity, definition }) }];
        })) } } };
    }
    try {
      const catalog = alternate ? createRuntimeProviderModelManagementServices({
        machineId: fixture.machineId, acquireRuntimeLease: async () => lease, featureGate: { isEnabled: () => true },
        getAccountSettingsSnapshot: () => fixture.snapshot,
        resolveManagedPurposeBindingIntentSelection: owner.resolveBindingIntentSelection,
        modelSettingsMutation: unused,
        invokeConnectedAccountNativeModels: async ({ params }) => {
          const bindings = ConnectedServiceBindingsV2Schema.parse((params as { connectedServices: unknown }).connectedServices);
          const selection = bindings.bindingsByServiceId['acme.shared-registry/accounts'];
          if (selection?.source !== 'connected' || !('profileId' in selection)) throw new Error('Expected an account probe');
          const id = selection.profileId === 'first' ? 'different-model' : 'example';
          return { ok: true, result: { agentId: fixture.agentId, source: 'dynamic', supportsFreeform: false,
            availableModels: [{ id, name: id }] } };
        },
      }) : undefined;
      const launch = () => prepareProviderLaunch({
        selection: { v: 2, updatedAt: 1, ref: { source: 'connected_account', purpose, endpointTemplateId: 'api',
          agentTargetKey: fixture.agentTargetKey, modelId: 'example' } },
        backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
        machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
        connectedServices: { v: 2, bindingsByServiceId: {
          'acme.shared-registry/accounts': { source: 'connected', selection: 'group', groupId: 'source-pool' } } },
        featureEnabled: true, resolvePrerequisites: async () => ({ ok: true }), createAuthorizationAttempt: unused,
        managedPurposeContext: { lease, happyHomeDir: homeDir, purposeBindings: owner, connectedAccountRequestAuth: requestAuth,
          resolveManagedPurposeBindingIntentSelection: owner.resolveBindingIntentSelection,
          ...(catalog ? { readModelProjection: (request, signal) => catalog.projectModels(request, signal) } : {}),
          accountAuthority,
          resolveProviderAddresses: async () => ['1.1.1.1'],
          providerConnectionHttpTransport: createProviderConnectionHttpTransport({ openHttp: async request => {
            const credential = request.headers?.authorization;
            if (dailyLimit !== null) expect(new URL(request.url).pathname).toBe('/api/v1/messages');
            const answer = vendor(credential);
            const isDailyRefusal = dailyLimit !== null && answer.status === 402;
            const body = dailyLimit === null ? answer.body
              : isDailyRefusal ? dailyRefusal(resetAtMs + (credential === 'Bearer key-second' ? 3_600_000 : 0)) : JSON.stringify(answerMessage);
            const chunks = [new TextEncoder().encode(body)];
            return { status: isDailyRefusal ? 403 : answer.status, headers: { 'content-type': 'application/json' }, contentLength: null,
              read: async () => chunks.shift() ?? null, cancel() {} };
          } }) },
      });
      const launched = await launch();
      if (!launched.ok || launched.kind !== 'managedPurpose') throw new Error(`Launch refused: ${JSON.stringify(launched)}`);
      const running = await launched.materialize(kind === 'session'
        ? { kind, sessionId: 'pool-session' } : { kind, executionRunId: 'pool-run' });
      if (!running.ok) throw new Error(JSON.stringify(running.error));
      const send = (session = running) => {
        const environment = (name: string) => session.environmentOverlay.find(entry => entry.name === name)!.value!;
        return route === 'managed' || dailyLimit === null
          ? fetch(environment('RUN_PROVIDER_URL') + '/responses', { method: 'POST',
            headers: { authorization: 'Bearer ' + environment('RUN_PROVIDER_TOKEN'), 'content-type': 'application/json' },
            body: JSON.stringify({ model: 'example', input: 'hello' }) })
          : fetch(new URL('/v1/messages', environment('RUN_PROVIDER_URL')), { method: 'POST',
            headers: { 'x-api-key': environment('RUN_PROVIDER_TOKEN'), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
            body: JSON.stringify({ model: 'example', max_tokens: 32, messages: [{ role: 'user', content: 'hello' }] }) });
      };
      try {
        const refused = await send();
        if (dailyLimit === 'replay') {
          expect({ status: refused.status, body: await refused.json(), vendorKeys })
            .toEqual({ status: 200, body: answerMessage, vendorKeys: ['Bearer key-first', 'Bearer key-second'] });
          return;
        }
        if (dailyLimit === 'exhausted' || dailyLimit === 'restored') {
          expect(refused.headers.get('x-should-retry')).toBe('false');
          expect({ status: refused.status, body: await refused.json(), vendorKeys }).toMatchObject({
            status: 429, body: { error: { code: 'usage_limit', reset_at_ms: resetAtMs, ...(route === 'direct' ? { message: expect.stringContaining(`| ${resetAtMs}.`) } : {}) } },
            vendorKeys: ['Bearer key-first', 'Bearer key-second'],
          });
          expect(await launch()).toMatchObject({ ok: false, error: { code: 'provider_endpoint_rate_limited' } });
          if (route === 'managed') {
            const pid = Number(await readFile(join(homeDir, 'fixture', 'gateway-started'), 'utf8'));
            expect(pid).toBeGreaterThan(0);
            process.kill(pid, 'SIGTERM');
            await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
          }
          if (dailyLimit === 'restored') {
            const group = await pool.readGroup();
            const first = group.members.find(member => 'connectedAccountId' in member && member.connectedAccountId === 'first')!;
            const profile = (await pool.listAccounts()).accounts.find(account => account.ref.accountId === 'first')!;
            const nowMs = first.state.lastObservedAtMs! + group.policy.cooldownMs + 1;
            const account = profile.ref;
            const http = createPluginHttpFixture({ async request(input) {
              expect(input).toMatchObject({ url: 'https://openrouter.ai/api/v1/key', method: 'GET', headers: { authorization: 'Bearer key-first' } });
              return { status: 200, headers: {},
                body: new TextEncoder().encode(JSON.stringify({ data: { usage: 1, limit: 10, limit_remaining: 9 } })) };
            } });
            const quota = await connectedApiKey.runtime.quota({
              plugin: { id: service.pluginId, version: '1.0.0' },
              contribution: { id: service.localId, qualifiedId: `${service.pluginId}/${service.localId}` },
              surface: 'background', invokedAtMs: nowMs, signal: new AbortController().signal, service, account, services: { http },
              configuration: { target: { kind: 'account', account, modeId: 'token' }, revision: '1', values: {},
                async getSecret() { return null; } },
              credentials: { async get(key) { return key === 'token' ? 'key-first' : null; } },
            });
            const snapshot = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({ profile, staleAfterMs: 300_000, quota });
            const state = reconcileMemberRuntimeStateWithFreshQuotaEvidence({
              state: first.state, quotaSnapshot: projectProviderAccountUsageSnapshotToAuthGroupRuntimeState(snapshot)?.quotaSnapshot ?? null,
              policy: group.policy, nowMs,
            });
            await pool.updateRuntimeState({ patch: { runtimeState: { memberStates: [{ connectedAccountId: 'first', state }] } } });
            spent.delete('Bearer key-first');
            const reopened = await send();
            expect({ status: reopened.status, body: await reopened.text(), vendorKeys }).toEqual({
              status: 200, body: 'answered', vendorKeys: ['Bearer key-first', 'Bearer key-second', 'Bearer key-first'],
            });
            const freshLaunch = await launch();
            if (!freshLaunch.ok || freshLaunch.kind !== 'managedPurpose') throw new Error(`Launch refused: ${JSON.stringify(freshLaunch)}`);
            const freshSession = await freshLaunch.materialize({ kind: 'session', sessionId: 'pool-new-session' });
            if (!freshSession.ok) throw new Error(JSON.stringify(freshSession.error));
            try {
              const freshReply = await send(freshSession);
              expect({ status: freshReply.status, body: await freshReply.text(), vendorKeys }).toEqual({
                status: 200, body: 'answered', vendorKeys: ['Bearer key-first', 'Bearer key-second', 'Bearer key-first', 'Bearer key-first'],
              });
            } finally { await freshSession.cleanup(); }
            return;
          }
          const next = await send();
          expect(next.headers.get('retry-after')).toBe(new Date(resetAtMs).toUTCString());
          expect({ status: next.status, retry: next.headers.get('x-should-retry'), body: await next.json(), vendorKeys }).toMatchObject({
            retry: 'false',
            status: 429, body: { error: { code: 'usage_limit', reset_at_ms: resetAtMs } },
            vendorKeys: ['Bearer key-first', 'Bearer key-second'],
          });
          return;
        }
        expect(quotaGroups).toEqual(['source-pool']);
        if (promoteBeforeRecording) {
          expect(refused.status).toBe(402);
          expect(await refused.text()).toBe(spentCredit);
          expect(vendorKeys).toEqual(['Bearer key-second']);
          expect(await pool.readGroup()).toMatchObject({ activeConnectedAccountId: 'second', generation: 2 });
          return;
        }
        expect(refused.headers.has(CONNECTED_ACCOUNT_EXHAUSTED_HEADER)).toBe(false);
        const next = refused;
        expect(vendorKeys).toEqual(alternate ? ['Bearer key-second', 'Bearer key-third'] : ['Bearer key-first', 'Bearer key-second']);
        expect(next.status).toBe(200);
        expect(await next.text()).toBe('answered');
        if (alternate) {
          const group = await pool.readGroup();
          expect(group).toMatchObject({ activeConnectedAccountId: 'first', generation: 1 });
          expect(group.members).toContainEqual(expect.objectContaining({ connectedAccountId: 'second',
            state: expect.objectContaining({ lastFailureProviderLimitId: 'openrouter_credits' }) }));
          return;
        }
        expect(await running.revalidateBeforeCommit()).toEqual({ ok: true });

        // A launch can't use the borrowed Account here, so this one keeps the Account it had.
        pool.makeBorrowedActive();
        const kept = await send();
        expect(await kept.text()).toBe('answered');
        expect(vendorKeys.at(-1)).toBe('Bearer key-second');
        expect(await launch()).toMatchObject({ ok: false });
        // The owner's choice stands when the kept Account's credit is spent too.
        spent.add('Bearer key-second');
        const keptSpent = await send();
        expect(await keptSpent.text()).toBe(spentCredit);
        expect(await pool.readGroup()).toMatchObject({ activeConnectedAccountId: null, activeTeamCredentialMemberKey: 'team-member' });
        // An Account the owner turned off is not kept.
        pool.turnOff('second');
        const requests = vendorKeys.length;
        expect((await send()).ok).toBe(false);
        expect(vendorKeys).toHaveLength(requests);
      } finally { await running.cleanup(); }
    } finally {
      await close();
    }
  });
});

it.each([
  { kind: 'session', sessionId: 'team-session' },
  { kind: 'execution_run', executionRunId: 'team-run' },
] as const)('moves a pool shared with a Team to its second Account once the first one\'s credit is spent ($kind)', async operation => {
  await withConfiguredDaemonTestHome({ prefix: 'team-pool-source-' }, async ({ homeDir }) => {
    const { vendorKeys, owner, fixture, accountAuthority, finishLongAnswer, close } = await openPoolHost(homeDir);
    const application = { agentTargetKey: fixture.agentTargetKey, implementationIdentity: provider,
      endpointTemplateId: 'api', protocol: 'openai-responses' } as const;
    const source = { v: 1, kind: 'connected_pool', poolIncarnation: 'pool-incarnation',
      target: { kind: 'group', service, groupId: 'source-pool' } } as const;
    const signal = new AbortController().signal;
    const custody = createManagedProviderExplicitStartCustody({ machineId: fixture.machineId, happyHomeDir: homeDir,
      runtimeRegistryLease: fixture.lease, accountAuthority });
    const selection = { withRegistry: async <T>(read: (registry: typeof fixture.contributes) => T | Promise<T>) => await read(fixture.contributes),
      resolveBindingIntentSelection: owner.resolveBindingIntentSelection };
    const sourceOwner = createTeamCredentialBrokerSourceOwner({ machineId: fixture.machineId, custody,
      selectConnectedServicesSourceMember: createConnectedServicesBrokerSourceMemberSelect(selection),
      openConnectedServicesSource: createConnectedServicesBrokerSourceOpen({ ...selection, custody }),
      openProviderConnectionSource: unused });
    // An Agent opens more than one connection for the same Session or Run.
    const streams = [0, 1, 2].map(() => createPrivateProviderBrokerStreamLifetime({ sourceOwner, application, operation }));
    // The Home admits each request against the member the sharer's Machine selected for it.
    const open = async (stream: (typeof streams)[number], input: string) => {
      const admittedSource = await sourceOwner.selectSourceMember({ source, application, signal });
      if (!admittedSource || !('sourceMember' in admittedSource)) throw new Error('Expected an owned pool member');
      const opened = await stream.acquireSource({ share: plainShare(source), resourceId: 'shared-pool', brokerMachineId: fixture.machineId,
        operation, expectedResourceRevision: 1, application, modelId: 'example', sourceRevision: 'revision-1', admittedSource });
      if (!opened || !('access' in opened)) throw new Error(`Pool source refused: ${JSON.stringify(opened)}`);
      return await opened.access.request({ method: 'POST', pathAndQuery: '/v1/responses',
        headers: { 'content-type': 'application/json' }, body: new TextEncoder().encode(JSON.stringify({ model: 'example', input })) });
    };
    const send = async (stream: (typeof streams)[number]) => {
      const answer = await open(stream, 'hello');
      return { status: answer.status, body: await new Response(answer.body).text() };
    };
    const gateways = async () => (await readFile(join(homeDir, 'fixture', 'gateway-starts'), 'utf8')).trim().split('\n').map(Number);
    const runs = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    try {
      // This answer is still streaming when another connection's refusal moves the pool.
      const long = await open(streams[2]!, 'long answer');
      const reader = long.body!.getReader();
      const read = async () => { const { done, value } = await reader.read(); return done ? null : new TextDecoder().decode(value); };
      expect(await read()).toBe('begun ');
      expect(await send(streams[0]!)).toEqual({ status: 402, body: spentCredit });
      expect(await send(streams[1]!)).toEqual({ status: 200, body: 'answered' });
      finishLongAnswer();
      expect(await read()).toBe('finished');
      expect(await read()).toBeNull();
      expect(vendorKeys).toEqual(['Bearer key-first', 'Bearer key-first', 'Bearer key-second']);

      // The first Account's gateway goes once nothing uses it any more.
      const [first, second] = await gateways();
      await streams[0]!.close();
      expect(runs(first!)).toBe(true);
      await streams[2]!.close();
      await vi.waitFor(() => expect(runs(first!)).toBe(false), { timeout: 5_000 });
      expect(runs(second!)).toBe(true);

      // The borrowing side ending its Session or Run ends an answer at once, on either Account.
      const lateStream = createPrivateProviderBrokerStreamLifetime({ sourceOwner, application, operation });
      const late = (await open(lateStream, 'long answer')).body!.getReader();
      await late.read();
      await sourceOwner.retireOperation({ operation, application });
      await expect(late.read()).rejects.toBeDefined();
      await vi.waitFor(() => expect(runs(second!)).toBe(false), { timeout: 5_000 });
    } finally {
      for (const stream of streams) await stream.retire();
      await close();
    }
  });
});

it.each(['pool', 'pool in a Session', 'gateway'] as const)('pays for a Run on the owner\'s %s with the shared account active in its pool, at the start and at every reopen', async road => {
  let pool: ReturnType<typeof createSavedPool> | undefined;
  let shared = true;
  let savedGateway: unknown = null;
  const homeReads: string[] = [];
  const home = createServer(async (request, response) => {
    const path = request.url!.split('?')[0]!;
    homeReads.push(path);
    request.resume();
    response.setHeader('content-type', 'application/json');
    if (path === '/v4/connect/qualified/group') { response.end(JSON.stringify({ group: await pool!.readGroup() })); return; }
    if (path === '/v1/account/encryption/currentness') { response.end(JSON.stringify({ mode: 'plain', version: 1, settingsVersion: 1,
      signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 })); return; }
    if (path === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1) { response.end(JSON.stringify({ status: 'present', revision: 1,
      content: { t: 'plain', v: savedGateway } })); return; }
    if (path.startsWith('/v1/teams/credential-resources/entitled/')) {
      response.end(JSON.stringify({ nextCursor: null, failures: [], resources: shared ? [{ id: 'team-account', teamId: 'team', displayName: null,
        sourceOwnerDisplayName: 'Colleague', resourceRevision: 4, readiness: { kind: 'available' }, recoveryAction: null, mayBroker: true, mayReceiveDirect: false,
        directMaterialState: 'never_delivered', sessionUsePolicy: null, providerModels: [], connectedServiceSelections: [],
        sourcePresentation: { kind: 'connected_service', service } }] : [] }));
      return;
    }
    response.writeHead(404).end('{}');
  });
  home.listen(0, '127.0.0.1');
  await once(home, 'listening');
  const homeAddress = home.address();
  if (!homeAddress || typeof homeAddress === 'string') throw new Error('Expected a TCP Home');
  const homeUrl = `http://127.0.0.1:${homeAddress.port}`;
  const brokerBodies: string[] = [];
  const broker = createServer(async (request, response) => {
    if (request.url === PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH) {
      response.writeHead(204, { [PROVIDER_BROKER_ENDPOINT_PATH_HEADER]: '/v1' }).end();
      return;
    }
    let body = '';
    for await (const chunk of request) body += String(chunk);
    brokerBodies.push(body);
    response.setHeader('content-type', 'application/json');
    response.end('{"output_text":"answered"}');
  });
  broker.listen(0, '127.0.0.1');
  await once(broker, 'listening');
  const brokerAddress = broker.address();
  if (!brokerAddress || typeof brokerAddress === 'string') throw new Error('Expected a TCP broker');
  try {
    await withConfiguredDaemonTestHome({ prefix: 'pool-run-', env: { HAPPIER_SERVER_URL: homeUrl } }, async ({ homeDir }) => {
      const host = await openPoolHost(homeDir);
      pool = host.pool;
      host.spent.clear();
      const { fixture, owner, requestAuth, accountAuthority, vendorKeys } = host;
      // The daemon's loaded plugins are the fixture's.
      const runtimeRegistry = vi.spyOn(pluginReloadController, 'tryAcquireRuntimeRegistry').mockReturnValue({ ...fixture.lease, release: async () => {} });
      const credentials = { token: homeToken, encryption: null } as const;
      const catalog = fixture.snapshot.providerConnectionsCatalog;
      if (catalog?.status !== 'ready') throw new Error('Expected the saved gateway');
      savedGateway = { ...catalog.catalog, connections: catalog.catalog.connections.map(connection => ({ ...connection,
        purposeBindingDefaults: { upstream: { kind: 'group', service, groupId: 'source-pool' } } })) };
      setActiveAccountSettingsSnapshot({ ...fixture.snapshot, source: 'network', rawSettings: {}, scopeKey: resolveAccountSettingsScopeKey(credentials) });
      const engineRegistry = await resolveCliEngineRegistry({ runtimeRegistry: fixture.lease.registry });
      const profileCatalog = await engineRegistry.resolveExecutionRunProfileCatalog({
        resolveAgentIdentity: () => ({ pluginId: 'acme.managed-run', localId: 'agent' }) });
      const template = resolveProviderSourceFacts(fixture.record).endpointTemplates.find(candidate => candidate.id === 'api')!;
      const opened: unknown[] = [];
      const readAccountSettingsSnapshot = createExecutionRunAccountSettingsSnapshotResolver({ machineId: fixture.machineId,
        serverHttpBaseUrl: homeUrl, readCredentials: async () => credentials, isOwnerCurrent: () => true, onSettings() {} });
      const readRegistry = async <T>(read: (registry: typeof fixture.contributes) => T | Promise<T>) => await read(fixture.contributes);
      const models = createRuntimeProviderModelManagementServices({ machineId: fixture.machineId, happyHomeDir: homeDir,
        featureGate: { isEnabled: () => true }, acquireRuntimeLease: async () => ({ ...fixture.lease, release: async () => {} }),
        getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
        resolveManagedPurposeBindingIntent: owner.resolveBindingIntent,
        resolveManagedPurposeBindingIntentSelection: owner.resolveBindingIntentSelection,
        readPoolTeamModels: async ({ applications }) => (await pool!.readGroup()).activeConnectedAccountId ? null
          : applications.map(application => TeamCredentialProviderModelCatalogEntryV1Schema.parse({
            selection: { kind: 'team_credential_provider_model', resourceId: 'team-account', teamId: 'team', expectedResourceRevision: 4,
              deliveryMode: 'brokered', agentTargetKey: fixture.agentTargetKey, modelId: 'example' },
            descriptor: { id: 'example', name: 'Example' }, application, sourceRevision: 'source-v1', availability: 'available' })),
        modelSettingsMutation: unused });
      const inSession = road === 'pool in a Session';
      const bridge: ExecutionRunHostBridge = new ExecutionRunHostBridge({ parentProvider: 'codex', cwd: homeDir, happyHomeDir: homeDir,
        machineId: fixture.machineId, runtimeAccountId: 'owner', sendAcp: async () => {},
        resolveAccountSettingsSnapshot: readAccountSettingsSnapshot,
        prepareManagedEndpoint: createExecutionRunManagedProviderEndpointPreparer({ machineId: fixture.machineId, accountId: 'owner',
          readAccountSettingsSnapshot: async () => await readAccountSettingsSnapshot(), resolveManagedPurposeBindingIntent: owner.resolveBindingIntent,
          openSource: createDaemonAccountConnectionManagedConsumerOpen({ homeId: 'home', accountId: 'owner', machineId: () => fixture.machineId,
            isHomeCurrent: () => true, custody: machineId => createManagedProviderExplicitStartCustody({ machineId, happyHomeDir: homeDir,
              runtimeRegistryLease: fixture.lease, accountAuthority }),
            withRegistry: readRegistry, projectModelsForAccount: models.projectModelsForAccount, openRemote: unused }) }),
        ...(inSession ? { readModelProjection: async (request, signal) => await models.projectModels(request, signal) } : {}),
        resolveProvidersFeatureEnabled: () => true,
        resolveManagedPurposeBindingIntent: owner.resolveBindingIntent,
        resolveManagedPurposeBindingIntentSelection: owner.resolveBindingIntentSelection,
        managedProviderAccountAuthority: accountAuthority,
        connectedAccountProviderLaunch: { purposeBindings: owner, connectedAccountRequestAuth: requestAuth },
        // A Session's own process knows only its Agent, no provider.
        resolveExecutionRunProfileCatalog: async () => ({ profileCatalog, engineRegistry: inSession ? { ...engineRegistry,
          contributions: { ...engineRegistry.contributions, providersByContributionKey: new Map() } } : engineRegistry }),
        prepareRunTeamCredentialProviderBinding: async ({ runId, selection }) => {
          if (!selection) return null;
          opened.push({ selection, attested: bridge.resolveLiveBrokerAuthority({ v: 1, executionRunId: runId, expectedOccurrenceId: null }) });
          const application = { agentTargetKey: fixture.agentTargetKey, implementationIdentity: provider,
            endpointTemplateId: template.id, protocol: template.protocol };
          const facts = resolveProviderSourceFacts(fixture.record);
          return await openSessionTeamCredentialProviderBinding({ consumer: { kind: 'execution_run', executionRunId: runId },
            machineId: fixture.machineId, agentId: fixture.agentId, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId,
            binding: { v: 1, slot: { kind: 'provider_model' }, resourceId: selection.resourceId, teamId: selection.teamId,
              expectedResourceRevision: selection.expectedResourceRevision, deliveryMode: selection.deliveryMode },
            lease: fixture.lease, materializationBaseDir: homeDir, signal: new AbortController().signal,
            readCatalog: async () => shared ? [{ selection, descriptor: { id: selection.modelId, name: 'Example' }, sourceRevision: 'source-v1',
              availability: 'available', application, sourceFacts: ProviderModelBindingSourceV1Schema.parse({
                endpoint: { id: template.id, protocol: template.protocol, capabilities: template.capabilities },
                credential: facts.credential, compatibilityOverrides: facts.compatibilityOverrides }) }]
              // What the real reader throws once the Home no longer lists the account for this person.
              : Promise.reject(new SessionTeamCredentialBindingRejectedError('access_removed')),
            openBroker: async request => ({ ok: true, authority: { payload: {
              v: 1, grantId: 'grant', aud: 'happier-provider-broker-route-v1', issuedAt: 1, expiresAt: 2, teamId: 'team',
              resourceId: request.resourceId, sourceRevision: 'source-v1', brokerPlacementFingerprint: 'c'.repeat(64), initiatorTokenEpoch: 0,
              initiator: { accountId: 'owner', machineId: fixture.machineId, endpointId: 'a'.repeat(64) },
              target: { custodianAccountId: 'colleague', machineId: 'broker', endpointId: 'b'.repeat(64) }, consumer: request.consumer, application,
            }, signature: { alg: 'Ed25519', keyId: 'home', valueBase64Url: 'A'.repeat(86) } },
              target: { custodianAccountId: 'colleague', brokerMachineId: 'broker', endpointId: 'b'.repeat(64), endpointRevision: 1,
                endpoint: { endpointId: 'b'.repeat(64) } } }),
            openTunnel: async () => ({ localPort: brokerAddress.port, localCapability: 'c'.repeat(64), observedPath: 'relay',
              retire: async () => {}, close: async () => {} }) });
        } });
      const choice = road === 'gateway' ? { providerConnectionId: 'run-gateway', agentTargetKey: fixture.agentTargetKey, modelId: 'example' }
        : { source: 'connected_account' as const, purpose, endpointTemplateId: 'api', agentTargetKey: fixture.agentTargetKey, modelId: 'example' };
      // A gateway names its pool itself; the Run binds no Account.
      const connectedServices = { v: 2 as const, bindingsByServiceId: road === 'gateway' ? {} : {
        'acme.shared-registry/accounts': { source: 'connected' as const, selection: 'group' as const, groupId: 'source-pool' } } };
      const started: string[] = [];
      const start = async (accountId: string, turn: string, direct?: TeamCredentialProviderModelSelectionV1) => {
        const run = await bridge.start({ sessionId: null, intent: 'agent',
        backendTarget: convertBackendTargetRefV2ToV1({ kind: 'backend', backendId: fixture.agentId }), instructions: turn,
        ...(direct ? { teamCredentialModel: direct } : { modelSelection: choice, connectedServices }),
        permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived',
        ioMode: 'request_response', requesterWorkAttributionV1: { serverId: 'home', accountId, machineId: fixture.machineId, installationId: 'installation' } });
        started.push(run.runId);
        return run;
      };
      const answered = async (count: number) => await vi.waitFor(() => expect(brokerBodies.length + vendorKeys.length,
        JSON.stringify({ runs: started.map(id => bridge.get(id)?.error ?? bridge.get(id)?.status), homeReads, opened })).toBe(count), { timeout: 15_000 });
      const borrowed = { teamId: 'team', resourceId: 'team-account', expectedResourceRevision: 4, deliveryMode: 'brokered', modelId: 'example' };
      try {
        pool.makeBorrowedActive();
        const { runId } = await start('owner', 'first');
        await answered(1);
        expect(brokerBodies[0]).toContain('first');
        // The Home asks this Run's owner which account it may use; the person's choice stays the pool.
        expect(opened).toEqual([{ selection: expect.objectContaining(borrowed), attested: expect.objectContaining({ status: 'current',
          teamCredentialProviderModel: { resourceId: 'team-account', deliveryMode: 'brokered' } }) }]);
        expect(bridge.getPublic(runId)?.resolvedSelection).toMatchObject({ modelSelection: choice, connectedServices });
        expect(bridge.getPublic(runId)?.resolvedSelection).not.toHaveProperty('teamCredentialModel');
        const reopen = async (turn: string, reopened = runId) => {
          await bridge.stop(reopened);
          await bridge.waitForTerminal(reopened);
          return await bridge.send(reopened, { message: turn, resume: true });
        };

        const second = await reopen('second');
        expect(second, JSON.stringify(second)).toMatchObject({ ok: true });
        await answered(2);
        expect(opened).toHaveLength(2);
        expect(bridge.get(runId)?.launch?.teamCredentialModel).toMatchObject(borrowed);

        pool.makeOwnActive();
        const third = await reopen('third');
        expect(third, JSON.stringify(third)).toMatchObject({ ok: true });
        await answered(3);
        expect(vendorKeys).toEqual(['Bearer key-first']);
        expect(bridge.get(runId)?.launch).not.toHaveProperty('teamCredentialModel');
        expect(bridge.get(runId)?.launch?.modelSelection).toEqual(choice);

        // Another person's Run decides nothing about this pool.
        pool.makeBorrowedActive();
        homeReads.length = 0;
        await start('guest', 'guest').then(guest => bridge.waitForTerminal(guest.runId), () => undefined);
        expect(homeReads.filter(path => path.includes('/qualified/group') || path.includes('/credential-resources/'))).toEqual([]);
        expect(opened).toHaveLength(2);

        // The same shared account picked directly, without the pool.
        const direct = await start('owner', 'direct', { kind: 'team_credential_provider_model', agentTargetKey: fixture.agentTargetKey, ...borrowed });
        await answered(4);

        shared = false;
        const refusal = { ok: false, errorCode: 'session_team_credential_binding_rejected', details: { reason: 'access_removed' } };
        expect(await reopen('fourth')).toMatchObject(refusal);
        expect(await reopen('direct again', direct.runId)).toMatchObject(refusal);
        const refused = await start('owner', 'fifth');
        await bridge.waitForTerminal(refused.runId);
        expect(bridge.getPublic(refused.runId)?.error).toMatchObject({ code: 'session_team_credential_binding_rejected',
          details: { reason: 'access_removed' } });
        expect(brokerBodies.length + vendorKeys.length).toBe(4);
      } finally {
        await bridge.dispose();
        resetActiveAccountSettingsSnapshotForTests();
        runtimeRegistry.mockRestore();
        await host.close();
      }
    });
  } finally {
    for (const server of [home, broker]) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  }
});
