import { SESSION_MESSAGE_MOVED_TO_NEW_SESSION_REASON_V1 } from '@happier-dev/protocol/sessions/messages/sessionMessageDeliveryResolutionV1';
import type { DiscardedPendingMessage, PendingMessage, Session } from '@/sync/domains/state/storageTypes';
import type { UserTextMessage } from '@happier-dev/session-core/messages';
import { isManagedPendingInputAwaitingWake } from '@/sync/domains/pending/managedWakeProjection';
import { canStartSession } from '@/sync/domains/session/control/sessionStartAccess';
import { t, type TranslationKeyNoParams } from '@/text';
import { getSessionInputFailureLabelKey } from './sessionInputFailureLabel';
import { isEmbedWindowContext } from '@/embed/isEmbedWindowContext';
import { isExternalSessionTakeoverRequiredV1 } from '@happier-dev/protocol/sessions/external/linked-metadata';
import { isPendingDeliveryProviderEffectPossibleV1, type PendingDeliveryStatusV1 } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { isHostSentLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { resolvePendingPriorityInvocation, type PendingForegroundState } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { normalizePendingDeliveryBlockedReason, PROVIDER_REJECTED_BEFORE_ACCEPTANCE } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { readSessionInputAuthority, type SessionInputReturnedAnswerV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { followInputNeedsYou, isAgentSentInput, isHostAuthoredInputMeta, isHostOnboardingInputMeta, isNextTurnReturnedAnswer, readHostFollowInputMeta } from '@/sync/domains/session/input/hostAuthoredInput';
import { followNoticeSourceKey, groupFollowNoticesBySource } from './followNoticeGroups';
import type { SessionFollowInputV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowInputV1';
import { presentExecutionRunFailureSummary, presentProjectRequesterSignInFailure, presentSessionActivationFailure, presentSessionContinuationFailure, presentSessionRuntimeIssue, type SessionActivationFailurePresentation } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { readConversationGoneIssue, resolveSessionStartFailureNotice } from '@/components/sessions/startFailure/sessionStartFailureNotice';
import { readLatestLocalOutboundPendingUserMessageAt } from '@/sync/domains/messages/outgoingUserMessageActivity';
import { isSessionMachineAccessRemoved } from '@/components/sessions/access/sessionMachineAccessRemoved';
import { readApprovalResultArtifactId } from '@/components/sessions/transcript/references/approvalResultInput';
import { readReturnedAnswerInputMeta } from '@/sync/domains/session/input/returnedAnswer';
import { readSessionReactionWakeMetaV1 } from '@happier-dev/protocol/sessions/messages/sessionReactionWakeV1';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { isSessionHeldByPersonStop } from '@/sync/domains/session/control/sessionStopHold';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';

export { createSessionInputFailureError, getSessionInputFailureLabelKey } from './sessionInputFailureLabel';

export type PendingMessageVisualStateKind =
    /** A new Session's launch owns this first message and has not confirmed it. */
    | 'starting'
    /** That launch ended without the agent accepting the message. */
    | 'launch_failed'
    /** That launch's outcome is unknown: the message may already have reached the agent. */
    | 'launch_unresolved'
    | 'saving'
    | 'send_unconfirmed'
    | 'send_failed'
    | 'cancelling'
    | 'cancel_failed'
    | 'queued'
    | 'delivering'
    | 'materializing'
    | 'blocked'
    /** The Session's Machine access was withdrawn: the message waits, editable, and cannot be sent. */
    | 'held';

export type PendingMessageVisualState = Readonly<{
    kind: PendingMessageVisualStateKind;
    showSpinner: boolean;
    iconName: 'cloud-arrow-up' | 'clock' | 'navigation-arrow' | 'warning-circle';
    statusLabelKey?: TranslationKeyNoParams;
    deliveryBlockedPresentation?: PendingDeliveryBlockedReasonPresentation;
    deliveryMutationPolicy?: 'effect_possible';
    queuedRequestedAction?: NonNullable<PendingMessage['pendingRequestedAction']>['kind'];
    queuedReason?:
        | 'waiting_for_foreground_turn'
        /** Asked to join the running turn, but the agent cannot take it mid-turn right now. */
        | 'steer_unavailable_waiting_for_turn'
        /** The Session waits for a usage limit; the Home holds the message until it resets. */
        | 'waiting_for_quota_reset'
        | 'waiting_for_runtime_activity'
        | 'runtime_activity_unknown'
        | 'waiting_for_predecessor'
        | 'waiting_for_blocked_predecessor'
        | 'waiting_for_runtime'
        | 'unsupported_action';
}>;

export type PendingMessageQueuedStateOptions = Readonly<{
    session?: Pick<Session, 'activeAt' | 'pendingActivationAuthorization' | 'pendingActivationFailureDetails'>
        & Partial<Pick<Session, 'acceptedTeamCredentialBinding' | 'active' | 'lastRuntimeIssue' | 'ownerMetadataView' | 'metadataLayoutVersion'>>
        & Readonly<{ metadata?: object | null }> | null;
    machineAccessRemoved?: boolean;
    hasEarlierRow?: boolean;
    /** An earlier row in this queue is itself blocked, so this one waits behind it. */
    hasBlockedEarlierRow?: boolean;
    hasProviderDeliveryInFlight?: boolean;
    runtimeReachable?: boolean;
    /** The Session's computer is out of reach: a message nobody confirmed waits for it. */
    computerUnreachable?: boolean;
    foregroundState?: PendingForegroundState;
    deliveryTiming?: 'after_foreground_ready' | 'after_runtime_idle';
    runtimeActivity?: 'idle' | 'active' | 'unknown';
    waitsForUsageLimit?: boolean;
}>;

export type PendingDeliveryBlockedReasonPresentation = Readonly<{
    labelKey: TranslationKeyNoParams;
    isUnknown: boolean;
    /** An owner-localized cause that replaces the generic delivery label. */
    message?: string;
    waitsForOwner?: true;
    /**
     * The block is the Session's account, not this message: the Session says it once with this
     * recovery (`resolveSessionDeliveryFailure`), and the row does not repeat the reason.
     */
    recovery?: 'choose_account' | 'new_session';
    /** The cause is the Session's withdrawn Machine access: the row says "Held", as a row held before any claim does. */
    heldByWithdrawal?: true;
    /**
     * The block is the Session's failed start: its start-failure banner states the one cause (and `message` carries
     * that same sentence for readers without the banner); the row's line says only its state.
     */
    statedByStartFailure?: true;
}>;

/**
 * Whether a pending row states its own blocked reason. The block paints it as meta on the
 * row's status line ("Blocked · reason", CALM-1110), wrapping where the row is narrow.
 * Read off the presentation the block renders the reason from, not off a list of kinds. A block the
 * Session owns (its account) is said once by the Session, never on the row.
 */
export function pendingMessageStatesBlockedReason(visualState: PendingMessageVisualState): boolean {
    return visualState.deliveryBlockedPresentation !== undefined && visualState.deliveryBlockedPresentation.recovery === undefined
        && visualState.deliveryBlockedPresentation.statedByStartFailure === undefined;
}

/** The actual pending paint, shared by the presenter, reorder binding and transcript measurement. */
export type PendingMessageContentPresentation = Readonly<{
    isHostInput: boolean;
    reactionWake: boolean;
    /** A new Bot's first-run seed: a quiet host line the person cannot copy, edit or resend; its delivery fails at the Session, not here. */
    hostOnboarding: boolean;
    followInput: SessionFollowInputV1 | null;
    followSourceKey: string | null;
    needsYou: boolean;
    /** A decided approval's answer: Happier's record for the agent, so nobody rewrites, drops or re-authors it here. */
    approvalResult: boolean;
    /** The host's answer to the Agent's question: the Agent reads its payload, so it never opens as text to edit. */
    returnedAnswer: boolean;
    /** Another Session's answer: drawn as the quote it stays after delivery. The person's own answer keeps their bubble. */
    quotedAnswer: SessionInputReturnedAnswerV1 | null;
    /** An Agent wrote it into this Session: an ordinary message whose byline names that Account's Agent. */
    sentByAgent: boolean;
}>;

export type PendingMessagePresentation = PendingMessageContentPresentation & Readonly<{
    message: PendingMessage;
    index: number;
    visualState: PendingMessageVisualState;
    folded: boolean;
    aggregate: boolean;
    count: number;
    opensSourceSession: boolean;
    /** `pendingMessageStatesBlockedReason`, except a new Bot's first-run seed, which never states one. */
    statesBlockedReason: boolean;
    canMutate: boolean;
    canReorder: boolean;
    queueLength: number;
    hasEarlierRow: boolean;
    hasBlockedEarlierRow: boolean;
}>;

export type PendingMessagesPresentation = Readonly<{
    messages: readonly PendingMessage[];
    rows: readonly PendingMessagePresentation[];
    rowsById: ReadonlyMap<string, PendingMessagePresentation>;
    shownRows: readonly PendingMessagePresentation[];
    foldKey: string;
    reorderableIds: ReadonlySet<string>;
    blockedMessage: PendingMessage | null;
    hasProviderDeliveryInFlight: boolean;
    latestLocalOutboundPendingUserMessageAt: number | null;
}>;

export type PendingMessagesPresentationByRecipient = ReadonlyMap<string | undefined, PendingMessagesPresentation>;

export function resolvePendingMessageContentPresentation(message: PendingMessage): PendingMessageContentPresentation {
    const contentOpen = message.pendingDecryptFailure?.kind !== 'decrypt_failed' && message.pendingDecryption?.kind !== 'loading';
    const followInput = contentOpen ? readHostFollowInputMeta(message.rawRecord?.meta, message.pendingHostFollowInput) : null;
    const hostOnboarding = contentOpen && isHostOnboardingInputMeta(message.rawRecord?.meta);
    const approvalResult = contentOpen
        && readApprovalResultArtifactId({ localId: message.localId, meta: message.rawRecord?.meta }) !== null;
    const reactionWake = contentOpen && readSessionReactionWakeMetaV1(message.rawRecord?.meta) !== null;
    const answer = contentOpen ? readReturnedAnswerInputMeta(message.rawRecord?.meta) : null;
    const sentByAgent = contentOpen && isAgentSentInput({ localId: message.localId, meta: message.rawRecord?.meta });
    const quotedAnswer = answer && (answer.senderSessionId || answer.sourceMessageRef) ? answer : null;
    return {
        // A decided approval's result is host input too: its pending record carries host provenance before any
        // Home authority, and its receipt ("Failed · <Action>") is never drawn as the person's own message.
        // A reaction wake is similarly presented as a compact event row rather than a user bubble.
        isHostInput: hostOnboarding || reactionWake || approvalResult
            || (contentOpen && !quotedAnswer && (isHostSentLocalId(message.localId) || (!sentByAgent && isHostAuthoredInputMeta(message.rawRecord?.meta, message.pendingHostFollowInput)))),
        sentByAgent,
        approvalResult,
        returnedAnswer: answer?.outcome === 'answer' || quotedAnswer !== null,
        quotedAnswer,
        reactionWake,
        hostOnboarding,
        followInput,
        followSourceKey: followInput ? followNoticeSourceKey(followInput) : null,
        needsYou: followInput !== null && followInputNeedsYou(followInput),
    };
}

export function resolvePendingMessagesPresentation(
    messages: readonly PendingMessage[],
    options?: Readonly<{ materializingLocalIds?: ReadonlySet<string>; visibleMessageIds?: ReadonlySet<string>;
        /** The complete queue resolved once by the transcript projection, shared across its row hosts. */
        queueContext?: PendingMessagesPresentation;
    }> & Pick<PendingMessageQueuedStateOptions, 'session' | 'machineAccessRemoved'>,
): PendingMessagesPresentation {
    if (options?.queueContext) {
        // A local action can unfold Follow notices. Recompute the containing queue only for that
        // action; ordinary row renders and measurement consume the existing record-derived result.
        const queue = options.materializingLocalIds?.size
            ? resolvePendingMessagesPresentation(messages, { ...options, queueContext: undefined, visibleMessageIds: undefined })
            : options.queueContext;
        const selectedRows = options.visibleMessageIds
            ? Array.from(options.visibleMessageIds, (id) => queue.rowsById.get(id)).filter((row): row is PendingMessagePresentation => row !== undefined)
            : queue.rows;
        const rows = selectedRows.map((row) => {
            const visualState = getPendingMessageVisualState(row.message, { ...options,
                hasProviderDeliveryInFlight: queue.hasProviderDeliveryInFlight });
            return { ...row, visualState,
                statesBlockedReason: !row.hostOnboarding && pendingMessageStatesBlockedReason(visualState) };
        });
        return { ...queue, rows, rowsById: new Map(rows.map((row) => [row.message.id, row])),
            shownRows: rows.filter((row) => !row.folded),
            foldKey: rows.map((row) => `${row.message.id}:${row.folded}:${row.count}`).join('|') };
    }
    const hasProviderDeliveryInFlight = messages.some(isPendingMessageProviderDeliveryInFlight);
    const inputs = messages.map((message, index) => {
        const visualState = getPendingMessageVisualState(message, { ...options, hasProviderDeliveryInFlight });
        return { message, index, visualState, ...resolvePendingMessageContentPresentation(message) };
    });
    const groups = groupFollowNoticesBySource(inputs.map(row => ({ id: row.message.id, followInput: row.followInput,
        foldable: row.visualState.kind === 'queued' || row.visualState.kind === 'delivering' })));
    const blockedIndex = inputs.findIndex((row) => row.visualState.kind === 'blocked');
    let hasEarlierRow = false;
    const rows = inputs.map(row => {
        const group = groups.get(row.message.id);
        const folded = group?.kind === 'folded';
        const aggregate = group?.kind === 'lead';
        const followInput = aggregate ? group.followInput : row.followInput;
        const needsYou = followInput !== null && followInputNeedsYou(followInput);
        const presentation = { ...row, followInput, folded, aggregate, hasEarlierRow, queueLength: messages.length,
            hasBlockedEarlierRow: blockedIndex >= 0 && blockedIndex < row.index,
            followSourceKey: followInput ? followNoticeSourceKey(followInput) : null,
            count: aggregate ? group.count : 1,
            needsYou,
            opensSourceSession: needsYou && followInput !== null && 'sourceSessionId' in followInput.original,
            statesBlockedReason: !row.hostOnboarding && pendingMessageStatesBlockedReason(row.visualState),
            canMutate: !folded && !aggregate,
            canReorder: !folded && !aggregate && row.visualState.deliveryMutationPolicy !== 'effect_possible'
                && !isLaunchOwnedPendingMessage(row.message) };
        hasEarlierRow ||= !isUnacknowledgedLocalPendingMessage(row.message);
        return presentation;
    });
    const visibleRows = options?.visibleMessageIds ? rows.filter(row => options.visibleMessageIds!.has(row.message.id)) : rows;
    return { messages, rows, rowsById: new Map(rows.map((row) => [row.message.id, row])),
        reorderableIds: new Set(rows.filter((row) => row.canReorder).map((row) => row.message.localId ?? row.message.id)),
        blockedMessage: blockedIndex >= 0 ? messages[blockedIndex]! : null,
        hasProviderDeliveryInFlight,
        latestLocalOutboundPendingUserMessageAt: readLatestLocalOutboundPendingUserMessageAt(messages),
        shownRows: visibleRows.filter(row => !row.folded),
        foldKey: visibleRows.map(row => `${row.message.id}:${row.folded}:${row.count}`).join('|') };
}

/** Main and execution-run queues have independent predecessors and reorder scopes. */
export function resolvePendingMessagesPresentationByRecipient(
    messages: readonly PendingMessage[],
): PendingMessagesPresentationByRecipient {
    const queues = new Map<string | undefined, PendingMessage[]>();
    for (const message of messages) {
        const key = message.recipient?.runId;
        const queue = queues.get(key);
        if (queue) queue.push(message);
        else queues.set(key, [message]);
    }
    return new Map(Array.from(queues, ([key, queue]) => [key, resolvePendingMessagesPresentation(queue)]));
}

/** The record-derived paint for measurement, without resolving the queue again at each slot. */
export function resolvePendingMessageRowsForTranscript(
    messages: readonly PendingMessage[],
    queueContexts?: PendingMessagesPresentationByRecipient,
): readonly PendingMessagePresentation[] {
    if (!queueContexts) return resolvePendingMessagesPresentation(messages).shownRows;
    return messages.flatMap((message) => {
        const row = queueContexts.get(message.recipient?.runId)?.rowsById.get(message.id);
        return row && !row.folded ? [row] : [];
    });
}

const blockedReasonLabelKeys = {
    autonomous_check_in: 'settingsCoordination.checkInPaused',
    terminal_composer_draft: 'session.pendingMessages.deliveryBlockedReasons.terminalComposerDraft',
    capture_style_unavailable: 'session.pendingMessages.deliveryBlockedReasons.captureStyleUnavailable',
    provider_unavailable_before_acceptance: 'session.pendingMessages.deliveryBlockedReasons.providerUnavailableBeforeAcceptance',
    ambiguous_terminal_delivery: 'session.pendingMessages.deliveryBlockedReasons.ambiguousTerminalDelivery',
    // An effect may already have started: this row must not read like the "nothing was sent" case.
    delivery_outcome_uncertain: 'session.pendingMessages.deliveryBlockedReasons.deliveryOutcomeUncertain',
    team_access_removed: 'errors.permissionDenied',
    terminal_host_unreachable: 'session.pendingMessages.deliveryBlockedReasons.terminalHostUnreachable',
    runtime_disposed_before_delivery: 'session.pendingMessages.deliveryBlockedReasons.runtimeDisposedBeforeDelivery',
    host_retired_before_dispatch: 'session.pendingMessages.deliveryBlockedReasons.runtimeDisposedBeforeDelivery',
    session_input_target_unavailable: 'session.pendingMessages.deliveryBlockedReasons.targetUnavailable',
    author_must_resend: 'session.pendingMessages.deliveryBlockedReasons.authorMustResend',
    runtime_config_blocked: 'session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked',
    invalid_prompt_text: 'session.pendingMessages.deliveryBlockedReasons.invalidPromptText',
    manual_user_handled: 'session.pendingMessages.deliveryBlockedReasons.manualUserHandled',
    attempt_expired_before_write: 'session.pendingMessages.deliveryBlockedReasons.attemptExpiredBeforeWrite',
    provider_rejected_before_acceptance: 'session.pendingMessages.deliveryBlockedReasons.providerRejectedBeforeAcceptance',
    steering_unavailable: 'session.pendingMessages.deliveryBlockedReasons.steeringUnavailable',
    conditional_steer_unavailable: 'session.pendingMessages.deliveryBlockedReasons.unknown',
    unsupported_action: 'session.pendingMessages.deliveryBlockedReasons.unknown',
    payload_too_large: 'session.pendingMessages.deliveryBlockedReasons.payloadTooLarge',
    unknown: 'session.pendingMessages.deliveryBlockedReasons.unknown',
} satisfies Record<NonNullable<PendingMessage['pendingDeliveryBlockedReason']>, TranslationKeyNoParams>;

/** Refusals only the Session's owner can repair: to an Embed's visitor their message just waits. */
const reasonsWaitingForOwner: ReadonlySet<NonNullable<PendingMessage['pendingDeliveryBlockedReason']>> = new Set([
    'runtime_config_blocked', 'provider_unavailable_before_acceptance', 'session_input_target_unavailable',
    'terminal_host_unreachable', 'terminal_composer_draft', 'capture_style_unavailable',
]);

export function pendingDeliveryWaitsForOwnerInEmbed(
    message: Pick<PendingMessage, 'pendingDeliveryBlockedReason'>,
): boolean {
    return isEmbedWindowContext() && reasonsWaitingForOwner.has(message.pendingDeliveryBlockedReason ?? 'unknown');
}

/** The label of a message its sender took back before any Agent took it, with the reason it had waited. */
export function presentNotDeliveredMessage(message: Pick<UserTextMessage, 'id' | 'localId' | 'notDelivered'>): string | null {
    const facts = message.notDelivered;
    if (!facts) return null;
    if (facts.reason === SESSION_MESSAGE_MOVED_TO_NEW_SESSION_REASON_V1) return t('session.sourceContext.movedAway');
    const inputFailure = getSessionInputFailureLabelKey({ code: facts.reason });
    const blockedReason = normalizePendingDeliveryBlockedReason(facts.reason);
    const blocked = blockedReason ? getPendingDeliveryBlockedReasonPresentation({ id: message.id, localId: message.localId,
        pendingDeliveryBlockedReason: blockedReason, pendingDeliveryRuntimeIssue: facts.runtimeIssueV1 }) : null;
    const cause = inputFailure ? t(inputFailure) : blocked && (blocked.message ?? t(blocked.labelKey));
    return [t('session.pendingMessages.discarded.failedTitle'), cause].filter(Boolean).join(' · ');
}

function getDeliveryMutationPolicy(
    status: PendingDeliveryStatusV1,
): PendingMessageVisualState['deliveryMutationPolicy'] {
    return isPendingDeliveryProviderEffectPossibleV1(status) ? 'effect_possible' : undefined;
}

/** The typed cause of this input's own failed start, never of another input or a later retry. */
function readOwnStartFailure(message: Pick<PendingMessage, 'id' | 'localId'>, session: PendingMessageQueuedStateOptions['session']) {
    const activation = session?.pendingActivationAuthorization;
    return session && activation?.status === 'failed' && activation.requestId === (message.localId ?? message.id)
        && activation.requestedAt > session.activeAt ? session.pendingActivationFailureDetails : null;
}

export function getPendingDeliveryBlockedReasonPresentation(
    message: Pick<PendingMessage, 'id' | 'localId' | 'recipient' | 'pendingDeliveryBlockedReason' | 'pendingDeliveryBlockedReasonRaw' | 'pendingDeliveryStatusRaw' | 'pendingDeliveryRuntimeIssue'>,
    machineAccessRemoved = false,
    session?: PendingMessageQueuedStateOptions['session'],
): PendingDeliveryBlockedReasonPresentation {
    const reason = message.pendingDeliveryBlockedReason ?? 'unknown';
    const continuation = reason === 'provider_rejected_before_acceptance' && session?.active === false
        ? presentSessionContinuationFailure(session.lastRuntimeIssue) : null;
    const runnerAuthorityUnavailable = reason === 'provider_unavailable_before_acceptance'
        && message.pendingDeliveryRuntimeIssue?.code === 'native_agent_privileged_effect_authority_unavailable';
    const requesterSignIn = reason === 'provider_unavailable_before_acceptance'
        ? presentProjectRequesterSignInFailure(message.pendingDeliveryRuntimeIssue?.code, message.pendingDeliveryRuntimeIssue?.failureCause)
        : null;
    const providerRefusal = reason === 'provider_rejected_before_acceptance' || runnerAuthorityUnavailable
        ? presentSessionRuntimeIssue(message.pendingDeliveryRuntimeIssue) : null;
    const providerMessage = runnerAuthorityUnavailable ? providerRefusal?.cause : providerRefusal?.transcriptSummary ?? providerRefusal?.cause;
    // A claim the Machine check refused after the withdrawal: say the Session's own withdrawal words, as its banner
    // and a held queued row do, instead of the generic block.
    const cause = machineAccessRemoved && (reason === 'runtime_config_blocked' || reason === 'session_input_target_unavailable')
        ? t('session.accessWithdrawn') : null;
    // A provider that never took the message because the Session's start failed: the start-failure banner's typed
    // cause is the one reason, with its step naming this row's Deliver (the row is the queued message).
    const conversationGoneIssue = readConversationGoneIssue(message.pendingDeliveryRuntimeIssue);
    // A message no start took, because the conversation is gone, waits for the same Continue as one the Agent refused.
    const neverTaken = reason === 'session_input_target_unavailable' && !message.pendingDeliveryRuntimeIssue && session?.active === false
        && readConversationGoneIssue(session.lastRuntimeIssue) !== null;
    const startFailure = !cause && !runnerAuthorityUnavailable && !requesterSignIn
        && (reason === 'provider_unavailable_before_acceptance' || conversationGoneIssue || neverTaken) && session
        ? resolveSessionStartFailureNotice({ issue: session.lastRuntimeIssue, sessionActive: session.active === true, session,
            queuedInputDeliverable: true, conversationGoneIssue }) : null;
    const refusedStart = !cause && reason === 'session_input_target_unavailable'
        ? presentSessionActivationFailure(readOwnStartFailure(message, session)) : null;
    // The Run this message waited for ended for a reason of its own; the message says it as that Run's row does.
    const endedRun = !cause && reason === 'session_input_target_unavailable' && message.pendingDeliveryRuntimeIssue
        ? presentExecutionRunFailureSummary({ code: message.pendingDeliveryRuntimeIssue.code,
            runtimeIssueV1: message.pendingDeliveryRuntimeIssue }) : null;
    const startNotPossible = !startFailure && refusedStart?.recovery === 'new_session' ? refusedStart : null;
    const lostInitialCloudReceipt = reason === 'delivery_outcome_uncertain'
        && message.pendingDeliveryRuntimeIssue?.code === 'cloud_initial_receipt_unknown';
    return {
        labelKey: lostInitialCloudReceipt ? 'session.pendingMessages.deliveryBlockedReasons.initialCloudDeliveryUncertain'
            // Only opened, never run by Happier: there is nothing to resume, taking it over helps.
            : reason === 'session_input_target_unavailable' && session
                && isExternalSessionTakeoverRequiredV1(readSessionOwnerMetadataView(session))
                ? 'session.pendingMessages.admissionRejected.takeoverRequired'
            // The start it waited for failed and the Session runs again since: nothing to resume, the row's Send now sends it.
            : reason === 'session_input_target_unavailable' && session?.active === true && !message.recipient
                ? 'session.pendingMessages.discarded.failedTitle'
                : blockedReasonLabelKeys[reason] ?? blockedReasonLabelKeys.unknown,
        // An Embed's visitor reads the kind of refusal only: its cause can name the owner's Provider or account, and its repair is theirs.
        ...(isEmbedWindowContext() ? pendingDeliveryWaitsForOwnerInEmbed(message)
            ? { message: t('session.embedded.messageWaits'), waitsForOwner: true as const }
            : {} : {
            ...(cause ? { message: cause, heldByWithdrawal: true as const } : {}),
            ...(requesterSignIn ? { message: requesterSignIn } : {}),
            ...(providerMessage ? { message: providerMessage } : {}),
            ...(startFailure ? { message: startFailure.message, statedByStartFailure: true as const } : {}),
            ...(endedRun ? { message: [endedRun.summary, endedRun.reset].filter(Boolean).join(' · ') } : {}),
            ...(startNotPossible ? { message: startNotPossible.message } : {}),
            ...(continuation || startNotPossible ? { recovery: 'new_session' as const }
                : reason === 'runtime_config_blocked' && !machineAccessRemoved ? { recovery: 'choose_account' as const } : {}),
        }),
        isUnknown:
            reason === 'unknown'
            || typeof message.pendingDeliveryBlockedReasonRaw === 'string'
            || typeof message.pendingDeliveryStatusRaw === 'string',
    };
}

/**
 * The one Session-level delivery failure for a queued message blocked by runtime configuration.
 * The composer shows this cause and its recovery for the blocked input.
 */
export function resolveSessionDeliveryFailure(
    messages: readonly PendingMessage[],
    session: PendingMessageQueuedStateOptions['session'],
    machineAccessRemoved: boolean,
): SessionActivationFailurePresentation | null {
    for (const message of messages) {
        if (message.pendingDeliveryStatus !== 'blocked') continue;
        const recovery = getPendingDeliveryBlockedReasonPresentation(message, machineAccessRemoved, session).recovery;
        if (!recovery) continue;
        const continuation = recovery === 'new_session' ? presentSessionContinuationFailure(session?.lastRuntimeIssue) : null;
        return continuation ?? presentSessionActivationFailure(readOwnStartFailure(message, session), message.pendingDeliveryRuntimeIssue);
    }
    return null;
}

/** Whether opening this message's Session again is what its refusal waits for. */
export function isPendingMessageBlockedUntilRestart(message: PendingMessage): boolean {
    return message.pendingDeliveryStatus === 'blocked' && message.pendingDeliveryRuntimeIssue !== undefined
        && presentSessionActivationFailure(null, message.pendingDeliveryRuntimeIssue).recovery === 'restart';
}

/**
 * Does a pending message row paint the IN-FLOW action row under its bubble?
 *
 * `PendingMessagesTranscriptBlock` renders `isWeb ? <copy/send actions> : canReorder ? <drag
 * handle> : null` — so a pending row on native paints nothing there unless the queue is reorderable,
 * which is exactly the shape a send creates. This is the single owner of that decision because it is
 * height-bearing: the size estimate modelled the row unconditionally 20px taller than native paints
 * it, and Legend accumulates that into a gap under the tail on every send.
 *
 * `canReorderPendingMessages` is decided PER ROW here, from that row's own delivery-mutation policy,
 * because this repo gates the reorder handle per row rather than for the whole block.
 */
export function paintsPendingMessageActionRow(params: Readonly<{
    platformIsWeb: boolean;
    canReorderPendingMessages: boolean;
}>): boolean {
    return params.platformIsWeb || params.canReorderPendingMessages;
}

export function isPendingMessageProviderDeliveryInFlight(message: PendingMessage): boolean {
    return message.pendingDeliveryStatus === 'server_delivering';
}

export function getPendingMessageVisualState(
    message: PendingMessage,
    options?: Readonly<{ materializingLocalIds?: ReadonlySet<string> }> & PendingMessageQueuedStateOptions,
): PendingMessageVisualState {
    const localId = typeof message.localId === 'string' ? message.localId : message.id;
    // A message whose fate only the person can decide stays as it is while they are asked, and until the Home answers.
    const awaitsDecision = message.pendingDeliveryStatus === 'blocked' && message.pendingDeliveryBlockedReason === 'delivery_outcome_uncertain';
    if (options?.materializingLocalIds?.has(localId) && !awaitsDecision) {
        return {
            kind: 'materializing',
            showSpinner: true,
            iconName: 'navigation-arrow',
        };
    }

    const hasDurableServerPendingTruth = message.source === 'server_pending';
    if (isRetryableNewSessionFirstTurn(message)) {
        const failure = message.pendingLaunch;
        return {
            kind: 'send_failed', showSpinner: false, iconName: 'warning-circle',
            deliveryBlockedPresentation: failure.state === 'failed'
                ? { labelKey: 'newSession.initialInputRejectedTitle', isUnknown: false, message: failure.message }
                : {
                    labelKey: 'newSession.initialInputNotConfirmedTitle',
                    isUnknown: true,
                    message: t('session.pendingMessages.deliveryBlockedReasons.deliveryOutcomeUncertain'),
                },
        };
    }
    // The Session's start-failure banner is the one voice for a start that failed: the launch row stops
    // saying "starting" and carries no second cause.
    if (!hasDurableServerPendingTruth && (message.pendingLaunch?.state === 'starting' || message.pendingLaunch?.state === 'failed')
        && options?.session && resolveSessionStartFailureNotice({
            issue: options.session.lastRuntimeIssue, sessionActive: options.session.active === true }) !== null) {
        return { kind: 'launch_failed', showSpinner: false, iconName: 'warning-circle' };
    }
    if (!hasDurableServerPendingTruth && message.pendingLaunch?.state === 'starting') {
        return { kind: 'starting', showSpinner: true, iconName: 'cloud-arrow-up' };
    }
    if (!hasDurableServerPendingTruth && message.pendingLaunch?.state === 'unresolved') {
        // Said once, on the row's own status line; no notice repeats the unknown outcome.
        return { kind: 'launch_unresolved', showSpinner: false, iconName: 'warning-circle' };
    }
    if (!hasDurableServerPendingTruth && message.pendingLaunch?.state === 'failed') {
        return {
            kind: 'launch_failed',
            showSpinner: false,
            iconName: 'warning-circle',
            deliveryBlockedPresentation: {
                labelKey: 'session.pendingMessages.deliveryStatus.notStarted',
                isUnknown: false,
                message: message.pendingLaunch.message,
            },
        };
    }
    if (!hasDurableServerPendingTruth && message.pendingOutboxOperation === 'cancel') {
        return message.sendState === 'failed'
            ? { kind: 'cancel_failed', showSpinner: false, iconName: 'warning-circle' }
            : { kind: 'cancelling', showSpinner: true, iconName: 'clock' };
    }
    if (!hasDurableServerPendingTruth && message.sendState === 'failed') {
        return {
            kind: 'send_failed',
            showSpinner: false,
            iconName: 'warning-circle',
        };
    }
    if (!hasDurableServerPendingTruth && message.sendState === 'unconfirmed') {
        return {
            kind: 'send_unconfirmed',
            statusLabelKey: 'session.pendingMessages.deliveryBlockedReasons.deliveryOutcomeUncertain',
            showSpinner: true,
            iconName: 'cloud-arrow-up',
            ...(message.source === 'local_outbound' && !message.pendingOutboxOperation ? { deliveryMutationPolicy: 'effect_possible' } : {}),
        };
    }

    if (isUnacknowledgedLocalPendingMessage(message)) {
        return {
            kind: 'saving',
            statusLabelKey: 'runs.send.sendingLabel',
            showSpinner: true,
            iconName: 'cloud-arrow-up',
        };
    }

    if (message.pendingDeliveryStatus === 'blocked') {
        const deliveryMutationPolicy = getDeliveryMutationPolicy({
            status: 'blocked',
            reason: message.pendingDeliveryBlockedReason ?? 'unknown',
        });
        return {
            kind: 'blocked',
            showSpinner: false,
            iconName: 'warning-circle',
            deliveryBlockedPresentation: getPendingDeliveryBlockedReasonPresentation(message, options?.machineAccessRemoved, options?.session),
            ...(deliveryMutationPolicy ? { deliveryMutationPolicy } : {}),
        };
    }

    if (message.pendingDeliveryStatus === 'external_handoff') {
        return {
            kind: 'delivering',
            showSpinner: false,
            iconName: 'navigation-arrow',
            deliveryMutationPolicy: getDeliveryMutationPolicy({ status: 'external_handoff' }),
        };
    }

    if (message.pendingDeliveryStatus === 'server_delivering') {
        // Taken but not confirmed, and its computer is gone: it waits. Its effect stays possible, so
        // the row still offers nothing that would change or repeat the message.
        if (options?.computerUnreachable) {
            return {
                kind: 'queued',
                showSpinner: false,
                iconName: 'clock',
                queuedReason: 'waiting_for_runtime',
                deliveryMutationPolicy: getDeliveryMutationPolicy({ status: 'delivering' }),
            };
        }
        return {
            kind: 'delivering',
            showSpinner: true,
            iconName: 'navigation-arrow',
            deliveryMutationPolicy: getDeliveryMutationPolicy({ status: 'delivering' }),
        };
    }

    // A withdrawal the Session already carries holds its queued words: say so with the Session's own reason,
    // before any later claim reaches the Machine check. The text stays the person's to edit.
    if (options?.machineAccessRemoved) {
        return {
            kind: 'held',
            showSpinner: false,
            iconName: 'clock',
            deliveryBlockedPresentation: { labelKey: 'session.accessWithdrawn', isUnknown: false },
        };
    }

    const queuedRequestedAction = message.pendingRequestedAction?.kind ?? 'enqueue';
    const queuedReason = derivePendingMessageQueuedReason(message, {
        hasEarlierRow: options?.hasEarlierRow ?? false,
        hasBlockedEarlierRow: options?.hasBlockedEarlierRow ?? false,
        hasProviderDeliveryInFlight: options?.hasProviderDeliveryInFlight ?? false,
        runtimeReachable: options?.runtimeReachable !== false && !options?.computerUnreachable,
        foregroundState: options?.foregroundState ?? 'ready',
        deliveryTiming: options?.deliveryTiming ?? 'after_foreground_ready',
        runtimeActivity: options?.runtimeActivity ?? 'unknown',
        waitsForUsageLimit: options?.waitsForUsageLimit ?? false,
    });
    return {
        kind: 'queued',
        showSpinner: false,
        iconName:
            queuedRequestedAction === 'steer_now'
            || queuedRequestedAction === 'send_now'
                ? 'navigation-arrow'
                : queuedReason === 'unsupported_action'
                    ? 'warning-circle'
                    : 'clock',
        queuedRequestedAction,
        ...(queuedReason ? { queuedReason } : {}),
    };
}

function derivePendingMessageQueuedReason(
    message: PendingMessage,
    context: Required<Omit<PendingMessageQueuedStateOptions, 'session' | 'machineAccessRemoved' | 'computerUnreachable'>>,
): PendingMessageVisualState['queuedReason'] {
    if (message.pendingRequestedActionMalformed === true) return 'unsupported_action';
    const action = message.pendingRequestedAction?.kind ?? 'enqueue';
    // The queue's first message says the limit; the rows behind it wait for that message, as elsewhere.
    if (context.waitsForUsageLimit && action !== 'send_now' && action !== 'steer_now'
        && !context.hasProviderDeliveryInFlight && !context.hasEarlierRow) return 'waiting_for_quota_reset';
    // The Home says a message waits for its computer before the Session itself is known to have stopped.
    if (!context.runtimeReachable || message.pendingActivationHoldReason) return 'waiting_for_runtime';

    if (context.hasProviderDeliveryInFlight) return 'waiting_for_predecessor';
    const waitsForBackground = context.deliveryTiming === 'after_runtime_idle' && context.runtimeActivity === 'active';
    if (resolvePendingPriorityInvocation(action, context.foregroundState, waitsForBackground)) return undefined;
    if (context.hasBlockedEarlierRow) return 'waiting_for_blocked_predecessor';
    if (context.hasEarlierRow) return 'waiting_for_predecessor';
    if (context.foregroundState !== 'ready') {
        return action === 'steer_if_active' && context.foregroundState === 'active_unsteerable'
            ? 'steer_unavailable_waiting_for_turn'
            : 'waiting_for_foreground_turn';
    }
    if (context.deliveryTiming !== 'after_runtime_idle') return undefined;
    if (context.runtimeActivity === 'active') return 'waiting_for_runtime_activity';
    if (context.runtimeActivity !== 'idle') return 'runtime_activity_unknown';
    return undefined;
}

/** The launch of a new Session owns this row; Message writers never act on it (one writer per input). */
export function isLaunchOwnedPendingMessage(message: PendingMessage): boolean {
    return message.source !== 'server_pending' && message.pendingLaunch !== undefined;
}

export type RetryableNewSessionFirstTurn = PendingMessage & {
    localId: string;
    pendingLaunch: Extract<NonNullable<PendingMessage['pendingLaunch']>, { state: 'failed' | 'unresolved' }>;
};

export function isRetryableNewSessionFirstTurn(message: PendingMessage): message is RetryableNewSessionFirstTurn {
    return isLaunchOwnedPendingMessage(message) && message.sendState === 'failed' && typeof message.localId === 'string'
        && (message.pendingLaunch?.state === 'unresolved' || message.pendingLaunch?.state === 'failed');
}

/** An unsent message belongs to the Account that wrote it; nobody else sees, resends or removes it. */
export function isAnotherAccountsUnsentMessage(message: PendingMessage, viewer: ServerAccountScope | null): boolean {
    const isViewer = (author: Readonly<{ serverId: string; accountId: string }>) => viewer !== null
        && author.accountId === viewer.accountId && areServerProfileIdentifiersEquivalent(author.serverId, viewer.serverId);
    if (isRetryableNewSessionFirstTurn(message)) return !message.accountActor || !isViewer(message.accountActor);
    return viewer !== null && message.source === 'local_outbound'
        && message.pendingOutboxScope !== undefined && !isViewer(message.pendingOutboxScope);
}

/** The viewer wrote this message in this Session, so its words may return to their composer. A helper Run's message has no way back. */
export function isPendingMessageReturnableTo(message: PendingMessage | DiscardedPendingMessage, viewer: ServerAccountScope | null): boolean {
    const author = message.accountActor;
    return Boolean(viewer && author && author.accountId === viewer.accountId && !message.pendingSentWithLimitedAccess && !message.recipient
        && areServerProfileIdentifiersEquivalent(author.serverId, viewer.serverId));
}

/**
 * How Edit works for a message. Once the Session's computer has taken a message in, the transcript holds it and the Home
 * doesn't deliver a changed version, also after the agent refused it. A message under "Not sent" is no longer delivered
 * either. Edit then takes the text back to the composer, to be
 * sent as a new message in the mode chosen there: only its writer can do that, and the composer has no way to a helper Run.
 */
export function resolvePendingMessageEditMode(message: PendingMessage | DiscardedPendingMessage, viewer: ServerAccountScope | null): 'edit' | 'withdraw' | null {
    const takenIn = 'discardedAt' in message || message.pendingDeliveryBlockedReason === PROVIDER_REJECTED_BEFORE_ACCEPTANCE
        || readSessionInputAuthority(message.rawRecord?.meta, 'stored') !== null;
    if (!takenIn) return 'edit';
    return isPendingMessageReturnableTo(message, viewer) ? 'withdraw' : null;
}

export function hasOrdinaryRowForFirstTurn(messages: readonly PendingMessage[], localId: string, viewer: ServerAccountScope | null): boolean {
    return messages.some((message) => message.localId === localId && !isLaunchOwnedPendingMessage(message)
        && !isAnotherAccountsUnsentMessage(message, viewer));
}

export function isReadablePendingMessage(message: PendingMessage, messages: readonly PendingMessage[], viewer: ServerAccountScope | null): boolean {
    return !isAnotherAccountsUnsentMessage(message, viewer)
        // Sending it again gives the message its ordinary row, which then speaks for it.
        && !(isRetryableNewSessionFirstTurn(message) && hasOrdinaryRowForFirstTurn(messages, message.localId, viewer));
}

/** The composer still holds exactly the first message a notice offers to send again. */
export function findUneditedFirstTurn(messages: readonly PendingMessage[], viewer: ServerAccountScope, composerText: string): RetryableNewSessionFirstTurn | null {
    return messages.find((message): message is RetryableNewSessionFirstTurn => isRetryableNewSessionFirstTurn(message)
        && message.text.trim() === composerText.trim() && isReadablePendingMessage(message, messages, viewer)) ?? null;
}

export function isUnacknowledgedLocalPendingMessage(message: PendingMessage): boolean {
    return message.source === 'local_outbound' && !isAcceptedLocalPendingProjection(message);
}

export function isAcceptedLocalPendingProjection(message: PendingMessage): boolean {
    return message.deliveryStatus === 'accepted' && message.source !== 'server_pending';
}

/**
 * Shared by row actions and the empty-composer shortcut; in-flight custody stays with its sender. Nothing is
 * sent while the Session carries the person's withdrawn Machine access.
 */
export function canUseDirectPendingDeliveryActions(
    message: PendingMessage,
    visualState = getPendingMessageVisualState(message),
    session?: Pick<Session, 'active' | 'pendingActivationAuthorization'> & Readonly<{ metadata: object | null }>
        & Partial<HeldDeliverySession & Pick<Session, 'accessLevel' | 'runtimePlacement'>> | null,
): boolean {
    const deliveryState = visualState.kind === 'materializing' ? getPendingMessageVisualState(message) : visualState;
    // Sending now starts a closed Session; a person who may not start it has only the owner's Resume to wait for.
    if (session?.access && session.active !== true && !canStartSession(session)
        && !canDeliverHeldInputByResume(session)) return false;
    return !isManagedPendingInputAwaitingWake(message, session)
        && !isSessionMachineAccessRemoved({ session })
        && !isLaunchOwnedPendingMessage(message)
        && !isNextTurnReturnedAnswer(message)
        && message.source !== 'local_outbound'
        && !isAcceptedLocalPendingProjection(message)
        && message.pendingDecryptFailure?.kind !== 'decrypt_failed'
        && message.pendingDecryption?.kind !== 'loading'
        && !message.pendingOutboxOperation
        && deliveryState.kind !== 'cancelling'
        && deliveryState.kind !== 'cancel_failed'
        && deliveryState.deliveryMutationPolicy !== 'effect_possible';
}

/**
 * Whether a queued row offers its own Deliver step, for the start-failure banner's step. `null` while the queue is
 * not read yet or a queued message is still decrypting: the banner waits for that answer instead of saying one step
 * on a cold load and another once the message has decrypted.
 */
export function readQueuedInputDeliverable(
    messages: readonly PendingMessage[],
    session: Parameters<typeof canUseDirectPendingDeliveryActions>[2],
    queueSettled: boolean,
): boolean | null {
    if (!queueSettled || messages.some(message => message.pendingDecryption?.kind === 'loading')) return null;
    return messages.some(message => canUseDirectPendingDeliveryActions(message, undefined, session));
}

type HeldDeliverySession = Pick<Session, 'active' | 'access' | 'archivedAt' | 'metadataLayoutVersion'
    | 'ownerMetadataView' | 'pendingActivationAuthorization'> & Readonly<{ metadata: object | null }>;

/**
 * On a Session a person stopped, a held original is delivered by resuming the Session for it (the composer's
 * Resume owner takes the exact original), so "Send now" is not a second way to do the same thing.
 */
export function sessionDeliversHeldInputByResume(session: HeldDeliverySession | null | undefined): boolean {
    return session != null && session.active !== true && isSessionHeldByPersonStop(session);
}

/** Anyone who may send to the Session may wake it for a held original (owner ruling 2026-11-23); nobody else. */
export function canDeliverHeldInputByResume(session: HeldDeliverySession | null | undefined): boolean {
    return sessionDeliversHeldInputByResume(session) && session?.access?.capabilities.submitAgentInput === true;
}

/**
 * A queued row offers "Deliver and resume": the one next step on that stopped Session (PF1). The start-failure
 * banner's Retry runs the same Resume without the message, so it stands down while this holds.
 */
export function offersPendingDeliverAndResume(
    messages: readonly PendingMessage[],
    session: HeldDeliverySession | null | undefined,
): boolean {
    return canDeliverHeldInputByResume(session) && messages.some(message => canUseDirectPendingDeliveryActions(message, undefined, session));
}
