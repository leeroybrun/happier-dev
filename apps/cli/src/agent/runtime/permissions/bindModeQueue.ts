import { nativePendingVerifiedPresentOwner, type Metadata, type PermissionMode, type UserMessage } from '@/api/types';
import { makeHappierAuthoredPromptTextInertForSession } from '@/agent/runtime/prompt/happierAuthoredPromptText';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { readSessionAttachmentDescriptorsV1 } from '@happier-dev/protocol/messages/structured/sessionAttachmentsInputV1';
import { FILE_REVIEW_NOTE_KIND, formatFileReviewNoteV1, readFileReviewNoteV1 } from '@happier-dev/protocol/messages/structured/fileReviewNoteV1';
import { SessionInputAdmissionReceiptV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { readAdmittedSessionReactionWakeV1, renderSessionReactionWakeV1 } from '@happier-dev/protocol/sessions/messages/sessionReactionWakeV1';
import { SESSION_INPUT_PERMISSION_CEILING_REJECTED_CODE, type PreDispatchInputRejectionCodeV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmissionRejectionV1';
import { INPUT_STOPPED_BEFORE_READ, STEER_REQUIRES_OWN_TURN, isConditionalPendingSteerClaim } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { normalizePendingRequestedActionV1 } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { readHappierStructuredInputV1FromMeta } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import { assertSessionInputAdmissionReceiptForAuthorityV1, readSessionInputCausalPermissionAuthorityV1, readSessionMessageProvenance, readSessionInputAuthority } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { resolveSessionInputPromptProvenanceV1, renderSessionInputContextBlockV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import { readSessionMessageChoices, type SessionMessageChoices } from '@happier-dev/agents/session/state/metadataWriters';
import { fitHappierReplaySeedWithinTotalBudget } from '@happier-dev/agents/sessions/replay/happierReplayPrompt';
import { areConnectedAccountSessionModelRefsEqual } from '@happier-dev/protocol/providers/selection/v2';
import { readSessionMessageModelSelectionV1 } from '@happier-dev/protocol/providers/model-selection';
import { materializeActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { isModelRefGrantedV1, isPermissionModeGrantedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import type { SessionModelRef } from '@happier-dev/protocol';
import { readAdmittedHappierStructuredInputV1FromMeta } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';

import { isAbortLikeError } from '@/agent/runtime/lifecycle/classifyAbortLikeError';
import { logger } from '@/ui/logger';
import { configuration } from '@/configuration';
import { pushMessageToQueueWithSpecialCommands, type SpecialCommandQueue, type ManualCompactionQueue } from '@/agent/runtime/queueSpecialCommands';
import { confirmLocallyConsumedPrompt, observeLocalSpecialCommandSettlement } from './localSpecialCommandSettlement';
import type { ApiSessionClient } from '@/api/session/sessionClient';
import { resolveAppendSystemPromptModeOverride } from '@/agent/runtime/permissions/appendSystemPrompt';
import { resolveProviderPromptWithReplaySeed } from '@/agent/runtime/replaySeed/replaySeedV1';
import type { DurableProviderInputAcceptanceV1 } from '@happier-dev/agent-session-host/providerInputOutcome';
import { isNextTurnContextQueuedPrompt } from '@/agent/runtime/permissions/queuedPrompt';
import type {
  ReplaySeedSettlement,
  UnsettledReplaySeedRetirement,
} from '@/agent/runtime/replaySeed/unsettledReplaySeedRetirement';
import { isNonSteerablePromptPayload, parseSpecialCommand } from '@/cli/parsers/specialCommands';
import { readAdmittedSessionMediaInputForDispatchV1 } from '@/session/services/admitSessionStructuredInputV1';

import { readSessionReviewInput } from '@/agent/reviews/normalize/sessionReviewAnswer';
import { resolveSenderPermissionMode } from '@happier-dev/agent-session-host/sessionInputPermission';
import { normalizePermissionModeToIntent } from './modeCanonical';
import { narrowWorkAuthority } from '../bridges/executionRun/takeExecutionRunInput';
import { isTypedByPerson, readModeForRefusedInputSentAgain, resolvePermissionModeForQueueingUserMessage } from './modeFromUserMessage';
import type {
  PermissionModeQueuedPrompt,
  PermissionModeQueuedPromptMode,
} from '@/agent/runtime/permissions/queuedPrompt';
import { prepareSessionInputForProviderDispatch, renderSessionInputProviderPrompt, resolveSessionInputForProviderDispatch, readStructuredInputPreparationFailure, type SessionInputDispatchServices } from '@/agent/runtime/turns/prepareSessionInputForProviderDispatch';
import { RuntimeInputRejectionError, type RuntimeSteerCandidate, type RuntimeTurnPromptMeta } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import type { HostPreparedContext } from '@/agent/runtime/session/contextOnly/hostContextOnlyInput';
import type { SessionProviderInputConsumer } from '@/api/session/sessionClientPort';
import type { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import type { TurnRequester } from '@/agent/runtime/session/turn/turnRequester';

/**
 * Config change carried by a steered message that the backend must own BEFORE the text joins the
 * active turn (lane Q). Today this is the permission mode only; new members must stay optional so
 * existing capability implementations keep compiling.
 */
export type SteerConfigDelta = Readonly<{
  permissionMode: PermissionMode;
}>;

/**
 * Outcome of an in-flight config-delta application (lane Q):
 * - `applied`: the backend verified the config is effective for the running turn.
 * - `scheduled_in_turn`: the delta is not effective yet; input stays queued until a new turn.
 * - `unsupported` / `failed`: the backend cannot own the delta mid-turn — the message must take
 *   the legacy queue path (config applies when the queue drains at turn end).
 */
export type InFlightConfigApplyOutcome = Readonly<
  | { status: 'applied' }
  | { status: 'scheduled_in_turn' }
  | { status: 'unsupported'; reason?: string | undefined }
  | { status: 'failed'; reason?: string | undefined }
>;

export type InFlightInterruptOutcome = Readonly<
  | { status: 'interrupted' }
  | { status: 'deferred_until_turn_end' }
  | { status: 'unsupported'; reason?: string | undefined }
>;

export type InFlightSteerController = Readonly<{
  /** Current turn mode, which may differ from the Session's owner baseline. */
  readActivePermissionMode?: () => PermissionMode;
  /** Exact running-session selection; null means the owner is not yet provable. */
  readActiveModelSelection?: () => SessionModelRef | null;
  isActivePromptModelSelection?: (selection: SessionModelRef) => boolean;
  /** The Session transition owner's model for the next ordinary prompt. */
  readArmedModelSelection?: () => SessionModelRef | null;
  /**
   * Whether the runtime is currently processing a turn (i.e. can accept steer input).
   */
  isTurnInFlight: () => boolean;
  /**
   * Whether the runtime/backend combination supports steering input into an active turn.
   */
  supportsInFlightSteer: () => boolean;
  isProviderNativeCommand?: (prompt: string) => boolean;
  /** Text the prompt loop answers itself (e.g. the agent's own sign-in commands); it is never steered. */
  isLocallyAnsweredCommand?: (prompt: string) => boolean;
  readStructuredInputDispatchServices?: () => SessionInputDispatchServices;
  /**
   * Whether the current active turn can safely accept steering right now.
   *
   * Some runtimes can keep a turn marked in-flight briefly after a terminal event, or after
   * the selected runtime configuration changes. Unavailable explicit or ambient input uses the normal queue; conditional
   * claimed steering returns to ordinary Pending admission before provider effect.
   * A turn the Agent began itself, or another person's turn, does not take every message.
   */
  canSteerPrompt?: (message?: RuntimeSteerCandidate) => boolean;
  /**
   * Non-authoritative routing snapshot from the shared session input consumer. Explicit or ambient input
   * observed blocked follows the existing queue path; conditional steering returns to Pending admission.
   * Provider dispatch authorization remains exclusively owned by runProviderInputDispatch.
   */
  isProviderInputAdmitted?: () => boolean;
  /**
   * Canonical admission/dispatch linearization owned by the shared session input consumer.
   */
  runProviderInputDispatch?: <Value>(opts: Readonly<{
    abortSignal: AbortSignal;
    dispatch: () => Promise<Value>;
  }>) => Promise<
    | Readonly<{ status: 'dispatched'; value: Value }>
    | Readonly<{ status: 'cancelled' }>
  >;
  /** Register a localId-correlated host effect consumed by canonical provider acceptance. */
  registerProviderAcceptedEffect: (
    localId: string,
    onAccepted: ((pendingSettlement?: Promise<void>) => void) | null,
  ) => void;
  /** Collect destination-owned Follow context at the steer provider-effect boundary. */
  prepareHostContext?: (input: Readonly<{
    signal: AbortSignal;
    /** Final required steer prompt before optional Follow blocks are admitted. */
    requiredPrompt: string;
    contextOnlyWorkerUpdate?: import('@happier-dev/protocol').WorkerUpdateV1;
    followDeliveries?: PermissionModeQueuedPrompt['followDeliveries'];
  }>) => Promise<HostPreparedContext | null>;
  /**
   * Send additional user text to the in-flight turn.
   *
   * This should NOT abort the current turn.
   */
  steerText: (
    text: string,
    options?: RuntimeTurnPromptMeta,
  ) => Promise<void>;
  /**
   * Publish exact rejection evidence into the host's canonical provider-input outcome normalizer.
   * The normalizer remains the sole settlement owner.
   */
  rejectPromptBeforeProvider?: (info: Readonly<{
    localIds?: readonly string[];
    userMessageSeq: number | null;
    userMessageSeqs?: readonly number[];
    failure?: Readonly<{ code: string; retryable: boolean }>;
    reason?: 'unsupported_action' | 'steering_unavailable' | 'conditional_steer_unavailable' | PreDispatchInputRejectionCodeV1;
  }>) => void;
  /**
   * Publish conservative effect-possible evidence after a provider steer invocation throws.
   * Provider-owned exact evidence remains authoritative at the host normalizer.
   */
  reportPromptEffectMayHaveOccurred?: (info: Readonly<{
    localIds?: readonly string[];
    userMessageSeq: number | null;
    userMessageSeqs?: readonly number[];
  }>) => void;
  interruptActiveTurn?: (replacementInputIds: readonly string[]) => Promise<InFlightInterruptOutcome>;
  /**
   * OPTIONAL capability (lane Q): apply a config delta to the RUNNING turn so a config-carrying
   * message can still steer. Backends that cannot own mid-turn config changes (e.g. turn-boundary
   * protocols) simply do not implement this; explicit and ambient messages keep the queue path,
   * while conditional claimed steering returns to ordinary Pending admission.
   */
  applyConfigDeltaInFlight?: ((delta: SteerConfigDelta) => Promise<InFlightConfigApplyOutcome>) | undefined;
  /**
   * Demand signal: a message was queued behind the running turn (mode change, special command,
   * or steer fallback). Runtimes use it to arm bounded stale-turn recovery so a turn whose
   * completion evidence was lost cannot starve the queue forever (incident cmq7pyqkj, L1).
   */
  onPromptQueuedDuringTurn?: () => void;
}>;

export function registerPermissionModeMessageQueueBinding(opts: {
  session: PermissionModeQueueSessionBinding;
  agentTargetKey?: string;
  queue: SpecialCommandQueue<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>
    & Pick<MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>, 'getContextOnlyMessages'>;
  getCurrentPermissionMode: () => PermissionMode | undefined;
  setCurrentPermissionMode: (mode: PermissionMode | undefined) => void;
  /** Mode and options from a message of the Session's own person. */
  onSessionChoices?: (choices: SessionMessageChoices) => void;
  inFlightSteer?: InFlightSteerController | null;
  turnRequester?: Pick<TurnRequester, 'observe'>;
  manualCompaction?: ManualCompactionQueue<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>;
  /** Session-scoped hold for an accepted seed whose metadata retirement has not succeeded. */
  replaySeedRetirement?: UnsettledReplaySeedRetirement;
}): {
  bindSession: (session: PermissionModeQueueSessionBinding) => void;
} {
  let steerSequence: Promise<void> = Promise.resolve();
  let replaySeedSettlementSequence: Promise<void> = Promise.resolve();
  let didReplaySeedBootstrapForSteer = false;
  let currentSession = opts.session;
  let currentBindingGeneration = 0;
  let currentBindingAbortController = new AbortController();

  const isCurrentBinding = (
    session: PermissionModeQueueSessionBinding,
    generation: number,
  ): boolean => currentSession === session && currentBindingGeneration === generation;

  const handleMessage = (session: PermissionModeQueueSessionBinding, message: UserMessage): boolean => {
    if (currentSession !== session) {
      return false;
    }
    const messageBindingGeneration = currentBindingGeneration;
    const messageBindingAbortSignal = currentBindingAbortController.signal;
    // The committed-seq tracker records the seq before this handler runs.
    const localId = readPendingLocalId(message.localId);
    const localIds = localId === null ? [] : [localId];
    const userMessageSeq = (() => {
      if (!localId || typeof session.getCommittedUserMessageSeq !== 'function') return null;
      const seq = session.getCommittedUserMessageSeq(localId);
      return typeof seq === 'number' && Number.isFinite(seq) ? seq : null;
    })();
    const nobodyTyped = opts.turnRequester?.observe(message) === false;

    const participantMeta = message.meta?.happier;
    const receipt = SessionInputAdmissionReceiptV1Schema.safeParse(message.inputAdmissionReceipt);
    const admittedFileReviewNote = receipt.success && receipt.data.nextTurnNote === FILE_REVIEW_NOTE_KIND;
    if (admittedFileReviewNote || (participantMeta !== null && typeof participantMeta === 'object'
      && 'kind' in participantMeta && participantMeta.kind === FILE_REVIEW_NOTE_KIND)) {
      const note = readFileReviewNoteV1(message.meta);
      if (!note || !admittedFileReviewNote) {
        opts.inFlightSteer?.rejectPromptBeforeProvider?.({ localIds, userMessageSeq, reason: 'unsupported_action' });
        return true;
      }
      // Information cannot alter configuration, execute a slash command, steer,
      // wake the idle loop or borrow the next real input's permission witness.
      opts.queue.pushIsolate({ text: formatFileReviewNoteV1(note), localId, userMessageSeq, fileReviewNote: note },
        { permissionMode: opts.getCurrentPermissionMode() ?? 'default' });
      return true;
    }
    if (participantMeta !== null && typeof participantMeta === 'object'
      && 'kind' in participantMeta && participantMeta.kind === 'participant_message.v1') {
      // Retained native input cannot fall through to primary batching or steer.
      // Exact Run inputs are consumed separately by their Pending target owner.
      opts.inFlightSteer?.rejectPromptBeforeProvider?.({
        localIds, userMessageSeq,
        ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
        reason: 'unsupported_action',
      });
      return true;
    }

    const rejectCallerInput = (reason: PreDispatchInputRejectionCodeV1): void => {
      opts.inFlightSteer?.rejectPromptBeforeProvider?.({
        localIds, userMessageSeq,
        ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
        reason,
      });
    };
    const admittedAuthority = readSessionInputCausalPermissionAuthorityV1(message.meta, 'stored',
      receipt.success ? receipt.data : undefined);
    const resendMode = readModeForRefusedInputSentAgain(message, receipt.success ? receipt.data : undefined, opts.getCurrentPermissionMode());
    const storedAuthority = admittedAuthority && resendMode
      ? { ...admittedAuthority, admittedPermissionCeiling: resendMode } : admittedAuthority;
    // Work this turn starts goes on under this ceiling, so it holds the sender's highest mode too.
    const senderCeiling = storedAuthority
      && resolveSenderPermissionMode(storedAuthority.admittedPermissionCeiling, receipt.success ? receipt.data : undefined);
    const causalPermissionAuthority = storedAuthority && senderCeiling && senderCeiling !== storedAuthority.admittedPermissionCeiling
      ? narrowWorkAuthority(storedAuthority, senderCeiling) : storedAuthority;
    const resolvedMode = resolvePermissionModeForQueueingUserMessage({
      currentPermissionMode: opts.getCurrentPermissionMode(),
      messagePermissionModeRaw: resendMode ?? message.meta?.permissionMode,
      callerInputConstraints: message.callerInputConstraints,
      ...(receipt.success ? { inputAdmissionReceipt: receipt.data } : {}),
      ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
    });

    if (!resolvedMode.ok) {
      rejectCallerInput('field' in resolvedMode ? SESSION_INPUT_PERMISSION_CEILING_REJECTED_CODE : resolvedMode.reason);
      return true;
    }
    opts.setCurrentPermissionMode(resolvedMode.currentPermissionMode);
    // They stay with the Session, so another person, a limited credential or another Session can't set them.
    if (receipt.success && receipt.data.sessionRelationship === 'owner' && !receipt.data.sentByEmbedVisitor
      && !message.callerInputConstraints
      && !readSessionInputAuthority(message.meta, 'stored')?.sourceSession) {
      opts.onSessionChoices?.(readSessionMessageChoices(message.meta));
    }

    const wake = readAdmittedSessionReactionWakeV1(message.meta, receipt.success ? receipt.data : undefined);
    const text = wake ? renderSessionReactionWakeV1(wake.reaction, wake) : message.content.text;
    // The queue consumes the canonical envelope Message admission persisted.
    // It must not rerun ingress local-path trust; alias-only legacy metadata is
    // the sole path that still reaches the compatibility reader below.
    const admittedStructuredInput = readAdmittedHappierStructuredInputV1FromMeta(message.meta);
    const actionRequestAttributionV1 = message.actionRequestAttributionV1
      ? materializeActionRequestAttributionV1(message.actionRequestAttributionV1) : undefined;
    const inputProvenance = readSessionMessageProvenance(message.meta, 'stored') ?? undefined;
    const reviewInput = readSessionReviewInput(message.meta);
    const authority = readSessionInputAuthority(message.meta, 'stored');
    const returnedAnswer = authority?.v === 1 ? authority.returnedAnswer : undefined;
    const discussionAddressing = authority?.discussionAddressing;
    const followDelivery = authority?.v === 1 ? authority.followDeliveryV1 : undefined;
    if (followDelivery && !localId) return true;
    const admittedFollow = (() => {
      if (!followDelivery && !discussionAddressing) return undefined;
      try {
        return assertSessionInputAdmissionReceiptForAuthorityV1({ authority, inputAdmissionReceipt: message.inputAdmissionReceipt });
      } catch { return undefined; }
    })();
    if ((followDelivery || discussionAddressing) && !admittedFollow) {
      try {
        opts.inFlightSteer?.rejectPromptBeforeProvider?.({ localIds, userMessageSeq, reason: 'unsupported_action' });
      } catch {
        // Invalid protected input stays refused if outcome publication fails.
      }
      return true;
    }
    const inputContextBlock = renderSessionInputContextBlockV1({
      provenance: resolveSessionInputPromptProvenanceV1(message.meta),
      ...(returnedAnswer ? { returnedAnswer } : {}),
      // Discussion return text already carries intake's exact addressed/watch
      // classification; its retained return custody alone is not an obligation.
      ...(authority?.replyIntent && localId && (!discussionAddressing || authority.replyIntent.mode === 'wait') ? { replyObligation: {
        mode: authority.replyIntent.mode, sessionId: session.sessionId, requestLocalId: localId,
      } } : {}),
    });
    const queuedPromptIdentityFields = {
      ...(localIds.length === 0 ? {} : { localIds }),
      ...(userMessageSeq === null ? {} : { userMessageSeq, userMessageSeqs: [userMessageSeq] }),
    };
    if (admittedStructuredInput.status === 'invalid') {
      try {
        opts.inFlightSteer?.rejectPromptBeforeProvider?.({
          ...(localIds.length === 0 ? {} : { localIds }),
          userMessageSeq,
          ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
        });
      } catch {
        // Fail-closed consumption must not crash the session queue binding.
      }
      return true;
    }
    const structuredInput = admittedStructuredInput.status === 'admitted'
      ? admittedStructuredInput.structuredInput
      : readHappierStructuredInputV1FromMeta(message.meta);
    const admittedSessionMedia = structuredInput
      ? readAdmittedSessionMediaInputForDispatchV1({
          meta: message.meta,
          structuredInput,
        })
      : { status: 'absent' as const };
    if (admittedSessionMedia.status === 'invalid') {
      try {
        opts.inFlightSteer?.rejectPromptBeforeProvider?.({
          ...(localIds.length === 0 ? {} : { localIds }),
          userMessageSeq,
          ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
        });
      } catch {
        // Fail-closed consumption must not crash the session queue binding.
      }
      return true;
    }
    // Alias-normalized change signal (ported S-6): a raw compare against the previous mode reads
    // an alias respelling ('acceptEdits' vs 'safe-yolo') as a change and wrongly blocks steering.
    const didChangePermissionMode = (): boolean => {
      const activeMode = normalizePermissionModeToIntent(opts.inFlightSteer?.readActivePermissionMode?.());
      return activeMode ? activeMode !== resolvedMode.queuePermissionMode : resolvedMode.didChange;
    };
    const modelOverride = resolveModelOverrideFromUserMessage(message, opts.agentTargetKey);
    const modelSelection = (() => {
      if (!modelOverride || modelOverride.kind === 'invalid_structured') return null;
      if (modelOverride.kind === 'structured') {
        const requested = modelOverride.selection;
        if (message.sentAgainAfterRefusal === true && 'source' in requested && requested.source === 'connected_account'
          && receipt.success && receipt.data.sessionRelationship === 'owner' && !receipt.data.sentByEmbedVisitor
          && !message.callerInputConstraints && !receipt.data.callerInputConstraints
          && authority && !authority.sourceSession && isTypedByPerson(authority, receipt.data)) {
          const current = opts.inFlightSteer?.readArmedModelSelection?.() ?? opts.inFlightSteer?.readActiveModelSelection?.();
          if (current && 'source' in current && current.source === 'connected_account'
            && areConnectedAccountSessionModelRefsEqual({ ...requested, modelId: current.modelId }, current)) return current;
        }
        return requested;
      }
      const active = opts.inFlightSteer?.readActiveModelSelection?.() ?? null;
      if (!active || active.agentTargetKey !== opts.agentTargetKey) return null;
      if ('source' in active) return active.modelId === modelOverride.modelId ? active : null;
      return active.providerConnectionId === null
        ? { ...active, modelId: modelOverride.modelId }
        : null;
    })();
    if (
      modelOverride?.kind === 'invalid_structured'
      || (modelOverride?.kind === 'legacy' && !modelSelection)
    ) {
      try {
        opts.inFlightSteer?.rejectPromptBeforeProvider?.({
          ...(localIds.length === 0 ? {} : { localIds }),
          userMessageSeq,
          ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
        });
      } catch {
        // Fail-closed consumption must not crash the session queue binding.
      }
      return true;
    }
    const pendingProviderAction = message.pendingProviderAction === 'send'
      || message.pendingProviderAction === 'steer'
      || message.pendingProviderAction === 'interrupt_and_send'
      ? message.pendingProviderAction
      : null;
    const isExactClaimedSteer = pendingProviderAction === 'steer';
    const requestedAction = (() => {
      try {
        return normalizePendingRequestedActionV1(
          message.pendingRequestedAction,
        );
      } catch {
        return null;
      }
    })();
    const exactSteerRejectionReason = isConditionalPendingSteerClaim({
      requestedAction,
      providerAction: pendingProviderAction,
    })
      ? 'conditional_steer_unavailable' as const
      : 'steering_unavailable' as const;
    const queueMode: PermissionModeQueuedPromptMode = {
      ...(discussionAddressing ? { discussionAddressing } : {}),
      ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
      ...(message.callerInputConstraints ? { callerInputConstraints: message.callerInputConstraints } : {}),
      permissionMode: resolvedMode.queuePermissionMode,
      ...resolveAppendSystemPromptModeOverride(message.meta),
      ...(modelSelection
        ? { modelSelection }
        : {}),
      ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
      ...(inputContextBlock ? { inputContextBlock } : {}),
      ...(inputProvenance ? { inputProvenance } : {}),
      ...(returnedAnswer ? { returnedAnswer } : {}),
    };
    const attachments = readSessionAttachmentDescriptorsV1(message.meta);
    const queuedPrompt: PermissionModeQueuedPrompt = {
      ...(discussionAddressing ? { discussionAddressing } : {}),
      ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
      ...(message.meta?.sealedGitIdentityV1 ? { sealedGitIdentityV1: message.meta.sealedGitIdentityV1 } : {}),
      text: followDelivery ? '' : text,
      localId,
      ...(nobodyTyped ? { nobodyTyped: true as const } : {}),
      ...(causalPermissionAuthority && message[nativePendingVerifiedPresentOwner] === true
        ? { [nativePendingVerifiedPresentOwner]: true as const } : {}),
      ...queuedPromptIdentityFields,
      ...(structuredInput ? { structuredInput } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...(admittedSessionMedia.status === 'admitted'
        ? { sessionMedia: admittedSessionMedia.media }
        : {}),
      ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
      ...(inputContextBlock ? { inputContextBlock } : {}),
      ...(inputProvenance ? { inputProvenance } : {}),
      ...(reviewInput ? { reviewInput } : {}),
      ...(returnedAnswer ? { returnedAnswer } : {}),
      ...(followDelivery && admittedFollow && localId ? { followDeliveries: [{ delivery: followDelivery, localInputId: localId, userMessageSeq,
        ...((admittedFollow.followRelations?.length || admittedFollow.followSources?.length) ? { followMatches: [
          ...(admittedFollow.followRelations ?? []).map(({ relation }) => ({ kind: 'relation' as const, relation })),
          ...(admittedFollow.followSources?.length ? [{ kind: 'rule' as const }] : []),
        ] } : {}),
      }] } : {}),
    };

    if (discussionAddressing && !returnedAnswer || wake) {
      // A reaction wake is its own queued input even when claimed for immediate provider dispatch.
      opts.queue.pushIsolate(queuedPrompt, queueMode);
      if (opts.inFlightSteer?.isTurnInFlight()) notifyPromptQueuedDuringTurnBestEffort();
      return true;
    }
    if (followDelivery) {
      // Follow is information: only the policy owner can select a boundary wake.
      // It cannot steer, clear earlier inputs or execute caller-supplied commands.
      opts.queue.pushIsolate(queuedPrompt, queueMode);
      if (!isNextTurnContextQueuedPrompt(queuedPrompt) && opts.inFlightSteer?.isTurnInFlight()) notifyPromptQueuedDuringTurnBestEffort();
      return true;
    }

    if (returnedAnswer) {
      // Information is never a slash command, in-flight steer, or queue-clear.
      // Continue answers remain retained context until a real input arrives.
      opts.queue.pushIsolate(queuedPrompt, queueMode);
      if (returnedAnswer.delivery === 'wake' && opts.inFlightSteer?.isTurnInFlight()) notifyPromptQueuedDuringTurnBestEffort();
      return true;
    }

    const enqueuePrompt = (): void => {
      if (parseSpecialCommand(text).type === 'compact' && opts.manualCompaction) {
        const { status } = opts.manualCompaction.enqueue(queuedPrompt, queueMode);
        if (status === 'already_pending') {
          observeLocalSpecialCommandSettlement({ session, message: queuedPrompt });
          confirmLocallyConsumedPrompt(session, queuedPrompt);
          return;
        }
        // The loop owns the words for an Agent that can't compact.
        if (status === 'unsupported') opts.queue.pushIsolate(queuedPrompt, queueMode);
      } else if (structuredInput || attachments.length) {
        opts.queue.pushIsolate(queuedPrompt, queueMode);
      } else {
        pushMessageToQueueWithSpecialCommands({
          queue: opts.queue,
          message: queuedPrompt,
          text,
          mode: queueMode,
          // Protected originals can be independently withdrawn after queueing.
          // Keep their native dispatch and rejection settlement independent too.
          isolate: Boolean(causalPermissionAuthority),
        });
      }
      if (opts.inFlightSteer?.isTurnInFlight()) notifyPromptQueuedDuringTurnBestEffort();
    };

    if (pendingProviderAction === 'send' || pendingProviderAction === 'interrupt_and_send') {
      const enqueueClaimedSend = (): void => {
        if (structuredInput || attachments.length || isNonSteerablePromptPayload(text)) {
          enqueuePrompt();
          return;
        }
        opts.queue.pushIsolateAndClear(queuedPrompt, queueMode);
      };
      if (pendingProviderAction === 'interrupt_and_send') {
        const interruptActiveTurn = opts.inFlightSteer?.interruptActiveTurn;
        const rejectInterrupt = (code?: string): void => {
          try {
            opts.inFlightSteer?.rejectPromptBeforeProvider?.({
              ...(localIds.length === 0 ? {} : { localIds }),
              userMessageSeq,
              ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
              ...(code ? { failure: { code, retryable: false } } : { reason: 'unsupported_action' }),
            });
          } catch {
            // Evidence publication must not crash the session input consumer.
          }
        };
        steerSequence = steerSequence.then(async () => {
          if (!isCurrentBinding(session, messageBindingGeneration) || !interruptActiveTurn) {
            rejectInterrupt();
            return;
          }
          let outcome: InFlightInterruptOutcome;
          try {
            outcome = await interruptActiveTurn(localIds);
          } catch (error) {
            rejectInterrupt(readRpcErrorCode(error));
            return;
          }
          if (
            !isCurrentBinding(session, messageBindingGeneration)
            || (
              outcome.status !== 'interrupted'
              && outcome.status !== 'deferred_until_turn_end'
            )
          ) {
            rejectInterrupt();
            return;
          }
          enqueueClaimedSend();
        });
      } else {
        enqueueClaimedSend();
      }
      return true;
    }

    const rejectExactSteerBeforeProvider = (): void => {
      try {
        opts.inFlightSteer?.rejectPromptBeforeProvider?.({
          ...(localIds.length === 0 ? {} : { localIds }),
          userMessageSeq,
          ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
          reason: exactSteerRejectionReason,
        });
      } catch {
        // Evidence publication must not crash the session input consumer.
      }
    };

    const queueUnavailableSteer = (): void => {
      // "Steer now" is refused where the person sees it; once the turn has ended there is nothing left to steer, and it is sent.
      if (isExactClaimedSteer && (exactSteerRejectionReason === 'conditional_steer_unavailable' || opts.inFlightSteer?.isTurnInFlight())) {
        rejectExactSteerBeforeProvider();
      } else {
        try {
          enqueuePrompt();
        } catch (error) {
          logger.warnLocalFile('[permissionMode] Failed to queue non-interrupting provider input', { error, localId });
        }
      }
    };

    const reportExactSteerEffectMayHaveOccurred = (): void => {
      try {
        opts.inFlightSteer?.reportPromptEffectMayHaveOccurred?.({
          ...(localIds.length === 0 ? {} : { localIds }),
          userMessageSeq,
          ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
        });
      } catch {
        // Evidence publication must not crash or terminalize the foreground turn.
      }
    };

    // In-flight steer is only valid when:
    // - the runtime is currently processing a turn,
    // - steering is supported,
    // - the message is not a non-steerable control command like /clear or /compact,
    // - and the message either does NOT alter permission mode, or the backend exposes the
    //   `applyConfigDeltaInFlight` capability (lane Q) so it can own the mode change mid-turn.
    //   Without the capability, ambient mode changes keep the queue path (handled by the main
    //   loop).
    const steer = opts.inFlightSteer;
    const steerCandidate: RuntimeSteerCandidate = {
      localId,
      ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
      ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
    };
    const canSteerCurrentProviderTurn = Boolean(
      steer &&
      steer.supportsInFlightSteer() &&
      (steer.canSteerPrompt?.(steerCandidate) ?? steer.isTurnInFlight()) &&
      (steer.isProviderInputAdmitted?.() ?? true) &&
      !isNonSteerablePromptPayload(text) &&
      steer.isLocallyAnsweredCommand?.(text) !== true &&
      (!modelOverride || (modelSelection !== null && steer.isActivePromptModelSelection?.(modelSelection) === true)) &&
      (isExactClaimedSteer || !steer.readArmedModelSelection?.()) &&
      (!didChangePermissionMode() || typeof steer.applyConfigDeltaInFlight === 'function')
    );
    if (isExactClaimedSteer && !canSteerCurrentProviderTurn) {
      queueUnavailableSteer();
      return true;
    }
    if (steer && canSteerCurrentProviderTurn) {
      steerSequence = steerSequence.then(async () => {
        const stopForLostBinding = (): boolean => {
          if (isCurrentBinding(session, messageBindingGeneration)) return false;
          if (isExactClaimedSteer) rejectExactSteerBeforeProvider();
          return true;
        };
        if (stopForLostBinding()) return;
        // Exact provider acceptance may arrive after the native steer call returns. Drain any
        // settlement it started before the next steer reads replaySeedV1, otherwise the same
        // activation seed can be prefixed to two provider inputs.
        await replaySeedSettlementSequence;
        if (stopForLostBinding()) return;
        if (steer.isProviderInputAdmitted?.() === false) {
          queueUnavailableSteer();
          return;
        }
        // A seed the provider already ACCEPTED must be retired before any further provider
        // input is admitted. The admission boundary retries the same idempotent settler once;
        // while its retirement keeps failing, this input is not dispatched: ambient input
        // returns to the queue; conditional steering is requeued by the Pending owner.
        const unsettledRetirementOutcome = opts.replaySeedRetirement
          ? await opts.replaySeedRetirement.settleBeforeAdmitting()
          : null;
        if (stopForLostBinding()) return;
        if (unsettledRetirementOutcome === 'failed') {
          queueUnavailableSteer();
          return;
        }
        const dispatchSteer = async (): Promise<void> => {
          // Previous steers can change the effective turn mode while this
          // input waits in the serialized dispatcher. Re-read its owner here.
          const needsConfigDelta = didChangePermissionMode();
          const applyConfigDelta = needsConfigDelta ? steer.applyConfigDeltaInFlight : undefined;
          if (needsConfigDelta && !applyConfigDelta) {
            queueUnavailableSteer();
            return;
          }
          const constraints = message.callerInputConstraints;
          if (constraints && !isModelRefGrantedV1(constraints, modelSelection ?? steer.readActiveModelSelection?.() ?? 'automatic')) {
            rejectCallerInput('model_not_granted');
            return;
          }
          if (constraints && !isPermissionModeGrantedV1(constraints, resolvedMode.queuePermissionMode)) {
            rejectCallerInput('permission_mode_not_granted');
            return;
          }
          if (applyConfigDelta) {
            let configOutcome: InFlightConfigApplyOutcome;
            try {
              if (stopForLostBinding()) return;
              configOutcome = await applyConfigDelta({ permissionMode: resolvedMode.queuePermissionMode });
            } catch {
              configOutcome = { status: 'failed', reason: 'config_apply_threw' };
            }
            if (stopForLostBinding()) return;
            if (configOutcome.status !== 'applied') {
              // The backend cannot own the config mid-turn: legacy queue path (the mode applies
              // when the queue drains). The steer was never accepted, so this is not a bounce.
              queueUnavailableSteer();
              return;
            }
          }
          let providerEffectStarted = false;
          let releaseUndispatchedReplaySeed: (() => Promise<void>) | null = null;
          try {
            if (stopForLostBinding()) return;
            const providerNativeCommand = steer.isProviderNativeCommand?.(text) === true;
            const dispatchServices = steer.readStructuredInputDispatchServices?.();
            const services = {
              ...dispatchServices,
              inertHappierText: (text: string) => makeHappierAuthoredPromptTextInertForSession(text,
                isCurrentBinding(session, messageBindingGeneration) ? session.getMetadataSnapshot?.() : null),
            };
            const resolvedContext = await resolveSessionInputForProviderDispatch({
              prompt: queuedPrompt, signal: messageBindingAbortSignal, localId, services,
            });
            let providerText = text;
            let replaySeedText: string | null = null;
            let settleReplaySeedOnProviderAcceptance: ReplaySeedSettlement | null = null;
            if (typeof session.getMetadataSnapshot === 'function') {
              try {
                if (stopForLostBinding()) return;
                const seedResolution = await resolveProviderPromptWithReplaySeed({
                  session: {
                    getMetadataSnapshot: () =>
                      isCurrentBinding(session, messageBindingGeneration) ? session.getMetadataSnapshot?.() : {},
                    // Resolution is generation-guarded above and below. This writer is retained
                    // only by the exact provider-acceptance settlement, which must still retire
                    // the seed on its original Session after the queue binding moves elsewhere.
                    updateMetadata: (updater) => session.updateMetadata(updater),
                    ...(typeof session.refreshSessionSnapshotFromServerBestEffort === 'function'
                      ? {
                          refreshSessionSnapshotFromServerBestEffort: (refreshOpts?: {
                            reason: 'connect' | 'waitForMetadataUpdate';
                          }) => {
                            if (!isCurrentBinding(session, messageBindingGeneration)) return Promise.resolve();
                            return session.refreshSessionSnapshotFromServerBestEffort?.(refreshOpts) ?? Promise.resolve();
                          },
                        }
                      : {}),
                    ...(typeof session.readDurableProviderInputAcceptanceV1 === 'function'
                      ? {
                          // Reconciliation must answer for the seed's ORIGINAL Session even after
                          // the queue binding moved, exactly like the settlement writer above.
                          readDurableProviderInputAcceptanceV1: (
                            associatedLocalId: string,
                          ) => session.readDurableProviderInputAcceptanceV1!(associatedLocalId),
                        }
                      : {}),
                  },
                  userText: text,
                  allowSeed: !providerNativeCommand,
                  localId: message.localId ?? null,
                  nowMs: Date.now(),
                  refreshMetadataBeforeRead: !didReplaySeedBootstrapForSteer,
                });
                releaseUndispatchedReplaySeed = seedResolution.seedApplied
                  ? seedResolution.releaseUndispatchedSeed
                  : null;
                if (stopForLostBinding()) return;
                didReplaySeedBootstrapForSteer = true;
                providerText = seedResolution.providerPrompt;
                settleReplaySeedOnProviderAcceptance = seedResolution.seedApplied
                  ? seedResolution.settleOnProviderAcceptance
                  : null;
                replaySeedText = seedResolution.seedApplied ? seedResolution.seedText : null;
              } catch {
                if (stopForLostBinding()) return;
                // Best-effort only; fall back to steering the raw user text.
              }
            }

            if (replaySeedText !== null) {
              const requiredFrame = renderSessionInputProviderPrompt({ prompt: queuedPrompt,
                transformedUserText: '', providerNativeCommand, resolvedContext });
              const fitted = fitHappierReplaySeedWithinTotalBudget({ seedText: replaySeedText,
                reservedChars: requiredFrame.length ? requiredFrame.length + 2 : 0, maxPromptChars: configuration.replaySeedMaxChars });
              if (fitted) providerText = `${fitted}\n\n${text}`;
              else {
                // A seed that never reached the provider must not be retired on acceptance.
                await releaseUndispatchedReplaySeed?.();
                releaseUndispatchedReplaySeed = null;
                settleReplaySeedOnProviderAcceptance = null;
                providerText = text;
              }
            }

            const stopForUnavailableSteer = (): boolean => {
              if (stopForLostBinding()) return true;
              if (
                steer.supportsInFlightSteer()
                && (steer.canSteerPrompt?.(steerCandidate) ?? steer.isTurnInFlight())
                && (steer.isProviderInputAdmitted?.() ?? true)
              ) return false;
              // Requeue raw text so an unaccepted replay seed is applied once by normal dispatch.
              queueUnavailableSteer();
              return true;
            };
            if (stopForUnavailableSteer()) return;
            const preparedDispatch = await prepareSessionInputForProviderDispatch({
              prompt: queuedPrompt,
              transformedUserText: providerText,
              providerNativeCommand,
              signal: messageBindingAbortSignal,
              localId,
              services,
              resolvedContext,
            });
            if (stopForUnavailableSteer()) return;
            let preparedSessionFollowContext = localId
              ? await opts.inFlightSteer?.prepareHostContext?.({
                  signal: messageBindingAbortSignal,
                  requiredPrompt: preparedDispatch.requiredProviderContextForBudget,
                }) ?? null
              : null;
            // Follow reads may outlive the current turn or Session binding. Reuse the same
            // admission decision before associating acceptance effects or touching the provider.
            if (stopForUnavailableSteer()) return;
            if (preparedSessionFollowContext?.recheckAdmission
              && !await preparedSessionFollowContext.recheckAdmission(messageBindingAbortSignal)) {
              preparedSessionFollowContext = null;
            }
            if (stopForUnavailableSteer()) return;
            const dispatchText = preparedDispatch.renderPrompt({
              ...(preparedSessionFollowContext
                ? { sessionFollowUpdates: preparedSessionFollowContext.updates, workerUpdates: preparedSessionFollowContext.workerUpdates }
                : {}),
            });
            await preparedSessionFollowContext?.commitWorkerUpdateEvents?.();
            if (stopForUnavailableSteer()) return;
            if (!await preparedDispatch.assertAdmission()) return;
            if (stopForUnavailableSteer()) return;
            const confirmProviderPromptAccepted = (): void => {
              const settle = settleReplaySeedOnProviderAcceptance;
              if (!settle) return;
              settleReplaySeedOnProviderAcceptance = null;
              const priorSettlements = replaySeedSettlementSequence;
              const replaySeedSettlement = priorSettlements.then(async () => {
                await (opts.replaySeedRetirement
                  ? opts.replaySeedRetirement.settleOnProviderAcceptance(settle)
                  : settle());
              });
              replaySeedSettlementSequence = replaySeedSettlement;
            };
            if (localId) {
              steer.registerProviderAcceptedEffect(
                localId,
                settleReplaySeedOnProviderAcceptance || preparedSessionFollowContext
                  ? (pendingSettlement) => {
                      if (settleReplaySeedOnProviderAcceptance) confirmProviderPromptAccepted();
                      preparedSessionFollowContext?.acknowledgeAccepted({
                        kind: 'admitted_input',
                        localInputId: localId,
                        userMessageSeq,
                      }, pendingSettlement);
                    }
                  : null,
              );
            }
            // Invoking the runtime is the provider-effect boundary. Any failure after this point
            // is ambiguous and must retain the durable association for restart reconciliation.
            releaseUndispatchedReplaySeed = null;
            providerEffectStarted = true;
            const steerSend = steer.steerText(dispatchText, {
              localId,
              ...queuedPromptIdentityFields,
              ...(queuedPrompt[nativePendingVerifiedPresentOwner] === true
                ? { [nativePendingVerifiedPresentOwner]: true as const } : {}),
              ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
              ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
              ...(preparedDispatch.structuredInput ? { structuredInput: preparedDispatch.structuredInput } : {}),
            });
            void preparedDispatch.retainComposition({ deliveryKind: 'steer', observedAtMs: Date.now(), turnId: null });
            await steerSend;
            if (stopForLostBinding()) return;
            return;
          } catch (error) {
            if (!isCurrentBinding(session, messageBindingGeneration)) return;
            if (!providerEffectStarted) {
              const preparationFailure = readStructuredInputPreparationFailure(error);
              if (!preparationFailure || isAbortLikeError(error)) {
                queueUnavailableSteer();
                return;
              }
              logger.warnLocalFile('[permissionMode] Structured steer preparation rejected before provider input', { code: preparationFailure.code, localId });
              steer.rejectPromptBeforeProvider?.({
                ...(localIds.length === 0 ? {} : { localIds }),
                userMessageSeq,
                ...(userMessageSeq === null ? {} : { userMessageSeqs: [userMessageSeq] }),
                failure: { code: preparationFailure.code, retryable: preparationFailure.retryable },
              });
              return;
            }
            // The person stopped it and sees it as not sent. Sending it after the Stop is their decision.
            const refusal = error instanceof RuntimeInputRejectionError ? error.rejection.diagnostic.code : null;
            if (refusal === INPUT_STOPPED_BEFORE_READ) return;
            if (isExactClaimedSteer && refusal !== STEER_REQUIRES_OWN_TURN) {
              reportExactSteerEffectMayHaveOccurred();
            } else {
              queueUnavailableSteer();
            }
          } finally {
            const release = releaseUndispatchedReplaySeed;
            releaseUndispatchedReplaySeed = null;
            await release?.();
          }
        };
        if (steer.runProviderInputDispatch) {
          const dispatchOutcome = await steer.runProviderInputDispatch({
            abortSignal: messageBindingAbortSignal,
            dispatch: dispatchSteer,
          });
          if (dispatchOutcome.status === 'cancelled' && isCurrentBinding(session, messageBindingGeneration)) {
            queueUnavailableSteer();
          }
        } else {
          await dispatchSteer();
        }
      });
      return true;
    }

    enqueuePrompt();
    return true;
  };

  // The message was queued behind a running turn: let the runtime arm its bounded
  // stale-turn recovery so a phantom turn cannot starve the queue forever (L1).
  const notifyPromptQueuedDuringTurnBestEffort = (): void => {
    try {
      opts.inFlightSteer?.onPromptQueuedDuringTurn?.();
    } catch {
      // Best-effort only.
    }
  };

  const bindSession = (session: PermissionModeQueueSessionBinding) => {
    currentBindingAbortController.abort('permission-mode-queue-session-rebound');
    currentBindingAbortController = new AbortController();
    currentSession = session;
    currentBindingGeneration += 1;
    session.onUserMessage(Object.assign((message: UserMessage) => handleMessage(session, message), {
      readRetainedContextLocalIds: () => session !== currentSession ? [] : [...new Set(
        opts.queue.getContextOnlyMessages().flatMap(prompt => [prompt.localId, ...(prompt.localIds ?? [])])
          .filter((localId): localId is string => typeof localId === 'string' && readPendingLocalId(localId) !== null),
      )],
    }));
  };

  bindSession(opts.session);

  return { bindSession };
}

function resolveModelOverrideFromUserMessage(
  message: UserMessage,
  agentTargetKey: string | undefined,
): Readonly<
  | { kind: 'structured'; selection: SessionModelRef }
  | { kind: 'invalid_structured' }
  | { kind: 'legacy'; modelId: string }
> | null {
  const structured = readSessionMessageModelSelectionV1(message.meta);
  if (structured.status !== 'absent') {
    return structured.status === 'valid' && structured.selection.ref.agentTargetKey === agentTargetKey
      ? { kind: 'structured', selection: structured.selection.ref }
      : { kind: 'invalid_structured' };
  }
  const raw = message.meta && typeof message.meta === 'object'
    ? (message.meta as Record<string, unknown>).model
    : null;
  const model = typeof raw === 'string' ? raw.trim() : '';
  return model.length > 0 ? { kind: 'legacy', modelId: model } : null;
}

type PermissionModeQueueSessionBinding = {
  observeProviderInputSettlement?: ApiSessionClient['observeProviderInputSettlement'];
  confirmUserMessageLocallyConsumed?: ApiSessionClient['confirmUserMessageLocallyConsumed'];
  sessionId: string;
  onUserMessage: (handler: SessionProviderInputConsumer) => void;
  updateMetadata: (updater: (current: Metadata) => Metadata) => Promise<void> | void;
  getMetadataSnapshot?: () => unknown;
  refreshSessionSnapshotFromServerBestEffort?: (opts?: { reason: 'connect' | 'waitForMetadataUpdate' }) => Promise<void>;
  /** Committed transcript seq used to suppress replay of exact host-consumed local commands. */
  getCommittedUserMessageSeq?: (localId: string) => number | null;
  /** Durable accepted-delivery authority for the replay seed's dispatch association. */
  readDurableProviderInputAcceptanceV1?: (
    localId: string,
  ) => Promise<DurableProviderInputAcceptanceV1>;
};
