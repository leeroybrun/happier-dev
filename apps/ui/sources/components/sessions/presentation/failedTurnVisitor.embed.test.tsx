import { afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
    // The boot context is immutable. Start a real frame realm before any runtime imports.
    vi.resetModules();
    vi.stubGlobal('window', { location: new URL('https://app.example.test/embed/s1'), addEventListener() {}, removeEventListener() {} });
});
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());

import { normalizeRawMessage } from '@happier-dev/session-core/raw';
import type { AgentTextMessage } from '@happier-dev/session-core/messages';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type { PendingMessage } from '@/sync/domains/state/storageTypes';
import { renderScreen, standardCleanup } from '@/dev/testkit';
import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';

installDisconnectedServerSocketBoundary();
await loadSyncSingletonForTests();
const { storage } = await import('@/sync/domains/state/storageStore');
const { TranscriptFailureNotice } = await import('../transcript/events/TranscriptEventRow');
const { readRuntimeIssueMessageMeta } = await import('../transcript/events/runtimeIssueMessage');
const { resolveTranscriptMessageDisplayText } = await import('../transcript/messageDisplayText');
const { describeSessionLastTurnFailure } = await import('./sessionRuntimeIssuePresentation');
const { buildChatListItemsCached } = await import('../chatListItems');
const { buildTranscriptTurnsCached } = await import('../transcript/turnGrouping/buildTranscriptTurns');
const previous = storage.getState();

const OWNER_WORDS = 'Acme Models on studio-mac refused owner@example.test in /srv/private';
const OWNER_FACTS = /Acme|studio-mac|owner@|\/srv|acme|provider|account|plan|codex|cloud-1/i;
const base = { v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', occurredAt: 1_000, agentId: 'codex',
    agentTurnId: 'turn-1', sanitizedPreview: OWNER_WORDS } as const;
const cause = { phase: 'turn', failureReason: 'unknown', providerErrorMessage: OWNER_WORDS, requestId: 'acme-request' } as const;
const issues = {
    unexplained: { ...base, code: 'codex_app_server_turn_failed', failureCause: cause },
    usageLimit: { ...base, code: 'usage_limit', source: 'usage_limit', usageLimit: { v: 1, resetAtMs: 9_000, retryAfterMs: null, quotaScope: 'account',
        recoverability: 'wait', planType: 'acme-pro' } },
    rateLimit: { ...base, code: 'codex_app_server_turn_failed', failureCause: { ...cause, failureReason: 'rate_limit', httpStatus: 429 } },
    billing: { ...base, code: 'claude_billing_error', failureCause: { ...cause, httpStatus: 402 } },
    signIn: { ...base, code: 'agent_signed_out', source: 'auth_error' },
    providerGone: { ...base, code: 'provider_endpoint_unreachable' },
    computer: { ...base, code: 'agent_startup_failed', failureCause: { ...cause, phase: 'client_start' } },
    notAccepted: { ...base, code: 'codex_input_rejected', inputRejected: true, failureCause: cause },
    lostHost: { ...base, code: 'session_host_lost' },
} satisfies Record<string, SessionRuntimeIssueV1>;
const AGAIN = 'The answer failed. You can write again.';
const LATER = 'The answer failed. Try again later.';

describe('a failed turn in a visitor\'s frame', () => {
    afterEach(() => { standardCleanup(); storage.setState(previous, true); });

    it.each([
        ['unexplained', AGAIN], ['usageLimit', LATER], ['rateLimit', LATER], ['billing', LATER], ['signIn', LATER],
        ['providerGone', LATER], ['computer', LATER],
        ['notAccepted', 'This message was not accepted. Change it, then send again.'],
        ['lostHost', 'This answer was cut off because the session stopped unexpectedly.'],
    ] as const)('says that it failed and whether writing again can help, in the row and the status line (%s)', async (kind, words) => {
        const row: AgentTextMessage = { kind: 'agent-text', id: 'a', localId: null, createdAt: 1, text: `codex turn failed: ${OWNER_WORDS}`,
            meta: { source: 'runtime', runtimeIssueV1: issues[kind] } };
        expect(resolveTranscriptMessageDisplayText(row).text).toBe(words);
        const screen = await renderScreen(<TranscriptFailureNotice text={words} issue={readRuntimeIssueMessageMeta(row.meta)} agentText={row.text} />);
        expect(screen.findByTestId('transcript-event-runtime-issue-details-toggle')).toBeNull();
        expect(screen.getTextContent()).not.toMatch(OWNER_FACTS);

        storage.getState().applySessions([{ ...createSessionFixture({ id: 's1' }), latestTurnStatus: 'failed', lastRuntimeIssue: issues[kind],
            sessionTurns: { v: 1, sessionId: 's1', updatedAt: 1, turns: [{ turnId: 'turn-1', status: 'failed', startedAt: 1, updatedAt: 2, terminalAt: 2,
                lastRuntimeIssue: issues[kind] }] } as never }]);
        const session = storage.getState().sessions.s1!;
        expect(describeSessionLastTurnFailure(session.lastRuntimeIssue)).toContain(words.replace(/\.$/, ''));
        // Header, notices, usage card and turn marks all read these two.
        expect(JSON.stringify([session.lastRuntimeIssue, session.sessionTurns])).not.toMatch(OWNER_FACTS);
        expect(session.lastRuntimeIssue).toMatchObject({ occurredAt: 1_000, agentTurnId: 'turn-1' });
        // "Send again" finds its turn by the same code.
        expect(session.sessionTurns?.turns[0]?.lastRuntimeIssue?.code).toBe(readRuntimeIssueMessageMeta(row.meta)?.code);
    });

    it.each(Object.keys(issues) as (keyof typeof issues)[])('takes a failure that Home already reduced as it is (%s)', kind => {
        const reduced = readRuntimeIssueMessageMeta({ source: 'runtime', runtimeIssueV1: issues[kind] })!;
        const stored = normalizeRawMessage('a', 'a', 1, { role: 'agent', content: { type: 'acp', agentId: 'codex', data: { type: 'message', message: 'x' } },
            meta: { source: 'runtime', runtimeIssueV1: reduced } });
        expect(readRuntimeIssueMessageMeta(stored?.meta)).toEqual(reduced);
        const words = (issue: SessionRuntimeIssueV1) => resolveTranscriptMessageDisplayText({ kind: 'agent-text', id: 'a', localId: null, createdAt: 1,
            text: 'x', meta: { source: 'runtime', runtimeIssueV1: issue } }).text;
        expect(words(reduced)).toBe(words(issues[kind]));
        storage.getState().applySessions([{ ...createSessionFixture({ id: 's1' }), latestTurnStatus: 'failed', lastRuntimeIssue: reduced }]);
        expect(storage.getState().sessions.s1?.lastRuntimeIssue).toEqual(reduced);
    });

    it('reads an older failure row, which has only a code, as a failed answer', () => {
        expect(resolveTranscriptMessageDisplayText({ kind: 'agent-text', id: 'a', localId: null, createdAt: 1, text: `codex turn failed: ${OWNER_WORDS}`,
            meta: { source: 'runtime', runtimeIssueCode: 'provider_error' } }).text).toBe(AGAIN);
    });

    it('shows the owner-repair queue state for the matching input and keeps a separate input rejection visible', () => {
        const rejection = (id: string, localId: string, seq: number): AgentTextMessage => ({
            kind: 'agent-text', id, localId: `${localId}:runtime_issue`, createdAt: seq, seq, text: id,
            meta: { source: 'runtime', runtimeIssueV1: issues.notAccepted },
        });
        const messagesById = { earlier: rejection('earlier', 'other-input', 1), latest: rejection('latest', 'waiting-input', 2) };
        const messageIdsOldestFirst = Object.keys(messagesById);
        const waiting: PendingMessage = {
            id: 'pending', localId: 'waiting-input', createdAt: 2, updatedAt: 2, text: 'Please continue',
            source: 'server_pending', rawRecord: {}, pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'runtime_config_blocked',
        };
        const input = { messagesById, messageIdsOldestFirst, pendingMessages: [] };
        const linear = buildChatListItemsCached({ ...input, cache: null });
        const updated = buildChatListItemsCached({ ...input, cache: linear.cache, pendingMessages: [waiting] });
        expect(updated.items.map(item => item.kind === 'message' ? item.messageId : item.kind)).toEqual(['earlier', 'pending-queue']);

        const grouping = { ...input, groupToolCalls: true, toolCallsGroupStrategy: 'consecutive_tools' as const };
        const grouped = buildTranscriptTurnsCached({ ...grouping, cache: null });
        const waitingTurns = buildTranscriptTurnsCached({ ...grouping, cache: grouped, pendingMessages: [waiting] });
        expect(waitingTurns.messageIdsOldestFirst).toEqual(['earlier']);
    });

    it('keeps what the Agent itself wrote', () => {
        expect(resolveTranscriptMessageDisplayText({ kind: 'agent-text', id: 'a', localId: null, createdAt: 1, text: OWNER_WORDS }).text).toBe(OWNER_WORDS);
    });
});
