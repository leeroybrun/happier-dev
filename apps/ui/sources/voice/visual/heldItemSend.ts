import { COMPUTER_RECORDING_ACTION_IDS_V1 as recordingIds } from '@happier-dev/protocol/actions/actionIds';
import { joinHappierFacts } from '@happier-dev/plugin-ui/presentation';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { VoiceHeldItemV1 } from '@happier-dev/protocol/actions/specs/session/messages';
import type { VoiceVisualComputerBinding } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

import type { AttachmentDraft } from '@/components/sessions/attachments/attachmentDraftModel';
import { readAttachmentsUploadConfig } from '@/components/sessions/attachments/useAttachmentsUploadConfig';
import { readPrivateEntryMediaSignal } from '@/components/ui/forms/privateEntry';
import { flattenAnnotatedImage } from '@/components/ui/media/annotation/flattenImage';
import { omitCoveredWords } from '@/components/ui/media/annotation/imageMarkDisclosure';
import { randomUUID } from '@/platform/randomUUID';
import { isFinishedComputerCapture, openComputerRecording, readComputerRecordings } from '@/sync/domains/computer/computerRecording';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { formatPlaybackTime } from '@/components/workspaces/files/file/filePageMediaFacts';
import { t } from '@/text';
import { findLast } from '@/utils/findLast';

type SendOptions = NonNullable<Parameters<typeof createFrontDoorActionExecute>[1]>;

/** A file the person can see in the call is an ordinary attachment for this message only. */
export function createHeldAttachmentSubmission(
    sessionId: string, message: string, source: AttachmentDraft['source'], isCurrent: () => boolean, reviewLabel?: string,
): NonNullable<SendOptions['sessionMessageComposerSubmission']> {
    return {
        sourceComposerRef: { kind: 'session', sessionId }, isCurrent, reviewLabel,
        legacyAttachments: { drafts: [{ id: randomUUID(), source, status: 'pending' }],
            config: readAttachmentsUploadConfig(), originalMessage: message,
            onUploadedDraftCheckpoint: () => {}, onUploadedDraftCheckpointStale: () => {} },
    };
}
type HeldFile = Readonly<{ ok: true; source: AttachmentDraft['source'];
    /** What the person reads on the card before they send it. */
    label: string;
    /** Why the call no longer holds this item, or null while it does. */
    refusal: () => ActionExecuteFailure | null | Promise<ActionExecuteFailure | null> }>;

// The bare code sounds like an unreachable Session; the reason says what is missing.
const unavailable = { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable', effectAttempted: false,
    details: { reason: 'held_item_unavailable' } } as const;
const noMarkedPicture = { ...unavailable, details: { ...unavailable.details,
    explanation: "I haven't sent anything, because no picture is marked. If you mean the last recording, say so and I'll send that." } } as const;

export function renderHeldComputerAttachment(
    held: NonNullable<ReturnType<VoiceVisualComputerBinding['marks']['read']>>, uri: string,
) {
    const document = omitCoveredWords({ ...held.person, marks: [...held.person.marks, ...held.voice.marks] });
    return flattenAnnotatedImage({ uri, ...held.picture.image }, document, { opaqueRedaction: true });
}

/** The still as the person sees it: cropped, their marks drawn in, covers opaque. */
async function readHeldPicture(share: VoiceVisualComputerBinding): Promise<HeldFile | ActionExecuteFailure> {
    const privateEntry = readPrivateEntryMediaSignal();
    const held = share.marks.read();
    const uri = held?.picture.uri;
    if (privateEntry.aborted) return unavailable;
    if (!held || !uri) return noMarkedPicture;
    if (!held.person.marks.length && !held.voice.marks.length && !held.person.crop) return noMarkedPicture;
    const image = await renderHeldComputerAttachment(held, uri);
    if (!image.ok) return unavailable;
    // The marks of the question leave the screen once it is answered; this picture has them. Only what the person covers meanwhile counts.
    const covers = (picture: typeof held) => JSON.stringify([picture.person.crop, picture.person.marks.filter(mark => mark.kind === 'blur')]);
    const refusal = () => {
        const now = share.marks.read();
        return privateEntry.aborted || (now?.picture.id === held.picture.id && covers(now) !== covers(held)) ? unavailable : null;
    };
    return { ok: true, label: t('voicePresence.heldPicture.marked'), refusal,
        source: { kind: 'memory', bytes: image.png, name: 'Marked picture.png', mimeType: 'image/png' } };
}

async function readHeldRecording(share: VoiceVisualComputerBinding, recordingId: string, signal: AbortSignal): Promise<HeldFile | ActionExecuteFailure> {
    const { machineId } = share.source;
    const { serverId, accountId } = share.accountScope;
    const execute = createFrontDoorActionExecute();
    // Its Machine keeps the clips of this share; the last finished one is what the call holds.
    const readLatest = async () => {
        const listed = await execute(recordingIds.list, { machineId, sourceId: share.sourceId }, {
            surface: 'ui', authority: 'present_user', defaultSessionId: null, serverId, runtimeAccountId: accountId, expectedAccountId: accountId,
            externalActionTarget: { kind: 'machine', machineId }, signal,
        });
        if (!listed.ok) return listed;
        const recording = findLast(readComputerRecordings(listed.result), isFinishedComputerCapture);
        return recording?.recordingId === recordingId ? { ok: true as const, recording } : unavailable;
    };
    const latest = await readLatest();
    if (!latest.ok) return latest;
    const account = await captureLazyActionAccountContext(serverId, signal);
    try {
        const opened = await openComputerRecording({ recording: { machineId, sourceId: share.sourceId, recordingId }, execute,
            accountLifetime: account.accountLifetime, maxBytes: readAttachmentsUploadConfig().maxFileBytes, signal });
        if (!opened.ok) return opened;
        const { durationMs } = latest.recording;
        return { ok: true, source: opened.source, label: joinHappierFacts(opened.source.name, durationMs ? formatPlaybackTime(durationMs / 1000) : null),
            refusal: async () => { const now = await readLatest(); return now.ok ? null : now; } };
    } finally { account.dispose(); }
}

/**
 * Attaches what the call already holds of the shared window to one ordinary Session message. The bytes stay on this
 * device until the ordinary approval, which names the item, and only that item is uploaded. No Session draft is read.
 */
export async function prepareHeldItemSend(input: Readonly<{
    share: VoiceVisualComputerBinding | null;
    item: VoiceHeldItemV1;
    message: string;
    sessionId: string;
    signal: AbortSignal;
    /** False once the request was taken back. */
    isWanted(): boolean;
    /** The person approved it: from here on it is being sent. */
    onSending(): void;
}>): Promise<Readonly<{ ok: true; options: Pick<SendOptions, 'sessionSendMessage' | 'sessionMessageComposerSubmission' | 'hostActionApprovalLifetime'> }> | ActionExecuteFailure> {
    const { share, item, signal } = input;
    if (!share || share.signal.aborted) return unavailable;
    const held = item.kind === 'picture' ? await readHeldPicture(share) : await readHeldRecording(share, item.recordingId, signal);
    if (!held.ok) return held;
    // A send the person approved goes on when the call ends meanwhile: its file is held here.
    let sending = false;
    const isCurrent = () => sending || (!share.signal.aborted && input.isWanted());
    return { ok: true, options: {
        async sessionSendMessage(args, deliver) {
            const refused = deliver && isCurrent() ? await held.refusal() : unavailable;
            if (refused || !deliver) return refused ?? unavailable;
            sending = true;
            input.onSending();
            return deliver(args);
        },
        sessionMessageComposerSubmission: createHeldAttachmentSubmission(input.sessionId, input.message, held.source, isCurrent, held.label),
        hostActionApprovalLifetime: { actionId: 'session.message.send', signal, surface: 'voice' },
    } };
}
