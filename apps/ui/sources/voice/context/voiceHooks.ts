import {
  formatNewMessages,
  formatFailedTurn,
  formatUserActionRequest,
  formatPermissionRequest,
  formatReadyEvent,
  formatWatchReport,
  formatSessionFull,
  summarizeMessagesForVoiceHuman,
  summarizeAssistantMessagesForVoiceHuman,
  summarizeAgentRequestForVoiceHuman,
} from './contextFormatters';
import type { Message } from "@happier-dev/session-core/messages";
import { readExecutionRunIdFromToolPayload } from '@/sync/domains/session/participants/deriveExecutionRunPollingRefreshKey';
import { isAgentThreadTextConversationTurnMeta } from '@happier-dev/protocol/messages/structured/conversationTurnOriginV1';
import { readStoredSessionMessagesForAddress } from '@/sync/domains/messages/readStoredSessionMessagesForAddress';
import { storage } from '@/sync/domains/state/storage';
import { readVoicePrivacySettings } from '@/sync/domains/settings/readVoicePrivacySettings';
import { VOICE_CONFIG } from '@/voice/runtime/voiceConfig';
import { recordActiveVoiceSpokenRequestObserved } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import { getVoiceContextSinkForSession } from '@/voice/context/getVoiceContextSinkForSession';
import type { VoiceContextSink } from '@/voice/context/VoiceContextSink';
import { resolveEffectiveVoiceTargetState } from '@/voice/context/resolveEffectiveVoiceTargetState';
import { getVoiceContextFormatterPrefs } from '@/voice/context/voiceContextPrefs';
import { useVoiceTargetStore } from '@/voice/runtime/voiceTargetStore';
import { readSessionIncludedInVoiceFromState, resolveVoiceSessionUpdatePolicy, type VoiceSessionUpdatePolicy } from '@/voice/runtime/voiceUpdatePolicy';
import type { AgentRequestKind } from '@happier-dev/protocol/activity/agentRequestSummary';
import { resolveVoiceContextSessionFromState } from '@/voice/context/resolveVoiceContextSession';
import type { VoiceCurrentUiContext } from '@/voice/tools/currentUiContextToolPort';
import type { HostAuthoredContextClass, VoiceHostAuthoredContextScope, VoiceHostTextNow } from '@/voice/session/types';
import { resolveVoiceInitialContext } from '@/voice/context/buildVoiceInitialContext';
import { areSessionAddressesEqual, normalizeSessionAddress, sessionAddressKey, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import { buildVoiceBrief, type VoiceBriefSource } from './buildVoiceBrief';
import { getVoiceSessionLifecycleController } from '@/voice/session/voiceSessionLifecycleControllerStore';
import { getVoiceSessionSnapshot } from '@/voice/session/voiceSessionStore';
import { resolveVoiceSessionLabel } from '@/voice/context/resolveVoiceSessionLabel';
import { t } from '@/text';
import { registerVoiceAgentRequestHook } from './voiceHooksRegistry';

/**
 * Centralized voice assistant hooks for multi-session context updates.
 *
 * These hooks route app events to the active voice context sink (realtime voice session, or local agent).
 */

interface SessionMetadata {
  summary?: { text?: string };
  path?: string;
  machineId?: string;
  [key: string]: any;
}

/** Full session context already disclosed during the current Voice attempt. */
const voiceAttemptShownSessionAddresses = new Set<string>();
const voiceAttemptAnnouncedPermissionRequests = new Set<string>();
/**
 * What a watch of this attempt speaks for: the whole Session, or one of its Runs. The general notices about it only
 * inform Voice. `told` lasts until the Session gets new input: its last answer and Ready often arrive after the end.
 */
type VoiceSessionWatch = 'watching' | 'told' | Readonly<{ runId: string }>;
/** An answer delivered by a tool covers just the next Ready. A watch takes precedence. */
const voiceAttemptSessionWatches = new Map<string, VoiceSessionWatch | 'answered'>();

type VoiceDebugEvent =
  | 'voice_contextual_update'
  | 'voice_session_started'
  | 'voice_session_stopped';

function emitVoiceDebugDiagnostic(
  event: VoiceDebugEvent,
  params: Readonly<{
    sessionId?: string | null;
    payload?: string | null | undefined;
  }>,
) {
  if (!VOICE_CONFIG.ENABLE_DEBUG_LOGGING) return;

  const payload = typeof params.payload === 'string' ? params.payload : '';
  const normalizedSessionId = String(params.sessionId ?? '').trim();

  // Keep diagnostics content-safe so broad console shipping cannot exfiltrate raw voice context.
  // eslint-disable-next-line no-console
  console.debug('[VoiceDebug]', {
    channel: 'voice',
    event,
    sessionId: normalizedSessionId.length > 0 ? normalizedSessionId : null,
    payloadChars: payload.length,
    payloadLines: payload.length > 0 ? payload.split('\n').length : 0,
    hasPayload: payload.length > 0,
  });
}

function normalizeLifecycleAddress(address: SessionAddress): SessionAddress | null {
  return normalizeSessionAddress(address?.serverId, address?.sessionId);
}

function resolvePolicy(address: SessionAddress): VoiceSessionUpdatePolicy {
  // NOTE: we deliberately avoid a session-scoped API here; global voice uses explicit target.
  const targetState = resolveEffectiveVoiceTargetState(address);
  const state = storage.getState();

  return resolveVoiceSessionUpdatePolicy({
    sessionId: address.sessionId,
    sessionAddress: address,
    settings: state.settings,
    includeInVoice: readSessionIncludedInVoiceFromState(state, address),
    isCurrentAttemptTarget: areSessionAddressesEqual(targetState.primaryActionSessionAddress, address),
  });
}

/**
 * The single authority over ambient disclosure caused by observing this
 * device's UI. The current-UI subscription is the only automatic disclosure
 * path: `off` and `on_demand` withhold it, while `automatic` admits only its
 * bounded navigation projection.
 */
function isAmbientCurrentUiDisclosureEnabled(): boolean {
  return readVoicePrivacySettings(storage.getState().settings).currentUiContextMode === 'automatic';
}

function getVoiceContextPrefs(address: SessionAddress) {
  const settings = storage.getState().settings;
  const targetState = resolveEffectiveVoiceTargetState(address);
  return getVoiceContextFormatterPrefs({
    sessionId: address.sessionId,
    sessionAddress: address,
    settings,
    includeInVoice: readSessionIncludedInVoiceFromState(storage.getState(), address),
    isCurrentAttemptTarget: areSessionAddressesEqual(targetState.primaryActionSessionAddress, address),
  });
}

/**
 * The single host-authored context disclosure decision. A `current_ui_only`
 * sink attaches to an Agent runtime that already owns the conversation's
 * prompt and content, so stored-session context never reaches it through any
 * transport the sink happens to offer.
 */
function sinkAcceptsHostAuthoredContext(
  sink: VoiceContextSink,
  contextClass: HostAuthoredContextClass,
): boolean {
  return !(contextClass === 'session_context' && sink.hostAuthoredContext === 'current_ui_only');
}

/** Delivery consumes the sink admitted by the event's context disclosure decision. */
function reportContextualUpdate(
  sink: VoiceContextSink,
  sessionId: string,
  update: string | null | undefined,
  contextClass: HostAuthoredContextClass,
): boolean {
  emitVoiceDebugDiagnostic('voice_contextual_update', { sessionId, payload: update });
  if (!update) return false;
  sink.sendContextualUpdate(sessionId, update, contextClass);
  return true;
}

/**
 * Automatic UI updates intentionally contain only the provider-composed
 * navigation projection and which Session is open. Mounted entity/detail records and opaque command
 * descriptors remain on-demand tool data, never ambient voice context.
 */
function formatCurrentUiNavigationUpdate(snapshot: VoiceCurrentUiContext): string {
  const navigation = snapshot.navigation;
  // A Session is named under `session`, with its id. Machine titles are device
  // identity: available to an explicit current-UI read, never sent by themselves.
  const hasAutomaticSafeTitle = navigation.title !== undefined
    && navigation.area !== 'plugin'
    && navigation.screen !== 'settings.plugin_page'
    && navigation.area !== 'session'
    && navigation.area !== 'machine';
  return `CURRENT UI CONTEXT\n\n${JSON.stringify({ navigation: {
    area: navigation.area,
    screen: navigation.screen,
    ...(navigation.presentation === undefined ? {} : { presentation: navigation.presentation }),
    // Plugin page labels are useful in an explicit current-UI read, but are
    // plugin-provided text and must not cross the automatic provider channel.
    // The composer preserves external plugin Settings title provenance through
    // this host-owned semantic screen without exposing page identity or text.
    ...(hasAutomaticSafeTitle ? { title: navigation.title } : {}),
  }, ...(snapshot.session ? { session: snapshot.session } : {}) })}`;
}

/**
 * An automatic-update projector is deliberately created by the exact Voice
 * attempt owner. It remembers only that attempt's last delivered metadata
 * projection: no module-global registry can make a later attempt inherit a
 * prior attempt's context, and retirement is an ordinary one-shot transition.
 */
export type CurrentUiContextAutomaticUpdateProjector = Readonly<{
  project: (snapshot: VoiceCurrentUiContext | null) => string | null;
  markDelivered: (update: string) => void;
}>;

export function createCurrentUiContextAutomaticUpdateProjector(): CurrentUiContextAutomaticUpdateProjector {
  const unavailableUpdate = 'CURRENT UI CONTEXT\n\n{"navigation":{"state":"unavailable"}}';
  let lastDeliveredProjection: string | null = null;
  return Object.freeze({
    project(snapshot) {
      const nextProjection = snapshot === null
        ? (lastDeliveredProjection === null ? null : unavailableUpdate)
        : formatCurrentUiNavigationUpdate(snapshot);
      return nextProjection === lastDeliveredProjection ? null : nextProjection;
    },
    markDelivered(update) {
      lastDeliveredProjection = update;
    },
  });
}

function reportAnnouncedSessionUpdate(sink: VoiceContextSink, sessionId: string, update: string | null | undefined, admit?: () => boolean) {
  if (!update) return;

  if (sink.announceAssistantText) {
    reportContextualUpdate(sink, sessionId, update, 'session_context');
    return;
  }

  if (admit) sink.sendTextMessage(sessionId, update, undefined, admit);
  else sink.sendTextMessage(sessionId, update);
}

function announceAssistantText(sink: VoiceContextSink, sessionId: string, update: string | null | undefined) {
  if (!update) return;
  sink.announceAssistantText?.(sessionId, update);
}

function reportSession(sink: VoiceContextSink, address: SessionAddress) {
  const key = sessionAddressKey(address);
  if (voiceAttemptShownSessionAddresses.has(key)) return;
  const level = resolvePolicy(address).level;
  if (level !== 'summaries' && level !== 'snippets') return;
  const session = resolveVoiceContextSessionFromState(address, storage.getState());
  if (!session) return;
  const messages = readStoredSessionMessagesForAddress(storage.getState(), address, {
    activeServerId: address.serverId,
  });
  const contextUpdate = formatSessionFull(session, messages, getVoiceContextPrefs(address), address);
  if (reportContextualUpdate(sink, address.sessionId, contextUpdate, 'session_context')) {
    voiceAttemptShownSessionAddresses.add(key);
  }
}

function formatNewMessagesActivity(address: SessionAddress, messages: Message[]): string {
  const count = Array.isArray(messages) ? messages.length : 0;
  const plural = count === 1 ? '' : 's';
  return `New messages in session: ${address.sessionId}\n\n(${count} new message${plural})`;
}

function isPrimaryActionSession(address: SessionAddress): boolean {
  return areSessionAddressesEqual(
    resolveEffectiveVoiceTargetState(address).primaryActionSessionAddress,
    address,
  );
}

function filterMessagesForVoiceUpdate(messages: Message[], policy: VoiceSessionUpdatePolicy): Message[] {
  if (!Array.isArray(messages) || messages.length === 0 || policy.snippetsMaxMessages <= 0) return [];
  const filtered: Message[] = [];
  let alreadyOrdered = true;
  let lastCreatedAt = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    if (!m || typeof m !== 'object') continue;
    if (!policy.includeUserMessagesInSnippets && m.kind === 'user-text') continue;
    if (m.createdAt < lastCreatedAt) alreadyOrdered = false;
    lastCreatedAt = m.createdAt;
    filtered.push(m);
  }
  if (!alreadyOrdered) filtered.sort((a, b) => a.createdAt - b.createdAt);
  return filtered.length > policy.snippetsMaxMessages
    ? filtered.slice(filtered.length - policy.snippetsMaxMessages)
    : filtered;
}

/** The two ways a Session hears that its Run ended: the result of its own call, or the Run's report. */
function tellsRunEnded(message: Message, runId: string): boolean {
  if (message.kind === 'tool-call') return message.tool.state !== 'running' && readExecutionRunIdFromToolPayload(message.tool) === runId;
  return message.kind === 'agent-event' && message.event.type === 'worker-update'
    && message.event.update.workerKind === 'execution_run' && message.event.update.workerId === runId;
}

/** Whether a watch speaks for the Session's current work, after these new messages. */
function isToldByWatch(address: SessionAddress, messages: readonly Message[], alreadyThere = false): boolean {
  const key = sessionAddressKey(address);
  const watch = voiceAttemptSessionWatches.get(key);
  if ((watch === 'told' || (watch === 'answered' && !alreadyThere)) && messages.some(message => message.kind === 'user-text')) {
    voiceAttemptSessionWatches.delete(key);
    return false;
  }
  // The Session answers the end of its Run next, and the watch has that covered.
  if (typeof watch === 'object' && messages.some(message => tellsRunEnded(message, watch.runId))) {
    voiceAttemptSessionWatches.set(key, 'told');
    return true;
  }
  return watch === 'watching' || watch === 'told';
}

function consumeDeliveredSessionAnswer(key: string): boolean {
  if (voiceAttemptSessionWatches.get(key) !== 'answered') return false;
  voiceAttemptSessionWatches.delete(key);
  return true;
}

function canInterruptForAssistantReply(
  address: SessionAddress,
  policy: VoiceSessionUpdatePolicy,
  shareRecentMessages: boolean,
): boolean {
  if (!shareRecentMessages) return false;
  if (!isPrimaryActionSession(address)) return false;
  if (policy.level !== 'summaries' && policy.level !== 'snippets') return false;
  return true;
}

/** Where the end of a turn is said by itself; null when a watch covers it or the person's settings keep it back. */
function admitTurnEnd(address: SessionAddress, messages?: readonly Message[]) {
  const toldByWatch = isToldByWatch(address, []);
  // Without an open transcript nobody sees the next input that ends `told`, so it covers this one turn.
  if (toldByWatch && !messages?.length && voiceAttemptSessionWatches.get(sessionAddressKey(address)) === 'told') {
    voiceAttemptSessionWatches.delete(sessionAddressKey(address));
  }
  if (VOICE_CONFIG.DISABLE_READY_EVENTS || toldByWatch) return null;
  const sink = getVoiceContextSinkForSession(address.sessionId);
  if (!sink || !sinkAcceptsHostAuthoredContext(sink, 'session_context')) return null;

  const policy = resolvePolicy(address);
  if (policy.level === 'none') return null;

  reportSession(sink, address);
  const speaksReply = canInterruptForAssistantReply(address, policy, readVoicePrivacySettings(storage.getState().settings).shareRecentMessages);
  return sink.announceAssistantText && !speaksReply ? null : { sink, speaksReply };
}

export const voiceHooks = {
  onCurrentUiContextChanged(
    sessionId: string,
    snapshot: VoiceCurrentUiContext | null,
    automaticUpdateProjector: CurrentUiContextAutomaticUpdateProjector,
  ) {
    if (!isAmbientCurrentUiDisclosureEnabled()) return;
    const sink = getVoiceContextSinkForSession(sessionId);
    if (!sink) return;
    const update = automaticUpdateProjector.project(snapshot);
    if (!update) return;
    // Remember it only once a sink took it, so an update composed while no
    // context channel is attached does not suppress the next real transition.
    if (!reportContextualUpdate(sink, sessionId, update, 'current_ui')) return;
    automaticUpdateProjector.markDelivered(update);
  },

  onSessionFocus(addressInput: SessionAddress, _metadata?: SessionMetadata) {
    const address = normalizeLifecycleAddress(addressInput);
    if (!address) return;
    // Focus is a local target signal first: it selects this device's voice
    // target and does not override an explicit active target. That selection
    // never leaves the device, so no disclosure setting governs it.
    useVoiceTargetStore.getState().setLastFocusedSessionAddress(address);

    // The CurrentUiContextProvider observes the same foreground transition
    // and is the sole automatic delivery owner. Do not turn a focus callback
    // into a second path that serializes session summaries, transcripts, paths,
    // or machine identity to a provider.
  },

  onAgentRequest(addressInput: SessionAddress, requestId: string, requestKind: AgentRequestKind, toolName: string, toolArgs: any) {
    const address = normalizeLifecycleAddress(addressInput);
    if (!address) return;
    if (VOICE_CONFIG.DISABLE_PERMISSION_REQUESTS) return;
    const sessionId = address.sessionId;
    const sink = getVoiceContextSinkForSession(sessionId);
    if (!sink || !sinkAcceptsHostAuthoredContext(sink, 'session_context')) return;
    if (!readVoicePrivacySettings(storage.getState().settings).sharePermissionRequests) return;

    if (resolvePolicy(address).level === 'none') return;
    if (requestKind === 'permission') {
      const announcementKey = JSON.stringify([sessionAddressKey(address), requestId]);
      if (voiceAttemptAnnouncedPermissionRequests.has(announcementKey)) return;
      voiceAttemptAnnouncedPermissionRequests.add(announcementKey);
    }
    // Only a reply that starts after Voice got the words can have read them out.
    const observe = () => {
      recordActiveVoiceSpokenRequestObserved(
        requestKind === 'user_action' ? `user_action:${sessionId}:${requestId}` : `permission:${sessionId}:${requestId}`,
      );
      return true;
    };
    if (sink.announceAssistantText) observe();
    const prefs = getVoiceContextPrefs(address);
    announceAssistantText(
      sink,
      sessionId,
      summarizeAgentRequestForVoiceHuman(requestKind, requestId, toolName, toolArgs, prefs,
        resolveVoiceSessionLabel(address, prefs, { fallbackLabel: '' })),
    );
    reportAnnouncedSessionUpdate(
      sink,
      sessionId,
      requestKind === 'user_action'
        ? formatUserActionRequest(address, requestId, toolName, toolArgs, prefs)
        : formatPermissionRequest(address, requestId, toolName, toolArgs, prefs),
      observe,
    );
  },

  /** Explicit Brief gesture; only the established context channel may disclose its projection. */
  onBriefRequested(controlSessionId: string, inbox: VoiceBriefSource): boolean {
    const snapshot = getVoiceSessionSnapshot();
    if (snapshot.status !== 'connected' || snapshot.sessionId !== controlSessionId) return false;
    const sink = getVoiceContextSinkForSession(controlSessionId);
    if (!sink || !sinkAcceptsHostAuthoredContext(sink, 'session_context')) return false;
    // Re-project at the explicit gesture, so a privacy change since rendering
    // cannot disclose a stale, previously authorized Brief context.
    const brief = buildVoiceBrief({ inbox, settings: storage.getState().settings });
    // The explicit request owns the visible user turn; its privacy-projected
    // snapshot is provider context, never the person's words or a Follow update.
    const needsYouScope = inbox.needsYouShelf === undefined ? 'the Account Inbox' : 'the displayed sidebar';
    sink.sendTextMessage(controlSessionId, t('voiceMoments.briefMe'), `INBOX BRIEF\n\n${brief.context}\n\nBrief me on needs-you work from ${needsYouScope}, then known Inbox failures and ready work, regardless of the bound Session. Answer directly from this snapshot without discovery or more reads. counts.needs_you is the total for ${needsYouScope}. A null count means that scope is unavailable. When naming an item, explain its supplied reason or request when present. Grouped entries use the Session labels shown in the app, within the sharing policy. For each category, remaining is the exact number not represented in those groups: use the plain remainder phrase "and N more". Do not describe those items as unnamed or invent titles, requests or reasons. Failure and ready counts cover the known projected Inbox entries. Use the supplied totals even when individual details are unavailable. Lead with the known outcome, in the words of a colleague: what waits for the person, what failed, what is ready. Never speak of a sidebar, count, scope, snapshot, projection or coverage. When incomplete is true, add in a few plain words that there may be more in the Inbox. Do not claim caught up unless caughtUp is true. Follow the approval guidance in this Brief.`);
    return true;
  },

  /** `null` leaves the Session to the general notices again. */
  onSessionWatch(address: SessionAddress, watch: VoiceSessionWatch | null): void {
    if (watch) voiceAttemptSessionWatches.set(sessionAddressKey(address), watch);
    else voiceAttemptSessionWatches.delete(sessionAddressKey(address));
  },

  onSessionAnswerDelivered(address: SessionAddress): void {
    const key = sessionAddressKey(address);
    if (!voiceAttemptSessionWatches.has(key)) voiceAttemptSessionWatches.set(key, 'answered');
  },

  /** Whether the Session is in the middle of a turn, as its Home last said. */
  isSessionWorking(address: SessionAddress): boolean {
    return resolveVoiceContextSessionFromState(address, storage.getState())?.latestTurnStatus === 'in_progress';
  },

  /** The Session's name as far as the person shares names with Voice. */
  readSessionName(address: SessionAddress): string {
    return resolveVoiceSessionLabel(address, getVoiceContextPrefs(address), { fallbackLabel: t('voicePresence.sessionWatch.unnamed') });
  },

  /**
   * Says what a watch in this call found, or how a request that waited for the person's tap ended; false when Voice
   * can't, so the screen announces it instead. A request is told to the model, which asked for it and may go on; its
   * words are written when they go out.
   */
  onWatchReport(message: string | VoiceHostTextNow, isWanted: () => boolean): boolean {
    const snapshot = getVoiceSessionSnapshot();
    if (snapshot.status !== 'connected' || !snapshot.sessionId) return false;
    const sink = getVoiceContextSinkForSession(snapshot.sessionId);
    if (!sink || !sinkAcceptsHostAuthoredContext(sink, 'session_context')) return false;
    if (typeof message === 'function') sink.sendTextMessage(snapshot.sessionId, message, undefined, isWanted);
    else if (sink.announceAssistantText) sink.announceAssistantText(snapshot.sessionId, message, isWanted);
    else sink.sendTextMessage(snapshot.sessionId, formatWatchReport(message), undefined, isWanted);
    return true;
  },

  /** `alreadyThere`: what a Session held when it opened. Voice gets it as context and announces none of it. */
  onMessages(addressInput: SessionAddress, messages: Message[], { alreadyThere = false }: Readonly<{ alreadyThere?: boolean }> = {}) {
    const address = normalizeLifecycleAddress(addressInput);
    if (!address) return;
    // This is the incumbent newly-applied sync channel, not a transcript scan.
    // Local microphone retirement is lifecycle, independent of provider disclosure toggles.
    getVoiceSessionLifecycleController()?.observeSyncedConversationMessages(address, messages);
    // Voice writes into the attached Session too. Its own transcript is not a
    // coding update: republishing it here asks the provider to answer itself.
    messages = messages.filter(message => isAgentThreadTextConversationTurnMeta('meta' in message ? message.meta : undefined));
    if (messages.length === 0) return;
    const sessionId = address.sessionId;
    const toldByWatch = isToldByWatch(address, messages, alreadyThere);
    if (VOICE_CONFIG.DISABLE_MESSAGES) return;
    const sink = getVoiceContextSinkForSession(sessionId);
    if (!sink || !sinkAcceptsHostAuthoredContext(sink, 'session_context')) return;
    const policy = resolvePolicy(address);
    const level = policy.level;
    if (level === 'none') return;

    // Assistant text is spoken at one point: the Ready observation. A reply in the
    // middle of a turn is context. Tool-result announcements keep their immediate path.
    if (sink.announceAssistantText) {
      messages = messages.filter(message => message.kind !== 'agent-text');
      if (messages.length === 0) return;
    }

    // "shareRecentMessages" gates transcript/snippet sharing; activity updates remain allowed.
    const shareRecentMessages = readVoicePrivacySettings(storage.getState().settings).shareRecentMessages;

    if (level === 'activity') {
      reportContextualUpdate(sink, sessionId, formatNewMessagesActivity(address, messages), 'session_context');
      return;
    }

    reportSession(sink, address);
    if (canInterruptForAssistantReply(address, policy, shareRecentMessages)) {
      const filtered = filterMessagesForVoiceUpdate(messages, policy);
      const summary = summarizeMessagesForVoiceHuman(filtered, getVoiceContextPrefs(address));
      if (summary) {
        const update = formatNewMessages(address, filtered, getVoiceContextPrefs(address));
        if (alreadyThere || toldByWatch || filtered.some(message => message.kind === 'agent-text')) {
          reportContextualUpdate(sink, sessionId, update, 'session_context');
          return;
        }
        announceAssistantText(sink, sessionId, summary);
        reportAnnouncedSessionUpdate(sink, sessionId, update);
        return;
      }
    }

    if (level === 'summaries') {
      reportContextualUpdate(sink, sessionId, formatNewMessagesActivity(address, messages), 'session_context');
      return;
    }

    if (!shareRecentMessages) {
      reportContextualUpdate(sink, sessionId, formatNewMessagesActivity(address, messages), 'session_context');
      return;
    }

    const filtered = filterMessagesForVoiceUpdate(messages, policy);

    if (filtered.length === 0) {
      reportContextualUpdate(sink, sessionId, formatNewMessagesActivity(address, messages), 'session_context');
      return;
    }

    reportContextualUpdate(sink, sessionId, formatNewMessages(address, filtered, getVoiceContextPrefs(address)), 'session_context');
  },

  /**
   * Composes the host-authored startup context for a beginning Voice attempt.
   * A `current_ui_only` provider attaches to an Agent session whose runtime
   * already owns the authoritative startup prompt, so this contributes no
   * bootstrap item there; the attempt-scoped seen state is still reset because
   * that is ordinary attempt lifecycle, not context disclosure.
   */
  onVoiceStarted(sessionId: string, scope: VoiceHostAuthoredContextScope): string {
    emitVoiceDebugDiagnostic('voice_session_started', { sessionId });
    voiceAttemptShownSessionAddresses.clear();
    voiceAttemptAnnouncedPermissionRequests.clear();
    voiceAttemptSessionWatches.clear();
    const resolution = resolveVoiceInitialContext(sessionId, { scope });
    if (resolution.kind === 'session') {
      voiceAttemptShownSessionAddresses.add(sessionAddressKey(resolution.sessionAddress));
    }
    return resolution.initialContext;
  },

  onReady(addressInput: SessionAddress, messages?: Message[]) {
    const address = normalizeLifecycleAddress(addressInput);
    if (!address) return;
    const sessionId = address.sessionId;
    const key = sessionAddressKey(address);
    // Ready can queue while the tool is still waiting for the answer.
    const admit = () => !consumeDeliveredSessionAnswer(key);
    if (!admit()) return;
    const admitted = admitTurnEnd(address, messages);
    if (!admitted) return;
    const { sink, speaksReply } = admitted;
    const storedMessages = readStoredSessionMessagesForAddress(storage.getState(), address, {
      activeServerId: address.serverId,
    });
    const recentMessages = Array.isArray(messages) && messages.length > 0 ? messages : storedMessages;
    const formatterPrefs = getVoiceContextPrefs(address);
    if (sink.announceAssistantText) {
      // Ready may carry only its event, with the completed response already
      // materialized by an earlier Messages batch. Speak that known response;
      // never ask the target to execute a confirmation check.
      const completion = summarizeAssistantMessagesForVoiceHuman(
        [...storedMessages, ...(messages ?? [])], formatterPrefs);
      announceAssistantText(sink, sessionId, completion);
      return;
    }
    reportAnnouncedSessionUpdate(sink, sessionId, formatReadyEvent(address, recentMessages, {
      ...formatterPrefs,
      // The Session the person works with may speak its reply from Summaries on; any other keeps its update level.
      voiceShareRecentMessages: speaksReply || formatterPrefs.voiceShareRecentMessages,
    }), admit);
  },

  /** A failed turn sends no Ready. It is said where a finished one would be. */
  onTurnFailed(addressInput: SessionAddress, cause: string | null) {
    const address = normalizeLifecycleAddress(addressInput);
    if (!address) return;
    consumeDeliveredSessionAnswer(sessionAddressKey(address));
    const sink = admitTurnEnd(address)?.sink;
    if (!sink) return;
    const message = t('voicePresence.sessionWatch.failed', { name: voiceHooks.readSessionName(address) });
    announceAssistantText(sink, address.sessionId, message);
    reportAnnouncedSessionUpdate(sink, address.sessionId, formatFailedTurn(message, cause));
  },

  onVoiceStopped() {
    emitVoiceDebugDiagnostic('voice_session_stopped', {});
    voiceAttemptShownSessionAddresses.clear();
    voiceAttemptAnnouncedPermissionRequests.clear();
    voiceAttemptSessionWatches.clear();
    useVoiceTargetStore.getState().setVoiceLiveContextSessionAddresses([]);
  },
};

registerVoiceAgentRequestHook((addressInput, requestId, requestKind, toolName, toolArgs) => {
  voiceHooks.onAgentRequest(addressInput, requestId, requestKind, toolName, toolArgs);
});
