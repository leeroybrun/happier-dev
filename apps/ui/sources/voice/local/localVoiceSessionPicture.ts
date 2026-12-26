import { SESSION_MESSAGE_SEND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { appendToSessionDraft } from '@/components/sessions/composer/appendToSessionDraft';
import { readSessionDraftSubmitResult } from '@/components/sessions/composer/submitSessionDraft';
import { selectSessionViewShellSessionForRouteState } from '@/components/sessions/shell/sessionViewStableSession';
import { Modal } from '@/modal';
import { randomUUID } from '@/platform/randomUUID';
import { areSessionAddressesEqual, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import { readSessionListRowForServerId } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import { readSessionImageInputAvailability } from '@/sync/domains/session/media/sessionImageInputAvailability';
import { storage } from '@/sync/domains/state/storage';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { t } from '@/text';
import { HappyError } from '@/utils/errors/errors';
import { getSessionName } from '@/utils/sessions/sessionUtils';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';
import { getLocalVoiceVisualSessionAddress, getVoiceSessionAttemptId, readMountedLocalVoiceVisualFeature } from '@/voice/session/voiceSessionStore';
import { createHeldAttachmentSubmission } from '@/voice/visual/heldItemSend';

export function readLocalVoicePictureDestination(address: SessionAddress) {
    const state = storage.getState();
    const session = readSessionListRowForServerId(state.sessionListRowsByServerId, address.serverId, address.sessionId)
        ?? selectSessionViewShellSessionForRouteState(state, address.sessionId, address.serverId);
    return {
        title: session ? getSessionName(session, address.serverId) : t('session.folderless.untitledChat'),
        acceptsPictures: readSessionImageInputAvailability(session).available,
    };
}

export function prepareLocalVoiceSessionPicture(address: SessionAddress, signal?: AbortSignal) {
    const mounted = readMountedLocalVoiceVisualFeature();
    if (!mounted || !areSessionAddressesEqual(mounted.address, address) || signal?.aborted) return null;
    const { scope, registration } = mounted;
    const attemptId = getVoiceSessionAttemptId();
    if (!attemptId) return null;
    const isInCall = () => !signal?.aborted && getVoiceSessionAttemptId() === attemptId
        && areSessionAddressesEqual(getLocalVoiceVisualSessionAddress(), address);
    return readPicture(attemptId);

    async function readPicture(attemptId: string) {
        const feature = await registration;
        if (!feature?.available || !isInCall()) return null;
        const shared = feature.readComputerShare() ?? feature.readVoiceVisualSelection(attemptId);
        if (!shared || shared.signal.aborted) return null;
        // The question before sharing already said that this Session's Agent takes no pictures.
        if (!readLocalVoicePictureDestination(address).acceptsPictures) return null;
        const observation = feature.readSharedObservation('Shared visual source', 'session_attachment');
        if (!observation) {
            Modal.alert(t('hunkReview.imageUnreadable'));
            return null;
        }
        const lifetime = mergeAbortSignals([observation.signal, signal]);
        const isCurrent = () => isInCall() && !observation.signal.aborted && observation.isCurrent?.() !== false;
        try {
            const image = await observation.readImage(lifetime.signal).catch(() => null);
            if (!isInCall()) return null;
            if (!image || !isCurrent()) {
                Modal.alert(t('hunkReview.imageUnreadable'));
                return null;
            }
            const mimeType = image.mimeType;
            const source = { kind: 'memory', bytes: image.bytes, mimeType,
                name: `Screenshot.${mimeType.split('/')[1]}` } as const;
            return {
                async stage(text: string) {
                    if (!isCurrent()) return false;
                    const result = await appendToSessionDraft({
                        sessionTarget: { ...scope, ...address }, items: [{ kind: 'image', source }], note: text,
                    }).catch((failure: unknown) => {
                        if (failure instanceof HappyError && failure.code === 'attachment_persistence_failed') return null;
                        throw failure;
                    });
                    if (result === null) return false;
                    if (result.status === 'applied') return true;
                    Modal.alert(t('hunkReview.imageUnreadable'));
                    return false;
                },
                async send(text: string) {
                    if (!isCurrent()) return null;
                    const execute = createFrontDoorActionExecute(undefined, {
                        sessionMessageComposerSubmission: createHeldAttachmentSubmission(address.sessionId, text, source, isCurrent),
                    });
                    const submitted = readSessionDraftSubmitResult(await execute(SESSION_MESSAGE_SEND_ACTION_ID_V1, {
                        sessionId: address.sessionId, message: text, localId: randomUUID(),
                        requestedAction: { v: 1, kind: 'send_now' }, reply: 'none',
                        structuredInput: { v: 1, sessionAttachments: [] },
                    }, { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
                        serverId: address.serverId, expectedAccountId: scope.accountId, signal }));
                    if (!submitted.ok) {
                        throw new HappyError(submitted.error ?? submitted.errorCode, false, {
                            code: submitted.errorCode, failureCause: submitted.failureCause,
                            effectAttempted: submitted.effectAttempted, details: submitted.details,
                        });
                    }
                    return submitted.result;
                },
            };
        } finally { lifetime.dispose(); }
    }
}
