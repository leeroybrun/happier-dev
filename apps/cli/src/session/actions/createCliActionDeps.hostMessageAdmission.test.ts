import fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApprovalRequestV2Schema, ExternalActionExecutionAuthorizationV1Schema, SessionInputRequestV1Schema, type ApprovalRequest } from '@happier-dev/protocol';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { API_TOKEN_FULL_GRANT_V1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { registerDaemonExternalActionRoute } from '@/daemon/externalActions/registerDaemonExternalActionRoute';
import { configuration } from '@/configuration';
import { ExternalActionMachineBootstrapV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { z } from 'zod/mini';
import { ArtifactHttpReadV1Schema, type ArtifactHttpReadV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { decodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { artifactReadResponse } from '@/testkit/http/artifactHome';
import { readCarrierMutation } from '@/api/artifacts/accountArtifactStore.testkit';
import { createSocketTransportAdapter } from '@happier-dev/sync-client';
import { createApiSessionSocketStub, createSealedRpcSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SessionPendingMessageComposerAdmissionPrepareRequestV1Schema } from '@happier-dev/protocol/sessions/userMessageRpc';
import { createTargetComposerAttachmentRegistry } from '@/plugins/runtime/lifecycle/contributions/targetComposerAttachments';
import { createAccountEncryptionCurrentnessFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createDaemonSessionAccountActionExecutor } from '@/daemon/agentRuntime/createDaemonSessionAccountActionExecutor';
import { createDaemonApprovalExecutionOriginCurrentnessFromCredentials } from '@/daemon/externalActions/daemonExternalActionTargetResolver';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { prepareAcpTranscriptDispatch } from '@/api/session/outbound/transcriptDispatch';
import { resolveAcpSessionMessageRole } from '@/api/session/messageRole/resolveAcpSessionMessageRole';
import { createActionToolExecutorBridge } from '@/agent/tools/happierTools/createActionToolExecutorBridge';
import { createCliActionDeps } from './createCliActionDeps';
import { SessionMessageSendResultV1Schema, SessionInputRequestV2Schema, deriveWorkflowSessionInputLocalIdV2 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { WorkflowAcceptedAuthorizationV1Schema } from '@happier-dev/protocol/workflows/workflowDefinitionV1';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const sockets = vi.hoisted(() => ({ connect: vi.fn() }));
// HTTP is the Home boundary; Action composition, input policy and serialization stay real.
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  return { ...actual, default: { ...actual.default, ...http } };
});
vi.mock('@/api/session/sockets', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api/session/sockets')>();
  return { ...actual,
    createSessionScopedSocketConnection: sockets.connect,
    createUserScopedSocketConnection: sockets.connect,
    acquireSharedUserScopedSocket: () => null,
  };
});

describe('CLI host Message admission', () => {
  beforeEach(() => vi.resetAllMocks());
  it('keeps the automation ceiling when notifying the Session that its attachment was accepted', async () => {
    const sessionId = 'cmv3attachmentacceptanceaa';
    const credentials = { token: 'test-account-token', encryption: null };
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith('/pending')) return { status: 200, data: { pending: [] } };
      if (url.includes('/messages/by-local-id/')) throw Object.assign(new Error('Missing input'), {
        isAxiosError: true, response: { status: 404, data: { error: 'Message not found' } },
      });
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: true, encryptionMode: 'plain', machineId: 'machine-1',
        metadata: JSON.stringify({ machineId: 'machine-1' }),
      }) } };
      throw new Error(`Unexpected attachment HTTP read: ${url}`);
    });
    let acceptedUnder: unknown;
    sockets.connect.mockImplementation((options: { authorityCeiling?: 'account_automation' }) => {
      const socket = createSealedRpcSocketStub(null, ({ method, params }) => {
        if (method.endsWith(SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_PREPARE_V1)) {
          expect(options.authorityCeiling).toBe('account_automation');
          const input = SessionPendingMessageComposerAdmissionPrepareRequestV1Schema.parse(params);
          return { ok: true, text: input.text, structuredInput: input.structuredInput, stagedMediaHandles: [] };
        }
        if (method.endsWith(SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_ACCEPTED_V1)) {
          acceptedUnder = options;
          return { ok: true };
        }
        throw new Error(`Unexpected attachment RPC: ${method}`);
      });
      return { socket, transport: createSocketTransportAdapter(socket) };
    });
    const registry = createTargetComposerAttachmentRegistry({
      declaredAttachments: [{ attachment: { pluginId: 'acme.plugin', localId: 'entry' },
        title: { key: 'entry.title', fallback: 'Entry' }, cardinality: 'many', valueSchema: { type: 'string' } }],
      targetRegistrations: [], activateAttachmentOnDemand: async () => {},
      resolveOccurrenceLifecycle: () => ({ isCurrent: () => true, retirementSignal: new AbortController().signal }),
      createInvocationContext: () => { throw new Error('The receiving Session prepares the attachment'); },
    });
    const deps = createCliActionDeps({
      token: credentials.token, credentials, sessionId, mode: 'plain', ctx: null,
      composerAttachmentPreparationTarget: 'session', resolveComposerAttachmentSendPreparation: () => registry,
      machineAdmissionTransport: async request => ({ status: 'accepted', localId: request.localId }),
    });
    await expect(deps.sessionSendMessage({
      context: { surface: 'plugin', authority: 'account_automation',
        actionCaller: { kind: 'plugin', pluginId: 'acme.plugin', contributionLocalId: 'send' } },
      sessionId, message: 'Read this', callerSurface: 'plugin', idempotencyKey: 'message-attachment',
      actionCaller: { kind: 'plugin', pluginId: 'acme.plugin', contributionLocalId: 'send' },
      requestedAction: { v: 1, kind: 'enqueue' },
      attachments: [{ attachmentLocalId: 'entry', value: { key: 'entry-1', value: 'Notes', presentation: { label: 'Notes' } } }],
    })).resolves.toMatchObject({ status: 'accepted' });
    await vi.waitFor(() => expect(acceptedUnder).toBeDefined());
    expect(acceptedUnder).toMatchObject({ authorityCeiling: 'account_automation' });
  });

  it.each(['own', 'other'] as const)('wakes a stopped Session for a plugin message with an attachment only for %s Account', async requester => {
    const sessionId = 'cmv3attachmentwakeaaaaaaa';
    const token = `header.${Buffer.from(JSON.stringify({ sub: 'owner' })).toString('base64url')}.signature`;
    const accountId = requester === 'own' ? 'owner' : 'guest';
    const target = { kind: 'machine', machineId: 'machine-1' } as const;
    // The person pressed the plugin's own Action; its proof covers that Action, not a Session start.
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'press-proof', binding: {
      accountId, principalId: accountId, credentialId: 'press', grant: API_TOKEN_FULL_GRANT_V1,
      serverIdentityId: 'home', machineId: 'machine-1', custodianAccountId: 'owner', installationId: 'installation-1',
      actionId: 'action.invoke', requestId: 'press-1', target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({
        v: 1, requestId: 'press-1', target, input: {} }), accountEncryptionMode: 'plain' } });
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith('/pending')) return { status: 200, data: { pending: [] } };
      if (url.includes('/messages/by-local-id/')) throw Object.assign(new Error('Missing input'), {
        isAxiosError: true, response: { status: 404, data: { error: 'Message not found' } },
      });
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: false, encryptionMode: 'plain', machineId: 'machine-1',
        metadata: JSON.stringify({ machineId: 'machine-1', path: '/work', flavor: 'claude' }),
      }) } };
      throw new Error(`Unexpected attachment HTTP read: ${url}`);
    });
    const started: unknown[] = [];
    const deps = createCliActionDeps({
      token, credentials: { token, encryption: null }, sessionId, mode: 'plain', ctx: null,
      serverIdentityId: 'home', externalActionMachineRequestPrivateKey: new Uint8Array(64),
      externalActionMachineInstallationId: 'installation-1',
      composerAttachmentPreparationTarget: 'session', resolveComposerAttachmentSendPreparation: () => createTargetComposerAttachmentRegistry({
        declaredAttachments: [{ attachment: { pluginId: 'acme.plugin', localId: 'entry' },
          title: { key: 'entry.title', fallback: 'Entry' }, cardinality: 'many', valueSchema: { type: 'string' } }],
        targetRegistrations: [], activateAttachmentOnDemand: async () => {},
        resolveOccurrenceLifecycle: () => ({ isCurrent: () => true, retirementSignal: new AbortController().signal }),
        createInvocationContext: () => { throw new Error('The receiving Session prepares the attachment'); },
      }),
      machineActionDirectTargetTransport: { machineId: 'machine-1', invoke: async (_method, request) => {
        started.push(request);
        return { type: 'success', sessionId };
      } },
      machineAdmissionTransport: async request => ({ status: 'accepted', localId: request.localId }),
    });
    await deps.sessionSendMessage({
      sessionId, message: 'Build this', callerSurface: 'plugin', idempotencyKey: 'message-wake',
      actionCaller: { kind: 'plugin', pluginId: 'acme.plugin', contributionLocalId: 'send' },
      requestedAction: { v: 1, kind: 'enqueue' },
      context: { surface: 'plugin', authority: 'present_user', externalActionTarget: target, externalActionExecutionAuthorization: root },
      attachments: [{ attachmentLocalId: 'entry', value: { key: 'entry-1', value: 'Notes', presentation: { label: 'Notes' } } }],
    });
    expect(started).toHaveLength(requester === 'own' ? 1 : 0);
  });

  it.each([false, true])('admits Workflow Message input with its retained source authority (mediated=%s)', async mediated => {
    const accountId = 'workflow-owner';
    const sessionId = 'cmv3workflowmessageaaaaaa';
    const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null };
    const workflow = { purpose: 'invocation', runId: 'workflow-run', invocationRecordId: 'workflow-input' } as const;
    const sourceAuthority = { mediatorPluginId: 'happier.channels', sourceRef: 'channels:binding:binding-1',
      sourceRevisionOrEpoch: '4:7', remoteApprovalMaxScope: 'session' } as const;
    const authorization = WorkflowAcceptedAuthorizationV1Schema.parse({ admittedPermissionCeiling: 'default',
      principal: { kind: 'api', accountId, principalId: accountId, credentialId: '8f250f0e-4f31-4f7d-8f68-61638b73b526' },
      ...(mediated ? { sourceAuthority } : {}),
    });
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: true, encryptionMode: 'plain', machineId: 'workflow-machine',
        metadata: JSON.stringify({ machineId: 'workflow-machine', permissionMode: 'default' }),
      }) } };
      throw new Error(`Unexpected Workflow Message HTTP read: ${url}`);
    });
    const admitted: unknown[] = [];
    const deps = createCliActionDeps({ token, credentials, sessionId, mode: 'plain', ctx: null,
      machineAdmissionTransport: async request => {
        if (request.content.t !== 'plain') throw new Error('Expected plain Workflow Message');
        const body = request.content.v;
        if (!body || typeof body !== 'object' || !('meta' in body) || !body.meta || typeof body.meta !== 'object') {
          throw new Error('Expected protected Workflow Message metadata');
        }
        admitted.push(SessionInputRequestV2Schema.parse(Reflect.get(body.meta, 'happierInputRequestV1')));
        return { status: 'accepted', localId: request.localId };
      },
    });
    const result = await deps.sessionSendMessage!({ sessionId, message: 'Continue the Workflow',
      requestedAction: { v: 1, kind: 'enqueue' }, actionCaller: { kind: 'workflowRun', runId: workflow.runId, authorization },
      context: { surface: 'agent', authority: 'account_automation', workflowSessionInput: workflow },
    });
    expect(result).toMatchObject({ status: 'accepted', localId: deriveWorkflowSessionInputLocalIdV2(workflow) });
    expect(admitted).toEqual([{ v: 2, producer: 'workflow', caller: { kind: 'host' }, workflow,
      permission: { requestedPermissionCeiling: 'default' }, ...(mediated ? { sourceAuthority } : {}) }]);
    expect(http.post).not.toHaveBeenCalled();
  });
  it('keeps the original host input record for a retained approval result', async () => {
    const accountId = 'approval-owner';
    const serverId = 'approval-profile';
    const serverIdentityId = 'srv_approval_home';
    const sessionId = 'cmv3approvalresultaaaaaaa';
    const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null, credentialProvenance: 'stored_session' as const };
    const attribution = { requestRef: 'original-input', requester: { accountId, serverId: serverIdentityId },
      persona: { serverId: serverIdentityId, sessionId }, origin: null };
    const writes: unknown[] = [];
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/profile')) return { status: 200, data: { id: accountId } };
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200,
        data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: true, encryptionMode: 'plain', machineId: 'approval-machine',
        metadata: JSON.stringify({ machineId: 'approval-machine', permissionMode: 'yolo', model: 'current-model' }),
      }) } };
      throw new Error(`Unexpected approval-result HTTP read: ${url}`);
    });
    http.post.mockImplementation(async (_url: string, body: unknown) => {
      writes.push(body); return { status: 200, data: { didWrite: true, terminal: false } };
    });
    const deps = createCliActionDeps({ token, credentials, sessionId: 'cli-global', mode: 'plain', ctx: null,
      serverId, serverHttpBaseUrl: resolveServerHttpBaseUrl(), serverIdentityId, machineAdmissionTransport: async request => {
        writes.push(request);
        return { status: 'accepted', localId: 'approval-result:retained' };
      } });
    const result = await deps.sessionSendMessage!({ sessionId, message: 'Recorded Action result',
      localId: 'approval-result:retained', requestedAction: { v: 1, kind: 'enqueue' }, reply: 'none',
      actionCaller: { kind: 'host' }, callerSurface: 'mcp',
      context: { surface: 'mcp', authority: 'account_automation', runtimeAccountId: accountId, serverId,
        serverIdentityId, actionCaller: { kind: 'host' }, actionRequestAttributionV1: attribution },
    });
    expect(result).toMatchObject({ status: 'accepted', localId: 'approval-result:retained' });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ content: { t: 'plain', v: {
      role: 'user', content: { type: 'text', text: 'Recorded Action result' }, meta: {
        sentFrom: 'cli', source: 'ui', happierProvenanceV1: { v: 1, kind: 'host', producer: 'happierMcp' },
        happierInputRequestV1: { v: 1, producer: 'happierMcp', caller: { kind: 'host' }, permission: {},
          actionRequestAttributionV1: attribution },
      },
    } } });
  });
  it.each(['retained_alias', 'missing_machine'] as const)(
    'preserves the approval-result admission failure for %s', async failure => {
    const accountId = 'approval-owner';
    const serverId = 'approval-profile';
    const serverIdentityId = 'srv_approval_home';
    const sessionId = 'cmv3approvalresultaaaaaaa';
    const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null, credentialProvenance: 'stored_session' as const };
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/profile')) return { status: 200, data: { id: accountId } };
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200,
        data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: false, encryptionMode: 'plain',
        machineId: failure === 'missing_machine' ? null : 'approval-machine',
        metadata: JSON.stringify(failure === 'missing_machine' ? {} : { machineId: 'approval-machine' }),
      }) } };
      throw new Error(`Unexpected approval-result HTTP read: ${url}`);
    });
    const deps = createCliActionDeps({ token, credentials, sessionId: 'cli-global', mode: 'plain', ctx: null,
      serverId, serverHttpBaseUrl: resolveServerHttpBaseUrl(), serverIdentityId });
    const result = await deps.sessionSendMessage!({ sessionId, message: 'Recorded Action result',
      localId: 'approval-result:retained', requestedAction: { v: 1, kind: 'enqueue' }, reply: 'none',
      actionCaller: { kind: 'host' }, callerSurface: 'mcp',
      context: { surface: 'mcp', authority: 'account_automation', runtimeAccountId: accountId, serverId,
        serverIdentityId, actionCaller: { kind: 'host' }, actionRequestAttributionV1: {
          requestRef: 'original-input', requester: { accountId, serverId },
          persona: { serverId, sessionId }, origin: null,
        } },
    });
    expect(result).toMatchObject({ status: 'rejected', code: failure === 'retained_alias'
      ? 'session_input_unauthorized' : 'session_input_target_unavailable' });
    expect(http.post).not.toHaveBeenCalled();
  });
  it.each([
    { decision: 'reject', draft: true }, { decision: 'cancel', draft: true }, { decision: 'reject', draft: false },
  ] as const)('settles a Discussion $decision at its captured Home without a live publisher (draft: $draft)', async ({ decision, draft }) => {
    const token = `header.${Buffer.from(JSON.stringify({ sub: 'draft-account' })).toString('base64url')}.signature`;
    const sessionId = 'draft-session';
    const requestLocalId = 'discussion:original';
    const correlation = { discussionId: 'discussion-1', messageId: 'question-1', acceptedTurnId: 'draft-turn' };
    const publication = { kind: 'failed' as const, failure: { code: 'approval_rejected' as const,
      phase: 'action_admission' as const, retryable: false } };
    const operation = draft ? { kind: 'discussion_review' as const, ...correlation, decision }
      : { kind: 'discussion_publication' as const, ...correlation, approvalArtifactId: 'confirmation', publication };
    const progress = { v: 1, mode: 'return', discussion: { discussionId: operation.discussionId,
      messageId: operation.messageId, throughSeq: 1, participantSessionId: sessionId }, acceptedTurnId: operation.acceptedTurnId,
      disposition: 'released', ...(draft ? { outcome: { kind: 'declined' } }
        : { outcome: { kind: 'answer', result: { sessionId, messageId: 'native-answer' } }, returnPublication: publication }) };
    const writes: unknown[] = [];
    http.post.mockImplementation(async (url: string, body: unknown) => {
      writes.push({ url, body });
      return { status: 200, data: { v: 1, ok: true, progress } };
    });
    const deps = createCliActionDeps({ token, credentials: { token, encryption: null }, sessionId: 'daemon-global',
      mode: 'plain', ctx: null, serverId: 'draft-home', serverHttpBaseUrl: 'https://draft-home.example' });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId: 'draft-home',
      runtimeAccountId: 'draft-account' };
    expect(await deps.sessionMessageReply!({ sessionId, requestLocalId, reviewDecision: operation, context,
      serverId: 'draft-home' })).toMatchObject({ v: 1, ok: true, progress });
    expect(writes).toEqual([{ url: `https://draft-home.example/v2/sessions/${sessionId}/messages/by-local-id/${encodeURIComponent(requestLocalId)}/reply`,
      body: operation }]);
    expect(await deps.sessionMessageReply!({ sessionId, requestLocalId, reviewDecision: operation,
      context: { ...context, authority: 'account_automation' }, serverId: 'draft-home' }))
      .toMatchObject({ ok: false, error: 'forbidden' });
    expect(await deps.sessionMessageReply!({ sessionId, requestLocalId, reviewDecision: operation,
      context, serverId: 'foreign-home' })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(writes).toHaveLength(1);
  });
  it.each([false, true])('admits Voice later-return only through a current person approval (origin Machine changed:%s)', async originMachineChanged => {
    const receiverId = 'cmv3voiceapprovalaaaaaaa';
    const returnToSessionId = 'bound-voice-session';
    const localId = 'voice-approved-ask';
    const accountId = 'voice-account';
    const serverId = 'voice-home';
    const serverIdentityId = 'srv_voice_approval';
    const machineId = 'voice-machine';
    const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null };
    let currentMachineId = machineId;
    const artifacts = new Map<string, ArtifactHttpReadV1>();
    const readApproval = () => {
      const artifact = [...artifacts.values()][0];
      if (!artifact) return null;
      const body = z.object({ body: z.string() }).parse(decodePlainArtifactStoredContent(artifact.body));
      return ApprovalRequestV2Schema.parse(JSON.parse(body.body));
    };
    const writes: unknown[] = [];
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/profile')) return { status: 200, data: { id: accountId } };
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
      if (url.includes('/v1/artifacts/')) {
        const artifact = artifacts.get(new URL(url).pathname.split('/')[3]!);
        return { status: artifact ? 200 : 404, data: artifact ?? {} };
      }
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith(`/v2/sessions/${receiverId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: receiverId, active: true, encryptionMode: 'plain', machineId: currentMachineId,
        metadata: JSON.stringify({ machineId: currentMachineId }),
      }) } };
      if (url.endsWith(`/v1/machines/${currentMachineId}`)) return { status: 200, data: {
        machine: { ...ExternalActionMachineBootstrapV1Schema.parse({ id: currentMachineId, kind: 'persistent',
          active: true, managedMachineRef: null, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
          revokedAt: null, replacedByMachineId: null }), presenceProtocolVersion: 1 },
      } };
      throw new Error(`Unexpected Voice approval HTTP read: ${url}`);
    });
    http.post.mockImplementation(async (url: string, body: unknown) => {
      if (url.endsWith('/v1/artifacts/read')) return artifactReadResponse(body, id => artifacts.get(id) ?? null);
      if (new URL(url).pathname.startsWith('/v1/artifacts')) {
        const mutation = readCarrierMutation(body);
        const id = typeof mutation.id === 'string' ? mutation.id : new URL(url).pathname.split('/')[3]!;
        const previous = artifacts.get(id);
        if (previous) {
          expect(mutation.expectedHeaderVersion).toBe(previous.headerVersion);
          expect(mutation.expectedBodyVersion).toBe(previous.bodyVersion);
        }
        const version = (previous?.bodyVersion ?? 0) + 1;
        const artifact = z.object(ArtifactHttpReadV1Schema.shape).parse({ ...previous, ...mutation, id,
          ownerAccountId: accountId, access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
          headerVersion: version, bodyVersion: version, seq: version, createdAt: 1, updatedAt: version });
        artifacts.set(id, artifact);
        return { status: 200, data: { ...artifact, created: !previous, success: true } };
      }
      if (url.endsWith('/pending')) { writes.push(body); return { status: 200, data: { didWrite: true, terminal: false } }; }
      expect(body).toEqual({ kind: 'release' });
      return { status: 200, data: { v: 1, ok: true, progress: { v: 1, mode: 'return',
        humanOrigin: { sessionId: returnToSessionId }, disposition: 'return_pending' } } };
    });
    const currentness = createDaemonApprovalExecutionOriginCurrentnessFromCredentials({ credentials,
      machineId, serverId, serverApiUrl: resolveServerHttpBaseUrl(),
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId, machineId: currentMachineId }) });
    const executor = createActionExecutor({
      ...createCliActionDeps({ token, credentials, sessionId: 'daemon-global', mode: 'plain', ctx: null }),
      // Home HTTP is the persistence boundary; approval creation, claim and replay stay real.
      isApprovalExecutionOriginCurrent: currentness,
    });
    const input = { sessionId: receiverId, message: 'Return the answer here.', localId, reply: 'return', returnToSessionId };
    const approval = await executor.execute('session.message.send', input, { surface: 'voice', authority: 'account_automation',
      actionCaller: { kind: 'host' }, runtimeAccountId: accountId, serverId, serverIdentityId,
      defaultSessionId: returnToSessionId, defaultSessionMachineId: machineId, actionRequestId: 'voice-call' });
    const artifactId = [...artifacts.keys()][0];
    if (!artifactId) throw new Error('Missing persisted Voice approval');
    expect(approval, JSON.stringify(approval)).toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId } });
    expect(writes).toEqual([]);
    expect(readApproval()).toMatchObject({ actionArgs: input, executionOriginV1: {
      authority: 'account_automation', surface: 'voice', caller: { kind: 'host' },
    } });
    const automatedDecision = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, {
      surface: 'api', authority: 'account_automation', runtimeAccountId: accountId, serverId, serverIdentityId,
      externalActionCredential: { accountId, principalId: 'token', credentialId: 'token',
        grant: { ...API_TOKEN_FULL_GRANT_V1, approve: true } },
    });
    expect(automatedDecision, JSON.stringify(automatedDecision)).toMatchObject({ ok: false, errorCode: 'present_user_required' });
    expect(readApproval()).toMatchObject({ status: 'open' });
    expect(writes).toEqual([]);
    if (originMachineChanged) currentMachineId = 'replacement-machine';
    const decision = await executor.execute('approval.request.decide', { artifactId, decision: 'approve' }, {
      surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, runtimeAccountId: accountId,
      serverId, serverIdentityId, defaultSessionId: 'a-different-visible-session',
    });
    if (originMachineChanged) {
      expect(decision).toEqual({ ok: false, errorCode: 'approval_stale', error: 'approval_stale',
        effectAttempted: false, details: { reason: 'machine_changed' } });
      expect(readApproval()).toMatchObject({ status: 'approved', decision: { kind: 'approve', authority: 'present_user' } });
      expect(readApproval()).not.toHaveProperty('execution');
    } else {
      expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true,
        result: { status: 'executed', execution: { ok: true, result: { status: 'accepted', localId } } } });
    }
    expect(writes).toEqual(originMachineChanged ? [] : [expect.objectContaining({ reply: {
      mode: 'return', humanOrigin: { sessionId: returnToSessionId },
    }, content: { t: 'plain', v: expect.objectContaining({ meta: expect.objectContaining({
      happierInputRequestV1: expect.objectContaining({ caller: { kind: 'host' }, replyIntent: {
        mode: 'return', humanOrigin: { sessionId: returnToSessionId },
      } }),
    }) }) } })]);
  });
  it('does not turn a Voice approval waiver into human return authority', async () => {
    const sessionId = 'cmv3voicewaiveraaaaaaaaaa';
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: {
        session: createSessionRecordFixture({ id: sessionId, active: true, encryptionMode: 'plain',
          machineId: 'voice-machine', metadata: JSON.stringify({ machineId: 'voice-machine' }) }),
      } };
      if (url.endsWith('/v1/machines/voice-machine')) return { status: 200, data: {
        machine: { ...ExternalActionMachineBootstrapV1Schema.parse({ id: 'voice-machine', kind: 'persistent',
          active: true, managedMachineRef: null, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
          revokedAt: null, replacedByMachineId: null }), presenceProtocolVersion: 1 },
      } };
      throw new Error(`Unexpected Voice waiver HTTP read: ${url}`);
    });
    const approvals: ApprovalRequest[] = [];
    const executor = createActionExecutor({
      ...createCliActionDeps({ token: 'test-account-token', sessionId: 'daemon-global', mode: 'plain', ctx: null,
        credentials: { token: 'test-account-token', encryption: null } }),
      approvalsCreate: async ({ request }) => { approvals.push(request); return { artifactId: 'must-not-be-created' }; },
    });
    const input = { sessionId, message: 'Return it.', reply: 'return', returnToSessionId: 'bound-voice-session' };
    const result = await executor.execute('session.message.send', input, { surface: 'voice', authority: 'account_automation',
      actionCaller: { kind: 'host' }, actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
        approvalWaivedSurfaces: { 'session.message.send': ['voice'] } }) });
    expect(result).toEqual({ ok: true,
      result: { status: 'rejected', code: 'session_input_untrusted_assertion' },
      automationNotices: [{ code: 'action_automations_not_checked', reason: 'matching_unavailable' }],
    });
    expect(approvals).toEqual([]);
    expect(http.post).not.toHaveBeenCalled();
  });
  it.each([false, true])('admits a human-origin Ask through the Action front door with its exact return destination (structured:%s)', async structured => {
    const receiverId = 'cmv3humanadmissionaaaaaaa';
    const localId = 'human-ask-input';
    const humanOrigin = { sessionId: 'cmv3humancomposeraaaaaaaa' };
    let admitted: unknown;
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith(`/v2/sessions/${receiverId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: receiverId, active: true, encryptionMode: 'plain', machineId: 'machine-1', metadata: JSON.stringify({ machineId: 'machine-1' }),
      }) } };
      if (url.endsWith(`/v2/sessions/${humanOrigin.sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: humanOrigin.sessionId, active: true, encryptionMode: 'plain', machineId: 'machine-1',
        metadata: JSON.stringify({ machineId: 'machine-1' }),
      }) } };
      if (url.endsWith('/v1/machines/machine-1')) return { status: 200, data: {
        machine: { ...ExternalActionMachineBootstrapV1Schema.parse({ id: 'machine-1', kind: 'persistent',
          active: true, managedMachineRef: null, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
          revokedAt: null, replacedByMachineId: null }), presenceProtocolVersion: 1 },
      } };
      throw new Error(`Unexpected human Ask HTTP read: ${url}`);
    });
    http.post.mockImplementation(async (url: string, body: unknown) => {
      if (url.endsWith('/pending')) { admitted = body; return { status: 200, data: { didWrite: true, terminal: false } }; }
      expect(body).toEqual({ kind: 'release' });
      return { status: 200, data: { v: 1, ok: true, progress: { v: 1, mode: 'return', humanOrigin, disposition: 'return_pending' } } };
    });
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId: humanOrigin.sessionId, mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null },
      machineAdmissionTransport: async () => { throw new Error('Human Ask must retain its authenticated Account requester'); } });
    const executor = createActionExecutor(deps);
    const structuredInput = { v: 1, mentions: [{ kind: 'happier.session', ref: 'session:source-session', token: '@source' }] };
    const input = { sessionId: receiverId, message: '@source Which revision?', localId, reply: 'return', returnToSessionId: humanOrigin.sessionId,
      ...(structured ? { structuredInput } : {}),
      requestedAction: { v: 1, kind: 'enqueue' } };
    const accepted = await executor.execute('session.message.send', input, {
      surface: 'ui', authority: 'present_user', serverId: 'home', defaultSessionId: humanOrigin.sessionId,
    });
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, result: { status: 'accepted', localId } });
    expect(admitted).toMatchObject({ reply: { mode: 'return', humanOrigin }, content: { t: 'plain', v: {
      meta: { happierInputRequestV1: { producer: 'happierApp', replyIntent: { mode: 'return', humanOrigin } } },
    } } });
    if (structured) expect(admitted).toMatchObject({ content: { t: 'plain', v: { meta: { happierStructuredInputV1: structuredInput } } } });
    admitted = undefined;
    expect(await executor.execute('session.message.send', input, {
      surface: 'agent', serverId: 'home', defaultSessionId: humanOrigin.sessionId,
    })).toMatchObject({ ok: false });
    expect(admitted).toBeUndefined();
  });
  it('refuses return without an admitted source Session before publishing an input', async () => {
    http.post.mockClear();
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId: 'receiver', mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null } });
    expect(await deps.sessionSendMessage({ sessionId: 'receiver', message: 'Return the result', reply: 'return',
      context: { surface: 'cli', authority: 'present_user' }, callerSurface: 'cli', actionCaller: { kind: 'host' },
      requestedAction: { v: 1, kind: 'enqueue' } })).toEqual({ status: 'rejected', code: 'session_input_untrusted_assertion' });
    expect(http.post).not.toHaveBeenCalled();
  });

  it.each(['wait', 'return'] as const)('refuses sourceful %s without its actual source publisher before publishing', async reply => {
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId: 'source-session', mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null },
      getCurrentSessionWorkDepth: () => 0, getCurrentTurnWorkDepth: () => 0 });
    expect(await deps.sessionSendMessage({ sessionId: 'receiver', message: 'Answer this input', reply,
      sessionInputSource: { sourceSessionId: 'source-session', sourceTurnId: 'source-turn', via: 'action',
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' } },
      context: { surface: 'agent' }, callerSurface: 'agent', actionCaller: { kind: 'host' },
      requestedAction: { v: 1, kind: 'enqueue' } })).toMatchObject({ ok: false, errorCode: 'session_reply_source_unavailable' });
    expect(http.post).not.toHaveBeenCalled();
  });

  it('rejects an unwitnessed source Turn while qualified Session input can reach the same target', async () => {
    const receiverSessionId = 'cmv3hostadmissionaaaaaaaaa';
    const sourceSessionId = 'source-session';
    const sourceTurnId = 'session-turn';
    const machineAdmissionTransport = vi.fn<NonNullable<Parameters<typeof createCliActionDeps>[0]['machineAdmissionTransport']>>(
      async request => ({ status: 'accepted', localId: request.localId }),
    );
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return {
        status: 200, data: createAccountEncryptionCurrentnessFixture(),
      };
      if (url.endsWith(`/v2/sessions/${receiverSessionId}`)) return { status: 200, data: {
        session: createSessionRecordFixture({ id: receiverSessionId, active: true,
          encryptionMode: 'plain', machineId: 'machine-1', metadata: JSON.stringify({ machineId: 'machine-1' }) }),
      } };
      if (url.endsWith(`/v2/sessions/${sourceSessionId}`)) return { status: 200, data: {
        session: createSessionRecordFixture({ id: sourceSessionId, share: null, encryptionMode: 'plain',
          machineId: 'machine-1', metadata: JSON.stringify({ machineId: 'machine-1' }) }),
      } };
      throw new Error('Unexpected host admission HTTP read');
    });
    let readWitnessedTurnDepth: Parameters<typeof createCliActionDeps>[0]['getCurrentTurnWorkDepth'];
    const sourceAction = createDaemonSessionAccountActionExecutor({
      serverId: 'test-home', serverHttpBaseUrl: resolveServerHttpBaseUrl(), token: 'test-account-token',
      createExecutor: reader => {
        readWitnessedTurnDepth = reader;
        return createActionExecutor({
          ...createCliActionDeps({ token: 'test-account-token', sessionId: sourceSessionId, mode: 'plain', ctx: null }),
          // Notification delivery is a network boundary; the Session witness
          // producer and its exact-turn reader execute unmocked.
          notificationsNotifyMe: async () => ({ attemptedChannels: 1, deliveredChannels: 1 }),
        });
      },
    });
    const control = await sourceAction({ kind: 'action.execute', requestId: 'source-witness',
      actionId: 'notifications.notify_me', input: { message: 'Observe the source witness' },
      witness: { turnId: sourceTurnId, inputId: 'session-input', userMessageSeq: 1, userMessageSeqs: [1], workDepth: 0,
        agentStartCaller: { kind: 'session', sessionId: sourceSessionId, starterDepth: 0, turnDepth: 0 } },
    }, { sessionId: sourceSessionId, isCurrent: async () => true });
    expect(control, JSON.stringify(control)).toMatchObject({ ok: true });
    if (!readWitnessedTurnDepth) throw new Error('The Session witness must install its exact-turn reader');
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId: sourceSessionId, mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null },
      getCurrentSessionWorkDepth: () => 0, getCurrentTurnWorkDepth: readWitnessedTurnDepth, machineAdmissionTransport });
    const context = { surface: 'agent' as const, runtimeRunId: 'run-id' };
    await expect(deps.sessionSendMessage({ sessionId: receiverSessionId, message: 'Qualified Session input',
      localId: 'qualified-input',
      sessionInputSource: { sourceSessionId, sourceTurnId, sourceInputId: 'session-input', via: 'action',
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' } },
      context, callerSurface: 'agent', actionCaller: { kind: 'host' }, requestedAction: { v: 1, kind: 'enqueue' },
    })).resolves.toMatchObject({ status: 'accepted', localId: 'qualified-input' });
    expect(machineAdmissionTransport).toHaveBeenCalledOnce();
    machineAdmissionTransport.mockClear();
    expect(await deps.sessionSendMessage({ sessionId: receiverSessionId, message: 'Continue this work',
      sessionInputSource: { sourceSessionId, sourceTurnId: 'run-native-turn',
        sourceInputId: 'run-input', via: 'action', causalPermissionAuthority: {
          kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default',
        } },
      context, callerSurface: 'agent',
      actionCaller: { kind: 'session', sessionId: sourceSessionId, starterDepth: 0, turnDepth: 0 },
      requestedAction: { v: 1, kind: 'enqueue' },
    })).toMatchObject({ status: 'rejected', code: 'session_input_untrusted_assertion' });
    expect(http.post).not.toHaveBeenCalled();
    expect(machineAdmissionTransport).not.toHaveBeenCalled();
    expect(await deps.sessionSendMessage({ sessionId: receiverSessionId, message: 'Mismatched source',
      requestedAction: { v: 1, kind: 'enqueue' },
      sessionInputSource: { sourceSessionId, sourceTurnId, sourceInputId: 'session-input', via: 'action',
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' } },
      context, callerSurface: 'agent', actionCaller: { kind: 'session', sessionId: 'another-source', starterDepth: 0, turnDepth: 0 },
    })).toMatchObject({ status: 'rejected', code: 'session_input_untrusted_assertion' });
    expect(machineAdmissionTransport).not.toHaveBeenCalled();
  });

  it('consumes the admitted caller for an approved replay after its source Turn ended', async () => {
    const receiverSessionId = 'cmv3hostadmissionaaaaaaaaa';
    const sourceSessionId = 'source-session';
    const machineAdmissionTransport = vi.fn<NonNullable<Parameters<typeof createCliActionDeps>[0]['machineAdmissionTransport']>>(
      async request => ({ status: 'accepted', localId: request.localId }),
    );
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith(`/v2/sessions/${receiverSessionId}`)) return { status: 200, data: {
        session: createSessionRecordFixture({ id: receiverSessionId, active: true,
          encryptionMode: 'plain', machineId: 'machine-1', metadata: JSON.stringify({ machineId: 'machine-1' }) }),
      } };
      if (url.endsWith(`/v2/sessions/${sourceSessionId}`)) return { status: 200, data: {
        session: createSessionRecordFixture({ id: sourceSessionId, share: null }),
      } };
      throw new Error('Unexpected host admission HTTP read');
    });
    // The exact-turn witness is gone once the source Turn ends; the replay runs later.
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId: sourceSessionId, mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null },
      getCurrentSessionWorkDepth: () => 0, getCurrentTurnWorkDepth: () => undefined, machineAdmissionTransport });
    const admittedCaller = { kind: 'session' as const, sessionId: sourceSessionId, starterDepth: 0, turnDepth: 0 };
    const source = { sourceSessionId, sourceTurnId: 'ended-turn', sourceInputId: 'run-input', via: 'action' as const,
      causalPermissionAuthority: { kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: 'default' as const } };
    const replay = { artifactId: 'approval-artifact', origin: { surface: 'agent' as const, caller: admittedCaller } };
    const send = (actionCaller: typeof admittedCaller, approvedActionReplay?: typeof replay) => deps.sessionSendMessage({
      sessionId: receiverSessionId, message: 'Apply the accepted findings', localId: 'approved-replay',
      sessionInputSource: source, context: { surface: 'agent', runtimeRunId: 'run-id', ...(approvedActionReplay ? { approvedActionReplay } : {}) },
      callerSurface: 'agent', actionCaller, requestedAction: { v: 1, kind: 'enqueue' } });
    // Live input still needs its witness, and a replay never re-labels a different caller.
    expect(await send(admittedCaller)).toMatchObject({ status: 'rejected', code: 'session_input_untrusted_assertion' });
    expect(await send({ ...admittedCaller, starterDepth: 1 }, replay)).toMatchObject({ status: 'rejected', code: 'session_input_untrusted_assertion' });
    expect(machineAdmissionTransport).not.toHaveBeenCalled();
    await expect(send(admittedCaller, replay)).resolves.toMatchObject({ status: 'accepted', localId: 'approved-replay' });
    expect(machineAdmissionTransport).toHaveBeenCalledOnce();
  });

  it.each([{ surface: 'cli', partial: false }, { surface: 'voice', partial: false }, { surface: 'cli', partial: true }] as const)(
    'returns the exact typed inline outcome on $surface (stopped partial: $partial) after observation wins custody', async ({ surface, partial }) => {
    const sessionId = 'cmv3hostadmissionaaaaaaaaa';
    const localId = 'original-wait';
    let content: unknown;
    const progress = { v: 1, mode: 'wait', acceptedTurnId: 'accepted-turn',
      disposition: 'observing', outcome: partial ? { kind: 'cancelled', result: { sessionId, messageId: 'partial-row' } } : { kind: 'pass' } } as const;
    const socket = createApiSessionSocketStub({ connected: true });
    sockets.connect.mockImplementation(() => ({ socket, transport: createSocketTransportAdapter(socket as never) }));
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
        mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith(`/messages/by-local-id/${localId}/reply`)) return { status: 200,
        data: { v: 1, status: 'available', progress } };
      if (url.endsWith(`/messages/by-local-id/${localId}`)) return { status: 200, data: { message: {
        id: 'committed-input', seq: 7, localId, sidechainId: null, content, createdAt: Date.now(), updatedAt: Date.now(),
      } } };
      if (url.includes('/messages?')) return { status: 200, data: { hasMore: false, messages: [{ id: 'partial-row', seq: 8, localId: 'partial',
        content: { t: 'plain', v: { role: 'agent', content: { type: 'acp', agentId: 'codex', data: { type: 'text', text: 'Stopped partial' } } } },
        createdAt: Date.now(), updatedAt: Date.now() }] } };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: {
        id: sessionId, seq: 1, createdAt: 1, updatedAt: 1, active: true, activeAt: 1,
        metadata: JSON.stringify({ permissionMode: 'default', permissionModeUpdatedAt: 1 }), metadataVersion: 1,
        agentState: null, agentStateVersion: 0, dataEncryptionKey: null, encryptionMode: 'plain',
      } } };
      throw new Error(`Unexpected HTTP read: ${url}`);
    });
    const observations: unknown[] = [];
    http.post.mockImplementation(async (url: string, body: { content?: unknown }) => {
      if (url.endsWith('/pending')) { content = body.content; return { status: 200, data: { didWrite: true, terminal: false } }; }
      observations.push(body);
      return { status: 200, data: { v: 1, ok: true, progress: { ...progress, disposition: 'inline' } } };
    });
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId, mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null } });
    expect(await deps.sessionSendMessage({ sessionId, localId, message: 'Can you answer?', reply: 'wait',
      callerSurface: surface, actionCaller: { kind: 'host' }, context: { surface, authority: surface === 'cli' ? 'present_user' : 'account_automation' },
      requestedAction: { v: 1, kind: 'enqueue' } })).toMatchObject({ status: 'replied', localId,
        inputMessageRef: { messageId: 'committed-input' }, outcome: partial
          ? { kind: 'cancelled', partialText: 'Stopped partial', messageRef: { messageId: 'partial-row' } } : { kind: 'pass' } });
    expect(observations).toEqual([{ kind: 'inline' }]);
    expect(content).toMatchObject({ t: 'plain', v: { meta: { happierInputRequestV1: { replyIntent: { mode: 'wait' } } } } });
  });

  it.each(['refusal', 'stalled-release', 'approval', 'allow-no-client', 'allow-held', 'allow-offline', 'other-turn'] as const)('settles a Pending Send tool %s from the accepted turn without consuming an answer', async scenario => {
    const sessionId = 'cmv3hostadmissionaaaaaaaaa';
    const localId = 'original-pending-wait';
    const createdAt = Date.now();
    const progress = { v: 1, mode: 'wait', acceptedTurnId: 'approved-input-turn', disposition: 'observing' } as const;
    const socket = createApiSessionSocketStub({ connected: true });
    sockets.connect.mockImplementation(() => ({ socket, transport: createSocketTransportAdapter(socket as never) }));
    let content: unknown;
    const observations: unknown[] = [];
    const approval = { kind: 'approval_request_created', actionId: 'session.pending.sendNow', artifactId: 'guest-approval' } as const;
    const refusalCode = scenario === 'allow-no-client' ? 'client_not_connected'
      : scenario === 'allow-held' ? 'held_by_person'
      : scenario === 'allow-offline' ? 'machine_unavailable' : 'permission_exceeds_ceiling';
    const result = scenario === 'approval' ? approval : { errorCode: refusalCode, error: refusalCode };
    const toolCaches = {
      toolCallCanonicalNameByProviderAndId: new Map<string, { rawToolName: string; canonicalToolName: string }>(),
      permissionToolCallRawInputByProviderAndId: new Map<string, unknown>(),
      toolCallInputByProviderAndId: new Map<string, unknown>(),
    };
    const toolRow = (seq: number, turnId: string, body: Parameters<typeof prepareAcpTranscriptDispatch>[0]['body']) => {
      const prepared = prepareAcpTranscriptDispatch({
        ...toolCaches, provider: 'claude', source: { protocol: 'native', agent: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        body, localId: `local-${seq}`, meta: { source: 'runtime', runtimeTurnId: turnId, runtimeEventKind: body.type },
      });
      return {
        id: `row-${seq}`, seq, localId: prepared.localId, createdAt, updatedAt: createdAt,
        messageRole: resolveAcpSessionMessageRole(prepared.normalizedBody), sidechainId: prepared.sidechainId,
        content: { t: 'plain', v: prepared.content },
      };
    };
    const toolTurn = scenario === 'other-turn' ? 'different-turn' : progress.acceptedTurnId;
    const rows = [
      toolRow(6, toolTurn, { type: 'tool-call', id: 'tool-call-row', callId: 'pending-call', name: 'mcp__happier__session_pending_send_now',
        input: { sessionId: 'distinct-session', localId: 'held-input', deliveryIntent: 'deliver_and_resume' } }),
      toolRow(7, toolTurn, { type: 'tool-result', id: 'tool-result-row', callId: 'pending-call', isError: scenario !== 'approval',
        output: { content: JSON.stringify(result) } }),
    ];
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith(`/messages/by-local-id/${localId}/reply`)) return { status: 200, data: { v: 1, status: 'available', progress } };
      if (url.endsWith(`/messages/by-local-id/${localId}`)) return { status: 200, data: { message: {
        id: 'committed-input', seq: 5, localId, sidechainId: null, content, createdAt, updatedAt: createdAt,
      } } };
      if (url.includes('/messages?')) {
        const query = new URL(url).searchParams;
        expect(query.get('role')).toBe('event');
        expect(query.get('scope')).toBe('main');
        const afterSeq = Number(query.get('afterSeq'));
        return { status: 200, data: { hasMore: false, messages: rows.filter(row => row.seq > afterSeq) } };
      }
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: true, encryptionMode: 'plain', metadata: '{}',
      }) } };
      throw new Error(`Unexpected HTTP read: ${url}`);
    });
    http.post.mockImplementation(async (url: string, body: { content?: unknown }, options?: { signal?: AbortSignal }) => {
      if (url.endsWith('/pending')) { content = body.content; return { status: 200, data: { didWrite: true, terminal: false } }; }
      observations.push(body);
      if (scenario === 'stalled-release') {
        // A connected Home can leave an observer write in flight.
        await new Promise<void>((_resolve, reject) => {
          const abort = () => reject(options?.signal?.reason);
          if (options?.signal?.aborted) abort();
          else options?.signal?.addEventListener('abort', abort, { once: true });
        });
      }
      return { status: 200, data: { v: 1, ok: true, progress: { ...progress, disposition: 'released' } } };
    });
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId, mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null } });
    const sent = await deps.sessionSendMessage({ sessionId, localId, message: 'Dispatch Pending Send.', reply: 'wait', timeoutSeconds: 1,
      callerSurface: 'cli', actionCaller: { kind: 'host' }, context: { surface: 'cli', authority: 'present_user' },
      requestedAction: { v: 1, kind: 'enqueue' } });
    if (scenario === 'other-turn') {
      expect(sent).toMatchObject({ ok: false, errorCode: 'session_reply_timeout' });
    } else {
      expect(sent).toMatchObject({ status: 'replied', localId, inputMessageRef: { messageId: 'committed-input' },
        outcome: scenario === 'approval' ? { kind: 'waiting_for_approval', approval }
          : { kind: 'action_refused', actionId: 'session.pending.sendNow', code: refusalCode } });
      expect(SessionMessageSendResultV1Schema.parse(sent)).toEqual(sent);
    }
    expect(observations).toEqual(scenario === 'other-turn' ? [] : [{ kind: 'release' }]);
  });

  it.each([
    { surface: 'cli', removeSession: false, code: 'session_reply_timeout' },
    { surface: 'cli', removeSession: true, code: 'session_not_found' },
    { surface: 'mcp', removeSession: false, code: 'session_reply_timeout' },
  ] as const)('settles a $surface reply wait before input delivery (Session removal: $removeSession)', async ({ surface, removeSession, code }) => {
    const sessionId = 'cmv3hostadmissionheldaaaaa';
    const localId = 'accepted-held-input';
    const credentials = { token: 'test-account-token', encryption: null };
    const progress = { v: 1, mode: 'wait', disposition: 'observing' } as const;
    const pending: unknown[] = [];
    const socket = createApiSessionSocketStub({ connected: true });
    sockets.connect.mockImplementation(() => ({ socket, transport: createSocketTransportAdapter(socket as never) }));
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith(`/messages/by-local-id/${localId}/reply`)) return { status: 200, data: { v: 1, status: 'available', progress } };
      if (url.endsWith(`/messages/by-local-id/${localId}`)) {
        if (removeSession) socket.trigger('update', {
          id: 'delete-update', seq: 1, createdAt: Date.now(), body: { t: 'delete-session', sid: sessionId },
        });
        return { status: 404, data: { error: 'Message not found' } };
      }
      if (url.endsWith('/pending')) return { status: 200, data: { pending: [] } };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: true, encryptionMode: 'plain', metadata: '{}',
      }) } };
      throw new Error(`Unexpected HTTP read: ${url}`);
    });
    http.post.mockImplementation(async (url: string, body: unknown) => {
      if (url.endsWith('/pending')) {
        pending.push(body);
        return { status: 200, data: { didWrite: true, terminal: false } };
      }
      if (url.endsWith(`/messages/by-local-id/${localId}/reply`)) {
        return { status: 200, data: { v: 1, ok: true, progress: { ...progress, disposition: 'released' } } };
      }
      throw new Error(`Unexpected HTTP write: ${url}`);
    });
    const deps = createCliActionDeps({ token: credentials.token, sessionId, mode: 'plain', ctx: null, credentials });
    const input = {
      sessionId, localId, message: 'Keep this input pending.', reply: 'wait' as const,
      ...(removeSession ? {} : { timeoutSeconds: 1 }),
      requestedAction: { v: 1, kind: 'enqueue' } as const,
    };
    const signal = AbortSignal.timeout(2_000);
    const executor = createActionExecutor({
      ...deps,
      readActionsSettings: () => ActionsSettingsV1Schema.parse({
        v: 1, approvalWaivedSurfaces: { 'session.message.send': [surface] },
      }),
    });
    const bridge = createActionToolExecutorBridge({ surface, executor });
    const result = surface === 'mcp'
      ? await bridge.executeActionByToolName('session_message_send', input, sessionId, { signal })
      : await executor.execute('session.message.send', input, {
        surface, authority: 'present_user', signal, ...(removeSession ? { accountPendingSessionId: sessionId } : {}),
      });
    expect(result).toMatchObject({ ok: false, errorCode: code, details: { admission: { status: 'accepted', localId } } });
    expect(pending).toEqual([expect.objectContaining({ localId })]);
  });

  it('returns the accepted failed turn typed runtime cause with an ordinary CLI reply wait', async () => {
    // Live shape (QA-WAVE-A r3, Gemini invalid key): custody fulfils `failed` on the accepted
    // ordinary turn, whose projection and transcript both carry the typed authentication issue.
    const sessionId = 'cmv3hostadmissionfailedaaa';
    const localId = 'original-failed-wait';
    const runtimeIssueV1 = { v: 1, scope: 'primary_session', status: 'failed', code: 'auth_error', source: 'auth_error',
      occurredAt: 1794715969620, agentId: 'gemini', sanitizedPreview: 'Authentication failed',
      failureCause: { phase: 'authentication', failureReason: 'authentication_required' } } as const;
    const runtimeMeta = { sentFrom: 'cli', source: 'runtime', runtimeIssueCode: 'auth_error', runtimeIssueSource: 'auth_error',
      runtimeIssueV1, runtimeIssueProvider: 'gemini' };
    let content: unknown;
    const progress = { v: 1, mode: 'wait', acceptedTurnId: 'native-turn-1', disposition: 'observing', outcome: { kind: 'failed' } } as const;
    const socket = createApiSessionSocketStub({ connected: true });
    sockets.connect.mockImplementation(() => ({ socket, transport: createSocketTransportAdapter(socket as never) }));
    const row = (seq: number, id: string, v: unknown) => ({ id, seq, localId: null, content: { t: 'plain', v }, createdAt: seq, updatedAt: seq });
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
        mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith(`/messages/by-local-id/${localId}/reply`)) return { status: 200,
        data: { v: 1, status: 'available', progress } };
      if (url.endsWith(`/messages/by-local-id/${localId}`)) return { status: 200, data: { message: {
        id: 'committed-input', seq: 2, localId, sidechainId: null, content, createdAt: 2, updatedAt: 2 } } };
      if (url.endsWith('/turns')) return { status: 200, data: { v: 1, sessionId, updatedAt: 5, turns: [{
        turnId: 'native-turn-1', status: 'failed', startedAt: 3, updatedAt: 5, terminalAt: 5, lastRuntimeIssue: runtimeIssueV1,
        transcriptAnchors: { startUserMessageSeq: 2, userMessageSeqs: [2], startSeqInclusive: 2, endSeqInclusive: 5 } }] } };
      if (url.includes('/messages?')) return { status: 200, data: { hasMore: false, messages: [
        row(4, 'issue-row', { role: 'agent', content: { type: 'acp', agentId: 'gemini',
          data: { type: 'message', message: 'gemini turn failed: Authentication failed' } }, meta: runtimeMeta }),
        row(5, 'failed-marker', { role: 'agent', content: { type: 'acp', agentId: 'gemini',
          data: { type: 'turn_failed', id: 'native-turn-1' } }, meta: { ...runtimeMeta, runtimeEventKind: 'turn-failed', runtimeTurnId: 'native-turn-1' } }),
      ] } };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: {
        id: sessionId, seq: 1, createdAt: 1, updatedAt: 1, active: true, activeAt: 1,
        metadata: JSON.stringify({ permissionMode: 'default', permissionModeUpdatedAt: 1 }), metadataVersion: 1,
        agentState: null, agentStateVersion: 0, dataEncryptionKey: null, encryptionMode: 'plain',
        latestTurnStatus: 'failed', latestTurnStatusObservedAt: 5, lastRuntimeIssue: runtimeIssueV1,
      } } };
      throw new Error(`Unexpected HTTP read: ${url}`);
    });
    http.post.mockImplementation(async (url: string, body: { content?: unknown }) => {
      if (url.endsWith('/pending')) { content = body.content; return { status: 200, data: { didWrite: true, terminal: false } }; }
      return { status: 200, data: { v: 1, ok: true, progress: { ...progress, disposition: 'inline' } } };
    });
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId, mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null } });
    const sent = await deps.sessionSendMessage({ sessionId, localId, message: 'No tools. Reply A_CP2_OK.', reply: 'wait',
      callerSurface: 'cli', actionCaller: { kind: 'host' }, context: { surface: 'cli', authority: 'present_user' },
      requestedAction: { v: 1, kind: 'enqueue' } });
    expect(sent).toEqual({ status: 'failed', localId, code: 'session_input_turn_failed', runtimeIssueV1 });
    expect(SessionMessageSendResultV1Schema.parse(sent)).toEqual(sent);
  });

  it.each([
    { reply: 'wait', signInRefused: false },
    { reply: 'return', signInRefused: false },
    { reply: 'wait', signInRefused: true },
  ] as const)('settles sourceful $reply through SessionAction with sign-in refused=$signInRefused', async ({ reply, signInRefused }) => {
    const receiverId = 'cmv3hostadmissionaaaaaaaaa';
    const sourceId = 'source-session';
    const localId = 'original-remote-observation';
    const source = { sourceSessionId: sourceId, sourceTurnId: 'source-turn', sourceInputId: 'source-input', via: 'action' as const,
      causalPermissionAuthority: { kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: 'default' as const } };
    const { causalPermissionAuthority: _authority, ...sourceSession } = source;
    const progress = { v: 1, mode: reply, sourceSession, acceptedTurnId: 'receiver-turn', disposition: 'observing', outcome: { kind: 'pass' } } as const;
    let content: unknown;
    const socket = createApiSessionSocketStub({ connected: true });
    sockets.connect.mockImplementation(() => ({ socket, transport: createSocketTransportAdapter(socket as never) }));
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith('/delivery-mutes')) return { status: 200, data: { scopes: [] } };
      if (url.endsWith(`/messages/by-local-id/${localId}/reply`)) {
        if (signInRefused) throw Object.assign(new Error('Unauthorized'), { response: { status: 401 } });
        return { status: 200, data: { v: 1, status: 'available', progress } };
      }
      if (url.endsWith(`/messages/by-local-id/${localId}`)) return { status: 200, data: { message: {
        id: 'committed-remote-input', seq: 7, localId, content, createdAt: Date.now(), updatedAt: Date.now(),
      } } };
      const id = url.endsWith(`/v2/sessions/${sourceId}`) ? sourceId : receiverId;
      if (url.endsWith(`/v2/sessions/${id}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id, encryptionMode: 'plain', active: true, machineId: 'machine-1', metadata: JSON.stringify({ machineId: 'machine-1' }),
      }) } };
      throw new Error(`Unexpected remote observation read: ${url}`);
    });
    const observations: unknown[] = [];
    const sessionActionRpcTransport: NonNullable<Parameters<typeof createCliActionDeps>[0]['sessionActionRpcTransport']> = async request => {
      observations.push(request);
      return { v: 1, ok: true, progress: { ...progress, disposition: reply === 'wait' ? 'inline' : 'return_pending' } };
    };
    const deps = createCliActionDeps({ token: 'test-account-token', sessionId: 'cli-global', mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null }, sessionActionRpcTransport,
      getCurrentTurnWorkDepth: () => 0,
      machineAdmissionTransport: async request => { content = request.content; return { status: 'accepted', localId: request.localId }; },
    });
    const context = { surface: 'agent' as const, authority: 'account_automation' as const, actionRequestId: 'source-action',
      actionCaller: { kind: 'session' as const, sessionId: sourceId, starterDepth: 0, turnDepth: 0 },
      callerPermissionMode: 'default' as const, sessionInputSource: source };
    expect(await deps.sessionSendMessage({ sessionId: receiverId, localId, message: 'Answer this original request', reply, timeoutSeconds: 1,
      sessionInputSource: source, context, callerSurface: 'agent', actionCaller: context.actionCaller,
      requestedAction: { v: 1, kind: 'enqueue' } })).toMatchObject(signInRefused ? {
      ok: false, errorCode: 'not_authenticated', failureCause: { httpStatus: 401 },
      details: { admission: { status: 'accepted', localId } },
    } : {
      status: reply === 'wait' ? 'replied' : 'accepted', localId,
    });
    expect(observations).toEqual([expect.objectContaining({ sessionId: sourceId, method: 'session.message.reply.observe.v1',
      input: { requestSessionId: receiverId, requestLocalId: localId, operation: reply === 'wait' && !signInRefused ? 'inline' : 'release' },
      origin: expect.objectContaining({ caller: context.actionCaller, sourceTurnId: source.sourceTurnId, sourceInputId: source.sourceInputId }),
    })]);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('admits ordinary CLI input without dropping its target permission defaults', async () => {
    const sessionId = 'cmv3hostadmissionaaaaaaaaa';
    const metadata = JSON.stringify({ permissionMode: 'safe-yolo', permissionModeUpdatedAt: 1 });
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) {
        return { status: 200, data: { mode: 'plain', version: 1, signingKeyFingerprint: null,
          contentKeyFingerprint: null, updatedAt: 1 } };
      }
      if (url.includes('/v2/sessions/')) return { status: 200, data: { session: {
        id: sessionId, seq: 1, createdAt: 1, updatedAt: 1, active: true, activeAt: 1,
        metadata, metadataVersion: 1, agentState: null, agentStateVersion: 0,
        dataEncryptionKey: null, encryptionMode: 'plain',
      } } };
      throw new Error(`Unexpected HTTP read: ${url}`);
    });
    http.post.mockResolvedValue({ status: 200, data: { didWrite: true, terminal: false, suppressed: false } });
    const deps = createCliActionDeps({
      token: 'test-account-token', sessionId, mode: 'plain', ctx: null,
      credentials: { token: 'test-account-token', encryption: null },
    });
    await expect(deps.sessionSendMessage!({
      sessionId, message: 'Start the panel workflow', callerSurface: 'cli',
      actionCaller: { kind: 'host' }, localId: 'host-input',
      context: { surface: 'cli', authority: 'present_user' },
      requestedAction: { v: 1, kind: 'enqueue' },
    })).resolves.toMatchObject({ status: 'accepted', localId: 'host-input' });
    const write = http.post.mock.calls.find(([url]) => String(url).endsWith(`/v2/sessions/${sessionId}/pending`));
    expect(write?.[1]).toMatchObject({ content: { t: 'plain', v: { meta: {
      permissionMode: 'safe-yolo', happierProvenanceV1: { v: 1, kind: 'cli' },
      happierInputRequestV1: { v: 1, producer: 'cli', caller: { kind: 'host' } },
    } } } });
    expect(SessionInputRequestV1Schema.safeParse(write?.[1].content.v.meta.happierInputRequestV1).success).toBe(true);
  });

  it.each([
    { reply: 'none', signInRefused: false },
    { reply: 'wait', signInRefused: false },
    { reply: 'wait', signInRefused: true },
  ] as const)('protects a signed HTTP Session input with reply $reply and sign-in refused=$signInRefused', async ({ reply, signInRefused }) => {
    const sessionId = 'cmv3apitokenadmissionaaaa';
    const machineId = 'api-token-machine';
    const target = { kind: 'session' as const, sessionId };
    const grant = { ...API_TOKEN_FULL_GRANT_V1, targets: { sessions: [sessionId], machines: [] },
      permissionModes: ['default' as const] };
    const envelope = { v: 1 as const, requestId: 'api-message', target, input: {
      sessionId, message: 'Run a command that requires approval', localId: 'api-input',
      reply, ...(reply === 'wait' ? { timeoutSeconds: 1 } : {}),
      requestedAction: { v: 1 as const, kind: 'enqueue' as const },
    } };
    const principal = {
      accountId: 'api-account', principalId: 'api-principal', credentialId: 'api-credential', grant,
    };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({
      v: 1,
      token: 'requester-proof',
      binding: {
        ...principal,
        serverIdentityId: 'api-home', machineId, custodianAccountId: 'api-account', installationId: 'api-installation',
        actionId: 'session.message.send', requestId: 'api-message', target,
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), accountEncryptionMode: 'plain',
      },
    });
    const socket = createApiSessionSocketStub({ connected: true });
    sockets.connect.mockImplementation(() => ({ socket, transport: createSocketTransportAdapter(socket as never) }));
    const admitted: unknown[] = [];
    http.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) {
        return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      }
      if (url.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith('/messages/by-local-id/api-input/reply')) {
        if (signInRefused && admitted.length > 0) {
          throw Object.assign(new Error('Unauthorized'), { response: { status: 401, data: {
            error: 'invalid_token', authorizationRefusal: 'principal',
            details: { message: 'Home refused the API token.' },
            failureCause: { phase: 'home.authorization.principal', errorClass: 'HttpStatusError', errorCode: null, httpStatus: 401 },
          } } });
        }
        return { status: 200, data: { v: 1, status: 'available', progress: { v: 1, mode: 'wait', disposition: 'observing' } } };
      }
      if (url.endsWith('/messages/by-local-id/api-input')) return { status: 404, data: { error: 'Message not found' } };
      if (url.endsWith('/pending')) return { status: 200, data: { pending: [] } };
      if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, active: true, encryptionMode: 'plain', machineId,
        metadata: JSON.stringify({ machineId, permissionMode: 'default', permissionModeUpdatedAt: 1 }),
      }) } };
      throw new Error(`Unexpected API-token admission read: ${url}`);
    });
    const machineAdmissionTransport: NonNullable<Parameters<typeof createCliActionDeps>[0]['machineAdmissionTransport']> =
      async request => { admitted.push(request); return { status: 'accepted', localId: request.localId }; };
    const token = `fixture.${Buffer.from(JSON.stringify({ sub: principal.accountId })).toString('base64url')}.signature`;
    const deps = createCliActionDeps({
      token, credentials: { token, encryption: null },
      resolveServerFeaturesSnapshot: () => ({
        status: 'ready', provenance: 'authenticated',
        features: FeaturesResponseSchema.parse({ features: { workflows: { enabled: false } }, capabilities: {} }),
      }),
      sessionId: 'daemon-global', mode: 'plain', ctx: null, serverIdentityId: 'api-home', machineAdmissionTransport,
      runtimeActionMachineId: machineId,
      externalActionMachineInstallationId: 'api-installation',
      externalActionMachineRequestPrivateKey: new Uint8Array(64),
    });
    const app = fastify();
    registerDaemonExternalActionRoute(app, {
      currentMachineId: machineId,
      currentServerId: configuration.activeServerId,
      resolveInstallationId: () => 'api-installation',
      externalActionMachineRequestPrivateKey: new Uint8Array(64),
      // Home signs and verifies installation-scoped admission across this boundary.
      verifyPat: async () => ({ ok: true, authority: 'account_automation', expiresAt: null, ...principal }),
      mintExecutionAuthorization: async () => ({ ok: true, authorization }),
      verifyExecutionAuthorization: async () => true,
      resolveTarget: async ({ target, onAdmittedSessionMachine }) => {
        onAdmittedSessionMachine?.(machineId);
        return target ?? null;
      },
      executor: createActionExecutor({
        ...deps,
        readActionsSettings: () => ActionsSettingsV1Schema.parse({
          v: 1, approvalWaivedSurfaces: { 'session.message.send': ['api'] },
        }),
      }),
    });
    try {
      const result = await app.inject({
        method: 'POST', url: '/v1/actions/session.message.send',
        headers: { authorization: `Bearer hap_v1_2c67deea-5ae7-4706-9ad6-b5b992df1cba_${'A'.repeat(43)}` },
        payload: envelope,
      });
      expect(result.statusCode).toBe(200);
      expect(result.json(), result.body).toMatchObject({ execution: signInRefused
        ? { ok: false, errorCode: 'invalid_token', error: 'Home refused the API token.',
          failureCause: { phase: 'home.authorization.principal', httpStatus: 401 },
          details: { message: 'Home refused the API token.', admission: { status: 'accepted', localId: 'api-input' } } }
        : reply === 'wait'
        ? { ok: false, errorCode: 'session_reply_timeout', details: { admission: { status: 'accepted', localId: 'api-input' } } }
        : { ok: true, result: { status: 'accepted', localId: 'api-input' } },
      });
    } finally { await app.close(); }
    expect(admitted).toEqual([expect.objectContaining({ content: expect.objectContaining({
      t: 'plain', v: expect.objectContaining({ meta: expect.objectContaining({
        happierInputRequestV1: expect.objectContaining({ producer: 'sessionAction', caller: { kind: 'host' } }),
      }) }),
    }) })]);
    expect(http.post.mock.calls.map(([url, body]) => [new URL(url).pathname, body])).toEqual(signInRefused
      ? [[`/v2/sessions/${sessionId}/messages/by-local-id/api-input/reply`, { kind: 'release' }]]
      : []);
  });
});
