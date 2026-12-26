import * as React from 'react';
import { Platform } from 'react-native';

import {
  useRouter,
  type Href,
} from '@/components/appShell/workspace/destinationRoute';
import { buildDiscussionRouteHref } from '@/components/discussions/discussionRoutes';
import { Text } from '@/components/ui/text/Text';
import { readDiscussionMessagePreview, resolveDiscussionMessageAuthorLabel, resolveDiscussionMessageSpeakerLabel } from '@/components/discussions/discussionTimelineProjection';
import type { ArtifactAudience } from '@/sync/domains/artifacts/artifactAudience';
import { projectArtifactOwnerFacts } from '@/sync/domains/artifacts/artifactOwnerAccess';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { resolveAccountActorName } from '@/sync/domains/account/accountActorPresentation';
import { useActiveServerAccountScope } from '@/sync/domains/state/storage';
import { useDiscussionListRows } from '@/sync/ops/discussions/useDiscussionListRows';
import { t } from '@/text';

import { useArtifactActionsClient } from './artifactActionsClient';
import { isArtifactTextDocument, readArtifactCodeLanguage } from './artifactBrowserModel';
import type { ArtifactPassageMargin } from './ArtifactPassageSelection';
import { ArtifactPassageThreadCard } from './ArtifactPassageThreadCard';
import type { AdmittedDocRead } from './ArtifactEditProposal';
import type { DocPassageRefV1 } from '@happier-dev/protocol/artifacts/artifactCollaborationV1';
import type { DiscussionOpenedMessageV1 } from '@happier-dev/protocol/discussions/actions';
import { readDiscussionMentionedParticipantIdsV1 } from '@happier-dev/protocol/discussions/content';
import { ArtifactDocumentV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { sumDocPassageOpenCommentCountsV1 } from '@happier-dev/protocol/actions/executor/docCollaborationActions';
import { buildDocGuestThreads, buildDocPassageMargin, orderDocPassageThreads, readDocPassageThreadQuote } from './docPassageMargin';
import { showArtifactHistorySheet } from './ArtifactHistorySheet';
import { useCurrentUiContextCommandBridge } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { useDocPassageThreads } from './useDocPassageThreads';
import { rememberDocReturn } from './docThreadReturn';
import { useSessionDisplayTitles } from '@/utils/sessions/sessionDisplayTitle';
import { isArtifactHtmlHeaderV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import { planDocSuggestionPaint } from './docSuggestionPaint';
import { useArtifactAudience } from './useArtifactAudience';
import { ArtifactNewPassageThread, type DocNewPassageComment } from './ArtifactNewPassageThread';
import { ArtifactPassageThreadCardPlaceholder } from './ArtifactPassageThreadCard';

/** The margin id of a comment being written, before it has a Discussion of its own. */
const NEW_COMMENT_ID_PREFIX = 'new:';

/** One thread in the Doc's comment list: the passage it is about, who started it and what they wrote. */
export type DocThreadListItem = Readonly<{
  id: string;
  quote: string;
  author: string;
  /** The thread's first comment on one line; `null` when it can't be opened. Replies never change it. */
  preview: string | null;
  replies: number;
  changed: boolean;
}>;

export type DocCollaboration = Readonly<{
  /** The authorized exact-read count; `null` while unknown or unavailable, never a guessed zero. */
  openCommentCount: number | null;
  /** Whether that count is still loading, authoritatively ready (including zero), or unavailable. */
  commentCountStatus: 'loading' | 'ready' | 'unavailable';
  unreadableThreadIds: readonly string[];
  hasLockedGuestComments: boolean;
  /** The version whose thread membership is ready; `null` until that list settles. */
  version: number | null;
  /** Who the Doc reaches; `null` while unknown (the header then says nothing about it). */
  audience: ArtifactAudience | null;
  threads: readonly DocThreadListItem[];
  /** Beside the passages: focus the thread there. Without a margin: show its card over the Doc (lab L8-STp). */
  selectThread: (id: string) => void;
  /** The thread shown over the Doc while no margin stands beside it (a phone); `null` when none is. */
  sheetThreadId: string | null;
  closeThreadSheet: () => void;
  /** Open suggestions based on the version being read (the header's "1 suggestion"); `null` until threads are read. */
  suggestionCount: number | null;
  /** Show the open suggestions: the one suggestion's thread (beside it, or opened on a phone), else the thread list. */
  openSuggestions: (openThreadList: () => void) => void;
  /** The versions an accepted suggestion made, from the stored dispositions; History labels them. */
  acceptedVersions: ReadonlySet<number>;
  margin: ArtifactPassageMargin;
  /** Whether the comments column stands beside the body (a wide web layout); the toolbar list then leaves "none yet" to it. */
  marginShown: boolean;
}>;

/**
 * Comments and suggested edits on a Doc (C5 L8): the passage threads placed against the version
 * being read, the header's comment count and accepted-edit line, and the margin's thread cards.
 * `null` for anything that is not a prose Doc read at a known version.
 */
export function useDocCollaboration(
  artifact: DecryptedArtifact | null, canRestore: boolean, addressedScope?: ServerAccountScope, bodyLoading = false,
): DocCollaboration | null {
  const commandBridge = useCurrentUiContextCommandBridge();
  const activeScope = useActiveServerAccountScope();
  const scope = addressedScope ?? activeScope;
  const openedProse = artifact !== null && typeof artifact.body === 'string';
  const knownDocIdentity = artifact !== null && artifact.body === undefined
    && (artifact.rawHeader ?? artifact.header)?.kind === 'markdown';
  const eligible =
    artifact !== null &&
    artifact.isDecrypted !== false &&
    !isArtifactHtmlHeaderV1(artifact.rawHeader ?? artifact.header) &&
    !readArtifactCodeLanguage(artifact) &&
    isArtifactTextDocument(artifact)
      ? artifact
      : null;
  const candidate = openedProse || knownDocIdentity ? eligible : null;
  // Reserve the action for legacy text headers during the body read. Only known Markdown or
  // opened prose starts membership, so an ambiguous header never triggers an extra read.
  const provisional = bodyLoading && eligible !== null && eligible.body === undefined;
  const prose = candidate !== null && openedProse
    && candidate.bodyVersion !== undefined ? candidate : null;
  const revisionKey = prose
    ? `${prose.headerVersion}.${prose.bodyVersion}`
    : candidate ? `${candidate.headerVersion}.${candidate.bodyVersion ?? 'pending'}` : '';
  const read = useDocPassageThreads({
    serverId: scope?.serverId ?? '',
    artifactId: candidate?.id ?? '',
    // Only who manages the Doc's public links has their guests' comments.
    guestReviews: candidate?.access === 'owner' || candidate?.canManageGrants === true,
  });
  const client = useArtifactActionsClient(scope);
  const audience = useArtifactAudience(prose ? {
    artifactId: prose.id,
    header: prose.rawHeader ?? {},
    ...projectArtifactOwnerFacts(prose),
    access: prose.access,
    publicAudience: prose.publicAudience,
  } : null, scope?.serverId);
  const router = useRouter();
  const marginShown = React.useRef(false);
  const [marginShownState, setMarginShown] = React.useState(false);
  const attentionItems = React.useMemo(() => read.threads.map(thread => thread.summary), [read.threads]);
  const attentionRows = useDiscussionListRows(marginShownState ? scope : null, attentionItems);
  const waitingApprovals = React.useMemo(() => new Map(attentionRows.map(row => [row.id, row.approvalArtifactIds[0] ?? null])), [attentionRows]);
  const reportShown = React.useCallback((shown: boolean) => {
    marginShown.current = shown;
    setMarginShown(shown);
  }, []);
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  // A comment being written beside its passage (lab K1-S), until its created thread is in the list.
  const [newComment, setNewComment] = React.useState<(DocNewPassageComment & Readonly<{
    artifactId: string; createdId?: string;
  }>) | null>(null);
  // The thread waiting for the text it now belongs to; the Doc's selection hands it the next passage.
  const [attachingId, setAttachingId] = React.useState<string | null>(null);
  const artifactId = candidate?.id ?? null;

  const membership = React.useMemo<Readonly<{
    status: 'loading' | 'ready' | 'unavailable';
    count: number | null;
  }>>(() => {
    if (read.status !== 'ready') return { status: read.status, count: null };
    let count = 0;
    try {
      for (const summary of read.membership ?? []) {
        if (summary.firstMessage === null) continue;
        if (summary.firstMessage === undefined) throw new Error('Doc thread root was not admitted');
        count = sumDocPassageOpenCommentCountsV1(count, summary.openCommentCount);
      }
    } catch { return { status: 'unavailable', count: null }; }
    return { status: 'ready', count };
  }, [read.membership, read.status]);

  const docRead: AdmittedDocRead = React.useMemo(() => {
    if (membership.status !== 'ready') return { status: membership.status };
    // The list can establish membership while the parallel body read is still pending.
    if (!prose || !scope || prose.bodyVersion === undefined) return { status: 'loading' };
    return { status: 'ready', value: { ref: { kind: 'doc', serverId: scope.serverId, artifactId: prose.id },
      artifact: ArtifactDocumentV1Schema.parse({ artifactId: prose.id, ...projectArtifactOwnerFacts(prose), access: prose.access,
        publicAudience: prose.publicAudience, header: prose.rawHeader ?? {}, body: prose.body, provenance: prose.provenance,
        seq: prose.seq, createdAt: prose.createdAt, updatedAt: prose.updatedAt,
        revision: { headerVersion: prose.headerVersion, bodyVersion: prose.bodyVersion } }), openCommentCount: membership.count } };
  }, [membership, prose, scope]);

  const guestThreads = React.useMemo(
    () => prose ? buildDocGuestThreads({ source: prose.body as string, reviews: read.guests.reviews }) : [],
    [prose, read.guests.reviews],
  );
  // Guests' comments count with everyone else's, so the number is known once both are read.
  const guestStatus = read.guests.status === 'ready' && read.guests.reviews.length > 0 && !prose ? 'loading' : read.guests.status;
  const comments: typeof membership = membership.status !== 'ready' ? membership
    : guestStatus !== 'ready' ? { status: guestStatus, count: null }
    : { status: 'ready', count: (membership.count ?? 0) + guestThreads.length };
  const ownModel = React.useMemo(
    () =>
      prose && read.status === 'ready' && prose.bodyVersion !== undefined
        ? buildDocPassageMargin({
            source: prose.body as string,
            revision: {
              headerVersion: prose.headerVersion,
              bodyVersion: prose.bodyVersion,
            },
            threads: read.threads,
          })
        : null,
    [prose, read.status, read.threads],
  );
  const model = React.useMemo(
    () => ownModel && guestThreads.length > 0
      ? { ...ownModel, threads: orderDocPassageThreads([...ownModel.threads, ...guestThreads]) } : ownModel,
    [guestThreads, ownModel],
  );
  const speakerMessages = React.useMemo(
    () =>
      model?.threads.flatMap((thread) => [thread.root, ...thread.replies]) ?? [],
    [model?.threads],
  );
  const speakerSessionIds = React.useMemo(
    () => [
      ...new Set([
        ...speakerMessages.flatMap((message) =>
          message.producerV1?.kind === 'agent'
            ? [message.producerV1.sessionId]
            : [],
        ),
        // The list previews each first comment, so an agent it mentions reads by name there too.
        ...(model?.threads ?? []).flatMap(({ root }) =>
          root.content ? readDiscussionMentionedParticipantIdsV1(root.content).mentionedSessionIds : [],
        ),
      ]),
    ],
    [model?.threads, speakerMessages],
  );
  const speakerAccountLabels = React.useMemo(
    () => new Map(speakerMessages.flatMap((message) => message.authorAccountId
      ? [[message.authorAccountId, resolveDiscussionMessageAuthorLabel(message)] as const]
      : [])),
    [speakerMessages],
  );
  const speakerAddresses = React.useMemo(
    () =>
      speakerSessionIds.map((sessionId) => ({
        serverId: scope?.serverId,
        sessionId,
      })),
    [scope?.serverId, speakerSessionIds],
  );
  const speakerTitles = useSessionDisplayTitles(speakerAddresses);
  const speakerLabels = React.useMemo(
    () =>
      new Map(
        speakerSessionIds.map((sessionId, index) => [
          sessionId,
          speakerTitles[index] ?? null,
        ]),
      ),
    [speakerSessionIds, speakerTitles],
  );
  const resolveSpeakerLabel = React.useCallback(
    (message: DiscussionOpenedMessageV1) =>
      resolveDiscussionMessageSpeakerLabel(message, {
        account: (accountId) => speakerAccountLabels.get(accountId) ?? null,
        session: (sessionId) => speakerLabels.get(sessionId) ?? null,
        workflowRun: () => null,
      }),
    [speakerAccountLabels, speakerLabels],
  );
  const proseName = candidate?.title || t('artifacts.untitled');
  // A changed passage opens History on the version its comment was written against, compared with now.
  const openHistory = React.useCallback((compareFromBodyVersion: number) => {
    if (artifactId && client)
      showArtifactHistorySheet({ artifactId, client, commandBridge, currentDoc: docRead.status === 'ready' ? docRead.value.artifact : undefined,
        name: proseName, canRestore, compareFromBodyVersion });
  }, [artifactId, canRestore, client, commandBridge, docRead, proseName]);
  const open = React.useCallback(
    (id: string) => {
      if (!scope) return;
      const thread = model?.threads.find((candidate) => candidate.id === id);
      // Back from the thread returns to this passage in this Doc.
      if (artifactId) rememberDocReturn(artifactId);
      router.push(
        buildDiscussionRouteHref({
          target: {
            kind: 'discussion',
            address: { serverId: scope.serverId },
            discussionId: thread?.discussionId ?? id,
            // A link's Discussion holds every guest's comments; this one is the message to show.
            ...(thread?.guest ? { messageId: thread.id } : {}),
          },
          ...(artifactId ? { returnArtifactId: artifactId } : {}),
        }) as Href,
      );
    },
    [artifactId, model?.threads, router, scope],
  );

  const attach = React.useMemo(
    () =>
      attachingId && client && artifactId
        ? {
            discussionId: attachingId,
            // The captured passage is the thread's next comment basis: its own draft carries it, and the
            // person writes the comment that posts it (`doc.comment.reply` into this thread).
            complete: (passage: DocPassageRefV1) => {
              rememberDocReturn(artifactId);
              setAttachingId(null);
              router.push(
                client.beginPassageReattach({ discussionId: attachingId, passage, returnArtifactId: artifactId }) as Href,
              );
            },
          }
        : null,
    [artifactId, attachingId, client, router],
  );

  const threads = model?.threads;
  const pendingComment = newComment && newComment.artifactId === artifactId
    && !(newComment.createdId && threads?.some((thread) => thread.discussionId === newComment.createdId)) ? newComment : null;
  const pendingId = pendingComment ? `${NEW_COMMENT_ID_PREFIX}${pendingComment.draftId}` : null;
  const startComment = React.useCallback((passage: DocPassageRefV1) => {
    if (!client || !artifactId) return;
    const { draftId } = client.startPassageComment(passage);
    setNewComment({ artifactId, draftId, passage });
    setFocusedId(`${NEW_COMMENT_ID_PREFIX}${draftId}`);
  }, [artifactId, client]);
  // The web body paints each current suggestion where it applies (lab K1-A); a native body keeps the
  // diff on the card until Lab 1 decides the phone thread (COORD-COMPOSE-1107 §5).
  const paint = React.useMemo(() => {
    if (Platform.OS !== 'web' || !prose || typeof prose.body !== 'string' || !threads) return null;
    return planDocSuggestionPaint({
      markdown: prose.body,
      suggestions: threads.flatMap((thread) => thread.suggestion
        ? [{ id: thread.id, range: thread.suggestion.range, after: thread.suggestion.after }] : []),
    });
  }, [prose, threads]);
  const suggestionIds = React.useMemo(() => (threads ?? []).flatMap((thread) => thread.suggestion ? [thread.id] : []), [threads]);
  const suggestionCount = threads ? suggestionIds.length : null;
  const pendingPassage = pendingComment?.passage ?? null;
  const passages = React.useMemo(() => {
    const placed = (threads ?? []).map((thread) => ({ id: thread.id, location: thread.location }));
    for (const id of read.unreadableThreadIds) placed.push({ id, location: { state: 'detached' } });
    if (!pendingId || !pendingPassage) return placed;
    // The new thread stands beside its selection while the Doc is still at the revision it was captured on.
    const current = prose !== null && prose.headerVersion === pendingPassage.revision.headerVersion
      && prose.bodyVersion === pendingPassage.revision.bodyVersion;
    const location = current ? { state: 'exact' as const, range: pendingPassage.range } : { state: 'detached' as const };
    const position = (entry: (typeof placed)[number]) => entry.location.state === 'detached' ? Number.POSITIVE_INFINITY : entry.location.range.start;
    return [...placed, { id: pendingId, location }].sort((left, right) => position(left) - position(right));
  }, [pendingId, pendingPassage, prose, read.unreadableThreadIds, threads]);
  const renderCard = React.useCallback(
    (id: string) => {
      if (id === pendingId && pendingComment && scope) {
        // Sent: the card holds its place until the created thread arrives in the list.
        if (pendingComment.createdId) return <ArtifactPassageThreadCardPlaceholder />;
        const { draftId } = pendingComment;
        return (
          <ArtifactNewPassageThread
            scope={scope}
            comment={pendingComment}
            onCreated={(discussion) => {
              setNewComment((current) => current?.draftId === draftId ? { ...current, createdId: discussion.id } : current);
              setFocusedId(discussion.id);
            }}
            onOpenDiscussion={() => {
              if (artifactId) rememberDocReturn(artifactId);
              router.push(buildDiscussionRouteHref({ target: { kind: 'new', address: { serverId: scope.serverId }, draftId } }) as Href);
            }}
            onClose={() => setNewComment(null)}
          />
        );
      }
      if (read.unreadableThreadIds.includes(id)) {
        return <Text variant="meta">{t('session.collaboration.discussion.contentUnavailable')}</Text>;
      }
      const thread = threads?.find(
        (candidate) => candidate.id === id,
      );
      if (!thread || !client || !scope) return null;
      return (
        <ArtifactPassageThreadCard
          thread={thread}
          focused={focusedId === id}
          attaching={attachingId === id}
          onReattach={() => { setFocusedId(id); setAttachingId(id); }}
          onCancelReattach={() => setAttachingId(null)}
          client={client}
          docRead={docRead}
          mountThread={read.mountThread}
          viewerAccountId={scope.accountId}
          waitingApprovalId={waitingApprovals.get(id) ?? null}
          onFocus={() => setFocusedId(id)}
          onOpen={() => open(id)}
          onOpenHistory={openHistory}
          diffInBody={paint?.painted.has(id) === true}
        />
      );
    },
    [artifactId, attachingId, client, docRead, focusedId, open, openHistory, paint, pendingComment, pendingId, read.mountThread, read.unreadableThreadIds, router, scope, threads, waitingApprovals],
  );

  const acceptedVersions = React.useMemo(() => new Set(speakerMessages.flatMap((message) => {
    const disposition = message.docEditProposalDispositionV1;
    return disposition?.state === 'accepted' ? [disposition.acceptedRevision.bodyVersion] : [];
  })), [speakerMessages]);

  const viewerAccountId = scope?.accountId ?? null;
  const list = React.useMemo<readonly DocThreadListItem[]>(
    () => {
      const summaries = new Map(read.threads.map((thread) => [thread.discussionId, thread.summary]));
      return (threads ?? []).map((thread) => {
        const { root } = thread;
        const summary = thread.guest ? undefined : summaries.get(thread.discussionId);
        return {
          id: thread.id,
          quote: readDocPassageThreadQuote(thread),
          author:
            root.producerV1 === null && root.authorAccountId === viewerAccountId
              ? t('artifacts.browser.passage.you')
              : resolveSpeakerLabel(root),
          preview: readDiscussionMessagePreview(root.content, {
            account: (accountId) => {
              const person = summary?.participantAccounts?.find((candidate) => candidate.accountId === accountId);
              return person ? resolveAccountActorName(person, accountId === viewerAccountId) : speakerAccountLabels.get(accountId) ?? null;
            },
            session: (sessionId) => speakerLabels.get(sessionId) ?? null,
          }),
          // A phone opens no card, so only the first comment is loaded there: the summary still knows how many followed.
          // The suggested edit has its own line on the card; replies are what people wrote back.
          replies: Math.max(thread.replies.length, (summary?.messageSeq ?? 0) - root.seq)
            - (thread.proposal && thread.proposal !== root ? 1 : 0),
          changed: thread.location.state === 'detached' && thread.quote !== '',
        };
      });
    },
    [read.threads, resolveSpeakerLabel, speakerAccountLabels, speakerLabels, threads, viewerAccountId],
  );
  // Without a margin the card comes up over the Doc, so the passage stays in view; its open link still
  // leads to the whole Discussion.
  const [sheetThreadId, setSheetThreadId] = React.useState<string | null>(null);
  const selectThread = React.useCallback(
    (id: string) => {
      setFocusedId(id);
      if (!marginShown.current) setSheetThreadId(id);
    },
    [],
  );
  const closeThreadSheet = React.useCallback(() => setSheetThreadId(null), []);
  // Several suggestions open the existing thread list, never an arbitrary first one.
  const openSuggestions = React.useCallback((openThreadList: () => void) => {
    if (suggestionIds.length === 1) selectThread(suggestionIds[0]!);
    else if (suggestionIds.length > 1) openThreadList();
  }, [selectThread, suggestionIds]);
  const margin = React.useMemo<ArtifactPassageMargin>(
    () => ({
      passages,
      focusedId,
      onFocus: setFocusedId,
      onOpen: open,
      renderCard,
      reportShown,
      attach,
      paint,
      startComment,
    }),
    [attach, focusedId, open, paint, passages, renderCard, reportShown, startComment],
  );
  if ((!candidate && !provisional) || !scope) return null;
  return {
    openCommentCount: comments.count,
    commentCountStatus: candidate ? comments.status : 'loading',
    unreadableThreadIds: read.unreadableThreadIds,
    hasLockedGuestComments: read.guests.reviews.some(({ summary }) => !summary.keyReadiness && summary.archivedAt === null),
    version: membership.status === 'ready' ? candidate?.bodyVersion ?? null : null,
    audience,
    threads: list,
    selectThread,
    sheetThreadId: marginShownState ? null : sheetThreadId,
    closeThreadSheet,
    suggestionCount,
    openSuggestions,
    acceptedVersions,
    margin,
    marginShown: marginShownState,
  };
}
