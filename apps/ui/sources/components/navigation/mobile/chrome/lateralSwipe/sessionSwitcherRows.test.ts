import { describe, expect, it } from 'vitest';

import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { t } from '@/text';
import { readSessionSwitcherRows } from './sessionSwitcherRows';

describe('switcher rows for open tabs that are not sessions', () => {
    const read = (context: string | null, unavailable: boolean) => readSessionSwitcherRows({
        entries: [{ key: 'tab:t1', section: 'openTabs', sessionKey: null, tabId: 't1' }],
        state: {},
        addressByKey: new Map(),
        tabsById: new Map([['t1', { tabId: 't1', title: 'Appearance', icon: 'palette', unavailable, session: null, context }]]),
        draftScope: null,
        nowMs: 0,
    });

    it('gives the tab its one line from its owner, so a card or row is never just a name', () => {
        expect(read('Settings', false)[0]?.status).toEqual({ text: 'Settings', tone: 'quiet' });
        expect(read('Not available on this phone', true)[0]?.status).toEqual({ text: 'Not available on this phone', tone: 'offline' });
        expect(read(null, false)[0]?.status).toBeNull();
    });
});

describe('Session switcher Agent presentation', () => {
    it.each(['codex', null])('uses layout-v1 public presentation %s instead of owner runtime identity', (agentId) => {
        const session = createSessionFixture({ id: 'switcher-session', serverId: 'home', metadataLayoutVersion: 1,
            metadata: { v: 1, ...(agentId ? { agentPresentation: { agentId } } : {}) } as never,
            ownerMetadataView: { path: '/repo', host: 'home', flavor: 'claude' } });
        const rows = readSessionSwitcherRows({
            entries: [{ key: 'row', section: 'openTabs', sessionKey: 'session-key', tabId: null }],
            state: { sessions: { [session.id]: session } },
            addressByKey: new Map([['session-key', { sessionId: session.id, serverId: 'home' }]]),
            tabsById: new Map(), draftScope: null, nowMs: 0,
        });
        expect(rows[0]?.agentId).toBe(agentId);
    });

    it.each([
        [null, 'message.provenanceSession'],
        ['encrypted_content_unavailable', 'session.access.lockedTitleFallback'],
    ] as const)('uses the Session title for content availability %s before it opens', (availability, titleKey) => {
        const session = createSessionFixture({ id: 'switcher-session', serverId: 'home', encryptionMode: 'e2ee',
            encryptedContentAvailability: availability, metadata: null });
        const rows = readSessionSwitcherRows({
            entries: [{ key: 'row', section: 'openTabs', sessionKey: 'session-key', tabId: null }],
            state: { sessions: { [session.id]: session } },
            addressByKey: new Map([['session-key', { sessionId: session.id, serverId: 'home' }]]),
            tabsById: new Map(), draftScope: null, nowMs: 0,
        });
        expect(rows[0]?.title).toBe(t(titleKey));
    });

    it('excerpts a message as it was shown, not as the Agent received it', () => {
        const session = createSessionFixture({ id: 'switcher-session', serverId: 'home' });
        const answer = { kind: 'user-text' as const, id: 'answer', localId: null, createdAt: 1,
            text: '{"requestId":"request-1","answers":{"plan":["fix"]}}', displayText: 'How should I go on?\nFix total() too' };
        const rows = readSessionSwitcherRows({
            entries: [{ key: 'row', section: 'openTabs', sessionKey: 'session-key', tabId: null }],
            state: { sessions: { [session.id]: session },
                sessionMessages: { [session.id]: { messageIdsOldestFirst: ['answer'], messagesById: { answer } } } } as never,
            addressByKey: new Map([['session-key', { sessionId: session.id, serverId: 'home' }]]),
            tabsById: new Map(), draftScope: null, nowMs: 0,
        });
        expect(rows[0]?.excerpt).toBe('How should I go on? Fix total() too');
    });
});
