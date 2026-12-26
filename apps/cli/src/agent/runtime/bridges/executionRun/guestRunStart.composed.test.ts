import { readOwnInstallationRecipient } from '@/daemon/externalActions/openInstalledControllerCodec';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import nacl from 'tweetnacl';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { resolveSocketRpcSameAccountSessionAuthorizationV1 } from '@happier-dev/protocol/rpc/socketSessionAuthorization';
import { sealExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { AcpCatalogRecordV1Schema } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { buildRunScopedExecutionPermissionRequestId } from '@happier-dev/protocol/execution/runs/runPrimitives';
import { SessionCapabilitySelectionV1Schema } from '@happier-dev/protocol';
import { reconcileRetainedExecutionRunRecord, retainExecutionRunState, readRetainedExecutionRunRecord } from '@/daemon/executionRunRegistry';
import { indexAgentRoutingIdsByContributionIdentity, readAgentRoutingIdForContributionIdentity } from '@/plugins/projection/registry/agentRoutingIdentity';
import { readOrCreateInstallationIdentity } from '@/daemon/identity/store';
import { writeAcpTestAgentScript } from '@/agent/acp/testkit/subprocessHarness';
import { createNativeSessionBoundary } from './testkit/nativeSessionContext';
import { registerOwnPresets } from './testkit/presetHome';
import { runRequesterAttributionCase } from './testkit/admittedSessionRun.composed';

const home = 'srv_admitted_home';
const computerOwnerAccountId = 'computer-owner';
const method = SESSION_RPC_METHODS.EXECUTION_RUN_START;

it('settles a guest’s saved Run requests as their Session host opens', async () => {
  const runId = 'guest-lost-run';
  const requestId = (requestRunId: string, providerRequestId: string) => buildRunScopedExecutionPermissionRequestId({
    runId: requestRunId, controllerOccurrenceId: 'original-controller', providerRequestId,
  });
  const approval = requestId(runId, 'approval');
  const question = requestId(runId, 'question');
  const sibling = requestId('guest-sibling-run', 'approval');
  await runRequesterAttributionCase('protected child', false, {
    parentRuntime: true,
    computerOwnerAccountId,
    parentAgentState: { requests: {
      [approval]: { tool: 'Bash', arguments: { command: 'pwd' }, createdAt: 1 },
      [question]: { tool: 'AskUserQuestion', arguments: { questions: [] }, createdAt: 1 },
      [sibling]: { tool: 'Bash', arguments: { command: 'pwd' }, createdAt: 1 },
    } },
    async beforeHostStart() {
      await retainExecutionRunState({
        runId, callId: 'guest-lost-call', sidechainId: 'guest-lost-sidechain', sessionId: 'admitted-session',
        depth: 0, intent: 'delegate', backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
        backendId: 'codex', instructions: 'Delegate', permissionMode: 'default',
        retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', status: 'running', startedAtMs: 1,
      });
      await reconcileRetainedExecutionRunRecord(runId, { nowMs: Date.now(), isPidAlive: () => false });
    },
    async run(fixture) {
      expect(fixture.requesterWorkAttributionV1.accountId).not.toBe(computerOwnerAccountId);
      await vi.waitFor(() => {
        expect(fixture.session.getAgentStateSnapshot()).toMatchObject({
          completedRequests: { [approval]: { status: 'canceled' }, [question]: { status: 'canceled' } },
        });
        expect(Object.keys(fixture.session.getAgentStateSnapshot()?.requests ?? {})).toEqual([sibling]);
      });
    },
  });
});

/**
 * A guest's Session on somebody else's computer that runs its guests' work without a separate
 * system user. The Session process is signed in as the guest; only the daemon's private custody
 * says whose computer it is. The person starts a Run there from the App.
 */
it('starts the guest\'s Review and other Runs on somebody else\'s computer, and nobody else\'s', { timeout: 120_000 }, async () => {
  let encrypted = false;
  await runRequesterAttributionCase('protected child', false, { parentRuntime: true, computerOwnerAccountId, agentNativeHome: true,
    runtimePluginIds: ['happier.agent.custom-acp'],
    // The guest's device sent no Agent along, and the daemon says so.
    readBroughtAgents: async () => ({ brought: null }),
    acpCatalog: directory => AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [{ id: 'their-agent', name: 'their-agent', title: 'My Agent',
      launch: { kind: 'command', command: process.execPath, args: [writeAcpTestAgentScript({ dir: directory, fileName: 'their-agent.mjs', source: `
        import { createInterface } from 'node:readline';
        for await (const line of createInterface({ input: process.stdin })) {
          const request = JSON.parse(line);
          if (request.id === undefined) continue;
          const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');
          if (request.method === 'session/prompt') send({ method: 'session/update', params: { sessionId: 'their-agent', update: {
            sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '{"summary":"Looked at it.","deliverables":[]}' } } } });
          send({ id: request.id, result: request.method === 'initialize'
            ? { protocolVersion: 1, authMethods: [] } : request.method === 'session/new' ? { sessionId: 'their-agent' }
            : request.method === 'session/prompt' ? { stopReason: 'end_turn' } : {} });
        }` })] }, env: {}, createdAt: 1, updatedAt: 1,
      capabilities: { supportsLoadSession: false, supportsModes: 'no', supportsModels: 'unknown', supportsConfigOptions: 'unknown', promptImageSupport: 'no' } }] }),
    // The Home confirms a signed start only for the guest it lets use this computer.
    registerHomeRoutes: routes => {
      routes.post('/v1/actions/:actionId/execution-authorization/verify', async () => ({ ok: true }));
      routes.addHook('preValidation', async (request, reply) => {
        if (encrypted && request.url === '/v1/account/encryption/currentness') return reply.send({ mode: 'e2ee', version: 1,
          signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1, settingsVersion: 1, accountScopedWriteV2At: 1 });
        if (!request.url.endsWith('/execution-authorization/verify')) return;
        const { binding } = (request.body as { body: { binding: { accountId: string } } }).body;
        return binding.accountId === 'bob' ? reply.send({ ok: true }) : reply.code(403).send({ error: 'access_denied' });
      });
    },
    run: async fixture => {
    const { sessionId } = fixture.session;
    const guest = fixture.requesterWorkAttributionV1;
    expect(guest.accountId).not.toBe(computerOwnerAccountId);
    const installation = await readOrCreateInstallationIdentity();
    const { installationId } = installation;
    const recipient = await readOwnInstallationRecipient(installation);
    const native = createNativeSessionBoundary();
    fixture.nativeOpen.mockImplementation(native.open);
    let requests = 0;
    const start = async (actionId: 'review.start' | 'subagents.delegate.start', input: Readonly<{
      accountId?: string; reportedOwner?: string; ownCommand?: boolean; asOwner?: boolean; ownAgent?: string; }> = {}) => {
      const requestId = `guest-run-${++requests}`;
      const accountId = input.accountId ?? guest.accountId;
      const custodianAccountId = input.reportedOwner ?? computerOwnerAccountId;
      const params = { sessionId, intent: actionId === 'review.start' ? 'review' : 'delegate', instructions: 'Look at the change.',
        permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
        backendTarget: input.ownAgent ? { kind: 'configuredAcpBackend', backendId: input.ownAgent }
          : { kind: 'agent', identity: fixture.agentIdentity }, modelSelection: null, connectedServices: null };
      const callerInputAuthorization = sealExternalActionRequesterAccountContextV1({
        authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: requestId, binding: {
          accountId, custodianAccountId, admittedMachineRole: 'use', authentication: { kind: 'account', tokenEpoch: 0 },
          accountEncryptionMode: encrypted ? 'e2ee' : 'plain', serverIdentityId: home, machineId: guest.machineId, installationId, actionId,
          requestId, requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'session', sessionId } } }),
        credentials: { token: fixture.credentials.token }, purpose: { kind: 'machine_rpc', method, params },
        ...recipient, randomBytes: nacl.randomBytes });
      return await fixture.rpc.handleRequest({ method: `${sessionId}:${method}`, params, traceId: requestId,
        requestId: `rpc_1111111${requests}-1111-4111-8111-111111111111`, callerAuthority: 'present_user',
        // A command such as `happier session run start` is not signed: the Home's word for the Session's owner carries it.
        ...(input.ownCommand ? {} : { callerInputAuthorization }),
        authorization: input.asOwner === false ? { kind: 'session.write', sessionId }
          : resolveSocketRpcSameAccountSessionAuthorizationV1(method, sessionId, { admittedAgentStart: true })!,
        machineAdmission: { actorAccountId: accountId, custodianAccountId, machineId: guest.machineId, installationId,
          role: 'use', encryptionMode: 'plain' },
      }, undefined, 'authenticated_home_socket').catch((error: unknown) => ({ thrown: String(error) }));
    };
    const started = { runId: expect.any(String) };
    expect(await start('review.start')).toMatchObject(started);
    expect(await start('subagents.delegate.start')).toMatchObject(started);
    expect(await start('subagents.delegate.start', { ownCommand: true })).toMatchObject(started);
    // Somebody who only takes part in the guest's Session starts nothing on this computer.
    expect(await start('subagents.delegate.start', { ownCommand: true, asOwner: false, accountId: 'participant' }))
      .toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    // The Home names another owner than the one this computer is installed for.
    expect(await start('review.start', { reportedOwner: 'somebody-else' })).toMatchObject({ effectAttempted: false,
      failureCause: { errorCode: 'target_not_local' } });
    expect(await start('review.start', { accountId: 'stranger' })).toMatchObject({ errorCode: 'RPC_FORBIDDEN', effectAttempted: false,
      failureCause: { phase: 'rpc.admission.requester_account_preparation' } });
    const settle = async (started: unknown, state: object) => {
      if (!started || typeof started !== 'object' || !('runId' in started)) throw new Error(JSON.stringify(started));
      await vi.waitFor(async () => expect(await readRetainedExecutionRunRecord(String(started.runId))).toMatchObject({ state }), { timeout: 20_000 });
    };
    // An Agent the guest set up themselves works here as it does on their own computer.
    await settle(await start('subagents.delegate.start', { ownAgent: 'their-agent' }), { status: 'succeeded' });
    encrypted = true;
    expect(await start('subagents.delegate.start')).toMatchObject(started);
    // The list of Agents the guest set up stays encrypted here, so the Run ends with a reason of its own.
    await settle(await start('subagents.delegate.start', { ownAgent: 'their-agent' }), {
      status: 'failed', error: { code: 'own_agent_unavailable_on_machine', inputDispatch: 'not_attempted' } });
  } });
});

it.each(['own Preset', 'older brought environment'] as const)(
  'reopens the guest’s kept Run in their own Session after restarting the daemon (%s)', async launch => {
  await runRequesterAttributionCase('protected child', true, {
    computerOwnerAccountId,
    agentNativeHome: true,
    resume: true,
    registerHomeRoutes: registerOwnPresets('guest-preset', 'PRESET_CHOICE'),
    tools: { async executeAccountAction() { throw new Error('Unexpected Account Action'); } },
    async run(fixture) {
      const guest = fixture.requesterWorkAttributionV1;
      expect(guest.accountId).not.toBe(computerOwnerAccountId);
      const agentId = readAgentRoutingIdForContributionIdentity(indexAgentRoutingIdsByContributionIdentity(
        fixture.admittedRuntime.registry.contributes.agents), fixture.agentIdentity);
      if (!agentId) throw new Error('Missing fixture Agent identity');
      const backendTarget = { kind: 'builtInAgent' as const, agentId };
      const runId = 'guest-kept-run';
      const native = createNativeSessionBoundary();
      fixture.nativeOpen.mockImplementation(native.open);
      // The registry holds only the durable admission and the Agent's checkpoint.
      const previousSelection = { profileId: 'guest-preset' };
      await retainExecutionRunState({
        runId, callId: 'guest-kept-call', sidechainId: 'guest-kept-sidechain', sessionId: fixture.session.sessionId,
        depth: 0, intent: 'delegate', backendId: agentId, backendTarget, instructions: 'Continue the work.',
        permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
        status: 'succeeded', startedAtMs: 1, finishedAtMs: 2, requesterWorkAttributionV1: guest, launchProfileId: 'guest-preset',
        admittedAccountId: guest.accountId,
        nativeRequester: { kind: 'isolated', separationRequired: true, requester: guest },
        launch: { cwd: join(fixture.directory, 'child-workspace'), connectedServicesSelection: null,
          capabilitySelection: SessionCapabilitySelectionV1Schema.parse({ skills: { forceIncludeSkillIds: ['skill-child'] } }),
          ...(launch === 'older brought environment' ? { startEnvironment: { names: ['PRESET_CHOICE'], selection: previousSelection } } : {}) },
        resumeHandle: { kind: 'provider_session.v1', backendTarget: readBackendTargetRefV2(backendTarget),
          providerSessionId: 'registry-native-session' },
      });
      await fixture.restartDaemon();

      const invoke = (rpcMethod: string, extra = {}) => fixture.rpc.invokeLocal(
        rpcMethod, { runId, ...extra }, { verifiedPeerAuthority: 'present_user' });
      const resumed = await invoke(SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE, { resume: true });
      if (launch === 'older brought environment') {
        expect(resumed).toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable',
          error: "The saved secret for 'PRESET_CHOICE' is unavailable." });
        expect(native.opens).toHaveLength(0);
        return;
      }
      expect(resumed, JSON.stringify(resumed)).toMatchObject({ ok: true });
      await native.waitForOpens(1);
      expect(native.opens[0]).toMatchObject({ kind: 'resume', providerSessionId: 'registry-native-session' });
      // The record names the Preset only; the values are the guest's current ones.
      expect(native.opens[0]?.launchEnvironment?.values.PRESET_CHOICE).toBe(`${guest.accountId}-value`);
      expect(native.opens[0]?.skills?.items).toEqual(expect.arrayContaining([expect.objectContaining({ skillId: 'skill-child' })]));
      expect(native.opens[0]?.mcpServers?.happier).toBeDefined();
      expect(await readRetainedExecutionRunRecord(runId)).toMatchObject({ state: { admittedAccountId: guest.accountId } });
      expect(await invoke(SESSION_RPC_METHODS.EXECUTION_RUN_STOP)).toMatchObject({ ok: true });
    },
  });
});
