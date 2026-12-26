import { machineRowKeysFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { randomUUID } from 'node:crypto';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import axios, { AxiosHeaders } from 'axios';
import { readFile } from 'node:fs/promises';
import { createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { PluginManifestV2Schema } from '@happier-dev/protocol';
import { AgentsBackendsListOutputSchema } from '@happier-dev/protocol/actions/agentBackendInventory';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { REVIEW_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { artifactKindListResponse } from '@/testkit/http/artifactHome';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { accountSettingsParse, createActionExecutor, createRoleSourceReaderV1, readLegacyRolesV1, encodeV2SessionListCursorV2, buildBackendTargetKeyV2, snapshotSessionRolesAtSpawnV1,
  SessionListQueryV1Schema,
  type ActionExecutorContext, type ActionExecutorDeps, type PersistedBackendTargetRefV2 } from '@happier-dev/protocol';
import { createSessionNotificationContextFixture, createSessionRecordFixture, createCompactSessionListQueryResponseFixture, createSessionReadBatchResponseFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { ACCOUNT_SECURITY_PATH_V1 } from '@happier-dev/protocol/auth/accountSecurity';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { configuration } from '@/configuration';
import { registerSessionClientRuntimeHandlers } from '@/api/session/client/executionRuns/registerSessionClientRuntimeHandlers';
import { applyRegisteredSessionStateFieldMutationToMetadata } from '@/api/session/client/transport/mutations/applyRegisteredSessionStateFieldMutation';
import { emptyPromptLibraryRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { PromptLibraryCatalogKeyV1Schema, PROMPT_LIBRARY_ROWS_ROUTE_V1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { clearActiveAccountSettingsSnapshot, commitActiveApprovalProfileCatalog, getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken, readActiveAccountRoleOverrides,
  resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import type { RegisteredSessionStateFieldMutationV1 } from '@/api/session/client/transport/mutations/sessionClientDurableMutationTypes';
import { SessionUserActionAnswerRpcParamsV1Schema } from '@happier-dev/protocol/sessions/permissions/respondRpcParamsV1';
import { SessionNeedsYouRaiseInputV1Schema } from '@happier-dev/protocol/sessions/permissions/questionV1';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { ArtifactReadBatchInputV1Schema, ArtifactReadBatchResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { createInvocationSavedSecretOperationContextV1 } from "@/settings/secrets/savedSecretOperationContext";
import { createPluginInvocationActionsService } from '@/plugins/runtime/invocation/services/actions';
import { createTerminalRuntimeSwitchHandlerService } from '@/agent/runtime/session/terminal/switchHandler';
import { BUILT_IN_ROLES_V1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import { createSessionRoleContext } from '@/session/roles/sessionRoleContext';
import { createResourceDataKey } from '@/api/encryption/resourceDataKey';
import { encodeBase64, encryptWithDataKey } from '@/api/encryption';
import { sealAccountSettingsV2RawContent } from '@/settings/accountSettings/updateAccountSettingsV2WithRetry';
import { decryptAccountSettingsCiphertext } from '@/settings/accountSettingsClient';
import { deriveSettingsSecretsReadKeysForCredentials } from '@/settings/secrets/settingsSecretsKey';
import type { StoredCredentials } from '@/persistence';
import type { AccountSettingsStoredContentEnvelope } from '@happier-dev/protocol';

import { createCliActionDeps, type SessionActionRpcTransport } from './createCliActionDeps';
import { createActionToolExecutorBridge } from '@/agent/tools/happierTools/createActionToolExecutorBridge';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { decideApprovalRequestTransition } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { SESSION_APPROVAL_PROFILE_SET_ACTION_ID } from '@happier-dev/protocol/actions/actionPolicyActionIds';
import { createHostApprovalOriginCurrentness } from './approvals/hostOriginCurrentness';
import { resolveApprovalExecutionOriginV1 } from '@happier-dev/protocol/actions/executor/approvalOrigins';
import { signExternalActionApprovalInputV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { resolveCliAgentStartContextV1 } from './resolveCliAgentStartContextV1';
import { admitActionAgentStartV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { ActionsSettingsV1Schema, normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID } from '@happier-dev/protocol/actions/approvalProfiles';
import { ApprovalRequestV2Schema, type ApprovalRequestV2 } from '@happier-dev/protocol/approvals/approvalRequestV1';
import tweetnacl from 'tweetnacl';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { ExternalActionMachineRpcExecutionV1Schema, verifyExternalActionMachineRequestV1,
  verifyExternalActionMachineRpcRequestV1, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol';
import { EXTERNAL_ACTION_EFFECT_ACTION_HEADER, EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER,
  EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER, EXTERNAL_ACTION_RESOLVED_TARGET_HEADER,
  decodeExternalActionResolvedTargetV1 } from '@happier-dev/protocol/actions';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { ACCOUNT_API_TOKENS_LIST_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { ActionAutomationIndexV1Schema, AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { ExternalActionExecutionAuthorizationRequestV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { buildActionExecutorContextForRpc } from '@/rpc/handlers/_actionDispatchAdapter';
import { hasReceivedWorkflowSessionRoleAuthority } from './sessionRoleRpcOrigin';
import { unwrapActionResultForRpc } from '@/rpc/handlers/registerActionSpecRpcHandlers';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { SessionMetadataTuplePatchV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { createAccountScopedCryptoMaterialSnapshotV1, convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol';

const resumeNetwork = vi.hoisted(() => ({ io: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: resumeNetwork.io }));

function callerSessionFixture(callerDirectory = '/caller/repo', currentStarterDepth = 2, active = true,
  rawOverrides: Partial<Parameters<typeof createSessionRecordFixture>[0]> = {}, questionAnswersEnabled = false,
  otherSessions: readonly ReturnType<typeof createSessionRecordFixture>[] = []) {
    const sessionId = 'c111111111111111111111111';
    const metadata = { path: callerDirectory, machineId: 'caller-machine', flavor: 'codex',
      backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' } } as const;
    const rawSettings = { workDepthLimit: 7, ...(questionAnswersEnabled ? { actionsSettingsV1: { v: 1,
      actions: { 'session.user_action.answer': { disabledSurfaces: [] } } } } : {}) };
    const settings = accountSettingsParse(rawSettings);
    const credentials = { token: 'token', encryption: null };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    resetActiveAccountSettingsSnapshotForTests();
    setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings, rawSettings,
      settingsVersion: 1, settingsSecretsReadKeys: [], loadedAtMs: 1,
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    // HTTP is the genuine boundary; Session resolution, opening, metadata,
    // Agent selection, and admission-context construction all remain real.
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url) => {
      if (String(url).endsWith('/v1/account/encryption/currentness')) {
        return { status: 200, data: { mode: 'plain', version: 1,
          signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      }
      const otherSession = otherSessions.find(session => String(url).includes(`/v2/sessions/${session.id}`));
      if (otherSession) return { status: 200, data: { session: otherSession } };
      if (String(url).includes(`/v2/sessions/${sessionId}`)) {
        return { status: 200, data: { session: createSessionRecordFixture({
          id: sessionId, active,
          encryptionMode: 'plain', metadata: JSON.stringify(metadata),
          workDepth: currentStarterDepth,
          ...rawOverrides,
        }) } };
      }
      return { status: 404, data: {} };
    });
      const params = {
        token: credentials.token, credentials,
        sessionId: 'cli-global', mode: 'plain', ctx: null,
        rawSession: { path: '/wrong/repo', machineId: 'wrong-machine', workDepth: 0 },
        getCurrentSessionBackendTarget: () => ({ kind: 'backend', backendId: 'claude', sourceKind: 'built_in' }),
        readRoleSources: createRoleSourceReaderV1({}),
        actionsSettingsProvider: createActionSettingsProvider({ scopeKey }),
      } satisfies Parameters<typeof createCliActionDeps>[0];
      return { sessionId, params, metadata, settings, get, cleanup: () => {
        get.mockRestore(); resetActiveAccountSettingsSnapshotForTests();
      } };
}

describe('daemon Account Action Session caller context', () => {
  it('captures creation-selected profile provenance from calling Session metadata', async () => {
    const fixture = callerSessionFixture('/caller/repo', 2, true, { metadata: JSON.stringify({
      path: '/caller/repo', machineId: 'caller-machine', approvalProfileId: 'builtin:apply-safe',
      approvalProfileTeamOrGroupDerived: true,
    }) });
    try {
      const deps = createCliActionDeps(fixture.params);
      expect(await deps.readActionApprovalProfileId?.({ surface: 'agent', defaultSessionId: fixture.sessionId,
        actionCaller: { kind: 'session', sessionId: fixture.sessionId, starterDepth: 2, turnDepth: 3 },
      })).toEqual({ approvalProfileId: 'builtin:apply-safe', approvalProfileTeamOrGroupDerived: true });
    } finally { fixture.cleanup(); }
  });
  it('refuses the next Action after a guest Session switches to an approval profile it did not bring', async () => {
    const first = { id: 'guest-first', name: 'First' };
    const second = 'guest-second';
    const fixture = callerSessionFixture();
    let metadata = createTestMetadata({ path: fixture.metadata.path, machineId: fixture.metadata.machineId, approvalProfileId: first.id });
    fixture.get.mockImplementation(async url => {
      if (String(url).endsWith('/v1/account/encryption/currentness')) {
        return { status: 200, data: { mode: 'plain', version: 1,
          signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      }
      if (!String(url).includes(`/v2/sessions/${fixture.sessionId}`)) throw new Error('Unexpected request');
      return { status: 200, data: { session: createSessionRecordFixture({ id: fixture.sessionId, active: true,
        encryptionMode: 'plain', metadata: JSON.stringify(metadata), workDepth: 2 }) } };
    });
    let delivered = 0;
    try {
      const deps = createCliActionDeps({ ...fixture.params,
        actionsSettingsProvider: createActionSettingsProvider({ admittedApprovalProfiles: [{ id: first.id, profile: first }] }),
      });
      const executor = createActionExecutor({
        ...deps,
        notificationsNotifyMe: async () => { delivered++; return { attemptedChannels: 1, deliveredChannels: 1 }; },
      });
      const context = { surface: 'agent', authority: 'account_automation', defaultSessionId: fixture.sessionId,
        actionCaller: { kind: 'session', sessionId: fixture.sessionId, starterDepth: 2, turnDepth: 3 },
      } as const;
      const notify = () => executor.execute('notifications.notify_me', { message: 'Finished' }, context);
      expect(await notify()).toMatchObject({ ok: true });
      expect(delivered).toBe(1);

      metadata = applyRegisteredSessionStateFieldMutationToMetadata(metadata, {
        v: 1, sessionId: fixture.sessionId, mutationId: 'switch-profile',
        fieldId: 'intent.approvalProfileId', deliveryClass: 'durable_required', source: 'ui', observedAt: 1,
        op: { kind: 'set', value: second },
      });
      expect(await notify()).toMatchObject({
        ok: false, errorCode: 'approval_context_unavailable',
        error: "This computer can't read which approvals this Session needs, so its Happier tools don't work. Stop it and start a new Session.",
      });
      expect(delivered).toBe(1);
    } finally { fixture.cleanup(); }
  });

  it.each(['plain', 'e2ee'] as const)('applies Trust and Undo at the next Action while leaving a held Session approval open (%s)', async mode => {
    const fixture = callerSessionFixture();
    const secret = new Uint8Array(32).fill(19);
    const credentials: StoredCredentials = { token: fixture.params.token,
      encryption: mode === 'plain' ? null : { type: 'legacy', secret } };
    const snapshot = mode === 'plain' ? null : createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material: { type: 'legacy', secret } });
    const currentness = { mode, version: 1, signingKeyFingerprint: null,
      contentKeyFingerprint: snapshot ? convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(snapshot.contentPublicKeyFingerprint) : null,
      updatedAt: 1, recipientEnvelopeReadiness: mode === 'plain'
        ? { status: 'unavailable' as const, reason: 'plain_account' as const } : { status: 'available' as const } };
    const metadata = createTestMetadata({ path: fixture.metadata.path, machineId: fixture.metadata.machineId });
    const envelopes = buildSessionMetadataEnvelopeFields({ writePolicy: admitAccountWritePolicy({ mode: mode, accountScopedWriteV2At: null }), credentials, accountEncryptionMode: mode, metadata, agentState: null,
      ...(mode === 'plain' ? { storedContentMode: 'plain' } : { storedContentMode: 'e2ee', encryptionKey: secret, encryptionVariant: 'legacy' }) });
    let row = createSessionRecordFixture({ ...createSessionNotificationContextFixture(fixture.sessionId), encryptionMode: mode,
      metadataLayoutVersion: 1, metadata: envelopes.sharedMetadata.ciphertext, ownerMetadata: envelopes.ownerMetadata,
      machineId: metadata.machineId, dataEncryptionKey: null, metadataVersion: 4 });
    fixture.get.mockImplementation(async url => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: currentness };
      if (path === `/v2/sessions/${fixture.sessionId}`) return { status: 200, data: { session: row } };
      if (path === `/v1/machines/${metadata.machineId}`) return { status: 200, data: {
        machine: { id: metadata.machineId, active: true, activeAt: Date.now(), revokedAt: null,
          replacedByMachineId: null, managedMachineRef: null },
      } };
      throw new Error(`Unexpected profile read: ${path}`);
    });
    const patches: unknown[] = [];
    const patch = vi.spyOn(axios, 'patch').mockImplementation(async (url, body) => {
      expect(new URL(String(url)).pathname).toBe(`/v2/sessions/${fixture.sessionId}`);
      const input = SessionMetadataTuplePatchV1Schema.parse(body);
      if (input.mode !== 'owner') throw new Error('Expected private owner mutation');
      patches.push(input);
      row = { ...row, metadataVersion: row.metadataVersion + 1,
        metadata: input.sharedMetadata.ciphertext, ownerMetadata: input.ownerMetadata };
      return { status: 200, data: { success: true, metadataLayoutVersion: 1,
        sharedMetadata: { version: row.metadataVersion }, agentState: { version: row.agentStateVersion } } };
    });
    try {
      const settings = getActiveAccountSettingsSnapshot();
      if (!settings?.scopeKey) throw new Error('Expected the Account settings fixture');
      expect(commitActiveApprovalProfileCatalog({ scopeKey: settings.scopeKey,
        lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken(), catalog: [] })).toBe(true);
      const deps = createCliActionDeps({ ...fixture.params, credentials, runtimeActionMachineId: fixture.metadata.machineId,
        serverId: 'home', serverHttpBaseUrl: resolveServerHttpBaseUrl() });
      const approvalArtifacts: ApprovalRequestV2[] = [];
      const sent: string[] = [];
      const executor = createActionExecutor({ ...deps,
        approvalsCreate: async ({ request }) => {
          approvalArtifacts.push(ApprovalRequestV2Schema.parse(request));
          if (request.actionId === 'session.approval_profile.set') return { artifactId: 'held-profile-change' };
          return { artifactId: approvalArtifacts.length === 1 ? 'held-outbound' : 'held-after-undo' };
        },
        approvalsGet: async ({ artifactId }) => artifactId === 'held-outbound' ? approvalArtifacts[0] ?? null : null,
        approvalsUpdate: async ({ request }) => { approvalArtifacts[0] = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
        sessionSendMessage: async ({ message }) => { sent.push(message); return { status: 'accepted', localId: 'sent-outbound' }; },
      });
      const context = { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'home' } as const;
      const input = { sessionId: fixture.sessionId, serverId: 'home', expectedMetadataRevision: 4,
        approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID };
      expect(await executor.execute('session.approval_profile.set', input, context)).toEqual({ ok: true,
        automationNotices: [{ code: 'action_automations_not_checked', reason: 'matching_unavailable' }],
        result: { ok: true, sessionId: fixture.sessionId, approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID, version: 5 } });
      const caller = { ...context, defaultSessionId: fixture.sessionId,
        actionCaller: { kind: 'session' as const, sessionId: fixture.sessionId, starterDepth: 2, turnDepth: 3 } };
      expect(await deps.readActionApprovalProfileId?.(caller)).toEqual({
        approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID, approvalProfileTeamOrGroupDerived: false,
      });
      expect(tryDecryptSessionOwnerMetadataView({ credentials, accountEncryptionMode: mode, rawSession: row }))
        .toMatchObject({ approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID });
      const agent = { ...caller, surface: 'agent', authority: 'account_automation', runtimeAccountId: 'owner',
        callerPermissionMode: 'default',
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
        sessionInputSource: { sourceSessionId: fixture.sessionId, sourceTurnId: 'admitted-turn', via: 'action' },
        actionRequestAttributionV1: { requestRef: 'owner-input', requester: { serverId: 'home', accountId: 'owner' },
          persona: { serverId: 'home', sessionId: fixture.sessionId }, origin: null },
        actionsSettings: normalizeActionsSettingsV1({ v: 1, approvalWaivedSurfaces: { 'session.message.send': ['agent'] } }),
      } as const;
      const held = await executor.execute('session.message.send', { sessionId: fixture.sessionId, message: 'held' }, agent);
      expect(held, JSON.stringify(held))
        .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'held-outbound' } });
      expect(sent).toEqual([]);
      const agentTrust = await executor.execute('session.approval_profile.set',
        { ...input, expectedMetadataRevision: 5, approvalProfileId: null }, {
          ...agent,
          actionsSettings: normalizeActionsSettingsV1({ v: 1, approvalWaivedSurfaces: {
            'session.approval_profile.set': ['agent'],
          } }),
        });
      expect(agentTrust, JSON.stringify(agentTrust))
        .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'held-profile-change' } });
      expect(patches).toHaveLength(1);
      expect(await executor.execute('session.approval_profile.set', { ...input, approvalProfileId: null }, context))
        .toMatchObject({ ok: false, errorCode: 'conflict' });
      expect(patches).toHaveLength(1);
      expect(await executor.execute('session.approval_profile.set', { ...input, expectedMetadataRevision: 5, approvalProfileId: null }, context))
        .toMatchObject({ ok: true, result: { approvalProfileId: null, version: 6 } });
      const afterTrust = await executor.execute('session.message.send', { sessionId: fixture.sessionId, message: 'after Trust' }, agent);
      expect(afterTrust, JSON.stringify(afterTrust)).toMatchObject({ ok: true });
      expect(sent).toEqual(['after Trust']);
      expect(approvalArtifacts).toMatchObject([
        { status: 'open', actionArgs: { message: 'held' } },
        { status: 'open', actionArgs: { approvalProfileId: null } },
      ]);
      expect(await deps.readActionApprovalProfileId?.(caller)).toEqual({
        approvalProfileId: null, approvalProfileTeamOrGroupDerived: false,
      });
      // Machine defaults select a root's creation profile; an existing Session keeps its captured choice.
      const machineDefaults = normalizeActionsSettingsV1({ v: 1, machineApprovalProfiles: { [fixture.metadata.machineId]: 'careful' } });
      expect(await deps.readActionApprovalProfileId?.({ ...caller, actionsSettings: machineDefaults })).toEqual({
        approvalProfileId: null, approvalProfileTeamOrGroupDerived: false,
      });
      expect(await executor.execute('session.approval_profile.set', { ...input, expectedMetadataRevision: 6 }, context))
        .toMatchObject({ ok: true, result: { approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID, version: 7 } });
      expect(patches).toHaveLength(3);
      const afterUndo = await executor.execute('session.message.send', { sessionId: fixture.sessionId, message: 'after Undo' }, agent);
      expect(afterUndo, JSON.stringify(afterUndo))
        .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'held-after-undo' } });
      expect(sent).toEqual(['after Trust']);
      expect(approvalArtifacts).toMatchObject([
        { status: 'open', actionArgs: { message: 'held' } },
        { status: 'open', actionArgs: { approvalProfileId: null } },
        { status: 'open', actionArgs: { message: 'after Undo' } },
      ]);
      expect(await deps.readActionApprovalProfileId?.(context)).toBeUndefined();
      // Without the Session's profile the Action neither runs nor asks; the executor names the failed read.
      fixture.get.mockRejectedValue(new Error('Session read unavailable'));
      expect(await executor.execute('session.message.send', { sessionId: fixture.sessionId, message: 'unknown profile' }, agent))
        .toMatchObject({ ok: false, errorCode: 'approval_context_unavailable' });
      expect(sent).toEqual(['after Trust']);
      expect(approvalArtifacts).toHaveLength(3);
    } finally { patch.mockRestore(); fixture.cleanup(); }
  });
  it('authenticates the retained field basis of a signed Agent Profile proposal', async () => {
    const actionId = SESSION_APPROVAL_PROFILE_SET_ACTION_ID;
    const sessionId = 'c111111111111111111111111';
    const accountId = 'approval-owner';
    const serverId = 'home';
    const serverIdentityId = 'srv_profile_approval';
    const serverApiUrl = 'http://approval-home.test';
    const requestId = 'profile-proposal';
    const target = { kind: 'machine', machineId: 'caller-machine' } as const;
    const installationId = 'profile-installation';
    const keys = tweetnacl.sign.keyPair();
    const credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: accountId, tokenEpoch: 0 })).toString('base64url')}.signature`,
      encryption: null };
    const caller = { kind: 'session' as const, sessionId, starterDepth: 0, turnDepth: 0 };
    const input = { sessionId, serverId, expectedMetadataRevision: 17, approvalProfileId: null };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'profile-proposal-proof', binding: {
      serverIdentityId, accountId, custodianAccountId: accountId, machineId: target.machineId, installationId,
      authentication: { kind: 'account', tokenEpoch: 0 }, accountEncryptionMode: 'plain', actionId, requestId, target,
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({ v: 1, requestId, target, input }),
      sessionActionOrigin: { v: 1, caller, sourceTurnId: 'proposal-turn', callerPermissionMode: null, requestId },
      sessionActionSource: { machineId: target.machineId, installationId },
    } });
    const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
      expect(url).toBe(`${serverApiUrl}/v1/machines/${target.machineId}`);
      return { status: 200, data: { machine: { id: target.machineId, active: true, managedMachineRef: null,
        revokedAt: null, replacedByMachineId: null, kind: 'persistent', installationId,
        ...machineRowKeysFixture(keys, installationId) } } };
    });
    onTestFinished(() => { get.mockRestore(); });
    const features = FeaturesResponseSchema.parse({ features: {}, capabilities: { serverIdentity: { serverIdentityId } } });
    const check = createHostApprovalOriginCurrentness({ credentials, serverId, serverApiUrl,
      resolveServerFeaturesSnapshot: () => ({ status: 'ready', provenance: 'authenticated', features }) });
    const createProposal = (preview?: unknown) => {
      const context: ActionExecutorContext = {
        serverId, serverIdentityId, runtimeAccountId: accountId, surface: 'agent', authority: 'account_automation',
        actionCaller: caller, actionRequestId: requestId, callerPermissionMode: null,
        sessionInputSource: { sourceSessionId: sessionId, sourceTurnId: 'proposal-turn', via: 'action' },
        externalActionExecutionAuthorization: authorization, externalActionTarget: target,
        signExternalActionApprovalInput: ({ input, target }) =>
          signExternalActionApprovalInputV1({ authorizationToken: authorization.token, actionId, input, target, privateKey: keys.secretKey }),
      };
      const subject: Parameters<typeof resolveApprovalExecutionOriginV1>[0] = {
        actionId, input, preview, targetSessionId: sessionId, context,
      };
      const resolved = resolveApprovalExecutionOriginV1(subject);
      if (!resolved.ok) throw new Error(`Fixture proposal refused: ${resolved.failureCause?.phase ?? resolved.errorCode}`);
      return ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
        createdBy: { surface: 'agent', sessionId }, requestedSurface: 'agent',
        actionId, actionArgs: input, approval: { flow: 'deferred', result: 'required' },
        summary: 'Change the Session Profile', preview, executionOriginV1: resolved.origin });
    };
    const predecessor = createProposal();
    const predecessorSignature = signExternalActionApprovalInputV1({ authorizationToken: authorization.token,
      actionId, input, target, privateKey: keys.secretKey });
    expect(predecessor.executionOriginV1.externalActionInputSignature).toBe(predecessorSignature);
    const current = createProposal({ sessionStateFieldBasis: { v: 1, digest: 'a'.repeat(43) } });
    const verify = (request: ApprovalRequestV2) => check({ origin: request.executionOriginV1, request });
    await expect(verify(predecessor)).resolves.toBe(true);
    await expect(verify(current)).resolves.toBe(true);
    await expect(Promise.all([
      verify({ ...current, preview: { sessionStateFieldBasis: { v: 1, digest: 'b'.repeat(43) } } }),
      verify({ ...current, preview: undefined }),
      verify({ ...predecessor, preview: current.preview }),
    ])).resolves.toEqual([false, false, false]);
  });

  it.each(['title', 'profile'] as const)('reviews the exact Agent profile change after a concurrent %s write', async (interveningWrite) => {
    const fixture = callerSessionFixture();
    const accountId = 'approval-owner';
    const credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: accountId, tokenEpoch: 0 })).toString('base64url')}.signature`, encryption: null };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    const rawSettings = { actionsSettingsV1: { v: 1, actions: {
      [SESSION_APPROVAL_PROFILE_SET_ACTION_ID]: { approvalRequiredSurfaces: ['agent'] },
    } } };
    setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings: accountSettingsParse(rawSettings), rawSettings,
      settingsVersion: 1, settingsSecretsReadKeys: [], loadedAtMs: 1,
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    expect(commitActiveApprovalProfileCatalog({ scopeKey, lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken(), catalog: [] })).toBe(true);
    const initialMetadata = createTestMetadata({ path: fixture.metadata.path, machineId: fixture.metadata.machineId,
      approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID });
    const envelope = (metadata: typeof initialMetadata) => buildSessionMetadataEnvelopeFields({
      writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }),
      credentials, accountEncryptionMode: 'plain', metadata, agentState: null, storedContentMode: 'plain',
    });
    let row = createSessionRecordFixture({ ...createSessionNotificationContextFixture(fixture.sessionId),
      encryptionMode: 'plain', machineId: initialMetadata.machineId, dataEncryptionKey: null, metadataLayoutVersion: 1,
      metadataVersion: 17, metadata: envelope(initialMetadata).sharedMetadata.ciphertext,
      ownerMetadata: envelope(initialMetadata).ownerMetadata });
    fixture.get.mockImplementation(async url => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: { mode: 'plain', version: 1,
        signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      if (path === `/v2/sessions/${fixture.sessionId}`) return { status: 200, data: { session: row } };
      if (path === `/v2/sessions/${fixture.sessionId}/messages/by-local-id/${encodeURIComponent('approval-result:profile-change')}`) {
        // Home definitively refuses the reply route. Its receipt remains separate from the metadata effect.
        throw Object.assign(new axios.AxiosError('Session not found'), {
          response: { status: 404, data: { error: 'Session not found' } },
        });
      }
      if (path === `/v1/machines/${initialMetadata.machineId}`) return { status: 200, data: {
        machine: { id: initialMetadata.machineId, active: true, activeAt: Date.now(), revokedAt: null,
          replacedByMachineId: null, managedMachineRef: null },
      } };
      throw new Error(`Unexpected replay read: ${path}`);
    });
    const patch = vi.spyOn(axios, 'patch').mockImplementation(async (url, body) => {
      expect(new URL(String(url)).pathname).toBe(`/v2/sessions/${fixture.sessionId}`);
      const input = SessionMetadataTuplePatchV1Schema.parse(body);
      if (input.mode !== 'owner') throw new Error('Expected private owner mutation');
      expect(input.sharedMetadata.expectedVersion).toBe(row.metadataVersion);
      expect(input.expectedOwnerMetadata).toEqual(row.ownerMetadata);
      row = { ...row, metadataVersion: row.metadataVersion + 1,
        metadata: input.sharedMetadata.ciphertext, ownerMetadata: input.ownerMetadata };
      return { status: 200, data: { success: true, metadataLayoutVersion: 1,
        sharedMetadata: { version: row.metadataVersion }, agentState: { version: row.agentStateVersion } } };
    });
    try {
      const serverId = 'home';
      const serverIdentityId = 'srv_r13_profile_review';
      const serverHttpBaseUrl = resolveServerHttpBaseUrl();
      const specs = createCliActionDeps({ ...fixture.params, token: credentials.token, credentials,
        actionsSettingsProvider: createActionSettingsProvider({ scopeKey }), runtimeActionMachineId: initialMetadata.machineId,
        serverId, serverHttpBaseUrl });
      const features = FeaturesResponseSchema.parse({ features: {}, capabilities: { serverIdentity: { serverIdentityId } } });
      let request: ApprovalRequestV2 | null = null;
      const executor = createActionExecutor({ ...specs,
        approvalsCreate: async ({ request: next }) => {
          request = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(next)));
          return { artifactId: 'profile-change' };
        },
        approvalsGet: async () => request,
        approvalsUpdate: async ({ request: next, expectedStatus }) => {
          if (!request) throw new Error('Expected an open Agent proposal');
          const transition = decideApprovalRequestTransition(request, next, { expectedStatus });
          if (transition.ok) request = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(next)));
          return transition;
        },
        isApprovalExecutionOriginCurrent: createHostApprovalOriginCurrentness({ credentials, serverId, serverApiUrl: serverHttpBaseUrl,
          resolveServerFeaturesSnapshot: () => ({ status: 'ready', provenance: 'authenticated', features }) }),
      });
      const bridge = createActionToolExecutorBridge({ surface: 'agent', executor: { execute: (actionId, input, context) =>
        executor.execute(actionId, input, { ...context, serverId, runtimeAccountId: accountId,
          actionCaller: { kind: 'session', sessionId: fixture.sessionId, starterDepth: 0, turnDepth: 0 } }) },
        resolveCallerPermissionMode: () => 'default',
        resolveActiveTurnPermissionWitness: () => ({ turnId: 'turn-with-profile-proposal', causalPermissionAuthority: {
          kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
          actionRequestAttributionV1: { requestRef: 'request-profile-change', requester: { serverId, accountId },
            persona: { serverId, sessionId: fixture.sessionId }, origin: null } }),
      });
      const proposed = await bridge.executeActionByToolName('action_execute', { actionId: SESSION_APPROVAL_PROFILE_SET_ACTION_ID,
        input: { sessionId: fixture.sessionId, serverId, expectedMetadataRevision: 17, approvalProfileId: null } },
        fixture.sessionId, { actionRequestId: 'request-profile-change' });
      expect(proposed, JSON.stringify(proposed)).toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'profile-change' } });
      expect(patch).not.toHaveBeenCalled();

      const competing = interveningWrite === 'title'
        ? { ...initialMetadata, summary: { text: 'Runner updated the title', updatedAt: 5 } }
        : { ...initialMetadata, approvalProfileId: 'builtin:apply-safe' };
      const replacement = envelope(competing);
      row = { ...row, metadataVersion: 18, metadata: replacement.sharedMetadata.ciphertext, ownerMetadata: replacement.ownerMetadata };
      const approved = await executor.execute('approval.request.decide', { artifactId: 'profile-change', decision: 'approve' },
        { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId, runtimeAccountId: accountId });
      expect(approved).toMatchObject({ ok: true, result: { delivery: {
        status: 'rejected', code: 'session_input_target_unavailable', effectAttempted: false,
      } } });
      const persisted = tryDecryptSessionOwnerMetadataView({ credentials, accountEncryptionMode: 'plain', rawSession: row });
      if (interveningWrite === 'title') {
        expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'executed',
          execution: { ok: true, result: { approvalProfileId: null } } } });
        expect(persisted).toMatchObject({ approvalProfileId: null, summary: competing.summary });
        expect(row.metadataVersion).toBe(19);
      } else {
        expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'failed', execution: { ok: false, errorCode: 'conflict', effectAttempted: false } } });
        expect(persisted).toMatchObject({ approvalProfileId: 'builtin:apply-safe' });
        expect(row.metadataVersion).toBe(18);
        expect(patch).not.toHaveBeenCalled();
      }
    } finally { patch.mockRestore(); fixture.cleanup(); }
  });

  it.each(['bound', 'remote'] as const)('releases an admitted Workflow Role mutation without original-principal reads (%s)', async route => {
    const fixture = callerSessionFixture();
    const accountId = 'workflow-role-owner';
    const credentials = { token: `fixture.${Buffer.from(JSON.stringify({ sub: accountId, tokenEpoch: 0 })).toString('base64url')}.signature`, encryption: null };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    const rawSettings = { workDepthLimit: 7, actionsSettingsV1: { v: 1,
      approvalWaivedSurfaces: { 'session.notes.set': ['agent'] } } };
    const settings = accountSettingsParse(rawSettings);
    setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings, rawSettings, settingsVersion: 1,
      settingsSecretsReadKeys: [], loadedAtMs: 1,
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    const source = createRoleSourceReaderV1({});
    const start = resolveCliAgentStartContextV1({ sessionId: fixture.sessionId, metadata: fixture.metadata,
      machineId: fixture.metadata.machineId, directory: fixture.metadata.path, backendTarget: fixture.metadata.backendTarget,
      starterDepth: 0, turnDepth: 0, callerPermissionMode: 'default', settings,
      roleSourceInventory: await source(), accountRoleOverrides: { status: 'ready', overrides: {} },
      runCaller: { runId: 'admitted-run', runDepth: 0, runOriginSessionId: fixture.sessionId } });
    if ('ok' in start) throw new Error('Missing admitted Workflow start baseline');
    const context: ActionExecutorContext = { surface: 'agent', authority: 'account_automation',
      actionRequestId: 'admitted-role-input', executionRunWorkflowRunId: 'admitted-run', callerPermissionMode: 'default',
      agentStartContext: start, workspaceWrites: 'allow', actionCaller: { kind: 'workflowRun', runId: 'admitted-run',
        authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'api', accountId, principalId: accountId,
          credentialId: '8f250f0e-4f31-4f7d-8f68-61638b73b526' } } } };
    let authorityReads = 0;
    const tokens = vi.spyOn(axios, 'request').mockImplementation(async request => {
      if (new URL(String(request.url)).pathname === AUTOMATION_ACTION_INDEX_HTTP_PATH_V1) {
        expect(request.method).toBe('GET');
        return { status: 200, data: ActionAutomationIndexV1Schema.parse({ v: 1, rows: [] }) };
      }
      if (new URL(String(request.url)).pathname !== ACCOUNT_API_TOKENS_LIST_HTTP_PATH_V1) throw new Error('Unexpected authority request');
      authorityReads++;
      return { status: 200, data: { tokens: [] } }; // Original principal revoked after Run admission.
    });
    const installation = tweetnacl.sign.keyPair();
    const minted: unknown[] = [];
    const mint = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      if (String(url).endsWith('/verify')) return { status: 200, data: { ok: true } };
      const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
      minted.push(request.workflowActionOrigin);
      return { status: 200, data: { v: 1, token: 'home-proof', binding: {
        accountId, custodianAccountId: accountId, authentication: { kind: 'account', tokenEpoch: 0 }, accountEncryptionMode: 'plain',
        serverIdentityId: 'role-home', machineId: fixture.metadata.machineId, installationId: 'role-installation',
        actionId: 'session.notes.set', requestId: context.actionRequestId, target: request.envelope.target,
        workflowActionOrigin: request.workflowActionOrigin, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope),
      } } };
    });
    const existingGet = fixture.get.getMockImplementation()!;
    fixture.get.mockImplementation(async (url, options) => String(url).endsWith('/v1/account/encryption')
      ? { status: 200, data: { mode: 'plain', updatedAt: 1 } } : await existingGet(url, options));
    const writes: unknown[] = [];
    const receiver = createActionExecutor(createCliActionDeps({ ...fixture.params, token: credentials.token, credentials,
      sessionId: fixture.sessionId, getCurrentSessionMetadata: () => fixture.metadata, readRoleSources: source,
      actionsSettingsProvider: createActionSettingsProvider({ scopeKey }),
      stageSessionStateMutation: async mutation => { writes.push(mutation); } }));
    const deps = createCliActionDeps({ ...fixture.params, token: credentials.token, credentials,
      sessionId: route === 'bound' ? fixture.sessionId : 'cli-global', getCurrentSessionMetadata: () => fixture.metadata,
      readRoleSources: source, serverIdentityId: 'role-home', externalActionMachineInstallationId: 'role-installation',
      externalActionMachineRequestPrivateKey: installation.secretKey,
      actionsSettingsProvider: createActionSettingsProvider({ scopeKey }),
      stageSessionStateMutation: async mutation => { writes.push(mutation); },
      sessionActionRpcTransport: async request => {
        const received = buildActionExecutorContextForRpc({ callerAuthority: 'account_automation', callerInputAuthorization: request.executionAuthorization });
        expect(hasReceivedWorkflowSessionRoleAuthority({ context: received, accountId, sessionId: request.sessionId })).toBe(true);
        return unwrapActionResultForRpc('session.notes.set', await receiver.execute('session.notes.set', request.input, received));
      } });
    try {
      const executor = createActionExecutor(deps);
      const result = await executor.execute('session.notes.set', { sessionId: fixture.sessionId, notes: 'Accepted Run notes' }, context);
      expect.soft(authorityReads).toBe(0);
      expect(result).toEqual({ ok: true, result: { updated: true } });
      expect(writes).toHaveLength(1);
      expect(authorityReads).toBe(0);
      if (route === 'remote') expect(minted).toEqual([expect.objectContaining({ runId: 'admitted-run',
        sessionAuthority: expect.objectContaining({ authorization: context.actionCaller?.kind === 'workflowRun' ? context.actionCaller.authorization : undefined }) })]);
      expect(await executor.execute('session.notes.set', { sessionId: fixture.sessionId, notes: 'Forbidden Session' }, {
        ...context, agentStartContext: { ...start, caller: { kind: 'originless', runId: 'admitted-run',
          runDepth: 0, runOriginSessionId: 'foreign-origin' } },
      })).toMatchObject({ ok: false, errorCode: 'subtree_denied' });
      expect(writes).toHaveLength(1);
    } finally { mint.mockRestore(); tokens.mockRestore(); fixture.cleanup(); }
  });

  it.each([
    ['crews.update', 'its own', 'ui'], ['crews.update', 'its own', 'cli'], ['crews.update', 'another', 'ui'],
    ['session.notes.set', 'its own', 'ui'], ['crews.update', 'another', 'waived'], ['crews.update', 'another', 'unreadable'],
    ['crews.update', 'another', 'another Home'], ['session.notes.set', 'its own', 'delivered twice'], ['session.notes.set', 'its own', 'asked only by the daemon'],
  ] as const)('runs an Agent’s approved %s for %s Session once, without a second Ask (%s)', async (actionId, address, scenario) => {
    const askingSession = createSessionRecordFixture({ id: 'c222222222222222222222222', active: true, encryptionMode: 'plain',
      metadata: JSON.stringify({ path: '/caller/repo', machineId: 'caller-machine', flavor: 'codex',
        backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' } }) });
    const fixture = callerSessionFixture('/caller/repo', 0, true, {}, false, [askingSession]);
    const accountId = 'crew-owner';
    // The daemon knows the Home by its identity; the Session host stamps only its own profile id and Account.
    const identity = { serverId: 'daemon-profile', serverIdentityId: 'srv_crew_home', runtimeAccountId: accountId };
    const sessionHost = { serverId: 'session-profile', runtimeAccountId: accountId };
    // One Account's Settings reach both hosts.
    const accountSettings = { actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
      ...(scenario === 'waived' ? { approvalWaivedSurfaces: { 'crews.update': ['agent'] } } : {}),
      actions: { 'session.notes.set': { approvalRequiredSurfaces: ['agent'] } } }) };
    const agentSessionId = address === 'another' ? askingSession.id : fixture.sessionId;
    const crewId = '0571a7c7-b278-4bd5-9f3d-4173d5e706cd';
    const input = actionId === 'crews.update' ? { crewId, expectedRevision: { headerVersion: 1, bodyVersion: 3 },
      crew: { name: 'Release crew', members: [{ rowId: 'builder', as: 'session', label: 'Builder', job: 'Prepare the release' }] },
      sessionId: fixture.sessionId, editedRowIds: ['builder'] } : { sessionId: fixture.sessionId, notes: 'Check the release notes' };
    const askId = randomUUID();
    const stored = new Map<string, ApprovalRequestV2>();
    const approvals = {
      approvalsCreate: async ({ request, prepareNewRequest }: Parameters<NonNullable<ActionExecutorDeps['approvalsCreate']>>[0]) => {
        const artifactId = stored.size === 0 ? askId : randomUUID();
        const saved = ApprovalRequestV2Schema.parse(await prepareNewRequest?.(artifactId) ?? request);
        stored.set(artifactId, saved);
        return { artifactId, request: saved };
      },
      approvalsGet: async ({ artifactId }: { artifactId: string }) => stored.get(artifactId) ?? null,
      approvalsUpdate: async ({ artifactId, request, expectedStatus }: Parameters<NonNullable<ActionExecutorDeps['approvalsUpdate']>>[0]) => {
        const transition = decideApprovalRequestTransition(stored.get(artifactId)!, request, { expectedStatus });
        if (!transition.ok) return transition;
        stored.set(artifactId, ApprovalRequestV2Schema.parse(request));
        return { ok: true as const };
      },
      isApprovalExecutionOriginCurrent: async () => true,
    };
    const start = resolveCliAgentStartContextV1({ sessionId: agentSessionId, metadata: fixture.metadata,
      machineId: fixture.metadata.machineId, directory: fixture.metadata.path, backendTarget: fixture.metadata.backendTarget,
      appliedChildSelection: { status: 'applied', backendTarget: fixture.metadata.backendTarget, modelId: null, connectedServices: null },
      starterDepth: 0, turnDepth: 0, callerPermissionMode: 'default', settings: fixture.settings,
      roleSourceInventory: await createRoleSourceReaderV1({})(), accountRoleOverrides: { status: 'ready', overrides: {} } });
    if ('ok' in start) throw new Error('Missing caller start baseline');
    // The fixture runs no Agent, so its applied engine is given; the start itself is resolved by its owner.
    const callerStart = { resolveAgentStartContext: async () => start };
    const writes: unknown[] = [];
    // The Account's approval and Artifact stores and the Session's journal are the boundaries; admission on both sides stays real.
    const session = createActionExecutor({ ...createCliActionDeps({ ...fixture.params, sessionId: fixture.sessionId,
      serverId: sessionHost.serverId, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      readServerIdentityId: () => scenario === 'another Home' ? 'srv_other_home' : identity.serverIdentityId,
      getCurrentSessionMetadata: () => fixture.metadata, stageSessionStateMutation: async mutation => { writes.push(mutation); } }), ...approvals, ...callerStart,
      ...(scenario === 'unreadable' || scenario === 'asked only by the daemon' ? { approvalsGet: async () => { throw new Error('No key for this Account'); } } : {}),
      artifactAction: async write => { writes.push(write.actionId);
        return { artifactId: crewId, revision: { headerVersion: 2, bodyVersion: 4 } }; },
      prepareCrewUpdateAcknowledgement: async () => ({ ok: true, acknowledge: async () => {} }) });
    const deliveries: unknown[] = [];
    const host = createActionExecutor({ ...createCliActionDeps({ ...fixture.params,
      serverId: identity.serverId, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      sessionActionRpcTransport: async request => {
        deliveries.push(request.origin);
        const receive = () => session.execute(actionId, request.input, { ...buildActionExecutorContextForRpc({
          callerAuthority: 'account_automation', sessionActionOrigin: request.origin,
          rpcSessionAuthorization: { kind: 'session.write', sessionId: request.sessionId, authority: 'sessionOwner' },
        }), ...sessionHost, ...(scenario === 'asked only by the daemon' ? {} : accountSettings) });
        const received = await receive();
        if (scenario === 'delivered twice') {
          expect(await receive()).toMatchObject({ ok: false, errorCode: 'approval_stale', effectAttempted: false });
        }
        return unwrapActionResultForRpc(actionId, received);
      } }), ...approvals, ...callerStart });
    try {
      const asked = await host.execute(actionId, input, { ...identity, ...accountSettings, surface: 'agent', authority: 'account_automation',
        defaultSessionId: agentSessionId, defaultSessionMachineId: 'caller-machine', actionRequestId: 'agent-request',
        callerPermissionMode: 'default', actionCaller: { kind: 'session', sessionId: agentSessionId, starterDepth: 0, turnDepth: 0 },
        sessionInputSource: { sourceSessionId: agentSessionId, sourceTurnId: 'source-turn', via: 'action' } });
      if (scenario === 'waived') {
        expect({ asked, writes: writes.length, asks: stored.size }, JSON.stringify(asked)).toMatchObject({ asked: { ok: true }, writes: 1, asks: 0 });
        return;
      }
      expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: askId } });
      expect(writes).toEqual([]);
      // The App or terminal records the decision; the daemon that holds the origin replays it.
      const person = createActionExecutor({ ...createCliActionDeps(fixture.params), ...approvals,
        approvalRequestApprovedReplay: async ({ artifactId, request, onReplayDispatched }) => {
          onReplayDispatched?.();
          if (request.status === 'open') return await host.execute('approval.request.decide', { artifactId, decision: 'approve' },
            { ...identity, surface: 'rpc', authority: 'present_user', actionCaller: { kind: 'host' }, actionRequestId: 'person-decision' });
          return await host.replayApprovedApprovalRequest({ artifactId, callerAuthority: 'present_user',
            currentAccount: { accountId, serverId: identity.serverId, serverIdentityId: identity.serverIdentityId } });
        } });
      const decided = await person.execute('approval.request.decide', { artifactId: askId, decision: 'approve' }, { ...identity,
        surface: scenario === 'cli' ? 'cli' : 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, actionRequestId: 'person-decision' });
      const outcome = { writes: writes.length, asks: stored.size, status: stored.get(askId)?.status, execution: stored.get(askId)?.execution };
      const refused = scenario === 'unreadable' ? 'approval_context_unavailable' : scenario === 'another Home' ? 'approval_stale' : null;
      expect(outcome, JSON.stringify({ decided, deliveries })).toMatchObject(refused
        ? { writes: 0, asks: 1, status: 'failed', execution: { ok: false, errorCode: refused } }
        : { writes: 1, asks: 1, status: 'executed', execution: { ok: true } });
      expect(deliveries).toEqual([expect.objectContaining({ approvalArtifactId: askId, requestId: 'agent-request' })]);
    } finally { fixture.cleanup(); }
  });

  it.each(['builtin', 'artifact', 'plugin', 'inherited', 'none'] as const)('reads only selected Role bodies for an Action caller ceiling (%s) and forwards fresh policy', async kind => {
    const fixture = callerSessionFixture();
    let workspaceWrites: 'allow' | 'deny' = 'allow';
    let revision = 1;
    const costs = { pages: 0, bodies: 0 };
    const roleId = kind === 'artifact' ? 'selected-role' : kind === 'plugin' ? 'plugin:external-roles/builder' : 'builder';
    const role = () => ({ ...BUILT_IN_ROLES_V1.builder, workspaceWrites });
    const ids = ['selected-role', ...Array.from({ length: 1_001 }, (_, index) => `unrelated-role-${index}`)];
    const metadata = () => ({ ...fixture.metadata, ...(kind === 'none' ? {} : { work: { sessionRolesV1: {
      roleId, overrides: kind === 'builtin' ? { builder: { roleId: 'builder', workspaceWrites } } : {},
      sessionRoles: kind === 'inherited' ? { builder: { ...role(), roleId: 'builder' } } : {}, notes: '',
    } } }) });
    const readSession = fixture.get.getMockImplementation()!;
    fixture.get.mockImplementation(async (url, options) => {
      if (new URL(String(url)).pathname === `/v2/sessions/${fixture.sessionId}`) return { status: 200, data: {
        session: createSessionRecordFixture({ id: fixture.sessionId, active: true, encryptionMode: 'plain', metadata: JSON.stringify(metadata()), workDepth: 2 }),
      } };
      return readSession(url, options);
    });
    const row = (artifactId: string) => ({ artifactId, ownerAccountId: 'account', access: 'owner' as const,
      header: { kind: 'role.v1' }, body: JSON.stringify(role()), revision: { headerVersion: 1, bodyVersion: revision },
      headerVersion: 1, bodyVersion: revision, seq: revision, createdAt: 1, updatedAt: revision });
    const sources = createRoleSourceReaderV1({ readPluginRoles: () => [{ pluginId: 'external-roles', localId: 'builder', role: role() }],
      artifactStore: {
        read: async id => { costs.bodies++; return row(id); },
        list: async options => {
          costs.pages++;
          const start = Number(options.cursor ?? 0);
          const page = ids.slice(start, start + (options.limit ?? ids.length));
          costs.bodies += page.length;
          const next = start + page.length;
          return { items: page.map(row), coverage: 'complete', ...(next < ids.length ? { nextCursor: String(next) } : {}) };
        },
      } });
    const forwarded: Parameters<SessionActionRpcTransport>[0][] = [];
    try {
      const deps = createCliActionDeps({ ...fixture.params, readRoleSources: sources,
        sessionActionRpcTransport: async request => { forwarded.push(request); return { updated: true }; } });
      const execute = () => deps.roleActionExecute!({ actionId: 'session.notes.set', input: { sessionId: fixture.sessionId, notes: `Revision ${revision}` },
        context: { surface: 'agent', authority: 'account_automation', defaultSessionId: fixture.sessionId,
          actionCaller: { kind: 'session', sessionId: fixture.sessionId, starterDepth: 2, turnDepth: 3 },
          callerPermissionMode: 'default', actionRequestId: `role-ceiling-${revision}`,
          sessionInputSource: { sourceSessionId: fixture.sessionId, sourceTurnId: 'source-turn' } } });
      await expect(execute()).resolves.toEqual({ updated: true });
      expect(forwarded[0]?.origin?.workspaceWrites).toBe(kind === 'none' ? undefined : 'allow');
      expect(costs).toEqual({ pages: 0, bodies: kind === 'artifact' ? 1 : 0 });
      workspaceWrites = 'deny'; revision++;
      await expect(execute()).resolves.toEqual({ updated: true });
      expect(forwarded[1]?.origin?.workspaceWrites).toBe(kind === 'none' ? undefined : 'deny');
      expect(forwarded[1]?.input).toEqual({ sessionId: fixture.sessionId, notes: 'Revision 2' });
      expect(costs).toEqual({ pages: 0, bodies: kind === 'artifact' ? 2 : 0 });
    } finally { fixture.cleanup(); }
  });

  it('routes the Agent control-switch Action to the current Session terminal owner and retains unsupported results', async () => {
    const fixture = callerSessionFixture();
    const receiver = new RpcHandlerManager({ scopePrefix: fixture.sessionId, encryptionMode: 'plain', logger: () => {} });
    const terminal = createTerminalRuntimeSwitchHandlerService({ registerHandler: (method, handler) => receiver.registerHandler(method, handler) });
    let remote = false;
    const subscription = terminal.register(async request => {
      if (request.target !== 'remote') return false;
      remote = true;
      return true;
    });
    const answer = async (event: string, payload: unknown) => {
      if (event !== SOCKET_RPC_EVENTS.CALL || !payload || typeof payload !== 'object') throw new Error('Unexpected control transport');
      const method = Reflect.get(payload, 'method');
      expect(method).toBe(`${fixture.sessionId}:switch`);
      if (typeof method !== 'string') throw new Error('Missing method');
      return { ok: true, result: await receiver.handleRequest({ method, params: Reflect.get(payload, 'params'),
        callerAuthority: 'account_automation' }) };
    };
    resumeNetwork.io.mockImplementation((_url, options) => {
      expect(options?.auth).toMatchObject({ authorityCeiling: 'account_automation' });
      return createApiSessionSocketStub({ emitWithAck: answer, emit: (event, [payload, callback]) => {
        if (typeof callback === 'function') void answer(event, payload).then(value => callback(value));
      } });
    });
    const deps = createCliActionDeps(fixture.params);
    const context = { surface: 'agent', authority: 'account_automation', defaultSessionId: fixture.sessionId,
      actionRequestId: 'control-switch',
      actionCaller: { kind: 'session', sessionId: fixture.sessionId, starterDepth: 0, turnDepth: 1 },
      sessionInputSource: { sourceSessionId: fixture.sessionId, sourceTurnId: 'turn-one', via: 'action' },
    } as const;
    try {
      const { ActionIdSchema } = await import('@happier-dev/protocol/actions/actionIds');
      const id = ActionIdSchema.parse('session.control.switch');
      const executor = createActionExecutor(deps);
      expect(await executor.execute(id, { to: 'remote' }, context)).toEqual({ ok: true, result: { switched: true },
        automationNotices: [{ code: 'action_automations_not_checked', reason: 'matching_unavailable' }] });
      expect(remote).toBe(true);
      subscription.unsubscribe();
      expect(await executor.execute(id, { to: 'remote' }, context))
        .toMatchObject({ ok: false, errorCode: 'session_control_unavailable' });
    } finally { subscription.unsubscribe(); resumeNetwork.io.mockReset(); fixture.cleanup(); }
  });
  it.each(['current', 'replaced', 'signed-read', 'signed-fork'] as const)('retains the admitted Action root and exact target on a remote Session lifecycle request (%s)', async outcome => {
    const fixture = callerSessionFixture('/repo', 0, false, { machineId: 'caller-machine', seq: 17,
      metadata: JSON.stringify({ path: '/repo', machineId: 'caller-machine', flavor: 'claude',
        runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} }, claudeSessionId: 'provider-session-one' }),
    });
    const fork = outcome === 'signed-fork';
    const actionId = fork ? 'session.fork' : 'session.open';
    const keys = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(9));
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'resume-root', binding: {
      accountId: 'requester', custodianAccountId: 'requester', authentication: { kind: 'account', tokenEpoch: 1 },
      accountEncryptionMode: 'plain', serverIdentityId: 'resume-home', machineId: 'caller-machine',
      installationId: 'resume-installed', actionId, requestId: 'remote-resume',
      target: { kind: 'machine', machineId: 'caller-machine' }, requestEnvelopeDigest: 'a'.repeat(43),
    } });
    const readSession = fixture.get.getMockImplementation()!;
    const verifyRead = (path: string, options?: Parameters<typeof axios.get>[1]) => {
        const headers = AxiosHeaders.from(Object.fromEntries(Object.entries(options?.headers ?? {}).filter(([, value]) => value !== undefined)));
        const target = decodeExternalActionResolvedTargetV1(String(headers.get(EXTERNAL_ACTION_RESOLVED_TARGET_HEADER) ?? ''));
        expect(headers.get(EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER)).toBe(authorization.token);
        expect(headers.get(EXTERNAL_ACTION_EFFECT_ACTION_HEADER)).toBe(actionId);
        expect(target).toEqual(authorization.binding.target);
        if (!target || !verifyExternalActionMachineRequestV1({ authorizationToken: authorization.token,
          effectActionId: actionId, target, installationId: 'resume-installed', requestId: 'remote-resume',
          method: 'GET', path, publicKey: keys.publicKey,
          signature: String(headers.get(EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER) ?? '') })) {
          throw new Error('Invalid original Resume authorization');
        }
    };
    fixture.get.mockImplementation(async (url, options) => {
      if (String(url).endsWith('/v1/machines/caller-machine')) {
        verifyRead('/v1/machines/caller-machine', options);
        return { status: 200, data: { machine: { id: 'caller-machine', storageMode: 'plain',
          replacedByMachineId: outcome === 'replaced' ? 'successor-machine' : null,
          dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER } } };
      }
      if ((outcome === 'signed-read' || fork) && String(url).endsWith(`/v2/sessions/${fixture.sessionId}`)) {
        if (fork && !AxiosHeaders.from(options?.headers as Parameters<typeof AxiosHeaders.from>[0]).has(EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER)) {
          return { status: 404, data: { error: 'Session not found' } };
        }
        verifyRead(`/v2/sessions/${fixture.sessionId}`, options);
      }
      return await readSession(url, options);
    });
    let acceptedSessionId: string | undefined;
    const answer = async (event: string, payload: unknown) => {
      if (event !== SOCKET_RPC_EVENTS.CALL || !payload || typeof payload !== 'object') {
        throw new Error('Unexpected Resume transport');
      }
      const method = Reflect.get(payload, 'method');
      const requestId = Reflect.get(payload, 'requestId');
      const params = Reflect.get(payload, 'params');
      expect(method).toBe(`caller-machine:${fork ? RPC_METHODS.SESSION_FORK : RPC_METHODS.SPAWN_HAPPY_SESSION}`);
      const signed = ExternalActionMachineRpcExecutionV1Schema.parse(Reflect.get(payload, 'externalActionExecution'));
      expect(signed.authorization.binding).toEqual(authorization.binding);
      expect(signed.target).toEqual(authorization.binding.target);
      expect(signed.effectActionId).toBe(actionId);
      if (typeof method !== 'string' || typeof requestId !== 'string'
        || !verifyExternalActionMachineRpcRequestV1({ authorizationToken: signed.authorization.token,
          effectActionId: signed.effectActionId, target: signed.target, installationId: signed.installationId,
          event, method, requestId, params, signature: signed.machineSignature, publicKey: keys.publicKey })) {
        throw new Error('Invalid signed Resume request');
      }
      const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, params, method);
      expect(decoded.params).toMatchObject(fork
        ? { parentSessionId: fixture.sessionId, forkPoint: { type: 'latest' }, strategy: 'native' }
        : { sessionId: fixture.sessionId, directory: '/repo' });
      acceptedSessionId = fixture.sessionId;
      return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' },
        fork ? { ok: true, childSessionId: 'native-fork-child' } : { type: 'success', sessionId: fixture.sessionId }, decoded.callId) };
    };
    resumeNetwork.io.mockImplementation(() => createApiSessionSocketStub({
      emitWithAck: answer,
      emit: (event, [payload, callback]) => {
        if (typeof callback === 'function') void answer(event, payload).then(value => callback(value),
          () => callback({ ok: false, error: 'Forbidden' }));
      },
    }));
    try {
      const deps = createCliActionDeps({ ...fixture.params, serverId: configuration.activeServerId, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
        serverIdentityId: 'resume-home', externalActionMachineRequestPrivateKey: keys.secretKey,
        externalActionMachineInstallationId: 'resume-installed' });
      const admittedContext = { surface: 'ui' as const, authority: 'present_user' as const,
        serverId: configuration.activeServerId, actionRequestId: 'remote-resume',
        externalActionExecutionAuthorization: authorization, externalActionTarget: authorization.binding.target,
      };
      if (fork) {
        const result = await deps.sessionFork({
          sessionId: fixture.sessionId, forkPoint: { type: 'latest' }, strategy: 'native',
        }, admittedContext);
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, childSessionId: 'native-fork-child' });
      } else {
        const result = await deps.sessionOpen?.({ sessionId: fixture.sessionId, serverId: configuration.activeServerId,
          actionRequestId: 'remote-resume' }, admittedContext);
        expect(result).toMatchObject(outcome !== 'replaced' ? { ok: true }
          : { ok: false, errorCode: 'machine_target_not_current' });
      }
      expect(acceptedSessionId).toBe(outcome !== 'replaced' ? fixture.sessionId : undefined);
    } finally { resumeNetwork.io.mockReset(); fixture.cleanup(); }
  });

  it.each(['report_foreign_workspace', 'person_selected_workspace', 'automation_uses_recorded_workspace'] as const)(
    'keeps the native workspace authority for exact session.open resume (%s)', async outcome => {
      const recordedDirectory = 'C:\\Users\\me\\work';
      const pickedDirectory = '/mnt/c/Users/me/work';
      const fixture = callerSessionFixture(recordedDirectory, 0, false, { machineId: 'caller-machine', seq: 17,
        metadata: JSON.stringify({ path: recordedDirectory, machineId: 'caller-machine', flavor: 'claude',
          runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} }, claudeSessionId: 'provider-session-one' }),
      });
      const calls: unknown[] = [];
      const errorDetail = { kind: 'launch_error', code: 'workspace_path_invalid', message: 'Choose another folder.',
        failureCause: { phase: 'workspace', code: 'workspace_path_invalid', failureReason: 'workspace_preparation_failed' } } as const;
      const deps = createCliActionDeps({ ...fixture.params, serverId: configuration.activeServerId,
        serverHttpBaseUrl: resolveServerHttpBaseUrl(),
        machineActionDirectTargetTransport: { machineId: 'caller-machine', invoke: async (method, request) => {
          calls.push({ method, request });
          return outcome !== 'person_selected_workspace'
            ? { type: 'error', errorCode: 'DIRECTORY_CREATE_FAILED', errorMessage: errorDetail.message, errorDetail }
            : { type: 'success', sessionId: fixture.sessionId };
        } },
      });
      try {
        const result = await createActionExecutor(deps).execute('session.open', { sessionId: fixture.sessionId,
          serverId: configuration.activeServerId, intent: 'resume',
          ...(outcome === 'report_foreign_workspace' ? {} : { resumeRequest: {
            type: 'resume-session', sessionId: fixture.sessionId, directory: pickedDirectory,
            backendTarget: { kind: 'backend', backendId: 'claude', sourceKind: 'built_in' },
            attachMetadataIdentityPolicy: 'replace_with_runtime_identity',
          } }),
        }, { surface: 'cli', authority: outcome === 'automation_uses_recorded_workspace' ? 'account_automation' : 'present_user',
          actionRequestId: 'exact-workspace-resume', serverId: configuration.activeServerId });
        if (outcome === 'person_selected_workspace') {
          expect(result).toMatchObject({ ok: true });
          expect(calls).toMatchObject([{ method: 'spawn-happy-session', request: { sessionId: fixture.sessionId,
            directory: pickedDirectory, attachMetadataIdentityPolicy: 'replace_with_runtime_identity', approvedNewDirectoryCreation: false,
            runtimeDescriptorV1: { v: 1, agentId: 'claude' }, initialTranscriptAfterSeq: 17 } }]);
        } else {
          expect(result).toMatchObject({ ok: false, details: { errorDetail } });
          expect(calls).toMatchObject([{ method: 'spawn-happy-session', request: { sessionId: fixture.sessionId,
            directory: recordedDirectory, runtimeDescriptorV1: { v: 1, agentId: 'claude' }, initialTranscriptAfterSeq: 17 } }]);
        }
      } finally { fixture.cleanup(); }
    });

  it.each(['accepted', 'wrong_session', 'archived', 'retained_refusal'] as const)('uses canonical exact inactive custody for session.open resume (%s)', async outcome => {
    const fixture = callerSessionFixture('/repo', 0, false, { machineId: 'caller-machine', seq: 17,
      ...(outcome === 'archived' ? { archivedAt: 10 } : {}),
      metadata: JSON.stringify({ path: '/repo', machineId: 'caller-machine', flavor: 'claude',
        runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} }, claudeSessionId: 'provider-session-one' }),
    });
    const code = 'resource_unavailable';
    const message = 'Retained managed Provider authority could not be reauthorized';
    const failureCause = { phase: 'plugin_services.retained_reauthorization', errorClass: 'Error',
      errorCode: code, httpStatus: null } as const;
    const errorDetail = { kind: 'launch_error', code, message,
      failureCause: { phase: 'authentication', failureReason: 'unknown', code, actionCause: failureCause } } as const;
    const issued: unknown[] = [];
    const deps = createCliActionDeps({ ...fixture.params, serverId: configuration.activeServerId, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      machineActionDirectTargetTransport: { machineId: 'caller-machine', invoke: async (method, request) => {
        issued.push({ method, request });
        if (outcome === 'retained_refusal') return { type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED',
          errorMessage: message, errorDetail };
        return { type: 'success', sessionId: outcome === 'wrong_session' ? 'different-session' : fixture.sessionId };
      } },
    });
    try {
      const result = await createActionExecutor(deps).execute('session.open', { sessionId: fixture.sessionId,
        serverId: configuration.activeServerId, intent: 'resume', resumeRequest: {
          type: 'resume-session', sessionId: fixture.sessionId, directory: '/stale-caller-directory',
          backendTarget: { kind: 'backend', backendId: 'claude', sourceKind: 'built_in' },
        } }, { surface: 'cli', authority: 'present_user', actionRequestId: 'exact-resume',
          serverId: configuration.activeServerId });
      if (outcome === 'accepted') {
        expect(result).toMatchObject({ ok: true });
        expect(issued).toMatchObject([{ method: 'spawn-happy-session', request: {
          sessionId: fixture.sessionId, directory: '/repo', initialTranscriptAfterSeq: 17,
        } }]);
      } else if (outcome === 'retained_refusal') {
        expect(result).toMatchObject({ ok: false, errorCode: code, error: message, failureCause, details: { errorDetail } });
      } else {
        expect(result).toMatchObject({ ok: false, errorCode: outcome === 'archived' ? 'session_archived' : 'unsupported' });
        if (outcome === 'archived') expect(issued).toEqual([]);
      }
    } finally { fixture.cleanup(); }
  });

  it.each([
    { cause: 'explicit_stop', active: false },
    { cause: 'archived', active: false },
  ] as const)('does not wake an inactive question host after $cause, even for the direct manager', async ({ cause, active }) => {
    const fixture = callerSessionFixture('/repo', 0, active, { machineId: 'caller-machine',
      manager: { sessionId: 'direct-manager' }, ...(cause === 'archived' ? { archivedAt: 10 } : {}),
      metadata: JSON.stringify({ path: '/repo', machineId: 'caller-machine', flavor: 'claude',
        runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} }, claudeSessionId: 'provider-session-one',
        ...(cause === 'explicit_stop' ? { sessionExplicitStopV1: { v: 1, cause: 'explicit_stop', requestId: 'stop-one', requestedAtMs: 1 } } : {}),
      }),
    });
    const issued: unknown[] = [];
    const deps = createCliActionDeps({ ...fixture.params,
      machineActionDirectTargetTransport: { machineId: 'caller-machine', invoke: async request => {
        issued.push(request); return { type: 'success', sessionId: fixture.sessionId };
      } },
      sessionActionRpcTransport: async request => { issued.push(request); return { ok: true }; },
    });
    try {
      expect(await deps.sessionUserActionAnswer?.({ sessionId: fixture.sessionId, requestId: 'question-one',
        answers: [{ question: 'branch', values: ['dev'] }], context: {
          surface: 'agent', authority: 'account_automation', defaultSessionId: 'direct-manager', actionRequestId: 'late-answer',
          actionCaller: { kind: 'session', sessionId: 'direct-manager', starterDepth: 0, turnDepth: 1 },
          sessionInputSource: { sourceSessionId: 'direct-manager', sourceTurnId: 'manager-turn', via: 'action' },
        } })).toMatchObject({ ok: false, errorCode: cause === 'explicit_stop' ? 'held_by_person' : 'session_archived' });
      expect(issued).toEqual([]);
    } finally { fixture.cleanup(); }
  });

  it('wakes an inactive question host through the existing lifecycle owner before the sole answer RPC', async () => {
    const callerSessionId = 'c333333333333333333333333';
    const fixture = callerSessionFixture('/repo', 0, false, { machineId: 'caller-machine', seq: 17,
      manager: { sessionId: 'direct-manager' },
      metadata: JSON.stringify({ path: '/repo', machineId: 'caller-machine', flavor: 'claude',
        runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} }, claudeSessionId: 'provider-session-one' }),
      agentState: JSON.stringify({ requests: { 'question-one': { tool: 'AskUserQuestion', kind: 'user_action',
        arguments: { questions: [{ id: 'branch', question: 'Which branch?' }] }, createdAt: 1 } } }),
    }, true, [createSessionRecordFixture({ id: callerSessionId, encryptionMode: 'plain',
      metadata: JSON.stringify({ path: '/manager/repo', machineId: 'caller-machine', flavor: 'claude' }) })]);
    const observed: unknown[] = [];
    const deps = createCliActionDeps({ ...fixture.params,
      machineActionDirectTargetTransport: { machineId: 'caller-machine', invoke: async (method, request) => {
        observed.push({ method, request });
        return { type: 'success', sessionId: fixture.sessionId };
      } },
      sessionActionRpcTransport: async request => { observed.push(request); return { ok: true }; },
    });
    try {
      expect(await createActionExecutor(deps).execute('session.user_action.answer', { sessionId: fixture.sessionId,
        requestId: 'question-one', answers: [{ question: 'branch', values: ['dev'], freeText: 'Custom branch', note: 'Keep this selection' },
          { question: 'optional', values: [], note: 'None apply' }] }, {
        surface: 'agent', authority: 'account_automation', defaultSessionId: callerSessionId, actionRequestId: 'recover-answer',
        actionCaller: { kind: 'session', sessionId: callerSessionId, starterDepth: 0, turnDepth: 1 },
        sessionInputSource: { sourceSessionId: callerSessionId, sourceTurnId: 'manager-turn', via: 'action' },
      })).toMatchObject({ ok: true });
      expect(observed).toEqual([
        expect.objectContaining({ method: 'spawn-happy-session', request: expect.objectContaining({
          type: 'resume-session', sessionId: fixture.sessionId, initialTranscriptAfterSeq: 17,
        }) }),
        expect.objectContaining({ method: 'session.user_action.answer', input: expect.objectContaining({ id: 'question-one' }) }),
      ]);
      const resume = observed[0] as { request: Readonly<Record<string, unknown>> };
      expect(resume.request).not.toHaveProperty('executionAuthorization');
      expect(resume.request).not.toHaveProperty('initialGoal');
      const answer = observed[1] as { input: unknown };
      expect(SessionUserActionAnswerRpcParamsV1Schema.parse(answer.input)).toMatchObject({
        id: 'question-one', answers: { branch: ['dev'], optional: [] },
        answerDetails: { branch: { freeText: 'Custom branch', note: 'Keep this selection' },
          optional: { note: 'None apply' } },
      });
    } finally { fixture.cleanup(); }
  });

  it('carries only a live attached-plugin host witness through question Action transport', async () => {
    const workerId = 'c222222222222222222222222';
    const fixture = callerSessionFixture('/caller/repo', 2, true, {}, true, [createSessionRecordFixture({
      id: workerId, active: true, encryptionMode: 'plain',
      metadata: JSON.stringify({ path: '/worker/repo', machineId: 'caller-machine', flavor: 'codex' }),
    })]);
    const readSession = fixture.get.getMockImplementation()!;
    fixture.get.mockImplementation(async (url, options) => {
      if (String(url).endsWith('/v1/machines/caller-machine')) {
        return { status: 200, data: { machine: { id: 'caller-machine', kind: 'persistent', active: true,
          presenceProtocolVersion: 1, managedMachineRef: null, revokedAt: null, replacedByMachineId: null,
          storageMode: 'plain', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER } } };
      }
      return await readSession(url, options);
    });
    const received: unknown[] = [];
    const deps = createCliActionDeps({ ...fixture.params, sessionActionRpcTransport: async request => {
      received.push(request);
      return request.method === 'session.needs_you.raise'
        ? { ok: true, requestId: 'question-one', mode: 'wait' } : { ok: true };
    } });
    const caller = { kind: 'session', sessionId: fixture.sessionId, starterDepth: 0, turnDepth: 1 } as const;
    const witness = { inputId: 'input-one', turnId: 'turn-one', userMessageSeq: 1, userMessageSeqs: [1],
      callerPermissionMode: 'default' as const, agentStartCaller: caller };
    const input = SessionNeedsYouRaiseInputV1Schema.parse({ mode: 'wait', type: 'decision', questions: [{ id: 'branch', type: 'text', prompt: 'Which branch?' }] });
    try {
      for (const mode of ['live', 'missing', 'expired', 'wrong_session'] as const) {
        let reads = 0;
        const service = createPluginInvocationActionsService({ actionExecutor: createActionExecutor(deps),
          invokeContributedAction: async () => { throw new Error('Not a contributed Action'); },
          seed: { plugin: { id: 'example.questions', version: '1.0.0' }, occurrenceId: 'question-plugin',
            sourceCustody: { kind: 'development', registeredRootId: 'question-plugin-root' },
            surface: 'agent', session: { id: fixture.sessionId }, correlationId: 'attached-question',
            initiatingActionCaller: caller, signal: new AbortController().signal, isOccurrenceCurrent: () => true,
            readActiveTurnAdmissionWitness: () => {
              reads += 1;
              return mode === 'missing' || mode === 'expired' && reads > 1 ? null
                : mode === 'wrong_session' ? { ...witness, agentStartCaller: { ...caller, sessionId: 'stranger' } } : witness;
            },
          } });
        if (mode === 'live') {
          await expect(service.execute('session.needs_you.raise', input)).resolves.toMatchObject({ requestId: 'question-one' });
          await expect(service.execute('session.user_action.answer', { sessionId: workerId, requestId: 'question-one', disposition: 'pass_up' }))
            .resolves.toMatchObject({ ok: true });
        } else {
          await expect(service.execute('session.needs_you.raise', input)).rejects.toMatchObject({ code: 'role_rpc_origin_unavailable' });
        }
      }
      expect(received).toEqual([
        expect.objectContaining({ method: 'session.needs_you.raise',
          origin: expect.objectContaining({ caller, sourceTurnId: 'turn-one', requestId: 'attached-question:session.needs_you.raise:1' }) }),
        expect.objectContaining({ method: 'session.user_action.answer', sessionId: workerId,
          input: { id: 'question-one', disposition: 'pass_up' },
          origin: expect.objectContaining({ caller, sourceTurnId: 'turn-one', requestId: 'attached-question:session.user_action.answer:2' }) }),
      ]);
    } finally { fixture.cleanup(); }
  });

  it('authors and withdraws questions through the current Session authenticated RPC', async () => {
    const fixture = callerSessionFixture();
    const received: unknown[] = [];
    const deps = createCliActionDeps({ ...fixture.params, sessionActionRpcTransport: async request => {
      const input = SessionNeedsYouRaiseInputV1Schema.parse(request.input);
      received.push(request);
      return 'withdraw' in input
        ? { ok: true, requestId: 'question-one', withdrawn: true }
        : { ok: true, requestId: 'question-one', mode: 'continue' };
    } });
    const context: ActionExecutorContext = { surface: 'agent', authority: 'account_automation',
      actionCaller: { kind: 'session', sessionId: fixture.sessionId, starterDepth: 0, turnDepth: 1 },
      defaultSessionId: fixture.sessionId, actionRequestId: 'raise-action',
      sessionInputSource: { sourceSessionId: fixture.sessionId, sourceTurnId: 'turn-one', via: 'action' } };
    const input = { mode: 'continue', type: 'decision', assumption: 'Use the current branch until answered',
      questions: [{ id: 'branch', type: 'text', prompt: 'Which branch?' }] };
    try {
      const executor = createActionExecutor(deps);
      expect(await executor.execute('session.needs_you.raise', input, context)).toMatchObject({
        ok: true, result: { ok: true, requestId: 'question-one', mode: 'continue' },
      });
      expect(await executor.execute('session.needs_you.raise', { requestId: 'question-one', withdraw: 'No longer needed' }, context))
        .toMatchObject({ ok: true, result: { ok: true, requestId: 'question-one', withdrawn: true } });
      expect(received).toEqual([
        expect.objectContaining({ method: 'session.needs_you.raise', input,
          origin: expect.objectContaining({ caller: context.actionCaller, sourceTurnId: 'turn-one', requestId: 'raise-action' }) }),
        expect.objectContaining({ method: 'session.needs_you.raise', input: { requestId: 'question-one', withdraw: 'No longer needed' } }),
      ]);
      // Initiating provenance describes an edge; it is not a Session witness.
      expect(await executor.execute('session.needs_you.raise', input, { ...context, surface: 'plugin',
        actionCaller: { kind: 'plugin', pluginId: 'example', initiatingCaller: context.actionCaller },
      })).toMatchObject({ ok: false, errorCode: 'role_rpc_origin_unavailable' });
      expect(received).toHaveLength(2);
    } finally { fixture.cleanup(); }
  });

  it.each(['foreground', 'execution_run'] as const)('publishes a %s Needs you question and returns the person’s answer to its asker', async scope => {
    const { createMutableApiSessionClientFixture } = await import('@/testkit/backends/sessionFixtures');
    const { BasePermissionHandler } = await import('@/agent/permissions/BasePermissionHandler');
    const { registerSessionQuestionAnswerDelivery } = await import('@/agent/permissions/sessionQuestionAnswerDelivery');
    const { readRunScopedExecutionPermissionRequestIdentity } = await import('@happier-dev/protocol/execution/runs/runPrimitives');
    const { FeaturesResponseSchema } = await import('@happier-dev/protocol/features/payload/featuresResponseSchema');
    const fixture = callerSessionFixture();
    const readHome = fixture.get.getMockImplementation()!;
    fixture.get.mockImplementation(async (url, options) => String(url).endsWith('/delivery-mutes')
      ? { status: 200, data: { scopes: [] } } : readHome(url, options));
    const runId = 'run_side_conversation';
    const occurrenceId = 'codex-side-occurrence';
    const sourceTurnId = 'side-turn';
    const recipient = scope === 'execution_run' ? { kind: 'execution_run' as const, runId } : undefined;
    const deliverySignal = new AbortController();
    const admitReturn = vi.fn<NonNullable<Parameters<typeof registerSessionQuestionAnswerDelivery>[0]['machineAdmissionTransport']>>(
      async request => ({ status: 'accepted', localId: request.localId }),
    );
    const session = createMutableApiSessionClientFixture({
      sessionId: fixture.sessionId, metadata: {}, agentState: { requests: {}, completedRequests: {} },
      overrides: {
        bindAgentStateRequestStore: store => {
          registerSessionQuestionAnswerDelivery({ store, sessionId: fixture.sessionId, serverUrl: 'https://parent-home.test',
            readCredentials: async () => fixture.params.credentials, readAdmittedCause: async () => undefined,
            machineAdmissionTransport: admitReturn, signal: deliverySignal.signal });
        },
        prepareQuestionTurnYield: () => async () => true,
        getServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({
          features: {}, capabilities: { accountStoredContentCompatibility: { v: 1, minimumProtocolVersion: 2,
            currentProtocolVersion: 4, declarationTransport: 'http-header-and-socket-auth-v1' } },
        }) }),
      },
    });
    class QuestionHandler extends BasePermissionHandler { protected getLogPrefix() { return '[Side Conversation]'; } }
    new QuestionHandler(session);
    const deps = createCliActionDeps({ ...fixture.params, sessionActionRpcTransport: request =>
      session.rpcHandlerManager.handleRequest({
        method: `${request.sessionId}:${request.method}`, requestId: 'raise-on-session', params: request.input,
        callerAuthority: 'account_automation', sessionActionOrigin: request.origin,
      }),
    });
    try {
      const result = await createActionExecutor(deps).execute('session.needs_you.raise', {
        mode: 'wait', type: 'decision',
        questions: [{ id: 'format', type: 'singleChoice', prompt: 'Which format?', choices: [{ id: 'text', label: 'Plain text' }] }],
      }, {
        surface: 'agent', authority: 'account_automation', defaultSessionId: fixture.sessionId, actionRequestId: 'ask-format',
        actionCaller: { kind: 'session', sessionId: fixture.sessionId, starterDepth: 0, turnDepth: 1 },
        sessionInputSource: { sourceSessionId: fixture.sessionId, sourceTurnId, via: 'action' },
        ...(recipient ? { runtimeRunId: runId, runtimeRunOccurrenceId: occurrenceId } : {}),
      });
      expect(result).toMatchObject({ ok: true, result: { ok: true, mode: 'wait' } });
      const [[requestId, pending]] = Object.entries(session.getAgentStateSnapshot()?.requests ?? {});
      expect.soft(readRunScopedExecutionPermissionRequestIdentity(requestId)).toEqual(recipient ? {
        runId, controllerOccurrenceId: occurrenceId, providerRequestId: 'ask-format',
      } : null);
      expect(result).toMatchObject({ result: { requestId } });
      expect(pending).toMatchObject({ turnId: sourceTurnId, kind: 'user_action', questionV1: { mode: 'wait' } });
      const answers = { format: ['text'] };
      await session.rpcHandlerManager.handleRequest({
        method: `${fixture.sessionId}:session.user_action.answer`, requestId: 'person-answers-question',
        params: { id: requestId, turnId: sourceTurnId, requestCreatedAt: pending.createdAt, approved: true, answers },
        callerAuthority: 'present_user',
        authorization: { kind: 'session.permission.respond', sessionId: fixture.sessionId,
          actor: { kind: 'accountUser', accountId: 'account-owner', relationship: 'owner' } },
      });
      expect(session.getAgentStateSnapshot()?.requests?.[requestId]).toBeUndefined();
      expect(session.getAgentStateSnapshot()?.completedRequests?.[requestId]).toMatchObject({ status: 'approved', structuredAnswersV1: answers });
      await vi.waitFor(() => expect(admitReturn).toHaveBeenCalled());
      const [[delivery]] = admitReturn.mock.calls;
      expect('recipient' in delivery ? delivery.recipient : undefined).toEqual(recipient);
      expect(delivery.sessionId).toBe(fixture.sessionId);
      if (delivery.content.t !== 'plain') throw new Error('Expected a plain answer');
      expect(delivery.content.v).toMatchObject({ meta: { displayText: 'Which format?\nPlain text', happierInputRequestV1: { returnedAnswer: {
        requestSessionId: fixture.sessionId, requestLocalId: requestId, outcome: 'answer',
      } } } });
    } finally {
      deliverySignal.abort();
      fixture.cleanup();
    }
  });

  it('carries question responses through authenticated Session transport and the strict receiver', async () => {
    const fixture = callerSessionFixture();
    const caller = { kind: 'session', sessionId: fixture.sessionId, starterDepth: 0, turnDepth: 1 } as const;
    const received: unknown[] = [];
    // The authenticated Machine RPC is the boundary. Decode its real producer
    // output with the canonical receiving schema, including the pass-up arm.
    const deps = createCliActionDeps({ ...fixture.params, sessionActionRpcTransport: async request => {
      received.push({ input: SessionUserActionAnswerRpcParamsV1Schema.parse(request.input), origin: request.origin });
      return { ok: true };
    } });
    const context: ActionExecutorContext = { surface: 'agent', authority: 'account_automation',
      actionCaller: caller, defaultSessionId: fixture.sessionId, actionRequestId: 'answer-action',
      sessionInputSource: { sourceSessionId: fixture.sessionId, sourceTurnId: 'turn-one', via: 'action' } };
    try {
      for (const response of [{ answers: [{ question: 'Branch?', values: ['dev'] }] }, { disposition: 'pass_up' as const }]) {
        expect(await deps.sessionUserActionAnswer?.({
          sessionId: fixture.sessionId, requestId: 'question-one', answers: [], ...response, context,
        })).toMatchObject({ ok: true });
      }
      expect(received).toEqual([
        // An account automation answer is attributed as automated even without workflow or trigger ids.
        expect.objectContaining({ input: { id: 'question-one', approved: true, decision: 'approved', answers: { 'Branch?': ['dev'] },
          automationAttribution: {} },
          origin: expect.objectContaining({ caller, sourceTurnId: 'turn-one', requestId: 'answer-action' }) }),
        expect.objectContaining({ input: { id: 'question-one', disposition: 'pass_up' } }),
      ]);
      expect(await createCliActionDeps(fixture.params).sessionUserActionAnswer?.({
        sessionId: fixture.sessionId, requestId: 'question-one', disposition: 'pass_up', answers: [], context,
      })).toMatchObject({ ok: false, errorCode: 'role_rpc_origin_unavailable' });
    } finally {
      fixture.cleanup();
    }
  });
  it.each(['bound', 'bound-external', 'global-source', 'live-birth'] as const)('queries active and archived reports concurrently before copying the complete ordered snapshot (%s)', async route => {
    const bound = route === 'bound' || route === 'bound-external';
    resetActiveAccountSettingsSnapshotForTests();
    const accountId = 'report-query-owner';
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`, encryption: null };
    const lead = 'c123456789012345678901230';
    const children = ['c123456789012345678901231', 'c123456789012345678901232',
      'c123456789012345678901233', 'c123456789012345678901234'];
    let backendTarget: PersistedBackendTargetRefV2 = { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' };
    if (route === 'bound-external') {
      const pluginFixtureRoot = new URL('../../../../../packages/tests/fixtures/plugin-platform/agent-runtime-conformance/', import.meta.url);
      const manifest = PluginManifestV2Schema.parse(JSON.parse(await readFile(new URL('.happier-plugin/plugin.json', pluginFixtureRoot), 'utf8')));
      const runtime = await createAuthoredAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
        plugins: [{ manifest: { ...manifest, activation: { events: [] } }, files: {
          'daemon.mjs': await readFile(new URL('daemon.mjs', pluginFixtureRoot), 'utf8'),
          'agent-runtime.mjs': await readFile(new URL('agent-runtime.mjs', pluginFixtureRoot), 'utf8'),
        } }],
        runtimeOptions: { pluginIds: ['happier.agent.codex', 'happier.agent.claude', manifest.id] },
      });
      onTestFinished(async () => {
        await runtime.dispose();
        await pluginReloadController.shutdown();
      });
      // The external Agent is physically admitted through the same runtime catalog as built-ins.
      backendTarget = { kind: 'agent', identity: { pluginId: manifest.id, localId: 'novel-native-agent' } };
    }
    const metadata = createTestMetadata({ machineId: 'report-machine',
      flavor: 'codex',
      modelSelectionIntentV1: { v: 1, selection: { agentTargetKey: buildBackendTargetKeyV2(backendTarget),
        providerConnectionId: null, modelId: 'lead-model' }, updatedAt: 1 },
      work: { sessionRolesV1: { roleId: 'builder', overrides: {}, sessionRoles: {}, notes: 'Release checklist' } } });
    const childMetadata = new Map(children.map(id => [id, createTestMetadata({ flavor: 'claude' })]));
    const rawSettings = { workDepthLimit: 7, actionsSettingsV1: { v: 1, actions: {},
      approvalWaivedSurfaces: { 'session.roles.apply_to_reports': ['agent'] } } };
    const settings = accountSettingsParse(rawSettings);
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings, rawSettings, settingsVersion: 1,
      settingsSecretsReadKeys: [], loadedAtMs: 1,
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    const sources = createRoleSourceReaderV1({});
    const agentStartContext = resolveCliAgentStartContextV1({ sessionId: lead, metadata,
      machineId: 'report-machine', directory: metadata.path, backendTarget,
      appliedChildSelection: { status: 'applied', backendTarget, modelId: 'lead-applied-model', connectedServices: null },
      starterDepth: 0, turnDepth: 0, callerPermissionMode: 'default', settings,
      roleSourceInventory: await sources(), accountRoleOverrides: { status: 'ready', overrides: {} } });
    if (!agentStartContext || 'ok' in agentStartContext) throw new Error('Missing canonical Session caller fixture');
    if (agentStartContext.caller.kind !== 'session') throw new Error('Expected Session caller fixture');
    const context: ActionExecutorContext = { surface: 'agent', authority: 'account_automation', defaultSessionId: lead,
      actionCaller: agentStartContext.caller, agentStartContext, callerPermissionMode: 'default',
      actionRequestId: 'copy-reports', sessionInputSource: { sourceSessionId: lead, sourceTurnId: 'lead-turn' } };
    const row = (id: string) => ({ ...createSessionNotificationContextFixture(id), encryptionMode: 'plain' as const,
      metadata: JSON.stringify(id === lead ? metadata : childMetadata.get(id) ?? createTestMetadata()),
      workDepth: 0, ...(children.includes(id) ? { manager: { sessionId: lead } } : {}) });
    const queries: string[] = [];
    const writes: string[] = [];
    const cursors = { active: encodeV2SessionListCursorV2({ sessionId: children[0]!, meaningfulActivityAt: 1 }),
      archived: encodeV2SessionListCursorV2({ sessionId: children[2]!, meaningfulActivityAt: 1 }) };
    let releaseActive!: () => void;
    let releaseArchived!: () => void;
    const activeGate = new Promise<void>(resolve => { releaseActive = resolve; });
    const archivedGate = new Promise<void>(resolve => { releaseArchived = resolve; });
    // Only HTTP and the authenticated RPC relay are replaced. Query parsing,
    // pagination, Role resolution, receiving admission and metadata application stay real.
    const get = vi.spyOn(axios, 'get').mockImplementation(async input => {
      const url = new URL(String(input));
      const path = url.pathname;
      if (path === '/v1/artifacts' && url.searchParams.get('approvalSessionIds') === JSON.stringify([lead])) {
        return { status: 200, data: artifactKindListResponse([]) };
      }
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: {
        mode: 'plain', version: 1, settingsVersion: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
      if (path === '/v1/account/profile') return { status: 200, data: { id: accountId } };
      if (path === ACCOUNT_SECURITY_PATH_V1) return { status: 404, data: {} };
      if (path === '/v2/account/settings') return { status: 200, data: { version: 1, content: { t: 'plain', v: rawSettings } } };
      if (path === PROMPT_LIBRARY_ROWS_ROUTE_V1) return { status: 200, data: { status: 'listed', rows:
        PromptLibraryCatalogKeyV1Schema.options.map(key => ({ key, revision: 1,
          content: { t: 'plain', v: emptyPromptLibraryRecordV1(key) } })) } };
      if (path === '/v1/account/entity-rows/profiles/transfer') return { status: 200, data: { status: 'absent' } };
      if (path === '/v2/account/settings/history') return { status: 200, data: { snapshots: [] } };
      if (path.startsWith('/v2/sessions/')) return { status: 200, data: { session: row(path.slice('/v2/sessions/'.length)) } };
      throw new Error(`Unexpected report copy HTTP read: ${path}`);
    });
    const request = vi.spyOn(axios, 'request').mockImplementation(async input => {
      const path = new URL(String(input.url)).pathname;
      if (path !== AUTOMATION_ACTION_INDEX_HTTP_PATH_V1) throw new Error(`Unexpected report copy HTTP request: ${path}`);
      expect(input.method).toBe('GET');
      return { status: 200, data: ActionAutomationIndexV1Schema.parse({ v: 1, rows: [] }) };
    });
    const post = vi.spyOn(axios, 'post').mockImplementation(async (input, body) => {
      const path = new URL(String(input)).pathname;
      if (path === '/v2/sessions/read-batch') return { status: 200,
        data: createSessionReadBatchResponseFixture({
          request: body, sessions: [lead, ...children, 'unrelated'].map(row),
        }) };
      if (path !== '/v2/sessions/query') throw new Error(`Unexpected report copy HTTP write: ${path}`);
      const query = SessionListQueryV1Schema.parse(body);
      if (query.underSessionId !== lead) throw new Error('Unexpected report query scope');
      queries.push(`${query.storage}:${query.cursor ? 'next' : 'first'}`);
      if (!query.cursor) await (query.storage === 'active' ? activeGate : archivedGate);
      else expect(query.cursor).toBe(cursors[query.storage]);
      const firstIndex = query.storage === 'active' ? 0 : 2;
      return { status: 200, data: createCompactSessionListQueryResponseFixture({
        sessions: query.cursor ? [row(children[firstIndex + 1]!)] : [row(children[firstIndex]!), row('unrelated')],
        nextCursor: query.cursor ? null : cursors[query.storage], hasNext: !query.cursor,
        attentionNextCursor: null, attentionHasNext: false }) };
    });
    const managers = new Map(children.map(id => [id, new RpcHandlerManager({ scopePrefix: id, encryptionMode: 'plain', logger: () => {} })]));
    let misbindRecipient = false;
    const liveRoles = createSessionRoleContext({ readMetadata: () => metadata, readOrganization: async () => ({}),
      readRoleSources: sources, readAccountRoleOverrides: () => ({ status: 'ready', overrides: {} }),
      readAppliedChildSelection: () => ({ status: 'applied', backendTarget, modelId: 'lead-applied-model', connectedServices: null }),
      readDefaultEngine: () => ({ agentTargetKey: buildBackendTargetKeyV2(backendTarget) }) });
    const baseDeps = createCliActionDeps({ token: credentials.token, credentials, sessionId: route === 'global-source' ? 'cli-global' : lead, mode: 'plain', ctx: null,
      getCurrentSessionMetadata: () => metadata, readRoleSources: sources,
      ...(route === 'live-birth' ? { getSessionRoleContext: () => liveRoles } : {}),
      getCurrentSessionBackendTarget: () => backendTarget,
      ...(bound ? { getCurrentAppliedChildSelection: () => ({ status: 'applied' as const, backendTarget, modelId: 'lead-applied-model', connectedServices: null }) } : {}),
      actionsSettingsProvider: createActionSettingsProvider({ scopeKey }),
      sessionActionRpcTransport: async request => {
        const manager = managers.get(request.sessionId);
        if (!manager) throw new Error('Unexpected report recipient');
        return await manager.handleRequest({ method: `${misbindRecipient ? 'wrong-session' : request.sessionId}:${request.method}`, params: request.input,
          callerAuthority: 'account_automation', sessionActionOrigin: request.origin });
      } });
    const deps = baseDeps;
    const unexpectedTranscriptWrite = async (): Promise<never> => { throw new Error('Unexpected transcript write'); };
    const registrations = [...managers].map(([id, manager]) => {
      const child = childMetadata.get(id)!;
      return registerSessionClientRuntimeHandlers({ rpcHandlerManager: manager, sessionId: id,
        token: credentials.token, serverId: configuration.activeServerId, serverUrl: resolveServerHttpBaseUrl(),
        readOwnerAccountCredentials: async () => credentials,
        actionsSettingsProvider: createActionSettingsProvider({ scopeKey }),
        metadataPath: child.path, metadata: child, getSessionMetadata: () => childMetadata.get(id)!, readRoleSources: sources,
        enqueueRegisteredSessionStateFieldMutation: async mutation => {
          childMetadata.set(id, applyRegisteredSessionStateFieldMutationToMetadata(childMetadata.get(id)!, mutation));
          writes.push(id);
        },
        enqueueSessionUserMessage: unexpectedTranscriptWrite, enqueueUserTextMessageCommitted: unexpectedTranscriptWrite,
        enqueueAgentMessageCommitted: unexpectedTranscriptWrite, enqueueVoiceAgentTranscriptTurnCommitted: unexpectedTranscriptWrite,
        sendAgentMessageEphemeral: () => { throw new Error('Unexpected ephemeral write'); },
        getTranscriptQueryContext: () => ({ encryptionMode: 'plain' }),
        persistVoiceAgentRunMetadataFromPublicRun: () => {}, socketEmitExecutionRunUpdated: () => {},
      });
    });
    const birth = route === 'live-birth' ? await deps.resolveAgentStartContext?.({ ...context, agentStartContext: undefined }) : agentStartContext;
    if (!birth || 'ok' in birth) throw new Error('Missing admitted birth context');
    const born = snapshotSessionRolesAtSpawnV1({ leadSessionId: lead, roles: birth.roles, notes: 'Release checklist' });
    const pending = createActionExecutor(deps).execute('session.roles.apply_to_reports', { sessionId: lead }, context);
    try {
      await expect.poll(() => queries).toEqual(['active:first', 'archived:first']);
      expect(writes).toEqual([]);
      releaseArchived();
      await expect.poll(() => queries).toEqual(['active:first', 'archived:first', 'archived:next']);
      expect(writes).toEqual([]);
      releaseActive();
      expect(await pending).toEqual({ ok: true, result: { updatedSessionIds: children } });
      // The reports are written side by side (5a5d3b69dfa); only the answer keeps their order.
      expect([...writes].sort()).toEqual(children);
      for (const child of childMetadata.values()) {
        expect(child.work?.sessionRolesV1, JSON.stringify(child.work?.sessionRolesV1)).toMatchObject({ inheritedFrom: lead, notes: 'Release checklist',
          sessionRoles: { builder: expect.objectContaining({ name: 'Builder', workspaceWrites: 'allow',
            engine: { agentTargetKey: buildBackendTargetKeyV2(backendTarget), modelId: 'lead-applied-model' } }) } });
        if (route === 'live-birth') expect(child.work?.sessionRolesV1?.sessionRoles).toEqual(born.sessionRoles);
      }
      if (route === 'live-birth') {
        expect(birth.roles.builder?.engine?.modelId).toBe('lead-applied-model');
        expect(birth.roles.second_opinion?.engine?.agentTargetKey).not.toBe(buildBackendTargetKeyV2(backendTarget));
        const inventory = await createActionExecutor(deps).execute('agents.backends.list', {},
          { surface: 'cli', authority: 'present_user' });
        if (!inventory.ok) throw new Error(JSON.stringify(inventory));
        expect(AgentsBackendsListOutputSchema.parse(inventory.result).items
          .filter(item => item.enabled).map(item => item.targetKey))
          .toContain(birth.roles.second_opinion?.engine?.agentTargetKey);
      }
      if (route === 'global-source') {
        const beforeRefusal = [...writes];
        expect(await createActionExecutor(deps).execute('session.roles.apply_to_reports', { sessionId: lead }, { ...context, agentStartContext: undefined }))
          .toMatchObject({ ok: false });
        expect(writes).toEqual(beforeRefusal);
        expect(await createActionExecutor(deps).execute('session.roles.apply_to_reports', { sessionId: lead }, {
          ...context, agentStartContext: { ...agentStartContext, caller: { ...agentStartContext.caller, sessionId: 'another-lead' } },
        })).toMatchObject({ ok: false });
        expect(writes).toEqual(beforeRefusal);
      }
      misbindRecipient = true;
      expect(await createActionExecutor(deps).execute('session.roles.apply_to_reports', { sessionId: lead }, context))
        .toMatchObject({ ok: false });
      // The reports are written side by side (5a5d3b69dfa); only the answer keeps their order.
      expect([...writes].sort()).toEqual(children);
    } finally {
      releaseActive(); releaseArchived();
      await pending;
      await Promise.all([...managers.values()].map(manager => manager.waitForIdle()));
      for (const registration of registrations) registration.dispose();
      post.mockRestore(); request.mockRestore(); get.mockRestore(); resetActiveAccountSettingsSnapshotForTests();
    }
  });
  it('resolves complete Role inventories from the retained Account without a second Settings capture', async () => {
    resetActiveAccountSettingsSnapshotForTests();
    const accountId = 'retained-role-account';
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`, encryption: null };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    const rawSettings = { executionRunsGuidanceEntries: [{ id: 'release-checks', title: 'Release checks', description: 'Retained release instructions.' }] };
    const retained = readLegacyRolesV1(rawSettings, accountId)[0];
    if (!retained) throw new Error('Missing canonical legacy Role fixture');
    setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings: accountSettingsParse(rawSettings), rawSettings,
      settingsVersion: 7, settingsSecretsReadKeys: [], loadedAtMs: 1,
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!snapshot) throw new Error('Missing retained Account');
    let current = true;
    const operation = createInvocationSavedSecretOperationContextV1({ credentials, snapshot, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      readSourceSnapshot: () => current ? getActiveAccountSettingsSnapshot() : null, isCurrent: async () => current });
    const artifactReads: string[] = [];
    const get = vi.spyOn(axios, 'get').mockImplementation(async input => {
      const path = new URL(String(input)).pathname;
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: {
        mode: 'plain', version: 1, settingsVersion: 7, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      if (path === '/v1/artifacts') { artifactReads.push(path); return { status: 200, data: artifactKindListResponse([]) }; }
      // A Settings recapture is a distinct external operation and may be slow or
      // unavailable while this invocation's admitted snapshot remains readable.
      throw new Error(`Unavailable unrelated Settings read: ${path}`);
    });
    try {
      const executor = createActionExecutor(createCliActionDeps({ token: credentials.token, credentials,
        sessionId: 'retained-role-session', mode: 'plain', ctx: null, savedSecretOperationContext: operation }));
      expect(await executor.execute('roles.list', {}, { surface: 'cli', authority: 'present_user' })).toMatchObject({
        ok: true, result: { diagnostics: [], items: expect.arrayContaining([expect.objectContaining({
          roleId: retained.artifactId, role: expect.objectContaining({ instructions: retained.role.instructions }),
        })]) },
      });
      artifactReads.length = 0;
      current = false;
      expect(await executor.execute('roles.list', {}, { surface: 'cli', authority: 'present_user' }))
        .toMatchObject({ ok: false });
      expect(artifactReads).toEqual([]);
    } finally { get.mockRestore(); resetActiveAccountSettingsSnapshotForTests(); }
  });
  it.each([
    ['artifact.delete', 'plain'], ['roles.delete', 'plain'], ['artifact.delete', 'e2ee'], ['roles.delete', 'e2ee'],
  ] as const)('%s deletes imported Roles in %s and matching guidance through the Account CAS while preserving revision refusal and neighbors', async (actionId, mode) => {
    resetActiveAccountSettingsSnapshotForTests();
    const accountId = `guidance-delete-account-${mode}-${actionId}`;
    const contentKey = new Uint8Array(32).fill(17);
    const encryption: Extract<StoredCredentials['encryption'], { type: 'dataKey' }> | null = mode === 'plain' ? null : {
      type: 'dataKey', machineKey: contentKey, publicKey: tweetnacl.box.keyPair.fromSecretKey(contentKey).publicKey,
    };
    const credentials: StoredCredentials = {
      token: `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`, encryption,
    };
    const resource = await createResourceDataKey({ suite: 'legacy', purpose: 'session', credentials, mode });
    const crypto = encryption ? createAccountScopedCryptoMaterialSnapshotV1({
      accountEncryptionMode: 'e2ee', material: encryption, dataKeyPublicKey: encryption.publicKey,
    }) : null;
    const encode = (value: unknown) => resource.mode === 'plain' ? encodePlainArtifactStoredContent(value)
      : encodeBase64(encryptWithDataKey(value, resource.dataKey), 'base64');
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    let rawSettings: Readonly<Record<string, unknown>> = { unrelatedPreference: 'preserved', executionRunsGuidanceEntries: [
      { id: 'current-guidance', title: 'Guidance Role', description: 'Preserve the current guidance Role.' },
      { id: 'malformed-unrelated-guidance', description: 17 },
    ] };
    const legacy = readLegacyRolesV1(rawSettings, accountId)[0];
    if (!legacy) throw new Error('invalid current guidance fixture');
    let settingsVersion = 7;
    const settingsContent = () => sealAccountSettingsV2RawContent({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), credentials, raw: rawSettings,
      envelopeKind: mode === 'plain' ? 'plain' : 'encrypted', randomBytes: n => new Uint8Array(n).fill(9) });
    const publish = () => setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings: accountSettingsParse(rawSettings),
      rawSettings, settingsVersion, settingsSecretsReadKeys: deriveSettingsSecretsReadKeysForCredentials(credentials), loadedAtMs: settingsVersion });
    publish();
    const stored = (id: string, header: Readonly<Record<string, unknown>>, body: string) => ({
      id, ownerAccountId: accountId, access: 'owner', encryptionMode: mode,
      header: encode(header), body: encode({ body }),
      dataEncryptionKey: resource.dataEncryptionKey ?? ARTIFACT_PLAIN_DATA_KEY_MARKER, headerVersion: 1, bodyVersion: 1,
      seq: 1, createdAt: 1, updatedAt: 1,
    });
    const artifacts = new Map([
      [legacy.artifactId, stored(legacy.artifactId, { kind: 'role.v1', name: legacy.role.name }, JSON.stringify(legacy.role))],
      ['ordinary-role', stored('ordinary-role', { kind: 'role.v1', name: 'Independent Role' }, JSON.stringify(legacy.role))],
      ['ordinary-document', stored('ordinary-document', { kind: 'prompt_doc.v1', title: 'Independent document' }, 'Keep ordinary deletion available.')],
    ]);
    // HTTP is the storage boundary; current guidance admission and native
    // revision deletion remain the real CLI/Protocol paths.
    const get = vi.spyOn(axios, 'get').mockImplementation(async input => {
      const path = new URL(String(input)).pathname;
      if (path === '/v1/account/encryption') return { status: 200, data: { mode, updatedAt: 1 } };
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: {
        mode, version: 1, settingsVersion, signingKeyFingerprint: null,
        contentKeyFingerprint: crypto ? convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(crypto.contentPublicKeyFingerprint) : null,
        updatedAt: 1 } };
      if (path === '/v2/account/settings') return { status: 200, data: { content: settingsContent(), version: settingsVersion } };
      if (path.startsWith(PROMPT_LIBRARY_ROWS_ROUTE_V1)) {
        return { status: 404, data: { error: 'not_found' } };
      }
      if (path.endsWith('/access/recipients')) {
        const artifactId = path.split('/')[3]!;
        return { status: 200, data: { artifactId, ownerAccountId: accountId, access: 'owner', encryptionMode: mode,
          dataEncryptionKey: resource.dataEncryptionKey, callerDataEncryptionKey: resource.dataEncryptionKey, recipients: [] } };
      }
      const artifact = artifacts.get(path.slice('/v1/artifacts/'.length));
      if (path.startsWith('/v1/artifacts/')) return { status: artifact ? 200 : 404, data: artifact ?? {} };
      throw new Error(`Unexpected guidance deletion HTTP boundary: ${path}`);
    });
    const remove = vi.spyOn(axios, 'delete').mockImplementation(async input => {
      const path = new URL(String(input)).pathname;
      const prefix = '/v1/artifacts/';
      const suffix = '/revision/1/1';
      if (!path.startsWith(prefix) || !path.endsWith(suffix)) throw new Error(`Unexpected Artifact deletion boundary: ${path}`);
      return { status: artifacts.delete(path.slice(prefix.length, -suffix.length)) ? 200 : 404, data: {} };
    });
    let refuseSettingsWrite = true;
    const update = vi.spyOn(axios, 'post').mockImplementation(async (input, body) => {
      expect(new URL(String(input)).pathname).toBe('/v2/account/settings');
      const request = body as { expectedVersion: number; content: AccountSettingsStoredContentEnvelope };
      expect(request.expectedVersion).toBe(settingsVersion);
      expect(request.content.t).toBe(mode === 'plain' ? 'plain' : 'encrypted');
      if (refuseSettingsWrite) return { status: 409, data: { success: false, error: 'version-mismatch', currentVersion: settingsVersion + 1,
        currentContent: settingsContent() } };
      if (request.content.t === 'plain') rawSettings = request.content.v;
      else {
        if (!credentials.encryption) throw new Error('Expected encrypted Account credentials');
        const opened = await decryptAccountSettingsCiphertext({ credentials: { ...credentials, encryption: credentials.encryption }, ciphertext: request.content.c });
        if (!opened) throw new Error('Expected readable encrypted Account Settings');
        rawSettings = opened;
      }
      settingsVersion += 1;
      return { status: 200, data: { success: true, version: settingsVersion } };
    });
    try {
      const deps = createCliActionDeps({ token: credentials.token, credentials, sessionId: 'guidance-session',
        ...(mode === 'plain' ? { mode: 'plain', ctx: null } : { mode: 'e2ee', ctx: { encryptionKey: contentKey, encryptionVariant: 'dataKey' } }) });
      const executor = createActionExecutor(deps);
      const executeDelete = async (artifactId: string, headerVersion = 1) => {
        if (actionId === 'artifact.delete') return await deps.artifactAction?.({ actionId,
          input: { artifactId, expectedRevision: { headerVersion, bodyVersion: 1 } },
          context: { surface: 'cli', authority: 'present_user' } });
        const result = await executor.execute(actionId, { roleId: artifactId, expectedRevision: { headerVersion, bodyVersion: 1 } },
          { surface: 'cli', authority: 'present_user', bypassApprovals: true, presentUserConfirmation: { actionId } });
        return result.ok ? result.result : result;
      };
      await expect(executeDelete(legacy.artifactId, 2)).resolves.toMatchObject({ ok: false, errorCode: 'currentness_conflict' });
      expect(update).not.toHaveBeenCalled();
      const conflicted = await executeDelete(legacy.artifactId);
      expect(conflicted, JSON.stringify(conflicted)).toMatchObject({ ok: false, errorCode: 'currentness_conflict' });
      expect(update).toHaveBeenCalledTimes(1);
      expect(artifacts.has(legacy.artifactId)).toBe(true);
      expect(rawSettings.executionRunsGuidanceEntries).toHaveLength(2);
      refuseSettingsWrite = false;
      await expect(executeDelete(legacy.artifactId)).resolves.toMatchObject({ deleted: true });
      expect(artifacts.has(legacy.artifactId)).toBe(false);
      expect(rawSettings).toEqual({ unrelatedPreference: 'preserved', executionRunsGuidanceEntries: [
        { id: 'malformed-unrelated-guidance', description: 17 },
      ] });
      for (const artifactId of actionId === 'artifact.delete' ? ['ordinary-document', 'ordinary-role'] : ['ordinary-role']) {
        await expect(executeDelete(artifactId)).resolves.toMatchObject({ deleted: true });
        expect(artifacts.has(artifactId)).toBe(false);
      }
    } finally { update.mockRestore(); remove.mockRestore(); get.mockRestore(); resetActiveAccountSettingsSnapshotForTests(); }
  });

  it.each(['roles.list', 'roles.get'] as const)('refuses retired %s before reading a private Role Artifact body', async actionId => {
    resetActiveAccountSettingsSnapshotForTests();
    const accountId = 'private-role-account';
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`, encryption: null };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    const settings = accountSettingsParse({});
    const publish = (loadedAtMs: number) => setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings,
      rawSettings: {}, settingsVersion: 7, settingsSecretsReadKeys: [], loadedAtMs,
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    publish(1);
    const roleId = 'private-role-artifact';
    const role = { name: 'Private instructions', instructions: 'Account-private Role document', runsAs: { kind: 'session' },
      workspaceWrites: 'deny', secondOpinion: 'off', enabled: true };
    const stored = { id: roleId, ownerAccountId: accountId, access: 'owner', encryptionMode: 'plain',
      publicAudience: 'none',
      header: encodePlainArtifactStoredContent({ kind: 'role.v1', name: role.name }),
      body: encodePlainArtifactStoredContent({ body: JSON.stringify(role) }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
      headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
    const privateReads: string[] = [];
    // HTTP is the only replaced boundary: the actual Account Artifact store
    // opens the private body and the canonical source reader classifies it.
    const get = vi.spyOn(axios, 'get').mockImplementation(async input => {
      const path = new URL(String(input)).pathname;
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: {
        mode: 'plain', version: 1, settingsVersion: 7,
        signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
      if (path === '/v1/artifacts') {
        privateReads.push(path);
        const { body: _body, ...header } = stored;
        return { status: 200, data: artifactKindListResponse([header]) };
      }
      if (path === `/v1/artifacts/${roleId}`) { privateReads.push(path); return { status: 200, data: stored }; }
      throw new Error(`Unexpected private Role HTTP boundary: ${path}`);
    });
    const post = vi.spyOn(axios, 'post').mockImplementation(async (input, body) => {
      const path = new URL(String(input)).pathname;
      if (path !== '/v1/artifacts/read') throw new Error(`Unexpected private Role HTTP boundary: ${path}`);
      expect(ArtifactReadBatchInputV1Schema.parse(body).artifactIds).toEqual([roleId]);
      privateReads.push(path);
      return { status: 200, data: ArtifactReadBatchResponseV1Schema.parse({ items: [
        { artifactId: roleId, ok: true, artifact: stored, recipientCensus: null },
      ] }) };
    });
    try {
      const deps = createCliActionDeps({ token: credentials.token, credentials, sessionId: 'private-role-session', mode: 'plain', ctx: null,
        readRoleSources: createRoleSourceReaderV1({ artifactStore: createCredentialedAccountArtifactStore(credentials) }) });
      const request = { actionId, input: actionId === 'roles.get' ? { roleId } : {},
        context: { surface: 'cli', authority: 'present_user' } as const };
      const current = await deps.roleActionExecute?.(request);
      // A Role saved with one text reads as its inline Session instruction.
      const read = { roleId, role: expect.objectContaining({ ...role,
        instructions: [{ kind: 'inline', id: 'inline', scope: 'session', text: role.instructions }] }) };
      if (actionId === 'roles.get') expect(current).toMatchObject(read);
      else expect(current).toMatchObject({ items: expect.arrayContaining([expect.objectContaining(read)]) });
      // Retirement below must prevent both discovery and the selected private-body read.
      expect(privateReads).toEqual(actionId === 'roles.get' ? [`/v1/artifacts/${roleId}`] : ['/v1/artifacts', '/v1/artifacts/read']);
      privateReads.length = 0;
      clearActiveAccountSettingsSnapshot();
      publish(2);
      await expect(deps.roleActionExecute?.(request)).rejects.toMatchObject({
        code: 'account_role_overrides_unavailable', reason: 'scope-retired',
      });
      expect(privateReads).toEqual([]);
    } finally { post.mockRestore(); get.mockRestore(); resetActiveAccountSettingsSnapshotForTests(); }
  });

  it.each([false, true])('demands the actual Account Role row only in the captured standalone Action lifetime (retired=%s)', async retired => {
    resetActiveAccountSettingsSnapshotForTests();
    const token = `header.${Buffer.from(JSON.stringify({ sub: 'role-first-demand-account' })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    const settings = accountSettingsParse({});
    setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings, rawSettings: {}, settingsVersion: 7,
      settingsSecretsReadKeys: [], loadedAtMs: 1 });
    const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
    const queued: RegisteredSessionStateFieldMutationV1[] = [];
    let nativePolicy: 'allow' | 'deny' = 'allow';
    // Home HTTP and the native/durable effects are the only replaced boundaries.
    // Row opening, demand, scoped publication, source and Role resolution remain real.
    const get = vi.spyOn(axios, 'get').mockImplementation(async input => {
      const path = new URL(String(input)).pathname;
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: {
        mode: 'plain', version: 1, settingsVersion: 7,
        signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
      if (path === PROMPT_LIBRARY_ROWS_ROUTE_V1) return { status: 200, data: { status: 'listed',
        rows: PromptLibraryCatalogKeyV1Schema.options.map(key => ({ key, revision: 1, content: { t: 'plain',
          v: key === 'role-overrides' ? { key, value: { v: 1, overrides: {
            builder: { roleId: 'builder', workspaceWrites: 'deny' },
          } } } : emptyPromptLibraryRecordV1(key) } })) } };
      if (path === '/v2/account/settings') return { status: 200, data: { content: { t: 'plain', v: {} }, version: 7 } };
      if (path === '/v1/account/entity-rows/profiles/transfer') return { status: 200, data: { status: 'absent' } };
      if (path === '/v2/account/settings/history') return { status: 200, data: { snapshots: [] } };
      throw new Error(`Unexpected Role first-demand HTTP boundary: ${path}`);
    });
    try {
      const deps = createCliActionDeps({ token, credentials, sessionId: 'bound-role-session', mode: 'plain', ctx: null,
        getCurrentSessionMetadata: () => ({ path: '/repo', machineId: 'machine' }),
        readRoleSources: createRoleSourceReaderV1({}),
        prepareWorkspaceWritesPolicy: async policy => { nativePolicy = policy; return { ok: true }; },
        stageSessionStateMutation: async mutation => { queued.push(mutation); },
      });
      expect(readActiveAccountRoleOverrides({ scopeKey, lifetimeToken }))
        .toEqual({ status: 'unavailable', reason: 'catalog-unobserved' });
      if (retired) {
        clearActiveAccountSettingsSnapshot();
        setActiveAccountSettingsSnapshot({ scopeKey, source: 'network', settings, rawSettings: {}, settingsVersion: 7,
          settingsSecretsReadKeys: [], loadedAtMs: 2 });
        await expect(deps.roleActionExecute?.({ actionId: 'session.role.set',
          input: { sessionId: 'bound-role-session', roleId: 'builder' },
          context: { surface: 'cli', authority: 'present_user' } })).rejects.toMatchObject({ code: 'account_role_overrides_unavailable' });
        expect(nativePolicy).toBe('allow');
        expect(queued).toEqual([]);
        expect(readActiveAccountRoleOverrides({ scopeKey, lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken() }))
          .toEqual({ status: 'unavailable', reason: 'catalog-unobserved' });
        return;
      }
      await expect(deps.roleActionExecute?.({ actionId: 'session.role.set',
        input: { sessionId: 'bound-role-session', roleId: 'builder' },
        context: { surface: 'cli', authority: 'present_user' } })).resolves.toEqual({ updated: true });
      expect(nativePolicy).toBe('deny');
      expect(queued).toMatchObject([{ fieldId: 'intent.role', op: { kind: 'set', value: 'builder' } }]);
      expect(readActiveAccountRoleOverrides({ scopeKey, lifetimeToken })).toMatchObject({ status: 'ready',
        overrides: { builder: { workspaceWrites: 'deny' } } });
    } finally { get.mockRestore(); resetActiveAccountSettingsSnapshotForTests(); }
  });

  const failedParentModelProof = {
    phase: 'session.model.readback', errorClass: 'Error', errorCode: 'provider_model_not_found', httpStatus: null,
  } as const;
  const unavailableParentProof = { status: 'unavailable', failureCause: failedParentModelProof } as const;
  it.each([
    { name: 'an explicit provider-bound reviewer Role over a different outer Role', connection: 'role-connection', parent: unavailableParentProof, outerRoleId: 'foreign-reviewer', inventoryRefusal: true },
    { name: 'an outer provider-bound Role and no reviewer Role', connection: 'role-connection', parent: unavailableParentProof, outerRoleOnly: true, inventoryRefusal: true },
    { name: 'a Role that inherits provider custody', parent: unavailableParentProof, inventoryRefusal: false },
    { name: 'a Role that inherits its engine', inheritEngine: true, parent: unavailableParentProof, inventoryRefusal: false },
    { name: 'a parent with direct custody', connection: 'role-connection', parent: { status: 'unavailable', reason: 'direct_custody' } as const, inventoryRefusal: false },
    { name: 'a foreign Role available only to the installed Account', connection: 'role-connection', parent: unavailableParentProof, unavailableRoleId: 'foreign-reviewer', inventoryRefusal: false },
    { name: 'a Role foreign to the installed Account without a Session Role context', connection: 'role-connection', parent: unavailableParentProof, unavailableRoleId: 'requester-only-reviewer', noSessionRoleContext: true, inventoryRefusal: false },
    { name: 'an incomplete Role source', connection: 'role-connection', parent: unavailableParentProof, unavailableRoleId: 'missing-reviewer', incompleteRoleSource: true, inventoryRefusal: false },
    { name: 'a missing Role', connection: 'role-connection', parent: unavailableParentProof, unavailableRoleId: 'missing-reviewer', inventoryRefusal: false },
    { name: 'a disabled Role', connection: 'role-connection', parent: unavailableParentProof, unavailableRoleId: 'disabled-reviewer', inventoryRefusal: false },
  ])('adopts the saved reviewer selection only for an independent launch with $name', async ({
    connection, inheritEngine, parent, inventoryRefusal, outerRoleId, outerRoleOnly, unavailableRoleId, noSessionRoleContext, incompleteRoleSource,
  }) => {
    const { params, sessionId, metadata, cleanup } = callerSessionFixture();
    const roleId = 'saved-reviewer';
    const requestedRoleId = unavailableRoleId ?? roleId;
    const targetKey = 'agent:happier.agent.opencode/opencode';
    const role = { name: 'Reviewer', instructions: 'Check the changes.', enabled: true,
      runsAs: { kind: 'background_run', intent: 'review' }, workspaceWrites: 'deny', secondOpinion: 'off',
      ...(inheritEngine ? {} : { engine: { agentTargetKey: targetKey, modelId: 'role-model', ...(connection ? { providerConnectionId: connection } : {}) } }),
    };
    const requesterAccountId = 'requester-account';
    const installedAccountId = 'installed-account';
    const roleArtifact = (artifactId: string, ownerAccountId: string, enabled = true) => ({
      artifactId, ownerAccountId, access: 'owner' as const,
      header: { kind: 'role.v1' }, body: JSON.stringify({ ...role, enabled }), revision: { headerVersion: 1, bodyVersion: 1 },
      headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
    });
    const artifacts = [roleArtifact(roleId, requesterAccountId), roleArtifact('disabled-reviewer', requesterAccountId, false),
      roleArtifact('foreign-reviewer', installedAccountId), roleArtifact('requester-only-reviewer', requesterAccountId)];
    const rolesFor = (accountId: string) => createRoleSourceReaderV1({ accountId,
      ...(incompleteRoleSource && accountId === requesterAccountId ? {
        readRawAccountSettings: async () => { throw new Error('Role settings storage unavailable'); },
      } : {}),
      artifactStore: {
      read: async id => artifacts.find(artifact => artifact.artifactId === id && artifact.ownerAccountId === accountId) ?? null,
      list: async () => { throw new Error('Review should read only its selected Role'); },
    } });
    const roleContext = createSessionRoleContext({
      readMetadata: () => metadata, readOrganization: async () => ({}), readRoleSources: rolesFor(requesterAccountId),
      readAccountRoleOverrides: () => ({ status: 'ready', overrides: {} }), readAppliedChildSelection: () => parent,
    });
    try {
      const inventory = AgentsBackendsListOutputSchema.parse({ items: [{
        targetKey, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' } },
        agentId: 'opencode', label: 'OpenCode', enabled: true,
      }] });
      const deps = createCliActionDeps({ ...params, sessionId, getCurrentSessionMetadata: () => metadata,
        getCurrentSessionBackendTarget: () => metadata.backendTarget,
        ...(noSessionRoleContext ? { getCurrentAppliedChildSelection: () => parent }
          : { getSessionRoleContext: () => roleContext }),
        readRoleSources: rolesFor(installedAccountId),
        rawSession: { path: metadata.path, machineId: metadata.machineId, workDepth: 2 },
      }, () => ({ agentsBackendsList: async () => inventory }));
      const executor = createActionExecutor({
        ...deps,
        agentsBackendsList: async () => inventory,
        // The native Machine probe refuses. Requester, Role and selection admission stay real.
        reviewEnginesList: async ({ engineIds }, context) => {
          expect(engineIds).toEqual([targetKey]);
          expect(context?.reviewReviewerLaunchInputs?.[0]).toMatchObject({
            roleId, modelSelection: { agentTargetKey: targetKey, providerConnectionId: connection, modelId: 'role-model' },
          });
          throw createActionExecuteFailureError({ ok: false, errorCode: 'provider_auth_required', error: 'provider_auth_required' });
        },
      });
      const start = executor.execute(REVIEW_START_ACTION_ID_V1, {
        scope: 'repository', instructions: 'Review.', roleId: outerRoleId ?? roleId,
        reviewers: [{ kind: 'engine', engineId: targetKey, ...(outerRoleOnly ? {} : { roleId: requestedRoleId }) }],
      }, { surface: 'agent', authority: 'account_automation', defaultSessionId: sessionId,
        callerPermissionMode: 'default', workspaceWrites: 'allow',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 0 },
        sessionInputSource: { sourceSessionId: sessionId, sourceTurnId: 'review-turn' },
      });
      if (inventoryRefusal) {
        await expect(start).rejects.toMatchObject({ ok: false, errorCode: 'provider_auth_required' });
      } else if (incompleteRoleSource) {
        await expect(start).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable',
          details: { reason: 'role_source_incomplete' } });
      } else if (unavailableRoleId) {
        await expect(start).resolves.toMatchObject({ ok: false, errorCode: 'role_target_unavailable',
          details: { code: 'role_target_unavailable', roleId: unavailableRoleId } });
      } else {
        const refusal = await start;
        expect(refusal).toMatchObject('failureCause' in parent
          ? { ok: false, errorCode: 'target_unavailable', details: { reason: 'engine_unavailable' } }
          : { ok: false, errorCode: 'execution_run_child_choice_required' });
        expect(refusal && typeof refusal === 'object' && 'failureCause' in refusal ? refusal.failureCause : undefined)
          .toEqual('failureCause' in parent ? parent.failureCause : undefined);
      }
    } finally { cleanup(); }
  });

  it('refuses a fresh child snapshot when the effective host has no Agent inventory', async () => {
    const { params, sessionId, metadata, cleanup } = callerSessionFixture();
    try {
      const deps = createCliActionDeps({ ...params, sessionId, getCurrentSessionMetadata: () => metadata,
        rawSession: { path: metadata.path, machineId: metadata.machineId, workDepth: 2 },
        getCurrentSessionBackendTarget: () => metadata.backendTarget,
        getCurrentAppliedChildSelection: () => ({ status: 'applied', backendTarget: metadata.backendTarget,
          modelId: 'applied-model', connectedServices: null }),
      }, () => ({}));
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' })).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable',
          details: { reason: 'agent_probe_failed' } });
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' }, { purpose: 'session_scope' })).resolves.toMatchObject({
          caller: { kind: 'session', sessionId }, baseline: { machineId: metadata.machineId, directory: metadata.path },
        });
    } finally { cleanup(); }
  });

  it('waits for a reopened Session to confirm its model before it admits a start', async () => {
    const { params, sessionId, metadata, cleanup } = callerSessionFixture();
    const caller = new AbortController();
    const waits: unknown[] = [];
    try {
      const deps = createCliActionDeps({ ...params, sessionId, getCurrentSessionMetadata: () => metadata,
        rawSession: { path: metadata.path, machineId: metadata.machineId, workDepth: 2 },
        getCurrentSessionBackendTarget: () => metadata.backendTarget,
        getCurrentAppliedChildSelection: async (options?: Readonly<{ signal?: AbortSignal; waitForReady?: boolean }>) => {
          waits.push(options?.signal);
          return options?.waitForReady ? { status: 'applied', backendTarget: metadata.backendTarget,
            modelId: 'applied-model', connectedServices: null } : { status: 'unavailable' };
        },
      }, () => ({ agentsBackendsList: async () => ({ items: [] }) }));
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent', signal: caller.signal,
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' })).resolves.toMatchObject({
          baseline: { configuration: { modelSelection: { modelId: 'applied-model' } } } });
      expect(waits).toEqual([caller.signal]);
    } finally { cleanup(); }
  });

  it('carries the parent model refusal unchanged on the delegate-start refusal', async () => {
    const { params, sessionId, metadata, cleanup } = callerSessionFixture();
    const failureCause = { phase: 'session.model.readback', errorClass: 'Error', errorCode: 'provider_model_not_found', httpStatus: null } as const;
    try {
      const deps = createCliActionDeps({ ...params, sessionId, getCurrentSessionMetadata: () => metadata,
        rawSession: { path: metadata.path, machineId: metadata.machineId, workDepth: 2 },
        getCurrentSessionBackendTarget: () => metadata.backendTarget,
        getCurrentAppliedChildSelection: () => ({ status: 'unavailable', failureCause }),
      }, () => ({}));
      const refusal = await deps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' });
      expect(refusal).toMatchObject({ ok: false, errorCode: 'target_unavailable',
        details: { code: 'target_unavailable', reason: 'engine_unavailable' } });
      expect(refusal && 'failureCause' in refusal ? refusal.failureCause : undefined).toEqual(failureCause);
    } finally { cleanup(); }
  });

  it('reads the requester policy while the Agent child Role inventory is still loading', async () => {
    const { params, sessionId, metadata, settings, cleanup } = callerSessionFixture();
    const roleReadStarted = Promise.withResolvers<void>();
    const releaseRoleRead = Promise.withResolvers<void>();
    let policyReads = 0;
    let roleReads = 0;
    const deps = createCliActionDeps({
      ...params, sessionId,
      getCurrentSessionMetadata: () => metadata,
      rawSession: { path: metadata.path, machineId: metadata.machineId, workDepth: 2 },
      getCurrentSessionBackendTarget: () => metadata.backendTarget,
      getCurrentAppliedChildSelection: () => ({
        status: 'applied', backendTarget: metadata.backendTarget,
        modelId: 'applied-model', connectedServices: null,
      }),
      readRoleSources: createRoleSourceReaderV1({
        async readPluginRoles() {
          roleReads++;
          roleReadStarted.resolve();
          await releaseRoleRead.promise;
          return [];
        },
      }),
      async readAgentStartPolicy() {
        policyReads++;
        return settings;
      },
    });
    const snapshot = deps.resolveAgentStartContext!({
      surface: 'agent', defaultSessionId: sessionId, callerPermissionMode: 'default',
      actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 },
    });
    try {
      await roleReadStarted.promise;
      await expect.poll(() => policyReads).toBe(1);
    } finally {
      releaseRoleRead.resolve();
      await snapshot.finally(cleanup);
    }
    expect(await snapshot).toMatchObject({
      caller: { kind: 'session', sessionId },
      baseline: { machineId: metadata.machineId, directory: metadata.path },
      workDepthLimit: settings.workDepthLimit,
    });
    expect(roleReads).toBe(1);
    expect(policyReads).toBe(1);
  });

  it('refuses a fresh child snapshot when the real Role source inventory is partial', async () => {
    const { params, sessionId, metadata, cleanup } = callerSessionFixture();
    try {
      const deps = createCliActionDeps({ ...params, sessionId, getCurrentSessionMetadata: () => metadata,
        getCurrentSessionBackendTarget: () => metadata.backendTarget,
        getCurrentAppliedChildSelection: () => ({ status: 'applied', backendTarget: metadata.backendTarget,
          modelId: 'applied-model', connectedServices: null }),
        readRoleSources: createRoleSourceReaderV1({ accountId: 'account-1',
          readRawAccountSettings: async () => { throw new Error('Settings storage unavailable'); } }),
      });
      const reasons: unknown[] = [];
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent', recordActionStartDiagnostic: diagnostic => reasons.push(diagnostic),
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' })).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable',
          details: { reason: 'role_source_incomplete' } });
      expect(reasons).toContainEqual({ phase: 'agent_start_context', refusalReason: 'role_source_incomplete' });
    } finally { cleanup(); }
  });

  it('preserves the real Role source refusal at the public start sink without retrying or launching', async () => {
    const { params, sessionId, metadata, cleanup } = callerSessionFixture();
    let launches = 0;
    let sourceReads = 0;
    try {
      const deps = createCliActionDeps({ ...params, sessionId, getCurrentSessionMetadata: () => metadata,
        getCurrentSessionBackendTarget: () => metadata.backendTarget,
        getCurrentAppliedChildSelection: () => ({ status: 'applied', backendTarget: metadata.backendTarget,
          modelId: 'applied-model', connectedServices: null }),
        readRoleSources: createRoleSourceReaderV1({ accountId: 'account-1',
          readRawAccountSettings: async () => { sourceReads += 1; throw new Error('Settings storage unavailable'); } }),
      });
      // Native creation is the system boundary; the requester context, Role
      // inventory and public Action admission are the production owners.
      const executor = createActionExecutor({ ...deps, sessionSpawnNew: async () => {
        launches += 1;
        return { type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' };
      } });
      const result = await executor.execute('session.spawn_new', {
        creationKey: 'role-source-refused-start',
        executionTarget: { serverId: 'home', machineId: metadata.machineId },
        directory: { kind: 'path', path: metadata.path },
        organizationPlacement: { sectionId: null, tagIds: [] },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
      }, { surface: 'agent', authority: 'account_automation', defaultSessionId: sessionId,
        callerPermissionMode: 'default', workspaceWrites: 'allow',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 } });
      expect(result).toMatchObject({ ok: false, errorCode: 'target_unavailable',
        details: { code: 'target_unavailable', reason: 'role_source_incomplete' } });
      expect(launches).toBe(0);
      expect(sourceReads).toBe(1);
    } finally { cleanup(); }
  });

  // One saved Role can't be opened any more. Its Home still lists it, and one row that nobody can name.
  it.each([
    { from: 'the background program', live: false },
    { from: 'the Session itself', live: true },
  ])('starts Agents beside a Role that can\u2019t be read, and says which one it is: $from', async ({ live }) => {
    const { params, sessionId, metadata, cleanup } = callerSessionFixture();
    const launches: unknown[] = [];
    const row = (artifactId: string, body: string | null) => ({ artifactId, access: 'owner' as const, ownerAccountId: 'account-1',
      header: { kind: 'role.v1' }, body, revision: { headerVersion: 1, bodyVersion: 1 }, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 });
    const readable = JSON.stringify({ name: 'Own Builder', instructions: 'Build it.', enabled: true, workspaceWrites: 'allow', secondOpinion: 'off',
      runsAs: { kind: 'session' }, engine: { agentTargetKey: buildBackendTargetKeyV2(metadata.backendTarget) } });
    const readRoleSources = createRoleSourceReaderV1({ accountId: 'account-1', readRawAccountSettings: async () => ({}), artifactStore: {
      read: async () => null, list: async () => ({ items: [row('own-builder', readable), row('own-broken', null)], coverage: 'partial' as const }) } });
    const parent = { status: 'applied', backendTarget: metadata.backendTarget, modelId: 'applied-model', connectedServices: null } as const;
    const roleContext = createSessionRoleContext({ readMetadata: () => metadata, readOrganization: async () => ({}), readRoleSources,
      readAccountRoleOverrides: () => ({ status: 'ready', overrides: {} }), readAppliedChildSelection: () => parent });
    try {
      const inventory = AgentsBackendsListOutputSchema.parse({ items: [{ targetKey: buildBackendTargetKeyV2(metadata.backendTarget),
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } }, agentId: 'codex', label: 'Codex', enabled: true }] });
      const deps = createCliActionDeps({ ...params, sessionId, getCurrentSessionMetadata: () => metadata,
        getCurrentSessionBackendTarget: () => metadata.backendTarget, getCurrentAppliedChildSelection: () => parent, readRoleSources,
        ...(live ? { getSessionRoleContext: () => roleContext } : {}),
      }, () => ({ agentsBackendsList: async () => inventory }));
      const executor = createActionExecutor({ ...deps, agentsBackendsList: async () => inventory,
        // The receiving computer: it has the folder and nothing to set up first.
        prepareHostReviewedChildren: undefined, sessionSpawnNewDirectoryApprovalPreflight: async () => ({ type: 'not_required' as const }),
        sessionSpawnNew: async input => {
        launches.push(input);
        return { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted' };
      } });
      const start = (roleId?: string) => executor.execute('session.spawn_new', {
        creationKey: `beside-unreadable-${roleId}`, executionTarget: { serverId: 'home', machineId: metadata.machineId },
        directory: { kind: 'path', path: metadata.path }, organizationPlacement: { sectionId: null, tagIds: [] },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } }, ...(roleId ? { roleId } : {}),
      }, { surface: 'agent', authority: 'account_automation', serverId: 'home', runtimeAccountId: 'account-1', defaultSessionId: sessionId, callerPermissionMode: 'default', workspaceWrites: 'allow',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 } });
      for (const roleId of [undefined, 'own-builder']) {
        const started = await start(roleId);
        expect(started, JSON.stringify(started)).toMatchObject({ ok: true, result: { outcome: 'accepted' } });
      }
      expect(launches).toHaveLength(2);
      expect(await start('own-broken')).toMatchObject({ ok: false, errorCode: 'role_target_unavailable',
        details: { roleLeftOut: { roleId: 'own-broken', reason: 'unreadable' } } });
      expect(launches).toHaveLength(2);
    } finally { cleanup(); }
  });

  it('fails closed for malformed Session origins before forwarding an admitted own-Session role edit', async () => {
    const { params, sessionId, metadata, settings, cleanup } = callerSessionFixture();
    const forwarded: Parameters<SessionActionRpcTransport>[0][] = [];
    try {
      const deps = createCliActionDeps({ ...params,
        readRoleSources: createRoleSourceReaderV1({}),
        // The network port is the only effect boundary; role resolution,
        // caller opening, Action admission and origin validation remain real.
        sessionActionRpcTransport: async (request) => { forwarded.push(request); return { updated: true }; },
      });
      const agentStartContext = resolveCliAgentStartContextV1({ sessionId, metadata,
        machineId: metadata.machineId, directory: metadata.path, backendTarget: metadata.backendTarget,
        starterDepth: 2, turnDepth: 3, callerPermissionMode: 'default', settings,
        // This origin-only witness supplies no native launch configuration.
        roles: {},
        roleSourceInventory: await createRoleSourceReaderV1({})(),
        accountRoleOverrides: { status: 'ready', overrides: {} } });
      if (!agentStartContext || 'ok' in agentStartContext || agentStartContext.caller.kind !== 'session') throw new Error('invalid host caller fixture');
      const context: ActionExecutorContext = {
        surface: 'agent', authority: 'account_automation', defaultSessionId: sessionId,
        actionCaller: agentStartContext.caller, agentStartContext,
        callerPermissionMode: 'default', actionRequestId: 'original-request',
      };
      const executor = createActionExecutor(deps);
      const input = { sessionId, notes: 'Coordinate' };
      for (const source of [undefined, null, 'untrusted-origin', 1, true,
        { sourceSessionId: 'foreign-session', sourceTurnId: 'original-turn' }]) {
        expect(await executor.execute('session.notes.set', input, { ...context, sessionInputSource: source }))
          .toMatchObject({ ok: false, errorCode: 'role_rpc_origin_unavailable', error: 'role_rpc_origin_unavailable' });
        expect(forwarded).toEqual([]);
      }
      expect(await executor.execute('session.notes.set', input, { ...context,
        sessionInputSource: { sourceSessionId: sessionId, sourceTurnId: 'original-turn' } }))
        .toEqual({ ok: true, result: { updated: true },
          automationNotices: [{ code: 'action_automations_not_checked', reason: 'matching_unavailable' }] });
      expect(forwarded).toMatchObject([{ sessionId, method: 'session.notes.set', input,
        origin: { v: 1, caller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 },
          sourceTurnId: 'original-turn', requestId: 'original-request', callerPermissionMode: 'default' } }]);
    } finally { cleanup(); }
  });

  it('uses the exact caller Session instead of the global executor host snapshot', async () => {
    // The authenticated runner owner proves liveness; Home's heartbeat
    // projection can lag and must not become a second admission decision.
    const { params, sessionId, cleanup } = callerSessionFixture('/caller/repo', 2, false);
    try {
      const deps = createCliActionDeps({ ...params, getCurrentTurnWorkDepth: () => 3 });
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' }, { purpose: 'session_scope' })).resolves.toMatchObject({
        caller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 },
        baseline: { machineId: 'caller-machine', directory: '/caller/repo' },
      });
      // The global host can prove identity and scope, but metadata cannot prove
      // a native model was applied. Complete inheritance must refuse instead.
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' })).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable',
          details: { reason: 'engine_unavailable' } });
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: 'foreign-session',
        callerPermissionMode: 'default' })).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable' });
      await expect(deps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'host' }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' })).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    } finally { cleanup(); }
  });

  it.each([
    { workDepthLimit: 1, callerDepth: 1, allowed: false },
    { workDepthLimit: 8, callerDepth: 4, allowed: true },
  ])('keeps Account depth policy for software-only Runs without an applied Agent baseline ($workDepthLimit)', async ({ workDepthLimit, callerDepth, allowed }) => {
    const { params, sessionId, cleanup } = callerSessionFixture('/caller/repo', callerDepth);
    try {
      const rawSettings = { workDepthLimit };
      setActiveAccountSettingsSnapshot({ scopeKey: resolveAccountSettingsScopeKey(params.credentials), source: 'network',
        settings: accountSettingsParse(rawSettings), rawSettings, settingsVersion: 2, settingsSecretsReadKeys: [], loadedAtMs: 2,
        promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
      const context: ActionExecutorContext = { surface: 'agent', authority: 'account_automation',
        actionCaller: { kind: 'session', sessionId, starterDepth: callerDepth, turnDepth: callerDepth },
        defaultSessionId: sessionId, callerPermissionMode: 'default' };
      const resolved = await createCliActionDeps(params).resolveAgentStartContext!(context, { purpose: 'workflow_scope' });
      expect(resolved).toMatchObject({ workDepthLimit, roles: {},
        baseline: { machineId: 'caller-machine', directory: '/caller/repo' } });
      if (!resolved || 'ok' in resolved) throw new Error('Expected scoped Run admission without an Agent baseline');
      expect(resolved.baseline.configuration).toBeUndefined();
      const admitted = admitActionAgentStartV1(context, { kind: 'workflow_run',
        facts: { machineId: 'caller-machine', directory: '/caller/repo', permissionMode: 'default' } }, resolved);
      expect(admitted).toMatchObject(allowed
        ? { ok: true, stamped: { workDepth: callerDepth + 1 } }
        : { ok: false, refusal: { code: 'work_depth_exceeded' } });
    } finally { cleanup(); }
  });

  it('retains original admitted depths for replay while rebuilding the current baseline', async () => {
    const { params, sessionId, cleanup } = callerSessionFixture('/current/repo', 4);
    try {
      const replayDeps = createCliActionDeps(params);
      await expect(replayDeps.resolveAgentStartContext?.({ surface: 'agent',
        actionCaller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 }, defaultSessionId: sessionId,
        callerPermissionMode: 'default' }, { purpose: 'session_scope' })).resolves.toMatchObject({
        caller: { kind: 'session', sessionId, starterDepth: 2, turnDepth: 3 },
        baseline: { directory: '/current/repo', machineId: 'caller-machine' },
      });
    } finally { cleanup(); }
  });
});
