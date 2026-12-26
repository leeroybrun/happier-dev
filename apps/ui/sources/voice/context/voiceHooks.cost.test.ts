import { afterEach, expect, it, vi } from 'vitest';
import { storage } from '@/sync/domains/state/storage';
import * as voiceSettings from '@/sync/domains/settings/voiceSettings';
import { createSessionFixture } from '@/dev/testkit';
import { registerVoiceAdapters, resetVoiceAdapterRegistryForTests } from '@/voice/session/voiceAdapterRegistry';
import { getVoiceSessionAttemptStartedAt, setVoiceSessionSnapshot } from '@/voice/session/voiceSessionStore';
import { voiceSessionBindingStore } from '@/voice/binding/voiceConversationBindingStore';
import { createLocalConversationVoiceAdapter } from '@/voice/adapters/localConversation/localConversationAdapter';
import { useVoiceTargetStore } from '@/voice/runtime/voiceTargetStore';
import { readVoiceHostText, type VoiceAdapterController, type VoiceHostAuthoredContextScope } from '@/voice/session/types';
import * as formatters from './contextFormatters';
import { voiceHooks } from './voiceHooks';
import { buildRealtimeConversationTurnMeta } from '@/voice/transcript/VoiceTranscriptProjector';
import type { Message } from '@happier-dev/session-core/messages';
import { buildSessionListRenderableFromSession } from '@/sync/domains/session/listing/sessionListRenderable';
import { reportNewAgentRequestsFromSessionTransition } from './reportNewAgentRequestsFromSessionTransition';

const original = storage.getState();
afterEach(() => {
    voiceHooks.onVoiceStopped();
    vi.restoreAllMocks();
    storage.setState(original);
    resetVoiceAdapterRegistryForTests();
    setVoiceSessionSnapshot({ adapterId: null, sessionId: null, status: 'disconnected', mode: 'idle', canStop: false });
    useVoiceTargetStore.getState().setPrimaryActionSessionAddress(null);
});

it.each(['realtime', 'local'] as const)('announces each native request once per Voice attempt through %s delivery', engineKind => {
    const providerId = `cost.permission-${engineKind}`;
    const address = { serverId: 'voice-permission-home', sessionId: 'voice-permission-session' };
    const session = createSessionFixture({ id: address.sessionId, serverId: address.serverId, encryptionMode: 'plain' });
    const voice = voiceSettings.voiceSettingsParse({ providerId: 'local_conversation',
        privacy: { sharePermissionRequests: true }, ui: { updates: { activeSession: 'snippets' } } });
    storage.setState({ settings: { ...original.settings, voice }, sessions: { [session.id]: session } });
    useVoiceTargetStore.getState().setPrimaryActionSessionAddress(address);
    const spoken: string[] = [];
    const snapshot = { adapterId: providerId, sessionId: address.sessionId, status: 'connected' as const,
        mode: 'idle' as const, canStop: true };
    // Only the speech/provider transport is replaced; sync transition, request derivation and policy are real.
    registerVoiceAdapters([{ id: providerId, engineKind, start: async () => {}, stop: async () => {},
        toggle: async () => {}, interrupt: async () => {}, setMuted: async () => {}, sendContextUpdate: () => {},
        getSnapshot: () => snapshot, subscribe: () => () => {}, resolveContextChannel: () => ({
            hostAuthoredContext: 'session_context', sendContextualUpdate: () => {},
            sendTextMessage: text => { spoken.push(readVoiceHostText(text).text); },
            ...(engineKind === 'local' ? { announceAssistantText: (text: string) => { spoken.push(text); } } : {}),
        }) }]);
    setVoiceSessionSnapshot(snapshot);
    const request = () => ({
        tool: 'Bash', kind: 'permission' as const, arguments: { command: 'pwd' },
        createdAt: getVoiceSessionAttemptStartedAt()! + 1,
    });
    const pending = { ...session, agentState: { requests: { 'native-request-1': request() } } };
    for (let echo = 0; echo < 18; echo++) reportNewAgentRequestsFromSessionTransition(session, pending);
    expect(spoken).toHaveLength(1);
    reportNewAgentRequestsFromSessionTransition(session, { ...pending, agentState: { requests: {
        'native-request-2': request(),
    } } });
    expect(spoken).toHaveLength(2);
    voiceHooks.onVoiceStopped();
    setVoiceSessionSnapshot({ ...snapshot, status: 'disconnected', canStop: false });
    setVoiceSessionSnapshot(snapshot);
    reportNewAgentRequestsFromSessionTransition(session, { ...pending, agentState: { requests: { 'native-request-1': request() } } });
    expect(spoken).toHaveLength(3);
});

it.each(['happier.voice.xai/realtime-xai', 'happier.voice.openai/realtime-openai',
    'happier.voice.elevenlabs/realtime-elevenlabs'])
('does not turn 82 persisted Voice status echoes into new spoken turns (%s)', (providerId) => {
    const address = { serverId: 'voice-cost-home', sessionId: 'voice-cost-session' };
    const session = createSessionFixture({ id: address.sessionId, serverId: address.serverId, encryptionMode: 'plain' });
    const voice = voiceSettings.voiceSettingsParse({ providerId, privacy: { shareRecentMessages: true },
        ui: { updates: { activeSession: 'snippets' } } });
    storage.setState({ settings: { ...original.settings, voice }, sessions: { [session.id]: session } });
    useVoiceTargetStore.getState().setPrimaryActionSessionAddress(address);
    const spoken: string[] = [];
    const context: string[] = [];
    const snapshot = { adapterId: providerId, sessionId: address.sessionId, status: 'connected' as const,
        mode: 'idle' as const, canStop: true };
    // The provider transport is the external boundary; the shared feed and provenance producer are real.
    registerVoiceAdapters([{ id: providerId, engineKind: 'realtime', start: async () => {}, stop: async () => {},
        toggle: async () => {}, interrupt: async () => {}, setMuted: async () => {}, sendContextUpdate: () => {},
        getSnapshot: () => snapshot, subscribe: () => () => {}, resolveContextChannel: () => ({
            hostAuthoredContext: 'session_context', sendContextualUpdate: text => { context.push(text); },
            sendTextMessage: text => { spoken.push(readVoiceHostText(text).text); },
        }) }]);
    setVoiceSessionSnapshot(snapshot);
    const codingUpdate: Message = { kind: 'agent-text', id: 'coding-update', localId: null, createdAt: 1,
        text: 'The coding task has started.' };
    voiceHooks.onMessages(address, [codingUpdate]);
    expect(context.at(-1)).toContain('The coding task has started.');
    context.length = 0;
    for (let tick = 0; tick < 82; tick++) {
        voiceHooks.onMessages(address, [{ kind: 'agent-text', id: `voice-status-${tick}`, localId: null,
            createdAt: tick + 2, text: "I'm waiting for the coding assistant update.",
            meta: buildRealtimeConversationTurnMeta() }]);
    }
    expect({ spoken: spoken.length, context: context.length }).toEqual({ spoken: 0, context: 0 });
    voiceHooks.onReady(address, [{ ...codingUpdate, id: 'coding-result', createdAt: 100,
        text: 'The coding task is complete.' }]);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toContain('The coding task is complete.');
});

it('keeps Voice turns out of coding summaries and reconnect context while retaining coding replies', () => {
    const coding: Message = { kind: 'agent-text', id: 'coding', localId: null, createdAt: 1, text: 'Coding result' };
    const voice: Message = { ...coding, id: 'voice', createdAt: 2, text: 'Already spoken voice reply',
        meta: buildRealtimeConversationTurnMeta() };
    const prefs = { voiceShareRecentMessages: true, voiceShareFilePaths: true };
    expect(formatters.summarizeMessagesForVoiceHuman([coding, voice], prefs)).toBe(coding.text);
    expect(formatters.formatNewMessages('s1', [voice], prefs)).toBeNull();
    const initialContext = formatters.formatSessionFull(createSessionFixture({ id: 's1', encryptionMode: 'plain' }),
        [coding, voice], prefs);
    expect(initialContext).toContain(coding.text);
    expect(initialContext).not.toContain(voice.text);
});

it.each(['announcement', 'model_context'] as const)
('does not speak the transient dictated request as the Session title (%s)', (delivery) => {
    const providerId = 'cost.title-transport';
    const address = { serverId: 'voice-title-home', sessionId: 'voice-title-session' };
    const dictated = 'NOW ASK IT TO CREATE ANOTHER FILE CALLED SECOND NOTES DOT TEXT WITH THE WORD GOOD BY INSIDE';
    const session = createSessionFixture({ id: address.sessionId, serverId: address.serverId, encryptionMode: 'plain',
        metadata: { ...createSessionFixture().metadata!, path: '/project' } });
    const messages: Message[] = [{ id: 'dictated', kind: 'user-text', localId: null, createdAt: 1, text: dictated }];
    const voice = voiceSettings.voiceSettingsParse({ providerId: 'local_conversation',
        privacy: { shareSessionSummary: true, sharePermissionRequests: true, shareFilePaths: false },
        ui: { updates: { activeSession: 'snippets' } } });
    const publish = (current: typeof session) => storage.setState({ settings: { ...original.settings, voice },
        sessions: { [session.id]: current }, sessionListRowsByServerId: {
            [address.serverId]: { [session.id]: buildSessionListRenderableFromSession(current, undefined, messages) },
        } });
    publish(session);
    useVoiceTargetStore.getState().setPrimaryActionSessionAddress(address);
    const spoken: string[] = [];
    const snapshot = { adapterId: providerId, sessionId: address.sessionId, status: 'connected' as const,
        mode: 'idle' as const, canStop: true };
    // Provider transport is the external boundary; request policy, metadata and speech stay real.
    registerVoiceAdapters([{ id: providerId, engineKind: 'realtime', start: async () => {}, stop: async () => {},
        toggle: async () => {}, interrupt: async () => {}, setMuted: async () => {}, sendContextUpdate: () => {},
        getSnapshot: () => snapshot, subscribe: () => () => {}, resolveContextChannel: () => ({
            hostAuthoredContext: 'session_context', sendContextualUpdate: () => {},
            sendTextMessage: text => { spoken.push(readVoiceHostText(text).text); },
            ...(delivery === 'announcement' ? { announceAssistantText: (text: string) => { spoken.push(text); } } : {}),
        }) }]);
    setVoiceSessionSnapshot(snapshot);
    voiceHooks.onAgentRequest(address, 'permission-unnamed', 'permission', 'Bash', {});
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toContain('permission');
    expect(spoken[0]).not.toContain(dictated);

    const authored = 'Second notes: KEEP This Name';
    publish({ ...session, metadata: { ...session.metadata!, summary: { text: authored, updatedAt: 2 } } });
    spoken.length = 0;
    voiceHooks.onAgentRequest(address, 'permission-named', 'permission', 'Bash', {});
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toContain(authored);
});

it.each(['off', 'local_conversation'])('does no context work for message/ready/request arrivals without a sink (%s), then delivers to a live sink', (providerId) => {
    const address = { serverId: 'voice-cost-home', sessionId: 'voice-cost-session' };
    const session = createSessionFixture({ id: address.sessionId, serverId: address.serverId });
    const voice = voiceSettings.voiceSettingsParse({ providerId });
    storage.setState({ settings: { ...original.settings, voice }, sessions: { [session.id]: session } });
    registerVoiceAdapters([createLocalConversationVoiceAdapter()]);
    const parse = vi.spyOn(voiceSettings, 'voiceSettingsParse');
    const scan = vi.spyOn(voiceSessionBindingStore.getState(), 'readPersistedBindings');
    const ready = vi.spyOn(formatters, 'formatReadyEvent');
    const text = vi.spyOn(formatters, 'formatNewMessages');
    let hookScans = 0;
    // Retained-binding publication also serves non-Voice surfaces. Count only
    // the event hooks' additional work after that independent publication.
    for (let arrival = 0; arrival < 32; arrival++) {
        storage.setState({ sessions: { ...storage.getState().sessions } });
        const scansBeforeHooks = scan.mock.calls.length;
        voiceHooks.onMessages(address, []);
        voiceHooks.onReady(address, []);
        voiceHooks.onAgentRequest(address, `request-${arrival}`, 'permission', 'Read', {});
        hookScans += scan.mock.calls.length - scansBeforeHooks;
    }
    expect({ parses: parse.mock.calls.length, scans: hookScans,
        readyFormats: ready.mock.calls.length, textFormats: text.mock.calls.length })
        .toEqual({ parses: 0, scans: 0, readyFormats: 0, textFormats: 0 });

    const delivered: string[] = [];
    let channelReads = 0;
    let contextScope: VoiceHostAuthoredContextScope = 'current_ui_only';
    const snapshot = { adapterId: 'cost.transport', sessionId: 'control', status: 'connected' as const, mode: 'listening' as const, canStop: true };
    // Synthetic provider transport; policy, settings, binding and formatting stay real.
    const adapter: VoiceAdapterController = { id: snapshot.adapterId, engineKind: 'realtime',
        start: async () => {}, stop: async () => {}, toggle: async () => {}, interrupt: async () => {},
        setMuted: async () => {}, sendContextUpdate: () => {}, getSnapshot: () => snapshot,
        subscribe: () => () => {}, resolveContextChannel: () => { channelReads++;
            return { hostAuthoredContext: contextScope, sendContextualUpdate: text => { delivered.push(text); },
                sendTextMessage: text => { delivered.push(readVoiceHostText(text).text); } }; } };
    registerVoiceAdapters([adapter]);
    setVoiceSessionSnapshot(snapshot);
    useVoiceTargetStore.getState().setPrimaryActionSessionAddress(address);
    const messages: Message[] = [{ kind: 'user-text', id: 'user', localId: null, createdAt: 1, text: 'New work' }];
    voiceHooks.onMessages(address, messages);
    voiceHooks.onReady(address, []);
    voiceHooks.onAgentRequest(address, 'withheld-request', 'permission', 'Read', {});
    expect(delivered).toEqual([]);
    expect(parse).not.toHaveBeenCalled();
    expect(channelReads).toBe(3);
    contextScope = 'session_context';
    channelReads = 0;
    voiceHooks.onMessages(address, messages);
    expect(channelReads).toBe(1);
    expect(delivered.length).toBeGreaterThan(0);
    const messageUpdates = delivered.length;
    voiceHooks.onReady(address, []);
    expect(channelReads).toBe(2);
    expect(delivered.length).toBeGreaterThan(messageUpdates);
    const readyUpdates = delivered.length;
    voiceHooks.onAgentRequest(address, 'active-request', 'permission', 'Read', {});
    expect(channelReads).toBe(3);
    expect(delivered.length).toBeGreaterThan(readyUpdates);
    expect(ready).toHaveBeenCalledTimes(1);
});
