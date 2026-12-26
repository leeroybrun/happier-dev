import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const homeSockets = vi.hoisted(() => new Set<Readonly<{ listeners(event: string): readonly ((value: unknown) => void)[] }>>());
vi.mock('socket.io-client', async importOriginal => {
    const boundary = await (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal);
    const dial = (...args: Parameters<typeof boundary.io>) => {
        const socket = boundary.io(...args);
        homeSockets.add(socket as never);
        return socket;
    };
    return { ...boundary, io: dial, default: dial } as unknown as typeof boundary;
});
vi.mock('expo-audio', async () => (await import('@/dev/testkit/mocks/expoAudio')).expoAudioModuleMock());
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ pathname: '/', params: {}, segments: [] }).module);
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({ Platform: { OS: 'web' } }));
vi.mock('@/voice/runtime/input/WebVadController', () => import('@/voice/runtime/input/WebVadController.web'));
vi.mock('@/voice/runtime/input/loadWebVad.web', () => ({
    loadWebVad: async () => ({
        assetBaseUrl: 'https://app.example/assets/voice-vad/',
        MicVAD: { new: async () => ({ start: async () => {}, pause: async () => {} }) },
    }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { createDeferred } from '@/dev/testkit';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { createOpenAiVoiceRuntimeEnvironment } from '@/dev/testkit/harness/openAiVoiceRuntime';
import '@/sync/syncEngine';
import type { Message } from '@happier-dev/session-core/messages';
import { composeExecutionRunWorkerUpdateV1 } from '@happier-dev/protocol/sessions/relations/workerUpdateV1';
import type { ComputerSelectedTargetResponseV1 } from '@happier-dev/protocol/computer/v1';
import type { MachineLiveStreamRelayEnvelopeV1 } from '@happier-dev/protocol/machines/peer/mediation/stream/v1';
import type { ComputerScreenStreamRequest } from '@/components/computer/ComputerScreenStreamScope';
import { createPlainSessionCurrentProjectionRecordFixture, createSessionFixture, createSessionListRenderableSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { setRouteAnchorSessionId } from '@/sync/domains/session/sessionSurfaceVisibility';
import { storage } from '@/sync/domains/state/storage';
import { useVoiceTargetStore } from '@/voice/runtime/voiceTargetStore';
import { t } from '@/text';
import { VoiceAnnouncer } from '@/components/voice/surface/VoiceAnnouncer';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { getVoiceContextSinkForSession } from '@/voice/context/getVoiceContextSinkForSession';
import { getVoiceSessionSnapshot } from '@/voice/session/voiceSessionStore';

import { openHostedVoiceCall, settleHostedVoiceEvents as settled } from './hostedVoiceCall.testkit';

const voiceRequest = vi.fn<(path: string, init?: RequestInit) => Response | undefined | Promise<Response | undefined>>();
const sessionRpc = vi.fn<(method: string, params: unknown) => unknown>();
let environment: Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>;

beforeEach(async () => {
    voiceRequest.mockReset();
    sessionRpc.mockReset();
    environment = await createOpenAiVoiceRuntimeEnvironment({ voiceRequest, sessionRpc });
    voiceRequest.mockImplementation(path => {
        if (path === '/v1/features' || path === '/v1/features/authenticated') {
            return Response.json({ features: { voice: { enabled: true, happierVoice: { enabled: true } } }, capabilities: {} });
        }
        if (path === '/v1/voice/token') return Response.json({ allowed: true, token: 'hosted-test-token',
            leaseId: 'hosted-test-lease', bindingNonce: 'hosted-test-binding', expiresAtMs: Date.now() + 55_000,
            endpointUrl: 'wss://hosted.example.test/v1/realtime', reservedSeconds: 55, purpose: 'conversation' });
        if (path === '/v1/voice/session/complete' || path === '/v1/voice/session/release') return Response.json({ ok: true });
    });
});
afterEach(async () => { await environment?.dispose(); });

/** One connected call: the provider socket and the speaker are the only test-owned parts. */
async function withCall(run: (call: Awaited<ReturnType<typeof openHostedVoiceCall>>) => Promise<void>): Promise<void> {
    const call = await openHostedVoiceCall(environment);
    try { await run(call); } finally { await call.close(); }
}

const SESSION_ID = 'voice-history-openai-composed';

/** The open Computer viewer of one shared display; its live frames and the canvas are the only test-owned parts. */
async function openSharedViewer(call: { signal: AbortSignal }) {
    const [{ useMachineComputerVoiceShare }, { ActiveComputerWatch }, { installVoicePictureCanvas }, { captureActiveServerAccountScopeLifetime },
        { getRegisteredVoiceVisualFeature, getVoiceSessionAttemptId }] = await Promise.all([
        import('@/components/computer/useMachineComputerVoiceShare'), import('@/components/computer/ComputerWatchRuntime'),
        import('@/dev/testkit/harness/voicePictureCanvas'), import('@/sync/domains/scope/activeServerAccountScope'),
        import('@/voice/session/voiceSessionStore'),
    ]);
    const raster = await installVoicePictureCanvas();
    const feature = await getRegisteredVoiceVisualFeature(getVoiceSessionAttemptId());
    const accountLifetime = captureActiveServerAccountScopeLifetime();
    if (!feature?.available || !accountLifetime) throw new Error('Expected the mounted visual attempt');
    const { serverId, accountId } = accountLifetime.scope;
    const target = { kind: 'display', displayId: 'main' } as const;
    const binding = await feature.reviewComputerShare({ source: { machineId: 'machine', provider: 'cua', target }, access: 'see',
        processingDestination: 'Happier Voice' }, { sourceId: 'screen', accountLifetime, signal: call.signal }).share();
    if (!('marks' in binding)) throw new Error('Expected the shared display');
    const deliveries = new Set<(envelope: MachineLiveStreamRelayEnvelopeV1) => void>();
    const admissions: string[] = [];
    const scope = { serverId, machineId: 'machine', source: { kind: 'machine-person', personId: accountId } } as const;
    const streamInput: ComputerScreenStreamRequest = {
        scope, machineId: 'machine', serverId, accountLifetime, sourceId: 'screen', machineName: 'Machine', onStatusChange() {},
        transport: {
            resolveSocket: async () => ({ scopeUserId: accountId, machineId: 'machine', viewerId: accountId, socketId: 'viewer',
                onSocketIdChange: () => () => {}, sendEnvelope() {},
                onEnvelope(listener) { deliveries.add(listener); return () => { deliveries.delete(listener); }; },
                disconnect: async () => {},
            }),
            openRelay: async ({ streamId }) => { admissions.push(streamId); return { ok: true, streamId }; },
        },
    };
    const selection = { sourceId: 'screen', selectedTarget: target, provider: 'cua', access: 'see', consentGranted: true } as unknown as ComputerSelectedTargetResponseV1;
    function Viewer() {
        useMachineComputerVoiceShare({ feature: feature as Extract<typeof feature, { available: true }>, scope, accountLifetime: accountLifetime!, selection, streamInput,
            execute: async () => { throw new Error('No Computer Action belongs to this journey'); } });
        return null;
    }
    const screen = await renderScreen(React.createElement(React.Fragment, null,
        React.createElement(ActiveComputerWatch, { feature }), React.createElement(Viewer)));
    let sequence = 0;
    return {
        feature, binding, raster, screen,
        watching: () => admissions.length,
        async show(uri: string) {
            const base64 = uri.split(',')[1]!;
            sequence += 1;
            await act(async () => {
                for (const listener of [...deliveries]) listener({ v: 1, sourceMachineId: 'machine', targetMachineId: 'machine', viewerSocketId: 'viewer',
                    message: { kind: 'frame', frame: { v: 1, streamId: admissions.at(-1)!, sequence, timestampMs: sequence, payloadKind: 'image_keyframe',
                        payloadEncoding: 'binary_base64', payloadBase64: base64, payloadSizeBytes: Buffer.from(base64, 'base64').length } } });
            });
        },
    };
}

describe('a watch started by speaking', () => {
    it('says once that the part the person marked changed', async () => {
        const share = new AbortController();
        await withCall(async call => {
            const { settings } = storage.getState();
            storage.setState({ settings: { ...settings, voice: {
                ...settings.voice, visual: { ...settings.voice.visual, observationMode: 'live_watch' },
            } } });
            // The marked picture itself also goes to Voice with the person's words.
            const reports = () => call.spokenTexts().filter(text => text?.includes(t('voicePresence.heldPicture.changed')));
            const region = { target: { kind: 'marked_region' } };
            expect(await call.askFor('Tell me when this changes', 'startVoiceWatch', region)).toMatchObject({ ok: false, errorCode: 'voice_watch_share_required' });
            call.beginReply('no_share');
            call.endReply('no_share');
            const viewer = await openSharedViewer(share);
            try {
                const picture = { id: 'held', image: { width: 3, height: 3, scale: 1 }, uri: viewer.raster.uri };
                viewer.binding.marks.present(picture);
                viewer.binding.marks.update(picture, 'person', [{ id: 'marked', kind: 'rectangle', color: 'red', size: 's',
                    rect: { x: 1, y: 1, width: 1, height: 1 } }]);
                expect(await call.askFor('Tell me when this changes', 'startVoiceWatch', region)).toMatchObject({ status: 'completed' });
                call.beginReply('confirmed');
                call.endReply('confirmed');
                await vi.waitFor(() => expect(viewer.watching()).toBe(1));
                const decode = vi.spyOn(globalThis, 'createImageBitmap');
                await viewer.show(viewer.raster.uri);
                await vi.waitFor(() => expect(decode).toHaveBeenCalled());
                await settled();
                expect(reports()).toEqual([]);

                await viewer.show(viewer.raster.picture('#00ff00'));
                await vi.waitFor(() => expect(reports()).toHaveLength(1));
                expect(viewer.feature.regionWatch.read(viewer.binding)).toMatchObject({ status: 'changed' });
                expect(viewer.feature.regionWatch.readStream(viewer.binding)).toBeNull();
                // Voice says it, so the screen reader is not told a second time.
                expect(viewer.screen.getTextContent()).not.toContain(t('voicePresence.heldPicture.changed'));
                await viewer.show(viewer.raster.uri);
                call.beginReply('report');
                call.endReply('report', [{ type: 'function_call', call_id: 'again', name: 'startVoiceWatch', arguments: JSON.stringify(region) }]);
                await settled();
                expect(reports()).toHaveLength(1);
                // The watch ended, nobody asked for another one, and so no request waits for the person either.
                const again = () => call.sent().find(event => event.item?.call_id === 'again')?.item.output;
                await vi.waitFor(() => expect(again()).toBeDefined());
                expect(JSON.parse(again())).toMatchObject({ ok: false, errorCode: 'voice_tool_requires_user_input' });
            } finally {
                share.abort();
                await viewer.screen.unmount();
            }
        });
    });

    it.each(['once', 'continuous'] as const)('watches the whole shared picture in %s mode', async mode => {
        const share = new AbortController();
        await withCall(async call => {
            const reports = () => call.spokenTexts().filter(text => text?.includes(t('voicePresence.heldPicture.changed')));
            const viewer = await openSharedViewer(share);
            try {
                const words = mode === 'once' ? 'Tell me when the number of boxes changes' : 'Keep telling me what changes';
                expect(await call.askFor(words, 'startVoiceWatch', { target: { kind: 'marked_region', mode } }))
                    .toMatchObject({ status: 'completed' });
                call.beginReply('confirmed');
                call.endReply('confirmed');
                await vi.waitFor(() => expect(viewer.watching()).toBe(1));
                const decode = vi.spyOn(globalThis, 'createImageBitmap');
                const before = call.replyRequests();
                await viewer.show(viewer.raster.uri);
                await vi.waitFor(() => expect(decode).toHaveBeenCalled());
                await settled();
                expect(reports()).toEqual([]);
                expect(call.replyRequests()).toBe(before);
                await viewer.show(viewer.raster.picture('#00ff00'));
                await vi.waitFor(() => expect(reports()).toHaveLength(1));
                if (mode === 'continuous') {
                    expect(viewer.feature.regionWatch.read(viewer.binding)).toMatchObject({ status: 'watching' });
                    call.beginReply('first_change');
                    call.endReply('first_change');
                    await viewer.show(viewer.raster.uri);
                    await vi.waitFor(() => expect(reports()).toHaveLength(2));
                    viewer.feature.stopWatching(viewer.binding);
                    expect(viewer.feature.regionWatch.read(viewer.binding)).toMatchObject({ status: 'stopped' });
                } else {
                    expect(viewer.feature.regionWatch.read(viewer.binding)).toMatchObject({ status: 'changed' });
                }
                expect(viewer.feature.regionWatch.readStream(viewer.binding)).toBeNull();
            } finally {
                share.abort();
                await viewer.screen.unmount();
            }
        });
    });

    it.each(['before', 'after'] as const)('stops a region watch without a failed answer when the words arrive %s speech stops', async timing => {
        const share = new AbortController();
        await withCall(async call => {
            const viewer = await openSharedViewer(share);
            try {
                expect(await call.askFor('Keep telling me what changes', 'startVoiceWatch',
                    { target: { kind: 'marked_region', mode: 'continuous' } })).toMatchObject({ status: 'completed' });
                call.beginReply('confirmed');
                call.endReply('confirmed');
                await vi.waitFor(() => expect(viewer.watching()).toBe(1));
                await settled();
                const before = call.replyRequests();
                const stopSpeech = () => call.emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'stop' });
                call.emit({ type: 'input_audio_buffer.speech_started', item_id: 'stop' });
                call.emit({ type: 'input_audio_buffer.committed', item_id: 'stop' });
                if (timing === 'after') {
                    stopSpeech();
                    await vi.waitFor(() => expect(call.replyRequests()).toBe(before + 1));
                    call.beginReply('stop_watching');
                }
                call.emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'stop', transcript: 'Stop watching.' });
                if (timing === 'before') stopSpeech();
                await vi.waitFor(() => expect(viewer.feature.regionWatch.read(viewer.binding)).toMatchObject({ status: 'stopped' }));
                if (timing === 'after') {
                    call.emit({ type: 'response.done', response: { id: 'stop_watching', status: 'failed', output: [] } });
                }
                await settled();
                expect(call.replyRequests()).toBe(before + (timing === 'after' ? 1 : 0));
                expect(call.forcedWords()).toEqual([]);
            } finally {
                share.abort();
                await viewer.screen.unmount();
            }
        });
    });

    it('says aloud, once, that a reply failed after the last tool step', async () => {
        const failure = t('settingsVoice.local.machineErrors.voice_response_incomplete');
        await withCall(async call => {
            const said = () => call.sent().filter(event => event.item?.type === 'force_message' && event.item.content[0].text === failure);
            const failReply = (id: string) => {
                call.beginReply(id);
                call.emit({ type: 'response.done', response: { id, status: 'failed', output: [] } });
            };
            expect(await call.askFor('Tell me when this changes', 'startVoiceWatch', { target: { kind: 'marked_region' } })).toMatchObject({ ok: false });
            failReply('after_the_tool');
            await vi.waitFor(() => expect(said()).toHaveLength(1));
            // The voice service refuses that sentence too: nothing goes round, and the call goes on.
            failReply('the_sentence');
            await settled();
            expect(said()).toHaveLength(1);
            expect(getVoiceSessionSnapshot().status).toBe('connected');
        });
    });

    it('says aloud, once, that the reply to a question failed, unless some of it was heard', async () => {
        const failure = t('settingsVoice.local.machineErrors.voice_response_incomplete');
        await withCall(async call => {
            const said = () => call.sent().filter(event => event.item?.type === 'force_message' && event.item.content[0].text === failure);
            const ask = async (id: string, heard: boolean) => {
                const replies = call.replyRequests();
                call.emit({ type: 'input_audio_buffer.speech_started', item_id: id });
                call.emit({ type: 'input_audio_buffer.speech_stopped', item_id: id });
                call.emit({ type: 'input_audio_buffer.committed', item_id: id });
                call.emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript: 'What is open?' });
                await vi.waitFor(() => expect(call.replyRequests()).toBe(replies + 1));
                call.beginReply(id);
                if (heard) call.playReply(id);
                await settled();
                call.emit({ type: 'response.done', response: { id, status: heard ? 'incomplete' : 'failed', output: [] } });
                await settled();
            };
            await ask('empty', false);
            await vi.waitFor(() => expect(said()).toHaveLength(1));
            call.beginReply('the_sentence');
            call.emit({ type: 'response.done', response: { id: 'the_sentence', status: 'failed', output: [] } });
            await settled();
            expect(said()).toHaveLength(1);
            await ask('cut_short', true);
            expect(said()).toHaveLength(1);
        });
    });

    it.each([
        ['succeeded', 'voicePresence.runWatch.finished'],
        ['cancelled', 'voicePresence.runWatch.cancelled'],
        ['failed', 'voicePresence.runWatch.failed'],
    ] as const)('says once how the Run ended (%s)', async (outcome, sentence) => {
        const run = { runId: 'run_docs', callId: 'call_docs', sidechainId: 'side_docs', intent: 'delegate',
            backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', startedAtMs: 1 };
        let finish = (_status: typeof outcome) => {};
        const finished = new Promise<typeof outcome>(resolve => { finish = resolve; });
        sessionRpc.mockImplementation(async (method, params) => {
            if (!method.startsWith(`${SESSION_ID}:execution.run.`)) return undefined;
            if ((params as { runId?: string }).runId !== run.runId) {
                return { ok: false, error: 'execution_run_not_found', errorCode: 'execution_run_not_found' };
            }
            if (method.endsWith('.get')) return { run: { ...run, status: 'running' } };
            const status = await finished;
            return { ok: true, status, result: { run: { ...run, status, finishedAtMs: 2 } } };
        });
        await withCall(async call => {
            expect(await call.askFor('Tell me when that other Run is done', 'startVoiceWatch',
                { target: { kind: 'run', runId: 'run_unknown', sessionId: SESSION_ID } })).toMatchObject({ ok: false, errorCode: 'execution_run_not_found' });
            call.beginReply('refused');
            call.endReply('refused');
            const started = await call.askFor('Tell me when that Run is done', 'startVoiceWatch',
                { target: { kind: 'run', runId: run.runId, sessionId: SESSION_ID } });
            expect(started).toMatchObject({ status: 'completed' });

            const announcer = await renderScreen(React.createElement(VoiceAnnouncer));
            call.beginReply('confirmed');
            call.playReply('confirmed');
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
            // The Session answers something else while its Run goes on.
            await sessionAnswers(SESSION_ID, 'The title is changed.');
            finish(outcome);
            await settled();
            // Then it hears the Run ended, answers that and finishes too: the same thing, told by the watch.
            await sessionHears(SESSION_ID, { kind: 'agent-event', id: 'run-report', createdAt: Date.now(), event: { type: 'worker-update',
                update: composeExecutionRunWorkerUpdateV1({ runId: run.runId, sessionId: SESSION_ID, status: outcome, canInspect: false }) } });
            await sessionAnswers(SESSION_ID, 'The Run ended.');
            call.endReply('confirmed');
            for (const source of call.speaker.sources) source.onended?.();
            call.beginReply('title');
            call.endReply('title');
            await vi.waitFor(() => expect(call.spokenTexts()).toContainEqual(expect.stringContaining(t(sentence))));
            expect(call.spokenTexts()).toEqual(expect.arrayContaining([expect.stringContaining('The title is changed.')]));
            expect(call.spokenTexts().join()).not.toContain('The Run ended.');
            const told = call.spokenTexts().length;

            call.beginReply('report');
            call.endReply('report');
            await settled();
            expect(call.spokenTexts()).toHaveLength(told);
            // Voice says it, so the screen reader is not told a second time.
            expect(announcer.getTextContent()).not.toContain(t(sentence));
            await announcer.unmount();
        });
    });
});

describe('the Session of a watched Run', () => {
    it.each([{ working: false }, { working: true }])('is not reported again when it only answers the end of the Run, unless it worked itself: $working', async ({ working }) => {
        const run = { runId: 'run_quiet', callId: 'call_quiet', sidechainId: 'side_quiet', intent: 'delegate',
            backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', startedAtMs: 1 };
        let finish = () => {};
        const finished = new Promise<void>(resolve => { finish = resolve; });
        sessionRpc.mockImplementation(async (method, params) => {
            if (!method.startsWith(`${SESSION_ID}:execution.run.`) || (params as { runId?: string }).runId !== run.runId) return undefined;
            if (method.endsWith('.get')) return { run: { ...run, status: 'running' } };
            await finished;
            return { ok: true, status: 'succeeded', result: { run: { ...run, status: 'succeeded', finishedAtMs: 2 } } };
        });
        await withCall(async call => {
            const { voiceHooks } = await import('@/voice/context/voiceHooks');
            const address = { serverId: environment.accountConnection.home.id, sessionId: SESSION_ID };
            const latestTurnStatus = (working ? 'in_progress' : 'completed') as never;
            const metadata = { path: '/work', host: 'work.test' };
            environment.sessionHttp.replaceSession(SESSION_ID, { ...createPlainSessionCurrentProjectionRecordFixture({ id: SESSION_ID, active: true,
                activeAt: Date.now(), metadata }), latestTurnStatus });
            storage.getState().applySessions([createSessionFixture({ id: SESSION_ID, serverId: address.serverId, active: true,
                encryptionMode: 'plain', metadata, latestTurnStatus })]);
            expect(await call.askFor('Tell me when that Run is done', 'startVoiceWatch',
                { target: { kind: 'run', runId: run.runId, sessionId: SESSION_ID } })).toMatchObject({ status: 'completed' });
            call.beginReply('confirmed');
            call.endReply('confirmed');
            finish();
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual([expect.stringContaining(t('voicePresence.runWatch.finished'))]));
            call.beginReply('report');
            call.endReply('report');
            // Nobody has this Session open, so Sync only says that a turn ended there.
            useVoiceTargetStore.getState().setPrimaryActionSessionAddress(address);
            voiceHooks.onReady(address, []);
            await settled();
            if (working) return void await vi.waitFor(() => expect(call.spokenTexts()).toHaveLength(2));
            expect(call.spokenTexts()).toHaveLength(1);
            // The next turn that ends there is other work.
            voiceHooks.onReady(address, []);
            await settled();
            expect(call.spokenTexts()).toHaveLength(2);
        });
    });
});

async function sessionHears(sessionId: string, message: Message) {
    const { voiceHooks } = await import('@/voice/context/voiceHooks');
    voiceHooks.onMessages({ serverId: environment.accountConnection.home.id, sessionId }, [message]);
}

/** The Session writes an answer and ends its turn, as Sync reports it. */
async function sessionAnswers(sessionId: string, text: string) {
    const { voiceHooks } = await import('@/voice/context/voiceHooks');
    const address = { serverId: environment.accountConnection.home.id, sessionId };
    useVoiceTargetStore.getState().setPrimaryActionSessionAddress(address);
    const answer = [{ kind: 'agent-text', id: text, localId: null, text, createdAt: Date.now() }] as never;
    voiceHooks.onMessages(address, answer);
    voiceHooks.onReady(address, answer);
    await settled();
}

describe('a Session watched by speaking', () => {
    const sessionId = 'blue-notes';
    const metadata = { path: '/notes', host: 'notes.test', summary: { text: 'Blue notes', updatedAt: 1 } };
    let status: string;
    const setStatus = (next: string) => {
        status = next;
        environment.sessionHttp.replaceSession(sessionId, { ...createPlainSessionCurrentProjectionRecordFixture({ id: sessionId, active: true,
            activeAt: Date.now(), metadata }), latestTurnStatus: next as never, pendingCount: 0, pendingPermissionRequestCount: 0,
            pendingUserActionRequestCount: 0 });
    };
    /** The Home pushes the end of the turn. */
    const endTurn = (next: string) => {
        setStatus(next);
        for (const socket of homeSockets) for (const listener of socket.listeners('update')) listener({ id: `ended-${next}`, seq: 2, createdAt: 2, body: {
            t: 'update-session', id: sessionId, latestTurnStatus: next, pendingCount: 0, pendingPermissionRequestCount: 0, pendingUserActionRequestCount: 0,
        } });
    };
    const watch = { target: { kind: 'session', sessionId } };

    beforeEach(() => {
        setStatus('in_progress');
        storage.getState().applySessions([createSessionFixture({ id: sessionId, serverId: environment.accountConnection.home.id, active: true,
            encryptionMode: 'plain', metadata, latestTurnStatus: 'in_progress' as never })]);
        const answer = voiceRequest.getMockImplementation()!;
        voiceRequest.mockImplementation(path => path === `/v1/sessions/${sessionId}/messages`
            ? Response.json({ messages: [], hasMore: false, activity: { latestTurnStatus: status, pendingCount: 0, pendingBlockedCount: 0,
                pendingBlockedNoEffectCount: 0, pendingPermissionRequestCount: 0, pendingUserActionRequestCount: 0 } })
            : answer(path));
    });

    it.each([
        ['completed', 'voicePresence.sessionWatch.finished'],
        ['cancelled', 'voicePresence.sessionWatch.cancelled'],
        ['failed', 'voicePresence.sessionWatch.failed'],
    ] as const)('says once, at the end, how its work ended (%s)', async (outcome, sentence) => {
        await withCall(async call => {
            expect(await call.askFor('Tell me when Green notes is done', 'startVoiceWatch', { target: { kind: 'session', sessionId: 'unknown' } }))
                .toMatchObject({ ok: false, errorCode: 'session_not_found' });
            call.beginReply('refused');
            call.endReply('refused');
            expect(await call.askFor('Tell me when Blue notes is done', 'startVoiceWatch', watch)).toMatchObject({ ok: true, status: 'completed' });
            call.beginReply('confirmed');
            call.endReply('confirmed');
            await sessionAnswers(sessionId, 'I will wait for the first check.');
            expect(call.spokenTexts()).toEqual([]);

            await vi.waitFor(() => {
                endTurn(outcome);
                expect(call.spokenTexts()).toEqual([expect.stringContaining(t(sentence, { name: 'Blue notes' }))]);
            }, { timeout: 5_000 });
            call.beginReply('report');
            call.endReply('report');
            await sessionAnswers(sessionId, 'All checks are written down.');
            expect(call.spokenTexts()).toHaveLength(1);

            // The next question starts new work, which the general notice reports again.
            await sessionHears(sessionId, { kind: 'user-text', id: 'next', localId: null, text: 'And the second list?', createdAt: Date.now() });
            await sessionAnswers(sessionId, 'The second list is ready.');
            expect(call.spokenTexts()).toHaveLength(2);
        });
    });

    it('says once by itself that a turn failed there, and why, when nobody watches it', async () => {
        await withCall(async call => {
            const { sync } = await import('@/sync/syncEngine');
            const { handleUpdate } = sync as unknown as { handleUpdate(update: unknown): Promise<void> };
            let pushes = 0;
            /** The Home pushes the state of the turn to the App's own Sync. */
            const pushTurn = async (latestTurnStatus: string, facts: Readonly<Record<string, unknown>> = {}) => {
                pushes += 1;
                await handleUpdate({ id: `turn-${pushes}`, seq: 1 + pushes, createdAt: 1 + pushes,
                    body: { t: 'update-session', id: sessionId, latestTurnStatus, ...facts } });
                await settled();
            };
            await call.askFor('Which Sessions are there?', 'listSessions', {});
            call.beginReply('listed');
            call.endReply('listed');
            const failed = { lastRuntimeIssue: { v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit', source: 'usage_limit', occurredAt: 2 } };
            // A turn the person stopped is no failure.
            await pushTurn('cancelled');
            expect(call.spokenTexts()).toEqual([]);

            await pushTurn('in_progress');
            await pushTurn('failed', failed);
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual([expect.stringMatching(/usage_limit/)]));
            expect(call.spokenTexts()[0]).toContain(t('voicePresence.sessionWatch.failed', { name: 'Blue notes' }));
            call.beginReply('report');
            call.endReply('report');
            // The Home says the same again, for instance with a later change of the Session.
            await pushTurn('failed', failed);
            expect(call.spokenTexts()).toHaveLength(1);

            const { settings } = storage.getState();
            storage.setState({ settings: { ...settings, voice: { ...settings.voice, ui: { ...settings.voice.ui,
                updates: { ...settings.voice.ui.updates, activeSession: 'none', otherSessions: 'none' } } } } });
            await pushTurn('in_progress');
            await pushTurn('failed', failed);
            expect(call.spokenTexts()).toHaveLength(1);
        });
    });

    it('sends no message and starts no Session or Run in a reply nobody asked for, also after a look-up', async () => {
        await withCall(async call => {
            const message = { sessionId: SESSION_ID, message: 'Check the list' };
            const replyCalls = async (id: string, name: string, args: unknown): Promise<Record<string, any>> => {
                call.beginReply(id);
                call.endReply(id, [{ type: 'function_call', call_id: `${id}_call`, name, arguments: JSON.stringify(args) }]);
                const output = () => call.sent().find(event => event.item?.call_id === `${id}_call`)?.item.output;
                await vi.waitFor(() => expect(output()).toBeDefined());
                return JSON.parse(output());
            };
            // This Home takes no message, so one that Voice may send ends as "not sent" there.
            const tried = { ok: false, errorCode: 'target_unavailable' };
            // Asked for, but Voice looks something up first: the next reply still belongs to the person's words.
            expect(await call.askFor('Tell it to check the list', 'listSessions', {})).toMatchObject({ ok: true });
            expect(await replyCalls('looked_up', 'sendSessionMessage', message)).toMatchObject(tried);
            call.beginReply('sent');
            call.endReply('sent');
            await settled();

            // The Session answers by itself, and the App has Voice say so.
            await sessionAnswers(SESSION_ID, 'The list is checked.');
            await vi.waitFor(() => expect(call.spokenTexts()).toContainEqual(expect.stringContaining('The list is checked.')));
            expect(await replyCalls('report', 'listSessions', {})).toMatchObject({ ok: true });
            const refused = { ok: false, errorCode: 'voice_tool_requires_user_input', details: { nextStep: expect.stringContaining('Shall I') } };
            expect(await replyCalls('unasked', 'sendSessionMessage', message)).toMatchObject(refused);
            expect(await replyCalls('unasked_start', 'spawnSession', { initialInput: { text: 'Check the list' } })).toMatchObject(refused);
            expect(await replyCalls('unasked_run', 'startDelegate', { backendTargetKeys: ['agent:codex'], instructions: 'Check the list' })).toMatchObject(refused);
            call.beginReply('shall_i');
            call.endReply('shall_i');
            await settled();

            expect(await call.askFor('Yes', 'sendSessionMessage', message)).toMatchObject(tried);
        });
    });

    it.each([
        { ends: 'before', shared: true }, { ends: 'after', shared: true }, { ends: 'after', shared: false },
    ] as const)('says no end of a turn whose answer Voice was given to tell (turn ends $ends the answer, answers shared: $shared)', async ({ ends, shared }) => {
        const [{ createExternalActionAccountHttpBoundary }, { createMachineReadBatchResponseFixture }, { actionSpecToActionDefinitionV1 }, { getActionSpec },
            { getActiveServerSnapshot }, { voiceHooks }] = await Promise.all([
            import('@/dev/testkit/harness/externalActionAccountHttpBoundary'), import('@/dev/testkit/fixtures/machineFixtures'),
            import('@happier-dev/protocol/actions/actionCatalog'), import('@happier-dev/protocol/actions/actionSpecs'),
            import('@/sync/domains/server/serverRuntime'), import('@/voice/context/voiceHooks'),
        ]);
        await environment.dispose();
        environment = await createOpenAiVoiceRuntimeEnvironment({ voiceRequest, sessionRpc, serverIdentityId: 'srv_watch' });
        const accountId = 'openai-composed-account';
        const { serverId, serverUrl } = getActiveServerSnapshot();
        const address = { serverId, sessionId };
        /** The Home says that a turn ended there; nobody has the Session open. */
        const turnEnds = () => {
            storage.getState().applySessions([{ ...storage.getState().sessions[sessionId]!, latestTurnStatus: 'completed' }]);
            voiceHooks.onReady(address, []);
        };
        const onMachine = { ...metadata, machineId: 'm1' };
        environment.sessionHttp.replaceSession(sessionId, { ...createPlainSessionCurrentProjectionRecordFixture({ id: sessionId, active: true,
            activeAt: Date.now(), metadata: onMachine }), latestTurnStatus: 'in_progress' });
        storage.getState().applySessions([createSessionFixture({ id: sessionId, serverId, active: true, presence: 'online', encryptionMode: 'plain',
            metadata: onMachine, latestTurnStatus: 'in_progress' })]);
        const answer = createDeferred<void>();
        const boundaries = await Promise.all((['action.spec.get', 'session.message.send'] as const).map(actionId =>
            createExternalActionAccountHttpBoundary({ serverUrl, serverIdentityId: 'srv_watch', accountId, machineId: 'm1', tokenEpoch: 0, actionId,
                execute: async () => {
                    if (actionId === 'action.spec.get') return { actionSpec: actionSpecToActionDefinitionV1(getActionSpec('session.message.send'),
                        { surface: 'voice', includeOutputSchema: true }) };
                    await answer.promise;
                    if (ends === 'before') turnEnds();
                    return { status: 'replied', localId: 'told', outcome: { kind: 'answer', text: 'All green',
                        messageRef: { kind: 'session', session: { serverId: 'srv_watch', sessionId }, messageId: 'answer' } } };
                } })));
        const others = voiceRequest.getMockImplementation()!;
        voiceRequest.mockImplementation(async (path, init) => {
            for (const boundary of boundaries) {
                const machine = { ...boundary.machine, operationProtocolCapabilitiesRevision: 1,
                    operationProtocolCapabilities: { sessionMessageReply: { protocolVersions: [1] } } };
                if (path === '/v1/machines') return Response.json([machine]);
                if (path === '/v1/machines/read-batch') return createMachineReadBatchResponseFixture(init?.body, id => id === machine.id ? machine : null);
                const answer = await boundary.handle(new URL(path, serverUrl), init);
                if (answer) return answer;
            }
            return await others(path, init);
        });
        await withCall(async call => {
            const { settings } = storage.getState();
            storage.setState({ settings: { ...settings, voice: { ...settings.voice, privacy: { ...settings.voice.privacy, shareRecentMessages: shared } } } });
            useVoiceTargetStore.getState().setPrimaryActionSessionAddress(address);
            const finishes = () => call.spokenTexts().filter(text => text?.includes('finished working')).length;
            const reply = call.askFor('Tell it to run the tests and tell me what it says', 'sendSessionMessage',
                { sessionId, message: 'Run the tests', reply: 'wait' });
            void reply.catch(() => {});
            await vi.waitFor(() => expect(call.sent().some(event => event.item?.type === 'force_message'
                && event.item.content[0].text === t('voiceSurface.sessionReplyAwaited'))).toBe(true));
            call.beginReply('waiting_for_the_session');
            call.endReply('waiting_for_the_session');
            await settled();
            const requests = call.replyRequests();
            expect(finishes()).toBe(0);
            answer.resolve();
            const told = await reply;
            expect(told).toMatchObject({ status: 'replied', outcome: { kind: 'answer' } });
            if (shared) expect(told.outcome.text).toBe('All green');
            else expect(told.outcome).not.toHaveProperty('text');
            await vi.waitFor(() => expect(call.replyRequests()).toBe(requests + 1));
            call.beginReply('told');
            call.playReply('told');
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
            call.endReply('told', [{ type: 'message', role: 'assistant', content: [{ type: 'audio', transcript: shared ? 'All green' : 'There is an answer' }] }]);
            await settled();
            for (const source of call.speaker.sources) source.onended?.();
            await settled();
            if (ends === 'after') turnEnds();
            await settled();
            expect(finishes()).toBe(shared ? 0 : 1);
            if (!shared) {
                call.beginReply('finished');
                call.endReply('finished');
            }
            // The closed Session does other work without Voice waiting on an answer.
            storage.getState().applySessions([{ ...storage.getState().sessions[sessionId]!, latestTurnStatus: 'in_progress' }]);
            turnEnds();
            await vi.waitFor(() => expect(finishes()).toBe(shared ? 1 : 2));
        });
    });

    it('stays silent about it after Stop watching', async () => {
        await withCall(async call => {
            expect(await call.askFor('Tell me when Blue notes is done', 'startVoiceWatch', watch)).toMatchObject({ ok: true });
            call.beginReply('confirmed');
            call.endReply('confirmed');
            const { getRegisteredVoiceVisualFeature } = await import('@/voice/session/voiceSessionStore');
            const feature = await getRegisteredVoiceVisualFeature();
            if (!feature?.available) throw new Error('Expected the mounted visual attempt');
            feature.stopWatching();
            endTurn('completed');
            await sessionAnswers(sessionId, 'All checks are written down.');
            expect(call.spokenTexts()).toEqual([]);
        });
    });

    it('leaves the name out when Session names are not shared with Voice', async () => {
        await withCall(async call => {
            const { settings } = storage.getState();
            storage.setState({ settings: { ...settings, voice: { ...settings.voice, privacy: { ...settings.voice.privacy, shareSessionSummary: false } } } });
            expect(await call.askFor('Tell me when that Session is done', 'startVoiceWatch', watch)).toMatchObject({ ok: true });
            call.beginReply('confirmed');
            call.endReply('confirmed');
            await vi.waitFor(() => { endTurn('completed'); expect(call.spokenTexts()).toHaveLength(1); }, { timeout: 5_000 });
            expect(call.spokenTexts()[0]).toContain(t('voicePresence.sessionWatch.unnamed'));
            expect(call.spokenTexts()[0]).not.toContain('Blue notes');
        });
    });
});

describe('a result that still waits to be said', () => {
    it('is not said after the person says Stop watching', async () => {
        const run = { runId: 'run_docs', callId: 'call_docs', sidechainId: 'side_docs', intent: 'delegate',
            backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
            permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', startedAtMs: 1 };
        let finish = () => {};
        const finished = new Promise<void>(resolve => { finish = resolve; });
        sessionRpc.mockImplementation(async method => {
            if (!method.startsWith(`${SESSION_ID}:execution.run.`)) return undefined;
            if (method.endsWith('.get')) return { run: { ...run, status: 'running' } };
            await finished;
            return { ok: true, status: 'succeeded', result: { run: { ...run, status: 'succeeded', finishedAtMs: 2 } } };
        });
        await withCall(async call => {
            expect(await call.askFor('Tell me when that Run is done', 'startVoiceWatch',
                { target: { kind: 'run', runId: run.runId, sessionId: SESSION_ID } })).toMatchObject({ status: 'completed' });
            call.beginReply('confirmed');
            call.endReply('confirmed');
            await settled();
            const { getRegisteredVoiceVisualFeature } = await import('@/voice/session/voiceSessionStore');
            const feature = await getRegisteredVoiceVisualFeature();
            if (!feature?.available) throw new Error('Expected the mounted visual attempt');

            const before = call.replyRequests();
            call.emit({ type: 'input_audio_buffer.speech_started', item_id: 'stop' });
            await new Promise(resolve => setTimeout(resolve, 200));
            finish();
            await vi.waitFor(() => expect(feature.runWatch.read()?.status).toBe('finished'));
            call.emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'stop' });
            call.emit({ type: 'input_audio_buffer.committed', item_id: 'stop' });
            await vi.waitFor(() => expect(call.replyRequests()).toBe(before + 1));
            call.beginReply('stop_watching');
            call.emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'stop', transcript: 'Stop watching' });
            await settled();
            call.endReply('stop_watching');
            await settled();
            expect(call.spokenTexts()).toEqual([]);
        });
    });
});

describe('a call before the person speaks', () => {
    const question = 'Should I open the blue folder?';
    const requests = { 'open-folder': { kind: 'user_action' as const, tool: 'AskUserQuestion', createdAt: 1,
        arguments: { questions: [{ question, options: [{ label: 'Yes' }, { label: 'No' }] }] } } };
    const prepareSession = (agentState: { requests: typeof requests } | null) => {
        const serverId = environment.accountConnection.home.id;
        const session = createSessionFixture({ id: 'blue-folder', serverId, active: true, encryptionMode: 'plain',
            metadata: { path: '/notes', host: 'notes.test' }, agentState });
        environment.sessionHttp.replaceSession(session.id, {
            ...createPlainSessionCurrentProjectionRecordFixture({ id: session.id, active: true, metadata: session.metadata }),
            agentState: agentState ? JSON.stringify(agentState) : null,
        });
        return session;
    };

    beforeEach(async () => {
        const { voice } = storage.getState().settings;
        await environment.configureVoice({ ...voice, canApproveRequests: true,
            privacy: { ...voice.privacy, sharePermissionRequests: true, shareToolNames: true, shareToolArgs: true,
                shareRecentMessages: true },
            ui: { ...voice.ui, updates: { ...voice.ui.updates, activeSession: 'snippets' } },
        });
    });

    it.each(['same', 'replaced', 'unattended'])('reads a new question once and accepts only its spoken answer (%s)', async scenario => {
        const session = prepareSession(null);
        storage.getState().applySessions([session]);
        const { sync } = await import('@/sync/syncEngine');
        const { handleUpdate } = sync as unknown as { handleUpdate(update: unknown): Promise<void> };
        await sync.ensureSessionVisibleForMessageRoute(session.id, { forceRefresh: true, hydrateMessages: false });
        const { RPC_METHODS } = await import('@happier-dev/protocol/rpc/methods');
        const answerMethod = `${session.id}:${RPC_METHODS.SESSION_USER_ACTION_ANSWER}`;
        sessionRpc.mockImplementation(method => method === answerMethod ? { ok: true } : undefined);
        await withCall(async call => {
            useVoiceTargetStore.getState().setPrimaryActionSessionAddress({ serverId: environment.accountConnection.home.id, sessionId: session.id });
            const appeared = { 'open-folder': { ...requests['open-folder'], createdAt: Date.now() + 1 } };
            const pushQuestion = async (version: number, open: Record<string, (typeof requests)['open-folder']> = appeared) => {
                const createdAt = Date.now();
                environment.sessionHttp.updateAgentState(session.id, { requests: open }, version);
                await handleUpdate({ id: `question-${version}`, seq: version, createdAt,
                    body: { t: 'update-session', id: session.id, pendingPermissionRequestCount: 0,
                        pendingUserActionRequestCount: 1, pendingRequestObservedAt: createdAt,
                        agentState: { version, value: JSON.stringify({ requests: open }) } } });
                await settled();
            };
            expect(call.replyRequests()).toBe(0);
            await pushQuestion(2);
            expect(storage.getState().sessions[session.id]?.agentState?.requests).toEqual(appeared);
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual([expect.stringContaining(question)]));
            call.beginReply('read_question');
            call.playReply('read_question');
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
            call.endReply('read_question');
            for (const source of call.speaker.sources) source.onended?.();
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).not.toBe('speaking'));
            await pushQuestion(3);
            expect(call.spokenTexts()).toEqual([expect.stringContaining(question)]);
            expect(call.replyRequests()).toBe(1);

            if (scenario !== 'same') {
                const next = 'Should I delete the blue folder?';
                await pushQuestion(4, { 'delete-folder': { ...requests['open-folder'], createdAt: Date.now() + 1,
                    arguments: { questions: [{ question: next, options: [{ label: 'Yes' }, { label: 'No' }] }] } } });
                await vi.waitFor(() => expect(call.replyRequests()).toBe(2));
                if (scenario === 'unattended') {
                    const answerWithoutWords = async (id: string, requestId: string) => {
                        call.beginReply(id);
                        call.endReply(id, [{ type: 'function_call', call_id: id, name: 'answerUserActionRequest',
                            arguments: JSON.stringify({ sessionId: session.id, requestId, answers: [{ values: ['Yes'] }] }) }]);
                        const output = () => call.sent().find(event => event.item?.call_id === id)?.item.output;
                        await vi.waitFor(() => expect(output()).toBeDefined());
                        return JSON.parse(output());
                    };
                    const gone = await answerWithoutWords('stale_question', 'open-folder');
                    const unattended = await answerWithoutWords('unattended_answer', 'delete-folder');
                    expect(gone).toMatchObject({ ok: false, errorCode: 'permission_request_not_found' });
                    expect(JSON.stringify(gone)).toContain('Nothing was answered');
                    expect(unattended).toMatchObject({ ok: false, errorCode: 'present_user_required' });
                    expect(sessionRpc.mock.calls.filter(([method]) => method === answerMethod)).toEqual([]);
                    return;
                }
                call.beginReply('unheard');
                call.endReply('unheard');
                await settled();
                const refused = await call.askFor('Yes', 'answerUserActionRequest', {
                    sessionId: session.id, requestId: 'open-folder', answers: [{ question, values: ['Yes'] }] });
                expect(refused).toMatchObject({ errorCode: 'spoken_decision_required' });
                expect(JSON.stringify(refused)).toContain(next);
                // Voice reads the open question; a fixed sentence would leave the person waiting for it.
                await vi.waitFor(() => expect(call.replyRequests()).toBe(4));
                expect(call.forcedWords()).toEqual([]);
                call.beginReply('read_next');
                call.playReply('read_next');
                await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
                call.endReply('read_next');
                for (const source of call.speaker.sources) source.onended?.();
                await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).not.toBe('speaking'));
                expect(sessionRpc.mock.calls.filter(([method]) => method === answerMethod)).toEqual([]);
                expect(await call.askFor('Yes', 'answerUserActionRequest', {
                    sessionId: session.id, requestId: 'delete-folder', answers: [{ values: ['Yes'] }],
                })).toMatchObject({ ok: true });
                expect(sessionRpc.mock.calls.filter(([method]) => method === answerMethod)).toEqual([
                    [answerMethod, expect.objectContaining({ id: 'delete-folder', answers: { [next]: ['Yes'] } })],
                ]);
                return;
            }

            expect(await call.askFor('Yes', 'answerUserActionRequest', {
                sessionId: session.id, requestId: 'open-folder', answers: [{ question, values: ['Yes'] }],
            })).toMatchObject({ ok: true });
            expect(sessionRpc.mock.calls.filter(([method]) => method === answerMethod)).toEqual([
                [answerMethod, expect.objectContaining({ id: 'open-folder', answers: { [question]: ['Yes'] } })],
            ]);
        });
    });

    it.each([true, false])('keeps an existing open question quiet (loaded before the call: %s)', async loaded => {
        const session = prepareSession({ requests });
        if (loaded) storage.getState().applySessions([session]);
        await withCall(async call => {
            const { sync } = await import('@/sync/syncEngine');
            useVoiceTargetStore.getState().setPrimaryActionSessionAddress({ serverId: environment.accountConnection.home.id, sessionId: session.id });
            await sync.ensureSessionVisibleForMessageRoute(session.id, { forceRefresh: true, hydrateMessages: false });
            expect(storage.getState().sessions[session.id]?.agentState?.requests).toEqual(requests);
            await settled();
            expect(call.spokenTexts()).toEqual([]);
            expect(call.replyRequests()).toBe(0);
        });
    });

    it.each(['socket hydration', 'list snapshot'] as const)('reads a new question on the first document from %s', async source => {
        const serverId = environment.accountConnection.home.id;
        const { sync } = await import('@/sync/syncEngine');
        const delivery = sync as unknown as {
            handleUpdate(update: unknown): Promise<void>;
            fetchSessions(options: { awaitSessionListHydration: true; prioritizeSessionIds: string[] }): Promise<unknown>;
        };
        await withCall(async call => {
            const session = prepareSession(null);
            storage.getState().applyServerScopedSessionListRows(serverId, [createSessionListRenderableSessionFixture(session)], {
                source: 'ordinary', mode: 'append',
            });
            useVoiceTargetStore.getState().setPrimaryActionSessionAddress({ serverId, sessionId: session.id });
            expect(storage.getState().sessions[session.id]).toBeUndefined();
            expect(storage.getState().sessionListRowsByServerId[serverId]?.[session.id]).toBeDefined();
            expect(call.replyRequests()).toBe(0);
            const createdAt = Date.now();
            const liveRequests = { 'open-folder': { ...requests['open-folder'], createdAt } };
            environment.sessionHttp.replaceSession(session.id, {
                ...createPlainSessionCurrentProjectionRecordFixture({ id: session.id, active: true, metadata: session.metadata }),
                seq: 2, updatedAt: createdAt, agentStateVersion: 2, agentState: JSON.stringify({ requests: liveRequests }),
            });
            if (source === 'socket hydration') setRouteAnchorSessionId(session.id, serverId);
            try {
                await delivery.handleUpdate({ id: 'list-row-question', seq: 2, createdAt,
                    body: { t: 'update-session', id: session.id, pendingPermissionRequestCount: 0,
                        pendingUserActionRequestCount: 1, pendingRequestObservedAt: createdAt,
                        agentState: { version: 2, value: JSON.stringify({ requests: liveRequests }) } } });
                if (source === 'list snapshot') {
                    expect(storage.getState().sessions[session.id]).toBeUndefined();
                    await delivery.fetchSessions({ awaitSessionListHydration: true, prioritizeSessionIds: [session.id] });
                }
                await vi.waitFor(() => expect(storage.getState().sessions[session.id]?.agentState?.requests).toEqual(liveRequests));
                await vi.waitFor(() => expect(call.spokenTexts()).toEqual([expect.stringContaining(question)]));
                await sync.ensureSessionVisibleForMessageRoute(session.id, { forceRefresh: true, hydrateMessages: false });
                await settled();
                expect(call.spokenTexts()).toEqual([expect.stringContaining(question)]);
                expect(call.replyRequests()).toBe(1);
            } finally {
                if (source === 'socket hydration') setRouteAnchorSessionId(null);
            }
        });
    });

    it.each([true, false])('only reads the first transcript result if it finished during the call (%s)', async duringCall => {
        const { sync } = await import('@/sync/syncEngine');
        const serverId = environment.accountConnection.home.id;
        const answerText = 'The blue folder is ready.';
        await withCall(async call => {
            const session = prepareSession(null);
            storage.getState().applyServerScopedSessionListRows(serverId, [createSessionListRenderableSessionFixture(session)], {
                source: 'ordinary', mode: 'append',
            });
            useVoiceTargetStore.getState().setPrimaryActionSessionAddress({ serverId, sessionId: session.id });
            expect(storage.getState().sessionMessages[session.id]?.isLoaded).not.toBe(true);
            expect(call.replyRequests()).toBe(0);
            const createdAt = duringCall ? Date.now() : 1;
            const respond = voiceRequest.getMockImplementation()!;
            const storedMessage = (seq: number, content: unknown) => ({
                id: `folder-message-${seq}`, seq, localId: null, sidechainId: null,
                content: { t: 'plain', v: { role: 'agent', content } }, createdAt, updatedAt: createdAt,
            });
            voiceRequest.mockImplementation((path, init) => path === `/v1/sessions/${session.id}/messages`
                ? Response.json({ hasMore: false, nextAfterSeq: null, messages: [
                    storedMessage(1, { type: 'acp', provider: 'claude', data: { type: 'message', message: answerText } }),
                    storedMessage(2, { type: 'event', id: 'folder-ready', data: { type: 'ready' } }),
                ] })
                : respond(path, init));

            await sync.ensureSessionVisibleForMessageRoute(session.id, { forceRefresh: true, awaitMessageHydration: true });
            expect(storage.getState().sessionMessages[session.id]).toMatchObject({
                isLoaded: true, latestReadyEventSeq: 2, latestReadyEventAt: createdAt,
            });
            const expected = duringCall ? [expect.stringContaining(answerText)] : [];
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual(expected));
            // Once the first page records the sequence, a later projection is an echo.
            const delivery = sync as unknown as { handleUpdate(update: unknown): Promise<void> };
            await delivery.handleUpdate({ id: 'folder-ready-echo', seq: 2, createdAt, body: {
                t: 'update-session', id: session.id, latestReadyEventSeq: 2, latestReadyEventAt: createdAt,
            } });
            await settled();
            expect(call.spokenTexts()).toEqual(expected);
            expect(call.replyRequests()).toBe(duringCall ? 1 : 0);
        });
    });
});

describe('host text during a call', () => {
    it('counts a waiting request as read out only once Voice was given its words', async () => {
        const [{ voiceHooks }, { createVoiceSpokenDecisionLedger, registerActiveVoiceDecisionLedger }] = await Promise.all([
            import('@/voice/context/voiceHooks'), import('@/sync/ops/actions/voiceActionApprovalAuthority'),
        ]);
        await withCall(async call => {
            const ledger = createVoiceSpokenDecisionLedger();
            const unregister = registerActiveVoiceDecisionLedger(ledger);
            try {
                call.emit({ type: 'input_audio_buffer.speech_started', item_id: 'words' });
                call.emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'words' });
                call.emit({ type: 'input_audio_buffer.committed', item_id: 'words' });
                await vi.waitFor(() => expect(call.replyRequests()).toBe(1));
                call.beginReply('answer');
                call.playReply('answer');
                await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
                voiceHooks.onAgentRequest({ serverId: environment.accountConnection.home.id, sessionId: SESSION_ID },
                    'request-1', 'permission', 'Bash', { command: 'rm -rf build' });
                await settled();
                expect(call.spokenTexts()).toEqual([]);
                expect([...ledger.snapshotPendingReadout()]).toEqual([]);

                call.endReply('answer');
                for (const source of call.speaker.sources) source.onended?.();
                await vi.waitFor(() => expect(call.spokenTexts()).toEqual([expect.stringContaining('request-1')]));
                expect([...ledger.snapshotPendingReadout()]).toEqual([`permission:${SESSION_ID}:request-1`]);
            } finally { unregister(); }
        });
    });

    it.each([
        ['a sound without words, which nobody answers', [{ type: 'input_audio_buffer.speech_stopped', item_id: 'noise' },
            { type: 'input_audio_buffer.committed', item_id: 'noise' },
            { type: 'conversation.item.input_audio_transcription.completed', item_id: 'noise', transcript: '' }]],
        ['speech recognition that failed in the middle', [{ type: 'conversation.item.input_audio_transcription.failed',
            item_id: 'noise', error: { code: 'voice_stt_failed' } }]],
    ])('goes on after %s', async (_name, ending) => {
        await withCall(async call => {
            const sink = getVoiceContextSinkForSession(VOICE_AGENT_GLOBAL_SESSION_ID);
            if (!sink) throw new Error('Expected the connected context channel');
            call.beginReply('hello');
            call.endReply('hello');
            call.emit({ type: 'input_audio_buffer.speech_started', item_id: 'noise' });
            await new Promise(resolve => setTimeout(resolve, 200));
            sink.sendTextMessage(VOICE_AGENT_GLOBAL_SESSION_ID, 'The Run finished.');
            await settled();
            expect(call.spokenTexts()).toEqual([]);
            for (const event of ending) {
                call.emit(event);
                await settled();
            }
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual(['The Run finished.']));
        });
    });

    it('goes on after the person mutes in the middle of a sound', async () => {
        const { voiceSessionManager } = await import('@/voice/session/voiceSession');
        await withCall(async call => {
            const sink = getVoiceContextSinkForSession(VOICE_AGENT_GLOBAL_SESSION_ID);
            if (!sink) throw new Error('Expected the connected context channel');
            call.beginReply('hello');
            call.playReply('hello');
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
            call.endReply('hello');
            for (const source of call.speaker.sources) source.onended?.();
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).not.toBe('speaking'));
            call.emit({ type: 'input_audio_buffer.speech_started', item_id: 'noise' });
            await new Promise(resolve => setTimeout(resolve, 200));
            sink.sendTextMessage(VOICE_AGENT_GLOBAL_SESSION_ID, 'The Run finished.');
            await settled();
            expect(call.spokenTexts()).toEqual([]);
            // No audio of a muted microphone reaches the provider, so it never reports the end of that sound.
            await voiceSessionManager.setMuted(getVoiceSessionSnapshot().sessionId!, true);
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual(['The Run finished.']));
        });
    });

    it.each([{ stops: false }, { stops: true }])('tells how an approved request ended, and goes on only while the person has not stopped the work: $stops', async ({ stops }) => {
        const [{ voiceSessionManager }, { getRegisteredVoiceVisualFeature }] = await Promise.all([
            import('@/voice/session/voiceSession'), import('@/voice/session/voiceSessionStore'),
        ]);
        await withCall(async call => {
            const feature = await getRegisteredVoiceVisualFeature();
            if (!feature?.available) throw new Error('Expected the mounted visual attempt');
            const scope = { serverId: environment.accountConnection.home.id, accountId: 'person' };
            let approve = () => {};
            const approved = new Promise<void>(resolve => { approve = resolve; });
            call.beginReply('answer');
            call.playReply('answer');
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));
            await feature.waitingRequests.follow({ actionId: 'browser.automation.setValue', input: {}, subject: new AbortController().signal,
                async run({ ask }) {
                    ask('request', scope);
                    await approved;
                    return { ok: true, result: { status: 'succeeded' } };
                } });
            approve();
            await settled();
            // All words are made. Only their sound still keeps the report waiting.
            call.endReply('answer');
            await settled();
            expect(call.spokenTexts()).toEqual([]);

            if (stops) await voiceSessionManager.interrupt(getVoiceSessionSnapshot().sessionId!);
            else for (const source of call.speaker.sources) source.onended?.();
            await vi.waitFor(() => expect(call.spokenTexts()).toHaveLength(1));
            expect(call.spokenTexts()[0]).toContain('"status":"succeeded"');
            expect(call.spokenTexts()[0]!.includes('go on with what they asked for')).toBe(!stops);
        });
    });

    it('sends a report that arrives while Voice is speaking once, after the speech', async () => {
        await withCall(async call => {
            const sink = getVoiceContextSinkForSession(VOICE_AGENT_GLOBAL_SESSION_ID);
            if (!sink) throw new Error('Expected the connected context channel');
            call.beginReply('answer');
            call.playReply('answer');
            await vi.waitFor(() => expect(getVoiceSessionSnapshot().mode).toBe('speaking'));

            const before = call.replyRequests();
            sink.sendTextMessage(VOICE_AGENT_GLOBAL_SESSION_ID, 'The first Run finished.');
            sink.sendTextMessage(VOICE_AGENT_GLOBAL_SESSION_ID, 'The second Run finished.');
            await settled();
            expect(call.spokenTexts()).toEqual([]);
            // The words are all made, but the speaker is still playing them.
            call.endReply('answer');
            await settled();
            expect(call.replyRequests()).toBe(before);

            for (const source of call.speaker.sources) source.onended?.();
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual(['The first Run finished.']));
            expect(call.replyRequests()).toBe(before + 1);

            // The person takes the next turn before the second report could be said.
            call.beginReply('first_report');
            call.emit({ type: 'input_audio_buffer.speech_started', item_id: 'words' });
            call.endReply('first_report');
            await settled();
            expect(call.spokenTexts()).toEqual(['The first Run finished.']);
            call.emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'words' });
            call.emit({ type: 'input_audio_buffer.committed', item_id: 'words' });
            await vi.waitFor(() => expect(call.replyRequests()).toBe(before + 2));
            await settled();
            expect(call.spokenTexts()).toEqual(['The first Run finished.']);
            call.beginReply('answer_two');
            call.endReply('answer_two');
            await vi.waitFor(() => expect(call.spokenTexts()).toEqual(['The first Run finished.', 'The second Run finished.']));
            expect(call.replyRequests()).toBe(before + 3);
        });
    });
});
