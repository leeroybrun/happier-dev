import * as React from 'react';
import type {
  DiscussionOpenedMessageV1,
  DiscussionOpenedSummaryV1,
} from '@happier-dev/protocol/discussions/actions';

import { useSessionCollaborationAvailabilityState, type SessionCollaborationAvailabilityState } from '@/hooks/session/useSessionCollaborationAvailability';
import { createDiscussionClient } from '@/sync/api/discussions/discussionActions';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { getDiscussionRepository } from '@/sync/ops/discussions/discussionRepositoryRegistry';
import type { DiscussionRepository } from '@/sync/ops/discussions/discussionRepository';
import { useDocGuestReviews, type DocGuestReviewsRead } from './useDocGuestReviews';
import { useDiscussionDocSnapshot } from '@/sync/ops/discussions/useDiscussionRepositorySnapshot';

export type DocPassageThreadsRead = Readonly<{
  status: 'loading' | 'ready' | 'unavailable';
  membership: readonly DiscussionOpenedSummaryV1[] | null;
  unreadableThreadIds: readonly string[];
  mountThread: (discussionId: string) => () => void;
  threads: readonly Readonly<{
    discussionId: string;
    summary: DiscussionOpenedSummaryV1;
    messages: readonly DiscussionOpenedMessageV1[];
  }>[];
  /** What guests wrote through the Doc's public links; nothing unless `guestReviews` was asked for. */
  guests: DocGuestReviewsRead;
}>;
type OwnThreadsRead = Omit<DocPassageThreadsRead, 'guests'>;

const UNAVAILABLE: OwnThreadsRead = Object.freeze({
  status: 'unavailable',
  membership: null,
  mountThread: () => () => {},
  threads: Object.freeze([]),
  unreadableThreadIds: Object.freeze([]),
});

export function resolveDocPassageThreadsAdmission(input: Readonly<{
  artifactId: string;
  credential: 'resolving' | 'bound' | 'unknown_home' | 'unavailable' | 'signed_out';
  collaboration: SessionCollaborationAvailabilityState;
}>): 'loading' | 'ready' | 'unavailable' {
  if (!input.artifactId) return 'unavailable';
  if (input.credential === 'unknown_home' || input.credential === 'unavailable' || input.credential === 'signed_out'
    || input.collaboration === 'unavailable') return 'unavailable';
  if (input.credential === 'resolving' || input.collaboration === 'loading') return 'loading';
  return 'ready';
}

/**
 * The passage threads of one Doc in its Home: C3's Doc-scoped list (`discussion.list` with
 * `anchorDocArtifactId`, which carries each opened passage root) and each thread's messages through
 * the one shared Discussion repository, so the margin, the full Discussion and the Inbox read the
 * same messages, dispositions and optimistic posts.
 */
export function useDocPassageThreads(
  input: Readonly<{ serverId: string; artifactId: string; guestReviews?: boolean }>,
): DocPassageThreadsRead {
  const credential = useServerCredentialAccountScopeBinding(input.serverId);
  const binding = credential.binding;
  const availability = useSessionCollaborationAvailabilityState(input.serverId);
  const admission = resolveDocPassageThreadsAdmission({ artifactId: input.artifactId,
    credential: binding?.isCurrent() === true ? 'bound' : credential.resolution.kind, collaboration: availability });
  const usable = admission === 'ready';
  const client = React.useMemo(
    () =>
      usable && binding
        ? createDiscussionClient({
            scope: binding.scope,
            availability: 'available',
          })
        : null,
    [binding, usable],
  );
  const repository: DiscussionRepository | null = React.useMemo(
    () =>
      client && binding
        ? getDiscussionRepository({
            scope: binding.scope,
            address: { serverId: binding.scope.serverId },
            client,
            accountLifetime: binding,
          })
        : null,
    [binding, client],
  );
  const guests = useDocGuestReviews(repository, input.guestReviews ? input.artifactId : null);
  const snapshot = useDiscussionDocSnapshot(repository, input.artifactId);
  const snapshotRef = React.useRef(snapshot);
  snapshotRef.current = snapshot;
  const [previousThreadsRef] = React.useState<{ current: ReadonlyMap<string, DocPassageThreadsRead['threads'][number]> }>(() => ({ current: new Map() }));
  React.useEffect(() => {
    if (!repository) return;
    const controller = new AbortController();
    const release = repository.mount({ anchorDocArtifactId: input.artifactId });
    // The repository publishes settled failures; effect retirement is expected cancellation.
    void repository.refreshDocList(input.artifactId, controller.signal).catch(() => {});
    return () => { controller.abort(); release(); };
  }, [input.artifactId, repository]);

  const mountThread = React.useCallback((discussionId: string) => {
    if (!repository) return () => {};
    const release = repository.mount({ discussionId });
    const live = repository.getSnapshot();
    const thread = live.threads[discussionId];
    const summary = thread?.summary ?? snapshotRef.current?.query?.items.find(item => item.id === discussionId) ?? null;
    if (summary && thread?.status !== 'revoked') {
      // Reuse the admitted summary from refreshDocList so mounting a card skips redundant GET /v1/discussions/:id.
      void repository.refreshDiscussion(discussionId, undefined, { initialSummary: summary });
      return release;
    }
    void repository.refreshDiscussion(discussionId);
    return release;
  }, [repository]);

  const own = React.useMemo<OwnThreadsRead>(() => {
    const loading: OwnThreadsRead = { ...UNAVAILABLE, status: 'loading', mountThread };
    if (admission === 'loading') return loading;
    if (!usable) return UNAVAILABLE;
    const query = snapshot?.query;
    if (!query || query.status === 'idle' || query.status === 'loading')
      return loading;
    if (query.status !== 'ready' || query.incomplete || query.nextCursor !== null) return UNAVAILABLE;
    const previous = previousThreadsRef.current;
    const nextById = new Map<string, DocPassageThreadsRead['threads'][number]>();
    const threads: DocPassageThreadsRead['threads'][number][] = [];
    const unreadableThreadIds: string[] = [];
    for (const summary of query.items) {
      const discussionId = summary.id;
      const thread = snapshot?.threads[discussionId];
      if (thread?.revoked) return UNAVAILABLE;
      const currentSummary = thread?.summary ?? summary;
      if (currentSummary.archivedAt !== null) continue;
      if (!summary.firstMessage?.content) {
        unreadableThreadIds.push(discussionId);
        continue;
      }
      const hasThreadRoot = Boolean(thread?.messages.find(message => message.seq === 1)?.content);
      const prior = previous.get(discussionId);
      const messages = hasThreadRoot
        ? thread!.messages
        : (prior && prior.messages.length === 1 && prior.messages[0] === summary.firstMessage
          ? prior.messages
          : [summary.firstMessage]);
      const entry = prior && prior.summary === currentSummary && prior.messages === messages
        ? prior
        : { discussionId, summary: currentSummary, messages };
      nextById.set(discussionId, entry);
      threads.push(entry);
    }
    previousThreadsRef.current = nextById;
    return {
      status: 'ready',
      threads,
      membership: query.items,
      unreadableThreadIds,
      mountThread,
    };
  }, [admission, mountThread, snapshot, usable]);
  return React.useMemo(() => ({ ...own, guests }), [guests, own]);
}
