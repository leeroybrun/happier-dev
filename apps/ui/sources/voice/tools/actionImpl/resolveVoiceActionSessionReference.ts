import type { ActionSessionReferenceResolution } from '@happier-dev/protocol/actions/executor/types';

import { storage } from '@/sync/domains/state/storage';

import { acquireAdmittedSessionReferenceCorpusOptions } from './admittedSessionReferenceCorpus';
import { resolveVoiceSessionReference } from './sessionReference';
import type { VoiceSessionCorpusOptions } from './voiceSessionRows';

function normalizeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export type VoiceActionSessionReferenceCorpus = Readonly<{
  /** Snapshot owned by the mounted list host that proved the supplied coverage. */
  state: unknown;
  options: VoiceSessionCorpusOptions;
}>;

type VoiceActionSessionReferenceInput = Readonly<{
  sessionId?: string;
  sessionTitle?: string;
  serverId?: string | null;
  signal?: AbortSignal;
}>;

/**
 * Adapts one explicitly supplied, authorized selected-Home corpus to the
 * canonical Voice reference resolver. It never fetches, paginates, reads focus,
 * or promotes retained rows to completeness.
 */
export async function resolveVoiceActionSessionReference(
  input: VoiceActionSessionReferenceInput,
  corpus?: VoiceActionSessionReferenceCorpus | null,
): Promise<ActionSessionReferenceResolution> {
  const sessionId = normalizeId(input.sessionId);
  const serverId = normalizeId(input.serverId);
  const exact = Boolean(sessionId && serverId);
  if (exact && !input.sessionTitle) {
    return { kind: 'unique', address: { serverId, sessionId } };
  }
  if (input.signal?.aborted || !corpus || (!exact && corpus.options.coverage !== 'complete')) {
    return { kind: 'incomplete' };
  }

  const resolution = resolveVoiceSessionReference(
    {
      ...(sessionId ? { sessionId } : {}),
      ...(input.sessionTitle ? { sessionTitle: input.sessionTitle } : {}),
      ...(serverId ? { serverId } : {}),
    },
    corpus.state,
    corpus.options,
  );
  if (resolution.kind === 'unique') {
    return { kind: 'unique', address: resolution.address };
  }
  if (resolution.kind === 'ambiguous') {
    return {
      kind: 'ambiguous',
      candidates: resolution.candidates.map(({ address, id: _id, ...facts }) => ({ ...facts, ...address })),
    };
  }
  return resolution;
}

export async function resolveVoiceActionSessionReferenceFromAdmittedCorpus(
  input: VoiceActionSessionReferenceInput,
): Promise<ActionSessionReferenceResolution> {
  const state = storage.getState();
  if (normalizeId(input.serverId) && normalizeId(input.sessionId)) {
    const exact = await resolveVoiceActionSessionReference(input, {
      state, options: { coverage: 'incomplete', addresses: [] },
    });
    if (exact.kind !== 'incomplete') return exact;
  }
  const options = await acquireAdmittedSessionReferenceCorpusOptions(state, { signal: input.signal });
  return await resolveVoiceActionSessionReference(input, options ? { state: storage.getState(), options } : null);
}
