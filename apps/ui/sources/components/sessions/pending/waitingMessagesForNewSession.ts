import { MENTION_BOUNDS } from '@happier-dev/protocol/runtime/input/mentionRefV1';
import { readMessageDisplayText } from '@happier-dev/session-core/messages';

import { joinSubmittedComposerDocument, type ComposerDraftDocument } from '@/components/sessions/composer/composerDocumentOwner';
import { composerStructuredMentionsFromReferences, normalizeComposerDraftReferenceTokens } from '@/components/sessions/composer/composerScopeAdapters';
import { isSessionNativeConversationUnreachable } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { hasContentOutsideComposer, hydratePendingMessageComposerAttachmentDrafts } from '@/components/sessions/shell/pendingMessageComposerEditSnapshot';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import type { PendingMessage } from '@/sync/domains/state/storageTypes';
import type { SessionPending } from '@/sync/store/domains/pending';

import { getPendingMessageVisualState, isAcceptedLocalPendingProjection, isPendingMessageReturnableTo, resolvePendingMessageContentPresentation } from './pendingMessageVisualState';

export type WaitingMessagesForNewSession = Readonly<{
    /** The messages as one first message, in their order. */
    document: ComposerDraftDocument;
    /** They leave the old Session when the new one is sent. */
    messages: readonly Readonly<{ localId: string; text: string; attachmentInstanceIds?: string[] }>[];
    /** One of the viewer's messages can't move: it holds files, can't be read, or may already have arrived. */
    someStay: boolean;
}>;

/** What the viewer still had waiting, for the form that continues this Session. Other people's messages aren't theirs to send. */
export function readWaitingMessagesForNewSession(
    queue: Pick<SessionPending, 'messages' | 'discarded'> | undefined,
    viewer: ServerAccountScope | null,
): WaitingMessagesForNewSession {
    let document: ComposerDraftDocument = { text: '', structuredInputMentions: [], composerAttachments: [] };
    const moved: WaitingMessagesForNewSession['messages'][number][] = [];
    let someStay = false;
    const retained = queue?.discarded.filter(message => {
        const cause = message.pendingFailure?.errorDetail;
        return message.discardedReason === 'resume_failed' && cause?.kind === 'launch_error'
            && isSessionNativeConversationUnreachable(cause.code);
    }) ?? [];
    for (const message of [...(queue?.messages ?? []), ...retained]) {
        const content = resolvePendingMessageContentPresentation(message);
        if (content.isHostInput || content.sentByAgent || isAcceptedLocalPendingProjection(message)
            || !isPendingMessageReturnableTo(message, viewer)) continue;
        const next = appendMessage(document, message);
        if (next === null) { someStay = true; continue; }
        document = next.document;
        moved.push({ localId: message.localId ?? message.id, text: next.text,
            ...(next.attachmentInstanceIds.length > 0 ? { attachmentInstanceIds: next.attachmentInstanceIds } : {}) });
    }
    return { document, messages: moved, someStay };
}

function appendMessage(document: ComposerDraftDocument, message: PendingMessage) {
    const meta = message.rawRecord?.meta;
    if (message.pendingDecryption?.kind === 'loading' || message.pendingDecryptFailure || hasContentOutsideComposer(meta)
        || getPendingMessageVisualState(message).deliveryMutationPolicy === 'effect_possible') return null;
    const shown = readMessageDisplayText(message);
    const hydration = hydratePendingMessageComposerAttachmentDrafts(meta, shown);
    if (hydration.status !== 'ready') return null;
    const own = normalizeComposerDraftReferenceTokens({ text: hydration.text ?? shown,
        mentions: composerStructuredMentionsFromReferences({ references: hydration.mentions ?? [], existing: [] }) });
    const joined = joinSubmittedComposerDocument(
        { text: document.text, mentions: document.structuredInputMentions, attachments: document.composerAttachments },
        { text: own.text, attachments: hydration.attachments, mentions: own.mentions });
    // One message holds this many references and attachments; the rest stays rather than being dropped.
    return joined.mentions.length > MENTION_BOUNDS.maxPerMessage || joined.attachments.length > MENTION_BOUNDS.maxPerMessage ? null
        : { document: { text: joined.text, structuredInputMentions: joined.mentions, composerAttachments: joined.attachments },
            text: own.text, attachmentInstanceIds: hydration.attachments.map(attachment => attachment.instanceId) };
}
