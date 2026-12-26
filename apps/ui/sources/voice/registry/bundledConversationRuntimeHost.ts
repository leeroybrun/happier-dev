import { Platform } from 'react-native';
import { TokenStorage, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { createServerFetchAtEndpoint, type ServerFetch } from '@/sync/http/client';
import { randomUUID } from '@/platform/randomUUID';
import { resolveSessionActionDefaultBackend } from '@/sync/domains/session/resolveSessionActionDefaultBackend';
import { resolvePreferredServerIdForSessionId } from '@/sync/runtime/orchestration/serverScopedRpc/resolvePreferredServerIdForSessionId';
import { readDeliveredAnswerSessionId } from '@/voice/context/spokenActionOutcome';
import type {
  BundledAdmittedCanonicalTranscriptPersistenceEvent,
  BundledDirectMediaBindingOwnership,
  BundledRealtimeProviderRuntimeHost,
  BundledRetiringDirectMediaTranscriptDrain,
} from './bundledConversationRuntimeContract';
import { AgentSessionRealtimeInspectResultV1Schema } from '@happier-dev/protocol/voice/realtime/agentSession';
import { defaultHappierVoicePersonaId } from '@happier-dev/protocol/voice/hostedVoice';
import { HAPPIER_HOSTED_VOICE_PROVIDER_ID } from '@happier-dev/protocol/voice/settings/providerSettings';
import { recordVoiceRuntimeFailure } from '@/voice/runtime/voiceRuntimeFailureCode';
import { describeActionForVoiceTool } from '@happier-dev/protocol/actions/actionVoiceToolSummary';
import { resolveActionCatalogSurfaceProjection } from '@happier-dev/protocol/actions/actionCatalog';
import { isVoiceSdkSafeActionSpec, isVoicePromptHotPathSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { decodeVoiceToolInput, resolveVoiceActionExecution, VoiceActionExecuteInputSchema, VOICE_ACTION_EXECUTE_TOOL_NAME } from '@/voice/tools/voiceActionExecution';
import { SessionLookupByTagsResponseV2Schema } from '@happier-dev/protocol/sessions/control/contract';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import type { VoiceRealtimeJsonValue } from '@happier-dev/protocol/voice/realtime/events';
import { zodSchemaToJsonSchemaObject } from '@happier-dev/protocol/actions/actionInputJsonSchema';
import { projectActionSchemaForToolAdvertisement } from '@happier-dev/protocol/actions/actionSpecSections';
import { ACTION_SPEC_GET_ACTION_ID_V1, ACTION_SPEC_SEARCH_ACTION_ID_V1, isCurrentUiContextActionId, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { ConnectedServiceBindingsV2 } from '@happier-dev/protocol/connect/connected-service-bindings';
import type { VoiceHostedConversationService } from '@happier-dev/plugin-sdk/voice/client';
import { createRealtimeReadOnlyClientTools } from '@/realtime/realtimeClientTools';
import { fetchHappierVoiceToken, completeHappierVoiceSession, releaseHappierVoiceSession } from '@/sync/api/voice/apiVoice';
import { getPersistenceStorage } from '@/sync/domains/state/persistenceStorage';
import { apiSocket } from '@/sync/api/session/apiSocket';
import { captureActiveServerAccountScopeLifetime, getActiveServerAccountScope, type ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getActiveServerSnapshot, readActiveServerTransportFields } from '@/sync/domains/server/serverRuntime';
import { resolveActiveServerRuntimeOrigin } from '@/sync/runtime/nativeLoopbackTunnels/runtimeOrigin';
import { readVoicePrivacySettings } from '@/sync/domains/settings/readVoicePrivacySettings';
import { storage } from '@/sync/domains/state/storage';
import { invalidateHostedVoiceBalance } from '@/sync/domains/voice/hostedVoiceBalanceResource';
import {
  readLocalConversationVoiceSettings,
  readVoiceSettingsInput,
  readVoiceProviderSettingsConfig,
  voiceSettingsParse,
} from '@/sync/domains/settings/voiceSettings';
import { sync } from '@/sync/sync';
import { t } from '@/text';
import { ensureHostedVoiceDisclosure } from '@/voice/settings/confirmHostedVoiceDisclosure';
import { sessionRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';
import {
  areSessionAddressesEqual,
  normalizeSessionAddress,
  type SessionAddress,
} from '@/sync/domains/session/sessionAddress';
import { resolveSessionAddressFromLocalState } from '@/sync/domains/session/resolveSessionAddressFromLocalState';
import {
  captureServerRequestAuthorityForServerAccountScope,
} from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { resolveVoiceExecutionRoot } from '@/voice/agent/voiceAgentRunState';
import { applyVoiceSessionTargetSelection } from '@/voice/binding/applyVoiceSessionTargetSelection';
import { resolveToolSessionAddress } from '@/voice/tools/resolveToolSessionId';
import { voiceConversationBindingResolver } from '@/voice/binding/VoiceConversationBindingResolver';
import { voiceSessionBindingManager } from '@/voice/binding/voiceConversationBindingRuntime';
import { readAdmittedVoiceSessionExecutionTarget } from '@/voice/session/voiceSessionStore';
import {
  bindVoiceRuntimeAttemptBinding,
  createVoiceRuntimeAttemptBindingOwner,
  unbindVoiceRuntimeAttemptBindingIfOwned,
  voiceSessionBindingStore,
} from '@/voice/binding/voiceConversationBindingStore';
import { projectVoiceToolResultsForDelivery } from '@/voice/context/buildVoiceToolResultsFollowUp';
import {
  createCurrentUiContextAutomaticUpdateProjector,
  voiceHooks,
} from '@/voice/context/voiceHooks';
import {
  createSdkHandleConnection,
  createWebSocketPcmConnection,
} from '@/voice/runtime/connection/VoiceRealtimeConnection';
import {
  initializeVoiceNativeWebRtcBootstrap,
  requireVoiceNativeWebRtcBootstrap,
} from '@/voice/runtime/nativeWebRtcRuntime';
import {
  createHostWebRtcConnection,
} from '@/voice/runtime/connection/createHostWebRtcConnection';
import { createWebSocketPcmMedia } from '@/voice/runtime/connection/WebSocketPcmMedia';
import { createVoiceConversationController } from '@/voice/runtime/controller/VoiceConversationController';
import { createVoiceMachineError, type VoiceMachineError } from '@/voice/runtime/machine/voiceMachineError';
import { voiceConversationRuntimeMachine } from '@/voice/runtime/machine/VoiceConversationRuntimeMachine';
import { deriveLocalVoiceSessionSnapshot } from '@/voice/runtime/machine/deriveLocalVoiceSessionSnapshot';
import {
  getVoiceConversationRuntimeSnapshot,
  useVoiceConversationRuntimeStore,
} from '@/voice/runtime/machine/voiceConversationRuntimeStore';
import { createRealtimeMicSession } from '@/voice/runtime/mic/createRealtimeMicSession';
import { voiceRuntimeLevelStore } from '@/voice/runtime/levels/voiceRuntimeLevelStore';
import { voiceOutputStatusStore } from '@/voice/runtime/outputStatus/voiceOutputStatusStore';
import {
  presentVoiceProviderAttemptDiagnostic,
} from '@/voice/runtime/outputStatus/presentVoiceProviderAttemptDiagnostic';
import {
  acquireVoiceBackgroundCallAudioMode,
} from '@/voice/runtime/voiceAudioMode';
import {
  admitCanonicalVoiceTranscriptPersistenceEvent,
  beginCanonicalVoiceTranscriptAttempt,
  appendVoiceConversationNoteText,
  commitAdmittedCanonicalVoiceTranscriptPersistenceEvent,
  deriveCanonicalVoiceTranscriptEntryId,
  projectCanonicalVoiceTranscriptEvent,
  releaseAdmittedCanonicalVoiceTranscriptPersistenceEvent,
  releaseCanonicalVoiceTranscriptConversation,
  settleAdmittedCanonicalVoiceTranscriptPersistence,
} from '@/voice/transcript/voiceConversationTranscript';
import { acquireBundledConversationRuntimeGeneration } from './bundledConversationRuntimeGeneration';
import { createDefaultRealtimeToolBarrier } from '@/voice/tools/defaultRealtimeToolBarrier';
import { hasRequiredVoiceCurrentUiPort } from '@/voice/tools/handlers';
import { describeVoiceCurrentUi, type VoiceCurrentUiToolPort } from '@/voice/tools/currentUiContextToolPort';
import type { VoiceHostAuthoredContextScope } from '@/voice/session/types';
import {
  isVoiceActionAvailableInState,
  resolveEnabledVoiceToolActionSpecsFromState,
} from '@/voice/tools/resolveDisabledVoiceActionIds';
import {
  readVoiceProviderConversationMetadata,
  writeVoiceProviderConversationMetadata,
} from '@/voice/persistence/voiceProviderConversationMetadata';
import {
  buildVoiceTranscriptHistorySessionMetadata,
  isVoiceTranscriptHistorySession,
  resolveDirectMediaTranscriptSession,
  runVoiceTranscriptHistoryCarrierOperation,
  VOICE_TRANSCRIPT_HISTORY_SYSTEM_SESSION_TAG,
} from '@/voice/persistence/voiceTranscriptHistorySession';
import { readVoiceSessionOwnerMetadataFromState } from '@/voice/shared/readVoiceSessionOwnerMetadata';
import {
  ensureVoiceConversationSessionForVoiceHome,
  resolveQualifiedAgentBackendTargetForMachine,
} from '@/voice/persistence/voiceConversationSession';
import {
  readSessionOwnerMetadataView,
  resolveSessionOwnerMetadataViewRead,
} from '@/sync/domains/session/readSessionOwnerMetadataView';
import { discoverVoiceHistorySession } from '@/voice/history/voiceHistorySessionDiscovery';
import { getProviderConversationServiceFactory } from './providerConversationService';

function formatHostedLeaseDuration(ms: number): string {
  const bounded = Math.max(0, Math.floor(ms));
  return bounded < 90_000
    ? `${Math.max(1, Math.ceil(bounded / 1000))}s`
    : `${Math.max(1, Math.ceil(bounded / 60_000))}m`;
}

/**
 * Provider SDK callbacks do not carry the stable call identity that effect
 * custody needs. Effects enter only through the controller's canonical
 * `tool_calls` barrier; direct definitions remain a read-only convenience.
 */
function directVoiceEffectExecutionUnavailable(): Error {
  return Object.assign(new Error('voice_effect_call_custody_required'), {
    name: 'VoiceEffectCallCustodyError',
    code: 'voice_effect_call_custody_required',
  });
}
import {
    AGENT_REALTIME_REQUEST_ABORTED_REJECTION,
    createAgentSessionRealtimeService,
} from '@/voice/runtime/agentRealtime/createAgentSessionRealtimeService';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import {
  resolveAgentRealtimeVoiceConversationBinding,
  type AgentRealtimeSessionAvailability,
  type AgentRealtimeVoiceBindingDeclineCode,
} from './resolveAgentRealtimeVoiceConversationBinding';

type ContributionRef = Readonly<{ pluginId: string; localId: string }>;

function hostedConversationUnavailable(code: string): Error {
  return Object.assign(new Error(code), { code });
}

/** The lease of the call this device has open. It outlives a page that went away, which can no longer end its call itself. */
const OPEN_LEASE_KEY = 'voice-hosted-open-lease-v1';

/**
 * Narrow public projection of the existing hosted Voice authority.
 *
 * The caller must already hold the host's first-party Voice grant.
 * This factory adds attempt cancellation and current Voice
 * generation fencing, while the existing token/completion APIs remain the only
 * lease, quota, subscription, verification, usage, and billing owners.
 */
export function createBundledHostedConversationService(input: Readonly<{
  signal: AbortSignal;
  isCurrent(): boolean;
  purpose?: NonNullable<Parameters<typeof fetchHappierVoiceToken>[1]>['purpose'];
  personaId?: NonNullable<Parameters<typeof fetchHappierVoiceToken>[1]>['personaId'];
}>): VoiceHostedConversationService {
  const controller = new AbortController();
  let state: 'idle' | 'starting' | 'started' | 'terminal' = 'idle';
  let leaseId: string | null = null;
  let providerConversationId: string | null = null;
  let admittedCredentials: AuthCredentials | null = null;
  let admittedRequest: ServerFetch | null = null;
  let admittedBalanceAccount: ActiveServerAccountScopeLifetime | null = null;
  let settlementPromise: Promise<void> | null = null;
  let upstreamAbortAttached = false;

  const onUpstreamAbort = (): void => {
    controller.abort();
  };
  const attachUpstreamAbort = (): void => {
    if (upstreamAbortAttached) return;
    upstreamAbortAttached = true;
    if (input.signal.aborted) controller.abort();
    else input.signal.addEventListener('abort', onUpstreamAbort, { once: true });
  };
  const detachUpstreamAbort = (): void => {
    if (!upstreamAbortAttached) return;
    upstreamAbortAttached = false;
    input.signal.removeEventListener('abort', onUpstreamAbort);
  };
  const assertCurrent = (): void => {
    if (!input.isCurrent()) throw hostedConversationUnavailable('hosted_conversation_generation_revoked');
  };
  const markSettled = (): void => {
    state = 'terminal';
    if (getPersistenceStorage().getString(OPEN_LEASE_KEY) === leaseId) getPersistenceStorage().delete(OPEN_LEASE_KEY);
    leaseId = null;
    invalidateHostedVoiceBalance(admittedBalanceAccount);
  };

  const complete: VoiceHostedConversationService['complete'] = async (request) => {
    if (state === 'terminal') return;
    if (state !== 'started' || !leaseId) {
      throw hostedConversationUnavailable('hosted_conversation_not_started');
    }
    if (providerConversationId && providerConversationId !== request.providerConversationId) {
      throw hostedConversationUnavailable('hosted_conversation_identity_mismatch');
    }
    providerConversationId = request.providerConversationId;
    if (settlementPromise) return await settlementPromise;
    const completingLeaseId = leaseId;
    detachUpstreamAbort();
    if (!admittedCredentials || !admittedRequest) {
      throw hostedConversationUnavailable('hosted_conversation_authentication_required');
    }
    settlementPromise = completeHappierVoiceSession(admittedCredentials, {
      leaseId: completingLeaseId,
      providerConversationId,
    }, { request: admittedRequest }).then(markSettled).finally(() => { settlementPromise = null; });
    await settlementPromise;
  };

  const abort: VoiceHostedConversationService['abort'] = async () => {
    if (state === 'terminal') return;
    if (providerConversationId) return await complete({ providerConversationId });
    const releasingLeaseId = leaseId;
    controller.abort();
    detachUpstreamAbort();
    if (!releasingLeaseId) {
      state = 'terminal';
      return;
    }
    if (settlementPromise) return await settlementPromise;
    if (!admittedCredentials || !admittedRequest) throw hostedConversationUnavailable('hosted_conversation_authentication_required');
    settlementPromise = releaseHappierVoiceSession(admittedCredentials, { leaseId: releasingLeaseId }, { request: admittedRequest })
      .then(markSettled)
      .catch(error => {
        if (input.purpose !== 'dictation') {
          recordVoiceRuntimeFailure(HAPPIER_HOSTED_VOICE_PROVIDER_ID, 'provider_error', 'provider_error', 'hosted_conversation_release_failed');
        }
        throw error;
      })
      .finally(() => { settlementPromise = null; });
    await settlementPromise;
  };

  return Object.freeze({
    async start(request) {
      assertCurrent();
      if (state !== 'idle') {
        throw hostedConversationUnavailable('hosted_conversation_start_already_attempted');
      }
      if (input.signal.aborted) {
        throw hostedConversationUnavailable('hosted_conversation_attempt_aborted');
      }
      state = 'starting';
      attachUpstreamAbort();
      try {
        const endpoint = getActiveServerSnapshot();
        const transport = readActiveServerTransportFields();
        const balanceAccount = captureActiveServerAccountScopeLifetime();
        const credentials = await TokenStorage.getCredentials();
        assertCurrent();
        if (controller.signal.aborted) {
          throw hostedConversationUnavailable('hosted_conversation_attempt_aborted');
        }
        if (!credentials) {
          state = 'idle';
          return Object.freeze({ allowed: false as const, reason: 'authentication_required' });
        }
        if (!await ensureHostedVoiceDisclosure(controller.signal)) {
          state = 'idle';
          detachUpstreamAbort();
          return Object.freeze({ allowed: false as const, reason: 'voice_hosted_processing_disclosure_required' });
        }
        assertCurrent();
        admittedCredentials = credentials;
        admittedBalanceAccount = balanceAccount;
        admittedRequest = createServerFetchAtEndpoint({
          endpointUrl: endpoint.serverUrl,
          ...transport,
          runtimeOrigin: resolveActiveServerRuntimeOrigin(endpoint),
          serverId: endpoint.serverId,
          credentials,
        });
        assertCurrent();
        if (controller.signal.aborted) {
          throw hostedConversationUnavailable('hosted_conversation_attempt_aborted');
        }
        const personaId = input.purpose === 'dictation' ? undefined
          : input.personaId ?? storage.getState().settings.voice.personaId;
        const mint = () => fetchHappierVoiceToken(credentials, {
          sessionId: request.sessionId,
          ...(input.purpose === undefined ? {} : { purpose: input.purpose }),
          ...(personaId && personaId !== defaultHappierVoicePersonaId ? { personaId } : {}),
          signal: controller.signal,
          request: admittedRequest!,
        });
        let response = await mint();
        const lost = getPersistenceStorage().getString(OPEN_LEASE_KEY);
        // The Home releases a call only once its carrier is gone, so one that still runs in another tab stays in use.
        if (!response.allowed && response.reason === 'too_many_sessions' && lost
          && await releaseHappierVoiceSession(credentials, { leaseId: lost }, { request: admittedRequest }).then(() => true, () => false)) {
          getPersistenceStorage().delete(OPEN_LEASE_KEY);
          response = await mint();
        }
        if (response.allowed) {
          leaseId = response.leaseId;
          getPersistenceStorage().set(OPEN_LEASE_KEY, leaseId);
          state = 'started';
        }
        assertCurrent();
        if (controller.signal.aborted) {
          throw hostedConversationUnavailable('hosted_conversation_attempt_aborted');
        }
        if (!response.allowed) {
          state = 'idle';
          return response;
        }
        if (input.purpose === 'dictation' && response.purpose !== 'dictation') {
          throw hostedConversationUnavailable('provider_response_invalid');
        }
        return Object.freeze({
          allowed: true as const,
          token: response.token,
          leaseId: response.leaseId,
          bindingNonce: response.bindingNonce,
          expiresAtMs: response.expiresAtMs,
          ...(response.endpointUrl === undefined ? {} : { endpointUrl: response.endpointUrl }),
          ...(response.purpose === undefined ? {} : { purpose: response.purpose }),
          ...(response.reservedSeconds === undefined ? {} : { reservedSeconds: response.reservedSeconds }),
          ...(response.deadlineCause === undefined ? {} : { deadlineCause: response.deadlineCause }),
        });
      } catch (error) {
        if (leaseId) {
          await abort()
            .catch(() => undefined);
        }
        if (state === 'starting') state = 'idle';
        throw error;
      }
    },
    complete,
    abort,
  });
}

type CandidateAgentSessionBasis = Readonly<{
  machineId: string | null;
  backendId: string;
}>;

/**
 * Local candidate prefilter for an Agent-realtime conversation.
 *
 * Every refusal here is decided entirely on device, before any daemon request,
 * and each one has a different remedy: a session that is not live (the common
 * `Inactive (resumable)` target) is `session_unavailable`, while a live session
 * that simply is not this Agent's does not offer the feature at all. Reducing
 * them to one boolean is what used to make both indistinguishable from a
 * transport fault.
 *
 * `code: null` is the counterweight: a refusal whose cause is transient has no
 * typed remedy to name and must stay on the retryable generic fallback, so
 * naming a cause is only correct when the remedy really is durable.
 */
type CandidateAgentSessionReading =
  | Readonly<{ candidate: true; basis: CandidateAgentSessionBasis }>
  | Readonly<{ candidate: false; code: AgentRealtimeVoiceBindingDeclineCode | null }>;

function readCandidateAgentSessionBasis(sessionAddress: SessionAddress): CandidateAgentSessionReading {
  const session = storage.getState().sessions[sessionAddress.sessionId];
  if (
    !session
    || session.active !== true
    || normalizeSessionAddress(session.serverId, session.id)?.serverId !== sessionAddress.serverId
  ) {
    return Object.freeze({ candidate: false as const, code: 'session_unavailable' as const });
  }
  const metadataRead = resolveSessionOwnerMetadataViewRead(session);
  if (metadataRead.kind !== 'available') {
    // A layout this build cannot read is a durable client-version fault, so it
    // names the update remedy. An owner projection that simply has not landed
    // or decrypted yet is transient: it stays on the untyped retryable fallback
    // (`code: null`) rather than becoming a never-retryable terminal refusal
    // for a session a moment's hydration would have made usable.
    return Object.freeze({
      candidate: false as const,
      code: metadataRead.kind === 'unsupported_layout_version'
        ? 'update_required' as const
        : null,
    });
  }
  const metadata = metadataRead.metadata;
  const backendId = resolveSessionActionDefaultBackend({ session })?.defaultAgentId;
  if (!backendId) {
    return Object.freeze({ candidate: false as const, code: 'feature_unavailable' as const });
  }
  const machineId = typeof metadata.machineId === 'string'
    ? metadata.machineId.trim() || null
    : null;
  return Object.freeze({
    candidate: true as const,
    basis: Object.freeze({ machineId, backendId }),
  });
}

const AGENT_REALTIME_SESSION_AVAILABLE = Object.freeze({ available: true as const });

async function readAgentRealtimeSessionCandidacy(
  sessionAddress: SessionAddress,
  agent: ContributionRef,
  signal?: AbortSignal,
): Promise<AgentRealtimeSessionAvailability> {
  const reading = readCandidateAgentSessionBasis(sessionAddress);
  if (!reading.candidate) return Object.freeze({ available: false as const, code: reading.code });
  const expectedTarget = await resolveQualifiedAgentBackendTargetForMachine({
    machineId: reading.basis.machineId,
    agent,
    signal,
  });
  const live = readCandidateAgentSessionBasis(sessionAddress);
  if (!live.candidate) return Object.freeze({ available: false as const, code: live.code });
  if (
    live.basis.machineId !== reading.basis.machineId
    || live.basis.backendId !== reading.basis.backendId
  ) {
    // The session was retargeted while its Agent ref was being resolved, so the
    // session this attempt was about no longer exists in that form.
    return Object.freeze({ available: false as const, code: 'session_unavailable' as const });
  }
  return expectedTarget?.backendId === live.basis.backendId
    ? AGENT_REALTIME_SESSION_AVAILABLE
    : Object.freeze({ available: false as const, code: 'feature_unavailable' as const });
}

async function isCandidateAgentSession(sessionAddress: SessionAddress, agent: ContributionRef, signal?: AbortSignal): Promise<boolean> {
  return (await readAgentRealtimeSessionCandidacy(sessionAddress, agent, signal)).available;
}

async function inspectAgentRealtimeSession(input: Readonly<{
  sessionAddress: SessionAddress;
  provider: ContributionRef;
  agent: ContributionRef;
  signal: AbortSignal;
}>): Promise<AgentRealtimeSessionAvailability> {
  // Local metadata is only a candidate prefilter. The session-scoped inspect RPC
  // below proves the exact qualified Agent ref through the daemon's normalized projection.
  const candidacy = await readAgentRealtimeSessionCandidacy(input.sessionAddress, input.agent, input.signal);
  if (!candidacy.available) return candidacy;
  try {
    const raw = await sessionRpcWithServerScope({
      sessionId: input.sessionAddress.sessionId,
      // The session's own server, not whichever server happens to be active:
      // an Account/server switch mid-inspect would otherwise ask server B
      // about a server-A session and read the miss as unavailability.
      serverId: input.sessionAddress.serverId,
      method: SESSION_RPC_METHODS.SESSION_AGENT_REALTIME_INSPECT,
      signal: input.signal,
      payload: { v: 1, provider: input.provider },
    });
    const parsed = AgentSessionRealtimeInspectResultV1Schema.safeParse(raw);
    if (!parsed.success) return Object.freeze({ available: false as const, code: null });
    if (parsed.data.ok) return AGENT_REALTIME_SESSION_AVAILABLE;
    // The daemon's `reason` is the one typed answer it publishes; its `code` and
    // `message` are provider-shaped diagnostics and stay out of the projection.
    // An unclassified refusal has no typed reason to carry, and inventing one
    // here would be worse than the honest unknown-failure fallback.
    return Object.freeze({ available: false as const, code: parsed.data.reason ?? null });
  } catch {
    return Object.freeze({ available: false as const, code: null });
  }
}

function createRealtimeClientToolParameters(
  inputSchema: Parameters<typeof zodSchemaToJsonSchemaObject>[0],
): Readonly<Record<string, VoiceRealtimeJsonValue>> {
  // Action schemas are host-generated strict JSON metadata. The realtime
  // argument/result bounds apply to live provider values, not to the depth of
  // this canonical schema description.
  const value = StrictJsonValueSchema.parse(projectActionSchemaForToolAdvertisement(zodSchemaToJsonSchemaObject(inputSchema, { reused: 'ref' })));
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('voice_client_tool_parameters_invalid');
  }
  return value as Readonly<Record<string, VoiceRealtimeJsonValue>>;
}

/**
 * Provider-neutral host capabilities offered only to generated bundled
 * first-party conversation factories. The package owns provider decisions;
 * this module owns app state, UI, auth, audio, and machine integration.
 */
let currentRuntimeHost: Readonly<{
  host: BundledRealtimeProviderRuntimeHost;
  isCurrent(): boolean;
}> | null = null;

/** The existing VoiceSessionRuntime lease is the sole host/currentness owner. */
export function getCurrentBundledConversationRuntimeHost(): BundledRealtimeProviderRuntimeHost | null {
  return currentRuntimeHost?.isCurrent() === true ? currentRuntimeHost.host : null;
}

export function createBundledConversationRuntimeHostLease(input: Readonly<{
  currentUiContext?: VoiceCurrentUiToolPort;
}> = {}) {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    initializeVoiceNativeWebRtcBootstrap();
  }
  const generation = acquireBundledConversationRuntimeGeneration();
  let retiringMachineSnapshot: ReturnType<typeof getVoiceConversationRuntimeSnapshot> | null = null;
  let currentUiContextSubscription: Readonly<{
    sessionId: string;
    unsubscribe: () => void;
  }> | null = null;
  const stopCurrentUiContextSubscription = (): void => {
    const subscription = currentUiContextSubscription;
    currentUiContextSubscription = null;
    subscription?.unsubscribe();
  };
  const startCurrentUiContextSubscription = (sessionId: string): void => {
    stopCurrentUiContextSubscription();
    const port = input.currentUiContext;
    if (!port) return;
    const automaticUpdateProjector = createCurrentUiContextAutomaticUpdateProjector();

    let unsubscribe: (() => void) | null = null;
    const subscription = Object.freeze({
      sessionId,
      unsubscribe: () => unsubscribe?.(),
    });
    currentUiContextSubscription = subscription;
    const publishCurrentSnapshot = (): void => {
      generation.runIfCurrent(() => {
        if (currentUiContextSubscription !== subscription) return;
        let snapshot = describeVoiceCurrentUi(port, port.readCurrentUiContext());
        if (snapshot?.session?.title) {
          const target = voiceConversationBindingResolver.resolveByControlSessionId({
            controlSessionId: sessionId,
            adapterId: getVoiceConversationRuntimeSnapshot().adapterId,
          })?.targetSessionAddress;
          if (target && !areSessionAddressesEqual(target, port.readCurrentSessionAddress?.())) {
            snapshot = { ...snapshot, session: { sessionId: snapshot.session.sessionId } };
          }
        }
        voiceHooks.onCurrentUiContextChanged(sessionId, snapshot, automaticUpdateProjector);
      });
    };
    const registeredUnsubscribe = port.subscribe(publishCurrentSnapshot);
    if (currentUiContextSubscription !== subscription) {
      registeredUnsubscribe();
      return;
    }
    unsubscribe = registeredUnsubscribe;
    // Subscription begins only once the realtime controller reports this
    // attempt connected, so the initial snapshot has an existing context sink.
    publishCurrentSnapshot();
  };
  // This is intentionally not another transcript owner or queue. A permit is
  // minted synchronously only while this host is current, then remains valid
  // only for the exact direct-media tail which already crossed provider input
  // admission. The canonical projector still owns attempt identity, ordering,
  // persistence, and release.
  const retiringDirectMediaTranscriptDrains = new WeakSet<object>();
  const admittedCanonicalTranscriptPersistenceEvents = new WeakMap<
    BundledAdmittedCanonicalTranscriptPersistenceEvent,
    NonNullable<ReturnType<typeof admitCanonicalVoiceTranscriptPersistenceEvent>>
  >();
  const hasRetiringDirectMediaTranscriptDrain = (
    drain: BundledRetiringDirectMediaTranscriptDrain | undefined,
  ): boolean => (
    drain !== undefined
    && retiringDirectMediaTranscriptDrains.has(drain as object)
  );
  const bindCurrentDirectMediaConversation = (input: Readonly<{
    adapterId: string;
    controlSessionId: string;
    conversationSessionAddress: SessionAddress;
    targetSessionAddress: SessionAddress | null;
  }>) => {
    if (!generation.isCurrent()) {
      return Object.freeze({ conversationSessionId: input.conversationSessionAddress.sessionId });
    }
    const bindingOwnership =
      createVoiceRuntimeAttemptBindingOwner() as BundledDirectMediaBindingOwnership;
    bindVoiceRuntimeAttemptBinding({
      owner: bindingOwnership,
      binding: {
        adapterId: input.adapterId,
        controlSessionId: input.controlSessionId,
        conversationSessionId: input.conversationSessionAddress.sessionId,
        conversationSessionAddress: input.conversationSessionAddress,
        lifetime: 'runtime_attempt',
        transcriptMode: 'synthetic',
        targetSessionAddress: input.targetSessionAddress,
        updatedAt: Date.now(),
      },
    });
    const conversation = {
      conversationSessionId: input.conversationSessionAddress.sessionId,
    } as Readonly<{
      conversationSessionId: string;
      bindingOwnership?: BundledDirectMediaBindingOwnership;
    }>;
    // Keep the ownership closure out of the observable direct-media result
    // shape. Runtime composition can read it, while consumers see the same
    // stable carrier contract and it cannot leak into persistence/telemetry.
    Object.defineProperty(conversation, 'bindingOwnership', {
      configurable: false,
      enumerable: false,
      value: bindingOwnership,
      writable: false,
    });
    return Object.freeze(conversation);
  };
  const canPersistProviderConversationState = (input: Readonly<{
    providerId: string;
    conversationSessionId: string;
  }>): boolean => {
    const binding = voiceSessionBindingStore.getState().getByConversationSessionId(
      input.conversationSessionId,
    );
    const persistedSessionAddress = normalizeSessionAddress(
      storage.getState().sessions[input.conversationSessionId]?.serverId,
      input.conversationSessionId,
    );
    return binding?.adapterId === input.providerId
      && areSessionAddressesEqual(binding.conversationSessionAddress, persistedSessionAddress);
  };
  const host: BundledRealtimeProviderRuntimeHost = Object.freeze({
    runtimeOccurrenceId: generation.runtimeLeaseId,
    globalVoiceSessionId: VOICE_AGENT_GLOBAL_SESSION_ID,
    isCurrentGeneration: () => generation.isCurrent(),
    runCurrentGenerationEffect(callback) {
      let ran = false;
      generation.runIfCurrent(() => {
        ran = true;
        callback();
      });
      return ran;
    },
    getSettings: () => storage.getState().settings,
    projectVoiceSettings(settings: unknown, providerId: string) {
      const rawVoice = readVoiceSettingsInput(settings);
      if (!rawVoice || typeof rawVoice !== 'object' || Array.isArray(rawVoice)) return null;
      const voice = voiceSettingsParse(rawVoice);
      return Object.freeze({
        providerId: voice.providerId,
        assistantLanguage: voice.assistantLanguage,
        welcome: voice.welcome,
        providerConfig: readVoiceProviderSettingsConfig(voice, providerId),
      });
    },
    getRealtimeClientToolDefinitions({ exposure, controlSessionId, adapterId }) {
      const readBinding = () => controlSessionId
        ? voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId, adapterId }) : null;
      const binding = readBinding();
      const enabledSpecs = resolveEnabledVoiceToolActionSpecsFromState(storage.getState());
      // An attached Agent session already owns cross-session, machine, server,
      // activity, and transcript discovery through its canonical tools. Its
      // realtime surface receives only the current-UI tools the Voice
      // disclosure policy above already authorized.
      const actionSpecs = exposure === 'current_ui_only'
        ? enabledSpecs.filter((spec) => isCurrentUiContextActionId(spec.id))
        : enabledSpecs.filter((spec) => isVoicePromptHotPathSpec(spec)
          || spec.id === ACTION_SPEC_SEARCH_ACTION_ID_V1 || spec.id === ACTION_SPEC_GET_ACTION_ID_V1);
      // A direct SDK callback has no response/call identity. It therefore
      // remains strictly read-only; effects use canonical `tool_calls` below.
      const directHandlers = createRealtimeReadOnlyClientTools({
        currentServerId: binding?.conversationSessionAddress.serverId,
        resolveCurrentSessionAddress: async () => {
          const liveBinding = readBinding();
          return liveBinding ? resolveToolSessionAddress({ binding: liveBinding }) : null;
        },
        ...(input.currentUiContext ? { currentUiContext: input.currentUiContext } : {}),
      });
      const definitions = actionSpecs.flatMap((spec) => {
        const name = String(spec.bindings?.voiceClientToolName ?? '').trim();
        const isReadOnly = isVoiceSdkSafeActionSpec(spec);
        const handler = directHandlers[name];
        if (!name || !hasRequiredVoiceCurrentUiPort(spec.id, input.currentUiContext)
          || (isReadOnly && typeof handler !== 'function')) return [];
        return [Object.freeze({
          name,
          description: describeActionForVoiceTool(spec),
          parameters: createRealtimeClientToolParameters(resolveActionCatalogSurfaceProjection(spec, 'voice').inputSchema),
          async execute(parameters: VoiceRealtimeJsonValue): Promise<VoiceRealtimeJsonValue> {
            if (!generation.isCurrent()) throw new Error('voice_runtime_generation_revoked');
            if (!isVoiceActionAvailableInState(storage.getState(), spec.id as ActionId)) {
              throw new Error('voice_action_unavailable');
            }
            if (!isReadOnly) throw directVoiceEffectExecutionUnavailable();
            if (typeof handler !== 'function') throw new Error('voice_read_tool_unavailable');
            const admitted = decodeVoiceToolInput(name, parameters);
            if (!admitted.ok) throw new Error('invalid_parameters');
            const raw = await handler(admitted.arguments);
            let value: unknown = raw;
            try {
              value = JSON.parse(raw);
            } catch {
              // A legacy handler may return a plain string. It remains a valid
              // JSON scalar after the host privacy boundary below.
            }
            const privacy = readVoicePrivacySettings(storage.getState().settings);
            return StrictJsonValueSchema.parse(projectVoiceToolResultsForDelivery([
              { t: admitted.toolName, args: admitted.arguments, result: value },
            ], privacy)[0]!.result);
          },
        })];
      });
      if (exposure !== 'current_ui_only') {
        definitions.push(Object.freeze({
          name: VOICE_ACTION_EXECUTE_TOOL_NAME,
          description: 'Execute a built-in Voice Action by actionId and input discovered with searchActionSpecs and getActionSpec. Returns {ok:true,result} or {ok:false,errorCode,error}. Contributed plugin Actions use invokeAction instead.',
          parameters: createRealtimeClientToolParameters(VoiceActionExecuteInputSchema),
          async execute(parameters: VoiceRealtimeJsonValue): Promise<VoiceRealtimeJsonValue> {
            if (!generation.isCurrent()) throw new Error('voice_runtime_generation_revoked');
            const admitted = decodeVoiceToolInput(VOICE_ACTION_EXECUTE_TOOL_NAME, parameters);
            if (!admitted.ok) throw new Error('invalid_parameters');
            const target = resolveVoiceActionExecution(admitted.arguments);
            if (!target) throw new Error('invalid_parameters');
            if (!isVoiceActionAvailableInState(storage.getState(), target.spec.id as ActionId)) {
              throw new Error('voice_action_unavailable');
            }
            if (!isVoiceSdkSafeActionSpec(target.spec)) throw directVoiceEffectExecutionUnavailable();
            const handler = directHandlers[target.toolName ?? VOICE_ACTION_EXECUTE_TOOL_NAME];
            if (!handler) throw new Error('voice_read_tool_unavailable');
            const value: unknown = JSON.parse(await handler(target.toolName ? target.input : admitted.arguments));
            const privacy = readVoicePrivacySettings(storage.getState().settings);
            const result = !target.toolName || (value && typeof value === 'object' && 'ok' in value && value.ok === false)
              ? value : { ok: true, result: value };
            return StrictJsonValueSchema.parse(projectVoiceToolResultsForDelivery([
              { t: VOICE_ACTION_EXECUTE_TOOL_NAME, args: admitted.arguments, result },
            ], privacy)[0]!.result);
          },
        }));
      }
      return Object.freeze(definitions);
    },
    createMachineError: createVoiceMachineError,
    machine: Object.freeze({
      transitionToAcquiringMic: (controlSessionId: string, adapterId: string, attemptId?: number) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.transitionToAcquiringMic({ controlSessionId, adapterId, attemptId })),
      transitionToConnecting: (controlSessionId: string, adapterId: string, attemptId?: number) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.transitionToConnecting({ controlSessionId, adapterId, attemptId })),
      setReconnecting: (
        controlSessionId: string,
        adapterId: string,
        reconnecting: boolean,
        attemptId?: number,
        retryAvailable?: boolean,
      ) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.setReconnecting({
          controlSessionId,
          adapterId,
          attemptId,
          reconnecting,
          retryAvailable,
        })),
      transitionToConnected: (controlSessionId: string, adapterId: string, attemptId?: number) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.transitionToConnected({ controlSessionId, adapterId, attemptId })),
      transitionToSpeaking: (controlSessionId: string, adapterId: string, attemptId?: number) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.transitionToSpeaking({ controlSessionId, adapterId, attemptId })),
      transitionToEnding: (controlSessionId: string, adapterId: string, attemptId?: number) =>
        generation.runIfCurrent(() => {
          voiceConversationRuntimeMachine.transitionToEnding({ controlSessionId, adapterId, attemptId });
          const snapshot = getVoiceConversationRuntimeSnapshot();
          retiringMachineSnapshot = snapshot.state === 'ending'
            && snapshot.controlSessionId === controlSessionId && snapshot.adapterId === adapterId
            ? snapshot : null;
        }),
      transitionToDisconnected: (controlSessionId: string, adapterId: string, error: unknown | null, attemptId?: number) => {
        // Replacement revokes new effects, but physical teardown must still
        // finish this exact ending snapshot. A new attempt's entry transition
        // changes it even when its controller reuses session and attempt ids.
        if (!generation.isCurrent() && getVoiceConversationRuntimeSnapshot() !== retiringMachineSnapshot) return;
        voiceConversationRuntimeMachine.transitionToDisconnected({
          controlSessionId,
          adapterId,
          attemptId,
          error: error as Parameters<typeof voiceConversationRuntimeMachine.transitionToDisconnected>[0]['error'],
        });
        retiringMachineSnapshot = null;
      },
      setError: (controlSessionId: string, adapterId: string, error: unknown, attemptId?: number) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.setError({
          controlSessionId,
          adapterId,
          attemptId,
          error: error as Parameters<typeof voiceConversationRuntimeMachine.setError>[0]['error'],
        })),
      setCaptureNotice: (controlSessionId: string, adapterId: string, notice: VoiceMachineError, attemptId: number) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.setCaptureNotice({ controlSessionId, adapterId, attemptId, notice })),
      setMuted: (controlSessionId: string, adapterId: string, attemptId: number, muted: boolean) =>
        generation.runIfCurrent(() => voiceConversationRuntimeMachine.setMuted({
          controlSessionId,
          adapterId,
          attemptId,
          micMuted: muted,
        })),
      getSnapshot: getVoiceConversationRuntimeSnapshot,
      projectSnapshot: (adapterId: string, snapshot: unknown) =>
        deriveLocalVoiceSessionSnapshot(
          adapterId,
          'realtime',
          snapshot as Parameters<typeof deriveLocalVoiceSessionSnapshot>[2],
        ),
      subscribe: (listener: () => void) => useVoiceConversationRuntimeStore.subscribe(() => {
        generation.runIfCurrent(listener);
      }),
    }),
    createConversationController: (input: Parameters<typeof createVoiceConversationController>[0]) =>
      createVoiceConversationController(input),
    createSdkHandleConnection: (input: Parameters<typeof createSdkHandleConnection>[0]) => {
      if (Platform.OS === 'ios' || Platform.OS === 'android') {
        requireVoiceNativeWebRtcBootstrap();
      }
      return createSdkHandleConnection(input);
    },
    createWebRtcConnection: createHostWebRtcConnection,
    createWebSocketPcmConnection,
    createWebSocketPcmMedia,
    createToolBarrier: ({ controlSessionId, adapterId, ...deps }) => {
      const readBinding = () => voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId, adapterId });
      const binding = readBinding();
      const serverId = binding?.conversationSessionAddress.serverId;
      return createDefaultRealtimeToolBarrier({
        ...deps,
        voiceSessionBinding: binding,
        async submitResults(responseId, results, signal) {
          await deps.submitResults(responseId, results, signal);
          if (signal.aborted || !generation.isCurrent()) return;
          for (const result of results) {
            if (result.status !== 'success') continue;
            const sessionId = readDeliveredAnswerSessionId(result.output);
            if (!sessionId) continue;
            const address = normalizeSessionAddress(resolvePreferredServerIdForSessionId(sessionId) ?? serverId, sessionId);
            if (address) voiceHooks.onSessionAnswerDelivered(address);
          }
        },
        resolveCurrentSessionAddress: async () => {
          const liveBinding = readBinding();
          return liveBinding ? resolveToolSessionAddress({ binding: liveBinding }) : null;
        },
        currentServerId: serverId,
        currentExecutionTarget: readAdmittedVoiceSessionExecutionTarget({ adapterId, controlSessionId, serverId }),
        ...(input.currentUiContext ? { currentUiContext: input.currentUiContext } : {}),
      });
    },
    getPlatform: () => {
      if (Platform.OS === 'ios' || Platform.OS === 'android') return Platform.OS;
      return 'web';
    },
    createMicSession: createRealtimeMicSession,
    openLevelWriter: (input: Parameters<typeof voiceRuntimeLevelStore.open>[0]) => voiceRuntimeLevelStore.open(input),
    ensureBound: (input: Readonly<{ adapterId: string; controlSessionId: string; requestedTargetSessionAddress: SessionAddress | null; signal?: AbortSignal;
      conversationSelection?: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection;
      onConversationSelection?: (selection: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection) => void }>) => {
      if (!generation.isCurrent()) throw new Error('voice_runtime_generation_revoked');
      return voiceSessionBindingManager.ensureBound({
        adapterId: input.adapterId,
        controlSessionId: input.controlSessionId,
        requestedTargetSessionId: input.requestedTargetSessionAddress?.sessionId ?? null,
        requestedTargetServerId: input.requestedTargetSessionAddress?.serverId ?? null,
        conversationSelection: input.conversationSelection,
        onConversationSelection: input.onConversationSelection,
        signal: input.signal,
      });
    },
    async acquireDirectMediaConversation(input: Readonly<{
      adapterId: string;
      controlSessionId: string;
      requestedTargetSessionAddress: SessionAddress | null;
      continuationSessionAddress?: SessionAddress;
      retiringTranscriptDrain?: BundledRetiringDirectMediaTranscriptDrain;
    }>) {
      if (
        !generation.isCurrent()
        && !hasRetiringDirectMediaTranscriptDrain(input.retiringTranscriptDrain)
      ) {
        throw new Error('voice_runtime_generation_revoked');
      }
      const requestedTargetSessionAddress = input.requestedTargetSessionAddress
        ? normalizeSessionAddress(
            input.requestedTargetSessionAddress.serverId,
            input.requestedTargetSessionAddress.sessionId,
          )
        : null;
      // What is said about a Session somebody else shared stays in the person's own Voice History.
      const targetCarrierAddress = resolveVoiceExecutionRoot(requestedTargetSessionAddress);
      const { continuationSessionAddress } = input;
      const exactCarrierAddress = continuationSessionAddress ?? targetCarrierAddress;
      if (continuationSessionAddress && (continuationSessionAddress.serverId !== getActiveServerAccountScope()?.serverId
        || (targetCarrierAddress && !areSessionAddressesEqual(continuationSessionAddress, targetCarrierAddress)))) {
        throw Object.assign(new Error('session_unavailable'), { code: 'session_unavailable' });
      }
      const ownsCarrier = (address: SessionAddress): boolean => {
        if (exactCarrierAddress && !areSessionAddressesEqual(address, exactCarrierAddress)) return false;
        if (targetCarrierAddress) return true;
        const session = storage.getState().sessions[address.sessionId];
        return isVoiceTranscriptHistorySession(session ? {
          active: session.active,
          metadata: readVoiceSessionOwnerMetadataFromState(storage.getState(), address),
        } : null);
      };
      const acquire = async () => {
        const existing = voiceSessionBindingStore.getState().getByControlSessionId(
          input.controlSessionId,
        );
        const existingConversation = existing
          ? storage.getState().sessions[existing.conversationSessionId] ?? null
          : null;
        const existingCarrierNeedsHydration = exactCarrierAddress !== null
          || (
            existingConversation?.encryptionMode !== 'plain'
            && existing !== null
            && sync.encryption?.getSessionEncryption(existing.conversationSessionId) == null
          );
        if (
          existing?.adapterId === input.adapterId
          && existing.lifetime === 'runtime_attempt'
          && (
            (existing.targetSessionAddress === null && requestedTargetSessionAddress === null)
            || areSessionAddressesEqual(existing.targetSessionAddress, requestedTargetSessionAddress)
          )
          && ownsCarrier(existing.conversationSessionAddress)
        ) {
          if (!existingCarrierNeedsHydration) {
            return bindCurrentDirectMediaConversation({
              adapterId: input.adapterId,
              controlSessionId: input.controlSessionId,
              conversationSessionAddress: existing.conversationSessionAddress,
              targetSessionAddress: requestedTargetSessionAddress,
            });
          }
          const existingConversationSessionId = existing.conversationSessionId;
          const hydrated = await sync.ensureSessionVisibleForMessageRoute(
            existingConversationSessionId,
            {
              forceRefresh: true,
              serverId: existing.conversationSessionAddress.serverId,
            },
          );
          if (
            hydrated.kind === 'available'
            && hydrated.sessionId === existingConversationSessionId
            && ownsCarrier(existing.conversationSessionAddress)
          ) {
            return bindCurrentDirectMediaConversation({
              adapterId: input.adapterId,
              controlSessionId: input.controlSessionId,
              conversationSessionAddress: existing.conversationSessionAddress,
              targetSessionAddress: requestedTargetSessionAddress,
            });
          }
          if (continuationSessionAddress) throw Object.assign(new Error('session_unavailable'), { code: 'session_unavailable' });
          if (targetCarrierAddress) {
            throw new Error(`Voice transcript target session ${targetCarrierAddress.sessionId} could not be hydrated`);
          }
        }
        const conversationSessionId = await resolveDirectMediaTranscriptSession({
          ensureTargetSession: async (sessionId) => {
            if (!exactCarrierAddress || exactCarrierAddress.sessionId !== sessionId) {
              throw new Error(`Voice transcript target session ${sessionId} has no exact address`);
            }
            const hydrated = await sync.ensureSessionVisibleForMessageRoute(sessionId, {
              forceRefresh: true,
              serverId: exactCarrierAddress.serverId,
            });
            if (hydrated.kind !== 'available' || hydrated.sessionId !== sessionId || !ownsCarrier(exactCarrierAddress)) {
              if (continuationSessionAddress) throw Object.assign(new Error('session_unavailable'), { code: 'session_unavailable' });
              throw new Error(`Voice transcript target session ${sessionId} could not be hydrated`);
            }
          },
          ensureHistorySession: async () => {
            const resolved = await sync.ensureHostedSystemSession({
              tag: VOICE_TRANSCRIPT_HISTORY_SYSTEM_SESSION_TAG,
              metadata: buildVoiceTranscriptHistorySessionMetadata(),
            });
            const session = storage.getState().sessions[resolved.sessionId] ?? null;
            if (!session || !isVoiceTranscriptHistorySession({
              active: session.active,
              metadata: readVoiceSessionOwnerMetadataFromState(
                storage.getState(),
                resolved.sessionId,
              ),
            })) {
              throw new Error('Voice transcript history session identity mismatch');
            }
            return resolved.sessionId;
          },
        }, { requestedTargetSessionId: exactCarrierAddress?.sessionId ?? null });
        const conversationSessionAddress = exactCarrierAddress
          ?? resolveSessionAddressFromLocalState(storage.getState(), conversationSessionId);
        if (!conversationSessionAddress) {
          throw new Error('voice_transcript_conversation_address_unavailable');
        }
        const isRetiringDirectMediaDrain = hasRetiringDirectMediaTranscriptDrain(
          input.retiringTranscriptDrain,
        );
        if (!generation.isCurrent() && !isRetiringDirectMediaDrain) {
          throw new Error('voice_runtime_generation_revoked');
        }
        // The replacement generation may already own this control slot. Its
        // binding and live UI/machine state are authoritative, so the retired
        // tail may use the resolved carrier only for canonical projection and
        // must never publish a new runtime binding.
        if (!generation.isCurrent()) {
          return Object.freeze({ conversationSessionId });
        }
        return bindCurrentDirectMediaConversation({
          adapterId: input.adapterId,
          controlSessionId: input.controlSessionId,
          conversationSessionAddress,
          targetSessionAddress: requestedTargetSessionAddress,
        });
      };
      return targetCarrierAddress
        ? await acquire()
        : await runVoiceTranscriptHistoryCarrierOperation(acquire);
    },
    captureRetiringDirectMediaTranscriptDrain() {
      if (!generation.isCurrent()) return null;
      const drain = Object.freeze({}) as unknown as BundledRetiringDirectMediaTranscriptDrain;
      retiringDirectMediaTranscriptDrains.add(drain as object);
      return drain;
    },
    releaseRetiringDirectMediaTranscriptDrain(
      drain: BundledRetiringDirectMediaTranscriptDrain,
    ) {
      retiringDirectMediaTranscriptDrains.delete(drain as object);
    },
    async releaseDirectMediaConversation(input: Readonly<{
      adapterId: string;
      controlSessionId: string;
      conversationSessionId: string;
      transcriptAttemptIdentity: string;
      retiringTranscriptDrain?: BundledRetiringDirectMediaTranscriptDrain;
      bindingOwnership?: BundledDirectMediaBindingOwnership;
    }>) {
      const isRetiringDirectMediaDrain = hasRetiringDirectMediaTranscriptDrain(
        input.retiringTranscriptDrain,
      );
      let released = false;
      try {
        released = await releaseCanonicalVoiceTranscriptConversation({
          conversationSessionId: input.conversationSessionId,
          attemptIdentity: input.transcriptAttemptIdentity,
        });
      } finally {
        if (isRetiringDirectMediaDrain && input.retiringTranscriptDrain) {
          retiringDirectMediaTranscriptDrains.delete(input.retiringTranscriptDrain as object);
        }
      }
      if (!released) return;
      // Canonical transcript release may complete after a replacement binds
      // the exact same carrier. This is an owner compare-and-unbind, never a
      // field/timestamp comparison: only the precise binding this attempt
      // installed may be removed, regardless of generation timing.
      if (!input.bindingOwnership) return;
      unbindVoiceRuntimeAttemptBindingIfOwned({
        conversationSessionId: input.conversationSessionId,
        owner: input.bindingOwnership,
      });
    },
    resolveConversationSessionId(controlSessionId: string, adapterId: string) {
      const binding = voiceConversationBindingResolver.resolveByControlSessionId({
        controlSessionId,
        adapterId,
      });
      if (!binding) return null;
      if (
        binding.lifetime === 'runtime_attempt'
        && binding.targetSessionAddress === null
      ) {
        const session = storage.getState().sessions[binding.conversationSessionId] ?? null;
        if (!isVoiceTranscriptHistorySession(session
          ? {
              active: session.active,
              metadata: readVoiceSessionOwnerMetadataFromState(
                storage.getState(),
                binding.conversationSessionId,
              ),
            }
          : null)) {
          return null;
        }
      }
      return binding.conversationSessionId;
    },
    canPersistProviderConversationState,
    async createAgentSessionRealtimeService(input: Readonly<{
      provider: ContributionRef;
      agent: ContributionRef;
      adapterId: string;
      controlSessionId: string;
      applicationAttemptId: string;
      signal: AbortSignal;
      onStarted: Parameters<typeof createAgentSessionRealtimeService>[0]['onStarted'];
    }>) {
      if (!generation.isCurrent()) return null;
      const binding = voiceConversationBindingResolver.resolveByControlSessionId({
          controlSessionId: input.controlSessionId,
          adapterId: input.adapterId,
        });
      const conversationSessionAddress = binding?.conversationSessionAddress ?? null;
      if (!conversationSessionAddress) return null;
      const isCandidate = await isCandidateAgentSession(conversationSessionAddress, input.agent, input.signal);
      const liveBinding = voiceConversationBindingResolver.resolveByControlSessionId({
          controlSessionId: input.controlSessionId,
          adapterId: input.adapterId,
        });
      if (
        !isCandidate
        || !generation.isCurrent()
        || input.signal.aborted
        || !areSessionAddressesEqual(
          liveBinding?.conversationSessionAddress,
          conversationSessionAddress,
        )
      ) return null;
      const boundApplicationAttemptId =
        `${input.applicationAttemptId}:${randomUUID()}`;
      return createAgentSessionRealtimeService({
        provider: input.provider,
        conversationSessionAddress,
        applicationAttemptId: boundApplicationAttemptId,
        signal: input.signal,
        onStarted: input.onStarted,
        sessionRpc: async ({ sessionAddress, method, payload, signal }) => {
          const isRetiredBoundCleanup =
            method === SESSION_RPC_METHODS.SESSION_AGENT_REALTIME_STOP
            && input.signal.aborted;
          if (
            signal.aborted
            || (!generation.isCurrent() && !isRetiredBoundCleanup)
          ) {
            throw new Error(AGENT_REALTIME_REQUEST_ABORTED_REJECTION);
          }
          return await sessionRpcWithServerScope({
            sessionId: sessionAddress.sessionId,
            serverId: sessionAddress.serverId,
            method,
            payload,
            signal,
            ...(method === SESSION_RPC_METHODS.SESSION_AGENT_REALTIME_WATCH
              ? { timeoutMs: null }
              : {}),
          });
        },
      });
    },
    async resolveAgentRealtimeVoiceConversationBinding(input: Readonly<{
      conversationSelection?: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection;
      onConversationSelection?: (selection: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection) => void;
      provider: ContributionRef;
      agent: ContributionRef;
      controlSessionId: string;
      requestedTargetSessionAddress: SessionAddress | null;
      settings: unknown;
      connectedServices?: ConnectedServiceBindingsV2;
      signal?: AbortSignal;
    }>) {
      const rootSessionAddress = resolveVoiceExecutionRoot(input.requestedTargetSessionAddress);
      return await resolveAgentRealtimeVoiceConversationBinding({
        ...input,
        // The Agent of a Session somebody else shared runs on their computer: the person's own speaks, as from Home.
        ...(input.requestedTargetSessionAddress && !rootSessionAddress ? { controlSessionId: VOICE_AGENT_GLOBAL_SESSION_ID } : {}),
        globalSessionId: VOICE_AGENT_GLOBAL_SESSION_ID,
        globalConversationServerId: rootSessionAddress?.serverId ?? getActiveServerSnapshot().serverId,
        inspect: async (inspection) => {
          const lifetime = mergeAbortSignals([input.signal, generation.signal]);
          try { return await inspectAgentRealtimeSession({ ...inspection, signal: lifetime.signal }); }
          finally { lifetime.dispose(); }
        },
        ensureGlobalConversation: async ({ agent }) => {
          const voice = voiceSettingsParse(
            input.settings && typeof input.settings === 'object'
              ? (input.settings as Readonly<{ voice?: unknown }>).voice
              : undefined,
          );
          const permissionIntent = readLocalConversationVoiceSettings(voice).agent.permissionIntent;
          if (!input.connectedServices) {
            throw Object.assign(
              new Error('voice_global_connected_service_binding_required'),
              { code: 'authentication_required' },
            );
          }
          return await ensureVoiceConversationSessionForVoiceHome({
            agentIdentity: agent,
            connectedServices: input.connectedServices,
            permissionIntent,
            // No exact resolved Codex runtime/version currently has provider-boundary
            // proof of first-turn model visibility after cold resume.
            coldResumeStartupInstructionsEffective: false,
          }, input.signal, input.conversationSelection, input.onConversationSelection);
        },
      });
    },
    async readProviderConversationState(input: Readonly<{ providerId: string; conversationSessionId: string }>) {
      if (!canPersistProviderConversationState(input)) return null;
      const session = storage.getState().sessions[input.conversationSessionId] ?? null;
      const metadata = session ? readSessionOwnerMetadataView(session) : null;
      const state = readVoiceProviderConversationMetadata(metadata, input.providerId);
      return state ? Object.freeze({
        conversationId: state.conversationId,
        updatedAt: state.updatedAt,
      }) : null;
    },
    async writeProviderConversationState(input: Readonly<{
      providerId: string;
      conversationSessionId: string;
      state: Readonly<{ conversationId: string }> | null;
    }>) {
      const session = storage.getState().sessions[input.conversationSessionId] ?? null;
      if (
        !canPersistProviderConversationState(input)
        && !(input.state === null && session)
      ) {
        throw new Error('voice_provider_conversation_persistence_unavailable');
      }
      await sync.patchSessionMetadataWithRetry(input.conversationSessionId, (metadata) =>
        writeVoiceProviderConversationMetadata(metadata, {
          providerId: input.providerId,
          state: input.state,
          updatedAt: Date.now(),
        }));
    },
    async forgetProviderConversationState(input: Readonly<{ providerId: string }>) {
      await runVoiceTranscriptHistoryCarrierOperation(async () => {
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('voice_provider_conversation_scope_unavailable');
        const authority = await captureServerRequestAuthorityForServerAccountScope({
          scope,
          activeRequest: (path, init) => apiSocket.request(path, init),
        });
        try {
        const conversationSessionId = await discoverVoiceHistorySession({
          lookupByTags: async (tags) => {
            const response = await authority.request('/v2/sessions/lookup-by-tags', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tags }),
            });
            if (!response.ok) {
              throw new Error('voice_provider_conversation_lookup_failed');
            }
            const parsed = SessionLookupByTagsResponseV2Schema.safeParse(await response.json());
            if (!parsed.success) {
              throw new Error('voice_provider_conversation_lookup_invalid');
            }
            return parsed.data.sessions;
          },
          hydrateSession: (sessionId) => sync.ensureSessionVisibleForMessageRoute(
            sessionId,
            { forceRefresh: true, authority },
          ),
          readHydratedSession: (sessionId) =>
            storage.getState().sessions[sessionId] ?? null,
        });
        if (!conversationSessionId) return;
        const currentScope = getActiveServerAccountScope();
        if (
          currentScope?.serverId !== scope.serverId
          || currentScope.accountId !== scope.accountId
        ) {
          throw new Error('voice_provider_conversation_scope_changed');
        }
        const fixedCarrierAttempt = getProviderConversationServiceFactory(
          host,
          input.providerId,
        ).createAttempt(conversationSessionId, {
          async writeForgottenState() {
            const writeScope = getActiveServerAccountScope();
            if (
              writeScope?.serverId !== scope.serverId
              || writeScope.accountId !== scope.accountId
            ) {
              throw new Error('voice_provider_conversation_scope_changed');
            }
            const session = storage.getState().sessions[conversationSessionId] ?? null;
            if (!session) {
              throw new Error('voice_provider_conversation_session_unavailable');
            }
            const metadata = readSessionOwnerMetadataView(session);
            if (!readVoiceProviderConversationMetadata(metadata, input.providerId)) return;
            await sync.patchSessionMetadataWithRetry(
              conversationSessionId,
              (currentMetadata) => writeVoiceProviderConversationMetadata(currentMetadata, {
                providerId: input.providerId,
                state: null,
                updatedAt: Date.now(),
              }),
              { serverId: scope.serverId },
            );
          },
        });
        await fixedCarrierAttempt.forget();
        } finally {
          await authority.release?.();
        }
      });
    },
    applyTargetSelection: async (input: Parameters<typeof applyVoiceSessionTargetSelection>[0]) => {
      const operation = generation.runIfCurrent(() => applyVoiceSessionTargetSelection(input));
      if (!operation) throw new Error('voice_runtime_generation_revoked');
      await operation;
    },
    acquireAudioMode: async (ownerId: string) => {
      if (!generation.isCurrent()) throw new Error('voice_runtime_generation_revoked');
      if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        return Object.freeze({ release: async () => {} });
      }
      const lease = await acquireVoiceBackgroundCallAudioMode(ownerId);
      return Object.freeze({
        async release() {
          await lease.release();
        },
      });
    },
    projectTranscript: ({
      conversationSessionId,
      event,
      source,
      retiringTranscriptDrain,
    }: Readonly<{
      conversationSessionId: string;
      event: Parameters<typeof projectCanonicalVoiceTranscriptEvent>[0]['event'];
      source?: Parameters<typeof projectCanonicalVoiceTranscriptEvent>[0]['source'];
      retiringTranscriptDrain?: BundledRetiringDirectMediaTranscriptDrain;
    }>) => {
      if (
        !generation.isCurrent()
        && !hasRetiringDirectMediaTranscriptDrain(retiringTranscriptDrain)
      ) {
        return null;
      }
      const result = projectCanonicalVoiceTranscriptEvent({
        conversationSessionId,
        event,
        ...(source ? { source } : {}),
      });
      const item = result?.item;
      if (!item?.final || item.role !== 'assistant') return null;
      return deriveCanonicalVoiceTranscriptEntryId({
        attemptIdentity: item.attemptIdentity,
        itemId: item.itemId,
        role: item.role,
      });
    },
    admitTranscriptPersistenceEvent: ({
      conversationSessionId,
      event,
      source,
    }: Parameters<BundledRealtimeProviderRuntimeHost['admitTranscriptPersistenceEvent']>[0]) => {
      if (!generation.isCurrent()) return null;
      const canonicalAdmission = admitCanonicalVoiceTranscriptPersistenceEvent({
        conversationSessionId,
        event,
        ...(source ? { source } : {}),
      });
      if (!canonicalAdmission) return null;
      const admission = Object.freeze({}) as BundledAdmittedCanonicalTranscriptPersistenceEvent;
      admittedCanonicalTranscriptPersistenceEvents.set(admission, canonicalAdmission);
      return admission;
    },
    commitAdmittedTranscriptPersistenceEvent: (
      admission: BundledAdmittedCanonicalTranscriptPersistenceEvent,
    ): string | null => {
      const canonicalAdmission = admittedCanonicalTranscriptPersistenceEvents.get(admission);
      if (!canonicalAdmission) return null;
      admittedCanonicalTranscriptPersistenceEvents.delete(admission);
      return commitAdmittedCanonicalVoiceTranscriptPersistenceEvent(canonicalAdmission);
    },
    releaseAdmittedTranscriptPersistenceEvent: (
      admission: BundledAdmittedCanonicalTranscriptPersistenceEvent,
    ): boolean => {
      const canonicalAdmission = admittedCanonicalTranscriptPersistenceEvents.get(admission);
      if (!canonicalAdmission) return false;
      admittedCanonicalTranscriptPersistenceEvents.delete(admission);
      return releaseAdmittedCanonicalVoiceTranscriptPersistenceEvent(canonicalAdmission);
    },
    settleTranscriptPersistence: async ({
      conversationSessionId,
      attemptIdentity,
      retiringTranscriptDrain,
    }: Readonly<{
      conversationSessionId: string;
      attemptIdentity: string;
      retiringTranscriptDrain?: BundledRetiringDirectMediaTranscriptDrain;
    }>) => {
      if (
        !generation.isCurrent()
        && !hasRetiringDirectMediaTranscriptDrain(retiringTranscriptDrain)
      ) return;
      await settleAdmittedCanonicalVoiceTranscriptPersistence({
        conversationSessionId,
        attemptIdentity,
      });
    },
    beginTranscriptAttempt: ({
      conversationSessionId,
      retiringTranscriptDrain,
    }: Readonly<{
      conversationSessionId: string;
      retiringTranscriptDrain?: BundledRetiringDirectMediaTranscriptDrain;
    }>) => {
      if (
        !generation.isCurrent()
        && !hasRetiringDirectMediaTranscriptDrain(retiringTranscriptDrain)
      ) return null;
      return beginCanonicalVoiceTranscriptAttempt({ conversationSessionId });
    },
    presentHostedLeaseNotice(input: Readonly<{
      controlSessionId: string;
      attemptId: number;
      providerId: string;
      phase: 'started' | 'expiring' | 'expired';
      remainingMs: number;
      reservedSeconds?: number;
    }>) {
      generation.runIfCurrent(() => {
        if (input.phase === 'expiring' && input.remainingMs > 0) {
          voiceConversationRuntimeMachine.setHostedLeaseWarning({
            controlSessionId: input.controlSessionId,
            adapterId: input.providerId,
            attemptId: input.attemptId,
            minutes: Math.ceil(input.remainingMs / 60_000),
          });
        }
        const conversationSessionId = voiceConversationBindingResolver.resolveByControlSessionId({
          controlSessionId: input.controlSessionId,
          adapterId: input.providerId,
        })?.conversationSessionId ?? null;
        if (!conversationSessionId) return;
        const text = input.phase === 'started'
          ? t('errors.voiceSessionLimitStarted', { duration: formatHostedLeaseDuration(
              input.reservedSeconds === undefined ? input.remainingMs : input.reservedSeconds * 1_000,
            ) })
          : input.phase === 'expiring'
            ? t('errors.voiceSessionLimitExpiring', { duration: formatHostedLeaseDuration(input.remainingMs) })
            : t('errors.voiceSessionLimitExpired');
        // This device's notes stand after everything that was said, so the calls of one conversation share the line with their limit.
        appendVoiceConversationNoteText({ conversationSessionId, text,
          ...(input.phase === 'started' ? { localId: `voice-limit:${conversationSessionId}:${text}` } : {}) });
      });
    },
    presentAttemptDiagnostic: (input: Parameters<typeof presentVoiceProviderAttemptDiagnostic>[0]) => {
      generation.runIfCurrent(() => presentVoiceProviderAttemptDiagnostic(input));
    },
    clearAttemptStatus: (controlSessionId: string) => {
      generation.runIfCurrent(() => voiceOutputStatusStore.clearAttemptForSession(controlSessionId));
    },
    voiceHooks: Object.freeze({
      onStarted: (sessionId: string, scope: VoiceHostAuthoredContextScope) => generation.runIfCurrent(
        () => voiceHooks.onVoiceStarted(sessionId, scope),
      ) ?? '',
      onConnected: (sessionId: string) => {
        generation.runIfCurrent(() => startCurrentUiContextSubscription(sessionId));
      },
      onStopped: () => {
        stopCurrentUiContextSubscription();
        generation.runIfCurrent(() => voiceHooks.onVoiceStopped());
      },
    }),
  });
  const current = Object.freeze({ host, isCurrent: generation.isCurrent });
  currentRuntimeHost = current;
  return Object.freeze({
    host,
    revoke() {
      stopCurrentUiContextSubscription();
      generation.revoke();
      if (currentRuntimeHost === current) currentRuntimeHost = null;
    },
  });
}

export type BundledConversationRuntimeHost = ReturnType<typeof createBundledConversationRuntimeHostLease>['host'];
