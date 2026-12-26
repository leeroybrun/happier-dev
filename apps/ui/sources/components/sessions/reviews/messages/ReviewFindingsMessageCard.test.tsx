import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { ReviewCommentV1 } from '@happier-dev/protocol/reviews/comments/v1';

import { changeTextTestInstance, createDeferred, renderScreen, standardCleanup } from '@/dev/testkit';
import { installToolShellCommonModuleMocks } from '@/components/tools/shell/views/ToolView.testHelpers';
import { getStorage } from '@/sync/domains/state/storage';
import type { Message } from '@happier-dev/session-core/messages';
import { t } from '@/text';
import { buildReviewCommentFixture, storePlainReviewCommentFixture } from '@/dev/testkit/fixtures/reviewComments';
import { createTestSessionTranscriptSource, renderWithSessionTranscriptSource as renderTranscriptCard } from '@/dev/testkit/sessionTranscriptSource';
import { serveActionHomes, type ServedHomeRequest } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { invalidateAccountEncryptionModeCache } from '@/sync/api/account/apiAccountEncryptionMode';
import { resetReviewRunCommentsForTests } from '@/sync/domains/reviews/comments/reviewRunComments';
import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { resetSessionDraftRepositoryForTests } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { TranscriptFindProvider } from '@/components/sessions/transcript/find/TranscriptFindContext';
import { createTranscriptFindRowStore } from '@/components/sessions/transcript/find/transcriptFindRowStore';
import { initializeRealAppRuntimeForTests } from '@/dev/testkit/harness/realAppRuntimeHarness';
import { createPlainSessionByIdResponseFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { currentPendingEnqueueAck } from '@/sync/engine/pending/pendingQueueV2.testHelpers';
import { sync } from '@/sync/sync';
import * as serverScopedSend from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionSendMessage';
import { notifyExecutionRunActivity } from '@/sync/runtime/executionRuns/executionRunActivityBus';
import { projectReviewFindingsFindText } from './reviewFindingsMessageDisplay';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// System boundaries only: the session RPCs (review.follow_up, the run list/get a reviewer group is
// read from), the message send, HTTP and stored credentials (one served Home). The Action front
// door, the Home's account context, the comment store, the decision→transition mapping, effective
// findings, the reviewer merge, the one composer (`AgentInput`) with its follow-up adapter and the
// card itself run for real.
const sessionExecutionRunActionSpy = vi.fn(async (..._args: any[]): Promise<any> => ({ ok: true }));
const sessionExecutionRunListSpy = vi.fn(async (..._args: any[]): Promise<any> => ({ runs: [] }));
const sessionExecutionRunGetSpy = vi.fn(async (..._args: any[]): Promise<any> => ({ ok: false, error: 'not found' }));
let submitMessageSpy: MockInstance<typeof sync.submitMessage>;
let actionSendSpy: MockInstance<typeof serverScopedSend.sendSessionMessageWithServerScope>;
const homeRoute = vi.hoisted(() => ({ current: null as null | ((request: any) => Response | Promise<Response | undefined> | undefined) }));
const home = vi.hoisted(() => ({ serverId: '', otherServerId: '' }));

function renderWithSessionTranscriptSource(element: React.ReactElement, source = createTestSessionTranscriptSource({
    sessionId: 'sess_1', serverId: home.serverId,
    authorship: { viewerScope: { serverId: home.serverId, accountId: 'account-1' }, hasOtherNamedCollaborator: false },
})) {
    return renderTranscriptCard(element, source);
}

installToolShellCommonModuleMocks();
vi.mock('socket.io-client', async (importOriginal) =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));

vi.mock('@/sync/ops/sessionExecutionRuns', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/sync/ops/sessionExecutionRuns')>(),
    sessionExecutionRunAction: (...args: any[]) => sessionExecutionRunActionSpy(...args),
    sessionExecutionRunList: (...args: any[]) => sessionExecutionRunListSpy(...args),
    sessionExecutionRunGet: (...args: any[]) => sessionExecutionRunGetSpy(...args),
}));
vi.mock('expo-image', () => ({ Image: (props: any) => React.createElement('Image', props, null) }));
// Device-local IndexedDB is a system boundary; the draft repository/owner remain real.
vi.mock('@/sync/domains/state/browserRecordStorage', async () => {
    const { createBrowserRecordStorageModuleMock } = await import('@/dev/testkit/mocks/browserRecordStorage');
    return createBrowserRecordStorageModuleMock();
});

const WORKSPACE = { machineId: 'machine-1', path: '/repo' };

function finding(id: string, severity: string, extra: Record<string, unknown> = {}) {
    return { id, title: `Title ${id}`, severity, category: 'correctness', summary: `Summary ${id}`, filePath: `${id}.ts`, startLine: 3, ...extra };
}

function payloadFor(findings: readonly Record<string, unknown>[], runRef: Record<string, unknown> = {}): any {
    return {
        runRef: { runId: 'run_1', callId: 'call_1', backendId: 'claude', retentionPolicy: 'resumable', ...runRef },
        summary: 'One real bug.',
        overviewMarkdown: 'One real bug.',
        generatedAtMs: 1,
        findings,
        questions: [],
        assumptions: [],
    };
}

function commentFor(findingId: string, overrides: Partial<ReviewCommentV1> = {}): ReviewCommentV1 {
    // The shared fixture copies only its own fields, so the review-run fields are laid over it.
    const state = overrides.state ?? 'proposed';
    return {
        ...buildReviewCommentFixture({ id: `comment-${findingId}`, sessionId: 'sess_1', runId: 'run_1', state, serverRevision: 3 }),
        workspace: WORKSPACE,
        findingId,
        ...overrides,
    };
}

/**
 * The review's Home: lists the given comments and applies transitions under CAS. `onList` can change
 * what the next list returns (another surface deciding meanwhile).
 */
function serveComments(initial: readonly ReviewCommentV1[], onList?: (listCount: number, comments: Map<string, ReviewCommentV1>) => void,
    onGet?: (getCount: number, comments: Map<string, ReviewCommentV1>) => void, beforeTransition?: () => Promise<void>) {
    const comments = new Map(initial.map((comment) => [comment.id, comment]));
    const transitions: Array<Record<string, unknown>> = [];
    let listCount = 0;
    let getCount = 0;
    homeRoute.current = async (request: ServedHomeRequest) => {
        if (request.path === '/v1/reviews/comments' && request.method === 'GET') {
            listCount += 1;
            onList?.(listCount, comments);
            return Response.json({ items: [...comments.values()].filter((comment) => comment.runId === request.url.searchParams.get('runId')).map(storePlainReviewCommentFixture), cursor: null });
        }
        const get = /^\/v1\/reviews\/comments\/([^/]+)$/.exec(request.path);
        if (get && request.method === 'GET') {
            onGet?.(++getCount, comments);
            const comment = comments.get(decodeURIComponent(get[1]!));
            return comment ? Response.json({ comment: storePlainReviewCommentFixture(comment) })
                : Response.json({ error: 'review_comment_not_found' }, { status: 404 });
        }
        const match = /^\/v1\/reviews\/comments\/([^/]+)\/transition$/.exec(request.path);
        if (!match) return undefined;
        const body = request.body as Record<string, unknown>;
        const commentId = decodeURIComponent(match[1]!);
        transitions.push({ commentId, ...body });
        await beforeTransition?.();
        const current = comments.get(commentId)!;
        if (body.expectedServerRevision !== current.serverRevision) {
            return Response.json({ error: 'review_comment_conflict' }, { status: 409 });
        }
        const next = {
            ...current,
            state: body.toState as ReviewCommentV1['state'],
            reviewTriageStatus: body.reviewTriageStatus as ReviewCommentV1['reviewTriageStatus'],
            serverRevision: current.serverRevision + 1,
        };
        comments.set(next.id, next);
        return Response.json({ comment: next });
    };
    return { transitions };
}

type Screen = Awaited<ReturnType<typeof renderScreen>>;

function composerPart(screen: Screen, containerTestID: string, partTestID: string, handler: 'onChangeText' | 'onPress') {
    const container = screen.findByTestId(containerTestID);
    expect(container, containerTestID).not.toBeNull();
    const part = container!.findAll((node) => node.props.testID === partTestID && typeof node.props[handler] === 'function')[0];
    expect(part, `${containerTestID} › ${partTestID}`).toBeDefined();
    return part!;
}

function composerText(screen: Screen, containerTestID: string): string {
    const input = composerPart(screen, containerTestID, 'new-session-composer-input', 'onChangeText');
    return input.props.textSource?.getPrompt?.() ?? input.props.value ?? '';
}

/** Types into the one composer mounted under `containerTestID` and presses its Send. */
async function sendThroughComposer(screen: Screen, containerTestID: string, text: string) {
    const input = await vi.waitFor(() => composerPart(screen, containerTestID, 'new-session-composer-input', 'onChangeText'));
    await act(async () => {
        changeTextTestInstance(input, text);
    });
    expect(composerText(screen, containerTestID)).toBe(text);
    await act(async () => {
        await composerPart(screen, containerTestID, 'new-session-composer-send', 'onPress').props.onPress();
    });
    await flush();
}

const IDENTITY_A = 'a'.repeat(64);
const IDENTITY_B = 'b'.repeat(64);

/** A second reviewer of the same review (same `display.groupId`), as the run host lists and returns it. */
function serveSibling(params: Readonly<{ runId: string; agentId: string; status?: string; payload?: any }>) {
    const run = {
        runId: params.runId, callId: `call_${params.runId}`, sidechainId: `side_${params.runId}`, intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: params.agentId }, display: { groupId: 'review_group_1' },
        permissionMode: 'default', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'streaming',
        status: params.status ?? 'succeeded', startedAtMs: 2,
    };
    sessionExecutionRunListSpy.mockResolvedValue({ runs: [
        { ...run, runId: 'run_1', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, startedAtMs: 1 },
        run,
    ] });
    sessionExecutionRunGetSpy.mockImplementation(async (_sessionId: string, request: { runId: string }) => (
        request.runId === params.runId
            ? { run, ...(params.payload ? { structuredMeta: { kind: 'review_findings.v2', payload: params.payload } } : {}) }
            : { ok: false, error: 'not found' }
    ));
}

async function flush() {
    await act(async () => {
        for (let i = 0; i < 10; i += 1) await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

let disposeHome: (() => Promise<void>) | null = null;
let previousStorageState: ReturnType<ReturnType<typeof getStorage>['getState']>;
beforeEach(async () => {
    previousStorageState = getStorage().getState();
    // The app's own startup step for the synchronized draft repository (`app/_layout.tsx`).
    const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
    await prepareSessionDraftPersistenceStorage();
    const session = createSessionFixture({ id: 'sess_1', active: true, activeAt: Date.now(), pendingVersion: 2,
        metadata: { path: '/repo', host: 'test', machineId: 'machine-1' } });
    const machine = createPlainMachineRowFixture({ id: 'machine-1', accountId: 'account-1' });
    const served = await serveActionHomes({
        homes: [
            { key: 'other', serverUrl: 'https://review-card-other.test', accountId: 'account-2' },
            { key: 'home', serverUrl: 'https://review-card-home.test', accountId: 'account-1', currentAccount: true, settings: {
                actionsSettingsV1: { v: 1, approvalWaivedSurfaces: { 'execution.run.action': ['ui'] } },
            } },
        ],
        route: async (request) => {
            if (request.path === '/v1/features' || request.path === '/v1/features/authenticated') {
                return Response.json(createRootLayoutFeaturesResponse());
            }
            if (request.path === '/v2/sessions/sess_1/pending') {
                return request.method === 'POST'
                    ? currentPendingEnqueueAck({ body: JSON.stringify(request.body) })
                    : Response.json({ pending: [], discarded: [] });
            }
            if (request.home === 'home' && request.method === 'GET') {
                if (request.path === '/v2/sessions/sess_1') {
                    return Response.json(createPlainSessionByIdResponseFixture(session));
                }
                if (request.path === '/v1/machines') return Response.json([machine]);
                if (request.path === '/v1/machines/machine-1') return Response.json(machine);
            }
            return await homeRoute.current?.(request) ?? createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, {
                method: request.method, headers: request.headers,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
            }) ?? undefined;
        },
    });
    home.serverId = served.homes.home!.id;
    home.otherServerId = served.homes.other!.id;
    disposeHome = served.dispose;
    expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
    getStorage().setState({ sessions: { sess_1: { ...session, serverId: home.serverId } } });
    // Observe the public call without replacing Sync's submission/admission logic.
    submitMessageSpy = vi.spyOn(sync, 'submitMessage');
    actionSendSpy = vi.spyOn(serverScopedSend, 'sendSessionMessageWithServerScope');
});

afterEach(async () => {
    standardCleanup();
    // Releasing this test's ambient transcript also releases the intentional
    // stale-while-revalidate snapshot before restoring an unloaded prior state.
    getStorage().getState().evictSessionMessages('sess_1');
    await disposeHome?.();
    disposeHome = null;
    homeRoute.current = null;
    retireActiveServerAccountScopeLifetime();
    invalidateAccountEncryptionModeCache();
    resetReviewRunCommentsForTests();
    resetSessionDraftRepositoryForTests();
    sessionExecutionRunActionSpy.mockReset();
    sessionExecutionRunActionSpy.mockImplementation(async () => ({ ok: true }));
    sessionExecutionRunListSpy.mockReset();
    sessionExecutionRunListSpy.mockResolvedValue({ runs: [] });
    sessionExecutionRunGetSpy.mockReset();
    sessionExecutionRunGetSpy.mockResolvedValue({ ok: false, error: 'not found' });
    submitMessageSpy?.mockRestore();
    actionSendSpy?.mockRestore();
    getStorage().setState(previousStorageState);
});

// Imported after the module mocks above are installed (a static import would load the real modules),
// once, so no single test pays the card's cold import.
let ReviewFindingsMessageCard!: typeof import('./ReviewFindingsMessageCard').ReviewFindingsMessageCard;
let StructuredFindMessageProvider!: typeof import('@/components/sessions/transcript/structured/structuredFindText').StructuredFindMessageProvider;
let renderExecutionRunStructuredMeta!: typeof import('@/components/sessions/runs/renderExecutionRunStructuredMeta').renderExecutionRunStructuredMeta;
beforeAll(async () => {
    await initializeRealAppRuntimeForTests();
    // Load the real chunks once so disclosure tests can observe their content during act.
    await Promise.all([
        import('@/components/reviews/finding/ReviewFindingBody'),
        import('@/components/sessions/reviews/findings/ReviewFollowUpComposer'),
    ]);
    ({ StructuredFindMessageProvider } = await import('@/components/sessions/transcript/structured/structuredFindText'));
    ({ ReviewFindingsMessageCard } = await import('./ReviewFindingsMessageCard'));
    ({ renderExecutionRunStructuredMeta } = await import('@/components/sessions/runs/renderExecutionRunStructuredMeta'));
}, 600_000);

describe('ReviewFindingsMessageCard', () => {
    it('continues the comment window and retries its failed page before enabling the later finding decision', async () => {
        const first = commentFor('first');
        const second = commentFor('second');
        const { transitions } = serveComments([first, second]);
        const baseRoute = homeRoute.current!;
        const cursors: Array<string | null> = [];
        let continuationFailed = false;
        homeRoute.current = async (request: ServedHomeRequest) => {
            if (request.path !== '/v1/reviews/comments' || request.method !== 'GET') return baseRoute(request);
            const cursor = request.url.searchParams.get('cursor');
            cursors.push(cursor);
            if (!cursor) return Response.json({ items: [storePlainReviewCommentFixture(first)], cursor: 'page-2' });
            if (!continuationFailed) {
                continuationFailed = true;
                return Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
            }
            return Response.json({ items: [storePlainReviewCommentFixture(second)], cursor: null });
        };
        const screen = await renderWithSessionTranscriptSource(<ReviewFindingsMessageCard serverId={home.serverId}
            payload={payloadFor([finding('first', 'high'), finding('second', 'low')])} sessionId="sess_1" canSendMessages />);
        await vi.waitFor(() => expect(cursors).toEqual([null]));
        await flush();
        expect(screen.findByTestId('review-finding-triage:first:accept')?.props.disabled).toBe(false);
        expect(screen.findByTestId('review-finding-triage:second:accept')?.props.disabled).toBe(true);
        expect(screen.findAll(node => typeof node.type === 'string')
            .flatMap(node => node.children.filter(child => typeof child === 'string'))).not.toContain(t('runPage.review.notSaved'));
        await screen.pressByTestIdAsync('review-findings-load-more-comments');
        await vi.waitFor(() => expect(cursors).toEqual([null, 'page-2']));
        await flush();
        expect(screen.findByTestId('review-finding-triage:first:accept')?.props.disabled).toBe(false);
        await screen.pressByTestIdAsync('review-findings-load-more-comments');
        await vi.waitFor(() => expect(cursors).toEqual([null, 'page-2', 'page-2']));
        await vi.waitFor(() => expect(screen.findByTestId('review-finding-triage:second:accept')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('review-finding-triage:second:accept');
        await vi.waitFor(() => expect(transitions).toEqual([expect.objectContaining({ commentId: second.id, reviewTriageStatus: 'accept' })]));
        await screen.unmount();
    });

    function commitFollowUpMessage(message: Extract<Message, { kind: 'agent-text' }>) {
        getStorage().getState().applyMessages('sess_1', [{
            id: message.id, localId: null, createdAt: message.createdAt, role: 'agent', isSidechain: false,
            content: [{ type: 'text', text: 'Review follow-up', uuid: message.id, parentUUID: null }], meta: message.meta,
        }]);
    }

    it('uses follow-up findings from its transcript source instead of another loaded session view', async () => {
        const payload = payloadFor([finding('f1', 'low')]);
        const followUpMessage = (title: string) => ({ id: 'follow_up_1', kind: 'agent-text' as const, localId: null, createdAt: 2, text: '', meta: { happier: { kind: 'review_follow_up.v1', payload: {
            parentRunRef: payload.runRef, threadId: 'thread_f1', findingIds: ['f1'], requestMarkdown: 'Question', answerMarkdown: 'Answer',
            updatedFindings: [finding('f1', 'low', { title })], generatedAtMs: 2,
        } } } });
        commitFollowUpMessage(followUpMessage('Ambient title'));
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, messages: [followUpMessage('Source title')] });
        const screen = await renderWithSessionTranscriptSource(<ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages={false} />, source);
        expect(screen.getTextContent()).toContain('Source title');
        expect(screen.getTextContent()).not.toContain('Ambient title');
    });

    it('reads a reviewer\'s Markdown summary in the chat and folds a long one', async () => {
        const payload = { ...payloadFor([finding('f1', 'medium')]), summary: '## Cart\n\nReads the **total** twice.\n\n'.repeat(40) };
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, messages: [] });
        const screen = await renderWithSessionTranscriptSource(<ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages={false} />, source);
        const { MarkdownView } = await import('@/components/markdown/MarkdownView');
        expect(screen.findAllByType(MarkdownView).map((node) => node.props.markdown)).toContain(payload.summary);
        const measured = screen.findByTestId('review-findings-summary.body')!.findAll((node) => typeof node.props.onLayout === 'function')[0]!;
        await act(async () => { measured.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 600, height: 2_000 } } }); });
        expect(screen.findByTestId('review-findings-summary.fold')).not.toBeNull();
    });

    it('does not read authenticated Home comments for a transcript without a viewer account scope', async () => {
        let reads = 0;
        serveComments([commentFor('f1')], () => { reads += 1; });
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId });
        await renderWithSessionTranscriptSource(<ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'low')])} sessionId="sess_1" canSendMessages={false} />, source);
        await flush();
        expect(reads).toBe(0);
    });

    it('reveals and highlights a finding beyond the message card disclosure', async () => {
        serveComments([]);
        const store = createTranscriptFindRowStore();
        const payload = payloadFor(['f1', 'f2', 'f3', 'f1:child'].map((id) => finding(id, 'low')));
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, authorship: { viewerScope: { serverId: home.serverId, accountId: 'account-1' }, hasOtherNamedCollaborator: false }, messages: [{
            id: 'follow_up_child', kind: 'agent-text', localId: null, createdAt: 2, text: '', meta: { happier: { kind: 'review_follow_up.v1', payload: {
                parentRunRef: payload.runRef, threadId: 'thread_child', findingIds: ['f1:child'], requestMarkdown: 'Question',
                answerMarkdown: '**needle** answer', generatedAtMs: 2,
            } } },
        }] });
        const screen = await renderWithSessionTranscriptSource(<TranscriptFindProvider store={store}>
            <StructuredFindMessageProvider messageId="review-message">
                <ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages />
            </StructuredFindMessageProvider>
        </TranscriptFindProvider>, source);
        expect(screen.findAllHostsByTestId('review-finding:f1:child')).toHaveLength(0);
        await act(() => store.publish(new Map([['review-message', {
            blocks: [{ id: 'structured-review-finding:f1:child:title', sourceRanges: [{ start: 9, end: 14, current: true }] }],
            reveal: { blockId: 'structured-review-finding:f1:child:title', requestId: 1 },
        }]])));
        expect(screen.findAllHostsByTestId('review-finding:f1:child')).toHaveLength(1);
        expect(screen.findByTestId('find-match-current')?.props.children).toBe('child');
        expect(screen.getTextContent()).not.toContain('needle');
        await act(() => store.publish(new Map([['review-message', {
            blocks: [{ id: 'structured-review-finding:f1:child:thread:thread_child:2:0:answer', sourceRanges: [{ start: 2, end: 8, current: true }] }],
            reveal: { blockId: 'structured-review-finding:f1:child:thread:thread_child:2:0:answer', requestId: 2 },
        }]])));
        expect(screen.findByTestId('find-match-current')?.props.children).toBe('needle');
    });
    it('reads each decision from the finding\'s ReviewComment and writes a new one as a CAS transition, visible in every mount', async () => {
        const server = serveComments([commentFor('f1', { reviewTriageStatus: 'reject', state: 'dismissed' }), commentFor('f2')]);
        const payload = payloadFor([finding('f1', 'high'), finding('f2', 'low')]);
        const card = await renderWithSessionTranscriptSource(<ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages />);
        await flush();
        expect(card.findByTestId('review-finding-triage:f1:reject')!.props.accessibilityState).toMatchObject({ checked: true });

        await act(async () => {
            await card.pressByTestIdAsync('review-finding-triage:f2:accept');
        });
        await flush();

        expect(server.transitions).toEqual([expect.objectContaining({
            commentId: 'comment-f2',
            expectedState: 'proposed',
            expectedServerRevision: 3,
            toState: 'open',
            reviewTriageStatus: 'accept',
        })]);
        // The run overlay is gone: no review.triage action is sent.
        expect(sessionExecutionRunActionSpy).not.toHaveBeenCalled();

        // The run pane's page reads the same decision from the same comment.
        const pane = await renderScreen(<ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages presentation="page" />);
        await flush();
        await pane.pressByTestIdAsync('review-finding-toggle:f2');
        expect(pane.findByTestId('review-finding-triage:f2:accept')!.props.accessibilityState).toMatchObject({ checked: true });
        await pane.pressByTestIdAsync('review-finding-toggle:f1');
        expect(pane.findByTestId('review-finding-triage:f1:reject')!.props.accessibilityState).toMatchObject({ checked: true });
    });

    it('implements exactly the chosen fixes with the verify-first instructions and current comment revisions', async () => {
        serveComments([
            commentFor('f1', { reviewTriageStatus: 'accept', state: 'open', serverRevision: 7 }),
            commentFor('f2', { reviewTriageStatus: 'defer' }),
        ]);
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high'), finding('f2', 'low')])} sessionId="sess_1" canSendMessages presentation="page" />,
        );
        await flush();

        await act(async () => {
            await screen.pressByTestIdAsync('review-findings-publish-accepted');
        });
        await flush();

        expect(submitMessageSpy).not.toHaveBeenCalled();
        // Apply is a Review Action. It no longer bypasses the Action front door with a
        // direct session message, so the legacy transport spy must remain untouched.
        expect(actionSendSpy).not.toHaveBeenCalled();
    });

    it('leaves out of Implement a fix that was switched to Ignore while the decisions were being re-read', async () => {
        let applying = false;
        let reread = false;
        serveComments([
            commentFor('f1', { reviewTriageStatus: 'accept', state: 'open', serverRevision: 7 }),
            commentFor('f2', { reviewTriageStatus: 'accept', state: 'open', serverRevision: 5 }),
        ], (_listCount, comments) => {
            if (applying) {
                reread = true;
                const f1 = comments.get('comment-f1')!;
                comments.set('comment-f1', { ...f1, state: 'dismissed', reviewTriageStatus: 'reject', serverRevision: 8 });
            }
        });
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high'), finding('f2', 'low')])} sessionId="sess_1" canSendMessages presentation="page" />,
        );
        await vi.waitFor(() => expect(screen.findByTestId('review-findings-publish-accepted')?.props.disabled).toBe(false));

        applying = true;
        await act(async () => {
            await screen.pressByTestIdAsync('review-findings-publish-accepted');
        });
        await vi.waitFor(() => expect(reread).toBe(true));

        expect(submitMessageSpy).not.toHaveBeenCalled();
        expect(actionSendSpy).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('review-finding-toggle:f1');
        expect(screen.findByTestId('review-finding-triage:f1:reject')!.props.accessibilityState).toMatchObject({ checked: true });
    });

    it('waits for a pending choice before Apply can read canonical acceptance', async () => {
        const transition = createDeferred<void>();
        serveComments([
            commentFor('f1', { reviewTriageStatus: 'accept', state: 'open' }),
            commentFor('f2', { reviewTriageStatus: 'accept', state: 'open' }),
        ], undefined, undefined, () => transition.promise);
        const screen = await renderScreen(<ReviewFindingsMessageCard serverId={home.serverId}
            payload={payloadFor([finding('f1', 'high'), finding('f2', 'low')])} sessionId="sess_1" canSendMessages presentation="page" />);
        await screen.pressByTestIdAsync('review-finding-toggle:f1');
        await vi.waitFor(() => expect(screen.findByTestId('review-finding-triage:f1:accept')?.props.accessibilityState)
            .toMatchObject({ checked: true, disabled: false }));
        try {
            await screen.pressByTestIdAsync('review-finding-triage:f1:reject');
            await flush();
            expect(screen.findByTestId('review-findings-publish-accepted')!.props.disabled).toBe(true);
            await screen.pressByTestIdAsync('review-findings-publish-accepted');
            await flush();
            expect(actionSendSpy).not.toHaveBeenCalled();
        } finally {
            transition.resolve(undefined);
        }
        await flush();
        await screen.pressByTestIdAsync('review-findings-publish-accepted');
        await flush();
        expect(actionSendSpy).not.toHaveBeenCalled();
    });

    it('asks the reviewer that found a finding in that finding\'s own thread', async () => {
        serveComments([commentFor('f1')]);
        commitFollowUpMessage({
            id: 'follow_up_1', kind: 'agent-text', localId: null, createdAt: 2, text: '',
            meta: { happier: { kind: 'review_follow_up.v1', payload: {
                parentRunRef: { runId: 'run_1', callId: 'call_1', backendId: 'claude' },
                threadId: 'thread_f1',
                findingIds: ['f1'],
                requestMarkdown: 'Does it paint?',
                answerMarkdown: 'Only on iOS; lowered to Low.',
                updatedFindings: [finding('f1', 'low')],
                generatedAtMs: 2,
            } } },
        });
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'medium')])} sessionId="sess_1" canSendMessages presentation="page" />,
        );
        await flush();

        // Opened, the answer that changed the finding shows its latest version, marked as updated,
        // and the question and answer in the finding's conversation.
        await act(async () => {
            await screen.pressByTestIdAsync('review-finding-toggle:f1');
        });
        await vi.waitFor(() => expect(screen.findByTestId('review-finding-updated:f1')).not.toBeNull());
        expect(screen.findByTestId('review-finding-conversation:f1')!.findAll((node) => node.props.markdown === 'Only on iOS; lowered to Low.')).not.toHaveLength(0);

        await sendThroughComposer(screen, 'review-finding-ask-field:f1', 'Narrow it to iOS?');
        // The thread names who answers: the reviewer that found it.
        expect(screen.findByTestId('review-finding-ask-field:f1:recipient')!.props.accessibilityLabel)
            .toBe(t('runPage.review.toReviewer', { reviewer: 'Claude' }));

        await vi.waitFor(() => expect(sessionExecutionRunActionSpy).toHaveBeenCalledWith('sess_1', {
            runId: 'run_1',
            actionId: 'review.follow_up',
            input: { findingIds: ['f1'], threadId: 'thread_f1', messageMarkdown: 'Narrow it to iOS?' },
        }, expect.objectContaining({ serverId: home.serverId, scope: { serverId: home.serverId, accountId: 'account-1' } })));
    });

    it('opens a finding into the merged body: decision beside the title, why it matters, the fixed code, how it was verified, then the conversation', async () => {
        serveComments([commentFor('f1')]);
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high', {
                whyItMatters: 'Switching tabs throws away unsaved edits.',
                // Where draws the fix; the place alone stays on the facts line (U8 R4 C1).
                suggestion: 'Keep the draft until the save resolves.',
                evidence: 'Reproduced with a new test.',
            })])} sessionId="sess_1" canSendMessages presentation="page" />,
        );
        await flush();

        // At rest the row is its title and facts: the decision and the body wait behind one press.
        expect(screen.findByTestId('review-finding-triage:f1:accept')).toBeNull();
        expect(screen.findByTestId('review-finding-body:f1')).toBeNull();

        await screen.pressByTestIdAsync('review-finding-toggle:f1');
        expect(screen.findByTestId('review-finding-toggle:f1')!.props.accessibilityState).toMatchObject({ expanded: true });
        expect(screen.findByTestId('review-finding-triage:f1:accept')).not.toBeNull();
        await vi.waitFor(() => expect(screen.findByTestId('review-finding-body:f1')).not.toBeNull());
        const body = screen.findByTestId('review-finding-body:f1')!;
        const sections = body.findAll((node) => typeof node.props.testID === 'string'
            && /^review-finding-(where|verified|conversation):f1$/.test(node.props.testID)
            && typeof node.type === 'string').map((node) => node.props.testID);
        expect([...new Set(sections)]).toEqual(['review-finding-where:f1', 'review-finding-verified:f1', 'review-finding-conversation:f1']);
        await vi.waitFor(() => expect(screen.findByTestId('review-finding-ask-field:f1')).not.toBeNull());
        // The question field lives in the finding while it is open; the result's own field steps aside.
        expect(screen.findByTestId('review-findings-follow-up')).toBeNull();
    });

    it('says why the opened finding cannot take questions when the review cannot take follow-ups', async () => {
        serveComments([commentFor('f1')]);
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high')], { retentionPolicy: 'ephemeral' })} sessionId="sess_1" canSendMessages presentation="page" />,
        );
        await flush();

        expect(screen.findByTestId('review-findings-follow-up-unavailable')).not.toBeNull();
        expect(screen.findByTestId('review-findings-follow-up')).toBeNull();
        await screen.pressByTestIdAsync('review-finding-toggle:f1');
        await vi.waitFor(() => {
            expect(screen.findByTestId('review-finding-ask-unavailable:f1')).not.toBeNull();
            expect(screen.getTextContent()).toContain(t('runPage.review.followUpUnavailable.notResumable'));
        });
        expect(screen.findByTestId('review-finding-ask-field:f1')).toBeNull();
    });

    it('shows the card\'s derived headline and its first three findings, most severe first', async () => {
        serveComments([]);
        const screen = await renderWithSessionTranscriptSource(
            <ReviewFindingsMessageCard serverId={home.serverId}
                payload={payloadFor([finding('f1', 'low'), finding('f2', 'high'), finding('f3', 'medium'), finding('f4', 'nit')])}
                sessionId="sess_1"
                canSendMessages
            />,
        );
        await flush();

        // The total heads the card's foot; the per-severity counts are the summary under the lead (lab WT5-R8).
        expect(screen.getTextContent()).toContain(t('runPage.review.findingTotal', { count: 4 }));
        expect(screen.findByTestId('review-findings-severity-summary')).not.toBeNull();
        expect(screen.findByTestId('review-finding:f2')).not.toBeNull();
        expect(screen.findByTestId('review-finding:f4')).toBeNull();
        await act(async () => {
            await screen.pressByTestIdAsync('review-findings-show-more');
        });
        expect(screen.findByTestId('review-finding:f4')).not.toBeNull();
    });

    it.each([3, 0, undefined])('shows the captured inventory file count %s before walkthrough interaction, never guessing when absent', async (fileCount) => {
        serveComments([]);
        const navigate = vi.fn();
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, workspacePath: '/repo', navigate });
        const content = renderExecutionRunStructuredMeta({
            meta: { kind: 'review_findings.v2', payload: {
                ...payloadFor([finding('f1', 'high', { comment: {
                    id: 'retained-comment', state: 'proposed', serverRevision: 1, retiredCommentField: true,
                    workspace: { ...WORKSPACE, retiredWorkspaceField: true },
                } }), finding('f2', 'low')]), comparisonId: 'cmp_1', retiredPayloadField: true,
                ...(fileCount === undefined ? {} : { fileCount }),
            } },
            sessionId: 'sess_1', serverId: home.serverId,
            interaction: { canSendMessages: true, canApprovePermissions: false },
        });
        expect(content).not.toBeNull();
        const screen = await renderWithSessionTranscriptSource(content!, source);
        await flush();
        const started = screen.findByTestId('review-findings-started');
        if (fileCount === undefined) {
            expect(started).toBeNull();
        } else {
            expect(started?.props.children).toBe(t('reviewWalkthrough.started.transcript', { engineCount: 1, fileCount }));
        }
        expect(sessionExecutionRunActionSpy).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
    });

    it.each(['turn', 'receipt'] as const)('offers Walk me through this in the Review summary footer on a finished review captured by %s', async (capturedBy) => {
        serveComments([]);
        const navigate = vi.fn();
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, workspacePath: '/repo', navigate });
        const resumable = { ...payloadFor([finding('f1', 'high'), finding('f2', 'low')]), comparisonId: 'cmp_1' };
        const screen = await renderWithSessionTranscriptSource(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={resumable} sessionId="sess_1" canSendMessages />,
            source,
        );
        await flush();
        // Beside Open review in the summary's footer, with no footnote under the card (U8 R2 F2).
        expect(screen.findByTestId('review-summary')!.findAllByProps({ testID: 'review-findings-walk-me-through' }).length).toBeGreaterThan(0);
        expect(screen.findByTestId('review-findings-walkthrough-hint')).toBeNull();

        sessionExecutionRunActionSpy.mockResolvedValueOnce({ ok: true, result: { runId: 'run_1', callId: 'call_1', sidechainId: 'side_1',
            mode: 'continued_review', state: 'writing', comparisonId: 'cmp_1', reviewRunIds: ['run_1'], comparison: {
            id: 'cmp_1', source: { kind: 'turnCheckpoint', ...(capturedBy === 'turn' ? { turnId: 'turn-4' } : { checkpointReceiptId: 'receipt-4' }), evidenceMode: 'checkpoint' },
            repository: { rootPath: '/repo' }, endpoints: { before: 'before', after: 'after' },
            inventory: { state: 'complete', files: [], reasons: [] },
        } } });
        await act(async () => {
            await screen.pressByTestIdAsync('review-findings-walk-me-through');
        });
        await flush();
        // The host decides continue-or-narrate; the card only names the review and its captured comparison.
        expect(sessionExecutionRunActionSpy).toHaveBeenCalledWith('sess_1', expect.objectContaining({
            runId: 'run_1', actionId: 'review.walkthrough', input: { reviewRunIds: ['run_1'], comparisonId: 'cmp_1' },
        }), expect.anything());
        expect(navigate).toHaveBeenCalledWith(expect.stringContaining('view=walkthrough'));
        expect(navigate).toHaveBeenCalledWith(expect.stringContaining('comparison=turnCheckpoint'));
        expect(navigate).toHaveBeenCalledWith(expect.stringContaining(capturedBy === 'turn' ? 'turnId=turn-4' : 'checkpointReceiptId=receipt-4'));
        expect(navigate).toHaveBeenCalledWith(expect.stringContaining('comparisonId=cmp_1'));

    });

    it('draws a navigable finished review compactly and keeps triage, Ask and Implement fixes one press away in Open findings', async () => {
        serveComments([commentFor('f1')]);
        const navigate = vi.fn();
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, workspacePath: '/repo', navigate });
        const payload = { ...payloadFor([finding('f1', 'low'), finding('f2', 'high'), finding('f3', 'medium'), finding('f4', 'nit')]), generatedAtMs: Date.UTC(2026, 9, 3, 11, 4) };
        const card = await renderWithSessionTranscriptSource(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages />,
            source,
        );
        await flush();

        expect(card.findByTestId('review-summary')).not.toBeNull();
        // One line per finding, most severe first, three shown and the rest counted.
        expect(card.findByTestId('review-summary:row:f2')).not.toBeNull();
        expect(card.findByTestId('review-summary:row:f4')).toBeNull();
        expect(card.findByTestId('review-summary:more')).not.toBeNull();
        // Decisions, questions and fixes live on the review's own page, which Open findings opens.
        expect(card.findByTestId('review-finding-triage:f1:accept')).toBeNull();
        expect(card.findByTestId('review-findings-publish-accepted')).toBeNull();
        await card.pressByTestIdAsync('review-summary:more');
        expect(navigate).toHaveBeenCalledWith(expect.stringContaining('run_1'));
        navigate.mockClear();
        await act(async () => { await card.pressByTestIdAsync('review-summary:open'); });
        expect(navigate).toHaveBeenCalledWith(expect.stringContaining('run_1'));

        const page = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages presentation="page" />,
        );
        await flush();
        await page.pressByTestIdAsync('review-finding-toggle:f1');
        expect(page.findByTestId('review-finding-triage:f1:accept')).not.toBeNull();
        await vi.waitFor(() => expect(page.findByTestId('review-finding-ask-field:f1')).not.toBeNull());
        expect(page.findByTestId('review-findings-publish-accepted')).not.toBeNull();
    });

    it('opens the Review from a reviewer Session\'s answer without findings, and offers no walkthrough of a Run it doesn\'t have', async () => {
        homeRoute.current = (request: ServedHomeRequest) => request.path === '/v1/reviews/get' ? Response.json({
            review: { reviewId: 'review-9', projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
                state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2,
                counts: { total: 0, needsDecision: 0 } },
            human: { reviewId: 'review-9', roundOrdinal: 1, requests: [], verdicts: [],
                needsYou: { reviewId: 'review-9', roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                    requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false } },
        }) : undefined;
        const navigate = vi.fn();
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, workspacePath: '/repo', navigate,
            authorship: { viewerScope: { serverId: home.serverId, accountId: 'account-1' }, hasOtherNamedCollaborator: false } });
        const card = await renderWithSessionTranscriptSource(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={{ ...payloadFor([]), sessionReview: { reviewId: 'review-9' } }}
                sessionId="sess_1" canSendMessages />, source);
        await flush();
        await vi.waitFor(() => expect(card.getTextContent()).toContain(t('reviewWalkthrough.detail.glanceNoFindings')));
        expect(card.findByTestId('review-findings-walk-me-through')).toBeNull();
        await act(async () => { await card.pressByTestIdAsync('review-summary:open'); });
        expect(navigate).toHaveBeenCalledWith(expect.stringContaining('review-9'));
    });

    it('indexes only visible text in the shared compact Review summary', async () => {
        serveComments([]);
        const payload = payloadFor([finding('f1', 'high')]);
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, navigate: vi.fn() });
        const card = await renderWithSessionTranscriptSource(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1" canSendMessages={false} />, source);
        await flush();
        const visible = card.getTextContent();
        for (const block of projectReviewFindingsFindText(payload, { canNavigate: true })) {
            expect(visible, `Find indexed hidden text: ${block.text}`).toContain(block.text);
        }
        await card.unmount();
    });

    it('highlights a finding title in the shared compact Review summary', async () => {
        serveComments([]);
        const store = createTranscriptFindRowStore();
        const source = createTestSessionTranscriptSource({ sessionId: 'sess_1', serverId: home.serverId, navigate: vi.fn() });
        const card = await renderWithSessionTranscriptSource(<TranscriptFindProvider store={store}>
            <StructuredFindMessageProvider messageId="compact-review-message">
                <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high')])}
                    sessionId="sess_1" canSendMessages={false} />
            </StructuredFindMessageProvider>
        </TranscriptFindProvider>, source);
        await act(() => store.publish(new Map([['compact-review-message', {
            blocks: [{ id: 'structured-review-finding:f1:title', sourceRanges: [{ start: 0, end: 3, current: true }] }],
            reveal: { blockId: 'structured-review-finding:f1:title', requestId: 1 },
        }]])));
        expect(card.findByTestId('review-summary')).not.toBeNull();
        expect(card.findByTestId('find-match-current')).not.toBeNull();
        await card.unmount();
    });

    it('offers no decision, question or fix once the transcript is read-only', async () => {
        serveComments([commentFor('f1', { reviewTriageStatus: 'accept', state: 'open' })]);
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high')])} sessionId="sess_1" canSendMessages={false} presentation="page" />,
        );
        await flush();
        await screen.pressByTestIdAsync('review-finding-toggle:f1');

        expect(screen.findByTestId('review-finding-triage:f1:accept')).toBeNull();
        expect(screen.findByTestId('review-finding-ask-field:f1')).toBeNull();
        expect(screen.findByTestId('review-findings-publish-accepted')).toBeNull();
        expect(screen.findByTestId('review-findings-follow-up')).toBeNull();
    });

    it('keeps a question typed in the one composer when the review could not take it', async () => {
        serveComments([commentFor('f1')]);
        sessionExecutionRunActionSpy.mockResolvedValueOnce({ ok: false, errorCode: 'execution_run_busy', error: 'busy' });
        const [{ SessionViewerDestinationScope, useSessionDestinationAccountBinding }, { InjectedAuthProvider }, { TokenStorage }] =
            await Promise.all([
                import('@/components/sessions/viewer/SessionViewerDestinationScope'),
                import('@/auth/context/AuthContext'),
                import('@/auth/storage/tokenStorage'),
            ]);
        const credentials = await TokenStorage.getCredentialsForServerUrl('https://review-card-home.test', { serverId: home.serverId });
        expect(credentials !== null).toBe(true);
        const payload = payloadFor([finding('f1', 'high')]);
        function ReviewPage() {
            const binding = useSessionDestinationAccountBinding('sess_1', home.serverId);
            return <ReviewFindingsMessageCard serverId={home.serverId} payload={payload} sessionId="sess_1"
                canSendMessages={binding?.isCurrent() === true} presentation="page" />;
        }
        const screen = await renderScreen(
            <InjectedAuthProvider credentials={credentials}>
                <SessionViewerDestinationScope serverId={home.serverId} sessionId="sess_1">
                    <ReviewPage />
                </SessionViewerDestinationScope>
            </InjectedAuthProvider>,
        );

        await sendThroughComposer(screen, 'review-findings-follow-up', 'Is the key per tenant?');

        await vi.waitFor(() => expect(sessionExecutionRunActionSpy).toHaveBeenCalledWith('sess_1', {
            runId: 'run_1', actionId: 'review.follow_up', input: { findingIds: [], messageMarkdown: 'Is the key per tenant?' },
        }, expect.objectContaining({ serverId: home.serverId, scope: { serverId: home.serverId, accountId: 'account-1' } })));
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('busy'));
        expect(composerText(screen, 'review-findings-follow-up')).toBe('Is the key per tenant?');

        await act(async () => {
            await composerPart(screen, 'review-findings-follow-up', 'new-session-composer-send', 'onPress').props.onPress();
        });
        await vi.waitFor(() => expect(composerText(screen, 'review-findings-follow-up')).toBe(''));
    });

    it('keeps the result\'s unsent follow-up in the run\'s draft when the pane closes and opens again', async () => {
        serveComments([commentFor('f1')]);
        const page = <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high')])} sessionId="sess_1" canSendMessages presentation="page" />;
        const first = await renderScreen(page);
        await flush();
        const input = await vi.waitFor(() => composerPart(first, 'review-findings-follow-up', 'new-session-composer-input', 'onChangeText'));
        await act(async () => {
            changeTextTestInstance(input, 'Half a question');
        });
        await act(async () => {
            first.tree.unmount();
        });

        const second = await renderScreen(page);
        await flush();
        await vi.waitFor(() => expect(composerText(second, 'review-findings-follow-up')).toBe('Half a question'));
    });

    it('keeps the finding follow-up in the same run draft when the finding closes and opens again', async () => {
        serveComments([commentFor('f1')]);
        const screen = await renderScreen(<ReviewFindingsMessageCard serverId={home.serverId}
            payload={payloadFor([finding('f1', 'high')])} sessionId="sess_1" canSendMessages presentation="page" />);
        await flush();
        await screen.pressByTestIdAsync('review-finding-toggle:f1');
        const input = await vi.waitFor(() => composerPart(screen, 'review-finding-ask-field:f1', 'new-session-composer-input', 'onChangeText'));
        await act(async () => {
            changeTextTestInstance(input, 'Check the iOS path?');
        });
        await screen.pressByTestIdAsync('review-finding-toggle:f1');
        await screen.pressByTestIdAsync('review-finding-toggle:f1');
        await vi.waitFor(() => expect(composerText(screen, 'review-finding-ask-field:f1')).toBe('Check the iOS path?'));
        expect(screen.findByTestId('review-findings-follow-up')).toBeNull();
    });

    it.each(['distinct comments', 'shared comment', 'shared comment changed on reread', 'read-only'] as const)('shows multi-reviewer results with %s as merged "Both" rows', async (mode) => {
        const shared = mode.startsWith('shared comment');
        const canAct = mode !== 'read-only';
        const reference = { id: 'comment-f1', state: 'proposed', serverRevision: 3, workspace: WORKSPACE, sessionId: 'sess_1', runId: 'earlier_round' };
        const claudeF1 = finding('f1', 'medium', { title: 'Key reused across tenants', ...(shared ? { comment: reference } : {}) });
        const codexG1 = finding('g1', 'high', { title: 'Tenant key collides', ...(shared ? { comment: reference } : {}) });
        const codexG2 = finding('g2', 'low', { comment: {
            id: 'comment-g2', state: 'proposed', serverRevision: 3, retiredCommentField: true,
            workspace: { ...WORKSPACE, retiredWorkspaceField: true },
        } });
        let applying = false;
        let applyReads = 0;
        const server = serveComments([
            commentFor('f1', { findingIdentity: IDENTITY_A, ...(shared ? { runId: 'earlier_round' } : {}) }),
            ...(shared ? [] : [commentFor('g1', { id: 'comment-g1', runId: 'run_2', findingIdentity: IDENTITY_A })]),
            commentFor('g2', { id: 'comment-g2', runId: 'run_2', findingIdentity: IDENTITY_B }),
        ], undefined, (_getCount, comments) => {
            if (applying) applyReads += 1;
            // Apply reads a shared durable reference once, after the card's initial read.
            if (mode === 'shared comment changed on reread' && applyReads === 1) {
                const comment = comments.get('comment-f1')!;
                comments.set(comment.id, { ...comment, state: 'dismissed', reviewTriageStatus: 'reject', serverRevision: 5 });
            }
        });
        serveSibling({ runId: 'run_2', agentId: 'codex', payload: { ...payloadFor([codexG1, codexG2], { runId: 'run_2', callId: 'call_2', backendId: 'codex' }), summary: 'Codex agrees on the key.' } });
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([claudeF1])} sessionId="sess_1" canSendMessages={canAct} presentation="page" groupId="review_group_1" />,
        );
        await flush();

        // Both reviewers, each with its own summary; one merged row plus the second reviewer's own.
        expect(screen.findByTestId('review-reviewer:run_1')).not.toBeNull();
        expect(screen.findByTestId('review-reviewer:run_2')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Codex agrees on the key.');
        expect(screen.findByTestId('review-finding:run_1:f1')).not.toBeNull();
        await vi.waitFor(() => expect(screen.findByTestId('review-finding:run_2:g1')).toBeNull());
        expect(screen.findByTestId('review-finding:run_2:g2')).not.toBeNull();
        expect(screen.findByTestId('review-finding-attribution:run_1:f1')!
            .findAll((node) => node.props.children === 'runPage.review.both')).not.toHaveLength(0);
        expect(screen.findByTestId('review-findings-headline')!.props.children)
            .toBe(`${t('runPage.review.reviewerCount', { count: 2 })} · ${t('runPage.review.findingTotal', { count: 2 })} · ${t('runPage.review.highCount', { count: 1 })}`);

        await act(async () => {
            await screen.pressByTestIdAsync('review-finding-toggle:run_1:f1');
        });
        if (!canAct) {
            expect(screen.findByTestId('review-finding-triage:run_1:f1:accept')).toBeNull();
            return;
        }

        // One decision on a merged row is recorded on each reviewer's comment.
        await act(async () => {
            await screen.pressByTestIdAsync('review-finding-triage:run_1:f1:accept');
        });
        await flush();
        expect(server.transitions.map((transition) => transition.commentId).sort()).toEqual(shared ? ['comment-f1'] : ['comment-f1', 'comment-g1']);
        if (shared) {
            applying = true;
            await screen.pressByTestIdAsync('review-findings-publish-accepted');
            await flush();
            if (mode === 'shared comment changed on reread') {
                expect(applyReads).toBe(1);
                expect(actionSendSpy).not.toHaveBeenCalled();
            } else {
                expect(actionSendSpy).not.toHaveBeenCalled();
            }
        }

        // A question on it goes to both reviewers, each in its own thread about its own finding.
        await sendThroughComposer(screen, 'review-finding-ask-field:run_1:f1', 'Same key in both places?');
        expect(sessionExecutionRunActionSpy.mock.calls.map(([, request]) => request)).toEqual(expect.arrayContaining([
            { runId: 'run_1', actionId: 'review.follow_up', input: { findingIds: ['f1'], messageMarkdown: 'Same key in both places?' } },
            { runId: 'run_2', actionId: 'review.follow_up', input: { findingIds: ['g1'], messageMarkdown: 'Same key in both places?' } },
        ]));
    });

    it('lists a reviewer of the group that did not finish instead of dropping it', async () => {
        serveComments([commentFor('f1')]);
        serveSibling({ runId: 'run_2', agentId: 'codex', status: 'failed' });
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high')])} sessionId="sess_1" canSendMessages presentation="page" groupId="review_group_1" />,
        );
        await flush();

        expect(screen.findByTestId('review-reviewer:run_2')).not.toBeNull();
        expect(screen.getTextContent()).toContain('runPage.review.reviewerDidNotFinish');
        expect(screen.findByTestId('review-findings-headline')!.props.children)
            .toBe(`${t('runPage.review.reviewerCount', { count: 2 })} · ${t('runPage.review.findingTotal', { count: 1 })} · ${t('runPage.review.highCount', { count: 1 })}`);
        // A single completed result keeps its own finding ids.
        expect(screen.findByTestId('review-finding:f1')).not.toBeNull();
    });

    it('re-reads only the reviewer whose run reported activity, not the whole run list', async () => {
        serveComments([commentFor('f1')]);
        serveSibling({ runId: 'run_2', agentId: 'codex', status: 'running' });
        const screen = await renderScreen(
            <ReviewFindingsMessageCard serverId={home.serverId} payload={payloadFor([finding('f1', 'high')])} sessionId="sess_1" canSendMessages presentation="page" groupId="review_group_1" />,
        );
        await flush();
        expect(screen.findByTestId('review-reviewer:run_2')).not.toBeNull();
        sessionExecutionRunListSpy.mockClear();
        sessionExecutionRunGetSpy.mockClear();

        // Five progress reports from the running reviewer, then it finishes with a result.
        for (let index = 0; index < 5; index += 1) {
            notifyExecutionRunActivity({ serverId: home.serverId, sessionId: 'sess_1' }, { runId: 'run_2' });
            await flush();
        }
        serveSibling({ runId: 'run_2', agentId: 'codex', payload: { ...payloadFor([finding('g9', 'low')], { runId: 'run_2', callId: 'call_2', backendId: 'codex' }), summary: 'Codex finished.' } });
        sessionExecutionRunListSpy.mockClear();
        notifyExecutionRunActivity({ serverId: home.serverId, sessionId: 'sess_1' }, { runId: 'run_2' });
        await flush();

        expect({ lists: sessionExecutionRunListSpy.mock.calls.length, gets: sessionExecutionRunGetSpy.mock.calls.length,
            gotOnly: [...new Set(sessionExecutionRunGetSpy.mock.calls.map(([, request]) => request.runId))] })
            .toEqual({ lists: 0, gets: 6, gotOnly: ['run_2'] });
        expect(screen.getTextContent()).toContain('Codex finished.');

        // A failed re-read keeps the finished result rather than the older listed status.
        sessionExecutionRunGetSpy.mockResolvedValue({ ok: false, error: 'unavailable' });
        notifyExecutionRunActivity({ serverId: home.serverId, sessionId: 'sess_1' }, { runId: 'run_2' });
        await flush();
        expect(screen.getTextContent()).toContain('Codex finished.');
    });

    it('withdraws another Home\'s reviewer results when the new Home cannot load the group', async () => {
        serveComments([]);
        serveSibling({ runId: 'run_2', agentId: 'codex', status: 'failed' });
        const props = { payload: payloadFor([finding('f1', 'high')]), sessionId: 'sess_1', canSendMessages: false,
            presentation: 'page' as const, groupId: 'review_group_1' };
        const screen = await renderScreen(<ReviewFindingsMessageCard {...props} serverId={home.serverId} />);
        await flush();
        expect(screen.findByTestId('review-reviewer:run_2')).not.toBeNull();
        sessionExecutionRunListSpy.mockRejectedValue(new Error('offline'));
        await screen.update(<ReviewFindingsMessageCard {...props} serverId={home.otherServerId} />);
        await flush();
        expect(screen.findByTestId('review-reviewer:run_2')).toBeNull();
    });
});
