import { VoiceProviderContributionSchema } from '@happier-dev/protocol/plugins/contributions/voice';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVoiceSpeechOutputBoundary } from '@/dev/testkit/harness/voiceSpeechOutputBoundary';
import { serveAccountHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createSessionMetadataHttpBoundary } from '@/dev/testkit/harness/sessionMetadataHttpBoundary';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { parseModelPackManifest } from '@happier-dev/protocol/modelPacks/manifest';
import { DaemonVoiceInferenceTtsStreamStartResponseSchema } from '@happier-dev/protocol/daemon/voiceInference';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DaemonVoiceInferenceModelStatusSchema } from '@happier-dev/protocol/daemon/voiceInference';
import { getDefaultModelPackId, getModelPackCatalogEntry } from '@happier-dev/protocol/modelPacks/catalog';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { buildMessageRouteId } from '@happier-dev/session-core/messages';

import { createExternalVoiceProviderSettingsDescriptor } from '@/voice/settings/externalProviderSettings';
import {
    commitExternalVoiceProviderRegistration,
    removeExternalVoiceProviderRegistration,
} from '@/voice/registry/externalVoiceProviderRegistrations';
import type { VoiceProviderRegistryEntry } from '@/voice/registry/providerRegistry';

vi.mock('react-native-gesture-handler', async () => (await import('@/dev/testkit/mocks/gestureHandler')).createGestureHandlerMock());

let account: Awaited<ReturnType<typeof serveAccountHomes>>;
let disconnect: (() => Promise<void>) | undefined;
const speechBoundary = createVoiceSpeechOutputBoundary({ getAccount: async () => {
    const home = account.homes.voice!;
    const { TokenStorage } = await import('@/auth/storage/tokenStorage');
    const credentials = await TokenStorage.getCredentialsForServerUrl(home.serverUrl);
    if (!credentials) throw new Error('TTS Account credentials unavailable');
    return { home, credentials };
} });
const { encodedAudio, machineRpc, expoSpeechSpeak, nativeSynthesize, daemonStreamStartRpc,
    speechSynthesizeRpc } = speechBoundary;
const initialPlatform = speechBoundary.platform.value;
await loadSyncSingletonForTests();
const { storage } = await import('@/sync/domains/state/storage');
const { sync } = await import('@/sync/sync');
const { createLocalVoiceTtsController } = await import('./localVoiceTtsController');
const { createDefaultLocalVoiceTtsProviderControllers } = await import('./localVoiceTtsProviderControllers');
const {
    voiceSettingsParse, readLocalConversationVoiceSettings, writeLocalConversationVoiceSettings,
    readLocalDirectVoiceSettings, writeLocalDirectVoiceSettings,
} = await import('@/sync/domains/settings/voiceSettings');
const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
const initialSettings = storage.getState().settings;
const initialMachines = storage.getState().machines;
const initialMachineLists = storage.getState().machineListByServerId;
const serverFeatures = FeaturesResponseSchema.parse({ features: {
    voice: { enabled: true }, execution: { runs: { enabled: true } },
    machines: { enabled: true, liveStream: { enabled: true, serverRouted: { enabled: true } } },
}, capabilities: { machines: { liveStream: { serverRouted: { disabledReason: null, caps: {
    maxBitrateBps: 64_000, maxFramesPerSecond: 50, maxFrameBytes: 16_000,
    maxDurationMs: 60_000, maxTotalBytes: 1_000_000, maxConcurrentStreamsPerAccount: 2,
    maxConcurrentStreamsPerSocket: 1, maxConcurrentStreamsPerMachine: 1,
} } } } } });

afterAll(() => speechBoundary.disposeAudioSession());

describe('localVoiceTtsController', () => {
    let featureResponse: () => Response;
    async function restoreAccount(state: 'enabled' | 'disabled' | 'unavailable' = 'enabled') {
        // The Account has no persisted Sessions; later local projections are not its HTTP census.
        const sessionHttp = createSessionMetadataHttpBoundary(() => ({}));
        featureResponse = state === 'unavailable'
            ? () => { throw new TypeError('Feature service network failure'); }
            : () => Response.json(state === 'disabled'
                ? FeaturesResponseSchema.parse({ ...serverFeatures,
                    features: { ...serverFeatures.features, voice: { ...serverFeatures.features.voice, enabled: false } } })
                : serverFeatures);
        account = await serveAccountHomes({ homes: [{ key: 'voice',
            serverUrl: `https://tts-controller-${state}.test`, accountId: 'tts-account' }],
            route: async request => {
                const sessionReply = sessionHttp.handle(request.url);
                if (sessionReply) return sessionReply;
                const machineReply = speechBoundary.answerMachineHttpRequest(request.url, 'tts-machine', 'tts-account', request);
                if (machineReply) return machineReply;
                if (request.path === '/v1/features') return featureResponse();
                if (request.path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
                return createEmptyAccountBootstrapHttpResponse(request.path, {
                    method: request.method, headers: request.headers,
                }) ?? undefined;
            } });
        disconnect = await account.restoreActiveConnection();
        await sync.resumeSync('manual');
        // Preserve Sync's admitted plain-content context instead of replacing its hydrated Machine.
        await vi.waitFor(() => expect(storage.getState().machines['tts-machine']?.access?.resourceMode).toBe('plain'));
        const machine = storage.getState().machines['tts-machine']!;
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ experiments: true, featureToggles: {
            voice: true, 'execution.runs': true, 'voice.agent': true, 'voice.daemonInference': true,
        }, voice: { ...storage.getState().settings.voice,
            executionMachine: { mode: 'fixed', machineId: machine.id, autoMachineId: null } } }, storage.getState().settings));
    }

    async function retireAccount() {
        await disconnect?.();
        disconnect = undefined;
        await account?.dispose();
        resetServerFeaturesClientForTests();
    }

    beforeEach(async () => {
        speechBoundary.reset();
        await restoreAccount();
    });

    afterEach(async () => {
        await retireAccount();
        speechBoundary.disposeNativeSdkBridge();
        storage.setState({ settings: initialSettings, machines: initialMachines, machineListByServerId: initialMachineLists });
        speechBoundary.platform.value = initialPlatform;
        vi.unstubAllGlobals();
    });

    it('plays the waiting sound once per silent work from real lifecycle pushes and retires it on phase or preference change', async () => {
        const { createLocalDirectVoiceAdapter } = await import('@/voice/adapters/localDirect/localDirectAdapter');
        const { getVoiceAdapterRegistry, registerVoiceAdapters } = await import('@/voice/session/voiceAdapterRegistry');
        const { voiceConversationRuntimeMachine: machine } = await import('@/voice/runtime/machine/VoiceConversationRuntimeMachine');
        const previousAdapters = getVoiceAdapterRegistry().list();
        const settings = storage.getState().settings;
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({
            voice: { ...settings.voice, providerId: 'local_direct' },
        }, settings));
        const switchSound = (audibleWaitingCue: boolean) => {
            const current = storage.getState().settings;
            storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: { ...current.voice, audibleWaitingCue } }, current));
        };
        registerVoiceAdapters([createLocalDirectVoiceAdapter()]);
        const lifecycle = (await import('@/voice/session/voiceSessionLifecycleController')).createVoiceSessionLifecycleController();
        lifecycle.setConfiguredProviderId('local_direct');
        try {
            machine.transitionToListening({ controlSessionId: 'cue' });
            expect(lifecycle.getSnapshot()).toMatchObject({ status: 'connected', mode: 'listening' });
            expect(encodedAudio.start).not.toHaveBeenCalled();
            machine.transitionToThinking({ controlSessionId: 'cue' });
            expect(lifecycle.getSnapshot()).toMatchObject({ status: 'connected', mode: 'thinking' });
            expect(encodedAudio.start).not.toHaveBeenCalled();
            const firstCue = speechBoundary.holdNextPlayback('encoded');
            machine.transitionToListening({ controlSessionId: 'cue' });
            machine.transitionToTranscribing({ controlSessionId: 'cue' });
            machine.transitionToThinking({ controlSessionId: 'cue' });
            // A person who never chose it hears none.
            await new Promise(resolve => setTimeout(resolve, 1_800));
            expect(encodedAudio.start).not.toHaveBeenCalled();
            switchSound(true);
            await vi.waitFor(() => expect(encodedAudio.start).toHaveBeenCalledTimes(1));
            await firstCue.started;
            // Another step of the same work is no new sound.
            for (let i = 0; i < 20; i++) machine.transitionToThinking({ controlSessionId: 'cue' });
            expect(encodedAudio.start).toHaveBeenCalledTimes(1);
            machine.transitionToSpeaking({ controlSessionId: 'cue' });
            await vi.waitFor(() => expect(encodedAudio.stop).toHaveBeenCalledTimes(1));
            // Voice said something; it is quiet from there until the person's next words.
            machine.transitionToThinking({ controlSessionId: 'cue' });
            expect(lifecycle.getSnapshot().silentSince).toBeUndefined();
            const secondCue = speechBoundary.holdNextPlayback('encoded');
            machine.transitionToTranscribing({ controlSessionId: 'cue' });
            machine.transitionToThinking({ controlSessionId: 'cue' });
            await vi.waitFor(() => expect(encodedAudio.start).toHaveBeenCalledTimes(2), { timeout: 8_000 });
            await secondCue.started;
            switchSound(false);
            await vi.waitFor(() => expect(encodedAudio.stop).toHaveBeenCalledTimes(2));
        } finally {
            machine.reset();
            await lifecycle.dispose();
            registerVoiceAdapters(previousAdapters);
        }
    });

    it.each([
        ['device', 'local_conversation', 'ios'],
        ['local_neural', 'local_conversation', 'ios'],
        ['local_neural', 'happier.voice.xai/realtime-grok', 'ios'],
        ['local_neural', 'happier.voice.xai/realtime-grok', 'web'],
    ] as const)('reads an assistant message through the %s say Action with %s conversation on %s, stops from presence and replays', async (provider, conversationProvider, platform) => {
        if (speechBoundary.platform.value !== platform) {
            // Credentials live in each platform's storage; sign in after choosing the platform.
            await retireAccount();
            speechBoundary.platform.value = platform;
            await restoreAccount();
        }
        const { localVoiceTtsController } = await import('./localVoiceTtsController');
        // HTML audio is the browser's OS playback boundary; the playback controller stays real.
        const browserAudio = { play: vi.fn(async () => {}), pause: vi.fn(),
            onended: null as (() => void) | null, onerror: null as (() => void) | null };
        if (platform === 'web') vi.stubGlobal('Audio', function Audio() { return browserAudio; });
        const playback = speechBoundary.holdNextPlayback(provider === 'device' ? 'device' : 'encoded');
        const voice = storage.getState().settings.voice;
        const local = readLocalConversationVoiceSettings(voice);
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: writeLocalConversationVoiceSettings({
            ...voice, providerId: conversationProvider,
        }, { ...local, tts: { ...local.tts, provider,
            localNeural: { ...local.tts.localNeural, model: 'kokoro', execution: 'daemon',
                assetId: 'kokoro-82m-v1.0-onnx-q8-wasm' },
        } }) }, storage.getState().settings));
        expect(readLocalConversationVoiceSettings(storage.getState().settings.voice).tts.provider).toBe(provider);
        expect(storage.getState().settings.voice.providerId).toBe(conversationProvider);
        // The Action captures its Account's settings from HTTP, just as setup does.
        account.replaceAccountSettings('voice', { settings: storage.getState().settings, version: 1 });
        const React = await import('react');
        const { act } = await import('react-test-renderer');
        const { renderScreen, createTestSessionTranscriptSource, wrapWithSessionTranscriptSource } = await import('@/dev/testkit');
        const { CommittedMessageActions } = await import('@/components/sessions/transcript/messageActions/CommittedMessageActions');
        const { IconButton } = await import('@/components/ui/buttons/IconButton');
        const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const credentials = await TokenStorage.getCredentialsForServerUrl(account.homes.voice!.serverUrl);
        const { VoiceTopBarPresence } = await import('@/components/voice/presence/VoiceTopBarPresence');
        const { useVoiceReadAloud } = await import('@/components/voice/presence/VoiceReadAloud');
        const { VoicePresence, VoiceMark, VoiceStatusLine, VoiceTransport, useVoiceReadAloudPhase } = await import('@happier-dev/plugin-ui');
        const { PluginUiPresentationHostProviderInternal } = await import('../../../../../../packages/plugin-ui/src/presentationHost/context');
        const { createPluginUiPrivatePresentationHost } = await import('@/components/plugins/surfaces/pluginUiPrivatePresentationHost');
        const publicVoiceHost = createPluginUiPrivatePresentationHost(undefined);
        const { TranscriptJumpAttention } = await import('@/components/sessions/transcript/navigation/TranscriptJumpHighlightOverlay');
        const { useVoiceReadAloudMessagePhase } = await import('@/components/voice/presence/useVoiceReadAloudMessagePhase');
        const { buildVoicePresenceFixture } = await import('@/components/dev/voicePresence/voicePresenceFixtures');
        const { t } = await import('@/text');
        const { translateVoiceReadiness } = await import('@/voice/settings/panels/voiceProviderReadinessPresentation');
        let refreshCatalog: (() => void) | undefined;
        let runtimeSupported = true;
        if (provider === 'local_neural') {
            const packId = getDefaultModelPackId('tts_sherpa')!;
            const entry = getModelPackCatalogEntry(packId)!;
            const answerSpeechRpc = machineRpc.getMockImplementation()!;
            machineRpc.mockImplementation(async request => {
                if (request.method === RPC_METHODS.DAEMON_INFERENCE_MODELS_LIST
                    || request.method === RPC_METHODS.DAEMON_INFERENCE_MODELS_STATUS) {
                    return { ok: true, models: [DaemonVoiceInferenceModelStatusSchema.parse({
                        packId, pluginIdentity: null, kind: entry.kind, model: entry.model, version: null,
                        executionSupport: ['daemon'], runtimeFamily: entry.runtimeFamily, runtimeSupported,
                        installState: 'installed', runtimeState: 'ready', progress: null, lastError: null, updatedAtMs: 1,
                    })] };
                }
                return answerSpeechRpc(request);
            });
            const { captureDaemonVoiceModelCatalogObservation } = await import('@/voice/settings/panels/modelCatalog/daemonVoiceModelCatalogObservation');
            refreshCatalog = () => captureDaemonVoiceModelCatalogObservation('tts-machine').invalidate();
            if (platform === 'web') {
                // RUN89 restart112: resolved Machine, Grok, daemon Kokoro, and no observed catalog.
                // Account/Machine fixture identities differ; all selection and readiness facts are real.
                expect(captureDaemonVoiceModelCatalogObservation('tts-machine').getSnapshot())
                    .toEqual({ loading: false, stale: true, errorCode: null, statuses: [] });
            }
        }
        const retained = buildVoicePresenceFixture('ended');
        const dismiss = vi.fn();
        function PublicReadingPhase() {
            return React.createElement('PublicReadingPhase', { phase: useVoiceReadAloudPhase() });
        }
        function Presence() {
            return React.createElement(React.Fragment, null,
                React.createElement(VoiceTopBarPresence, {
                    voice: { ...retained, onDismissEnded: dismiss }, readAloud: useVoiceReadAloud(),
                }),
                React.createElement(PluginUiPresentationHostProviderInternal, { host: publicVoiceHost },
                    React.createElement(VoicePresence, { target: { kind: 'default' } },
                        React.createElement(PublicReadingPhase),
                        React.createElement(VoiceMark, { size: 20, testID: 'public-reading-mark' }),
                        React.createElement(VoiceStatusLine, { size: 'pill', testID: 'public-reading-status' }),
                        React.createElement(VoiceTransport, { size: 'pill', testID: 'public-reading-transport' }),
                    ),
                ),
            );
        }
        const rowRenders = { target: 0, sibling: 0, foreignHome: 0 };
        function RowProbe(props: { row: keyof typeof rowRenders; serverId: string; routeMessageId: string }) {
            rowRenders[props.row] += 1;
            const phase = useVoiceReadAloudMessagePhase({ serverId: props.serverId, sessionId: 's1' }, props.routeMessageId);
            return React.createElement('ReadAloudRowProbe', { row: props.row, phase });
        }
        // Device speech also covers a long message; this daemon boundary returns one protocol-sized segment.
        const text = provider === 'device' ? 'A chosen progress note. '.repeat(200) : 'A chosen progress note.';
        const message = { kind: 'agent-text' as const, id: 'answer', localId: 'answer', text, createdAt: 1, seq: 1, isThinking: false };
        const probes = await renderScreen(React.createElement(React.Fragment, null,
            React.createElement(RowProbe, { row: 'target', serverId: account.homes.voice!.id, routeMessageId: buildMessageRouteId(message) }),
            React.createElement(RowProbe, { row: 'sibling', serverId: account.homes.voice!.id, routeMessageId: 'local:another-answer' }),
            React.createElement(RowProbe, { row: 'foreignHome', serverId: 'another-home', routeMessageId: buildMessageRouteId(message) })));
        const initialRowRenders = { ...rowRenders };
        const messageContent = wrapWithSessionTranscriptSource(React.createElement(CommittedMessageActions, {
            message, sessionId: 's1', serverId: account.homes.voice!.id,
            selectableText: { role: 'assistant', text }, copyText: text, isStructuredOnly: false,
            canFork: false, forkCommon: { sessionReplayEnabled: false, sessionReplayStrategy: 'recent_messages',
                sessionReplayMaxSeedChars: 50_000, sessionReplaySummaryRunnerV1: null,
                executionRunsEnabled: false, agentSwitchingEnabled: false,
                sessionForkSupportSource: { metadata: null } }, isForkAllowed: () => false,
            settings: { ...storage.getState().settings, workspacePath: null, debugInformationEnabled: false },
            showActions: true, showPinAction: false, timestampText: null, invertTimestampAndActions: false,
            onActionsFocus: () => {}, onActionsBlur: () => {}, touchRevealKey: null,
            children: row => React.createElement(TranscriptJumpAttention, {
                sessionAddress: { serverId: account.homes.voice!.id, sessionId: 's1' },
                routeMessageId: buildMessageRouteId(message), radius: 0, children: row,
            }),
        }), createTestSessionTranscriptSource({ sessionId: 's1', serverId: account.homes.voice!.id }));
        // Enter through the web app's actual platform composition, not a manually mounted producer.
        const RealtimeProvider: React.ComponentType<{ children: React.ReactNode }> = platform === 'web'
            ? (await import('@/realtime/RealtimeProvider.web')).RealtimeProvider
            : React.Fragment;
        const app = (routeContent: React.ReactElement) => React.createElement(InjectedAuthProvider, { credentials,
            children: React.createElement(RealtimeProvider, {
                children: React.createElement(React.Fragment, null, React.createElement(Presence), routeContent),
            }),
        });
        const messageActions = await renderScreen(app(messageContent));
        const readAloudButton = () => messageActions.findAllByType(IconButton)
            .find(button => button.props.testID === 'transcript-message-readAloud:answer');
        // The rendered message control enters the real default executor; only speech/OS and network are substituted.
        try {
            expect(readLocalConversationVoiceSettings(storage.getState().settings.voice).tts.provider).toBe(provider);
            await vi.waitFor(() => expect(readAloudButton()?.props.disabled, readAloudButton()?.props.disabledReason).toBe(false));
            await act(async () => {
                messageActions.pressByTestId('transcript-message-readAloud:answer');
            });
            await vi.waitFor(() => expect(provider === 'device' ? expoSpeechSpeak
                : platform === 'web' ? browserAudio.play : encodedAudio.start).toHaveBeenCalled());
            if (platform !== 'web') await playback.started;
            if (provider === 'device') expect(expoSpeechSpeak).toHaveBeenCalledWith(text.trim(), expect.anything());
            else expect(daemonStreamStartRpc).toHaveBeenCalledWith(expect.objectContaining({ text: text.trim() }));
            expect(localVoiceTtsController.readSay()).toBe('speaking');
            await vi.waitFor(() => expect(messageActions.findAllHostsByTestId('transcript-read-aloud-highlight')).toHaveLength(1));
            expect(probes.findAllByType('ReadAloudRowProbe').find(row => row.props.row === 'target')?.props.phase).toBe('speaking');
            expect(rowRenders.target).toBeGreaterThan(initialRowRenders.target);
            expect(rowRenders.sibling).toBe(initialRowRenders.sibling);
            expect(rowRenders.foreignHome).toBe(initialRowRenders.foreignHome);
            if (platform === 'web') {
                await messageActions.update(app(React.createElement('SettingsRoute')));
                expect(readAloudButton()).toBeUndefined();
            }
            await vi.waitFor(() => expect(messageActions.findByTestId('public-reading-status')?.props.children)
                .toBe(t('voicePresence.readAloud.speaking')));
            expect(messageActions.findByType('PublicReadingPhase').props.phase).toBe('speaking');
            await messageActions.pressByTestIdAsync('public-reading-transport-read-aloud-stop');
            if (provider === 'device') expect(speechBoundary.expoSpeechStop).toHaveBeenCalledTimes(1);
            else if (platform === 'web') expect(browserAudio.pause).toHaveBeenCalledTimes(1);
            else expect(encodedAudio.stop).toHaveBeenCalledTimes(1);
            expect(localVoiceTtsController.readSay()).toBe('idle');
            expect(messageActions.findByType('PublicReadingPhase').props.phase).toBe('idle');
            if (platform === 'web') await messageActions.update(app(messageContent));
            expect(messageActions.findAllHostsByTestId('transcript-read-aloud-highlight')).toHaveLength(0);
            await messageActions.pressByTestIdAsync('voice-top-bar-transport-dismiss');
            expect(dismiss).toHaveBeenCalledTimes(1);
            expoSpeechSpeak.mockImplementation((_text, options) => { options.onStart?.(); options.onDone?.(); });
            browserAudio.play.mockImplementation(async () => { queueMicrotask(() => browserAudio.onended?.()); });
            await messageActions.pressByTestIdAsync('transcript-message-readAloud:answer');
            if (provider === 'device') expect(expoSpeechSpeak).toHaveBeenLastCalledWith(text.trim(), expect.anything());
            else expect(daemonStreamStartRpc).toHaveBeenLastCalledWith(expect.objectContaining({ text: text.trim() }));
            expect(localVoiceTtsController.readSay()).toBe('idle');
            if (refreshCatalog) {
                runtimeSupported = false;
                await act(async () => { await refreshCatalog?.(); });
                await vi.waitFor(() => expect(readAloudButton()).toBeUndefined());
                const overflow = messageActions.findAll(node => node.props?.testID === 'plugin-message-actions-overflow-menu'
                    && Array.isArray(node.props.items))[0];
                const items = overflow?.props.items as ReadonlyArray<{ id: string; disabled?: boolean; subtitle?: string }> | undefined;
                expect(items?.find(item => item.id === 'readAloud')).toMatchObject({ disabled: true,
                    subtitle: expect.stringContaining(translateVoiceReadiness('voice.readiness.runtime_missing')) });
                expect(items?.some(item => item.id === 'readAloud:recovery')).toBe(true);
            }
        } finally {
            localVoiceTtsController.stopSay();
            await probes.unmount();
            await messageActions.unmount();
        }
    });

    it.each([
        ['unconfigured', 'provider_unselected'],
        ['server-disabled', 'server_feature_disabled'],
        ['policy-disabled', 'voice_feature_policy_disabled'],
        ['unknown', 'server_feature_unknown'],
    ] as const)('refuses device Say admission for %s Voice while retaining Stop', async (scenario, code) => {
        if (scenario === 'server-disabled' || scenario === 'unknown') {
            await retireAccount();
            await restoreAccount(scenario === 'server-disabled' ? 'disabled' : 'unavailable');
        }
        const settings = storage.getState().settings;
        const local = readLocalConversationVoiceSettings(settings.voice);
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({
            featureToggles: { ...settings.featureToggles, voice: scenario !== 'policy-disabled' },
            voice: writeLocalConversationVoiceSettings({ ...settings.voice,
                providerId: scenario === 'unconfigured' ? null : 'local_conversation',
            }, { ...local, tts: { ...local.tts, provider: 'device' } }),
        }, settings));
        account.replaceAccountSettings('voice', { settings: storage.getState().settings, version: 1 });
        expoSpeechSpeak.mockImplementation((_text, options) => { options.onStart?.(); options.onDone?.(); });
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const execute = createDefaultActionExecutor();
        await expect(execute.execute('ui.voice_global.say.start', { text: 'Read this answer' }, { surface: 'ui' }))
            .resolves.toMatchObject({ ok: true, result: { status: 'unavailable', code } });
        expect(expoSpeechSpeak).not.toHaveBeenCalled();
        expect(daemonStreamStartRpc).not.toHaveBeenCalled();
        await expect(execute.execute('ui.voice_global.say.stop', {}, { surface: 'ui' }))
            .resolves.toMatchObject({ ok: true, result: { status: 'completed' } });
    });

    it('replaces active Say with ordinary speech through the same output dispatch', async () => {
        const current = storage.getState().settings;
        const local = readLocalConversationVoiceSettings(current.voice);
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: writeLocalConversationVoiceSettings({
            ...current.voice, providerId: 'local_conversation',
        }, { ...local, tts: { ...local.tts, provider: 'device' } }) }, current));
        const settings = storage.getState().settings;
        const controller = createLocalVoiceTtsController();
        const reading = speechBoundary.holdNextPlayback('device');
        const saying = controller.say({ text: 'Chosen readout.', onSpeaking: () => {} });
        let speaking: Promise<void> | undefined;
        let ordinary: ReturnType<typeof speechBoundary.holdNextPlayback> | undefined;
        try {
            await reading.started;
            ordinary = speechBoundary.holdNextPlayback('device');
            speaking = controller.speak({ text: 'New ordinary speech.', settings, tts: readLocalConversationVoiceSettings(settings.voice).tts,
                networkTimeoutMs: 15_000, registerPlaybackStopper: () => () => {}, onSpeaking: () => {},
            });
            await ordinary.started;
            expect(controller.readSay()).toBe('idle');
            expect(await saying).toEqual({ status: 'cancelled' });
            ordinary();
            await speaking;
        } finally { controller.stopSay(); reading(); ordinary?.(); await Promise.all([saying, speaking]); }
    });

    it.each([
        ['device', 'finish'], ['device', 'cancel'],
        ['local_neural', 'finish'], ['local_neural', 'cancel'],
    ] as const)('prepares %s speech without replacing the playing sentence: %s', async (provider, terminal) => {
        const { createDeferred } = await import('@/dev/testkit');
        const settings = storage.getState().settings;
        const local = readLocalConversationVoiceSettings(settings.voice);
        const tts = { ...local.tts, provider, localNeural: { ...local.tts.localNeural, execution: 'daemon' as const } };
        const controller = createLocalVoiceTtsController();
        const order: string[] = [];
        const first = speechBoundary.holdNextPlayback(provider === 'device' ? 'device' : 'encoded');
        const request = (text: string) => ({ text, settings, tts, networkTimeoutMs: 15000,
            registerPlaybackStopper: () => () => {}, onSpeaking: () => { order.push(text); } });
        const head = controller.prepare(request('Sentence one.'));
        const playing = head.play();
        await first.started;
        // Hold the second synthesis RPC to exercise cancellation before it returns.
        const synth = createDeferred<void>();
        daemonStreamStartRpc.mockImplementationOnce(async () => { await synth.promise; });
        const next = controller.prepare(request('Sentence two.'));
        try {
            if (provider === 'local_neural') {
                await vi.waitFor(() => expect(daemonStreamStartRpc).toHaveBeenCalledTimes(2));
            } else expect(expoSpeechSpeak).toHaveBeenCalledTimes(1);
            expect(order).toEqual(['Sentence one.']);
            if (terminal === 'cancel') next.cancel();
            if (terminal === 'cancel') await next.done;
            synth.resolve();
            first();
            await playing;
            await next.play();
            expect(order).toEqual(terminal === 'finish' ? ['Sentence one.', 'Sentence two.'] : ['Sentence one.']);
        } finally { head.cancel(); next.cancel(); synth.resolve(); first(); await Promise.all([playing, next.done]); }
    });

    it('refuses Say after the saved provider is turned Off', async () => {
        const current = storage.getState().settings;
        const local = readLocalConversationVoiceSettings(current.voice);
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: writeLocalConversationVoiceSettings({
            ...current.voice, providerId: 'local_conversation',
        }, { ...local, tts: { ...local.tts, provider: 'device' } }) }, current));
        const captured = storage.getState().settings;
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: { ...captured.voice, providerId: null } }, captured));
        const controller = createLocalVoiceTtsController();
        const request = controller.say({ text: 'A stale setup must not speak.', onSpeaking: () => {} });
        try {
            await expect(request).rejects.toMatchObject({ code: 'provider_unselected' });
            expect(expoSpeechSpeak).not.toHaveBeenCalled();
            expect(controller.readSay()).toBe('idle');
        } finally { controller.stopSay(); await request.catch(() => {}); }
    });

    it.each(['local_conversation', 'local_direct'] as const)('finishes admitted Say in %s after Voice is turned off and refuses the next readout', async (providerId) => {
        const current = storage.getState().settings;
        const voice = { ...current.voice, providerId };
        const conversation = readLocalConversationVoiceSettings(voice);
        const direct = readLocalDirectVoiceSettings(voice);
        const configuredVoice = providerId === 'local_direct'
            ? writeLocalDirectVoiceSettings(voice, { ...direct, tts: { ...direct.tts, provider: 'device' } })
            : writeLocalConversationVoiceSettings(voice, { ...conversation, tts: { ...conversation.tts, provider: 'device' } });
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: configuredVoice }, current));
        const controller = createLocalVoiceTtsController();
        const playback = speechBoundary.holdNextPlayback('device');
        const reading = controller.say({ text: 'Finish this admitted answer.', onSpeaking: () => {} });
        try {
            await Promise.race([playback.started, reading.then(() => {
                throw new Error('Read-aloud completed before the held playback started');
            })]);
            storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: {
                ...storage.getState().settings.voice, providerId: null,
            } }, storage.getState().settings));
            expect(controller.readSay()).toBe('speaking');
            playback();
            await expect(reading).resolves.toEqual({ status: 'completed' });
            await expect(controller.say({ text: 'Do not admit another answer.', onSpeaking: () => {} })).rejects.toMatchObject({ code: 'provider_unselected' });
        } finally { controller.stopSay(); playback(); await reading; }
    });

    it('dispatches external speech through Local Voice TTS and keeps queued lookahead at the sentence boundary', async () => {
        const declaration = VoiceProviderContributionSchema.parse({
            id: 'speech',
            title: 'External speech',
            kind: 'speech',
            roles: ['conversation_stt', 'conversation_tts'],
            platforms: ['web'],
            limits: { synthesize: { maxInputCharacters: 26 } },
            settings: {
                schemaVersion: 2,
                fields: [
                    {
                        id: 'model',
                        title: 'Model',
                        schema: { type: 'string', minLength: 1, maxLength: 256 },
                        default: 'external-model',
                        presentation: { control: 'text' },
                    },
                    {
                        id: 'voiceName',
                        title: 'Voice',
                        schema: { type: 'string', minLength: 1, maxLength: 256 },
                        default: 'external-voice',
                        presentation: { control: 'text' },
                    },
                    {
                        id: 'format',
                        title: 'Format',
                        schema: { type: 'string', enum: ['mp3', 'wav'] },
                        default: 'wav',
                        presentation: {
                            control: 'select',
                            options: [
                                { value: 'mp3', title: 'MP3' },
                                { value: 'wav', title: 'WAV' },
                            ],
                        },
                    },
                ],
            },
        });
        if (declaration.kind !== 'speech') throw new Error('expected speech declaration');

        const pluginId = 'acme.external';
        const providerId = `${pluginId}/${declaration.id}`;
        const token = {};
        const providerSettings = createExternalVoiceProviderSettingsDescriptor(declaration.settings);
        const descriptor = {
            kind: 'voice.speech-engine.v1',
            pluginId,
            providerId,
            settingsSectionId: providerId,
            roles: declaration.roles,
            requirements: ['execution_machine'],
            supportedPlatforms: declaration.platforms,
            role: 'both',
            declaration,
            catalogs: declaration.catalogs,
            limits: declaration.limits,
            presentation: {
                providerId,
                settingsSectionId: providerId,
                createSettingsSpec: () => ({
                    titleKey: 'External speech',
                    subtitleKey: 'External speech',
                    detailKey: 'External speech',
                    iconName: 'extension',
                    fields: declaration.settings.fields.map((field) => ({
                        fieldId: field.id,
                        titleKey: typeof field.title === 'string' ? field.title : field.id,
                        subtitleKey: typeof field.title === 'string' ? field.title : field.id,
                    })),
                    test: null,
                }),
            },
            providerSettings,
            source: { kind: 'external', pluginId, localId: declaration.id },
        } satisfies VoiceProviderRegistryEntry;
        commitExternalVoiceProviderRegistration({
            token,
            pluginId,
            localId: declaration.id,
            providerId,
            descriptor,
            adapter: null,
        });

        const onSpeaking = vi.fn();
        const controller = createLocalVoiceTtsController();
        const request = {
            sessionId: 'session-external',
            text: 'speak through both roles',
            settings: {
                voice: voiceSettingsParse({
                    providers: {
                        [providerId]: {
                            schemaVersion: 2,
                            config: providerSettings.defaultConfig,
                        },
                    },
                }),
            },
            tts: { ...readLocalConversationVoiceSettings(voiceSettingsParse({ providerId: 'local_conversation' })).tts,
                provider: providerId },
            networkTimeoutMs: 15_000,
            registerPlaybackStopper: () => () => {},
            onSpeaking,
        } as const;

        try {
            await expect(controller.speak(request)).resolves.toBeUndefined();
            expect(speechSynthesizeRpc).toHaveBeenCalledWith(expect.objectContaining({
                target: { pluginId, localId: declaration.id },
                input: 'speak through both roles',
            }));
            const dispatch = speechSynthesizeRpc.mock.calls[0]?.[0];
            expect(dispatch).not.toHaveProperty('model');
            expect(dispatch).not.toHaveProperty('voiceName');
            expect(dispatch).not.toHaveProperty('format');
            expect(encodedAudio.start).toHaveBeenCalledTimes(1);
            expect(onSpeaking).toHaveBeenCalledTimes(1);

            speechSynthesizeRpc.mockClear();
            const first = speechBoundary.holdNextPlayback('encoded');
            const head = controller.prepare({ ...request, text: 'First prepared sentence. Another batch follows.' });
            const playing = head.play();
            const next = controller.prepare({ ...request, text: 'Successor sentence.' });
            const synthesized = () => speechSynthesizeRpc.mock.calls.map(([rpc]) => rpc.input);
            try {
                await Promise.race([first.started, playing.then(() => {
                    throw new Error('Prepared speech completed before playback started');
                })]);
                await expect.poll(synthesized).toContain('Successor sentence.');
                expect(synthesized()).toHaveLength(2);
                expect(synthesized()).toContain('First prepared sentence.');
                first();
                await playing;
                expect(synthesized().at(-1)).toBe('Another batch follows.');
                await next.play();
            } finally {
                head.cancel();
                next.cancel();
                first();
                await Promise.all([playing, next.done]);
            }

            removeExternalVoiceProviderRegistration(token);
            await expect(controller.speak(request)).rejects.toMatchObject({
                code: 'provider_unavailable',
            });
        } finally {
            removeExternalVoiceProviderRegistration(token);
        }
    });

    it('delegates provider routing through a configured map of real TTS controllers', async () => {
        const defaults = createDefaultLocalVoiceTtsProviderControllers();
        const controller = createLocalVoiceTtsController({ controllers: {
            device: defaults.get('local_neural'),
        } });
        const onSpeaking = vi.fn();
        const request = neuralRequest({ text: 'delegate me', onSpeaking });
        await controller.speak({ ...request, tts: { ...request.tts, provider: 'device' } });
        expect(daemonStreamStartRpc).toHaveBeenCalledWith(expect.objectContaining({
            text: 'delegate me', voiceId: 'af_heart',
        }));
        expect(encodedAudio.start).toHaveBeenCalledOnce();
        expect(onSpeaking).toHaveBeenCalledOnce();
        expect(expoSpeechSpeak).not.toHaveBeenCalled();
        expect(nativeSynthesize).not.toHaveBeenCalled();
        expect(speechSynthesizeRpc).not.toHaveBeenCalled();
    });

    it('leaves an unset daemon voice null so the selected pack runtime owns its declared default', async () => {
        const onSpeaking = vi.fn();
        await createLocalVoiceTtsController().speak(neuralRequest({
            text: 'use the declared default', packId: 'acme.voice/tts-pack', voiceId: null, onSpeaking,
        }));
        expect(daemonStreamStartRpc).toHaveBeenCalledWith(expect.objectContaining({
            packId: 'acme.voice/tts-pack', voiceId: null,
        }));
        expect(encodedAudio.start).toHaveBeenCalledOnce();
        expect(onSpeaking).toHaveBeenCalledOnce();
    });

    it.each([
        'machine_unreachable', 'runtime_unavailable', 'model_not_installed',
        'request_timeout', 'unsupported_codec', 'download_failed', 'internal_error',
    ] as const)('reports %s from explicit daemon local_neural TTS without changing execution or provider', async code => {
        if (code === 'download_failed') {
            // Download failure belongs to the client transport, not the daemon error union.
            daemonStreamStartRpc.mockRejectedValueOnce(new Error('daemon_voice_inference_download_failed'));
        } else {
            machineRpc.mockImplementationOnce(async request => {
                expect(request.method).toBe('daemon.voiceInference.tts.stream.start');
                await daemonStreamStartRpc(request.payload);
                return DaemonVoiceInferenceTtsStreamStartResponseSchema.parse({ ok: false,
                    errorCode: code, error: `daemon_voice_inference_${code}` });
            });
        }
        const onTtsFailed = vi.fn();
        await createLocalVoiceTtsController().speak(neuralRequest({ onTtsFailed }));
        expect(daemonStreamStartRpc).toHaveBeenCalledOnce();
        expect(machineRpc).toHaveBeenCalledWith(expect.objectContaining({
            machineId: 'tts-machine', method: 'daemon.voiceInference.tts.stream.start',
        }));
        expect(nativeSynthesize).not.toHaveBeenCalled();
        expect(expoSpeechSpeak).not.toHaveBeenCalled();
        expect(encodedAudio.start).not.toHaveBeenCalled();
        expect(onTtsFailed).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'tts_failed', reason: `daemon_voice_inference_${code}`,
        }));
    });

    it('keeps a missing daemon speech model distinguishable in the Settings sample result', async () => {
        const { invokeVoiceSettingsOperation } = await import('@/voice/settings/voiceSettingsOperationInvoker');
        const { describeTtsSampleFailure } = await import('@/voice/settings/panels/localTts/ttsSampleFailureMessage');
        const { t } = await import('@/text');
        const settings = storage.getState().settings;
        const voice = voiceSettingsParse({ ...settings.voice, providerId: 'local_conversation' });
        storage.getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({
            voice: writeLocalConversationVoiceSettings(voice, {
                ...readLocalConversationVoiceSettings(voice), tts: neuralRequest().tts,
            }),
        }, settings));
        machineRpc.mockImplementationOnce(async request => {
            expect(request.method).toBe('daemon.voiceInference.tts.stream.start');
            return DaemonVoiceInferenceTtsStreamStartResponseSchema.parse({ ok: false,
                errorCode: 'model_not_installed', error: 'daemon_voice_inference_model_not_installed' });
        });

        const result = await invokeVoiceSettingsOperation('tts_test', 'conversation', {
            isCurrent: () => true,
            readSettings: async () => storage.getState().settings,
            mutateSettings: async () => { throw new Error('A sample must not change the settings'); },
        });
        expect(result).toEqual({ status: 'unavailable', reason: 'model_not_installed' });
        if (result.status !== 'unavailable') throw new Error('Expected the model refusal');
        expect(describeTtsSampleFailure(result.reason ?? null)).toBe(t('settingsVoice.local.daemonInference.model.subtitleTts'));
    });

    it.each([429, 503])('reports segmented daemon playback failure with cause status %s through the typed TTS recovery owner', async status => {
        const failureCause = projectActionFailureCauseV1(Object.assign(new TypeError('private playback response'), { status }), 'voice.playback');
        encodedAudio.start.mockRejectedValueOnce(Object.assign(new Error('native_playback_failed'), { failureCause }));
        const onTtsFailed = vi.fn();
        await createLocalVoiceTtsController().speak(neuralRequest({ onTtsFailed }));
        expect(onTtsFailed).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'tts_failed', reason: 'native_playback_failed', recoverable: true, failureCause,
        }));
        expect(machineRpc.mock.calls.some(([request]) => request.method === 'daemon.voiceInference.tts.stream.cancel')).toBe(true);
        expect(speechBoundary.getAudioSessionCoordinator().getSnapshot().leaseCount).toBe(0);
    });

    it.each(['disabled', 'unavailable'] as const)(
        'reports %s execution policy without invoking any TTS implementation', async state => {
            // A warm ready observation is retained during transient failure. These vectors
            // begin on fresh Homes so the real HTTP producer proves cold fail-closed admission.
            await retireAccount();
            await restoreAccount(state);
            const onTtsFailed = vi.fn();
            await createLocalVoiceTtsController().speak(neuralRequest({ onTtsFailed }));
            expect(daemonStreamStartRpc).not.toHaveBeenCalled();
            expect(nativeSynthesize).not.toHaveBeenCalled();
            expect(expoSpeechSpeak).not.toHaveBeenCalled();
            expect(encodedAudio.start).not.toHaveBeenCalled();
            expect(onTtsFailed).toHaveBeenCalledWith(expect.objectContaining({
                kind: 'tts_failed', reason: 'daemon_voice_inference_feature_disabled',
            }));
        },
    );

    it('reports explicit device local_neural failure without substituting OS speech', async () => {
        const filesystem = speechBoundary.reset().filesystem;
        const manifest = parseModelPackManifest({ packId: 'kokoro-controller-failure', kind: 'tts_sherpa', model: 'kokoro', version: '1',
            frontend: { lang: 'en' }, voices: [{ id: 'af_heart', title: 'Heart', sid: 0 }], defaultVoiceId: 'af_heart',
            files: [{ path: 'model.onnx', url: 'https://example.test/model.onnx', sha256: 'a'.repeat(64), sizeBytes: 1 }] });
        filesystem.files.set(`${filesystem.root}/kokoro-controller-failure/pack.json`, new TextEncoder().encode(JSON.stringify({ manifest })));
        speechBoundary.nativeInitialize.mockRejectedValueOnce(new Error('kokoro_runtime_unavailable'));
        const onTtsFailed = vi.fn();
        await createLocalVoiceTtsController().speak(neuralRequest({ execution: 'device', packId: 'kokoro-controller-failure', onTtsFailed }));
        expect(speechBoundary.nativeInitialize).toHaveBeenCalledOnce();
        expect(daemonStreamStartRpc).not.toHaveBeenCalled();
        expect(expoSpeechSpeak).not.toHaveBeenCalled();
        expect(encodedAudio.start).not.toHaveBeenCalled();
        expect(onTtsFailed).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'tts_failed', reason: 'kokoro_runtime_unavailable',
        }));
    });

    it('does not fall back to other TTS providers when daemon synthesis is cancelled', async () => {
        machineRpc.mockImplementationOnce(async request => {
            expect(request.method).toBe('daemon.voiceInference.tts.stream.start');
            await daemonStreamStartRpc(request.payload);
            return DaemonVoiceInferenceTtsStreamStartResponseSchema.parse({ ok: false,
                errorCode: 'cancelled', error: 'daemon_voice_inference_cancelled' });
        });
        const onTtsFailed = vi.fn();
        await expect(createLocalVoiceTtsController().speak(neuralRequest({ onTtsFailed }))).resolves.toBeUndefined();
        expect(daemonStreamStartRpc).toHaveBeenCalledOnce();
        expect(nativeSynthesize).not.toHaveBeenCalled();
        expect(expoSpeechSpeak).not.toHaveBeenCalled();
        expect(encodedAudio.start).not.toHaveBeenCalled();
        expect(onTtsFailed).not.toHaveBeenCalled();
    });
});

function neuralRequest(input: Readonly<{
    text?: string; packId?: string; voiceId?: string | null; execution?: 'device' | 'daemon';
    onSpeaking?: () => void; onTtsFailed?: import('./localVoiceTtsProviderControllers').LocalVoiceTtsRequest['onTtsFailed'];
}> = {}): import('./localVoiceTtsProviderControllers').LocalVoiceTtsRequest {
    const defaults = readLocalConversationVoiceSettings(voiceSettingsParse({ providerId: 'local_conversation' }));
    return {
        sessionId: 'session-1', text: input.text ?? 'hello from daemon', settings: { voice: storage.getState().settings.voice },
        tts: { ...defaults.tts, provider: 'local_neural', localNeural: { ...defaults.tts.localNeural,
            assetId: input.packId ?? 'kokoro-82m-v1.0-onnx-q8-wasm',
            voiceId: input.voiceId === undefined ? 'af_heart' : input.voiceId, speed: 1,
            execution: input.execution ?? 'daemon' } },
        networkTimeoutMs: 15_000, registerPlaybackStopper: () => () => {},
        onSpeaking: input.onSpeaking ?? (() => {}), ...(input.onTtsFailed ? { onTtsFailed: input.onTtsFailed } : {}),
    };
}
