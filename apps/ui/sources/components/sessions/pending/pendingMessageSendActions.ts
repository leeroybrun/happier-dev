import type { DiscardedPendingMessage, PendingMessage, Session } from '@/sync/domains/state/storageTypes';
import { resolveSessionImmediateSendActions } from '@/sync/domains/session/control/submitMode';
import { storage } from '@/sync/domains/state/storage';
import { collectCommittedTranscriptLocalIds } from '@/sync/domains/pending/pendingTranscriptProjection';
import { sessionAbort } from '@/sync/ops';
import { sync } from '@/sync/sync';
import { Modal } from '@/modal';
import { getSessionSendModeTitle } from '@/components/sessions/agentInput/agentInputSendOptions';
import { confirmPrimaryModifierConfirmationBypass } from '@/components/ui/interaction/primaryModifierConfirmationBypass';
import { t } from '@/text';
import { canUseDirectPendingDeliveryActions, getPendingMessageVisualState } from './pendingMessageVisualState';

export function getPendingMaterializingKey(message: Pick<PendingMessage, 'id' | 'localId'>): string {
    return typeof message.localId === 'string' && message.localId.length > 0 ? message.localId : message.id;
}

/**
 * Sync refreshes the queue before it reports a refused action, so the store shows whether the row is
 * on its way. Its own status still reports a delivery that fails after that.
 */
function isAlreadyOnItsWay(sessionId: string, localId: string, error: unknown): boolean {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (code !== 'action-conflict' && code !== 'not-found') return false;
    const { sessionPending, sessionMessages } = storage.getState();
    const row = sessionPending[sessionId]?.messages.find((message) => getPendingMaterializingKey(message) === localId);
    if (row) return getPendingMessageVisualState(row).kind === 'delivering';
    const transcript = sessionMessages[sessionId];
    return transcript !== undefined
        && collectCommittedTranscriptLocalIds(transcript.messageIdsOldestFirst, transcript.messagesById).has(localId);
}

function alertSendFailure(error: unknown): void {
    Modal.alert(t('common.error'), error instanceof Error ? error.message : t('session.pendingMessages.errors.sendFailed'));
}

async function offerToStopAgent(sessionId: string): Promise<void> {
    if (!await Modal.confirm(
        t('session.pendingMessages.sendConfirm.takenTitle'),
        t('session.pendingMessages.sendConfirm.takenBody'),
        { cancelText: t('common.ok'), confirmText: t('agentInput.actionMenu.stop'), destructive: true },
    )) return;
    try {
        await sessionAbort(sessionId);
    } catch (error) {
        alertSendFailure(error);
    }
}

/** Resubmit the existing durable identity, then remove only a directly committed legacy row. */
export async function sendPendingMessageWithIntent(opts: {
    sessionId: string;
    session: Session | null;
    message: PendingMessage | DiscardedPendingMessage;
    action: 'steer_now' | 'send_now';
    primaryModifier?: boolean;
}): Promise<void> {
    const { message } = opts;
    const discarded = 'discardedAt' in message;
    if (!discarded && !canUseDirectPendingDeliveryActions(message)) return;
    const { sendNowMode, needsResume } = resolveSessionImmediateSendActions(opts);
    const interrupts = opts.action === 'send_now' && sendNowMode === 'interrupt';
    const resumes = opts.action === 'send_now' && needsResume;
    if (interrupts || resumes) {
        if (opts.primaryModifier === true) {
            if (!await confirmPrimaryModifierConfirmationBypass()) return;
        } else {
            if (!await Modal.confirm(
                t(interrupts ? 'session.pendingMessages.sendConfirm.interruptTitle' : 'session.pendingMessages.sendConfirm.title'),
                t(interrupts ? 'session.pendingMessages.sendConfirm.body' : 'session.pendingMessages.sendConfirm.resumeBody'),
                { confirmText: getSessionSendModeTitle(sendNowMode) },
            )) return;
        }
    }
    try {
        const result = await sync.sendPendingMessageNow(opts.sessionId, {
            localId: getPendingMaterializingKey(message), createdAt: message.createdAt, rawRecord: message.rawRecord,
            text: message.text, displayText: message.displayText, deliveryIntent: interrupts ? 'interrupt_and_send' : 'steer_now',
        });
        if (result.type === 'committed' && result.persistence === 'provider_direct' && result.providerAcceptancePending !== true) {
            if (discarded) await sync.deleteDiscardedPendingMessage(opts.sessionId, message.id);
            else await sync.deletePendingMessage(opts.sessionId, message.id);
        }
    } catch (error) {
        if (discarded || !isAlreadyOnItsWay(opts.sessionId, getPendingMaterializingKey(message), error)) {
            alertSendFailure(error);
        } else if (interrupts) {
            // The message needs nothing more, so only the interruption is still missing.
            await offerToStopAgent(opts.sessionId);
        }
    }
}
