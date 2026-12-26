import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { applySessionProviderBindingMetadataV1, SessionProviderBindingMetadataV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { mkdtemp, rm, watch } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPlainSessionOwnerMetadataEnvelopeV1,
  sealSessionOwnerMetadataEnvelopeV1,
  SessionOwnerMetadataV1Schema,
} from '@happier-dev/protocol';

import {
  readPendingQueueV2ActivationCandidateFromServer, readPendingQueueV2ActivationEligibilityFromServer,
  readPendingQueueV2MessageContentByLocalIdFromServer, updatePendingQueueV2RequestedAction,
} from '@/api/session/pendingQueueV2Transport';
import { reportPendingSessionActivationFailure } from '@/api/session/pendingActivationTransport';
import { fetchSessionByIdCompat } from '@/session/transport/http/sessionsHttp';
import { encodeBase64, encrypt, libsodiumPublicKeyFromSecretKey } from '@/api/encryption';
import { createResourceDataKey } from '@/api/encryption/resourceDataKey';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { commitMachineContentRootToCredentials, readStoredCredentialsForServerId, removeStoredCredentialsForServerId,
  writeStoredCredentialsForServerId, type StoredCredentials } from '@/persistence';
import { resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import { fetchAccountEncryptionCurrentness } from '@/api/client/connectedServiceCredentialApi';
import { createCredentialAccountEncryptionCurrentness, registerConnectedAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createAccountEncryptionCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { projectSessionRunnerLaunchAdmissionFailure, projectSpawnValidationFailure, SPAWN_SESSION_ERROR_CODES, type SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import { captureSessionLaunchControlMetadata, createSessionMetadata } from '@/agent/runtime/createSessionMetadata';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';

import { ConnectedServiceSpawnResumeUnreachableError } from '@/daemon/connectedServices/resolveConnectedServiceAuthForSpawn';
import { buildSpawnResumeUnreachableErrorResult } from '@/daemon/connectedServices/buildSpawnResumeUnreachableErrorResult';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { activatePendingInactiveSession, classifyPendingActivationSpawnResult, assertPendingActivationReceiptApplied, type PendingInactiveSessionActivationRejected } from './activatePendingInactiveSession';
import { computeDaemonSpawnRequestKey, createSpawnRequestCoalescer } from '../spawn/spawnRequestCoalescer';
import { createActivityLog } from '../guard/activityLog';
import { createMachineVitalsSampler } from '../vitals/createMachineVitalsSampler';
import { createMinuteHistoryStore } from '../vitals/history/minuteHistoryStore';
import { createMachineResourceSummary } from '../resources/machineResourceSummary';
import type { SpawnFailureV1 } from '@happier-dev/protocol/machines/processes/spawnFailureV1';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { createExternalSessionOperationExclusion } from '@/session/external/operationExclusion';
type ResumeOptions = Parameters<Parameters<typeof activatePendingInactiveSession>[0]['spawnSessionForInternalResume']>[0];

vi.mock('@/session/transport/http/sessionsHttp', () => ({
  fetchSessionByIdCompat: vi.fn(),
}));
vi.mock('@/api/session/pendingQueueV2Transport', () => ({
  readPendingQueueV2ActivationCandidateFromServer: vi.fn(),
  readPendingQueueV2ActivationEligibilityFromServer: vi.fn(),
  readPendingQueueV2MessageContentByLocalIdFromServer: vi.fn(),
  updatePendingQueueV2RequestedAction: vi.fn(async () => ({ didUpdate: true })),
}));
vi.mock('@/api/session/pendingActivationTransport', () => ({
  reportPendingSessionActivationFailure: vi.fn(async () => ({ didFail: true })),
}));
vi.mock('@/daemon/identity/store', async importOriginal => ({
  ...await importOriginal<typeof import('@/daemon/identity/store')>(),
  readInstallationIdentityIfExistsSync: vi.fn(),
}));
vi.mock('@/api/client/connectedServiceCredentialApi', () => ({
  fetchAccountEncryptionCurrentness: vi.fn(async () => ({ mode: 'plain' })),
}));

const credentials = {
  token: 'token',
  encryption: {
    type: 'legacy' as const,
    secret: new Uint8Array(32).fill(7),
  },
};
const tokenOnlyCredentials = {
  token: 'token-only',
  encryption: null,
};

function createSession(active: boolean) {
  return {
    id: 'session-1',
    seq: 12,
    createdAt: 1,
    updatedAt: 1,
    active,
    activeAt: 1,
    encryptionMode: 'plain' as const,
    metadata: JSON.stringify({
      machineId: 'machine-1',
      path: '/repo',
      flavor: 'codex',
      codexSessionId: 'vendor-1',
      backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
    }),
    metadataVersion: 1,
    agentState: null,
    agentStateVersion: 0,
    pendingCount: 1,
    pendingVersion: 9,
    pendingActivationAuthorization: {
      requestId: 'pending-after-ui-death',
      requestedAt: 10,
      status: 'waiting' as const,
    },
    dataEncryptionKey: null,
    machineId: 'machine-1',
    path: '/repo',
  };
}

describe('activatePendingInactiveSession', () => {
  it('joins overlapping Pending wakes for the same input after the runner publishes newer Session state', async () => {
    const session = createSession(false);
    const coalescer = createSpawnRequestCoalescer();
    const started = Promise.withResolvers<void>();
    const secondWake = Promise.withResolvers<ResumeOptions>();
    const runner = Promise.withResolvers<SpawnSessionResult>();
    const adoptRunner = vi.fn(() => {
      started.resolve();
      return runner.promise;
    });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(session);
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume: Parameters<typeof activatePendingInactiveSession>[0]['spawnSessionForInternalResume'] =
      (options, pendingActivation) => {
        const joined = coalescer.run(computeDaemonSpawnRequestKey(options, { pendingActivation: Boolean(pendingActivation) }), adoptRunner);
        if (options.initialTranscriptAfterSeq !== session.seq) secondWake.resolve(options);
        return joined;
      };
    const input = { credentials: tokenOnlyCredentials, machineId: session.machineId, sessionId: session.id,
      requestId: session.pendingActivationAuthorization.requestId, pendingVersion: session.pendingVersion,
      spawnSessionForInternalResume };
    const first = activatePendingInactiveSession(input);
    await started.promise;
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({ ...session, active: true, seq: session.seq + 1 });
    const second = activatePendingInactiveSession(input);
    const ordinaryOptions = await secondWake.promise;
    const ordinarySpawn = coalescer.run(computeDaemonSpawnRequestKey(ordinaryOptions), adoptRunner);
    runner.resolve({ type: 'success', sessionId: session.id });
    await expect(Promise.all([first, second])).resolves.toEqual([{ status: 'activated' }, { status: 'activated' }]);
    await expect(ordinarySpawn).resolves.toMatchObject({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST });
    expect(adoptRunner).toHaveBeenCalledOnce();
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it.each(['recovery', 'paired'] as const)('uses the current installed native %s credential only for the admitted own Session SELF target', async (kind) => {
    const accountId = 'owner';
    const token = `test.${Buffer.from(JSON.stringify({ sub: accountId,
      provenance: { v: 1, kind: 'terminal', authority: 'account_automation' },
    })).toString('base64url')}.signature`;
    const ownServerId = `q19-native-${randomUUID()}`;
    let startupCredentials: StoredCredentials = { ...credentials, token };
    let nativeCredentials: StoredCredentials = startupCredentials;
    try {
      if (kind === 'paired') {
        const machineKey = new Uint8Array(32).fill(17);
        await writeStoredCredentialsForServerId(ownServerId, { token, encryption: { type: 'dataKey',
          machineKey, publicKey: libsodiumPublicKeyFromSecretKey(machineKey) } });
        const predecessor = await readStoredCredentialsForServerId(ownServerId);
        if (!predecessor) throw new Error('Expected installed predecessor credentials');
        startupCredentials = predecessor;
        expect(await commitMachineContentRootToCredentials(ownServerId, predecessor, new Uint8Array(32).fill(13))).toBe(true);
        const upgraded = await readStoredCredentialsForServerId(ownServerId);
        if (!upgraded) throw new Error('Expected durable Q10 credentials');
        nativeCredentials = upgraded;
      }
      const material = resolveCliAccountScopedCryptoMaterial(nativeCredentials);
      if (!material) throw new Error('Expected installed encryption material');
      const key = await createResourceDataKey({ suite: 'self', purpose: 'session', credentials: nativeCredentials, mode: 'e2ee' });
      if (key.mode !== 'e2ee') throw new Error('Expected encrypted Session');
      const session = createSession(false);
      const target = { homeId: 'home', accountId, sessionId: session.id, machineId: session.machineId, installationId: 'original' };
      const installation = { version: 1 as const, installationId: 'replacement', createdAt: 1, publicKey: 'fixture', privateKey: 'fixture' };
      vi.mocked(readInstallationIdentityIfExistsSync).mockReturnValue(installation);
      vi.mocked(fetchAccountEncryptionCurrentness).mockResolvedValue(createAccountEncryptionCurrentnessFixture({ mode: 'e2ee' }));
      vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
      vi.mocked(readPendingQueueV2MessageContentByLocalIdFromServer).mockResolvedValue({
        t: 'encrypted', c: encodeBase64(encrypt(key.dataKey, 'dataKey', { role: 'user', content: { type: 'text', text: 'Continue.' } })),
      });
      vi.mocked(fetchSessionByIdCompat).mockResolvedValue({
        ...session,
        encryptionMode: 'e2ee',
        metadataLayoutVersion: 1,
        metadata: encodeBase64(encrypt(key.dataKey, 'dataKey', { v: 1, agentPresentation: { agentId: 'codex' } })),
        ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
          material,
          ownerMetadata: SessionOwnerMetadataV1Schema.parse({ v: 1, sessionId: session.id,
            workspace: { machineId: session.machineId, path: '/repo', flavor: 'codex' },
            nativeSession: { codexSessionId: 'vendor-1', runtimeDescriptorV1: { v: 1, agentId: 'codex',
              agent: { backendMode: 'appServer', providerSessionId: 'vendor-1' } } },
          }),
          randomBytes: length => new Uint8Array(length).fill(9),
        }),
        dataEncryptionKey: key.dataEncryptionKey,
        pendingActivationAuthorization: { ...session.pendingActivationAuthorization, admittedTarget: target },
      });
      const spawnSessionForInternalResume = vi.fn(async () => ({ type: 'success' as const, sessionId: session.id }));
      const input = {
        credentials: startupCredentials,
        machineId: session.machineId,
        sessionId: session.id,
        requestId: session.pendingActivationAuthorization.requestId,
        pendingVersion: session.pendingVersion,
        resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: target.homeId, machineId: target.machineId }),
        spawnSessionForInternalResume,
      };
      // Account reconnect discovers the Session without trusting a target on the hint.
      await expect(activatePendingInactiveSession(input)).resolves.toEqual({ status: 'not-needed', reason: 'authorization-stale' });
      expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
      expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
      vi.mocked(readInstallationIdentityIfExistsSync).mockReturnValue({ ...installation, installationId: target.installationId });
      if (kind === 'paired') {
        // A written profile alone cannot open a SELF Session in the outgoing daemon.
        await expect(activatePendingInactiveSession({ ...input, expectedTarget: target }))
          .resolves.toEqual({ status: 'not-needed', reason: 'account-key-pending' });
        expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
      }
      // The fresh daemon with the delivered credential processes the same waiting message.
      await expect(activatePendingInactiveSession({ ...input, credentials: nativeCredentials, expectedTarget: target }))
        .resolves.toEqual({ status: 'activated' });
      expect(spawnSessionForInternalResume).toHaveBeenCalledOnce();
      expect(spawnSessionForInternalResume).toHaveBeenCalledWith(expect.objectContaining({ existingSessionId: session.id }),
        { requestId: input.requestId, requestedAt: session.pendingActivationAuthorization.requestedAt });
    } finally {
      vi.mocked(fetchAccountEncryptionCurrentness).mockResolvedValue(createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
      vi.mocked(readInstallationIdentityIfExistsSync).mockReset();
      if (kind === 'paired') await removeStoredCredentialsForServerId(ownServerId);
    }
  });

  it('keeps admitted managed wake input pending until the guest settles startup isolation', async () => {
    const session = createSession(false);
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({ ...session, pendingActivationAuthorization: {
      ...session.pendingActivationAuthorization, managedWakeTargetV1: {
        homeId: 'home', managedId: 'guest', enrolledMachineId: 'machine-1', expectedIntentRevision: 1,
        origin: { kind: 'session-input', session: { homeId: 'home', sessionId: session.id },
          pendingRequestId: session.pendingActivationAuthorization.requestId, requestedAt: 10 },
        reason: 'admitted-work',
      },
    } });
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const startup = Promise.withResolvers<boolean>();
    let ready = false;
    const spawnSessionForInternalResume = vi.fn(async (): Promise<SpawnSessionResult> => ready
      ? { type: 'success', sessionId: session.id }
      : { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorMessage: 'Isolation startup has yet to settle' });
    const input = { credentials: tokenOnlyCredentials, machineId: 'machine-1', sessionId: session.id,
      requestId: session.pendingActivationAuthorization.requestId, pendingVersion: 9,
      waitForStartupAgentIsolation: () => startup.promise, spawnSessionForInternalResume };
    const activation = activatePendingInactiveSession(input);
    // The next turn gives the Home round trips and a premature spawn time to finish.
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
    ready = true;
    startup.resolve(true);
    await expect(activation).resolves.toEqual({ status: 'activated' });
    expect(spawnSessionForInternalResume).toHaveBeenCalledTimes(1);
  });

  it('publishes the same closed requester refusal to pending settlement and activation attention', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const rejected = vi.fn(async (_event: PendingInactiveSessionActivationRejected) => {});
    const failureDetails = { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED',
      runtimeReason: 'runner_authority_unavailable' };
    const result = await activatePendingInactiveSession({ credentials: tokenOnlyCredentials, machineId: 'machine-1',
      sessionId: 'session-1', requestId: 'pending-after-ui-death', pendingVersion: 9, onActivationRejected: rejected,
      spawnSessionForInternalResume: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorMessage: 'Requester Session custody is unavailable', runtimeFailureReason: 'runner_authority_unavailable',
        errorDetail: { kind: 'launch_error', code: 'requester_session_custody_unavailable', message: 'Requester Session custody is unavailable' } }) });
    expect(result).toEqual({ status: 'rejected', reason: 'spawn-rejected', failureDetails });
    expect(reportPendingSessionActivationFailure).toHaveBeenCalledWith(expect.objectContaining({ failureDetails }));
    expect(rejected).toHaveBeenCalledWith({ sessionId: 'session-1', reason: 'spawn-rejected', failureDetails });
  });

  it('publishes the retained Provider refusal without spawning a Pending Session on a different model', async () => {
    const row = createSession(false);
    const binding = SessionProviderBindingMetadataV1Schema.parse({
      v: 1, connectionId: 'pc_work', contributionKey: 'plugin.gateway/gateway',
      connectionRevision: 2, protocol: 'openai-responses', materialization: 'engineConfig',
      adapterBindingKey: 'gateway', compatibilityFingerprint: 'compatibility', bindingSecurityFingerprint: 'security',
      displaySnapshot: { providerName: 'Gateway', connectionName: 'Work', connectionRole: 'named',
        connectionDisplayNameMode: 'custom' },
    });
    const created = createSessionMetadata({
      flavor: 'codex', machineId: row.machineId, directory: row.path, startedBy: 'daemon',
      launchControlMetadata: captureSessionLaunchControlMetadata({ processEnvironment: {} }),
      augmentMetadata: current => ({ ...current, codexSessionId: 'vendor-1' }),
    });
    const metadata = applySessionProviderBindingMetadataV1(created.metadata, binding);
    const stored = buildSessionMetadataEnvelopeFields({
      credentials: tokenOnlyCredentials,
      writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }),
      accountEncryptionMode: 'plain', storedContentMode: 'plain', metadata, agentState: null,
    });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({
      ...row, metadataLayoutVersion: stored.metadataLayoutVersion, metadata: stored.sharedMetadata.ciphertext,
      ownerMetadata: stored.ownerMetadata,
    });
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn<Parameters<typeof activatePendingInactiveSession>[0]['spawnSessionForInternalResume']>();
    const onActivationRejected = vi.fn<NonNullable<Parameters<typeof activatePendingInactiveSession>[0]['onActivationRejected']>>();
    const failureDetails = { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED',
      runtimeReason: 'provider_binding_changed' };

    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials, machineId: row.machineId, sessionId: row.id,
      requestId: row.pendingActivationAuthorization.requestId, pendingVersion: row.pendingVersion,
      spawnSessionForInternalResume, onActivationRejected,
    })).resolves.toEqual({ status: 'rejected', reason: 'spawn-rejected', failureDetails });
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    expect(reportPendingSessionActivationFailure).toHaveBeenCalledWith(expect.objectContaining({ failureDetails }));
    expect(onActivationRejected).toHaveBeenCalledWith({ sessionId: row.id, reason: 'spawn-rejected', failureDetails });
  });

  it.each(['provider_machine_grant_stale', 'provider_account_grant_stale', 'provider_model_not_found', 'provider_connection_not_found'] as const)(
    'tells the person whose message waits that the start was refused with %s', code => {
      expect(classifyPendingActivationSpawnResult({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED, errorMessage: 'private',
        errorDetail: { kind: 'provider_error', providerError: createProviderErrorV1(code, { connectionId: 'pc_local' }) } }, 'session-1'))
        .toMatchObject({ status: 'rejected', failureDetails: { runtimeReason: code } });
    });

  it('tells the person whose message waits that a saved secret is gone, without its name', () => {
    expect(classifyPendingActivationSpawnResult(projectSpawnValidationFailure('saved_secret_unavailable', 'private'), 'session-1'))
      .toEqual({ status: 'rejected', failureDetails: { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED',
        runtimeReason: 'saved_secret_unavailable' } });
  });

  it('settles an unavailable connected account pool with a closed cause and no private profile data', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const result = await activatePendingInactiveSession({ credentials: tokenOnlyCredentials, machineId: 'machine-1',
      sessionId: 'session-1', requestId: 'pending-after-ui-death', pendingVersion: 9,
      spawnSessionForInternalResume: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorMessage: 'private provider message', errorDetail: { kind: 'launch_error', code: 'no_eligible_member',
          message: 'private provider message', connectedAccountPool: { serviceId: 'happier.agent.codex/openai-codex',
            excluded: [{ profileId: 'private-profile', reason: 'auth_invalid' }] } } }) });
    const failureDetails = { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED', runtimeReason: 'no_eligible_member' };
    expect(result).toEqual({ status: 'rejected', reason: 'spawn-rejected', failureDetails });
    expect(reportPendingSessionActivationFailure).toHaveBeenCalledWith({ token: 'token-only', sessionId: 'session-1',
      requestId: 'pending-after-ui-death', requestedAt: 10, failureCode: 'runtime_start_failed', failureDetails });
  });
  it('settles a refused connected account with its closed cause so the Session can lead to signing in again', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const result = await activatePendingInactiveSession({ credentials: tokenOnlyCredentials, machineId: 'machine-1',
      sessionId: 'session-1', requestId: 'pending-after-ui-death', pendingVersion: 9,
      spawnSessionForInternalResume: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorMessage: 'private provider message', errorDetail: { kind: 'connected_service_ux_diagnostic', uxDiagnostic: {
          code: 'connected_service_credential_reconnect_required', failurePhase: 'materialization', source: 'spawn_resume',
          serviceId: 'happier.agent.claude/claude-subscription', agentId: 'claude', profileId: 'private-profile', retryable: false,
          suggestedActions: ['reconnect_profile', 'open_connected_accounts'] } } }) });
    const failureDetails = { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED',
      runtimeReason: 'connected_service_credential_reconnect_required' };
    expect(result).toEqual({ status: 'rejected', reason: 'spawn-rejected', failureDetails });
    expect(JSON.stringify(result)).not.toContain('private');
  });
  it.each([
    { reason: 'codex_continuation_unreachable', runtimeReason: 'codex_continuation_unreachable' },
    // A failed look or an unproven file is not a lost conversation.
    { reason: 'resume_reachability_check_failed', runtimeReason: undefined },
    { reason: 'claude_session_file_not_found', runtimeReason: undefined },
  ])('settles a Session whose Agent conversation cannot be reopened with that cause ($reason)', async ({ reason, runtimeReason }) => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const result = await activatePendingInactiveSession({ credentials: tokenOnlyCredentials, machineId: 'machine-1',
      sessionId: 'session-1', requestId: 'pending-after-ui-death', pendingVersion: 9,
      spawnSessionForInternalResume: async () => buildSpawnResumeUnreachableErrorResult(new ConnectedServiceSpawnResumeUnreachableError({
        agentId: 'claude', vendorResumeId: 'private-conversation', cwd: '/private/folder', targetMaterializedRoot: '/private/root', reason })) });
    const failureDetails = { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED', ...(runtimeReason ? { runtimeReason } : {}) };
    expect(result).toEqual({ status: 'rejected', reason: 'spawn-rejected', failureDetails });
    expect(JSON.stringify(result)).not.toContain('private');
  });
  it.each(['agent_isolation_unavailable', 'plugin_disabled', 'AGENT_RESUME_PROVIDER_STATE_MISSING'])('passes on a launch refusal a person can resolve, without its private message (%s)', async (code) => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const result = await activatePendingInactiveSession({ credentials: tokenOnlyCredentials, machineId: 'machine-1',
      sessionId: 'session-1', requestId: 'pending-after-ui-death', pendingVersion: 9,
      spawnSessionForInternalResume: async () => projectSessionRunnerLaunchAdmissionFailure({ kind: 'launch_error',
        code, message: 'private path /home/person' })! });
    expect(result).toEqual({ status: 'rejected', reason: 'spawn-rejected', failureDetails: { reason: 'spawn-rejected',
      spawnErrorCode: 'SPAWN_VALIDATION_FAILED', runtimeReason: code } });
  });
  it.each(['held_by_person', 'archived'] as const)('lets the change feed go on while a message waits for a person (%s)', async (code) => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const result = await activatePendingInactiveSession({ credentials: tokenOnlyCredentials, machineId: 'machine-1',
      sessionId: 'session-1', requestId: 'pending-after-ui-death', pendingVersion: 9,
      spawnSessionForInternalResume: async () => projectSessionRunnerLaunchAdmissionFailure({ kind: 'launch_error', code, message: 'Held' })! });
    expect(() => assertPendingActivationReceiptApplied(result)).not.toThrow();
    expect(result).toEqual({ status: 'not-needed', reason: 'held' });
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });
  it('retains a retryable transport spawn refusal as waiting without copying its private message', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    let spawnAttempts = 0;
    const result = await activatePendingInactiveSession({ credentials: tokenOnlyCredentials, machineId: 'machine-1',
      sessionId: 'session-1', requestId: 'pending-after-ui-death', pendingVersion: 9,
      retryAfterEndpointPublication: Promise.resolve(true),
      spawnSessionForInternalResume: async () => { spawnAttempts++; return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        runtimeFailureReason: 'transport_unavailable',
        errorMessage: 'secret credential and transcript' }; } });
    expect(result).toEqual({ status: 'not-needed', reason: 'spawn-retryable' });
    expect(spawnAttempts).toBe(1);
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('secret');
  });
  it('records a rejected Guard-stopped wake with its native cause, then folds actual runner restoration without changing resume options', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'happier-guard-wake-'));
    let now = Date.now();
    const attribution = { serverId: 'home', accountId: 'owner', machineId: 'machine-1', installationId: 'installation' };
    const sampler = createMachineVitalsSampler({ historyStore: await createMinuteHistoryStore({ directory: join(directory, 'minutes') }),
      readers: { read: async () => ({ state: 'unavailable', reason: 'helper_missing' }) } });
    const summary = createMachineResourceSummary({ sampler, nowMs: () => now, readNearlyFull: () => null, onError: error => { throw error; } });
    const activity = await createActivityLog({ activeServerDir: directory, nowMs: () => now, resourceSummary: summary });
    try {
      await activity.append({ v: 1, id: 'guard-stop', at: now, kind: 'stopped_session', rule: 'idle_sessions', outcome: 'done', attribution,
        subject: { kind: 'session', sessionId: 'session-1', title: 'Session' },
        wayBack: [{ label: 'resume', actionId: 'session.open', input: { sessionId: 'session-1', intent: 'resume' } }] });
      const session = createSession(false);
      session.metadata = JSON.stringify({ ...JSON.parse(session.metadata), permissionMode: 'read-only', permissionModeUpdatedAt: 5 });
      vi.mocked(fetchSessionByIdCompat).mockResolvedValue(session);
      vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
      const spawnSessionForInternalResume = vi.fn(async (_options: ResumeOptions): Promise<SpawnSessionResult> => ({ type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED, errorMessage: 'native launch failed',
        errorDetail: { kind: 'spawn_failure', reason: 'too_many_open_files', errno: 'EMFILE' } }));
      const params = { credentials: tokenOnlyCredentials, machineId: 'machine-1', sessionId: 'session-1', requestId: 'pending-after-ui-death',
        pendingVersion: 9, spawnSessionForInternalResume,
        onActivationRejected: async (event: PendingInactiveSessionActivationRejected) => {
          const { createGuardSessionRestoration } = await import('../guard/sessionRestoration');
          await createGuardSessionRestoration({ activity, nowMs: () => now,
            readCustodianTarget: () => ({ serverId: attribution.serverId, machineId: attribution.machineId,
              installationId: attribution.installationId, custodianAccountId: attribution.accountId }),
          }).onActivationRejected(event);
        } };
      expect(await activatePendingInactiveSession(params)).toMatchObject({ status: 'rejected', reason: 'spawn-rejected' });
      expect((await activity.list({ range: 'today' })).entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'start_failed', rule: 'idle_sessions', ref: 'guard-stop',
          failure: { reason: 'too_many_open_files', errno: 'EMFILE' }, nextStep: 'review_processes', attribution })]));
      expect(spawnSessionForInternalResume.mock.calls[0]?.[0]).toMatchObject({ existingSessionId: 'session-1', directory: '/repo',
        permissionMode: 'read-only', permissionModeUpdatedAt: 5, initialTranscriptAfterSeq: 12,
        executionAuthorization: { provenance: 'user_request', requestId: 'pending-after-ui-death', requestedAt: 10 } });
      const { createGuardSessionRestoration } = await import('../guard/sessionRestoration');
      const restoration = createGuardSessionRestoration({ activity, nowMs: () => now });
      // The restarted runner still carries the notice of the stop it recovers from.
      const happySessionMetadataFromLocalWebhook = { path: '/repo', host: 'host', homeDir: '/home/test', happyHomeDir: '/home/test/.happier',
        happyLibDir: '/opt/happier', happyToolsDir: '/home/test/.happier/tools',
        sessionGuardStateV1: { v: 1, kind: 'stopped', at: now, rule: 'idle_sessions' } as const };
      await restoration.onSessionRunnerStarted({ trackingKey: legacyPidSessionTrackingKey(42), pid: 42, happySessionId: 'session-1', startedBy: 'daemon',
        requesterWorkAttributionV1: { ...attribution, accountId: 'other' } });
      expect((await activity.read('guard-stop'))?.undoneAt).toBeUndefined();
      now++;
      await restoration.onSessionRunnerStarted({ trackingKey: legacyPidSessionTrackingKey(42), pid: 42, happySessionId: 'session-1', startedBy: 'daemon', requesterWorkAttributionV1: attribution, happySessionMetadataFromLocalWebhook });
      expect((await activity.read('guard-stop'))?.undoneAt).toBe(now);
      await restoration.onSessionRunnerStarted({ trackingKey: legacyPidSessionTrackingKey(42), pid: 42, happySessionId: 'session-1', startedBy: 'daemon', requesterWorkAttributionV1: attribution, happySessionMetadataFromLocalWebhook });
      expect((await activity.list({ range: 'today' })).entries.filter(row => row.kind === 'start_failed')).toHaveLength(1);
    } finally { summary.stop(); await sampler.stop(); await rm(directory, { recursive: true, force: true }); }
  });
  it('retains requester pending custody without reporting failure or spawning after Machine admission is lost', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn(async (_options: ResumeOptions) => ({ type: 'success' as const, sessionId: 'session-1' }));
    const params = {
      credentials: tokenOnlyCredentials, machineId: 'machine-1', sessionId: 'session-1',
      requestId: 'pending-after-ui-death', pendingVersion: 9, spawnSessionForInternalResume,
      requester: { serverHttpBaseUrl: 'https://bob-home.test',
        attribution: { serverId: 'bob-home', accountId: 'bob', machineId: 'machine-1', installationId: 'installation' },
        isCurrent: async () => false },
    };
    expect(await activatePendingInactiveSession(params)).toEqual({ status: 'not-needed', reason: 'authorization-stale' });
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it('does not publish a Guard wake failure to a requester whose admission changed while the failure CAS was in flight', async () => {
    let current = true;
    const events: unknown[] = [];
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('ineligible');
    vi.mocked(reportPendingSessionActivationFailure).mockImplementationOnce(async () => { current = false; return { didFail: true }; });
    const params = { credentials: tokenOnlyCredentials, machineId: 'machine-1', sessionId: 'session-1',
      requestId: 'pending-after-ui-death', pendingVersion: 9,
      spawnSessionForInternalResume: async (): Promise<SpawnSessionResult> => ({ type: 'success', sessionId: 'session-1' }),
      requester: { serverHttpBaseUrl: 'https://owner-home.test',
        attribution: { serverId: 'home', accountId: 'owner', machineId: 'machine-1', installationId: 'installation' },
        isCurrent: async () => current },
      onActivationRejected: async (event: unknown) => { events.push(event); } };
    expect(await activatePendingInactiveSession(params)).toMatchObject({ status: 'rejected', reason: 'ineligible' });
    expect(events).toEqual([]);
  });

  it('preserves exact requester/Home custody on inactive resume and rechecks admission before spawn', async () => {
    let current = true;
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn(async (_options: ResumeOptions) => ({ type: 'success' as const, sessionId: 'session-1' }));
    const requester = { serverHttpBaseUrl: 'https://bob-home.test',
      attribution: { serverId: 'bob-home', accountId: 'bob', machineId: 'machine-1', installationId: 'installation' },
      isCurrent: async () => current };
    const params = { credentials: tokenOnlyCredentials, machineId: 'machine-1', sessionId: 'session-1',
      requestId: 'pending-after-ui-death', pendingVersion: 9, spawnSessionForInternalResume, requester };
    expect(await activatePendingInactiveSession(params)).toEqual({ status: 'activated' });
    expect(spawnSessionForInternalResume).toHaveBeenCalledWith(expect.objectContaining({ existingSessionId: 'session-1',
      requesterWorkAttributionV1: requester.attribution,
      verifyRequesterMachineAdmissionCurrent: expect.any(Function) }),
      { requestId: 'pending-after-ui-death', requestedAt: 10 });
    const options = spawnSessionForInternalResume.mock.calls[0]?.[0];
    current = false;
    const verifyAdmission = options?.verifyRequesterMachineAdmissionCurrent;
    if (!verifyAdmission) throw new Error('Expected the resume launch to retain its requester admission verifier');
    expect(await verifyAdmission()).toBe(false);
  });

  it('leaves the queued prompt in custody when the managed session directory is missing', async () => {
    const session = createSession(false);
    session.metadata = JSON.stringify({
      machineId: 'machine-1', path: '/repo',
      acpConfiguredBackendV1: { v: 1, updatedAt: 1, backendId: 'my-acp', title: 'My ACP' },
      sessionDirectoryV1: { v: 1, kind: 'managed' },
    });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(session);
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn(async () => ({
      type: 'error' as const,
      errorCode: 'SESSION_DIRECTORY_MISSING' as const,
      errorMessage: 'Session folder is missing',
    }));
    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials, machineId: 'machine-1', sessionId: 'session-1',
      requestId: 'pending-after-ui-death', pendingVersion: 9, spawnSessionForInternalResume,
    })).resolves.toMatchObject({ status: 'rejected', reason: 'session-directory-missing' });
    expect(reportPendingSessionActivationFailure).toHaveBeenCalledWith({
      token: 'token-only', sessionId: 'session-1', requestId: 'pending-after-ui-death',
      requestedAt: 10, failureCode: 'runtime_start_failed',
      failureDetails: { reason: 'session-directory-missing', spawnErrorCode: 'SESSION_DIRECTORY_MISSING' },
    });
  });

  beforeEach(() => {
    vi.mocked(fetchSessionByIdCompat).mockReset();
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockReset();
    vi.mocked(readPendingQueueV2MessageContentByLocalIdFromServer).mockReset();
    vi.mocked(readPendingQueueV2ActivationCandidateFromServer).mockImplementation(async params => {
      const status = await readPendingQueueV2ActivationEligibilityFromServer(params);
      return status === 'eligible' ? { status, authorAccountId: null, requestedAction: { v: 1, kind: 'send_now' }, startAskedByOwner: false, sentWithLimitedAccess: false,
        content: await readPendingQueueV2MessageContentByLocalIdFromServer({ ...params, localId: params.requestId }) ?? null } : { status };
    });
    vi.mocked(reportPendingSessionActivationFailure).mockClear();
  });

  it('borrows an admitted Account mode and refreshes once if Home converts the owner metadata', async () => {
    const accountId = 'pending-mode-conversion';
    const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const serverBaseUrl = 'http://pending-mode-conversion.test';
    const historicalCredentials = { ...credentials, token, accountE2eeCustody: 'historical' as const };
    const held = createCredentialAccountEncryptionCurrentness({ accountId, serverBaseUrl, readToken: () => token });
    held.connected({ refresh: false });
    held.receiveWitness({ mode: 'e2ee', version: 1, updatedAt: 1,
      signingKeyFingerprint: 'signing-key', contentKeyFingerprint: 'content-key' });
    const unregister = registerConnectedAccountEncryptionCurrentness({ accountId, token, serverBaseUrl }, held);
    const ownerMetadata = SessionOwnerMetadataV1Schema.parse({
      v: 1, sessionId: 'session-1', workspace: { machineId: 'machine-1', path: '/repo', flavor: 'codex' },
      nativeSession: { codexSessionId: 'vendor-1' },
    });
    let homeSession: Omit<ReturnType<typeof createSession>, 'encryptionMode'> & {
      encryptionMode: 'plain' | 'e2ee';
      share: null;
      metadataLayoutVersion: 1;
      ownerMetadata: ReturnType<typeof sealSessionOwnerMetadataEnvelopeV1> | ReturnType<typeof createPlainSessionOwnerMetadataEnvelopeV1>;
    } = {
      ...createSession(false),
      share: null,
      encryptionMode: 'e2ee',
      metadataLayoutVersion: 1,
      metadata: encodeBase64(encrypt(historicalCredentials.encryption.secret, 'legacy', { v: 1, agentPresentation: { agentId: 'codex' } })),
      ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        material: historicalCredentials.encryption,
        ownerMetadata,
        randomBytes: length => new Uint8Array(length).fill(9),
      }),
    };
    vi.mocked(fetchSessionByIdCompat).mockImplementation(async () => homeSession);
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    vi.mocked(readPendingQueueV2MessageContentByLocalIdFromServer).mockResolvedValue({
      t: 'encrypted', c: encodeBase64(encrypt(historicalCredentials.encryption.secret, 'legacy',
        { role: 'user', content: { type: 'text', text: 'Continue.' } })),
    });
    const readFresh = vi.mocked(fetchAccountEncryptionCurrentness);
    const priorFreshRead = readFresh.getMockImplementation();
    let converted = false;
    readFresh.mockClear().mockImplementation(async () => converted
      ? { mode: 'plain', version: 2, updatedAt: 2, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { mode: 'e2ee', version: 1, updatedAt: 1, signingKeyFingerprint: 'signing-key', contentKeyFingerprint: 'content-key' });
    const spawnSessionForInternalResume = vi.fn(async (_options: ResumeOptions) => ({ type: 'success' as const, sessionId: homeSession.id }));
    const activate = () => runWithServerHttpBaseUrl(serverBaseUrl, () => activatePendingInactiveSession({
      credentials: historicalCredentials, machineId: homeSession.machineId, sessionId: homeSession.id,
      requestId: homeSession.pendingActivationAuthorization.requestId, pendingVersion: homeSession.pendingVersion, spawnSessionForInternalResume,
    }));

    try {
      await expect(activate()).resolves.toEqual({ status: 'activated' });
      const stableReads = readFresh.mock.calls.length;
      // Home converts the stored owner metadata before the matching Account update arrives.
      converted = true;
      homeSession = { ...homeSession, encryptionMode: 'plain',
        metadata: JSON.stringify({ v: 1, agentPresentation: { agentId: 'codex' } }),
        ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(ownerMetadata) };
      await expect(activate()).resolves.toEqual({ status: 'activated' });
      expect(spawnSessionForInternalResume.mock.calls[1]?.[0]).toMatchObject({ directory: '/repo', existingSessionId: homeSession.id });
      expect({ stableReads, conversionReads: readFresh.mock.calls.length - stableReads }).toEqual({ stableReads: 0, conversionReads: 1 });
    } finally {
      if (priorFreshRead) readFresh.mockImplementation(priorFreshRead);
      unregister();
      held.dispose();
    }
  });

  it.each(['committed', 'aborted'] as const)('waits for a %s move before waking for a message', async outcome => {
    const activeServerDir = await mkdtemp(join(tmpdir(), 'pending-handoff-'));
    const watched = Promise.withResolvers<'waiting'>();
    const exclusion = createExternalSessionOperationExclusion({
      activeServerDir,
      ownerId: 'test-move',
      watchClaimChanges: (...args) => {
        const watcher = watch(...args);
        watched.resolve('waiting');
        return watcher;
      },
    });
    const source = createSession(false);
    const requestId = source.pendingActivationAuthorization.requestId;
    const target = { sessionId: source.id, homeId: 'home', accountId: 'account', machineId: 'machine-2', installationId: 'installation-2' };
    const destination = {
      ...source,
      machineId: target.machineId,
      metadata: JSON.stringify({ ...JSON.parse(source.metadata), machineId: target.machineId }),
      pendingActivationAuthorization: { ...source.pendingActivationAuthorization, admittedTarget: target },
    };
    let session = source;
    vi.mocked(fetchSessionByIdCompat).mockImplementation(async () => session);
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn(async () => ({ type: 'success' as const, sessionId: source.id }));
    const abort = new AbortController();
    const operation = await exclusion.acquire({ kind: 'handoff', sessionId: source.id, requestId: 'move',
      sourceMachineId: source.machineId, targetMachineId: target.machineId, semanticRequest: 'move' });
    if (operation.status !== 'acquired') throw new Error('Expected the source move claim');
    const activation = {
      credentials: tokenOnlyCredentials,
      sessionId: source.id,
      requestId,
      pendingVersion: source.pendingVersion,
      spawnSessionForInternalResume,
    };
    const sourceActivation = {
      ...activation,
      machineId: source.machineId,
      awaitSourceHandoff: (sessionId: string) => exclusion.waitForSourceHandoff({ sessionId, machineId: source.machineId, signal: abort.signal }),
    };
    const sourceWake = activatePendingInactiveSession(sourceActivation);
    try {
      expect(await Promise.race([watched.promise, sourceWake.then(() => 'finished')])).toBe('waiting');
      expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
      if (outcome === 'committed') session = destination;
      await operation.claim.release();
      if (outcome === 'committed') {
        await expect(sourceWake).resolves.toEqual({ status: 'not-needed', reason: 'target-mismatch' });
        await expect(activatePendingInactiveSession({ ...activation, machineId: target.machineId })).resolves.toEqual({ status: 'activated' });
      } else {
        await expect(sourceWake).resolves.toEqual({ status: 'activated' });
      }
      expect(spawnSessionForInternalResume).toHaveBeenCalledOnce();
      expect(spawnSessionForInternalResume).toHaveBeenCalledWith(
        expect.objectContaining({ machineId: outcome === 'committed' ? target.machineId : source.machineId }),
        { requestId, requestedAt: source.pendingActivationAuthorization.requestedAt },
      );
    } finally {
      abort.abort();
      await operation.claim.release();
      await rm(activeServerDir, { recursive: true, force: true });
    }
  });

  it('starts the exact inactive session from durable Pending custody without any UI process', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn(async () => ({
      type: 'success' as const,
      sessionId: 'session-1',
    }));

    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'activated' });

    expect(spawnSessionForInternalResume).toHaveBeenCalledTimes(1);
    expect(spawnSessionForInternalResume).toHaveBeenCalledWith(expect.objectContaining({
      existingSessionId: 'session-1',
      machineId: 'machine-1',
      directory: '/repo',
      initialTranscriptAfterSeq: 12,
      executionAuthorization: {
        provenance: 'user_request',
        requestId: 'pending-after-ui-death',
        requestedAt: 10,
      },
    }), { requestId: 'pending-after-ui-death', requestedAt: 10 });
  });

  it('does not spawn when the exact durable authorization is rearmed before the final decision', async () => {
    vi.mocked(fetchSessionByIdCompat)
      .mockResolvedValueOnce(createSession(false))
      .mockResolvedValueOnce({
        ...createSession(false),
        pendingActivationAuthorization: {
          requestId: 'pending-after-ui-death',
          requestedAt: 11,
          status: 'waiting' as const,
        },
      });
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn();

    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'authorization-stale' });

    expect(fetchSessionByIdCompat).toHaveBeenCalledTimes(2);
    expect(readPendingQueueV2ActivationEligibilityFromServer).toHaveBeenCalledTimes(2);
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it('starts a plaintext layout-v1 inactive session from its plain owner envelope without account encryption material', async () => {
    const ownerMetadata = SessionOwnerMetadataV1Schema.parse({
      v: 1,
      workspace: {
        machineId: 'machine-1',
        path: '/repo',
        flavor: 'codex',
      },
      nativeSession: {
        codexSessionId: 'vendor-1',
        runtimeDescriptorV1: {
          v: 1,
          agentId: 'codex',
          agent: {
            backendMode: 'appServer',
            providerSessionId: 'vendor-1',
          },
        },
      },
    });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({
      ...createSession(false),
      metadataLayoutVersion: 1,
      metadata: JSON.stringify({
        v: 1,
        agentPresentation: { agentId: 'codex' },
      }),
      ownerMetadata:
        createPlainSessionOwnerMetadataEnvelopeV1(ownerMetadata),
      machineId: undefined,
      path: undefined,
    });
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn(async () => ({
      type: 'success' as const,
      sessionId: 'session-1',
    }));

    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'activated' });

    expect(spawnSessionForInternalResume).toHaveBeenCalledWith(expect.objectContaining({
      existingSessionId: 'session-1',
      machineId: 'machine-1',
      directory: '/repo',
      backendTarget: {
        kind: 'backend',
        backendId: 'codex',
        sourceKind: 'built_in',
      },
      runtimeDescriptorV1: {
        v: 1,
        agentId: 'codex',
        agent: expect.objectContaining({
          backendMode: 'appServer',
          providerSessionId: 'vendor-1',
        }),
      },
    }), { requestId: 'pending-after-ui-death', requestedAt: 10 });
  });

  it('keeps retained encrypted layout-v1 owner metadata locked for token-only credentials', async () => {
    const retainedOwnerMetadata = SessionOwnerMetadataV1Schema.parse({
      v: 1,
      workspace: {
        machineId: 'machine-1',
        path: '/repo',
      },
    });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({
      ...createSession(false),
      metadataLayoutVersion: 1,
      metadata: JSON.stringify({
        v: 1,
        agentPresentation: { agentId: 'codex' },
      }),
      ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        material: {
          type: 'legacy',
          secret: credentials.encryption.secret,
        },
        ownerMetadata: retainedOwnerMetadata,
        randomBytes: (length) =>
          new Uint8Array(length).fill(9),
      }),
      machineId: undefined,
      path: undefined,
    });
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn();

    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toMatchObject({
      status: 'rejected',
      reason: 'identity-unavailable',
    });
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
  });

  it('delegates an active relay projection to the canonical runner serviceability owner', async () => {
    const spawnSessionForInternalResume = vi.fn(async () => ({
      type: 'success' as const,
      sessionId: 'session-1',
      runnerAcceptance: 'preexisting_or_adopted' as const,
    }));
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(true));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'activated' });
    expect(spawnSessionForInternalResume).toHaveBeenCalledOnce();
  });

  it('leaves an encrypted message for the computer that holds the Session', async () => {
    const recipient = { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(5),
      publicKey: libsodiumPublicKeyFromSecretKey(new Uint8Array(32).fill(5)), contentRoot: new Uint8Array(32).fill(6) };
    const key = await createResourceDataKey({ suite: 'legacy', purpose: 'session', credentials: { encryption: recipient }, mode: 'e2ee' });
    if (key.mode !== 'e2ee') throw new Error('Expected encrypted Session');
    const seal = (value: unknown) => encodeBase64(encrypt(key.dataKey, 'dataKey', value));
    const session = createSession(false);
    vi.mocked(fetchAccountEncryptionCurrentness).mockResolvedValueOnce({ mode: 'e2ee', version: 1, updatedAt: 1,
      signingKeyFingerprint: null, contentKeyFingerprint: null });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({ ...session, encryptionMode: 'e2ee', share: null,
      dataEncryptionKey: key.dataEncryptionKey, metadata: seal(JSON.parse(session.metadata)) });
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    vi.mocked(readPendingQueueV2MessageContentByLocalIdFromServer).mockResolvedValue({
      t: 'encrypted', c: seal({ role: 'user', content: { type: 'text', text: 'Continue.' } }) });
    const spawnSessionForInternalResume = vi.fn();
    await expect(activatePendingInactiveSession({ credentials: { token: 'token', encryption: recipient }, machineId: 'other-machine',
      sessionId: session.id, requestId: 'pending-after-ui-death', pendingVersion: 9, spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'target-mismatch' });
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it('does not start a session whose exact Pending authorization resolved', async () => {
    const spawnSessionForInternalResume = vi.fn();

    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('missing');
    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'pending-resolved' });
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
  });

  it('settles nothing when the hosting runtime already claimed the exact Pending input', async () => {
    const spawnSessionForInternalResume = vi.fn();
    vi.mocked(fetchAccountEncryptionCurrentness).mockClear();
    vi.mocked(reportPendingSessionActivationFailure).mockClear();
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockReset();
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('claimed');
    await expect(activatePendingInactiveSession({ credentials, machineId: 'machine-1', sessionId: 'session-1',
      requestId: 'pending-after-ui-death', pendingVersion: 9, spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'pending-resolved' });
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    // A claimed row needs no further reads: no encryption read, no final eligibility read.
    expect(readPendingQueueV2ActivationEligibilityFromServer).toHaveBeenCalledOnce();
    expect(fetchAccountEncryptionCurrentness).not.toHaveBeenCalled();
  });

  it('keeps a message queued for a conversation only opened from outside instead of starting it', async () => {
    // A linked Session's hosted runtime is owned by External Sessions takeover:
    // durable Pending custody must not activate it behind takeover's back.
    const linked = createSession(false);
    linked.metadata = JSON.stringify({
      ...JSON.parse(linked.metadata),
      externalSessionV1: {
        v: 1,
        agentId: 'codex',
        machineId: 'machine-1',
        remoteSessionId: 'vendor-1',
        source: { kind: 'codexHome', home: 'user' },
        linkedAtMs: 1,
      },
    });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(linked);
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn();

    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'held' });

    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    // It stays queued and asks for no start: the Session takes it once it runs after the takeover.
    expect(updatePendingQueueV2RequestedAction).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'session-1',
      localId: 'pending-after-ui-death', resumeWhenAvailable: false }));
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();

    // The same link on a Session a Happier runner ran: its waiting message starts it.
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({ ...linked,
      metadata: JSON.stringify({ ...JSON.parse(linked.metadata), startedBy: 'daemon' }) });
    spawnSessionForInternalResume.mockResolvedValue({ type: 'success', sessionId: 'session-1', runnerAcceptance: 'preexisting_or_adopted' });
    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'activated' });
    expect(spawnSessionForInternalResume).toHaveBeenCalledOnce();
  });

  it('keeps a message queued when the external link exists but is unresolved', async () => {
    const unresolved = createSession(false);
    unresolved.metadata = JSON.stringify({
      ...JSON.parse(unresolved.metadata),
      externalSessionV1: { v: 1 },
    });
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(unresolved);
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn();

    await expect(activatePendingInactiveSession({
      credentials: tokenOnlyCredentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'held' });

    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
    // It stays queued and asks for no start: the Session takes it once it runs after the takeover.
    expect(updatePendingQueueV2RequestedAction).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'session-1',
      localId: 'pending-after-ui-death', resumeWhenAvailable: false }));
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it('rejects a Pending activation owned by a different exact machine', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn();

    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-2',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'target-mismatch' });

    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
  });

  it('leaves the evolved deferred spawn result waiting because session identity is ambiguous', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    const spawnSessionForInternalResume = vi.fn(async () => ({
      type: 'success' as const,
      spawnNonce: 'spawn-1',
      sessionIdStatus: 'pending' as const,
    }));

    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'spawn-ambiguous' });

    expect(spawnSessionForInternalResume).toHaveBeenCalledTimes(1);
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it.each([
    ['absent', undefined],
    ['mismatched', { requestId: 'other', requestedAt: 10, status: 'waiting' as const }],
    ['failed', { requestId: 'pending-after-ui-death', requestedAt: 10, status: 'failed' as const, failureCode: 'runtime_start_failed' as const }],
  ])('does not start when durable activation authorization is %s', async (_label, authorization) => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({
      ...createSession(false),
      pendingActivationAuthorization: authorization,
    });
    const spawnSessionForInternalResume = vi.fn();

    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toEqual({ status: 'not-needed', reason: 'authorization-stale' });

    expect(readPendingQueueV2ActivationEligibilityFromServer).not.toHaveBeenCalled();
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
  });

  const asleep = { sessionGuardStateV1: { v: 1, kind: 'stopped', at: 5, rule: 'idle_sessions' } };
  const memoryStop = { sessionGuardStateV1: { v: 1, kind: 'requested', at: 5, rule: 'memory_guard' } };
  const personStop = { sessionExplicitStopV1: { v: 1, cause: 'explicit_stop', requestId: 'stop', requestedAtMs: 6 } };
  const managerStop = { sessionExplicitStopV1: { v: 1, cause: 'explicit_stop', requestId: 'stop', requestedAtMs: 6, managerSessionId: 'manager' } };
  const cloudWake = { managedWakeTargetV1: { homeId: 'home', managedId: 'guest', enrolledMachineId: 'machine-1', expectedIntentRevision: 1,
    origin: { kind: 'session-input' as const, session: { homeId: 'home', sessionId: 'session-1' }, pendingRequestId: 'pending-after-ui-death', requestedAt: 10 },
    reason: 'admitted-work' as const } };
  it.each([
    { given: 'a Session put to sleep after idling', author: 'guest', metadata: asleep, starts: true },
    { given: 'a Session stopped to free memory', author: 'guest', metadata: memoryStop, starts: true },
    { given: 'a Session its person stopped', author: 'guest', metadata: personStop, starts: false },
    { given: 'a Session its person stopped after it fell asleep', author: 'guest', metadata: { ...asleep, ...personStop }, starts: false },
    { given: 'a Session its managing Session stopped', author: 'guest', metadata: managerStop, starts: false },
    { given: 'a Session that ended by itself', author: 'guest', metadata: {}, starts: false },
    { given: 'a cloud computer that woke for the message', author: 'guest', metadata: {}, wake: cloudWake, starts: true },
    { given: 'a cloud computer whose Session its person stopped', author: 'guest', metadata: personStop, wake: cloudWake, starts: false },
    { given: 'a Session its person stopped, as its owner asked', author: 'guest', askedByOwner: true, metadata: personStop, starts: true },
    { given: 'a Session its person stopped', author: 'owner', metadata: personStop, starts: true },
    { given: 'a Session its person stopped', author: 'owner', limited: true, metadata: personStop, starts: false },
    { given: 'a Session its person stopped, as its owner asked', author: 'owner', limited: true, askedByOwner: true, metadata: personStop, starts: true },
    { given: 'a Session that ended by itself', author: 'owner', limited: true, metadata: {}, starts: true },
    { given: 'a Session that ended by itself', author: 'owner', metadata: {}, starts: true },
  ])('starts $given for a message of the $author: $starts', async ({ author, metadata, wake, starts, askedByOwner, limited }) => {
    const session = createSession(false);
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({ ...session,
      metadata: JSON.stringify({ ...JSON.parse(session.metadata), ...metadata }),
      pendingActivationAuthorization: { ...session.pendingActivationAuthorization, ...wake, admittedTarget: { homeId: 'home', accountId: 'owner',
        sessionId: 'session-1', machineId: 'machine-1', installationId: 'installation' } } });
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    vi.mocked(readPendingQueueV2ActivationCandidateFromServer).mockResolvedValue({ status: 'eligible', authorAccountId: author, content: null,
      requestedAction: { v: 1, kind: 'enqueue' }, startAskedByOwner: askedByOwner === true, sentWithLimitedAccess: limited === true });
    const spawnSessionForInternalResume = vi.fn(async (): Promise<SpawnSessionResult> => ({ type: 'success', sessionId: 'session-1' }));
    const activation = { credentials: tokenOnlyCredentials, machineId: 'machine-1', sessionId: 'session-1',
      requestId: 'pending-after-ui-death', pendingVersion: 9, spawnSessionForInternalResume };
    const result = await activatePendingInactiveSession(activation);
    expect(spawnSessionForInternalResume).toHaveBeenCalledTimes(starts ? 1 : 0);
    if (starts) return expect(result).toEqual({ status: 'activated' });
    // The message stays queued for the owner, and nothing failed.
    expect(result).toEqual({ status: 'not-needed', reason: 'held' });
    expect(updatePendingQueueV2RequestedAction).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'session-1',
      localId: 'pending-after-ui-death', requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: false }));
    // Its owner resumed it meanwhile: the running Session takes the message.
    vi.mocked(updatePendingQueueV2RequestedAction).mockClear();
    expect(await activatePendingInactiveSession({ ...activation, isSessionStartedHere: async () => true }))
      .toEqual({ status: 'not-needed', reason: 'already-running' });
    expect(updatePendingQueueV2RequestedAction).not.toHaveBeenCalled();
    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it('reports deterministic ineligibility through the exact failure CAS', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue({
      ...createSession(false),
      archivedAt: 11,
    });
    const spawnSessionForInternalResume = vi.fn();

    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume,
    })).resolves.toMatchObject({ status: 'rejected', reason: 'ineligible' });

    expect(reportPendingSessionActivationFailure).toHaveBeenCalledWith({
      token: 'token',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      requestedAt: 10,
      failureCode: 'runtime_start_failed',
      failureDetails: { reason: 'ineligible' },
    });
    expect(spawnSessionForInternalResume).not.toHaveBeenCalled();
  });

  it('does not terminally fail a durable authorization targeted at another machine', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');

    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-2',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume: vi.fn(),
    })).resolves.toEqual({ status: 'not-needed', reason: 'target-mismatch' });

    expect(reportPendingSessionActivationFailure).not.toHaveBeenCalled();
  });

  it('reports a deterministic spawn rejection and keeps CAS transport failure observable', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('eligible');
    vi.mocked(reportPendingSessionActivationFailure).mockRejectedValueOnce(new Error('network unavailable'));

    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume: vi.fn(async (): Promise<SpawnSessionResult> => ({
        type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorMessage: 'invalid persisted identity',
      })),
    })).rejects.toThrow('network unavailable');
  });

  it('treats a declined terminal failure CAS as an authorization-stale race', async () => {
    vi.mocked(fetchSessionByIdCompat).mockResolvedValue(createSession(false));
    vi.mocked(readPendingQueueV2ActivationEligibilityFromServer).mockResolvedValue('ineligible');
    vi.mocked(reportPendingSessionActivationFailure).mockResolvedValueOnce({ didFail: false });

    await expect(activatePendingInactiveSession({
      credentials,
      machineId: 'machine-1',
      sessionId: 'session-1',
      requestId: 'pending-after-ui-death',
      pendingVersion: 9,
      spawnSessionForInternalResume: vi.fn(),
    })).resolves.toEqual({ status: 'not-needed', reason: 'authorization-stale' });
  });
});
