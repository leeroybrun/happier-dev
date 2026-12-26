import { getCurrentAuth } from '@/auth/context/currentAuth';
import { storage } from '@/sync/domains/state/storage';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { router, type Href } from 'expo-router';
import { openWorkspaceHrefOrElse } from '@/components/appShell/workspace/workspaceActionRuntime';
import { resolveVoiceSessionReference, resolveVoiceSessionRef, type VoiceSessionCandidate } from './sessionReference';
import { setPrimaryActionSessionId } from './sessionTargets';
import { navigateToSession } from '@/hooks/session/useNavigateToSession';
import { normalizeSessionAddress, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { VoiceSessionCorpusOptions } from './voiceSessionRows';

export async function openSessionForVoiceTool(params: Readonly<{
  sessionId?: string | null;
  serverId?: string | null;
  sessionTitle?: string | null;
  /** An exact place in the Session, as its route spells it. */
  suffix?: string;
  query?: Readonly<Record<string, string>>;
  corpus?: VoiceSessionCorpusOptions;
  resolveServerIdForSessionId?: (sessionId: string) => string | null;
  resolveServerNameForSessionId?: (sessionId: string) => string | null;
}>): Promise<
  | Readonly<{ ok: true; status: 'opened'; sessionId: string; serverId: string; address: SessionAddress; session?: VoiceSessionCandidate }>
  | Readonly<{ ok: false; status: 'not_found'; error: Readonly<{ code: 'session_not_found'; message: string; sessionTitle: string }> }>
  | Readonly<{ ok: false; status: 'ambiguous'; error: Readonly<{ code: 'session_ambiguous'; message: string; candidates: readonly VoiceSessionCandidate[] }> }>
  | Readonly<{ ok: false; status: 'incomplete'; error: Readonly<{ code: 'session_lookup_incomplete'; message: string }> }>
  | Readonly<{ ok: false; status: 'server_switch_failed'; error: Readonly<{ code: 'server_switch_failed'; message: string; serverId: string; serverName: string | null }> }>
  | Readonly<{ ok: false; errorCode: 'navigation_failed'; error: string }>
> {
  const state = storage.getState();
  const active = getActiveServerSnapshot();
  const titleResolution = params.sessionTitle
    ? resolveVoiceSessionReference(
        { serverId: params.serverId, sessionId: params.sessionId, sessionTitle: params.sessionTitle },
        state,
        params.corpus ?? { coverage: 'incomplete' },
      )
    : null;
  if (titleResolution?.kind === 'ambiguous') {
    return {
      ok: false,
      status: 'ambiguous',
      error: {
        code: 'session_ambiguous',
        message: 'More than one session matches. Choose a Home or session.',
        candidates: titleResolution.candidates,
      },
    };
  }
  if (titleResolution?.kind === 'incomplete') {
    return {
      ok: false,
      status: 'incomplete',
      error: {
        code: 'session_lookup_incomplete',
        message: 'I cannot read every session right now, so I cannot verify this session is unique.',
      },
    };
  }
  if (titleResolution?.kind === 'none') {
    const sessionTitle = String(params.sessionTitle).trim();
    return {
      ok: false,
      status: 'not_found',
      error: {
        code: 'session_not_found',
        message: `I could not find a session titled "${sessionTitle}".`,
        sessionTitle,
      },
    };
  }
  const sessionId = titleResolution?.kind === 'unique'
    ? titleResolution.address.sessionId
    : String(params.sessionId ?? '').trim();
  const callbackServerId = sessionId && params.resolveServerIdForSessionId
    ? params.resolveServerIdForSessionId(sessionId)
    : null;
  const exactAddress = titleResolution?.kind === 'unique'
    ? titleResolution.address
    : normalizeSessionAddress(params.serverId ?? callbackServerId, sessionId);
  const candidate = exactAddress
    ? resolveVoiceSessionRef(exactAddress, state)
    : resolveVoiceSessionRef(sessionId, state, { activeServerId: active.serverId });
  const address = exactAddress ?? candidate?.address ?? null;
  if (!address) {
    return {
      ok: false,
      status: 'not_found',
      error: {
        code: 'session_not_found',
        message: 'I could not determine which session to open.',
        sessionTitle: String(params.sessionTitle ?? '').trim(),
      },
    };
  }
  const targetServerId = address.serverId;
  const targetServerName = params.resolveServerNameForSessionId ? params.resolveServerNameForSessionId(sessionId) : null;
  let homeEstablished = true;
  try {
    homeEstablished = await navigateToSession(sessionId, {
      serverId: targetServerId, suffix: params.suffix, query: params.query, requireActiveHome: true,
    }, {
      refreshFromActiveServer: getCurrentAuth()?.refreshFromActiveServer ?? (async () => {}),
      router: { navigate: (href, options) => openWorkspaceHrefOrElse(String(href), () => router.navigate(href as Href, options)) },
    });
  } catch (error) {
    // The caller says that the Session is open, so a screen that stayed where it was is a failure.
    return { ok: false, errorCode: 'navigation_failed', error: error instanceof Error ? error.message : 'navigation_failed' };
  }
  if (!homeEstablished) {
    return {
      ok: false, status: 'server_switch_failed',
      error: { code: 'server_switch_failed', message: 'server_switch_failed', serverId: targetServerId, serverName: targetServerName },
    };
  }

  await setPrimaryActionSessionId({ sessionId, serverId: address.serverId, updateLastFocused: true });

  const session = titleResolution?.kind === 'unique'
    ? titleResolution.candidate
    : candidate ?? resolveVoiceSessionRef(address, state, { serverName: targetServerName });

  return {
    ok: true,
    status: 'opened',
    sessionId,
    serverId: address.serverId,
    address,
    ...(session ? { session } : {}),
  };
}
