import 'fake-indexeddb/auto';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { createReactNavigationNativeMock } from '@/dev/testkit/mocks/reactNavigation';
import { createSessionAccessFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createMachineFixture, createPlainMachineReadHttpResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { createAccountTokenForTests } from '@/dev/testkit/fixtures/accountToken';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { MINIMUM_CLI_PENDING_QUEUE_V2_VERSION } from '@/utils/system/versionUtils';
import { PENDING_INPUT_PROTOCOL_VERSION_V3 } from '@happier-dev/protocol/clientCompatibility/primitives';
import { createSessionDraftPrivatePayloadV2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { RpcError, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { __DEV__?: boolean }).__DEV__ = false;
vi.mock('socket.io-client', async importOriginal =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({
    View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
    useWindowDimensions: () => ({ width: 1200, height: 800 }),
}));
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('@/text', async () => (await import('@/dev/testkit/mocks/text')).createTextModuleMock());
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock().module);
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ pathname: '/' }).module);
vi.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons', Octicons: 'Octicons' }));
vi.mock('react-native-safe-area-context', async () => (await import('@/dev/testkit/mocks/safeAreaContext')).createSafeAreaContextMock());
vi.mock('expo-router/build/react-navigation/native/index', () => ({ ...createReactNavigationNativeMock(), useFocusEffect: () => {}, useIsFocused: () => true }));
// The native input and unrelated transcript are presentation boundaries. The mounted
// Session controller, draft repository, admission coordinator and submit owners are real.
vi.mock('@/components/sessions/transcript/AgentContentView', () => ({
    AgentContentView: (props: { input?: React.ReactNode; content?: React.ReactNode; placeholder?: React.ReactNode }) =>
        React.createElement('AgentContentView', props, props.content, props.placeholder, props.input),
}));
vi.mock('@/components/sessions/shell/view/SessionPaneHeader', () => ({ SessionPaneHeader: () => null }));
vi.mock('@/components/sessions/transcript/ChatList', () => ({ ChatList: () => null }));
vi.mock('@/components/ui/empty/EmptyMessages', () => ({ EmptyMessages: () => null }));
vi.mock('@/components/ui/forms/Deferred', () => ({ Deferred: ({ children }: React.PropsWithChildren) => children }));
vi.mock('@/components/sessions/actions/SessionHeaderActionMenu', () => ({ SessionHeaderActionMenu: () => null }));

vi.mock('@/components/sessions/attachments/AttachmentFilePicker', () => ({ AttachmentFilePicker: () => null }));
vi.mock('@/components/ui/code/editor/CodeEditor', () => ({ CodeEditor: () => null }));
vi.mock('@/components/sessions/agentInput', () => ({
    AgentInput: (props: Record<string, unknown>) => React.createElement('AgentInput', props),
}));

const startIntents = vi.hoisted(() => [] as AbortSignal[]);
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc')>();
    return {
        ...original,
        machineRpcWithServerScope: (request: Parameters<typeof original.machineRpcWithServerScope>[0]) => {
            if (request.method !== RPC_METHODS.DAEMON_SESSION_CREATION_INTENT || !request.signal) {
                return original.machineRpcWithServerScope(request);
            }
            const signal = request.signal;
            startIntents.push(signal);
            return new Promise((_resolve, reject) => {
                signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
            });
        },
    };
});

const { installSessionPaneRuntimeTestHarness } = await import('../panes/sessionPaneRuntimeTestHarness');
const admitted = createDeferred<void>();
let rejectArchived = false;
let homeAway = false;
const submitted: Array<Readonly<{ actionId: string; input: Record<string, unknown> }>> = [];
// Loaded after the harness, which puts the browser record storage in place first.
const { createScmRunActionHttpBoundary } = await import('@/dev/testkit/harness/scmActionTransport');
const actions = await createScmRunActionHttpBoundary({
    serverUrl: 'https://session-pane.test', serverIdentityId: 'srv_session_pane', accountId: 'account-a', machineId: 'm1',
    actionIds: ['session.message.send'],
    execute: async (actionId, input) => {
        const message = input as Record<string, unknown>;
        submitted.push({ actionId, input: message });
        await admitted.promise;
        if (homeAway) return { ok: false, errorCode: 'server_unreachable', error: 'server_unreachable' };
        if (rejectArchived) return { ok: false, errorCode: 'session_input_archived', error: 'session_input_archived' };
        return { status: 'accepted', localId: message.localId };
    },
});
/** Home keeps the line that shows the message in the sending Session. */
function answerTranscriptEntry(path: string, init: RequestInit | undefined): Response | null {
    if (path !== '/v2/sessions/s1/messages' || init?.method !== 'POST') return null;
    const { localId } = JSON.parse(String(init.body)) as { localId: string };
    return Response.json({ didWrite: true, message: { id: 'sent-entry', localId, seq: 1, createdAt: 1 } });
}
const runtime = installSessionPaneRuntimeTestHarness({
    credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) },
    features: () => {
        const features = createRootLayoutFeaturesResponse();
        features.capabilities.session.pendingInput = { protocolVersion: PENDING_INPUT_PROTOCOL_VERSION_V3 };
        return features;
    },
    rpc: async (method, input) => {
        if (method === 'session.update.post') {
            submitted.push({ actionId: method, input: input as Record<string, unknown> });
            return { sessionId: 's1', localId: 'update-1', persisted: true };
        }
        throw new RpcError('Daemon method unavailable', RPC_ERROR_CODES.METHOD_NOT_AVAILABLE);
    },
    request: async (url, init) => await actions.handle(new URL(String(url)), init)
        ?? answerTranscriptEntry(new URL(String(url)).pathname, init)
        ?? createPlainMachineReadHttpResponseFixture(new URL(String(url)).pathname, init, 'account-a'),
});
const { storage } = await import('@/sync/domains/state/storage');
await (await import('@/dev/testkit/harness/syncSingletonLoader')).loadSyncSingletonForTests();
const { sync } = await import('@/sync/sync');
const { SessionView } = await import('../shell/SessionView');
const records = await import('@/sync/domains/state/browserRecordStorage');
const { createSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
const { createSessionDraftRepository, flushSessionDraftLocally, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');

describe('mounted composer Send with a browser draft conflict', () => {
    it('holds one Machine intent during an eligible stopped draft and ends it on clear, start, or departure', async () => {
        const scope = runtime.accountScope;
        if (!scope) throw new Error('Expected the restored Account');
        const stopped = createSessionFixture({ id: 's1', serverId: runtime.serverId, active: false,
            pendingVersion: 1, pendingCount: 0, agentState: { controlledByUser: true },
            metadata: { machineId: 'm1', host: 'test-home', flavor: 'codex', path: '/tmp', homeDir: '/tmp',
                version: MINIMUM_CLI_PENDING_QUEUE_V2_VERSION } });
        const publishSession = async (change: Partial<typeof stopped>) => {
            await act(async () => { storage.getState().applySessions([{ ...stopped, ...change }]); });
        };
        storage.getState().applyMachines([createMachineFixture({ id: 'm1', active: true, activeAt: Date.now(),
            access: createPlainMachineRowFixture({ id: 'm1', accountId: 'account-a' }).access })], true, { sourceServerId: runtime.serverId });
        await publishMachineInventoryForTest(scope, [storage.getState().machines.m1!]);
        await publishSession({});
        expect((await sync.ensureSessionVisibleForMessageRoute('s1', {
            serverId: runtime.serverId, forceRefresh: true, hydrateMessages: false,
        })).kind).toBe('available');

        const view = (visible = true) => <SessionView id="s1" routeServerId={runtime.serverId}
            surfaceFocusedOverride={visible} surfaceVisibleOverride={visible} />;
        const screen = await renderScreen(view(), { wrapper: runtime.Wrapper });
        const input = () => screen.tree.findAllByType('AgentInput' as React.ElementType).at(-1)!;
        const frame = () => new Promise(resolve => setTimeout(resolve, 30));
        const edit = async (value: string, manual = true) => {
            await act(async () => {
                input().props.onChangeText(value);
                if (manual) input().props.onUserTextEdit?.(value);
                await frame();
            });
            await act(frame);
        };
        try {
            await edit('restored', false);
            expect(startIntents).toHaveLength(0);
            await edit('restored!');
            expect(startIntents).toHaveLength(1);
            expect(startIntents[0]!.aborted).toBe(false);
            await edit('restored!!');
            expect(startIntents).toHaveLength(1);
            await edit('');
            expect(startIntents[0]!.aborted).toBe(true);
            await edit('a later draft', false);
            expect(startIntents).toHaveLength(1);
            await edit('a later draft!');
            expect(startIntents).toHaveLength(2);
            await publishSession({ active: true });
            expect(startIntents[1]!.aborted).toBe(true);
            await edit('already active');
            expect(startIntents).toHaveLength(2);
            await publishSession({});
            await edit('trying again');
            expect(startIntents).toHaveLength(3);
            await screen.update(view(false));
            expect(startIntents[2]!.aborted).toBe(true);
            await screen.update(view());
            await edit('retained draft', false);
            expect(startIntents).toHaveLength(3);
            await edit('retained draft!');
            expect(startIntents).toHaveLength(4);
            await publishSession({ archivedAt: Date.now() });
            expect(startIntents[3]!.aborted).toBe(true);
            await publishSession({ access: createSessionAccessFixture('view'), accessLevel: 'view' });
            await act(frame);
            expect(startIntents).toHaveLength(4);
            await publishSession({});
            await edit('draft before departure');
            expect(startIntents).toHaveLength(5);
        } finally {
            await screen.unmount();
        }
        expect(startIntents[4]!.aborted).toBe(true);
    });

    it('sends what this tab shows and retains the other tab draft through accepted and archived-refused Sends', async () => {
        const scope = runtime.accountScope;
        if (!scope) throw new Error('Expected the restored Account');
        const ref = { kind: 'session', sessionId: 's1' } as const;
        storage.getState().applySessions(['s1', 's2'].map(id => createSessionFixture({ id, serverId: runtime.serverId, active: true,
            pendingVersion: 1, pendingCount: 0, agentState: { controlledByUser: true },
            metadata: { machineId: 'm1', host: 'test-home', flavor: 'codex', path: '/tmp', homeDir: '/tmp',
                version: MINIMUM_CLI_PENDING_QUEUE_V2_VERSION } })));
        storage.getState().applyMachines([createMachineFixture({ id: 'm1', activeAt: Date.now(),
            access: createPlainMachineRowFixture({ id: 'm1', accountId: 'account-a' }).access })], true, { sourceServerId: runtime.serverId });
        await publishMachineInventoryForTest(scope, [storage.getState().machines.m1!]);
        expect((await sync.ensureSessionVisibleForMessageRoute('s1', {
            serverId: runtime.serverId, forceRefresh: true, hydrateMessages: false,
        })).kind).toBe('available');
        const screen = await renderScreen(<SessionView id="s1" routeServerId={runtime.serverId} surfaceFocusedOverride surfaceVisibleOverride />, { wrapper: runtime.Wrapper });
        const input = () => screen.tree.findAllByType('AgentInput' as React.ElementType).at(-1)!;
        const text = () => {
            const value = input().props.value;
            return typeof value === 'string' ? value : value.getPrompt();
        };
        try {
            await act(async () => { input().props.onChangeText('shared browser baseline'); });
            // The composer saves typed text after a short pause.
            await vi.waitFor(async () => {
                await flushSessionDraftLocally({ scope });
                expect([...(await records.listBrowserRecords('session-drafts-repository-v1:')).values()].join()).toContain('shared browser baseline');
            }, { timeout: 10_000 });
            const otherStorage = createSessionDraftPersistenceStorage({
                legacy: { getAllKeys: () => [], getString: () => undefined, delete: () => {} },
                records: { list: () => records.listBrowserRecords('session-drafts-repository-v1:'),
                    read: records.readBrowserRecord, updateMany: records.updateBrowserRecords },
            });
            await otherStorage.prepare();
            const otherTab = createSessionDraftRepository({ storage: otherStorage, syncEnabled: false, cipher: {
                seal: async (address, document) => ({ t: 'plain', v: createSessionDraftPrivatePayloadV2(address, document) }),
                open: async (_address, content) => content.t === 'plain' ? content.v.document : null,
            } });
            otherTab.getSessionDraftSnapshot(scope, ref);
            otherTab.writeExistingSessionDraft({ scope, sessionId: 's1', patch: { text: 'other tab saved text' } });
            await otherTab.flushSessionDraftLocally({ scope });
            const unsaved = 'send this current local text';
            await act(async () => { input().props.onChangeText(unsaved); });
            await vi.waitFor(() => expect(getSessionDraftSnapshot(scope, ref)?.status).toBe('error'), { timeout: 10_000 });
            await expect(flushSessionDraftLocally({ scope })).rejects.toThrow('This draft changed in another tab');
            expect(text()).toBe(unsaved);

            let send: Promise<unknown> | undefined;
            await act(async () => { send = input().props.onSend(); });
            await vi.waitFor(() => expect(submitted).toHaveLength(1));
            expect(submitted[0]).toMatchObject({ actionId: 'session.message.send', input: { sessionId: 's1', message: unsaved } });
            expect(text()).toBe('');
            admitted.resolve();
            await act(async () => { await send; });
            await vi.waitFor(() => expect(text()).toBe(''), { timeout: 10_000 });
            const saved = [...(await records.listBrowserRecords('session-drafts-repository-v1:')).values()];
            expect(saved.some(value => value.includes('other tab saved text'))).toBe(true);

            // The other tab's copy stays in the way until this tab is reloaded, so a message to another
            // Session and a posted update must still carry what this tab shows.
            await act(async () => { input().props.onChangeText('tell the other Session'); });
            await act(async () => { await input().props.onSend({ sessionMessage: { kind: 'send', target: 's2' } }); });
            expect(submitted[1]).toMatchObject({ actionId: 'session.message.send', input: { sessionId: 's2', message: 'tell the other Session' } });
            await vi.waitFor(() => expect(text()).toBe(''), { timeout: 10_000 });
            await act(async () => { input().props.onChangeText('post this update'); });
            await act(async () => { await input().props.onSend({ sessionMessage: { kind: 'post_update' } }); });
            expect(submitted[2]).toMatchObject({ actionId: 'session.update.post', input: { summary: 'post this update' } });
            await vi.waitFor(() => expect(text()).toBe(''), { timeout: 10_000 });

            // The Home does not answer: the message stays, and the status line above it says so, not a dialog.
            homeAway = true;
            const statusLine = () => input().props.connectionStatus as Readonly<{ text: string; action?: { label: string } }> | null;
            vi.mocked((await import('@/modal')).Modal.alert).mockClear();
            await act(async () => { input().props.onChangeText('keep this unsent message'); });
            await act(async () => { await input().props.onSend(); });
            await vi.waitFor(() => expect(text()).toBe('keep this unsent message'), { timeout: 10_000 });
            expect(vi.mocked((await import('@/modal')).Modal.alert).mock.calls).toEqual([]);
            await vi.waitFor(() => expect(statusLine()).toMatchObject({
                text: expect.stringContaining('sidebarFooter.homeUnreachableLine'), action: { label: 'common.retry' } }));
            homeAway = false;
            await act(async () => { await input().props.onSend(); });
            await vi.waitFor(() => expect(text()).toBe(''), { timeout: 10_000 });
            expect(statusLine()?.text ?? '').not.toContain('homeUnreachableLine');
            const sentSoFar = submitted.length;

            // The Home may archive the Session after it was painted. A refused
            // Send keeps the new draft and uses the existing admission label.
            rejectArchived = true;
            const { Modal } = await import('@/modal');
            const { t } = await import('@/text');
            vi.mocked(Modal.alert).mockClear();
            await act(async () => { input().props.onChangeText('keep this refused message'); });
            await act(async () => { await input().props.onSend(); });
            expect(submitted).toHaveLength(sentSoFar + 1);
            await vi.waitFor(() => expect(vi.mocked(Modal.alert).mock.calls.map(call => call[1]))
                .toContain(t('session.pendingMessages.admissionRejected.archived')));
            expect(text()).toBe('keep this refused message');
        } finally {
            admitted.resolve();
            await screen.unmount();
        }
    });
});
