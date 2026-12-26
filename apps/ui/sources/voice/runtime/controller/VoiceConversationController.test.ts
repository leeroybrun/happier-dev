import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { createDeferred as deferred, waitForTestEvent } from '@/dev/testkit';
import type { VoiceRealtimeCanonicalEvent } from '@happier-dev/plugin-sdk/voice/client';
import type { VoiceRealtimeJsonValue, VoiceRealtimeToolCallV1 } from '@happier-dev/protocol/voice/realtime/events';
import { acceptHostedVoiceProcessing } from '@happier-dev/protocol/voice/settings/providerSelection';
import { HAPPIER_HOSTED_VOICE_PROVIDER_ID } from '@happier-dev/protocol/voice/settings/providerSettings';
import type { PartialOptions as ElevenLabsSdkStartOptions } from '@elevenlabs/client';

import type {
  VoiceRealtimeConnection,
  VoiceRealtimeTransportEvent,
} from '@/voice/runtime/connection/VoiceRealtimeConnection';
import { createSdkHandleConnection, createWebRtcConnection, VOICE_WEBRTC_LIMITS, type VoiceConnectionDriver } from '@/voice/runtime/connection/VoiceRealtimeConnection';
import { installVoiceWebRtcBrowserBoundary, TestVoiceAudioContext, TestVoiceWebRtcPeer } from '@/dev/testkit/harness/voiceWebRtcHarness';
import { createOpenAiVoiceRuntimeEnvironment } from '@/dev/testkit/harness/openAiVoiceRuntime';
import { createXaiVoiceRuntimeEnvironment, XaiVoiceWebSocket } from '@/dev/testkit/harness/xaiVoiceRuntime';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { log } from '@/log';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { VoiceRealtimeProtocolAdapter } from '@/voice/runtime/protocol/VoiceRealtimeProtocolAdapter';
import { createRealtimeToolBarrier } from '@/voice/tools/realtimeToolBarrier';
import { createVoiceConversationRuntimeMachine } from '@/voice/runtime/machine/VoiceConversationRuntimeMachine';
import { useVoiceConversationRuntimeStore } from '@/voice/runtime/machine/voiceConversationRuntimeStore';
import { createVoiceMachineError } from '@/voice/runtime/machine/voiceMachineError';
import { resolveVoiceAttemptControl } from '@/components/voice/attempt/resolveVoiceAttemptControl';
import { resolveVoiceSurfaceState } from '@/components/voice/surface/resolveVoiceSurfaceState';
import { resolveVoiceSnapshotRecoveryAction } from '@/components/voice/surface/resolveVoiceSurfaceRecovery';
import { VOICE_RUNTIME_CONFIG_DEFAULTS } from '@/voice/runtime/voiceRuntimeConfigDefaults';
import { readVoiceProviderSettingsConfig, voiceSettingsParse } from '@/sync/domains/settings/voiceSettings';
import { storage } from '@/sync/domains/state/storage';
import { createOpenAiRealtimeProtocolAdapter, encodeOpenAiRealtimeClientEvent } from '../../../../../../packages/plugins/openai/src/ui/voice/protocol';
import { OPENAI_CLIENT_AUTH_EXPIRY_SAFETY_WINDOW_MS } from '../../../../../../packages/plugins/openai/src/ui/voice/connection';
import {
  createVoiceConversationController,
  type VoiceConversationControllerDeps,
} from './VoiceConversationController';

const elevenLabsSdk = vi.hoisted(() => ({
  startSession: vi.fn(),
  endSession: vi.fn(async () => {}),
  setMicMuted: vi.fn(),
  setVolume: vi.fn(),
  sendUserMessage: vi.fn(),
  sendContextualUpdate: vi.fn(),
}));
vi.mock('@elevenlabs/client', () => ({ Conversation: { startSession: elevenLabsSdk.startSession } }));
vi.mock('@elevenlabs/client/web', () => ({ Conversation: { startSession: elevenLabsSdk.startSession } }));
vi.mock('socket.io-client', async importOriginal => (
  await import('@/dev/testkit/harness/serverAccountConnectionHarness')
).createSocketIoClientBoundary(importOriginal));
vi.mock('react-native', async () => (
  await import('@/dev/testkit/mocks/reactNative')
).createReactNativeWebMock({ Platform: { OS: 'web' } }));
vi.mock('expo-audio', async () => (
  await import('@/dev/testkit/mocks/expoAudio')
).expoAudioModuleMock());
installDisconnectedServerSocketBoundary();

// Compose the real transcript/storage graph during collection, before the
// projection and tool-barrier behavior is measured by the test deadline.
const {
  projectCanonicalVoiceTranscriptEvent,
  readCanonicalVoiceTranscriptSnapshot,
} = await import('@/voice/transcript/voiceConversationTranscript');
await loadSyncSingletonForTests();

// Only the vendor SDK session is supplied; activation, preparation, context
// encoding, the controller and lifecycle remain the generated real owners.
function createElevenLabsSdkSession(sessionId: string) {
  return {
    getId: () => sessionId,
    endSession: elevenLabsSdk.endSession,
    setMicMuted: elevenLabsSdk.setMicMuted,
    setVolume: elevenLabsSdk.setVolume,
    sendUserMessage: elevenLabsSdk.sendUserMessage,
    sendContextualUpdate: elevenLabsSdk.sendContextualUpdate,
  };
}

function createConnectionFixture(kind: 'sdk_handle' | 'webrtc' = 'sdk_handle') {
  const connectEntered = deferred<void>();
  const events: VoiceRealtimeJsonValue[] = [];
  const transportEvents: VoiceRealtimeTransportEvent[] = [];
  if (kind === 'sdk_handle') {
    let sdkCallbacks: Parameters<VoiceConnectionDriver['open']>[0] | null = null;
    const connect = vi.fn(async (_signal: AbortSignal) => {});
    const close = vi.fn(async (_reason: Parameters<VoiceRealtimeConnection['close']>[0]) => {});
    const sendControl = vi.fn(async (_event: VoiceRealtimeJsonValue) => {});
    const beginOutputInterruptionCandidate = vi.fn(() => 'ducked' as const);
    const resolveOutputInterruptionCandidate = vi.fn();
    const setOutputFocusState = vi.fn(() => 'applied' as const);
    const connection: { -readonly [Key in keyof VoiceRealtimeConnection]: VoiceRealtimeConnection[Key] } = createSdkHandleConnection({ driver: {
      open: async input => {
        sdkCallbacks = input;
        connectEntered.resolve();
        await connect(input.signal);
        for (const event of transportEvents.splice(0)) input.onTransport(event);
        for (const event of events.splice(0)) input.onControl(event);
      },
      close, sendControl, beginOutputInterruptionCandidate, resolveOutputInterruptionCandidate,
      setOutputFocusState,
    } });
    const finishEvents = () => sdkCallbacks?.onRemoteClose('sdk_remote_closed');
    return { connection, connect, connectEntered: connectEntered.promise, close, sendControl, beginOutputInterruptionCandidate,
      resolveOutputInterruptionCandidate, setOutputFocusState, events, transportEvents,
      emitControl: (event: VoiceRealtimeJsonValue) => sdkCallbacks?.onControl(event),
      emitTransport: (event: VoiceRealtimeTransportEvent) => sdkCallbacks?.onTransport(event),
      finishEvents,
      failControlEvents: (_reason: unknown) => finishEvents(),
      failTransportEvents: (_reason: unknown) => finishEvents(),
      failEvents: (_reason: unknown) => finishEvents(),
    };
  }
  const peer = new TestVoiceWebRtcPeer();
  const connect = vi.fn(async (_signal: AbortSignal) => {});
  const close = vi.fn(async (_reason: Parameters<VoiceRealtimeConnection['close']>[0]) => {});
  const sendControl = vi.fn(async (_event: VoiceRealtimeJsonValue) => {});
  const beginOutputInterruptionCandidate = vi.fn(() => 'unsupported' as const);
  const resolveOutputInterruptionCandidate = vi.fn();
  const setOutputFocusState = vi.fn(() => 'applied' as const);
  const emitTransport = (event: VoiceRealtimeTransportEvent) => {
    if (event.type === 'webrtc_ice_state') {
      peer.iceConnectionState = event.state;
      peer.dispatchEvent(new Event('iceconnectionstatechange'));
    } else if (event.type === 'webrtc_remote_track') {
      peer.remoteTrack(event.track as MediaStreamTrack, event.streams as readonly MediaStream[]);
    }
  };
  const originalSetRemoteDescription = peer.setRemoteDescription.getMockImplementation()!;
  peer.setRemoteDescription.mockImplementation(async (...args) => {
    await originalSetRemoteDescription(...args);
    peer.channel.open();
  });
  const connection: { -readonly [Key in keyof VoiceRealtimeConnection]: VoiceRealtimeConnection[Key] } = createWebRtcConnection({
    micStream: { getAudioTracks: () => [] } as unknown as MediaStream,
    duckGain: 0.18,
    createPeerConnection: () => peer as unknown as RTCPeerConnection,
    signaling: { exchangeOffer: async ({ signal }) => {
      connectEntered.resolve();
      await connect(signal);
      return { answerSdp: 'v=0\r\na=test-answer\r\n' };
    } },
    control: { label: 'oai-events', onOpen: () => {
      // Real browser events occur after negotiation. Pace separate physical
      // events so each reaches the real controller before terminal ICE loss.
      setTimeout(() => { void (async () => {
        for (const event of events.splice(0)) peer.channel.message(JSON.stringify(event));
        for (const event of transportEvents.splice(0)) {
          emitTransport(event);
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
      })(); }, 0);
    } },
    onClosed: close,
  });
  vi.spyOn(peer.channel, 'send').mockImplementation(serialized => {
    void sendControl(JSON.parse(serialized));
  });
  const finishEvents = () => peer.channel.close();
  const failControlEvents = (reason: unknown) => {
    const code = reason instanceof Error ? (reason as Error & { code?: string }).code : null;
    if (code === 'voice_webrtc_control_malformed') {
      peer.channel.message('not-json');
    } else if (code === 'voice_connection_inbound_overflow') {
      for (let index = 0; index < 258; index += 1) peer.channel.message(JSON.stringify({ index }));
    } else {
      finishEvents();
    }
  };
  return { connection, connect, connectEntered: connectEntered.promise, close, sendControl, beginOutputInterruptionCandidate,
    resolveOutputInterruptionCandidate, setOutputFocusState, events, transportEvents,
    emitControl: (event: VoiceRealtimeJsonValue) => peer.channel.message(JSON.stringify(event)),
    emitTransport, finishEvents, failControlEvents,
    failTransportEvents: failControlEvents, failEvents: failControlEvents,
  };
}

// Unconverted internal fixture: its preparation/capabilities are not facts
// produced by OpenAI. Keep unique vectors until their actual generated-provider
// keeper is proven; do not interpret this fixture's failures as provider defects.
function createAdapter(overrides: Partial<VoiceRealtimeProtocolAdapter> = {}): VoiceRealtimeProtocolAdapter {
  return {
    ...createOpenAiRealtimeProtocolAdapter({ prepare: async () => ({ kind: 'declined', code: 'unused' }) }),
    id: 'fixture_provider',
    turnControls: {
      cancelResponse: 'immediate',
      truncatePlayback: 'played_ms',
      clearInput: true,
      stopSession: true,
      resumption: 'resume',
      exactMessage: false,
    },
    prepare: async () => ({
      kind: 'prepared',
      session: {
        config: { session: 'fixture' },
        safeMetadata: null,
      },
    }),
    ...overrides,
  };
}

function openAiToolResponse(responseId: string, calls: readonly VoiceRealtimeToolCallV1[]): VoiceRealtimeJsonValue {
  return { type: 'response.done', event_id: `event-${responseId}`, response: {
    id: responseId, status: 'completed', output: calls.map(call => ({
      type: 'function_call', call_id: call.callId, name: call.toolName, arguments: JSON.stringify(call.arguments),
    })),
  } };
}

const machineSubscriptions: Array<() => void> = [];
const ownedRuntimeCleanups: Array<() => Promise<void>> = [];

beforeEach(() => {
  elevenLabsSdk.startSession.mockReset();
  elevenLabsSdk.endSession.mockClear();
  elevenLabsSdk.setMicMuted.mockClear();
  elevenLabsSdk.setVolume.mockClear();
  elevenLabsSdk.sendUserMessage.mockClear();
  elevenLabsSdk.sendContextualUpdate.mockClear();
  log.clear();
  createVoiceConversationRuntimeMachine().reset();
});
afterEach(async () => {
  vi.useRealTimers();
  for (const unsubscribe of machineSubscriptions.splice(0)) unsubscribe();
  for (const cleanup of ownedRuntimeCleanups.splice(0)) await cleanup();
  createVoiceConversationRuntimeMachine().reset();
});

function createMachineFixture() {
  const transitions: string[] = [];
  const failureCodes: string[] = [];
  const runtimeMachine = createVoiceConversationRuntimeMachine();
  let observedControlSessionId: string | null = null;
  machineSubscriptions.push(useVoiceConversationRuntimeStore.subscribe((next, previous) => {
    const snapshot = next.snapshot;
    const before = previous.snapshot;
    if (!observedControlSessionId || snapshot.controlSessionId !== observedControlSessionId) return;
    if (snapshot.reconnecting !== before.reconnecting) {
      transitions.push(snapshot.reconnecting ? 'reconnecting' : 'reconnect-settled');
    }
    if (snapshot.state !== before.state) {
      transitions.push(snapshot.state === 'error' ? 'failed' : snapshot.state);
    }
    if (snapshot.error && snapshot.error !== before.error) failureCodes.push(snapshot.error.reason);
  }));
  return {
    transitions,
    failureCodes,
    getSnapshot: runtimeMachine.getSnapshot,
    machine: {
      connecting: (input) => {
        observedControlSessionId = input.controlSessionId;
        runtimeMachine.transitionToConnecting(input);
      },
      reconnecting: ({ active, ...input }) => {
        runtimeMachine.setReconnecting({ ...input, reconnecting: active });
      },
      connected: (input) => runtimeMachine.transitionToConnected(input),
      ending: (input) => runtimeMachine.transitionToEnding(input),
      disconnected: (input) => runtimeMachine.transitionToDisconnected(input),
      failed: ({ code, ...input }) => {
        runtimeMachine.setError({ ...input, error: createVoiceMachineError({ kind: 'provider_error', reason: code }) });
      },
    } satisfies VoiceConversationControllerDeps['machine'],
  };
}

describe('VoiceConversationController', () => {
  it('disconnects Hosted Voice and releases media when Home refuses Complete', async () => {
    const complete = vi.fn(() => Response.json({ error: 'unknown_lease' }, { status: 404 }));
    const environment = await createOpenAiVoiceRuntimeEnvironment({ voiceRequest(path) {
      if (path === '/v1/voice/token') {
        return Response.json({ allowed: true, token: 'test-token', leaseId: 'test-lease', bindingNonce: 'test-binding',
          expiresAtMs: Date.now() + 55_000, endpointUrl: 'wss://hosted.example.test/v1/realtime',
          reservedSeconds: 55, purpose: 'conversation' });
      }
      if (path === '/v1/voice/session/complete') return complete();
      if (path === '/v1/voice/session/release') return Response.json({ ok: true });
    } });
    const browser = installVoiceWebRtcBrowserBoundary({ createAudioContext: () => new TestVoiceAudioContext() as unknown as AudioContext });
    vi.stubGlobal('WebSocket', XaiVoiceWebSocket);
    XaiVoiceWebSocket.instances.length = 0;
    let composed: Awaited<ReturnType<typeof environment.createRuntime>> | undefined;
    try {
      const voice = voiceSettingsParse(environment.persistedAccountSettings.voiceSettingsV1);
      await environment.configureVoice({ ...acceptHostedVoiceProcessing(voice), providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID });
      composed = await environment.createRuntime(browser);
      const starting = composed.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      const socket = await Promise.race([
        waitForTestEvent(XaiVoiceWebSocket.subscribe, () => XaiVoiceWebSocket.instances.at(-1),
          candidate => candidate?.readyState === XaiVoiceWebSocket.OPEN),
        starting.then(() => XaiVoiceWebSocket.instances.at(-1)),
      ]);
      if (!socket) throw new Error('Hosted Voice did not open its realtime transport');
      const sessionAnnounced = new Promise<void>(resolve => {
        const received = () => {
          socket.removeEventListener('message', received);
          resolve();
        };
        socket.addEventListener('message', received);
        socket.emit('message', { data: JSON.stringify({ type: 'session.created', event_id: 'accepted', session: { id: 'sess_hosted' } }) });
      });
      await Promise.all([starting, sessionAnnounced]);
      expect(composed.adapter.getSnapshot()).toMatchObject({ adapterId: HAPPIER_HOSTED_VOICE_PROVIDER_ID, status: 'connected' });
      expect(browser.captures).toHaveLength(1);

      await expect(composed.adapter.stop({ sessionId: composed.controlSessionId })).rejects.toThrow('Voice session complete failed (404)');
      expect(complete).toHaveBeenCalledOnce();
      expect(browser.captures[0]?.track.readyState).toBe('ended');
      await waitForTestEvent(XaiVoiceWebSocket.subscribe, () => socket.readyState,
        state => state === XaiVoiceWebSocket.CLOSED);
      expect(composed.adapter.getSnapshot()).toMatchObject({ status: 'disconnected' });
      expect(composed.controller?.getOwnedAttemptId()).toBeNull();
    } finally {
      complete.mockImplementation(() => Response.json({ ok: true }));
      await composed?.runtime.dispose();
      composed?.hostLease.revoke();
      await environment.dispose();
      browser.restore();
      vi.unstubAllGlobals();
    }
  });

  it('settles an actual OpenAI auth-refresh refusal without reconnecting or reminting', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      browser.peer.channel.open();
      await starting;
      const mintCount = environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets')).length;
      browser.peer.channel.message(JSON.stringify({
        type: 'error', event_id: 'refused-auth-refresh',
        error: { type: 'invalid_request_error', code: 'invalid_client_secret', message: 'private-provider-detail' },
      }));
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().errorCode,
        code => code === 'voice_auth_refresh_failed');
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'error', errorCode: 'voice_auth_refresh_failed' });
      expect(composed.controller?.getOwnedAttemptId()).toBeNull();
      expect(browser.peers).toHaveLength(1);
      expect(environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets'))).toHaveLength(mintCount);
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(log.getLogs().join('\n')).not.toContain('private-provider-detail');
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('ends an expired OpenAI session with its typed cause and no automatic remint or reconnect', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      browser.peer.channel.message(JSON.stringify({
        type: 'error', event_id: 'expired-session',
        error: { code: 'session_expired', message: 'private-provider-detail' },
      }));
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().errorCode, code => code === 'voice_session_expired');
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
        status: 'error', errorCode: 'voice_session_expired',
      });
      expect(composed.controller?.getActiveControlSessionId()).toBeNull();
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.peer.createDataChannel).toHaveBeenCalledTimes(1);
      expect(environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets'))).toHaveLength(1);
      expect(log.getLogs().join('\n')).not.toContain('private-provider-detail');
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('keeps transcription and tool errors nonterminal while delivering their sanitized diagnostics', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      log.clear();
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.failed', event_id: 'failed-transcription',
        item_id: 'input', content_index: 0, error: { message: 'private-provider-detail' },
      }));
      browser.peer.channel.message(JSON.stringify({
        type: 'error', event_id: 'failed-tool', error: { code: 'invalid_request_error', message: 'private-provider-detail' },
      }));
      await waitForTestEvent(notify => log.onChange(notify), () => log.getLogs().filter(line => line.includes('"outcome":"provider_error"')).length, count => count === 2);
      expect(log.getLogs().filter(line => line.includes('"outcome":"provider_error"'))).toHaveLength(2);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      expect(composed.controller?.getActiveControlSessionId()).toBe(composed.controlSessionId);
      expect(browser.peer.close).not.toHaveBeenCalled();
      const diagnostics = log.getLogs().filter(line => line.includes('"outcome":"provider_error"'));
      expect(diagnostics.join('\n')).toContain('voice_transcription_failed');
      expect(diagnostics.join('\n')).toContain('provider_response_invalid');
      expect(diagnostics.join('\n')).not.toContain('private-provider-detail');
      browser.peer.channel.message(JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed', event_id: 'next-input',
        item_id: 'next-input', transcript: 'the conversation remains usable',
      }));
      await waitForTestEvent(storage.subscribe, () => readCanonicalVoiceTranscriptSnapshot(composed.historySessionId), entries => entries.some(entry => entry.text === 'the conversation remains usable'));
      expect(readCanonicalVoiceTranscriptSnapshot(composed.historySessionId)).toEqual([
        expect.objectContaining({ role: 'user', text: 'the conversation remains usable' }),
      ]);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('latches a transient output suspension onto a connection that arrives after focus loss', async () => {
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup), { autoStart: false });
    let suspendedBeforeConnection = false;
    machineSubscriptions.push(useVoiceConversationRuntimeStore.subscribe(({ snapshot }) => {
      if (suspendedBeforeConnection || snapshot.controlSessionId !== conversation.controlSessionId || snapshot.state !== 'connecting') return;
      expect(conversation.getConnection()).toBeNull();
      expect(conversation.adapter.setOutputFocusState?.({ sessionId: conversation.controlSessionId, state: 'suspended' })).toBe('applied');
      suspendedBeforeConnection = true;
    }));
    await conversation.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
    expect(suspendedBeforeConnection).toBe(true);
    expect(conversation.context.gain.setTargetAtTime.mock.calls[0]?.[0]).toBe(0);
    await conversation.startOutput();
    expect(conversation.context.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, conversation.context.currentTime, 0.015);
    expect(conversation.adapter.setOutputFocusState?.({ sessionId: conversation.controlSessionId, state: 'active' })).toBe('applied');
    expect(conversation.context.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, conversation.context.currentTime, 0.015);
    expect(conversation.context.sources[0]?.start).toHaveBeenCalled();
  });

  it('starts a fresh attempt with active output focus after its suspended predecessor ends', async () => {
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup));
    const firstContext = conversation.context;
    expect(conversation.adapter.setOutputFocusState?.({ sessionId: conversation.controlSessionId, state: 'suspended' })).toBe('applied');
    expect(firstContext.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, firstContext.currentTime, 0.015);
    await conversation.adapter.stop({ sessionId: conversation.controlSessionId });
    expect(firstContext.close).toHaveBeenCalledTimes(1);
    // The native audio-session owner may recover focus while no Voice attempt
    // exists, so that recovery is intentionally not delivered to this controller.
    await conversation.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
    expect(conversation.context).not.toBe(firstContext);
    expect(conversation.context.gain.setTargetAtTime.mock.calls[0]?.[0]).toBe(1);
    await conversation.startOutput();
    expect(conversation.context.sources[0]?.start).toHaveBeenCalled();
    expect(conversation.context.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, conversation.context.currentTime, 0.015);
    expect(conversation.adapter.getSnapshot().status).toBe('connected');
  });

  it('routes provisional output interruption through only the currently owned connection', async () => {
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup), { autoStart: false });
    const controller = conversation.getController();
    expect(controller.beginOutputInterruptionCandidate()).toBe('unsupported');
    await conversation.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
    await conversation.startOutput();
    const originalSource = conversation.context.sources[0]!;
    expect(controller.beginOutputInterruptionCandidate()).toBe('retained');
    expect(originalSource.stop).toHaveBeenCalledTimes(1);
    controller.resolveOutputInterruptionCandidate('false_alarm');
    expect(conversation.context.sources).toHaveLength(2);
    expect(conversation.context.sources[1]?.start).toHaveBeenCalled();
    await conversation.adapter.stop({ sessionId: conversation.controlSessionId });
    const sourceCountAfterStop = conversation.context.sources.length;
    expect(controller.beginOutputInterruptionCandidate()).toBe('unsupported');
    controller.resolveOutputInterruptionCandidate('false_alarm');
    expect(conversation.context.sources).toHaveLength(sourceCountAfterStop);
  });

  it('declines a stale provider selection before acquiring attempt resources', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      await environment.configureVoice({ ...environment.persistedAccountSettings.voiceSettingsV1, providerId: 'off' });
      const before = createVoiceConversationRuntimeMachine().getSnapshot();
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      expect(createVoiceConversationRuntimeMachine().getSnapshot()).toEqual(before);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(environment.providerFetch).not.toHaveBeenCalled();
      expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
      expect(browser.micSession.teardown).not.toHaveBeenCalled();
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
      expect(log.getLogs().join('\n')).toContain('voice_provider_not_selected');
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('never acquires attempt resources when the attempt is retired during credential preparation', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const mint = deferred<void>();
    const mintEntered = deferred<void>();
    const respond = environment.providerFetch.getMockImplementation();
    if (!respond) throw new Error('OpenAI HTTP boundary unavailable');
    environment.providerFetch.mockImplementation(async (...args) => {
      mintEntered.resolve();
      await mint.promise;
      return await respond(...args);
    });
    const createHistoryCarrier = vi.fn(environment.historySessionPost);
    environment.historySessionPost = createHistoryCarrier;
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([mintEntered.promise, starting]);
      expect(environment.providerFetch).toHaveBeenCalledOnce();
      const stopping = composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      mint.resolve();
      await starting;
      await stopping;
      expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
      expect(createHistoryCarrier).not.toHaveBeenCalled();
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('connected');
    } finally {
      mint.resolve();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it.each([
    ['client_tool_result', 'voice_tool_result_delivery_unrecoverable'],
    ['user_message', 'voice_service_unavailable'],
  ])('settles ElevenLabs asynchronous %s delivery failure with visible Retry and a clean call', async (messageType, code) => {
    const { withGeneratedElevenLabsVoiceRuntime } = await import('@/dev/testkit/harness/elevenLabsVoiceRuntime');
    elevenLabsSdk.startSession
      .mockResolvedValueOnce(createElevenLabsSdkSession('elevenlabs-dropped-result'))
      .mockResolvedValueOnce(createElevenLabsSdkSession('elevenlabs-clean-retry'));
    await withGeneratedElevenLabsVoiceRuntime(async ({ adapter, lifecycle }) => {
      await lifecycle.toggle(null);
      expect(adapter.getSnapshot().status).toBe('connected');
      const callbacks: ElevenLabsSdkStartOptions = elevenLabsSdk.startSession.mock.calls[0]?.[0];
      if (messageType === 'client_tool_result') {
        const parameters = {};
        callbacks.onIncomingEvent?.({ type: 'client_tool_call', client_tool_call: {
          tool_call_id: 'dropped-tool', tool_name: 'listSessions', parameters,
        } });
        const tool = callbacks.clientTools?.listSessions;
        if (!tool) throw new Error('Expected provider listSessions callback');
        // The SDK awaits this callback, then sends the result asynchronously.
        // Its LiveKit reconnect does not publish onDisconnect to the host.
        await tool(parameters);
      }
      callbacks.onDebug?.({ type: 'send_message_error', message: {
        message: { type: messageType, tool_call_id: 'dropped-tool', result: 'private-tool-output' },
        error: Object.assign(new Error('Failed to send message via WebRTC: private-vendor-error'),
          { name: 'PublishDataError', code: 14 }),
      } });
      await vi.waitFor(() => expect(adapter.getSnapshot()).toMatchObject({ errorCode: code, errorRecoveryAction: 'retry' }));
      const snapshot = adapter.getSnapshot();
      expect(snapshot).toMatchObject({ errorCode: code, errorRecoveryAction: 'retry', canStop: false });
      expect(snapshot.errorFailureCause).toEqual({ phase: messageType === 'client_tool_result'
        ? 'elevenlabs.tool_result.publish' : 'elevenlabs.control.publish',
        errorClass: 'Error', errorCode: null, httpStatus: null, nativeErrorCode: '14' });
      expect(resolveVoiceSurfaceState(snapshot)).toBe('error');
      expect(resolveVoiceAttemptControl({ ...snapshot, surfaceState: resolveVoiceSurfaceState(snapshot),
        tone: 'neutral', muted: false, capturing: false, startAdmitted: true, hasRecovery: true,
      })).toMatchObject({ primaryAction: 'recover', recoveryAvailable: true });
      expect(elevenLabsSdk.startSession).toHaveBeenCalledOnce();
      await lifecycle.retry(snapshot.sessionId ?? '');
      expect(elevenLabsSdk.startSession).toHaveBeenCalledTimes(2);
      expect(adapter.getSnapshot().status).toBe('connected');
      expect(elevenLabsSdk.startSession.mock.calls[1]?.[0]).not.toBe(callbacks);
      expect(log.getLogs().join('\n')).not.toMatch(/private-tool-output|private-vendor-error/);
      await adapter.stop({ sessionId: adapter.getSnapshot().sessionId ?? '' });
    });
  });

  it('retains ElevenLabs user and assistant SDK messages through the generated runtime', async () => {
    const { withGeneratedElevenLabsVoiceRuntime } = await import('@/dev/testkit/harness/elevenLabsVoiceRuntime');
    const { readStoredSessionMessages } = await import('@happier-dev/session-core/messages');
    const { voiceSessionBindingStore } = await import('@/voice/binding/voiceConversationBindingStore');
    elevenLabsSdk.startSession.mockResolvedValue(createElevenLabsSdkSession('elevenlabs-transcript'));
    await withGeneratedElevenLabsVoiceRuntime(async ({ adapter }) => {
      // Exercise actual direct-media carrier publication, not the harness's
      // pre-admitted binding used by its unrelated context consumers.
      voiceSessionBindingStore.getState().unbind('qa-history');
      await adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      expect(voiceSessionBindingStore.getState().getByControlSessionId(adapter.getSnapshot().sessionId ?? ''))
        .toMatchObject({ conversationSessionId: 'qa-history', lifetime: 'runtime_attempt' });
      const callbacks: ElevenLabsSdkStartOptions = elevenLabsSdk.startSession.mock.calls[0]?.[0];
      // @elevenlabs/client 1.18.0 BaseConversation.handleUserTranscript /
      // handleAgentResponse project these exact payloads from the provider wire.
      callbacks.onMessage?.({ source: 'user', role: 'user', event_id: 42, message: 'What is two plus two?' });
      callbacks.onMessage?.({ source: 'ai', role: 'agent', event_id: 43, message: 'Two plus two is four.' });
      const retained = () => readStoredSessionMessages(storage.getState(), 'qa-history');
      await waitForTestEvent(storage.subscribe, retained,
        entries => entries.some(entry => entry.kind === 'agent-text' && entry.text === 'Two plus two is four.'));
      expect(retained()).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'user-text', text: 'What is two plus two?' }),
        expect.objectContaining({ kind: 'agent-text', text: 'Two plus two is four.' }),
      ]));
      await adapter.stop({ sessionId: adapter.getSnapshot().sessionId ?? '' });
      expect(retained()).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'user-text', text: 'What is two plus two?' }),
        expect.objectContaining({ kind: 'agent-text', text: 'Two plus two is four.' }),
      ]));
    });
  });

  it('passes the provider-neutral start request through preparation without interpreting it', async () => {
    const { withGeneratedElevenLabsVoiceRuntime } = await import('@/dev/testkit/harness/elevenLabsVoiceRuntime');
    elevenLabsSdk.startSession.mockResolvedValue(createElevenLabsSdkSession('elevenlabs-start-request'));
    await withGeneratedElevenLabsVoiceRuntime(async ({ adapter }) => {
      await adapter.start({ sessionId: '', requestedTargetSessionAddress: null, textOnly: true, initialContext: 'context' });
      expect(elevenLabsSdk.startSession).toHaveBeenCalledTimes(1);
      expect(elevenLabsSdk.startSession.mock.calls[0]?.[0]).toMatchObject({
        textOnly: true,
        overrides: { conversation: { textOnly: true } },
        dynamicVariables: { initialConversationContext: 'context' },
      });
      expect(adapter.getSnapshot().status).toBe('connected');
      expect(elevenLabsSdk.sendContextualUpdate).not.toHaveBeenCalled();
      await adapter.stop({ sessionId: adapter.getSnapshot().sessionId ?? '' });
      expect(elevenLabsSdk.endSession).toHaveBeenCalledTimes(1);
    });
  });

  it('admits actual OpenAI client authority before acquiring media and creating its offer', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      const mintIndex = environment.providerFetch.mock.calls.findIndex(([url]) => String(url).endsWith('/client_secrets'));
      expect(mintIndex).toBeGreaterThanOrEqual(0);
      expect(globalThis.navigator.mediaDevices.getUserMedia).toHaveBeenCalled();
      expect(browser.peer.createOffer).toHaveBeenCalled();
      const mintOrder = environment.providerFetch.mock.invocationCallOrder[mintIndex]!;
      const captureOrder = vi.mocked(globalThis.navigator.mediaDevices.getUserMedia).mock.invocationCallOrder[0]!;
      const offerOrder = browser.peer.createOffer.mock.invocationCallOrder[0]!;
      expect(mintOrder).toBeLessThan(captureOrder);
      expect(captureOrder).toBeLessThan(offerOrder);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('releases attempt resources exactly once for declined starts and connected stops', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const voice = environment.persistedAccountSettings.voiceSettingsV1;
    const providerId = environment.entry.providerId;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers,
      [providerId]: { schemaVersion: 1, config: { ...readVoiceProviderSettingsConfig(voice, providerId), turnDetection: 'not-a-turn-mode' } },
    } });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      expect(environment.providerFetch).not.toHaveBeenCalled();
      expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
      expect(browser.micSession.teardown).not.toHaveBeenCalled();
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(log.getLogs().join('\n')).toContain('voice_provider_settings_invalid');
      // Publish the canonical SavedSecret configuration again through the
      // real Account settings owner before exercising connected teardown.
      await environment.installSavedSecretSettings();
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('settles an actual denied microphone preparation and releases partial acquisition once', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    vi.spyOn(globalThis.navigator.mediaDevices, 'getUserMedia').mockRejectedValue(
      new DOMException('private microphone permission detail', 'NotAllowedError'),
    );
    const composed = await environment.createRuntime(browser);
    const statuses: string[] = [];
    const unsubscribe = composed.runtime.adapter.subscribe?.(() => {
      statuses.push(composed.runtime.adapter.getSnapshot().status);
    }) ?? (() => {});
    try {
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      expect(statuses).not.toContain('connected');
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ errorCode: 'mic_permission_denied' });
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets'))).toHaveLength(1);
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(log.getLogs().join('\n')).not.toContain('private microphone permission detail');
    } finally {
      unsubscribe();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('preserves a safe coded resource-preflight failure without exposing its raw message', async () => {
    const machine = createMachineFixture();
    const providerPrepare = vi.fn(async () => ({
      kind: 'prepared' as const,
      session: { config: {}, safeMetadata: null },
    }));
    const createConnection = vi.fn(async () => createConnectionFixture().connection);
    const controller = createVoiceConversationController({
      adapter: createAdapter({ prepare: providerPrepare }),
      machine: machine.machine,
      createConnection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      resources: {
        preflight: async () => {
          throw Object.assign(new Error('sensitive machine path: /private/workspace'), {
            code: 'VOICE_AGENT_TARGET_MACHINE_OFFLINE',
          });
        },
        prepare: vi.fn(async () => {}),
        release: vi.fn(async () => {}),
      },
    });

    await expect(controller.start({ controlSessionId: 'binding-preflight' })).resolves.toEqual({
      status: 'failed',
      code: 'VOICE_AGENT_TARGET_MACHINE_OFFLINE',
    });
    expect(providerPrepare).not.toHaveBeenCalled();
    expect(createConnection).not.toHaveBeenCalled();
    expect(controller.getOwnedControlSessionId()).toBeNull();
    expect(machine.transitions).toEqual(['connecting', 'failed']);
  });

  it.each([
    'session_refresh_failed',
    'session_metadata_wait_timed_out',
    'birth_metadata_missing',
  ] as const)('preserves the bounded %s diagnostic when a coded start failure is recorded', async (reason) => {
    const machine = createMachineFixture();
    const failed = vi.fn(machine.machine.failed);
    const controller = createVoiceConversationController({
      adapter: createAdapter({
        prepare: async () => {
          throw Object.assign(new Error('private provider or transport detail'), {
            code: 'VOICE_CONVERSATION_METADATA_COMMIT_FAILED',
            reason,
            cause: { secret: 'must-not-be-recorded' },
          });
        },
      }),
      machine: {
        ...machine.machine,
        failed,
      },
      createConnection: async () => createConnectionFixture().connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
    });

    await expect(controller.start({ controlSessionId: `metadata-${reason}` })).resolves.toEqual({
      status: 'failed',
      code: 'VOICE_CONVERSATION_METADATA_COMMIT_FAILED',
    });
    expect(failed).toHaveBeenCalledWith({
      controlSessionId: `metadata-${reason}`,
      attemptId: 1,
      code: 'VOICE_CONVERSATION_METADATA_COMMIT_FAILED',
      diagnosticReason: reason,
      failureCause: { phase: 'voice.runtime', errorClass: 'Error', errorCode: null, httpStatus: null },
    });
  });

  it('redacts an unsafe resource-preflight error code to the generic connection failure', async () => {
    const controller = createVoiceConversationController({
      adapter: createAdapter(),
      machine: createMachineFixture().machine,
      createConnection: async () => createConnectionFixture().connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      resources: {
        preflight: async () => {
          throw Object.assign(new Error('private failure'), {
            code: 'machine unavailable at /Users/private/repository',
          });
        },
        prepare: vi.fn(async () => {}),
        release: vi.fn(async () => {}),
      },
    });

    await expect(controller.start({ controlSessionId: 'unsafe-code' })).resolves.toEqual({
      status: 'failed',
      code: 'voice_connection_failed',
    });
  });

  it.each([
    'provider preflight',
    'resource prepare',
    'provider prepare',
  ] as const)('normalizes typed %s decline codes at every controller output', async (boundary) => {
    const failureCause = projectActionFailureCauseV1(Object.assign(new TypeError('private provider response'), { status: 429 }), 'voice.preflight');
    for (const [code, expectedCode] of [
      ['machine unavailable at /Users/private/repository', 'voice_connection_failed'],
      ['VOICE_AGENT_TARGET_MACHINE_OFFLINE', 'VOICE_AGENT_TARGET_MACHINE_OFFLINE'],
    ] as const) {
      const releasePrepared = vi.fn(async () => {});
      const machine = createMachineFixture();
      const disconnected = vi.fn(machine.machine.disconnected);
      const adapter = createAdapter({
        releasePrepared,
        ...(boundary === 'provider preflight'
          ? { preflight: async () => ({ kind: 'declined' as const, code, failureCause }) }
          : {}),
        ...(boundary === 'provider prepare'
          ? { prepare: async () => ({ kind: 'declined' as const, code, failureCause }) }
          : {}),
      });
      const resources = boundary === 'resource prepare'
        ? {
            prepare: vi.fn(async () => ({ kind: 'declined' as const, code, failureCause })),
            release: vi.fn(async () => {}),
          }
        : undefined;
      const controller = createVoiceConversationController({
        adapter,
        machine: {
          ...machine.machine,
          disconnected,
        },
        createConnection: async () => createConnectionFixture().connection,
        isSelectionCurrent: () => true,
        onCanonicalEvent: async () => {},
        resources,
      });

      await expect(controller.start({ controlSessionId: `decline-${boundary}` })).resolves.toEqual({
        status: 'declined',
        code: expectedCode,
      });
      expect(disconnected).toHaveBeenCalledWith({
        controlSessionId: `decline-${boundary}`,
        attemptId: 1,
        code: expectedCode,
        failureCause,
      });
      expect(releasePrepared).toHaveBeenCalledWith({
        controlSessionId: `decline-${boundary}`,
        attemptId: 1,
        reason: { code: 'error', detail: expectedCode },
      });
    }
  });

  it('settles prepared, declined, and aborted starts exactly once', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    let wallClockMs = Date.now();
    let advanceAfterReceivingClockRead: number | null = null;
    // Install before activation: both the credential parser's captured clock
    // and the provider's later expiry guard observe this same physical clock.
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => {
      const observed = wallClockMs;
      if (advanceAfterReceivingClockRead !== null) {
        const next = advanceAfterReceivingClockRead;
        advanceAfterReceivingClockRead = null;
        queueMicrotask(() => { wallClockMs = next; });
      }
      return observed;
    });
    const composed = await environment.createRuntime(browser);
    const mint = deferred<void>();
    const abortMintEntered = deferred<void>();
    const states: string[] = [];
    const unsubscribe = useVoiceConversationRuntimeStore.subscribe(({ snapshot }, previous) => {
      if (snapshot.controlSessionId === composed.controlSessionId && snapshot.state !== previous.snapshot.state) {
        states.push(snapshot.state);
      }
    });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.remoteDescriptionSet), starting]);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      browser.peer.channel.open();
      await starting;
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      expect(states.filter(state => state === 'connected')).toHaveLength(1);
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      const firstPeer = browser.peer;
      const firstTrack = browser.micTrack;
      expect(firstPeer.close).toHaveBeenCalledTimes(1);
      expect(firstTrack.stop).toHaveBeenCalledTimes(1);
      const respond = environment.providerFetch.getMockImplementation();
      if (!respond) throw new Error('OpenAI HTTP boundary is absent');
      const expiresAtSeconds = Math.floor(wallClockMs / 1_000) + 60;
      const expiryBoundaryMs = expiresAtSeconds * 1_000;
      environment.providerFetch.mockImplementation(async (input, init) => {
        if (!String(input).endsWith('/client_secrets')) return await respond(input, init);
        wallClockMs = expiryBoundaryMs - OPENAI_CLIENT_AUTH_EXPIRY_SAFETY_WINDOW_MS - 1;
        const payload = new TextEncoder().encode(JSON.stringify(environment.createClientAuthProviderResponse(
          'ek_preparation_expiry', expiresAtSeconds,
        )));
        const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(payload); controller.close(); } });
        const getReader = body.getReader.bind(body);
        vi.spyOn(body, 'getReader').mockImplementation(options => {
          const reader = getReader(options);
          if (reader instanceof ReadableStreamDefaultReader) {
            const read = reader.read.bind(reader);
            vi.spyOn(reader, 'read').mockImplementation(async () => {
              const chunk = await read();
              if (chunk.done) advanceAfterReceivingClockRead = expiryBoundaryMs;
              return chunk;
            });
          }
          return reader;
        });
        // The HTTP artifact is fresh at receipt, then the wall clock advances
        // before the provider's asynchronous preparation continuation.
        return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
      });
      states.length = 0;
      await expect(composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null })).resolves.toBeUndefined();
      expect(states).toEqual(['connecting', 'disconnected']);
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'error', errorCode: 'voice_auth_expired' });
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.peers).toEqual([firstPeer]);
      expect(globalThis.navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);

      environment.providerFetch.mockImplementation(async (input, init) => {
        if (String(input).endsWith('/client_secrets')) { abortMintEntered.resolve(); await mint.promise; }
        return await respond(input, init);
      });
      states.length = 0;
      const mintsBeforeAbort = environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets')).length;
      const aborted = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([abortMintEntered.promise, aborted]);
      expect(environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets')))
        .toHaveLength(mintsBeforeAbort + 1);
      const stopping = composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      mint.resolve();
      await aborted;
      await stopping;
      expect(states).toEqual(['connecting', 'ending', 'disconnected']);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.peers).toEqual([firstPeer]);
      expect(globalThis.navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(firstPeer.close).toHaveBeenCalledTimes(1);
    } finally {
      mint.resolve();
      unsubscribe();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      clock.mockRestore();
      browser.restore();
    }
  });

  it('initializes every connected transport with the owned request before publishing connected', async () => {
    const { withGeneratedElevenLabsVoiceRuntime } = await import('@/dev/testkit/harness/elevenLabsVoiceRuntime');
    const sdkSession = createElevenLabsSdkSession('elevenlabs-prepared-context');
    const sdkNegotiation = deferred<typeof sdkSession>();
    const sdkStarted = deferred<void>();
    elevenLabsSdk.startSession.mockImplementationOnce(async () => {
      sdkStarted.resolve();
      return await sdkNegotiation.promise;
    });
    await withGeneratedElevenLabsVoiceRuntime(async ({ adapter }) => {
      const starting = adapter.start({ sessionId: '', requestedTargetSessionAddress: null,
        textOnly: true, initialContext: 'workspace context' });
      try {
        await Promise.race([sdkStarted.promise, starting]);
        expect(elevenLabsSdk.startSession).toHaveBeenCalledTimes(1);
        expect(elevenLabsSdk.startSession.mock.calls[0]?.[0]).toMatchObject({
          dynamicVariables: { initialConversationContext: 'workspace context' },
        });
        expect(adapter.getSnapshot().status).toBe('connecting');
        expect(elevenLabsSdk.sendContextualUpdate).not.toHaveBeenCalled();
        sdkNegotiation.resolve(sdkSession);
        await starting;
        expect(adapter.getSnapshot().status).toBe('connected');
        // The actual ElevenLabs preparation already placed this request into
        // SDK startup; the host must not send it again after connect.
        expect(elevenLabsSdk.sendContextualUpdate).not.toHaveBeenCalled();
        await adapter.stop({ sessionId: adapter.getSnapshot().sessionId ?? '' });
      } finally {
        sdkNegotiation.resolve(sdkSession);
        await starting;
      }
    });
    // OpenAI is a real producer of the complementary unprepared context path.
    // Its reconnect must carry the same owned request before connected too.
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const contextWire = encodeOpenAiRealtimeClientEvent({ type: 'conversation.item.create', item: {
      type: 'message', role: 'system', content: [{ type: 'input_text', text: '[Context update]\nworkspace context' }],
    } });
    let connectedPublications = 0;
    const unsubscribe = useVoiceConversationRuntimeStore.subscribe(({ snapshot }, previous) => {
      if (snapshot.adapterId !== environment.entry.providerId || snapshot.state !== 'connected'
        || previous.snapshot.state === 'connected') return;
      expect(browser.peer.channel.sent.map(wire => JSON.parse(wire)).filter(event => (
        event.type === 'conversation.item.create' && event.item?.role === 'system'
      ))).toEqual([contextWire]);
      connectedPublications += 1;
    });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null,
        initialContext: 'workspace context' });
      await Promise.race([browser.peerCreated().then(peer => peer.remoteDescriptionSet), starting]);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      browser.peer.channel.open();
      await starting;
      const firstPeer = browser.peer;
      const ownedAttempt = composed.controller?.getOwnedAttemptId();
      expect(connectedPublications).toBe(1);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const reconnecting = composed.requestReconnect();
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().reconnectRetryAvailable, value => value === true);
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      await Promise.race([browser.peerCreated(1).then(peer => peer.remoteDescriptionSet), reconnecting]);
      expect(browser.peers).toHaveLength(2);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      expect(firstPeer.close).toHaveBeenCalledTimes(1);
      expect(connectedPublications).toBe(1);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connecting');
      expect(resolveVoiceSnapshotRecoveryAction(composed.runtime.adapter.getSnapshot())).toBe('retry');
      browser.peer.channel.open();
      await expect(reconnecting).resolves.toBe(true);
      expect(connectedPublications).toBe(2);
      expect(composed.controller?.getOwnedAttemptId()).toBe(ownedAttempt);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      expect(useVoiceConversationRuntimeStore.getState().snapshot.reconnecting).toBe(false);
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBeUndefined();
      expect(resolveVoiceSnapshotRecoveryAction(composed.runtime.adapter.getSnapshot())).toBeNull();
    } finally {
      unsubscribe();
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('reapplies a held non-active output focus state before a reconnect can play', async () => {
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup));
    const firstContext = conversation.context;
    const firstConnection = conversation.getConnection();
    const duckGain = VOICE_RUNTIME_CONFIG_DEFAULTS.turnTaking.interruption.duckGain;
    expect(conversation.adapter.setOutputFocusState?.({ sessionId: conversation.controlSessionId, state: 'ducked' })).toBe('applied');
    expect(firstContext.gain.setTargetAtTime).toHaveBeenLastCalledWith(duckGain, firstContext.currentTime, 0.015);
    await conversation.startOutput();
    const oldOutput = firstContext.sources.at(-1)!;
    const focusCallsBeforeReconnect = firstContext.gain.setTargetAtTime.mock.calls.length;
    const openGate = conversation.sdk.holdNextOpen();
    try {
      const reconnecting = conversation.requestReconnect();
      await Promise.race([openGate.entered, reconnecting]);
      expect(conversation.sdk.openCount).toBe(2);
      // A reconnect replaces the PCM connection/scheduler, not the attempt's
      // mic-owned AudioContext. The new scheduler must start with held focus.
      expect(firstConnection?.state()).toBe('closed');
      expect(conversation.getConnection()).not.toBe(firstConnection);
      expect(oldOutput.stop).toHaveBeenCalledTimes(1);
      expect(firstContext.disconnectGain).toHaveBeenCalledTimes(1);
      expect(firstContext.close).not.toHaveBeenCalled();
      expect(conversation.context).toBe(firstContext);
      expect(firstContext.gain.setTargetAtTime.mock.calls.slice(focusCallsBeforeReconnect)[0]?.[0]).toBe(duckGain);
      expect(conversation.getConnection()?.state()).toBe('connecting');
      openGate.release();
      await expect(reconnecting).resolves.toBe(true);
      await conversation.startOutput();
      expect(conversation.context.gain.setTargetAtTime).toHaveBeenLastCalledWith(duckGain, conversation.context.currentTime, 0.015);
    } finally {
      openGate.release();
    }
  });

  it.each([
    {
      failure: 'ordinary provider rejection',
      error: new Error('provider_unreachable'),
      expectedCode: 'voice_connection_failed',
    },
    {
      failure: 'transport-originated abort-shaped rejection while the attempt remains live',
      error: Object.assign(new Error('voice_webrtc_ice_failed'), {
        name: 'AbortError',
        code: 'voice_webrtc_ice_failed',
      }),
      expectedCode: 'voice_webrtc_ice_failed',
    },
  ])('keeps $failure controller-visible with its safe code and releases ownership', async ({
    error,
    expectedCode,
  }) => {
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup), { autoStart: false });
    const states: string[] = [];
    machineSubscriptions.push(useVoiceConversationRuntimeStore.subscribe(({ snapshot }, previous) => {
      if (snapshot.controlSessionId === conversation.controlSessionId && snapshot.state !== previous.snapshot.state) states.push(snapshot.state);
    }));
    const openGate = conversation.sdk.holdNextOpen();
    try {
      const starting = conversation.adapter.start({ sessionId: '', requestedTargetSessionAddress: null }).catch((failure: unknown) => failure);
      await Promise.race([openGate.entered, starting]);
      expect(conversation.sdk.openCount).toBe(1);
      expect(conversation.getController().getOwnedControlSessionId()).toBe(conversation.controlSessionId);
      openGate.reject(error);
      await expect(starting).resolves.toMatchObject({ code: expectedCode });
      expect(conversation.adapter.getSnapshot()).toMatchObject({ status: 'error', errorCode: expectedCode });
      expect(conversation.getController().getOwnedControlSessionId()).toBeNull();
      expect(conversation.getConnection()?.state()).toBe('closed');
      expect(conversation.context.close).toHaveBeenCalledTimes(1);
      expect(states[0]).toBe('connecting');
      expect(states.at(-1)).toBe('error');
      expect(states).not.toContain('connected');
    } finally {
      openGate.release();
    }
  });

  it.each([
    'voice_webrtc_control_malformed',
    'voice_connection_inbound_overflow',
  ])('fails closed for non-transport %s when the owned WebRTC event queue terminates', async (failureCode) => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      if (failureCode === 'voice_webrtc_control_malformed') {
        browser.peer.channel.message('not a JSON control frame');
      } else {
        // The actual WebRTC owner's default queue admits 256 waiting controls.
        // One additional frame satisfies its pending read; the next overflows.
        const controlQueueCapacity = 256;
        for (let index = 0; index < controlQueueCapacity + 2 && browser.peer.channel.readyState === 'open'; index += 1) {
          browser.peer.channel.message(JSON.stringify({ type: 'input_audio_buffer.speech_started', event_id: `queued-${index}` }));
        }
      }
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().errorCode, code => code === failureCode);
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'error', errorCode: failureCode });
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
      expect(browser.peer.createDataChannel).toHaveBeenCalledTimes(1);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('bounds an initial connection that never becomes ready and releases ownership', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null }).catch((error: unknown) => error);
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      expect(composed.controller?.getOwnedControlSessionId()).toBe(composed.controlSessionId);
      // The physical channel never opens. Use the canonical connection owner's
      // full budget, not an independently authored shorter test timeout.
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.connectionReadyTimeoutMs);
      await expect(starting).resolves.toMatchObject({ code: 'voice_connection_timeout' });
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'error', errorCode: 'voice_connection_timeout' });
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('keeps an explicit stop authoritative when an abort-ignoring connection later times out', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const signaling = deferred<void>();
    const signalingEntered = deferred<void>();
    const respond = environment.providerFetch.getMockImplementation();
    if (!respond) throw new Error('OpenAI HTTP boundary is absent');
    environment.providerFetch.mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('/calls')) { signalingEntered.resolve(); await signaling.promise; }
      return await respond(...args);
    });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([signalingEntered.promise, starting]);
      expect(environment.providerFetch.mock.calls.some(([url]) => String(url).endsWith('/calls'))).toBe(true);
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      signaling.resolve();
      await starting;
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.connectionReadyTimeoutMs);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(composed.runtime.adapter.getSnapshot().status).toBe('disconnected');
      expect(browser.peer.setRemoteDescription).not.toHaveBeenCalled();
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
    } finally {
      signaling.resolve();
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('releases provider preparation state when a prepared connection never becomes active', async () => {
    const releasePrepared = vi.fn(async () => {});
    const connection = createConnectionFixture();
    connection.connect.mockImplementation(async () => {
      throw new Error('missing_provider_identity');
    });
    const adapter = Object.assign(createAdapter(), { releasePrepared }) as VoiceRealtimeProtocolAdapter;
    const controller = createVoiceConversationController({
      adapter,
      machine: createMachineFixture().machine,
      createConnection: async () => connection.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
    });

    await controller.start({ controlSessionId: 'prepared-but-not-active' });
    expect(releasePrepared).toHaveBeenCalledTimes(1);
    expect(releasePrepared).toHaveBeenCalledWith({
      controlSessionId: 'prepared-but-not-active',
      attemptId: 1,
      reason: { code: 'error' },
    });
  });

  it('releases ownership before publishing a terminal machine settlement', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const voice = environment.persistedAccountSettings.voiceSettingsV1;
    const providerId = environment.entry.providerId;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers,
      [providerId]: { schemaVersion: 1, config: { ...readVoiceProviderSettingsConfig(voice, providerId), turnDetection: 'not-a-turn-mode' } },
    } });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const observedOwnership: Array<string | null> = [];
    const unsubscribe = useVoiceConversationRuntimeStore.subscribe(({ snapshot }) => {
      if (snapshot.controlSessionId === composed.controlSessionId && snapshot.error?.reason === 'voice_provider_settings_invalid') {
        observedOwnership.push(composed.controller?.getOwnedControlSessionId() ?? null);
      }
    });
    try {
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      expect(observedOwnership).toEqual([null]);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('makes stale preparation inert and closes the original connection on stop during connect', async () => {
    const firstPreparation = deferred<Awaited<ReturnType<VoiceRealtimeProtocolAdapter['prepare']>>>();
    const connectGate = deferred<void>();
    const firstConnection = createConnectionFixture('sdk_handle');
    firstConnection.connect.mockImplementation(async () => await connectGate.promise);
    const secondConnection = createConnectionFixture();
    const machine = createMachineFixture();
    let prepareCount = 0;
    const controller = createVoiceConversationController({
      adapter: createAdapter({
        prepare: async () => {
          prepareCount += 1;
          return prepareCount === 1
            ? await firstPreparation.promise
            : { kind: 'prepared', session: { config: {}, safeMetadata: null } };
        },
      }),
      machine: machine.machine,
      createConnection: async (_session, attempt) => attempt === 1
        ? firstConnection.connection
        : secondConnection.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
    });

    const staleStart = controller.start({ controlSessionId: 'stale' });
    const liveStart = controller.start({ controlSessionId: 'live' });
    firstPreparation.resolve({ kind: 'prepared', session: { config: {}, safeMetadata: null } });
    await expect(staleStart).resolves.toEqual({ status: 'aborted' });
    await expect(liveStart).resolves.toEqual({ status: 'connected' });
    expect(firstConnection.connect).not.toHaveBeenCalled();

    const connectingController = createVoiceConversationController({
      adapter: createAdapter(),
      machine: createMachineFixture().machine,
      createConnection: async () => firstConnection.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
    });
    const connecting = connectingController.start({ controlSessionId: 'during-connect' });
    await Promise.race([firstConnection.connectEntered, connecting]);
    expect(firstConnection.connect).toHaveBeenCalled();
    const stopping = connectingController.stop();
    connectGate.resolve();
    await expect(connecting).resolves.toEqual({ status: 'aborted' });
    await stopping;
    expect(firstConnection.close).toHaveBeenCalledTimes(1);
  });

  it('settles stopped A before same-session replacement B takes ownership', async () => {
    const closeGate = deferred<void>();
    const closeEntered = deferred<void>();
    ownedRuntimeCleanups.push(async () => { closeGate.resolve(); });
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup));
    const firstContext = conversation.context;
    const firstConnection = conversation.getConnection();
    firstContext.close.mockImplementation(async () => { closeEntered.resolve(); await closeGate.promise; });
    const controller = conversation.getController();
    let stopped = false;
    const stopping = conversation.adapter.stop({ sessionId: conversation.controlSessionId }).then(() => { stopped = true; });
    try {
      await Promise.race([closeEntered.promise, stopping]);
      expect(firstContext.close).toHaveBeenCalledTimes(1);
      const replacement = conversation.adapter.start({ sessionId: conversation.controlSessionId, requestedTargetSessionAddress: null });
      await Promise.resolve();
      expect(conversation.sdk.openCount).toBe(1);
      expect(stopped).toBe(false);
      closeGate.resolve();
      await replacement;
      expect(controller.getOwnedControlSessionId()).toBe(conversation.controlSessionId);
      expect(controller.getOwnedAttemptId()).toBe(2);
      expect(firstConnection?.state()).toBe('closed');
      expect(conversation.sdk.openCount).toBe(2);
      expect(conversation.context).not.toBe(firstContext);
      expect(conversation.context.close).not.toHaveBeenCalled();
      expect(conversation.adapter.getSnapshot().status).toBe('connected');
      await stopping;
      expect(controller.getOwnedAttemptId()).toBe(2);
      expect(controller.getOwnedControlSessionId()).toBe(conversation.controlSessionId);
      expect(conversation.adapter.getSnapshot().status).toBe('connected');
      await conversation.adapter.stop({ sessionId: conversation.controlSessionId });
      expect(conversation.context.close).toHaveBeenCalledTimes(1);
      expect(controller.getOwnedAttemptId()).toBeNull();
    } finally {
      closeGate.resolve();
      await stopping;
    }
  });

  it('settles failed A before same-session replacement B takes ownership', async () => {
    const closeGate = deferred<void>();
    const closeEntered = deferred<void>();
    ownedRuntimeCleanups.push(async () => { closeGate.resolve(); });
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup));
    const firstContext = conversation.context;
    const firstConnection = conversation.getConnection();
    const firstTrack = conversation.browser.micTrack;
    firstContext.close.mockImplementation(async () => { closeEntered.resolve(); await closeGate.promise; });
    firstTrack.dispatchEvent(new Event('ended'));
    try {
      await closeEntered.promise;
      expect(firstContext.close).toHaveBeenCalledTimes(1);
      const replacement = conversation.adapter.start({ sessionId: conversation.controlSessionId, requestedTargetSessionAddress: null });
      await Promise.resolve();
      expect(conversation.sdk.openCount).toBe(1);
      closeGate.resolve();
      await replacement;
      expect(conversation.getController().getOwnedControlSessionId()).toBe(conversation.controlSessionId);
      expect(conversation.getController().getOwnedAttemptId()).toBe(2);
      expect(firstConnection?.state()).toBe('closed');
      expect(conversation.sdk.openCount).toBe(2);
      expect(conversation.context).not.toBe(firstContext);
      expect(conversation.browser.micTrack).not.toBe(firstTrack);
      expect(conversation.browser.micTrack.readyState).toBe('live');
      expect(conversation.context.close).not.toHaveBeenCalled();
      expect(conversation.adapter.getSnapshot().status).toBe('connected');
      await conversation.startOutput();
      expect(conversation.context.sources[0]?.start).toHaveBeenCalled();
      expect(conversation.adapter.getSnapshot().status).toBe('connected');
    } finally {
      closeGate.resolve();
    }
  });

  it('keeps A cancelled when replacement B fails selection before A settles late', async () => {
    const { storage } = await import('@/sync/domains/state/storage');
    const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const voice = storage.getState().settings.voiceSettingsV1;
    const publishSelection = (providerId: string) => {
      const current = storage.getState().settings;
      storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({
        voiceSettingsV1: { ...voice, providerId },
      }, current));
    };
    const states: string[] = [];
    const unsubscribe = useVoiceConversationRuntimeStore.subscribe(({ snapshot }) => {
      if (snapshot.controlSessionId === composed.controlSessionId) states.push(snapshot.state);
    });
    try {
      let firstSettled = false;
      const first = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null }).then(() => { firstSettled = true; });
      const stopping = composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      publishSelection('off');
      const replacement = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      expect(firstSettled).toBe(false);
      await replacement;
      expect(log.getLogs().join('\n')).toContain('voice_provider_not_selected');
      publishSelection(environment.entry.providerId);
      await stopping;
      await first;
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(environment.providerFetch).not.toHaveBeenCalled();
      expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
      expect(states).not.toContain('connected');
      expect(composed.runtime.adapter.getSnapshot().status).toBe('disconnected');
    } finally {
      unsubscribe();
      publishSelection(environment.entry.providerId);
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('fences a real provider selection change while OpenAI credentials are being minted', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const mint = deferred<void>();
    const mintEntered = deferred<void>();
    const respond = environment.providerFetch.getMockImplementation();
    if (!respond) throw new Error('OpenAI HTTP boundary unavailable');
    environment.providerFetch.mockImplementation(async (...args) => {
      mintEntered.resolve();
      await mint.promise;
      return await respond(...args);
    });
    const composed = await environment.createRuntime(browser);
    const statuses: string[] = [];
    const unsubscribe = composed.runtime.adapter.subscribe?.(() => {
      statuses.push(composed.runtime.adapter.getSnapshot().status);
    }) ?? (() => {});
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([mintEntered.promise, starting]);
      expect(environment.providerFetch).toHaveBeenCalledOnce();
      await environment.configureVoice({ ...environment.persistedAccountSettings.voiceSettingsV1, providerId: 'off' });
      mint.resolve();
      await starting;
      expect(statuses).not.toContain('connected');
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('connecting');
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.micSession.ensureActive).not.toHaveBeenCalled();
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
      const failures: unknown[] = log.getLogs().filter(line => line.startsWith('[voiceRuntimeFailure] '))
        .map(line => JSON.parse(line.slice(line.indexOf('{'))));
      expect(failures).toContainEqual(expect.objectContaining({
        kind: 'aborted', reason: 'voice_start_not_settled',
      }));
    } finally {
      mint.resolve();
      unsubscribe();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('gates turn actions on semantic capability and forwards canonical events', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const controller = composed.controller;
      if (!controller) throw new Error('Actual OpenAI controller is absent');
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      browser.peer.channel.message(JSON.stringify({ type: 'input_audio_buffer.speech_started', event_id: 'speech-controls' }));
      browser.peer.channel.message(JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'controls-transcript', item_id: 'controls-transcript', transcript: 'canonical controls remain usable',
      }));
      await waitForTestEvent(storage.subscribe, () => readCanonicalVoiceTranscriptSnapshot(composed.historySessionId), entries => entries.some(entry => entry.text === 'canonical controls remain usable'));
      expect(readCanonicalVoiceTranscriptSnapshot(composed.historySessionId)).toEqual([
        expect.objectContaining({ role: 'user', text: 'canonical controls remain usable' }),
      ]);
      const sentBeforeAction = browser.peer.channel.sent.length;
      await expect(controller.performTurnControl('cancel_response')).resolves.toEqual({ status: 'sent' });
      await expect(controller.performTurnControl('send_exact_message')).resolves.toEqual({
        status: 'unavailable', code: 'voice_turn_action_unsupported',
      });
      expect(browser.peer.channel.sent.slice(sentBeforeAction).map(wire => JSON.parse(wire))).toEqual([
        { type: 'response.cancel' },
      ]);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it.each([true, false])('submits admitted Manual input and requests a response while keeping its connection open (%s)', async (inputCommitRequired) => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const voice = environment.persistedAccountSettings.voiceSettingsV1;
    const providerId = environment.entry.providerId;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers,
      [providerId]: { schemaVersion: 1, config: { ...readVoiceProviderSettingsConfig(voice, providerId),
        turnDetection: inputCommitRequired ? 'manual' : 'server_vad',
      } },
    } });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const controller = composed.controller;
      if (!controller) throw new Error('Actual OpenAI controller is absent');
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      const sentBeforeCommit = browser.peer.channel.sent.length;
      expect(controller.canCommitInput()).toBe(inputCommitRequired);
      expect(composed.runtime.adapter.getSnapshot().canCommitInput).toBe(inputCommitRequired);
      expect(await controller.performTurnControl('commit_input')).toEqual(inputCommitRequired
        ? { status: 'sent' } : { status: 'unavailable', code: 'voice_turn_action_unsupported' });
      expect(browser.peer.channel.sent.slice(sentBeforeCommit).map(wire => JSON.parse(wire))).toEqual(inputCommitRequired ? [
        { type: 'input_audio_buffer.commit' }, { type: 'response.create' },
      ] : []);
      if (inputCommitRequired) {
        await composed.runtime.adapter.commitInput?.({ sessionId: composed.controlSessionId });
        expect(browser.peer.channel.sent.slice(sentBeforeCommit + 2).map(wire => JSON.parse(wire))).toEqual([
          { type: 'input_audio_buffer.commit' }, { type: 'response.create' },
        ]);
      }
      expect(browser.peer.close).not.toHaveBeenCalled();
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      expect(controller.canCommitInput()).toBe(false);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('does not advertise hold from Manual commit alone', async () => {
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup), {
      inputCommitRequired: true,
    });
    const controller = conversation.getController();
    expect(controller.canCommitInput()).toBe(true);
    expect(controller.canHoldToTalk()).toBe(false);
    expect(conversation.adapter.getSnapshot()).toMatchObject({ canCommitInput: true, canHoldToTalk: false });
    const sentBeforeAdmission = conversation.sent.length;
    expect(controller.beginHoldToTalk()).toBeNull();
    expect(conversation.sent).toHaveLength(sentBeforeAdmission);
    await conversation.adapter.commitInput?.({ sessionId: conversation.controlSessionId });
    expect(conversation.sent.slice(sentBeforeAdmission)).toEqual([{ kind: 'input.commit' }, { kind: 'continue' }]);
    expect(conversation.adapter.getSnapshot().status).toBe('connected');
    expect(conversation.context.close).not.toHaveBeenCalled();
    expect(conversation.browser.micTrack.readyState).toBe('live');
    await conversation.adapter.stop({ sessionId: conversation.controlSessionId });
    expect(controller.canCommitInput()).toBe(false);
    expect(conversation.context.close).toHaveBeenCalledTimes(1);
  });

  it('does not create a response after End Voice retires an in-flight input commit', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const voice = environment.persistedAccountSettings.voiceSettingsV1;
    await environment.configureVoice({ ...voice, providers: { ...voice.providers,
      [environment.entry.providerId]: { schemaVersion: 1, config: {
        ...readVoiceProviderSettingsConfig(voice, environment.entry.providerId), turnDetection: 'manual',
      } },
    } });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const controller = composed.controller;
      if (!controller) throw new Error('Actual OpenAI controller is absent');
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      const sentBeforeCommit = browser.peer.channel.sent.length;
      const commit = JSON.stringify({ type: 'input_audio_buffer.commit' });
      browser.peer.channel.bufferedAmount = VOICE_WEBRTC_LIMITS.outboundBufferedBytes - new TextEncoder().encode(commit).byteLength;
      const submitting = controller.performTurnControl('commit_input').catch((error: unknown) => error);
      await waitForTestEvent(browser.peer.channel.subscribe, () => {
        expect(browser.peer.channel.sent.slice(sentBeforeCommit).map(wire => JSON.parse(wire))).toEqual([
          { type: 'input_audio_buffer.commit' },
        ]);
        // The default zero threshold also satisfies the comparison below.
        // Observe the real response-send capacity wait, not only commit.send.
        expect(browser.peer.channel.bufferedAmountLowThreshold).toBeGreaterThan(0);
        expect(browser.peer.channel.bufferedAmountLowThreshold).toBeLessThan(browser.peer.channel.bufferedAmount);
      });
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      browser.peer.channel.drainTo(0);
      await expect(submitting).resolves.toMatchObject({ name: 'AbortError' });
      expect(browser.peer.channel.sent.slice(sentBeforeCommit).map(wire => JSON.parse(wire))).toEqual([
        { type: 'input_audio_buffer.commit' },
      ]);
      expect(controller.getOwnedControlSessionId()).toBeNull();
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('exposes provider-encoded client controls only while the owned connection is open', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const controller = composed.controller;
      if (!controller) throw new Error('Actual OpenAI controller is absent');
      const event = encodeOpenAiRealtimeClientEvent({ type: 'conversation.item.create', item: {
        type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hello' }],
      } });
      await expect(controller.sendClientControl(event)).resolves.toEqual({
        status: 'unavailable', code: 'voice_connection_not_open',
      });
      expect(browser.peers).toHaveLength(0);
      expect(globalThis.RTCPeerConnection).not.toHaveBeenCalled();
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      const sentBeforeText = browser.peer.channel.sent.length;
      await expect(controller.sendClientControl(event)).resolves.toEqual({ status: 'sent' });
      expect(controller.getActiveControlSessionId()).toBe(composed.controlSessionId);
      expect(browser.peer.channel.sent.slice(sentBeforeText).map(wire => JSON.parse(wire))).toEqual([event]);
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      await expect(controller.sendClientControl(event)).resolves.toEqual({
        status: 'unavailable', code: 'voice_connection_not_open',
      });
      expect(browser.peer.channel.sent).toHaveLength(sentBeforeText + 1);
      expect(controller.getActiveControlSessionId()).toBeNull();
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('makes stop idempotent and prevents stale event side effects after teardown', async () => {
    const connection = createConnectionFixture();
    const machine = createMachineFixture();
    const onCanonicalEvent = vi.fn(async () => {});
    const controller = createVoiceConversationController({
      adapter: createAdapter(),
      machine: machine.machine,
      createConnection: async () => connection.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent,
    });
    await controller.start({ controlSessionId: 'stop' });
    await controller.stop();
    await controller.stop();
    connection.events.push({ type: 'late' });
    connection.finishEvents();

    expect(connection.close).toHaveBeenCalledTimes(1);
    expect(machine.transitions).toEqual(['connecting', 'connected', 'ending', 'disconnected']);
    expect(onCanonicalEvent).not.toHaveBeenCalled();
  });

  it('settles a real microphone track ending once while releasing owned resources', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      browser.micTrack.dispatchEvent(new Event('ended'));
      await waitForTestEvent(useVoiceConversationRuntimeStore.subscribe, () => expect(composed.hostLease.host.machine.getSnapshot()).toMatchObject({ error: { reason: 'mic_ended' } }));
      expect(composed.hostLease.host.machine.getSnapshot()).toMatchObject({
        state: 'error', error: { kind: 'mic_ended', reason: 'mic_ended' },
      });
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      browser.micTrack.dispatchEvent(new Event('ended'));
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(composed.hostLease.host.machine.getSnapshot()).toMatchObject({
        state: 'error', error: { kind: 'mic_ended', reason: 'mic_ended' },
      });
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it.each(['internal_error', 'invalid_request_error', 'permission_denied'])(
    'settles a Grok request failure %s with diagnostic code, retained question and canonical retry recovery', async (providerCode) => {
    const { readStoredSessionMessages } = await import('@happier-dev/session-core/messages');
    const { resolveVoiceAttemptRecoveryAvailable } = await import('@/components/voice/attempt/voiceAttemptRecovery');
    const { resolveVoiceSurfaceRecovery } = await import('@/components/voice/surface/resolveVoiceSurfaceRecovery');
    const environment = await createXaiVoiceRuntimeEnvironment();
    await environment.installSettings(true);
    const composed = await environment.createRuntime();
    try {
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      const socket = environment.physicalSockets[0]!;
      socket.emit('message', { data: JSON.stringify({
        type: 'conversation.item.input_audio_transcription.completed', event_id: 'grok-question',
        item_id: 'question', transcript: 'What is the capital of Japan?',
      }) });
      await waitForTestEvent(storage.subscribe, () => readCanonicalVoiceTranscriptSnapshot(environment.historySessionId),
        entries => entries.some(entry => entry.text === 'What is the capital of Japan?'));
      log.clear();
      socket.emit('message', { data: JSON.stringify({
        type: 'error', event_id: 'grok-request-failed',
        error: { code: providerCode, message: 'private-provider-detail' },
      }) });
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot(),
        snapshot => snapshot.errorMessage === 'provider_response_invalid');
      const snapshot = composed.runtime.adapter.getSnapshot();
      expect(snapshot).toMatchObject({
        status: 'disconnected', errorCode: 'provider_error', errorMessage: 'provider_response_invalid',
        errorRecoveryAction: 'retry', canStop: false,
      });
      expect(resolveVoiceSurfaceState(snapshot)).toBe('error');
      expect(resolveVoiceAttemptRecoveryAvailable(resolveVoiceSurfaceRecovery(snapshot.errorRecoveryAction), {
        connectRecoveryTarget: { kind: 'unavailable' }, runtimeRecoveryTarget: null,
        attemptSessionId: snapshot.sessionId, startSessionId: null, globalStartAuthorized: true,
      })).toBe(true);
      expect(composed.getController().getOwnedAttemptId()).toBeNull();
      expect(environment.physicalSockets).toHaveLength(1);
      await waitForTestEvent(XaiVoiceWebSocket.subscribe, () => socket.readyState,
        state => state === XaiVoiceWebSocket.CLOSED);
      const retained = () => readStoredSessionMessages(storage.getState(), environment.historySessionId);
      await waitForTestEvent(storage.subscribe, retained,
        entries => entries.some(entry => entry.kind === 'user-text' && entry.text === 'What is the capital of Japan?'));
      expect(retained()).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'user-text', text: 'What is the capital of Japan?' }),
      ]));
      expect(log.getLogs().join('\n')).toContain(`"providerCode":"${providerCode}"`);
      expect(log.getLogs().join('\n')).not.toContain('private-provider-detail');
    } finally {
      await composed.dispose();
      await environment.dispose();
    }
  });

  it('retries transient preparation failures through cancellable reconnect backoff', async () => {
    const { readVoiceProviderConversationMetadata } = await import('@/voice/persistence/voiceProviderConversationMetadata');
    const environment = await createXaiVoiceRuntimeEnvironment();
    await environment.installSettings(true);
    const composed = await environment.createRuntime();
    try {
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      const first = environment.physicalSockets[0]!;
      first.emitConversationId('conv-preparation-retry');
      await waitForTestEvent(storage.subscribe, () => readVoiceProviderConversationMetadata(environment.readProviderConversationOwnerMetadata(environment.historySessionId), environment.xaiEntry().providerId)?.conversationId, id => id === 'conv-preparation-retry');
      expect(readVoiceProviderConversationMetadata(
        environment.readProviderConversationOwnerMetadata(environment.historySessionId), environment.xaiEntry().providerId,
      )?.conversationId).toBe('conv-preparation-retry');
      const attemptId = composed.getController().getOwnedAttemptId();
      const respond = composed.providerFetch.getMockImplementation();
      if (!respond) throw new Error('xAI HTTP boundary is absent');
      let failedMints = 0;
      composed.providerFetch.mockImplementation(async (input, init) => {
        if (failedMints === 0 && String(input).endsWith('/v1/realtime/client_secrets')) {
          failedMints += 1;
          return Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
        }
        return await respond(input, init);
      });
      const mintCount = () => composed.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets')).length;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const reconnecting = composed.requestReconnect();
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().reconnectRetryAvailable, value => value === true);
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => ({ failedMints, mints: mintCount(), retry: composed.runtime.adapter.getSnapshot().reconnectRetryAvailable }), value => value.failedMints === 1 && value.mints === 2 && value.retry === true);
      expect(failedMints).toBe(1);
      expect(mintCount()).toBe(2);
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
      // A failed real credential preparation consumes slot one without
      // allocating a replacement SDK carrier or releasing the attempt.
      expect(environment.physicalSockets).toHaveLength(1);
      expect(first.readyState).toBe(3);
      expect(composed.getController().getOwnedAttemptId()).toBe(attemptId);
      expect(composed.getController().getOwnedControlSessionId()).toBe(composed.controlSessionId);
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('error');
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs
        * VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.backoffFactor);
      await waitForTestEvent(XaiVoiceWebSocket.subscribe, () => expect(environment.physicalSockets).toHaveLength(2));
      await vi.advanceTimersToNextTimerAsync();
      await expect(reconnecting).resolves.toBe(true);
      expect(environment.physicalSockets).toHaveLength(2);
      expect(mintCount()).toBe(3);
      expect(new URL(environment.physicalSockets[1]!.url).searchParams.get('conversation_id')).toBe('conv-preparation-retry');
      expect(environment.physicalSockets[1]!.readyState).toBe(1);
      expect(composed.getController().getOwnedAttemptId()).toBe(attemptId);
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'connected' });
      expect(useVoiceConversationRuntimeStore.getState().snapshot.reconnecting).toBe(false);
      // Stop joins the socket's own close task, which the fake clock would hold.
      vi.useRealTimers();
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      expect(composed.getController().getOwnedControlSessionId()).toBeNull();
      expect(environment.physicalSockets[1]!.readyState).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
      await composed.dispose();
      await environment.dispose();
    }
  });

  it('keeps reconnecting when the network refuses a reconnect handshake', async () => {
    const environment = await createXaiVoiceRuntimeEnvironment();
    await environment.installSettings(true);
    const composed = await environment.createRuntime();
    try {
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      const first = environment.physicalSockets[0]!;
      const attemptId = composed.getController().getOwnedAttemptId();
      // The network drops while the retry's WebSocket handshake is in flight:
      // WHATWG fires error then close 1006 and never open. Real backoff timers run.
      XaiVoiceWebSocket.refusedHandshakes = 1;
      const reconnecting = composed.requestReconnect();
      await waitForTestEvent(XaiVoiceWebSocket.subscribe, () => environment.physicalSockets[1]?.readyState, state => state === 3);
      expect(first.readyState).toBe(3);
      // A refused handshake is not a provider verdict: the same attempt waits for its next backoff slot.
      const outcome = await waitForTestEvent((notify) => {
        const sockets = XaiVoiceWebSocket.subscribe(notify);
        const adapter = composed.runtime.adapter.subscribe!(notify);
        return () => { sockets(); adapter(); };
      }, () => environment.physicalSockets[2]?.readyState === 1 ? 'reconnected'
        : composed.runtime.adapter.getSnapshot().errorCode ? `ended:${composed.runtime.adapter.getSnapshot().errorCode}` : null,
      value => value !== null);
      expect(outcome).toBe('reconnected');
      await expect(reconnecting).resolves.toBe(true);
      expect(composed.getController().getOwnedAttemptId()).toBe(attemptId);
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'connected' });
      expect(useVoiceConversationRuntimeStore.getState().snapshot.reconnecting).toBe(false);
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
    } finally {
      await composed.dispose();
      await environment.dispose();
    }
  });

  it('settles a typed preparation decline during reconnect without retrying it', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const respond = environment.providerFetch.getMockImplementation();
    if (!respond) throw new Error('OpenAI HTTP boundary is absent');
    let admittedExpiresAtMs: number | null = null;
    environment.providerFetch.mockImplementation(async (...args) => {
      const response = await respond(...args);
      if (String(args[0]).endsWith('/client_secrets')) {
        const artifact: unknown = await response.clone().json();
        if (!artifact || typeof artifact !== 'object' || !('expires_at' in artifact)
          || typeof artifact.expires_at !== 'number') throw new Error('Native OpenAI auth artifact has no expiry');
        admittedExpiresAtMs = artifact.expires_at * 1_000;
      }
      return response;
    });
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.remoteDescriptionSet), starting]);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      browser.peer.channel.open();
      await starting;
      if (admittedExpiresAtMs === null) throw new Error('Actual OpenAI preparation did not admit client authority');
      vi.spyOn(Date, 'now').mockReturnValue(admittedExpiresAtMs);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const reconnecting = composed.requestReconnect();
      await waitForTestEvent(useVoiceConversationRuntimeStore.subscribe, () => createVoiceConversationRuntimeMachine().getSnapshot().reconnecting, value => value === true);
      expect(createVoiceConversationRuntimeMachine().getSnapshot().reconnecting).toBe(true);
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      await expect(reconnecting).resolves.toBe(false);
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'error', errorCode: 'voice_auth_expired' });
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.peers).toHaveLength(1);
      expect(environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets'))).toHaveLength(1);
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('routes a terminal WebRTC event-queue loss through the shared reconnect owner', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.remoteDescriptionSet), starting]);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      browser.peer.channel.open();
      await starting;
      const firstPeer = browser.peer;
      const attemptId = composed.controller?.getOwnedAttemptId();
      firstPeer.channel.close();
      await waitForTestEvent(useVoiceConversationRuntimeStore.subscribe, () => createVoiceConversationRuntimeMachine().getSnapshot().reconnecting, value => value === true);
      expect(createVoiceConversationRuntimeMachine().getSnapshot().reconnecting).toBe(true);
      expect(browser.peers).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      await browser.peerCreated(1).then(peer => peer.remoteDescriptionSet);
      expect(browser.peers).toHaveLength(2);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      expect(browser.peer).not.toBe(firstPeer);
      browser.peer.channel.open();
      await waitForTestEvent(useVoiceConversationRuntimeStore.subscribe, () => createVoiceConversationRuntimeMachine().getSnapshot(), snapshot => snapshot.state === 'connected' && !snapshot.reconnecting);
      expect(createVoiceConversationRuntimeMachine().getSnapshot()).toMatchObject({ state: 'connected', reconnecting: false });
      expect(composed.controller?.getOwnedAttemptId()).toBe(attemptId);
      expect(composed.controller?.getActiveControlSessionId()).toBe(composed.controlSessionId);
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({ status: 'connected' });
      expect(firstPeer.close).toHaveBeenCalledTimes(1);
      expect(environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets'))).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('fences a received old-carrier identity queued behind a held metadata acknowledgment before reconnect', async () => {
    const environment = await createXaiVoiceRuntimeEnvironment();
    await environment.installSettings(true);
    const composed = await environment.createRuntime();
    const [{ SessionCurrentProjectionRecordV1Schema}, { projectSessionOwnerCompatibilityViewV1}] = await Promise.all([import('@happier-dev/protocol/sessions/listing/response'), import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1')]);
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const { readVoiceProviderConversationMetadata } = await import('@/voice/persistence/voiceProviderConversationMetadata');
    const { voiceSessionBindingStore } = await import('@/voice/binding/voiceConversationBindingStore');
    const readPersistedCarrier = async () => {
      const response = environment.sessionHttp.handle(
        `${getActiveServerSnapshot().serverUrl}/v2/sessions/${encodeURIComponent(environment.historySessionId)}`,
      );
      if (!response?.ok) throw new Error('xAI history carrier HTTP boundary unavailable');
      const carrier = SessionCurrentProjectionRecordV1Schema.parse((await response.json()).session);
      if (carrier.encryptionMode !== 'plain' || carrier.ownerMetadata?.t !== 'plain' || typeof carrier.metadata !== 'string') {
        throw new Error('Expected the admitted plain Account history carrier');
      }
      return {
        carrier,
        state: readVoiceProviderConversationMetadata(projectSessionOwnerCompatibilityViewV1({
          sharedMetadata: JSON.parse(carrier.metadata), ownerMetadata: carrier.ownerMetadata.v,
        }), environment.xaiEntry().providerId),
      };
    };
    const releaseMetadataAck = deferred<void>();
    const metadataAckEntered = deferred<void>();
    const replacementMetadataWritten = deferred<void>();
    let heldMetadataAck = false;
    try {
      await composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      const handle = environment.sessionHttp.handle.bind(environment.sessionHttp);
      vi.spyOn(environment.sessionHttp, 'handle').mockImplementation((input, init) => {
        const response = handle(input, init);
        if (heldMetadataAck && response?.ok && init?.method === 'PATCH'
          && new URL(String(input)).pathname === `/v2/sessions/${encodeURIComponent(environment.historySessionId)}`) replacementMetadataWritten.resolve();
        if (heldMetadataAck || !response?.ok || init?.method !== 'PATCH'
          || new URL(String(input)).pathname !== `/v2/sessions/${encodeURIComponent(environment.historySessionId)}`) {
          return response;
        }
        heldMetadataAck = true;
        metadataAckEntered.resolve();
        // The real server fixture has committed the canonical producer's
        // metadata. Delay only delivery of its genuine Fetch response body.
        return new Response(new ReadableStream<Uint8Array>({
          async start(controller) {
            try {
              const body = await response.text();
              await releaseMetadataAck.promise;
              controller.enqueue(new TextEncoder().encode(body));
              controller.close();
            } catch (error) {
              controller.error(error);
            }
          },
        }), { status: response.status, headers: response.headers });
      });
      const first = environment.physicalSockets[0]!;
      expect(first.readyState).toBe(1);
      first.emitConversationId('conv-delayed-first');
      await metadataAckEntered.promise;
      expect(heldMetadataAck, 'actual provider identity metadata PATCH admitted').toBe(true);
      expect((await readPersistedCarrier()).state?.conversationId).toBe('conv-delayed-first');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      // Both messages reach the actual driver while OPEN. The second write
      // waits in the canonical provider-conversation owner's mutation queue.
      first.emitConversationId('stale-queued-first');
      await vi.advanceTimersByTimeAsync(0);
      const reconnecting = composed.requestReconnect();
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      expect(first.readyState).toBe(3);
      expect(environment.physicalSockets).toHaveLength(1);
      expect(composed.getController().getOwnedControlSessionId()).toBe(composed.controlSessionId);
      releaseMetadataAck.resolve();
      await waitForTestEvent(XaiVoiceWebSocket.subscribe, () => expect(environment.physicalSockets).toHaveLength(2));
      await vi.advanceTimersByTimeAsync(0);
      await expect(reconnecting).resolves.toBe(true);
      expect(environment.physicalSockets, 'replacement SDK socket opens after actual prior metadata ACK').toHaveLength(2);
      const second = environment.physicalSockets[1]!;
      expect(new URL(second.url).searchParams.get('conversation_id')).toBe('conv-delayed-first');
      const currentIdentityReceived = deferred<void>();
      second.addEventListener('message', () => currentIdentityReceived.resolve());
      second.emitConversationId('conv-owned-second');
      await vi.advanceTimersByTimeAsync(0);
      await currentIdentityReceived.promise;
      const boundConversation = voiceSessionBindingStore.getState().getByControlSessionId(composed.controlSessionId);
      expect(first.readyState).toBe(3);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      await replacementMetadataWritten.promise;
      expect((await readPersistedCarrier()).state?.conversationId).toBe('conv-owned-second');
      await waitForTestEvent(storage.subscribe, () => readVoiceProviderConversationMetadata(environment.readProviderConversationOwnerMetadata(environment.historySessionId), environment.xaiEntry().providerId)?.conversationId, id => id === 'conv-owned-second');
      expect(readVoiceProviderConversationMetadata(
        environment.readProviderConversationOwnerMetadata(environment.historySessionId), environment.xaiEntry().providerId,
      )?.conversationId).toBe('conv-owned-second');
      expect(voiceSessionBindingStore.getState().getByControlSessionId(composed.controlSessionId)).toEqual(boundConversation);
      expect(boundConversation?.conversationSessionId).toBe(environment.historySessionId);
      expect(composed.getController().getOwnedControlSessionId()).toBe(composed.controlSessionId);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
    } finally {
      releaseMetadataAck.resolve();
      vi.useRealTimers();
      await composed.dispose();
      await environment.dispose();
      vi.restoreAllMocks();
    }
  });

  it('retains cancellable reconnect backoff across repeated failures and lets a fresh Start supersede it', async () => {
    const { createPublicPcmVoiceConversationForTest } = await import('@/voice/registry/externalVoiceProviderActivation.testkit');
    const conversation = await createPublicPcmVoiceConversationForTest(cleanup => ownedRuntimeCleanups.push(cleanup));
    const firstContext = conversation.context;
    const firstAttempt = conversation.getController().getOwnedAttemptId();
    const budget = VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect;
    // Six physical failures cross the removed five-attempt cutoff. The contract
    // is continued, paced recovery until End or a fresh Start, not a new budget.
    const gates = Array.from({ length: 6 }, () => conversation.sdk.holdNextOpen());
    const reconnectRecoveries: Array<ReturnType<typeof resolveVoiceSnapshotRecoveryAction>> = [];
    machineSubscriptions.push(conversation.adapter.subscribe!(() => {
      const snapshot = conversation.adapter.getSnapshot();
      if (snapshot.presentationState === 'reconnecting') {
        reconnectRecoveries.push(resolveVoiceSnapshotRecoveryAction(snapshot));
      }
    }));
    const expectEndAvailable = () => {
      const snapshot = conversation.adapter.getSnapshot();
      expect(snapshot.reconnectRetryAvailable).toBe(true);
      expect(resolveVoiceSnapshotRecoveryAction(snapshot)).toBe('retry');
      expect(resolveVoiceAttemptControl({
        ...snapshot,
        surfaceState: resolveVoiceSurfaceState(snapshot),
        tone: 'neutral',
        muted: snapshot.micMuted === true,
        capturing: false,
        startAdmitted: true,
        hasRecovery: true,
      })).toMatchObject({ canStop: true, primaryAction: 'end', surfaceState: 'reconnecting' });
    };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const reconnecting = conversation.requestReconnect();
      for (const [index, gate] of gates.entries()) {
        const slot = index + 1;
        await waitForTestEvent(conversation.adapter.subscribe!, () => conversation.adapter.getSnapshot().reconnectRetryAvailable, value => value === true);
        expect(conversation.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
        await vi.advanceTimersByTimeAsync(Math.min(budget.maxBackoffMs,
          budget.baseBackoffMs * budget.backoffFactor ** (slot - 1)));
        expectEndAvailable();
        await Promise.race([gate.entered, reconnecting]);
        // B2: Retry stays offered during the physical connection attempt too,
        // without withdrawing it on intermediate reconnect publications.
        expectEndAvailable();
        expect(new Set(reconnectRecoveries)).toEqual(new Set(['retry']));
        expect(conversation.sdk.openCount).toBe(slot + 1);
        expect(conversation.getController().getOwnedAttemptId()).toBe(firstAttempt);
        gate.reject(new Error('offline'));
        await Promise.race([
          waitForTestEvent(conversation.adapter.subscribe!, () => conversation.adapter.getSnapshot().reconnectRetryAvailable, value => value === true),
          reconnecting,
        ]);
        expect(conversation.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
        expectEndAvailable();
      }

      // Fresh admission includes real async preparation; only reconnect
      // backoff belongs to this test's fake clock.
      vi.useRealTimers();
      await conversation.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await expect(reconnecting).resolves.toBe(false);
      expect(conversation.getController().getOwnedAttemptId()).not.toBe(firstAttempt);
      expect(conversation.adapter.getSnapshot().status).toBe('connected');
      expect(firstContext.close).toHaveBeenCalledTimes(1);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const secondContext = conversation.context;
      const secondConnection = conversation.getConnection();
      expect(secondContext).not.toBe(firstContext);
      const opensBeforePendingSlot = conversation.sdk.openCount;
      const pendingReconnect = conversation.requestReconnect();
      await waitForTestEvent(conversation.adapter.subscribe!, () => conversation.adapter.getSnapshot().reconnectRetryAvailable, value => value === true);
      expect(conversation.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
      expectEndAvailable();
      expect(secondConnection?.state()).toBe('closed');
      await conversation.adapter.stop({ sessionId: conversation.controlSessionId });
      await expect(pendingReconnect).resolves.toBe(false);
      await vi.advanceTimersByTimeAsync(budget.baseBackoffMs);
      expect(conversation.sdk.openCount).toBe(opensBeforePendingSlot);
      expect(conversation.getController().getOwnedControlSessionId()).toBeNull();
      expect(conversation.adapter.getSnapshot().status).toBe('disconnected');
      expect(conversation.adapter.getSnapshot().reconnectRetryAvailable).toBeUndefined();
      expect(secondContext.close).toHaveBeenCalledTimes(1);
      await conversation.adapter.stop({ sessionId: conversation.controlSessionId });
      expect(secondContext.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses Retry to consume the pending reconnect slot without duplicating it', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    let physicalPeerCount = 0;
    const browser = installVoiceWebRtcBrowserBoundary({ onCreatePeer(peer) {
      physicalPeerCount += 1;
      if (physicalPeerCount === 2) peer.createOffer.mockRejectedValueOnce(new Error('offline'));
    } });
    const composed = await environment.createRuntime(browser);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.remoteDescriptionSet), starting]);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      browser.peer.channel.open();
      await starting;
      const attemptId = composed.controller?.getOwnedAttemptId();
      browser.peer.iceConnectionState = 'failed';
      browser.peer.dispatchEvent(new Event('iceconnectionstatechange'));
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().reconnectRetryAvailable, value => value === true);
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
      expect(browser.peers).toHaveLength(1);
      // Retry expedites the already pending slot; the next native offer fails
      // and the canonical owner leaves slot two waiting, rather than launching
      // a third carrier or replacing this attempt.
      const retry = composed.requestReconnect();
      await browser.peerCreated(1).then(peer => peer.closed);
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().reconnectRetryAvailable, value => value === true);
      expect(browser.peers).toHaveLength(2);
      expect(browser.peer.createOffer).toHaveBeenCalledTimes(1);
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
      expect(composed.controller?.getOwnedAttemptId()).toBe(attemptId);
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('error');
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      await expect(retry).resolves.toBe(false);
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs
        * VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.backoffFactor);
      expect(browser.peers).toHaveLength(2);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(composed.runtime.adapter.getSnapshot().status).toBe('disconnected');
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBeUndefined();
      await expect(composed.requestReconnect()).resolves.toBe(false);
      expect(browser.peers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('settles disconnected when provider selection changes during reconnect backoff', async () => {
    const { storage } = await import('@/sync/domains/state/storage');
    const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    const voice = storage.getState().settings.voiceSettingsV1;
    const publishSelection = (providerId: string) => {
      const current = storage.getState().settings;
      storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voiceSettingsV1: { ...voice, providerId } }, current));
    };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.remoteDescriptionSet), starting]);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      browser.peer.channel.open();
      await starting;
      const reconnecting = composed.requestReconnect();
      await waitForTestEvent(useVoiceConversationRuntimeStore.subscribe, () => createVoiceConversationRuntimeMachine().getSnapshot().reconnecting, value => value === true);
      expect(createVoiceConversationRuntimeMachine().getSnapshot().reconnecting).toBe(true);
      publishSelection('off');
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      await expect(reconnecting).resolves.toBe(false);
      expect(createVoiceConversationRuntimeMachine().getSnapshot()).toMatchObject({ state: 'disconnected', reconnecting: false });
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(browser.peers).toHaveLength(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
    } finally {
      publishSelection(environment.entry.providerId);
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('forwards WebRTC media events and reconnects only after a terminal ICE failure', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.remoteDescriptionSet), starting]);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      browser.peer.channel.open();
      await starting;
      const firstPeer = browser.peer;
      const firstChannel = firstPeer.channel;
      const ownedAttempt = composed.controller?.getOwnedAttemptId();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      firstPeer.iceConnectionState = 'disconnected';
      firstPeer.dispatchEvent(new Event('iceconnectionstatechange'));
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      expect(firstChannel.readyState).toBe('open');
      expect(firstPeer.close).not.toHaveBeenCalled();
      expect(browser.peers).toHaveLength(1);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      expect(useVoiceConversationRuntimeStore.getState().snapshot.reconnecting).toBe(false);
      expect(composed.controller?.getOwnedAttemptId()).toBe(ownedAttempt);

      firstPeer.iceConnectionState = 'failed';
      firstPeer.dispatchEvent(new Event('iceconnectionstatechange'));
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot().reconnectRetryAvailable, value => value === true);
      expect(composed.runtime.adapter.getSnapshot().reconnectRetryAvailable).toBe(true);
      expect(firstPeer.close).toHaveBeenCalledTimes(1);
      expect(firstChannel.readyState).toBe('closed');
      expect(browser.peers).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect.baseBackoffMs);
      await browser.peerCreated(1).then(peer => peer.remoteDescriptionSet);
      expect(browser.peers).toHaveLength(2);
      expect(browser.peer.setRemoteDescription).toHaveBeenCalled();
      expect(browser.peer).not.toBe(firstPeer);
      expect(browser.peer.channel).not.toBe(firstChannel);
      browser.peer.channel.open();
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.runtime.adapter.getSnapshot(), snapshot => snapshot.status === 'connected' && !useVoiceConversationRuntimeStore.getState().snapshot.reconnecting);
      expect(composed.runtime.adapter.getSnapshot().status).toBe('connected');
      expect(useVoiceConversationRuntimeStore.getState().snapshot.reconnecting).toBe(false);
      expect(browser.peer.channel.readyState).toBe('open');
      expect(composed.controller?.getOwnedAttemptId()).toBe(ownedAttempt);
      expect(composed.controller?.getOwnedControlSessionId()).toBe(composed.controlSessionId);
      expect(environment.providerFetch.mock.calls.filter(([url]) => String(url).endsWith('/client_secrets'))).toHaveLength(1);
      expect(browser.micSession.teardown).not.toHaveBeenCalled();
      await composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
      expect(firstPeer.close).toHaveBeenCalledTimes(1);
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
    } finally {
      vi.useRealTimers();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('coordinates canonical transcript projection and the all-results tool barrier', async () => {
    const connection = createConnectionFixture();
    const transcriptEvent = {
      v: 1 as const,
      type: 'voice.transcript.final' as const,
      epoch: 1,
      sequence: 1,
      revision: 1,
      eventId: 'event-controller-1',
      itemId: 'item-controller-1',
      role: 'user' as const,
      text: 'controller owns projection',
      provenance: 'live' as const,
    };
    const calls = [{
      v: 1 as const,
      responseId: 'response-controller-1',
      callId: 'call-controller-1',
      toolName: 'sendSessionMessage',
      order: 0,
      arguments: { message: 'controller projection effect' },
    }];
    connection.events.push({ type: 'session.created', event_id: 'controller-session-created' }, {
      type: 'conversation.item.input_audio_transcription.completed',
      event_id: transcriptEvent.eventId, item_id: transcriptEvent.itemId, transcript: transcriptEvent.text,
    }, openAiToolResponse('response-controller-1', calls));
    const executeCall = vi.fn(async () => ({ effectReceipt: 'controller-effect' }));
    const submitResults = vi.fn(async () => {});
    const toolBarrier = createRealtimeToolBarrier({
      classifyCall: () => 'mutation',
      executeCall, redactResult: value => value, submitResults, continueResponse: async () => {},
    });
    const projectTranscript = vi.fn<NonNullable<VoiceConversationControllerDeps['projectTranscript']>>(
      ({ event }) => projectCanonicalVoiceTranscriptEvent({
        conversationSessionId: 'controller-canonical-session',
        event,
      }),
    );
    const input = {
      adapter: createAdapter(),
      machine: createMachineFixture().machine,
      createConnection: async () => connection.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      projectTranscript,
      createToolBarrier: () => toolBarrier,
    };
    const controller = createVoiceConversationController(input);

    await controller.start({ controlSessionId: 'controller-canonical-session' });
    await vi.waitFor(() => expect(submitResults).toHaveBeenCalledOnce());
    expect(executeCall.mock.calls[0]?.slice(0, 3)).toEqual([calls[0], expect.any(AbortSignal), 'before_person_input']);
    expect(submitResults).toHaveBeenCalledWith('response-controller-1', [expect.objectContaining({
      callId: 'call-controller-1', status: 'success', output: { effectReceipt: 'controller-effect' },
    })], expect.any(AbortSignal));
    expect(projectTranscript).toHaveBeenCalledWith({
      controlSessionId: 'controller-canonical-session',
      attemptId: 1,
      connectionId: 1,
      event: transcriptEvent,
    });
    expect(readCanonicalVoiceTranscriptSnapshot('controller-canonical-session')).toEqual([
      expect.objectContaining({ itemId: 'item-controller-1', text: 'controller owns projection' }),
    ]);
    await controller.stop();
    await expect(toolBarrier.run({ responseId: 'response-after-stop', calls })).rejects.toMatchObject({ code: 'disposed' });
  });

  it('submits the real admitted mutation result after more than thirty seconds through the controller', async () => {
    const { createVoiceSettingsAccountTestHarness } = await import('@/voice/settings/panels/voiceSettingsAccountTestHarness');
    const { settingsParse } = await import('@/sync/domains/settings/settings');
    const { createDefaultRealtimeToolBarrier } = await import('@/voice/tools/defaultRealtimeToolBarrier');
    const account = await createVoiceSettingsAccountTestHarness(settingsParse({ voice: { providerId: 'local_conversation', audibleWaitingCue: true },
      actionsSettingsV1: { v: 1, approvalWaivedSurfaces: { 'settings.set': ['voice'] } } }));
    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
    expect(await createDefaultActionExecutor().execute('settings.get', { anchor: 'voiceConversations.waitingSound' }, {
      surface: 'agent', authority: 'account_automation', serverId: account.scope.serverId,
      expectedAccountId: account.scope.accountId,
    })).toMatchObject({ ok: true, result: { value: true } });
    const preflight = await createDefaultActionExecutor().execute('settings.set', { anchor: 'voiceConversations.waitingSound', value: true }, {
      surface: 'voice', serverId: account.scope.serverId,
    });
    expect(preflight, JSON.stringify(preflight)).toMatchObject({ ok: true });
    const connection = createConnectionFixture();
    const calls = [{ v: 1 as const, responseId: 'slow-response', callId: 'slow-call',
      toolName: 'action_execute', order: 0, arguments: { actionId: 'settings.set',
        input: { anchor: 'voiceConversations.waitingSound', value: false } } }];
    connection.events.push(openAiToolResponse('slow-response', calls));
    const entered = deferred<void>();
    const release = deferred<void>();
    const submitted = deferred<readonly unknown[]>();
    const request = account.request.getMockImplementation()!;
    // Only the Home HTTP write is delayed; controller, handlers and Action admission stay real.
    account.request.mockImplementation(async (input, init) => {
      if (new URL(String(input)).pathname === '/v2/account/settings' && init?.method === 'POST') {
        entered.resolve();
        await release.promise;
      }
      return request(input, init);
    });
    const barrier = createDefaultRealtimeToolBarrier({
      resolveSessionId: () => null,
      currentServerId: account.scope.serverId,
      submitResults: async (_responseId, results) => { submitted.resolve(results); },
      continueResponse: async () => {},
    });
    const controller = createVoiceConversationController({
      adapter: createAdapter(), machine: createMachineFixture().machine,
      createConnection: async () => connection.connection, isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {}, createToolBarrier: () => barrier,
    });
    vi.useFakeTimers();
    try {
      await controller.start({ controlSessionId: 'slow-tool-session' });
      await Promise.race([entered.promise, submitted.promise.then(result => { throw new Error(JSON.stringify(result)); })]);
      await vi.advanceTimersByTimeAsync(30_001);
      release.resolve();
      expect(await submitted.promise).toEqual([expect.objectContaining({
        callId: 'slow-call', status: 'success', output: expect.objectContaining({ ok: true,
          result: expect.objectContaining({ anchor: 'voiceConversations.waitingSound', value: false }) }),
      })]);
      expect(account.persistedSettings.voice.audibleWaitingCue).toBe(false);
    } finally {
      release.resolve();
      await controller.stop();
      vi.useRealTimers();
      await account.dispose();
    }
  });

  it('settles tool calls that arrive after Stop as cancelled so the conversation can go on', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const submitted = deferred<readonly unknown[]>();
    const executeCall = vi.fn(async () => ({ ok: true }));
    const continueResponse = vi.fn(async () => {});
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      createToolBarrier: () => createRealtimeToolBarrier({
        classifyCall: () => 'mutation', executeCall, redactResult: value => value,
        submitResults: async (_id, results) => { submitted.resolve(results); },
        continueResponse,
      }),
    });
    await controller.start({ controlSessionId: 'late-tools' });
    try {
      fixture.emitControl({ type: 'response_created', responseId: 'stopped' });
      await new Promise(resolve => setTimeout(resolve, 0));
      controller.stopActiveResponse();
      fixture.emitControl({ type: 'tool_calls', responseId: 'stopped', calls: [
        { v: 1, responseId: 'stopped', callId: 'late-call', toolName: 'sendSessionMessage', order: 0, arguments: { message: 'late' } },
      ] });
      expect(await submitted.promise).toEqual([expect.objectContaining({ callId: 'late-call', status: 'cancelled' })]);
      expect(executeCall).not.toHaveBeenCalled();
      expect(continueResponse).not.toHaveBeenCalled();
    } finally {
      await controller.stop();
    }
  });

  it.each([false, true])('keeps the active tool result when interrupting a reply (replyOnly: %s)', async (replyOnly) => {
    const connection = createConnectionFixture();
    const first = {
      v: 1 as const, responseId: 'stopped-response', callId: 'admitted-call',
      toolName: 'sendSessionMessage', order: 0, arguments: { message: 'first' },
    };
    const second = { ...first, callId: 'next-call', order: 1, arguments: { message: 'second' } };
    connection.events.push(openAiToolResponse(first.responseId, [first, second]));
    const entered = deferred<void>();
    const release = deferred<void>();
    const submitted = deferred<readonly unknown[]>();
    const executeCall = vi.fn(async () => {
      entered.resolve();
      await release.promise;
      return { ok: true, receipt: 'kept' };
    });
    const continueResponse = vi.fn(async () => {});
    const controller = createVoiceConversationController({
      adapter: createAdapter(),
      machine: createMachineFixture().machine,
      createConnection: async () => connection.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      createToolBarrier: () => createRealtimeToolBarrier({
        classifyCall: () => 'mutation', executeCall, redactResult: value => value,
        submitResults: async (_id, results) => { submitted.resolve(results); },
        continueResponse,
      }),
    });
    try {
      await controller.start({ controlSessionId: 'stop-tools' });
      await entered.promise;
      controller.stopActiveResponse({ replyOnly });
      release.resolve();
      expect(await submitted.promise).toEqual([
        expect.objectContaining({ callId: first.callId, status: 'success', output: { ok: true, receipt: 'kept' } }),
        expect.objectContaining({ callId: second.callId, status: replyOnly ? 'success' : 'cancelled' }),
      ]);
      expect(executeCall).toHaveBeenCalledTimes(replyOnly ? 2 : 1);
      if (replyOnly) await vi.waitFor(() => expect(continueResponse).toHaveBeenCalledOnce());
      else expect(continueResponse).not.toHaveBeenCalled();
    } finally {
      release.resolve();
      await controller.stop();
    }
  });

  it('settles a dropped pending call as unrecoverable and Retry starts a clean conversation', async () => {
    const first = createConnectionFixture();
    const second = createConnectionFixture();
    const calls = [{
      v: 1 as const,
      responseId: 'response-no-resume',
      callId: 'call-no-resume',
      toolName: 'sendSessionMessage',
      order: 0,
      arguments: { message: 'do not rerun' },
    }];
    first.events.push(openAiToolResponse('response-no-resume', calls));
    const deliveryStarted = vi.fn();
    const executeCall = vi.fn(async () => ({ ok: true, receipt: 'no-resume' }));
    const submitResults = vi.fn(async (
      _responseId: string,
      _results: readonly unknown[],
      signal: AbortSignal,
    ) => {
      deliveryStarted();
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('transport detached')), { once: true });
      });
    });
    const continueResponse = vi.fn(async () => {});
    let connectionIndex = 0;
    const machine = createMachineFixture();
    const adapter = createAdapter();
    const controller = createVoiceConversationController({
      adapter,
      machine: machine.machine,
      createConnection: async () => [first.connection, second.connection][connectionIndex++]!,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      createToolBarrier: () => createRealtimeToolBarrier({
        classifyCall: () => 'mutation',
        executeCall,
        redactResult: (value) => value,
        submitResults,
        continueResponse,
      }),
      waitBeforeReconnect: async () => {},
    });

    await controller.start({ controlSessionId: 'tool-no-resume' });
    await vi.waitFor(() => expect(deliveryStarted).toHaveBeenCalledTimes(1));
    first.finishEvents();
    await vi.waitFor(() => expect(machine.failureCodes).toEqual([
      'voice_tool_result_delivery_unrecoverable',
    ]));

    expect(executeCall).toHaveBeenCalledTimes(1);
    expect(continueResponse).not.toHaveBeenCalled();

    expect(second.connect).not.toHaveBeenCalled();
    await controller.start({ controlSessionId: 'tool-retry-clean' });
    expect(second.connect).toHaveBeenCalledOnce();
    expect(submitResults).toHaveBeenCalledOnce();
    expect(executeCall).toHaveBeenCalledOnce();
    await controller.stop();
  });

  it('retires an actual OpenAI attempt when a machine subscriber stops during connected publication', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    let stopping: Promise<void> | null = null;
    const unsubscribe = useVoiceConversationRuntimeStore.subscribe(next => {
      if (stopping || next.snapshot.controlSessionId !== composed.controlSessionId || next.snapshot.state !== 'connected') return;
      stopping = composed.runtime.adapter.stop({ sessionId: composed.controlSessionId });
    });
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      if (!stopping) throw new Error('Actual connected publication never reached the stop subscriber');
      await stopping;
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(composed.controller?.getActiveControlSessionId()).toBeNull();
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('connected');
      expect(composed.runtime.adapter.getSnapshot().status).not.toBe('connecting');
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('fails closed when provider selection changes while session identity is being bound', async () => {
    const { withGeneratedElevenLabsVoiceRuntime } = await import('@/dev/testkit/harness/elevenLabsVoiceRuntime');
    const { storage } = await import('@/sync/domains/state/storage');
    const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
    const { voiceSessionBindingStore } = await import('@/voice/binding/voiceConversationBindingStore');
    const { VOICE_AGENT_GLOBAL_SESSION_ID } = await import('@/voice/agent/voiceAgentGlobalSessionId');
    const identityRead = deferred<void>();
    const secondContextSent = deferred<void>();
    const first = { ...createElevenLabsSdkSession('elevenlabs-identity-A'), endSession: vi.fn(async () => {}), sendContextualUpdate: vi.fn() };
    const second = { ...createElevenLabsSdkSession('elevenlabs-identity-B'), endSession: vi.fn(async () => {}), sendContextualUpdate: vi.fn(() => secondContextSent.resolve()) };
    const readFirstIdentity = first.getId;
    vi.spyOn(first, 'getId').mockImplementation(() => {
      identityRead.resolve();
      return readFirstIdentity();
    });
    vi.spyOn(second, 'getId');
    elevenLabsSdk.startSession.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    await withGeneratedElevenLabsVoiceRuntime(async ({ adapter, providerId }) => {
      const voice = storage.getState().settings.voiceSettingsV1;
      const publishSelection = (selection: string) => {
        const current = storage.getState().settings;
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({
          voiceSettingsV1: { ...voice, providerId: selection },
        }, current));
      };
      const states: string[] = [];
      const unsubscribe = useVoiceConversationRuntimeStore.subscribe(({ snapshot }, previous) => {
        if (snapshot.adapterId === providerId && snapshot.state !== previous.snapshot.state) states.push(snapshot.state);
      });
      try {
        const starting = adapter.start({ sessionId: '', requestedTargetSessionAddress: null,
          textOnly: true, initialContext: 'workspace context' });
        // The real handle has read the native SDK identity. A separate UI
        // action changes selection before its connection continuation resumes.
        await identityRead.promise;
        publishSelection('off');
        await expect(starting).resolves.toBeUndefined();
        expect(states).toEqual(['connecting', 'disconnected']);
        expect(first.endSession).toHaveBeenCalledTimes(1);
        expect(adapter.getSnapshot().status).not.toBe('connected');
        expect(voiceSessionBindingStore.getState().getByControlSessionId(VOICE_AGENT_GLOBAL_SESSION_ID)).toBeNull();
        const outcomes = log.getLogs().filter(line => line.includes('[voiceRuntimeFailure]'))
          .map(line => JSON.parse(line.slice(line.indexOf('{'))));
        expect(outcomes).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'aborted' })]));
        // These are the vendor's actual callback arguments, not controller or
        // lifecycle hooks. Keep A's completion callback while B starts fresh.
        const oldOptions = elevenLabsSdk.startSession.mock.calls[0]![0] as ElevenLabsSdkStartOptions;
        if (!oldOptions.onDisconnect) throw new Error('Native ElevenLabs disconnect callback is absent');
        publishSelection(providerId);
        await adapter.start({ sessionId: '', requestedTargetSessionAddress: null, textOnly: true,
          initialContext: 'fresh workspace context' });
        expect(elevenLabsSdk.startSession).toHaveBeenCalledTimes(2);
        expect(elevenLabsSdk.startSession.mock.calls[1]?.[0]).not.toBe(oldOptions);
        expect(elevenLabsSdk.startSession.mock.calls[1]?.[0]).toMatchObject({
          dynamicVariables: { initialConversationContext: 'fresh workspace context' },
        });
        expect(second.getId).toHaveBeenCalled();
        expect(adapter.getSnapshot().status).toBe('connected');
        expect(first.endSession).toHaveBeenCalledTimes(1);
        expect(second.endSession).not.toHaveBeenCalled();
        const currentBinding = voiceSessionBindingStore.getState().getByControlSessionId(VOICE_AGENT_GLOBAL_SESSION_ID);
        expect(currentBinding).not.toBeNull();
        oldOptions.onDisconnect({ reason: 'user' });
        adapter.sendContextUpdate({ sessionId: VOICE_AGENT_GLOBAL_SESSION_ID, update: 'context for B only' });
        await secondContextSent.promise;
        expect(second.sendContextualUpdate).toHaveBeenCalledWith('context for B only');
        expect(first.sendContextualUpdate).not.toHaveBeenCalled();
        expect(adapter.getSnapshot().status).toBe('connected');
        expect(voiceSessionBindingStore.getState().getByControlSessionId(VOICE_AGENT_GLOBAL_SESSION_ID)).toEqual(currentBinding);
        expect(second.endSession).not.toHaveBeenCalled();
        await adapter.stop({ sessionId: VOICE_AGENT_GLOBAL_SESSION_ID });
        expect(second.endSession).toHaveBeenCalledTimes(1);
      } finally {
        unsubscribe();
        publishSelection(providerId);
      }
    });
  });

  it('ends the conversation when the selection goes stale under a live control stream', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      await environment.configureVoice({ ...environment.persistedAccountSettings.voiceSettingsV1, providerId: 'off' });
      expect(browser.peer.channel.readyState).toBe('open');
      browser.peer.channel.message(JSON.stringify({ type: 'input_audio_buffer.speech_started', event_id: 'stale-control' }));
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.controller?.getOwnedControlSessionId(), id => id === null);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(useVoiceConversationRuntimeStore.getState().snapshot).toMatchObject({
        state: 'disconnected', reconnecting: false, error: { reason: 'voice_provider_not_selected' },
      });
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
        status: 'error', canStop: false, errorCode: 'voice_provider_not_selected',
      });
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('ends the conversation when the selection goes stale under a live transport stream', async () => {
    const environment = await createOpenAiVoiceRuntimeEnvironment();
    const browser = installVoiceWebRtcBrowserBoundary();
    const composed = await environment.createRuntime(browser);
    try {
      const starting = composed.runtime.adapter.start({ sessionId: '', requestedTargetSessionAddress: null });
      await Promise.race([browser.peerCreated().then(peer => peer.dataChannelCreated), starting]);
      expect(browser.peer.createDataChannel).toHaveBeenCalledWith('oai-events');
      browser.peer.channel.open();
      await starting;
      await environment.configureVoice({ ...environment.persistedAccountSettings.voiceSettingsV1, providerId: 'off' });
      expect(browser.peer.channel.readyState).toBe('open');
      browser.peer.iceConnectionState = 'connected';
      browser.peer.dispatchEvent(new Event('iceconnectionstatechange'));
      await waitForTestEvent(composed.runtime.adapter.subscribe!, () => composed.controller?.getOwnedControlSessionId(), id => id === null);
      expect(composed.controller?.getOwnedControlSessionId()).toBeNull();
      expect(useVoiceConversationRuntimeStore.getState().snapshot).toMatchObject({
        state: 'disconnected', reconnecting: false, error: { reason: 'voice_provider_not_selected' },
      });
      expect(composed.runtime.adapter.getSnapshot()).toMatchObject({
        status: 'error', canStop: false, errorCode: 'voice_provider_not_selected',
      });
      expect(browser.peer.close).toHaveBeenCalledTimes(1);
      expect(browser.micTrack.stop).toHaveBeenCalledTimes(1);
      expect(browser.micSession.teardown).toHaveBeenCalledTimes(1);
    } finally {
      await composed.runtime.dispose();
      composed.hostLease.revoke();
      await environment.dispose();
      browser.restore();
    }
  });

  it('binds a spoken decision to the question playing when the person started talking', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const machine = createMachineFixture();
    let capturedLedger: import('@/sync/ops/actions/voiceActionApprovalAuthority').VoiceSpokenDecisionLedger | null = null;
    const {
      recordActiveVoiceSpokenRequestObserved,
      recordVoiceSpokenDecisionRequestsFromResult,
    } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');

    const controller = createVoiceConversationController({
      adapter: {
        id: 'test-readout',
        turnControls: {
          cancelResponse: 'immediate',
          clearInput: false,
          commitInput: false,
          truncatePlayback: 'unsupported',
          stopSession: true,
          resumption: 'none',
          exactMessage: false,
        },
        prepare: async () => ({ kind: 'prepared', session: { config: {}, safeMetadata: {}, inputCommitRequired: false } }),
        decodeControl: (raw) => [raw as any],
        encodeTurnControl: (action) => ({ action }),
      },
      machine: machine.machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      createToolBarrier: ({ decisionLedger }) => {
        capturedLedger = decisionLedger;
        return {
          run: async () => ({ status: 'submitted' as const }),
          cancel: () => {},
          dispose: () => {},
        };
      },
    });

    await controller.start({ controlSessionId: 'ctrl-readout' });
    expect(capturedLedger).not.toBeNull();
    const ledger = capturedLedger!;

    const emitAndFlush = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 10));
    };

    // Speech starts first. Its late transcript must not count for the question.
    await emitAndFlush({ type: 'input_transcript_finished' });
    recordActiveVoiceSpokenRequestObserved('approval:req-barge');
    await emitAndFlush({ type: 'response_created', responseId: 'r-barge' });
    await emitAndFlush({ type: 'input_speech_started', itemId: 'early-yes' });
    await emitAndFlush({ type: 'assistant_output_started', responseId: 'r-barge' });
    await emitAndFlush({ type: 'response_finished', responseId: 'r-barge' });
    await emitAndFlush({ type: 'assistant_output_stopped' });
    await emitAndFlush({ type: 'input_audio_committed', itemId: 'early-yes' });
    await emitAndFlush({ type: 'input_transcript_finished', itemId: 'early-yes' });
    expect(ledger.canDecide('approval:req-barge', 'person', ledger.currentPersonTurnSeq())).toBe(false);

    // 2. Request observed MID-REPLY (after response_created) -> earlier reply finishing does NOT mark it.
    await emitAndFlush({ type: 'response_created', responseId: 'r-early' });
    recordActiveVoiceSpokenRequestObserved('approval:req-mid');
    await emitAndFlush({ type: 'response_finished', responseId: 'r-early' });
    await emitAndFlush({ type: 'assistant_output_stopped' });
    await emitAndFlush({ type: 'input_transcript_finished' });
    expect(ledger.canDecide('approval:req-mid', 'person', ledger.currentPersonTurnSeq())).toBe(false);

    // Visit K: audio starts and generation ends while playback continues.
    // The person starts a Yes during playback, and transcription arrives later.
    await emitAndFlush({ type: 'response_created', responseId: 'r-normal' });
    await emitAndFlush({ type: 'assistant_output_started', responseId: 'r-normal' });
    await emitAndFlush({ type: 'response_finished', responseId: 'r-normal' });
    await emitAndFlush({ type: 'input_speech_started', itemId: 'during-yes' });
    await emitAndFlush({ type: 'assistant_output_stopped' });
    await emitAndFlush({ type: 'input_audio_committed', itemId: 'during-yes' });
    await emitAndFlush({ type: 'input_transcript_finished', itemId: 'during-yes' });

    // An approval lookup preserves the presentation and this turn may spend it once.
    recordVoiceSpokenDecisionRequestsFromResult(ledger, 'approval.request.get', {
      ok: true,
      result: { artifactId: 'req-mid', request: { status: 'open' } },
    });
    expect(ledger.canDecide('approval:req-mid', 'person', ledger.currentPersonTurnSeq())).toBe(true);
    expect(ledger.consumeDecision('approval:req-mid', 'person', ledger.currentPersonTurnSeq())).toBe(true);
    expect(ledger.canDecide('approval:req-mid', 'person', ledger.currentPersonTurnSeq())).toBe(false);

    await controller.stop();
  });

  it('is not quiet between the end of speech and the answer of a provider that answers by itself', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const quiet: boolean[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      onTurnActivity: () => { quiet.push(controller.isTurnQuiet()); },
      createToolBarrier: () => ({ run: async () => ({ status: 'submitted' as const }), cancel: () => {}, dispose: () => {} }),
    });
    await controller.start({ controlSessionId: 'provider-driven' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      quiet.length = 0;
      fixture.emitControl(event);
      await vi.waitFor(() => expect(quiet).toHaveLength(1));
      return quiet[0];
    };
    await emit({ type: 'response_created', responseId: 'welcome' });
    expect(await emit({ type: 'response_finished', responseId: 'welcome' })).toBe(true);
    expect(await emit({ type: 'input_speech_started', itemId: 'words' })).toBe(false);
    expect(await emit({ type: 'input_speech_stopped', itemId: 'words' })).toBe(false);
    expect(await emit({ type: 'input_audio_committed', itemId: 'words' })).toBe(false);
    expect(await emit({ type: 'response_created', responseId: 'answer' })).toBe(false);
    expect(await emit({ type: 'response_finished', responseId: 'answer' })).toBe(true);
    await controller.stop();
  });

  it.each([
    { name: 'the App never requested an answer to it', requested: false, expected: { turnOrigin: 'person', personTurnSeq: 2 } },
    { name: 'its requested answer has not started', requested: true, expected: { turnOrigin: 'synthetic', personTurnSeq: undefined } },
  ])('attributes an answer after an earlier utterance when $name', async ({ requested, expected }) => {
    const fixture = createConnectionFixture('sdk_handle');
    const turns: unknown[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      clientRequestsResponses: true,
      createToolBarrier: () => ({
        run: async ({ turnOrigin, personTurnSeq }) => { turns.push({ turnOrigin, personTurnSeq }); return { status: 'submitted' as const }; },
        cancel: () => {},
        dispose: () => {},
      }),
    });
    await controller.start({ controlSessionId: 'client-driven' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    await emit({ type: 'input_audio_committed', itemId: 'mhm' });
    await emit({ type: 'input_transcript_finished', itemId: 'mhm' });
    if (requested) controller.noteResponseRequested();
    await emit({ type: 'input_audio_committed', itemId: 'yes' });
    await emit({ type: 'input_transcript_finished', itemId: 'yes' });
    controller.noteResponseRequested();
    await emit({ type: 'response_created', responseId: 'r1' });
    await emit({ type: 'tool_calls', responseId: 'r1', calls: [] });
    expect(turns).toEqual([expected]);
    await controller.stop();
  });

  it.each([
    { name: 'the service does not name its replies', named: false, opensResponse: false, says: true, expected: { turnOrigin: 'person', personTurnSeq: 1 } },
    { name: 'the reply has not begun', named: true, opensResponse: false, says: true, expected: { turnOrigin: 'person', personTurnSeq: 1 } },
    { name: 'the App asks for a reply of its own', named: true, opensResponse: true, says: true, expected: { turnOrigin: 'synthetic', personTurnSeq: undefined } },
    { name: 'the App asks for a reply of its own and replies have no name', named: false, opensResponse: true, says: true, expected: { turnOrigin: 'synthetic', personTurnSeq: undefined } },
    { name: 'the person has said nothing', named: false, opensResponse: false, says: false, expected: { turnOrigin: 'before_person_input', personTurnSeq: undefined } },
  ])('keeps the request with the person when the App adds context and $name', async ({ named, opensResponse, says, expected }) => {
    const fixture = createConnectionFixture('sdk_handle');
    const turns: unknown[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      createToolBarrier: () => ({
        run: async ({ turnOrigin, personTurnSeq }) => { turns.push({ turnOrigin, personTurnSeq }); return { status: 'submitted' as const }; },
        cancel: () => {},
        dispose: () => {},
      }),
    });
    await controller.start({ controlSessionId: 'context-while-asked' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    if (says && named) await emit({ type: 'input_audio_committed', itemId: 'tell it to run the tests' });
    if (says) await emit({ type: 'input_transcript_finished', ...(named ? { itemId: 'tell it to run the tests' } : {}) });
    await controller.sendClientControl({}, { turnOrigin: 'synthetic', opensResponse });
    if (named) await emit({ type: 'response_created', responseId: 'r1' });
    await emit(named ? { type: 'tool_calls', responseId: 'r1', calls: [] }
      : { type: 'tool_calls', calls: [{ v: 1, responseId: 'sdk-1', callId: 'c1', toolName: 'action_execute', order: 0, arguments: {} }] });
    expect(turns).toEqual([expected]);
    await controller.stop();
  });

  it.each([
    { name: 'the App adds text after the answer', steps: ['speaks', 'ends', 'context', 'tool'], last: 'synthetic' },
    { name: 'the App added text before the answer', steps: ['context', 'speaks', 'ends', 'tool'], last: 'synthetic' },
    { name: 'a word is still being said before the tool', steps: ['context', 'speaks', 'tool'], last: 'person' },
    { name: 'the word before the tool ends while the tool runs', steps: ['context', 'speaks', 'tool', 'ends', 'context', 'tool'], last: 'person' },
    { name: 'the App adds nothing', steps: ['speaks', 'ends', 'tool'], last: 'person' },
    { name: 'the App adds text after the word before the tool', steps: ['speaks', 'ends', 'tool', 'context', 'tool'], last: 'person' },
    { name: 'the person asks again', steps: ['speaks', 'ends', 'context', 'asks', 'context', 'tool'], last: 'person' },
  ] as const)('acts for the person on a service without reply names until it has answered and has other text: $name', async ({ steps, last }) => {
    const fixture = createConnectionFixture('sdk_handle');
    const origins: unknown[] = [];
    const running = deferred<void>();
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      createToolBarrier: () => ({
        run: async ({ turnOrigin }) => { origins.push(turnOrigin); await running.promise; return { status: 'submitted' as const }; },
        cancel: () => {},
        dispose: () => {},
      }),
    });
    await controller.start({ controlSessionId: 'answered-turn' });
    const events = {
      asks: { type: 'input_transcript_finished' }, speaks: { type: 'assistant_output_started' }, ends: { type: 'assistant_output_stopped' },
      tool: { type: 'tool_calls', calls: [{ v: 1, responseId: 'sdk-1', callId: 'c1', toolName: 'action_execute', order: 0, arguments: {} }] },
    };
    for (const step of ['asks', ...steps] as const) {
      if (step === 'context') await controller.sendClientControl({}, { turnOrigin: 'synthetic', opensResponse: false });
      else fixture.emitControl(events[step]);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(origins.at(-1)).toBe(last);
    running.resolve();
    await controller.stop();
  });

  it('hears the next words while what the last ones may look at is still being gathered', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const heard: string[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async event => { heard.push(event.type); },
      onPersonTurnAdmitted: () => new Promise(() => {}),
      clientRequestsResponses: true,
    });
    await controller.start({ controlSessionId: 'speaks-on' });
    fixture.emitControl({ type: 'input_audio_committed', itemId: 'first' });
    fixture.emitControl({ type: 'input_transcript_finished', itemId: 'first' });
    fixture.emitControl({ type: 'input_speech_started', itemId: 'second' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(heard).toEqual(['input_speech_started']);
    await controller.stop();
  });

  it('gives the next words the turn when a reply nobody heard is taken back for them', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const finished: number[] = [];
    const runs: { responseId: string; personTurnSeq?: number; stopped: boolean }[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      onPersonTurnFinished: (_ledger, seq) => { finished.push(seq); },
      clientRequestsResponses: true,
      createToolBarrier: () => ({
        run: async ({ responseId, personTurnSeq, stopSignal }) => {
          runs.push({ responseId, personTurnSeq, stopped: stopSignal?.aborted === true });
          return { status: 'submitted' as const };
        },
        cancel: () => {},
        dispose: () => {},
      }),
    });
    await controller.start({ controlSessionId: 'taken-back' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    expect(controller.takeBackOpenReply()).toBe(false);
    controller.noteResponseRequested();
    await emit({ type: 'input_audio_committed', itemId: 'first' });
    await emit({ type: 'input_transcript_finished', itemId: 'first' });
    await emit({ type: 'response_created', responseId: 'r1' });
    expect(controller.takeBackOpenReply()).toBe(true);
    expect(controller.takeBackOpenReply()).toBe(false);
    controller.noteResponseRequested();
    await emit({ type: 'input_audio_committed', itemId: 'second' });
    await emit({ type: 'tool_calls', responseId: 'r1', calls: [] });
    await emit({ type: 'response_finished', responseId: 'r1' });
    // Nothing was answered yet, so what the person marked still belongs to their question.
    expect(finished).toEqual([]);
    await emit({ type: 'input_transcript_finished', itemId: 'second' });
    await emit({ type: 'response_created', responseId: 'r2' });
    await emit({ type: 'tool_calls', responseId: 'r2', calls: [] });
    await emit({ type: 'response_finished', responseId: 'r2' });
    expect(runs).toEqual([
      { responseId: 'r1', personTurnSeq: undefined, stopped: true },
      { responseId: 'r2', personTurnSeq: 2, stopped: false },
    ]);
    await controller.stop();
  });

  it('keeps a late tool result in its own turn once the person\'s newer words got their reply', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const turns: unknown[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      clientRequestsResponses: true,
      createToolBarrier: () => ({
        run: async ({ turnOrigin, personTurnSeq }) => { turns.push({ turnOrigin, personTurnSeq }); return { status: 'submitted' as const }; },
        cancel: () => {},
        dispose: () => {},
      }),
    });
    await controller.start({ controlSessionId: 'late-result' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    const says = async (itemId: string) => {
      controller.noteResponseRequested();
      await emit({ type: 'input_audio_committed', itemId });
      await emit({ type: 'input_transcript_finished', itemId });
    };
    await says('start it');
    await emit({ type: 'response_created', responseId: 'r1' });
    await emit({ type: 'tool_calls', responseId: 'r1', calls: [] });
    await emit({ type: 'response_finished', responseId: 'r1' });
    await says('yes, and something else');
    await emit({ type: 'response_created', responseId: 'r2' });
    await emit({ type: 'response_finished', responseId: 'r2' });
    await controller.sendClientControl({}, { turnOrigin: 'person', continuation: true, personTurnSeq: 1 });
    await emit({ type: 'response_created', responseId: 'r3' });
    await emit({ type: 'tool_calls', responseId: 'r3', calls: [] });
    expect(turns.at(-1)).toEqual({ turnOrigin: 'person', personTurnSeq: 1 });
    await controller.stop();
  });

  it('keeps a tool result untold until its own reply is heard, whatever is answered in between', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      clientRequestsResponses: true,
    });
    await controller.start({ controlSessionId: 'untold-result' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    await emit({ type: 'response_created', responseId: 'r1' });
    // The reply that used the tool is not one to wait for.
    expect(controller.isTurnQuiet(false, 'r1')).toBe(true);
    const result = controller.captureFollowUp('r1');
    await emit({ type: 'response_finished', responseId: 'r1' });
    expect([result.isUntold(), result.isOvertaken()]).toEqual([true, false]);
    const askFor = async (followUp: typeof result) => await controller.sendClientControl({}, { turnOrigin: 'synthetic', continuation: true, followUp });
    await askFor(result);
    await emit({ type: 'response_created', responseId: 'unheard' });
    // The person goes on before a word of it, and the next reply is about that.
    expect(controller.takeBackOpenReply()).toBe(true);
    // Nothing goes in between the reply that is given up and the one that takes its place.
    expect(controller.isTurnQuiet()).toBe(false);
    controller.noteResponseRequested();
    await emit({ type: 'response_finished', responseId: 'unheard' });
    await emit({ type: 'response_created', responseId: 'other' });
    const during = controller.captureFollowUp('r0');
    expect(controller.isTurnQuiet(false, 'r0')).toBe(false);
    await emit({ type: 'assistant_output_started', responseId: 'other' });
    await emit({ type: 'response_finished', responseId: 'other' });
    expect(controller.isTurnQuiet()).toBe(true);
    for (const waiting of [result, during]) {
      expect([waiting.isUntold(), waiting.isOvertaken()]).toEqual([true, true]);
      await askFor(waiting);
      await emit({ type: 'response_created', responseId: 'telling' });
      expect(waiting.isUntold()).toBe(true);
      await emit({ type: 'assistant_output_started', responseId: 'telling' });
      expect(waiting.isUntold()).toBe(false);
      await emit({ type: 'response_finished', responseId: 'telling' });
    }
    expect(controller.isAnswerOwed()).toBe(false);
    // A reply that ends without a sound is not asked for again.
    const silent = controller.captureFollowUp('other');
    await askFor(silent);
    await emit({ type: 'response_created', responseId: 'silent' });
    expect(controller.isAnswerOwed()).toBe(true);
    await emit({ type: 'response_finished', responseId: 'silent' });
    expect(silent.isUntold()).toBe(false);
    // Nor is one whose request the provider refused: asking on would never end.
    const refused = controller.captureFollowUp('silent');
    await askFor(refused);
    await emit({ type: 'provider_error', code: 'provider_response_invalid', terminal: false });
    expect(refused.isUntold()).toBe(false);
    const stopped = controller.captureFollowUp('other');
    controller.stopActiveResponse();
    expect(stopped.isUntold()).toBe(false);
    const ended = controller.captureFollowUp('other');
    await controller.stop();
    expect(ended.isUntold()).toBe(false);
  });

  it('lets work a reply has begun finish when the person speaks on', async () => {
    const fixture = createConnectionFixture('sdk_handle');
    const work = deferred<unknown>();
    const executed: { callId: string; personTurnSeq?: number; stopSignal?: AbortSignal }[] = [];
    const submitted: string[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      clientRequestsResponses: true,
      createToolBarrier: () => createRealtimeToolBarrier({
        validateCall: () => ({ status: 'allowed' }),
        classifyCall: () => 'mutation',
        executeCall: async (call, _signal, _origin, _responseSignal, personTurnSeq, _attachImage, stopSignal) => {
          executed.push({ callId: call.callId, personTurnSeq, stopSignal });
          return call.callId === 'start' ? await work.promise : { ok: true };
        },
        redactResult: value => value,
        submitResults: async (_responseId, results) => { submitted.push(...results.map(result => `${result.callId}:${result.status}`)); },
        continueResponse: async () => {},
      }),
    });
    await controller.start({ controlSessionId: 'speaks-over-work' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    const call = (responseId: string, callId: string) => ({ type: 'tool_calls', responseId, calls: [
      { v: 1, responseId, callId, toolName: 'action_execute', order: 0, arguments: { actionId: callId, input: {} } }] });
    controller.noteResponseRequested();
    await emit({ type: 'input_audio_committed', itemId: 'first' });
    await emit({ type: 'input_transcript_finished', itemId: 'first' });
    await emit({ type: 'response_created', responseId: 'r1' });
    await emit(call('r1', 'start'));
    // The service still has this reply open, so it must be cancelled there; its work goes on.
    expect(controller.takeBackOpenReply()).toBe(true);
    controller.noteResponseRequested();
    await emit({ type: 'response_finished', responseId: 'r1' });
    expect(executed.map(({ callId, stopSignal }) => [callId, stopSignal?.aborted])).toEqual([['start', false]]);
    await emit({ type: 'input_audio_committed', itemId: 'second' });
    await emit({ type: 'input_transcript_finished', itemId: 'second' });
    await emit({ type: 'response_created', responseId: 'r2' });
    await emit(call('r2', 'next'));
    work.resolve({ ok: true });
    await vi.waitFor(() => expect([...submitted].sort()).toEqual(['next:success', 'start:success']));
    expect(executed.map(({ callId, personTurnSeq }) => [callId, personTurnSeq])).toEqual([['start', 1], ['next', 2]]);
    await controller.stop();
  });

  it.each([
    { name: 'nothing new was said', speaks: 'no', expected: { turnOrigin: 'person', personTurnSeq: 1 } },
    { name: 'the person asked for something new', speaks: 'before the next step', expected: { turnOrigin: 'person', personTurnSeq: 2 } },
    { name: 'the new words are still being written down', speaks: 'transcribed late', expected: { turnOrigin: 'person', personTurnSeq: 2 } },
    { name: 'the new words were typed', speaks: 'typed', expected: { turnOrigin: 'person', personTurnSeq: 2 } },
    { name: 'the host added a note', speaks: 'host note', expected: { turnOrigin: 'synthetic', personTurnSeq: undefined } },
    // It may still look at what that request shared, but only the person's own words confirm or decide.
    { name: 'the person approved it by tap', speaks: 'tapped', expected: { turnOrigin: 'synthetic', personTurnSeq: 1 } },
    { name: 'the reply after a tap takes another step', speaks: 'tapped, next step', expected: { turnOrigin: 'synthetic', personTurnSeq: 1 } },
    { name: 'the service does not name the reply after a tap', speaks: 'tapped, unnamed', expected: { turnOrigin: 'synthetic', personTurnSeq: 1 } },
  ])('goes on after a step for the newest request the reply has heard when $name', async ({ speaks, expected }) => {
    const fixture = createConnectionFixture('sdk_handle');
    const turns: unknown[] = [];
    const admitted: number[] = [];
    const controller = createVoiceConversationController({
      adapter: createAdapter({ decodeControl: raw => [raw as VoiceRealtimeCanonicalEvent] }),
      machine: createMachineFixture().machine,
      createConnection: async () => fixture.connection,
      isSelectionCurrent: () => true,
      onCanonicalEvent: async () => {},
      onPersonTurnAdmitted: async (_ledger, seq) => { admitted.push(seq); },
      createToolBarrier: () => ({
        run: async ({ turnOrigin, personTurnSeq }) => { turns.push({ turnOrigin, personTurnSeq }); return { status: 'submitted' as const }; },
        cancel: () => {},
        dispose: () => {},
      }),
    });
    await controller.start({ controlSessionId: 'speaks-during-a-step' });
    const emit = async (event: VoiceRealtimeJsonValue) => {
      fixture.emitControl(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    await emit({ type: 'input_audio_committed', itemId: 'record this' });
    await emit({ type: 'input_transcript_finished', itemId: 'record this' });
    await emit({ type: 'response_created', responseId: 'r1' });
    await emit({ type: 'tool_calls', responseId: 'r1', calls: [] });
    const heard = speaks === 'before the next step' || speaks === 'transcribed late';
    if (heard) await emit({ type: 'input_audio_committed', itemId: 'send it' });
    if (speaks === 'before the next step') await emit({ type: 'input_transcript_finished', itemId: 'send it' });
    if (speaks === 'typed') await controller.sendClientControl({}, { turnOrigin: 'person' });
    if (speaks === 'host note') await controller.sendClientControl({}, { turnOrigin: 'synthetic' });
    if (speaks.startsWith('tapped')) {
      // The turn had ended, so what it may touch is admitted again.
      await controller.sendClientControl({}, { turnOrigin: 'synthetic', resumesPersonTurn: true });
      expect(admitted).toEqual([1, 1]);
      if (speaks === 'tapped, next step') {
        await emit({ type: 'response_created', responseId: 'step' });
        await emit({ type: 'tool_calls', responseId: 'step', calls: [] });
        expect(turns.pop()).toEqual(expected);
        await controller.sendClientControl({}, { turnOrigin: 'synthetic', continuation: true, personTurnSeq: 1 });
      }
    } else await controller.sendClientControl({}, { turnOrigin: 'person', continuation: true, personTurnSeq: 1 });
    await emit({ type: 'response_created', responseId: 'r2' });
    if (speaks === 'transcribed late') await emit({ type: 'input_transcript_finished', itemId: 'send it' });
    await emit(speaks === 'tapped, unnamed'
      ? { type: 'tool_calls', calls: [{ v: 1, responseId: 'r2', callId: 'c2', toolName: 'action_execute', order: 0, arguments: {} }] }
      : { type: 'tool_calls', responseId: 'r2', calls: [] });
    expect(turns).toEqual([{ turnOrigin: 'person', personTurnSeq: 1 }, expected]);
    await controller.stop();
  });
});
