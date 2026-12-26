import { installationRecipientAnswerFixture } from '../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { answerOtherComputerSignInForTests } from '@/dev/testkit/fixtures/otherComputerSignIn';
import 'fake-indexeddb/auto';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import {
    DaemonContributionRegistryProjectionDescribeResponseSchema,
    PluginProjectionV2Schema,
    type PluginProjectedComposerAttachmentEntryV1,
    type PluginProjectionV2,
} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { SessionPendingMessageComposerAdmissionPrepareRequestV1Schema } from '@happier-dev/protocol/sessions/userMessageRpc';
import { MachineAgentInventoryItemSchema } from '@happier-dev/protocol/capabilities/machineAgentInventory';
import { RPC_METHODS, SESSION_RPC_METHODS, RPC_ERROR_CODES } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { createReactNavigationNativeMock } from '@/dev/testkit/mocks/reactNavigation';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import { renderScreen, findTestInstanceByTypeWithProps } from '@/dev/testkit/render/renderScreen';
import { createSessionFixture, createSessionAccessFixture, createPlainSessionByIdResponseFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { SessionCurrentProjectionRecordV1Schema } from '@happier-dev/protocol/sessions/listing/response';
import { createSessionMetadataHttpBoundary } from '@/dev/testkit/harness/sessionMetadataHttpBoundary';
import { resolveMachineReachability } from '@/sync/domains/machines/reachability/machineReachability';
import { createMachineFixture, createPlainMachineRowFixture, createMachineReadBatchResponseFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import type { createModalModuleMock } from '@/dev/testkit/mocks/modal';
import type { Session, PendingMessage } from '@/sync/domains/state/storageTypes';
import type { ResumeSessionResult } from '@/sync/ops/sessions';
import { installSessionShellCommonModuleMocks } from './sessionShellTestHelpers';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';
import { installLegacyNativeMmkvBoundaryForTest } from '@/dev/testkit/harness/persistentUiState';
import { publishMachineActivityForTest } from '@/dev/testkit/harness/machinePresence';
import { createExternalActionAccountHttpBoundary, type ExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createArtifactStoreBoundary } from '@/dev/testkit/harness/artifactStoreBoundary';
import { replayApprovedAsDaemon } from '@/dev/testkit/harness/approvalInbox';
import { StoredApprovalRequestSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { PendingResetStartBindingV1Schema } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { buildProviderAccountUsageRecordId, ProviderAccountUsageSnapshotV1Schema, type ProviderAccountUsageSnapshotV1 } from '@happier-dev/protocol/connect/account-usage-primitives';
import { buildApprovalRequestArtifactHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { SESSION_MESSAGE_SEND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { parseActionExecuteFailure, projectActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { actionSpecToActionDefinitionV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { getActionSpec, SessionSendMessageInputSchema, type SessionMessageSendAuthoredInput } from '@happier-dev/protocol/actions/actionSpecs';
import { SessionMessageSendResultV1Schema, type SessionMessageSendResultV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { ExternalActionRequestEnvelopeV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1, signExternalActionApprovalInputV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import sodium from 'libsodium-wrappers';
import { tryWriteServerEnabledBitInPlace } from '@happier-dev/protocol/features/serverEnabledBit';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol/providers/ids';
import { ManagedMachineV1Schema, type ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import type { AgentInputStatusBadge } from '@/components/sessions/agentInput/agentInputContracts';
import type { SessionViewPresentation } from './embedded/embeddedSessionPresentation';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readComposerText } from '@/dev/testkit/readComposerText';
import { getSessionDraftDocumentFieldValue } from '@/sync/ops/sessionDrafts/sessionDraftDocumentFields';

// The shell statically imports Sync before the pane harness can bind its Socket.
vi.mock('socket.io-client', async (importOriginal) => (
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal)
));
// Substitute Metro's lazy loader only; the public factory and Action admission remain real.

vi.mock('@/sync/ops/actions/frontDoorRuntimeActionExecutor', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/sync/ops/actions/frontDoorRuntimeActionExecutor')>();
    const { createFrontDoorActionExecuteForVitest } = await import('@/dev/testkit/harness/frontDoorActionExecutorBoundary');
    return { ...original, createFrontDoorActionExecute: createFrontDoorActionExecuteForVitest(original) };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const previousDev = (globalThis as { __DEV__?: boolean }).__DEV__;
const routerPushSpy = vi.hoisted(() => vi.fn());
const modalMockState = vi.hoisted(() => ({
    current: null as ReturnType<typeof createModalModuleMock> | null,
}));
const themeColors = vi.hoisted(() => ({
    text: '#000',
    textSecondary: '#666',
    textLink: '#00f',
    surface: '#fff',
    surfaceHigh: '#f5f5f5',
    divider: '#ddd',
    border: '#ddd',
    indigo: '#5856D6',
    accent: {
        blue: '#007AFF',
        green: '#34C759',
        orange: '#FF9500',
        yellow: '#FFCC00',
        red: '#FF3B30',
        indigo: '#5856D6',
        purple: '#AF52DE',
    },
    modal: { border: '#ddd' },
    input: { background: '#f5f5f5' },
    header: { tint: '#000' },
    status: { error: '#f00' },
    radio: { active: '#007AFF' },
    shadow: { color: '#000', opacity: 0.2 },
    box: {
        warning: {
            background: '#fffbe6',
            border: '#ffe58f',
            text: '#8c6d1f',
        },
    },
    groupped: { background: '#F5F5F5', chevron: '#C7C7CC', sectionTitle: '#8E8E93' },
}));

vi.mock('expo-linear-gradient', () => ({
    LinearGradient: 'LinearGradient',
}));
vi.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));
vi.mock('react-native-safe-area-context', () => ({
    initialWindowMetrics: null,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    // No provider here: the optional-insets owner falls back to its own zero context.
    SafeAreaInsetsContext: undefined,
}));
vi.mock('expo-router/build/react-navigation/native/index', () => ({
    ...createReactNavigationNativeMock(),
    useFocusEffect: () => {},
    useIsFocused: () => true,
}));
installSessionShellCommonModuleMocks({
    reactNative: async () => {
        const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeWebMock({
            View: 'View',
            Text: 'Text',
            Pressable: 'Pressable',
            ActivityIndicator: 'ActivityIndicator',
            Easing: {
                bezier: vi.fn(() => ({})),
                linear: {},
            },
            Animated: {
                View: 'Animated.View',
                Value: class {
                    private _value: number;

                    constructor(value: number) {
                        this._value = value;
                    }

                    interpolate() {
                        return this;
                    }
                },
                timing: () => ({
                    start: (callback?: any) => callback?.({ finished: true }),
                }),
            },
            AccessibilityInfo: {
                isReduceMotionEnabled: vi.fn(async () => false),
                addEventListener: vi.fn(() => ({ remove: vi.fn() })),
            },
            Dimensions: {
                get: () => ({ width: 800, height: 600, scale: 2, fontScale: 1 }),
            },
            useWindowDimensions: () => ({ width: 1200, height: 800 }),
            Platform: {
                OS: 'ios',
                select: (spec: Record<string, unknown>) =>
                    spec && Object.prototype.hasOwnProperty.call(spec, 'ios')
                        ? (spec as any).ios
                        : (spec as any).default,
            },
        });
    },
    unistyles: async () => {
        const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
        return createUnistylesMock({
            theme: themeColors,
        });
    },
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        return createExpoRouterMock({
            pathname: '/',
            router: {
                push: (...args: any[]) => routerPushSpy(...args),
                back: vi.fn(),
                replace: vi.fn(),
                setParams: vi.fn(),
            },
        }).module;
    },
    text: async () => {
        const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
        const translateWithParams = createTextModuleMock().t;
        return createTextModuleMock({
            translate: (key, params) => key === 'sessionDirectoryRecovery.title' ? translateWithParams(key, params) : key,
        });
    },
    modal: async () => {
        const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
        const modalMock = createModalModuleMock({ confirmResult: true });
        modalMockState.current = modalMock;
        return modalMock.module;
    },
});

 // The shared shell helper's legacy domain stubs are not boundaries. Load the
 // actual owners before the runtime harness and SessionView import them.
vi.doUnmock('@/sync/domains/state/storage');
vi.doUnmock('@/hooks/session/useDraft');
vi.doUnmock('@/agents/registry/registryUiBehavior');

vi.mock('@/components/sessions/transcript/AgentContentView', () => ({
    AgentContentView: (props: any) => React.createElement('AgentContentView', props, props.input ?? null),
}));
vi.mock('@/components/sessions/shell/view/SessionPaneHeader', () => ({
    SessionPaneHeader: () => null,
}));
vi.mock('@/components/sessions/transcript/ChatList', () => ({
    ChatList: () => null,
}));
vi.mock('@/components/ui/empty/EmptyMessages', () => ({
    EmptyMessages: () => null,
}));
vi.mock('@/components/ui/forms/Deferred', () => ({
    Deferred: (props: any) => React.createElement(React.Fragment, null, props.children),
}));
vi.mock('@/components/sessions/actions/SessionHeaderActionMenu', () => ({
    SessionHeaderActionMenu: () => null,
}));

vi.mock('@/components/sessions/agentInput', () => ({
    AgentInput: (props: any) => React.createElement('AgentInput', props),
}));

// Remaining presentation-only stubs are P2-deferred. No queue, custody,
// lifecycle, feature policy, projection, or Account owner is replaced here.
vi.mock('@/voice/session/voiceSession', () => ({
    useVoiceSessionSnapshot: () => ({ status: 'disconnected' }),
    voiceSessionManager: {},
}));
vi.mock('@/utils/timing/runAfterInteractionsWithFallback', () => ({
    runAfterInteractionsWithFallback: () => () => {},
}));

type HttpWrite = Readonly<{ url: URL; method: string; body: Record<string, unknown>; authorization: string | null }>;
type RpcCall = Readonly<{ targetId: string; method: string; payload: unknown; token: unknown }>;
const httpWrites: HttpWrite[] = [];
const pendingReads: string[] = [];
const rpcCalls: RpcCall[] = [];
let enqueueResponse: (write: HttpWrite) => Promise<Response>;
type ComposerSendInput = Extract<SessionMessageSendAuthoredInput, { message: string }>;
const homeSends: Array<Readonly<{ input: ComposerSendInput; localId: string; machineId: string }>> = [];
const homeOrigin = 'https://session-pane.test';
let sendHome: ExternalActionAccountHttpBoundary | undefined;
let descriptorHome: ExternalActionAccountHttpBoundary | undefined;
const unavailableHomeSendRefusal = {
    ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
} as const satisfies ActionExecuteFailure;
const offlineHomeSendRefusal = {
    ...unavailableHomeSendRefusal,
    details: { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' },
};
type HomeSendResult = SessionMessageSendResultV1 | ActionExecuteFailure;
let homeShowsMachine = true;
let homeSendResult: (localId: string) => HomeSendResult | Promise<HomeSendResult>;
let resumeResponse: (call: RpcCall) => Promise<ResumeSessionResult>;
let guestResumeHttp: Readonly<{ machine: ReturnType<typeof createPlainMachineRowFixture>;
    request: (input: Parameters<import('@/utils/system/runtimeFetch').RuntimeFetch>[0],
        init: Parameters<import('@/utils/system/runtimeFetch').RuntimeFetch>[1]) => Promise<Response | null> }> | null = null;
let sessionOpenDisabled = false;
let sessionOpenAskFirst = false;
let resetStartAskFirst = false;
let pendingProtocolVersion = 5;
let providerBindingAnswer: (() => unknown) | null = null;
let resetQuotaSnapshot: ProviderAccountUsageSnapshotV1 | null = null;
let heldResetQuotaRead: Readonly<{ entered(): void; release: Promise<void> }> | null = null;
let managedInspectAskFirst = false;
let managedWakeMachine: ManagedMachineV1 | null = null;
let managedRecoveryCreatesAsk = false;
let homeKeepsMessageQueued = false;
let pendingReadOverride: (() => Response | Promise<Response>) | null = null;
let inventoryReadOverride: (() => Promise<Response>) | null = null;
let managedReadGate: Promise<void> | null = null;
let approvalArtifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
let projection: PluginProjectionV2 = PluginProjectionV2Schema.parse({ v: 2, generation: 1, familiesById: {} });

function configureSocket(socket: Socket) {
    // Socket.IO is the external transport boundary. Its actual listener and
    // acknowledgement owners remain in use; no Sync or lifecycle method is spied.
    configureConnectedServerSocketBoundary(socket);
    vi.spyOn(socket, 'timeout').mockReturnValue(socket);
    // Fire-and-forget presence/demand packets also cross this cold Socket
    // boundary; no Engine.IO connection is created by the fixture.
    vi.spyOn(socket, 'emit').mockReturnValue(socket);
    vi.spyOn(socket, 'emitWithAck').mockImplementation(async (event: string, payload: unknown) => {
        if (event !== SOCKET_RPC_EVENTS.CALL) return { v: 1, ok: true, admittedSessionIds: [] };
        if (!payload || typeof payload !== 'object' || !('method' in payload)
            || typeof payload.method !== 'string' || !('params' in payload)) throw new Error('Malformed Socket RPC fixture request');
        const separator = payload.method.indexOf(':');
        const call: RpcCall = {
            targetId: payload.method.slice(0, separator), method: payload.method.slice(separator + 1),
            payload: payload.params, token: typeof socket.auth === 'object' ? socket.auth.token : undefined,
        };
        rpcCalls.push(call);
        if (!homeShowsMachine) return { ok: false, error: 'Forbidden', errorCode: RPC_ERROR_CODES.FORBIDDEN };
        if (call.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
            return { ok: true, result: DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1, projection }) };
        }
        if (call.method === RPC_METHODS.CAPABILITIES_DETECT) {
            const { agentId: _agentId, title: _title, ...data } = MachineAgentInventoryItemSchema.parse({
                agentId: 'codex', title: 'Codex', installed: true, version: '1', latestVersion: '1',
                update: { supported: false, command: null }, signIn: { status: 'signedIn', loginSupport: 'status_only' },
                platform: { supported: true }, install: { available: false, mode: 'manual', sizeBytes: null, guideUrl: null }, dependencies: [],
            });
            return { ok: true, result: { protocolVersion: 1, results: {
                'cli.codex': { ok: true, checkedAt: Date.now(), data },
            } } };
        }
        if (call.method === RPC_METHODS.SPAWN_HAPPY_SESSION || call.method === RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE) {
            return { ok: true, result: await resumeResponse(call) };
        }
        if (call.method === RPC_METHODS.STOP_SESSION) return { ok: true, result: { status: 'stopped' } };
        if (call.method === RPC_METHODS.DAEMON_PROVIDERS_BINDING_STATUS && providerBindingAnswer) return providerBindingAnswer();
        if (call.method === SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_PREPARE_V1) {
            const request = SessionPendingMessageComposerAdmissionPrepareRequestV1Schema.parse(call.payload);
            return { ok: true, result: { ok: true, text: request.text, structuredInput: request.structuredInput, stagedMediaHandles: [] } };
        }
        if (call.method === SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_ACCEPTED_V1
            || call.method === SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_ABANDONED_V1) {
            return { ok: true, result: { ok: true } };
        }
        return { ok: false, error: 'RPC method not found', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
    });
}

const { readActionFailureDetails } = await import('@/dev/testkit/fixtures/actionFailureDetails');
const { configureConnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
const { installSessionPaneRuntimeTestHarness } = await import('../panes/sessionPaneRuntimeTestHarness');
const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
const { storage } = await import('@/sync/domains/state/storageStore');
const { clearSessionDraftValuesForSession, readSessionDraftValue, writeSessionDraftValue } = await import('@/dev/testkit/sessionDraftRepositoryTestkit');
function ownerMachineRow(id: string) {
    return {
        ...(id === sendHome?.machine.id ? sendHome.machine : createPlainMachineRowFixture({ id, accountId: 'account-a' })),
        operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } },
        operationProtocolCapabilitiesRevision: 1 };
}

const runtime = installSessionPaneRuntimeTestHarness({
    sessionSeq: 0,
    configureSocket,
    credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) },
    features: () => {
        const response = createRootLayoutFeaturesResponse();
        if (providerBindingAnswer) tryWriteServerEnabledBitInPlace(response, 'providers', true);
        return { ...response, capabilities: { ...response.capabilities, session: {
            ...response.capabilities.session, pendingInput: { protocolVersion: pendingProtocolVersion },
        } } };
    },
    request: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method ?? 'GET';
        const guestResponse = await guestResumeHttp?.request(input, init);
        if (guestResponse) return guestResponse;
        if (url.pathname === '/v1/machines/read-batch' && method === 'POST') {
            return createMachineReadBatchResponseFixture(init?.body, id => id === 'm-target' && homeShowsMachine
                ? guestResumeHttp?.machine ?? ownerMachineRow(id) : null);
        }
        if (method === 'GET' && url.pathname === '/v2/sessions/s1/pending') {
            pendingReads.push(url.pathname);
            if (pendingReadOverride) return pendingReadOverride();
        }
        if (method === 'GET' && url.pathname === '/v1/machines') {
            if (inventoryReadOverride) return inventoryReadOverride();
            const state = storage.getState();
            const machines = state.profileScope ? state.machineListByServerId[state.profileScope.serverId] ?? [] : [];
            return Response.json(machines.map(machine => ({
                ...ownerMachineRow(machine.id),
                active: machine.active, activeAt: machine.activeAt,
                metadata: encodePlainMachineStoredContent(machine.metadata), metadataVersion: machine.metadataVersion,
                daemonState: machine.daemonState ? encodePlainMachineStoredContent(machine.daemonState) : null,
                daemonStateVersion: machine.daemonStateVersion,
            })));
        }
        if (resetQuotaSnapshot && url.pathname.startsWith('/v4/connect/qualified/provider-account-usage/')) {
            if (url.pathname.endsWith('/sources/resolve') && heldResetQuotaRead) {
                heldResetQuotaRead.entered();
                // A cancelled request may still receive a late response from the transport.
                await heldResetQuotaRead.release;
            }
            const record = { content: { t: 'plain', v: resetQuotaSnapshot },
                metadata: { fetchedAt: resetQuotaSnapshot.fetchedAtMs, staleAfterMs: resetQuotaSnapshot.staleAfterMs, status: 'ok' },
                sources: [resetQuotaSource] };
            if (url.pathname.endsWith('/sources/resolve')) return Response.json({ source: resetQuotaSource,
                recordId: resetQuotaSnapshot.recordId, providerAccountId: resetQuotaSnapshot.recordKey.accountSubjectId,
                fetchedAt: resetQuotaSnapshot.fetchedAtMs, staleAfterMs: resetQuotaSnapshot.staleAfterMs });
            if (url.pathname.endsWith('/history')) return Response.json({ entries: [{ id: 'history-1',
                observedAtMs: resetQuotaSnapshot.fetchedAtMs, record }], nextCursor: null });
            if (url.pathname.endsWith('/record')) return Response.json(record);
        }
        if (url.pathname === '/v1/machines/managed/actions/get' && managedWakeMachine) {
            await managedReadGate;
            return Response.json(managedWakeMachine);
        }
        if (url.pathname === '/v1/machines/managed/actions/list' && managedWakeMachine) return Response.json({ machines: [managedWakeMachine] });
        if (url.pathname === '/v2/account/settings' && (sessionOpenDisabled || sessionOpenAskFirst || managedInspectAskFirst || resetStartAskFirst)) return Response.json({
            version: 1, content: { t: 'plain', v: {
                actionsSettingsV1: { v: 1, actions: {
                    ...(sessionOpenDisabled || sessionOpenAskFirst ? { 'session.open': sessionOpenDisabled
                        ? { disabledSurfaces: ['ui'] } : { approvalRequiredSurfaces: ['ui'] } } : {}),
                    ...(managedInspectAskFirst ? { 'machines.managed.inspect': { approvalRequiredSurfaces: ['ui'] } } : {}),
                    ...(resetStartAskFirst ? { 'session.pending.resetStart.set': { approvalRequiredSurfaces: ['ui'] } } : {}),
                } },
            } },
        });
        const artifactResponse = approvalArtifacts.handle(url.pathname, init);
        if (artifactResponse) return artifactResponse;
        if (url.pathname === '/v1/machines/m-target') return Response.json({
            machine: guestResumeHttp?.machine ?? ownerMachineRow('m-target'),
        });
        if (method === 'POST' && url.pathname.startsWith('/v1/actions/')) {
            const actionResponse = await sendHome?.handle(url, init) ?? await descriptorHome?.handle(url, init);
            if (actionResponse) return actionResponse;
        }
        if (method === 'POST' || method === 'PATCH') {
            const body: unknown = JSON.parse(String(init?.body ?? '{}'));
            if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Malformed HTTP write fixture');
            const write: HttpWrite = { url, method, body: body as Record<string, unknown>,
                authorization: new Headers(init?.headers).get('authorization') };
            httpWrites.push(write);
            if (url.pathname === '/v1/actions/machines.managed.inspect' && managedWakeMachine) {
                const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body);
                if (!envelope.target) throw new Error('Managed inspection requires its captured Machine target');
                if (managedInspectAskFirst) {
                    // The native daemon, not a client-local policy mock, owns this
                    // Ask receipt. Persist its real signed origin through the Home Artifact codec.
                    await sodium.ready;
                    const [{ captureLazyActionAccountContext }, { readOriginalAccountActionAuthentication }] = await Promise.all([
                        import('@/sync/ops/actions/actionAccountContext'), import('@/sync/api/externalActionAccountTransport'),
                    ]);
                    const installationKey = sodium.crypto_sign_seed_keypair(new Uint8Array(32).fill(7));
                    const account = await captureLazyActionAccountContext(runtime.serverId);
                    let artifactId: string;
                    try {
                        const controller = managedWakeMachine.controller;
                        if (!controller) throw new Error('The native managed-inspection fixture requires its installed controller.');
                        const authorization = { v: 1 as const, token: 'native-inspect-authorization', binding: {
                            accountId: 'account-a', authentication: readOriginalAccountActionAuthentication(account.credentials.token),
                            serverIdentityId: managedWakeMachine.homeId, machineId: controller.machineId,
                            custodianAccountId: 'account-a', installationId: controller.installationId,
                            actionId: 'machines.managed.inspect' as const, requestId: envelope.requestId, target: envelope.target,
                            requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                        } };
                        const request = StoredApprovalRequestSchema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
                            createdBy: { surface: 'system' }, requestedSurface: 'ui', actionId: 'machines.managed.inspect',
                            actionArgs: envelope.input, summary: 'Inspect the retained Machine',
                            executionOriginV1: { v: 1, authority: 'present_user', surface: 'ui', caller: { kind: 'host' },
                                serverId: runtime.serverId, serverIdentityId: managedWakeMachine.homeId, accountId: 'account-a',
                                machineId: controller.machineId, target: envelope.target, actionId: 'machines.managed.inspect',
                                requestId: envelope.requestId, externalActionExecutionAuthorization: authorization,
                                externalActionInputSignature: signExternalActionApprovalInputV1({ authorizationToken: authorization.token,
                                    actionId: 'machines.managed.inspect', input: envelope.input, target: envelope.target,
                                    privateKey: installationKey.privateKey }) } });
                        artifactId = await account.createArtifact(buildApprovalRequestArtifactHeaderV1(request), JSON.stringify(request));
                    } finally { account.dispose(); }
                    return Response.json({ v: 1, actionId: 'machines.managed.inspect', requestId: envelope.requestId,
                        execution: { ok: true, result: { kind: 'approval_request_created', artifactId, actionId: 'machines.managed.inspect' } } });
                }
                return Response.json({ v: 1, actionId: 'machines.managed.inspect', requestId: envelope.requestId,
                    execution: { ok: true, result: { machine: managedWakeMachine } } });
            }
            if (url.pathname === '/v2/sessions/s1/pending/wake-message/withdraw') return Response.json({ ok: true, outcome: 'removed' });
            if (url.pathname === '/v2/sessions/s1/pending' && method === 'POST') return enqueueResponse(write);
            if (url.pathname.startsWith('/v2/sessions/s1/pending/') && method === 'PATCH') {
                // The controller is outside this UI process. Its new Ask uses
                // the real Artifact writer and replay owner below; native
                // policy admission is exercised in managedMachineActionAdapter.test.ts.
                if (managedRecoveryCreatesAsk && write.body.resumeWhenAvailable === true) {
                    await createManagedStartAsk('fresh-wake-request');
                }
                // The route acknowledges the stored action it accepted, as the canonical result schema requires.
                return Response.json({ ok: true, didUpdate: !homeKeepsMessageQueued, requestedAction: write.body.requestedAction });
            }
        }
        return null;
    },
});
const { SessionView } = await import('@/components/sessions/shell/SessionView');
const { SessionChatFooter } = await import('@/components/sessions/transcript/ChatFooter');
const { useSessionDestinationAccountBinding } = await import('@/components/sessions/viewer/SessionViewerDestinationScope');
const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');
const { emitSessionResumeRequest } = await import('@/components/sessions/model/sessionResumeRequests');
const { publishMachineContributionRegistryProjectionInvalidation } = await import('@/sync/ops/machineContributionRegistryProjection');
const { clearDaemonMergedProjectionCacheForTests, loadDaemonMergedProjectionCacheEntry } = await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs');
const { patchAgentInputLocalUiState, readAgentInputLocalUiState, clearAgentInputLocalUiState } = await import('@/sync/domains/input/draftValues/agentInputLocalUiStateStore');
const { deleteSessionDraft, getSessionDraftSnapshot, writeExistingSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
const { loadPendingOutboxForSession, removePendingOutboxMessage } = await import('@/sync/domains/state/pendingOutboxPersistence');

function scope() { return { serverId: runtime.serverId, accountId: 'account-a' }; }
const draftOwner = { kind: 'session', sessionId: 's1' } as const;
function currentSession() { return storage.getState().sessions.s1; }
function updateSession(patch: Partial<Session>) {
    storage.getState().applySessions([{ ...currentSession(), ...patch }]);
}
function setMachineOnline(online: boolean, facts: Parameters<typeof createMachineFixture>[0] = {}) {
    storage.getState().applyMachines([createMachineFixture({
        ...facts,
        id: 'm-target', storageMode: 'plain', active: online, activeAt: online ? Date.now() : 0,
    })], true, { sourceServerId: runtime.serverId });
}
function pendingWrites() { return httpWrites.filter(write => write.url.pathname === '/v2/sessions/s1/pending' && write.method === 'POST'); }
function actionWrites() { return httpWrites.filter(write => write.url.pathname.startsWith('/v2/sessions/s1/pending/') && write.method === 'PATCH'); }

async function createManagedStartAsk(requestId: string): Promise<string> {
    if (!managedWakeMachine?.controller) throw new Error('Missing managed wake controller fixture');
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const actionId = 'machines.managed.power.set';
    const request = StoredApprovalRequestSchema.parse({ v: 2, status: 'open', createdAtMs: Date.now(), updatedAtMs: Date.now(),
        createdBy: { surface: 'system' }, requestedSurface: 'cli', approval: { flow: 'blocking', result: 'required' }, actionId,
        actionArgs: { homeId: managedWakeMachine.homeId, managedId: managedWakeMachine.id, intent: 'start', when: 'now', expectedRevision: 1 },
        summary: 'Start Build box', executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
            serverId: runtime.serverId, serverIdentityId: managedWakeMachine.homeId, accountId: 'account-a',
            machineId: managedWakeMachine.controller.machineId, target: { kind: 'machine', machineId: managedWakeMachine.controller.machineId },
            actionId, requestId },
    });
    const account = await captureLazyActionAccountContext(runtime.serverId);
    try { return await account.createArtifact(buildApprovalRequestArtifactHeaderV1(request), JSON.stringify(request)); }
    finally { account.dispose(); }
}
function resumeCalls() { return rpcCalls.filter(call => call.method === RPC_METHODS.SPAWN_HAPPY_SESSION || call.method === RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE); }
function acceptedEnqueue(write: HttpWrite, didWrite = true) {
    return Response.json({ didWrite, requestedAction: write.body.requestedAction, pending: { localId: write.body.localId } });
}
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(resolvePromise => { resolve = resolvePromise; });
    return { promise, resolve };
}
const issueAttachmentCatalogEntry = {
    id: 'acme.issues/issue', pluginId: 'acme.issues', identity: { pluginId: 'acme.issues', localId: 'issue' },
    occurrenceId: 'issues-generation-1',
    definition: { id: 'issue', title: 'Issue', icon: 'file', cardinality: 'many',
        valueSchema: { type: 'object', required: ['issueId'], properties: { issueId: { type: 'integer' } }, additionalProperties: false } },
} satisfies PluginProjectedComposerAttachmentEntryV1;
const composerAttachments = [{
    v: 1 as const, instanceId: 'issue-42', attachment: { pluginId: 'acme.issues', localId: 'issue' },
    key: '42', value: { issueId: 42 }, presentation: { label: 'Issue #42', typeLabel: 'Issue' },
}];
const resetQuotaSource = { bindingKind: 'account' as const,
    ref: { service: { pluginId: 'acme.quota', localId: 'oauth' }, accountId: 'work' } };
function configureResetQuota(stale = false) {
    const now = Date.now();
    const observedAtMs = stale ? now - 10_000 : now;
    const recordKey = { providerId: 'anthropic', accountSubjectId: 'work', subjectKind: 'account' as const, quotaScope: 'account' as const };
    resetQuotaSnapshot = ProviderAccountUsageSnapshotV1Schema.parse({ v: 1,
        recordId: buildProviderAccountUsageRecordId(recordKey), recordKey, providerId: 'anthropic',
        accountSubject: { kind: 'providerSubject', id: 'work' }, observedAtMs, fetchedAtMs: observedAtMs,
        staleAfterMs: stale ? 1 : 60_000, source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
        meters: [{ meterId: 'requests', label: 'Requests', used: 50, limit: 100, utilizationPct: 50, unit: 'requests',
            resetsAt: now + 60_000, windowDurationMs: 3_600_000, status: 'ok', details: {} }],
    });
    return PendingResetStartBindingV1Schema.parse({ source: resetQuotaSource, recordId: resetQuotaSnapshot.recordId,
        meterId: 'requests', witness: { observedAtMs, id: 'history-1' } });
}
async function enableResetStartProtocol() {
    pendingProtocolVersion = 4;
    const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
    resetServerFeaturesClientForTests();
}
async function setComposerAttachmentProjection(entriesById: Readonly<Record<string, PluginProjectedComposerAttachmentEntryV1>>, generation = 1) {
    if (!storage.getState().machines['m-target']) setMachineOnline(true);
    projection = PluginProjectionV2Schema.parse({ v: 2, generation, familiesById: {
        composerAttachments: { family: 'composerAttachments', entriesById },
    } });
    publishMachineContributionRegistryProjectionInvalidation({ machineId: 'm-target', serverId: runtime.serverId }, 'authority');
    await loadDaemonMergedProjectionCacheEntry({ sections: 'complete', machineId: 'm-target', serverId: runtime.serverId });
    await flushHookEffects();
}
function durablePendingRow(localId: string, action: 'send_now' | 'enqueue' = 'send_now'): PendingMessage {
    return { id: `pending-${localId}`, localId, createdAt: 200, updatedAt: 200, source: 'server_pending', messageRole: 'user',
        pendingDeliveryStatus: 'server_queued', pendingRequestedAction: { v: 1, kind: action }, text: 'parked input',
        rawRecord: { role: 'user', content: { type: 'text', text: 'parked input' } } };
}
const conversationGone = {
    v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const, source: 'agent_session_error' as const, occurredAt: 301,
    code: 'AGENT_RESUME_PROVIDER_STATE_MISSING',
    failureCause: { phase: 'thread_open' as const, failureReason: 'unclassified_provider_error' as const, retryable: false },
};
const refusedRow = { pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance',
    pendingDeliveryRuntimeIssue: conversationGone } as const;
async function publishDurablePendingState(row: PendingMessage, authorization: Session['pendingActivationAuthorization'] = null) {
    await act(async () => {
        updateSession({ active: false, presence: 0, pendingActivationAuthorization: authorization ? {
            ...authorization, requestedAt: Math.max(authorization.requestedAt, currentSession().activeAt + 1),
        } : null });
        storage.getState().applyPendingSnapshot('s1', { messages: [row], discarded: [] });
    });
}

describe('SessionView (sendMessage resumeInactive pendingQueue)', () => {
    function sessionViewFrame(props: Readonly<{
        routeServerId?: string;
        presentation?: SessionViewPresentation;
        presentationKey?: string;
        children?: React.ReactNode;
    }> = {}) {
        return (
            <DestinationInstanceHost tabId="queue-session" ref={{ kind: 'session', params: {
                id: 's1', ...(props.routeServerId ? { serverId: props.routeServerId } : {}),
            } }} pathname="/session/s1" focused visible navigation={{
                push: routerPushSpy, pushRetainingCurrent: routerPushSpy, replace: vi.fn(), back: vi.fn(),
            }}>
                {props.children}
                <SessionView key={props.presentationKey} id="s1" routeServerId={props.routeServerId} presentation={props.presentation} />
            </DestinationInstanceHost>
        );
    }
    async function renderSessionView(props: Parameters<typeof sessionViewFrame>[0] = {}) {
        if (!storage.getState().machines['m-target']) setMachineOnline(true);
        const screen = await renderScreen(sessionViewFrame(props), { wrapper: runtime.Wrapper });
        await flushHookEffects();
        return screen;
    }
    function findAgentInput(screen: Awaited<ReturnType<typeof renderSessionView>>) {
        const inputs = screen.tree.findAllByType('AgentInput' as any);
        return inputs[inputs.length - 1] ?? findTestInstanceByTypeWithProps(screen.tree, 'AgentInput' as any, {});
    }
    // Queued input waiting on the Session speaks on the composer's one status line, with its one action.
    function queueLine(screen: Awaited<ReturnType<typeof renderSessionView>>) {
        return findAgentInput(screen).props.connectionStatus as
            | { text: string; detail?: string; wrapText?: boolean; action?: { label: string; onPress: () => unknown } }
            | undefined;
    }
    async function pressQueueLineAction(screen: Awaited<ReturnType<typeof renderSessionView>>, label: string) {
        const status = queueLine(screen);
        expect(status?.action?.label).toBe(label);
        await act(async () => { await status!.action!.onPress(); });
    }
    async function changeText(screen: Awaited<ReturnType<typeof renderSessionView>>, text: string) {
        await act(async () => { findAgentInput(screen).props.onChangeText(text); });
    }
    async function send(screen: Awaited<ReturnType<typeof renderSessionView>>, options?: Record<string, unknown>) {
        await act(async () => { findAgentInput(screen).props.onSend(options); });
    }
    async function waitForSubmittedDraft(screen: Awaited<ReturnType<typeof renderSessionView>>) {
        await vi.waitFor(() => expect(findAgentInput(screen).props.isSending).toBe(false));
        await flushHookEffects();
    }
    async function expectHomeSend(expected: Partial<ComposerSendInput>) {
        await vi.waitFor(() => expect(homeSends.at(-1)).toMatchObject({
            machineId: 'm-target',
            input: { sessionId: 's1', ...expected },
        }));
        return homeSends.at(-1)!.localId;
    }

    beforeEach(async () => {
        // The mounted composer is iOS. Use native MMKV for its attachment receipt keys.
        await installLegacyNativeMmkvBoundaryForTest();
        const home = {
            serverUrl: homeOrigin, serverIdentityId: runtime.serverIdentityId, accountId: 'account-a',
            machineId: 'm-target', installationId: 'owner-installation', tokenEpoch: 0,
        };
        [sendHome, descriptorHome] = await Promise.all([
            createExternalActionAccountHttpBoundary({
                ...home, actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1,
                failure: parseActionExecuteFailure,
                execute: async (authoredInput, { target, requestId }) => {
                    const input = SessionSendMessageInputSchema.parse(authoredInput);
                    if (!('message' in input) || !requestId) throw new Error('Expected a composer Send request');
                    // Home assigns a message identity when the authored input omits one.
                    const localId = input.localId ?? requestId;
                    homeSends.push({ input, localId, machineId: target.machineId });
                    const result = await homeSendResult(localId);
                    return 'ok' in result ? result : SessionMessageSendResultV1Schema.parse(result);
                },
            }),
            createExternalActionAccountHttpBoundary({
                ...home, actionId: 'action.spec.get',
                execute: () => ({ actionSpec: actionSpecToActionDefinitionV1(getActionSpec(SESSION_MESSAGE_SEND_ACTION_ID_V1), {
                    surface: 'ui', includeOutputSchema: false,
                }) }),
            }),
        ]);
        homeSends.length = 0;
        homeShowsMachine = true;
        homeSendResult = localId => ({ status: 'accepted', localId });
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        await prepareSessionDraftPersistenceStorage();
        (globalThis as { __DEV__?: boolean }).__DEV__ = false;
        httpWrites.length = 0;
        pendingReads.length = 0;
        rpcCalls.length = 0;
        providerBindingAnswer = null;
        sessionOpenDisabled = false;
        sessionOpenAskFirst = false;
        resetStartAskFirst = false;
        pendingProtocolVersion = 5;
        resetQuotaSnapshot = null;
        heldResetQuotaRead = null;
        managedInspectAskFirst = false;
        managedWakeMachine = null;
        managedRecoveryCreatesAsk = false;
        homeKeepsMessageQueued = false;
        pendingReadOverride = null;
        inventoryReadOverride = null;
        managedReadGate = null;
        approvalArtifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
        projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1, familiesById: {} });
        clearDaemonMergedProjectionCacheForTests();
        enqueueResponse = async write => acceptedEnqueue(write);
        resumeResponse = async () => ({ type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE', errorMessage: 'Daemon RPC is not available' });
        guestResumeHttp = null;
        storage.setState({ settings: { ...storage.getState().settings,
            actionsSettingsV1: { v: 1, actions: {} },
            experiments: true, featureToggles: {}, sessionMessageSendMode: 'server_pending',
            sessionBusySteerSendPolicy: 'steer_immediately', sessionInactiveResumePolicy: 'when_available',
        }, localSettings: { ...storage.getState().localSettings, uiMultiPanePanelsEnabled: false } });
        storage.getState().applySessions([createSessionFixture({
            id: 's1', serverId: runtime.serverId, active: false, activeAt: 100, presence: 0, seq: 0,
            pendingVersion: 2, metadata: { machineId: 'm-target', host: 'tester.local', flavor: 'codex', version: '999.0.0',
                path: '/tmp/target', homeDir: '/tmp', codexSessionId: 'codex-session-1' },
        })]);
        storage.getState().applyPendingSnapshot('s1', { messages: [], discarded: [] });
        clearSessionDraftValuesForSession(scope(), 's1', { reason: 'composerClear' });
        clearAgentInputLocalUiState(scope(), draftOwner);
        routerPushSpy.mockReset();
        modalMockState.current?.spies.alert.mockReset();
        modalMockState.current?.spies.confirm.mockReset();
        modalMockState.current?.spies.confirm.mockResolvedValue(true);
    });
    afterEach(async () => {
        sendHome = undefined;
        descriptorHome = undefined;
        guestResumeHttp = null;
        sessionOpenDisabled = false;
        sessionOpenAskFirst = false;
        resetStartAskFirst = false;
        pendingProtocolVersion = 5;
        for (const row of await loadPendingOutboxForSession('s1', scope())) await removePendingOutboxMessage('s1', row.localId, scope());
        clearSessionDraftValuesForSession(scope(), 's1', { reason: 'composerClear' });
        clearAgentInputLocalUiState(scope(), draftOwner);
        (globalThis as { __DEV__?: boolean }).__DEV__ = previousDev;
    });

    it('opens a new Session draft instead of retrying a non-retryable continuation refusal', async () => {
        updateSession({ activeAt: 300, pendingActivationAuthorization: null, lastRuntimeIssue: {
            v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', occurredAt: 301,
            code: 'codex_continuation_unreachable',
            failureCause: { phase: 'thread_open', failureReason: 'unclassified_provider_error', retryable: false },
        } });
        storage.getState().applyPendingSnapshot('s1', { messages: [{ ...durablePendingRow('refused'),
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance',
        }], discarded: [] });
        const screen = await renderSessionView();
        try {
            expect(queueLine(screen)?.text).toBe('workflows.problem.conversationUnavailable');
            expect(queueLine(screen)?.wrapText).toBe(true);
            await pressQueueLineAction(screen, 'sessionInfo.newSessionSameSetup');
            await vi.waitFor(() => expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({
                pathname: '/new', params: expect.objectContaining({ draftId: expect.any(String) }),
            })));
            const route = routerPushSpy.mock.calls.at(-1)?.[0] as { params: { draftId: string } };
            const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            expect(readNewSessionDraftFromRepository({ scope: scope(), draftId: route.params.draftId }))
                .toMatchObject({ selectedMachineId: 'm-target', input: '' });
            expect(resumeCalls()).toHaveLength(0);
            expect(pendingWrites()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it.each([
        { name: 'a start failure whose conversation is gone', running: false },
        // Claude asks for its conversation with the first message, so the Session already runs when it is refused.
        { name: 'a message refused because the conversation is gone', running: true },
    ])('continues $name through the same draft flow as a failed Resume', async ({ running }) => {
        updateSession({ active: running, activeAt: 300, pendingActivationAuthorization: null, lastRuntimeIssue: running ? null : conversationGone });
        if (running) storage.getState().applyPendingSnapshot('s1', { messages: [{ ...durablePendingRow('refused'),
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance',
            pendingDeliveryRuntimeIssue: conversationGone,
        }], discarded: [] });
        modalMockState.current?.spies.show.mockClear();
        const screen = await renderSessionView();
        try {
            await screen.pressByTestIdAsync('session-start-failure-continue-with-history');
            // The child is this Session to the person: the continuation carries its "allow for this Session" rows.
            await vi.waitFor(() => expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({
                pathname: '/new', params: expect.objectContaining({ draftId: expect.any(String) }),
            })));
            const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            expect(readNewSessionDraftFromRepository({ scope: scope(), draftId: routerPushSpy.mock.calls.at(-1)![0].params.draftId })?.continuedSession)
                .toMatchObject({ sourceContext: { sourceSessionId: 's1', continuation: true } });
            expect(modalMockState.current?.spies.show).not.toHaveBeenCalled();
            expect(resumeCalls()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it.each([
        { name: 'whose computer was off when the message was sent', active: false, onSession: true, row: {
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'session_input_target_unavailable' } },
        { name: 'whose computer was on', active: true, onSession: false, row: refusedRow },
        { name: 'whose message came from the CLI', active: false, onSession: false, row: { ...refusedRow,
            rawRecord: { role: 'user', content: { type: 'text', text: 'parked input' }, meta: { sentFrom: 'cli' } } } },
        { name: 'read again after a reload', active: false, onSession: true, reload: true, row: refusedRow },
    ] satisfies readonly { name: string; active: boolean; onSession: boolean; reload?: true; row: Partial<PendingMessage> }[],
    )('offers to continue a Session $name once its conversation is gone', async ({ active, onSession, reload, row }) => {
        updateSession({ active, activeAt: 300, lastRuntimeIssue: onSession ? conversationGone : null, pendingActivationAuthorization: null });
        const messages = [{ ...durablePendingRow('waiting', 'enqueue'), ...row }];
        // A reloaded page has the Session before its queue.
        if (reload) storage.setState(state => ({ sessionPending: Object.fromEntries(
            Object.entries(state.sessionPending).filter(([sessionId]) => sessionId !== 's1')) }));
        else storage.getState().applyPendingSnapshot('s1', { messages, discarded: [] });
        const screen = await renderSessionView();
        try {
            if (reload) await act(async () => storage.getState().applyPendingSnapshot('s1', { messages, discarded: [] }));
            await vi.waitFor(() => expect(screen.findByTestId('session-start-failure-continue-with-history')).not.toBeNull());
        } finally { await screen.unmount(); }
    });

    it('puts the person\'s waiting messages into the new draft in order, and leaves them waiting until it is sent', async () => {
        const waiting = (localId: string, patch: Partial<PendingMessage> = {}): PendingMessage => ({ ...durablePendingRow(localId, 'enqueue'),
            text: localId, accountActor: { v: 1, profile: null, serverId: runtime.serverId, accountId: 'account-a' }, ...patch });
        updateSession({ active: false, activeAt: 300, lastRuntimeIssue: conversationGone, pendingActivationAuthorization: {
            requestId: 'never-taken', requestedAt: 302, status: 'failed', failureCode: 'runtime_start_failed' } });
        const messages = [
            waiting('refused', refusedRow),
            waiting('uncertain', { pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'delivery_outcome_uncertain' }),
            waiting('queued'),
            waiting('with-file', { ...refusedRow, text: 'Read this\n\n[files]\n/tmp/target/notes.txt', displayText: 'Read this',
                rawRecord: { role: 'user', content: { type: 'text', text: 'Read this' }, meta: { happier: { kind: 'attachments.v1',
                    payload: { attachments: [{ name: 'notes.txt', path: '/tmp/target/notes.txt', sizeBytes: 3 }] } } } } }),
            waiting('from-somebody-else', { accountActor: { v: 1, profile: null, serverId: runtime.serverId, accountId: 'account-b' } }),
            waiting('never-taken', { pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'session_input_target_unavailable' }),
        ];
        storage.getState().applyPendingSnapshot('s1', { discarded: [], messages });
        const screen = await renderSessionView();
        try {
            httpWrites.length = 0;
            await screen.pressByTestIdAsync('session-start-failure-continue-with-history');
            await vi.waitFor(() => expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/new' })));
            const { draftId } = routerPushSpy.mock.calls.at(-1)![0].params;
            const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            const draft = readNewSessionDraftFromRepository({ scope: scope(), draftId });
            expect(draft?.input).toBe('refused\n\nqueued\n\nnever-taken');
            // The form says that the file and the message that may have arrived stay; another person's isn't theirs to send.
            expect(draft?.continuedSession?.waiting).toEqual({ someStay: true, messages: ['refused', 'queued', 'never-taken'].map(id => ({ localId: id, text: id })) });
            expect(storage.getState().sessionPending.s1.messages.map(message => message.localId)).toEqual(messages.map(message => message.localId));
            expect(httpWrites.filter(write => write.url.pathname.includes('/pending'))).toEqual([]);
            deleteSessionDraft({ scope: scope(), address: { kind: 'newSession', draftId } });
        } finally { await screen.unmount(); }
    });

    it('moves a retained failed Resume into the continuation draft and leaves other refusals alone', async () => {
        routerPushSpy.mockClear();
        updateSession({ active: false, activeAt: 300, lastRuntimeIssue: {
            ...conversationGone, code: 'codex_continuation_unreachable',
        }, pendingActivationAuthorization: null });
        const discarded = ['codex_continuation_unreachable', 'backend_disabled'].map(code => ({
            ...durablePendingRow(code), text: code, discardedAt: 302, discardedReason: 'resume_failed' as const,
            accountActor: { v: 1 as const, profile: null, serverId: runtime.serverId, accountId: 'account-a' },
            pendingFailure: { code: 'resume_failed' as const, errorDetail: { kind: 'launch_error' as const, code } },
        }));
        storage.getState().applyPendingSnapshot('s1', { messages: [], discarded });
        const screen = await renderSessionView();
        try {
            await screen.pressByTestIdAsync('session-start-failure-continue-with-history');
            await vi.waitFor(() => expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/new' })));
            const { draftId } = routerPushSpy.mock.calls.at(-1)![0].params;
            const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            const draft = readNewSessionDraftFromRepository({ scope: scope(), draftId });
            expect(draft?.input).toBe('codex_continuation_unreachable');
            expect(draft?.continuedSession?.waiting?.messages).toEqual([
                { localId: 'codex_continuation_unreachable', text: 'codex_continuation_unreachable' },
            ]);
            expect(storage.getState().sessionPending.s1.discarded).toEqual(discarded);
        } finally { await screen.unmount(); }
    });

    it.each([
        { name: 'opens the "Runs through" list for an Agent that supports connected accounts', connectedAccounts: true },
        { name: 'opens the Agent page for an Agent without connected accounts', connectedAccounts: false },
    ])('$name when its sign-in was refused', async ({ connectedAccounts }) => {
        setMachineOnline(true);
        projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1, familiesById: {}, agentsById: {
            codex: { id: 'codex', title: 'Codex', identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
                catalogAgentId: 'codex', isBuiltIn: true,
                capabilities: { sessions: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: true } },
                ...(connectedAccounts ? { connectedAccounts: [{ purpose: 'primary',
                    service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } }] } : {}),
            },
        } });
        updateSession({ activeAt: 300, pendingActivationAuthorization: null, lastRuntimeIssue: {
            v: 1, scope: 'primary_session', status: 'failed', source: 'auth_error', occurredAt: 301,
            code: 'provider_endpoint_auth_required', agentId: 'codex',
        } });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            if (connectedAccounts) {
                await vi.waitFor(() => expect(screen.findByTestId('session-start-failure-choose-account')).not.toBeNull());
                await screen.pressByTestIdAsync('session-start-failure-choose-account');
                expect(findAgentInput(screen).props.openActionChipRequest).toMatchObject({ chipKey: expect.any(String) });
                expect(routerPushSpy).not.toHaveBeenCalled();
            } else {
                await flushHookEffects();
                expect(screen.findByTestId('session-start-failure-choose-account')).toBeNull();
                await screen.pressByTestIdAsync('session-start-failure-sign-in');
                expect(routerPushSpy).toHaveBeenCalledOnce();
            }
            expect(resumeCalls()).toHaveLength(0);
            expect(pendingWrites()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it.each([
        { name: 'leaves the start to a waiting message\'s own Send now', waiting: true },
        { name: 'offers Retry when no message waits', waiting: false },
    ])('$name once another account was chosen for a refused sign-in', async ({ waiting }) => {
        setMachineOnline(true);
        const serviceId = 'happier.agent.codex/openai-codex';
        projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1, familiesById: {}, agentsById: {
            codex: { id: 'codex', title: 'Codex', identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
                catalogAgentId: 'codex', isBuiltIn: true,
                capabilities: { sessions: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: true } },
                connectedAccounts: [{ purpose: 'primary', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } }],
            },
        } });
        updateSession({ activeAt: 300, pendingActivationAuthorization: null, lastRuntimeIssue: {
            v: 1, scope: 'primary_session', status: 'failed', source: 'auth_error', occurredAt: 301,
            code: 'provider_endpoint_auth_required', agentId: 'codex',
        }, metadata: { ...currentSession().metadata!, connectedServicesUpdatedAt: 302, connectedServices: { v: 2,
            bindingsByServiceId: { [serviceId]: { source: 'team_resource', resourceId: 'shared', deliveryMode: 'brokered' } } } } });
        if (waiting) storage.getState().applyPendingSnapshot('s1', { messages: [{ ...durablePendingRow('refused'),
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance',
        }], discarded: [] });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await vi.waitFor(() => expect(screen.findByTestId('session-start-failure')).not.toBeNull());
            await flushHookEffects();
            expect(screen.findByTestId('session-start-failure-choose-account')).toBeNull();
            expect(screen.findByTestId('session-start-failure-sign-in')).toBeNull();
            expect(screen.findByTestId('session-start-failure-retry') === null).toBe(waiting);
        } finally { await screen.unmount(); }
    });

    it('lets a start failure go once another permission mode was chosen, and keeps the message that waits', async () => {
        setMachineOnline(true);
        updateSession({ activeAt: 300, pendingActivationAuthorization: null, lastRuntimeIssue: {
            v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', occurredAt: 301,
            code: 'agent_tool_list_unsupported', agentId: 'codex',
        }, metadata: { ...currentSession().metadata!, permissionMode: 'yolo', permissionModeUpdatedAt: 300 } });
        storage.getState().applyPendingSnapshot('s1', { messages: [{ ...durablePendingRow('refused'),
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance',
        }], discarded: [] });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await vi.waitFor(() => expect(screen.findByTestId('session-start-failure')).not.toBeNull());
            await act(async () => { updateSession({ metadataVersion: currentSession().metadataVersion + 1,
                ownerMetadataView: { ...readSessionOwnerMetadataView(currentSession())!, permissionMode: 'default', permissionModeUpdatedAt: 302 } }); });
            await flushHookEffects();
            expect(screen.findByTestId('session-start-failure')).toBeNull();
            expect(storage.getState().sessionPending.s1?.messages).toHaveLength(1);
        } finally { await screen.unmount(); }
    });

    it('settles a Side Chat composer handoff when owner facts prove context cannot be restored', async () => {
        updateSession({ metadata: { ...currentSession().metadata!, codexSessionId: '', forkV1: {
            v: 1, parentSessionId: 'parent', parentCutoffSeqInclusive: 7,
            createdAtMs: 1000, strategy: 'replay', agentHint: { agentId: 'codex' },
        } } });
        const screen = await renderSessionView();
        const { createSideChatPresentation } = await import('@/components/sessions/sideChat/sideChatPresentation');
        const { presentSideChatSessionComposer, registerSideChatActionOwner } = await import('@/components/sessions/sideChat/sideChatActionOwner');
        const presentation = createSideChatPresentation(scope().serverId, true);
        const releaseSideChat = registerSideChatActionOwner({
            lifetime: { scope: scope(), isCurrent: () => true, onRetire: () => ({ dispose() {} }) },
            presentation,
            isWindowPresented: () => true,
            open: async target => {
                expect(presentation.open(target)).toBe(true);
                return { status: 'applied' };
            },
            close: presentation.close,
        });
        try {
            expect(readSessionOwnerMetadataView(currentSession())).not.toBeNull();
            expect(screen.tree.findAllByType('AgentInput' as never)).toHaveLength(0);
            const noticeSeat = screen.findByTestId('session-notice-seat');
            const [notices] = React.Children.toArray(noticeSeat?.props.children);
            const noticeChildren = React.isValidElement<{ children: React.ReactNode }>(notices)
                ? notices.props.children : null;
            expect(React.Children.toArray(noticeChildren)).toContainEqual(expect.objectContaining({
                type: SessionChatFooter,
                props: expect.objectContaining({ bottomNotice: {
                    title: 'session.inactiveNotResumableNoticeTitle',
                    body: expect.stringContaining('session.inactiveNotResumableNoticeBody'),
                } }),
            }));
            expect(resumeCalls()).toHaveLength(0);
            expect(screen.findByTestId('session-start-failure-retry')).toBeNull();
            let outcome: boolean | undefined;
            await act(async () => {
                void presentSideChatSessionComposer({ scope: scope(), sessionId: 's1', needsAttachmentComposition: true })
                    .then(result => { outcome = result; });
            });
            expect(outcome).toBe(false);
        } finally {
            releaseSideChat();
            await screen.unmount();
        }
    });

    it.each(['managed_power_required', null, 'initial-pending-failure'] as const)(
        'keeps the mounted wake line loading until Sync inventory and the protected read answer (hold: %s)', async holdReason => {
        const { getSyncSingleton } = await import('@/sync/runtime/getSyncSingleton');
        const controller = { machineId: 'controller', installationId: 'controller-installation' };
        managedWakeMachine = ManagedMachineV1Schema.parse({ id: 'managed-guest', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: { provider: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, value: {} },
            controller, enrolledMachineId: 'm-target', creationState: 'active', allocation: 'bound',
            desired: 'stop', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true,
            observation: { observedAt: 10, availability: 'present', power: 'stopped', storage: 'retained' },
        });
        const inventory = deferred<void>();
        const observation = deferred<void>();
        const pendingRead = deferred<void>();
        managedReadGate = observation.promise;
        inventoryReadOverride = async () => {
            await inventory.promise;
            return Response.json(['m-target', 'controller'].map(id => ({
                ...createPlainMachineRowFixture({ id, accountId: 'account-a' }), active: false, activeAt: 0,
            })));
        };
        const pendingResponse = () => Response.json({ pending: [{ localId: 'wake-message', messageRole: 'user',
            requestedAction: { v: 1, kind: 'enqueue' }, content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Keep my message' } } },
            status: 'queued', deliveryStatus: { status: 'queued' }, position: 0, createdAt: 200, updatedAt: 200,
            ...(holdReason === 'managed_power_required' ? { activationHoldReason: holdReason } : {}),
        }] });
        pendingReadOverride = holdReason === 'initial-pending-failure' ? async () => {
            await pendingRead.promise;
            throw new Error('Pending transport unavailable');
        } : pendingResponse;
        // A reload has no Machine inventory or pending read yet. Let the real
        // Sync readers apply the responses rather than injecting projected rows.
        storage.setState({ machines: {}, machineListByServerId: {}, machineListStatusByServerId: {}, sessionPending: {} });
        updateSession({ pendingActivationAuthorization: { requestId: 'wake-message', requestedAt: 200, status: 'failed', failureCode: 'runtime_start_failed',
            managedWakeTargetV1: { homeId: runtime.serverIdentityId, managedId: 'managed-guest', enrolledMachineId: 'm-target', expectedIntentRevision: 1,
                controller, reason: 'admitted-work', origin: { kind: 'session-input', session: { homeId: runtime.serverIdentityId, sessionId: 's1' },
                    pendingRequestId: 'wake-message', requestedAt: 200 } } } });
        const inventoryRead = getSyncSingleton().refreshMachines();
        const screen = await renderScreen(sessionViewFrame(), { wrapper: runtime.Wrapper });
        const badge = () => (findAgentInput(screen).props.statusBadges as AgentInputStatusBadge[])
            .find(candidate => candidate.key === 'session-managedWake');
        try {
            if (holdReason === 'initial-pending-failure') {
                const initialRead = getSyncSingleton().fetchPendingMessages('s1').catch(error => error);
                await act(async () => { inventory.resolve(); observation.resolve(); await inventoryRead; });
                await vi.waitFor(() => {
                    const content = badge()?.renderPopover?.({ open: true, anchorRef: { current: null }, onRequestClose: () => {} });
                    expect(React.isValidElement<{ projection: { observedAt?: number } }>(content) && content.props.projection.observedAt).toBe(10);
                });
                expect(badge()?.testID).toBe('session.managedWake.loading.badge');
                await act(async () => { pendingRead.resolve(); expect(await initialRead).toBeInstanceOf(Error); });
                await vi.waitFor(() => expect(badge()?.testID).toBe('session.managedWake.deliveryUnknown.badge'));
                expect(storage.getState().sessionPending.s1?.isLoaded ?? false).toBe(false);
                pendingReadOverride = pendingResponse;
                await act(async () => { await getSyncSingleton().fetchPendingMessages('s1'); });
                await vi.waitFor(() => expect(queueLine(screen)?.action?.label).toBe('session.pendingActivation.actions.process_when_online'));
                const retained = storage.getState().sessionPending.s1!.messages;
                pendingReadOverride = () => { throw new Error('Pending refresh unavailable'); };
                await act(async () => {
                    await expect(getSyncSingleton().fetchPendingMessages('s1')).rejects.toThrow('Pending refresh unavailable');
                });
                expect(storage.getState().sessionPending.s1!.messages).toBe(retained);
                // A failed transport read can make Machine reachability
                // unknown; keep the retained queued state without promising
                // a currently admissible power action.
                expect(queueLine(screen)?.text).toMatch(/^session\.pendingActivation\.queued(?:_offline)?\.title$/);
                expect(pendingWrites()).toHaveLength(0);
                expect(actionWrites()).toHaveLength(0);
                expect(resumeCalls()).toHaveLength(0);
                return;
            }
            await act(async () => { await getSyncSingleton().fetchPendingMessages('s1'); });
            expect(storage.getState().sessionPending.s1).toMatchObject({ isLoaded: true, messages: [{ localId: 'wake-message' }] });
            expect(badge()?.testID).toBe('session.managedWake.loading.badge');
            expect(badge()?.label).toBe('common.loading');
            if (holdReason) {
                // Inventory answers first; the protected row still has not been read.
                await act(async () => { inventory.resolve(); await inventoryRead; });
                await vi.waitFor(() => expect(storage.getState().machineListStatusByServerId[runtime.serverId]).toBe('idle'));
                expect(badge()?.testID).toBe('session.managedWake.loading.badge');
                await act(async () => { observation.resolve(); });
                await vi.waitFor(() => expect(queueLine(screen)?.text).toBe('managedWake.refused'));
            } else {
                // Protected row answers first; a stored failure must wait for inventory.
                await act(async () => { observation.resolve(); });
                await vi.waitFor(() => {
                    const content = badge()?.renderPopover?.({ open: true, anchorRef: { current: null }, onRequestClose: () => {} });
                    expect(React.isValidElement<{ projection: { observedAt?: number } }>(content) && content.props.projection.observedAt).toBe(10);
                });
                expect(storage.getState().machineListStatusByServerId[runtime.serverId]).not.toBe('idle');
                expect(badge()?.testID).toBe('session.managedWake.loading.badge');
                await act(async () => { inventory.resolve(); await inventoryRead; });
                await vi.waitFor(() => expect(queueLine(screen)?.action?.label).toBe('session.pendingActivation.actions.process_when_online'));
            }
            expect(pendingWrites()).toHaveLength(0);
            expect(actionWrites()).toHaveLength(0);
            expect(resumeCalls()).toHaveLength(0);
        } finally {
            inventory.resolve(); observation.resolve(); pendingRead.resolve();
            await inventoryRead;
            await screen.unmount();
        }
    });

    it.each(['waiting', 'starting', 'connecting', 'resuming', 'storageLost', 'resourceAbsent', 'unknown', 'unavailable', 'deliveryUnknown', 'agentStartFailed'] as const)(
        'mounts the managed %s badge and its observed-stage popover instead of a generic pending banner', async kind => {
        const controller = { machineId: 'controller', installationId: 'controller-installation' };
        managedWakeMachine = ManagedMachineV1Schema.parse({ id: 'managed-guest', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: { provider: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, value: {} },
            controller, enrolledMachineId: 'm-target', creationState: 'active', allocation: 'bound',
            desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'unused', afterMs: 3600000, effect: 'stop' }, wakeOnAcceptedMessage: kind !== 'waiting',
            ...(kind === 'unknown' ? {} : { observation: { observedAt: 10,
                availability: kind === 'resourceAbsent' ? 'absent' as const : kind === 'unavailable' ? 'unavailable' as const : 'present' as const,
                power: kind === 'resourceAbsent' || kind === 'unavailable' ? 'unknown' as const
                    : kind === 'waiting' || kind === 'starting' ? 'stopped' as const : 'running' as const,
                storage: kind === 'storageLost' ? 'lost' as const : 'retained' as const } }),
            ...(kind === 'starting' ? { submittedNativeEffect: { intent: 'start', intentRevision: 1, requestId: 'start-a', controller } } : {}) });
        setMachineOnline(kind === 'resuming' || kind === 'agentStartFailed');
        storage.getState().applyMachines([createMachineFixture({ id: 'controller', active: false, activeAt: 0,
            metadata: { ...createMachineFixture().metadata!, host: 'Controller Mac', displayName: 'Controller Mac' } })], false, { sourceServerId: runtime.serverId });
        const row = { ...durablePendingRow('wake-message'), displayText: 'Original typed wake request' };
        await publishDurablePendingState(kind === 'deliveryUnknown' ? { ...row, pendingDeliveryStatus: 'server_delivering' } : row, {
            requestId: row.localId!, requestedAt: 200,
            ...(kind === 'agentStartFailed' ? { status: 'failed' as const, failureCode: 'runtime_start_failed' as const } : { status: 'waiting' as const }),
            managedWakeTargetV1: { homeId: runtime.serverIdentityId, managedId: 'managed-guest', enrolledMachineId: 'm-target', expectedIntentRevision: 1, controller,
                reason: 'admitted-work', origin: { kind: 'session-input', session: { homeId: runtime.serverIdentityId, sessionId: 's1' },
                    pendingRequestId: row.localId!, requestedAt: 200 } },
        });
        if (kind === 'waiting') {
            // Check now invalidates pending through the real Sync path. The
            // retained server row must survive that read, just as it does live.
            pendingReadOverride = () => Response.json({ pending: [{ localId: row.localId, messageRole: 'user',
                requestedAction: row.pendingRequestedAction, content: { t: 'plain', v: row.rawRecord },
                status: 'queued', deliveryStatus: { status: 'queued' }, position: 0, createdAt: row.createdAt, updatedAt: row.updatedAt,
            }] });
            writeExistingSessionDraft({ scope: scope(), sessionId: 's1', patch: { text: 'Another unsent draft' } });
        }
        const screen = await renderSessionView();
        if (kind === 'resuming') await act(async () => { storage.getState().markSessionResuming('s1'); });
        let badge: AgentInputStatusBadge | undefined;
        await vi.waitFor(() => {
            badge = (findAgentInput(screen).props.statusBadges as AgentInputStatusBadge[]).find(candidate => candidate.key === 'session-managedWake');
            expect(badge?.testID).toBe(`session.managedWake.${kind}.badge`);
        });
        // On its way is never called offline: the line under the messages says the same as the one above them.
        if (kind === 'starting' || kind === 'connecting') expect(queueLine(screen)?.text).toContain('session.pendingActivation.waking.title');
        else expect(queueLine(screen)?.text ?? '').not.toContain('session.pendingActivation.waking.title');
        expect(badge?.renderPopover).toBeTypeOf('function');
        expect(screen.findAllByTestId('session-pendingActivation')).toHaveLength(0);
        expect(resumeCalls()).toHaveLength(0);
        const content = badge!.renderPopover!({ open: true, anchorRef: { current: null }, onRequestClose: () => {} });
        expect(React.isValidElement<{ projection: { kind: string }; controllerName: string }>(content)).toBe(true);
        if (React.isValidElement<{ projection: { kind: string }; controllerName: string; onRetry?: () => void; onWithdraw?: () => void; onCheckNow?: () => void }>(content)) {
            expect(content.props.projection.kind).toBe(kind);
            expect(content.props.controllerName).toBe('Controller Mac');
            expect(typeof content.props.onRetry).toBe(kind === 'agentStartFailed' ? 'function' : 'undefined');
            expect(typeof content.props.onWithdraw).toBe(kind === 'deliveryUnknown' ? 'undefined' : 'function');
            expect(content.props.onCheckNow).toBeTypeOf('function');
            if (kind === 'waiting') {
                await act(async () => { content.props.onCheckNow?.(); });
                await vi.waitFor(() => expect({ failures: modalMockState.current?.spies.alert.mock.calls,
                    nativeRequest: httpWrites.find(write => write.url.pathname === '/v1/actions/machines.managed.inspect')?.body })
                    .toMatchObject({ failures: [], nativeRequest: { v: 1, target: { kind: 'machine', machineId: 'controller' },
                        input: { homeId: runtime.serverIdentityId, managedId: 'managed-guest' } } }));
                expect(readComposerText(findAgentInput(screen))).toBe('Another unsent draft');
                expect(storage.getState().sessionPending.s1.messages).toMatchObject([{ localId: 'wake-message', pendingDeliveryStatus: 'server_queued' }]);
                expect(pendingWrites()).toHaveLength(0);
                expect(actionWrites()).toHaveLength(0);
                expect(httpWrites.filter(write => write.url.pathname.endsWith('/power.set'))).toHaveLength(0);
                expect(resumeCalls()).toHaveLength(0);
                await vi.waitFor(() => {
                    const current = (findAgentInput(screen).props.statusBadges as AgentInputStatusBadge[])
                        .find(candidate => candidate.key === 'session-managedWake')?.renderPopover?.({ open: true, anchorRef: { current: null }, onRequestClose: () => {} });
                    expect(React.isValidElement<{ busy: boolean }>(current) && current.props.busy).toBe(false);
                });
                managedInspectAskFirst = true;
                await act(async () => {
                    content.props.onCheckNow?.();
                });
                await vi.waitFor(() => expect(approvalArtifacts.list()).toHaveLength(1));
                const approvalBody = approvalArtifacts.readPlainBody(approvalArtifacts.list()[0]!.id);
                if (approvalBody === null) throw new Error('Missing managed inspection approval');
                expect(StoredApprovalRequestSchema.parse(JSON.parse(approvalBody))).toMatchObject({
                    status: 'open', actionId: 'machines.managed.inspect',
                    actionArgs: { homeId: runtime.serverIdentityId, managedId: 'managed-guest' },
                });
                await vi.waitFor(() => {
                    const current = (findAgentInput(screen).props.statusBadges as AgentInputStatusBadge[])
                        .find(candidate => candidate.key === 'session-managedWake')?.renderPopover?.({ open: true, anchorRef: { current: null }, onRequestClose: () => {} });
                    expect(React.isValidElement<{ busy: boolean }>(current) && current.props.busy).toBe(true);
                });
                expect(httpWrites.filter(write => write.url.pathname === '/v1/actions/machines.managed.inspect')).toHaveLength(2);
                expect(modalMockState.current?.spies.alert.mock.calls).toEqual([]);
                expect(readComposerText(findAgentInput(screen))).toBe('Another unsent draft');
                expect(storage.getState().sessionPending.s1.messages).toMatchObject([{ localId: 'wake-message', pendingDeliveryStatus: 'server_queued' }]);
            }
            if (kind === 'agentStartFailed') {
                resumeResponse = async () => ({ type: 'success', sessionId: 's1' });
                await act(async () => { content.props.onRetry?.(); });
                await vi.waitFor(() => expect({ failures: modalMockState.current?.spies.alert.mock.calls, calls: resumeCalls() })
                    .toMatchObject({ failures: [], calls: [expect.objectContaining({ targetId: 'm-target',
                        payload: expect.objectContaining({ resume: 'codex-session-1', directory: '/tmp/target' }) })] }));
                expect(storage.getState().sessionPending.s1.messages).toMatchObject([{ localId: 'wake-message', pendingDeliveryStatus: 'server_queued' }]);
                expect(pendingWrites()).toHaveLength(0);
                expect(actionWrites()).toHaveLength(0);
                expect(findAgentInput(screen).props.connectionStatus?.text).toBe('session.resuming');
            }
            if (kind === 'storageLost') {
                await act(async () => { content.props.onWithdraw?.(); });
                await vi.waitFor(() => expect(readComposerText(findAgentInput(screen))).toBe('Original typed wake request'));
                expect(storage.getState().sessionPending.s1.messages).toEqual([]);
                expect(httpWrites.find(write => write.url.pathname === '/v2/sessions/s1/pending/wake-message/withdraw')?.body).toEqual({});
                expect(pendingWrites()).toHaveLength(0);
                expect(resumeCalls()).toHaveLength(0);
            }
        }
        await screen.unmount();
    });

    it('passes persisted composer UI state and expansion controls to AgentInput', async () => {
        writeExistingSessionDraft({ scope: scope(), sessionId: 's1', patch: { text: 'hello' } });
        patchAgentInputLocalUiState(scope(), draftOwner, { expanded: false, scrollY: 12, selection: { start: 1, end: 1 }, textLength: 5, fontScale: 1 });
        const screen = await renderSessionView();
        const input = findAgentInput(screen);
        expect(input.props.inputPersistence).toMatchObject({
            initialScrollY: 12, initialSelection: { start: 1, end: 1 }, restoreToken: expect.any(String),
        });
        expect(input.props.inputExpansion).toMatchObject({ expanded: false, collapsedMaxHeight: expect.any(Number) });
        await act(async () => { input.props.inputExpansion.onToggle(); });
        expect(findAgentInput(screen).props.inputExpansion.expanded).toBe(true);
        expect(readAgentInputLocalUiState(scope(), draftOwner)?.expanded).toBe(true);
        await screen.unmount();
    });

    it('lets a present person submit reset-start under the saved Ask policy', async () => {
        resetStartAskFirst = true;
        await enableResetStartProtocol();
        storage.setState({ settings: { ...storage.getState().settings,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.pending.resetStart.set': { approvalRequiredSurfaces: ['ui'] } } }),
        } });
        const screen = await renderSessionView();
        try {
            await changeText(screen, 'Wait for capacity');
            await send(screen, { resetStart: configureResetQuota() });
            await vi.waitFor(() => expect(pendingWrites()[0]?.body).toMatchObject({
                requestedAction: { v: 1, kind: 'reset_start' },
                content: { t: 'plain', v: { content: { text: 'Wait for capacity' } } },
            }));
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(resumeCalls()).toEqual([]);
            expect(approvalArtifacts.list()).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it.each([true, false])('admits reset-start content and composer attachments as one held Pending action without waking the Session (didWrite: %s)', async didWrite => {
        await enableResetStartProtocol();
        enqueueResponse = async write => acceptedEnqueue(write, didWrite);
        await setComposerAttachmentProjection({ [issueAttachmentCatalogEntry.id]: issueAttachmentCatalogEntry });
        writeSessionDraftValue(scope(), 's1', 'structuredInput.composerAttachments', composerAttachments);
        const allowedModel = { agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'restricted-model' };
        storage.getState().applySessions([{ ...storage.getState().sessions['s1']!, permissionMode: 'yolo' }]);
        const screen = await renderSessionView({ presentation: { kind: 'embedded', composer: 'auto',
            allowedModels: [allowedModel], permissionModePicker: ['default'] } });
        await changeText(screen, 'Wait with this issue');
        const reset = configureResetQuota();
        try {
            await send(screen, { resetStart: reset });
            await vi.waitFor(() => expect(pendingWrites()).toHaveLength(1));
            expect(pendingWrites()[0]?.body).toMatchObject({
                requestedAction: { v: 1, kind: 'reset_start', reset },
                content: { t: 'plain', v: { content: { text: 'Wait with this issue' },
                    meta: { happierStructuredInputV1: { v: 1, composerAttachments },
                        permissionMode: 'default', model: 'restricted-model', modelSelectionV1: { ref: allowedModel } } } },
            });
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(readSessionDraftValue(scope(), 's1', 'structuredInput.composerAttachments') ?? []).toEqual([]);
            expect(resumeCalls()).toHaveLength(0);
            expect(actionWrites()).toHaveLength(0);
            expect(approvalArtifacts.list()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it('returns the canonical stale quota reason through the reset Action and keeps the composer draft', async () => {
        await enableResetStartProtocol();
        const reset = configureResetQuota(true);
        const screen = await renderSessionView();
        await changeText(screen, 'Keep this stale draft');
        const [{ sync }, { createFrontDoorActionExecute }] = await Promise.all([
            import('@/sync/sync'), import('@/sync/ops/actions/frontDoorRuntimeActionExecutor'),
        ]);
        try {
            const prepared = await sync.preparePendingResetStartInput('s1', 'Keep this stale draft', undefined, undefined, { serverId: runtime.serverId });
            const result = await createFrontDoorActionExecute()('session.pending.resetStart.set', {
                sessionId: 's1', ...prepared, reset, serverId: runtime.serverId,
            }, { surface: 'ui', defaultSessionId: 's1', serverId: runtime.serverId, expectedAccountId: 'account-a' });
            expect(result).toMatchObject({ ok: false, errorCode: 'reset_start_unavailable', details: { reason: 'quota_stale' } });
            await send(screen, { resetStart: reset });
            await vi.waitFor(() => expect(modalMockState.current?.spies.alert).toHaveBeenCalled());
            expect(modalMockState.current?.spies.alert).toHaveBeenCalledWith('common.error', 'usage.board.plans.resetStartStale');
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('Keep this stale draft');
            expect(pendingWrites()).toHaveLength(0);
            expect(actionWrites()).toHaveLength(0);
            expect(resumeCalls()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it('does not admit cancelled reset-start input when a captured quota read completes late', async () => {
        await enableResetStartProtocol();
        const reset = configureResetQuota();
        const release = deferred<void>();
        let reading = false;
        heldResetQuotaRead = { entered: () => { reading = true; }, release: release.promise };
        const screen = await renderSessionView();
        const [{ sync }, { createFrontDoorActionExecute }] = await Promise.all([
            import('@/sync/sync'), import('@/sync/ops/actions/frontDoorRuntimeActionExecutor'),
        ]);
        const cancellation = new AbortController();
        try {
            const prepared = await sync.preparePendingResetStartInput('s1', 'Cancelled input', undefined, undefined, { serverId: runtime.serverId });
            const pendingResult = createFrontDoorActionExecute()('session.pending.resetStart.set', {
                sessionId: 's1', ...prepared, reset, serverId: runtime.serverId,
            }, { surface: 'ui', defaultSessionId: 's1', serverId: runtime.serverId,
                expectedAccountId: 'account-a', signal: cancellation.signal });
            await vi.waitFor(() => expect(reading).toBe(true));
            cancellation.abort();
            release.resolve();
            expect((await pendingResult).ok).toBe(false);
            expect(pendingWrites()).toHaveLength(0);
            expect(actionWrites()).toHaveLength(0);
            expect(resumeCalls()).toHaveLength(0);
        } finally { release.resolve(); await screen.unmount(); }
    });

    it('submits an attachment-only composer draft to Home as structured input', async () => {
        await setComposerAttachmentProjection({ [issueAttachmentCatalogEntry.id]: issueAttachmentCatalogEntry });
        writeSessionDraftValue(scope(), 's1', 'structuredInput.composerAttachments', composerAttachments);
        const screen = await renderSessionView();
        try {
            expect(findAgentInput(screen).props.hasSendableAttachments).toBe(true);
            await send(screen);
            await expectHomeSend({ structuredInput: { v: 1, composerAttachments } });
            await waitForSubmittedDraft(screen);
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
            expect(readSessionDraftValue(scope(), 's1', 'structuredInput.composerAttachments') ?? []).toEqual([]);
            expect(findAgentInput(screen).props.hasSendableAttachments).toBe(false);
        } finally { await screen.unmount(); }
    });

    it('keeps an uninstalled or incompatible persisted attachment visible, refuses its text send, and retains the draft until the exact current generation returns', async () => {
        await setComposerAttachmentProjection({ [issueAttachmentCatalogEntry.id]: issueAttachmentCatalogEntry });
        writeSessionDraftValue(scope(), 's1', 'structuredInput.composerAttachments', composerAttachments);
        const screen = await renderSessionView();
        expect(findAgentInput(screen).props.hasSendableAttachments).toBe(true);
        await act(async () => { await setComposerAttachmentProjection({}, 2); });
        let input = findAgentInput(screen);
        expect(input.props.hasSendableAttachments).toBe(false);
        expect(input.props.attachmentRowItems).toEqual(expect.arrayContaining([expect.objectContaining({ availability: 'unavailable', onRemove: expect.any(Function) })]));
        await changeText(screen, 'Keep this unavailable Session draft');
        await send(screen);
        await waitForSubmittedDraft(screen);
        expect(pendingWrites()).toHaveLength(0);
        expect(httpWrites.filter(write => write.url.pathname.includes('/messages'))).toHaveLength(0);
        expect(modalMockState.current?.spies.alert).toHaveBeenCalledWith('common.error', 'common.unavailable');
        expect(readComposerText(findAgentInput(screen))).toBe('Keep this unavailable Session draft');
        expect(readSessionDraftValue(scope(), 's1', 'structuredInput.composerAttachments')).toEqual(composerAttachments);
        const reinstalled = { ...issueAttachmentCatalogEntry, occurrenceId: 'issues-generation-2' };
        await act(async () => { await setComposerAttachmentProjection({ [reinstalled.id]: reinstalled }, 3); });
        expect(findAgentInput(screen).props.hasSendableAttachments).toBe(true);
        const incompatible = { ...issueAttachmentCatalogEntry, occurrenceId: 'issues-generation-3', definition: {
            ...issueAttachmentCatalogEntry.definition,
            valueSchema: { type: 'object', required: ['slug'], properties: { slug: { type: 'string' } }, additionalProperties: false },
        } } satisfies PluginProjectedComposerAttachmentEntryV1;
        await act(async () => { await setComposerAttachmentProjection({ [incompatible.id]: incompatible }, 4); });
        input = findAgentInput(screen);
        expect(input.props.hasSendableAttachments).toBe(false);
        expect(input.props.attachmentRowItems).toEqual(expect.arrayContaining([expect.objectContaining({ availability: 'invalid', onRemove: expect.any(Function) })]));
        await changeText(screen, 'Keep this invalid Session draft');
        modalMockState.current?.spies.alert.mockClear();
        await send(screen);
        await waitForSubmittedDraft(screen);
        expect(pendingWrites()).toHaveLength(0);
        expect(modalMockState.current?.spies.alert).toHaveBeenCalledWith('common.error', 'common.unavailable');
        expect(readComposerText(findAgentInput(screen))).toBe('Keep this invalid Session draft');
        expect(readSessionDraftValue(scope(), 's1', 'structuredInput.composerAttachments')).toEqual(composerAttachments);
        await screen.unmount();
    });

    it('retries the durable failed-activation banner through the canonical resume action', async () => {
        const screen = await renderSessionView();
        await changeText(screen, 'hello');
        await send(screen);
        const localId = await expectHomeSend({ message: 'hello' });
        await waitForSubmittedDraft(screen);
        expect(readComposerText(findAgentInput(screen))).toBe('');
        expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        await publishDurablePendingState(durablePendingRow(localId, 'enqueue'), {
            requestId: localId, requestedAt: 200, status: 'failed', failureCode: 'runtime_start_failed',
        });
        expect(storage.getState().profileScope).toEqual(scope());
        expect(currentSession().pendingActivationAuthorization).toMatchObject({
            requestId: localId, status: 'failed', failureCode: 'runtime_start_failed',
        });
        expect(currentSession().pendingActivationAuthorization!.requestedAt).toBeGreaterThan(currentSession().activeAt);
        expect(queueLine(screen)).toMatchObject({
            text: 'session.pendingActivation.failed.title',
            detail: 'session.pendingActivation.failed.body',
        });
        expect(screen.findAllByTestId('session-pendingActivation')).toHaveLength(0);
        resumeResponse = async () => ({ type: 'success', sessionId: 's1' });
        await pressQueueLineAction(screen, 'session.pendingActivation.actions.retry');
        await vi.waitFor(() => expect(resumeCalls().at(-1)).toMatchObject({
            targetId: 'm-target', payload: { sessionId: 's1' },
        }));
        expect(actionWrites()).toHaveLength(0);
        expect(findAgentInput(screen).props.connectionStatus?.text).toBe('session.resuming');
        expect(screen.findAllByTestId('session-pendingActivation')).toHaveLength(0);
        await screen.unmount();
    });

    it('shows Home activation waiting until the runtime attaches', async () => {
        const screen = await renderSessionView();
        try {
            await changeText(screen, 'hello');
            await send(screen);
            const localId = await expectHomeSend({ message: 'hello' });
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(pendingWrites()).toEqual([]);
            expect(resumeCalls()).toEqual([]);

            await publishDurablePendingState(durablePendingRow(localId, 'enqueue'), {
                requestId: localId, requestedAt: Date.now(), status: 'waiting',
            });
            expect(currentSession().active).toBe(false);
            expect(queueLine(screen)?.text).toBe('session.pendingActivation.waiting.title');
            await act(async () => {
                updateSession({ active: true, activeAt: Date.now(), presence: 'online' });
            });
            expect(queueLine(screen)?.text).not.toBe('session.pendingActivation.waiting.title');
        } finally { await screen.unmount(); }
    });

    it('does not project a focused runtime ensure onto a same-id Session from another Home', async () => {
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { ensureSessionRuntimeForPendingInput } = await import('@/sync/ops/sessions');
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime) throw new Error('Missing admitting Account lifetime');
        setMachineOnline(true);
        updateSession({ serverId: 'another-home' });
        resumeResponse = async () => ({ type: 'success', sessionId: 's1' });

        await expect(ensureSessionRuntimeForPendingInput({
            sessionId: 's1', machineId: 'm-target', directory: '/tmp/target',
            backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
            serverId: runtime.serverId, accountLifetime,
        })).resolves.toMatchObject({ type: 'success', sessionId: 's1' });

        expect(accountLifetime.isCurrent()).toBe(true);
        expect(resumeCalls()).toHaveLength(1);
        expect(resumeCalls()[0]).toMatchObject({ targetId: 'm-target', token: expect.any(String) });
        expect(currentSession().serverId).toBe('another-home');
        expect(currentSession().resumingAt ?? null).toBeNull();
    });

    it('does not clear a replacement Account resume projection when the focused wake retires', async () => {
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { ensureSessionRuntimeForPendingInput } = await import('@/sync/ops/sessions');
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime) throw new Error('Missing admitting Account lifetime');
        setMachineOnline(true);
        const wake = deferred<ResumeSessionResult>();
        resumeResponse = async () => wake.promise;
        const ensure = ensureSessionRuntimeForPendingInput({
            sessionId: 's1', machineId: 'm-target', directory: '/tmp/target',
            backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
            serverId: runtime.serverId, accountLifetime,
        });
        try {
            await vi.waitFor(() => expect(resumeCalls()).toHaveLength(1));
            expect(currentSession().resumingAt).toEqual(expect.any(Number));
            const replacementScope = { serverId: runtime.serverId, accountId: 'replacement-account' };
            storage.getState().activateProfileScope(replacementScope);
            expect(accountLifetime.isCurrent()).toBe(false);
            storage.setState({ sessions: {} });
            storage.getState().applySessions([createSessionFixture({
                id: 's1', serverId: runtime.serverId, active: false,
            })]);
            storage.getState().markSessionResuming('s1');
            const replacementResumingAt = currentSession().resumingAt;
            expect(replacementResumingAt).toEqual(expect.any(Number));
            wake.resolve({ type: 'success', sessionId: 's1' });
            await expect(ensure).resolves.toMatchObject({ type: 'error' });
            expect(storage.getState().profileScope).toEqual(replacementScope);
            expect(currentSession().resumingAt).toBe(replacementResumingAt);
        } finally {
            wake.resolve({ type: 'success', sessionId: 's1' });
            await ensure;
        }
    });

    it('sends the next message for the same stopped Session to its cached Home', async () => {
        await stoppedSession();
        const screen = await renderSessionView();
        try {
            await changeText(screen, 'Reply with the word awake.');
            await send(screen);
            await expectHomeSend({ message: 'Reply with the word awake.' });
            await waitForSubmittedDraft(screen);
            expect(currentSession().serverId).toBe(runtime.serverId);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
            expect(pendingWrites()).toEqual([]);
            expect(resumeCalls()).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it.each([
        { state: 'starting' as const },
        { state: 'failed' as const, message: 'The selected account is used up.', draftId: 'launch-draft' },
    ])('leaves a launch-owned $state first message to state its outcome without Online or Resume', async pendingLaunch => {
        setMachineOnline(true);
        updateSession({ active: false, presence: 0, ...(pendingLaunch.state === 'failed' ? { archivedAt: 1 } : {}) });
        storage.getState().upsertPendingMessage('s1', {
            id: 'launch-first-turn', localId: 'launch-first-turn', createdAt: 1, updatedAt: 1,
            source: 'local_outbound', pendingLaunch, text: 'Start here', rawRecord: {},
        });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            // The first message states the launch outcome; ordinary Online/Resume would contradict it.
            await vi.waitFor(() => expect(findAgentInput(screen)).toBeTruthy());
            expect(queueLine(screen)).toBeUndefined();
            expect(resumeCalls()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it.each([
        { cause: 'held_by_person' as const, stop: {}, detail: 'session.pendingActivation.held.body' },
        { cause: 'held_by_manager' as const, stop: { managerSessionId: 'lead-session' }, detail: 'session.pendingActivation.held.managerBody' },
    ])('explains a $cause ordinary message on the existing status line with Resume', async ({ cause, stop, detail }) => {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: 'online_only' } });
        setMachineOnline(true);
        const { writeSessionExplicitStopV1ToMetadata } = await import('@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1');
        const { SessionGuardStateV1Schema } = await import('@happier-dev/protocol/machines/guard/sessionGuardStateV1');
        const ownerMetadataView = writeSessionExplicitStopV1ToMetadata({ ...readSessionOwnerMetadataView(currentSession())!,
            sessionGuardStateV1: SessionGuardStateV1Schema.parse({ v: 1, kind: 'stopped', at: 5, rule: 'idle_sessions', freedBytes: 1 }) },
            { v: 1, cause: 'explicit_stop', requestId: 'person-stop', requestedAtMs: 100, ...stop });
        updateSession({ metadataLayoutVersion: 1, ownerMetadataView, active: false, presence: 0 });
        homeSendResult = localId => ({ status: 'held', localId, code: 'session_input_target_unavailable',
            failureCause: projectActionFailureCauseV1({ code: cause }, 'session.message.send', { allowUnknownErrorCode: true }) });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Keep this until I resume.');
            await send(screen);
            await waitForSubmittedDraft(screen);
            const localId = await expectHomeSend({ message: 'Keep this until I resume.' });
            await publishDurablePendingState(durablePendingRow(localId, 'enqueue'));
            expect(resumeCalls()).toEqual([]);
            expect(pendingWrites()).toEqual([]);
            expect(queueLine(screen)).toMatchObject({ text: 'session.pendingActivation.held.title',
                detail, action: { label: 'session.pendingActivation.actions.resume' } });
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(storage.getState().sessionPending.s1.messages).toMatchObject([{ localId, pendingDeliveryStatus: 'server_queued' }]);
            expect(readSessionOwnerMetadataView(currentSession())?.sessionExplicitStopV1).toEqual(ownerMetadataView.sessionExplicitStopV1);
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });

    async function stoppedSession() {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: 'online_only' } });
        setMachineOnline(true);
        const { writeSessionExplicitStopV1ToMetadata } = await import('@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1');
        const ownerMetadataView = writeSessionExplicitStopV1ToMetadata({ ...readSessionOwnerMetadataView(currentSession())! },
            { v: 1, cause: 'explicit_stop', requestId: 'person-stop', requestedAtMs: 100 });
        updateSession({ metadataLayoutVersion: 1, ownerMetadataView, active: false, presence: 0 });
    }

    it.each(['active during admission', 'active after dispatch', 'left during admission'] as const)(
        'keeps a guest Resume in flight when the Session is %s', async transition => {
        await stoppedSession();
        await sodium.ready;
        const { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationV1Schema }
            = await import('@happier-dev/protocol/actions/externalActionApi');
        const key = sodium.crypto_sign_seed_keypair(new Uint8Array(32).fill(23));
        const machine = createMachineFixture({ id: 'm-target', storageMode: 'plain', active: true, activeAt: Date.now(),
            installationId: 'guest-resume-installation', installationPublicKey: sodium.to_base64(key.publicKey, sodium.base64_variants.ORIGINAL),
            access: { custodian: { accountId: 'custodian', displayName: 'Owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' } });
        storage.getState().applyMachines([machine], true, { sourceServerId: runtime.serverId });
        const reached = deferred<void>();
        const response = deferred<void>();
        let requestSignal: AbortSignal | null | undefined;
        let issued = 0;
        guestResumeHttp = { machine: { ...createPlainMachineRowFixture({ id: machine.id, accountId: 'custodian', machine }), accessClass: 'full' },
            request: async (input, init) => {
                const path = new URL(String(input)).pathname;
                if (path === '/v1/actions/session.open/execution-authorization') {
                    const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(JSON.parse(String(init?.body)));
                    if (transition !== 'active after dispatch') {
                        requestSignal = init?.signal;
                        reached.resolve();
                        await response.promise;
                    }
                    return Response.json(ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'guest-resume-proof', installationRecipient: installationRecipientAnswerFixture({ publicKey: key.publicKey, secretKey: key.privateKey }, machine.installationId), binding: {
                        serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', authentication: { kind: 'account', tokenEpoch: 0 },
                        machineId: machine.id, installationId: machine.installationId, custodianAccountId: 'custodian',
                        accountEncryptionMode: 'plain', admittedMachineRole: 'use', actionId: 'session.open',
                        requestId: envelope.requestId, target: envelope.target,
                        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                    } }));
                }
                if (path !== '/v1/actions/session.open') return answerOtherComputerSignInForTests(input, init, 'account-a');
                const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(JSON.parse(String(init?.body)));
                expect(request.envelope).toMatchObject({ input: { sessionId: 's1', intent: 'resume' } });
                expect(request.executionAuthorization?.requesterAccountContext).toBeDefined();
                issued += 1;
                if (transition === 'active after dispatch') {
                    requestSignal = init?.signal;
                    reached.resolve();
                    await response.promise;
                }
                return Response.json({ v: 1, actionId: 'session.open', requestId: request.envelope.requestId,
                    execution: { ok: true, result: { status: 'opened', sessionId: 's1' } } });
            } };
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        let press: Promise<unknown> | undefined;
        try {
            const initiatingComposer = findAgentInput(screen);
            const action = queueLine(screen)?.action;
            expect(action?.label).toBe('session.pendingActivation.actions.resume');
            await act(async () => { press = Promise.resolve(action!.onPress()); });
            await reached.promise;
            expect(requestSignal).toBeDefined();
            expect(requestSignal?.aborted).toBe(false);
            if (transition === 'left during admission') {
                expect(issued).toBe(0);
                await screen.update(<></>);
            } else {
                await act(async () => { updateSession({ active: true, activeAt: Date.now(), presence: 'online' }); });
                await flushHookEffects();
                expect(currentSession().active).toBe(true);
                expect(screen.tree.findAllByType('AgentInput' as never)).toHaveLength(1);
                expect(findAgentInput(screen)).toBe(initiatingComposer);
                expect(requestSignal?.aborted).toBe(false);
            }
            await act(async () => { response.resolve(); await press; });
            await flushHookEffects();
            expect(issued).toBe(1);
            expect(resumeCalls()).toHaveLength(0);
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally {
            response.resolve();
            await press;
            await screen.unmount();
        }
    });

    it('resumes a stopped session for the held original through the composer Resume, carrying its exact id once', async () => {
        await stoppedSession();
        resumeResponse = async () => ({ type: 'success', sessionId: 's1' });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await publishDurablePendingState(durablePendingRow('held-input', 'enqueue'));
            await act(async () => {
                await expect(emitSessionResumeRequest('s1', runtime.serverId, undefined, { heldOriginalLocalId: 'held-input' })).resolves.toBe(true);
            });
            expect(resumeCalls()).toHaveLength(1);
            expect(resumeCalls()[0]?.payload).toMatchObject({ sessionId: 's1',
                executionAuthorization: { provenance: 'user_request', requestId: 'held-input' } });
            expect(pendingWrites()).toHaveLength(0);
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });

    it.each([undefined, 'server_pending'] as const)('queues busy input on an armed model without restarting the runner (intent %s)', async deliveryIntent => {
        const now = Date.now();
        const agentTargetKey = 'agent:happier.agent.codex/codex';
        const selection = { agentTargetKey, providerConnectionId: null, modelId: 'next-model' };
        updateSession({ active: true, activeAt: now, presence: 'online', thinking: true, thinkingAt: now,
            latestTurnStatus: 'in_progress', latestTurnStatusObservedAt: now,
            metadata: { path: '/repo', host: 'host', ...currentSession().metadata, modelSelectionIntentV1: { v: 1, updatedAt: now, selection },
                sessionModelsV1: { v: 1, agentId: 'codex', updatedAt: now - 1,
                    currentModelId: 'old-model', availableModels: [{ id: 'old-model', name: 'Old' }, { id: 'next-model', name: 'Next' }],
                    activeSelectionV1: { v: 1, source: 'runtime_readback', selection: { ...selection, modelId: 'old-model' },
                        runner: { pid: 42, processStartTimeMs: 10 } } } },
        });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Deliver after the busy turn');
            expect(findAgentInput(screen).props.armedRouteContinuation).toMatchObject({ modelLabel: expect.any(String) });
            await send(screen, deliveryIntent ? { deliveryIntent } : undefined);
            await expectHomeSend({ message: 'Deliver after the busy turn', requestedAction: { v: 1, kind: 'enqueue' } });
            expect(findAgentInput(screen).props.sendMenuModes).toContain('server_pending');
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(resumeCalls()).toHaveLength(0);
            expect(rpcCalls.some(call => call.method === SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION)).toBe(false);
        } finally { await screen.unmount(); }
    });

    it.each([
        ['agent_queue', 'steer_now'],
        ['server_pending', 'enqueue'],
        ['interrupt', 'send_now'],
    ] as const)('honors a composer %s choice over standing send preferences', async (mode, action) => {
        storage.setState({ settings: { ...storage.getState().settings,
            sessionMessageSendMode: mode === 'interrupt' ? 'agent_queue' : 'interrupt',
            sessionBusySteerSendPolicy: 'server_pending',
        } });
        updateSession({ active: true, activeAt: Date.now(), presence: 'online', thinking: true, thinkingAt: Date.now(),
            agentStateVersion: 1, agentState: { controlledByUser: false,
                capabilities: { inFlightSteerSupported: true, inFlightSteerAvailable: true },
            },
        });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'chosen delivery');
            await send(screen, { deliveryIntent: mode });
            await expectHomeSend({ message: 'chosen delivery', requestedAction: { v: 1, kind: action } });
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('');
        } finally { await screen.unmount(); }
    });

    it.each([
        ['agent_queue', 'steer_now'], ['interrupt', 'send_now'],
    ] as const)('dispatches the existing queue head from an empty composer with %s', async (deliveryIntent, action) => {
        const row = durablePendingRow('queue-head', 'enqueue');
        const second = durablePendingRow('second-row', 'enqueue');
        pendingReadOverride = () => Response.json({ pending: [row, second].map((message, position) => ({
            localId: message.localId, messageRole: 'user',
            requestedAction: actionWrites().find(write => write.url.pathname.includes(message.localId!))?.body.requestedAction ?? message.pendingRequestedAction,
            content: { t: 'plain', v: message.rawRecord }, status: 'queued', deliveryStatus: { status: 'queued' },
            position, createdAt: message.createdAt, updatedAt: message.updatedAt,
        })) });
        await act(async () => {
            updateSession({ active: true, activeAt: Date.now(), presence: 'online', thinking: true, thinkingAt: Date.now(),
                agentStateVersion: 1, agentState: { controlledByUser: false,
                    capabilities: { inFlightSteerSupported: true, inFlightSteerAvailable: true } } });
            storage.getState().applyPendingSnapshot('s1', { messages: [row, second], discarded: [] });
        });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, '');
            await send(screen, { deliveryIntent, sendNextQueued: true });
            await vi.waitFor(() => expect(actionWrites()).toHaveLength(1));
            expect(actionWrites()[0]?.url.pathname).toContain('/pending/queue-head/');
            expect(actionWrites()[0]?.body).toMatchObject({ requestedAction: { v: 1, kind: action } });
            expect(pendingWrites()).toHaveLength(0);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(storage.getState().sessionPending.s1.messages.map(message => message.localId)).toEqual(['queue-head', 'second-row']);
        } finally { await screen.unmount(); }
    });

    it('empties the box at a forced immediate send and keeps the message and scroll until Home accepts', async () => {
        updateSession({ active: true, activeAt: Date.now(), presence: 'online', agentStateVersion: 1 });
        const handoff = deferred<void>();
        homeSendResult = async localId => {
            await handoff.promise;
            return { status: 'accepted', localId };
        };
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'hello now');
            patchAgentInputLocalUiState(scope(), draftOwner, { scrollY: 12, textLength: 9, fontScale: 1 });
            await send(screen, { forceImmediate: true });
            await expectHomeSend({ message: 'hello now', requestedAction: { v: 1, kind: 'send_now' },
                messageMeta: { happierDeliveryIntentV1: 'explicit_immediate' } });
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(readAgentInputLocalUiState(scope(), draftOwner)?.scrollY).toBe(12);
            await act(async () => { handoff.resolve(); });
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(readAgentInputLocalUiState(scope(), draftOwner)?.scrollY).toBeUndefined();
            expect(pendingWrites()).toEqual([]);
        } finally {
            handoff.resolve();
            await screen.unmount();
        }
    });

    it.each([false, true])('clears its accepted durable draft without alerting after its Session view unmounts (reset-start: %s)', async resetStart => {
        if (resetStart) await enableResetStartProtocol();
        updateSession({ active: true, presence: 'online', agentStateVersion: 1 });
        const handoff = deferred<void>();
        homeSendResult = async localId => {
            await handoff.promise;
            return { status: 'accepted', localId };
        };
        const resetAccepted = deferred<string>();
        enqueueResponse = async write => {
            await handoff.promise;
            const localId = write.body.localId;
            if (typeof localId !== 'string') throw new Error('Expected a durable Pending identity');
            resetAccepted.resolve(localId);
            return acceptedEnqueue(write);
        };
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Send before leaving this Session');
            await send(screen, resetStart ? { resetStart: configureResetQuota() } : undefined);
            if (resetStart) await vi.waitFor(() => expect(pendingWrites()[0]?.body).toMatchObject({
                requestedAction: { kind: 'reset_start' },
            }));
            else await expectHomeSend({ message: 'Send before leaving this Session' });
        } finally {
            await screen.unmount();
            await act(async () => { handoff.resolve(); });
        }
        if (resetStart) await expect(resetAccepted.promise).resolves.toEqual(expect.any(String));
        await vi.waitFor(() => expect(getSessionDraftDocumentFieldValue(getSessionDraftSnapshot(scope(), draftOwner)?.document,
            { kind: 'composer', field: 'text' }) ?? '').toBe(''));
        expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        expect(resumeCalls()).toEqual([]);
    });

    it('keeps admitting a Home Send when the same destination replaces its responsive Session shell', async () => {
        const handoff = deferred<void>();
        homeSendResult = async localId => {
            await handoff.promise;
            return { status: 'accepted', localId };
        };
        let observedLifetime: ServerAccountScopeLifetime | null | undefined;
        function DestinationLifetimeProbe() {
            observedLifetime = useSessionDestinationAccountBinding('s1', runtime.serverId);
            return null;
        }
        const frame = { routeServerId: runtime.serverId, children: <DestinationLifetimeProbe /> };
        const screen = await renderSessionView({ ...frame, presentationKey: 'classic' });
        const lifetime = observedLifetime;
        expect(lifetime?.isCurrent()).toBe(true);
        try {
            await changeText(screen, 'Continue through the phone layout');
            await send(screen);
            const localId = await expectHomeSend({ message: 'Continue through the phone layout' });
            await screen.update(sessionViewFrame({ ...frame, presentationKey: 'cockpit' }));
            expect(observedLifetime).toBe(lifetime);
            expect(lifetime?.isCurrent()).toBe(true);
            await act(async () => { handoff.resolve(); });
            await vi.waitFor(() => expect(readComposerText(findAgentInput(screen))).toBe(''));
            expect(homeSends.map(send => send.localId)).toEqual([localId]);
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally {
            handoff.resolve();
            await screen.unmount();
        }
        expect(lifetime?.isCurrent()).toBe(false);
    });

    it.each([
        { name: 'under its original id while the draft is unchanged', typed: 'List the failing tests', original: true },
        { name: 'as a new message once the person changed it', typed: 'List the failing tests again', original: false },
    ])('sends a kept first message $name', async ({ typed, original }) => {
        const localId = 'original-first-message';
        const text = 'List the failing tests';
        updateSession({ active: true, activeAt: Date.now(), presence: 'online', agentStateVersion: 1 });
        const { buildLocalOutboundAccountActor } = await import('@/sync/domains/messages/outgoingUserMessage');
        storage.getState().upsertPendingMessage('s1', { id: localId, localId, createdAt: 1, updatedAt: 1, source: 'local_outbound',
            sendState: 'failed', pendingLaunch: { state: 'unresolved' }, text, accountActor: buildLocalOutboundAccountActor(scope()),
            rawRecord: { role: 'user', content: { type: 'text', text } } });
        const notice = () => storage.getState().sessionPending.s1?.messages.filter(message => message.pendingLaunch) ?? [];
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, typed);
            await send(screen, { forceImmediate: true });
            const sentId = await expectHomeSend({ message: typed });
            await waitForSubmittedDraft(screen);
            expect(homeSends).toHaveLength(1);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            if (original) expect(sentId).toBe(localId);
            else expect(sentId).not.toBe(localId);
            expect(notice()).toHaveLength(original ? 0 : 1);
        } finally { await screen.unmount(); }
    });

    it.each(['outcomeUnknown', 'rejected'] as const)('keeps the composer draft on Home Send %s', async status => {
        updateSession({ active: true, presence: 'online', agentStateVersion: 1 });
        homeSendResult = localId => status === 'outcomeUnknown'
            ? { status, localId, code: 'account_admission_outcome_unknown' }
            : { status, code: 'session_input_target_unavailable', effectAttempted: false };
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'retry me');
            patchAgentInputLocalUiState(scope(), draftOwner, { scrollY: 12, textLength: 8, fontScale: 1 });
            await send(screen, { forceImmediate: true });
            await expectHomeSend({ message: 'retry me' });
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('retry me');
            expect(readAgentInputLocalUiState(scope(), draftOwner)?.scrollY).toBe(12);
            expect(modalMockState.current?.spies.alert).toHaveBeenCalled();
            expect(pendingWrites()).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it.each([
        { turn: 'a finished turn', latestTurnStatus: 'completed' as const, active: true },
        { turn: 'no turn yet', latestTurnStatus: null, active: true },
        { turn: 'a finished turn', latestTurnStatus: 'completed' as const, active: false },
        { turn: 'a finished turn', latestTurnStatus: 'completed' as const, active: true, asleep: true },
    ])('names the offline Machine instead of saying the Session is ready ($turn, active $active)', async ({ latestTurnStatus, active, asleep }) => {
        updateSession({ active, ...(active ? { activeAt: Date.now(), presence: 'online' as const } : {}), latestTurnStatus, latestTurnStatusObservedAt: latestTurnStatus ? 50 : null });
        setMachineOnline(false, asleep ? { managedInputRuntime: { nativeReady: false, wakeState: null, state: 'asleep' } } : {});
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            // One its owner put to sleep isn't offline: it has the word the header uses.
            if (asleep) expect(queueLine(screen)?.text).toMatch(/ · managedPower\.asleep$/);
            else expect(queueLine(screen)?.text).toBe('session.pendingActivation.queued_offline.title');
            await act(async () => { setMachineOnline(true); });
            expect(queueLine(screen)?.text).not.toBe('session.pendingActivation.queued_offline.title');
        } finally { await screen.unmount(); }
    });

    it('says that the Machine sleeps, not that its Provider has a problem, and still names a real one', async () => {
        const connectionId = ProviderConnectionIdSchema.parse('pc_sleep');
        const metadata = { path: '/repo', host: 'host', ...currentSession().metadata,
            modelSelectionIntentV1: { v: 1 as const, updatedAt: 1, selection: {
                agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: connectionId, modelId: 'model-a' } },
            providerBindingV1: { v: 1 as const, connectionId, contributionKey: null, connectionRevision: 1,
                protocol: 'openai-responses' as const, materialization: 'engineConfig' as const,
                compatibilityFingerprint: 'compatibility:v1:a', bindingSecurityFingerprint: 'binding-security:v1:a',
                displaySnapshot: { providerName: 'Gateway', connectionName: 'Work', connectionRole: 'named' as const,
                    connectionDisplayNameMode: 'custom' as const } } };
        updateSession({ active: true, activeAt: Date.now(), presence: 'online' as const, metadata,
            latestTurnStatus: 'completed', latestTurnStatusObservedAt: 50 });
        const reads = () => rpcCalls.filter(call => call.method === RPC_METHODS.DAEMON_PROVIDERS_BINDING_STATUS).length;
        let powerAt = Date.now();
        const power = (on: boolean, state: 'asleep' | 'starting' | null = on ? null : 'asleep') => act(async () => { storage.getState().applyMachines([createMachineFixture({
            id: 'm-target', storageMode: 'plain', presenceProtocolVersion: 1, active: on, activeAt: powerAt += 1,
            managedMachineRef: { homeId: 'home', managedId: 'managed' },
            ...(state ? { managedInputRuntime: { nativeReady: false, wakeState: null, state } } : {}),
        })], true, { sourceServerId: runtime.serverId }); });
        providerBindingAnswer = () => ({ ok: true, result: { status: 'current' } });
        const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
        resetServerFeaturesClientForTests();
        storage.setState({ settings: { ...storage.getState().settings, featureToggles: { providers: true } } });
        await power(true);
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await vi.waitFor(() => expect(reads()).toBe(1));
            // The frozen Machine still holds its connection, so the Home sends the question and then loses the answer.
            providerBindingAnswer = () => ({ ok: false, error: 'RPC target disconnected after request submission',
                errorCode: RPC_ERROR_CODES.OUTCOME_UNKNOWN });
            await power(false);
            await vi.waitFor(() => expect(reads()).toBe(2));
            await flushHookEffects();
            expect(queueLine(screen)).toMatchObject({ text: expect.stringMatching(/ · managedPower\.asleep$/) });
            expect(queueLine(screen)?.action).toBeUndefined();

            // Connected again but still starting, it may not answer yet; once it is ready, nothing of that stays.
            await power(true, 'starting');
            await flushHookEffects();
            expect(queueLine(screen)?.text ?? '').not.toMatch(/settingsProviders|providerBinding/);
            // On again, but nothing there has answered yet: it still starts, and what was lost in its sleep isn't said.
            let answer!: (value: unknown) => void;
            providerBindingAnswer = () => new Promise(resolve => { answer = resolve; });
            await power(true);
            await flushHookEffects();
            expect(queueLine(screen)).toMatchObject({ text: 'managedWake.starting' });
            await act(async () => { answer({ ok: true, result: { status: 'current' } }); });
            await flushHookEffects();
            expect(queueLine(screen)?.text ?? '').not.toMatch(/settingsProviders|providerBinding|managedWake/);

            // The question can get lost while its connection comes back. That says nothing about the Provider.
            await power(false);
            await flushHookEffects();
            await power(true);
            await flushHookEffects();
            expect(queueLine(screen)).toMatchObject({ text: 'managedWake.starting' });
            await act(async () => { answer({ ok: false, error: 'RPC target disconnected after request submission',
                errorCode: RPC_ERROR_CODES.OUTCOME_UNKNOWN }); });
            await flushHookEffects();
            expect(queueLine(screen)?.text ?? '').not.toMatch(/settingsProviders|providerBinding/);

            providerBindingAnswer = () => ({ ok: true, result: { status: 'disabled',
                error: createProviderErrorV1('provider_connection_disabled', { connectionId, machineId: 'm-target' }) } });
            await power(false);
            await power(true);
            await vi.waitFor(() => expect(queueLine(screen)?.text).toBe('session.providerBinding.disabledTitle'));
        } finally { await screen.unmount(); }
    });

    it.each([
        { policy: 'online_only', text: 'sessionInfo.inactiveNextMessageCanRestart' },
        { policy: 'manual', text: 'session.inactiveResumable' },
    ] as const)('promises a restart by the next message only when that setting starts one ($policy)', async ({ policy, text }) => {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: policy } });
        updateSession({ active: false, presence: 0 });
        setMachineOnline(true);
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            expect(queueLine(screen)?.text).toBe(text);
        } finally { await screen.unmount(); }
    });

    it('says an archived Session takes no message and keeps the draft', async () => {
        updateSession({ active: false, presence: 0, archivedAt: 1 });
        setMachineOnline(true);
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Written to an archived Session');
            await send(screen);
            await waitForSubmittedDraft(screen);
            expect(modalMockState.current?.spies.alert.mock.calls.map(call => call[1]))
                .toEqual(['session.pendingMessages.admissionRejected.archived']);
            expect(readComposerText(findAgentInput(screen))).toBe('Written to an archived Session');
            expect(homeSends).toEqual([]);
            expect(pendingWrites()).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it.each([
        { state: 'archived', patch: { archivedAt: 1 }, text: 'session.inactiveArchived' },
        { state: 'on a deleted Machine', patch: { lifecycleStateReason: 'machine_deleted' }, text: 'session.machineDeleted' },
    ] as const)('never promises that a message wakes an idle-stopped Session it cannot start ($state)', async ({ patch, text }) => {
        updateSession({ metadataLayoutVersion: 1, active: false, presence: 0, ownerMetadataView: {
            ...readSessionOwnerMetadataView(currentSession())!,
            sessionGuardStateV1: { v: 1, kind: 'stopped', at: 100, rule: 'idle_sessions', idleMs: 900_000 },
        } });
        setMachineOnline(true);
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            expect(queueLine(screen)?.text).toBe('machineGuard.session.stoppedToFreeMemory');
            await act(async () => { updateSession(patch); });
            expect(queueLine(screen)?.text).toBe(text);
            expect(findAgentInput(screen).props.placeholder).not.toBe('machineGuard.session.wakePlaceholder');
        } finally { await screen.unmount(); }
    });

    it.each(['online_only', 'when_available'] as const)('holds ordinary Send in Home Pending while the Machine is offline (%s)', async (policy) => {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: policy } });
        setMachineOnline(false);
        homeSendResult = () => offlineHomeSendRefusal;
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Keep this queued draft');
            const pendingReadsBeforeSend = pendingReads.length;
            await send(screen);
            await waitForSubmittedDraft(screen);
            expect(pendingWrites()).toHaveLength(1);
            expect(pendingWrites()[0]?.body).toMatchObject({
                requestedAction: { v: 1, kind: 'enqueue' },
                content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Keep this queued draft' } } },
            });
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBe(policy === 'when_available' ? true : undefined);
            expect(pendingReads).toHaveLength(pendingReadsBeforeSend);
            expect(homeSends).toHaveLength(0);
            expect(resumeCalls()).toHaveLength(0);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            const localId = String(pendingWrites()[0]?.body.localId);
            expect(storage.getState().sessionPending.s1.messages).toMatchObject([
                { localId, deliveryStatus: 'accepted' },
            ]);
            const authorization = policy === 'when_available'
                ? { requestId: localId, requestedAt: 300, status: 'waiting' } as const
                : null;
            await publishDurablePendingState(durablePendingRow(localId, 'enqueue'), authorization);
            expect(storage.getState().sessionPending.s1.messages).toMatchObject([
                { localId, pendingDeliveryStatus: 'server_queued' },
            ]);
            const notice = policy === 'when_available' ? 'waiting_offline' : 'queued_offline';
            expect(queueLine(screen)).toMatchObject({ text: `session.pendingActivation.${notice}.title`,
                detail: `session.pendingActivation.${notice}.body` });
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });

    it.each([
        { away: 'asleep', text: 'status.permissionRequired · managedPower.asleep. session.permissionUnreachable.detail' },
        { away: 'offline', text: 'session.permissionUnreachable.status' },
    ] as const)('keeps saying that a permission question waits while its Machine is $away', async ({ away, text }) => {
        updateSession({ active: false, presence: 0, agentStateVersion: 1, agentState: { controlledByUser: false,
            requests: { 'perm-1': { tool: 'Bash', kind: 'permission', arguments: { command: 'date' }, createdAt: 100 } } } });
        setMachineOnline(false, away === 'asleep' ? { managedInputRuntime: { nativeReady: false, wakeState: null, state: 'asleep' } } : {});
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            expect(queueLine(screen)?.text).toBe(text);
            // Without an open question the Session is simply out of reach.
            await act(async () => { updateSession({ agentStateVersion: 2, agentState: { controlledByUser: false, requests: {},
                completedRequests: { 'perm-1': { tool: 'Bash', kind: 'permission', arguments: { command: 'date' }, createdAt: 100, completedAt: 200, status: 'denied' } } } }); });
            expect(queueLine(screen)?.text).toBe('session.inactiveMachineOffline');
        } finally { await screen.unmount(); }
    });

    it('starts the sleeping Machine from the line that says a permission question waits', async () => {
        const controller = { machineId: 'controller', installationId: 'controller-installation' };
        const launch = { provider: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} };
        managedWakeMachine = ManagedMachineV1Schema.parse({ id: 'managed-guest', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch,
            resource: { contributionRef: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, value: {} },
            controller, enrolledMachineId: 'm-target', creationState: 'active', allocation: 'bound',
            desired: 'stop', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: 10, availability: 'present', power: 'stopped', storage: 'retained' },
            reviewedFacts: { launch, controller, optionStatus: 'current', billing: { location: 'local', stoppedBilling: 'not-billed' },
                prerequisites: [], retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
                retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] } },
        });
        updateSession({ active: false, presence: 0, agentStateVersion: 1, agentState: { controlledByUser: false,
            requests: { 'perm-1': { tool: 'Bash', kind: 'permission', arguments: { command: 'date' }, createdAt: 100 } } } });
        setMachineOnline(false, { managedInputRuntime: { nativeReady: false, wakeState: null, state: 'asleep' } });
        storage.getState().applyMachines([createMachineFixture({ id: 'controller', active: true, activeAt: Date.now() })], false, { sourceServerId: runtime.serverId });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await vi.waitFor(() => expect(queueLine(screen)?.action?.label).toBe('managedMachines.actions.start'));
            await pressQueueLineAction(screen, 'managedMachines.actions.start');
            await vi.waitFor(() => expect(httpWrites.filter(write => write.url.pathname === '/v1/actions/machines.managed.power.set')).toHaveLength(1));
        } finally { await screen.unmount(); }
    });

    it.each([
        { policy: 'online_only', starts: true },
        { policy: 'manual', starts: false },
    ] as const)('says what happens to a message for an idle-stopped Session whose Machine is away ($policy)', async ({ policy, starts }) => {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: policy } });
        updateSession({ metadataLayoutVersion: 1, active: false, presence: 0, ownerMetadataView: {
            ...readSessionOwnerMetadataView(currentSession())!,
            sessionGuardStateV1: { v: 1, kind: 'stopped', at: 100, rule: 'idle_sessions', idleMs: 900_000 },
        } });
        setMachineOnline(false);
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            expect(queueLine(screen)?.text).toBe(starts ? 'machineGuard.session.stoppedToFreeMemory' : 'session.inactiveMachineOffline');
            expect(findAgentInput(screen).props.placeholder === 'machineGuard.session.wakePlaceholder').toBe(starts);
            await changeText(screen, 'Go on');
            await send(screen);
            await waitForSubmittedDraft(screen);
            expect(pendingWrites()).toHaveLength(1);
            expect(pendingWrites()[0]?.body.requestedAction).toEqual({ v: 1, kind: 'enqueue' });
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBe(starts);
            const localId = String(pendingWrites()[0]?.body.localId);
            await publishDurablePendingState(durablePendingRow(localId, 'enqueue'),
                starts ? { requestId: localId, requestedAt: 300, status: 'waiting' } : null);
            expect(queueLine(screen)?.text).toBe(`session.pendingActivation.${starts ? 'waiting_offline' : 'queued_offline'}.title`);
            if (starts) return;
            // Nothing starts it by itself, so the line offers the start once the Machine is back.
            await act(async () => { setMachineOnline(true); });
            expect(queueLine(screen)).toMatchObject({ text: 'session.pendingActivation.queued.title',
                action: { label: 'session.pendingActivation.actions.resume' } });
        } finally { await screen.unmount(); }
    });

    it.each([
        { policy: 'when_available', machine: 'on', starts: true },
        { policy: 'when_available', machine: 'off', starts: true },
        { policy: 'online_only', machine: 'on', starts: true },
        { policy: 'online_only', machine: 'off', starts: false },
        { policy: 'manual', machine: 'on', starts: false },
        { policy: 'online_only', machine: 'on', stopped: true, starts: true },
        { policy: 'manual', machine: 'on', stopped: true, starts: false },
    ] as const)('asks the Home to start a Session on a shared Machine as the sender chose ($policy, $machine, $stopped)', async row => {
        // The guest's own record names the Machine and the folder, never the Agent's conversation there.
        updateSession({ metadataLayoutVersion: 1, ownerMetadataView: { machineId: 'm-target', host: 'tester.local', path: '/tmp/target', homeDir: '/tmp' } });
        if ('stopped' in row) await stoppedSession();
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: row.policy } });
        // That Machine runs the Session without this person's sign-in, so only the Home can ask it to start.
        storage.getState().applyMachines([createMachineFixture({ id: 'm-target', storageMode: 'plain', active: row.machine === 'on',
            activeAt: row.machine === 'on' ? Date.now() : 0,
            access: { custodian: { accountId: 'custodian', displayName: 'Owner' }, role: 'use', resourceMode: 'plain',
                accessState: 'ready', sessionStart: 'scoped' } })], true, { sourceServerId: runtime.serverId });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Go on');
            await send(screen);
            await waitForSubmittedDraft(screen);
            expect(pendingWrites()).toHaveLength(1);
            expect(pendingWrites()[0]?.body.requestedAction).toEqual({ v: 1, kind: 'enqueue' });
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBe(row.starts ? true : row.policy === 'manual' ? false : undefined);
            expect(homeSends).toHaveLength(0);
            expect(resumeCalls()).toHaveLength(0);
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });

    it.each(['Send', 'Resume', 'Send, stopped again meanwhile', 'Send, the Stop can\'t be ended'] as const)(
        'ends the Stop its person sees once a shared Machine is asked to start the Session (%s)', async kind => {
        await stoppedSession();
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: 'when_available' } });
        const { writeSessionExplicitStopV1ToMetadata } = await import('@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1');
        const atHome = (session: Session) => SessionCurrentProjectionRecordV1Schema.parse(createPlainSessionByIdResponseFixture(session).session);
        const home = createSessionMetadataHttpBoundary(() => ({}));
        home.replaceSession('s1', atHome(currentSession()));
        const stopAtHome = async () => (await home.handle('https://home.test/v2/sessions/s1')!.json()).session.ownerMetadata.v.runtime?.sessionExplicitStopV1?.requestId;
        let refusedWrites = 0;
        const machine = createMachineFixture({ id: 'm-target', storageMode: 'plain', active: true, activeAt: Date.now(),
            access: { custodian: { accountId: 'custodian', displayName: 'Owner' }, role: 'use', resourceMode: 'plain',
                accessState: 'ready', sessionStart: 'scoped' } });
        storage.getState().applyMachines([machine], true, { sourceServerId: runtime.serverId });
        guestResumeHttp = { machine: ownerMachineRow(machine.id),
            request: async (input, init) => {
                if (new URL(String(input)).pathname !== '/v2/sessions/s1') return null;
                if (init?.method === 'PATCH' && kind === 'Send, the Stop can\'t be ended') {
                    refusedWrites += 1;
                    return Response.json({ error: 'Failed to update session' }, { status: 500 });
                }
                return home.handle(input, init);
            } };
        expect(await stopAtHome()).toBe('person-stop');
        if (kind === 'Send, stopped again meanwhile') enqueueResponse = async write => {
            home.replaceSession('s1', atHome({ ...currentSession(), metadataVersion: currentSession().metadataVersion + 1,
                ownerMetadataView: writeSessionExplicitStopV1ToMetadata(readSessionOwnerMetadataView(currentSession())!,
                    { v: 1, cause: 'explicit_stop', requestId: 'stop-on-the-phone', requestedAtMs: 200 }) }));
            return acceptedEnqueue(write);
        };
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            if (kind === 'Resume') {
                await act(async () => { await queueLine(screen)!.action!.onPress(); });
            } else {
                await changeText(screen, 'Go on');
                await send(screen);
                await waitForSubmittedDraft(screen);
            }
            await vi.waitFor(() => expect(pendingWrites()).toHaveLength(1));
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBe(true);
            await vi.waitFor(() => expect(home.writes.length + refusedWrites).toBeGreaterThan(0));
            const ended = kind === 'Send' || kind === 'Resume';
            await vi.waitFor(async () => expect(await stopAtHome())
                .toBe(ended ? undefined : kind === 'Send, stopped again meanwhile' ? 'stop-on-the-phone' : 'person-stop'));
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
            if (ended) await vi.waitFor(() => expect(readSessionOwnerMetadataView(currentSession())).not.toHaveProperty('sessionExplicitStopV1'));

            // Their next Send would see the newer Stop and end that one too.
            if (kind === 'Send, stopped again meanwhile') return;

            // A later message for that Machine while it is off asks for the start too, also when that Stop is still shown.
            await act(async () => { publishMachineActivityForTest([storage.getState().machines['m-target']!], { active: false, activeAt: 0 }); });
            expect(resolveMachineReachability(scope(), storage.getState().machines['m-target']!)).toBe('unreachable');
            await changeText(screen, 'And this while it is off');
            await send(screen);
            await waitForSubmittedDraft(screen);
            expect(pendingWrites()).toHaveLength(2);
            expect(pendingWrites()[1]?.body.resumeWhenAvailable).toBe(true);
        } finally { await screen.unmount(); }
    });

    it.each(['after a Stop', 'ended'] as const)('keeps a message queued for an own reachable Machine when the sender never starts automatically (%s)', async end => {
        if (end === 'after a Stop') await stoppedSession();
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: 'manual' } });
        setMachineOnline(true);
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Not now');
            await send(screen);
            await waitForSubmittedDraft(screen);
            // The Machine starts the Session for any message it is handed, so this one waits at the Home.
            expect(homeSends).toHaveLength(0);
            expect(pendingWrites()).toHaveLength(1);
            expect(pendingWrites()[0]?.body.requestedAction).toEqual({ v: 1, kind: 'enqueue' });
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBe(false);
            expect(resumeCalls()).toHaveLength(0);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });

    it('explains an offline Machine Send now refusal before admission and keeps the unqueued draft', async () => {
        await stoppedSession();
        setMachineOnline(false);
        homeSendResult = () => offlineHomeSendRefusal;
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Keep this unsent draft');
            await send(screen, { forceImmediate: true });
            await expectHomeSend({ message: 'Keep this unsent draft', requestedAction: { v: 1, kind: 'send_now' } });
            await waitForSubmittedDraft(screen);
            await vi.waitFor(() => expect(modalMockState.current?.spies.alert).toHaveBeenCalled());
            expect(readComposerText(findAgentInput(screen))).toBe('Keep this unsent draft');
            expect(pendingWrites()).toEqual([]);
            expect(storage.getState().sessionPending.s1.messages).toEqual([]);
            expect(await loadPendingOutboxForSession('s1', scope())).toEqual([]);
            const alert = modalMockState.current?.spies.alert.mock.calls.at(-1);
            expect(alert?.slice(0, 2)).toEqual(['common.error', 'errors.machineNotAnswering']);
            const technical = alert?.[2]?.find(button => button.text === 'approvals.technicalDetails');
            expect(technical?.onPress).toBeTypeOf('function');
            await act(async () => { technical?.onPress?.(); });
            expect(readActionFailureDetails(modalMockState.current?.spies.alert.mock.calls.at(-1)?.[1])).toMatchObject({
                code: 'target_unavailable', reason: 'machine_offline',
            });
        } finally { await screen.unmount(); }
    });

    it.each([
        { session: 'running', policy: 'online_only', starts: undefined },
        { session: 'stopped', policy: 'online_only', starts: true },
        // Its runner may already be gone, and this person starts Sessions themselves.
        { session: 'running', policy: 'manual', starts: false },
    ] as const)('leaves a message waiting at the Home when the Home knows before the app that its Machine is away ($session, $policy)', async ({ session, policy, starts }) => {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: policy } });
        setMachineOnline(true);
        updateSession(session === 'running' ? { active: true, presence: 'online', agentStateVersion: 1 } : { active: false, presence: 0 });
        homeSendResult = () => offlineHomeSendRefusal;
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Send while Happier restarts');
            await send(screen);
            const localId = await expectHomeSend({ message: 'Send while Happier restarts' });
            await waitForSubmittedDraft(screen);
            expect(pendingWrites()).toHaveLength(1);
            expect(pendingWrites()[0]?.body).toMatchObject({ localId, requestedAction: { v: 1, kind: 'enqueue' } });
            // The person's setting for stopped Sessions decides; a running one takes the message itself.
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBe(starts);
            expect(homeSends).toHaveLength(1);
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });

    it('keeps an ordinary Send draft when Home refuses it without a reason and retries the same input after recovery', async () => {
        setMachineOnline(true);
        updateSession({ active: true, presence: 'online', agentStateVersion: 1 });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        const alert = modalMockState.current!.spies.alert;
        try {
            await changeText(screen, 'Send while the daemon is ready');
            await send(screen);
            await expectHomeSend({ message: 'Send while the daemon is ready' });
            await vi.waitFor(() => expect(readComposerText(findAgentInput(screen))).toBe(''));
            expect(alert).not.toHaveBeenCalled();

            homeSendResult = () => unavailableHomeSendRefusal;
            const draft = 'Keep this draft through the reconnect';
            await changeText(screen, draft);
            await send(screen);
            const localId = await expectHomeSend({ message: draft });
            await vi.waitFor(() => expect(alert.mock.calls.at(-1)?.[1]).toBe('errors.actionTargetUnavailable'));
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe(draft);
            expect(findAgentInput(screen).props.isSendDisabled).toBe(false);
            expect(homeSends).toHaveLength(2);
            expect(homeSends[1]?.input.localId).toBe(localId);
            // The message Home took before still stands there; the refused one is back in the box only.
            expect(storage.getState().sessionPending.s1.messages).toMatchObject([{ text: 'Send while the daemon is ready', deliveryStatus: 'accepted' }]);
            expect(await loadPendingOutboxForSession('s1', scope())).toEqual([]);
            expect(pendingWrites()).toEqual([]);

            homeSendResult = retryLocalId => ({ status: 'accepted', localId: retryLocalId });
            await send(screen);
            await vi.waitFor(() => expect(readComposerText(findAgentInput(screen))).toBe(''));
            expect(homeSends).toHaveLength(3);
            expect(homeSends[2]?.input).toMatchObject({ message: draft, localId });
            expect(alert).toHaveBeenCalledTimes(1);
        } finally { await screen.unmount(); }
    });

    it('keeps the draft for a sleeping Machine that messages don\'t start, and leads to its page', async () => {
        setMachineOnline(true);
        updateSession({ active: true, presence: 'online', agentStateVersion: 1 });
        homeSendResult = () => ({ ...unavailableHomeSendRefusal, failureCause: { phase: 'machines.managed.wake', errorClass: 'Error',
            errorCode: 'target_unavailable', nativeErrorReason: 'managed_power_required', httpStatus: null } });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        const alert = modalMockState.current!.spies.alert;
        try {
            await changeText(screen, 'Are you awake');
            await send(screen);
            await vi.waitFor(() => expect(alert.mock.calls.at(-1)?.slice(0, 2)).toEqual(['managedPower.asleep', 'managedWake.startBeforeSend']));
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('Are you awake');
            expect(pendingWrites()).toEqual([]);
            alert.mock.calls.at(-1)?.[2]?.find((button: { text: string }) => button.text === 'runs.openMachine')?.onPress?.();
            expect(JSON.stringify(routerPushSpy.mock.calls.at(-1))).toContain('machines');
        } finally { await screen.unmount(); }
    });

    it('enqueues signed-in locally attached input when the send action explicitly requests the server pending queue', async () => {
        setMachineOnline(true);
        const { useMachineAgent } = await import('@/agents/machineAgents/useMachineAgents');
        const { renderHook } = await import('@/dev/testkit/hooks/renderHook');
        projection = PluginProjectionV2Schema.parse({ v: 2, generation: 1, familiesById: {}, agentsById: {
            codex: { id: 'codex', title: 'Codex', identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
                catalogAgentId: 'codex', isBuiltIn: true,
                capabilities: { sessions: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: true } },
            },
        } });
        storage.setState({ settings: { ...storage.getState().settings, sessionMessageSendMode: 'agent_queue' } });
        updateSession({ active: true, presence: 'online', agentStateVersion: 1, agentState: {
            controlledByUser: true, capabilities: { inFlightSteer: true, inFlightSteerSupported: true, inFlightSteerAvailable: true },
        } });
        const auth = await renderHook(() => useMachineAgent({ serverId: runtime.serverId, machineId: 'm-target', agentId: 'codex' }));
        try {
            await vi.waitFor(() => expect(auth.getCurrent()?.signIn.status).toBe('signedIn'));
            const screen = await renderSessionView({ routeServerId: runtime.serverId });
            try {
                await changeText(screen, 'queue me');
                await send(screen, { deliveryIntent: 'server_pending' });
                await expectHomeSend({ message: 'queue me', requestedAction: { v: 1, kind: 'enqueue' } });
                await waitForSubmittedDraft(screen);
                expect(readComposerText(findAgentInput(screen))).toBe('');
                expect(pendingWrites()).toEqual([]);
                expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
            } finally { await screen.unmount(); }
        } finally {
            await auth.unmount();
        }
    });

    it('states an offline queued message on the status line and authorizes the exact durable row for processing when online', async () => {
        setMachineOnline(false);
        const screen = await renderSessionView();
        await publishDurablePendingState(durablePendingRow('queued-row', 'enqueue'));
        expect(screen.findAllByTestId('session-pendingActivation')).toHaveLength(0);
        expect(queueLine(screen)?.text).toBe('session.pendingActivation.queued_offline.title');
        await pressQueueLineAction(screen, 'session.pendingActivation.actions.process_when_online');
        await vi.waitFor(() => expect(actionWrites()).toHaveLength(1));
        expect(actionWrites()[0]?.url.pathname).toContain('queued-row');
        expect(actionWrites()[0]?.body).toMatchObject({ requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: true });
        expect(resumeCalls()).toHaveLength(0);
        await screen.unmount();
    });

    it('says that the message stays queued when the Home cannot start the Session for it', async () => {
        homeKeepsMessageQueued = true;
        setMachineOnline(false);
        const row = durablePendingRow('queued-row', 'enqueue');
        pendingReadOverride = () => Response.json({ pending: [{ localId: row.localId, messageRole: 'user',
            requestedAction: row.pendingRequestedAction, content: { t: 'plain', v: row.rawRecord },
            status: 'queued', deliveryStatus: { status: 'queued' }, position: 0, createdAt: row.createdAt, updatedAt: row.updatedAt }] });
        const screen = await renderSessionView();
        try {
            await publishDurablePendingState(row);
            await pressQueueLineAction(screen, 'session.pendingActivation.actions.process_when_online');
            await vi.waitFor(() => expect(actionWrites()).toHaveLength(1));
            await vi.waitFor(() => expect(modalMockState.current?.spies.alert)
                .toHaveBeenCalledWith('session.pendingActivation.queued.title', 'session.pendingActivation.queued.body'));
            await vi.waitFor(() => expect(queueLine(screen)?.text).toBe('session.pendingActivation.queued_offline.title'));
        } finally { await screen.unmount(); }
    });

    it.each(['resume', 'process_when_online', 'refused', 'stale-start'] as const)(
        'recovers a failed stopped managed wake through the ordinary pending owner (%s)', async entry => {
        const controller = { machineId: 'controller', installationId: 'controller-installation' };
        managedWakeMachine = ManagedMachineV1Schema.parse({ id: 'managed-guest', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: { provider: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.native', localId: 'vm' }, schemaVersion: 1, value: {} },
            controller, enrolledMachineId: 'm-target', creationState: 'active', allocation: 'bound',
            desired: 'stop', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'unused', afterMs: 3600000, effect: 'stop' }, wakeOnAcceptedMessage: true,
            observation: { observedAt: 10, availability: 'present', power: 'stopped', storage: 'retained' },
        });
        setMachineOnline(false);
        const row = { ...durablePendingRow('wake-message', 'enqueue'),
            ...(entry === 'resume' || entry === 'stale-start' ? {} : { pendingActivationHoldReason: entry === 'refused'
                ? 'managed_power_required' as const : 'resume_not_requested' as const }),
        };
        // The Home read must retain its admitted row when PATCH invalidates the
        // pending list; the harness's ordinary empty-list default cannot model it.
        pendingReadOverride = () => Response.json({ pending: [{ localId: row.localId, messageRole: 'user',
            requestedAction: row.pendingRequestedAction, content: { t: 'plain', v: row.rawRecord },
            status: 'queued', deliveryStatus: { status: 'queued' }, position: 0, createdAt: row.createdAt, updatedAt: row.updatedAt,
            ...(row.pendingActivationHoldReason ? { activationHoldReason: row.pendingActivationHoldReason } : {}),
        }] });
        await publishDurablePendingState(row, { requestId: row.localId!, requestedAt: 200,
            ...(entry === 'stale-start'
                ? { status: 'waiting' as const }
                : { status: 'failed' as const, failureCode: 'managed_start_denied' as const }),
            managedWakeTargetV1: { homeId: runtime.serverIdentityId, managedId: 'managed-guest', enrolledMachineId: 'm-target', expectedIntentRevision: 1, controller,
                reason: 'admitted-work', origin: { kind: 'session-input', session: { homeId: runtime.serverIdentityId, sessionId: 's1' },
                    pendingRequestId: row.localId!, requestedAt: 200 } },
        });
        const staleStart = entry === 'stale-start';
        if (staleStart) {
            const artifactId = await createManagedStartAsk('lost-live-invocation');
            await replayApprovedAsDaemon({ serverId: runtime.serverId, machineId: controller.machineId, artifactId, decision: 'approve' });
            await replayApprovedAsDaemon({ serverId: runtime.serverId, machineId: controller.machineId, artifactId });
            const body = approvalArtifacts.readPlainBody(artifactId);
            expect(body).not.toBeNull();
            expect(StoredApprovalRequestSchema.parse(JSON.parse(body!))).toMatchObject({ status: 'failed',
                execution: { ok: false, errorCode: 'approval_origin_unavailable', effectAttempted: false,
                    details: { reason: 'live_invocation_unavailable' } } });
            managedRecoveryCreatesAsk = true;
        }
        writeExistingSessionDraft({ scope: scope(), sessionId: 's1', patch: { text: 'Keep my other draft' } });
        const screen = await renderSessionView();
        try {
            // Wait for the real exact-resource read, not only the retained target.
            await vi.waitFor(() => expect((findAgentInput(screen).props.statusBadges as AgentInputStatusBadge[])
                .some(badge => badge.testID === 'session.managedWake.agentStartFailed.badge') || queueLine(screen)?.text === 'managedWake.refused'
                || queueLine(screen)?.action?.label === 'session.pendingActivation.actions.process_when_online').toBe(true));
            if (entry === 'process_when_online' || entry === 'stale-start') await pressQueueLineAction(screen, 'session.pendingActivation.actions.process_when_online');
            else await act(async () => { await emitSessionResumeRequest('s1'); });
            if (entry === 'refused') {
                expect(queueLine(screen)?.text).toBe('managedWake.refused');
                expect(actionWrites()).toHaveLength(0);
                expect(modalMockState.current?.spies.alert).toHaveBeenCalledWith('session.resumeFailed', 'managedWake.refused');
            } else {
                await vi.waitFor(() => expect(actionWrites()).toHaveLength(1));
                expect(actionWrites()[0]?.url.pathname).toContain('/v2/sessions/s1/pending/wake-message/');
                expect(actionWrites()[0]?.body).toMatchObject({ requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: true });
                expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
            }
            expect(resumeCalls()).toHaveLength(0);
            expect(pendingWrites()).toHaveLength(0);
            expect(httpWrites.filter(write => write.url.pathname.includes('power.set'))).toHaveLength(0);
            expect(readComposerText(findAgentInput(screen))).toBe('Keep my other draft');
            expect(storage.getState().sessionPending.s1.messages).toMatchObject([{ localId: 'wake-message', pendingDeliveryStatus: 'server_queued' }]);
            expect(readSessionOwnerMetadataView(currentSession())?.codexSessionId).toBe('codex-session-1');
            if (staleStart) {
                // HTTP dispatch is recorded before the controller's Artifact write settles.
                await vi.waitFor(() => expect(approvalArtifacts.list()).toHaveLength(2));
                const fresh = approvalArtifacts.list().find(artifact => {
                    const body = approvalArtifacts.readPlainBody(artifact.id);
                    return body && StoredApprovalRequestSchema.parse(JSON.parse(body)).status === 'open';
                });
                expect(fresh).toBeDefined();
                expect(StoredApprovalRequestSchema.parse(JSON.parse(approvalArtifacts.readPlainBody(fresh!.id)!)))
                    .toMatchObject({ actionId: 'machines.managed.power.set', actionArgs: { managedId: 'managed-guest', intent: 'start', expectedRevision: 1 } });
            }
        } finally { await screen.unmount(); }
    });

    it('resumes through the canonical session action from the online queued status line', async () => {
        resumeResponse = async () => ({ type: 'success', sessionId: 's1' });
        const screen = await renderSessionView();
        await publishDurablePendingState(durablePendingRow('queued-row', 'enqueue'));
        expect(queueLine(screen)?.text).toBe('session.pendingActivation.queued.title');
        await pressQueueLineAction(screen, 'session.pendingActivation.actions.resume');
        await vi.waitFor(() => expect(resumeCalls()).toHaveLength(1));
        expect(actionWrites()).toHaveLength(0);
        expect(findAgentInput(screen).props.connectionStatus?.text).toBe('session.resuming');
        expect(screen.findAllByTestId('session-pendingActivation')).toHaveLength(0);
        await screen.unmount();
    });

    it('shows waiting while offline and keeps the exact durable row queued', async () => {
        setMachineOnline(false);
        const screen = await renderSessionView();
        await publishDurablePendingState(durablePendingRow('waiting-row'), { requestId: 'waiting-row', requestedAt: 200, status: 'waiting' });
        expect(storage.getState().profileScope).toEqual(scope());
        expect(currentSession().pendingActivationAuthorization).toMatchObject({ requestId: 'waiting-row', status: 'waiting' });
        expect(currentSession().pendingActivationAuthorization!.requestedAt).toBeGreaterThan(currentSession().activeAt);
        expect(queueLine(screen)?.text).toBe('session.pendingActivation.waiting_offline.title');
        await pressQueueLineAction(screen, 'session.pendingActivation.actions.keepQueued');
        await vi.waitFor(() => expect(actionWrites()).toHaveLength(1));
        expect(actionWrites()[0]?.url.pathname).toContain('waiting-row');
        expect(actionWrites()[0]?.body).toMatchObject({ requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: false });
        // No computer is starting anything, so there is nothing to stop.
        expect(rpcCalls.filter(call => call.method === RPC_METHODS.STOP_SESSION)).toEqual([]);
        await screen.unmount();
    });

    it('stops the start that is already on its way when the message is kept queued', async () => {
        updateSession({ metadataLayoutVersion: 1, ownerMetadataView: readSessionOwnerMetadataView(currentSession())! });
        const home = createSessionMetadataHttpBoundary(() => ({}));
        home.replaceSession('s1', SessionCurrentProjectionRecordV1Schema.parse(createPlainSessionByIdResponseFixture(currentSession()).session));
        guestResumeHttp = { machine: ownerMachineRow('m-target'),
            request: async (input, init) => new URL(String(input)).pathname === '/v2/sessions/s1' ? home.handle(input, init) : null };
        setMachineOnline(true);
        const screen = await renderSessionView();
        await publishDurablePendingState(durablePendingRow('waiting-row'), { requestId: 'waiting-row', requestedAt: 200, status: 'waiting' });
        await pressQueueLineAction(screen, 'session.pendingActivation.actions.keepQueued');
        const stops = () => rpcCalls.filter(call => call.method === RPC_METHODS.STOP_SESSION);
        await vi.waitFor(() => expect(stops()).toHaveLength(1));
        // The request to start goes first, or the computer could start the Session again after the Stop.
        expect(actionWrites()).toHaveLength(1);
        expect(actionWrites()[0]?.body).toMatchObject({ requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: false });
        expect(stops()[0]).toMatchObject({ targetId: 'm-target', payload: { sessionId: 's1', stopIntent: 'explicit_stop' } });
        // The Session then stays stopped until its person resumes it.
        await vi.waitFor(async () => expect((await home.handle('https://home.test/v2/sessions/s1')!.json()).session.ownerMetadata.v.runtime)
            .toMatchObject({ sessionExplicitStopV1: { cause: 'explicit_stop' } }));
        expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        await screen.unmount();
    });

    it.each(['conversation-gone', 'native-state-missing', 'conversation-gone-replay-off', 'transient'] as const)(
        'offers Continue from the transcript only when Resume finds the native conversation gone (%s)', async variant => {
        storage.setState({ settings: { ...storage.getState().settings, sessionReplayEnabled: variant !== 'conversation-gone-replay-off' } });
        await stoppedSession();
        // The daemon's typed session.open refusal, as captured live on build #137 (RESUME-CONTINUE-1121 open-1.json).
        const code = variant === 'transient' ? 'SESSION_WEBHOOK_TIMEOUT'
            : variant === 'native-state-missing' ? 'AGENT_RESUME_PROVIDER_STATE_MISSING' : 'codex_continuation_unreachable';
        resumeResponse = async () => ({ type: 'error', errorCode: 'SPAWN_FAILED', errorMessage: 'Agent native Session construction failed',
            errorDetail: { kind: 'launch_error', code, message: 'Agent native Session construction failed',
                ...(variant === 'transient' ? {} : { failureCause: { phase: 'client_start', failureReason: 'unclassified_provider_error',
                    providerErrorCode: code } }) } });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await act(async () => { await emitSessionResumeRequest('s1'); });
            await vi.waitFor(() => expect(resumeCalls()).toHaveLength(1));
            await vi.waitFor(() => expect(modalMockState.current?.spies.alert).toHaveBeenCalledOnce());
            const [title, body, buttons = []] = modalMockState.current!.spies.alert.mock.calls[0]!;
            const labels = buttons.map(button => button.text);
            if (variant === 'transient') {
                expect(title).toBe('session.resumeFailed');
                expect(labels).not.toContain('common.continue');
                // Resume stays the next step for a failure a retry can recover.
                expect(findAgentInput(screen).props.connectionStatus?.action).toMatchObject({ label: 'session.pendingActivation.actions.resume' });
                return;
            }
            expect([title, body]).toEqual(['session.resumeFailed', 'session.resumeConversationUnavailable']);
            if (variant === 'conversation-gone-replay-off') {
                expect(labels).toEqual(['approvals.technicalDetails', 'common.ok']);
                return;
            }
            expect(labels).toEqual(['common.continue', 'approvals.technicalDetails', 'common.ok']);
            await act(async () => { buttons.find(button => button.text === 'approvals.technicalDetails')?.onPress?.(); });
            expect(readActionFailureDetails((modalMockState.current!.spies.alert.mock.calls.at(-1)?.[1])))
                .toMatchObject({ code, phase: 'session.open', reasonCode: code });
            await act(async () => { buttons.find(button => button.text === 'common.continue')?.onPress?.(); });
            await vi.waitFor(() => expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({
                pathname: '/new', params: expect.objectContaining({ draftId: expect.any(String) }),
            })));
            expect(resumeCalls()).toHaveLength(1);
        } finally { await screen.unmount(); }
    });

    it.each(['resource_unavailable', 'retained_reauthorization'] as const)(
        'shows the retained Resume explanation and exact Technical details for %s', async code => {
        await stoppedSession();
        const message = 'Retained managed Provider authority could not be reauthorized';
        const actionCause: import('@happier-dev/protocol/actions/actionExecutionResult').ActionFailureCauseV1 = { phase: 'plugin_services.retained_reauthorization', errorClass: 'Error',
            errorCode: code, httpStatus: null };
        resumeResponse = async () => ({ type: 'error', errorCode: 'CHILD_EXITED_BEFORE_WEBHOOK', errorMessage: message,
            errorDetail: { kind: 'launch_error', code: 'CHILD_EXITED_BEFORE_WEBHOOK', message,
                failureCause: { phase: 'client_start', failureReason: 'unknown', actionCause } } });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await act(async () => { await emitSessionResumeRequest('s1'); });
            await vi.waitFor(() => expect(resumeCalls()).toHaveLength(1));
            const alert = modalMockState.current?.spies.alert.mock.calls.at(-1);
            expect(alert?.[1]).toBe(code === 'resource_unavailable' ? 'errors.errorWithCode' : message);
            const details = alert?.[2]?.find(button => button.text === 'approvals.technicalDetails');
            expect(details?.onPress).toBeTypeOf('function');
            await act(async () => { details?.onPress?.(); });
            expect(readActionFailureDetails(modalMockState.current?.spies.alert.mock.calls.at(-1)?.[1]))
                .toMatchObject({ code, causeCode: code, phase: actionCause.phase });
        } finally { await screen.unmount(); }
    });

    it('authors a replay continuation through New Session with source context instead of the legacy creator', async () => {
        storage.setState({ settings: { ...storage.getState().settings, sessionReplayEnabled: true,
            sessionReplayStrategy: 'recent_messages', sessionReplayRecentMessagesCount: 100, sessionReplayMaxSeedChars: 120000, sessionReplaySummaryRunnerV1: null } });
        const { codexSessionId: _vendorId, ...metadata } = currentSession().metadata!;
        // An omitted legacy field retains the previous runtime-local id; an
        // explicit empty id is canonical unavailable native-resume evidence.
        updateSession({ metadata: { ...metadata, codexSessionId: '', forkV1: {
            v: 1, parentSessionId: 'replay-parent', parentCutoffSeqInclusive: 7,
            createdAtMs: 1000, strategy: 'replay', agentHint: { agentId: 'codex' },
        }, replaySeedV1: {
            v: 1, seedText: '', sourceSessionId: 'replay-parent', sourceCutoffSeqInclusive: 7,
            createdAtMs: 1000, appliedToLocalId: 'replay-input', appliedAtMs: 2000,
        } } });
        const screen = await renderSessionView();
        let resumed: boolean | null = null;
        await act(async () => { resumed = await emitSessionResumeRequest('s1'); });
        // The New Session page says what it carries over; nothing asks before it opens.
        expect({ confirmations: modalMockState.current?.spies.confirm.mock.calls.length,
            alerts: modalMockState.current?.spies.alert.mock.calls }).toMatchObject({ confirmations: 0, alerts: [] });
        expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/new',
            params: expect.objectContaining({ draftId: expect.any(String) }) }));
        expect(resumeCalls()).toHaveLength(0);
        expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        // Opening the continuation did not resume this Session; an armed-continuation banner and its queued row stay.
        expect(resumed).toBe(false);
        await screen.unmount();
    });

    it('uses the cached owning server scope for auth, resume capabilities, installables, and resume when the route serverId is missing', async () => {
        const screen = await renderSessionView();
        await act(async () => { await emitSessionResumeRequest('s1'); });
        expect(resumeCalls()).toHaveLength(1);
        expect(resumeCalls()[0]).toMatchObject({ targetId: 'm-target', payload: { directory: '/tmp/target', resume: 'codex-session-1' } });
        expect(rpcCalls.filter(call => call.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE).length).toBeGreaterThan(0);
        expect(rpcCalls.every(call => typeof call.token === 'string')).toBe(true);
        expect(currentSession().serverId).toBe(runtime.serverId);
        await screen.unmount();
    });

    it('refuses a mounted manual resume when session.open is disabled on the owning Home', async () => {
        sessionOpenDisabled = true;
        storage.setState({ settings: { ...storage.getState().settings,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.open': { disabledSurfaces: ['ui'] } } }),
        } });
        resumeResponse = async () => ({ type: 'success', sessionId: 's1' });
        const screen = await renderSessionView();
        try {
            await act(async () => { await emitSessionResumeRequest('s1'); });
            expect(resumeCalls()).toHaveLength(0);
            expect(currentSession().resumingAt ?? null).toBeNull();
            expect(modalMockState.current?.spies.alert).toHaveBeenCalled();
        } finally {
            await screen.unmount();
        }
    });

    it('keeps an agent Resume command behind session.open policy across the exact-Home composer event', async () => {
        const { useCurrentUiContextLocalCommands } = await import('@/components/appShell/currentUiContext/CurrentUiContextCommands');
        type Invocation = import('@/components/appShell/currentUiContext/CurrentUiContextCommands').CurrentUiContextCommandInvocation;
        type CommandPort = ReturnType<typeof useCurrentUiContextLocalCommands>;
        let port: CommandPort | undefined;
        const emit: (id: string, home: string, invocation: Invocation) => Promise<boolean> = emitSessionResumeRequest;
        function ResumeCommand() {
            port = useCurrentUiContextLocalCommands(React.useMemo(() => [{ key: 'composer-resume', title: 'Resume',
                invoke: (_input: unknown, _context: unknown, invocation: Invocation) => emit('s1', runtime.serverId, invocation),
            }], []), { unbound: 'local' });
            return null;
        }
        storage.setState({ settings: { ...storage.getState().settings,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.open': {
                disabledSurfaces: ['agent'], approvalRequiredSurfaces: [],
            } } }),
        } });
        resumeResponse = async () => ({ type: 'success', sessionId: 's1' });
        if (!storage.getState().machines['m-target']) setMachineOnline(true);
        const screen = await renderScreen(<><ResumeCommand />{sessionViewFrame()}</>, { wrapper: runtime.Wrapper });
        await flushHookEffects();
        try {
            await act(async () => { await port!.invoke('composer-resume', undefined, {
                serverId: runtime.serverId, surface: 'agent', authority: 'account_automation', defaultSessionId: 's1',
                actionCaller: { kind: 'session', sessionId: 's1', starterDepth: 0, turnDepth: 0 },
            }); });
            expect.soft(resumeCalls()).toHaveLength(0);
            expect.soft(currentSession().resumingAt ?? null).toBeNull();
            await act(async () => { await port!.invoke('composer-resume'); });
            expect(resumeCalls()).toHaveLength(1);
        } finally { await screen.unmount(); }
    });

    it('lets a mounted manual Resume proceed under the owning Home Ask policy', async () => {
        sessionOpenAskFirst = true;
        storage.setState({ settings: { ...storage.getState().settings,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.open': { approvalRequiredSurfaces: ['ui'] } } }),
        } });
        resumeResponse = async () => ({ type: 'success', sessionId: 's1' });
        const screen = await renderSessionView();
        try {
            await act(async () => { await emitSessionResumeRequest('s1'); });
            await vi.waitFor(() => expect(resumeCalls().at(-1)).toMatchObject({
                targetId: 'm-target', payload: { sessionId: 's1' },
            }));
            expect(queueLine(screen)?.text).toBe('session.resuming');
            expect(approvalArtifacts.list()).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it('keeps ordinary public session.open navigation independent from process resume', async () => {
        const screen = await renderSessionView();
        try {
            const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
            const executor = createDefaultActionExecutor();
            await expect(executor.execute('session.open', { sessionId: 's1', serverId: runtime.serverId }, {
                surface: 'ui', authority: 'present_user', serverId: runtime.serverId,
                expectedAccountId: 'account-a', actionCaller: { kind: 'host' },
            })).resolves.toMatchObject({ ok: true, result: { status: 'opened', sessionId: 's1', serverId: runtime.serverId } });
            expect(resumeCalls()).toHaveLength(0);
            expect(approvalArtifacts.list()).toHaveLength(0);
        } finally {
            await screen.unmount();
        }
    });

    it('keeps accepted input and exposes the pool cause when its direct wake fails', async () => {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: 'online_only' } });
        setMachineOnline(true);
        homeSendResult = localId => ({ status: 'failed', code: 'resume_failed', localId,
            admissionResult: { status: 'accepted', localId },
            errorDetail: { kind: 'launch_error', code: 'no_eligible_member', message: 'Private launch diagnostic',
                connectedAccountPool: { serviceId: 'happier.agent.codex/openai-codex', excluded: [
                    { profileId: 'private-profile', reason: 'auth_invalid' },
                ] } } });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Keep this input for recovery');
            await send(screen);
            await waitForSubmittedDraft(screen);
            await expectHomeSend({ message: 'Keep this input for recovery' });
            expect(readComposerText(findAgentInput(screen))).toBe('');
            const alert = modalMockState.current?.spies.alert.mock.calls.at(-1);
            expect(alert).toBeDefined();
            expect(alert?.[1]).not.toContain('Private launch diagnostic');
            expect(alert?.[1]).not.toContain('private-profile');
            const recovery = alert?.[2]?.find(button => button.text === 'connectedServices.title');
            expect(recovery?.onPress).toBeTypeOf('function');
            await act(async () => { recovery?.onPress?.(); });
            expect(routerPushSpy).toHaveBeenCalledWith('/(app)/settings/connected-services');
            const technical = alert?.[2]?.find(button => button.text === 'approvals.technicalDetails');
            expect(technical?.onPress).toBeTypeOf('function');
            await act(async () => { technical?.onPress?.(); });
            expect(readActionFailureDetails((modalMockState.current?.spies.alert.mock.calls.at(-1)?.[1]))).toMatchObject({
                code: 'SPAWN_VALIDATION_FAILED', phase: 'session.open', reasonCode: 'no_eligible_member',
            });
        } finally { await screen.unmount(); }
    });

    it('keeps accepted input while showing Machine reload recovery after a refused wake', async () => {
        const code = 'SOURCE_RUNTIME_RELOAD_REQUIRED';
        const { t } = await import('@/text');
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: 'online_only' } });
        setMachineOnline(true);
        homeSendResult = localId => ({ status: 'failed', code: 'resume_failed', localId,
            admissionResult: { status: 'accepted', localId },
            errorDetail: { kind: 'launch_error', code, message: 'Private launch diagnostic' } });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await changeText(screen, 'Keep this input for recovery');
            await send(screen);
            await waitForSubmittedDraft(screen);
            await expectHomeSend({ message: 'Keep this input for recovery' });
            expect(readComposerText(findAgentInput(screen))).toBe('');
            const alert = modalMockState.current?.spies.alert.mock.calls.at(-1);
            expect(alert).toBeDefined();
            const cause = t('session.startFailure.cause.SOURCE_RUNTIME_RELOAD_REQUIRED');
            expect(alert?.[1]).toContain(cause);
            expect(alert?.[1]).toContain(t('workflows.recovery.reloadSourceRuntime'));
            // The text boundary returns keys; only the localized cause may contain its code key.
            expect(alert?.[1]?.replace(cause, '')).not.toContain(code);
            expect(alert?.[1]).not.toContain('Private launch diagnostic');
            const technical = alert?.[2]?.find(button => button.text === t('approvals.technicalDetails'));
            expect(technical?.onPress).toBeTypeOf('function');
            await act(async () => { technical?.onPress?.(); });
            expect(readActionFailureDetails((modalMockState.current?.spies.alert.mock.calls.at(-1)?.[1]))).toMatchObject({
                code, phase: 'session.open',
            });
        } finally { await screen.unmount(); }
    });

    it('keeps the queued message accepted while exposing missing-folder recovery after an automatic wake', async () => {
        updateSession({ metadata: { ...currentSession().metadata!, sessionDirectoryV1: { v: 1, kind: 'managed' } } });
        homeSendResult = localId => ({ status: 'failed', localId, code: 'resume_failed',
            admissionResult: { status: 'accepted', localId },
            errorDetail: { kind: 'launch_error', code: 'SESSION_DIRECTORY_MISSING', message: 'missing' },
        });
        const screen = await renderSessionView();
        try {
            await changeText(screen, 'keep this prompt');
            await send(screen);
            await expectHomeSend({ message: 'keep this prompt' });
            await vi.waitFor(() => expect(screen.findByTestId('session-directory-missing')).toBeTruthy());
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
            expect(actionWrites()).toHaveLength(0);
            await screen.pressByTestIdAsync('session-directory-missing-details');
            const details = modalMockState.current?.spies.alert.mock.calls.at(-1);
            expect(details?.[0]).toBe('approvals.technicalDetails');
            expect(readActionFailureDetails((details?.[1]))).toMatchObject({ code: 'SESSION_DIRECTORY_MISSING', phase: 'session.open' });
            expect(resumeCalls()).toEqual([]);
        } finally { await screen.unmount(); }
    });

    it('names the target Machine in fresh-folder recovery and requests recreation only after explicit consent', async () => {
        updateSession({ metadata: { ...currentSession().metadata!, host: 'Controller Mac', sessionDirectoryV1: { v: 1, kind: 'managed' } } });
        storage.getState().applyMachines([createMachineFixture({ id: 'm-target', storageMode: 'plain', active: true, activeAt: Date.now(),
            metadata: { ...createMachineFixture().metadata!, displayName: 'Worker Mac', host: 'worker.local' },
        })], true, { sourceServerId: runtime.serverId });
        resumeResponse = async () => resumeCalls().length === 1
            ? { type: 'error', errorCode: 'SESSION_DIRECTORY_MISSING', errorMessage: 'Session folder is missing' }
            : { type: 'success', sessionId: 's1' };
        const screen = await renderSessionView();
        await act(async () => { await emitSessionResumeRequest('s1'); });
        expect(resumeCalls()).toHaveLength(1);
        expect(resumeCalls()[0]?.payload).not.toMatchObject({ approvedNewDirectoryCreation: true });
        expect(screen.findByTestId('session-directory-missing')).toBeTruthy();
        expect(screen.tree.findAll(node => typeof node.type === 'string'
            && node.props.children === 'sessionDirectoryRecovery.title(machine=Worker Mac)')).not.toHaveLength(0);
        expect(modalMockState.current?.spies.alert).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('session-directory-missing-continue');
        await vi.waitFor(() => expect({ resumes: resumeCalls().length, alerts: modalMockState.current?.spies.alert.mock.calls })
            .toMatchObject({ resumes: 2, alerts: [] }));
        expect(resumeCalls()[1]?.payload).toMatchObject({ approvedNewDirectoryCreation: true });
        await screen.unmount();
    });

    it('keeps a live Edit recipient sending without a Machine grant or requester recovery', async () => {
        updateSession({ active: true, activeAt: Date.now(), presence: 'online', access: createSessionAccessFixture('edit'),
            accessLevel: 'edit', owner: 'alice' });
        const screen = await renderSessionView();
        try {
            await act(async () => { storage.setState({ machineListByServerId: { [runtime.serverId]: [] },
                machineListStatusByServerId: { [runtime.serverId]: 'idle' } }); });
            expect(screen.findByTestId('session-requester-access-removed')).toBeNull();
            expect(findAgentInput(screen)).toBeDefined();
            await changeText(screen, 'Message to the shared live Session');
            await send(screen);
            await waitForSubmittedDraft(screen);
            expect(modalMockState.current?.spies.alert.mock.calls).toEqual([]);
            expect(pendingWrites()).toHaveLength(1);
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBeUndefined();
            expect(readComposerText(findAgentInput(screen))).toBe('');
            expect(resumeCalls()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it.each([
        { policy: 'online_only', asks: true }, { policy: 'when_available', asks: true }, { policy: 'manual', asks: false },
    ] as const)('lets an Edit recipient write to a stopped Session, and asks its computer for a start ($policy: $asks)', async ({ policy, asks }) => {
        storage.setState({ settings: { ...storage.getState().settings, sessionInactiveResumePolicy: policy } });
        updateSession({ access: createSessionAccessFixture('edit'), accessLevel: 'edit', owner: 'alice', ownerMetadataView: null });
        const screen = await renderSessionView();
        try {
            await act(async () => { storage.setState({ machineListByServerId: { [runtime.serverId]: [] },
                machineListStatusByServerId: { [runtime.serverId]: 'idle' } }); });
            expect(readSessionOwnerMetadataView(currentSession())).toBeNull();
            await changeText(screen, 'Message to the shared stopped Session');
            await send(screen);
            await waitForSubmittedDraft(screen);
            expect(modalMockState.current?.spies.alert.mock.calls).toEqual([]);
            expect(pendingWrites()).toHaveLength(1);
            // The Home and the computer decide whether it may start; only the owner's own App starts one directly.
            expect(pendingWrites()[0]?.body.resumeWhenAvailable).toBe(asks);
            expect(resumeCalls()).toHaveLength(0);
            expect(readComposerText(findAgentInput(screen))).toBe('');
        } finally { await screen.unmount(); }
    });

    it('tells a guest whom a message to a closed shared Session waits for, and offers no Resume', async () => {
        updateSession({ access: createSessionAccessFixture('edit'), accessLevel: 'edit', ownerAccountId: 'alice', ownerMetadataView: null });
        await act(async () => { storage.getState().applyUsers({ alice: { id: 'alice', firstName: 'Alice', lastName: 'Martin', name: 'Alice Martin',
            username: 'alice', avatar: null, bio: null, badges: [], status: 'none' } as never }); });
        const screen = await renderSessionView();
        try {
            expect(findAgentInput(screen).props.connectionStatus?.action).toBeUndefined();
            await publishDurablePendingState(durablePendingRow('queued-row', 'enqueue'));
            expect(queueLine(screen)?.text).toBe('session.pendingActivation.waiting_for_owner.title');
            expect(queueLine(screen)?.action).toBeUndefined();
        } finally { await screen.unmount(); }
    });

    it('keeps Resume for a person’s own stopped Session on somebody else’s computer', async () => {
        updateSession({ access: createSessionAccessFixture('owner') });
        await act(async () => { storage.getState().applyMachines([createMachineFixture({ id: 'm-target', storageMode: 'plain', active: true,
            activeAt: Date.now(), access: { custodian: { accountId: 'alice', displayName: 'Alice Martin' }, role: 'use', resourceMode: 'plain',
                accessState: 'ready', sessionStart: 'scoped' } as never })], true,
            { sourceServerId: runtime.serverId }); });
        const screen = await renderSessionView();
        try {
            await publishDurablePendingState(durablePendingRow('queued-row', 'enqueue'));
            expect(queueLine(screen)?.text).toBe('session.pendingActivation.queued.title');
            expect(queueLine(screen)?.action?.label).toBe('session.pendingActivation.actions.resume');
        } finally { await screen.unmount(); }
    });

    it('keeps the composer mounted when the owner Machine leaves and returns to the settled inventory', async () => {
        setMachineOnline(true);
        const screen = await renderSessionView();
        try {
            for (const present of [false, true]) {
                await act(async () => {
                    storage.getState().applyMachines(present ? [createMachineFixture({ id: 'm-target', active: true })] : [],
                        true, { sourceServerId: runtime.serverId });
                    storage.getState().markMachineListSettled(runtime.serverId);
                });
                expect(screen.tree.findAll(node => node.props.testID === 'session-requester-access-removed')).toHaveLength(0);
                expect(findAgentInput(screen)).toBeDefined();
            }
        } finally { await screen.unmount(); }
    });

    it('keeps requester history mounted after typed access withdrawal and authors continuation through the ordinary composer', async () => {
        setMachineOnline(true);
        const screen = await renderSessionView();
        try {
            await act(async () => {
                storage.getState().applyMachines([], true, { sourceServerId: runtime.serverId });
                storage.getState().markMachineListSettled(runtime.serverId);
                updateSession({ active: false, metadata: { ...currentSession().metadata!, lifecycleState: 'stopped',
                    lifecycleStateReason: 'machine_access_withdrawn' } });
            });
            expect(storage.getState().machineListByServerId[runtime.serverId]).toEqual([]);
            expect(screen.findByTestId('session-requester-access-removed')).toBeTruthy();
            expect(readSessionOwnerMetadataView(currentSession())?.codexSessionId).toBe('codex-session-1');
            await act(async () => { await emitSessionResumeRequest('s1'); });
            expect(resumeCalls()).toHaveLength(0);
            await screen.pressByTestIdAsync('session-requester-continue-elsewhere');
            expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/new', params: expect.objectContaining({ draftId: expect.any(String) }) }));
            const route = routerPushSpy.mock.calls.at(-1)?.[0] as { params: { draftId: string } };
            const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            expect(readNewSessionDraftFromRepository({ scope: scope(), draftId: route.params.draftId }))
                .toMatchObject({ selectedMachineId: null, executionTarget: null });
            expect(readSessionOwnerMetadataView(currentSession())?.codexSessionId).toBe('codex-session-1');
            expect(resumeCalls()).toHaveLength(0);
        } finally {
            await screen.unmount();
        }
    });

    it.each(['the Home', 'the runner'])('gives the message box back once the withdrawn computer is in the list again, recorded by %s', async (recorder) => {
        setMachineOnline(true);
        const screen = await renderSessionView();
        try {
            await act(async () => {
                storage.getState().applyMachines([], true, { sourceServerId: runtime.serverId });
                storage.getState().markMachineListSettled(runtime.serverId);
                const lifecycleStateReason = 'machine_access_withdrawn';
                if (recorder === 'the Home') {
                    updateSession({ active: false, lifecycleStateReason });
                } else {
                    const metadata = currentSession().metadata;
                    if (!metadata) throw new Error('Expected session metadata');
                    updateSession({ active: false, metadata: { ...metadata, lifecycleState: 'stopped', lifecycleStateReason } });
                }
            });
            expect(screen.findByTestId('session-requester-access-removed')).toBeTruthy();
            expect(screen.tree.findAllByType('AgentInput' as never)).toHaveLength(0);
            await act(async () => { setMachineOnline(true); });
            expect(screen.findByTestId('session-requester-access-removed')).toBeNull();
            expect(screen.tree.findAllByType('AgentInput' as never)).not.toHaveLength(0);
            await act(async () => { await emitSessionResumeRequest('s1'); });
            expect(resumeCalls()).toHaveLength(1);
        } finally {
            await screen.unmount();
        }
    });

    it('keeps a Session with an old withdrawal usable while the computer list is still being read, and says so once it is read', async () => {
        setMachineOnline(true);
        const screen = await renderSessionView();
        try {
            await act(async () => {
                storage.getState().applyMachines([], true, { sourceServerId: runtime.serverId });
                storage.setState(state => ({ machineListStatusByServerId: { ...state.machineListStatusByServerId, [runtime.serverId]: 'loading' } }));
                updateSession({ active: false, lifecycleStateReason: 'machine_access_withdrawn' });
            });
            expect(screen.findByTestId('session-requester-access-removed')).toBeNull();
            expect(screen.findByTestId('session-requester-continue-elsewhere')).toBeNull();
            await act(async () => { storage.getState().markMachineListSettled(runtime.serverId); });
            expect(screen.findByTestId('session-requester-access-removed')).toBeTruthy();
        } finally { await screen.unmount(); }
    });

    it('says that access was withdrawn when a send is refused during the last turn, and takes the draft along to a new Session', async () => {
        setMachineOnline(true);
        updateSession({ active: true, presence: 'online', agentStateVersion: 1 });
        const screen = await renderSessionView({ routeServerId: runtime.serverId });
        try {
            await act(async () => {
                homeShowsMachine = false;
                storage.getState().applyMachines([], true, { sourceServerId: runtime.serverId });
                storage.getState().markMachineListSettled(runtime.serverId);
            });
            await changeText(screen, 'Written after access ended');
            await send(screen);
            await vi.waitFor(() => expect(modalMockState.current?.spies.alert).toHaveBeenCalled());
            const alert = modalMockState.current?.spies.alert.mock.calls.at(-1);
            expect(alert?.[1]).toContain('session.accessWithdrawnBody');
            expect(alert?.[1]).toContain('session.accessWithdrawnContinue');
            await waitForSubmittedDraft(screen);
            expect(readComposerText(findAgentInput(screen))).toBe('Written after access ended');

            // With a file the upload is refused before the message is sent.
            const { resolveSessionAttachmentDraftScope, writeSessionAttachmentDrafts } = await import('@/components/sessions/attachments/sessionAttachmentDraftStore');
            const file = { kind: 'memory' as const, name: 'notes.txt', mimeType: 'text/plain', bytes: new Uint8Array([1, 2]) };
            await act(async () => { writeSessionAttachmentDrafts(resolveSessionAttachmentDraftScope({ ...scope(), sessionId: 's1' }),
                [{ id: 'file-1', source: file, status: 'pending' }]); });
            modalMockState.current?.spies.alert.mockClear();
            await send(screen);
            await vi.waitFor(() => expect(modalMockState.current?.spies.alert).toHaveBeenCalled());
            expect(modalMockState.current?.spies.alert.mock.calls.at(-1)?.[1]).toContain('session.accessWithdrawnBody');
            await waitForSubmittedDraft(screen);
            await changeText(screen, 'Written after access ended, see [notes.txt](happier-ref:attachment:file-1)');

            await act(async () => { updateSession({ active: false, lifecycleStateReason: 'machine_access_withdrawn' }); });
            expect(screen.tree.findAllByType('AgentInput' as never)).toHaveLength(0);
            await screen.pressByTestIdAsync('session-requester-continue-elsewhere');
            await vi.waitFor(() => expect(routerPushSpy).toHaveBeenCalled());
            const route = routerPushSpy.mock.calls.at(-1)?.[0] as { params: { draftId: string } };
            const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            expect(readNewSessionDraftFromRepository({ scope: scope(), draftId: route.params.draftId }))
                .toMatchObject({ input: 'Written after access ended, see notes.txt', selectedMachineId: null });
            const { loadAttachmentDraftsForKey } = await import('@/components/sessions/attachments/attachmentDraftMemoryStore');
            const { newSessionAttachmentDraftKey, readNewSessionAttachmentDrafts } = await import('@/components/sessions/new/attachments/newSessionAttachmentDraftStore');
            const { resolveNewSessionDraftAttachmentFlowId } = await import('@/components/sessions/new/attachments/newSessionDraftAttachmentFlowId');
            const flowId = resolveNewSessionDraftAttachmentFlowId(route.params.draftId);
            await loadAttachmentDraftsForKey(newSessionAttachmentDraftKey(flowId, scope()));
            expect(readNewSessionAttachmentDrafts(flowId, scope()))
                .toEqual([expect.objectContaining({ id: 'file-1', source: expect.objectContaining({ name: 'notes.txt', bytes: file.bytes }) })]);
        } finally { await screen.unmount(); }
    });

    it('offers Continue for recovered historical content without submitting to the old Session', async () => {
        const screen = await renderSessionView();
        try {
            await act(async () => { updateSession({ historicalContentReadOnly: true }); });
            expect(currentSession().historicalContentReadOnly).toBe(true);
            await vi.waitFor(() => expect(screen.findByTestId('session-recovered-history')).toBeTruthy());
            expect(screen.tree.findAllByType('AgentInput' as any)).toHaveLength(0);
            await act(async () => { await emitSessionResumeRequest('s1'); });
            expect(resumeCalls()).toHaveLength(0);
            await screen.pressByTestIdAsync('session-recovered-history-continue');
            await vi.waitFor(() => expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({
                pathname: '/new', params: expect.objectContaining({ draftId: expect.any(String) }),
            })));
            expect(pendingWrites()).toHaveLength(0);
        } finally {
            await screen.unmount();
        }
    });

    it('does not call a loading machine inventory or unavailable encryption removed access', async () => {
        setMachineOnline(true);
        storage.setState({ machineListByServerId: { [runtime.serverId]: [] }, machineListStatusByServerId: { [runtime.serverId]: 'loading' } });
        const screen = await renderSessionView();
        try {
            expect(screen.tree.findAll(node => node.props.testID === 'session-requester-access-removed')).toHaveLength(0);
            const machine = createMachineFixture({ id: 'm-target', isShared: true, active: true, activeAt: Date.now(),
                access: { custodian: { accountId: 'alice', displayName: 'Alice' }, role: 'use', resourceMode: 'e2ee', accessState: 'refused' },
                availability: { kind: 'locked', reason: 'recipient_access_refused' },
            });
            await act(async () => { storage.setState({ machineListByServerId: { [runtime.serverId]: [machine] }, machineListStatusByServerId: { [runtime.serverId]: 'idle' } }); });
            expect(screen.tree.findAll(node => node.props.testID === 'session-requester-access-removed')).toHaveLength(0);
        } finally { await screen.unmount(); }
    });
});
