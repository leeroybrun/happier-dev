import { clearSessionStateFieldFromMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { readSessionInheritedTranscriptEdge } from '@happier-dev/protocol/sessions/metadata/sessionForkV1';
import type { RestrictedSessionStartValuesV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import type { SessionOwnerMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';

import type { SessionAttachFilePayload } from '@/agent/runtime/sessionAttachPayload';
import type { ReplaySeedV1 } from '@/agent/runtime/replaySeed/replaySeedV1';
import type { Metadata } from '@/api/types';
import type { StoredCredentials } from '@/persistence';
import { buildBoundedActivationBrief } from '@/session/agentTransition/buildSessionAgentTransitionActivationBrief';
import type { OpenedReplaySession } from '@/session/replay/fetchForkTranscriptSegments';
import { fetchEncryptedTranscriptMessagesPage } from '@/session/replay/fetchEncryptedTranscriptMessages';

import { updateResumedSessionMetadata } from './updateResumedSessionMetadata';

type SessionHeaders = Readonly<Record<string, string>>;

/** The Agent of a moved or copied Session goes on from its messages. Without them it would start as if nothing had been said. */
export class SessionMoveRecapUnavailableError extends Error {
  readonly code = 'context_unavailable';
  constructor() {
    super('The earlier messages of this Session could not be read, so the Agent was not started. Try again.');
  }
}

/** The recap of a Session that moved here or is copied here, read with that Session's key alone. */
export async function buildScopedMoveRecap(input: Readonly<{
  sessionId: string;
  directory: string;
  token: string;
  headers: SessionHeaders;
  session: Pick<OpenedReplaySession, 'rawSession' | 'metadata' | 'crypto'>;
  recap: RestrictedSessionStartValuesV1['recap'];
}>): Promise<ReplaySeedV1 | null> {
  const { sessionId, directory, token, headers, session, recap } = input;
  const head = session.rawSession.seq ?? 0;
  // Plain Session metadata is readable with the same scoped proof as its transcript.
  const opened = session.crypto.mode === 'plain'
    ? { ...session, beganAsFork: Boolean(readSessionInheritedTranscriptEdge(session.metadata.forkV1)) }
    : { ...session, metadata: { ...session.metadata, sessionRollbackRangesV1: recap?.sessionRollbackRangesV1 }, beganAsFork: recap?.beganAsFork === true };
  const brief = await buildBoundedActivationBrief({
    credentials: { token, encryption: null }, sessionId, resolveAuthorizationHeaders: () => headers,
    opened,
    accountSettings: { sessionReplayMaxSeedChars: recap?.maxSeedChars },
    transcriptHeadSeqInclusive: recap?.copies ? Math.min(head, recap.copies.upToSeqInclusive) : head, sourceMetadata: { path: directory }, departingAgentCurrentView: null,
  });
  if (brief.status !== 'available') throw new SessionMoveRecapUnavailableError();
  return brief.seed;
}

/** Whether the Agent has answered since the Session moved here. Until then its own conversation holds nothing of it. */
export async function answeredSinceMove(input: Readonly<{ sessionId: string; atSeq: number; token: string; headers: SessionHeaders }>): Promise<boolean> {
  const { messages } = await fetchEncryptedTranscriptMessagesPage({ token: input.token, sessionId: input.sessionId, limit: 1,
    roles: ['agent'], resolveAuthorizationHeaders: () => input.headers });
  const last = messages[0]?.seq;
  return typeof last === 'number' && last > input.atSeq;
}

/**
 * A Session comes back to this computer of its owner, or comes here for the first time. The Agent resumes the
 * conversation it still has here with the messages since then as recap; without one it gets a recap of all.
 */
export async function applyMoveRecapOnResume(input: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  ownerMetadata: SessionOwnerMetadataV1 | null;
  machineId: string | undefined;
  resume: string;
  attach: SessionAttachFilePayload;
  signal?: AbortSignal;
}>): Promise<Readonly<{ resume: string; attach: SessionAttachFilePayload }>> {
  const { credentials, sessionId, resume, attach, signal } = input;
  const move = input.ownerMetadata?.history?.moveRecapV1;
  if (!move || move.machineId !== input.machineId) return { resume, attach };
  const resumes = move.seenSeq !== undefined && resume !== '';
  const updated = await updateResumedSessionMetadata({ credentials, sessionId, attach, signal,
    prepareUpdate: async rawSession => {
      const brief = await buildBoundedActivationBrief({ credentials, sessionId, transcriptHeadSeqInclusive: rawSession.seq ?? 0,
        sourceMetadata: { path: move.path }, departingAgentCurrentView: null, ...(resumes ? { returningAgentLastSeenSeq: move.seenSeq } : {}) });
      if (brief.status !== 'available') throw new SessionMoveRecapUnavailableError();
      const { seed } = brief;
      return stored => {
        // A conversation id that is still stored belongs to the Agent's conversation on another computer.
        const { moveRecapV1: _done, ...metadata }: Metadata = resumes ? stored
          : clearSessionStateFieldFromMetadata(stored, 'identity.providerSessionId') as Metadata;
        return { ...metadata, ...(seed ? { replaySeedV1: seed } : {}) };
      };
    } });
  return { resume: resumes ? resume : '', attach: updated };
}
