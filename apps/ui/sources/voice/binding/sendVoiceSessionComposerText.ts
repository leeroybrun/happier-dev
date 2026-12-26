import {
    isVoiceTextTurnRejectedBeforeEffectError,
    type VoiceAdapterController,
} from '@/voice/session/types';
import { randomUUID } from '@/platform/randomUUID';
import { sync } from '@/sync/sync';
import type { PendingMessageEnqueueResultV2 } from '@/sync/engine/pending/pendingQueueV2';
import type { PendingDeliveryBlockedReason } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import type { VoiceVisualMediaResult } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';
import {
    buildRealtimeConversationTurnMeta,
    type RealtimeConversationTurnSource,
} from '@/voice/transcript/voiceConversationTranscript';

import { voiceSessionBindingStore } from './voiceConversationBindingStore';
import { resolveVoiceSessionComposerRouting } from './voiceSessionComposerRouting';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import {
    getGlobalVoiceVisualAttemptId, getRegisteredVoiceVisualFeature, getVoiceSessionPresentedAttemptId,
    getVoiceSessionPresentedBinding, recordVoiceSessionFirstSuccessInput,
} from '@/voice/session/voiceSessionStore';
import { areSessionAddressesEqual } from '@/sync/domains/session/sessionAddress';
import { areServerAccountScopesEqual } from '@/sync/domains/scope/serverAccountScope';
import { prepareMountedVoiceVisualTurn, type MountedVoiceVisualTurn, type VoiceVisualFeatureRegistration } from '@/voice/visual/registerVoiceVisualFeature';
import { readSafeVoiceRuntimeFailureCode, readSafeVoiceRuntimeFailureFacts, type VoiceRuntimeFailureCause } from '@/voice/runtime/voiceRuntimeFailureCode';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { log } from '@/log';

export type VoiceTextTurnPendingPort = Readonly<{
    enqueuePendingMessage(params: Readonly<{
        conversationSessionId: string;
        text: string;
        localId: string;
        source?: RealtimeConversationTurnSource;
    }>): Promise<PendingMessageEnqueueResultV2>;
    blockPendingDelivery(params: Readonly<{
        conversationSessionId: string;
        localId: string;
        reason: PendingDeliveryBlockedReason;
    }>): Promise<void>;
    markPendingDeliveryHandled(params: Readonly<{
        conversationSessionId: string;
        localId: string;
    }>): Promise<void>;
}>;

export type DurableVoiceTextTurnResult = Readonly<{
    failureCause?: VoiceRuntimeFailureCause;
    /** Native/provider turn dispatch, not the persistence outcome of the Pending input. */
    effectAttempted?: boolean;
    cause?: unknown;
}> & (
    | Readonly<{
        ok: true;
        localId: string;
        disposition: 'pending' | 'settled' | 'accepted_unsettled' | 'ambiguous';
        message?: string;
        errorCode?: string;
    }>
    | Readonly<{
        ok: false;
        reason: 'send_failed' | 'cancelled' | 'terminal_rejected';
        localId: string;
        message?: string;
        errorCode?: string;
    }>);

function retainDurableVoiceTextTurnFailure(
    result: DurableVoiceTextTurnResult,
    cause: unknown,
    enqueueFailure = false,
): DurableVoiceTextTurnResult {
    const facts = enqueueFailure
        // Native/provider turn dispatch cannot begin before enqueue acknowledges custody.
        // Pending persistence may still be indeterminate; its outbox stays owned.
        ? { failureCause: projectActionFailureCauseV1(cause, 'voice.pending.enqueue'), effectAttempted: false }
        : readSafeVoiceRuntimeFailureFacts(cause);
    return Object.defineProperty({ ...result, ...facts }, 'cause', { value: cause });
}

/** One failure reconstruction for Local Voice and both QA entry points. */
export function createDurableVoiceTextTurnError(result: DurableVoiceTextTurnResult): Error {
    const code = result.errorCode ?? (!result.ok ? result.reason
        : result.disposition === 'ambiguous' ? 'voice_turn_dispatch_ambiguous' : 'voice_turn_pending');
    return Object.assign(new Error(!result.ok ? result.message ?? result.reason : code, { cause: result.cause }), {
        code,
        ...(result.failureCause ? { failureCause: result.failureCause } : {}),
        ...(result.effectAttempted !== undefined ? { effectAttempted: result.effectAttempted } : {}),
    });
}

export const voiceTextTurnPendingPort: VoiceTextTurnPendingPort = {
    enqueuePendingMessage: async ({ conversationSessionId, text, localId, source }) =>
        await sync.enqueuePendingMessage(conversationSessionId, text, undefined, buildRealtimeConversationTurnMeta(source), {
            localId,
            deliveryMode: 'external_handoff',
            requestedAction: { v: 1, kind: 'send_now' },
            hostAdmissionOrigin: 'voice',
        }),
    blockPendingDelivery: async ({ conversationSessionId, localId, reason }) =>
        await sync.blockPendingDelivery(conversationSessionId, localId, reason),
    markPendingDeliveryHandled: async ({ conversationSessionId, localId }) =>
        await sync.markPendingDeliveryHandled(conversationSessionId, localId),
};

function readVoiceTextTurnErrorMessage(error: unknown): string | undefined {
    return error instanceof Error && error.message.trim() ? error.message : undefined;
}

function combineVoiceTextTurnSettlementError(
    dispatchError: unknown,
    settlementError: unknown,
): string | undefined {
    const dispatchMessage = readVoiceTextTurnErrorMessage(dispatchError);
    const settlementMessage = readVoiceTextTurnErrorMessage(settlementError);
    if (!settlementMessage) return dispatchMessage;
    const settlementDetail = `pending settlement failed: ${settlementMessage}`;
    return dispatchMessage ? `${dispatchMessage}; ${settlementDetail}` : settlementDetail;
}

export async function submitDurableVoiceTextTurn(params: Readonly<{
    conversationSessionId: string;
    text: string;
    localId?: string;
    source?: RealtimeConversationTurnSource;
    pendingPort?: VoiceTextTurnPendingPort;
    dispatch(params: Readonly<{
        localId: string;
        deliveryCommand: 'interrupt_and_send';
        onAccepted(): Promise<void>;
    }>): Promise<void>;
}>): Promise<DurableVoiceTextTurnResult> {
    const requestedLocalId = typeof params.localId === 'string' && params.localId.trim().length > 0
        ? params.localId
        : '';
    const localId = requestedLocalId || randomUUID();
    const attemptId = getVoiceSessionPresentedAttemptId();
    const lifetime = captureActiveServerAccountScopeLifetime();
    const pendingPort = params.pendingPort ?? voiceTextTurnPendingPort;
    let enqueueResult: Awaited<ReturnType<VoiceTextTurnPendingPort['enqueuePendingMessage']>>;
    try {
        enqueueResult = await pendingPort.enqueuePendingMessage({
            conversationSessionId: params.conversationSessionId,
            text: params.text,
            localId,
            ...(params.source ? { source: params.source } : {}),
        });
    } catch (error) {
        const errorCode = readSafeVoiceRuntimeFailureCode(error);
        return retainDurableVoiceTextTurnFailure({
            ok: false,
            reason: 'send_failed',
            localId,
            ...(errorCode ? { errorCode } : {}),
            ...(error instanceof Error && error.message.trim() ? { message: error.message } : {}),
        }, error, true);
    }
    if (enqueueResult.localId !== localId) {
        return { ok: false, reason: 'send_failed', localId, message: 'voice_pending_local_id_mismatch' };
    }
    if (enqueueResult.cancelled === true) return { ok: false, reason: 'cancelled', localId };
    if (enqueueResult.terminal === true) {
        return enqueueResult.accepted
            ? { ok: true, localId, disposition: 'settled' }
            : { ok: false, reason: 'terminal_rejected', localId };
    }
    if (enqueueResult.settled === true) return { ok: true, localId, disposition: 'settled' };
    if (enqueueResult.accepted === false) {
        const result = { ok: true, localId, disposition: 'pending' } as const;
        return 'failure' in enqueueResult
            ? retainDurableVoiceTextTurnFailure(result, enqueueResult.failure, true)
            : result;
    }
    if (enqueueResult.externalHandoffClaimed !== true) {
        return {
            ok: false,
            reason: 'send_failed',
            localId,
            message: 'voice_pending_external_handoff_not_claimed',
        };
    }

    let acceptanceStarted = false;
    let acceptanceSettled = false;
    let acceptanceSettlementError: unknown;
    let acceptancePromise: Promise<void> | null = null;
    const onAccepted = async (): Promise<void> => {
        if (acceptanceStarted) return;
        acceptanceStarted = true;
        if (attemptId && lifetime) recordVoiceSessionFirstSuccessInput({ attemptId, lifetime,
            conversationSessionId: params.conversationSessionId, localId });
        acceptancePromise = pendingPort.markPendingDeliveryHandled({
            conversationSessionId: params.conversationSessionId,
            localId,
        }).then(() => {
            acceptanceSettled = true;
        }, (error: unknown) => {
            acceptanceSettlementError = error;
            // Provider acceptance already happened. A failed bookkeeping write
            // retains pending custody without aborting the admitted reply.
            log.log(`[voicePendingSettlement] ${JSON.stringify({
                phase: 'handled',
                errorCode: readSafeVoiceRuntimeFailureCode(error) ?? 'voice_pending_settlement_failed',
            })}`);
        });
        // Custody was admitted before dispatch. Let the accepted reply stream
        // while the tracked bookkeeping write settles; join it below before
        // returning the durable submission result.
    };

    let dispatchFailure: Readonly<{ error: unknown }> | null = null;
    try {
        await params.dispatch({ localId, deliveryCommand: 'interrupt_and_send', onAccepted });
        if (!acceptanceStarted) throw new Error('voice_turn_acceptance_not_reported');
    } catch (error) {
        dispatchFailure = { error };
    }
    // A dispatcher may acknowledge acceptance without awaiting the durable
    // settlement write (or abandon it on abort), so the write can still be in
    // flight here. Settlement is only known once that write resolved.
    await acceptancePromise;

    if (dispatchFailure) {
        const { error } = dispatchFailure;
        const errorCode = readSafeVoiceRuntimeFailureCode(error);
        if (acceptanceSettled) {
            return {
                ok: true,
                localId,
                disposition: 'settled',
                ...(errorCode ? { errorCode } : {}),
                ...(readVoiceTextTurnErrorMessage(error)
                    ? { message: readVoiceTextTurnErrorMessage(error) }
                    : {}),
            };
        }
        const typedBeforeEffectRejection = isVoiceTextTurnRejectedBeforeEffectError(error)
            ? error
            : null;
        const definiteRejection = typedBeforeEffectRejection !== null;
        let settlementError: unknown;
        try {
            await pendingPort.blockPendingDelivery({
                conversationSessionId: params.conversationSessionId,
                localId,
                reason: typedBeforeEffectRejection?.pendingDeliveryBlockedReason
                    ?? 'delivery_outcome_uncertain',
            });
        } catch (blockError) {
            settlementError = blockError;
        }
        const message = combineVoiceTextTurnSettlementError(error, settlementError);
        if (definiteRejection) {
            return retainDurableVoiceTextTurnFailure({
                ok: false,
                reason: 'terminal_rejected',
                localId,
                ...(errorCode ? { errorCode } : {}),
                ...(message ? { message } : {}),
            }, error);
        }
        return retainDurableVoiceTextTurnFailure({
            ok: true,
            localId,
            disposition: 'ambiguous',
            ...(errorCode ? { errorCode } : {}),
            ...(message ? { message } : {}),
        }, error);
    }
    if (!acceptanceSettled) {
        const message = combineVoiceTextTurnSettlementError(undefined, acceptanceSettlementError);
        const errorCode = readSafeVoiceRuntimeFailureCode(acceptanceSettlementError) ?? 'voice_pending_settlement_failed';
        return {
            ok: true,
            localId,
            disposition: 'accepted_unsettled',
            errorCode,
            ...(message ? { message } : {}),
        };
    }
    return { ok: true, localId, disposition: 'settled' };
}

export async function sendVoiceSessionComposerText(params: Readonly<{
    conversationSessionId: string;
    text: string;
    store?: typeof voiceSessionBindingStore;
    sessionMetadata?: unknown;
    getAdapter: (adapterId: string) => VoiceAdapterController | null;
    localId?: string;
    pendingPort?: VoiceTextTurnPendingPort;
    visual?: Omit<MountedVoiceVisualTurn, 'turnId' | 'text' | 'audio'> & Readonly<{ attemptId: string }>;
    visualObservation?: Pick<MountedVoiceVisualTurn, 'accountScope'> & Readonly<{ label: string }>;
}>): Promise<
    | DurableVoiceTextTurnResult
    | { ok: false; reason: 'not_voice_session' | 'adapter_unavailable'; message?: string }
    | { ok: false; reason: 'visual_turn_refused'; errorCode: Extract<VoiceVisualMediaResult<never>, { status: 'refused' }>['code'] }
> {
    const routing = resolveVoiceSessionComposerRouting({
        conversationSessionId: params.conversationSessionId,
        store: params.store,
        sessionMetadata: params.sessionMetadata,
    });
    if (!routing) return { ok: false, reason: 'not_voice_session' };

    const adapter = params.getAdapter(routing.binding.adapterId);
    if (!adapter?.prepareTextTurn) return { ok: false, reason: 'adapter_unavailable' };
    const prepare = adapter.prepareTextTurn.bind(adapter);
    const turn = {
        controlSessionId: routing.binding.controlSessionId,
        conversationSessionId: routing.binding.conversationSessionId,
        text: params.text,
    };
    let localId = params.localId;
    let dispatch: ReturnType<typeof prepare>;
    let visual = params.visual;
    let didSendImage: (() => void) | undefined;
    let feature: VoiceVisualFeatureRegistration | null = null;
    const observation = params.visualObservation;
    const transport = visual || observation ? adapter.resolveVisualTurn?.(turn.controlSessionId) : null;
    const cancelled = { ok: false, reason: 'visual_turn_refused', errorCode: 'tool_cancelled' } as const;
    const ownsMountedTurn = (accountScope: MountedVoiceVisualTurn['accountScope'], attemptId: string) => {
        const binding = getVoiceSessionPresentedBinding();
        return getGlobalVoiceVisualAttemptId(accountScope) === attemptId
            && binding?.adapterId === adapter.id
            && binding.controlSessionId === turn.controlSessionId
            && areSessionAddressesEqual(binding.conversationSessionAddress, routing.binding.conversationSessionAddress);
    };
    if (!visual && observation && transport && (transport.nativeDestination || transport.helper)) {
        const { accountScope, label } = observation;
        const attemptId = getGlobalVoiceVisualAttemptId(accountScope);
        if (attemptId && ownsMountedTurn(accountScope, attemptId)) {
            feature = await getRegisteredVoiceVisualFeature(attemptId);
            if (!ownsMountedTurn(accountScope, attemptId)) return cancelled;
            const installed = feature?.available ? feature : null;
            const source = installed?.readSharedObservation(label);
            if (source) {
                didSendImage = source.didSendImage;
                visual = { attemptId, accountScope, source, ...(transport.helper ? { helper: transport.helper } : {}) };
            }
        }
    }
    if (visual) {
        const { accountScope, attemptId, source } = visual;
        const ownsVisualTurn = () => ownsMountedTurn(accountScope, attemptId);
        const ownsPendingHome = () => params.pendingPort !== undefined
            || areServerAccountScopesEqual(captureActiveServerAccountScopeLifetime()?.scope, accountScope);
        if (!ownsVisualTurn() || !ownsPendingHome()) return cancelled;
        feature ??= await getRegisteredVoiceVisualFeature(attemptId);
        if (!ownsVisualTurn()) return cancelled;
        if (feature?.available && !transport) {
            return { ok: false, reason: 'visual_turn_refused', errorCode: 'observation_unavailable' };
        }
        localId = typeof localId === 'string' && localId.trim() ? localId : randomUUID();
        const isCurrent = () => ownsVisualTurn() && !source.signal.aborted && source.isCurrent?.() !== false;
        const prepared = await prepareMountedVoiceVisualTurn(feature, {
            ...visual, turnId: localId, text: params.text,
        }, {
            native: transport?.nativeDestination ?? null,
            prepare: media => prepare(media ? { ...turn, media: { input: media, isCurrent, didSendImage } } : turn),
        });
        if (!ownsVisualTurn() || !ownsPendingHome()) return cancelled;
        if (prepared.status === 'refused') {
            // A live share can have no picture for this turn. An explicit picture still needs to be delivered.
            if (params.visual || prepared.code !== 'observation_unavailable') {
                return { ok: false, reason: 'visual_turn_refused', errorCode: prepared.code };
            }
            dispatch = prepare(turn);
        } else {
            dispatch = prepared.result;
        }
    } else {
        dispatch = prepare(turn);
    }

    return await submitDurableVoiceTextTurn({
        conversationSessionId: routing.binding.conversationSessionId,
        text: params.text,
        localId,
        ...(adapter.transcriptSource ? { source: adapter.transcriptSource } : {}),
        pendingPort: params.pendingPort,
        dispatch: async ({ localId, deliveryCommand, onAccepted }) => {
            await dispatch({
                localId,
                deliveryCommand,
                onAccepted,
            });
        },
    });
}
