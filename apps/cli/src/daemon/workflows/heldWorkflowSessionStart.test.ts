import { CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, type AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { projectRequesterRolesV1 } from '@happier-dev/protocol/prompts/roles/requesterRolesV1';
import { AcpCatalogDefinitionV1Schema } from '@happier-dev/protocol/acp/catalog/catalogSchemasV1';
import { readRestrictedSessionBirthCarrier } from '@/daemon/sessionEncryption/restrictedSessionBirthCarrier';
import { readBroughtPromptSources } from '@/daemon/agentRuntime/readAdmittedSessionPromptSources';
import { randomBytes as nodeRandomBytes } from 'node:crypto';
import axios, { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, afterEach, describe, expect, it, vi, onTestFinished } from 'vitest';
import { z } from 'zod';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2, deriveWorkflowQuestionDataKeyV1, deriveWorkflowRunQuestionKeyV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { deriveAccountMlDsa65PublicKey } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { sealRetainedArmedWorkflowV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { createSessionOwnerMetadataV1, SessionOwnerMetadataEnvelopeV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { SessionSpawnNewInputV2Schema, projectSessionSpawnNewActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } from '@happier-dev/protocol';
import { projectVerifiedOtherResourceRecipientV1, sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { openMachineSessionSecretGrantV1, SessionSecretGrantRequestV1Schema, type SessionSecretGrantRequestV1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import { digestScopedSessionKey } from '@happier-dev/protocol/crypto/scopedSessionKeyDigestV1';
import { sealAdmittedMachineInstallationDataKeyEnvelopeV1 } from '@happier-dev/protocol/machines/identity/machineInstallationDataKeyV1';
import { openWorkflowStepSessionOwnerFactsV1 } from '@happier-dev/protocol/workflows/workflowStepSessionV1';

import { AUTOMATION_ACTION_ADMIT_HTTP_PATH_V1, AutomationActionAdmitResultV1Schema } from '@happier-dev/protocol/automations/automationActionOccurrenceV1';
import { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, ActionAutomationIndexV1Schema, OpenedActionTriggerV1Schema } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { openWorkflowProgressStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1, sealWorkflowAcceptedSnapshotStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1, type WorkflowDefinitionV1 } from '@happier-dev/protocol';
import { WorkflowAcceptedSnapshotV1Schema } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import type { ConnectedServiceBindingsV2 } from '@happier-dev/protocol/connect/connected-service-bindings';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { SessionCreationTargetPreparationRequestV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationTargetPreparationV1';

import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { createRequesterAccountOperationContext } from '@/daemon/externalActions/executionAdmission';
import { prepareSessionCreationTarget } from '@/session/creation/prepareSessionCreationTarget';
import { getSharedBlockingApprovalCoordinator } from '@happier-dev/protocol/actions/blockingApprovalCoordinator';
import * as accountChanges from '@/api/observeAccountChanges';
import { decryptWithDataKey } from '@/api/encryption';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { createCliApprovalsArtifactStore } from '@/session/actions/approvals/artifactStore';
import { WorkflowRunSummaryV1Schema } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { WorkflowRunRecipientCensusResponseV1Schema } from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import { createArtifactOwnerRecipientFixture, createKeepingArtifactHome } from '@/api/artifacts/accountArtifactStore.testkit';
import { openServedSessionDataEncryptionKey } from '@/api/client/openSessionDataEncryptionKey';
import { createSessionDataKeyCipher } from '@/api/encryption';
import { openResourceDataKeyEnvelope } from '@/api/encryption/resourceDataKey';
import { configuration } from '@/configuration';
import { createWithheldRequesterAccountSettings, rememberRequesterActionChoices } from '@/settings/accountSettings/withheldRequesterAccountSettings';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { getResolvedContributionRegistry } from '@/plugins/projection/registry/builtIn/snapshot';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { resolveExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { AutomationRunCauseSchema } from '@happier-dev/protocol';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, ProviderConnectionsCatalogV1Schema } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { SessionModelSelectionV2Schema, type SessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { readRunProvidersV1 } from '@happier-dev/protocol/workflows/workflowRunProvidersV1';
import { readOrCreateInstallationIdentity, readOrCreateInstallationXWingSeed } from '@/daemon/identity/store';
import { commitDaemonLaunchSession } from '@/daemon/spawn/commitDaemonLaunchSession';
import { readKeptScopedSession, removeSessionMarker, writeSessionMarker } from '@/daemon/sessionRegistry';
import { mintSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { withRestrictedMachineStartupClient } from '@/daemon/testkit/restrictedMachineStartup.testkit';
import { bindHeldWorkflowRun, type StoredCredentials } from '@/persistence';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { RestrictedStartLaunchProfileV1Schema } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import { projectArmedWorkflowLaunchFactsV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { createAccountEncryptionCurrentnessFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';

import { createProductionDaemonWorkflowRuntime } from './daemonRuntime';
import { createPlainWorkflowRunKeyCensusFixture, createWorkflowRunStorageTestkit, type WorkflowRunStorageTestkitOperation } from './workflowRunStorage.testkit';
import { prepareHeldWorkflowSessionStart } from './heldWorkflowSessionStart';
import { isAcceptedWorkflowStep } from './heldWorkflowStepSession';
import { createWorkflowInvocationRecoveryObserver, resolveWorkflowAuthorizedSession } from './invocationRecoveryObserver';
import { bindRestrictedStartToCredentials } from './restrictedWorkflowRunClaimPlaintext';
import { runRetainedArmedWorkflow } from './retainedArmedWorkflow';
import type { WorkflowClaimForCoordination } from './worker';
import { createRetainedArmedWorkflowFixture } from './retainedArmedWorkflow.testkit';
import { buildWorkflowActionContext, createWorkflowActionContextResolver } from './workflowActionContext';
import { createInMemoryWorkflowCoordinatorStore, createTestWorkflowCoordinator } from './workflowCoordinator.testkit';
import { enqueueWorkflowSessionInput } from './stepExecution';
import type { WorkflowJsonValue } from './input';
import { deriveWorkflowSessionCreationTag, runObservedWorkflowSessionStartup } from './workflowSessionStartup';
import * as installationStore from '@/daemon/identity/store';
import { readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

beforeEach(() => { vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity); });

type LaunchOptions = Parameters<typeof commitDaemonLaunchSession>[0]['options'];
/** The fields of a Session birth that the stand-in Home keeps. */
const SessionBirthSchema = z.looseObject({ tag: z.string(), preparedFinalSessionId: z.string(), dataEncryptionKey: z.string(),
  sharedMetadata: z.object({ ciphertext: z.string() }), ownerMetadata: SessionOwnerMetadataEnvelopeV1Schema, agentState: z.string().nullable() });

const homeId = 'srv_cliFixture';
const machineId = 'installed-machine';
const runId = '11111111-1111-4111-8111-111111111111';
const checkRunId = '33333333-3333-4333-8333-333333333333';
const secrets = { guest: new Uint8Array(32).fill(41), later: new Uint8Array(32).fill(42) };
const token = (sub: string) => `header.${Buffer.from(JSON.stringify({ sub, sid: `${sub}-sign-in` })).toString('base64url')}.signature`;
const randomBytes = (length: number) => new Uint8Array(nodeRandomBytes(length));

/** Alice's Full computer, signed in as Alice, holding the one Run that Bob's device started there. */
async function withGuestRun(homeNames: keyof typeof secrets, run: (f: Awaited<ReturnType<typeof createFixture>>) => Promise<void>) {
  await withRestrictedMachineStartupClient(async installed => {
    await installed.installUnsigned({ accountId: 'alice', machineId });
    await run(await createFixture(homeNames, installed));
  });
}

type RunSignIns = NonNullable<NonNullable<StoredCredentials['heldWorkflowRun']>['birth']['signIns']>;
const anthropic = { pluginId: 'happier.agent.claude', localId: 'anthropic' };
const pick = (profileId: string) => ({ v: 2 as const, bindingsByServiceId: {
  'happier.agent.claude/anthropic': { source: 'connected' as const, selection: 'profile' as const, profileId } } });
const pickPool = (groupId: string) => ({ v: 2 as const, bindingsByServiceId: {
  'happier.agent.claude/anthropic': { source: 'connected' as const, selection: 'group' as const, groupId } } });

async function createFixture(homeNames: keyof typeof secrets,
  installed: Readonly<{ installationId: string; installationEd25519Pk: string; installationXWingPk: string }>) {
  const installation = await readOrCreateInstallationIdentity();
  const proof = (key: keyof typeof secrets) => createArtifactOwnerRecipientFixture({ homeId, accountId: 'bob', accountSecret: secrets[key] });
  const homeProof = await proof(homeNames);
  const runDataKey = randomBytes(32);
  const guest: StoredCredentials = { token: token('bob'), encryption: null,
    accountXWingPublicKey: new Uint8Array(Buffer.from((await proof('guest')).signedXWingRecipient.binding.xWingDraft11Pk, 'base64url')) };
  const held = bindHeldWorkflowRun({ ...guest }, { runId, birth: { runDataKey: encodeBase64(runDataKey),
    dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'workflow-run',
      contentRoot: deriveAccountContentRootV2(secrets.guest), dataKey: runDataKey, randomBytes })),
    launchFacts: { policy: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, workDepthLimit: 3, allowLists: DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } } });
  const order: string[] = [];
  const folderChecks: unknown[] = [];
  const home = { installationXWingPk: installed.installationXWingPk, recipientChanged: false, accessEnded: false, servesKeyCopy: false, keyCopy: null as string | null, grants: new Array<SessionSecretGrantRequestV1>() };
  const births: z.infer<typeof SessionBirthSchema>[] = [];
  const bearers = new Set<string>();
  // The Home: it names one Session per tag and keeps what it was given.
  const rows = new Map<string, ReturnType<typeof createSessionRecordFixture>>();
  const machineEnvelopes = new Map<string, string>();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(FeaturesResponseSchema.parse({ features: {},
    capabilities: { serverIdentity: { serverIdentityId: homeId } } })), { status: 200, headers: { 'content-type': 'application/json' } })));
  const post = vi.spyOn(axios, 'post').mockImplementation(async (url, sent, config) => {
    const path = new URL(String(url)).pathname;
    const bearer = String(config?.headers?.Authorization);
    if (path.endsWith('/execution-authorization')) {
      order.push('mint');
      bearers.add(bearer);
      const body = ExternalActionExecutionAuthorizationRequestV1Schema.parse(sent);
      expect(body.restrictedSpawnBeforeActionSelection).toEqual([]);
      return { status: 200, data: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-signed-spawn', binding: {
        // What the Home signs for the sign-in the guest's device had it make for this computer.
        actionId: 'session.spawn_new', authentication: { kind: 'terminal', tokenEpoch: 1 }, accountEncryptionMode: 'e2ee',
        accountId: 'bob', custodianAccountId: 'alice', admittedMachineRole: 'use', serverIdentityId: homeId, machineId,
        installationId: installed.installationId, requestId: body.envelope.requestId, target: { kind: 'machine', machineId },
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope),
        restrictedTarget: true, restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [],
      }, installationRecipient: { installationId: installed.installationId, installationPublicKey: installed.installationEd25519Pk,
        installationXWingPublicKey: home.installationXWingPk, accessClass: 'full' } }) };
    }
    if (path === '/v1/sessions') {
      if (home.recipientChanged) return { status: 409, data: { error: 'recipient_changed' } };
      if (home.accessEnded) return { status: 403, data: { error: 'credential_scope_denied' } };
      const body = SessionBirthSchema.parse(sent);
      const existing = rows.get(body.tag);
      order.push(existing ? 'rejoin' : 'birth');
      births.push(body);
      const row = existing ?? createSessionRecordFixture({ id: body.preparedFinalSessionId, encryptionMode: 'e2ee', metadataLayoutVersion: 1,
        metadata: body.sharedMetadata.ciphertext, ownerMetadata: body.ownerMetadata, agentState: body.agentState,
        dataEncryptionKey: body.dataEncryptionKey, share: null });
      rows.set(body.tag, row);
      return { status: 200, data: { created: !existing, session: { id: row.id, encryptionMode: 'e2ee' } } };
    }
    if (path.startsWith('/v1/access-keys/')) {
      order.push('key');
      expect(bearer).toBe(`Bearer ${token('bob')}`);
      const sessionId = decodeURIComponent(path.split('/')[3]);
      if (machineEnvelopes.has(sessionId)) return { status: 409, data: { error: 'Access key already exists' } };
      const { machineEnvelope } = z.object({ machineEnvelope: z.string() }).parse(sent);
      machineEnvelopes.set(sessionId, machineEnvelope);
      return { status: 200, data: { success: true } };
    }
    if (path.endsWith('/machine-secret-grants')) {
      const body = SessionSecretGrantRequestV1Schema.parse(sent);
      // The Session's own process asks for its grants here too.
      if (body.operation === 'read') return { status: 200, data: { ok: true, grants: home.grants.flatMap(kept => kept.operation === 'set' && kept.sessionId === body.sessionId ? kept.grants : []) } };
      order.push('grants');
      home.grants.push(body);
      return { status: 200, data: { ok: true, grants: [] } };
    }
    // The Agent never got the step's message, so nothing waits in the Session.
    if (path.includes('/pending')) throw new AxiosError('Not found', 'ERR_BAD_REQUEST', undefined, undefined,
      { status: 404, data: { error: 'not-found' }, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } });
    throw new Error(`Unexpected POST ${path}`);
  });
  vi.spyOn(axios, 'put').mockImplementation(async () => ({ status: 409, data: { error: 'machine-envelope-already-set' } }));
  vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/account/encryption/currentness') return { status: 200, data: createAccountEncryptionCurrentnessFixture({ mode: 'e2ee',
      contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(new Uint8Array(32).fill(45)), ...homeProof }) };
    if (path.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
    const row = [...rows.values()].find(({ id }) => path === `/v2/sessions/${id}`);
    // As the Home answers a computer about a Session that was moved away from it or deleted.
    if (!row && /^\/v2\/sessions\/[^/]+$/u.test(path)) return { status: 404, data: { error: 'Session not found' } };
    if (!row) throw new Error(`Unexpected GET ${path}`);
    order.push('attach');
    // The computer's own sign-in gets the key sealed to the computer, never the guest's own copy.
    const servesKeyCopy = home.servesKeyCopy && config?.headers?.Authorization !== `Bearer ${token('alice')}`;
    return { status: 200, data: { session: { ...row, ...(servesKeyCopy ? {} : { dataEncryptionKey: null }) }, accessKey: { machineEnvelope: home.keyCopy ?? machineEnvelopes.get(row.id) ?? null }, restrictedRuntimeAdmission: { v: 1 } } };
  });
  // The loop's own context owner, with the start facts the guest's device sealed.
  const admission = { actorAccountId: 'bob', custodianAccountId: 'alice', machineId, installationId: installation.installationId,
    role: 'use' as const, encryptionMode: 'plain' as const };
  const resolveContext = async () => ({ serverIdentityId: homeId, ...await createWorkflowActionContextResolver(
    async () => ({ agentStartPolicySnapshot: held.heldWorkflowRun!.birth.launchFacts } as Awaited<ReturnType<Parameters<typeof createWorkflowActionContextResolver>[0]>>),
    undefined, async () => ({ machineAdmission: admission, verifyMachineAdmissionCurrent: async () => true }))({
    runId, sessionStartup: true, workDepth: 0, workspace: { machineId, directory: process.cwd() },
    authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
    origin: { kind: 'direct', authenticatedStarterV1: { requestRef: 'guest-start', requester: { accountId: 'bob', serverId: homeId } } },
  }) });
  const prepare = async (credentials: StoredCredentials = held, creationKey = `workflow:${runId}:step`,
    connectedServices?: ConnectedServiceBindingsV2, isAcceptedStep: (name: string) => boolean = () => true, agentTarget?: AgentExecutionTargetV1,
    botStart?: { memoryEnabled?: boolean }, profileId?: string, modelSelection?: SessionModelSelection,
    capabilitySelection?: import('@happier-dev/protocol').SessionCapabilitySelectionV1) => {
    const input = projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({ creationKey,
      executionTarget: { serverId: configuration.activeServerId, machineId }, directory: { kind: 'path', path: process.cwd() },
      agentTarget: agentTarget ?? { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, ...(connectedServices ? { connectedServices } : {}),
      ...(botStart ? { identity: { bot: { kind: 'bot' } }, ...botStart } : {}), ...(profileId ? { profileId } : {}), ...(modelSelection ? { modelSelection } : {}),
      ...(capabilitySelection ? { capabilitySelection } : {}) }));
    return prepareHeldWorkflowSessionStart({ credentials, runId, creationKey, workDepth: 1, admission: { input, context: await resolveContext() },
      serverId: configuration.activeServerId, serverIdentityId: homeId, serverHttpBaseUrl: 'http://home.test', machineId,
      installation, isCurrent: async () => true, isAcceptedStep });
  };
  // The computer itself is signed in as Alice; only the signed start says whose Session this is.
  const launch = async ({ authorization }: Awaited<ReturnType<typeof prepare>>, options?: LaunchOptions) => await commitDaemonLaunchSession({
    api: { getOrCreateSession: async () => { throw new Error('The owner of the computer must not create this Session'); } },
    credentials: { token: token('alice'), encryption: null }, directory: '/repo', onCommitted: () => { order.push('receipt'); },
    options: options ?? { directory: '/repo', spawnActionContext: { externalActionExecutionAuthorization: authorization } } });
  return { rows, installation, home, recipientFingerprint: projectVerifiedOtherResourceRecipientV1(homeProof.signedXWingRecipient.binding).bindingFingerprint, guest, held, admission, runDataKey, order, folderChecks, births, bearers, post, prepare, launch };
}

/** The Workflow startup of this computer up to the Session launch, for one prepared step. */
async function runStartup(f: Awaited<ReturnType<typeof createFixture>>, started: Awaited<ReturnType<typeof f.prepare>>, credentials = f.held,
  requested: Pick<Parameters<typeof runObservedWorkflowSessionStartup>[0], 'creationKey' | 'request' | 'onObservation'> = {
    creationKey: `workflow:${runId}:step`, onObservation: async () => {},
    request: { credentials, directory: process.cwd(), machineId, accountEncryptionCurrentness: null, workDepth: 1,
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } } },
  nativeRefusal?: Readonly<{ type: 'error'; errorCode: 'INVALID_REQUEST'; errorMessage: string }>) {
  const operations = createHostActionOperationRuntime({ serverId: configuration.activeServerId, machineId,
    resolveAccountId: async () => 'alice', generateOperationId: () => 'held-step-operation',
    custodyBinding: { serverId: configuration.activeServerId, installationId: f.installation.installationId } });
  const rpcContext = createRequesterAccountOperationContext({ machineId, custodianAccountId: 'alice', installationIdentity: f.installation })(
      // Only the Machine's own encryption mode is read from its Home connection here.
      { getMachineEncryptionMode: () => 'plain' } as Parameters<ReturnType<typeof createRequesterAccountOperationContext>>[0], { authorization: started.authorization, isCurrent: async () => true });
  return await runWithServerHttpBaseUrl('http://home.test', () => runObservedWorkflowSessionStartup({ ...requested,
    actionAdmission: started.admission }, { serverId: configuration.activeServerId, machineId,
    rpcContext,
    observeExecution: operations.observeExecution, readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }),
    sessionCreationInstallation: f.installation,
    machineActionDirectTargetTransport: { machineId, invoke: async (method, request, options) => {
      if (method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) {
        f.folderChecks.push(options?.rpcContext?.machineAdmission);
        return await prepareSessionCreationTarget({ request: SessionCreationTargetPreparationRequestV1Schema.parse(request) });
      }
      if (method === RPC_METHODS.CAPABILITIES_DETECT) return { protocolVersion: 1, results: { 'cli.claude': {
        ok: true, checkedAt: 1, data: { installed: true, version: null, latestVersion: null,
          update: { supported: false, command: null }, signIn: { status: 'signedIn', loginSupport: 'unsupported' },
          platform: { supported: true }, install: { available: false, mode: 'none', sizeBytes: null, guideUrl: null }, dependencies: [] } } } };
      if (method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) return {
        protocolVersion: 1, projection: { v: 2, generation: 1, familiesById: {}, agentsById: Object.fromEntries([['claude', 'Claude'], ['customAcp', 'Custom']].map(([id, title]) => [id, { id, title,
          capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } } }])) } };
      throw new Error(`Unexpected Machine boundary: ${method}`);
    } },
    transport: operation => ({
      // The native runner is the boundary. Everything up to its launch is the real owner.
      spawn: async (request, options) => {
        if (nativeRefusal) return nativeRefusal;
        const committed = await f.launch(started, { ...request,
          spawnActionContext: { ...options?.localActionContext, ...operation }, projectSetupOperation: operation });
        if (!committed.ok) return committed.result;
        // The Session runs now, and the Home serves the guest's own sign-in its key.
        Object.assign([...f.rows.values()].find(({ id }) => id === committed.session.sessionId)!, { active: true });
        f.home.servesKeyCopy = true;
        return { type: 'success', sessionId: committed.session.sessionId, sessionCreationOutcome: committed.session.sessionCreationOutcome };
      },
      resolveSpawnSessionByNonce: async () => { throw new Error('No nonce fallback expected'); },
    }),
    observeOperation: (operation, options) => operations.handlers.getV2({ operationId: operation.operationId,
      ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
      ...(options.includeSetupReview ? { includeSetupReview: true } : {}) }, { ...rpcContext, ...(options.signal ? { signal: options.signal } : {}) }),
    cancelOperation: async operation => operations.runner.cancel({ accountId: 'bob', machineId }, operation.operationId), cleanupOnFailure: async () => {},
  }));
}

/** The Home's side of a guest's rule that waits: the rule's row, its check Run and the guest's questions. */
async function serveWaitingRule(f: Awaited<ReturnType<typeof createFixture>>, state: 'succeeded' | 'failed') {
  const artifacts = createKeepingArtifactHome('bob', {});
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(FeaturesResponseSchema.parse({ features: { workflows: { enabled: true }, automations: { enabled: true } },
    capabilities: { serverIdentity: { serverIdentityId: homeId } } }))));
  const checkKey = encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'workflow-run',
    contentRoot: deriveAccountContentRootV2(secrets.guest), dataKey: randomBytes(32), randomBytes }));
  const post = vi.mocked(axios.post).getMockImplementation()!;
  const get = vi.mocked(axios.get).getMockImplementation()!;
  vi.mocked(axios.post).mockImplementation(async (url, sent, config) => {
    const path = new URL(String(url)).pathname;
    // The check runs with its own key, which the guest's devices hold and this computer doesn't.
    if (path === '/v3/automations/runs/workflow-storage') return { status: 200, data: { observation: 'terminal',
      run: WorkflowRunSummaryV1Schema.parse({ sourceArtifactId: null, ownerAccountId: 'bob', visibleTeamId: null, id: checkRunId,
        origin: { kind: 'direct' }, state, revision: 1, machineId, workflowCustodyState: 'settled', originDeliveryAckRevision: null,
        finishedAt: '2026-01-01T00:00:00.000Z', attentionSeenFailureAt: null, failureUnseen: false, invocationAttentionRequired: false,
        attentionRequired: false, availability: { pause: false, resumeBoundary: false, restoreWorkspace: false, cancel: false, inspectExecution: false, disabledReasons: [] },
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
      resultEnvelope: JSON.stringify({ t: 'encrypted', c: Buffer.alloc(80, 7).toString('base64') }),
      keyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse({ runId: checkRunId, ownerAccountId: 'bob', visibleTeamId: null,
        encryptionMode: 'e2ee', access: 'owner', ownerAccountCurrentness: { mode: 'e2ee', version: 1,
          contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(new Uint8Array(32).fill(45)) },
        dataEncryptionKey: checkKey, callerDataEncryptionKey: checkKey, recipients: [] }) } };
    return path.startsWith('/v1/artifacts') ? artifacts.handle('POST', path, sent, config) : post(url, sent, config);
  });
  vi.mocked(axios.get).mockImplementation(async (url, config) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'e2ee', updatedAt: 1 } };
    return path.startsWith('/v1/artifacts') ? artifacts.handle('GET', path, undefined, config) : get(url, config);
  });
  vi.spyOn(axios, 'request').mockImplementation(async config => {
    const path = new URL(String(config.url)).pathname;
    if (path === AUTOMATION_ACTION_INDEX_HTTP_PATH_V1) return { status: 200, data: ActionAutomationIndexV1Schema.parse({ v: 1, rows: [{
      automationId: 'automation', triggerId: 'before', triggerRevision: 1, workflowId: 'workflow', workflowRevision: 1, ownerAccountId: 'bob',
      actionIds: ['session.spawn_new'], phase: 'before', mode: 'wait', onFailure: 'ask',
      ownDefinitionEnvelope: { t: 'encrypted', c: Buffer.alloc(80, 7).toString('base64') } }] }) };
    if (path === AUTOMATION_ACTION_ADMIT_HTTP_PATH_V1) return { status: 200, data: AutomationActionAdmitResultV1Schema.parse({ results: [
      { kind: 'admitted', automationId: 'automation', triggerId: 'before', runId: checkRunId }] }) };
    throw new Error(`Unexpected request ${path}`);
  });
  vi.spyOn(accountChanges, 'observeAccountChanges').mockReturnValue({ dispose: async () => {} });
  const store = (credentials: StoredCredentials) => createCliApprovalsArtifactStore({ credentials, serverIdentityId: homeId,
    serverHttpBaseUrl: 'http://home.test', getAccountEncryptionMode: async () => 'e2ee' });
  return { artifacts, store,  guest: store({ token: f.guest.token, encryption: { type: 'legacy', secret: secrets.guest } }) };
}

/** The guest's Run with their own rule before each Session, and the value their device sealed for its questions. */
const withWaitingRule = (f: Awaited<ReturnType<typeof createFixture>>, asker: keyof typeof secrets | null = 'guest') =>
  bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth,
    sessionStartRules: [OpenedActionTriggerV1Schema.parse({ automationId: 'automation', triggerId: 'before', triggerRevision: 1,
      trigger: { kind: 'action', phase: 'before', mode: 'wait', onFailure: 'ask', actionIds: ['session.spawn_new'] } })],
    ...(asker ? { questionKey: encodeBase64(deriveWorkflowRunQuestionKeyV1(deriveAccountContentRootV2(secrets[asker]), { homeId, runId })) } : {}) } });

/** The guest's own Workflow of only Action steps, run here by the installed coordinator. */
async function runActionSteps(f: Awaited<ReturnType<typeof createFixture>>,
  actions: readonly Readonly<{ id: string; actionId: string; input: Record<string, WorkflowJsonValue> }>[], credentials = f.held) {
  const witness = { mode: 'e2ee' as const, version: 1, contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(new Uint8Array(32).fill(45)) };
  const definition: WorkflowDefinitionV1 = { version: 1, inputs: [], defaults: {}, blocks: actions.map(({ id, actionId, input }) => ({ kind: 'action', id, actionId,
    input: Object.fromEntries(Object.entries(input).map(([field, value]) => [field, { kind: 'literal', value }])) })) };
  const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'e2ee', runDataKey: f.runDataKey, randomBytes,
    binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'bob', runId }, acceptedSnapshot: WorkflowAcceptedSnapshotV1Schema.parse({
      startedBy: 'user', definition, authoredDefinition: definition, workDepth: 0, metadata: null, frozenChildren: {}, inputs: {}, machineId,
      materializedLeaves: actions.map(({ id, actionId, input }) => ({ sourceKey: '$root', blockId: id, kind: 'action', actionId, selection: {},
        executionTarget: { kind: 'session' }, authoredWorkspace: { kind: 'inherit' }, actionInput: input,
        actionContract: { inputSchema: { type: 'object' }, outputSchema: { type: 'object' } } })),
      source: { kind: 'inline' }, executionTarget: { kind: 'session' },
      workspaceTarget: { project: { machineId, directory: process.cwd(), checkoutRootPath: process.cwd() } },
      origin: { kind: 'direct', authenticatedStarterV1: { requestRef: 'guest-start', requester: { accountId: 'bob', serverId: homeId } } },
      authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } }) }));
  const { dataEncryptionKey } = f.held.heldWorkflowRun!.birth;
  const storage = createWorkflowRunStorageTestkit({ accountId: 'bob', machineId, runId, origin: { kind: 'direct' }, acceptedEnvelope,
    keyCensus: { ...createPlainWorkflowRunKeyCensusFixture({ runId, accountId: 'bob' }), encryptionMode: 'e2ee', ownerAccountCurrentness: witness,
      dataEncryptionKey, callerDataEncryptionKey: dataEncryptionKey } });
  const messages: string[] = [];
  const run = await (await installGuestCoordinator(f, credentials, storage, sessionId => { messages.push(sessionId); }))(
    { runId, attempt: 0, expectedRevision: storage.run().revision, acceptedEnvelope, accountCurrentness: witness });
  const steps = storage.rows().map(({ index, contentEnvelope }) => openWorkflowProgressStoredEnvelopeV1({ mode: 'e2ee', runDataKey: f.runDataKey,
    binding: { v: 1, purpose: 'invocation_progress', accountId: 'bob', runId, recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId,
      memberOrdinal: index.memberOrdinal, attempt: index.attempt }, envelope: parseWorkflowStoredContentEnvelopeV1(contentEnvelope) }));
  return { run, messages, steps };
}

/** This computer's own coordinator for a Run with the guest's credentials, over the Home's Run storage. */
async function installGuestCoordinator(f: Awaited<ReturnType<typeof createFixture>>, credentials: StoredCredentials,
  storage: ReturnType<typeof createWorkflowRunStorageTestkit>, onMessage: (sessionId: string) => void,
  /** What this computer answers about its Agents. */
  answers: Readonly<Record<string, unknown>> = {},
  nativeRefusal?: Parameters<typeof runStartup>[4]) {
  const post = vi.mocked(axios.post).getMockImplementation()!;
  vi.mocked(axios.post).mockImplementation(async (url, sent, config) => new URL(String(url)).pathname === '/v3/automations/runs/workflow-storage'
    ? { status: 200, data: await storage.execute(sent as WorkflowRunStorageTestkitOperation) } : post(url, sent, config));
  const get = vi.mocked(axios.get).getMockImplementation()!;
  vi.mocked(axios.get).mockImplementation(async (url, config) => new URL(String(url)).pathname === '/v2/account/settings'
    ? { status: 200, data: { content: null, version: 0 } } : get(url, config));
  await (await pluginReloadController.acquireRuntimeRegistry({ resolveRuntimeRegistry: () =>
    resolveExecutablePluginRuntimeRegistry({ contributes: getResolvedContributionRegistry() }) })).release();
  const coordinate = createProductionDaemonWorkflowRuntime({ credentials, accountId: 'bob',
    serverId: configuration.activeServerId }).createCoordinatorForMachine({
      machineId, serverIdentityId: homeId, installationIdentity: f.installation,
      requesterWorkAttributionV1: { serverId: homeId, accountId: 'bob', machineId, installationId: f.installation.installationId },
      // This computer can't read the guest's Settings, so their Run brings none.
      savedSecretOperationContext: createInvocationSavedSecretOperationContextV1({ credentials, settingsWithheld: true, machineAdmission: f.admission,
        snapshot: createWithheldRequesterAccountSettings(credentials, 0), serverHttpBaseUrl: 'http://home.test', isCurrent: async () => true }),
      resolveActionRequesterContext: async () => ({ machineAdmission: f.admission, verifyMachineAdmissionCurrent: async () => true }),
      machineAdmissionTransport: async request => { onMessage(request.sessionId); return { status: 'accepted', localId: request.localId }; },
      machineActionDirectTargetTransport: { machineId, invoke: async method => {
        if (method in answers) return answers[method];
        throw new Error(`Unexpected Machine boundary: ${method}`);
      } },
      sessionStartup: async request => {
        const started = await prepareHeldWorkflowSessionStart({ credentials, runId, creationKey: request.creationKey, workDepth: request.request.workDepth ?? 0,
          admission: request.actionAdmission!, serverId: configuration.activeServerId, serverIdentityId: homeId, serverHttpBaseUrl: 'http://home.test', machineId,
          installation: f.installation, isCurrent: async () => true, isAcceptedStep: request.isAcceptedStep ?? (() => false) });
        return await runStartup(f, started, credentials, request, nativeRefusal);
      },
    });
  return (claim: Parameters<typeof coordinate>[0]) => runWithServerHttpBaseUrl('http://home.test', () => coordinate(claim));
}

const createSessionInput = (extra: Record<string, WorkflowJsonValue> = {}) => ({ executionTarget: { serverId: configuration.activeServerId, machineId },
  directory: { kind: 'path', path: process.cwd() }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, ...extra });

let sentVersion = 0;
/** The guest's App keeps this computer up to date about what the guest switched off. */
const sentChoices = (createSession: 'allowed' | 'off') => rememberRequesterActionChoices('bob', { settingsVersion: ++sentVersion, settings: normalizeActionsSettingsV1({ v: 1,
  actions: createSession === 'off' ? { 'session.spawn_new': { disabledSurfaces: ['agent'] } } : {} }) });

describe('prepareHeldWorkflowSessionStart', () => {
  it('opens the Session of the Action step "Create Session" as the guest, with its first message', async () => {
    await withGuestRun('guest', async f => {
      sentChoices('allowed');
      const opened = await runActionSteps(f, [{ id: 'open', actionId: 'session.spawn_new', input: createSessionInput({ initialInput: { text: 'Summarize the changes' } }) }]);
      expect(opened.run, JSON.stringify([opened, f.order])).toMatchObject({ state: 'succeeded' });
      expect(f.order.slice(0, 3)).toEqual(['mint', 'birth', 'key']);
      expect(f.births).toHaveLength(1);
      expect(f.births[0]).toMatchObject({ encryptionMode: 'e2ee', originKind: 'run_step', originRunId: runId, workDepth: 1 });
      const sessionId = f.births[0]!.preparedFinalSessionId;
      expect(opened.steps.at(-1)).toMatchObject({ content: { result: { type: 'success', sessionId, initialInput: { status: 'accepted' } } } });
      expect(opened.messages).toEqual([sessionId]);
    });
  });

  it('opens no Session for the Action step "Create Session" once the guest switched that Action off for Agents', async () => {
    await withGuestRun('guest', async f => {
      sentChoices('off');
      onTestFinished(() => { sentChoices('allowed'); });
      const refused = await runActionSteps(f, [{ id: 'open', actionId: 'session.spawn_new', input: createSessionInput() }]);
      expect(refused.run, JSON.stringify(refused)).toMatchObject({ reason: 'action_disabled' });
      expect(f.births).toHaveLength(0);
    });
  });

  it('refuses a Create Session Action that a saved start set to Ask', async () => {
    await withGuestRun('guest', async f => {
      const stepApprovalAccountMlDsa65Pk = encodeBase64(await deriveAccountMlDsa65PublicKey(deriveAccountSigningSeedV2(secrets.guest)), 'base64url');
      const credentials = bindHeldWorkflowRun({ ...f.guest }, { runId, stepApprovalAccountMlDsa65Pk, birth: { ...f.held.heldWorkflowRun!.birth,
        launchFacts: projectArmedWorkflowLaunchFactsV1(accountSettingsParse({ actionsSettingsV1: { v: 1,
          actions: { [SESSION_SPAWN_NEW_ACTION_ID_V1]: { approvalRequiredSurfaces: ['cli', 'agent'] } },
        } })) } });
      const refused = await runActionSteps(f, [{ id: 'open', actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, input: createSessionInput() }], credentials);
      expect(refused.run).toMatchObject({ state: 'interrupted', reason: 'approvals_not_supported' });
      expect(f.births).toHaveLength(0);
    });
  });

  it('starts no Agent step of a saved start that holds Create Session as switched off', async () => {
    await withGuestRun('guest', async f => {
      sentChoices('allowed');
      const saved = (actions: Record<string, unknown>) => bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth,
        launchFacts: projectArmedWorkflowLaunchFactsV1(accountSettingsParse({ actionsSettingsV1: { v: 1, actions } })) } });
      const off = saved({ 'session.spawn_new': { enabled: false } });
      await expect(f.prepare(off).then(started => runStartup(f, started, off))).rejects.toMatchObject({ code: 'action_disabled' });
      expect(f.births).toHaveLength(0);
      const allowed = saved({});
      await expect(f.prepare(allowed).then(started => runStartup(f, started, allowed))).resolves.toBeDefined();
    });
  });

  it.each([undefined, true])('uses the guest memory choice at a Bot step with explicit choice %s', async memoryEnabled => {
    await withGuestRun('guest', async f => {
      const held = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth,
        launchFacts: projectArmedWorkflowLaunchFactsV1(accountSettingsParse({ memoryUseInNewBots: false })) } });
      const first = await f.launch(await f.prepare(held, undefined, undefined, undefined, undefined,
        memoryEnabled === undefined ? {} : { memoryEnabled }));
      expect(first.ok).toBe(true);
      if (!first.ok) throw new Error('Expected the Bot Session');
      const [birth] = f.births;
      if (!birth) throw new Error('The Home got no Session');
      const sessionDataKey = await openResourceDataKeyEnvelope({ credentials: { encryption: { type: 'legacy', secret: secrets.guest } },
        dataEncryptionKey: birth.dataEncryptionKey, purpose: 'session' });
      if (!sessionDataKey) throw new Error('The guest cannot open the step Session');
      expect(openWorkflowStepSessionOwnerFactsV1({ runDataKey: f.runDataKey, sessionId: first.session.sessionId, sessionDataKey,
        ownerMetadata: birth.ownerMetadata })).toMatchObject({ work: { memoryEnabled: memoryEnabled ?? false } });
    });
  });

  it('names Skills selected by the step even when the guest has no inherited Skills or prompts', async () => {
    await withGuestRun('guest', async f => {
      const start = await f.prepare(undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        { skills: { forceIncludeSkillIds: ['deploy'] } });
      const prompts = readBroughtPromptSources(readRestrictedSessionBirthCarrier(start.authorization)?.startValues?.prompts);
      const launched = await f.launch(start);
      expect(launched.ok && launched.session.restrictedStartSkills?.incomplete).toBe(true);
      expect(prompts.incomplete).toBe(false);
    });
  });

  it('starts without capability notices when the guest has no applicable Skills or prompts', async () => {
    await withGuestRun('guest', async f => {
      const start = await f.prepare();
      const prompts = readBroughtPromptSources(readRestrictedSessionBirthCarrier(start.authorization)?.startValues?.prompts);
      const launched = await f.launch(start);
      expect(launched.ok).toBe(true);
      expect(launched.ok && launched.session.restrictedStartSkills).toBeUndefined();
      expect(prompts.incomplete).toBe(false);
    });
  });

  it('starts a step of an encrypted guest Run as the guest, and finds the same Session when the step repeats', async () => {
    await withGuestRun('guest', async f => {
      const first = await f.launch(await f.prepare());
      if (!first.ok) throw new Error(JSON.stringify(first.result));
      expect(f.order).toEqual(['mint', 'birth', 'key', 'receipt', 'attach']);
      expect(f.births[0]).toMatchObject({ encryptionMode: 'e2ee', originKind: 'run_step', originRunId: runId, workDepth: 1,
        ownerRecipientContentPublicKeyFingerprint: f.recipientFingerprint });
      expect([...f.bearers]).toEqual([`Bearer ${f.guest.token}`]);

      // The guest's device opens the Session with its own Account key and recognises it by the Run's key.
      const [birth] = f.births;
      if (!birth) throw new Error('The Home got no Session');
      const { sessionId } = first.session;
      const opened = await openResourceDataKeyEnvelope({ credentials: { encryption: { type: 'legacy', secret: secrets.guest } },
        dataEncryptionKey: birth.dataEncryptionKey, purpose: 'session' });
      if (!opened) throw new Error('The guest cannot open the step Session');
      expect(openWorkflowStepSessionOwnerFactsV1({ runDataKey: f.runDataKey, sessionId, sessionDataKey: opened,
        ownerMetadata: birth.ownerMetadata })).toMatchObject({ sessionId });

      // The step loop reads and writes that Session with the held Run, and no other Session.
      const served = { id: sessionId, metadataLayoutVersion: 1, encryptionMode: 'e2ee' as const, metadata: birth.sharedMetadata.ciphertext,
        dataEncryptionKey: birth.dataEncryptionKey };
      expect((await openServedSessionDataEncryptionKey({ credential: f.held, session: served }))?.key).toEqual(opened);
      expect(await openServedSessionDataEncryptionKey({ credential: f.held, session: { ...served, id: 'another-session' } })).toBeNull();
      expect(await openServedSessionDataEncryptionKey({ credential: f.guest, session: served })).toBeNull();

      // Nothing of the guest beyond this Session reaches its process.
      const handed = JSON.stringify(first.session);
      expect(handed).not.toContain(f.guest.token);
      expect(handed).not.toContain(encodeBase64(f.runDataKey));

      const again = await f.launch(await f.prepare());
      expect(again).toMatchObject({ ok: true, session: { sessionId, created: false } });
      expect(f.births[1]?.tag).toBe(f.births[0]?.tag);
      const other = await f.prepare(f.held, `workflow:${runId}:other-step`);
      expect(other.authorization.binding.requestId).not.toBe((await f.prepare()).authorization.binding.requestId);
    });
  });

  it('starts nothing for a step the Home signed but the opened definition does not have', async () => {
    await withGuestRun('guest', async f => {
      const recorded = new Map([['step', 'review'], ['foreign', 'not-in-the-definition']]);
      const prepare = (recordId: string) => {
        const creationKey = `workflow:${runId}:${recordId}`;
        return f.prepare(f.held, creationKey, undefined, name => isAcceptedWorkflowStep({ runId, creationKey: name,
          materializedLeaves: [{ kind: 'step', blockId: 'review' }],
          readRecordedStep: id => {
            const blockId = recorded.get(id);
            return blockId ? { progress: { blockKind: 'step', invocationPath: { blockId, scope: [] } } } : undefined;
          } }));
      };
      await expect(prepare('step')).resolves.toMatchObject({ authorization: { binding: { requestId: `workflow:${runId}:step` } } });
      for (const recordId of ['foreign', 'never-recorded']) await expect(prepare(recordId)).rejects.toMatchObject({ code: 'credential_scope_denied' });
      // The Home signed all three; only the first can become a Session.
      expect(f.order).toEqual(['mint', 'mint', 'mint']);
    });
  });

  it('finds a running step Session again after the App has taken over its private facts', async () => {
    await withGuestRun('guest', async f => {
      const launched = await f.launch(await f.prepare());
      if (!launched.ok) throw new Error(JSON.stringify(launched.result));
      const { sessionId } = launched.session;
      const sessionCreationTag = deriveWorkflowSessionCreationTag(homeId, runId, `workflow:${runId}:step`);
      const row = [...f.rows.values()][0]!;
      // The guest's App sealed them under the guest's own key, which never comes to this computer.
      const owner = createSessionOwnerMetadataV1({ metadata: { machineId, path: '/repo' } });
      if (!owner.ok) throw new Error('No owner facts');
      Object.assign(row, { active: true, ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ ownerMetadata: { ...owner.ownerMetadata, sessionId }, randomBytes,
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 0 }),
        material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secrets.guest) } }) });
      f.home.servesKeyCopy = true;
      const trackingKey = mintSessionTrackingKey();
      const runsFor = (accountId: string) => writeSessionMarker({ trackingKey, pid: process.pid, happySessionId: sessionId, startedBy: 'daemon',
        metadata: { machineId, path: '/repo' },
        scopedSessionRequester: { homeServerIdentityId: homeId, attribution: { serverId: homeId, accountId, machineId, installationId: f.installation.installationId } } });
      const resolve = (creationKey?: string) => runWithServerHttpBaseUrl('http://home.test', () => resolveWorkflowAuthorizedSession({
        credentials: f.held, sessionId, machineId, ...(creationKey ? { sessionCreationTag, creationKey } : {}) }));

      expect(await resolve()).toBeNull();
      await runsFor('bob');
      expect(await resolve()).toMatchObject({ machineId, metadata: { path: '/repo' } });
      expect(await resolve(`workflow:${runId}:step`)).toMatchObject({ machineId });
      expect(await resolve(`workflow:${runId}:other-step`)).toBeNull();
      await runsFor('carol');
      expect(await resolve()).toBeNull();
    });
  });

  it.each([['a chosen model', 'the guest', true], ['no chosen model', 'the guest', false],
    ['a chosen model', 'the Account itself on its own computer', true], ['no chosen model', 'the Account itself on its own computer', false]] as const)(
    'gives the step its message with %s for %s, while only that Account can open the Session\'s private facts', async (_name, who, chosen) => {
    await withGuestRun('guest', async f => {
      const launched = await f.launch(await f.prepare());
      if (!launched.ok) throw new Error(JSON.stringify(launched.result));
      const { sessionId } = launched.session;
      const row = [...f.rows.values()][0]!;
      const owner = createSessionOwnerMetadataV1({ metadata: { machineId, path: '/repo', flavor: 'claude' } });
      if (!owner.ok) throw new Error('No owner facts');
      Object.assign(row, { active: true, ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ ownerMetadata: { ...owner.ownerMetadata, sessionId }, randomBytes,
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 0 }),
        material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secrets.guest) } }) });
      f.home.servesKeyCopy = true;
      // What the Session's own process reported to this computer when it started.
      await writeSessionMarker({ trackingKey: mintSessionTrackingKey(), pid: process.pid, happySessionId: sessionId, startedBy: 'daemon',
        metadata: { machineId, path: '/repo', flavor: 'claude' },
        scopedSessionRequester: { homeServerIdentityId: homeId, attribution: { serverId: homeId, accountId: 'bob', machineId, installationId: f.installation.installationId } } });
      const send = (localId: string) => runWithServerHttpBaseUrl('http://home.test', () => enqueueWorkflowSessionInput({ sessionId,
        credentials: who === 'the guest' ? f.held : { token: f.guest.token, encryption: { type: 'legacy', secret: secrets.guest } },
        workflow: { purpose: 'invocation', runId, invocationRecordId: 'step' }, text: 'Summarize the changes', targetMachineId: machineId,
        ...(chosen ? { modelSelectionInput: { agentTargetKey: `agent:${localId}`, providerConnectionId: null, modelId: 'claude-sonnet' } } : {}),
        machineAdmissionTransport: async request => ({ status: 'accepted', localId: request.localId }) }));
      expect(await send('happier.agent.claude/claude')).toMatchObject({ status: 'accepted' });
      // A model of another Agent stays refused.
      if (chosen) expect(await send('happier.agent.codex/codex')).toMatchObject({ status: 'rejected',
        failureCause: { errorCode: 'model_selection_agent_target_unknown' } });
    });
  });

  it('sends a step\'s message to a Session of the same Run, and says that the key is missing for another Session of the guest', async () => {
    await withGuestRun('guest', async f => {
      const launched = await f.launch(await f.prepare());
      if (!launched.ok) throw new Error(JSON.stringify(launched.result));
      const [stepSession] = f.rows.values();
      if (!stepSession) throw new Error('The Home got no Session');
      Object.assign(stepSession, { active: true });
      // What the Session's own process reported to this computer when it started.
      const trackingKey = mintSessionTrackingKey();
      await writeSessionMarker({ trackingKey, pid: process.pid, happySessionId: stepSession.id, startedBy: 'daemon',
        metadata: { machineId, path: '/repo', flavor: 'claude' },
        scopedSessionRequester: { homeServerIdentityId: homeId, attribution: { serverId: homeId, accountId: 'bob', machineId, installationId: f.installation.installationId } } });
      // A Session the guest started from their own device. This computer never got its key.
      const otherKey = randomBytes(32);
      const other = createSessionRecordFixture({ ...stepSession, id: 'guest-own-session',
        metadata: await createSessionDataKeyCipher(otherKey).seal({ v: 1, name: 'Notes' }),
        dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'session',
          contentRoot: deriveAccountContentRootV2(secrets.guest), dataKey: otherKey, randomBytes })) });
      f.rows.set('guest-own-session', other);
      f.home.servesKeyCopy = true;
      const received: string[] = [];
      // The start named only this one of the guest's Sessions here. Another entry holds a key that isn't that Session's.
      const namedKey = randomBytes(32);
      for (const id of ['guest-named-session', 'guest-wrong-key-session']) f.rows.set(id, createSessionRecordFixture({ ...other, id,
        metadata: await createSessionDataKeyCipher(namedKey).seal({ v: 1, summary: { text: id, updatedAt: 1 } }) }));
      const credentials = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth, namedSessions: [
        { sessionId: 'guest-named-session', dataKey: encodeBase64(namedKey) },
        { sessionId: 'guest-wrong-key-session', dataKey: encodeBase64(otherKey) }] } });
      const executor = createCliActionExecutorFromCredentials({ credentials, serverId: configuration.activeServerId,
        serverApiUrl: 'http://home.test', serverIdentityId: homeId, machineId,
        machineAdmissionTransport: async request => { received.push(request.sessionId); return { status: 'accepted', localId: request.localId }; } });
      const send = (sessionId: string) => runWithServerHttpBaseUrl('http://home.test', () => executor.execute(SESSION_MESSAGE_SEND_ACTION_ID_V1,
        { sessionId, message: 'Summarize the changes' }, { ...buildWorkflowActionContext({ runId, invocationRecordId: 'message-step', workDepth: 1,
          authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } }, workspace: { machineId },
          origin: { kind: 'direct', authenticatedStarterV1: { requestRef: 'guest-start', requester: { accountId: 'bob', serverId: homeId } } } }),
          bypassApprovals: true, actionRequestId: `${runId}/message`, serverId: configuration.activeServerId, serverIdentityId: homeId }));
      const reused = await send(stepSession.id);
      expect(reused, JSON.stringify(reused)).toMatchObject({ ok: true, result: { status: 'accepted' } });
      expect(await send('guest-own-session')).toMatchObject({ ok: false, errorCode: 'encryption_material_unavailable' });
      expect(received).toEqual([stepSession.id]);
      const toNamed = await send('guest-named-session');
      expect.soft(toNamed, JSON.stringify(toNamed)).toMatchObject({ ok: true, result: { status: 'accepted' } });
      expect(await send('guest-wrong-key-session')).toMatchObject({ ok: false, errorCode: 'encryption_material_unavailable' });
      expect.soft(received.splice(1)).toEqual(['guest-named-session']);
      // Its process has ended since, and with it this computer's note of where it ran.
      await removeSessionMarker(trackingKey);
      Object.assign(stepSession, { active: false });
      const ended = await send(stepSession.id);
      expect(ended, JSON.stringify(ended)).toMatchObject({ ok: true, result: { status: 'accepted' } });
      expect(received).toEqual([stepSession.id, stepSession.id]);
    });
  });

  it('starts a guest\'s due schedule in their Project and writes into the Session here that its step names', async () => {
    await withGuestRun('guest', async f => {
      const { authorization } = await f.prepare();
      const launched = await f.launch(await f.prepare());
      if (!launched.ok) throw new Error(JSON.stringify(launched.result));
      const { sessionId } = launched.session;
      const key = await openResourceDataKeyEnvelope({ credentials: { encryption: { type: 'legacy', secret: secrets.guest } },
        dataEncryptionKey: f.births[0]!.dataEncryptionKey, purpose: 'session' });
      if (!key) throw new Error('The guest cannot open the Session');
      const { installationId } = f.installation;
      const keyDigest = digestScopedSessionKey(sessionId, key);
      await writeSessionMarker({ trackingKey: mintSessionTrackingKey(), pid: process.pid, happySessionId: sessionId, startedBy: 'daemon',
        respawn: { version: 1, directory: process.cwd() }, metadata: { machineId, path: process.cwd(), flavor: 'claude' },
        scopedSessionRequester: { homeServerIdentityId: homeId, attribution: { serverId: homeId, accountId: 'bob', machineId, installationId },
          sessionKeyDigest: keyDigest, start: authorization } });
      f.home.servesKeyCopy = true;
      const seed = await readOrCreateInstallationXWingSeed(f.installation);
      const holder = { homeId, accountId: 'bob', automationId: '44444444-4444-4444-8444-444444444444', triggerId: '55555555-5555-4555-8555-555555555555', machineId, installationId };
      const { material, accountCurrentness, automationCause } = await createRetainedArmedWorkflowFixture(holder, seed);
      const send = (id: string, target: string) => ({ kind: 'action' as const, id, actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1,
        input: { sessionId: { kind: 'literal' as const, value: target }, message: { kind: 'literal' as const, value: 'Summarize the changes' } } });
      const received: string[] = [];
      const due = async (blocks: ReturnType<typeof send>[], workspace: Readonly<{ directory: string; workspaceRefId?: string }>) => {
        const sealedStart = await sealRetainedArmedWorkflowV1({ holder, randomBytes, installationXWingPublicKey: (await createXWingDraft11Recipient(seed)).publicKey,
          material: { ...material, launchFacts: { ...material.launchFacts, actionChoices: normalizeActionsSettingsV1({ v: 1 }) }, namedSessions: [{ id: sessionId, keyDigest }, { id: 'gone-from-here', keyDigest }],
            definition: { ...material.definition, workspace, inlineDefinition: { version: 1, inputs: [], defaults: {}, blocks } } } });
        const storage = createWorkflowRunStorageTestkit({ accountId: 'bob', machineId, runId, state: 'claimed',
          origin: { kind: 'automation', automationId: holder.automationId, cause: automationCause } });
        return await runRetainedArmedWorkflow<unknown, WorkflowClaimForCoordination>({ homeId, happyHomeDir: configuration.happyHomeDir, installationXWingSeed: seed,
          home: { token: token('alice'), serverId: configuration.activeServerId, serverHttpBaseUrl: 'http://home.test' },
          claim: { runId, automationId: holder.automationId, attempt: 1, expectedRevision: 1, accountCurrentness, automationCause, definitionEnvelope: 'sealed-for-the-guest' },
          requester: { credentials: f.guest, attribution: { serverId: homeId, accountId: 'bob', machineId, installationId },
            armedWorkflow: { triggerId: holder.triggerId, sealedStart } },
          run: async (claim, credentials) => await (await installGuestCoordinator(f, credentials, storage, id => { received.push(id); }))(
            { ...claim, causeWorkDepth: 0, expectedRevision: storage.run().revision }) });
      };
      // The guest's own list of Projects stays closed to this computer; the folder is the one their device sealed.
      const result = await due([send('write', sessionId)], { directory: process.cwd(), workspaceRefId: 'own-project' });
      expect(received, JSON.stringify(result)).toEqual([sessionId]);
      expect(result).toMatchObject({ state: 'succeeded' });
    });
  });

  it('opens the guest\'s own Session here for its due schedule only while it still has the key their device named', async () => {
    await withGuestRun('guest', async f => {
      const { authorization } = await f.prepare();
      const launched = await f.launch(await f.prepare());
      if (!launched.ok) throw new Error(JSON.stringify(launched.result));
      const { sessionId } = launched.session;
      const key = await openResourceDataKeyEnvelope({ credentials: { encryption: { type: 'legacy', secret: secrets.guest } },
        dataEncryptionKey: f.births[0]!.dataEncryptionKey, purpose: 'session' });
      if (!key) throw new Error('The guest cannot open the Session');
      const { installationId } = f.installation;
      const keep = async (sessionKeyDigest: string, accountId = 'bob', on = installationId) => await writeSessionMarker({ trackingKey, pid: process.pid,
        happySessionId: sessionId, startedBy: 'daemon', respawn: { version: 1, directory: process.cwd() }, metadata: { machineId, path: process.cwd(), flavor: 'claude' },
        scopedSessionRequester: { homeServerIdentityId: homeId, attribution: { serverId: homeId, accountId, machineId, installationId: on },
          sessionKeyDigest, start: authorization } });
      const trackingKey = mintSessionTrackingKey();
      const digest = digestScopedSessionKey(sessionId, key);
      await keep(digest);
      const seed = await readOrCreateInstallationXWingSeed(f.installation);
      const holder = { homeId, accountId: 'bob', automationId: '44444444-4444-4444-8444-444444444444', triggerId: '55555555-5555-4555-8555-555555555555', machineId, installationId };
      type Start = Parameters<typeof runRetainedArmedWorkflow<unknown, WorkflowClaimForCoordination>>[0];
      const due = async (session?: Readonly<{ id: string; keyDigest: string }>, scopeSessionId: string | undefined = session?.id,
        run: Start['run'] = async (_claim, credentials) => ({ namedSessions: credentials.heldWorkflowRun?.birth.namedSessions })) => {
        const { armedWorkflow, accountCurrentness, automationCause } = await createRetainedArmedWorkflowFixture(holder, seed, undefined, session);
        return await runRetainedArmedWorkflow({ homeId, happyHomeDir: configuration.happyHomeDir, installationXWingSeed: seed,
          home: { token: token('alice'), serverId: configuration.activeServerId, serverHttpBaseUrl: 'http://home.test' },
          claim: { runId, automationId: holder.automationId, attempt: 1, expectedRevision: 1, accountCurrentness, automationCause,
            definitionEnvelope: 'sealed-for-the-guest', ...(scopeSessionId ? { scopeSessionId } : {}) },
          requester: { credentials: f.guest, attribution: { serverId: homeId, accountId: 'bob', machineId, installationId },
            armedWorkflow: { triggerId: holder.triggerId, sealedStart: armedWorkflow } },
          run });
      };
      const refused = (reason: string) => ({ state: 'failed', reason, admission: 'refused' });
      const named = { id: sessionId, keyDigest: digest };
      expect(await due(named)).toEqual({ namedSessions: [{ sessionId, dataKey: encodeBase64(key) }] });
      // It has stopped since: this computer still keeps it, and the schedule goes on in it as in any other Session.
      await removeSessionMarker(trackingKey);
      expect(await due(named)).toEqual({ namedSessions: [{ sessionId, dataKey: encodeBase64(key) }] });
      await keep(digest);
      // The whole start: this computer's own checks accept the step, and its message goes into that Session, stopped or not.
      f.home.servesKeyCopy = true;
      for (const stopped of [false, true]) {
        if (stopped) await removeSessionMarker(trackingKey);
        const received: string[] = [];
        const ended = new AbortController();
        const result = await due(named, sessionId, async (claim, credentials) => {
          const storage = createWorkflowRunStorageTestkit({ accountId: 'bob', machineId, runId, state: 'claimed',
            origin: { kind: 'automation', automationId: holder.automationId, cause: claim.automationCause! } });
          return await (await installGuestCoordinator(f, credentials, storage, id => { received.push(id); ended.abort(); }))(
            { ...claim, causeWorkDepth: 0, expectedRevision: storage.run().revision, signal: ended.signal });
        }).catch((error: unknown) => { if (!ended.signal.aborted) throw error; });
        expect(received, JSON.stringify(result)).toEqual([sessionId]);
      }
      await keep(digest);
      // The Session comes from the person's device, never from the Home alone, and never as another one.
      expect(await due(undefined, sessionId)).toEqual(refused('workflow_trigger_target_save_required'));
      expect(await due(named, 'another-session')).toEqual(refused('workflow_trigger_target_save_required'));
      const reads = f.order.length;
      for (const change of [async () => await due({ ...named, keyDigest: digestScopedSessionKey(sessionId, randomBytes(32)) }),
        async () => { await keep(digest, 'carol'); return await due(named); },
        async () => { await keep(digest, 'bob', 'another-installation'); return await due(named); }]) {
        expect(await change()).toEqual(refused('workflow_conversation_unavailable'));
      }
      expect(f.order.length).toBe(reads);
      // The Home puts another key in its place, or doesn't answer: the Session is still here, so the schedule isn't over.
      await keep(digest);
      f.home.keyCopy = encodeBase64((await sealAdmittedMachineInstallationDataKeyEnvelopeV1({ dataKey: randomBytes(32), randomBytes,
        installation: { homeId, accountId: 'alice', machineId, installationId, installationXWingPk: f.home.installationXWingPk }, scope: { purpose: 'session', sessionId } }))!);
      expect(await due(named)).toEqual(refused('target_unavailable'));
      // It runs on another computer now, or was deleted: the Home has it here no more, so this computer keeps nothing of it either.
      await removeSessionMarker(trackingKey);
      f.rows.clear();
      expect(await due(named)).toEqual(refused('workflow_conversation_unavailable'));
      expect(await readKeptScopedSession(sessionId)).toBeNull();
      expect(await due(named)).toEqual(refused('workflow_conversation_unavailable'));
    });
  });

  it.each([false, true])('starts a due schedule with the Agent selected by the guest\'s saved Role (native refusal: %s)', async (refused) => {
    await withGuestRun('guest', async f => {
      const { installationId } = f.installation;
      const seed = await readOrCreateInstallationXWingSeed(f.installation);
      const holder = { homeId, accountId: 'bob', automationId: '44444444-4444-4444-8444-444444444444', triggerId: '55555555-5555-4555-8555-555555555555', machineId, installationId };
      const definition = AcpCatalogDefinitionV1Schema.parse({ id: 'mine', name: 'mine', title: 'Mine', launch: { kind: 'command', command: '/guest/mine', args: [] },
        capabilities: { supportsLoadSession: false }, env: {}, createdAt: 1, updatedAt: 1 });
      const agentTarget = { kind: 'agent' as const, identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'mine' };
      const roles = projectRequesterRolesV1({ roleIds: 'reviewer',
        overrides: { status: 'ready', overrides: { reviewer: { roleId: 'reviewer', runsAs: { kind: 'session' },
          engine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget) } } } },
        inventory: { status: 'ready', diagnostics: [], entries: [] } });
      const { armedWorkflow, accountCurrentness, automationCause } = await createRetainedArmedWorkflowFixture(holder, seed,
        { defaultsByAgentTargetKey: {}, accounts: [], ownAgents: [{ definition, secretEnvironment: { MINE_KEY: 'fixture-mine-key' } }] }, undefined,
        { roleId: 'reviewer', roles, directory: process.cwd(), accountXWingPublicKey: f.held.accountXWingPublicKey });
      const received: string[] = [];
      const ended = new AbortController();
      const result = await runRetainedArmedWorkflow<unknown, WorkflowClaimForCoordination>({ homeId, happyHomeDir: configuration.happyHomeDir, installationXWingSeed: seed,
        home: { token: token('alice'), serverId: configuration.activeServerId, serverHttpBaseUrl: 'http://home.test' },
        claim: { runId, automationId: holder.automationId, attempt: 1, expectedRevision: 1, accountCurrentness, automationCause, definitionEnvelope: 'sealed-for-the-guest' },
        requester: { credentials: f.guest, attribution: { serverId: homeId, accountId: 'bob', machineId, installationId },
          armedWorkflow: { triggerId: holder.triggerId, sealedStart: armedWorkflow } },
        run: async (claim, credentials) => {
          const storage = createWorkflowRunStorageTestkit({ accountId: 'bob', machineId, runId, state: 'claimed',
            origin: { kind: 'automation', automationId: holder.automationId, cause: claim.automationCause! } });
          const outcome = await (await installGuestCoordinator(f, credentials, storage, id => { received.push(id); ended.abort(); }, {
            [RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE]: { protocolVersion: 1, projection: { v: 2, generation: 1, agentsById: { 'custom-acp': {
              id: 'custom-acp', identity: agentTarget.identity, capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } } } } } },
          }, refused ? { type: 'error', errorCode: 'INVALID_REQUEST', errorMessage: 'INVALID_REQUEST' } : undefined))(
            { ...claim, causeWorkDepth: 0, expectedRevision: storage.run().revision, signal: ended.signal });
          if (refused) {
            const progress = storage.rows().filter(({ index }) => index.lifecycle === 'failed').map(({ index, contentEnvelope }) =>
              openWorkflowProgressStoredEnvelopeV1({ mode: 'e2ee', runDataKey: claim.restrictedFirstStart!.runDataKey,
                binding: { v: 1, purpose: 'invocation_progress', accountId: 'bob', runId, recordId: index.id, sequence: index.sequence,
                  parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt },
                envelope: parseWorkflowStoredContentEnvelopeV1(contentEnvelope) }));
            expect(progress).toContainEqual(expect.objectContaining({ kind: 'available', content: expect.objectContaining({
              reason: { code: 'INVALID_REQUEST',
                failureCause: { phase: 'session.spawn_new', errorClass: 'Error', errorCode: 'INVALID_REQUEST', httpStatus: null } },
            }) }));
          }
          return outcome;
        } }).catch((error: unknown) => { if (!ended.signal.aborted) throw error; });
      if (refused) {
        expect(result).toMatchObject({ state: 'failed' });
        expect(f.births).toEqual([]);
        return;
      }
      expect(received, JSON.stringify(result)).toEqual([f.births[0]?.preparedFinalSessionId]);
      expect(f.home.grants).toHaveLength(1);
    });
  });

  it.each([['its process is gone', false, 'cancelled'], ['its process still runs', true, 'unresolved']] as const)(
    'ends a stopped guest step when %s', async (_name, active, kind) => {
    await withGuestRun('guest', async f => {
      const launched = await f.launch(await f.prepare());
      if (!launched.ok) throw new Error(JSON.stringify(launched.result));
      const { sessionId } = launched.session;
      Object.assign([...f.rows.values()][0]!, { active });
      const creationKey = `workflow:${runId}:step`;
      const stop = (created: string) => {
        const operation = { version: 1, operationId: 'startup', revision: 3, actionId: 'session.spawn_new', requestId: creationKey,
          scope: { accountId: 'bob', machineId }, title: 'Create', state: 'succeeded', cancellation: 'supported',
          createdAt: 1, startedAt: 1, settledAt: 2, result: { sessionId: created } };
        const observe = createWorkflowInvocationRecoveryObserver({ credentials: f.held, machineId,
          actionExecutor: { execute: async () => { throw new Error('Stop starts nothing'); } },
          nativeActionOperations: { get: async () => ({ kind: 'found', operation }),
            cancel: async () => { throw new Error('The start already ended'); }, wait: async () => { throw new Error('The start already ended'); } } });
        return runWithServerHttpBaseUrl('http://home.test', () => observe({ run: { id: runId, state: 'cancelled' }, index: { id: 'step', lifecycle: 'admitting' },
          progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'step', scope: [] }, attempt: '0',
            logicalInvocationRecordId: 'step', execution: { kind: 'action', actionId: 'session.spawn_new', actionRequestId: creationKey,
              localInputId: creationKey, input: { creationKey }, output: { operation },
              awaitedOperations: [{ key: 'startup', serverId: homeId, machineId, operationId: 'startup' }] } },
          terminalParent: true, cancellationRequested: true }));
      };
      expect(await stop(sessionId)).toMatchObject({ kind });
      // A Session this step didn't start is never stopped for it.
      Object.assign([...f.rows.values()][0]!, { active: false, id: 'another-session' });
      expect(await stop('another-session')).toMatchObject({ kind: 'unresolved' });
    });
  });

  it('carries the guest start through the Workflow startup of this computer to its Session launch', async () => {
    await withGuestRun('guest', async f => {
      const started = await f.prepare();
      const result = await runStartup(f, started);
      expect(result).toMatchObject({ sessionId: f.births[0]?.preparedFinalSessionId });
      expect(f.births[0]).toMatchObject({ originKind: 'run_step', originRunId: runId });
      expect(f.order).toEqual(['mint', 'birth', 'key', 'receipt', 'attach']);
    });
  });

  it.each([['starts', false], ['refuses, once their access ended,', true]] as const)(
    '%s a guest\'s step on somebody else\'s computer as that guest when only the signed start names them', async (_name, accessEnded) => {
      await withGuestRun('guest', async f => {
        f.home.accessEnded = accessEnded;
        const started = await f.prepare();
        const { machineAdmission, verifyMachineAdmissionCurrent: _verify, runtimeAccountId: _person, ...context } = started.admission.context as RpcActionExecutorContext;
        expect(machineAdmission).toEqual(f.admission);
        const startup = runStartup(f, { ...started, admission: { ...started.admission, context } });
        if (accessEnded) await expect(startup).rejects.toThrow();
        else await startup;
        // The folder is checked for Bob, never for Alice, who owns the computer.
        expect(f.folderChecks).toEqual([f.admission]);
        expect(f.births).toHaveLength(accessEnded ? 0 : 1);
      });
    });

  it('starts the step\'s Session once the guest\'s own check passed', async () => {
    await withGuestRun('guest', async f => {
      const home = await serveWaitingRule(f, 'succeeded');
      const credentials = withWaitingRule(f);
      await runStartup(f, await f.prepare(credentials), credentials);
      expect(f.births).toHaveLength(1);
      expect([...home.artifacts.rows]).toHaveLength(1);
    });
  });

  it.each([
    { name: 'goes on with the answer their own device sealed', answers: 'guest' as const },
    { name: 'ends without a Session when somebody else sealed the answer', answers: 'later' as const },
    { name: 'ends without a Session when a yes comes that is in no answer of theirs', answers: null },
  ])('asks the guest when their check failed: $name', async ({ answers }) => {
    await withGuestRun('guest', async f => {
      const home = await serveWaitingRule(f, 'failed');
      const credentials = withWaitingRule(f);
      const startup = runStartup(f, await f.prepare(credentials), credentials).then(() => 'started', () => 'ended');
      const inHome = <T,>(run: () => Promise<T>) => runWithServerHttpBaseUrl('http://home.test', run);
      const { artifactId, yes } = await vi.waitFor(async () => {
        const [artifactId] = home.artifacts.rows.keys();
        const request = artifactId ? await inHome(() => home.guest.approvalsGet({ artifactId })) : null;
        if (!artifactId || request?.v !== 2 || !('automaticChecks' in request) || request.automaticChecks?.phase !== 'override') throw new Error('not asked yet');
        const currentRequest = ApprovalRequestV2Schema.parse(request);
        const now = Date.now();
        return { artifactId, yes: { ...currentRequest, status: 'approved' as const, updatedAtMs: now, decision: { kind: 'approve' as const, decidedAtMs: now },
          automaticChecks: { ...request.automaticChecks, phase: 'passed' as const } } };
      }, { timeout: 10_000 });
      expect(f.births).toHaveLength(0);
      // A Team member who reads this Run holds its key. It opens no question, and the value for questions is in nothing the Home got.
      const row = home.artifacts.rows.get(artifactId)!;
      const { questionKey } = credentials.heldWorkflowRun!.birth;
      for (const key of [f.runDataKey, deriveWorkflowQuestionDataKeyV1(f.runDataKey, artifactId)])
        for (const sealed of [row.header, row.body]) expect(decryptWithDataKey(decodeBase64(String(sealed)), key)).toBeNull();
      expect(home.artifacts.envelopes.size).toBe(0);
      expect(JSON.stringify([row, f.births, f.home.grants, vi.mocked(axios.request).mock.calls])).not.toContain(questionKey);
      // After a restart the step has the same id, so it finds its open question instead of asking a second one.
      const { automaticChecks: _checks, ...repeated } = yes;
      expect(await inHome(() => home.store(withWaitingRule(f)).approvalsCreate({ request: { ...repeated, status: 'open', decision: undefined } })))
        .toMatchObject({ artifactId, request: { status: 'open', automaticChecks: { phase: 'override' } } });
      expect(home.artifacts.rows.size).toBe(1);

      if (answers === 'guest') {
        expect(await inHome(() => home.guest.approvalsUpdate({ artifactId, request: yes, expectedStatus: 'open' }))).toEqual({ ok: true });
      } else if (answers) {
        // Everybody can seal a yes to the guest's public key. Only this question's key is out of their reach.
        const asked = home.artifacts.rows.get(artifactId)!;
        home.artifacts.rows.delete(artifactId);
        await inHome(() => home.store(withWaitingRule(f, answers)).approvalsCreate({ request: yes }));
        home.artifacts.rows.set(artifactId, { ...home.artifacts.rows.get(artifactId)!, headerVersion: Number(asked.headerVersion) + 1, bodyVersion: Number(asked.bodyVersion) + 1 });
        // The guest's own devices don't take it for the question either.
        await expect(inHome(() => home.guest.approvalsGet({ artifactId }))).rejects.toThrow();
      }
      // The Home delivers a yes in the guest's name to the waiting step, as the decision's own owner does on this computer.
      expect(await getSharedBlockingApprovalCoordinator().resolveBlockingDecision({ artifactId, request: yes,
        decision: 'approve', decisionAuthority: 'present_user' })).toEqual({ resolved: true });
      expect(await startup).toBe(answers === 'guest' ? 'started' : 'ended');
      expect(f.births).toHaveLength(answers === 'guest' ? 1 : 0);
    });
  });

  it('ends an Action step that must ask in the person\'s own scheduled Run, whose answer this computer could never read', async () => {
    await withGuestRun('guest', async f => {
      const home = await serveWaitingRule(f, 'failed');
      const get = vi.mocked(axios.get).getMockImplementation()!;
      vi.mocked(axios.get).mockImplementation(async (url, config) => new URL(String(url)).pathname === '/v2/account/settings'
        ? { status: 200, data: { content: null, version: 0 } } : get(url, config));
      const recipient = { recipientAccountId: 'bob', publicKey: f.guest.accountXWingPublicKey!, bindingFingerprint: f.recipientFingerprint };
      const credentials = bindRestrictedStartToCredentials({ token: f.guest.token, encryption: null }, runId, { runDataKey: f.runDataKey,
        launchFacts: f.held.heldWorkflowRun!.birth.launchFacts, ownerWriteRecipient: { kind: 'other', bindingFingerprint: f.recipientFingerprint, publicKey: encodeBase64(recipient.publicKey) },
        recipientKeyEnvelopes: [await sealAccountRecipientDataKey({ recipient: { kind: 'other', recipient }, purpose: 'workflow-run', dataKey: f.runDataKey, randomBytes })] });
      const store = createInMemoryWorkflowCoordinatorStore();
      const coordinator = createTestWorkflowCoordinator({ store,
        resolveWorkspace: async () => ({ ok: true, workspace: { machineId, directory: '/repo', checkoutRootPath: '/repo' } }),
        executeStep: async () => { throw new Error('No Agent step here'); },
        action: { observeRun: async () => { throw new Error('No child Run here'); },
          executor: createCliActionExecutorFromCredentials({ credentials, serverId: configuration.activeServerId, serverApiUrl: 'http://home.test', serverIdentityId: homeId, machineId }),
          buildContext: async input => ({ ...buildWorkflowActionContext(input), serverId: configuration.activeServerId, serverIdentityId: homeId,
            runtimeAccountId: 'bob', expectedAccountId: 'bob' }) } });
      const ended = await runWithServerHttpBaseUrl('http://home.test', () => coordinator.run({ runId, inputs: {}, executionTarget: { kind: 'session' }, hasApprovedOperation: false,
        definition: { version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'action', id: 'remove', actionId: 'projects.sources.delete', input: {
          serverId: { kind: 'literal', value: configuration.activeServerId }, sourceId: { kind: 'literal', value: 'source-1' }, expectedRevision: { kind: 'literal', value: 1 } } }] },
        origin: { kind: 'direct', authenticatedStarterV1: { requestRef: 'due', requester: { accountId: 'bob', serverId: homeId } } },
        authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
        automationCause: AutomationRunCauseSchema.parse({ kind: 'trigger', triggerKind: 'schedule', triggerId: 'schedule-1', triggerRevision: 1, occurredAt: 1,
          evidence: { scheduledFor: 1 }, occurrenceKey: 'A'.repeat(43) }) }));
      expect(ended).toMatchObject({ reason: 'approvals_not_supported' });
      expect(store.list()).toMatchObject([{ blockId: 'remove', lifecycle: 'failed' }]);
      expect(home.artifacts.rows.size).toBe(0);
    });
  });

  it('asks nothing in a Run whose start brought no value for questions', async () => {
    await withGuestRun('guest', async f => {
      const home = await serveWaitingRule(f, 'failed');
      const credentials = withWaitingRule(f, null);
      await expect(f.prepare(credentials).then(started => runStartup(f, started, credentials))).rejects.toThrow();
      expect(home.artifacts.rows.size).toBe(0);
      expect(f.births).toHaveLength(0);
    });
  });

  it('refuses a key the Home names in place of the one the guest sealed', async () => {
    await withGuestRun('later', async f => {
      await expect(f.prepare()).rejects.toMatchObject({ code: 'recipient_changed' });
      expect(f.post).not.toHaveBeenCalled();
    });
  });

  it('seals nothing to a receiving key the Home names in place of this computer\'s own', async () => {
    await withGuestRun('guest', async f => {
      f.home.installationXWingPk = Buffer.from((await createXWingDraft11Recipient(randomBytes(32))).publicKey).toString('base64url');
      await expect(f.prepare()).rejects.toMatchObject({ code: 'credential_scope_denied' });
      expect(f.order).toEqual(['mint']);
    });
  });

  it('says that the recovery key changed when the Home learns it between the check and the start', async () => {
    await withGuestRun('guest', async f => {
      const prepared = await f.prepare();
      f.home.recipientChanged = true;
      expect(await f.launch(prepared)).toMatchObject({ ok: false, result: { errorDetail: { kind: 'session_creation_access_refused', code: 'recipient_changed' } } });
    });
  });

  it('gives a step only the account it uses, sealed for its Session, and stops at one the guest could not lend', async () => {
    await withGuestRun('guest', async f => {
      const content = (apiKey: string) => ({ kind: 'connectedService' as const, authenticationModeId: 'api-key', credentialRevision: `csr_${'a'.repeat(22)}`,
        payload: { v: 1 as const, values: { apiKey } } });
      const signIns: RunSignIns = { defaultsByAgentTargetKey: {}, accounts: [
        { account: { service: anthropic, accountId: 'work' }, content: content('fixture-work-key') },
        { account: { service: anthropic, accountId: 'private' }, content: content('fixture-private-key') },
        { account: { service: anthropic, accountId: 'old' }, content: { refusal: 'access_only_expired', label: 'My subscription' } }] };
      const lending = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth, signIns } });
      const started = await f.launch(await f.prepare(lending, undefined, pick('work')));
      if (!started.ok) throw new Error(JSON.stringify(started.result));
      expect(f.order).toEqual(['mint', 'birth', 'key', 'grants', 'receipt', 'attach']);
      expect(f.home.grants).toMatchObject([{ sessionId: started.session.sessionId, machineId,
        grants: [{ credential: { kind: 'connectedService', service: anthropic, accountId: 'work' } }] }]);
      const sessionKey = await openResourceDataKeyEnvelope({ credentials: { encryption: { type: 'legacy', secret: secrets.guest } },
        dataEncryptionKey: String(f.births[0]?.dataEncryptionKey), purpose: 'session' });
      if (!sessionKey) throw new Error('The guest cannot open the step Session');
      const [lent] = f.home.grants;
      const grant = lent?.operation === 'set' ? lent.grants[0] : undefined;
      if (!grant) throw new Error('The Home got no grant');
      const installationXWingSeed = await readOrCreateInstallationXWingSeed(f.installation);
      const open = (key: Uint8Array | null) => openMachineSessionSecretGrantV1({ issuer: { homeId, accountId: 'bob' }, grant,
        sessionId: started.session.sessionId, machineId, installationId: f.installation.installationId,
        installationXWingSeed, sessionCipher: key && createSessionDataKeyCipher(key) });
      expect(await open(sessionKey)).toEqual(content('fixture-work-key'));
      expect(await open(null)).toBeNull();
      // The Home sees sealed bytes only, and the Session is given nothing about the other account.
      const published = JSON.stringify([f.home.grants, f.births, started.session]);
      for (const secret of ['fixture-work-key', 'fixture-private-key', '"private"']) expect(published).not.toContain(secret);

      const posts = f.post.mock.calls.length;
      await expect(f.prepare(lending, `workflow:${runId}:old`, pick('old'))).rejects.toMatchObject({ code: 'access_only_expired',
        message: 'Connected account: My subscription' });
      // A Pool without an account starts nothing, neither without one nor on what the owner of the computer is signed in to.
      await expect(f.prepare(lending, `workflow:${runId}:empty`, pickPool('empty'))).rejects.toMatchObject({ code: 'connected_account_not_lendable' });
      expect(f.post.mock.calls).toHaveLength(posts);
    });
  });

  it('starts a step with the guest\'s own Agent as their device sent it, its keys sealed for the Session', async () => {
    await withGuestRun('guest', async f => {
      const agent = (id: 'mine' | 'other') => ({ definition: AcpCatalogDefinitionV1Schema.parse({ id, name: id, title: id, launch: { kind: 'command', command: `/guest/${id}`, args: [] }, capabilities: { supportsLoadSession: false },
        env: { MODE: { t: 'literal', v: 'quiet' } }, createdAt: 1, updatedAt: 1 }), secretEnvironment: { [`${id.toUpperCase()}_KEY`]: `fixture-${id}-key` } });
      const signIns: RunSignIns = { defaultsByAgentTargetKey: {}, accounts: [], ownAgents: [agent('mine'), agent('other')] };
      const lending = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth, signIns } });
      const prepared = await f.prepare(lending, undefined, undefined, undefined, { kind: 'agent', identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'mine' });
      expect(readRestrictedSessionBirthCarrier(prepared.authorization)?.startValues).toEqual({
        agent: agent('mine').definition, secretEnvironmentNames: ['MINE_KEY'],
      });
      const started = await f.launch(prepared);
      if (!started.ok) throw new Error(JSON.stringify(started.result));
      const [lent] = f.home.grants;
      const grant = lent?.operation === 'set' ? lent.grants[0] : undefined;
      const sessionKey = await openResourceDataKeyEnvelope({ credentials: { encryption: { type: 'legacy', secret: secrets.guest } },
        dataEncryptionKey: String(f.births[0]?.dataEncryptionKey), purpose: 'session' });
      if (!grant || !sessionKey) throw new Error('The Home got no grant the guest can open');
      expect(await openMachineSessionSecretGrantV1({ issuer: { homeId, accountId: 'bob' }, grant, sessionId: started.session.sessionId, machineId,
        installationId: f.installation.installationId, installationXWingSeed: await readOrCreateInstallationXWingSeed(f.installation),
        sessionCipher: createSessionDataKeyCipher(sessionKey) })).toEqual({ kind: 'startEnvironment', values: { MINE_KEY: 'fixture-mine-key' } });
      // Only the Session's own process gets the key. The Home sees sealed bytes only, and nothing here names another step's Agent.
      const { restrictedEnvironment, ...rest } = started.session;
      expect(restrictedEnvironment).toEqual({ MINE_KEY: 'fixture-mine-key' });
      expect(JSON.stringify([f.home.grants, f.births, rest])).not.toMatch(/fixture-|guest\/other/u);
    });
  });

  it('hands only the selected guest Preset to the scoped Session runner', async () => {
    await withGuestRun('guest', async f => {
      const profile = (id: string) => RestrictedStartLaunchProfileV1Schema.parse({
        id, name: id, environmentVariables: [{ name: 'WORK_MODE', value: id }], createdAt: 1, updatedAt: 1, version: '1.0.0', isBuiltIn: false,
      });
      const selected = profile('guest-preset');
      const credentials = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: {
        ...f.held.heldWorkflowRun!.birth, launchProfiles: [profile('other-step'), selected],
      } });
      const prepared = await f.prepare(credentials, undefined, undefined, undefined, undefined, undefined, selected.id);
      expect(readRestrictedSessionBirthCarrier(prepared.authorization)?.startValues?.launchProfile).toEqual(selected);
    });
  });

  it('starts each guest Preset step with only its selected secret environment', async () => {
    await withGuestRun('guest', async f => {
      const profiles: ReadonlyArray<{ id: string; values: Record<string, string> }> = [
        { id: 'guest-first', values: { FIRST_TOKEN: 'fixture-first-preset-value' } },
        { id: 'guest-second', values: { SECOND_TOKEN: 'fixture-second-preset-value' } },
      ];
      const { sealWorkflowStartEnvironmentsV1 } = await import('@happier-dev/protocol/workflows/workflowRunSignInsV1');
      const { readInstallationXWingPublicKey } = await import('@/daemon/identity/readInstallationXWingPublicKey');
      const { randomBytes } = await import('node:crypto');
      const sealed = await sealWorkflowStartEnvironmentsV1({
        environments: profiles.map(({ id, values }) => ({ selection: { profileId: id }, values })),
        scope: { homeId, accountId: 'bob', runId, installationId: f.installation.installationId },
        recipientXWingPublicKey: decodeBase64(await readInstallationXWingPublicKey(f.installation), 'base64url'),
        randomBytes,
      });
      const credentials = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: {
        ...f.held.heldWorkflowRun!.birth,
        launchProfiles: profiles.map(({ id }) => RestrictedStartLaunchProfileV1Schema.parse({
          id, name: id, environmentVariables: [], createdAt: 1, updatedAt: 1, version: '1.0.0', isBuiltIn: false,
        })),
        signIns: { defaultsByAgentTargetKey: {}, accounts: [],
          startEnvironments: sealed },
      } });
      for (const { id, values } of profiles) {
        const prepared = await f.prepare(credentials, `workflow:${runId}:${id}`, undefined, undefined, undefined, undefined, id);
        expect(readRestrictedSessionBirthCarrier(prepared.authorization)?.startValues?.secretEnvironmentNames).toEqual(Object.keys(values));
        const started = await f.launch(prepared);
        if (!started.ok) throw new Error(JSON.stringify(started.result));
        expect(started.session.restrictedEnvironment).toEqual(values);
      }
      expect(JSON.stringify([f.home.grants, f.births]).includes('preset-value')).toBe(false);
    });
  });

  /** The guest's own Providers as their Run brings them: one they may use here, one without its key, one that isn't on for this computer. */
  const ids = ['work', 'other', 'elsewhere'];
  const grant = { v: 1 as const, connectionSecurityFingerprint: 'connection', confirmedAt: 1 };
  const catalog = ProviderConnectionsCatalogV1Schema.parse({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
    connections: ids.map(id => ({ v: 1, id, source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' }, role: 'named',
      displayName: `My ${id}`, displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 })),
    // "All machines" means the guest's own, so it doesn't count on this computer.
    accountGrants: [{ ...grant, connectionId: 'elsewhere' }],
    machineGrants: ['work', 'other'].map(connectionId => ({ ...grant, connectionId, machineId, endpointSetFingerprint: 'endpoints' })),
    secretBindingsByConnectionId: Object.fromEntries(ids.map(id => [id, { account: { apiKey: formatSharedSavedSecretRefV1(`${id}-key`) } }])) });
  const providers = readRunProvidersV1(ids, { snapshot: { status: 'ready', revision: 1, catalog }, definitions: [], computer: { kind: 'machine', machineId } });
  const providerKeys = [{ ref: formatSharedSavedSecretRefV1('work-key'), content: { value: 'fixture-work-key' } },
    { ref: formatSharedSavedSecretRefV1('other-key'), content: { refusal: 'hosted_worker_use_not_allowed' as const, label: 'Other key' } }];
  const model = (providerConnectionId: string, target: AgentExecutionTargetV1 = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }) => SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 1, ref: { source: 'account_provider_connection',
    agentTargetKey: buildBackendTargetKeyV2(target), providerConnectionId, modelId: 'model-a' } });

  it('starts a step on the guest\'s own Provider with that one key only, and stops by name at one it can\'t use here', async () => {
    await withGuestRun('guest', async f => {
      const lending = (signIns: RunSignIns) => bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth, signIns } });
      const lent = lending({ defaultsByAgentTargetKey: {}, accounts: [], providers, providerKeys });
      const prepare = (credentials: StoredCredentials, id: string) => f.prepare(credentials, `workflow:${runId}:${id}`, undefined, undefined, undefined, undefined, undefined, model(id));

      const prepared = await prepare(lent, 'work');
      expect(readRestrictedSessionBirthCarrier(prepared.authorization)?.startValues).toMatchObject({ provider: { machineId, catalog: { connections: [{ id: 'work' }] } } });
      expect(JSON.stringify(readRestrictedSessionBirthCarrier(prepared.authorization)?.startValues)).not.toMatch(/fixture-|other|elsewhere/u);
      const started = await f.launch(prepared);
      if (!started.ok) throw new Error(JSON.stringify(started.result));
      const [granted] = f.home.grants;
      const sealed = granted?.operation === 'set' ? granted.grants[0] : undefined;
      const sessionKey = await openResourceDataKeyEnvelope({ credentials: { encryption: { type: 'legacy', secret: secrets.guest } },
        dataEncryptionKey: String(f.births[0]?.dataEncryptionKey), purpose: 'session' });
      if (!sealed || !sessionKey) throw new Error('The Home got no grant the guest can open');
      expect(await openMachineSessionSecretGrantV1({ issuer: { homeId, accountId: 'bob' }, grant: sealed, sessionId: started.session.sessionId, machineId,
        installationId: f.installation.installationId, installationXWingSeed: await readOrCreateInstallationXWingSeed(f.installation),
        sessionCipher: createSessionDataKeyCipher(sessionKey) })).toEqual({ kind: 'startEnvironment', values: { HAPPIER_SESSION_PROVIDER_KEY_1: 'fixture-work-key' } });
      // Only the Session's own process gets the key.
      const { restrictedEnvironment, ...rest } = started.session;
      expect(restrictedEnvironment).toEqual({ HAPPIER_SESSION_PROVIDER_KEY_1: 'fixture-work-key' });
      expect(JSON.stringify([f.home.grants, f.births, rest])).not.toContain('fixture-work-key');

      const posts = f.post.mock.calls.length;
      await expect(prepare(lent, 'other')).rejects.toMatchObject({ code: 'hosted_worker_use_not_allowed', message: 'Provider connection: Other key' });
      await expect(prepare(lent, 'elsewhere')).rejects.toMatchObject({ code: 'provider_not_enabled_on_machine', message: 'Provider connection: My elsewhere' });
      // An App that doesn't send connections yet: never the sign-in of the computer's owner in its place.
      await expect(prepare(lending({ defaultsByAgentTargetKey: {}, accounts: [] }), 'work')).rejects.toMatchObject({ code: 'placement_cannot_use_provider' });
      expect(f.post.mock.calls).toHaveLength(posts);
    });
  });

  it('gives the Session of a step with an own Agent and an own Provider the keys of both', async () => {
    await withGuestRun('guest', async f => {
      const agentTarget = { kind: 'agent' as const, identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'mine' };
      const definition = AcpCatalogDefinitionV1Schema.parse({ id: 'mine', name: 'mine', title: 'mine', launch: { kind: 'command', command: '/guest/mine', args: [] },
        capabilities: { supportsLoadSession: false }, env: {}, createdAt: 1, updatedAt: 1 });
      const signIns: RunSignIns = { defaultsByAgentTargetKey: {}, accounts: [], providers, providerKeys, ownAgents: [{ definition, secretEnvironment: { MINE_KEY: 'fixture-mine-key' } }] };
      const lending = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth, signIns } });
      const started = await f.launch(await f.prepare(lending, undefined, undefined, undefined, agentTarget, undefined, undefined, model('work', agentTarget)));
      if (!started.ok) throw new Error(JSON.stringify(started.result));
      expect(started.session.restrictedEnvironment).toEqual({ MINE_KEY: 'fixture-mine-key', HAPPIER_SESSION_PROVIDER_KEY_1: 'fixture-work-key' });
    });
  });

  it('gives a step with a Pool the account that Pool used when the Run started', async () => {
    await withGuestRun('guest', async f => {
      const signIns: RunSignIns = { defaultsByAgentTargetKey: {}, pools: [{ service: anthropic, groupId: 'pool', accountId: 'spare' }],
        accounts: ['work', 'spare'].map(accountId => ({ account: { service: anthropic, accountId }, content: { kind: 'connectedService' as const,
          authenticationModeId: 'api-key', credentialRevision: `csr_${'a'.repeat(22)}`, payload: { v: 1 as const, values: { apiKey: `fixture-${accountId}` } } } })) };
      const lending = bindHeldWorkflowRun({ ...f.guest }, { runId, birth: { ...f.held.heldWorkflowRun!.birth, signIns } });
      const prepared = await f.prepare(lending, undefined, pickPool('pool'));
      expect(prepared.admission.input.connectedServices).toEqual(pick('spare'));
      const started = await f.launch(prepared);
      if (!started.ok) throw new Error(JSON.stringify(started.result));
      expect(f.home.grants).toMatchObject([{ sessionId: started.session.sessionId, grants: [{ credential: { kind: 'connectedService', service: anthropic, accountId: 'spare' } }] }]);
    });
  });

  it('starts nothing without the guest Run it holds', async () => {
    await withGuestRun('guest', async f => {
      await expect(f.prepare(f.guest)).rejects.toMatchObject({ code: 'credential_scope_denied' });
      const foreign = bindHeldWorkflowRun({ ...f.guest }, { runId: '22222222-2222-4222-8222-222222222222', birth: f.held.heldWorkflowRun!.birth });
      await expect(f.prepare(foreign)).rejects.toMatchObject({ code: 'credential_scope_denied' });
      expect(f.post).not.toHaveBeenCalled();
      expect(decodeBase64(f.held.heldWorkflowRun!.birth.runDataKey)).toEqual(f.runDataKey);
    });
  });
});
