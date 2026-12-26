// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://app.happier.dev/embed/session/s1" }

import { readActionFailureDetails } from '@/dev/testkit/fixtures/actionFailureDetails';
import 'fake-indexeddb/auto';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_TOKEN_FULL_GRANT_V1, evaluateApiTokenGrantV1, type ApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { projectLegacySessionAccessCapabilitiesV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { buildEmbedParentGrantV1 } from '@happier-dev/protocol/embed';
import { projectExternalActionHttpError } from '@happier-dev/protocol/actions/externalActionApi';
import { createPlainSessionByIdResponseFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { buildSessionTurnsProjectionV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import type { createModalModuleMock } from '@/dev/testkit/mocks/modal';
import { createReactNavigationNativeMock } from '@/dev/testkit/mocks/reactNavigation';
import { installBrowserStorageLockBoundary } from '@/dev/testkit';
import { installSessionShellCommonModuleMocks } from './sessionShellTestHelpers';
import { readComposerText } from '@/dev/testkit/readComposerText';

// The immutable frame context is read by static fixture imports as well as the
// shell. Install its physical web platform before either graph is evaluated.
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());
vi.mock('socket.io-client', async importOriginal => (
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal)
));
vi.mock('@/sync/ops/actions/frontDoorRuntimeActionExecutor', async importOriginal => {
    const original = await importOriginal<typeof import('@/sync/ops/actions/frontDoorRuntimeActionExecutor')>();
    const { createFrontDoorActionExecuteForVitest } = await import('@/dev/testkit/harness/frontDoorActionExecutorBoundary');
    return { ...original, createFrontDoorActionExecute: createFrontDoorActionExecuteForVitest(original) };
});
const modalState = vi.hoisted(() => {
    const state = {
        current: null as ReturnType<typeof createModalModuleMock> | null,
        resolve: async () => {
            state.current ??= (await import('@/dev/testkit/mocks/modal')).createModalModuleMock();
            return state.current.module;
        },
        resolveText: async () => (await import('@/dev/testkit/mocks/text')).createTextModuleMock({ translate: key => key }),
    };
    return state;
});
vi.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons', Octicons: 'Octicons' }));
vi.mock('react-native-safe-area-context', async () =>
    (await import('@/dev/testkit/mocks/safeAreaContext')).createSafeAreaContextMock({ top: 0, bottom: 0, left: 0, right: 0 }));
vi.mock('expo-router/build/react-navigation/native/index', () => ({
    ...createReactNavigationNativeMock(), useFocusEffect: () => {}, useIsFocused: () => true,
}));
// Registered here, hoisted above the static graph: the shared helper registers its mocks only when it
// evaluates, after statically imported consumers (the Action failure alert) already hold the real Modal and text.
vi.mock('@/modal', () => modalState.resolve());
vi.mock('@/text', () => modalState.resolveText());
installSessionShellCommonModuleMocks({ text: modalState.resolveText, modal: modalState.resolve });
vi.doUnmock('@/sync/domains/state/storage');
vi.doUnmock('@/hooks/session/useDraft');
vi.doUnmock('@/agents/registry/registryUiBehavior');
// Physical presentation boundaries only; scoped hydration, draft and Actions stay real.
vi.mock('@/components/sessions/transcript/AgentContentView', () => ({
    AgentContentView: (props: React.PropsWithChildren<{ input?: React.ReactNode }>) => React.createElement('AgentContentView', props, props.input),
}));
vi.mock('@/components/sessions/shell/view/SessionPaneHeader', () => ({ SessionPaneHeader: () => null }));
vi.mock('@/components/sessions/transcript/ChatList', () => ({ ChatList: () => null }));
vi.mock('@/components/ui/empty/EmptyMessages', () => ({ EmptyMessages: () => null }));
vi.mock('@/components/ui/forms/Deferred', () => ({ Deferred: (props: React.PropsWithChildren) => props.children }));
vi.mock('@/components/sessions/actions/SessionHeaderActionMenu', () => ({ SessionHeaderActionMenu: () => null }));

vi.mock('@/voice/session/voiceSession', () => ({ useVoiceSessionSnapshot: () => ({ status: 'disconnected' }), voiceSessionManager: {} }));
vi.mock('@/components/sessions/agentInput', () => ({
    AgentInput: (props: Readonly<Record<string, unknown>>) => React.createElement('AgentInput', props),
}));

const { installDisconnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
installDisconnectedServerSocketBoundary();
await (await import('@/dev/testkit/harness/syncSingletonLoader')).loadSyncSingletonForTests();
const { storage } = await import('@/sync/domains/state/storageStore');
const { sync } = await import('@/sync/sync');
const { readSessionOwnerMetadataView } = await import('@/sync/domains/session/readSessionOwnerMetadataView');
const { createEmbedEncryption } = await import('@/embed/encryption/createEmbedEncryption');
const actions: Array<{ path: string; body: unknown }> = [];
let refuseResume = false;
let reconnectRequired = false;
let poolUnavailable = false;
let directoryMissing = false;
let signedOut = false;
let runtimeReloadRequired = false;
let revoked = false;
/** A refusal whose words name the owner's provider, computer, folder and account. */
const OWNER_REASON = 'Acme Models on studio-mac could not open /srv/private for owner@example.test';
let namedRefusalAt: 'open' | 'send' | null = null;
let namedRefusalCode = 'spawn_failed';
/** What Home answers a visitor whose message may not start the owner's stopped computer, and the queue it then keeps. */
let waitsForPerson: 'open' | 'send' | null = null;
const queue: Array<Record<string, unknown>> = [];
let encryptedDetail: Record<string, unknown> | null = null;
/** The last turn's failure, as Home sends it. */
let failedTurn: Pick<typeof sourceSession, 'lastRuntimeIssue' | 'latestTurnStatus' | 'latestTurnStatusObservedAt'> | null = null;
let failedActivation: typeof sourceSession.pendingActivationAuthorization;
let admittedGrant: ApiTokenGrantV1 = API_TOKEN_FULL_GRANT_V1;
const endpointUrl = 'https://session-pane.test';
const { setRuntimeFetch, resetRuntimeFetch } = await import('@/sync/http/client');
const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
const { SessionViewerSourceAccountScopeProvider } = await import('@/components/sessions/viewer/SessionViewerSourceAccountScope');
const { resolveAdmittedEmbedServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');
const sourceSession = createSessionFixture({ id: 's1', serverId: endpointUrl,
    active: false, presence: 0, activeAt: 100, seq: 0, pendingCount: 0, pendingVersion: 0,
    metadata: { flavor: 'codex', codexSessionId: 'private-native-context',
        machineId: 'private-machine', path: '/private/session', homeDir: '/private', host: 'test', version: '999.0.0' },
});
const request: Parameters<typeof setRuntimeFetch>[0] = async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path === '/v1/features') {
            const features = createRootLayoutFeaturesResponse();
            return Response.json({ ...features, capabilities: { ...features.capabilities, session: { pendingInput: { protocolVersion: 5 } } } });
        }
        if (path === '/v2/cursor') return Response.json({ cursor: 0, changesFloor: 0 });
        if (path === '/v2/sessions/s1') return Response.json(encryptedDetail ? { session: encryptedDetail } : createPlainSessionByIdResponseFixture({ ...sourceSession, ...failedTurn, pendingActivationAuthorization: failedActivation }));
        if (path === '/v1/sessions/s1/turns') return Response.json(buildSessionTurnsProjectionV1({ sessionId: 's1', updatedAt: 1, turns: [] }));
        if (path === '/v1/sessions/s1/messages') return Response.json({ messages: [], hasMore: false, nextBeforeSeq: null });
        if (path === '/v2/sessions/s1/pending' && init?.method === 'POST') {
            const body = JSON.parse(String(init.body));
            const row = { ...body, status: 'queued', position: queue.length, createdAt: 1, updatedAt: 1, activationHoldReason: 'waits_for_person' };
            queue.push(row);
            return Response.json({ didWrite: true, pending: row, requestedAction: body.requestedAction, pendingCount: queue.length, pendingVersion: queue.length });
        }
        if (path === '/v2/sessions/s1/pending') return Response.json({ pending: queue, pendingCount: queue.length, pendingVersion: queue.length });
        if (init?.method !== 'POST' || !path.startsWith('/v1/actions/')) throw new Error(`Unexpected frame request: ${path}`);
        actions.push({ path, body: JSON.parse(String(init.body)) });
        const actionId = path.slice('/v1/actions/'.length);
        // The frame's unrelated discussion reader has no grant in this fixture.
        if (actionId === 'discussion.list') return Response.json({ v: 1, actionId,
            execution: { ok: false, errorCode: 'forbidden', error: 'forbidden' } });
        // HTTP/authentication is the system boundary; grant membership and target
        // admission use the same real evaluator as the server.
        if (revoked) {
            const error = projectExternalActionHttpError('invalid_token');
            return Response.json(error.payload, { status: error.statusCode });
        }
        if (!evaluateApiTokenGrantV1({ grant: admittedGrant, actionId,
            target: { kind: 'session', sessionId: 's1' } }).ok) {
            const error = projectExternalActionHttpError('credential_scope_denied');
            return Response.json(error.payload, { status: error.statusCode });
        }
        if (actionId === (waitsForPerson === 'open' ? 'session.open' : waitsForPerson === 'send' ? 'session.message.send' : null)) {
            return Response.json({ v: 1, actionId, execution: { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
                failureCause: { phase: 'machines.managed.wake', errorClass: 'Error', errorCode: 'target_unavailable', httpStatus: null,
                    nativeErrorReason: 'waits_for_person' } } });
        }
        if (actionId === (namedRefusalAt === 'open' ? 'session.open' : namedRefusalAt === 'send' ? 'session.message.send' : null)) {
            return Response.json({ v: 1, actionId, execution: { ok: false, errorCode: namedRefusalCode, error: OWNER_REASON } });
        }
        if (actionId === 'session.open') return Response.json({ v: 1, actionId, execution: runtimeReloadRequired
            ? { ok: false, errorCode: 'SPAWN_VALIDATION_FAILED', error: 'Private validation detail', details: {
                errorDetail: { kind: 'launch_error', code: 'SOURCE_RUNTIME_RELOAD_REQUIRED', message: 'Private validation detail' },
            } }
            : directoryMissing || signedOut
            ? { ok: false, errorCode: directoryMissing ? 'SESSION_DIRECTORY_MISSING' : 'agent_signed_out', error: 'Private validation detail' }
            : poolUnavailable
            ? { ok: false, errorCode: 'SPAWN_VALIDATION_FAILED', error: 'Private validation detail', details: {
                errorDetail: { kind: 'launch_error', code: 'no_eligible_member', message: 'Private validation detail',
                    connectedAccountPool: { serviceId: 'happier.agent.codex/openai-codex', excluded: [
                        { profileId: 'private-profile', reason: 'auth_invalid' },
                    ] } },
            } }
            : reconnectRequired
            ? { ok: false, errorCode: 'SPAWN_VALIDATION_FAILED', error: 'Private validation detail', details: {
                errorDetail: { kind: 'connected_service_ux_diagnostic', uxDiagnostic: {
                    code: 'connected_service_credential_reconnect_required', failurePhase: 'materialization',
                    source: 'spawn_resume', retryable: false, suggestedActions: ['reconnect_profile'],
                } },
            } }
            : refuseResume
            ? { ok: false, errorCode: 'vendor_resume_id_missing', error: 'Native context is unavailable' }
            : { ok: true, result: { status: 'opened', sessionId: 's1' } } });
        if (actionId === 'session.message.send') return Response.json({ v: 1, actionId, execution: {
            ok: true, result: { status: 'accepted', localId: 'frame-input' },
        } });
        throw new Error(`Unexpected frame Action: ${actionId}`);
};
const { SessionView } = await import('./SessionView');
const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');
const { isEmbedWindowContext } = await import('@/embed/isEmbedWindowContext');
const restoreBrowserStorageLock = installBrowserStorageLockBoundary();
afterAll(restoreBrowserStorageLock);
const resumeAndSendActions = () => actions.filter(action => action.path === '/v1/actions/session.open'
    || action.path === '/v1/actions/session.message.send');

describe('inactive Session in the admitted frame realm', () => {
    let previous: ReturnType<typeof storage.getState>;
    beforeEach(async () => {
        previous = storage.getState();
        await (await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage')).prepareSessionDraftPersistenceStorage();
        setRuntimeFetch(request);
        actions.length = 0;
        refuseResume = false;
        reconnectRequired = false;
        poolUnavailable = false;
        directoryMissing = false;
        signedOut = false;
        runtimeReloadRequired = false;
        revoked = false;
        namedRefusalAt = null;
        waitsForPerson = null;
        queue.length = 0;
        encryptedDetail = null;
        failedTurn = null;
        failedActivation = undefined;
        modalState.current?.spies.alert.mockReset();
        storage.setState({ machines: {}, machineListByServerId: {} });
    });
    afterEach(() => { resetRuntimeFetch(); storage.setState(previous, true); });
    it.each(['allowed', 'refused', 'reconnect', 'pool', 'folder-missing', 'signed-out', 'runtime-reload', 'send-only', 'view-only', 'resume-only', 'other-session', 'revoked', 'named-open', 'named-send', 'own-choice'] as const)(
        'shows the inactive composer under Send and retains the draft on typed refusal (%s)', async controls => {
        expect(isEmbedWindowContext()).toBe(true);
        const encryption = await createEmbedEncryption();
        const credentials = { token: `hap_v1_11111111-1111-4111-8111-111111111111_${'A'.repeat(43)}` };
        const canSubmit = ['allowed', 'refused', 'reconnect', 'pool', 'folder-missing', 'signed-out', 'runtime-reload', 'send-only', 'revoked', 'named-open', 'named-send', 'own-choice'].includes(controls);
        const parentGrant = buildEmbedParentGrantV1({ send: controls !== 'view-only', approve: false,
            changeModel: false, models: null, permissionModes: null, sites: [], create: null }, {
            v: 1, ui: { attachments: false }, newChat: null,
            organization: { folderId: null, tagIds: [] }, style: null,
        });
        const grant: ApiTokenGrantV1 = { ...parentGrant,
            actions: { families: controls === 'resume-only' ? [] : parentGrant.actions!.families.filter(family => family !== 'session_targeting'),
                ids: controls === 'send-only' || controls === 'view-only' ? parentGrant.actions!.ids.filter(id => id !== 'session.open')
                    : [...parentGrant.actions!.ids, 'session.open'] },
            targets: { sessions: [controls === 'other-session' ? 's2' : 's1'], machines: [] },
        };
        admittedGrant = grant;
        refuseResume = controls === 'refused';
        reconnectRequired = controls === 'reconnect';
        poolUnavailable = controls === 'pool';
        directoryMissing = controls === 'folder-missing';
        signedOut = controls === 'signed-out';
        runtimeReloadRequired = controls === 'runtime-reload';
        namedRefusalAt = controls === 'named-open' ? 'open' : controls === 'named-send' || controls === 'own-choice' ? 'send' : null;
        namedRefusalCode = controls === 'own-choice' ? 'permission_mode_not_granted' : 'spawn_failed';
        const refusalCode = namedRefusalAt ? namedRefusalCode : controls === 'send-only' ? 'credential_scope_denied'
            : runtimeReloadRequired ? 'SOURCE_RUNTIME_RELOAD_REQUIRED'
            : controls === 'revoked' ? 'invalid_token' : reconnectRequired || poolUnavailable ? 'SPAWN_VALIDATION_FAILED'
            : directoryMissing ? 'SESSION_DIRECTORY_MISSING' : signedOut ? 'agent_signed_out'
                : refuseResume ? 'vendor_resume_id_missing' : null;
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            await sync.create(credentials, encryption.encryption, undefined, {
                scope: { kind: 'embedSession', sessionId: 's1' }, endpointUrl: 'https://session-pane.test',
                accountId: 'account-a', accountMode: 'plain', approvalGranted: false,
                composerOptionsGrant: grant, isCurrent: () => true,
            });
            expect(readSessionOwnerMetadataView(storage.getState().sessions.s1)).toBeNull();
            const navigation = { push: vi.fn(), pushRetainingCurrent: vi.fn(), replace: vi.fn(), back: vi.fn() };
            const binding = resolveAdmittedEmbedServerCredentialAccountScope(endpointUrl);
            if (binding.kind !== 'bound' || !binding.lifetime) throw new Error('Frame admission has no current lifetime');
            const lifetime = binding.lifetime;
            const Wrapper = ({ children }: React.PropsWithChildren) => <InjectedAuthProvider credentials={credentials}>
                <SessionViewerSourceAccountScopeProvider accountLifetime={lifetime}>
                    <AppPaneProvider>{children}</AppPaneProvider>
                </SessionViewerSourceAccountScopeProvider>
            </InjectedAuthProvider>;
            screen = await renderScreen(<DestinationInstanceHost tabId="frame-session" ref={{ kind: 'session', params: { id: 's1' } }}
                pathname="/session/s1" focused visible navigation={navigation}>
                <SessionView id="s1" routeServerId="https://session-pane.test" presentation={{ kind: 'embedded', composer: 'auto', attachments: false, navigation: 'none' }} />
            </DestinationInstanceHost>, { wrapper: Wrapper });
            await flushHookEffects();
            const inputs = () => screen!.tree.findAllByType('AgentInput' as never);
            expect(inputs()).toHaveLength(canSubmit ? 1 : 0);
            if (!canSubmit) {
                expect(resumeAndSendActions()).toHaveLength(0);
                return;
            }
            // The visitor's own message starts the chat. A bare Resume would fail after the owner stopped it, and the
            // frame can't read that, so no visitor is offered one; the owner's prompt library stays out too.
            expect(inputs()[0]!.props.connectionStatus?.action).toBeUndefined();
            expect(inputs()[0]!.props.promptLibrary).toBe('none');
            expect(storage.getState().machines).toEqual({});
            await act(async () => { inputs()[0]!.props.onChangeText('Continue this conversation'); });
            expect(readComposerText(inputs()[0]!)).toBe('Continue this conversation');
            // Revocation can happen after the last admitted capability projection.
            revoked = controls === 'revoked';
            await act(async () => { inputs()[0]!.props.onSend(); });
            await vi.waitFor(() => expect(resumeAndSendActions().map(action => action.path)).toEqual(refusalCode && namedRefusalAt !== 'send'
                ? ['/v1/actions/session.open'] : ['/v1/actions/session.open', '/v1/actions/session.message.send']));
            await vi.waitFor(() => expect(inputs()[0]!.props.isSending).toBe(false));
            expect(resumeAndSendActions()[0]?.body).toMatchObject({ target: { kind: 'session', sessionId: 's1' }, input: { sessionId: 's1', intent: 'resume' } });
            // The computer that passes it on keeps this, so the visitor's message still reads as their own.
            if (!refusalCode) expect(resumeAndSendActions()[1]?.body).toMatchObject({ input: { messageMeta: { sentFrom: 'web' } } });
            if (reconnectRequired || poolUnavailable || directoryMissing || signedOut || runtimeReloadRequired) {
                // Only the owner can go on. Home keeps the message; the visitor reads no reason and finds no way into settings.
                await vi.waitFor(() => expect(queue).toHaveLength(1));
                expect(queue[0]).toMatchObject({ requestedAction: { v: 1, kind: 'send_now' },
                    content: { t: 'plain', v: { content: { text: 'Continue this conversation' } } } });
                await vi.waitFor(() => expect(readComposerText(inputs()[0]!)).toBe(''));
                expect(modalState.current?.spies.alert).not.toHaveBeenCalled();
                expect(screen.findByTestId('session-directory-missing')).toBeNull();
                expect(navigation.push).not.toHaveBeenCalled();
                expect(resumeAndSendActions()).toHaveLength(1);
                return;
            }
            expect(readComposerText(inputs()[0]!)).toBe(refusalCode ? 'Continue this conversation' : '');
            if (refusalCode) {
                // Home didn't take the message: it stays in the field, and one sentence names nothing of the owner's.
                // What the visitor chose or may not do is theirs to know, in the app's own words.
                const [title, message, buttons] = modalState.current?.spies.alert.mock.calls.at(-1) ?? [];
                expect([title, message]).toEqual(['common.error', controls === 'own-choice' ? 'session.pendingMessages.admissionRejected.permissionModeNotGranted'
                    : controls === 'send-only' ? 'errors.permissionDenied' : 'common.requestFailed']);
                expect(buttons?.map(button => button.text)).toEqual(['approvals.technicalDetails', 'common.ok']);
                const technical = buttons?.find(button => button.text === 'approvals.technicalDetails');
                expect(technical?.onPress).toBeTypeOf('function');
                await act(async () => { technical?.onPress?.(); });
                const details = modalState.current?.spies.alert.mock.calls.at(-1)?.[1];
                expect(readActionFailureDetails((details))).toMatchObject({ code: refusalCode, ...(namedRefusalAt === 'send' ? {} : { phase: 'session.open' }) });
                expect(JSON.stringify(modalState.current?.spies.alert.mock.calls)).not.toMatch(/Acme|studio-mac|private|owner@/);
                expect(queue).toHaveLength(0);
                expect(resumeAndSendActions()).toHaveLength(namedRefusalAt === 'send' ? 2 : 1);
            } else expect(modalState.current?.spies.alert).not.toHaveBeenCalled();
            expect(readSessionOwnerMetadataView(storage.getState().sessions.s1)).toBeNull();
        } finally {
            await screen?.unmount();
            sync.disposeEmbedSession();
            encryption.dispose();
        }
    });

    it('says only that nobody can answer when sending a queued message now is refused', async () => {
        const { sendPendingMessageWithIntent } = await import('@/components/sessions/pending/pendingMessageSendActions');
        await sendPendingMessageWithIntent({ sessionId: 's1', expectedAccountId: 'account-a', session: sourceSession, deliveryIntent: 'deliver_and_resume',
            message: { id: 'p1', localId: 'p1', createdAt: 1, updatedAt: 1, text: 'Hello', rawRecord: {} },
            executor: { execute: async () => ({ ok: false, errorCode: 'agent_signed_out', error: OWNER_REASON }) } });
        expect(modalState.current?.spies.alert.mock.calls).toEqual([['session.embedded.nobodyCanAnswer']]);
    });

    it('gives a refused message in the queue no reason and no repair of the owner\'s', async () => {
        const { getPendingDeliveryBlockedReasonPresentation, resolveSessionDeliveryFailure } = await import('@/components/sessions/pending/pendingMessageVisualState');
        const message = { id: 'p1', localId: 'p1', createdAt: 1, updatedAt: 1, text: 'Hello', rawRecord: {}, pendingDeliveryStatus: 'blocked' as const };
        const runtimeIssueV1 = { v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const, source: 'agent_session_error' as const,
            occurredAt: 1, code: 'provider_error', sanitizedPreview: OWNER_REASON };
        const rejected = { ...message, pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance' as const, pendingDeliveryRuntimeIssue: runtimeIssueV1 };
        expect(getPendingDeliveryBlockedReasonPresentation(rejected).message).toBeUndefined();
        const needsAccount = { ...message, pendingDeliveryBlockedReason: 'runtime_config_blocked' as const, pendingDeliveryRuntimeIssue: runtimeIssueV1 };
        expect(resolveSessionDeliveryFailure([needsAccount], sourceSession, false)).toBeNull();
        expect(getPendingDeliveryBlockedReasonPresentation(needsAccount)).toMatchObject({
            message: 'session.embedded.messageWaits', waitsForOwner: true,
        });
        const notStarted = { ...message, pendingDeliveryBlockedReason: 'session_input_target_unavailable' as const };
        expect(getPendingDeliveryBlockedReasonPresentation(notStarted, false, { ...sourceSession, active: false }))
            .toMatchObject({ message: 'session.embedded.messageWaits' });
    });

    it.each(['queued', 'blocked'] as const)('shows a failed start once for the visitor with a %s message', async status => {
        failedActivation = { requestId: 'held-input', requestedAt: 200, status: 'failed', failureCode: 'runtime_start_failed' };
        queue.push({
            localId: 'held-input', position: 0, createdAt: 200, updatedAt: 201, status: 'queued', messageRole: 'user',
            requestedAction: { v: 1, kind: 'send_now' },
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Keep my message' } } },
            deliveryStatus: status === 'blocked' ? { status, reason: 'runtime_config_blocked' } : { status },
        });
        const encryption = await createEmbedEncryption();
        const credentials = { token: `hap_v1_11111111-1111-4111-8111-111111111111_${'A'.repeat(43)}` };
        const grant: ApiTokenGrantV1 = { ...buildEmbedParentGrantV1({ send: true, approve: false, changeModel: false, models: null, permissionModes: null,
            sites: [], create: null }, { v: 1, ui: { attachments: false }, newChat: null, organization: { folderId: null, tagIds: [] }, style: null }),
            actions: { families: [], ids: ['session.open', 'session.message.send'] },
            targets: { sessions: ['s1'], machines: [] } };
        admittedGrant = grant;
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            await sync.create(credentials, encryption.encryption, undefined, {
                scope: { kind: 'embedSession', sessionId: 's1' }, endpointUrl, accountId: 'account-a', accountMode: 'plain', approvalGranted: false,
                composerOptionsGrant: grant, isCurrent: () => true,
            });
            const binding = resolveAdmittedEmbedServerCredentialAccountScope(endpointUrl);
            if (binding.kind !== 'bound' || !binding.lifetime) throw new Error('Frame admission has no current lifetime');
            const lifetime = binding.lifetime;
            const waiting = queue.pop()!;
            const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text: 'Keep my message' }, meta: {} };
            storage.getState().upsertPendingMessage('s1', {
                id: 'held-input', localId: 'held-input', source: 'local_outbound', createdAt: 200, updatedAt: 200,
                text: 'Keep my message', rawRecord,
            });
            const { savePendingOutboxMessage } = await import('@/sync/domains/state/pendingOutboxPersistence');
            await savePendingOutboxMessage({
                sessionId: 's1', localId: 'held-input', createdAt: 200, text: 'Keep my message', rawRecord,
                request: { v: 1, body: JSON.stringify({ localId: 'held-input', content: { t: 'plain', v: rawRecord },
                    messageRole: 'user', requestedAction: { v: 1, kind: 'send_now' } }) },
            }, lifetime.scope);
            await sync.fetchPendingMessages('s1', undefined, undefined, { accountLifetime: lifetime });
            const rowsWhileHomeIsEmpty = storage.getState().sessionPending.s1?.messages;
            queue.push(waiting);
            screen = await renderScreen(<DestinationInstanceHost tabId="frame-session" ref={{ kind: 'session', params: { id: 's1' } }}
                pathname="/session/s1" focused visible navigation={{ push: vi.fn(), pushRetainingCurrent: vi.fn(), replace: vi.fn(), back: vi.fn() }}>
                <SessionView id="s1" routeServerId={endpointUrl} presentation={{ kind: 'embedded', composer: 'auto', attachments: false, navigation: 'none' }} />
            </DestinationInstanceHost>, { wrapper: ({ children }: React.PropsWithChildren) => <InjectedAuthProvider credentials={credentials}>
                <SessionViewerSourceAccountScopeProvider accountLifetime={lifetime}><AppPaneProvider>{children}</AppPaneProvider></SessionViewerSourceAccountScopeProvider>
            </InjectedAuthProvider> });
            await flushHookEffects();
            await act(async () => { await sync.fetchPendingMessages('s1'); });
            expect(storage.getState().sessions.s1?.pendingActivationAuthorization).toEqual(failedActivation);
            const pendingMessages = storage.getState().sessionPending.s1?.messages ?? [];
            expect(pendingMessages).toEqual([
                expect.objectContaining({ localId: 'held-input', pendingDeliveryStatus: status === 'blocked' ? 'blocked' : 'server_queued' }),
            ]);
            const composer = screen.tree.findByType('AgentInput' as never);
            if (status === 'blocked') {
                expect(composer.props.connectionStatus).toMatchObject({ text: 'session.pendingMessages.indicator', isPulsing: false });
            } else {
                expect(composer.props.connectionStatus).toMatchObject({ text: 'session.embedded.messageWaits' });
                expect(composer.props.connectionStatus.action).toBeUndefined();
            }
            expect(rowsWhileHomeIsEmpty).toEqual([
                expect.objectContaining({ localId: 'held-input', source: 'local_outbound', pendingOutboxScope: lifetime.scope }),
            ]);
        } finally {
            await screen?.unmount();
            sync.disposeEmbedSession();
            encryption.dispose();
        }
    });

    it.each(['usage_limit', 'agent_startup_failed'] as const)('says of a failed turn only that it failed, with no card, cause or repair (%s)', async code => {
        failedTurn = { latestTurnStatus: 'failed', latestTurnStatusObservedAt: 100, lastRuntimeIssue: { v: 1, scope: 'primary_session', status: 'failed', code,
            source: code === 'usage_limit' ? 'usage_limit' : 'agent_session_error', occurredAt: 100, agentId: 'codex', sanitizedPreview: OWNER_REASON,
            ...(code === 'usage_limit' ? { usageLimit: { v: 1 as const, resetAtMs: null, retryAfterMs: null, quotaScope: 'account' as const, recoverability: 'wait' as const, planType: 'Acme' } }
                : { failureCause: { phase: 'client_start' as const, failureReason: 'unknown' as const, providerErrorMessage: OWNER_REASON } }) } };
        const encryption = await createEmbedEncryption();
        const credentials = { token: `hap_v1_11111111-1111-4111-8111-111111111111_${'A'.repeat(43)}` };
        const grant: ApiTokenGrantV1 = { ...buildEmbedParentGrantV1({ send: true, approve: false, changeModel: false, models: null, permissionModes: null,
            sites: [], create: null }, { v: 1, ui: { attachments: false }, newChat: null, organization: { folderId: null, tagIds: [] }, style: null }),
            targets: { sessions: ['s1'], machines: [] } };
        admittedGrant = grant;
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            await sync.create(credentials, encryption.encryption, undefined, {
                scope: { kind: 'embedSession', sessionId: 's1' }, endpointUrl, accountId: 'account-a', accountMode: 'plain', approvalGranted: false,
                composerOptionsGrant: grant, isCurrent: () => true,
            });
            const binding = resolveAdmittedEmbedServerCredentialAccountScope(endpointUrl);
            if (binding.kind !== 'bound' || !binding.lifetime) throw new Error('Frame admission has no current lifetime');
            const lifetime = binding.lifetime;
            screen = await renderScreen(<DestinationInstanceHost tabId="frame-session" ref={{ kind: 'session', params: { id: 's1' } }}
                pathname="/session/s1" focused visible navigation={{ push: vi.fn(), pushRetainingCurrent: vi.fn(), replace: vi.fn(), back: vi.fn() }}>
                <SessionView id="s1" routeServerId={endpointUrl} presentation={{ kind: 'embedded', composer: 'auto', attachments: false, navigation: 'none' }} />
            </DestinationInstanceHost>, { wrapper: ({ children }: React.PropsWithChildren) => <InjectedAuthProvider credentials={credentials}>
                <SessionViewerSourceAccountScopeProvider accountLifetime={lifetime}><AppPaneProvider>{children}</AppPaneProvider></SessionViewerSourceAccountScopeProvider>
            </InjectedAuthProvider> });
            await flushHookEffects();
            // Read from Home, and failed for the frame too; the rest of the failure stays out of it.
            expect(storage.getState().sessions.s1).toMatchObject({ latestTurnStatus: 'failed', lastRuntimeIssue: { status: 'failed', occurredAt: 100 } });
            expect(screen.getTextContent()).not.toMatch(/startFailure|usageLimitRecovery|Acme/);
            expect(JSON.stringify(screen.tree.findByType('AgentInput' as never).props.connectionStatus ?? null)).not.toMatch(/startFailure|usageLimit|Acme/);
            expect(JSON.stringify(storage.getState().sessions.s1?.lastRuntimeIssue)).not.toMatch(/Acme|studio-mac|private|owner@|codex|usage/);
        } finally {
            await screen?.unmount();
            sync.disposeEmbedSession();
            encryption.dispose();
        }
    });

    it.each(['open', 'send', 'encrypted'] as const)('leaves a message with Home when nobody can answer, and says only that (%s)', async refusedAt => {
        const encryption = await createEmbedEncryption();
        const encrypted = refusedAt === 'encrypted';
        let sessionKey: string | null = null;
        if (encrypted) {
            const dataKey = new Uint8Array(32).fill(19);
            const owner = await createEmbedEncryption();
            await owner.encryption.initializeSessions(new Map([['s1', dataKey]]));
            sessionKey = encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'session', suite: 'legacy', dataKey,
                recipientPublicKey: decodeBase64(encryption.embedPublicKey, 'base64url'), randomBytes: n => new Uint8Array(n).fill(5) }), 'base64');
            encryptedDetail = { id: 's1', createdAt: 1, updatedAt: 1, seq: 0, active: false, activeAt: 100, encryptionMode: 'e2ee', dataEncryptionKey: null,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: await owner.encryption.getSessionEncryption('s1')!.encryptRaw({ v: 1 }),
                agentStateVersion: 0, agentState: null, pendingCount: 0, pendingVersion: 0, share: { accessLevel: 'edit', canApprovePermissions: false },
                responsibleAccountId: null, responsibleAccount: null,
                effectiveAccess: { v: 1, level: 'edit', sources: [], capabilities: projectLegacySessionAccessCapabilitiesV1({ level: 'edit' }) } };
        }
        const credentials = { token: `hap_v1_11111111-1111-4111-8111-111111111111_${'A'.repeat(43)}` };
        const grant: ApiTokenGrantV1 = { ...buildEmbedParentGrantV1({ send: true, approve: false, changeModel: false, models: null, permissionModes: null,
            sites: [], create: null }, { v: 1, ui: { attachments: false }, newChat: null, organization: { folderId: null, tagIds: [] }, style: null }),
            targets: { sessions: ['s1'], machines: [] } };
        admittedGrant = grant;
        waitsForPerson = encrypted ? null : refusedAt;
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            await sync.create(credentials, encryption.encryption, undefined, {
                scope: { kind: 'embedSession', sessionId: 's1' }, endpointUrl, accountId: 'account-a', accountMode: encrypted ? 'e2ee' : 'plain', sessionKey, approvalGranted: false,
                composerOptionsGrant: grant, isCurrent: () => true,
            });
            const binding = resolveAdmittedEmbedServerCredentialAccountScope(endpointUrl);
            if (binding.kind !== 'bound' || !binding.lifetime) throw new Error('Frame admission has no current lifetime');
            const lifetime = binding.lifetime;
            screen = await renderScreen(<DestinationInstanceHost tabId="frame-session" ref={{ kind: 'session', params: { id: 's1' } }}
                pathname="/session/s1" focused visible navigation={{ push: vi.fn(), pushRetainingCurrent: vi.fn(), replace: vi.fn(), back: vi.fn() }}>
                <SessionView id="s1" routeServerId={endpointUrl} presentation={{ kind: 'embedded', composer: 'auto', attachments: false, navigation: 'none' }} />
            </DestinationInstanceHost>, { wrapper: ({ children }: React.PropsWithChildren) => <InjectedAuthProvider credentials={credentials}>
                <SessionViewerSourceAccountScopeProvider accountLifetime={lifetime}><AppPaneProvider>{children}</AppPaneProvider></SessionViewerSourceAccountScopeProvider>
            </InjectedAuthProvider> });
            await flushHookEffects();
            const input = () => screen!.tree.findByType('AgentInput' as never);
            await act(async () => { input().props.onChangeText('Is anybody there?'); });
            await act(async () => { input().props.onSend(); });
            await vi.waitFor(() => expect(queue).toHaveLength(1));
            expect(queue[0]).toMatchObject({ requestedAction: { v: 1, kind: 'send_now' } });
            if (encrypted) {
                // Only its owner can resume an encrypted chat, so the frame doesn't ask for it, and Home reads no text.
                expect(resumeAndSendActions()).toHaveLength(0);
                expect(JSON.stringify(queue[0])).not.toContain('Is anybody there?');
            } else expect(queue[0]).toMatchObject({ content: { t: 'plain', v: { content: { text: 'Is anybody there?' } } } });
            expect(queue[0]).not.toHaveProperty('resumeWhenAvailable', false);
            await vi.waitFor(() => expect(readComposerText(input())).toBe(''));
            expect(modalState.current?.spies.alert).not.toHaveBeenCalled();
            await act(async () => { await sync.fetchPendingMessages('s1'); });
            expect(input().props.connectionStatus).toMatchObject({ text: 'session.embedded.messageWaits' });
            expect(input().props.connectionStatus.action).toBeUndefined();
            // Somebody started the computer and the message was taken: the line leaves by itself.
            queue.length = 0;
            await act(async () => { await sync.fetchPendingMessages('s1'); });
            expect(input().props.connectionStatus?.text).not.toBe('session.embedded.messageWaits');
        } finally {
            await screen?.unmount();
            sync.disposeEmbedSession();
            encryption.dispose();
        }
    });
});
