import { create } from 'zustand';

import { randomUUID } from '@/platform/randomUUID';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import type { VoiceSessionSnapshot } from './types';
import { getVoiceSessionLifecycleController } from './voiceSessionLifecycleControllerStore';
import { getVoiceAdapterRegistry } from './voiceAdapterRegistry';
import { registerVoiceVisualFeature, type VoiceVisualFeatureRegistration } from '../visual/registerVoiceVisualFeature';
import { normalizeNonEmptyString } from '@/voice/shared/normalizeNonEmptyString';
import type { VoiceSessionBinding } from '@/voice/binding/voiceConversationBindingTypes';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import { areSessionAddressesEqual } from '@/sync/domains/session/sessionAddress';
import type { VoiceContinuationProvenance } from '@/voice/transcript/voiceTranscriptNoteMeta';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { areServerAccountScopesEqual } from '@/sync/domains/scope/serverAccountScope';
import type { VoiceConversationScopeMetadata } from '@/voice/persistence/voiceConversationScopeMetadata';
import type { VoiceIdleTarget } from '@/voice/runtime/voiceTargetStore';
import { createSpokenActionConfirmation, type SpokenActionConfirmation } from '@/voice/tools/spokenActionConfirmation';
import { resolveRetainedVoiceTarget } from '@/voice/binding/resolveRetainedVoiceTarget';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import type { SessionExecutionTargetV1 } from '@happier-dev/protocol/sessions/creation/sessionExecutionTargetV1';

type VoiceSessionConversationContext = Readonly<{
  accountScope: ServerAccountScope;
  /** The admitted coding target exists even when there is no hidden conversation binding. */
  targetSessionAddress?: SessionAddress | null;
  conversationScope: VoiceConversationScopeMetadata | null;
}>;

type VoiceSessionState = VoiceSessionSnapshot & {
  setSnapshot: (snapshot: VoiceSessionSnapshot) => void;
};

const DEFAULT_SNAPSHOT: VoiceSessionSnapshot = {
  adapterId: null,
  sessionId: null,
  status: 'disconnected',
  mode: 'idle',
  canStop: false,
};

let cachedCanonicalSnapshot: VoiceSessionSnapshot = DEFAULT_SNAPSHOT;
let runtimePreparation: VoiceSessionSnapshot | null = null;
let activeAttemptId: string | null = null;
let activeAttemptLifetime: AbortController | null = null;
let registeredVisualFeature: Promise<VoiceVisualFeatureRegistration | null> | null = null;
let spokenActionConfirmation: SpokenActionConfirmation | null = null;
let presentedAttemptId: string | null = null;
let activeAttemptStartedAt: number | null = null;
let lastAttemptSnapshot: VoiceSessionSnapshot = DEFAULT_SNAPSHOT;
let activeAttemptBinding: VoiceSessionBinding | null = null;
let activeAttemptConversationContext: VoiceSessionConversationContext | null = null;
let requestedEndReason: VoiceSessionEndReason | null = null;
/** The live attempt that connected to a conversation last voiced on another device (continuation arrival). */
let arrivedAttemptId: string | null = null;
let firstSuccessAttempt: Readonly<{ attemptId: string; lifetime: ServerAccountScopeLifetime }> | null = null;
const NO_INPUT_IDS: readonly string[] = Object.freeze([]);
let firstSuccessInputs: Readonly<{ attemptId: string; lifetime: ServerAccountScopeLifetime; ids: readonly string[] }> | null = null;

export type VoiceSessionEndReason = Readonly<
  | { kind: 'disconnected' }
  | { kind: 'stopped' }
  | { kind: 'continued_elsewhere'; continuation: VoiceContinuationProvenance }
>;

/**
 * The attempt that last ended cleanly — the lifecycle's own active → disconnected transition, never a
 * failure (that is the error state) and never inferred from time. Presence shows "Voice ended" from
 * this one fact until the next attempt starts or the person dismisses it; it is not persisted.
 */
export type VoiceSessionEndedAttempt = Readonly<{
  attemptId?: string | null;
  sessionId: string | null;
  adapterId: string | null;
  startedAt: number | null;
  endedAt: number;
  reason: VoiceSessionEndReason;
  conversationSessionAddress: SessionAddress | null;
  targetSessionAddress: SessionAddress | null;
  transcriptMode: VoiceSessionBinding['transcriptMode'] | null;
  lifetime?: VoiceSessionBinding['lifetime'];
  accountScope: ServerAccountScope | null;
  conversationScope: VoiceConversationScopeMetadata | null;
}>;
let endedAttempt: VoiceSessionEndedAttempt | null = null;
const endedAttemptListeners = new Set<() => void>();

function setEndedAttempt(next: VoiceSessionEndedAttempt | null): void {
  if (next === endedAttempt) return;
  endedAttempt = next;
  for (const listener of endedAttemptListeners) listener();
}

function isAttemptActive(snapshot: VoiceSessionSnapshot): boolean {
  return snapshot.status === 'connecting' || snapshot.status === 'connected';
}

/** A terminal failure can be acknowledged; live and starting attempts must be ended instead. */
export function canDismissVoiceSessionFailedAttempt(snapshot: VoiceSessionSnapshot): boolean {
  return Boolean(snapshot.adapterId)
    && snapshot.canStop === false
    && (snapshot.status === 'error' || (snapshot.status === 'disconnected'
      && Boolean(snapshot.errorCode || snapshot.errorPresentation)));
}

function reconcileAttemptId(snapshot: VoiceSessionSnapshot, binding?: VoiceSessionBinding | null, context?: VoiceSessionConversationContext | null, continuingStart = false): void {
  const active = isAttemptActive(snapshot);
  const previousActive = isAttemptActive(lastAttemptSnapshot);
  const sessionChanged = !continuingStart && active
    && previousActive
    && (snapshot.sessionId !== lastAttemptSnapshot.sessionId || snapshot.adapterId !== lastAttemptSnapshot.adapterId);
  if (active && (!previousActive || sessionChanged)) {
    activeAttemptLifetime?.abort();
    activeAttemptLifetime = new AbortController();
    registeredVisualFeature = null;
    spokenActionConfirmation?.clear();
    spokenActionConfirmation = createSpokenActionConfirmation();
    activeAttemptId = `voice-attempt:${randomUUID()}`;
    presentedAttemptId = activeAttemptId;
    activeAttemptStartedAt = Date.now();
    activeAttemptBinding = null;
    activeAttemptConversationContext = null;
    requestedEndReason = null;
    arrivedAttemptId = null;
    firstSuccessAttempt = null;
    firstSuccessInputs = null;
    setEndedAttempt(null);
  } else if (!active) {
    activeAttemptLifetime?.abort();
    activeAttemptLifetime = null;
    registeredVisualFeature = null;
    spokenActionConfirmation?.clear();
    spokenActionConfirmation = null;
    arrivedAttemptId = null;
    if (previousActive) {
      setEndedAttempt(snapshot.status === 'disconnected' && !snapshot.errorCode && !snapshot.errorPresentation
        ? Object.freeze({
          attemptId: activeAttemptId,
          sessionId: lastAttemptSnapshot.sessionId,
          adapterId: lastAttemptSnapshot.adapterId,
          startedAt: activeAttemptStartedAt,
          endedAt: Date.now(),
          reason: requestedEndReason ?? ({ kind: 'disconnected' } satisfies VoiceSessionEndReason),
          conversationSessionAddress: activeAttemptBinding?.conversationSessionAddress ?? null,
          // A continued carrier's admitted binding owns its effective coding target, including null for Voice home.
          targetSessionAddress: activeAttemptBinding
            ? activeAttemptBinding.targetSessionAddress
            : activeAttemptConversationContext?.targetSessionAddress ?? null,
          transcriptMode: activeAttemptBinding?.transcriptMode ?? null,
          ...(activeAttemptBinding?.lifetime ? { lifetime: activeAttemptBinding.lifetime } : {}),
          accountScope: activeAttemptConversationContext?.accountScope ?? null,
          conversationScope: activeAttemptConversationContext?.conversationScope ?? null,
        })
        : null);
    }
    activeAttemptId = null;
    activeAttemptStartedAt = null;
    if (!canDismissVoiceSessionFailedAttempt(snapshot)) {
      activeAttemptBinding = null;
      activeAttemptConversationContext = null;
    }
    requestedEndReason = null;
    if (!canDismissVoiceSessionFailedAttempt(snapshot) && endedAttempt === null) presentedAttemptId = null;
    if (canDismissVoiceSessionFailedAttempt(snapshot) && (presentedAttemptId === null
      || (!previousActive && (!canDismissVoiceSessionFailedAttempt(lastAttemptSnapshot)
        || snapshot.adapterId !== lastAttemptSnapshot.adapterId || snapshot.sessionId !== lastAttemptSnapshot.sessionId)))) {
      setEndedAttempt(null);
      presentedAttemptId = `voice-attempt:${randomUUID()}`;
    }
  }
  const admittedHome = activeAttemptConversationContext?.accountScope.serverId ?? context?.accountScope.serverId;
  if (active && binding?.adapterId === snapshot.adapterId && binding.controlSessionId === snapshot.sessionId
    && (!admittedHome || binding.conversationSessionAddress.serverId === admittedHome)) {
    if (!areSessionAddressesEqual(activeAttemptBinding?.conversationSessionAddress, binding.conversationSessionAddress)) {
      if (activeAttemptConversationContext) activeAttemptConversationContext = { ...activeAttemptConversationContext, conversationScope: null };
    }
    activeAttemptBinding = binding;
  }
  const contextHome = context?.targetSessionAddress?.serverId ?? activeAttemptBinding?.conversationSessionAddress.serverId
    ?? context?.accountScope.serverId;
  if (active && context && context.accountScope.serverId === contextHome) {
    // Admission owns target and Account; a later route/profile publication cannot relabel them.
    if (!activeAttemptConversationContext) activeAttemptConversationContext = context;
    else if (activeAttemptBinding && areServerAccountScopesEqual(activeAttemptConversationContext.accountScope, context.accountScope)) {
      activeAttemptConversationContext = { ...activeAttemptConversationContext, conversationScope: context.conversationScope };
    }
  }
  lastAttemptSnapshot = snapshot;
}

const SNAPSHOT_FIELDS = {
  adapterId: true,
  sessionId: true,
  status: true,
  mode: true,
  canStop: true,
  canCommitInput: true,
  inputEndsOnSilence: true,
  inputToComposer: true,
  canHoldToTalk: true,
  micMuted: true,
  inputHeld: true,
  errorCode: true,
  hostedQuotaRecovery: true,
  errorMessage: true,
  errorProviderMessage: true,
  errorProviderError: true,
  errorUsageLimit: true,
  errorFailureCause: true,
  errorEffectAttempted: true,
  errorConnectedServiceDiagnostic: true,
  errorRecoveryAction: true,
  errorPresentation: true,
  presentationState: true,
  reconnectRetryAvailable: true,
  inputDeviceLabel: true,
  inUseVoice: true,
  hostedLeaseWarningMinutes: true,
  preparedInstructionsFor: true,
  silentSince: true,
  agentRuntime: true,
  recoveryTarget: true,
} satisfies Record<keyof VoiceSessionSnapshot, true>;
const SNAPSHOT_KEYS = Object.keys(SNAPSHOT_FIELDS) as Array<keyof VoiceSessionSnapshot>;

export function isVoiceSessionSnapshotEqual(a: VoiceSessionSnapshot, b: VoiceSessionSnapshot): boolean {
  return SNAPSHOT_KEYS.every((key) => a[key] === b[key]);
}

function isDefaultSnapshot(snapshot: VoiceSessionSnapshot): boolean {
  return isVoiceSessionSnapshotEqual(snapshot, DEFAULT_SNAPSHOT);
}

function normalizeVoiceSessionSnapshot(snapshot: VoiceSessionSnapshot): VoiceSessionSnapshot {
  return {
    ...snapshot,
    adapterId: normalizeNonEmptyString(snapshot.adapterId),
    sessionId: normalizeNonEmptyString(snapshot.sessionId),
    // Zustand merges snapshots: omitted capability facts must retire with their owner.
    canCommitInput: snapshot.canCommitInput,
    inputEndsOnSilence: snapshot.inputEndsOnSilence,
    inputToComposer: snapshot.inputToComposer,
    canHoldToTalk: snapshot.canHoldToTalk,
    micMuted: snapshot.micMuted === true ? true : undefined,
    inputHeld: snapshot.inputHeld === true ? true : undefined,
    // Ensure optional error fields clear when omitted from a later snapshot.
    hostedQuotaRecovery: snapshot.hostedQuotaRecovery,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    errorProviderMessage: snapshot.errorProviderMessage,
    errorProviderError: snapshot.errorProviderError,
    errorUsageLimit: snapshot.errorUsageLimit,
    errorFailureCause: snapshot.errorFailureCause,
    errorEffectAttempted: snapshot.errorEffectAttempted,
    errorConnectedServiceDiagnostic: snapshot.errorConnectedServiceDiagnostic,
    errorRecoveryAction: snapshot.errorRecoveryAction,
    errorPresentation: snapshot.errorPresentation,
    presentationState: snapshot.presentationState,
    reconnectRetryAvailable: snapshot.reconnectRetryAvailable,
    inputDeviceLabel: snapshot.inputDeviceLabel,
    inUseVoice: snapshot.status === 'connected' ? snapshot.inUseVoice : undefined,
    hostedLeaseWarningMinutes: snapshot.status === 'connected' ? snapshot.hostedLeaseWarningMinutes : undefined,
    preparedInstructionsFor: snapshot.status === 'connected' ? snapshot.preparedInstructionsFor : undefined,
    silentSince: snapshot.status === 'connected' ? snapshot.silentSince : undefined,
    agentRuntime: snapshot.status === 'connected' || snapshot.status === 'connecting' ? snapshot.agentRuntime : undefined,
    recoveryTarget: snapshot.recoveryTarget,
  };
}

function readPublishedSnapshot(): VoiceSessionSnapshot {
  const { setSnapshot: _ignore, ...snapshot } = useVoiceSessionStore.getState();
  return snapshot;
}

function finalizeCanonicalSnapshot(nextSnapshot: VoiceSessionSnapshot): VoiceSessionSnapshot {
  if (isVoiceSessionSnapshotEqual(cachedCanonicalSnapshot, nextSnapshot)) {
    return cachedCanonicalSnapshot;
  }
  cachedCanonicalSnapshot = nextSnapshot;
  return nextSnapshot;
}

export const useVoiceSessionStore = create<VoiceSessionState>((set) => ({
  ...DEFAULT_SNAPSHOT,
  setSnapshot: (snapshot) =>
    set((state) => {
      // All writers normalize once before admission to this publication store.
      const nextSnapshot = snapshot;
      if (isVoiceSessionSnapshotEqual(state, nextSnapshot)) {
        return state;
      }
      return nextSnapshot;
    }),
}));

export function getVoiceSessionSnapshot(): VoiceSessionSnapshot {
  if (runtimePreparation) return finalizeCanonicalSnapshot(runtimePreparation);
  const lifecycleSnapshot = getVoiceSessionLifecycleController()?.getSnapshot();
  if (lifecycleSnapshot) {
    return finalizeCanonicalSnapshot(lifecycleSnapshot);
  }

  const publishedSnapshot = readPublishedSnapshot();
  if (!isDefaultSnapshot(publishedSnapshot)) {
    return finalizeCanonicalSnapshot(publishedSnapshot);
  }

  return finalizeCanonicalSnapshot(DEFAULT_SNAPSHOT);
}

/** Read the Start-admitted Machine for this exact attempt and Home, never a later preference. */
export function readAdmittedVoiceSessionExecutionTarget(input: Readonly<{
  adapterId: string;
  controlSessionId: string;
  serverId: string | null | undefined;
}>): SessionExecutionTargetV1 | null {
  const snapshot = getVoiceSessionSnapshot();
  const target = snapshot.recoveryTarget;
  if (snapshot.adapterId !== input.adapterId || snapshot.sessionId !== input.controlSessionId
    || !target || !input.serverId || !areServerProfileIdentifiersEquivalent(target.serverId, input.serverId)) return null;
  return { serverId: target.serverId, machineId: target.machineId };
}

export function setVoiceSessionSnapshot(snapshot: VoiceSessionSnapshot, binding?: VoiceSessionBinding | null, context?: VoiceSessionConversationContext | null): void {
  // Mounting the executable owner must not hide the first Start behind its initial idle snapshot.
  if (runtimePreparation) return;
  const normalized = normalizeVoiceSessionSnapshot(snapshot);
  reconcileAttemptId(normalized, binding, context);
  useVoiceSessionStore.getState().setSnapshot(normalized);
}

/** Preparation is the beginning of this same attempt, before its lazy owner can publish. */
export function beginVoiceSessionRuntimePreparation(snapshot: VoiceSessionSnapshot, context: VoiceSessionConversationContext | null): Readonly<{
  visualFeature: ReturnType<typeof getRegisteredVoiceVisualFeature>;
  adopt: (snapshot: VoiceSessionSnapshot) => void;
  dispose: (failure?: VoiceSessionSnapshot) => void;
}> {
  const preparation = normalizeVoiceSessionSnapshot(snapshot);
  runtimePreparation = preparation;
  reconcileAttemptId(preparation, null, context);
  const attemptId = activeAttemptId;
  useVoiceSessionStore.getState().setSnapshot(preparation);
  return {
    get visualFeature() {
      return getRegisteredVoiceVisualFeature(attemptId);
    },
    adopt: (snapshot: VoiceSessionSnapshot) => {
      if (runtimePreparation !== preparation) return;
      runtimePreparation = null;
      const normalized = normalizeVoiceSessionSnapshot(snapshot);
      reconcileAttemptId(normalized, null, context, normalized.adapterId === preparation.adapterId);
      useVoiceSessionStore.getState().setSnapshot(normalized);
    },
    dispose: (failure?: VoiceSessionSnapshot) => {
      if (runtimePreparation !== preparation) return;
      runtimePreparation = null;
      setVoiceSessionSnapshot(failure ?? DEFAULT_SNAPSHOT);
    },
  };
}

/** Only the canonical End command can annotate the existing active attempt; this never ends it. */
export function recordVoiceSessionEndReason(adapterId: string, controlSessionId: string, reason: VoiceSessionEndReason | null): void {
  if (!isAttemptActive(lastAttemptSnapshot) || lastAttemptSnapshot.adapterId !== adapterId
    || lastAttemptSnapshot.sessionId !== controlSessionId) return;
  if (reason?.kind === 'continued_elsewhere'
    && !areSessionAddressesEqual(reason.continuation.conversation, activeAttemptBinding?.conversationSessionAddress)) return;
  requestedEndReason = reason;
}

/** Marks the exact live attempt as a continuation arrival; a terminal or different attempt is ignored. */
export function recordVoiceSessionArrival(adapterId: string, controlSessionId: string): void {
  if (!activeAttemptId || !isAttemptActive(lastAttemptSnapshot) || lastAttemptSnapshot.adapterId !== adapterId
    || lastAttemptSnapshot.sessionId !== controlSessionId || arrivedAttemptId === activeAttemptId) return;
  arrivedAttemptId = activeAttemptId;
  for (const listener of endedAttemptListeners) listener();
}

export function getVoiceSessionArrivedAttemptId(): string | null {
  return arrivedAttemptId;
}

/** The runtime publishes only the genuine completed-attempt fact, never transcript rows to controls. */
export function recordVoiceSessionFirstSuccess(attemptId: string, lifetime: ServerAccountScopeLifetime): void {
  if (attemptId !== presentedAttemptId || !lifetime.isCurrent()
    || (attemptId !== activeAttemptId && attemptId !== endedAttempt?.attemptId)
    || firstSuccessAttempt?.attemptId === attemptId) return;
  firstSuccessAttempt = { attemptId, lifetime };
  firstSuccessInputs = null;
  for (const listener of endedAttemptListeners) listener();
}

export function clearVoiceSessionFirstSuccess(): void {
  if (!firstSuccessAttempt && !firstSuccessInputs) return;
  firstSuccessAttempt = null;
  firstSuccessInputs = null;
  for (const listener of endedAttemptListeners) listener();
}

export function clearVoiceSessionFirstSuccessInputs(): void {
  if (!firstSuccessInputs) return;
  firstSuccessInputs = null;
  for (const listener of endedAttemptListeners) listener();
}

/** The durable input producer reports acceptance for its captured attempt, including settlement just after End. */
export function recordVoiceSessionFirstSuccessInput(input: Readonly<{
  attemptId: string; lifetime: ServerAccountScopeLifetime; conversationSessionId: string; localId: string;
}>): void {
  const conversation = activeAttemptBinding?.conversationSessionAddress ?? endedAttempt?.conversationSessionAddress;
  if (input.attemptId !== presentedAttemptId || !input.lifetime.isCurrent()
    || firstSuccessAttempt?.attemptId === input.attemptId
    || (input.attemptId !== activeAttemptId && input.attemptId !== endedAttempt?.attemptId)
    || conversation?.sessionId !== input.conversationSessionId || conversation.serverId !== input.lifetime.scope.serverId) return;
  const previous = firstSuccessInputs?.attemptId === input.attemptId && firstSuccessInputs.lifetime === input.lifetime
    ? firstSuccessInputs.ids : NO_INPUT_IDS;
  if (previous.includes(input.localId)) return;
  firstSuccessInputs = { attemptId: input.attemptId, lifetime: input.lifetime, ids: [...previous, input.localId] };
  for (const listener of endedAttemptListeners) listener();
}

export function getVoiceSessionFirstSuccessInputIds(): readonly string[] {
  return firstSuccessInputs?.attemptId === presentedAttemptId && firstSuccessInputs.lifetime.isCurrent()
    ? firstSuccessInputs.ids : NO_INPUT_IDS;
}

export function getVoiceSessionFirstSuccessAttemptId(): string | null {
  return firstSuccessAttempt?.attemptId === presentedAttemptId && firstSuccessAttempt.lifetime.isCurrent()
    ? firstSuccessAttempt.attemptId : null;
}

export function getVoiceSessionAttemptId(): string | null {
  return activeAttemptId;
}

/** The call this Account can show something to. What it shares belongs to the call, whichever Session Voice works with. */
export function getGlobalVoiceVisualAttemptId(scope: ServerAccountScope | null): string | null {
  const { adapterId, sessionId } = lastAttemptSnapshot;
  const adapter = adapterId ? getVoiceAdapterRegistry().get(adapterId) : null;
  if (adapter?.conversationTargeting === 'bound_conversation'
    || (adapter?.engineKind === 'local' && sessionId !== VOICE_AGENT_GLOBAL_SESSION_ID
      && !getLocalVoiceVisualSessionAddress())) return null;
  return !scope || lastAttemptSnapshot.status !== 'connected' || activeAttemptLifetime?.signal.aborted
    || !areServerAccountScopesEqual(activeAttemptConversationContext?.accountScope, scope) ? null : activeAttemptId;
}

/** A direct Local call sends to the qualified Session selected when the call started. */
export function getLocalVoiceVisualSessionAddress(): SessionAddress | null {
  const { adapterId, sessionId, status } = lastAttemptSnapshot;
  const target = activeAttemptConversationContext?.targetSessionAddress;
  const adapter = adapterId ? getVoiceAdapterRegistry().get(adapterId) : null;
  return status === 'connected' && !activeAttemptLifetime?.signal.aborted
    && adapter?.engineKind === 'local' && adapter.conversationTargeting !== 'bound_conversation'
    && sessionId !== VOICE_AGENT_GLOBAL_SESSION_ID && target?.sessionId === sessionId ? target : null;
}

export function readMountedLocalVoiceVisualFeature() {
  const address = getLocalVoiceVisualSessionAddress();
  const scope = activeAttemptConversationContext?.accountScope;
  return address && scope && registeredVisualFeature ? { address, scope, registration: registeredVisualFeature } : null;
}

/** Read the turn's image recipient for a share question. Hosted adapters also support visual composer turns. */
export function readVoiceSharePictureDelivery(): Readonly<{ destination?: string; seesPictures: boolean }> {
  const { adapterId, sessionId } = lastAttemptSnapshot;
  const adapter = adapterId && sessionId ? getVoiceAdapterRegistry().get(adapterId) : null;
  const destination = sessionId ? adapter?.readSpokenPictureDestination?.(sessionId) : undefined;
  const visual = sessionId ? adapter?.resolveVisualTurn?.(sessionId) : null;
  return { destination, seesPictures: !!(destination || visual?.nativeDestination || visual?.helper) };
}

export function canVoiceSeePictures(): boolean {
  return readVoiceSharePictureDelivery().seesPictures;
}

/** Surfaces preparing work for this attempt share its optional registration. */
export function getRegisteredVoiceVisualFeature(expectedAttemptId = activeAttemptId): typeof registeredVisualFeature {
  const attemptId = activeAttemptId;
  const lifetime = activeAttemptLifetime;
  if (!attemptId || attemptId !== expectedAttemptId || !lifetime || lifetime.signal.aborted) return null;
  return registeredVisualFeature ??= registerVoiceVisualFeature({
    attemptId,
    signal: lifetime.signal,
    readAccountScope: () => lifetime.signal.aborted ? null : activeAttemptConversationContext?.accountScope ?? null,
    interruptReply: () => {
      if (lifetime.signal.aborted || activeAttemptId !== attemptId) return;
      const { adapterId, sessionId, mode } = lastAttemptSnapshot;
      if (!adapterId || !sessionId || (mode !== 'thinking' && mode !== 'speaking')) return;
      const adapter = getVoiceAdapterRegistry().get(adapterId);
      if (adapter) fireAndForget(adapter.interrupt({ sessionId, replyOnly: true }), { tag: 'VoiceBrowser.interruptReply' });
    },
  }).then(feature => lifetime.signal.aborted ? null : feature);
}

/** Stop in Voice withdraws the waiting request and stops the work belonging to this call. */
export async function stopVoiceSessionSharedWork(): Promise<void> {
  const attempt = getVoiceSessionAttemptId();
  const feature = await getRegisteredVoiceVisualFeature(attempt);
  if (feature?.available && getVoiceSessionAttemptId() === attempt) await feature.controlSharedWork('stop');
}

/** End and provider replacement retire participation before the adapter settles physical cleanup. */
export function retireVoiceSessionAttempt(adapterId: string | null, controlSessionId: string | null): void {
  if (lastAttemptSnapshot.adapterId === adapterId && lastAttemptSnapshot.sessionId === controlSessionId) {
    activeAttemptLifetime?.abort();
  }
}

/** One non-persisted read-back binding belongs to the existing live call. */
export function getVoiceSessionSpokenActionConfirmation(): SpokenActionConfirmation | null {
  return spokenActionConfirmation;
}

/** The existing attempt identity remains addressable through its terminal presentation. */
export function getVoiceSessionPresentedAttemptId(): string | null {
  return presentedAttemptId;
}

export function getVoiceSessionPresentedBinding(): VoiceSessionBinding | null {
  return activeAttemptBinding;
}

/** Settings observes Start's retained refusal without acquiring another runtime or probe. */
export function getVoiceSessionFailedAttempt(providerId: string, accountScope: ServerAccountScope | null): VoiceSessionSnapshot | null {
  return canDismissVoiceSessionFailedAttempt(lastAttemptSnapshot)
    && lastAttemptSnapshot.adapterId === providerId
    && areServerAccountScopesEqual(activeAttemptConversationContext?.accountScope, accountScope)
    ? lastAttemptSnapshot : null;
}

/** Read execution's ready fact only within the currently connected Account attempt. */
export function getVoiceSessionActiveAgentRuntime(accountScope: ServerAccountScope | null): VoiceSessionSnapshot['agentRuntime'] {
  const snapshot = getVoiceSessionSnapshot();
  return snapshot.adapterId === 'local_conversation' && snapshot.status === 'connected'
    && areServerAccountScopesEqual(activeAttemptConversationContext?.accountScope, accountScope)
    ? snapshot.agentRuntime : undefined;
}

/** Default restart stays with the presented attempt; explicit Home/composer intents remain explicit. */
export function getVoiceSessionRestartTarget(providerId: string, accountScope: ServerAccountScope | null): VoiceIdleTarget | null {
  const ended = endedAttempt;
  const failed = canDismissVoiceSessionFailedAttempt(lastAttemptSnapshot);
  const adapterId = ended?.adapterId ?? (failed ? lastAttemptSnapshot.adapterId : null);
  const scope = ended?.accountScope ?? (failed ? activeAttemptConversationContext?.accountScope : null);
  if (adapterId !== providerId || !areServerAccountScopesEqual(scope, accountScope)) return null;
  const target = resolveRetainedVoiceTarget(ended ? ended.targetSessionAddress
    : activeAttemptBinding ? activeAttemptBinding.targetSessionAddress
    : activeAttemptConversationContext?.targetSessionAddress ?? null);
  return target ? { kind: 'session', sessionAddress: target } : { kind: 'global' };
}

/** The canonical observed start boundary; presentation never starts its own clock on mount. */
export function getVoiceSessionAttemptStartedAt(): number | null {
  return activeAttemptStartedAt;
}

export function isTimestampAfterVoiceSessionAttemptStart(timestamp: number | null | undefined): boolean {
  const startedAt = getVoiceSessionAttemptStartedAt();
  return timestamp != null && startedAt != null && timestamp > startedAt;
}

export function getVoiceSessionEndedAttempt(): VoiceSessionEndedAttempt | null {
  return endedAttempt;
}

/** The person put the ended conversation away; the next start clears it on its own. */
export function dismissVoiceSessionEndedAttempt(): void {
  clearVoiceSessionFirstSuccess();
  setEndedAttempt(null);
  if (!activeAttemptId && !canDismissVoiceSessionFailedAttempt(lastAttemptSnapshot)) presentedAttemptId = null;
}

/** The attempt's presentation facts: the ended attempt and a continuation arrival. */
export function subscribeToVoiceSessionEndedAttempt(listener: () => void): () => void {
  endedAttemptListeners.add(listener);
  return () => {
    endedAttemptListeners.delete(listener);
  };
}

export function subscribeToVoiceSessionSnapshot(listener: () => void): () => void {
  return useVoiceSessionStore.subscribe(() => listener());
}

export function resetVoiceSessionStoreForTests(): void {
  runtimePreparation = null;
  activeAttemptLifetime?.abort();
  activeAttemptLifetime = null;
  registeredVisualFeature = null;
  spokenActionConfirmation?.clear();
  spokenActionConfirmation = null;
  cachedCanonicalSnapshot = DEFAULT_SNAPSHOT;
  activeAttemptId = null;
  presentedAttemptId = null;
  activeAttemptStartedAt = null;
  lastAttemptSnapshot = DEFAULT_SNAPSHOT;
  activeAttemptBinding = null;
  activeAttemptConversationContext = null;
  requestedEndReason = null;
  arrivedAttemptId = null;
  firstSuccessAttempt = null;
  firstSuccessInputs = null;
  endedAttempt = null;
  useVoiceSessionStore.setState({
    ...DEFAULT_SNAPSHOT,
    setSnapshot: useVoiceSessionStore.getState().setSnapshot,
  }, true);
}

export async function resetVoiceSessionRuntimeStateForTests(): Promise<void> {
  const [
    { resetVoiceSessionLifecycleControllerStoreForTests },
    { resetVoiceAdapterRegistryForTests },
  ] = await Promise.all([
    import('./voiceSessionLifecycleControllerStore'),
    import('./voiceAdapterRegistry'),
  ]);

  resetVoiceSessionLifecycleControllerStoreForTests();
  resetVoiceAdapterRegistryForTests();
  resetVoiceSessionStoreForTests();
}
