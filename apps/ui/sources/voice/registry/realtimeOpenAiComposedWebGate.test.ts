import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { acceptHostedVoiceProcessing } from '@happier-dev/protocol/voice/settings/providerSelection';
import { HAPPIER_HOSTED_VOICE_PROVIDER_ID } from '@happier-dev/protocol/voice/settings/providerSettings';
import { HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE } from '@happier-dev/protocol/voice/hostedVoice';
import type { ImageMarksDocumentV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';
import { waitForTestEvent } from '@/dev/testkit';
import * as React from 'react';
import { createOpenAiVoiceRuntimeEnvironment, type OpenAiMintTransport } from '@/dev/testkit/harness/openAiVoiceRuntime';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEncoding } from 'js-tiktoken';
import { z } from 'zod/mini';
import { type PluginMachineExecutionOriginV1 } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';

import { normalizePluginUiDestinationBindingV1 } from '@happier-dev/protocol/plugins/ui';

import { log } from '@/log';
import { installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { createPlainSessionCurrentProjectionRecordFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { AccountProfileSchema } from '@happier-dev/protocol/account/profile';
import { sync } from '@/sync/sync';

vi.mock('socket.io-client', async importOriginal => (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
vi.mock('expo-audio', async () => (await import('@/dev/testkit/mocks/expoAudio')).expoAudioModuleMock());
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import {
  installVoiceWebRtcBrowserBoundary,
  TestVoiceAudioContext,
  TestVoiceWebRtcPeer,
} from '@/dev/testkit/harness/voiceWebRtcHarness';
import { AppPaneProvider } from '@/components/appShell/panes/AppPaneProvider';
import { MainAppTabStateProvider } from '@/components/navigation/mobile/chrome/MainAppTabStateProvider';
import { InjectedAuthProvider } from '@/auth/context/AuthContext';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import {
  CurrentUiContextProvider,
  type CurrentUiContextReader,
  useOptionalCurrentUiContextReader,
  usePublishCurrentUiContext,
} from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import {
  createPluginSurfaceDestinationNavigationBinding,
  PluginSurfaceDestinationNavigationBindingProvider,
} from '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation';
import type { PluginUiSurfacePlacementProjection } from '@/sync/domains/plugins/ui/projection';
import { apiSocket } from '@/sync/api/session/apiSocket';
import { readStoredSessionMessages } from "@happier-dev/session-core/messages";
import { setActiveServerId, upsertServerProfile } from '@/sync/domains/server/serverProfiles';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';

import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';

import { storage } from '@/sync/domains/state/storage';
import { voiceSettingsParse } from '@/sync/domains/settings/voiceSettings';

import { runtimeFetchWithServerReachability } from '@/sync/runtime/connectivity/serverReachabilityRuntimeFetch';
import {
  captureServerRequestAuthorityForServerAccountScope,
} from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import '@/sync/syncEngine';

import { setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { voiceSessionBindingManager } from '@/voice/binding/voiceConversationBindingRuntime';
import { voiceSessionBindingStore } from '@/voice/binding/voiceConversationBindingStore';
import { createVoiceSessionLifecycleController } from '@/voice/session/voiceSessionLifecycleController';
import { handleDeleteSessionSocketUpdate } from '@/sync/engine/sessions/syncSessions';

import {
  buildVoiceTranscriptHistorySessionMetadata,
  runVoiceTranscriptHistoryCarrierOperation,
} from '@/voice/persistence/voiceTranscriptHistorySession';
import {
  VOICE_WEBRTC_LIMITS,
} from '@/voice/runtime/connection/VoiceRealtimeConnection';

import * as realtimeMicSession from '@/voice/runtime/mic/createRealtimeMicSession';
import { createVoiceHistoryConsumer } from '@/voice/history/voiceHistoryConsumer';
import type { VoiceProviderRegistry } from '@/voice/registry/providerRegistry';
import { getVoiceAdapterRegistry } from '@/voice/session/voiceAdapterRegistry';
import { VoiceSessionRuntime } from '@/voice/session/VoiceSessionRuntime';
import { getVoiceSessionLifecycleController, setVoiceSessionLifecycleController } from '@/voice/session/voiceSessionLifecycleControllerStore';
import { XaiVoiceWebSocket } from '@/dev/testkit/harness/xaiVoiceRuntime';

import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { createBuiltinVoiceAdapterAssembly } from '@/dev/testkit/harness/builtinVoiceAdapters';
import {
  readCanonicalVoiceTranscriptSnapshot,
} from '@/voice/transcript/voiceConversationTranscript';

import {
  selectVoiceTranscriptEntriesForConversationSession,
} from '@/voice/transcript/voiceTranscriptSelectors';
import { getCurrentBundledConversationRuntimeHost } from './bundledConversationRuntimeHost';

import { getExternalVoiceProviderRegistration, subscribeExternalVoiceProviderRegistrations } from './externalVoiceProviderRegistrations';
import { getVoiceSessionSnapshot, setVoiceSessionSnapshot, subscribeToVoiceSessionSnapshot } from '@/voice/session/voiceSessionStore';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Select Metro's web implementation and substitute only the browser VAD boundary.
vi.mock('@/voice/runtime/input/WebVadController', () => import('@/voice/runtime/input/WebVadController.web'));
type HostedVadBoundaryOptions = {
  audioContext: AudioContext;
  getStream(): Promise<MediaStream>;
  onSpeechStart(): void;
  onSpeechEnd(): void;
  onVADMisfire(): void;
};
const hostedVadBoundary = vi.hoisted(() => ({
  start: vi.fn(),
  options: null as HostedVadBoundaryOptions | null,
}));
const readAttachedVad = () => hostedVadBoundary.options;
vi.mock('@/voice/runtime/input/loadWebVad.web', () => ({
  loadWebVad: async () => ({
    assetBaseUrl: 'https://app.example/assets/voice-vad/',
    MicVAD: { new: async (options: HostedVadBoundaryOptions) => ({
      start: async () => {
        await options.getStream();
        hostedVadBoundary.options = options;
        hostedVadBoundary.start();
      },
      pause: async () => {},
    }) },
  }),
}));

// The composed gate crosses the real AppShell provider. Router, native host,
// and active-window state remain framework/host boundaries; all current-UI,
// adapter, lifecycle, and attempt logic stays real below.
vi.mock('expo-router', async () => {
  const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
  return createExpoRouterMock({
    pathname: '/',
    params: {},
    segments: [],
  }).module;
});

vi.mock('react-native', async () => {
  const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock({ Platform: { OS: 'web' } });
});

const OPENAI_HISTORY_SESSION_ID = 'voice-history-openai-composed';
const OPENAI_CREDENTIAL_MACHINE_ID = 'openai-credential-machine';
function readMintRequestAccount(request: Parameters<OpenAiMintTransport>[0]): string {
  expect(request).toMatchObject({
    contribution: { pluginId: 'happier.voice.openai', localId: 'realtime-openai' },
    platform: 'web', phase: 'prepare', operationId: 'client-auth',
    declarationAuthority: { kind: 'bundled' },
    expectedSelection: { kind: 'account', account: { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } } },
  });
  if (request.expectedSelection.kind !== 'account') throw new Error('Expected an Account mint request');
  return request.expectedSelection.account.accountId;
}

function createDeferredVoid(): Readonly<{
  promise: Promise<void>;
  resolve(): void;
  reject(reason: unknown): void;
}> {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return Object.freeze({ promise, resolve, reject });
}

const COMPOSED_CURRENT_UI_DESTINATION = Object.freeze({
  pluginId: 'happier.current-ui-composed-gate',
  localId: 'account-bound-destination',
});

const composedCurrentUiDestinationBinding = normalizePluginUiDestinationBindingV1({
  pluginId: COMPOSED_CURRENT_UI_DESTINATION.pluginId,
  destinationId: COMPOSED_CURRENT_UI_DESTINATION.localId,
  rendererId: 'account-bound-renderer',
  container: 'appPage',
  target: { kind: 'app' },
});

if (!composedCurrentUiDestinationBinding) {
  throw new Error('Expected a normalized Account-retirement current-UI destination fixture.');
}

const composedCurrentUiPlacement = Object.freeze({
  id: 'surfacePlacement:happier.current-ui-composed-gate:account-bound-destination',
  pluginId: COMPOSED_CURRENT_UI_DESTINATION.pluginId,
  occurrenceId: 'happier-current-ui-composed-gate-occurrence-1',
  contributionKind: 'surfacePlacement',
  descriptorId: COMPOSED_CURRENT_UI_DESTINATION.localId,
  binding: composedCurrentUiDestinationBinding,
  target: composedCurrentUiDestinationBinding.target,
  renderer: { kind: 'reactNative', contributionId: 'account-bound-renderer' },
  display: { developerFallback: 'Account-bound destination' },
  availability: { state: 'available', reason: 'available', diagnostics: [] },
  headerActions: [],
  hostOrigin: {
    machineId: 'current-ui-composed-machine',
    serverId: 'current-ui-composed-server',
    phase: 'current',
    interactionEnabled: true,
    executionOrigin: {
      serverIdentityId: 'srv_current-ui-composed-server-identity',
      materializationRef: {
        pluginId: COMPOSED_CURRENT_UI_DESTINATION.pluginId,
        machineId: 'current-ui-composed-machine',
        materializationId: 'current-ui-composed-materialization',
      },
    } satisfies PluginMachineExecutionOriginV1,
  },
} satisfies PluginUiSurfacePlacementProjection);

function CurrentUiContextPublication(props: Readonly<{
  label: string;
  onReader: (reader: CurrentUiContextReader | null) => void;
}>): null {
  const enrichment = React.useMemo(() => Object.freeze({
    entity: Object.freeze({
      kind: 'issue',
      label: props.label,
      reference: Object.freeze({ number: props.label === 'Account A' ? 1 : 2 }),
    }),
    commands: Object.freeze([Object.freeze({
      title: `Open ${props.label}`,
      command: Object.freeze({
        kind: 'openSurface' as const,
        destination: COMPOSED_CURRENT_UI_DESTINATION,
      }),
    })]),
  }), [props.label]);
  usePublishCurrentUiContext(enrichment);
  const reader = useOptionalCurrentUiContextReader();
  React.useLayoutEffect(() => {
    props.onReader(reader);
  }, [props.onReader, reader]);
  return null;
}

function renderAccountRetirementVoiceComposition(input: Readonly<{
  label: string;
  credentials: AuthCredentials;
  navigationBinding: ReturnType<typeof createPluginSurfaceDestinationNavigationBinding>;
  onReader: (reader: CurrentUiContextReader | null) => void;
}>): React.ReactElement {
  return React.createElement(InjectedAuthProvider, {
    credentials: input.credentials,
    children: React.createElement(MainAppTabStateProvider, null,
      React.createElement(AppPaneProvider, null,
        React.createElement(
          CurrentUiContextProvider,
          null,
          React.createElement(
            PluginSurfaceDestinationNavigationBindingProvider,
            { binding: input.navigationBinding },
            React.createElement(
              PluginSurfaceFocusEligibilityProvider,
              {
                active: true,
                currentUiContextActive: true,
                children: React.createElement(
                  React.Fragment,
                  null,
                  React.createElement(CurrentUiContextPublication, {
                    label: input.label,
                    onReader: input.onReader,
                  }),
                  React.createElement(VoiceSessionRuntime),
                ),
              },
            ),
          ),
        ),
      ),
    ),
  });
}

function readOpenAiFunctionCallOutputIds(sent: readonly string[]): readonly string[] {
  return sent.flatMap((serialized) => {
    const event = JSON.parse(serialized) as Readonly<{
      type?: unknown;
      item?: Readonly<{ type?: unknown; call_id?: unknown }>;
    }>;
    return event.type === 'conversation.item.create'
      && event.item?.type === 'function_call_output'
      && typeof event.item.call_id === 'string'
      ? [event.item.call_id]
      : [];
  });
}

function sendOpenAiCurrentUiToolCalls(input: Readonly<{
  channel: TestVoiceWebRtcPeer['channel'];
  responseId: string;
  commandId: string;
}>): void {
  input.channel.message(JSON.stringify({
    type: 'response.done',
    event_id: `${input.responseId}:done`,
    response: {
      id: input.responseId,
      object: 'realtime.response',
      status: 'completed',
      output: [
        {
          type: 'function_call',
          call_id: `${input.responseId}:read`,
          name: 'readCurrentUiContext',
          arguments: '{}',
        },
        {
          type: 'function_call',
          call_id: `${input.responseId}:invoke`,
          name: 'invokeCurrentUiCommand',
          arguments: JSON.stringify({ commandId: input.commandId }),
        },
      ],
    },
  }));
}

function setBufferedAmount(
  channel: TestVoiceWebRtcPeer['channel'],
  bufferedAmount: number,
): void {
  channel.bufferedAmountLowThreshold = 0;
  Object.defineProperties(channel, {
    bufferedAmount: {
      configurable: true,
      writable: true,
      value: bufferedAmount,
    },
  });
}

function openAiSessionUpdates(sent: readonly string[]): readonly unknown[] {
  return sent
    .map((value) => JSON.parse(value) as unknown)
    .filter((value) => (
      value !== null
      && typeof value === 'object'
      && !Array.isArray(value)
      && (value as Readonly<{ type?: unknown }>).type === 'session.update'
    ));
}

/**
 * The event ladder a live OpenAI Realtime WebRTC session emits over
 * `oai-events` for two complete spoken turns, including the opening
 * `session.created` boundary, per-item interim deltas, and `response.done`.
 */
function buildLiveShapedOpenAiTurnEvents(): readonly Readonly<Record<string, unknown>>[] {
  const turns = [
    Object.freeze({
      index: 1,
      userText: 'Please reply out loud with exactly these words: History Canary Delta 92.',
      assistantText: 'History canary delta 9 2',
    }),
    Object.freeze({
      index: 2,
      userText: 'Say it one more time.',
      assistantText: 'History canary delta 9 2 again',
    }),
  ] as const;
  const events: Readonly<Record<string, unknown>>[] = [
    {
      type: 'session.created',
      event_id: 'event_live_session_created',
      session: {
        id: 'sess_live_shaped',
        type: 'realtime',
        object: 'realtime.session',
        model: 'gpt-realtime',
      },
    },
    {
      type: 'session.updated',
      event_id: 'event_live_session_updated',
      session: { id: 'sess_live_shaped', type: 'realtime' },
    },
  ];
  for (const turn of turns) {
    const userItem = `item_live_user_${turn.index}`;
    const assistantItem = `item_live_assistant_${turn.index}`;
    const responseId = `resp_live_${turn.index}`;
    const prefix = `event_live_${turn.index}`;
    const userHead = turn.userText.slice(0, 8);
    const assistantHead = turn.assistantText.slice(0, 8);
    events.push(
      { type: 'input_audio_buffer.speech_started', event_id: `${prefix}_speech_started`, audio_start_ms: 120, item_id: userItem },
      { type: 'input_audio_buffer.speech_stopped', event_id: `${prefix}_speech_stopped`, audio_end_ms: 2_480, item_id: userItem },
      { type: 'input_audio_buffer.committed', event_id: `${prefix}_committed`, item_id: userItem, previous_item_id: null },
      {
        type: 'conversation.item.created',
        event_id: `${prefix}_user_item_created`,
        previous_item_id: null,
        item: { id: userItem, object: 'realtime.item', type: 'message', status: 'completed', role: 'user', content: [{ type: 'input_audio', transcript: null }] },
      },
      { type: 'conversation.item.input_audio_transcription.delta', event_id: `${prefix}_user_delta_1`, item_id: userItem, content_index: 0, delta: userHead },
      { type: 'conversation.item.input_audio_transcription.delta', event_id: `${prefix}_user_delta_2`, item_id: userItem, content_index: 0, delta: turn.userText.slice(8) },
      {
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: `${prefix}_user_final`,
        item_id: userItem,
        content_index: 0,
        transcript: turn.userText,
        usage: { type: 'tokens', total_tokens: 41, input_tokens: 39, output_tokens: 2, input_token_details: { text_tokens: 9, audio_tokens: 30 } },
      },
      { type: 'response.created', event_id: `${prefix}_response_created`, response: { id: responseId, object: 'realtime.response', status: 'in_progress', output: [] } },
      {
        type: 'response.output_item.added',
        event_id: `${prefix}_output_item_added`,
        response_id: responseId,
        output_index: 0,
        item: { id: assistantItem, object: 'realtime.item', type: 'message', status: 'in_progress', role: 'assistant', content: [] },
      },
      { type: 'response.content_part.added', event_id: `${prefix}_content_part_added`, response_id: responseId, item_id: assistantItem, output_index: 0, content_index: 0, part: { type: 'audio', transcript: '' } },
      { type: 'response.output_audio_transcript.delta', event_id: `${prefix}_assistant_delta_1`, response_id: responseId, item_id: assistantItem, output_index: 0, content_index: 0, delta: assistantHead },
      { type: 'output_audio_buffer.started', event_id: `${prefix}_audio_buffer_started`, response_id: responseId },
      { type: 'response.output_audio_transcript.delta', event_id: `${prefix}_assistant_delta_2`, response_id: responseId, item_id: assistantItem, output_index: 0, content_index: 0, delta: turn.assistantText.slice(8) },
      { type: 'output_audio_buffer.stopped', event_id: `${prefix}_audio_buffer_stopped`, response_id: responseId },
      {
        type: 'response.output_audio_transcript.done',
        event_id: `${prefix}_assistant_final`,
        response_id: responseId,
        item_id: assistantItem,
        output_index: 0,
        content_index: 0,
        transcript: turn.assistantText,
      },
      { type: 'response.content_part.done', event_id: `${prefix}_content_part_done`, response_id: responseId, item_id: assistantItem, output_index: 0, content_index: 0, part: { type: 'audio', transcript: turn.assistantText } },
      {
        type: 'response.output_item.done',
        event_id: `${prefix}_output_item_done`,
        response_id: responseId,
        output_index: 0,
        item: { id: assistantItem, object: 'realtime.item', type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'audio', transcript: turn.assistantText }] },
      },
      {
        type: 'response.done',
        event_id: `${prefix}_response_done`,
        response: {
          id: responseId,
          object: 'realtime.response',
          status: 'completed',
          output: [{ id: assistantItem, object: 'realtime.item', type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'audio', transcript: turn.assistantText }] }],
          usage: { total_tokens: 120, input_tokens: 80, output_tokens: 40 },
        },
      },
    );
  }
  return Object.freeze(events);
}

function removeOpenAiSavedSecret(): void {
  storage.setState((current) => ({
    ...current,
    settings: {
      ...current.settings,
      secrets: [],
    },
  }) as never);
}

const CONNECTED_ACCOUNT_CREDENTIAL_SUITE = 'with a Connected Account credential source';

describe('realtime_openai source-composed WebRTC gate', () => {
  let environment: Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>;
  const openAiEntry = () => environment.entry;
  const createOpenAiClientAuthProviderResponse = (...args: Parameters<typeof environment.createClientAuthProviderResponse>) => environment.createClientAuthProviderResponse(...args);
  const transcriptMessageUrl = (sessionId: string) => environment.transcriptMessageUrl(sessionId);
  let transcriptRequest: Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>['transcriptRequest'];
  let sessionHttp: Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>['sessionHttp'];
  let homeRequest: Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>['homeRequest'];
  let allowedTranscriptMessageUrls: Set<string>;
  let accountConnection: Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>['accountConnection'];
  let purposes: Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>['purposes'];
  const voiceRequest = vi.fn<(path: string) => Response | undefined | Promise<undefined>>();
  // Connected Account credential tests live in the nested suite below; every other
  // case composes the approved SavedSecret source.
  beforeEach(async context => {
    voiceRequest.mockReset();
    environment = await createOpenAiVoiceRuntimeEnvironment({
      credentialSource: context.task.suite?.name === CONNECTED_ACCOUNT_CREDENTIAL_SUITE ? 'connectedAccount' : 'savedSecret',
      voiceRequest,
    });
    await environment.configureVoice(acceptHostedVoiceProcessing(voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1)));
    ({ transcriptRequest, sessionHttp, homeRequest, allowedTranscriptMessageUrls, accountConnection, purposes } = environment);
  });
  afterEach(async () => { await environment?.dispose(); });

  it('keeps two PCM turns and a client Action on the linked custom Provider origin', async () => {
    hostedVadBoundary.start.mockClear();
    const [{ once }, { WebSocket, WebSocketServer },
      { createAccountProviderActionExecuteV1 }, { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1 },
      { createPlainAccountEncryptionCurrentnessFixture }, { formatSharedSavedSecretRefV1 },
      { normalizeCustomProviderTemplateV1 }, { OPENAI_REALTIME_PROVIDER_WIRE_PROTOCOL_V1 }, { ProviderConnectionIdSchema }] = await Promise.all([
      import('node:events'), import('ws'),
      import('@happier-dev/protocol/providers/connections/accountProviderActionV1'),
      import('@happier-dev/protocol/providers/connections/connectionRowsV1'),
      import('@/dev/testkit/fixtures/accountEncryptionCurrentness'),
      import('@happier-dev/protocol/account/settings/savedSecretReferenceV1'),
      import('@happier-dev/protocol/providers/connections/normalizeCustomTemplateV1'),
      import('@happier-dev/protocol/providers/capabilities/v1'),
      import('@happier-dev/protocol/providers/ids'),
    ]);
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
    const connectionId = ProviderConnectionIdSchema.parse('pc_voice_loopback');
    const secretId = 'voice-loopback-key';
    const secretRef = formatSharedSavedSecretRefV1(secretId);
    const bearer = 'loopback-test-bearer';
    const handshakes: Readonly<{ url: string | undefined; protocol: string | undefined }>[] = [];
    const connected = createDeferred<InstanceType<typeof WebSocket>>();
    const wire: string[] = [];
    server.on('connection', (socket, request) => {
      connected.resolve(socket);
      handshakes.push({ url: request.url, protocol: request.headers['sec-websocket-protocol'] });
      socket.on('message', data => {
        wire.push(String(data));
        if (JSON.parse(String(data)).type === 'session.update') {
          socket.send(JSON.stringify({ type: 'session.updated', event_id: 'configured', session: { id: 'sess_custom' } }));
        }
      });
    });
    const context = new TestVoiceAudioContext();
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => context as unknown as AudioContext });
    const now = Date.now;
    let elapsedMs = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + elapsedMs);
    vi.stubGlobal('WebSocket', WebSocket);
    let composed: Awaited<ReturnType<typeof environment.createRuntime>> | undefined;
    try {
      let catalog = DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1;
      const link = createAccountProviderActionExecuteV1({
        assertCurrent() {}, readCatalog: async () => ({ status: 'ready', revision: 1, catalog }),
        async writeCatalog(input) { catalog = input.catalog; return { status: 'updated' }; },
        readDefinitions: async () => [], now: () => 1,
      });
      const template = normalizeCustomProviderTemplateV1({
        name: 'Loopback voice', protocol: OPENAI_REALTIME_PROVIDER_WIRE_PROTOCOL_V1,
        baseUrl: `http://127.0.0.1:${address.port}/voice/realtime`, credentialStyle: 'bearer', catalog: 'manual',
      });
      const linked = await link({ actionId: 'providers.connections.create_custom', input: {
        action: 'createCustom', connectionId, savedSecretId: secretRef, enable: true, manualModels: [], template,
      } }, {});
      expect(linked, JSON.stringify(linked)).toMatchObject({ ok: true });
      voiceRequest.mockImplementation(path => {
        if (path === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1) {
          return Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: catalog } });
        }
        if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
        if (path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
        if (path === '/v1/account/saved-secrets/resources/materials') return Response.json({ resources: [{
          resourceId: secretId, encryptionMode: 'plain', recipientEnvelope: null,
          storedContent: { t: 'plain', v: { v: 1, name: 'Loopback voice key', kind: 'apiKey', value: bearer } },
          entry: { ref: secretRef, source: 'shared_resource', relationship: 'owner', ownerAccountId: 'openai-composed-account',
            name: 'Loopback voice key', kind: 'apiKey', revision: 1, materialStatus: 'ready',
            capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } },
        }] });
      });
      const providerId = openAiEntry().providerId;
      const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
      const provider = voice.providers[providerId]!;
      await environment.configureVoice({ ...voice, welcome: { ...voice.welcome, enabled: false }, providers: { ...voice.providers, [providerId]: {
        ...provider, config: { ...provider.config as Readonly<Record<string, unknown>>, billingMode: 'custom', providerConnectionId: connectionId },
      } } });

      composed = await environment.createRuntime(browser);
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'connected' });
      expect(handshakes).toEqual([{ url: '/voice/realtime?model=gpt-realtime', protocol: `realtime,openai-insecure-api-key.${bearer}` }]);
      expect(hostedVadBoundary.start).not.toHaveBeenCalled();
      const socket = await connected.promise;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.send(JSON.stringify(event));
      const sent = (type: string) => wire.map(frame => JSON.parse(frame)).filter(event => event.type === type);
      async function sendMicrophone(amplitude: number) {
        const previousChunks = sent('input_audio_buffer.append').length;
        context.emitInput(Float32Array.from({ length: 2_400 }, (_, i) => amplitude * Math.sin(i / 10)));
        await vi.waitFor(() => expect(sent('input_audio_buffer.append').length).toBeGreaterThan(previousChunks));
        const audio = Buffer.from(sent('input_audio_buffer.append')[previousChunks].audio, 'base64');
        expect(Array.from({ length: audio.length / 2 }, (_, index) => audio.readInt16LE(index * 2))
          .some(sample => Math.abs(sample) > 1_000)).toBe(true);
      }
      function commitTurn(id: string, transcript: string) {
        emit({ type: 'input_audio_buffer.speech_stopped', event_id: `${id}_speech_end`, item_id: id });
        emit({ type: 'input_audio_buffer.committed', event_id: `${id}_commit`, item_id: id });
        emit({ type: 'conversation.item.input_audio_transcription.completed', event_id: `${id}_transcript`, item_id: id, transcript });
      }
      function beginReply(id: string) {
        emit({ type: 'response.created', event_id: `${id}_begin`, response: { id, status: 'in_progress' } });
      }
      function playReply(id: string, itemId: string) {
        const samples = new Int16Array(24_000).fill(8_000);
        emit({ type: 'response.output_audio.delta', event_id: `${id}_pcm`, response_id: id, item_id: itemId,
          delta: Buffer.from(samples.buffer).toString('base64') });
      }

      emit({ type: 'session.created', event_id: 'accepted', session: { id: 'sess_custom' } });
      await vi.waitFor(() => expect(context.processor.onaudioprocess).not.toBeNull());
      await sendMicrophone(0.19);
      emit({ type: 'input_audio_buffer.speech_started', event_id: 'first_speech', item_id: 'first' });
      commitTurn('first', 'List my sessions');
      await vi.waitFor(() => expect(sent('response.create')).toHaveLength(1));
      beginReply('action_reply');
      emit({ type: 'response.done', event_id: 'action_done', response: { id: 'action_reply', status: 'completed', output: [{
        type: 'function_call', call_id: 'custom_session_list', name: 'listSessions', arguments: '{"limit":1}',
      }] } });
      await vi.waitFor(() => expect(readOpenAiFunctionCallOutputIds(wire)).toEqual(['custom_session_list']));
      const result = sent('conversation.item.create').find(event => event.item?.call_id === 'custom_session_list');
      const actionResult = JSON.parse(result.item.output);
      expect(actionResult, `Custom Session list Action returned ${actionResult.errorCode ?? 'no typed refusal'}`)
        .toMatchObject({ ok: true, sessions: expect.any(Array) });
      await vi.waitFor(() => expect(sent('response.create')).toHaveLength(2));
      beginReply('action_continuation');
      playReply('action_continuation', 'heard_reply');
      await vi.waitFor(() => expect(context.sources[0]?.start).toHaveBeenCalledOnce());
      expect(context.sources[0]!.buffer?.samples[0]).toBeGreaterThan(0.2);

      elapsedMs += 1_500;
      context.currentTime = 0.25;
      await sendMicrophone(0.32);
      emit({ type: 'input_audio_buffer.speech_started', event_id: 'interruption', item_id: 'second' });
      await vi.waitFor(() => expect(context.sources[0]?.stop).toHaveBeenCalledOnce());
      elapsedMs += 1_000;
      commitTurn('second', 'Stop and answer my new question');
      await vi.waitFor(() => {
        expect(sent('response.cancel')).toHaveLength(1);
        expect(sent('conversation.item.truncate')).toEqual([expect.objectContaining({ item_id: 'heard_reply', audio_end_ms: 250 })]);
      });
      emit({ type: 'response.done', event_id: 'cancelled_reply', response: { id: 'action_continuation', status: 'cancelled', output: [] } });
      await vi.waitFor(() => expect(sent('response.create')).toHaveLength(3));
      beginReply('recovery');
      emit({ type: 'response.output_audio.delta', event_id: 'late_pcm', response_id: 'action_continuation',
        item_id: 'heard_reply', delta: Buffer.from(new Int16Array(24_000).fill(100).buffer).toString('base64') });
      playReply('recovery', 'recovered_reply');
      await vi.waitFor(() => expect(context.sources[1]?.start).toHaveBeenCalledOnce());
      const recovered = context.sources[1]!;
      expect(recovered.buffer?.samples[0]).toBeGreaterThan(0.2);
      expect(handshakes).toHaveLength(1);
      recovered.onended?.();
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      expect(voiceRequest).not.toHaveBeenCalledWith('/v1/voice/token');
      voiceRequest.mockClear();

      const retargeted = await link({ actionId: 'providers.connections.endpoint.set', input: {
        action: 'setEndpointOverride', connectionId, expectedRevision: catalog.connections[0]!.revision,
        endpointTemplateId: template.endpointTemplates[0]!.id, scope: 'account',
        baseUrl: `http://localhost:${address.port}/retargeted`,
      } }, {});
      expect(retargeted, JSON.stringify(retargeted)).toMatchObject({ ok: true });
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'disconnected', errorMessage: 'provider_account_grant_stale' });
      expect(handshakes).toHaveLength(1);
      expect(voiceRequest).not.toHaveBeenCalledWith('/v1/account/saved-secrets/resources/materials');
      expect(composed.requestAccountOperation).not.toHaveBeenCalled();
      expect(environment.providerFetch).not.toHaveBeenCalled();
      expect(voiceRequest).not.toHaveBeenCalledWith('/v1/voice/token');
    } finally {
      for (const source of context.sources) source.onended?.();
      clock.mockRestore();
      await composed?.runtime.dispose();
      composed?.hostLease.revoke();
      browser.restore();
      for (const socket of server.clients) socket.terminate();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it.each([
    [null, 'errors.voiceServiceUnavailable'],
    ['plan_config_unavailable', 'errors.hostedVoicePlanUnavailable'],
    ['voice_bridge_unavailable', 'errors.hostedVoiceBridgeUnavailable'],
  ] as const)('presents the Hosted Start refusal %s and distinguishes an offline Home', async (reason, copy) => {
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    let composed: Awaited<ReturnType<typeof environment.createRuntime>> | undefined;
    try {
      composed = await environment.createRuntime(browser);
      const { adapter } = composed;
      const { projectVoiceAttemptPresentation } = await import('@/components/voice/attempt/projectVoiceAttemptPresentation');
      const { resolveVoiceAttemptControl } = await import('@/components/voice/attempt/resolveVoiceAttemptControl');
      const { t } = await import('@/text');
      const present = (snapshot: ReturnType<typeof adapter.getSnapshot>) => projectVoiceAttemptPresentation({
        control: resolveVoiceAttemptControl({ status: snapshot.status, sessionId: snapshot.sessionId, canStop: snapshot.canStop,
          muted: false, capturing: false, startAdmitted: false, hasRecovery: true, canDismissFailedAttempt: true, surfaceState: 'error', tone: 'error' }),
        attemptId: 'attempt', ended: false,
        errorCode: snapshot.errorCode, errorMessage: snapshot.errorMessage, errorFailureCause: snapshot.errorFailureCause,
        recoveryAction: snapshot.errorRecoveryAction ?? null,
        recoveryContext: { connectRecoveryTarget: { kind: 'unavailable' }, runtimeRecoveryTarget: null,
          attemptSessionId: snapshot.sessionId, startSessionId: null, globalStartAuthorized: false },
        serviceTitle: 'Happier', agentTitle: null, agentMachineLabel: null,
      });
      voiceRequest.mockImplementation(path => path === '/v1/voice/token'
        ? Response.json(reason ? { allowed: false, reason } : { error: 'not ready' }, { status: 503 })
        : undefined);
      await adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' }).catch(() => {});
      const refused = adapter.getSnapshot();
      expect(present(refused)).toMatchObject({ failureMessage: t(copy), recovery: { action: 'retry' } });

      // Without a connection the App sends nothing. This is its real refusal, as a Start gets it.
      const { resolveServerAccountRequestContext } = await import('@/sync/runtime/orchestration/serverScopedRpc/resolveServerAccountRequestContext');
      const { readSafeVoiceRuntimeFailureFacts } = await import('@/voice/runtime/voiceRuntimeFailureCode');
      storage.setState({ endpointStatus: 'offline' });
      const away = await resolveServerAccountRequestContext({ serverId: environment.accountConnection.home.id, preferScoped: true, timeoutMs: 1_000 })
        .then(() => null, error => error);
      expect(away).toMatchObject({ code: 'transport_unavailable' });
      expect(present({ ...refused, errorCode: 'provider_error', errorMessage: away.code,
        errorFailureCause: readSafeVoiceRuntimeFailureFacts(away).failureCause }).failureMessage)
        .toBe(t('settingsPlugins.targetSelection.unreachableThisHome'));
    } finally {
      storage.setState({ endpointStatus: 'online' });
      await composed?.runtime.dispose();
      composed?.hostLease.revoke();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])('keeps the same Hosted call after a refused reconnect handshake (online: %s)', async online => {
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    const previousOnline = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    class ReconnectingBridgeSocket extends XaiVoiceWebSocket {
      override emit(type: string, event?: unknown): void {
        if (type === 'error' || type === 'open') {
          Object.defineProperty(navigator, 'onLine', { configurable: true, value: type === 'open' || online });
        }
        super.emit(type, event);
      }
    }
    vi.stubGlobal('WebSocket', ReconnectingBridgeSocket);
    XaiVoiceWebSocket.instances.length = 0;
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/voice/token') return Response.json({ allowed: true, token: 'hosted-test-token',
        leaseId: 'hosted-test-lease', bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 55_000,
        endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' });
      if (path === '/v1/voice/session/complete' || path === '/v1/voice/session/release') return Response.json({ ok: true });
    });
    let composed: Awaited<ReturnType<typeof environment.createRuntime>> | undefined;
    try {
      const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
      await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
      const call = await environment.createRuntime(browser);
      composed = call;
      const starting = call.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      void starting.catch(() => {});
      await waitForTestEvent(XaiVoiceWebSocket.subscribe, () => XaiVoiceWebSocket.instances[0]?.readyState,
        state => state === XaiVoiceWebSocket.OPEN);
      const first = XaiVoiceWebSocket.instances[0]!;
      first.emit('message', { data: JSON.stringify({ type: 'session.created', session: { id: 'sess_hosted' } }) });
      await starting;
      const attemptId = call.controller?.getOwnedAttemptId();
      expect(attemptId).toBeTypeOf('number');
      expect(call.adapter.getSnapshot()).toMatchObject({ adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID, status: 'connected' });

      XaiVoiceWebSocket.refusedHandshakes = 1;
      first.emit('close', { code: 1006, reason: '' });
      const outcome = await waitForTestEvent(notify => {
        const unsubscribeSocket = XaiVoiceWebSocket.subscribe(notify);
        const unsubscribeCall = call.adapter.subscribe!(notify);
        return () => { unsubscribeSocket(); unsubscribeCall(); };
      }, () => {
        const snapshot = call.adapter.getSnapshot();
        if (snapshot.errorCode) return `ended:${snapshot.errorCode}`;
        return XaiVoiceWebSocket.instances[2]?.readyState === XaiVoiceWebSocket.OPEN && snapshot.status === 'connected'
          ? 'reconnected' : null;
      }, value => value !== null);
      expect(outcome).toBe('reconnected');
      expect(XaiVoiceWebSocket.instances[1]?.readyState).toBe(XaiVoiceWebSocket.CLOSED);
      expect(XaiVoiceWebSocket.instances[2]?.protocols).toEqual(first.protocols);
      expect(call.controller?.getOwnedAttemptId()).toBe(attemptId);
      expect(voiceRequest.mock.calls.map(([path]) => path).filter(path => path.startsWith('/v1/voice/')))
        .toEqual(['/v1/voice/token']);
    } finally {
      await composed?.runtime.dispose();
      composed?.hostLease.revoke();
      XaiVoiceWebSocket.refusedHandshakes = 0;
      browser.restore();
      vi.unstubAllGlobals();
      if (previousOnline) Object.defineProperty(navigator, 'onLine', previousOnline);
      else Reflect.deleteProperty(navigator, 'onLine');
    }
  });

  it.each([200, 503])('preserves the final Hosted balance decline when lease release returns %s', async releaseStatus => {
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
    XaiVoiceWebSocket.instances.length = 0;
    const now = Date.now;
    let elapsedMs = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + elapsedMs);
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/voice/token') {
        const expiresAtMs = Date.now() + 1_000;
        elapsedMs += 1_001;
        return Response.json({ allowed: true, token: 'hosted-test-token', leaseId: 'hosted-final-lease',
          bindingNonce: 'hosted-test-binding', expiresAtMs, endpointUrl: 'wss://hosted.example.test/v1/realtime',
          reservedSeconds: 1, deadlineCause: 'voice_balance_depleted', purpose: 'conversation' });
      }
      if (path === '/v1/voice/session/release') {
        return Response.json(releaseStatus === 200 ? { ok: true } : { error: 'unavailable' }, { status: releaseStatus });
      }
    });
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    let composed: Awaited<ReturnType<typeof environment.createRuntime>> | undefined;
    try {
      composed = await environment.createRuntime(browser);
      const logStart = log.getLogs().length;
      const start = composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      const outcome = await start.then(() => ({ kind: 'settled' }), (error: unknown) => ({ kind: 'rejected', error }));
      expect(voiceRequest.mock.calls.filter(([path]) => path === '/v1/voice/token')).toHaveLength(1);
      expect(voiceRequest.mock.calls.filter(([path]) => path === '/v1/voice/session/release')).toHaveLength(1);
      expect(voiceRequest).not.toHaveBeenCalledWith('/v1/voice/session/complete');
      expect(browser.captures).toHaveLength(0);
      expect(XaiVoiceWebSocket.instances).toHaveLength(0);
      expect(composed.adapter.getSnapshot()).toMatchObject({ status: 'error', errorMessage: 'voice_balance_depleted' });
      expect(outcome).toEqual({ kind: 'settled' });
      const releaseFailures = log.getLogs().slice(logStart)
        .filter(line => line.includes('"reason":"hosted_conversation_release_failed"'));
      expect(releaseFailures).toHaveLength(releaseStatus === 503 ? 1 : 0);
    } finally {
      await composed?.runtime.dispose();
      composed?.hostLease.revoke();
      clock.mockRestore();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('refuses a final-credit Hosted lease that expires during microphone preparation with its signed cause', async () => {
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
    XaiVoiceWebSocket.instances.length = 0;
    const now = Date.now;
    let elapsedMs = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + elapsedMs);
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/voice/token') {
        return Response.json({ allowed: true, token: 'hosted-test-token', leaseId: 'hosted-final-lease',
          bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 1_000, endpointUrl: 'wss://hosted.example.test/v1/realtime',
          reservedSeconds: 1, deadlineCause: 'voice_balance_depleted', purpose: 'conversation' });
      }
      if (path === '/v1/voice/session/release') return Response.json({ ok: true });
    });
    // The person answers the microphone prompt after the final second of credit has run out.
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementationOnce(async () => {
      elapsedMs += 1_001;
      return browser.allocateCapture().stream;
    });
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    let composed: Awaited<ReturnType<typeof environment.createRuntime>> | undefined;
    try {
      composed = await environment.createRuntime(browser);
      const outcome = await composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' })
        .then(() => ({ kind: 'settled' }), (error: unknown) => ({ kind: 'rejected', error }));
      expect(voiceRequest.mock.calls.filter(([path]) => path === '/v1/voice/token')).toHaveLength(1);
      expect(browser.captures).toHaveLength(1);
      expect(composed.adapter.getSnapshot()).toMatchObject({
        errorCode: 'voice_balance_depleted', hostedQuotaRecovery: 'admission_refused',
      });
      expect(outcome).toEqual({ kind: 'settled' });
      expect(voiceRequest.mock.calls.filter(([path]) => path === '/v1/voice/session/release')).toHaveLength(1);
      expect(voiceRequest).not.toHaveBeenCalledWith('/v1/voice/session/complete');
      expect(XaiVoiceWebSocket.instances).toHaveLength(0);
    } finally {
      await composed?.runtime.dispose();
      composed?.hostLease.revoke();
      clock.mockRestore();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it.each(['idle Stop', 'playback only', 'spoken overlap', 'protected correction', 'unconfirmed overlap', 'acoustic false start'] as const)(
    'keeps Hosted playback and transport consistent during %s', async mode => {
      const context = new TestVoiceAudioContext();
      const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => context as unknown as AudioContext });
      const needsWindow = typeof window === 'undefined';
      const needsDocument = typeof document === 'undefined';
      if (needsWindow) vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: globalThis.localStorage }));
      if (needsDocument) vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
      vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
      XaiVoiceWebSocket.instances.length = 0;
      hostedVadBoundary.options = null;
      hostedVadBoundary.start.mockClear();
      voiceRequest.mockImplementation(path => {
        if (path === '/v1/voice/token') return Response.json({ allowed: true, token: 'hosted-test-token',
          leaseId: 'hosted-test-lease', bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 55_000,
          endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' });
        if (path === '/v1/voice/session/complete' || path === '/v1/voice/session/release') return Response.json({ ok: true });
      });
      const providerId = openAiEntry().providerId;
      const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
      const provider = voice.providers[providerId]!;
      await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID,
        providers: { ...voice.providers, [providerId]: {
          ...provider, config: { ...provider.config as Readonly<Record<string, unknown>>, billingMode: 'happier' },
        } },
      });
      const readClock = Date.now;
      let elapsedMs = 0;
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => readClock() + elapsedMs);
      let composed: Awaited<ReturnType<typeof environment.createRuntime>> | undefined;
      let stage = 'connect Hosted transport';
      try {
        composed = await environment.createRuntime(browser);
        const starting = composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
        void starting.catch(() => {});
        await vi.waitFor(() => expect(XaiVoiceWebSocket.instances.at(-1)?.readyState).toBe(XaiVoiceWebSocket.OPEN));
        const socket = XaiVoiceWebSocket.instances.at(-1)!;
        const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
        const sentTypes = () => socket.sent.map(frame => JSON.parse(frame).type);
        const voicedOutput = new Int16Array(24_000).fill(8_000);
        emit({ type: 'session.created', event_id: 'accepted', session: { id: 'sess_hosted' } });
        await starting;
        expect(composed.adapter.getSnapshot()).toMatchObject({ adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID, status: 'connected' });
        stage = 'send energized microphone PCM';
        await vi.waitFor(() => expect(context.processor.onaudioprocess).not.toBeNull());
        context.emitInput(Float32Array.from({ length: 2_400 }, (_, index) => 0.19 * Math.sin(index / 10)));
        await vi.waitFor(() => expect(sentTypes()).toContain('input_audio_buffer.append'));
        const requests = () => sentTypes().filter(type => type === 'response.create').length;
        if (mode === 'idle Stop') {
          stage = mode;
          emit({ type: 'input_audio_buffer.speech_started', event_id: 'stop_start', item_id: 'stop' });
          emit({ type: 'input_audio_buffer.committed', event_id: 'stop_commit', item_id: 'stop' });
          emit({ type: 'conversation.item.input_audio_transcription.completed', event_id: 'stop_final',
            item_id: 'stop', transcript: 'Stop.' });
          emit({ type: 'input_audio_buffer.speech_stopped', event_id: 'stop_end', item_id: 'stop' });
          await vi.waitFor(() => expect(sentTypes()).toContain('response.cancel'));
          expect(requests()).toBe(0);
          return;
        }
        stage = 'play assistant PCM';
        emit({ type: 'input_audio_buffer.committed', event_id: 'initial_input_commit', item_id: 'initial_user' });
        emit({ type: 'conversation.item.input_audio_transcription.completed', event_id: 'initial_input_final',
          item_id: 'initial_user', transcript: 'Please answer my first question' });
        emit({ type: 'response.created', event_id: 'created', response: { id: 'response', status: 'in_progress' } });
        emit({ type: 'response.output_audio.delta', event_id: 'audio', response_id: 'response', item_id: 'assistant',
          delta: Buffer.from(voicedOutput.buffer).toString('base64') });
        await vi.waitFor(() => expect(context.sources).toHaveLength(1));
        const source = context.sources[0]!;
        await vi.waitFor(() => expect(source.start).toHaveBeenCalled());
        stage = 'attach the shared microphone to WebVAD';
        await vi.waitFor(() => expect(hostedVadBoundary.start).toHaveBeenCalledOnce());
        const assistantReply = 'Here is the whole answer before you continue';
        const binding = voiceSessionBindingStore.getState().getByControlSessionId(composed.controlSessionId);
        if (!binding) throw new Error('Hosted Voice did not bind its conversation');
        const readReply = () => readCanonicalVoiceTranscriptSnapshot(binding.conversationSessionId)
          .filter(entry => entry.role === 'assistant');
        stage = 'persist the assistant transcript';
        emit({ type: 'response.output_audio_transcript.done', event_id: 'assistant_final', response_id: 'response',
          item_id: 'assistant', transcript: assistantReply });
        await vi.waitFor(() => expect(readReply()).toEqual([
          expect.objectContaining({ role: 'assistant', text: assistantReply }),
        ]));
        const vad = readAttachedVad();
        if (!vad) throw new Error('Hosted Voice did not attach the browser VAD');
        expect(vad.audioContext).toBe(context);
        expect(await vad.getStream()).toBe(browser.micStream);
        expect(browser.captures).toHaveLength(1);
        expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: expect.objectContaining({ echoCancellation: true }) });
        context.currentTime = 0.25;

        stage = mode;
        if (mode === 'playback only') {
          context.emitInput(new Float32Array(2_400));
          expect(source.stop).not.toHaveBeenCalled();
          expect(sentTypes()).not.toContain('response.cancel');
          return;
        }

        if (mode === 'protected correction') {
          elapsedMs += 300;
          vad.onSpeechStart();
          emit({ type: 'input_audio_buffer.speech_started', event_id: 'correction_start', item_id: 'correction' });
          emit({ type: 'input_audio_buffer.committed', event_id: 'correction_commit', item_id: 'correction' });
          emit({ type: 'conversation.item.input_audio_transcription.completed', event_id: 'correction_final',
            item_id: 'correction', transcript: 'Stop and change it to Tuesday.' });
          emit({ type: 'input_audio_buffer.speech_stopped', event_id: 'correction_end', item_id: 'correction' });
          await vi.waitFor(() => expect(sentTypes()).toEqual(expect.arrayContaining(['response.cancel', 'conversation.item.truncate'])));
          emit({ type: 'response.done', event_id: 'interrupted', response: { id: 'response', status: 'cancelled', output: [] } });
          await vi.waitFor(() => expect(requests()).toBe(1));
          return;
        }

        // The observed source may be 250 ms into this buffer while the assistant
        // has already been speaking past the normal protected opening.
        elapsedMs += 1_500;
        vad.onSpeechStart();
        expect(source.stop).toHaveBeenCalledOnce();
        expect(sentTypes()).not.toContain('response.cancel');
        expect(sentTypes()).not.toContain('conversation.item.truncate');
        if (mode === 'unconfirmed overlap' || mode === 'acoustic false start') {
          if (mode === 'unconfirmed overlap') {
            elapsedMs += 1_000;
            vad.onSpeechEnd();
          } else {
            vad.onVADMisfire();
          }
          await vi.waitFor(() => expect(context.sources[1]?.start).toHaveBeenCalled());
          const resumed = context.sources[1]!;
          expect(resumed.buffer?.samples[0]).toBeGreaterThan(0.2);
          expect(readReply()).toEqual([expect.objectContaining({ role: 'assistant', text: assistantReply })]);
          expect(sentTypes()).not.toContain('response.cancel');
          expect(sentTypes()).not.toContain('conversation.item.truncate');
          return;
        }

        emit({ type: 'input_audio_buffer.speech_started', event_id: 'speech', item_id: 'user' });
        elapsedMs += 1_000;
        emit({ type: 'input_audio_buffer.speech_stopped', event_id: 'speech_end', item_id: 'user' });
        emit({ type: 'input_audio_buffer.committed', event_id: 'committed', item_id: 'user' });
        emit({ type: 'conversation.item.input_audio_transcription.completed', event_id: 'user_final', item_id: 'user',
          transcript: 'Please stop and answer my new question' });
        await vi.waitFor(() => expect(sentTypes()).toEqual(expect.arrayContaining(['response.cancel', 'conversation.item.truncate'])));
        expect(source.stop).toHaveBeenCalledOnce();
        expect(sentTypes().filter(type => type === 'response.cancel')).toHaveLength(1);
        expect(socket.sent.map(frame => JSON.parse(frame)).filter(event => event.type === 'conversation.item.truncate'))
          .toEqual([expect.objectContaining({ item_id: 'assistant', audio_end_ms: 250 })]);
      } catch (error) {
        console.error('Hosted browser fixture stopped at', stage, error);
        throw error;
      } finally {
        for (const source of context.sources) source.onended?.();
        try {
          if (composed) await composed.adapter.stop({ sessionId: composed.controlSessionId });
        } finally {
          try {
            await composed?.runtime.dispose();
          } finally {
            composed?.hostLease.revoke();
            clock.mockRestore();
            browser.restore();
          }
        }
      }
    },
  );

  it('starts paid Voice with OpenAI disabled and clears the dock warning at End', async () => {
    const { TestVoiceAudioContext } = await import('@/dev/testkit/harness/voiceWebRtcHarness');
    const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
    const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
    const mintRequests = vi.fn(() => Response.json({ allowed: true, token: 'hosted-test-token',
      leaseId: 'hosted-test-lease', bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 55_000,
      endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' }));
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/voice/token') return mintRequests();
      if (path === '/v1/voice/session/complete' || path === '/v1/voice/session/release') return Response.json({ ok: true });
      if (path === '/v1/voice/balance') return Response.json({ remainingSeconds: 55, monthlyIncludedSeconds: 60,
        packRemainingSeconds: 0, resetsAt: '2027-01-01T00:00:00.000Z', planId: null, status: 'low', canPurchaseTopUp: false });
    });
    const providerId = openAiEntry().providerId;
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    const provider = voice.providers[providerId]!;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers, [providerId]: {
      ...provider, config: { ...provider.config as Readonly<Record<string, unknown>>, billingMode: 'happier' },
    } } });
    const { createBuiltinVoiceAdapterAssembly } = await import('@/voice/adapters/registerBuiltinVoiceAdapters');
    const { createDefaultVoiceProviderRegistry } = await import('./defaultRegistry');
    const { replaceExternalVoiceProviderProjectionAuthority, removeExternalVoiceProviderRegistration } =
      await import('./externalVoiceProviderRegistrations');
    const projection = {};
    replaceExternalVoiceProviderProjectionAuthority(null, projection, new Map());
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    const assembly = createBuiltinVoiceAdapterAssembly();
    const lifecycle = createVoiceSessionLifecycleController({
      getRegistry: getVoiceAdapterRegistry,
      activateProvider: id => assembly.activateProvider(id),
    });
    lifecycle.setConfiguredProviderId(HAPPIER_HOSTED_VOICE_PROVIDER_ID);
    setVoiceSessionLifecycleController(lifecycle);
    // VoiceSessionRuntime normally connects the mounted lifecycle to the public store.
    const unsubscribe = lifecycle.subscribe(() => setVoiceSessionSnapshot(lifecycle.getSnapshot()));
    function Dock() {
      const model = useVoiceSurfaceModel({ variant: 'sidebar', sessionId: null });
      return model ? React.createElement(VoiceGlance, { model, presentation: 'companion' }) : null;
    }
    const dock = await renderScreen(React.createElement(Dock));
    try {
      expect(createDefaultVoiceProviderRegistry().get(providerId)).toBeNull();
      await act(async () => { await lifecycle.toggle(null); });
      expect(mintRequests).toHaveBeenCalledOnce();
      const active = getVoiceSessionSnapshot();
      expect(active).toMatchObject({ adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID, status: 'connected', hostedLeaseWarningMinutes: 1 });
      expect(dock.findByType(VoiceGlance).props.model).toMatchObject({ hostedLeaseWarningMinutes: 1 });
      expect(dock.findByTestId('voice-glance-quota-low'), dock.getTextContent()).not.toBeNull();
      expect(dock.findByTestId('voice-glance-switch-own-stack')).not.toBeNull();
      expect(dock.findByTestId('voice-glance-add-minutes')).toBeNull();
      expect(dock.findByTestId('voice-glance-transport-end')).not.toBeNull();
      const controlSessionId = active.sessionId;
      if (!controlSessionId) throw new Error('The active hosted attempt has no control session');
      await act(async () => { await lifecycle.stop(controlSessionId); });
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'disconnected' });
      expect(getVoiceSessionSnapshot()).not.toHaveProperty('hostedLeaseWarningMinutes', 1);
      expect(dock.findByTestId('voice-glance-quota-low')).toBeNull();
      await act(async () => { await lifecycle.toggle(null); });
      const fresh = XaiVoiceWebSocket.instances.at(-1)!;
      expect(mintRequests).toHaveBeenCalledTimes(2);
      const startFrame = fresh.sent.length;
      const { sync } = await import('@/sync/syncEngine');
      const { handleUpdate } = sync as unknown as { handleUpdate(update: unknown): Promise<void> };
      const coding = createSessionFixture({ id: 'late-coding-ready', serverId: getActiveServerSnapshot().serverId,
        latestReadyEventSeq: 2 });
      storage.getState().applySessions([coding]);
      const pushReady = (seq: number, latestReadyEventSeq: number) => act(async () => {
        await handleUpdate({ id: `ready-${seq}`, seq, createdAt: Date.now(),
          body: { t: 'update-session', id: coding.id, latestReadyEventSeq, latestReadyEventAt: Date.now() } });
      });
      const responseFrames = () => fresh.sent.slice(startFrame).map(frame => JSON.parse(frame).type)
        .filter(type => type === 'conversation.item.create' || type === 'response.create');

      // The Home can echo the prior Ready after a fresh start. The next Ready can speak in this quiet call.
      await pushReady(3, 2);
      expect(responseFrames()).toEqual([]);
      await pushReady(4, 4);
      await vi.waitFor(() => expect(responseFrames()).toContain('response.create'));
    } finally {
      await dock.unmount();
      unsubscribe();
      await lifecycle.dispose();
      setVoiceSessionLifecycleController(null);
      await assembly.dispose();
      removeExternalVoiceProviderRegistration(projection);
      capture.mockRestore();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('shows the Home refusal on cold Hosted Voice Start without a Machine-provided adapter', async () => {
    const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
    const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
    const { t } = await import('@/text');
    const browser = installVoiceWebRtcBrowserBoundary();
    const reason = 'voice_no_allowance';
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/voice/token') return Response.json({ allowed: false, reason }, { status: 403 });
      if (path === '/v1/voice/balance') return Response.json({
        remainingSeconds: 0, monthlyIncludedSeconds: 0, packRemainingSeconds: 0, planId: null,
        resetsAt: new Date().toISOString(), status: 'no_minutes_on_plan', canPurchaseTopUp: false,
      });
    });
    const providerId = openAiEntry().providerId;
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    const provider = voice.providers[providerId]!;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers, [providerId]: {
      ...provider, config: { ...provider.config as Readonly<Record<string, unknown>>, billingMode: 'happier' },
    } } });
    const { createBuiltinVoiceAdapterAssembly } = await import('@/voice/adapters/registerBuiltinVoiceAdapters');
    const { publishCommittedAppShellPluginUiProjection } = await import('@/components/appShell/plugins/committedPluginUiProjection');
    const releaseShell = publishCommittedAppShellPluginUiProjection(() => null, undefined, undefined, undefined,
      provider => provider === HAPPIER_HOSTED_VOICE_PROVIDER_ID ? Promise.resolve() : null);
    const assembly = createBuiltinVoiceAdapterAssembly();
    const lifecycle = createVoiceSessionLifecycleController({
      getRegistry: getVoiceAdapterRegistry,
      activateProvider: id => assembly.activateProvider(id),
    });
    lifecycle.setConfiguredProviderId(HAPPIER_HOSTED_VOICE_PROVIDER_ID);
    setVoiceSessionLifecycleController(lifecycle);
    const unsubscribe = lifecycle.subscribe(() => setVoiceSessionSnapshot(lifecycle.getSnapshot()));
    function Dock() {
      const model = useVoiceSurfaceModel({ variant: 'sidebar', sessionId: null });
      return model ? React.createElement(VoiceGlance, { model, presentation: 'companion' }) : null;
    }
    const dock = await renderScreen(React.createElement(Dock));
    try {
      await act(async () => { await lifecycle.toggle(null); });
      expect(voiceRequest.mock.calls.filter(([path]) => path === '/v1/voice/token')).toHaveLength(1);
      expect(getVoiceSessionSnapshot()).toMatchObject({
        status: 'error', errorCode: reason, errorMessage: reason, errorRecoveryAction: 'none',
      });
      expect(dock.getTextContent()).toContain(t('settingsVoice.pages.minutes.noMinutesYourPlan'));
      expect(dock.findByTestId('voice-glance-add-minutes')).toBeNull();
      expect(browser.peers).toHaveLength(0);
    } finally {
      await dock.unmount();
      unsubscribe();
      await lifecycle.dispose();
      setVoiceSessionLifecycleController(null);
      await assembly.dispose();
      releaseShell();
      browser.restore();
    }
  });

  it.each([true, false])('keeps actionable Setup recovery after a Home quota refusal (Pack available: %s)', async canPurchaseTopUp => {
    const { useVoiceSetupBlock } = await import('@/voice/settings/setup/VoiceSetupItem');
    const { resolveVoiceConversationsMode } = await import('@happier-dev/protocol/voice/settings/providerSelection');
    const { installRealActionExecutorModuleLoader } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
    const { createDefaultVoiceProviderRegistry } = await import('./defaultRegistry');
    const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
    const { Modal } = await import('@/modal');
    const { HappierVoiceMinutesSheet } = await import('@/voice/minutes/HappierVoiceMinutesSheet');
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    const { t } = await import('@/text');
    const browser = installVoiceWebRtcBrowserBoundary();
    // This person never had a call: a kept conversation with words in it counts as the finished first try.
    storage.getState().deleteSession(OPENAI_HISTORY_SESSION_ID);
    sessionHttp.replaceSession(OPENAI_HISTORY_SESSION_ID);
    const person = createModalModuleMock();
    const show = vi.spyOn(Modal, 'show').mockImplementation(person.spies.show);
    const alert = vi.spyOn(Modal, 'alert').mockImplementation(person.spies.alert);
    const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: {
      query: async () => ({ state: 'granted' }),
    } });
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/features' || path === '/v1/features/authenticated') {
        return Response.json({ features: { voice: { enabled: true, happierVoice: { enabled: true } },
          plans: { enabled: true, paid: { enabled: true } } }, capabilities: { voice: { configured: true } } });
      }
      if (path === '/v1/voice/token') {
        return Response.json({ allowed: false, reason: 'voice_no_allowance' }, { status: 403 });
      }
      if (path === '/v1/voice/balance') {
        return Response.json({ remainingSeconds: 0, monthlyIncludedSeconds: 0, packRemainingSeconds: 0,
          planId: null, resetsAt: '2027-01-01T00:00:00.000Z', status: 'no_minutes_on_plan', canPurchaseTopUp,
          ...(canPurchaseTopUp ? { packOffers: [{ minutes: 60, amountMinor: 300, currency: 'USD' }] } : {}) });
      }
    });
    resetServerFeaturesClientForTests();
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    function SetupScene() {
      const setup = useVoiceSetupBlock({ layout: 'wide' });
      return React.createElement(React.Fragment, null, React.createElement(VoiceSessionRuntime),
        setup?.renderPanel?.({ close() {} }));
    }
    let screen: Awaited<ReturnType<typeof renderScreen>> | null = null;
    const disposeActionLoader = await installRealActionExecutorModuleLoader();
    try {
      screen = await renderScreen(React.createElement(InjectedAuthProvider, {
        credentials: environment.accountConnection.credentials,
        children: React.createElement(SetupScene),
      }));
      const setup = screen;
      const phraseId = 'voice-setup.step.first_turn.phrase';
      await vi.waitFor(() => expect(setup.findByTestId(phraseId)).not.toBeNull());
      await setup.pressByTestIdAsync(phraseId);
      await vi.waitFor(() => expect(setup.getTextContent()).toContain(t('settingsVoice.pages.minutes.noMinutesYourPlan')));
      expect(getVoiceSessionSnapshot()).toMatchObject({ errorCode: 'voice_no_allowance', errorRecoveryAction: 'none' });
      expect(voiceRequest.mock.calls.filter(([path]) => path === '/v1/voice/token')).toHaveLength(1);
      expect(browser.captures).toHaveLength(0);
      expect(setup.getTextContent()).toContain(t('voicePresence.dismiss'));
      expect(setup.getTextContent()).toContain(t('voiceMoments.setupNotNow'));
      expect(setup.findByTestId('voice-setup-quota-switch-own-stack')).not.toBeNull();
      if (canPurchaseTopUp) {
        await vi.waitFor(() => expect(setup.findByTestId('voice-setup-quota-add-minutes')).not.toBeNull());
        await setup.pressByTestIdAsync('voice-setup-quota-add-minutes');
        expect(show).toHaveBeenCalledWith(expect.objectContaining({ component: HappierVoiceMinutesSheet }));
      } else {
        expect(setup.findByTestId('voice-setup-quota-add-minutes')).toBeNull();
      }
      await setup.pressByTestIdAsync('voice-setup-quota-switch-own-stack');
      await vi.waitFor(() => {
        expect(alert).not.toHaveBeenCalled();
        expect(resolveVoiceConversationsMode(
          voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1),
          createDefaultVoiceProviderRegistry(),
        )).toBe('local');
      }, { timeout: 5_000 });
      expect(voiceRequest.mock.calls.filter(([path]) => path === '/v1/voice/token')).toHaveLength(1);
    } finally {
      const lifecycle = getVoiceSessionLifecycleController();
      await screen?.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      if (originalPermissions) Object.defineProperty(navigator, 'permissions', originalPermissions);
      else Reflect.deleteProperty(navigator, 'permissions');
      alert.mockRestore();
      show.mockRestore();
      disposeActionLoader();
      browser.restore();
    }
  });

  /** Happier Voice's own service: it admits the call and accepts pictures as tool results. */
  function serveHostedVoiceCalls(): void {
    class HostedVoiceSocket extends XaiVoiceWebSocket {
      private announcedSession = false;

      override send(frame: string) {
        super.send(frame);
        if (this.announcedSession || JSON.parse(frame).type !== 'session.update') return;
        this.announcedSession = true;
        this.emit('message', { data: JSON.stringify({
          type: 'session.created', event_id: 'accepted', session: { id: 'sess_hosted', happier_image_tool_results: true },
        }) });
      }
    }
    vi.stubGlobal('WebSocket', HostedVoiceSocket);
    XaiVoiceWebSocket.instances.length = 0;
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/features' || path === '/v1/features/authenticated') {
        return Response.json({ features: { voice: { enabled: true, happierVoice: { enabled: true } } }, capabilities: {} });
      }
      if (path === '/v1/voice/token') return Response.json({ allowed: true, token: 'hosted-test-token',
        leaseId: 'hosted-test-lease', bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 55_000,
        endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' });
      if (path === '/v1/voice/session/complete' || path === '/v1/voice/session/release') return Response.json({ ok: true });
    });
  }

  it('uses what the person shares in a call started from a Session composer', async () => {
    const { getRegisteredVoiceVisualFeature, getVoiceSessionAttemptId, getVoiceSessionPresentedBinding } = await import('@/voice/session/voiceSessionStore');
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const { VoiceEnergyProvider } = await import('@/components/voice/light/useVoiceEnergy');
    const { VoiceComposerPlanetMount } = await import('@/components/voice/composer/VoiceComposerPlanetMount');
    const { installVoicePictureCanvas } = await import('@/dev/testkit/harness/voicePictureCanvas');
    const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
    const raster = await installVoicePictureCanvas();
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    serveHostedVoiceCalls();
    resetServerFeaturesClientForTests();
    await environment.configureVoice({
      ...acceptHostedVoiceProcessing(voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1)),
      providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID,
    });
    const sessionAddress = { serverId: getActiveServerSnapshot().serverId, sessionId: 'open-session' };
    storage.getState().applySessions([{ ...createSessionFixture({ id: sessionAddress.sessionId, active: true }), serverId: sessionAddress.serverId }]);
    const mount = new AbortController();
    const screen = await renderScreen(React.createElement(InjectedAuthProvider, {
      credentials: environment.accountConnection.credentials,
      children: React.createElement(VoiceEnergyProvider, {
        state: { luminosity: 0.4, energized: false, direction: 'none' }, previewTimeMs: 0,
        children: React.createElement(React.Fragment, null,
          React.createElement(VoiceSessionRuntime),
          React.createElement(VoiceComposerPlanetMount, { target: { kind: 'session', sessionAddress } })),
      }),
    }));
    try {
      await screen.pressByTestIdAsync('session-composer-voice');
      await vi.waitFor(() => expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID }));
      expect(getVoiceSessionPresentedBinding()?.targetSessionAddress).toEqual(sessionAddress);
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
      const sent = () => socket.sent.map(frame => JSON.parse(frame));
      const told = () => sent().flatMap(event => event.item?.role === 'system'
        ? event.item.content.map((part: { text: string }) => part.text) : [])
        .filter(text => /(A Computer window is shared|Nothing is shared)/.test(text));

      const feature = await getRegisteredVoiceVisualFeature(getVoiceSessionAttemptId());
      const accountLifetime = captureActiveServerAccountScopeLifetime();
      if (!feature?.available || !accountLifetime) throw new Error('Expected the mounted visual attempt');
      const source = { machineId: 'shared-machine', provider: 'cua' as const,
        target: { kind: 'window', displayId: ':1', windowId: 7, pid: 3 } as const };
      const binding = await feature.reviewComputerShare({ source, access: 'see', processingDestination: 'Happier Voice' },
        { sourceId: 'shared-window', accountLifetime, signal: mount.signal }).share();
      if (!('marks' in binding)) throw new Error('Expected the shared window');
      await vi.waitFor(() => expect(told().at(-1)).toMatch(/Computer window is shared.*computer\.recording\.start/));

      feature.presentComputerCapture(binding, { ok: true, result: { status: 'captured', sourceId: 'shared-window', target: source.target,
        provider: 'cua', captureId: 'window-now', geometry: { captureWidth: 3, captureHeight: 3, nativeWidth: 3, nativeHeight: 3,
          scaleX: 1, scaleY: 1, originX: 0, originY: 0, crop: { x: 0, y: 0, width: 3, height: 3 } },
        frame: { mimeType: 'image/png', base64: raster.uri.split(',')[1]! } } });
      binding.marks.update(binding.marks.read()!.picture, 'person', [
        { id: 'step', kind: 'step', size: 'm', color: 'red', at: { x: 2, y: 2 } },
      ]);
      const start = sent().length;
      emit({ type: 'input_audio_buffer.speech_started', item_id: 'spoken', event_id: 'speech_start' });
      emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'spoken', event_id: 'speech_end' });
      emit({ type: 'input_audio_buffer.committed', item_id: 'spoken', event_id: 'commit' });
      emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'spoken',
        event_id: 'transcript', transcript: 'Look at this window and record it.' });
      await vi.waitFor(() => expect(sent().slice(start).map(event => event.type)).toContain('response.create'));
      const useTool = async (callId: string, actionId: string) => {
        emit({ type: 'response.created', event_id: `${callId}_started`, response: { id: `${callId}_reply`, status: 'in_progress' } });
        emit({ type: 'response.done', event_id: `${callId}_done`, response: { id: `${callId}_reply`, status: 'completed', output: [
          { type: 'function_call', call_id: callId, name: 'action_execute', arguments: JSON.stringify({ actionId, input: {} }) },
        ] } });
        const answer = () => sent().find(event => event.item?.call_id === callId)?.item.output;
        await vi.waitFor(() => expect(answer()).toBeDefined(), { timeout: 20_000 });
        return JSON.parse(answer());
      };
      expect(await useTool('look', 'computer.capture')).toMatchObject({ ok: true, result: { captureId: 'window-now' } });
      // The start leaves the call for the shared window's Machine, which this Home does not have.
      // Without the share it never leaves: `target_unavailable`.
      expect(await useTool('record', 'computer.recording.start')).toMatchObject({ ok: false, errorCode: 'access_denied' });
    } finally {
      mount.abort();
      const lifecycle = getVoiceSessionLifecycleController();
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('answers something else while long tools run, then tells each of their results', async () => {
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    serveHostedVoiceCalls();
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    const screen = await renderScreen(React.createElement(VoiceSessionRuntime));
    const answersSessions = createDeferred<undefined>();
    try {
      const lifecycle = getVoiceSessionLifecycleController();
      if (!lifecycle) throw new Error('Expected the mounted Voice lifecycle');
      await act(async () => { await lifecycle.toggle(null); });
      // The Home takes its time to list the Sessions.
      const answersAtOnce = voiceRequest.getMockImplementation()!;
      voiceRequest.mockImplementation(path => path === '/v2/sessions' ? answersSessions.promise : answersAtOnce(path));
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
      const sent = () => socket.sent.map(frame => JSON.parse(frame));
      const asked = () => sent().filter(event => event.type === 'response.create' || event.type === 'response.cancel').map(event => event.type);
      const results = () => sent().flatMap(event => event.item?.type === 'function_call_output' ? [event.item.call_id] : []);
      const before = asked().length;
      const says = async (item: string) => {
        const requests = asked().length;
        emit({ type: 'input_audio_buffer.speech_started', item_id: item, event_id: `${item}_start` });
        emit({ type: 'input_audio_buffer.speech_stopped', item_id: item, event_id: `${item}_end` });
        emit({ type: 'input_audio_buffer.committed', item_id: item, event_id: `${item}_commit` });
        emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: item, event_id: `${item}_text`, transcript: item });
        await vi.waitFor(() => expect(asked().slice(requests)).toEqual(['response.create']));
        emit({ type: 'response.created', event_id: `${item}_created`, response: { id: item, status: 'in_progress' } });
      };
      const ends = (id: string, output: readonly unknown[] = []) =>
        emit({ type: 'response.done', event_id: `${id}_done`, response: { id, status: 'completed', output } });
      const listsSessions = (id: string) => ends(id, [{ type: 'function_call', call_id: `${id}_call`, name: 'action_execute',
        arguments: JSON.stringify({ actionId: 'session.list', input: {} }) }]);
      await says('first');
      listsSessions('first');
      await says('second');
      listsSessions('second');
      await says('something else');
      answersSessions.resolve(undefined);
      await vi.waitFor(() => expect([...results()].sort()).toEqual(['first_call', 'second_call']), { timeout: 20_000 });
      // Everything a result sets off has run: the reply about something else is still open and is left alone.
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(asked().slice(before)).toEqual(['response.create', 'response.create', 'response.create']);
      ends('something else');
      // The service says nothing to a bare request after its own answer, so each names the result it is for.
      for (const [told, requests] of [['one', 4], ['two', 5]] as const) {
        await vi.waitFor(() => expect(asked().slice(before)).toHaveLength(requests));
        expect(asked().at(-1)).toBe('response.create');
        expect(sent().at(-2)).toMatchObject({ item: { role: 'user', content: [{ text: expect.stringContaining('action_execute') }] } });
        emit({ type: 'response.created', event_id: `${told}_created`, response: { id: told, status: 'in_progress' } });
        ends(told);
      }
      await vi.waitFor(() => expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', mode: 'idle' }));
      expect(asked().slice(before)).toHaveLength(5);
    } finally {
      answersSessions.resolve(undefined);
      const lifecycle = getVoiceSessionLifecycleController();
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
    }
  });

  it('gives a tool result nobody heard its own reply, once, behind the answer to newer words', async () => {
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    serveHostedVoiceCalls();
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    const screen = await renderScreen(React.createElement(VoiceSessionRuntime));
    try {
      const lifecycle = getVoiceSessionLifecycleController();
      if (!lifecycle) throw new Error('Expected the mounted Voice lifecycle');
      await act(async () => { await lifecycle.toggle(null); });
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
      const sent = () => socket.sent.map(frame => JSON.parse(frame));
      // What goes out with the request for a reply. Other notes, such as what is shared, come at their own time.
      const goesOut = (from: number) => sent().slice(from).flatMap(event => event.type === 'response.create' ? ['response.create']
        : event.item?.role === 'user' && event.item.content?.[0]?.text?.includes('before you answered it') ? ['the earlier result'] : []);
      const says = async (item: string) => {
        const from = socket.sent.length;
        emit({ type: 'input_audio_buffer.speech_started', item_id: item, event_id: `${item}_start` });
        emit({ type: 'input_audio_buffer.speech_stopped', item_id: item, event_id: `${item}_end` });
        emit({ type: 'input_audio_buffer.committed', item_id: item, event_id: `${item}_commit` });
        emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: item, event_id: `${item}_text`, transcript: item });
        await vi.waitFor(() => expect(goesOut(from).at(-1)).toBe('response.create'));
        emit({ type: 'response.created', event_id: `${item}_created`, response: { id: item, status: 'in_progress' } });
        return goesOut(from);
      };
      const ends = (id: string, output: readonly unknown[] = []) =>
        emit({ type: 'response.done', event_id: `${id}_done`, response: { id, status: 'completed', output } });
      const listsSessions = (id: string) => ends(id, [{ type: 'function_call', call_id: `${id}_call`, name: 'action_execute',
        arguments: JSON.stringify({ actionId: 'session.list', input: {} }) }]);
      const tells = async (id: string) => {
        const from = socket.sent.length;
        listsSessions(id);
        await vi.waitFor(() => expect(goesOut(from).at(-1)).toBe('response.create'), { timeout: 20_000 });
        emit({ type: 'response.created', event_id: `${id}_telling_created`, response: { id: `${id}_telling`, status: 'in_progress' } });
        return goesOut(from);
      };
      expect(await says('first')).toEqual(['response.create']);
      expect(await tells('first')).toEqual(['response.create']);
      // The person goes on before a word of the result was heard.
      expect(await says('something else')).toEqual(['response.create']);
      // The answer takes a tool first, and that result goes before the earlier one.
      expect(await tells('something else')).toEqual(['response.create']);
      const answered = socket.sent.length;
      ends('something else_telling');
      await vi.waitFor(() => expect(goesOut(answered)).toEqual(['the earlier result', 'response.create']));
      emit({ type: 'response.created', event_id: 'earlier_created', response: { id: 'earlier', status: 'in_progress' } });
      ends('earlier');
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(goesOut(answered)).toEqual(['the earlier result', 'response.create']);
      expect(await says('and more')).toEqual(['response.create']);
      // The steps of one request are told together at its end.
      expect(await tells('and more')).toEqual(['response.create']);
      expect(await tells('and more_telling')).toEqual(['response.create']);
      ends('and more_telling_telling');
      expect(await says('thanks')).toEqual(['response.create']);
    } finally {
      const lifecycle = getVoiceSessionLifecycleController();
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
    }
  });

  it('starts on Home without introducing a waiting Session and still reports a new request', async () => {
    const { getVoiceSessionAttemptStartedAt, getVoiceSessionPresentedBinding } = await import('@/voice/session/voiceSessionStore');
    const { useVoiceTargetStore } = await import('@/voice/runtime/voiceTargetStore');
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    serveHostedVoiceCalls();
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    storage.setState(current => ({ settings: { ...current.settings, voice: { ...current.settings.voice,
      privacy: { ...current.settings.voice.privacy, sharePermissionRequests: true, shareSessionSummary: true, shareToolArgs: true },
      ui: { ...current.settings.voice.ui, updates: { ...current.settings.voice.ui.updates, otherSessions: 'summaries' } },
    } } }));
    const address = { serverId: getActiveServerSnapshot().serverId, sessionId: 'earlier-session' };
    const previous = createSessionFixture({ id: address.sessionId, serverId: address.serverId, active: true, encryptionMode: 'plain',
      metadata: { path: '/work', host: 'test', name: 'An earlier Session' } });
    const row = createPlainSessionCurrentProjectionRecordFixture({
      id: previous.id, active: true, metadata: previous.metadata, metadataVersion: previous.metadataVersion,
    });
    const hydrateRequests = async (version: number, requests: NonNullable<NonNullable<typeof previous.agentState>['requests']>) => {
      environment.sessionHttp.replaceSession(address.sessionId, { ...row,
        agentStateVersion: version, agentState: JSON.stringify({ requests }),
      });
      await act(async () => {
        await sync.ensureSessionVisibleForMessageRoute(address.sessionId, {
          serverId: address.serverId, forceRefresh: true, hydrateMessages: false,
        });
      });
      expect(storage.getState().sessions[address.sessionId]?.agentState?.requests).toEqual(requests);
    };
    storage.getState().applySessions([previous]);
    const oldRequest = { tool: 'AskUserQuestion', kind: 'user_action' as const,
      arguments: { questions: [{ question: 'An old question', options: [{ label: 'Continue' }] }] }, createdAt: Date.now() - 10_000 };
    useVoiceTargetStore.getState().setLastFocusedSessionAddress(address);
    const screen = await renderScreen(React.createElement(VoiceSessionRuntime));
    try {
      const lifecycle = getVoiceSessionLifecycleController();
      if (!lifecycle) throw new Error('Expected the mounted Voice lifecycle');
      await act(async () => { await lifecycle.toggle(null); });
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
      expect(getVoiceSessionPresentedBinding()?.targetSessionAddress).toBeNull();
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      await hydrateRequests(previous.agentStateVersion + 1, { waiting: oldRequest });
      const sent = () => socket.sent.join('\n');
      expect(sent()).not.toContain(address.sessionId);
      expect(sent()).not.toContain('An earlier Session');
      expect(sent()).not.toContain('An old question');

      await hydrateRequests(previous.agentStateVersion + 2, { waiting: oldRequest, newRequest: {
        ...oldRequest, createdAt: getVoiceSessionAttemptStartedAt()! + 1,
      } });
      expect(sent()).toContain('newRequest');
    } finally {
      const lifecycle = getVoiceSessionLifecycleController();
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
    }
  });

  it('answers everything the person said when they go on before a reply is heard', async () => {
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    serveHostedVoiceCalls();
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    const screen = await renderScreen(React.createElement(VoiceSessionRuntime));
    try {
      const lifecycle = getVoiceSessionLifecycleController();
      if (!lifecycle) throw new Error('Expected the mounted Voice lifecycle');
      await act(async () => { await lifecycle.toggle(null); });
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
      const asked = () => socket.sent.map(frame => JSON.parse(frame).type).filter(type => type === 'response.create' || type === 'response.cancel');
      const say = (item: string, transcript: string) => {
        emit({ type: 'input_audio_buffer.speech_started', item_id: item, event_id: `${item}_start` });
        emit({ type: 'input_audio_buffer.speech_stopped', item_id: item, event_id: `${item}_end` });
        emit({ type: 'input_audio_buffer.committed', item_id: item, event_id: `${item}_commit` });
        emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: item, event_id: `${item}_text`, transcript });
      };
      const before = asked().length;
      say('first', 'Look at the tests.');
      await vi.waitFor(() => expect(asked().slice(before)).toEqual(['response.create']));
      emit({ type: 'response.created', event_id: 'one', response: { id: 'one', status: 'in_progress' } });
      say('second', 'And fix the red one.');
      // The service makes one reply at a time and refuses a second request while the first is open.
      await vi.waitFor(() => expect(asked().slice(before)).toEqual(['response.create', 'response.cancel', 'response.create']));
      emit({ type: 'response.done', event_id: 'one_done', response: { id: 'one', status: 'cancelled', output: [] } });
      emit({ type: 'response.created', event_id: 'two', response: { id: 'two', status: 'in_progress' } });
      emit({ type: 'response.done', event_id: 'two_done', response: { id: 'two', status: 'completed', output: [] } });
      say('third', 'Thank you.');
      // A finished reply is not taken back.
      await vi.waitFor(() => expect(asked().slice(before + 3)).toEqual(['response.create']));
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected' });
    } finally {
      const lifecycle = getVoiceSessionLifecycleController();
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
    }
  });

  it('updates Hosted Voice when a Computer window is shared and sends its marked picture before a spoken response', async () => {
    const { getRegisteredVoiceVisualFeature, getVoiceSessionAttemptId, getVoiceSessionPresentedBinding } = await import('@/voice/session/voiceSessionStore');
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const { installVoicePictureCanvas } = await import('@/dev/testkit/harness/voicePictureCanvas');
    const raster = await installVoicePictureCanvas();
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    serveHostedVoiceCalls();
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    expect(voice.visual.observationMode).toBe('auto');
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
    const mount = new AbortController();
    const screen = await renderScreen(React.createElement(VoiceSessionRuntime));
    try {
      const lifecycle = getVoiceSessionLifecycleController();
      if (!lifecycle) throw new Error('Expected the mounted Voice lifecycle');
      await act(async () => { await lifecycle.toggle(null); });
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
      const sent = () => socket.sent.map(frame => JSON.parse(frame));
      expect(sent().find(event => event.type === 'session.update')?.session.tools).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'action_execute' })]),
      );
      const feature = await getRegisteredVoiceVisualFeature(getVoiceSessionAttemptId());
      const accountLifetime = captureActiveServerAccountScopeLifetime();
      if (!feature?.available || !accountLifetime) throw new Error('Expected the mounted visual attempt');
      const source = { machineId: 'machine', provider: 'cua' as const,
        target: { kind: 'window', displayId: ':1', windowId: 7, pid: 3 } as const };
      const share = (access: 'see' | 'use') => feature.reviewComputerShare({
        source, access, processingDestination: 'Happier Voice',
      }, { sourceId: 'shared-window', accountLifetime, signal: mount.signal }).share();
      const contextUpdates = () => sent().flatMap(event => event.item?.role === 'system'
        ? event.item.content.map((part: { text: string }) => part.text) : []);
      // Only the shared-source updates; the large initial context makes a failing diff too slow to settle.
      const computerUpdates = () => contextUpdates()
        .filter(text => /^(\[Context update\]\n)?(A Computer (window|display) is shared|A Browser tab is shared|Nothing is shared)/.test(text));
      // A call that starts with nothing shared says so, or a clip that never was is left out of a message without a word.
      await vi.waitFor(() => expect(computerUpdates()).toEqual([expect.stringMatching(/Nothing is shared.*recording/)]));
      await share('see');
      await vi.waitFor(() => expect(computerUpdates()).toEqual(expect.arrayContaining([
        expect.stringMatching(/Computer window.*see.*computer.capture/i),
      ])));
      const binding = await share('use');
      if (!('marks' in binding)) throw new Error('Expected the shared window');
      await vi.waitFor(() => expect(computerUpdates()).toEqual(expect.arrayContaining([
        expect.stringMatching(/Computer window.*use.*computer.input/i),
      ])));
      const image = { width: 120, height: 80, scale: 1 };
      const picture = { id: 'held-frame', image, uri: raster.noise(image.width, image.height) };
      binding.marks.present(picture);
      const marks = [
        { id: 'step', kind: 'step', size: 's', color: 'red', at: { x: 90, y: 58 }, note: 'Visible note' },
        { id: 'covered-step', kind: 'step', size: 's', color: 'red', at: { x: 20, y: 23 }, note: 'Hidden step note' },
        { id: 'covered-text', kind: 'text', size: 's', color: 'red', at: { x: 12, y: 15 }, text: 'Hidden label' },
        { id: 'around', kind: 'rectangle', size: 's', color: 'red', rect: { x: 9, y: 11, width: 90, height: 55 } },
        { id: 'covered', kind: 'blur', size: 's', rect: { x: 10, y: 12, width: 45, height: 26 } },
      ] satisfies ImageMarksDocumentV1['marks'];
      binding.marks.update(picture, 'person', marks);
      const expectCover = (uri: string, origin = { x: 0, y: 0 }) => {
        for (const [x, y] of [[10, 12], [54, 37]] as const) {
          expect(raster.pixel(uri, x - origin.x, y - origin.y)).toEqual([0, 0, 0, 255]);
        }
        expect(raster.pixel(uri, 80 - origin.x, 62 - origin.y)).toEqual(raster.pixel(picture.uri, 80, 62));
      };
      const start = sent().length;
      // Keep preparation in flight while the second utterance is admitted by the audio and transcript owners.
      const firstDecodeStarted = createDeferred<void>();
      const finishFirstDecode = createDeferred<void>();
      const finishSecondDecode = createDeferred<void>();
      const setImageSource = Object.getOwnPropertyDescriptor(Image.prototype, 'src')!.set!;
      const decode = vi.spyOn(Image.prototype, 'src', 'set')
        .mockImplementationOnce(function (this: HTMLImageElement, uri: string) {
          firstDecodeStarted.resolve();
          void finishFirstDecode.promise.then(() => setImageSource.call(this, uri));
        })
        .mockImplementationOnce(function (this: HTMLImageElement, uri: string) {
          void finishSecondDecode.promise.then(() => setImageSource.call(this, uri));
        });
      try {
        emit({ type: 'input_audio_buffer.speech_started', item_id: 'first-words', event_id: 'first_start' });
        emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'first-words', event_id: 'first_end' });
        emit({ type: 'input_audio_buffer.committed', item_id: 'first-words', event_id: 'first_commit' });
        emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'first-words',
          event_id: 'first_transcript', transcript: 'Look at this window.' });
        await firstDecodeStarted.promise;
        expect(sent()).toHaveLength(start);
        emit({ type: 'input_audio_buffer.speech_started', item_id: 'spoken', event_id: 'speech_start' });
        emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'spoken', event_id: 'speech_end' });
        emit({ type: 'input_audio_buffer.committed', item_id: 'spoken', event_id: 'commit' });
        emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'spoken',
          event_id: 'transcript', transcript: 'What did I mark?' });
        const conversation = getVoiceSessionPresentedBinding();
        if (!conversation) throw new Error('Expected the Hosted Voice transcript');
        await waitForTestEvent(storage.subscribe, () => expect(
          readCanonicalVoiceTranscriptSnapshot(conversation.conversationSessionId),
        ).toContainEqual(expect.objectContaining({ role: 'user', text: 'What did I mark?' })));
        expect(sent()).toHaveLength(start);
      } finally {
        finishFirstDecode.resolve();
        finishSecondDecode.resolve();
        decode.mockRestore();
      }
      await vi.waitFor(() => expect(sent().slice(start).map(event => event.type)).toEqual([
        'conversation.item.create', 'response.create',
      ]));
      // Spoken words are answered aloud, also when a shared picture goes with them.
      expect(sent().at(-1)).toEqual({ type: 'response.create' });
      const parts = sent()[start]?.item.content;
      expect(parts).toEqual([
        { type: 'input_image', image_url: expect.stringMatching(/^data:image\/png;base64,/) },
        // The model clicks on the picture it is shown, so it needs that picture's own capture.
        { type: 'input_text', text: '[captureId of preceding image] held-frame' },
        { type: 'input_text', text: expect.stringContaining('"id":"step"') },
      ]);
      expectCover(parts[0].image_url);
      expect(parts[2].text).toContain('Visible note');
      expect(parts[2].text).toContain('"id":"around"');
      expect(parts[2].text).not.toMatch(/covered|Hidden/i);
      emit({ type: 'response.created', event_id: 'started', response: { id: 'reply', status: 'in_progress' } });
      emit({ type: 'response.done', event_id: 'finished', response: { id: 'reply', status: 'completed', output: [] } });
      // The marks belonged to that question. What the person covered stays covered.
      await vi.waitFor(() => expect(binding.marks.read()?.person.marks.map(mark => mark.id)).toEqual(['covered']));
      const followUp = sent().length;
      emit({ type: 'input_audio_buffer.speech_started', item_id: 'spoken-again', event_id: 'next-start' });
      emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'spoken-again', event_id: 'next-end' });
      emit({ type: 'input_audio_buffer.committed', item_id: 'spoken-again', event_id: 'next-commit' });
      emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'spoken-again',
        event_id: 'next-transcript', transcript: 'And now?' });
      await vi.waitFor(() => expect(sent().slice(followUp).map(event => event.type)).toEqual([
        'conversation.item.create', 'response.create',
      ]));
      const [followUpPicture, ...followUpText] = sent()[followUp]!.item.content;
      expect(followUpText).toEqual([{ type: 'input_text', text: '[captureId of preceding image] held-frame' }]);
      expectCover(followUpPicture.image_url);
      emit({ type: 'response.created', event_id: 'followed', response: { id: 'follow-up', status: 'in_progress' } });
      emit({ type: 'response.done', event_id: 'followed_done', response: { id: 'follow-up', status: 'completed', output: [] } });

      binding.marks.update(picture, 'person', marks);
      // Exercise the held source's existing crop path. The current held palette has the crop tool disabled.
      const crop = { x: 8, y: 10, width: 100, height: 60 };
      Object.assign(binding.marks.read()!.person, { crop });
      const cropped = sent().length;
      emit({ type: 'input_audio_buffer.speech_started', item_id: 'cropped', event_id: 'crop_start' });
      emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'cropped', event_id: 'crop_end' });
      emit({ type: 'input_audio_buffer.committed', item_id: 'cropped', event_id: 'crop_commit' });
      emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'cropped',
        event_id: 'crop_transcript', transcript: 'And in this part?' });
      await vi.waitFor(() => expect(sent().slice(cropped).map(event => event.type)).toEqual([
        'conversation.item.create', 'response.create',
      ]));
      const [croppedImage, ...croppedText] = sent()[cropped]!.item.content;
      expect(raster.size(croppedImage.image_url)).toEqual({ width: crop.width, height: crop.height });
      expectCover(croppedImage.image_url, crop);
      // Marks address the whole picture, so none goes with a part of it.
      expect(croppedText).toEqual([]);
      emit({ type: 'response.created', event_id: 'crop_answer', response: { id: 'crop-reply', status: 'in_progress' } });
      emit({ type: 'response.done', event_id: 'crop_done', response: { id: 'crop-reply', status: 'completed', output: [] } });
      await vi.waitFor(() => expect(binding.marks.read()?.person.marks.map(mark => mark.id)).toEqual(['covered']));

      // An ordinary window is far larger than one message to the service.
      const full = { width: 1920, height: 1080 };
      feature.presentComputerCapture(binding, { ok: true, result: { status: 'captured', sourceId: 'shared-window', target: source.target,
        provider: 'cua', captureId: 'full-window', geometry: { captureWidth: full.width, captureHeight: full.height,
          nativeWidth: full.width, nativeHeight: full.height, scaleX: 1, scaleY: 1, originX: 0, originY: 0, crop: { x: 0, y: 0, ...full } },
        frame: { mimeType: 'image/png', base64: raster.noise(full.width, full.height).split(',')[1] } } });
      const wide = binding.marks.read()?.picture;
      if (!wide) throw new Error('Expected the captured window');
      binding.marks.update(wide, 'person', [
        { id: 'far', kind: 'step', size: 'm', color: 'red', at: { x: 1800, y: 1000 } },
        { id: 'hidden', kind: 'blur', size: 's', rect: { x: 0, y: 0, width: 960, height: 540 } },
      ]);
      // A person's picture and a tool's picture travel in one request beside the instructions, tools and words.
      const expectSmallPicture = (uri: string, mimeType: string) => {
        const [format, base64] = uri.split(';base64,');
        expect(format).toBe(`data:${mimeType}`);
        expect(base64!.length).toBeLessThanOrEqual(VOICE_WEBRTC_LIMITS.outboundControlBytes / 3);
        const { width, height } = raster.size(uri);
        expect(width / height).toBeCloseTo(full.width / full.height, 1);
        const [red, green, blue] = raster.pixel(uri, 0, 0)!; // The covered corner.
        expect(Math.max(red!, green!, blue!)).toBeLessThan(16);
      };
      const large = sent().length;
      emit({ type: 'input_audio_buffer.speech_started', item_id: 'large', event_id: 'large_start' });
      emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'large', event_id: 'large_end' });
      emit({ type: 'input_audio_buffer.committed', item_id: 'large', event_id: 'large_commit' });
      emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'large',
        event_id: 'large_transcript', transcript: 'What is in the corner?' });
      await vi.waitFor(() => expect(sent().slice(large).map(event => event.type)).toEqual([
        'conversation.item.create', 'response.create',
      ]), { timeout: 20_000 });
      const [picture1080, capture1080, marks1080] = sent()[large]!.item.content;
      expectSmallPicture(picture1080.image_url, 'image/webp');
      // The capture keeps the real window's own pixels; its marks are in thousandths of it, as Voice points and presses.
      expect(capture1080.text).toBe('[captureId of preceding image] full-window');
      expect(marks1080.text).toContain('"coordinateSpace":"normalized_1000"');
      expect(marks1080.text).toContain('"at":{"x":938,"y":926}');

      raster.encodesWebp = false; // WebKit cannot encode WebP.
      // While Voice makes a reply or runs a step for it, the call says that it works instead of only "Connected".
      await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('idle'));
      emit({ type: 'response.created', event_id: 'looking', response: { id: 'look', status: 'in_progress' } });
      await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('thinking'));
      emit({ type: 'response.done', event_id: 'looked', response: { id: 'look', status: 'completed', output: [{
        type: 'function_call', call_id: 'look-again', name: 'action_execute',
        arguments: JSON.stringify({ actionId: 'computer.capture', input: {} }),
      }] } });
      const toolResult = () => sent().find(event => event.item?.call_id === 'look-again')?.item;
      await vi.waitFor(() => expect(toolResult()).toBeDefined(), { timeout: 20_000 });
      expect(JSON.parse(toolResult().output)).toMatchObject({ ok: true, result: { captureId: 'full-window' } });
      expectSmallPicture(toolResult().image.image_url, 'image/jpeg');
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', mode: 'thinking' });
      emit({ type: 'response.created', event_id: 'saying', response: { id: 'said', status: 'in_progress' } });
      emit({ type: 'response.done', event_id: 'said_done', response: { id: 'said', status: 'completed', output: [] } });
      await vi.waitFor(() => expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', mode: 'idle' }));
      binding.release();
      await vi.waitFor(() => expect(computerUpdates().at(-1)).toMatch(/nothing is shared/i));

      const row = { key: 'form', browserSessionId: 'browser', viewId: 'view', navigationGeneration: 0,
        url: 'https://form.example.test/', title: 'Form', platform: 'web' as const };
      const shareTab = (access: 'see' | 'use') => feature.mountVoiceBrowserPicker({ machineId: 'machine', accountLifetime,
        processingDestination: 'Happier Voice', listViews: () => [row], readView: () => row,
      }, mount.signal)?.disclose({ key: 'form', access })?.share();
      expect(shareTab('see')).toBe(true);
      await vi.waitFor(() => expect(computerUpdates().at(-1)).toMatch(/Browser tab.*see mode.*semanticSnapshot/i));
      expect(computerUpdates().at(-1)).toContain('unless the person allowed that Action');
      expect(shareTab('use')).toBe(true);
      await vi.waitFor(() => expect(computerUpdates().at(-1)).toMatch(/Browser tab.*use mode.*setValue.*reviewedClick/i));
      feature.stopSharing(feature.readVoiceVisualSelection(getVoiceSessionAttemptId())!);
      await vi.waitFor(() => expect(computerUpdates().at(-1)).toMatch(/nothing is shared/i));
    } finally {
      mount.abort();
      const lifecycle = getVoiceSessionLifecycleController();
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('sends an unchanged Browser drawing once across typed and spoken Hosted Voice turns', async () => {
    const { getRegisteredVoiceVisualFeature, getVoiceSessionAttemptId, getVoiceSessionPresentedBinding } = await import('@/voice/session/voiceSessionStore');
    const { sendVoiceSessionComposerText } = await import('@/voice/binding/sendVoiceSessionComposerText');
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const { installImageAnnotationCanvasBoundary } = await import('@/dev/testkit/mocks/imageAnnotationCanvas');
    const { applyBrowserControlEvent, createBrowserControlState } = await import('@/sync/domains/browser/control');
    const { buildBrowserAdapterCapabilities } = await import('@/sync/domains/browser/adapters/capabilities');
    const { registerBrowserRuntimeControlAdapter } = await import('@/sync/domains/browser/actions/runtimeControlRegistry');
    const { registerBrowserContextAnnotationAdapter } = await import('@/sync/domains/browser/context/runtimeAnnotationRegistry');
    const { createBrowserContextAnnotationAdapter } = await import('@/sync/domains/browser/context/annotationAdapter');
    const { startBrowserAnnotationDraft } = await import('@/sync/domains/browser/context/annotationDraft');
    const { createBrowserContextState } = await import('@/sync/domains/browser/context/state');
    installImageAnnotationCanvasBoundary();
    const browser = installVoiceWebRtcBrowserBoundary({
      createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext,
    });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    serveHostedVoiceCalls();
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID,
      visual: { ...voice.visual, observationMode: 'live_watch' } });
    const surface = new AbortController();
    const screen = await renderScreen(React.createElement(VoiceSessionRuntime));
    const lifecycle = getVoiceSessionLifecycleController();
    let stopControl: (() => void) | undefined;
    let stopAnnotation: (() => void) | undefined;
    try {
      if (!lifecycle) throw new Error('Expected the mounted Voice lifecycle');
      await act(async () => { await lifecycle.toggle(null); });
      const binding = getVoiceSessionPresentedBinding();
      const feature = await getRegisteredVoiceVisualFeature(getVoiceSessionAttemptId());
      const accountLifetime = captureActiveServerAccountScopeLifetime();
      if (!feature?.available || !accountLifetime || !binding) throw new Error('Expected the mounted visual attempt');
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
      const sent = () => socket.sent.map(frame => JSON.parse(frame));
      const pictures = () => sent().flatMap(event => event.item?.role === 'user'
        ? event.item.content.filter((part: { type: string }) => part.type === 'input_image') : []);
      const row = { key: 'tab', browserSessionId: 'browser', viewId: 'tab', navigationGeneration: 3,
        url: 'https://form.example.test/', title: 'Form', platform: 'web' as const };
      const { browserSessionId, viewId, navigationGeneration } = row;
      const opened = applyBrowserControlEvent(createBrowserControlState(), {
        kind: 'sessionCreated', eventId: 'created', browserSessionId, profileId: 'profile', occurredAt: 1,
      });
      const state = applyBrowserControlEvent(opened, {
        kind: 'viewOpened', eventId: 'opened', browserSessionId, viewId, navigationGeneration, occurredAt: 2,
        target: { kind: 'externalUrl', targetId: 'form', url: row.url }, platform: row.platform,
        adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface', adapterCapabilities: buildBrowserAdapterCapabilities({
          adapterKind: 'chromiumSidecar', supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'],
        }),
      });
      stopControl = registerBrowserRuntimeControlAdapter({ browserSessionId, managedAutomationMachineId: 'machine',
        control: { readState: () => state, applyDispatchResult: () => {}, accountLifetime } });
      const image = { width: 120, height: 80, scale: 1 };
      let context = startBrowserAnnotationDraft(createBrowserContextState(), { browserSessionId, viewId, navigationGeneration,
        source: { ...image, uri: 'data:image/png;base64,AQID' }, nowMs: 3,
        capture: { mediaId: 'picture', mediaKind: 'image', width: image.width, height: image.height, sizeBytes: 1 },
      });
      const annotation = createBrowserContextAnnotationAdapter({
        resolveBinding: () => ({ state: context, view: state.viewsById[viewId], browserContextEnabled: true,
          contextCapabilities: { enabled: true, available: true, supportedContextKinds: ['browserAnnotation'],
            supportedAdapterKinds: ['chromiumSidecar'], screenshot: { supported: true, requiresAttachmentUploads: true },
            text: { maxSelectionChars: 20, maxSummaryChars: 20 }, disabledReasons: [], policyDeniedReasons: [] } }),
        onStateChange: next => { context = next; },
      });
      stopAnnotation = registerBrowserContextAnnotationAdapter({ browserSessionId, viewId, scope: accountLifetime.scope, adapter: annotation });
      expect(feature.mountVoiceBrowserPicker({ machineId: 'machine', accountLifetime, processingDestination: 'Happier Voice',
        listViews: () => [row], readView: () => row,
      }, surface.signal)?.disclose({ key: row.key, access: 'see' })?.share()).toBe(true);
      const mark = async (id: string, x: number) => await annotation.applyOperations?.({ operations: [{
        kind: 'mark.add', mark: { id, kind: 'rectangle', rect: { x, y: 13, width: 24, height: 20 }, color: 'red', size: 's' },
      }] });
      const type = (text: string) => sendVoiceSessionComposerText({
        conversationSessionId: binding.conversationSessionId, text, getAdapter: id => getVoiceAdapterRegistry().get(id),
        visualObservation: { accountScope: accountLifetime.scope, label: 'Shared Browser' },
        pendingPort: {
          enqueuePendingMessage: async ({ localId }) => ({ localId, accepted: true, externalHandoffClaimed: true }),
          markPendingDeliveryHandled: async () => {},
          blockPendingDelivery: async () => {},
        },
      });
      const say = async (id: string, transcript: string) => {
        const start = sent().length;
        emit({ type: 'input_audio_buffer.speech_started', item_id: id, event_id: id + '-start' });
        emit({ type: 'input_audio_buffer.speech_stopped', item_id: id, event_id: id + '-stop' });
        emit({ type: 'input_audio_buffer.committed', item_id: id, event_id: id + '-commit' });
        emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, event_id: id + '-words', transcript });
        await vi.waitFor(() => expect(sent().slice(start).some(event => event.type === 'response.create')).toBe(true));
      };
      const endReply = async (id: string) => {
        emit({ type: 'response.created', event_id: id + '-responding', response: { id, status: 'in_progress' } });
        emit({ type: 'response.done', event_id: id + '-finished', response: { id, status: 'completed', output: [] } });
        await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('idle'));
      };

      expect(await mark('first', 10)).toBe(true);
      const send = socket.send.bind(socket);
      let rejectPicture = true;
      vi.spyOn(socket, 'send').mockImplementation(frame => {
        if (rejectPicture && JSON.parse(frame).item?.role === 'user') {
          rejectPicture = false;
          throw new Error('test transport refused the input');
        }
        send(frame);
      });
      await expect(type('First attempt')).resolves.toMatchObject({ ok: true, disposition: 'ambiguous' });
      expect(pictures()).toHaveLength(0);
      await expect(type('What did I draw around?')).resolves.toMatchObject({ ok: true, disposition: 'settled' });
      expect(pictures()).toHaveLength(1);
      await endReply('first');
      await expect(type('Where is it?')).resolves.toMatchObject({ ok: true, disposition: 'settled' });
      expect(pictures()).toHaveLength(1);
      await endReply('second');
      await say('third', 'Give me its name.');
      expect(pictures()).toHaveLength(1);
      await endReply('third');
      await mark('second', 50);
      await say('fourth', 'And what is this?');
      expect(pictures()).toHaveLength(2);
      await endReply('fourth');
      await expect(type('Tell me more about it.')).resolves.toMatchObject({ ok: true, disposition: 'settled' });
      expect(pictures()).toHaveLength(2);
    } finally {
      stopAnnotation?.();
      stopControl?.();
      surface.abort();
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('fills a silence of 1.5 s with a soft sound, without a new one for each tool, and none for an answer or over words', async () => {
    const context = new TestVoiceAudioContext();
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => context as unknown as AudioContext });
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    const sounds: Array<{ stopped: boolean }> = [];
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('Audio', class {
      stopped = false;
      async play() { sounds.push(this); }
      pause() { this.stopped = true; }
    });
    serveHostedVoiceCalls();
    await environment.configureVoice({
      ...acceptHostedVoiceProcessing(voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1)),
      providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID,
      audibleWaitingCue: true,
    });
    const screen = await renderScreen(React.createElement(VoiceSessionRuntime));
    const lifecycle = getVoiceSessionLifecycleController();
    try {
      if (!lifecycle) throw new Error('Expected the mounted Voice lifecycle');
      await act(async () => { await lifecycle.toggle(null); });
      const socket = XaiVoiceWebSocket.instances.at(-1)!;
      const emit = (event: Readonly<Record<string, unknown>>) => socket.emit('message', { data: JSON.stringify(event) });
      const sent = () => socket.sent.map(frame => JSON.parse(frame));
      const personSays = async (id: string) => {
        const start = sent().length;
        emit({ type: 'input_audio_buffer.speech_started', item_id: id, event_id: `${id}_start` });
        emit({ type: 'input_audio_buffer.speech_stopped', item_id: id, event_id: `${id}_end` });
        emit({ type: 'input_audio_buffer.committed', item_id: id, event_id: `${id}_commit` });
        emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, event_id: `${id}_text`, transcript: 'Look it up.' });
        await vi.waitFor(() => expect(sent().slice(start).map(event => event.type)).toContain('response.create'));
      };
      const begins = (id: string) => emit({ type: 'response.created', event_id: `${id}_created`, response: { id, status: 'in_progress' } });
      const speaks = async (id: string) => {
        emit({ type: 'response.output_audio.delta', event_id: `${id}_audio`, response_id: id, item_id: `${id}_words`,
          delta: Buffer.from(new Int16Array(2_400).fill(8_000).buffer).toString('base64') });
        await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
      };
      const isHeard = async (mode: string) => await vi.waitFor(() => {
        for (const source of context.sources) source.onended?.();
        expect(getVoiceSessionSnapshot().mode).toBe(mode);
      });
      const ends = (id: string, output: readonly unknown[] = []) =>
        emit({ type: 'response.done', event_id: `${id}_done`, response: { id, status: 'completed', output } });
      const usesTool = async (id: string) => {
        ends(id, [{ type: 'function_call', call_id: `${id}_call`, name: 'searchActionSpecs', arguments: JSON.stringify({ query: 'sessions' }) }]);
        await vi.waitFor(() => expect(sent().some(event => event.item?.call_id === `${id}_call`)).toBe(true), { timeout: 20_000 });
      };

      await personSays('question');
      begins('answer');
      await speaks('answer');
      ends('answer');
      await isHeard('idle');
      expect(sounds).toHaveLength(0);

      // Two steps in the same silence are one wait.
      const stoppedAt = Date.now();
      await personSays('request');
      begins('first');
      await usesTool('first');
      begins('second');
      await usesTool('second');
      await vi.waitFor(() => expect(sounds).toHaveLength(1), { timeout: 5_000 });
      expect(Date.now() - stoppedAt).toBeGreaterThanOrEqual(1_400);
      begins('told');
      await usesTool('told');
      begins('said');
      expect(sounds).toHaveLength(1);
      await speaks('said');
      expect(sounds[0]!.stopped).toBe(true);
      // It has said something: the work after it stays quiet.
      await usesTool('said');
      await isHeard('thinking');
      expect(getVoiceSessionSnapshot().silentSince).toBeUndefined();
      begins('done');
      await speaks('done');
      ends('done');
      await isHeard('idle');

      await personSays('another');
      begins('third');
      await usesTool('third');
      await vi.waitFor(() => expect(sounds).toHaveLength(2), { timeout: 8_000 });
      emit({ type: 'input_audio_buffer.speech_started', item_id: 'interruption', event_id: 'interruption_start' });
      await vi.waitFor(() => expect(sounds[1]!.stopped).toBe(true));
      expect(getVoiceSessionSnapshot().silentSince).toBeUndefined();
    } finally {
      await screen.unmount();
      await lifecycle?.dispose();
      setVoiceSessionLifecycleController(null);
      capture.mockRestore();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('resumes the same depleted Hosted Voice conversation after its Pack receipt settles', async () => {
    const { TestVoiceAudioContext } = await import('@/dev/testkit/harness/voiceWebRtcHarness');
    const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
    const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
    const { Modal } = await import('@/modal');
    const { HappierVoiceMinutesSheet } = await import('@/voice/minutes/HappierVoiceMinutesSheet');
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    const { refreshHostedVoiceBalance } = await import('@/sync/domains/voice/hostedVoiceBalanceResource');
    const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
    const { getVoiceSessionPresentedAttemptId, getVoiceSessionPresentedBinding } = await import('@/voice/session/voiceSessionStore');
    const { t } = await import('@/text');
    const externalBrowser = await import('@/utils/url/openExternalUrl');
    const checkoutId = '9e6d11a5-a9e1-4f2c-8d55-300a20f21746';
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    const openCheckout = vi.spyOn(externalBrowser, 'openExternalUrl').mockResolvedValue(true);
    const capture = vi.spyOn(realtimeMicSession, 'createRealtimeMicSession').mockImplementation(browser.createMicSession);
    const person = createModalModuleMock({ confirmResult: true });
    const show = vi.spyOn(Modal, 'show').mockImplementation(person.spies.show);
    const confirm = vi.spyOn(Modal, 'confirm').mockImplementation(person.spies.confirm);
    vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
    let remainingSeconds = 55;
    let lease = 0;
    const limits = { sessionRetentionDays: null, subagentRetentionDays: null, toolOutputRetentionDays: null,
      pinnedSessions: null, artifactStorageBytes: null };
    voiceRequest.mockImplementation(path => {
      switch (path) {
        case '/v1/features':
        case '/v1/features/authenticated':
          return Response.json({ features: { voice: { enabled: true, happierVoice: { enabled: true } },
            plans: { enabled: true, paid: { enabled: true } } }, capabilities: {} });
        case '/v1/voice/token':
          if (remainingSeconds === 0) return Response.json({ allowed: false, reason: 'voice_balance_depleted' }, { status: 403 });
          lease += 1;
          return Response.json({ allowed: true, token: `hosted-token-${lease}`, leaseId: `hosted-lease-${lease}`,
            bindingNonce: `hosted-binding-${lease}`, expiresAtMs: Date.now() + 55_000,
            endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' });
        case '/v1/voice/session/complete':
          remainingSeconds = Math.max(0, remainingSeconds - 55);
          return Response.json({ ok: true });
        case '/v1/voice/session/release':
          return Response.json({ ok: true });
        case '/v1/voice/balance':
          return Response.json({ remainingSeconds, monthlyIncludedSeconds: 60, packRemainingSeconds: remainingSeconds > 55 ? remainingSeconds : 0,
            resetsAt: '2027-01-01T00:00:00.000Z', planId: null, status: remainingSeconds === 0 ? 'depleted' : 'ready',
            canPurchaseTopUp: true, packOffers: [{ minutes: 60, amountMinor: 300, currency: 'USD' }] });
        case '/v1/billing/checkout':
          return Response.json({ url: 'https://polar.example.test/checkout/voice', checkoutId });
        case '/v1/account/plan':
          return Response.json({ plan: null, limits, usage: { pinnedSessions: 0, artifactStorageBytes: null },
            supporter: { active: false, since: null, number: null, recurringSince: null }, supporterRing: false,
            offers: { baseLimits: limits, graceDays: 0, plans: [], teams: null, supporter: null, portalUrl: null, billingReference: 'account' } });
        case '/v1/billing/refresh':
          remainingSeconds = 3600;
          return Response.json({ ok: true, checkoutReceipt: { status: 'settled', purchasedMinutes: 60 } });
      }
    });
    resetServerFeaturesClientForTests();
    const providerId = openAiEntry().providerId;
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    const provider = voice.providers[providerId]!;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers, [providerId]: {
      ...provider, config: { ...provider.config as Readonly<Record<string, unknown>>, billingMode: 'happier' },
    } } });
    function Dock() {
      const model = useVoiceSurfaceModel({ variant: 'sidebar', sessionId: null });
      return model ? React.createElement(VoiceGlance, { model, presentation: 'companion' }) : null;
    }
    const runtime = await renderScreen(React.createElement(VoiceSessionRuntime));
    let dock: Awaited<ReturnType<typeof renderScreen>> | null = null;
    let sheet: Awaited<ReturnType<typeof renderScreen>> | null = null;
    const button = (screen: Awaited<ReturnType<typeof renderScreen>>, testID: string) =>
      screen.findAllByTestId(testID).find(node => typeof node.props.onPress === 'function');
    async function press(testID: string) {
      if (!sheet) throw new Error('The minutes sheet is not mounted');
      const target = button(sheet, testID);
      if (!target) throw new Error(`The minutes sheet did not show ${testID}`);
      await act(async () => { await target.props.onPress(); });
    }
    try {
      await act(async () => { await getVoiceSessionLifecycleController()?.toggle(null); });
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
      const originalAttempt = getVoiceSessionPresentedAttemptId();
      const originalBinding = getVoiceSessionPresentedBinding();
      expect(originalBinding?.conversationSessionAddress).toEqual({ serverId: getActiveServerSnapshot().serverId,
        sessionId: environment.historySessionId });
      await act(async () => {
        const socket = XaiVoiceWebSocket.instances.at(-1)!;
        socket.emit('message', { data: JSON.stringify({ type: 'session.created', event_id: 'accepted', session: { id: 'sess_hosted' } }) });
        socket.emit('close', { code: 4001, reason: 'voice_balance_depleted' });
        await vi.waitFor(() => expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'error', errorCode: 'voice_balance_depleted' }));
      });
      expect(getVoiceSessionPresentedAttemptId()).toBe(originalAttempt);
      dock = await renderScreen(React.createElement(Dock));
      await act(async () => { await refreshHostedVoiceBalance(); });
      const addMinutes = button(dock, 'voice-glance-add-minutes');
      if (!addMinutes) throw new Error(`The stopped dock did not offer minutes: ${dock.getTextContent()}`);
      await act(async () => { addMinutes.props.onPress(); });
      const sheetConfig = show.mock.calls.map(([config]) => config).find(config => config.component === HappierVoiceMinutesSheet);
      expect(sheetConfig?.props).toMatchObject({ onResume: expect.any(Function) });
      if (!sheetConfig) throw new Error('The stopped dock did not open the minutes sheet');
      await dock.unmount();
      dock = null;
      const onClose = vi.fn();
      sheet = await renderScreen(React.createElement(sheetConfig.component, { ...sheetConfig.props, onClose }));
      await vi.waitFor(() => expect(button(sheet!, 'voice-minutes-pay')).toBeDefined());
      await press('voice-minutes-pay');
      expect(openCheckout).toHaveBeenCalledWith('https://polar.example.test/checkout/voice');
      await vi.waitFor(() => expect(button(sheet!, 'voice-minutes-check-again')).toBeDefined());
      await press('voice-minutes-check-again');
      expect(sheet.getTextContent()).toContain(t('voicePresence.resumeConversation'));
      voiceRequest.mockClear();
      await press('voice-minutes-finish');
      expect(onClose).toHaveBeenCalled();
      await vi.waitFor(() => expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected' }));
      expect(getVoiceSessionPresentedAttemptId()).not.toBe(originalAttempt);
      expect(getVoiceSessionPresentedBinding()).toMatchObject({
        conversationSessionAddress: originalBinding!.conversationSessionAddress, targetSessionAddress: originalBinding!.targetSessionAddress,
      });
      expect(lease).toBe(2);
      expect(voiceRequest).not.toHaveBeenCalledWith('/v2/sessions/lookup-by-tags');
    } finally {
      await sheet?.unmount();
      await dock?.unmount();
      await runtime.unmount();
      show.mockRestore();
      confirm.mockRestore();
      openCheckout.mockRestore();
      capture.mockRestore();
      browser.restore();
    }
  });

  it.each([
    { completionStatus: 200, code: HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE, copy: 'errors.voiceServiceUnavailable' },
    { completionStatus: 200, code: 'voice_tts_provider_payment_required', copy: 'settingsVoice.local.machineErrors.hosted_out_of_credit' },
    { completionStatus: 503, code: 'voice_tts_provider_configuration_invalid', copy: 'voice.readiness.hosted_voice_unconfigured' },
    { completionStatus: 200, code: 'voice_audio_buffer_limit', copy: 'settingsVoice.local.machineErrors.audio_buffer_limit' },
  ] as const)('shows $code in the mounted Voice dock after completion HTTP $completionStatus', async ({ completionStatus, code, copy }) => {
    const { TestVoiceAudioContext } = await import('@/dev/testkit/harness/voiceWebRtcHarness');
    const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
    const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
    const { t } = await import('@/text');
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
    const mint = vi.fn(() => Response.json({ allowed: true, token: 'hosted-test-token',
      leaseId: 'hosted-test-lease', bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 55_000,
      endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' }));
    const complete = vi.fn(() => Response.json({ ok: completionStatus === 200 }, { status: completionStatus }));
    voiceRequest.mockImplementation(path => {
      if (path === '/v1/voice/token') return mint();
      if (path === '/v1/voice/session/complete') return complete();
      if (path === '/v1/voice/session/release') return Response.json({ ok: true });
    });
    const providerId = openAiEntry().providerId;
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    const provider = voice.providers[providerId]!;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers, [providerId]: {
      ...provider, config: { ...provider.config as Readonly<Record<string, unknown>>, billingMode: 'happier' },
    } } });
    const composed = await environment.createRuntime(browser);
    const lifecycle = createVoiceSessionLifecycleController({ getRegistry: getVoiceAdapterRegistry });
    lifecycle.setConfiguredProviderId(HAPPIER_HOSTED_VOICE_PROVIDER_ID);
    setVoiceSessionLifecycleController(lifecycle);
    const unsubscribe = lifecycle.subscribe(() => setVoiceSessionSnapshot(lifecycle.getSnapshot()));
    function Dock() {
      const model = useVoiceSurfaceModel({ variant: 'sidebar', sessionId: null });
      return model ? React.createElement(VoiceGlance, { model, presentation: 'companion' }) : null;
    }
    const dock = await renderScreen(React.createElement(Dock));
    const speech = vi.spyOn(await import('expo-speech'), 'speak')
      .mockImplementation((_text, options) => { options?.onDone?.(); });
    try {
      await act(async () => { await lifecycle.toggle(null); });
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected', hostedLeaseWarningMinutes: 1 });

      await act(async () => {
        const socket = XaiVoiceWebSocket.instances.at(-1)!;
        socket.emit('message', { data: JSON.stringify({ type: 'session.created', event_id: 'accepted', session: { id: 'sess_hosted' } }) });
        if (code === 'voice_audio_buffer_limit') {
          socket.emit('message', { data: JSON.stringify({ type: 'error', event_id: 'bridge-stop', error: { code } }) });
        }
        // A terminal control frame can be discarded when the SDK immediately reports the remote close.
        socket.emit('close', { code: 1008, reason: code });
        await vi.waitFor(() => expect(getVoiceSessionSnapshot()).toMatchObject({
          status: 'error', errorCode: code, errorMessage: code, errorRecoveryAction: 'none',
        }));
      });
      if (code === HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE) {
        await vi.waitFor(() => expect(speech).toHaveBeenCalledExactlyOnceWith(t(copy), expect.any(Object)));
      } else {
        expect(speech).not.toHaveBeenCalled();
      }
      expect(dock.findByType(VoiceGlance).props.model).toMatchObject({ subtitle: t(copy) });
      expect(dock.findByTestId('voice-glance-quota-low')).toBeNull();
      expect(mint).toHaveBeenCalledOnce();
      expect(complete).toHaveBeenCalledOnce();
    } finally {
      speech.mockRestore();
      await dock.unmount();
      unsubscribe();
      await lifecycle.dispose();
      setVoiceSessionLifecycleController(null);
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { billingMode: 'happier', opening: 'listen' },
    { billingMode: 'happier', opening: 'context' },
    { billingMode: 'byo', opening: 'welcome' },
  ] as const)('admits Session sends only after person input during a $billingMode $opening opening', async ({ billingMode, opening }) => {
    const { TestVoiceAudioContext } = await import('@/dev/testkit/harness/voiceWebRtcHarness');
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    if (billingMode === 'happier') {
      vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
      voiceRequest.mockImplementation(path => {
        if (path === '/v1/voice/token') return Response.json({ allowed: true, token: 'hosted-test-token',
          leaseId: 'hosted-test-lease', bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 55_000,
          endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' });
        if (path === '/v1/voice/session/complete' || path === '/v1/voice/session/release') return Response.json({ ok: true });
      });
    }
    const providerId = openAiEntry().providerId;
    const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
    const provider = voice.providers[providerId]!;
    await environment.configureVoice({ ...voice, welcome: { ...voice.welcome, enabled: true, mode: 'immediate' },
      providers: { ...voice.providers, [providerId]: {
        ...provider, config: { ...provider.config as Readonly<Record<string, unknown>>, billingMode },
      } } });
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.adapter.start({
        sessionId: '', requestedTargetSessionAddress: null, initialContext: 'Current screen context',
      });
      const peer = billingMode === 'byo' ? await browser.peerCreated() : null;
      await peer?.dataChannelCreated;
      peer?.channel.open();
      await starting;
      expect(composed.adapter.getSnapshot()).toMatchObject({ status: 'connected' });
      const socket = billingMode === 'happier' ? XaiVoiceWebSocket.instances.at(-1)! : null;
      const channel = peer?.channel;
      const transport = socket ?? channel;
      if (!transport) throw new Error('Expected the selected provider transport');
      const subscribe = socket ? XaiVoiceWebSocket.subscribe : channel!.subscribe;
      const responseRequests = () => transport.sent.filter(raw => JSON.parse(raw).type === 'response.create').length;
      const responseRequestsAtOpen = responseRequests();
      const emit = (event: Readonly<Record<string, unknown>>) => {
        const data = JSON.stringify(event);
        if (socket) socket.emit('message', { data });
        else channel!.message(data);
      };
      const responseCreated = (id: string) => emit({ type: 'response.created', event_id: `${id}_created`,
        response: { id, status: 'in_progress' } });
      const toolCall = (responseId: string, callId: string, name: string, args: object) => emit({
        type: 'response.done', event_id: `${responseId}_done`, response: { id: responseId, status: 'completed', output: [{
          type: 'function_call', call_id: callId, name, arguments: JSON.stringify(args),
        }] },
      });
      const result = async (callId: string) => {
        const sent = await waitForTestEvent(subscribe, () => transport.sent,
          raw => readOpenAiFunctionCallOutputIds(raw).includes(callId));
        return JSON.parse(sent.map(raw => JSON.parse(raw)).find(event => event.item?.call_id === callId).item.output);
      };

      if (opening === 'context') {
        expect(composed.adapter.sendContextText).toBeTypeOf('function');
        composed.adapter.sendContextText?.({ sessionId: composed.controlSessionId, text: 'Current Session selection' });
        await waitForTestEvent(subscribe, () => transport.sent, () => responseRequests() >= 1);
      }
      if (opening !== 'listen') {
        expect(responseRequests()).toBe(1);
        responseCreated('opening');
        toolCall('opening', 'opening-write', 'sendSessionMessage', { message: 'Unexpected startup message' });
        expect(await result('opening-write')).toMatchObject({ ok: false, errorCode: 'voice_tool_requires_user_input' });
        await waitForTestEvent(subscribe, () => transport.sent, () => responseRequests() === 2);
        responseCreated('opening_followup');
        emit({ type: 'response.done', event_id: 'opening_followup_done', response: { id: 'opening_followup', status: 'completed', output: [] } });
      }

      emit({ type: 'input_audio_buffer.committed', event_id: 'person_committed', item_id: 'person_input' });
      emit({ type: 'conversation.item.input_audio_transcription.completed', event_id: 'person_final', item_id: 'person_input',
        transcript: 'Send a message to the missing Session' });
      responseCreated('reply');
      toolCall('reply', 'person-write', 'sendSessionMessage', { sessionId: 'missing-session', message: 'Hello' });
      expect(await result('person-write')).toMatchObject({ ok: false, errorCode: 'session_not_found' });
      if (opening === 'listen') expect(responseRequestsAtOpen).toBe(0);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('fences an Account-retired real OpenAI attempt before retained current-UI read or command tool calls can reach A or B', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    // The real web Home mutation owner also reaches the browser Web Locks API.
    const webLocks = installWebLockManagerMock();
    storage.setState((current) => ({
      settings: {
        ...current.settings,
        experiments: true,
        featureToggles: { ...current.settings.featureToggles, voice: true },
      },
    }));
    // This composed test mounts the real AppShell runtime in the Node runner.
    // Keep its real web path while supplying only the browser-owned boundaries
    // that the runner cannot select through platform file resolution.
    vi.stubGlobal('window', Object.freeze({}));
    vi.stubGlobal('document', Object.freeze({}));
    vi.spyOn(realtimeMicSession, 'createRealtimeMicSession')
      .mockImplementation(browser.createMicSession);
    const openSurface = vi.fn(async () => ({ ok: true as const }));
    const navigationBinding = createPluginSurfaceDestinationNavigationBinding({
      placements: [composedCurrentUiPlacement],
      targetKind: 'app',
      runtimeAdmission: { platform: 'web', formFactor: 'tablet' },
    });
    const unregisterNavigationOwner = navigationBinding.registerOwner({
      container: 'appPage',
      handler: openSurface,
    });
    let accountB: Awaited<ReturnType<typeof restoreServerAccountForTest>> | null = null;
    const readerRef: { current: CurrentUiContextReader | null } = { current: null };
    let screen: Awaited<ReturnType<typeof renderScreen>> | null = null;

    try {
      screen = await renderScreen(renderAccountRetirementVoiceComposition({
        label: 'Account A',
        credentials: accountConnection!.credentials,
        navigationBinding,
        onReader: (next) => { readerRef.current = next; },
      }));
      await waitForTestEvent(screen!.subscribe, () => expect(readerRef.current?.readCurrentUiContext()?.entity?.label).toBe('Account A'));
      const commandA = readerRef.current?.readCurrentUiContext()?.commands[0]?.id ?? '';
      expect(commandA).toMatch(/^current-ui-command:/);

      await waitForTestEvent(subscribeExternalVoiceProviderRegistrations, () => expect(
        getExternalVoiceProviderRegistration(openAiEntry().providerId)?.adapter,
      ).not.toBeNull());
      const configuredVoice = voiceSettingsParse(storage.getState().settings.voiceSettingsV1);
      expect(configuredVoice.providerId).toBe(openAiEntry().providerId);
      await waitForTestEvent(subscribeToVoiceSessionSnapshot, () => expect(
        getVoiceSessionLifecycleController()?.getConfiguredProviderId(),
      ).toBe(openAiEntry().providerId));
      voiceSessionBindingStore.getState().bind({
        adapterId: openAiEntry().providerId,
        controlSessionId: VOICE_AGENT_GLOBAL_SESSION_ID,
        conversationSessionId: OPENAI_HISTORY_SESSION_ID,
        conversationSessionAddress: {
          serverId: getActiveServerSnapshot().serverId,
          sessionId: OPENAI_HISTORY_SESSION_ID,
        },
        lifetime: 'runtime_attempt',
        transcriptMode: 'synthetic',
        targetSessionAddress: null,
        updatedAt: 1,
      });
      const controller = getVoiceSessionLifecycleController();
      if (!controller) throw new Error('Expected the real Voice lifecycle controller.');
      const tools = getCurrentBundledConversationRuntimeHost()?.getRealtimeClientToolDefinitions({
        exposure: 'voice_assistant',
      }) ?? [];
      expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining([
        'readCurrentUiContext',
        'invokeCurrentUiCommand',
      ]));
      const starting = controller.toggle(null);
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      // The real assembly advertised both tools. This prevents the test from
      // passing merely because a mock or privacy branch never bound them.
      expect(openAiSessionUpdates(browser.peer.channel.sent)).toEqual(expect.arrayContaining([
        expect.objectContaining({
          session: expect.objectContaining({
            tools: expect.arrayContaining([
              expect.objectContaining({ name: 'readCurrentUiContext' }),
              expect.objectContaining({ name: 'invokeCurrentUiCommand' }),
            ]),
          }),
        }),
      ]));

      // Establish the live side of the contract through the same incoming
      // provider transport before retiring its Account. Tool advertisement
      // alone would also pass if the real handlers were inert.
      sendOpenAiCurrentUiToolCalls({
        channel: browser.peer.channel,
        responseId: 'active-account-a',
        commandId: commandA,
      });
      await waitForTestEvent(browser.peer.channel.subscribe, () => {
        expect(readOpenAiFunctionCallOutputIds(browser.peer.channel.sent)).toEqual(
          expect.arrayContaining(['active-account-a:read', 'active-account-a:invoke']),
        );
      });
      expect(openSurface).toHaveBeenCalledTimes(1);
      const functionCallOutputIdsBeforeRetirement = readOpenAiFunctionCallOutputIds(
        browser.peer.channel.sent,
      );
      openSurface.mockClear();

      // This is the deciding synchronous window: do not rerender or yield
      // before the old attempt receives real provider tool calls.
      retireActiveServerAccountScopeLifetime();
      sendOpenAiCurrentUiToolCalls({
        channel: browser.peer.channel,
        responseId: 'retired-account-a',
        commandId: commandA,
      });

      await act(async () => {
        await Promise.resolve();
      });
      expect(readOpenAiFunctionCallOutputIds(browser.peer.channel.sent))
        .toEqual(functionCallOutputIdsBeforeRetirement);
      expect(openSurface).not.toHaveBeenCalled();
      // AppShell may replace its retired controller. Observe the published
      // Voice state rather than the disposed controller's retained snapshot.
      await waitForTestEvent(subscribeToVoiceSessionSnapshot, () => {
        expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
        expect(getVoiceSessionSnapshot().status).toBe('disconnected');
      });

      accountB = await restoreServerAccountForTest({
        serverUrl: 'https://openai-composed-account-b.example.test',
        accountId: 'openai-composed-account-b',
        activation: 'switch',
        additionalRequestOrigins: [accountConnection.home.serverUrl],
        request: async (input, init) => {
          const url = new URL(String(input));
          if (url.origin === new URL(accountConnection.home.serverUrl).origin) return homeRequest(input, init);
          if (url.pathname === '/v1/account/profile') return Response.json(AccountProfileSchema.parse({ id: 'openai-composed-account-b' }));
          if (url.pathname === '/v1/machines') return Response.json([createPlainMachineRowFixture({ id: OPENAI_CREDENTIAL_MACHINE_ID, accountId: 'openai-composed-account-b' })]);
          if (url.pathname === '/v1/machines/read-batch' && init?.method === 'POST') return createMachineReadBatchResponseFixture(init.body,
            id => id === OPENAI_CREDENTIAL_MACHINE_ID ? createPlainMachineRowFixture({ id, accountId: 'openai-composed-account-b' }) : null);
          if (url.pathname === `/v1/machines/${OPENAI_CREDENTIAL_MACHINE_ID}`) return Response.json({ machine: createPlainMachineRowFixture({ id: OPENAI_CREDENTIAL_MACHINE_ID, accountId: 'openai-composed-account-b' }) });
          return homeRequest(input, init);
        },
      });
      await sync.refreshProfile();
      expect(storage.getState().profileScope).toEqual({ serverId: accountB.home.id, accountId: 'openai-composed-account-b' });
      expect(storage.getState().profile.id).toBe('openai-composed-account-b');
      await screen.update(renderAccountRetirementVoiceComposition({
        label: 'Account B',
        credentials: accountB.credentials,
        navigationBinding,
        onReader: (next) => { readerRef.current = next; },
      }));
      await waitForTestEvent(screen!.subscribe, () => expect(readerRef.current?.readCurrentUiContext()?.entity?.label).toBe('Account B'));
      const commandB = readerRef.current?.readCurrentUiContext()?.commands[0]?.id ?? '';
      expect(commandB).toMatch(/^current-ui-command:/);

      // The same real provider transport still has the late attempt event,
      // but no former handler can follow the stable port into Account B.
      sendOpenAiCurrentUiToolCalls({
        channel: browser.peer.channel,
        responseId: 'retired-account-b',
        commandId: commandB,
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(readOpenAiFunctionCallOutputIds(browser.peer.channel.sent))
        .toEqual(functionCallOutputIdsBeforeRetirement);
      expect(openSurface).not.toHaveBeenCalled();
    } finally {
      unregisterNavigationOwner();
      const retiringController = getVoiceSessionLifecycleController();
      if (screen) await screen.unmount();
      await retiringController?.dispose();
      await accountB?.dispose();
      retireActiveServerAccountScopeLifetime();
      expect(getVoiceSessionLifecycleController()).toBeNull();
      webLocks.restore();
      browser.restore();
    }
  });

  it('rehydrates a persisted history carrier missing from local state before reusing it for a new runtime attempt', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    // The persisted plain owner tuple remains present at the Home boundary.
    // Eviction exercises real rehydration without inventing an E2EE→plain transition.
    storage.setState((current) => {
      const sessions = { ...current.sessions };
      delete sessions[OPENAI_HISTORY_SESSION_ID];
      return { ...current, sessions };
    });

    try {
      await expect(composed.hostLease.host.acquireDirectMediaConversation({
        adapterId: 'happier.voice.openai/realtime-openai',
        controlSessionId: composed.controlSessionId,
        requestedTargetSessionAddress: null,
      })).resolves.toEqual({
        conversationSessionId: OPENAI_HISTORY_SESSION_ID,
      });
      expect(storage.getState().sessions[OPENAI_HISTORY_SESSION_ID]?.encryptionMode).toBe('plain');
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('runs approved SavedSecret through public activation and reuses the canonical no-daemon history carrier', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      expect(composed.requestAccountOperation).toHaveBeenCalledTimes(1);
      expect(Object.keys(storage.getState().sessions)).toEqual([
        OPENAI_HISTORY_SESSION_ID,
      ]);
      const binding = voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      );
      expect(binding).toMatchObject({
        adapterId: 'happier.voice.openai/realtime-openai',
        controlSessionId: composed.controlSessionId,
        lifetime: 'runtime_attempt',
        targetSessionAddress: null,
        transcriptMode: 'synthetic',
      });
      expect(binding?.conversationSessionId).toBe(OPENAI_HISTORY_SESSION_ID);
      expect(storage.getState().sessions[binding!.conversationSessionId]).toMatchObject({
        id: OPENAI_HISTORY_SESSION_ID,
        active: false,
      });
      await expect(voiceSessionBindingManager.ensureBoundForOpenConversation({
        openConversationSessionId: binding!.conversationSessionId,
        fallbackControlSessionId: composed.controlSessionId,
        activeAdapterId: 'happier.voice.openai/realtime-openai',
        providerId: 'happier.voice.openai/realtime-openai',
        requestedTargetSessionId: null,
      })).resolves.toEqual({
        conversationSessionId: binding!.conversationSessionAddress.sessionId,
        conversationServerId: binding!.conversationSessionAddress.serverId,
      });

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'saved-secret-user-final',
        item_id: 'saved-secret-user',
        content_index: 0,
        transcript: 'hello without a daemon',
        usage: { type: 'duration', seconds: 1 },
      }));
      await waitForTestEvent(storage.subscribe, () => expect(
        readCanonicalVoiceTranscriptSnapshot(binding!.conversationSessionId),
      ).toEqual([
        expect.objectContaining({
          role: 'user',
          text: 'hello without a daemon',
        }),
      ]));

      await composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      });

      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toBeNull();
      expect(readCanonicalVoiceTranscriptSnapshot(
        binding!.conversationSessionId,
      )).toEqual([]);
      expect(storage.getState().sessions[OPENAI_HISTORY_SESSION_ID])
        .toBeDefined();
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('declines a missing SavedSecret before microphone or WebRTC admission', async () => {
    removeOpenAiSavedSecret();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const peerConstructor = vi.mocked(globalThis.RTCPeerConnection);
    const getUserMedia = vi.mocked(
      globalThis.navigator.mediaDevices.getUserMedia,
    );
    const providerFetch = environment.providerFetch;

    try {
      await composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });

      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
        status: 'error',
        errorCode: 'provider_auth_invalid',
        errorMessage: 'credential_unavailable',
        errorRecoveryAction: 'review_credentials',
        errorPresentation: 'error',
      });
      expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
      expect(getUserMedia).not.toHaveBeenCalled();
      expect(peerConstructor).not.toHaveBeenCalled();
      expect(browser.peers).toEqual([]);
      expect(providerFetch).not.toHaveBeenCalled();
      expect(composed.requestAccountOperation).toHaveBeenCalledOnce();
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('reports an indeterminate selected Connected Account binding before microphone or WebRTC admission', async () => {
    await environment.installConnectedAccountSettings();
    // Invalid stored selection is indeterminate, unlike an acknowledged source removal.
    environment.persistedAccountSettings = storage.getState().settings;
    purposes.replace({ v: 1, bindings: [] });
    await purposes.hydrate({ serverId: getActiveServerSnapshot().serverId, accountId: 'openai-composed-account' });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const peerConstructor = vi.mocked(globalThis.RTCPeerConnection);
    const getUserMedia = vi.mocked(
      globalThis.navigator.mediaDevices.getUserMedia,
    );
    const providerFetch = environment.providerFetch;

    try {
      await expect(composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      })).rejects.toMatchObject({ code: 'service_temporarily_unavailable' });

      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
        status: 'error',
        errorCode: 'service_temporarily_unavailable',
        errorMessage: 'service_temporarily_unavailable',
      });
      expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
      expect(getUserMedia).not.toHaveBeenCalled();
      expect(peerConstructor).not.toHaveBeenCalled();
      expect(browser.peers).toEqual([]);
      expect(providerFetch).not.toHaveBeenCalled();
      expect(composed.requestAccountOperation).toHaveBeenCalledOnce();
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it.each([
    ['switches', 'account-b' as string | null],
    ['deletes', null],
  ] as const)(
    'retains an admitted client-auth failure when its Connected Account %s and uses the next selection on Start',
    async (_change, invalidatedBinding) => {
      await environment.installConnectedAccountSettings();
      await environment.selectConnectedAccount('account-a');
      let binding: string | null = 'account-a';
      const authorityInvalidation = createDeferredVoid();
      const watchReady = createDeferredVoid();
      const request = vi.fn(async (packet: Parameters<OpenAiMintTransport>[0]) => {
        const admittedBinding = readMintRequestAccount(packet);
        if (admittedBinding === 'account-b') {
          return Object.freeze({
            status: 200,
            finalUrl: 'https://api.openai.com/v1/realtime/client_secrets',
            headers: Object.freeze({}),
            body: new TextEncoder().encode(JSON.stringify(
              createOpenAiClientAuthProviderResponse(
                'ek_source_composed',
                Math.floor(Date.now() / 1_000) + 60,
              ),
            )),
          });
        }
        watchReady.resolve();
        await authorityInvalidation.promise;
        throw new Error('unreachable_connected_account_authority');
      });
      const peerCreated = createDeferredVoid();
      const browser = installVoiceWebRtcBrowserBoundary({ onCreatePeer: () => peerCreated.resolve() });
      const composed = await environment.createRuntime(browser, {
        respondToDaemonAccountOperation: request,
      });
      const peerConstructor = vi.mocked(globalThis.RTCPeerConnection);
      const getUserMedia = vi.mocked(
        globalThis.navigator.mediaDevices.getUserMedia,
      );

      try {
        const firstStart = composed.runtime.adapter.start({
          sessionId: '',
          requestedTargetSessionAddress: null,
          initialContext: '',
        }).then(() => null, (error: unknown) => error);
        await watchReady.promise;
        binding = invalidatedBinding;
        await environment.selectConnectedAccount(binding);
        authorityInvalidation.reject(Object.assign(
          new Error('credential_unavailable'),
          { code: 'credential_unavailable' },
        ));
        await expect(firstStart).resolves.toMatchObject({ code: 'service_temporarily_unavailable' });

        expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
          status: 'error',
          errorCode: 'service_temporarily_unavailable',
          errorMessage: 'service_temporarily_unavailable',
        });
        expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
        expect(getUserMedia).not.toHaveBeenCalled();
        expect(peerConstructor).not.toHaveBeenCalled();
        expect(browser.peers).toEqual([]);
        expect(request).toHaveBeenCalledOnce();
        expect(environment.providerFetch).not.toHaveBeenCalled();
        expect(openAiSessionUpdates(browser.peers.flatMap(peer => peer.channel.sent))).toEqual([]);

        binding = 'account-b';
        await environment.selectConnectedAccount(binding);
        const secondStart = composed.runtime.adapter.start({
          sessionId: '',
          requestedTargetSessionAddress: null,
          initialContext: '',
        });
        await Promise.race([peerCreated.promise, secondStart]);
        await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
          browser.peer.createDataChannel,
        ).toHaveBeenCalledWith('oai-events'));
        expect(request).toHaveBeenCalledTimes(2);
        expect(openAiSessionUpdates(browser.peer.channel.sent)).toEqual([]);
        browser.peer.channel.open();
        await secondStart;

        expect(openAiSessionUpdates(browser.peer.channel.sent)).toHaveLength(1);
      } finally {
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
      }
    },
  );

  it.each([
    ['switches', 'account-b' as string | null],
    ['deletes', null],
  ] as const)(
    'admits the minted OpenAI authority when its Connected Account %s before media and applies the change to the next attempt',
    async (_change, nextBinding) => {
      await environment.installConnectedAccountSettings();
      await environment.selectConnectedAccount('account-a');
      let binding: string | null = 'account-a';
      const firstResourcePreparationEntered = createDeferredVoid();
      const releaseFirstResourcePreparation = createDeferredVoid();
      const secondResourcePreparationEntered = createDeferredVoid();
      const releaseSecondResourcePreparation = createDeferredVoid();
      let resourcePreparationCount = 0;
      const requestBindings: Array<string | null> = [];
      const request = vi.fn(async (packet: Parameters<OpenAiMintTransport>[0]) => {
        const admittedBinding = readMintRequestAccount(packet);
        requestBindings.push(admittedBinding);
        return Object.freeze({
          status: 200,
          finalUrl: 'https://api.openai.com/v1/realtime/client_secrets',
          headers: Object.freeze({}),
          body: new TextEncoder().encode(JSON.stringify(
            createOpenAiClientAuthProviderResponse(
              'ek_source_composed',
              Math.floor(Date.now() / 1_000) + 60,
            ),
          )),
        });
      });
      const browser = installVoiceWebRtcBrowserBoundary();
      const composed = await environment.createRuntime(browser, {
        respondToDaemonAccountOperation: request,
      });
      const peerConstructor = vi.mocked(globalThis.RTCPeerConnection);
      const getUserMedia = vi.mocked(
        globalThis.navigator.mediaDevices.getUserMedia,
      );
      const acquireMedia = getUserMedia.getMockImplementation();
      if (!acquireMedia) throw new Error('Browser capture boundary is missing');
      getUserMedia.mockImplementation(async constraints => {
        resourcePreparationCount += 1;
        if (resourcePreparationCount === 1) {
          firstResourcePreparationEntered.resolve();
          await releaseFirstResourcePreparation.promise;
        } else {
          secondResourcePreparationEntered.resolve();
          await releaseSecondResourcePreparation.promise;
        }
        return acquireMedia(constraints);
      });

      try {
        const firstStart = composed.runtime.adapter.start({
          sessionId: '',
          requestedTargetSessionAddress: null,
          initialContext: '',
        });
        await firstResourcePreparationEntered.promise;
        expect(requestBindings).toEqual(['account-a']);
        expect(request).toHaveBeenCalledOnce();
        expect(environment.providerFetch).not.toHaveBeenCalled();
        expect(browser.micSession.ensureActive).toHaveBeenCalledOnce();
        expect(getUserMedia).toHaveBeenCalledOnce();
        expect(peerConstructor).not.toHaveBeenCalled();

        binding = nextBinding;
        await environment.selectConnectedAccount(binding);
        releaseFirstResourcePreparation.resolve();
        await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
          browser.peer.createDataChannel,
        ).toHaveBeenCalledWith('oai-events'));
        browser.peer.channel.open();
        await firstStart;

        expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
          status: 'connected',
        });
        expect(browser.micSession.ensureActive).toHaveBeenCalledTimes(1);
        expect(peerConstructor).toHaveBeenCalledTimes(1);
        expect(openAiSessionUpdates(browser.peer.channel.sent)).toHaveLength(1);

        await composed.runtime.adapter.stop({
          sessionId: composed.controlSessionId,
        });
        const secondStart = composed.runtime.adapter.start({
          sessionId: '',
          requestedTargetSessionAddress: null,
          initialContext: '',
        });
        if (nextBinding === null) {
          await secondStart;
          expect(requestBindings).toEqual(['account-a']);
          expect(request).toHaveBeenCalledOnce();
          expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
            status: 'error',
            errorCode: 'provider_auth_invalid',
          });
        } else {
          await secondResourcePreparationEntered.promise;
          expect(requestBindings).toEqual(['account-a', 'account-b']);
          expect(request).toHaveBeenCalledTimes(2);
          const stopping = composed.runtime.adapter.stop({
            sessionId: composed.controlSessionId,
          });
          releaseSecondResourcePreparation.resolve();
          await Promise.all([secondStart, stopping]);
        }

        expect(browser.micSession.ensureActive).toHaveBeenCalledTimes(nextBinding === null ? 1 : 2);
        expect(peerConstructor).toHaveBeenCalledTimes(1);
      } finally {
        releaseFirstResourcePreparation.resolve();
        releaseSecondResourcePreparation.resolve();
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
      }
    },
  );

  describe(CONNECTED_ACCOUNT_CREDENTIAL_SUITE, () => {
    const codexService = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
    const clientAuthUrl = 'https://api.openai.com/v1/realtime/client_secrets';
    const callsUrl = 'https://api.openai.com/v1/realtime/calls';

    async function installCodexAccountExecutable() {
      const { PLUGIN_MANIFEST } = await import('../../../../../packages/plugins/codex/src/manifest');
      const { activate } = await import('../../../../../packages/plugins/codex/src/connectedAccounts/account');
      const { projectBundledPluginUiDeclaration } = await import('../../../../cli/scripts/build-owned/bundledPlugins/uiDeclarations.mjs');
      const { installBundledPluginUiDeclarationsForTest } = await import('@/dev/testkit/mocks/bundledPluginUiAssets');
      const { createPortableAccountExecutableArtifact, installPortableAccountPluginForTest } =
        await import('@/dev/testkit/harness/portableAccountPlugin');
      const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
      const { ensureBundledPluginUiDeclarationsLoaded, readPluginAccountAvailability, replacePluginAccountAvailabilityProjection } =
        await import('@/sync/domains/plugins/availability/projection');
      const target = PLUGIN_MANIFEST.contributes.connectedAccountDescriptors?.[0]?.authentication.account;
      const accountLifetime = captureActiveServerAccountScopeLifetime();
      if (!target || !accountLifetime) throw new Error('Expected the bundled Account executable and an active Account');
      const manifest = await projectBundledPluginUiDeclaration({
        packageName: '@happier-dev/plugins-codex', packageVersion: PLUGIN_MANIFEST.version, manifest: PLUGIN_MANIFEST,
        artifactGraphs: [createPortableAccountExecutableArtifact(target)],
      });
      installBundledPluginUiDeclarationsForTest([manifest]);
      await ensureBundledPluginUiDeclarationsLoaded();
      const { scope } = accountLifetime;
      replacePluginAccountAvailabilityProjection({ scope,
        snapshot: { availabilityCursor: 1, intentReads: [], materializations: [], snapshots: [] } });
      const reader = readPluginAccountAvailability(scope);
      const available = await reader.ensureCurrentAccountExecution(PLUGIN_MANIFEST.id);
      const projection = reader.readAccountUiProjection();
      if (available.kind !== 'available' || !projection) throw new Error('Expected admitted Account projection');
      return installPortableAccountPluginForTest({ manifest: PLUGIN_MANIFEST, activate, accountLifetime, projection,
        origin: { ...scope, custodyId: available.custodyId, sourceCustody: available.sourceCustody } });
    }

    async function prepareAppOwnedAccount(machineOnline: boolean) {
      await environment.installConnectedAccountSettings();
      await environment.selectConnectedAccount('account-a');
      if (!machineOnline) storage.getState().applyMachines([], true, { sourceServerId: getActiveServerSnapshot().serverId });
      const { resolveVoiceExecutionMachineId } = await import('@/voice/settings/executionMachine');
      expect(resolveVoiceExecutionMachineId()).toBe(machineOnline ? environment.credentialMachineId : null);
      const service = codexService;
      const ref = { service, accountId: 'account-a' };
      const credential = { ref, authenticationModeId: 'device', revisionSemantics: 'revisioned',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationRevision: null };
      voiceRequest.mockImplementation(path => {
        if (path === '/v1/machines' && !machineOnline) return Response.json([]);
        if (path === '/v4/connect/qualified/accounts') return Response.json({ service, accounts: [{ ...credential,
          status: 'connected', configurationReady: true, scopes: [] }] });
        if (path === '/v4/connect/qualified/credential') return Response.json({ ...credential,
          content: { t: 'plain', v: { v: 1, values: { accessToken: 'sk_source_composed' } } }, metadata: { scopes: [] } });
        if (path === '/v4/connect/qualified/configuration') return Response.json({ error: 'connect_configuration_not_found' }, { status: 404 });
      });
      return installCodexAccountExecutable();
    }

    it.each([false, true])('starts and receives a spoken sentence with an App-held Connected Account (Machine online: %s)', async (machineOnline) => {
      const accountExecutable = await prepareAppOwnedAccount(machineOnline);
      const browser = installVoiceWebRtcBrowserBoundary();
      const composed = await environment.createRuntime(browser, { useProductionAccountOperations: true });
      try {
        const starting = composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
        const outcome = await Promise.race([
          starting.then(() => 'settled', (error: unknown) => error),
          browser.peerCreated().then(peer => peer.dataChannelCreated).then(() => 'peer-ready'),
        ]);
        expect(outcome).toBe('peer-ready');
        browser.peer.channel.open();
        await starting;
        expect(composed.adapter.getSnapshot()).toMatchObject({ status: 'connected' });
        expect(browser.peer.addTrack).toHaveBeenCalledWith(browser.micTrack, browser.micStream);
        const audio = { srcObject: null as MediaStream | null, play: vi.fn(async () => {}), pause: vi.fn(), remove: vi.fn() };
        vi.stubGlobal('document', Object.assign(new EventTarget(), {
          visibilityState: 'visible',
          createElement: vi.fn(() => audio),
        }));
        const remoteAudio = browser.allocateCapture();
        browser.peer.remoteTrack(remoteAudio.track, [remoteAudio.stream]);
        expect(audio.srcObject).toBe(remoteAudio.stream);
        expect(audio.play).toHaveBeenCalledOnce();
        browser.peer.channel.message(JSON.stringify({ type: 'response.created', event_id: 'connected-reply-start',
          response: { id: 'connected-reply', status: 'in_progress' } }));
        browser.peer.channel.message(JSON.stringify({ type: 'response.output_audio_transcript.done', event_id: 'connected-reply-final',
          item_id: 'connected-reply-item', response_id: 'connected-reply', transcript: 'Speech works without a Machine.' }));
        await waitForTestEvent(storage.subscribe, () => expect(readCanonicalVoiceTranscriptSnapshot(composed.historySessionId))
          .toContainEqual(expect.objectContaining({ role: 'assistant', text: 'Speech works without a Machine.' })));
        expect(environment.providerFetch.mock.calls.map(([url]) => String(url))).toEqual([clientAuthUrl, callsUrl]);
        expect(voiceRequest.mock.calls.filter(([path]) => path === '/v4/connect/qualified/credential')).toHaveLength(1);
      } finally {
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
        await accountExecutable.dispose();
      }
    });

    it('sends a Machine-only OpenAI API-key Connected Account to the Machine', async () => {
      const { OPENAI_CONNECTED_ACCOUNT_SERVICE } = await import('../../../../../packages/plugins/openai/src/auth/service');
      const selection = { kind: 'account', account: { service: OPENAI_CONNECTED_ACCOUNT_SERVICE, accountId: 'machine-key' } } as const;
      await environment.installConnectedAccountSettings();
      await environment.selectConnectedAccount(selection);
      const request = vi.fn<OpenAiMintTransport>(async () => ({
        status: 200, finalUrl: clientAuthUrl, headers: {},
        body: new TextEncoder().encode(JSON.stringify(environment.createClientAuthProviderResponse(
          'ek_source_composed', Math.floor(Date.now() / 1000) + 60,
        ))),
      }));
      const browser = installVoiceWebRtcBrowserBoundary();
      const composed = await environment.createRuntime(browser, {
        useProductionAccountOperations: true, respondToDaemonAccountOperation: request,
      });
      try {
        const starting = composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
        const outcome = await Promise.race([
          starting.then(() => 'settled', (error: unknown) => error),
          browser.peerCreated().then(peer => peer.dataChannelCreated).then(() => 'peer-ready'),
        ]);
        expect(outcome).toBe('peer-ready');
        browser.peer.channel.open();
        await starting;
        expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedSelection: selection }));
        expect(environment.providerFetch.mock.calls.map(([url]) => String(url))).toEqual([callsUrl]);
        expect(voiceRequest.mock.calls.some(([path]) => path === '/v4/connect/qualified/credential')).toBe(false);
      } finally {
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
      }
    });

    it('starts through the Machine when the active Connected Account pool member needs to sign in again', async () => {
      const selection = { kind: 'group', service: codexService, groupId: 'own-pool' } as const;
      const accountIds = ['signed-out', 'healthy'];
      await environment.installConnectedAccountSettings();
      await environment.selectConnectedAccount(selection);
      voiceRequest.mockImplementation(path => {
        if (path === '/v4/connect/qualified/group') return Response.json({ group: {
          v: 1, ref: { service: codexService, groupId: selection.groupId }, displayName: null,
          incarnation: 'own-pool:1', generation: 1, runtimeStateRevision: 1, policy: {},
          activeConnectedAccountId: 'signed-out', state: {}, createdAt: 0, updatedAt: 0,
          members: accountIds.map((connectedAccountId, priority) => ({
            v: 1, connectedAccountId, enabled: true, priority, state: {}, createdAt: 0, updatedAt: 0,
          })),
        } });
        if (path === '/v4/connect/qualified/accounts') return Response.json({ service: codexService,
          accounts: accountIds.map(accountId => ({
            ref: { service: codexService, accountId }, authenticationModeId: 'device', revisionSemantics: 'revisioned',
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationRevision: null,
            status: accountId === 'signed-out' ? 'needs_reauth' : 'connected', configurationReady: true, scopes: [],
          })),
        });
      });
      const accountExecutable = await installCodexAccountExecutable();
      const request = vi.fn<OpenAiMintTransport>(async () => ({
        status: 200, finalUrl: clientAuthUrl, headers: {},
        body: new TextEncoder().encode(JSON.stringify(environment.createClientAuthProviderResponse(
          'ek_source_composed', Math.floor(Date.now() / 1000) + 60,
        ))),
      }));
      const browser = installVoiceWebRtcBrowserBoundary();
      const composed = await environment.createRuntime(browser, {
        useProductionAccountOperations: true, respondToDaemonAccountOperation: request,
      });
      try {
        const starting = composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
        const outcome = await Promise.race([
          starting.then(() => composed.adapter.getSnapshot(), (error: unknown) => error),
          browser.peerCreated().then(peer => peer.dataChannelCreated).then(() => 'peer-ready'),
        ]);
        expect(outcome).toBe('peer-ready');
        browser.peer.channel.open();
        await starting;
        expect(composed.adapter.getSnapshot()).toMatchObject({ status: 'connected' });
        expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedSelection: selection }));
      } finally {
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
        await accountExecutable.dispose();
      }
    });

    it('keeps the Machine permission refusal for a borrowed Team credential in the speaker’s pool', async () => {
      const selection = { kind: 'group', service: codexService, groupId: 'borrowed-pool' } as const;
      await environment.installConnectedAccountSettings();
      await environment.selectConnectedAccount(selection);
      voiceRequest.mockImplementation(path => {
        if (path === '/v4/connect/qualified/group') return Response.json({ group: {
          v: 1, ref: { service: codexService, groupId: selection.groupId }, displayName: null,
          incarnation: 'borrowed-pool:1', generation: 1, runtimeStateRevision: 1, policy: {},
          activeConnectedAccountId: null, activeTeamCredentialMemberKey: 'borrowed', state: {}, createdAt: 0, updatedAt: 0,
          members: [{ v: 1, teamCredential: { teamId: 'another-team', resourceId: 'shared-by-another-person' },
            memberKey: 'borrowed', enabled: true, priority: 1, state: {}, createdAt: 0, updatedAt: 0 }],
        } });
      });
      const accountExecutable = await installCodexAccountExecutable();
      const request = vi.fn<OpenAiMintTransport>(async () => ({
        status: 403, finalUrl: clientAuthUrl, headers: {}, body: new Uint8Array(),
      }));
      const browser = installVoiceWebRtcBrowserBoundary();
      const composed = await environment.createRuntime(browser, {
        useProductionAccountOperations: true, respondToDaemonAccountOperation: request,
      });
      try {
        await composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
        expect(composed.adapter.getSnapshot()).toMatchObject({
          status: 'error', errorCode: 'provider_auth_invalid', errorMessage: 'plugin_voice_credential_access_unavailable',
        });
        expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedSelection: selection }));
        expect(voiceRequest.mock.calls.some(([path]) => path === '/v4/connect/qualified/credential')).toBe(false);
        expect(environment.providerFetch).not.toHaveBeenCalled();
      } finally {
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
        await accountExecutable.dispose();
      }
    });

    it.each([
      ['provider refusal', () => Response.json({}, { status: 401 })],
      ['echoed long-lived token', () => Response.json(
        createOpenAiClientAuthProviderResponse('sk_source_composed', Math.floor(Date.now() / 1000) + 60),
      )],
    ] as const)('stops for %s on the App path without retrying on the Machine', async (scenario, response) => {
      const accountExecutable = await prepareAppOwnedAccount(true);
      const request = vi.fn<OpenAiMintTransport>(async () => { throw new Error('Unexpected Machine fallback'); });
      const browser = installVoiceWebRtcBrowserBoundary();
      const composed = await environment.createRuntime(browser, {
        useProductionAccountOperations: true, respondToDaemonAccountOperation: request,
      });
      environment.providerFetch.mockResolvedValueOnce(response());
      try {
        const starting = composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
        if (scenario === 'provider refusal') {
          await starting;
          expect(composed.adapter.getSnapshot()).toMatchObject({
            status: 'error', errorCode: 'provider_auth_invalid', errorMessage: 'credential_unavailable',
          });
        } else {
          await expect(starting).rejects.toMatchObject({ code: 'provider_response_invalid' });
        }
        expect(environment.providerFetch.mock.calls.map(([url]) => String(url))).toEqual([clientAuthUrl]);
        expect(request).not.toHaveBeenCalled();
      } finally {
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
        await accountExecutable.dispose();
      }
    });

    it.each([
      ['switches', 'account-b' as string | null],
      ['deletes', null],
    ] as const)(
      'keeps the exact minted OpenAI authority when its Connected Account %s during a forced reconnect and applies the change only to the next Start',
      async (_change, nextBinding) => {
        await environment.installConnectedAccountSettings();
        await environment.selectConnectedAccount('account-a');
        let binding: string | null = 'account-a';
        const requestBindings: Array<string | null> = [];
        const request = vi.fn(async (packet: Parameters<OpenAiMintTransport>[0]) => {
          const admittedBinding = readMintRequestAccount(packet);
          requestBindings.push(admittedBinding);
          return Object.freeze({
            status: 200,
            finalUrl: 'https://api.openai.com/v1/realtime/client_secrets',
            headers: Object.freeze({}),
            body: new TextEncoder().encode(JSON.stringify(
              createOpenAiClientAuthProviderResponse(
                `ek_${admittedBinding}`,
                Math.floor(Date.now() / 1_000) + 60,
              ),
            )),
          });
        });
        const callAuthorizations: string[] = [];
        environment.providerFetch.mockImplementation(async (
          input: URL | RequestInfo,
          init?: RequestInit,
        ) => {
          const url = String(input);
          if (!url.endsWith('/v1/realtime/calls')) {
            throw new Error(`unexpected OpenAI fetch: ${url}`);
          }
          callAuthorizations.push(new Headers(init?.headers).get('authorization') ?? '');
          return new Response('v=0\r\na=openai-answer\r\n', { status: 201 });
        });
        const releaseNextOffer = createDeferredVoid();
        let peerNumber = 0;
        const browser = installVoiceWebRtcBrowserBoundary({ onCreatePeer: peer => {
          peerNumber += 1;
          if (peerNumber === 3) peer.createOffer.mockImplementation(async () => {
            await releaseNextOffer.promise;
            return { type: 'offer', sdp: 'v=0\r\na=next-attempt-offer\r\n' };
          });
        } });
        const composed = await environment.createRuntime(browser, {
          respondToDaemonAccountOperation: request,
        });

        try {
          const firstStart = composed.runtime.adapter.start({
            sessionId: '',
            requestedTargetSessionAddress: null,
            initialContext: '',
          });
          await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
            browser.peer.createDataChannel,
          ).toHaveBeenCalledWith('oai-events'));
          browser.peer.channel.open();
          await firstStart;
          const firstPeer = browser.peer;
          const firstTrack = browser.micTrack;
          const firstStream = browser.micStream;

          expect(requestBindings).toEqual(['account-a']);
          expect(callAuthorizations).toEqual(['Bearer ek_account-a']);
          binding = nextBinding;
          await environment.selectConnectedAccount(binding);
          const reconnect = composed.requestReconnect();
          await Promise.resolve(browser.peerCreated(1)).then(() => expect(browser.peers).toHaveLength(2));
          const reconnectPeer = browser.peers[1]!;
          await Promise.resolve(reconnectPeer.dataChannelCreated).then(() => expect(
            reconnectPeer.createDataChannel,
          ).toHaveBeenCalledWith('oai-events'));
          expect(reconnectPeer).not.toBe(firstPeer);
          await reconnectPeer.remoteDescriptionSet;
          expect(reconnectPeer.channel).not.toBe(firstPeer.channel);
          expect(firstPeer.close).toHaveBeenCalledOnce();
          expect(requestBindings).toEqual(['account-a']);
          expect(callAuthorizations).toEqual([
            'Bearer ek_account-a',
            'Bearer ek_account-a',
          ]);
          reconnectPeer.channel.open();
          await expect(reconnect).resolves.toBe(true);
          await waitForTestEvent(composed.runtime.adapter.subscribe!, () => expect(
            composed.runtime.adapter.getSnapshot().status,
          ).toBe('connected'));

          await composed.runtime.adapter.stop({
            sessionId: composed.controlSessionId,
          });
          expect(firstTrack.readyState).toBe('ended');
          const nextStart = composed.runtime.adapter.start({
            sessionId: '',
            requestedTargetSessionAddress: null,
            initialContext: '',
          }).then(
            () => null,
            (error: unknown) => error,
          );
          if (nextBinding === null) {
            await expect(nextStart).resolves.toBeNull();
            expect(requestBindings).toEqual(['account-a']);
            expect(callAuthorizations).toEqual([
              'Bearer ek_account-a',
              'Bearer ek_account-a',
            ]);
            expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
              status: 'error',
              errorCode: 'provider_auth_invalid',
            });
          } else {
            await waitForTestEvent(environment.subscribeNetwork, () => expect(requestBindings).toEqual([
              'account-a',
              'account-b',
            ]));
            await Promise.resolve(browser.peerCreated(2)).then(() => expect(browser.peers).toHaveLength(3));
            expect(browser.micStream).not.toBe(firstStream);
            expect(browser.micTrack).not.toBe(firstTrack);
            expect(browser.micTrack.readyState).toBe('live');
            expect(requestBindings).toEqual(['account-a', 'account-b']);
            expect(callAuthorizations).toEqual([
              'Bearer ek_account-a',
              'Bearer ek_account-a',
            ]);
            const stopping = composed.runtime.adapter.stop({
              sessionId: composed.controlSessionId,
            });
            releaseNextOffer.resolve();
            await Promise.all([nextStart, stopping]);
          }
        } finally {
          releaseNextOffer.resolve();
          await composed.runtime.dispose();
          composed.hostLease.revoke();
          browser.restore();
        }
      },
    );

    it('keeps official auth expiry during microphone preparation as voice_auth_expired', async () => {
      const initialNow = 1_800_000_000_000;
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(initialNow);
      await environment.selectConnectedAccount('account-a');
      const request = vi.fn(async (_packet: Parameters<OpenAiMintTransport>[0]) => Object.freeze({
        status: 200,
        finalUrl: 'https://api.openai.com/v1/realtime/client_secrets',
        headers: Object.freeze({}),
        body: new TextEncoder().encode(JSON.stringify(
          createOpenAiClientAuthProviderResponse('ek_account-a', Math.floor((Date.now() + 60_000) / 1_000)),
        )),
      }));
      const browser = installVoiceWebRtcBrowserBoundary();
      vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementationOnce(async () => {
        nowSpy.mockReturnValue(initialNow + 59_500);
        return browser.allocateCapture().stream;
      });
      const composed = await environment.createRuntime(browser, { respondToDaemonAccountOperation: request });
      try {
        await expect(composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' }))
          .rejects.toMatchObject({ code: 'voice_auth_expired' });
        expect(request).toHaveBeenCalledOnce();
        expect(environment.providerFetch).not.toHaveBeenCalled();
        const snapshot = composed.runtime.adapter.getSnapshot();
        expect(snapshot).toMatchObject({ status: 'error', errorCode: 'voice_auth_expired' });
        expect(snapshot).not.toHaveProperty('hostedQuotaRecovery');
      } finally {
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        nowSpy.mockRestore();
        browser.restore();
      }
    });

    it('fails typed before OpenAI signaling when admitted auth expires during offer creation and requires a new Start', async () => {
      const initialNow = 1_800_000_000_000;
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(initialNow);
      await environment.selectConnectedAccount('account-a');
      let binding = 'account-a';
      const requestBindings: string[] = [];
      const request = vi.fn(async (packet: Parameters<OpenAiMintTransport>[0]) => {
        const admittedBinding = readMintRequestAccount(packet);
        requestBindings.push(admittedBinding);
        return Object.freeze({
          status: 200,
          finalUrl: 'https://api.openai.com/v1/realtime/client_secrets',
          headers: Object.freeze({}),
          body: new TextEncoder().encode(JSON.stringify(
            createOpenAiClientAuthProviderResponse(
              `ek_${admittedBinding}`,
              Math.floor((Date.now() + 60_000) / 1_000),
            ),
          )),
        });
      });
      const callAuthorizations: string[] = [];
      environment.providerFetch.mockImplementation(async (
        input: URL | RequestInfo,
        init?: RequestInit,
      ) => {
        const url = String(input);
        if (!url.endsWith('/v1/realtime/calls')) {
          throw new Error(`unexpected OpenAI fetch: ${url}`);
        }
        callAuthorizations.push(new Headers(init?.headers).get('authorization') ?? '');
        return new Response('v=0\r\na=openai-answer\r\n', { status: 201 });
      });
      let resolveOffer!: (offer: { type: 'offer'; sdp: string }) => void;
      const delayedOffer = new Promise<{ type: 'offer'; sdp: string }>((resolve) => {
        resolveOffer = resolve;
      });
      let resolveNextOffer!: (offer: { type: 'offer'; sdp: string }) => void;
      const nextOffer = new Promise<{ type: 'offer'; sdp: string }>((resolve) => {
        resolveNextOffer = resolve;
      });
      let offerNumber = 0;
      const offerEntered = createDeferredVoid();
      const browser = installVoiceWebRtcBrowserBoundary({ onCreatePeer: peer => {
        offerNumber += 1;
        const offer = offerNumber === 1 ? delayedOffer : nextOffer;
        peer.createOffer.mockImplementation(async () => { offerEntered.resolve(); return await offer; });
      } });
      const composed = await environment.createRuntime(browser, {
        respondToDaemonAccountOperation: request,
      });

      try {
        const firstStart = composed.runtime.adapter.start({
          sessionId: '',
          requestedTargetSessionAddress: null,
          initialContext: '',
        });
        await offerEntered.promise;
        expect(browser.peer.createOffer).toHaveBeenCalledTimes(1);
        const failedPeer = browser.peer;
        const failedStream = browser.micStream;
        const failedTrack = browser.micTrack;
        expect(requestBindings).toEqual(['account-a']);
        expect(callAuthorizations).toEqual([]);

        binding = 'account-b';
        await environment.selectConnectedAccount(binding);
        nowSpy.mockReturnValue(initialNow + 59_500);
        browser.peer.channel.open();
        resolveOffer({ type: 'offer', sdp: 'v=0\r\na=delayed-offer\r\n' });

        await expect(firstStart).rejects.toMatchObject({ code: 'voice_auth_expired' });
        expect(failedPeer.close).toHaveBeenCalledOnce();
        expect(failedTrack.readyState).toBe('ended');
        expect(requestBindings).toEqual(['account-a']);
        expect(callAuthorizations).toEqual([]);
        expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
          status: 'error',
          errorCode: 'voice_auth_expired',
        });

        const nextStart = composed.runtime.adapter.start({
          sessionId: '',
          requestedTargetSessionAddress: null,
          initialContext: '',
        }).then(
          () => null,
          (error: unknown) => error,
        );
        await waitForTestEvent(environment.subscribeNetwork, () => expect(requestBindings).toEqual([
          'account-a',
          'account-b',
        ]));
        await Promise.resolve(browser.peerCreated(1)).then(() => expect(browser.peers).toHaveLength(2));
        expect(browser.peer).not.toBe(failedPeer);
        expect(browser.peer.channel).not.toBe(failedPeer.channel);
        expect(browser.micStream).not.toBe(failedStream);
        expect(browser.micTrack).not.toBe(failedTrack);
        expect(browser.micTrack.readyState).toBe('live');
        expect(requestBindings).toEqual(['account-a', 'account-b']);
        expect(callAuthorizations).toEqual([]);
        const stopping = composed.runtime.adapter.stop({
          sessionId: composed.controlSessionId,
        });
        resolveNextOffer({ type: 'offer', sdp: 'v=0\r\na=cancelled-next-offer\r\n' });
        await Promise.all([nextStart, stopping]);
      } finally {
        resolveNextOffer({ type: 'offer', sdp: 'v=0\r\na=cleanup-next-offer\r\n' });
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
      }
    });
  });

  it('persists both finals of a turn whose payloads carry fields the adapter never reads', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      const binding = voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      );
      expect(binding).not.toBeNull();

      // Billing, positional and diagnostic fields are provider-owned and never
      // read here. A live turn that omits one, or adds one this pin has never
      // seen, must still reach Voice History with the provider's exact words.
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'evolving-user-final',
        item_id: 'evolving-user',
        transcript: 'hello, please reply out loud',
        unreleased_provider_field: { shape: 'unknown' },
      }));
      browser.peer.channel.message(JSON.stringify({
        type: 'response.output_audio_transcript.done',
        event_id: 'evolving-assistant-final',
        response_id: 'evolving-response',
        item_id: 'evolving-assistant',
        transcript: 'voice canary alpha seven confirmed',
        unreleased_provider_field: 7,
      }));

      await waitForTestEvent(storage.subscribe, () => expect(
        readCanonicalVoiceTranscriptSnapshot(binding!.conversationSessionId),
      ).toEqual([
        expect.objectContaining({ role: 'user', text: 'hello, please reply out loud' }),
        expect.objectContaining({ role: 'assistant', text: 'voice canary alpha seven confirmed' }),
      ]));

      await waitForTestEvent(storage.subscribe, () => {
        const state = storage.getState();
        const storedMessages = Object.keys(state.sessionMessages)
          .flatMap((sessionId) => readStoredSessionMessages(state, sessionId));
        expect(storedMessages).toEqual(expect.arrayContaining([
          expect.objectContaining({
            kind: 'user-text',
            text: 'hello, please reply out loud',
          }),
        ]));
      });
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it.each(['manual', 'server_vad'] as const)('submits captured input only for the admitted %s turn mode without ending Voice', async (turnDetection) => {
    const browser = installVoiceWebRtcBrowserBoundary();
    storage.setState((current) => {
      const voice = voiceSettingsParse(current.settings.voiceSettingsV1);
      const providerId = openAiEntry().providerId;
      const selected = voice.providers[providerId]!;
      const config = selected.config as Readonly<Record<string, unknown>>;
      const updatedVoice = { ...voice, providers: { ...voice.providers, [providerId]: {
        ...selected, config: { ...config, turnDetection },
      } } };
      return { ...current, settings: { ...current.settings, voiceSettingsV1: updatedVoice,
        voice: { ...updatedVoice, credentialBindings: current.settings.voice.credentialBindings } } };
    });
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;
      expect(composed.runtime.adapter.getSnapshot().canCommitInput).toBe(turnDetection === 'manual');
      const sentBefore = browser.peer.channel.sent.length;
      await composed.runtime.adapter.commitInput?.({ sessionId: composed.controlSessionId });
      const submitted = browser.peer.channel.sent.slice(sentBefore).map((value) => JSON.parse(value));
      expect(submitted).toEqual(turnDetection === 'manual'
        ? [{ type: 'input_audio_buffer.commit' }, { type: 'response.create' }]
        : []);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      expect(browser.micSession.teardown).not.toHaveBeenCalled();
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it.each([
    [false, 'manual'], [true, 'manual'], [false, 'server_vad'], [true, 'server_vad'],
  ] as const)('temporarily opens held capture and restores prior user Mute (%s, %s)', async (userMuted, turnDetection) => {
    const browser = installVoiceWebRtcBrowserBoundary();
    storage.setState((current) => {
      const voice = voiceSettingsParse(current.settings.voiceSettingsV1);
      const providerId = openAiEntry().providerId;
      const selected = voice.providers[providerId]!;
      const updatedVoice = { ...voice, providers: { ...voice.providers, [providerId]: {
        ...selected, config: { ...selected.config as Readonly<Record<string, unknown>>, turnDetection },
      } } };
      return { ...current, settings: { ...current.settings, voiceSettingsV1: updatedVoice,
        voice: { ...updatedVoice, credentialBindings: current.settings.voice.credentialBindings } } };
    });
    const composed = await environment.createRuntime(browser);
    let lifecycle: ReturnType<typeof createVoiceSessionLifecycleController> | null = null;
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(browser.peer.createDataChannel).toHaveBeenCalled());
      browser.peer.channel.open();
      await starting;
      await composed.runtime.adapter.setMuted({ sessionId: composed.controlSessionId, muted: userMuted });
      expect(composed.runtime.adapter.getSnapshot().canHoldToTalk).toBe(true);
      const send = browser.peer.channel.send.bind(browser.peer.channel);
      browser.peer.channel.send = (value: string) => {
        const event = JSON.parse(value);
        if (event.type === 'input_audio_buffer.clear' || event.type === 'input_audio_buffer.commit') {
          expect(browser.micTrack.enabled).toBe(false);
        }
        if (event.type === 'input_audio_buffer.commit') {
          expect(browser.micSession.setMuted).toHaveBeenLastCalledWith(true);
        }
        send(value);
      };
      const sentBefore = browser.peer.channel.sent.length;
      const held = composed.runtime.adapter.beginHoldToTalk?.({ sessionId: composed.controlSessionId });
      expect(held).toBeTruthy();
      expect(await held!.ready).toBe(true);
      expect(browser.micSession.setMuted).toHaveBeenLastCalledWith(false);
      expect(composed.runtime.adapter.getSnapshot().micMuted ?? false).toBe(userMuted);
      await held!.release();
      await held!.release();
      expect(browser.micSession.setMuted).toHaveBeenLastCalledWith(userMuted);
      expect(composed.runtime.adapter.getSnapshot().micMuted ?? false).toBe(userMuted);
      const sent = browser.peer.channel.sent.slice(sentBefore).map((value) => JSON.parse(value));
      expect(sent.filter(event => event.type !== 'session.update')).toEqual([
        { type: 'input_audio_buffer.clear' }, { type: 'input_audio_buffer.commit' }, { type: 'response.create' },
      ]);
      // One held turn ends when the person lets go; the hands-free turn detection returns after it.
      expect(sent.map(event => event.type === 'session.update' ? event.session.audio.input.turn_detection?.type ?? null : event.type))
        .toEqual(turnDetection === 'manual'
          ? ['input_audio_buffer.clear', 'input_audio_buffer.commit', 'response.create']
          : [null, 'input_audio_buffer.clear', 'input_audio_buffer.commit', 'response.create', 'server_vad']);
      if (userMuted) {
        lifecycle = createVoiceSessionLifecycleController({ getRegistry: getVoiceAdapterRegistry });
        lifecycle.setConfiguredProviderId(composed.runtime.adapter.id);
        const nextHold = composed.runtime.adapter.beginHoldToTalk?.({ sessionId: composed.controlSessionId });
        expect(await nextHold!.ready).toBe(true);
        const suspension = await lifecycle.suspendInput(composed.controlSessionId);
        expect(suspension).not.toBeNull();
        await nextHold!.release();
        expect(browser.peer.channel.sent.filter((value) => JSON.parse(value).type === 'input_audio_buffer.commit')).toHaveLength(1);
        expect(browser.micTrack.enabled).toBe(false);
        await suspension!.release();
      }
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
    } finally {
      await lifecycle?.dispose();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it.each(['cancel', 'stale', 'early_release', 'stopped', 'pending_capture', 'reconnected'] as const)(
    'retires held capture without committing a cancelled turn through the real owner (%s)', async (outcome) => {
      const browser = installVoiceWebRtcBrowserBoundary();
      storage.setState(current => {
        const voice = voiceSettingsParse(current.settings.voiceSettingsV1);
        const providerId = openAiEntry().providerId;
        const selected = voice.providers[providerId]!;
        const updated = { ...voice, providers: { ...voice.providers, [providerId]: {
          ...selected, config: { ...selected.config as Readonly<Record<string, unknown>>, turnDetection: 'manual' },
        } } };
        return { ...current, settings: { ...current.settings, voiceSettingsV1: updated,
          voice: { ...updated, credentialBindings: current.settings.voice.credentialBindings } } };
      });
      const composed = await environment.createRuntime(browser);
      const captureOpening = createDeferredVoid();
      try {
        const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
        await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events'));
        browser.peer.channel.open();
        await starting;
        await composed.runtime.adapter.setMuted({ sessionId: composed.controlSessionId, muted: true });
        const attemptPeer = browser.peer;
        const attemptTrack = browser.micTrack;
        expect(attemptTrack.enabled).toBe(false);
        const sentBefore = attemptPeer.channel.sent.length;

        if (outcome === 'pending_capture') {
          // Observe the physical track write without replacing WebMicSession.
          // Release runs in the following browser microtask, before the real
          // async hold-admission operation has acknowledged capture readiness.
          let enabled = attemptTrack.enabled;
          Object.defineProperty(attemptTrack, 'enabled', {
            configurable: true,
            get: () => enabled,
            set: (value: boolean) => { enabled = value; if (value) captureOpening.resolve(); },
          });
        }
        if (outcome === 'early_release') {
          attemptPeer.channel.bufferedAmount = VOICE_WEBRTC_LIMITS.outboundBufferedBytes;
        }
        const held = composed.runtime.adapter.beginHoldToTalk?.({ sessionId: composed.controlSessionId });
        expect(held).toBeTruthy();
        if (outcome === 'early_release') {
          await waitForTestEvent(attemptPeer.channel.subscribe, () => expect(attemptPeer.channel.bufferedAmountLowThreshold).toBeGreaterThan(0));
          const release = held!.release();
          attemptPeer.channel.drainTo(0);
          await release;
          expect(await held!.ready).toBe(false);
        } else if (outcome === 'pending_capture') {
          await captureOpening.promise;
          await held!.release();
          expect(await held!.ready).toBe(false);
        } else {
          expect(await held!.ready).toBe(true);
          expect(attemptTrack.enabled).toBe(true);
          if (outcome === 'cancel') await held!.cancel();
          if (outcome === 'stale') {
            storage.setState(current => {
              const voice = voiceSettingsParse(current.settings.voiceSettingsV1);
              const updated = { ...voice, providerId: null };
              return { ...current, settings: { ...current.settings, voiceSettingsV1: updated,
                voice: { ...updated, credentialBindings: current.settings.voice.credentialBindings } } };
            });
          }
          if (outcome === 'stopped') await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
          if (outcome === 'reconnected') {
            const reconnect = composed.requestReconnect();
            await Promise.resolve(browser.peerCreated(1)).then(() => expect(browser.peers).toHaveLength(2));
            const reconnectPeer = browser.peers[1]!;
            await Promise.resolve(reconnectPeer.dataChannelCreated).then(() => expect(reconnectPeer.createDataChannel).toHaveBeenCalledWith('oai-events'));
            expect(reconnectPeer).not.toBe(attemptPeer);
            expect(reconnectPeer.channel).not.toBe(attemptPeer.channel);
            reconnectPeer.channel.open();
            await expect(reconnect).resolves.toBe(true);
          }
          await held!.release();
        }
        await held!.release();
        await held!.cancel();
        const heldControls = attemptPeer.channel.sent.slice(sentBefore).map(value => JSON.parse(value));
        expect(heldControls.length).toBeGreaterThanOrEqual(1);
        expect(heldControls.every(event => event.type === 'input_audio_buffer.clear')).toBe(true);
        expect(browser.peers.slice(1).flatMap(peer => peer.channel.sent).map(value => JSON.parse(value)).filter(event => (
          event.type === 'input_audio_buffer.commit' || event.type === 'response.create'
        ))).toEqual([]);
        if (outcome === 'stopped') {
          expect(browser.micSession.getStream()).toBeNull();
          // MediaStreamTrack.stop ends capture; its enabled flag may remain
          // true and is not an activity oracle once the owning stream is gone.
          expect(attemptTrack.stop).toHaveBeenCalledOnce();
          expect(attemptTrack.readyState).toBe('ended');
          expect(attemptPeer.close).toHaveBeenCalledOnce();
        } else {
          expect(attemptTrack.enabled).toBe(false);
          expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'connected', micMuted: true });
          expect(browser.micSession.getStream()).not.toBeNull();
          expect(browser.peer.channel.readyState).toBe('open');
        }
      } finally {
        browser.peers.forEach(peer => peer.channel.drainTo(0));
        await composed.runtime.dispose();
        composed.hostLease.revoke();
        browser.restore();
      }
    },
  );

  it('transcribes and answers a committed user turn taken while the assistant is idle', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      // Without a configured transcription model the provider keeps every
      // committed input item at `transcript: null`, so Happier never receives
      // the user side of the conversation.
      expect(composed.requestAccountOperation).toHaveBeenCalledWith(
        expect.objectContaining({
          operationId: 'client-auth',
          parameters: expect.objectContaining({
            body: expect.objectContaining({
              session: expect.objectContaining({
                audio: expect.objectContaining({
                  input: expect.objectContaining({
                    transcription: { model: expect.stringMatching(/^\S+$/u) },
                  }),
                }),
              }),
            }),
          }),
        }),
      );

      browser.peer.channel.message(JSON.stringify({
        type: 'input_audio_buffer.speech_started',
        event_id: 'idle-turn-speech-started',
        item_id: 'idle-turn-user',
        audio_start_ms: 0,
      }));
      browser.peer.channel.message(JSON.stringify({
        type: 'input_audio_buffer.speech_stopped',
        event_id: 'idle-turn-speech-stopped',
        item_id: 'idle-turn-user',
        audio_end_ms: 1_200,
      }));

      // Response creation is client-owned for this provider, so a plain turn
      // that interrupts nothing is answered only if the host creates it.
      await waitForTestEvent(browser.peer.channel.subscribe, () => expect(browser.peer.channel.sent.map(
        (value) => (JSON.parse(value) as Readonly<{ type?: unknown }>).type,
      )).toContain('response.create'));
      expect(browser.peer.channel.sent.filter(
        (value) => (JSON.parse(value) as Readonly<{ type?: unknown }>).type === 'response.create',
      )).toHaveLength(1);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('persists every final of a live-shaped OpenAI session across two turns', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      const binding = voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      );
      expect(binding).not.toBeNull();

      // The real `oai-events` channel opens with `session.created` and then
      // streams a full ladder per turn. Replay that exact ordering, including
      // the epoch reset the session boundary performs, so the composed gate
      // exercises the sequence a live conversation actually produces.
      for (const event of buildLiveShapedOpenAiTurnEvents()) {
        browser.peer.channel.message(JSON.stringify(event));
      }

      await waitForTestEvent(storage.subscribe, () => expect(
        readCanonicalVoiceTranscriptSnapshot(binding!.conversationSessionId),
      ).toEqual([
        expect.objectContaining({
          role: 'user',
          final: true,
          text: 'Please reply out loud with exactly these words: History Canary Delta 92.',
        }),
        expect.objectContaining({
          role: 'assistant',
          final: true,
          text: 'History canary delta 9 2',
        }),
        expect.objectContaining({
          role: 'user',
          final: true,
          text: 'Say it one more time.',
        }),
        expect.objectContaining({
          role: 'assistant',
          final: true,
          text: 'History canary delta 9 2 again',
        }),
      ]));

      await waitForTestEvent(storage.subscribe, () => expect(readStoredSessionMessages(
        storage.getState(),
        OPENAI_HISTORY_SESSION_ID,
      )).toEqual([
        expect.objectContaining({
          kind: 'user-text',
          text: 'Please reply out loud with exactly these words: History Canary Delta 92.',
        }),
        expect.objectContaining({ kind: 'agent-text' }),
        expect.objectContaining({
          kind: 'user-text',
          text: 'Say it one more time.',
        }),
        expect.objectContaining({ kind: 'agent-text' }),
      ]));
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('settles an admitted final before End Voice releases the direct-media carrier', async () => {
    const writeStarted = createDeferredVoid();
    const releaseWrite = createDeferredVoid();
    let transcriptSequence = 0;
    transcriptRequest.mockImplementation(async (
      input: URL | RequestInfo,
      init?: RequestInit,
    ) => {
      const url = String(input);
      const homeResponse = await homeRequest(input, init);
      if (homeResponse) return homeResponse;
      if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) {
        return new Response('{}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      expect(url).toBe(
        `https://openai-composed.example.test/v2/sessions/${OPENAI_HISTORY_SESSION_ID}/messages`,
      );
      expect(init?.method).toBe('POST');
      const body = JSON.parse(String(init?.body)) as Readonly<{
        localId: string;
      }>;
      transcriptSequence += 1;
      writeStarted.resolve();
      await releaseWrite.promise;
      return new Response(JSON.stringify({
        didWrite: true,
        message: {
          id: `openai-history-settled-${transcriptSequence}`,
          seq: transcriptSequence,
          localId: body.localId,
          createdAt: Date.now(),
        },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'end-voice-settlement-final',
        item_id: 'end-voice-settlement-turn',
        content_index: 0,
        transcript: 'survive immediate End Voice',
        usage: { type: 'duration', seconds: 1 },
      }));
      await writeStarted.promise;

      let stopSettled = false;
      const stopping = composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      }).then(() => {
        stopSettled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(stopSettled).toBe(false);
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).not.toBeNull();

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'late-after-end-final',
        item_id: 'late-after-end-turn',
        content_index: 0,
        transcript: 'must stay fenced',
        usage: { type: 'duration', seconds: 1 },
      }));
      releaseWrite.resolve();
      await stopping;

      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toBeNull();
      expect(readStoredSessionMessages(
        storage.getState(),
        OPENAI_HISTORY_SESSION_ID,
      )).toEqual([
        expect.objectContaining({
          kind: 'user-text',
          text: 'survive immediate End Voice',
        }),
      ]);
      expect(transcriptRequest.mock.calls.filter(
        ([input]) => String(input).endsWith(
          `/v2/sessions/${OPENAI_HISTORY_SESSION_ID}/messages`,
        ),
      )).toHaveLength(1);
    } finally {
      releaseWrite.resolve();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('marks an interrupted assistant turn only after its authoritative transcript row is persisted', async () => {
    const assistantWriteStarted = createDeferredVoid();
    const releaseAssistantWrite = createDeferredVoid();
    let transcriptSequence = 0;
    transcriptRequest.mockImplementation(async (
      input: URL | RequestInfo,
      init?: RequestInit,
    ) => {
      const url = String(input);
      const homeResponse = await homeRequest(input, init);
      if (homeResponse) return homeResponse;
      if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) {
        return new Response('{}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      expect(url).toBe(
        `https://openai-composed.example.test/v2/sessions/${OPENAI_HISTORY_SESSION_ID}/messages`,
      );
      expect(init?.method).toBe('POST');
      const body = JSON.parse(String(init?.body)) as Readonly<{
        localId: string;
      }>;
      if (transcriptSequence === 0) {
        assistantWriteStarted.resolve();
        await releaseAssistantWrite.promise;
      }
      transcriptSequence += 1;
      return new Response(JSON.stringify({
        didWrite: true,
        message: {
          id: `openai-history-interrupted-${transcriptSequence}`,
          seq: transcriptSequence,
          localId: body.localId,
          createdAt: Date.now(),
        },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser, {
      readPlaybackCursorMs: () => 250,
    });

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      const cancellationSent = createDeferredVoid();
      const send = browser.peer.channel.send.bind(browser.peer.channel);
      vi.spyOn(browser.peer.channel, 'send').mockImplementation(value => {
        send(value);
        if ((JSON.parse(value) as Readonly<{ type?: unknown }>).type === 'response.cancel') {
          cancellationSent.resolve();
        }
      });
      browser.peer.channel.message(JSON.stringify({
        type: 'output_audio_buffer.started',
        event_id: 'interrupted-audio-started',
        response_id: 'interrupted-response',
      }));
      browser.peer.channel.message(JSON.stringify({
        type: 'response.output_audio_transcript.done',
        event_id: 'interrupted-assistant-final',
        response_id: 'interrupted-response',
        item_id: 'interrupted-assistant',
        output_index: 0,
        content_index: 0,
        transcript: 'This response was interrupted.',
      }));
      await assistantWriteStarted.promise;
      await new Promise((resolve) => setTimeout(resolve, 900));

      browser.peer.channel.message(JSON.stringify({
        type: 'input_audio_buffer.speech_started',
        event_id: 'interrupted-user-speech-started',
        item_id: 'interrupted-user',
        audio_start_ms: 250,
      }));
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'interrupted-user-final',
        item_id: 'interrupted-user',
        content_index: 0,
        transcript: 'Please stop and answer this question.',
        usage: { type: 'duration', seconds: 1 },
      }));

      await cancellationSent.promise;
      expect(
        browser.peer.channel.sent.some((value) => (
          (JSON.parse(value) as Readonly<{ type?: unknown }>).type === 'response.cancel'
        )),
      ).toBe(true);
      expect(readStoredSessionMessages(
        storage.getState(),
        OPENAI_HISTORY_SESSION_ID,
      )).toEqual([]);

      releaseAssistantWrite.resolve();
      await waitForTestEvent(storage.subscribe, () => expect(
        readStoredSessionMessages(
          storage.getState(),
          OPENAI_HISTORY_SESSION_ID,
        ),
      ).toHaveLength(2));
      await waitForTestEvent(storage.subscribe, () => expect(selectVoiceTranscriptEntriesForConversationSession(
        storage.getState(),
        OPENAI_HISTORY_SESSION_ID,
      )).toEqual([
        expect.objectContaining({
          kind: 'assistant',
          text: 'This response was interrupted.',
          interrupted: true,
        }),
        expect.objectContaining({
          kind: 'user',
          text: 'Please stop and answer this question.',
        }),
      ]));
    } finally {
      releaseAssistantWrite.resolve();
      await composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      }).catch(() => {});
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('clears the active carrier without ending the retained Voice attempt', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    let discoveredSessionId: string | null = OPENAI_HISTORY_SESSION_ID;
    const deleteSession = vi.fn(async (sessionId: string) => {
      expect(sessionId).toBe(discoveredSessionId);
      discoveredSessionId = null;
    });
    const consumer = createVoiceHistoryConsumer({
      readScopeKey: () => 'server/account',
      captureScope: async () => ({ key: 'server/account' }),
      discoverHistorySession: async () => discoveredSessionId,
      refreshSessionMessages: async () => undefined,
      loadOlderMessages: async () => ({
        loaded: 0,
        hasMore: false,
        status: 'no_more',
      }),
      readMessages: (sessionId) =>
        readStoredSessionMessages(storage.getState(), sessionId),
      readMessagesRevision: (sessionId) =>
        storage.getState().sessionMessages[sessionId]?.messagesVersion ?? 0,
      subscribeHistorySources: (listener) => storage.subscribe(() => { listener(); }),
      resolveProviderLabel: () => 'OpenAI Realtime',
      retireLocalSession: (sessionId) =>
        storage.getState().deleteSession(sessionId),
      runCarrierOperation: runVoiceTranscriptHistoryCarrierOperation,
      now: () => new Date('2026-07-29T12:34:56.000Z'),
    });

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      await consumer.open();
      await expect(consumer.clear(deleteSession)).resolves.toEqual({ cleared: true });
      expect(deleteSession).toHaveBeenCalledTimes(1);
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )?.conversationSessionId).toBe(OPENAI_HISTORY_SESSION_ID);
      expect(storage.getState().sessions[OPENAI_HISTORY_SESSION_ID])
        .toBeUndefined();

      await composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      });
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toBeNull();
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('lets a cross-device carrier deletion win without ending Voice and binds only later finals to a recreated carrier', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const recreatedSessionId = 'voice-history-openai-cross-device-recreated';
    const oldWriteStarted = createDeferredVoid();
    const releaseOldWrite = createDeferredVoid();
    const rebindStarted = createDeferredVoid();
    const releaseRebind = createDeferredVoid();
    const transcriptWrites: Array<Readonly<{
      sessionId: string;
      localId: string;
    }>> = [];
    let nextTranscriptSeq = 100;
    const ensureHistorySession = vi.fn(async (init: RequestInit) => {
        rebindStarted.resolve();
        await releaseRebind.promise;
        return sessionHttp.createSessionFromPost(recreatedSessionId, init);
      });
    environment.historySessionPost = ensureHistorySession;

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'cross-device-committed-before-delete',
        item_id: 'cross-device-committed-before-delete',
        content_index: 0,
        transcript: 'delete this committed history',
        usage: { type: 'duration', seconds: 1 },
      }));
      await waitForTestEvent(storage.subscribe, () => expect(
        readStoredSessionMessages(
          storage.getState(),
          OPENAI_HISTORY_SESSION_ID,
        ),
      ).toEqual([
        expect.objectContaining({
          kind: 'user-text',
          text: 'delete this committed history',
        }),
      ]));

      transcriptRequest.mockImplementation(async (
        input: URL | RequestInfo,
        init?: RequestInit,
      ) => {
      const url = String(input);
      const homeResponse = await homeRequest(input, init);
      if (homeResponse) return homeResponse;
      if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) {
          return new Response('{}', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        const match = url.match(/\/v2\/sessions\/([^/]+)\/messages$/u);
        if (!match) throw new Error(`unexpected transcript request: ${url}`);
        const sessionId = decodeURIComponent(match[1]!);
        const body = JSON.parse(String(init?.body)) as Readonly<{
          localId: string;
        }>;
        transcriptWrites.push({ sessionId, localId: body.localId });
        if (sessionId === OPENAI_HISTORY_SESSION_ID) {
          oldWriteStarted.resolve();
          await releaseOldWrite.promise;
          nextTranscriptSeq += 1;
          return new Response(JSON.stringify({
            didWrite: true,
            message: {
              id: `openai-history-deleted-late-ack-${nextTranscriptSeq}`,
              seq: nextTranscriptSeq,
              localId: body.localId,
              createdAt: Date.now(),
            },
          }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        expect(sessionId).toBe(recreatedSessionId);
        nextTranscriptSeq += 1;
        return new Response(JSON.stringify({
          didWrite: true,
          message: {
            id: `openai-history-cross-device-${nextTranscriptSeq}`,
            seq: nextTranscriptSeq,
            localId: body.localId,
            createdAt: Date.now(),
          },
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      });

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'cross-device-admitted-before-delete',
        item_id: 'cross-device-admitted-before-delete',
        content_index: 0,
        transcript: 'do not retry this admitted final',
        usage: { type: 'duration', seconds: 1 },
      }));
      await oldWriteStarted.promise;

      handleDeleteSessionSocketUpdate({
        sessionId: OPENAI_HISTORY_SESSION_ID,
        serverId: null,
        deleteSession: (sessionId, serverId) => storage.getState().deleteSession(sessionId, serverId),
        removeSessionEncryption: vi.fn(),
        removeProjectManagerSession: vi.fn(),
        clearScmStatusForSession: vi.fn(),
        log: { log: vi.fn() },
      });

      sessionHttp.replaceSession(OPENAI_HISTORY_SESSION_ID);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      expect(browser.micSession.teardown).not.toHaveBeenCalled();
      expect(storage.getState().sessions[OPENAI_HISTORY_SESSION_ID]).toBeUndefined();
      expect(storage.getState().sessionMessages[OPENAI_HISTORY_SESSION_ID]).toBeUndefined();

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'cross-device-final-after-delete-1',
        item_id: 'cross-device-final-after-delete-1',
        content_index: 0,
        transcript: 'persist first after the deletion boundary',
        usage: { type: 'duration', seconds: 1 },
      }));
      await rebindStarted.promise;
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'cross-device-final-after-delete-2',
        item_id: 'cross-device-final-after-delete-2',
        content_index: 0,
        transcript: 'persist second after the deletion boundary',
        usage: { type: 'duration', seconds: 1 },
      }));
      expect(ensureHistorySession).toHaveBeenCalledTimes(1);
      releaseRebind.resolve();
      releaseOldWrite.resolve();

      await waitForTestEvent(environment.subscribeNetwork, () => expect(ensureHistorySession).toHaveBeenCalledTimes(1));
      await waitForTestEvent(voiceSessionBindingStore.subscribe, () => expect(
        voiceSessionBindingStore.getState().getByControlSessionId(
          composed.controlSessionId,
        )?.conversationSessionId,
      ).toBe(recreatedSessionId));
      await waitForTestEvent(storage.subscribe, () => expect(
        readStoredSessionMessages(storage.getState(), recreatedSessionId),
      ).toEqual([
        expect.objectContaining({
          kind: 'user-text',
          text: 'persist first after the deletion boundary',
        }),
        expect.objectContaining({
          kind: 'user-text',
          text: 'persist second after the deletion boundary',
        }),
      ]));
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'cross-device-final-after-delete-2',
        item_id: 'cross-device-final-after-delete-2',
        content_index: 0,
        transcript: 'persist second after the deletion boundary',
        usage: { type: 'duration', seconds: 1 },
      }));
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(transcriptWrites.filter(
        ({ sessionId }) => sessionId === OPENAI_HISTORY_SESSION_ID,
      )).toHaveLength(1);
      expect(transcriptWrites.filter(
        ({ sessionId }) => sessionId === recreatedSessionId,
      )).toHaveLength(2);
      expect(storage.getState().sessions[OPENAI_HISTORY_SESSION_ID]).toBeUndefined();
      expect(storage.getState().sessionMessages[OPENAI_HISTORY_SESSION_ID]).toBeUndefined();
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
    } finally {
      releaseOldWrite.resolve();
      releaseRebind.resolve();
      await composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      }).catch(() => {});
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('drains an admitted final through End Voice without leaving its recreated carrier bound', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const recreatedSessionId = 'voice-history-openai-stop-during-rebind';
    const recreatedTranscriptMessageUrl = transcriptMessageUrl(recreatedSessionId);
    const ensureStarted = createDeferredVoid();
    const releaseEnsure = createDeferredVoid();
    environment.historySessionPost = async (init: RequestInit) => {
      ensureStarted.resolve();
      await releaseEnsure.promise;
      return sessionHttp.createSessionFromPost(recreatedSessionId, init);
    };

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      handleDeleteSessionSocketUpdate({
        sessionId: OPENAI_HISTORY_SESSION_ID,
        serverId: null,
        deleteSession: (sessionId, serverId) => storage.getState().deleteSession(sessionId, serverId),
        removeSessionEncryption: vi.fn(),
        removeProjectManagerSession: vi.fn(),
        clearScmStatusForSession: vi.fn(),
        log: { log: vi.fn() },
      });
      sessionHttp.replaceSession(OPENAI_HISTORY_SESSION_ID);
      allowedTranscriptMessageUrls.add(recreatedTranscriptMessageUrl);
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'cross-device-stop-race-final',
        item_id: 'cross-device-stop-race-final',
        content_index: 0,
        transcript: 'drain through End Voice',
        usage: { type: 'duration', seconds: 1 },
      }));
      await ensureStarted.promise;

      let stopSettled = false;
      const stopping = composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      }).then(() => {
        stopSettled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(stopSettled).toBe(false);
      releaseEnsure.resolve();
      await stopping;
      await waitForTestEvent(storage.subscribe, () => expect(
        storage.getState().sessions[recreatedSessionId],
      ).toBeDefined());

      await waitForTestEvent(storage.subscribe, () => expect(readStoredSessionMessages(
        storage.getState(),
        recreatedSessionId,
      )).toEqual([
        expect.objectContaining({
          kind: 'user-text',
          text: 'drain through End Voice',
        }),
      ]));
      expect(transcriptRequest.mock.calls.filter(
        ([input]) => String(input) === recreatedTranscriptMessageUrl,
      )).toHaveLength(1);
      expect(transcriptRequest.mock.calls.filter(
        ([input]) => String(input) === transcriptMessageUrl(OPENAI_HISTORY_SESSION_ID),
      )).toHaveLength(0);
      expect(storage.getState().sessions[OPENAI_HISTORY_SESSION_ID]).toBeUndefined();
      expect(storage.getState().sessionMessages[OPENAI_HISTORY_SESSION_ID]).toBeUndefined();
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toBeNull();
      expect(voiceSessionBindingStore.getState().getByConversationSessionId(
        recreatedSessionId,
      )).toBeNull();
    } finally {
      releaseEnsure.resolve();
      await composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      }).catch(() => {});
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('persists a final and its correction in order when both arrive before typed-turn acceptance', async () => {
    const carrierId = 'voice-history-openai-typed-barrier-final-correction';
    storage.setState((current) => ({
      ...current,
      sessions: {
        ...current.sessions,
        [carrierId]: createSessionFixture({
          id: carrierId,
          serverId: getActiveServerSnapshot().serverId,
          active: false,
          encryptionMode: 'plain',
          metadata: {
            path: '/voice-transcript-history',
            host: 'happier.test',
            ...buildVoiceTranscriptHistorySessionMetadata(),
          },
        }),
      },
    }) as never);
    allowedTranscriptMessageUrls.add(transcriptMessageUrl(carrierId));
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser, {
      initialConversationSessionId: carrierId,
    });
    const acceptanceStarted = createDeferredVoid();
    const releaseAcceptance = createDeferredVoid();
    let typedTurn: Promise<void> | null = null;

    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      typedTurn = composed.runtime.adapter.prepareTextTurn!({ controlSessionId: composed.controlSessionId, conversationSessionId: carrierId, text: 'hold final and correction until accepted' })({ localId: 'typed-barrier-final-correction', deliveryCommand: 'interrupt_and_send', onAccepted: async () => {
          acceptanceStarted.resolve();
          await releaseAcceptance.promise;
        } });
      await acceptanceStarted.promise;

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-chain-final',
        item_id: 'typed-chain-item',
        content_index: 0,
        transcript: 'provider final A',
        usage: { type: 'duration', seconds: 1 },
      }));
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-chain-correction',
        item_id: 'typed-chain-item',
        content_index: 0,
        transcript: 'provider corrected B before acceptance',
        usage: { type: 'duration', seconds: 1 },
      }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(transcriptRequest.mock.calls.filter(
        ([input]) => String(input) === transcriptMessageUrl(carrierId),
      )).toHaveLength(0);

      releaseAcceptance.resolve();
      await typedTurn;
      await waitForTestEvent(environment.subscribeNetwork, () => expect(transcriptRequest.mock.calls.filter(
        ([input]) => String(input) === transcriptMessageUrl(carrierId),
      )).toHaveLength(2));
      const writes = transcriptRequest.mock.calls
        .filter(([input]) => String(input) === transcriptMessageUrl(carrierId))
        .map(([, init]) => JSON.parse(String(init?.body)) as Readonly<{
          content: Readonly<{
            t: 'plain';
            v: Readonly<{ content: Readonly<{ text: string }> }>;
          }>;
        }>);
      expect(writes.map((write) => write.content.v.content.text)).toEqual([
        'provider final A',
        'provider corrected B before acceptance',
      ]);
      expect(readCanonicalVoiceTranscriptSnapshot(carrierId)).toEqual([
        expect.objectContaining({
          itemId: 'typed-chain-item',
          text: 'provider corrected B before acceptance',
          revision: 2,
          corrected: true,
        }),
      ]);
    } finally {
      releaseAcceptance.resolve();
      await typedTurn?.catch(() => {});
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId }).catch(() => {});
      await composed.runtime.dispose().catch(() => {});
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('surfaces a real offline Home transcript refusal through the existing failure owner', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      const home = getActiveServerSnapshot();
      const beforeRows = readStoredSessionMessages(storage.getState(), OPENAI_HISTORY_SESSION_ID);
      const beforeLogs = log.getCount();
      const beforeWrites = transcriptRequest.mock.calls.length;
      // A genuine HTTP transport failure drives the real supervisor/storage
      // projection; neither scoped admission nor transcript persistence is mocked.
      setRuntimeFetch(async () => { throw new TypeError('offline Home boundary'); });
      await expect(runtimeFetchWithServerReachability({
        serverUrl: home.serverUrl,
        token: accountConnection!.credentials.token,
        url: `${home.serverUrl}/v1/artifacts`,
        init: { method: 'GET' },
      })).rejects.toThrow('offline Home boundary');
      await waitForTestEvent(storage.subscribe, () => expect(storage.getState().endpointStatus).toBe('offline'));

      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'offline-final',
        item_id: 'offline-final',
        content_index: 0,
        transcript: 'private offline words',
        usage: { type: 'duration', seconds: 1 },
      }));
      await waitForTestEvent(notify => log.onChange(notify), () => {
        const failures = log.getLogs().slice(beforeLogs)
          .filter(line => line.startsWith('[voiceRuntimeFailure] '))
          .map(line => JSON.parse(line.slice('[voiceRuntimeFailure] '.length)) as unknown);
        expect(failures).toContainEqual(expect.objectContaining({
          outcome: 'transcript_dropped',
          kind: 'transcript_persist_failed',
        }));
      });
      expect(log.getLogs().slice(beforeLogs).join('\n')).not.toContain('private offline words');
      expect(transcriptRequest.mock.calls.length).toBe(beforeWrites);
      expect(readStoredSessionMessages(storage.getState(), OPENAI_HISTORY_SESSION_ID)).toEqual(beforeRows);
    } finally {
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId }).catch(() => {});
      await composed.runtime.dispose().catch(() => {});
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('commits an A final admitted before a typed acceptance barrier after B replaces its carrier authority', async () => {
    const recreatedCarrierId = 'voice-history-openai-typed-barrier-recreated';
    storage.setState((current) => ({
      ...current,
      sessions: {
        ...current.sessions,
        [recreatedCarrierId]: createSessionFixture({
          id: recreatedCarrierId,
          serverId: getActiveServerSnapshot().serverId,
          active: false,
          encryptionMode: 'plain',
          metadata: {
            path: '/voice-transcript-history',
            host: 'happier.test',
            ...buildVoiceTranscriptHistorySessionMetadata(),
          },
        }),
      },
    }) as never);
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser, {
      initialConversationSessionId: recreatedCarrierId,
    });
    const typedAcceptanceStarted = createDeferredVoid();
    const releaseTypedAcceptance = createDeferredVoid();
    const aWriteStarted = createDeferredVoid();
    const releaseAWrite = createDeferredVoid();
    const transcriptWrites: string[] = [];
    let nextTranscriptSequence = 800;
    let replacementAssembly: Awaited<ReturnType<typeof createBuiltinVoiceAdapterAssembly>> | null = null;
    let replacementAdapter: Awaited<ReturnType<typeof createBuiltinVoiceAdapterAssembly>>['adapters'][number] | null = null;
    let replacementBrowser: ReturnType<typeof installVoiceWebRtcBrowserBoundary> | null = null;
    let typedTurn: Promise<void> | null = null;

    transcriptRequest.mockImplementation(async (
      input: URL | RequestInfo,
      init?: RequestInit,
    ) => {
      const url = String(input);
      const homeResponse = await homeRequest(input, init);
      if (homeResponse) return homeResponse;
      if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) {
        return new Response('{}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      const match = url.match(/\/v2\/sessions\/([^/]+)\/messages$/u);
      if (!match) throw new Error(`unexpected transcript request: ${url}`);
      expect(decodeURIComponent(match[1]!)).toBe(recreatedCarrierId);
      const body = JSON.parse(String(init?.body)) as Readonly<{ localId: string }>;
      transcriptWrites.push(body.localId);
      if (transcriptWrites.length === 1) {
        aWriteStarted.resolve();
        await releaseAWrite.promise;
      }
      nextTranscriptSequence += 1;
      return new Response(JSON.stringify({
        didWrite: true,
        message: {
          id: `openai-history-typed-barrier-${nextTranscriptSequence}`,
          seq: nextTranscriptSequence,
          localId: body.localId,
          createdAt: Date.now(),
        },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    try {
      // Concurrent Sync domain reads must be HTTP responses, not synthetic
      // network failures that revoke this fixture Home's transcript admission.
      const home = getActiveServerSnapshot();
      const response = await runtimeFetchWithServerReachability({
        serverUrl: home.serverUrl,
        token: accountConnection!.credentials.token,
        url: `${home.serverUrl}/v1/artifacts`,
        init: { method: 'GET' },
      });
      expect(response.status).toBe(404);
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      typedTurn = composed.runtime.adapter.prepareTextTurn!({ controlSessionId: composed.controlSessionId, conversationSessionId: recreatedCarrierId, text: 'hold canonical projection until acceptance' })({ localId: 'typed-barrier-a', deliveryCommand: 'interrupt_and_send', onAccepted: async () => {
          typedAcceptanceStarted.resolve();
          await releaseTypedAcceptance.promise;
        } });
      await typedAcceptanceStarted.promise;

      // This final is current and authoritative in A, but its visible projection
      // must remain after the typed turn's `onAccepted` boundary.
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-barrier-a-final',
        item_id: 'typed-barrier-a-final',
        content_index: 0,
        transcript: 'persist admitted A final once',
        usage: { type: 'duration', seconds: 1 },
      }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(transcriptWrites).toEqual([]);

      // B replaces A through the registered OpenAI adapter, with a separate
      // peer and microphone fixture, but receives the same recreated carrier.
      replacementBrowser = installVoiceWebRtcBrowserBoundary();
      vi.stubGlobal('window', Object.freeze({}));
      vi.stubGlobal('document', Object.freeze({}));
      vi.spyOn(realtimeMicSession, 'createRealtimeMicSession')
        .mockImplementation(replacementBrowser.createMicSession);
      replacementAssembly = (await createBuiltinVoiceAdapterAssembly());
      const replacementHost = getCurrentBundledConversationRuntimeHost();
      if (!replacementHost) throw new Error('replacement Voice generation did not become current');
      replacementAdapter = getExternalVoiceProviderRegistration(
        openAiEntry().providerId,
      )?.adapter ?? null;
      if (!replacementAdapter) throw new Error('replacement OpenAI adapter did not register');
      expect(replacementAssembly.adapters).toContain(replacementAdapter);

      const replacementStarting = replacementAdapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(replacementBrowser!.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        replacementBrowser!.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      const replacementPeer = replacementBrowser.peer;
      replacementPeer.channel.open();
      await replacementStarting;

      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toMatchObject({
        conversationSessionId: recreatedCarrierId,
        adapterId: openAiEntry().providerId,
      });
      expect(replacementAdapter.getSnapshot()).toMatchObject({
        sessionId: composed.controlSessionId,
        status: 'connected',
      });
      expect(replacementHost.machine.getSnapshot()).toMatchObject({
        controlSessionId: composed.controlSessionId,
        adapterId: openAiEntry().providerId,
        state: 'connected',
      });

      // A final arriving after B owns the generation must never inherit the
      // custody captured for the exact prior A event.
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-barrier-a-late-final',
        item_id: 'typed-barrier-a-late-final',
        content_index: 0,
        transcript: 'late A final must stay fenced',
        usage: { type: 'duration', seconds: 1 },
      }));

      releaseTypedAcceptance.resolve();
      // OpenAI sends `response.create` after the durable user-row boundary.
      // B correctly owns the live connection by then, so A's trailing control
      // fails; that must not discard the final A admitted before the boundary.
      await expect(typedTurn).rejects.toThrow('voice_service_unavailable');
      await aWriteStarted.promise;
      expect(transcriptWrites).toHaveLength(1);

      replacementPeer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-barrier-b-final',
        item_id: 'typed-barrier-b-final',
        content_index: 0,
        transcript: 'persist B final once',
        usage: { type: 'duration', seconds: 1 },
      }));
      await waitForTestEvent(environment.subscribeNetwork, () => expect(transcriptWrites).toHaveLength(2));

      let oldDisposalSettled = false;
      const oldDisposal = composed.runtime.dispose().then(() => {
        oldDisposalSettled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(oldDisposalSettled).toBe(false);

      releaseAWrite.resolve();
      await oldDisposal;
      await waitForTestEvent(storage.subscribe, () => expect(readStoredSessionMessages(
        storage.getState(),
        recreatedCarrierId,
      )).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'user-text',
          text: 'persist admitted A final once',
        }),
        expect.objectContaining({
          kind: 'user-text',
          text: 'persist B final once',
        }),
      ])));
      expect(transcriptWrites).toHaveLength(2);
      expect(readCanonicalVoiceTranscriptSnapshot(recreatedCarrierId)).toEqual([
        expect.objectContaining({
          itemId: 'typed-barrier-b-final',
          text: 'persist B final once',
        }),
      ]);
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toMatchObject({
        conversationSessionId: recreatedCarrierId,
        adapterId: openAiEntry().providerId,
      });
      expect(replacementHost.machine.getSnapshot()).toMatchObject({
        controlSessionId: composed.controlSessionId,
        adapterId: openAiEntry().providerId,
        state: 'connected',
      });
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
      expect(replacementBrowser.micTrack.stop).not.toHaveBeenCalled();
      expect(replacementBrowser.micTrack.enabled).toBe(true);

      await replacementAdapter.stop({
        sessionId: composed.controlSessionId,
      });
      expect(replacementBrowser.micTrack.stop).toHaveBeenCalledTimes(1);
      replacementAdapter = null;
    } finally {
      releaseTypedAcceptance.resolve();
      releaseAWrite.resolve();
      await typedTurn?.catch(() => {});
      await composed.runtime.dispose().catch(() => {});
      await replacementAdapter?.stop({
        sessionId: composed.controlSessionId,
      }).catch(() => {});
      await replacementAssembly?.dispose();
      composed.hostLease.revoke();
      replacementBrowser?.restore();
      browser.restore();
    }
  });

  it('commits an A correction admitted before a typed acceptance barrier after B replaces its carrier authority', async () => {
    const recreatedCarrierId = 'voice-history-openai-typed-barrier-correction-recreated';
    const initialTranscript = 'persist initial A final once';
    const correctedTranscript = 'persist admitted A correction once';
    const aItemId = 'typed-barrier-a-correction-item';
    storage.setState((current) => ({
      ...current,
      sessions: {
        ...current.sessions,
        [recreatedCarrierId]: createSessionFixture({
          id: recreatedCarrierId,
          serverId: getActiveServerSnapshot().serverId,
          active: false,
          encryptionMode: 'plain',
          metadata: {
            path: '/voice-transcript-history',
            host: 'happier.test',
            ...buildVoiceTranscriptHistorySessionMetadata(),
          },
        }),
      },
    }) as never);
    const carrier = storage.getState().sessions[recreatedCarrierId]!;
    sessionHttp.replaceSession(recreatedCarrierId, createPlainSessionCurrentProjectionRecordFixture({
      id: carrier.id, seq: carrier.seq, createdAt: carrier.createdAt, updatedAt: carrier.updatedAt,
      active: carrier.active, activeAt: carrier.activeAt, metadata: carrier.metadata,
      metadataVersion: carrier.metadataVersion, agentStateVersion: carrier.agentStateVersion,
    }));
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser, {
      initialConversationSessionId: recreatedCarrierId,
    });
    const typedAcceptanceStarted = createDeferredVoid();
    const releaseTypedAcceptance = createDeferredVoid();
    const aCorrectionWriteStarted = createDeferredVoid();
    const releaseACorrectionWrite = createDeferredVoid();
    const transcriptWrites: string[] = [];
    const persistedCorrectionRow = {
      id: 'openai-history-typed-barrier-correction',
      seq: 901,
      createdAt: 1_700_000_000_000,
    } as const;
    let replacementAssembly: Awaited<ReturnType<typeof createBuiltinVoiceAdapterAssembly>> | null = null;
    let replacementAdapter: Awaited<ReturnType<typeof createBuiltinVoiceAdapterAssembly>>['adapters'][number] | null = null;
    let replacementBrowser: ReturnType<typeof installVoiceWebRtcBrowserBoundary> | null = null;
    let typedTurn: Promise<void> | null = null;
    let oldStopping: Promise<void> | null = null;

    transcriptRequest.mockImplementation(async (
      input: URL | RequestInfo,
      init?: RequestInit,
    ) => {
      const url = String(input);
      const homeResponse = await homeRequest(input, init);
      if (homeResponse) return homeResponse;
      if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) {
        return new Response('{}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      const match = url.match(/\/v2\/sessions\/([^/]+)\/messages$/u);
      if (!match) throw new Error(`unexpected transcript request: ${url}`);
      expect(decodeURIComponent(match[1]!)).toBe(recreatedCarrierId);
      const body = JSON.parse(String(init?.body)) as Readonly<{ localId: string }>;
      transcriptWrites.push(body.localId);
      if (transcriptWrites.length === 2) {
        aCorrectionWriteStarted.resolve();
        await releaseACorrectionWrite.promise;
      }
      const isCorrection = transcriptWrites.length > 1;
      return new Response(JSON.stringify({
        didWrite: !isCorrection,
        ...(isCorrection ? { didUpdate: true } : {}),
        message: {
          ...persistedCorrectionRow,
          localId: body.localId,
        },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;

      // Establish the durable row that the same-item correction must replace.
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-barrier-a-correction-final',
        item_id: aItemId,
        content_index: 0,
        transcript: initialTranscript,
        usage: { type: 'duration', seconds: 1 },
      }));
      await waitForTestEvent(environment.subscribeNetwork, () => expect(transcriptWrites).toHaveLength(1));
      await waitForTestEvent(storage.subscribe, () => expect(readStoredSessionMessages(
        storage.getState(),
        recreatedCarrierId,
      )).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'user-text',
          text: initialTranscript,
        }),
      ])));

      typedTurn = composed.runtime.adapter.prepareTextTurn!({ controlSessionId: composed.controlSessionId, conversationSessionId: recreatedCarrierId, text: 'hold correction projection until acceptance' })({ localId: 'typed-barrier-a-correction', deliveryCommand: 'interrupt_and_send', onAccepted: async () => {
          typedAcceptanceStarted.resolve();
          await releaseTypedAcceptance.promise;
        } });
      await typedAcceptanceStarted.promise;

      // OpenAI emits a repeated completed event for the same item when its
      // transcript is corrected. It must be admitted synchronously while A
      // still owns the generation, then drain after the typed boundary.
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-barrier-a-correction',
        item_id: aItemId,
        content_index: 0,
        transcript: correctedTranscript,
        usage: { type: 'duration', seconds: 1 },
      }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(transcriptWrites).toHaveLength(1);

      // B replaces A through the registered OpenAI adapter with a distinct
      // peer and microphone fixture, while retaining the same carrier.
      replacementBrowser = installVoiceWebRtcBrowserBoundary();
      vi.stubGlobal('window', Object.freeze({}));
      vi.stubGlobal('document', Object.freeze({}));
      vi.spyOn(realtimeMicSession, 'createRealtimeMicSession')
        .mockImplementation(replacementBrowser.createMicSession);
      replacementAssembly = (await createBuiltinVoiceAdapterAssembly());
      const replacementHost = getCurrentBundledConversationRuntimeHost();
      if (!replacementHost) throw new Error('replacement Voice generation did not become current');
      replacementAdapter = getExternalVoiceProviderRegistration(
        openAiEntry().providerId,
      )?.adapter ?? null;
      if (!replacementAdapter) throw new Error('replacement OpenAI adapter did not register');
      expect(replacementAssembly.adapters).toContain(replacementAdapter);

      const replacementStarting = replacementAdapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(replacementBrowser!.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        replacementBrowser!.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      const replacementPeer = replacementBrowser.peer;
      replacementPeer.channel.open();
      await replacementStarting;

      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toMatchObject({
        conversationSessionId: recreatedCarrierId,
        adapterId: openAiEntry().providerId,
      });
      expect(replacementAdapter.getSnapshot()).toMatchObject({
        sessionId: composed.controlSessionId,
        status: 'connected',
      });
      expect(replacementHost.machine.getSnapshot()).toMatchObject({
        controlSessionId: composed.controlSessionId,
        adapterId: openAiEntry().providerId,
        state: 'connected',
      });

      // An A event arriving only after B becomes current has no captured
      // custody and must remain fenced.
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'typed-barrier-a-late-after-correction',
        item_id: 'typed-barrier-a-late-after-correction',
        content_index: 0,
        transcript: 'late A final must stay fenced',
        usage: { type: 'duration', seconds: 1 },
      }));

      releaseTypedAcceptance.resolve();
      await expect(typedTurn).rejects.toThrow('voice_service_unavailable');
      // The response is intentionally held: its completion notification cannot
      // announce arrival. Observe the existing HTTP boundary's write signal.
      await aCorrectionWriteStarted.promise;
      expect(transcriptWrites).toHaveLength(2);

      let oldStopSettled = false;
      oldStopping = composed.runtime.adapter.stop({
        sessionId: composed.controlSessionId,
      }).then(() => {
        oldStopSettled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(oldStopSettled).toBe(false);

      releaseACorrectionWrite.resolve();
      await oldStopping;
      await waitForTestEvent(storage.subscribe, () => {
        const aRows = readStoredSessionMessages(
          storage.getState(),
          recreatedCarrierId,
        ).filter((message) => (
          message.kind === 'user-text'
          && (message.text === initialTranscript || message.text === correctedTranscript)
        ));
        expect(aRows).toEqual([
          expect.objectContaining({ text: correctedTranscript }),
        ]);
      });
      expect(transcriptWrites).toHaveLength(2);
      expect(new Set(transcriptWrites).size).toBe(1);
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toMatchObject({
        conversationSessionId: recreatedCarrierId,
        adapterId: openAiEntry().providerId,
      });
      expect(replacementAdapter.getSnapshot()).toMatchObject({
        sessionId: composed.controlSessionId,
        status: 'connected',
      });
      expect(replacementHost.machine.getSnapshot()).toMatchObject({
        controlSessionId: composed.controlSessionId,
        adapterId: openAiEntry().providerId,
        state: 'connected',
      });
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
      expect(replacementBrowser.micTrack.stop).not.toHaveBeenCalled();
      expect(replacementBrowser.micTrack.enabled).toBe(true);

      await replacementAdapter.stop({
        sessionId: composed.controlSessionId,
      });
      expect(replacementBrowser.micTrack.stop).toHaveBeenCalledTimes(1);
      replacementAdapter = null;
    } finally {
      releaseTypedAcceptance.resolve();
      releaseACorrectionWrite.resolve();
      await typedTurn?.catch(() => {});
      await oldStopping?.catch(() => {});
      await composed.runtime.dispose().catch(() => {});
      await replacementAdapter?.stop({
        sessionId: composed.controlSessionId,
      }).catch(() => {});
      await replacementAssembly?.dispose();
      composed.hostLease.revoke();
      replacementBrowser?.restore();
      browser.restore();
    }
  });

  it('drains an admitted targetless final across generation replacement without letting retirement mutate the new binding', async () => {
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const recreatedCarrierId = 'voice-history-openai-generation-drain-recreated';
    const carrierEnsureStarted = createDeferredVoid();
    const releaseCarrierEnsure = createDeferredVoid();
    const persistenceStarted = createDeferredVoid();
    const releasePersistence = createDeferredVoid();
    const transcriptWrites: Array<Readonly<{
      sessionId: string;
      localId: string;
    }>> = [];
    let nextTranscriptSequence = 700;
    let replacementAssembly: Awaited<ReturnType<typeof createBuiltinVoiceAdapterAssembly>> | null = null;
    let replacementAdapter: Awaited<ReturnType<typeof createBuiltinVoiceAdapterAssembly>>['adapters'][number] | null = null;
    let replacementBrowser: ReturnType<typeof installVoiceWebRtcBrowserBoundary> | null = null;
    let oldDisposalSettled = false;

    environment.historySessionPost = async (init: RequestInit) => {
      carrierEnsureStarted.resolve();
      await releaseCarrierEnsure.promise;
      return sessionHttp.createSessionFromPost(recreatedCarrierId, init);
    };
    transcriptRequest.mockImplementation(async (
      input: URL | RequestInfo,
      init?: RequestInit,
    ) => {
      const url = String(input);
      const homeResponse = await homeRequest(input, init);
      if (homeResponse) return homeResponse;
      if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) {
        return new Response('{}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      const match = url.match(/\/v2\/sessions\/([^/]+)\/messages$/u);
      if (!match) throw new Error(`unexpected transcript request: ${url}`);
      const sessionId = decodeURIComponent(match[1]!);
      expect(sessionId).toBe(recreatedCarrierId);
      const body = JSON.parse(String(init?.body)) as Readonly<{ localId: string }>;
      transcriptWrites.push({ sessionId, localId: body.localId });
      persistenceStarted.resolve();
      await releasePersistence.promise;
      nextTranscriptSequence += 1;
      return new Response(JSON.stringify({
        didWrite: true,
        message: {
          id: `openai-history-generation-drain-${nextTranscriptSequence}`,
          seq: nextTranscriptSequence,
          localId: body.localId,
          createdAt: Date.now(),
        },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    try {
      const starting = composed.runtime.adapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      browser.peer.channel.open();
      await starting;
      const admittedBinding = voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      );
      if (!admittedBinding) throw new Error('old Voice generation did not own its initial carrier');
      const replacementBindingUpdatedAt = admittedBinding.updatedAt;
      vi.spyOn(Date, 'now').mockReturnValue(replacementBindingUpdatedAt);

      handleDeleteSessionSocketUpdate({
        sessionId: OPENAI_HISTORY_SESSION_ID,
        serverId: null,
        deleteSession: (sessionId, serverId) => storage.getState().deleteSession(sessionId, serverId),
        removeSessionEncryption: vi.fn(),
        removeProjectManagerSession: vi.fn(),
        clearScmStatusForSession: vi.fn(),
        log: { log: vi.fn() },
      });
      sessionHttp.replaceSession(OPENAI_HISTORY_SESSION_ID);
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'generation-drain-admitted-final',
        item_id: 'generation-drain-admitted-final',
        content_index: 0,
        transcript: 'persist this admitted final exactly once',
        usage: { type: 'duration', seconds: 1 },
      }));
      await carrierEnsureStarted.promise;

      // A new assembly becomes the live singleton synchronously. Its registered
      // OpenAI adapter begins through the real lifecycle while A still owns the
      // carrier-operation slot; it must acquire the carrier and establish its
      // own opaque runtime binding rather than receiving either by test setup.
      replacementBrowser = installVoiceWebRtcBrowserBoundary();
      // The source-composed gate runs in a Node test process. Establish the
      // browser host boundary so B follows the real web audio-mode branch
      // instead of asking the unavailable native coordinator for a lease.
      vi.stubGlobal('window', Object.freeze({}));
      vi.stubGlobal('document', Object.freeze({}));
      // B still goes through the registered adapter and bundled host. Supply
      // only its browser microphone boundary from the canonical WebRTC testkit;
      // the Node runner otherwise selects the native capture implementation.
      // Its fixture is intentionally distinct from A's so A disposal cannot
      // make this replacement survive merely by sharing capture ownership.
      vi.spyOn(realtimeMicSession, 'createRealtimeMicSession')
        .mockImplementation(replacementBrowser.createMicSession);
      replacementAssembly = (await createBuiltinVoiceAdapterAssembly());
      const replacementHost = getCurrentBundledConversationRuntimeHost();
      if (!replacementHost) throw new Error('replacement Voice generation did not become current');
      replacementAdapter = getExternalVoiceProviderRegistration(
        openAiEntry().providerId,
      )?.adapter ?? null;
      if (!replacementAdapter) throw new Error('replacement OpenAI adapter did not register');
      expect(replacementAssembly.adapters).toContain(replacementAdapter);
      expect(getCurrentBundledConversationRuntimeHost()).toBe(replacementHost);

      const replacementStarting = replacementAdapter.start({
        sessionId: '',
        requestedTargetSessionAddress: null,
        initialContext: '',
      });
      expect(replacementBrowser.peers).toEqual([]);
      releaseCarrierEnsure.resolve();
      await persistenceStarted.promise;
      await Promise.resolve(replacementBrowser!.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        replacementBrowser!.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      const replacementPeer = replacementBrowser.peer;
      replacementPeer.channel.open();
      await replacementStarting;

      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toMatchObject({
        conversationSessionId: recreatedCarrierId,
        adapterId: openAiEntry().providerId,
        updatedAt: replacementBindingUpdatedAt,
      });
      expect(replacementAdapter.getSnapshot()).toMatchObject({
        sessionId: composed.controlSessionId,
        status: 'connected',
      });
      expect(replacementHost.machine.getSnapshot()).toMatchObject({
        controlSessionId: composed.controlSessionId,
        adapterId: openAiEntry().providerId,
        state: 'connected',
      });

      // Replacement is already the sole live generation, even though its old
      // predecessor has not begun disposal yet. A late final must not join A's
      // admitted carrier rebind merely because that rebind remains pending,
      // while B's real provider final still persists exactly once.
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'generation-drain-retired-final',
        item_id: 'generation-drain-retired-final',
        content_index: 0,
        transcript: 'this post-retirement final must stay fenced',
        usage: { type: 'duration', seconds: 1 },
      }));
      replacementPeer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'generation-drain-replacement-final',
        item_id: 'generation-drain-replacement-final',
        content_index: 0,
        transcript: 'persist this replacement final exactly once',
        usage: { type: 'duration', seconds: 1 },
      }));
      // Let the real control-event pump admit or fence the message while A is
      // still undisposed; disposal must not be the fence that makes this pass.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const oldDisposal = composed.runtime.dispose().then(() => {
        oldDisposalSettled = true;
      });

      releaseCarrierEnsure.resolve();
      // B is current, connected, and has admitted its own final while A's
      // earlier write remains awaiting its ACK. Both canonical persistence
      // attempts may therefore be pending together; the late retired-A final
      // must not add a third write.
      await waitForTestEvent(environment.subscribeNetwork, () => expect(transcriptWrites).toHaveLength(2));
      await persistenceStarted.promise;

      expect(oldDisposalSettled).toBe(false);
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toMatchObject({
        conversationSessionId: recreatedCarrierId,
        adapterId: openAiEntry().providerId,
        updatedAt: replacementBindingUpdatedAt,
      });
      expect(replacementHost.machine.getSnapshot()).toMatchObject({
        controlSessionId: composed.controlSessionId,
        adapterId: openAiEntry().providerId,
        state: 'connected',
      });

      releasePersistence.resolve();
      await oldDisposal;
      await waitForTestEvent(storage.subscribe, () => expect(readStoredSessionMessages(
        storage.getState(),
        recreatedCarrierId,
      )).toEqual([
        expect.objectContaining({
          kind: 'user-text',
          text: 'persist this admitted final exactly once',
        }),
        expect.objectContaining({
          kind: 'user-text',
          text: 'persist this replacement final exactly once',
        }),
      ]));
      expect(transcriptWrites).toHaveLength(2);
      expect(voiceSessionBindingStore.getState().getByControlSessionId(
        composed.controlSessionId,
      )).toMatchObject({
        conversationSessionId: recreatedCarrierId,
        adapterId: openAiEntry().providerId,
        updatedAt: replacementBindingUpdatedAt,
      });
      expect(replacementHost.machine.getSnapshot()).toMatchObject({
        controlSessionId: composed.controlSessionId,
        adapterId: openAiEntry().providerId,
        state: 'connected',
      });
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
      expect(replacementBrowser.micTrack.stop).not.toHaveBeenCalled();
      expect(replacementBrowser.micTrack.enabled).toBe(true);

      await replacementAdapter.stop({
        sessionId: composed.controlSessionId,
      });
      expect(replacementBrowser.micTrack.stop).toHaveBeenCalledTimes(1);
      replacementAdapter = null;
    } finally {
      releaseCarrierEnsure.resolve();
      releasePersistence.resolve();
      await composed.runtime.dispose().catch(() => {});
      await replacementAdapter?.stop({
        sessionId: composed.controlSessionId,
      }).catch(() => {});
      await replacementAssembly?.dispose();
      composed.hostLease.revoke();
      replacementBrowser?.restore();
      browser.restore();
    }
  });

  it('ends a connected call with visible setup copy when OpenAI rejects its session.update', async () => {
    const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
    const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
    const { t } = await import('@/text');
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const lifecycle = createVoiceSessionLifecycleController({ getRegistry: getVoiceAdapterRegistry });
    lifecycle.setConfiguredProviderId(composed.runtime.adapter.id);
    setVoiceSessionLifecycleController(lifecycle);
    const unsubscribe = lifecycle.subscribe(() => setVoiceSessionSnapshot(lifecycle.getSnapshot()));
    function Dock() {
      const model = useVoiceSurfaceModel({ variant: 'sidebar', sessionId: null });
      return model ? React.createElement(VoiceGlance, { model, presentation: 'companion' }) : null;
    }
    const dock = await renderScreen(React.createElement(Dock));
    try {
      await act(async () => {
        const starting = lifecycle.toggle(null);
        await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated));
        browser.peer.channel.open();
        await starting;
      });
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected' });
      const update = browser.peer.channel.sent.map(frame => JSON.parse(frame) as Readonly<Record<string, unknown>>)
        .find(frame => frame.type === 'session.update');
      expect(update?.event_id).toEqual(expect.any(String));

      // A rejection of another client event keeps the call connected.
      await act(async () => {
        browser.peer.channel.message(JSON.stringify({ type: 'error', event_id: 'server-other-rejection',
          error: { type: 'invalid_request_error', code: 'invalid_value', message: 'other', event_id: 'happier-other-event' } }));
      });
      expect(getVoiceSessionSnapshot()).toMatchObject({ status: 'connected' });

      // OpenAI's documented error.event_id names the rejected session.update (for example over its instructions + tools ceiling).
      await act(async () => {
        browser.peer.channel.message(JSON.stringify({ type: 'error', event_id: 'server-update-rejection',
          error: { type: 'invalid_request_error', code: 'invalid_value', message: 'private instructions',
            param: 'session.instructions', event_id: update?.event_id } }));
        await vi.waitFor(() => expect(getVoiceSessionSnapshot()).toMatchObject({
          status: 'error', errorCode: 'provider_setup_required', errorMessage: 'voice_session_config_rejected',
          errorRecoveryAction: 'review_credentials',
        }));
      });
      expect(browser.peer.close).toHaveBeenCalled();
      expect(dock.findByType(VoiceGlance).props.model).toMatchObject({
        subtitle: t('settingsVoice.local.machineErrors.session_config_rejected'),
      });
      expect(dock.getTextContent()).not.toContain('private instructions');
    } finally {
      await dock.unmount();
      unsubscribe();
      await lifecycle.dispose();
      setVoiceSessionLifecycleController(null);
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('awaits real session.update send acceptance before publishing connected', async () => {
    const browser = installVoiceWebRtcBrowserBoundary({ onCreatePeer: peer => {
      setBufferedAmount(peer.channel, VOICE_WEBRTC_LIMITS.outboundBufferedBytes);
    } });
    const composed = await environment.createRuntime(browser);

    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(
        browser.peer.createDataChannel,
      ).toHaveBeenCalledWith('oai-events'));
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connecting');

      browser.peer.channel.open();
      await waitForTestEvent(browser.peer.channel.subscribe, () => expect(
        (browser.peer.channel as unknown as RTCDataChannel).bufferedAmountLowThreshold,
      ).toBeGreaterThan(0));

      await expect(Promise.race([
        starting.then(() => 'settled' as const),
        new Promise<'pending'>((resolve) => {
          setTimeout(() => resolve('pending'), 50);
        }),
      ])).resolves.toBe('pending');
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connecting');
      expect(openAiSessionUpdates(browser.peer.channel.sent)).toEqual([]);

      (browser.peer.channel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
      browser.peer.channel.dispatchEvent(new Event('bufferedamountlow'));
      await starting;

      expect(openAiSessionUpdates(browser.peer.channel.sent)).toEqual([
        expect.objectContaining({ type: 'session.update' }),
      ]);
      const update = browser.peer.channel.sent.find((frame) => JSON.parse(frame).type === 'session.update');
      if (!update) throw new Error('Expected accepted OpenAI tool catalog');
      expect(new TextEncoder().encode(update).byteLength).toBeLessThanOrEqual(VOICE_WEBRTC_LIMITS.outboundControlBytes);
      const { parameters: { body: { session: { instructions } } } } = z.object({
        parameters: z.object({ body: z.object({ session: z.object({ instructions: z.string().check(z.minLength(1)) }) }) }),
      }).parse(composed.requestAccountOperation.mock.calls[0]?.[0]);
      const { session: { tools } } = z.object({ session: z.object({ tools: z.array(z.looseObject({ name: z.string() })) }) }).parse(JSON.parse(update));
      // OpenAI's published ceiling: "The session instructions plus tools can have a maximum length of 16,384 tokens."
      // https://developers.openai.com/blog/realtime-api#long-conversations-and-context-handling
      // This bounds Happier's fixed cost (no custom instructions or prompt Docs). User additions have
      // no admitted maximum; OpenAI's rejection of the session.update ends the call visibly instead.
      // These two real encodings are regression measurements, not a claim
      // that OpenAI exposes gpt-realtime's internal schema tokenization.
      const openAiInstructionsPlusToolsCeiling = 16_384;
      const measurements = (['o200k_base', 'cl100k_base'] as const).map((encoding) => {
        const tokenizer = getEncoding(encoding);
        const instructionTokens = tokenizer.encode(instructions).length;
        const toolTokens = tokenizer.encode(JSON.stringify(tools)).length;
        return { encoding, instructionTokens, toolTokens, combined: instructionTokens + toolTokens,
          tools: tools.map((tool) => ({ name: tool.name, tokens: tokenizer.encode(JSON.stringify(tool)).length })) };
      });
      console.info('OPENAI_DEFAULT_TOKEN_BUDGET', JSON.stringify({
        frameBytes: new TextEncoder().encode(update).byteLength, openAiInstructionsPlusToolsCeiling, measurements,
      }));
      for (const measurement of measurements) {
        expect(measurement.combined, measurement.encoding).toBeLessThanOrEqual(openAiInstructionsPlusToolsCeiling);
      }
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('closes the peer and never publishes connected when session.update is rejected', async () => {
    const browser = installVoiceWebRtcBrowserBoundary({ onCreatePeer: peer => {
      vi.spyOn(peer.channel, 'send').mockImplementation(() => {
        throw new Error('data channel rejected session.update');
      });
    } });
    const composed = await environment.createRuntime(browser);
    const statuses: string[] = [];
    const unsubscribe = composed.runtime.adapter.subscribe?.(() => {
      statuses.push(composed.runtime.adapter.getSnapshot().status);
    }) ?? (() => {});

    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(browser.peer.createDataChannel).toHaveBeenCalledTimes(1));
      browser.peer.channel.open();

      await expect(starting).rejects.toThrow();
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(statuses).not.toContain('connected');
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('connected');
    } finally {
      unsubscribe();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

  it('closes the peer and never publishes connected when aborted at the session.update barrier', async () => {
    const browser = installVoiceWebRtcBrowserBoundary({ onCreatePeer: peer => {
      setBufferedAmount(peer.channel, VOICE_WEBRTC_LIMITS.outboundBufferedBytes);
    } });
    const composed = await environment.createRuntime(browser);
    const statuses: string[] = [];
    const unsubscribe = composed.runtime.adapter.subscribe?.(() => {
      statuses.push(composed.runtime.adapter.getSnapshot().status);
    }) ?? (() => {});

    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null, initialContext: '' });
      await Promise.resolve(browser.peerCreated().then(peer => peer.dataChannelCreated)).then(() => expect(browser.peer.createDataChannel).toHaveBeenCalledTimes(1));
      browser.peer.channel.open();
      await waitForTestEvent(browser.peer.channel.subscribe, () => expect(
        (browser.peer.channel as unknown as RTCDataChannel).bufferedAmountLowThreshold,
      ).toBeGreaterThan(0));

      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      await starting;

      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(statuses).not.toContain('connected');
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('connected');
    } finally {
      unsubscribe();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      browser.restore();
    }
  });

});
