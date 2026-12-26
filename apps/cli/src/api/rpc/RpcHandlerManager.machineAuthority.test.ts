import { expect, it, vi } from 'vitest';
import axios, { AxiosHeaders } from 'axios';
import { resolveAdmittedRequesterAccountReadRuntime } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { registerDaemonDeploymentChildRpcHandler } from '@/deployments/daemonDeploymentChildRpc';
import { createDeploymentChildRequesterHarness } from '@/testkit/backends/deploymentChildRequesterHarness';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { RpcHandlerManager } from './RpcHandlerManager';
import { createWorkspaceSyncTargetContent } from './workspaceSyncTargetContent';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import {
  ExternalActionExecutionAuthorizationV1Schema, EXTERNAL_ACTION_DEPLOYMENT_CHILD_EXECUTION_HEADER,
  EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER,
} from '@happier-dev/protocol/actions/externalActionApi';
import { DeploymentChildRpcV1Schema } from '@happier-dev/protocol';
import {
  createDeploymentChildExecutionProofV1, decodeDeploymentChildExecutionV1, signExternalActionMachineRpcRequestV1,
  verifyExternalActionMachineRequestV1, verifyExternalActionMachineRpcRequestV1,
} from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { createActionAutomationHttpPortV1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import { createTargetedActionRpcRequestV1 } from '@happier-dev/protocol/actions/actionRpcTransport';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import { createExternalActionMachineRpcExecution } from '@/api/externalActionExecutionAuthorization';
import { registerActionSpecRpcHandlers } from '@/rpc/handlers/registerActionSpecRpcHandlers';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { projectDeploymentNativeAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';
import { BACKUP_RECEIVER_SETUP_CHILDREN_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';

it.each([
  { authority: 'present_user', mode: 'plain' }, { authority: 'account_automation', mode: 'plain' },
  { authority: 'present_user', mode: 'e2ee' }, { authority: 'account_automation', mode: 'e2ee' },
] as const)(
  'admits the retained rollback child with admitted $authority authority ($mode) on the same installation', async ({ authority, mode }) => {
    const channel = await createRequesterCurrentnessSocketHarness();
    try {
      const h = await createDeploymentChildRequesterHarness({ encryptionMode: mode,
        // An encrypted Account reaches another person's computer only sealed to it.
        ...(mode === 'e2ee' ? { switchedRoot: true as const } : {}),
        rootInput: { serverId: 'srv_archive_home', environmentId: 'environment', deploymentId: 'retained' },
        job: DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: 'deployments.rollback',
          machineId: 'receiver', installationId: 'receiver-installation', phase: 'activate', deploymentId: 'recovery',
          selectedDeploymentId: 'retained', actionOperationId: 'rollback-operation', input: {
            serverId: 'srv_archive_home', environmentId: 'environment', deploymentId: 'retained', targetLinkId: 'link',
            expectedRevision: 1, expectedTargetLinkRevision: 1, requestKey: 'recovery',
            contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 } }) });
      // Profile, Settings and their push transport are genuine Home boundaries.
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        if (String(url).endsWith('/v1/account/profile')) return { status: 200, data: { id: 'bob' } };
        if (String(url).endsWith('/v2/account/settings')) return { status: 200, data: { content: h.settingsContent, version: 1 } };
        if (String(url).endsWith('/v1/account/encryption/currentness')) return { status: 200, data: h.currentness };
        throw new Error('Unexpected requester HTTP read');
      });
      let activations = 0;
      const rpc = new RpcHandlerManager({ scopePrefix: 'receiver', localMachineId: 'receiver', ...h.receiverEncryption, logger: () => {},
        // The server has verified the signature and lowered authority; native custody and root derivation stay real.
        authorizeRequest: async () => ({ ok: true }), prepareRequesterAccountContext: () => h.prepare() });
      rpc.registerHandler(RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, async (input, context) => {
        activations += 1;
        return { selectedDeploymentId: DeploymentChildRpcV1Schema.parse(input).kind === 'member' ? 'retained' : null,
          authority: context?.callerAuthority };
      });
      const request = { method: h.packet.method, requestId: 'rpc_independent_home_relay_id', params: h.packet.params,
        originalActionEnvelope: h.envelope, workspaceSyncSourceExecution: h.packet,
        callerInputAuthorization: h.sealed, callerAuthority: authority,
        machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'receiver-owner', machineId: 'receiver',
          installationId: 'receiver-installation', role: 'use' as const, encryptionMode: mode } };
      const run = async (packet: typeof request) => {
        const response = await rpc.handleRequest(packet, undefined, 'authenticated_home_socket');
        return typeof response === 'string' ? socketRpcCodec.decodeResult(h.receiverContent,
          { ok: true, result: response }, '71'.repeat(16)) : response;
      };
      expect(await run(request)).toEqual({ selectedDeploymentId: 'retained', authority });
      expect(activations).toBe(1);
      expect(await run({ ...request, machineAdmission: { ...request.machineAdmission, installationId: 'retired' } }))
        .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(await run({ ...request, originalActionEnvelope: { ...h.envelope, requestId: 'foreign-root' } }))
        .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(activations).toBe(1);
    } finally { await channel.close(); vi.restoreAllMocks(); }
  });

// Anybody can seal a step to this computer, and the Home alone names who asks: only the owner's key proves it.
it.each([{ ownerProof: false }, { ownerProof: true }])(
  'runs a step for the owner of an encrypted computer only with their key proof, whatever sign-in the Home sends (proof=$ownerProof)', async ({ ownerProof }) => {
    const channel = await createRequesterCurrentnessSocketHarness();
    try {
      const h = await createDeploymentChildRequesterHarness({ requesterOwnsReceiver: true, switchedRoot: true,
        homeMadeSignIn: { token: 'hap_v1_11111111-1111-4111-8111-111111111111_fixture', ownerProof } });
      // Profile and currentness are genuine Home boundaries.
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        if (String(url).endsWith('/v1/account/profile')) return { status: 200, data: { id: 'bob' } };
        if (String(url).endsWith('/v1/account/encryption/currentness')) return { status: 200, data: h.currentness };
        throw new Error('Unexpected requester HTTP read');
      });
      const rpc = new RpcHandlerManager({ scopePrefix: 'receiver', localMachineId: 'receiver', ...h.receiverEncryption, logger: () => {},
        // This Home says that the source signed the step.
        authorizeRequest: async () => ({ ok: true }),
        prepareRequesterAccountContext: input => h.prepare(input.signal, input.receivingAdmission) });
      const ran: unknown[] = [];
      rpc.registerHandler(RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, input => { ran.push(input); return { ran: true }; });
      const answer = await rpc.handleRequest({ method: h.packet.method, requestId: 'rpc_independent_home_relay_id', params: h.packet.params,
        originalActionEnvelope: h.envelope, workspaceSyncSourceExecution: h.packet, callerInputAuthorization: h.sealed, callerAuthority: 'present_user',
        machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'bob', machineId: 'receiver',
          installationId: 'receiver-installation', role: 'manage', encryptionMode: 'e2ee' } }, undefined, 'authenticated_home_socket');
      const response = typeof answer === 'string' ? await socketRpcCodec.decodeResult(h.receiverContent,
        { ok: true, result: answer }, '71'.repeat(16)) : answer;
      expect(ran).toEqual(ownerProof ? [h.job] : []);
      if (ownerProof) expect(response).toEqual({ ran: true });
      else expect(response).toMatchObject({ effectAttempted: false, failureCause: { errorCode: 'account_key_proof_required' } });
    } finally { await channel.close(); vi.restoreAllMocks(); }
  });

it.each([{ mode: 'plain' }, { mode: 'e2ee' }, { mode: 'e2ee', switched: true }] as const)(
  'runs a $mode deploy step steered from the own computer on somebody else’s computer (switched=$switched)', async ({ mode, ...rest }) => {
    const channel = await createRequesterCurrentnessSocketHarness();
    try {
      const h = await createDeploymentChildRequesterHarness({ encryptionMode: mode, requesterOwnsController: true,
        ...('switched' in rest ? { switchedAccount: true as const } : {}) });
      // Profile, Settings and their push transport are genuine Home boundaries.
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        if (String(url).endsWith('/v1/account/profile')) return { status: 200, data: { id: 'bob' } };
        if (String(url).endsWith('/v2/account/settings')) return { status: 200, data: { content: h.settingsContent, version: 1 } };
        if (String(url).endsWith('/v1/account/encryption/currentness')) return { status: 200, data: h.currentness };
        throw new Error('Unexpected requester HTTP read');
      });
      const rpc = new RpcHandlerManager({ scopePrefix: 'receiver', localMachineId: 'receiver', ...h.receiverEncryption, logger: () => {},
        // The server has verified the signature; native custody and root derivation stay real.
        authorizeRequest: async () => ({ ok: true }),
        prepareRequesterAccountContext: input => h.prepare(input.signal, input.receivingAdmission) });
      rpc.registerHandler(RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, async (_input, context) => {
        const admitted = readRequesterAccountActionContext(context?.callerInputAuthorization)?.savedSecretOperationContext.machineAdmission;
        return admitted ? { ...admitted } : null;
      });
      const run = async (originalActionEnvelope: typeof h.envelope) => {
        const response = await rpc.handleRequest({ method: h.packet.method, requestId: 'rpc_independent_home_relay_id', params: h.packet.params,
          originalActionEnvelope, workspaceSyncSourceExecution: { ...h.packet, originalActionEnvelope },
          callerInputAuthorization: h.sealed, callerAuthority: 'present_user',
          machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'ann', machineId: 'receiver',
            installationId: 'receiver-installation', role: 'use', encryptionMode: mode } }, undefined, 'authenticated_home_socket');
        return typeof response === 'string' ? socketRpcCodec.decodeResult(h.receiverContent,
          { ok: true, result: response }, '71'.repeat(16)) : response;
      };
      expect(await run(h.envelope)).toEqual({ actorAccountId: 'bob', custodianAccountId: 'ann', role: 'use' });
      // Only the exact request that the Home admitted counts.
      expect(await run({ ...h.envelope, requestId: 'another-request' })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    } finally { await channel.close(); vi.restoreAllMocks(); }
  });

it('runs a switched foreign Environment Create Deploy child from the exact Home-verified installation', async () => {
  const channel = await createRequesterCurrentnessSocketHarness();
  try {
    const input = { serverId: 'srv_archive_home', environmentId: 'environment', targetLinkId: 'link',
      expectedRevision: 1, expectedTargetLinkRevision: 1, requestKey: 'deploy-call',
      contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 };
    const h = await createDeploymentChildRequesterHarness({ encryptionMode: 'e2ee', switchedRoot: true,
      rootActionId: 'deployments.environments.create',
      rootInput: { serverId: input.serverId, projectSourceId: 'source', requestKey: 'allocate-environment',
        name: 'Catalog app', protection: 'nonProduction', purpose: 'standard', deployerMode: 'managers',
        definition: { from: 'catalogApp', templateRef: { sourceId: 'catalog', itemId: 'app', version: '1',
          ref: { kind: 'content', digest: `sha256:${'c'.repeat(64)}` } } } },
      reviewedChild: { actionId: 'deployments.deploy', role: 'template.deploy', input },
      job: DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'build', actionId: 'deployments.deploy', machineId: 'receiver',
        installationId: 'receiver-installation', deploymentId: 'deployment', actionOperationId: 'operation', input }) });
    const requesterReads = vi.spyOn(axios, 'get').mockImplementation(async url => {
      if (String(url).endsWith('/v1/account/profile')) return { status: 200, data: { id: 'bob' } };
      if (String(url).endsWith('/v2/account/settings')) return { status: 200, data: { content: h.settingsContent, version: 1 } };
      if (String(url).endsWith('/v1/account/encryption/currentness')) return { status: 200, data: h.currentness };
      throw new Error('Unexpected requester HTTP read');
    });
    const receiptRequests: Parameters<typeof axios.request>[0][] = [];
    vi.spyOn(axios, 'request').mockImplementation(async request => {
      receiptRequests.push(request);
      return { status: 404, data: {} };
    });
    let current = true;
    const signedFields = (packet: typeof h.packet) => ({
      authorizationToken: packet.externalActionExecution.authorization.token,
      requesterAccountContext: packet.externalActionExecution.authorization.requesterAccountContext,
      target: packet.externalActionExecution.target,
      effectActionId: packet.externalActionExecution.effectActionId,
      installationId: packet.externalActionExecution.installationId,
      deploymentChildRouting: packet.externalActionExecution.deploymentChildRouting,
      reviewedChild: packet.externalActionExecution.reviewedChild,
      event: SOCKET_RPC_EVENTS.CALL, method: packet.method, requestId: packet.requestId, params: packet.params,
    } as const);
    // The test transport substitutes Home's database lookup, with the real
    // installation signature and exact request-digest verification at ingress.
    const rpc = new RpcHandlerManager({ scopePrefix: 'receiver', localMachineId: 'receiver',
      ...h.receiverEncryption, logger: () => {},
      authorizeRequest: async ({ workspaceSyncSourceExecution }) => {
        const packet = workspaceSyncSourceExecution as typeof h.packet | undefined;
        return current && packet && computeExternalActionRequestEnvelopeDigestV1(packet.originalActionEnvelope) === h.root.binding.requestEnvelopeDigest
          && verifyExternalActionMachineRpcRequestV1({ ...signedFields(packet), publicKey: h.controller.publicKey,
            signature: packet.externalActionExecution.machineSignature })
          ? { ok: true } : { ok: false, error: 'forbidden', errorCode: RPC_ERROR_CODES.FORBIDDEN };
      },
      prepareRequesterAccountContext: () => h.prepare(),
    });
    registerDaemonDeploymentChildRpcHandler(rpc, {
      machineId: h.job.machineId,
      resolveRequesterIdentity: async () => ({ kind: 'unknown', reason: 'requester_authority_unavailable' }),
      resolveRequesterRuntime: ingress => resolveAdmittedRequesterAccountReadRuntime({ ingress,
        machineId: h.job.machineId, serverId: h.profileId, installationId: h.installed.installationId,
        isInstalledCurrent: () => current }),
      resolveInstalledRuntime: async () => ({ serverId: h.profileId, machineId: h.job.machineId,
        accountId: 'receiver-owner', credentials: h.ann, serverHttpBaseUrl: h.serverHttpBaseUrl,
        isCurrent: async () => current }),
      acquirePluginRuntimeRegistryLease: async () => { throw new Error('A missing receipt cannot start native work'); },
    });
    const request = { method: h.packet.method, requestId: 'rpc_independent_home_relay_id', params: h.packet.params,
      originalActionEnvelope: h.envelope, workspaceSyncSourceExecution: h.packet,
      callerInputAuthorization: h.sealed, callerAuthority: 'present_user' as const,
      machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'receiver-owner', machineId: 'receiver',
        installationId: 'receiver-installation', role: 'use' as const, encryptionMode: 'e2ee' as const } };
    const run = async (value: typeof request) => {
      const result = await rpc.handleRequest(value, undefined, 'authenticated_home_socket');
      return typeof result === 'string' ? socketRpcCodec.decodeResult(h.receiverContent,
        { ok: true, result }, '71'.repeat(16)) : result;
    };
    // The real Deploy handler reaches its exact signed receipt read. The
    // simulated Home has no receipt, so no native effect may start.
    const result = await run(request);
    expect(requesterReads.mock.calls.some(([url]) => String(url).endsWith('/v2/account/settings'))).toBe(false);
    expect(receiptRequests.map(request => request.url)).toEqual([
      `${h.serverHttpBaseUrl}/v1/deployments/receipts/deployment?serverId=${input.serverId}&environmentId=${input.environmentId}`,
      `${h.serverHttpBaseUrl}/v1/deployments/environments/${input.environmentId}?serverId=${input.serverId}`,
    ]);
    for (const request of receiptRequests) {
      const address = new URL(request.url!);
      const headers = new AxiosHeaders(Object.fromEntries(Object.entries(request.headers ?? {})));
      const packed = headers.get(EXTERNAL_ACTION_DEPLOYMENT_CHILD_EXECUTION_HEADER);
      const signature = headers.get(EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER);
      if (typeof packed !== 'string' || typeof signature !== 'string') throw new Error('Missing signed Deploy read');
      const proof = decodeDeploymentChildExecutionV1(packed, h.root.token);
      if (!proof) throw new Error('Invalid signed Deploy read');
      expect(proof).toEqual(createDeploymentChildExecutionProofV1(h.packet));
      expect(proof.externalActionExecution.authorization).not.toHaveProperty('invocationTransportKey');
      expect(verifyExternalActionMachineRequestV1({ authorizationToken: h.root.token,
        effectActionId: h.job.actionId, target: h.root.binding.target, installationId: h.installed.installationId,
        requestId: h.root.binding.requestId, deploymentChildExecution: proof, method: 'GET',
        path: address.pathname + address.search, publicKey: h.receiver.publicKey, signature })).toBe(true);
    }
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_action' });
    const changed = await socketRpcCodec.encodeParams(h.receiverContent, { ...h.job, actionOperationId: 'other' },
      { method: h.packet.method, callId: '71'.repeat(16) });
    const alteredParams = StrictJsonValueSchema.parse(changed);
    for (const invalid of [
      { ...request, workspaceSyncSourceExecution: { ...h.packet, externalActionExecution: { ...h.packet.externalActionExecution,
        machineSignature: signExternalActionMachineRpcRequestV1({ ...signedFields(h.packet), privateKey: h.receiver.secretKey }) } } },
      { ...request, params: alteredParams, workspaceSyncSourceExecution: { ...h.packet, params: alteredParams } },
      { ...request, machineAdmission: { ...request.machineAdmission, actorAccountId: 'other-person' } },
      { ...request, machineAdmission: { ...request.machineAdmission, installationId: 'retired' } },
      { ...request, originalActionEnvelope: { ...h.envelope, requestId: 'other-root' },
        workspaceSyncSourceExecution: { ...h.packet, originalActionEnvelope: { ...h.envelope, requestId: 'other-root' } } },
    ]) expect(await run(invalid)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    current = false;
    expect(await run(request)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    expect(receiptRequests).toHaveLength(2);
  } finally { await channel.close(); vi.restoreAllMocks(); }
});

it('preserves signed Workflow Role writes without admitting report-copy configuration transport', async () => {
  const rpc = new RpcHandlerManager({ scopePrefix: 'lead', localMachineId: 'run-machine', encryptionMode: 'plain', logger: () => {},
    // Home signature validation is the network boundary; local method/target admission stays real.
    authorizeRequest: async () => ({ ok: true }) });
  const roleWrite = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-verified-workflow', binding: {
    accountId: 'owner', custodianAccountId: 'owner', authentication: { kind: 'account', tokenEpoch: 0 },
    accountEncryptionMode: 'plain', serverIdentityId: 'home', machineId: 'run-machine', installationId: 'installed',
    actionId: 'session.role.set', requestId: 'workflow-role-write', requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'session', sessionId: 'lead' }, workflowActionOrigin: {
      runId: 'workflow', requestId: 'workflow-role-write', sessionAuthority: {
        authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
        runDepth: 0, runOriginSessionId: 'lead', directory: '/repo', workspaceWrites: 'allow',
      },
    },
  } });
  rpc.registerHandler('session.role.set', (_input, context) => ({ actionId: context?.callerInputAuthorization?.binding.actionId }));
  let copied = false;
  rpc.registerHandler(SESSION_RPC_METHODS.SESSION_ROLES_CONFIGURATION_SET, () => { copied = true; return { updated: true }; });
  const request = { method: 'lead:session.role.set', params: { sessionId: 'lead', roleId: 'builder' },
    callerAuthority: 'account_automation' as const, callerInputAuthorization: roleWrite };
  expect(await rpc.handleRequest(request)).toEqual({ actionId: 'session.role.set' });
  expect(await rpc.handleRequest({ ...request, method: 'other:session.role.set' }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  const copy = ExternalActionExecutionAuthorizationV1Schema.parse({ ...roleWrite,
    binding: { ...roleWrite.binding, actionId: 'session.roles.apply_to_reports' } });
  expect(await rpc.handleRequest({ ...request, method: `lead:${SESSION_RPC_METHODS.SESSION_ROLES_CONFIGURATION_SET}`,
    callerInputAuthorization: copy })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  expect(copied).toBe(false);
});

it.each(['account', 'terminal'] as const)('admits only the closed finite archive phase under the verified receiver signer without opening %s requester custody at the holder', async kind => {
  const job = DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: 'deployments.deploy',
    machineId: 'receiver', installationId: 'receiver-install', phase: 'activate', deploymentId: 'deployment',
    selectedDeploymentId: 'deployment', actionOperationId: 'operation',
    input: { serverId: 'home', environmentId: 'environment', targetLinkId: 'link', expectedRevision: 1,
      expectedTargetLinkRevision: 1, requestKey: 'request', contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 } });
  const h = await createDeploymentChildRequesterHarness({ encryptionMode: 'plain', job,
    receivingIdentity: { machineId: 'receiver', installationId: 'receiver-install', homeIdentityId: 'home' } });
  // Home may admit either root authentication kind; its finite-child authority
  // comes from the real deployment authorization producer.
  const root = ExternalActionExecutionAuthorizationV1Schema.parse({ ...h.root,
    binding: { ...h.root.binding, authentication: { kind, tokenEpoch: 1 } } });
  const proof = createDeploymentChildExecutionProofV1({ ...h.packet,
    externalActionExecution: { ...h.packet.externalActionExecution, authorization: root } },
    { environmentId: 'environment', deploymentId: 'deployment', holderMachineId: 'holder', holderInstallationId: 'holder-install' });
  const method = `holder:${RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD}`;
  const params = { source: { rootPath: '/archive', path: '/archive/image.tar' } };
  let current = true;
  const rpc = new RpcHandlerManager({ scopePrefix: 'holder', localMachineId: 'holder', encryptionMode: 'plain', logger: () => {},
    // Home is the network boundary; real local wire parsing and authority matching remain intact.
    authorizeRequest: async () => current ? { ok: true } : { ok: false, error: 'forbidden', errorCode: RPC_ERROR_CODES.FORBIDDEN } });
  rpc.registerHandler(RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD, async (_input, context) => ({
    rootAccount: context?.callerInputAuthorization?.binding.accountId,
    actorAccount: context?.machineAdmission?.actorAccountId,
    current: await context?.verifyMachineAdmissionCurrent?.(),
  }));
  const request = { method, params, callerAuthority: 'account_automation' as const, callerInputAuthorization: root,
    machineAdmission: { actorAccountId: 'receiver-ann', custodianAccountId: 'holder-owner', machineId: 'holder',
      installationId: 'holder-install', role: 'use' as const, encryptionMode: 'plain' as const },
    workspaceSyncSourceExecution: { method, requestId: 'download-request', params, externalActionExecution: { v: 1 as const,
      authorization: root, effectActionId: 'daemon.filesystem.download' as const, target: root.binding.target,
      installationId: 'receiver-install', machineSignature: 'a'.repeat(86), deploymentChildExecution: proof } } };
  expect(await rpc.handleRequest(request)).toMatchObject({ rootAccount: 'bob', actorAccount: 'receiver-ann', current: true });
  current = false;
  expect(await rpc.handleRequest(request)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  current = true;
  expect(await rpc.handleRequest({ ...request, method: `holder:${RPC_METHODS.DAEMON_TERMINAL_LIST}` }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
});

it('admits the receiver archive download whose parent proof still carries the receiver-sealed requester box', async () => {
  const job = DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: 'deployments.deploy',
    machineId: 'receiver', installationId: 'receiver-install', phase: 'activate', deploymentId: 'deployment',
    selectedDeploymentId: 'deployment', actionOperationId: 'operation',
    input: { serverId: 'home', environmentId: 'environment', targetLinkId: 'link', expectedRevision: 1,
      expectedTargetLinkRevision: 1, requestKey: 'request', contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 } });
  const h = await createDeploymentChildRequesterHarness({ encryptionMode: 'plain', job,
    receivingIdentity: { machineId: 'receiver', installationId: 'receiver-install', homeIdentityId: 'home' } });
  // The controller-signed child packet carries the box sealed to the receiver; the
  // receiver opens it and signs its download with the box-free admitted root.
  expect(h.packet.externalActionExecution.authorization.requesterAccountContext).toBeDefined();
  const { requesterAccountContext: _box, ...admittedRoot } = h.packet.externalActionExecution.authorization;
  const root = ExternalActionExecutionAuthorizationV1Schema.parse(admittedRoot);
  const proof = createDeploymentChildExecutionProofV1(h.packet,
    { environmentId: 'environment', deploymentId: 'deployment', holderMachineId: 'holder', holderInstallationId: 'holder-install' });
  const method = `holder:${RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD}`;
  const params = { source: { rootPath: '/archive', path: '/archive/image.tar' } };
  const rpc = new RpcHandlerManager({ scopePrefix: 'holder', localMachineId: 'holder', encryptionMode: 'plain', logger: () => {},
    // Home is the network boundary; real local wire parsing and authority matching remain intact.
    authorizeRequest: async () => ({ ok: true }) });
  rpc.registerHandler(RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD, async (_input, context) => ({
    rootAccount: context?.callerInputAuthorization?.binding.accountId }));
  const request = { method, params, callerAuthority: 'account_automation' as const, callerInputAuthorization: root,
    machineAdmission: { actorAccountId: 'receiver-ann', custodianAccountId: 'holder-owner', machineId: 'holder',
      installationId: 'holder-install', role: 'use' as const, encryptionMode: 'plain' as const },
    workspaceSyncSourceExecution: { method, requestId: 'download-request', params, externalActionExecution: { v: 1 as const,
      authorization: root, effectActionId: 'daemon.filesystem.download' as const, target: root.binding.target,
      installationId: 'receiver-install', machineSignature: 'a'.repeat(86), deploymentChildExecution: proof } } };
  expect(await rpc.handleRequest(request)).toMatchObject({ rootAccount: root.binding.accountId });
  // The same sealed parent proof admits no other root, binding, receiver or Account.
  const attempt = async (presented: typeof root, installationId = 'receiver-install') => await rpc.handleRequest({
    ...request, callerInputAuthorization: presented,
    workspaceSyncSourceExecution: { ...request.workspaceSyncSourceExecution, externalActionExecution: {
      ...request.workspaceSyncSourceExecution.externalActionExecution, authorization: presented, installationId } } });
  const refused = { errorCode: RPC_ERROR_CODES.FORBIDDEN };
  expect(await attempt(ExternalActionExecutionAuthorizationV1Schema.parse({ ...root, token: 'other-root' })))
    .toMatchObject(refused);
  expect(await attempt(ExternalActionExecutionAuthorizationV1Schema.parse({ ...root,
    binding: { ...root.binding, requestId: 'other-request' } }))).toMatchObject(refused);
  expect(await attempt(root, 'other-receiver-install')).toMatchObject(refused);
  expect(await attempt(ExternalActionExecutionAuthorizationV1Schema.parse({ ...root,
    binding: { ...root.binding, accountId: 'other-account' } }))).toMatchObject(refused);
});

it('runs the joining member archive download under the deploy admission without a filesystem Ask', async () => {
  const install = { machineId: 'joining', installationId: 'joining-install', homeIdentityId: 'home' };
  const job = DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: 'deployments.deploy',
    machineId: install.machineId, installationId: install.installationId, phase: 'restore', deploymentId: 'candidate',
    selectedDeploymentId: 'serving', actionOperationId: 'rollout',
    input: { serverId: 'home', environmentId: 'environment', targetLinkId: 'link', expectedRevision: 1,
      expectedTargetLinkRevision: 1, requestKey: 'candidate', contentArtifactId: 'candidate-content',
      contentHeaderVersion: 1, contentBodyVersion: 1 } });
  const h = await createDeploymentChildRequesterHarness({ encryptionMode: 'plain', job, receivingIdentity: install });
  const actionId = 'daemon.filesystem.download';
  const method = `holder:${RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD}`;
  const input = { rootPath: '/archive', path: '/archive/serving.tar', destination: { destinationId: 'archive-destination' },
    asZip: false, format: 'entry_tree' as const };
  const params = StrictJsonValueSchema.parse(createTargetedActionRpcRequestV1(input, { kind: 'machine', machineId: 'holder' }));
  const manifestHash = `sha256:${'1'.repeat(64)}`;
  const receipt = { success: true, status: 'accepted', operationId: 'archive-operation', destinationId: 'archive-destination',
    prepared: { transferId: 'archive-transfer', name: 'serving.tar', sizeBytes: 42, manifestHash, expiresAt: 1,
      endpointCandidates: [] },
    entryTree: { operationId: 'archive-operation', expectation: { kind: 'file', digest: '1'.repeat(40), executable: false, size: 42 },
      blobs: [{ transferId: 'archive-transfer', sizeBytes: 42, manifestHash }] } };
  const filesystemActionExecute = vi.fn(async () => receipt);
  const approvalsCreate = vi.fn(async () => { throw new Error('Unexpected filesystem Ask'); });
  const rpc = new RpcHandlerManager({ scopePrefix: 'holder', localMachineId: 'holder', encryptionMode: 'plain', logger: () => {},
    // Authenticated Home and native byte transfer are the system boundaries.
    authorizeRequest: async () => ({ ok: true }) });
  registerActionSpecRpcHandlers({ rpcHandlerManager: rpc, actionIds: [actionId], targetMachineId: 'holder',
    defaultMachineTarget: true, actionExecutor: createActionExecutor({ ...createUnavailableActionTransportDeps(),
      filesystemActionExecute, approvalsCreate,
      actionAutomations: createActionAutomationHttpPortV1({ accountId: 'bob', request: async () => ({ v: 1, rows: [] }) }),
    }) });
  const request = { method, params, callerAuthority: 'account_automation' as const,
    machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'bob', machineId: 'holder',
      installationId: 'holder-install', role: 'use' as const, encryptionMode: 'plain' as const } };
  const send = async (root: typeof h.root, includeParent = true) => {
    const requestId = 'archive-download';
    const externalActionExecution = createExternalActionMachineRpcExecution({
      context: { externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target },
      effectActionId: actionId, installationId: install.installationId, method, requestId, params, privateKey: h.receiver.secretKey,
      ...(includeParent ? { deploymentChildExecution: h.packet, deploymentArchiveOrigin: { environmentId: 'environment',
        deploymentId: 'serving', holderMachineId: 'holder', holderInstallationId: 'holder-install' } } : {}),
    });
    if (!externalActionExecution) throw new Error('Missing signed archive download');
    return await rpc.handleRequest({ ...request, callerInputAuthorization: root,
      workspaceSyncSourceExecution: { method, requestId, params, externalActionExecution } });
  };
  expect(await send(h.root, false)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  for (const wrongBinding of [{ accountId: 'other-account' }, { requestId: 'different-deploy' }]) {
    expect(await send({ ...h.root, binding: { ...h.root.binding, ...wrongBinding } }))
      .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  }
  expect(filesystemActionExecute).not.toHaveBeenCalled();
  expect(await send(h.root)).toEqual(receipt);
  expect(filesystemActionExecute).toHaveBeenCalledOnce();
  expect(approvalsCreate).not.toHaveBeenCalled();
});

it.each(['account', 'terminal'] as const)('preserves the %s root authority when admitting exact-machine terminal observation', async kind => {
  const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'verified-home-root', binding: {
    accountId: 'actor', custodianAccountId: 'owner', authentication: { kind, tokenEpoch: 1 },
    accountEncryptionMode: 'plain', serverIdentityId: 'home', machineId: 'machine', installationId: 'installation',
    actionId: 'machines.terminal.list', requestId: 'original-request', requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'machine', machineId: 'machine' },
  } });
  const authority = kind === 'account' ? 'present_user' as const : 'account_automation' as const;
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine', localMachineId: 'machine', encryptionMode: 'plain', logger: () => {},
    // Authenticated Home admission is the network boundary; local matching stays real.
    authorizeRequest: async () => ({ ok: true }) });
  rpc.registerHandler(RPC_METHODS.DAEMON_TERMINAL_LIST, (_input, context) => ({ authority: context?.callerAuthority, terminals: [] }));
  const request = { method: `machine:${RPC_METHODS.DAEMON_TERMINAL_LIST}`, params: {},
    callerAuthority: authority, callerInputAuthorization: root,
    machineAdmission: { actorAccountId: 'actor', custodianAccountId: 'owner', machineId: 'machine',
      installationId: 'installation', role: 'manage' as const, encryptionMode: 'plain' as const } };
  expect(await rpc.handleRequest(request)).toMatchObject({ authority, terminals: [] });
  expect(await rpc.handleRequest({ ...request, callerAuthority: kind === 'account' ? 'account_automation' : 'present_user' }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  expect(await rpc.handleRequest({ ...request, machineAdmission: { ...request.machineAdmission, installationId: 'replaced' } }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
});

it.each([
  ['review.start', RPC_METHODS.SCM_DIFF_SUMMARY_CAPTURE],
  ['review.start', RPC_METHODS.SCM_STATUS_SNAPSHOT],
  ['review.prepare_round', RPC_METHODS.SCM_DIFF_SUMMARY_CAPTURE],
  ['review.new_round', RPC_METHODS.SCM_DIFF_SUMMARY_CAPTURE],
  ['review.new_round', RPC_METHODS.SCM_STATUS_SNAPSHOT],
] as const)('admits the Home-bound %s SCM preparation child at its installed Machine (%s)', async (actionId, method) => {
  const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-verified-review', binding: {
    accountId: 'owner', custodianAccountId: 'owner', authentication: { kind: 'terminal', tokenEpoch: 0 },
    accountEncryptionMode: 'e2ee', serverIdentityId: 'home', machineId: 'machine', installationId: 'installed',
    actionId, requestId: 'review-request', requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'machine', machineId: 'machine' },
  } });
  let homeAdmits = true;
  let effects = 0;
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine', localMachineId: 'machine', encryptionMode: 'plain', logger: () => {},
    // Home verifies the signed root and exact encrypted child; local target/authority matching stays real.
    authorizeRequest: async () => homeAdmits ? { ok: true } : { ok: false, error: 'forbidden', errorCode: RPC_ERROR_CODES.FORBIDDEN } });
  rpc.registerHandler(method, (_input, context) => {
    effects += 1;
    return { captured: true, rootActionId: context?.callerInputAuthorization?.binding.actionId };
  });
  const request = { method: `machine:${method}`, params: { cwd: '/owned-repository', source: { kind: 'workingTree' } },
    callerAuthority: 'account_automation' as const, callerInputAuthorization: root,
    machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'machine',
      installationId: 'installed', role: 'manage' as const, encryptionMode: 'e2ee' as const } };
  expect(await rpc.handleRequest(request)).toEqual({ captured: true, rootActionId: actionId });
  for (const refused of [
    { ...request, callerAuthority: 'present_user' as const },
    { ...request, method: `other:${method}` },
    { ...request, machineAdmission: { ...request.machineAdmission, installationId: 'retired' } },
    { ...request, machineAdmission: { ...request.machineAdmission, actorAccountId: 'another-person' } },
    { ...request, callerInputAuthorization: { ...root, binding: { ...root.binding, actionId: 'review.settle_round' } } },
    { ...request, callerInputAuthorization: { ...root, binding: { ...root.binding, actionId: 'execution.run.action' } } },
    { ...request, method: `machine:${RPC_METHODS.SCM_DIFF_SUMMARY_RESULT_READ}` },
  ]) expect(await rpc.handleRequest(refused)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN, effectAttempted: false });
  if (method === RPC_METHODS.SCM_STATUS_SNAPSHOT) {
    expect(await rpc.handleRequest({ ...request,
      callerInputAuthorization: { ...root, binding: { ...root.binding, actionId: 'review.prepare_round' } },
    })).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN, effectAttempted: false });
  }
  homeAdmits = false;
  expect(await rpc.handleRequest(request)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN, effectAttempted: false });
  expect(effects).toBe(1);
});

it('admits a Backup receiver Setup child only on the Manage receiver its root review named', async () => {
  const homeId = 'srv_backup_home';
  const target = { kind: 'machine' as const, machineId: 'source' };
  const rootInput = { serverId: homeId, environmentId: 'environment', expectedRevision: 3, intent: 'test' as const,
    destinationSetup: { kind: 'anotherMachine' as const, machineId: 'receiver', expectedInstallationId: 'receiver-installation', receiverInputs: {} },
    configuration: { configRevision: 1, destinationRef: { pluginId: 'happier.backup.local', localId: 'open' }, occurrenceId: 'destination',
      config: { path: '/private/repository' }, credentialBindings: [],
      sources: [{ kind: 'dump' as const, sourceId: 'database', service: 'postgres', consistency: 'logical' as const }],
      ownership: { environmentId: 'environment', prefix: 'owner-prefix' }, retention: { kind: 'keepEverything' as const } } };
  const envelope = { v: 1 as const, requestId: 'backup-configure', target, input: rootInput };
  const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-verified-backup', binding: {
    accountId: 'person', custodianAccountId: 'person', authentication: { kind: 'account', tokenEpoch: 1 },
    accountEncryptionMode: 'plain', serverIdentityId: homeId, machineId: 'source', installationId: 'source-installation',
    actionId: 'deployments.backups.configure', requestId: envelope.requestId, target, environmentId: 'environment',
    deploymentNativeAdmission: projectDeploymentNativeAdmissionV1('deployments.backups.configure', rootInput),
    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
  } });
  const plan = (machineId: string): JsonValue => ({ homeId, machineId });
  const reviewedChild = (params: JsonValue) => ({ actionId: 'machines.setup.plan' as const, role: BACKUP_RECEIVER_SETUP_CHILDREN_V1.plan.role,
    inputDigest: computeActionInputApprovalDigestV1('machines.setup.plan', params) });
  let effects = 0;
  const logs: string[] = [];
  const receiver = (machineId: string) => {
    const rpc = new RpcHandlerManager({ scopePrefix: machineId, localMachineId: machineId, encryptionMode: 'plain',
      logger: (...entry: unknown[]) => { logs.push(JSON.stringify(entry)); },
      // Home verified the source signature and Manage on this Machine; local child matching stays real.
      authorizeRequest: async () => ({ ok: true }) });
    rpc.registerHandler(RPC_METHODS.MACHINE_SETUP_PLAN, () => { effects += 1; return { planned: true }; });
    return rpc;
  };
  const request = (machineId: string, params: JsonValue = plan(machineId), child = reviewedChild(params), role: 'manage' | 'use' = 'manage') => {
    const method = `${machineId}:${RPC_METHODS.MACHINE_SETUP_PLAN}`;
    return { method, requestId: 'receiver-plan', params, originalActionEnvelope: envelope,
      workspaceSyncSourceExecution: { method, requestId: 'receiver-plan', params, originalActionEnvelope: envelope,
        externalActionExecution: { v: 1 as const, authorization: root, effectActionId: 'machines.setup.plan', target,
          installationId: 'source-installation', reviewedChild: child, machineSignature: 'A'.repeat(86) } },
      callerInputAuthorization: root, callerAuthority: 'account_automation' as const,
      machineAdmission: { actorAccountId: 'person', custodianAccountId: 'bob', machineId,
        installationId: `${machineId}-installation`, role, encryptionMode: 'plain' as const } };
  };
  const admitted = await receiver('receiver').handleRequest(request('receiver'));
  expect(admitted, logs.join('\n')).toEqual({ planned: true });
  for (const refused of [
    // A receiver shared only for Use, a Machine the review did not name, and a changed operand.
    request('receiver', plan('receiver'), reviewedChild(plan('receiver')), 'use'),
    { ...request('receiver', { homeId, machineId: 'receiver', mode: 'effects' }, reviewedChild(plan('receiver'))) },
  ]) expect(await receiver('receiver').handleRequest(refused)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  expect(await receiver('elsewhere').handleRequest(request('elsewhere'))).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
  // Anybody can seal to a computer's public key, so the box of a built image carries no other work.
  const { installed, packet } = await createDeploymentChildRequesterHarness({ encryptionMode: 'plain' });
  const image = createDeploymentChildExecutionProofV1(packet, { environmentId: 'environment', deploymentId: 'deployment',
    holderMachineId: 'receiver', holderInstallationId: installed.installationId });
  const setup = request('receiver');
  const params = StrictJsonValueSchema.parse(await socketRpcCodec.encodeParams(createWorkspaceSyncTargetContent({ method: setup.method, routing: image,
    destination: { machineId: 'receiver', installationId: installed.installationId, installationPublicKey: installed.publicKey } }),
  plan('receiver'), { method: setup.method, callId: '72'.repeat(16) }));
  expect(await receiver('receiver').handleRequest({ ...setup, params, workspaceSyncSourceExecution: {
    ...setup.workspaceSyncSourceExecution, params, externalActionExecution: {
      ...setup.workspaceSyncSourceExecution.externalActionExecution, deploymentChildExecution: image } } }))
    .toMatchObject({ errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
  expect(effects).toBe(1);
});

it.each(['plain', 'e2ee'] as const)(
  'admits an automatic rollout-recovery rollback child under a deployments.deploy root only with its reviewed recovery proof (%s)', async mode => {
    const channel = await createRequesterCurrentnessSocketHarness();
    try {
      const requestKey = `${DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1}:failed`;
      const h = await createDeploymentChildRequesterHarness({ encryptionMode: mode,
        // An encrypted Account reaches another person's computer only sealed to it.
        ...(mode === 'e2ee' ? { switchedRoot: true as const } : {}),
        rootActionId: 'deployments.deploy',
        rootInput: { serverId: 'srv_archive_home', environmentId: 'environment', targetLinkId: 'link',
          expectedRevision: 1, expectedTargetLinkRevision: 1, requestKey: 'deploy-1',
          contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 },
        reviewedChild: { actionId: 'deployments.rollback', role: DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1,
          input: { serverId: 'srv_archive_home', environmentId: 'environment', deploymentId: 'predecessor', requestKey } },
        job: DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: 'deployments.rollback',
          machineId: 'receiver', installationId: 'receiver-installation', phase: 'activate', deploymentId: 'recovery',
          selectedDeploymentId: 'predecessor', actionOperationId: 'recovery-operation', input: {
            serverId: 'srv_archive_home', environmentId: 'environment', deploymentId: 'predecessor', targetLinkId: 'link',
            expectedRevision: 2, expectedTargetLinkRevision: 1, requestKey,
            contentArtifactId: 'recovery-content', contentHeaderVersion: 1, contentBodyVersion: 1 } }) });
      // Profile, Settings and their push transport are genuine Home boundaries.
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        if (String(url).endsWith('/v1/account/profile')) return { status: 200, data: { id: 'bob' } };
        if (String(url).endsWith('/v2/account/settings')) return { status: 200, data: { content: h.settingsContent, version: 1 } };
        if (String(url).endsWith('/v1/account/encryption/currentness')) return { status: 200, data: h.currentness };
        throw new Error('Unexpected requester HTTP read');
      });
      let effects = 0;
      const logs: string[] = [];
      const rpc = new RpcHandlerManager({ scopePrefix: 'receiver', localMachineId: 'receiver', ...h.receiverEncryption,
        logger: (...entry: unknown[]) => { logs.push(JSON.stringify(entry)); },
        // Home's database lookup is substituted. An encrypted root stays closed here, so its reviewed proof
        // holds by the controller's signature; a plain root is compared again by the receiver itself.
        authorizeRequest: async ({ workspaceSyncSourceExecution }) => {
          const packet = workspaceSyncSourceExecution as typeof h.packet | undefined;
          if (mode === 'plain') return { ok: true };
          const execution = packet?.externalActionExecution;
          return packet && execution && verifyExternalActionMachineRpcRequestV1({
            authorizationToken: execution.authorization.token, requesterAccountContext: execution.authorization.requesterAccountContext,
            target: execution.target, effectActionId: execution.effectActionId, installationId: execution.installationId,
            deploymentChildRouting: execution.deploymentChildRouting, reviewedChild: execution.reviewedChild,
            event: SOCKET_RPC_EVENTS.CALL, method: packet.method, requestId: packet.requestId, params: packet.params,
            publicKey: h.controller.publicKey, signature: execution.machineSignature })
            ? { ok: true } : { ok: false, error: 'forbidden', errorCode: RPC_ERROR_CODES.FORBIDDEN };
        }, prepareRequesterAccountContext: () => h.prepare() });
      rpc.registerHandler(RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, input => {
        effects += 1;
        return { selectedDeploymentId: DeploymentChildRpcV1Schema.parse(input).kind === 'member' ? 'predecessor' : null };
      });
      const request = { method: h.packet.method, requestId: 'rpc_independent_home_relay_id', params: h.packet.params,
        originalActionEnvelope: h.envelope, workspaceSyncSourceExecution: h.packet,
        callerInputAuthorization: h.sealed, callerAuthority: 'account_automation' as const,
        machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'receiver-owner', machineId: 'receiver',
          installationId: 'receiver-installation', role: 'use' as const, encryptionMode: mode } };
      const run = async (packet: typeof request) => {
        const response = await rpc.handleRequest(packet, undefined, 'authenticated_home_socket');
        return typeof response === 'string' ? socketRpcCodec.decodeResult(h.receiverContent,
          { ok: true, result: response }, '71'.repeat(16)) : response;
      };
      expect(await run(request), logs.join('\n')).toEqual({ selectedDeploymentId: 'predecessor' });
      const validReviewedChild = h.packet.externalActionExecution.reviewedChild!;
      const withReviewedChild = (reviewedChild: typeof validReviewedChild | undefined) => ({
        ...request,
        workspaceSyncSourceExecution: { ...h.packet, externalActionExecution: {
          ...h.packet.externalActionExecution, reviewedChild } },
      });
      for (const refused of [
        withReviewedChild(undefined),
        withReviewedChild({ ...validReviewedChild, environmentId: 'other-environment' }),
        withReviewedChild({ ...validReviewedChild, role: 'template.deploy' }),
        withReviewedChild({ ...validReviewedChild, inputDigest: 'A'.repeat(43) }),
      ]) expect(await run(refused)).toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(effects).toBe(1);
    } finally { await channel.close(); vi.restoreAllMocks(); }
  });
