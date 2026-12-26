/// <reference lib="dom" />
// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { AccountSettingsV2UpdateRequestSchema } from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import type { AccountSettingsStoredContentEnvelope } from '@happier-dev/protocol/account/settings/accountSettingsStoredContentEnvelope';
import { ApprovalRequestSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import type { VoiceRealtimeJsonValue, VoiceRealtimeToolResultV1 } from '@happier-dev/protocol/voice/realtime/events';
import { createOpenAiHostTextPlayback, type VoiceRealtimeCanonicalEvent } from '@happier-dev/plugin-sdk/voice/client';

import { createActionExecutorBoundaryFixture } from '@/dev/testkit/fixtures/actionExecutorBoundary';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createPlainSessionCurrentProjectionRecordFixture, createSessionFixture, createSessionViewerFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { answerExternalActionAccountForHome } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createGitSessionRpcHarness, git, initBareRemote, initRepo } from '@/sync/ops/__tests__/gitRepoHarness';
import { settingsDefaults } from '@/sync/domains/settings/settings';
import type { VoiceSpokenDecisionLedger } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import { readVoiceHostText } from '@/voice/session/types';

const gitOnMachine = vi.hoisted(() => ({ folder: '' }));
// test-policy-boundary: the transport to the Session's Machine. Behind it is real Git in a temporary repository.
vi.mock('@/sync/ops/scm/machineScm', async importOriginal => ({ ...await importOriginal<typeof import('@/sync/ops/scm/machineScm')>(),
    runMachineScmRpcWithFallback: async (_machineId: string, method: string, request: Record<string, unknown>) =>
        createGitSessionRpcHarness(gitOnMachine.folder)(SESSION, method, { ...request, cwd: '.' }) }));

const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
await loadSyncSingletonForTests();
const { admitVoiceVisualTurn, createVoiceToolHandlers } = await import('./handlers');
const { createRealtimeToolBarrierForVoiceHandlers } = await import('./defaultRealtimeToolBarrier');
const { beginVoiceSessionRuntimePreparation, resetVoiceSessionStoreForTests, setVoiceSessionSnapshot } = await import('../session/voiceSessionStore');
const { registerVoiceAdapters, resetVoiceAdapterRegistryForTests } = await import('../session/voiceAdapterRegistry');
const { VOICE_AGENT_GLOBAL_SESSION_ID } = await import('../agent/voiceAgentGlobalSessionId');
const { createVoiceConversationController } = await import('../runtime/controller/VoiceConversationController');
const { createSdkHandleConnection } = await import('../runtime/connection/VoiceRealtimeConnection');
const { createOpenAiRealtimeProtocolAdapter } = await import('../../../../../packages/plugins/openai/src/ui/voice/protocol');
const { readVoicePrivacySettings } = await import('@/sync/domains/settings/readVoicePrivacySettings');
const { resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
const { createApprovalArtifact, writeApprovalRequestArtifact } = await import('@/sync/ops/actions/approvalArtifactWriter');
const { storage } = await import('@/sync/domains/state/storage');
const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { registerVoiceGlancePresentation } = await import('@/components/voice/presence/voiceCompanionSectionReveal');
const { VOICE_RUNTIME_CONFIG_DEFAULTS } = await import('../runtime/voiceRuntimeConfigDefaults');
const { t } = await import('@/text');
const initial = storage.getState();

const SESSION = 'blue-notes';
const MACHINE = 'desk-machine';
const SETTING = 'voiceConversations.minSpeechMs';
const SCREEN = { sourceId: 'shared-display', target: { kind: 'display', displayId: 'primary' }, provider: 'cua' } as const;
const snapshot = { adapterId: 'local_conversation', sessionId: VOICE_AGENT_GLOBAL_SESSION_ID, status: 'connecting', mode: 'idle', canStop: true } as const;

/** One call as it runs: the controller, its tools and the Home are real. Only the model, whose words and tool calls the test supplies, is not. */
async function startCall(privacy: Partial<typeof settingsDefaults.voice.privacy> = {}, currentSessionId: string | null = null,
    { canApproveRequests = true, asksFirst, allows }: { canApproveRequests?: boolean; asksFirst?: ActionId; allows?: ActionId } = {}) {
    const accountId = 'alice';
    const serverId = await home.addHome({ name: 'Studio', serverUrl: 'https://voice-asks.test', serverIdentityId: 'srv_voice_asks', accountId, currentAccount: true });
    const scope = { serverId: resolveServerProfileScopeIdForIdentifier(serverId), accountId };
    let content: Extract<AccountSettingsStoredContentEnvelope, { t: 'plain' }> = { t: 'plain', v: { voice: { ...settingsDefaults.voice,
        providerId: 'local_conversation', canApproveRequests, privacy: { ...settingsDefaults.voice.privacy, shareDeviceInventory: true, ...privacy } },
        ...(asksFirst ? { actionsSettingsV1: normalizeActionsSettingsV1({ v: 1, actions: { [asksFirst]: { approvalRequiredSurfaces: ['voice'] } } }) } : {}),
        ...(allows ? { actionsSettingsV1: normalizeActionsSettingsV1({ v: 1, actions: {}, approvalWaivedSurfaces: { [allows]: ['voice'] } }) } : {}) } };
    let version = 1;
    home.answer(serverId, 'GET /v2/account/settings', { select: () => ({ body: { content, version } }) });
    let saving: Promise<void> | null = null;
    home.answer(serverId, 'POST /v2/account/settings', { select: async raw => {
        await saving;
        const request = AccountSettingsV2UpdateRequestSchema.parse(raw);
        if (!request.content || request.content.t !== 'plain') throw new Error('Expected a plain Account fixture');
        content = request.content;
        return { body: { success: true, version: ++version } };
    } });
    const features = createRootLayoutFeaturesResponse({ features: { encryption: { plaintextStorage: { enabled: true }, accountOptOut: { enabled: true } }, voice: { enabled: true } } });
    for (const path of ['/v1/features', '/v1/features/authenticated']) home.answer(serverId, path, { body: features });
    // The Machine's side of an Action, which only runs after the person agreed.
    home.answer(serverId, '/v1/account/entity-rows/acp', { body: { status: 'absent' } });
    // The Session's Machine runs the real Action executor, which owns the Ask of what runs there.
    const account = await captureLazyActionAccountContext(serverId);
    const read = (artifactId: string) => account.fetchArtifact(artifactId);
    const sharedTarget = { provider: SCREEN.provider, sourceId: SCREEN.sourceId, selectedTarget: SCREEN.target, consentGranted: true,
        approvalDisplay: { machineDisplayName: 'Desk', requiresTargetSelection: false } };
    const computerInput = vi.fn<(input: unknown) => unknown>(() => ({ ...SCREEN, status: 'dispatched' }));
    const daemon = createActionExecutor(createActionExecutorBoundaryFixture({
        approvalsCreate: ({ request }) => createApprovalArtifact({ request, accountId, read, create: async (artifactId, header, body, idScope) =>
            (await account.createArtifactDocument({ artifactId, header, body, idScope })).artifact }),
        isApprovalExecutionOriginCurrent: async () => true,
        approvalsGet: async ({ artifactId }) => {
            const body = (await read(artifactId))?.body;
            if (typeof body !== 'string') throw new Error('Expected the saved request');
            return ApprovalRequestSchema.parse(JSON.parse(body));
        },
        approvalsUpdate: ({ artifactId, request, expectedStatus }) => writeApprovalRequestArtifact({ artifactId, request, expectedStatus, read,
            write: (basis, header, body) => account.updateArtifact(artifactId, header, body, basis, undefined, { savedBy: null }) }),
        runtimeActionExecute: async ({ actionId, input }) => actionId === 'computer.target.get' ? sharedTarget : computerInput(input),
        // The Machine took the start and nothing says yet whether the Session is there.
        sessionSpawnNew: async () => ({ type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' }),
        scmActionExecute: async ({ actionId, input, context }) => {
            // All the real Machine gets: its own name and the Session. That it finds the folder with these is shown in the CLI's createCliActionDeps.scm.test.ts.
            expect(context).toMatchObject({ defaultSessionId: SESSION, externalActionTarget: { kind: 'machine', machineId: MACHINE } });
            return createGitSessionRpcHarness(gitOnMachine.folder)(SESSION, getActionSpec(actionId).bindings!.rpcMethod!, { ...input as object, cwd: '.' });
        },
    }));
    for (const actionId of ['action.spec.get', 'session.message.send', 'session.spawn_new', 'computer.input', 'approval.request.decide'] as const) {
        await answerExternalActionAccountForHome(home, serverId, { machineId: MACHINE, tokenEpoch: 0, requesterInvocation: 'optional', actionId,
            machine: { operationProtocolCapabilitiesRevision: 1, operationProtocolCapabilities: { sessionMessageReply: { protocolVersions: [1] as const } } },
            async execute(input, { requestId, invocation }) {
                const asks = actionId !== 'action.spec.get';
                const answered = await daemon.execute(actionId, input, { serverId, serverIdentityId: 'srv_voice_asks', runtimeAccountId: accountId,
                    actionCaller: { kind: 'host' }, surface: asks ? 'voice' : invocation?.surface ?? 'ui', authority: asks ? 'present_user' : 'account_automation',
                    ...(asks ? { actionRequestId: requestId, voiceActionTransport: 'mounted_client', externalActionTarget: { kind: 'machine', machineId: MACHINE } } as const : {}),
                    actionsSettings: normalizeActionsSettingsV1({ v: 1, actions: { [actionId]: { approvalRequiredSurfaces: ['voice'] } } }) });
                return answered.ok ? answered.result : answered;
            } });
    }
    await answerExternalActionAccountForHome(home, serverId, { machineId: MACHINE, tokenEpoch: 0, requesterInvocation: 'optional', actionId: 'computer.target.get',
        execute: () => sharedTarget });
    const metadata = { path: '/work/blue', host: 'desk', machineId: MACHINE, summary: { text: 'Blue notes', updatedAt: 1 } };
    const session = createSessionFixture({ id: SESSION, serverId: scope.serverId, active: true, encryptionMode: 'plain', metadata,
        viewer: createSessionViewerFixture({ follow: { follows: true, notificationLevel: 'all_messages', includeInVoice: true } }) });
    const machine = createMachineFixture({ id: MACHINE, kind: 'persistent', active: true, metadata: { host: 'desk', displayName: 'Desk', homeDir: '/home/alice', platform: 'linux', happyCliVersion: '0.3.0', happyHomeDir: '/home/alice/.happier' } });
    storage.setState(state => ({ ...state, profileScope: scope, sessions: { ...state.sessions, [SESSION]: session },
        machines: { [MACHINE]: machine }, machineListByServerId: { ...state.machineListByServerId, [serverId]: [machine] },
        settings: { ...state.settings, voice: content.v.voice as typeof state.settings.voice } }));
    for (const query of ['', '?accessProjectionVersion=1']) {
        home.answer(serverId, `/v2/sessions/${SESSION}${query}`, { body: { session: createPlainSessionCurrentProjectionRecordFixture({ id: SESSION, active: true, metadata }) } });
    }

    const told: string[] = [];
    const readBacks: string[] = [];
    let speaksExactWords = false;
    let duringReadBack: { spoken?: () => void; lastWords?: () => void } = {};
    // The voice service says the App's exact words and reports that as it does live.
    const exactWords = createOpenAiHostTextPlayback({
        capture: () => ({ waitForDrain: async () => { duringReadBack.lastWords?.(); return 'completed'; } }),
        send: async event => {
            const { item } = event as { item: { id: string; content: [{ text: string }] } };
            const [{ text }] = item.content;
            readBacks.push(text);
            exactWords.observe({ type: 'response.created', response: { id: 'exact' } });
            exactWords.observe({ type: 'response.output_audio.delta', response_id: 'exact', item_id: item.id, delta: 'sound' });
            duringReadBack.spoken?.();
            exactWords.observe({ type: 'response.output_audio_transcript.done', response_id: 'exact', item_id: item.id, transcript: text });
            exactWords.observe({ type: 'response.done', response: { id: 'exact', status: 'completed' } });
        },
    });
    registerVoiceAdapters([{ id: snapshot.adapterId, engineKind: 'local', resolveContextChannel: () => ({ hostAuthoredContext: 'session_context',
        sendContextualUpdate() {}, sendTextMessage(message: Parameters<typeof readVoiceHostText>[0], _context?: string, admit?: () => boolean) {
            if (admit?.() !== false) told.push(readVoiceHostText(message).text);
        } }) } as unknown as Parameters<typeof registerVoiceAdapters>[0][number]]);
    const preparation = beginVoiceSessionRuntimePreparation(snapshot, { accountScope: scope, conversationScope: null });
    const feature = (await preparation.visualFeature)!;
    preparation.adopt({ ...snapshot, status: 'connected' });

    let deliver: (event: VoiceRealtimeJsonValue) => void = () => {};
    let answer: (results: readonly VoiceRealtimeToolResultV1[]) => void = () => {};
    let continued = () => {};
    let ledger: VoiceSpokenDecisionLedger;
    const controller: ReturnType<typeof createVoiceConversationController> = createVoiceConversationController({
        adapter: { ...createOpenAiRealtimeProtocolAdapter({ prepare: async () => ({ kind: 'declined', code: 'unused' }) }), id: 'asks',
            turnControls: { cancelResponse: 'unsupported', truncatePlayback: 'unsupported', clearInput: false, stopSession: true, resumption: 'none', exactMessage: false },
            decodeControl: event => [event as VoiceRealtimeCanonicalEvent],
            prepare: async () => ({ kind: 'prepared', session: { config: {}, safeMetadata: null } }) },
        machine: { connecting() {}, connected() {}, ending() {}, disconnected() {}, failed() {} },
        createConnection: async () => createSdkHandleConnection({ driver: {
            open: async ({ onControl }) => { deliver = onControl; }, close: async () => {}, sendControl: async () => {} } }),
        isSelectionCurrent: () => true, onCanonicalEvent: async () => {}, clientRequestsResponses: true,
        createToolBarrier: ({ decisionLedger }) => (ledger = decisionLedger, createRealtimeToolBarrierForVoiceHandlers({
            handlers: createVoiceToolHandlers({ playHostText: async request => speaksExactWords ? await exactWords.play(request)
                : { status: 'unavailable', code: 'host_text_playback_unavailable' },
                resolveSessionId: () => currentSessionId, currentServerId: serverId, currentExecutionTarget: { serverId, machineId: MACHINE }, decisionLedger }),
            readRedactionPrefs: () => readVoicePrivacySettings(storage.getState().settings),
            submitResults: async (_id, results) => { answer(results); },
            // The provider begins the next reply for the same person turn.
            continueResponse: async (_id, _signal, turnOrigin, personTurnSeq) => {
                await controller.sendClientControl({}, { turnOrigin, continuation: true, personTurnSeq });
                continued();
            } })),
    });
    expect(await controller.start({ controlSessionId: 'asks' })).toEqual({ status: 'connected' });
    let reply = 0;
    const artifacts = home.artifacts(serverId);
    const requests = () => artifacts.list().map(({ id }) => ({ id, ...ApprovalRequestSchema.parse(JSON.parse(artifacts.readPlainBody(id)!)) }));
    return {
        serverId, told, readBacks, requests,
        waiting: () => feature.waitingRequests.read(),
        computerInput,
        /** The person shares their screen with "See and use", and Voice has a picture of it. */
        async sharesScreen() {
            if (!feature.available) throw new Error('Expected the installed visual feature');
            const share = await feature.reviewComputerShare({ source: { machineId: MACHINE, target: SCREEN.target, provider: SCREEN.provider }, processingDestination: 'Voice', access: 'use' },
                { sourceId: SCREEN.sourceId, signal: new AbortController().signal, accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) } }).share();
            if (!('marks' in share)) throw new Error('Expected the shared screen');
            feature.presentComputerCapture(share, { ok: true, result: { ...SCREEN, status: 'captured', captureId: 'picture', frame: { mimeType: 'image/png', base64: 'CQ==' },
                geometry: { captureWidth: 1, captureHeight: 1, nativeWidth: 1, nativeHeight: 1, scaleX: 1, scaleY: 1, originX: 0, originY: 0, crop: { x: 0, y: 0, width: 1, height: 1 } } } });
            deliver({ type: 'input_transcript_finished' });
            await new Promise(resolve => setTimeout(resolve, 0));
            await admitVoiceVisualTurn(ledger, ledger.currentPersonTurnSeq(), scope);
            return { inputResult: () => feature.readComputerControlResult(share), stop: () => feature.controlSharedWork('stop') };
        },
        saved: () => version - 1,
        /** The Home takes its time with a save. */
        saveWaitsFor: (until: Promise<void>) => { saving = until; },
        stored: () => JSON.stringify(content),
        /** From here on the voice service can say the App's exact words. */
        speakExactWords: (during: typeof duringReadBack = {}) => { speaksExactWords = true; duringReadBack = during; },
        /** The person starts to talk while the exact words are heard. */
        talkOver: () => { exactWords.observe({ type: 'input_audio_buffer.speech_started' }); },
        personSpeaks: () => { deliver({ type: 'input_transcript_finished' }); },
        /** The reply in which the model calls this tool, after a first word if it says one. The next reply says what came back. */
        async calls(toolName: string, args: Record<string, unknown>, { word = false } = {}): Promise<Record<string, any>> { // Untyped tool-result JSON.
            const responseId = `reply-${++reply}`;
            const answered = new Promise<readonly VoiceRealtimeToolResultV1[]>(resolve => { answer = resolve; });
            const goesOn = new Promise<void>(resolve => { continued = resolve; });
            deliver({ type: 'response_created', responseId });
            if (word) deliver({ type: 'assistant_output_started', responseId });
            deliver({ type: 'tool_calls', responseId, calls: [{ v: 1, responseId, callId: `call-${reply}`, toolName, order: 0, arguments: args as VoiceRealtimeJsonValue }] });
            const [result] = await answered;
            deliver({ type: 'response_finished', responseId });
            await goesOn;
            return result!;
        },
        /** Emits the event order around playback, with an optional speech onset. */
        async reads({ over = false, before = false, wordEnds = false, lastMoment = false } = {}) {
            const wordId = `reply-${reply}`;
            const responseId = `reply-${++reply}`;
            deliver({ type: 'response_created', responseId });
            if (before) deliver({ type: 'input_speech_started' });
            deliver({ type: 'assistant_output_started', responseId });
            deliver({ type: 'response_finished', responseId });
            if (wordEnds) deliver({ type: 'assistant_output_stopped', responseId: wordId });
            if (over || lastMoment) deliver({ type: 'input_speech_started' });
            deliver({ type: 'assistant_output_stopped', responseId });
            await new Promise(resolve => setTimeout(resolve, 0));
        },
        tap: (artifactId: string) => createDefaultActionExecutor().execute('approval.request.decide', { artifactId, decision: 'approve' },
            { surface: 'ui', authority: 'present_user', serverId }),
        hangUp: () => { setVoiceSessionSnapshot({ ...snapshot, status: 'disconnected', canStop: false }); },
        async end() {
            await controller.stop();
            account.dispose();
            setVoiceSessionSnapshot({ ...snapshot, status: 'disconnected', canStop: false });
        },
    };
}

describe('What Voice asks aloud before it does something', () => {
    let call: Awaited<ReturnType<typeof startCall>>;
    const begin = async (...args: Parameters<typeof startCall>) => { call = await startCall(...args); call.personSpeaks(); };
    const asksForSetting = (value: number) => call.calls('action_execute', { actionId: 'settings.set', input: { anchor: SETTING, value } });
    let hideCard = () => {};
    const showCard = () => { hideCard = registerVoiceGlancePresentation(() => {}); };
    const says = (artifactId: string, decision: 'approve' | 'reject' | 'cancel' = 'approve') =>
        call.calls('action_execute', { actionId: 'approval.request.decide', input: { artifactId, decision } });
    beforeEach(async () => { await home.reset(); });
    afterEach(async () => {
        await call.end();
        hideCard();
        hideCard = () => {};
        resetVoiceSessionStoreForTests();
        resetVoiceAdapterRegistryForTests();
        storage.setState(initial, true);
        await home.reset();
    });

    it.each(['a spoken yes', 'Stop'] as const)('lets %s settle a step on the shared screen where the person chose Ask', async end => {
        call = await startCall({}, null, { asksFirst: 'computer.input' });
        const screen = await call.sharesScreen();
        const asked = await call.calls('action_execute', { actionId: 'computer.input', input: { captureId: 'picture', operation: { kind: 'click', x: 0, y: 0 } } });
        const { artifactId, voiceApprovalGuidance } = asked.output.result;
        expect(call.requests()).toMatchObject([{ id: artifactId, status: 'open' }]);
        expect(call.computerInput).not.toHaveBeenCalled();
        if (end === 'Stop') {
            expect(call.waiting()).toMatchObject([{ artifactId, actionId: 'computer.input' }]);
            await screen.stop();
            await vi.waitFor(() => expect(call.requests()).toMatchObject([{ status: 'canceled' }]));
            expect(call.computerInput).not.toHaveBeenCalled();
        } else {
            expect(voiceApprovalGuidance).toBe('spoken_decision');
            await call.reads();
            call.personSpeaks();
            await says(artifactId);
            expect(call.requests()).toMatchObject([{ status: 'executed' }]);
            expect(call.computerInput).toHaveBeenCalledOnce();
            // The Home tells every device that the request changed.
            publishHomeAccountChange(call.serverId, [artifactId]);
            await vi.waitFor(() => expect(screen.inputResult()).toMatchObject({ ok: true, value: { status: 'dispatched' } }));
        }
        expect(call.waiting()).toEqual([]);
    });

    it('says what a new Session is, where it runs and its first message', async () => {
        await begin();
        const asked = await call.calls('spawnSession', { title: 'voice finish', initialInput: { text: 'say hello' },
            executionTarget: { serverId: 'srv_voice_asks', machineId: MACHINE }, directory: { kind: 'managed' } });
        expect(asked, JSON.stringify(asked)).toMatchObject({ status: 'success', output: { kind: 'approval_request_created', voiceApprovalGuidance: 'spoken_decision' } });
        for (const fact of ['voice finish', 'say hello', 'Desk', 'Claude', t('voiceSurface.approvalAnswerRequired')]) expect(asked.summary).toContain(fact);
        expect(asked.summary).not.toContain(t('voiceSurface.approvalDetailsOnScreen'));
        expect(asked.summary).not.toContain(MACHINE);
    });

    it.each(['Open Code', 'opencode'])('asks for the Agent the person named, heard as %s', async spokenAgentName => {
        await begin();
        const asked = await call.calls('spawnSession', { spokenAgentName, initialInput: { text: 'say hello' },
            executionTarget: { serverId: 'srv_voice_asks', machineId: MACHINE }, directory: { kind: 'managed' } });
        expect(asked, JSON.stringify(asked)).toMatchObject({ status: 'success', output: { kind: 'approval_request_created' } });
        expect(asked.summary).toContain('OpenCode');
        const [request] = call.requests();
        if (!request || !('actionArgs' in request)) throw new Error('Expected the Action request');
        const { actionArgs } = request;
        expect(actionArgs).toMatchObject({ agentTarget: { kind: 'agent', identity: { localId: 'opencode' } } });
        expect(actionArgs).not.toHaveProperty('spokenAgentName');
    });

    it('starts on the computer of the call when Voice names none', async () => {
        await begin();
        const asked = await call.calls('spawnSession', { spokenAgentName: 'Open Code', initialInput: { text: 'say hello' }, directory: { kind: 'managed' } });
        expect(asked, JSON.stringify(asked)).toMatchObject({ status: 'success', output: { kind: 'approval_request_created' } });
        expect(call.requests()).toMatchObject([{ actionArgs: { executionTarget: { machineId: MACHINE } } }]);
    });

    it('starts in a private folder when Voice names no folder', async () => {
        await begin();
        const asked = await call.calls('spawnSession', { initialInput: { text: 'say hello' },
            executionTarget: { serverId: 'srv_voice_asks', machineId: MACHINE } });
        expect(asked, JSON.stringify(asked)).toMatchObject({ status: 'success', output: { kind: 'approval_request_created' } });
        expect(call.requests()).toMatchObject([{ actionArgs: { directory: { kind: 'managed' } } }]);
    });

    it('never calls a start done that nobody confirmed, after the person said yes', async () => {
        await begin();
        const asked = await call.calls('spawnSession', { initialInput: { text: 'say hello' } });
        const { artifactId } = asked.output.result ?? asked.output;
        await call.reads();
        call.personSpeaks();
        const answered = await says(artifactId);
        expect(call.requests()).toMatchObject([{ id: artifactId, status: 'executed' }]);
        expect(answered.summary, JSON.stringify(answered)).toBe(t('voiceSurface.sessionStartUnsure'));
    });

    it('starts in a private folder when Voice names no folder', async () => {
        await begin();
        const asked = await call.calls('spawnSession', { initialInput: { text: 'say hello' },
            executionTarget: { serverId: 'srv_voice_asks', machineId: MACHINE } });
        expect(asked, JSON.stringify(asked)).toMatchObject({ status: 'success', output: { kind: 'approval_request_created' } });
        expect(call.requests()).toMatchObject([{ actionArgs: { directory: { kind: 'managed' } } }]);
    });

    it('asks nothing for an Agent it does not know, and says where the names are', async () => {
        await begin();
        const answered = await call.calls('spawnSession', { spokenAgentName: 'Nonesuch', initialInput: { text: 'say hello' },
            executionTarget: { serverId: 'srv_voice_asks', machineId: MACHINE }, directory: { kind: 'managed' } });
        expect(answered, JSON.stringify(answered)).toMatchObject({ status: 'error', errorCode: 'invalid_parameters',
            errorDetails: { issues: [{ path: ['spokenAgentName'], message: expect.stringContaining('listAgentBackends') }] } });
        expect(call.requests()).toEqual([]);
    });

    it('names the Agent on the card before anything is opened', async () => {
        await begin();
        const { renderScreen } = await import('@/dev/testkit');
        const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
        const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
        const OpenCard = () => {
            const model = useVoiceSurfaceModel({ variant: 'sidebar' });
            return model ? createElement(VoiceGlance, { model, presentation: 'popover' }) : null;
        };
        const card = await renderScreen(createElement(OpenCard));
        try {
            await act(async () => { await call.calls('spawnSession', { title: 'voice finish', initialInput: { text: 'say hello' },
                executionTarget: { serverId: 'srv_voice_asks', machineId: MACHINE }, directory: { kind: 'managed' } }); });
            await vi.waitFor(() => expect(card.getTextContent()).toContain('Desk'));
            await vi.waitFor(() => expect(card.getTextContent()).toContain('Claude'));
        } finally { await card.unmount(); }
    });

    it('keeps names and paths it may not share out of the question and says that they are on the screen', async () => {
        await begin({ shareSessionSummary: false, shareFilePaths: false, shareDeviceInventory: false });
        const asked = await call.calls('sendSessionMessage', { sessionId: SESSION, message: 'Look at /work/blue/notes.md', reply: 'none' });
        expect(asked, JSON.stringify(asked)).toMatchObject({ status: 'success', output: { kind: 'approval_request_created' } });
        const heard = JSON.stringify(asked);
        for (const hidden of ['Blue notes', 'notes.md', 'Desk']) expect(heard).not.toContain(hidden);
        expect(asked.summary).toContain(t('voiceSurface.approvalDetailsOnScreen'));
    });

    it('names the Session a message goes to when it may', async () => {
        await begin({ shareSessionSummary: true });
        const asked = await call.calls('sendSessionMessage', { sessionId: SESSION, message: 'Ship it', reply: 'none' });
        for (const fact of ['Blue notes', 'Ship it']) expect(asked.summary).toContain(fact);
        expect(asked.summary).not.toContain(t('voiceSurface.approvalDetailsOnScreen'));
    });

    it('executes the same request on a yes spoken while the question is playing', async () => {
        await begin();
        showCard();
        const asked = await asksForSetting(1100);
        const { artifactId } = asked.output.result ?? asked.output;
        expect(asked.summary).toContain('1.1 s');
        // The model asks for the same thing again with its fields in another order.
        const again = await call.calls('action_execute', { input: { value: 1100, anchor: SETTING }, actionId: 'settings.set' });
        expect((again.output.result ?? again.output).artifactId).toBe(artifactId);
        expect(again.summary).toBe(asked.summary);
        expect(call.requests()).toHaveLength(1);
        await call.reads({ over: true });
        call.personSpeaks();
        call.speakExactWords();
        expect(await says(artifactId)).toMatchObject({ status: 'success' });
        expect(call.saved()).toBe(1);
        expect(call.requests()).toMatchObject([{ id: artifactId, status: 'executed' }]);
        expect(call.stored()).toContain('1100');
        // The yes was the answer to the question. Nothing more is read out before it counts.
        expect(call.readBacks).toEqual([]);
        // Voice has the answer from its own call. It is not told a second time.
        await vi.waitFor(() => expect(call.waiting()).toEqual([]));
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(call.told).toEqual([]);
    });

    it('reprompts with the full question when speech precedes its playback or no audio played', async () => {
        await begin();
        const asked = await asksForSetting(1100);
        const { artifactId } = asked.output.result ?? asked.output;
        await call.reads({ before: true });
        call.personSpeaks();
        expect(await says(artifactId)).toMatchObject({ status: 'success', summary: asked.summary });

        showCard();
        const next = await asksForSetting(1200);
        // The model decides at once, before a word of this question was heard.
        expect(await says((next.output.result ?? next.output).artifactId)).toMatchObject({ status: 'success', summary: next.summary });
        expect(call.saved()).toBe(0);
    });

    it('counts a yes that began in the last moment of the question', async () => {
        await begin();
        showCard();
        const asked = await asksForSetting(1100);
        await call.reads({ lastMoment: true });
        call.personSpeaks();
        const answered = await says((asked.output.result ?? asked.output).artifactId);
        expect(answered.summary).not.toMatch(/Yes or no/);
        expect(call.saved()).toBe(1);
    });

    it.each(['reject', 'cancel'] as const)('takes a no over the question at once (%s)', async decision => {
        await begin();
        const asked = await asksForSetting(1100);
        const { artifactId } = asked.output.result ?? asked.output;
        await call.reads({ over: true });
        call.personSpeaks();
        const answered = await says(artifactId, decision);
        expect(answered, JSON.stringify(answered)).toMatchObject({ status: 'success' });
        // It names what it left, so a misheard no is noticed.
        const status = decision === 'reject' ? 'rejected' : 'canceled';
        expect(answered.summary).toBe(`${t(`approvals.status.${status}`)}: ${asked.summary.split('. ')[0]}.`);
        expect(call.requests()).toMatchObject([{ id: artifactId, status }]);
        expect(call.saved()).toBe(0);
        await vi.waitFor(() => expect(call.waiting()).toEqual([]));
    });

    it('requires onset after the question even when an earlier word stops later', async () => {
        await begin();
        const asked = await call.calls('action_execute', { actionId: 'settings.set', input: { anchor: SETTING, value: 1100 } }, { word: true });
        const { artifactId } = asked.output.result ?? asked.output;
        await call.reads({ wordEnds: true, before: true });
        call.personSpeaks();
        expect(await says(artifactId)).toMatchObject({ status: 'success', summary: asked.summary });
        expect(call.saved()).toBe(0);

        // The reprompt can be answered as soon as its own playback starts.
        await call.reads({ wordEnds: true, over: true });
        call.personSpeaks();
        expect(await says(artifactId)).toMatchObject({ status: 'success' });
        expect(call.saved()).toBe(1);
    });

    it('asks a new question for other content, and a yes to the first one never covers it', async () => {
        await begin();
        const first = await asksForSetting(1100);
        await call.reads();
        call.personSpeaks();
        const second = await asksForSetting(1200);
        await call.reads({ before: true });
        call.personSpeaks();
        const id = (asked: Record<string, any>) => (asked.output.result ?? asked.output).artifactId;
        expect(id(second)).not.toBe(id(first));
        expect(await says(id(second))).toMatchObject({ status: 'success', summary: second.summary });
        expect(call.saved()).toBe(0);
    });

    describe('Git in the repository of the Session', () => {
        const shares = { shareSessionSummary: true };
        const git_ = (...args: string[]) => git(gitOnMachine.folder, args);
        const asks = (actionId: string, input: Record<string, unknown> = {}) => call.calls('action_execute', { actionId, input });
        const idOf = (asked: Record<string, any>) => (asked.output.result ?? asked.output).artifactId;
        let remote = '';
        beforeEach(() => {
            const folder = mkdtempSync(join(tmpdir(), 'voice-git-'));
            remote = mkdtempSync(join(tmpdir(), 'voice-git-remote-'));
            gitOnMachine.folder = folder;
            initRepo(folder);
            initBareRemote(remote);
            writeFileSync(join(folder, 'login.txt'), 'before\n');
            git_('add', '.');
            git_('commit', '-m', 'First');
            git_('branch', '-M', 'main');
            writeFileSync(join(folder, 'login.txt'), 'after\n');
        });
        afterEach(() => { for (const folder of [gitOnMachine.folder, remote]) rmSync(folder, { recursive: true, force: true }); });

        it('commits after a spoken yes to a question that names the repository, the branch and the message', async () => {
            await begin(shares, SESSION);
            // The model makes up a folder. The question and the commit are about the Session's own.
            const asked = await asks('scm.commit.create', { cwd: '/made/up', message: 'Fix the login button', scope: { kind: 'all-pending' } });
            expect(asked, JSON.stringify(asked)).toMatchObject({ status: 'success', output: { result: { kind: 'approval_request_created', voiceApprovalGuidance: 'spoken_decision' } } });
            for (const fact of [gitOnMachine.folder.split('/').at(-1)!, 'main', 'Fix the login button']) expect(asked.summary).toContain(fact);
            for (const noise of ['made', 'all-pending', 'Commit create', t('voiceSurface.approvalDetailsOnScreen')]) expect(asked.summary).not.toContain(noise);
            expect(git_('log', '--format=%s')).toBe('First');

            await call.reads();
            call.personSpeaks();
            expect(await says(idOf(asked))).toMatchObject({ status: 'success' });
            expect(git_('log', '-1', '--format=%s')).toBe('Fix the login button');
            expect(git_('show', 'HEAD:login.txt')).toBe('after');
            expect(call.requests()).toMatchObject([{ status: 'executed' }]);
        });

        it('says which remote and branch a push goes to, read from the repository, and pushes there', async () => {
            git_('remote', 'add', 'studio', remote);
            git_('push', '-u', 'studio', 'main');
            git_('commit', '-am', 'Second');
            await begin(shares, SESSION);
            const asked = await asks('scm.remote.push');
            expect(asked.summary, JSON.stringify(asked)).toContain('studio/main');
            expect(call.requests()).toMatchObject([{ actionArgs: { remote: 'studio', branch: 'main' } }]);
            expect(git(remote, ['log', '--format=%s', 'main'])).toBe('First');
            // The same words again are the same question.
            expect(idOf(await asks('scm.remote.push'))).toBe(idOf(asked));
            await call.reads();
            call.personSpeaks();
            const done = await says(idOf(asked));
            expect(done, JSON.stringify(done)).toMatchObject({ status: 'success' });
            expect(git(remote, ['log', '-1', '--format=%s', 'main'])).toBe('Second');
        });

        it('says where a branch is published', async () => {
            git_('remote', 'add', 'studio', remote);
            await begin(shares, SESSION);
            const asked = await asks('scm.remote.publish');
            for (const fact of ['main', 'studio']) expect(asked.summary, JSON.stringify(asked)).toContain(fact);
            expect(call.requests()).toMatchObject([{ actionArgs: { remote: 'studio' } }]);
        });

        it('asks nothing when it does not know where to push', async () => {
            git_('remote', 'add', 'studio', remote);
            await begin(shares, SESSION);
            expect(await asks('scm.remote.push')).toMatchObject({ status: 'error', errorCode: 'REMOTE_UPSTREAM_REQUIRED' });
            git_('remote', 'add', 'origin', remote);
            expect(await asks('scm.remote.publish')).toMatchObject({ status: 'error', errorCode: 'REMOTE_NOT_FOUND' });
            expect(call.requests()).toEqual([]);
        });

        it.each([
            ['scm.change.discard', { entries: [{ path: 'login.txt', kind: 'modified' }] }, ['1 file', 'can’t be undone']],
            ['scm.remote.push', { remote: 'studio', branch: 'main', pushMode: 'force_with_lease', expectedRemoteOid: 'a'.repeat(40) }, ['studio/main', 'may be removed']],
        ])('says what is lost and changes nothing before the yes: %s', async (actionId, input, facts) => {
            git_('remote', 'add', 'studio', remote);
            await begin(shares, SESSION);
            const asked = await asks(actionId, input);
            expect(asked, JSON.stringify(asked)).toMatchObject({ output: { result: { kind: 'approval_request_created' } } });
            for (const fact of facts) expect(asked.summary).toContain(fact);
            expect(git_('status', '--porcelain')).toContain('login.txt');
            // A yes before playback receives the same question in full.
            showCard();
            await call.reads({ before: true });
            call.personSpeaks();
            const reprompt = (await says(idOf(asked))).summary;
            for (const fact of facts) expect(reprompt).toContain(fact);
            // Without a new turn of the person there is no yes.
            await says(idOf(asked));
            expect(call.requests()).toMatchObject([{ status: 'open' }]);
            expect(git_('status', '--porcelain')).toContain('login.txt');
        });

        it('says how many files lose their changes while file paths are not shared, and discards them after the yes', async () => {
            const paths = ['login.txt', 'pay.txt', 'src/app.ts', 'src/deep/er/cart.ts'];
            mkdirSync(join(gitOnMachine.folder, 'src/deep/er'), { recursive: true });
            for (const path of paths) writeFileSync(join(gitOnMachine.folder, path), 'before\n');
            git_('add', '.');
            git_('commit', '-m', 'Second');
            for (const path of paths) writeFileSync(join(gitOnMachine.folder, path), 'after\n');
            await begin(shares, SESSION);
            const asked = await asks('scm.change.discard', { entries: paths.map(path => ({ path, kind: 'modified' })) });
            expect(asked, JSON.stringify(asked)).toMatchObject({ output: { result: { kind: 'approval_request_created' } } });
            for (const fact of ['4 files', 'can’t be undone', t('voiceSurface.approvalDetailsOnScreen')]) expect(asked.summary).toContain(fact);
            const chosen = await asks('scm.commit.create', { message: 'Fix', scope: { kind: 'paths', include: paths.slice(0, 2) } });
            expect(chosen.summary, JSON.stringify(chosen)).toContain('2 files');
            for (const path of paths) for (const said of [asked, chosen]) expect(said.summary).not.toContain(path.split('/').at(-1));
            showCard();
            await call.reads({ before: true });
            call.personSpeaks();
            const reprompt = (await says(idOf(asked))).summary;
            for (const fact of ['4 files', 'can’t be undone']) expect(reprompt).toContain(fact);
            expect(reprompt).toContain(t('voiceSurface.approvalDetailsOnScreen'));
            expect(git_('status', '--porcelain')).not.toBe('');
            await call.reads();
            call.personSpeaks();
            expect(await says(idOf(asked))).toMatchObject({ status: 'success' });
            expect(git_('status', '--porcelain')).toBe('');
        });

        it('asks about everything with the number of files, and says no other number', async () => {
            writeFileSync(join(gitOnMachine.folder, 'new.txt'), 'new\n');
            await begin(shares, SESSION);
            const asked = await asks('scm.change.discard', { scope: { kind: 'all-pending' } });
            expect(asked.summary, JSON.stringify(asked)).toContain('2 files');
            // When the list was made only serves the computer that discards.
            const { unchangedSince } = call.requests()[0]!.actionArgs as { unchangedSince: number };
            expect(unchangedSince).toEqual(expect.any(Number));
            for (const noise of [String(unchangedSince), 'nchanged since']) expect(asked.summary).not.toContain(noise);
        });

        it.each([true, false])('names the request a no took back, also one that only a tap may approve (yes by voice: %s)', async canApproveRequests => {
            await begin(shares, SESSION);
            storage.setState(state => ({ ...state, settings: { ...state.settings, voice: { ...state.settings.voice, canApproveRequests } } }));
            const asked = await asks('scm.change.discard', { entries: [{ path: 'login.txt', kind: 'modified' }] });
            const answered = await says(idOf(asked), 'cancel');
            expect(call.requests(), JSON.stringify(answered)).toMatchObject([{ status: 'canceled' }]);
            for (const fact of [`${t('approvals.status.canceled')}: `, '1 file']) expect(answered.summary).toContain(fact);
            expect(answered.summary).not.toContain('login.txt');
        });

        describe('when the voice service can say exact words', () => {
            const place = () => `in ${gitOnMachine.folder.split('/').at(-1)!}`;
            const commitAll = { message: 'Fix the login button', scope: { kind: 'all-pending' } };

            it('commits and pushes with their own tools, read back like any other', async () => {
                git_('remote', 'add', 'origin', remote);
                await begin(shares, SESSION);
                call.speakExactWords();
                expect(await call.calls('commitChanges', commitAll)).toMatchObject({ status: 'success' });
                expect(git_('log', '-1', '--format=%s')).toBe('Fix the login button');
                expect(await call.calls('pushCommits', { remote: 'origin', branch: 'main' })).toMatchObject({ status: 'success' });
                expect(git_('ls-remote', 'origin', 'refs/heads/main')).toContain(git_('rev-parse', 'HEAD'));
                expect(call.readBacks).toHaveLength(2);
                expect(call.requests()).toEqual([]);
            });

            it('commits and pushes in the Session a call from the top bar names, and in none by itself', async () => {
                git_('remote', 'add', 'origin', remote);
                await begin(shares);
                call.speakExactWords();
                expect(await call.calls('commitChanges', commitAll)).toMatchObject({ status: 'error', errorCode: 'session_not_selected' });
                expect(git_('log', '-1', '--format=%s')).toBe('First');
                expect(call.readBacks).toEqual([]);
                const named = { sessionId: SESSION, cwd: '/made/up' };
                const done = await call.calls('commitChanges', { ...commitAll, ...named });
                expect(done, JSON.stringify(done)).toMatchObject({ status: 'success' });
                expect(call.readBacks).toEqual([`Commit all your changes in 1 file to main ${place()}.`]);
                expect(git_('log', '-1', '--format=%s')).toBe('Fix the login button');
                expect(await asks('scm.status.snapshot', named)).toMatchObject({ status: 'success' });
                expect(await call.calls('pushCommits', { remote: 'origin', branch: 'main', ...named })).toMatchObject({ status: 'success' });
                expect(git_('ls-remote', 'origin', 'refs/heads/main')).toContain(git_('rev-parse', 'HEAD'));
            });

            it('reads back how many files it commits, the branch and the repository, and only then commits', async () => {
                git_('checkout', '-b', 'fix/login/button');
                writeFileSync(join(gitOnMachine.folder, 'pay.txt'), 'new\n');
                await begin(shares, SESSION);
                let before = '';
                call.speakExactWords({ lastWords: () => { before = git_('log', '--format=%s'); } });
                const done = await asks('scm.commit.create', commitAll);
                expect(done, JSON.stringify(done)).toMatchObject({ status: 'success' });
                expect(call.readBacks).toEqual([`Commit all your changes in 2 files to fix/login/button ${place()}.`]);
                expect(before).toBe('First');
                expect(git_('log', '-1', '--format=%s')).toBe('Fix the login button');
                expect(call.requests()).toEqual([]);
            });

            it('counts only what is staged when only that is committed', async () => {
                git_('add', 'login.txt');
                writeFileSync(join(gitOnMachine.folder, 'pay.txt'), 'new\n');
                await begin(shares, SESSION);
                call.speakExactWords();
                await asks('scm.commit.create', { message: 'Fix' });
                expect(call.readBacks).toEqual([`Commit the staged changes in 1 file to main ${place()}.`]);
                expect(git_('status', '--porcelain')).toContain('pay.txt');
            });

            it('says that there is nothing to commit instead of reading it back', async () => {
                writeFileSync(join(gitOnMachine.folder, 'login.txt'), 'before\n');
                await begin(shares, SESSION);
                call.speakExactWords();
                expect(await asks('scm.commit.create', commitAll)).toMatchObject({ status: 'error', errorCode: 'COMMIT_EMPTY', errorDetails: { explanation: 'There are no changes to commit.' } });
                expect(call.readBacks).toEqual([]);
            });

            it('reads back which remote and branch it pushes to, and pushes there', async () => {
                git_('remote', 'add', 'studio', remote);
                git_('push', '-u', 'studio', 'main');
                git_('commit', '-am', 'Second');
                await begin(shares, SESSION);
                let before = '';
                call.speakExactWords({ lastWords: () => { before = git(remote, ['log', '-1', '--format=%s', 'main']); } });
                const done = await asks('scm.remote.push');
                expect(done, JSON.stringify(done)).toMatchObject({ status: 'success' });
                expect(call.readBacks).toEqual([`Push your commits ${place()} to studio/main.`]);
                expect(before).toBe('First');
                expect(git(remote, ['log', '-1', '--format=%s', 'main'])).toBe('Second');
            });

            it('reads back which branch it publishes and where', async () => {
                git_('remote', 'add', 'studio', remote);
                await begin(shares, SESSION);
                call.speakExactWords({ spoken: call.talkOver });
                expect(await asks('scm.remote.publish')).toMatchObject({ status: 'error', errorCode: 'approval_canceled' });
                expect(call.readBacks).toEqual([`Publish main ${place()} to studio.`]);
                expect(git(remote, ['branch', '--list'])).toBe('');
            });

            it('asks which remote is meant when it cannot tell, and pushes nothing', async () => {
                git_('remote', 'add', 'studio', remote);
                git_('remote', 'add', 'origin', remote);
                await begin(shares, SESSION);
                call.speakExactWords();
                expect(await asks('scm.remote.publish')).toMatchObject({ status: 'error', errorCode: 'REMOTE_NOT_FOUND' });
                expect(call.readBacks).toEqual([]);
                expect(git(remote, ['branch', '--list'])).toBe('');
            });

            it('reads back how many files lose their changes, without their names, and that they are lost', async () => {
                await begin(shares, SESSION);
                call.speakExactWords();
                const done = await asks('scm.change.discard', { entries: [{ path: 'login.txt', kind: 'modified' }] });
                expect(done, JSON.stringify(done)).toMatchObject({ status: 'success' });
                expect(call.readBacks).toEqual([`Discard your changes to 1 file on main ${place()}.\nThis can’t be undone.`]);
                expect(git_('status', '--porcelain')).toBe('');
            });

            describe('when the person says to discard everything', () => {
                const everything = { scope: { kind: 'all-pending' } };

                it('reads back how many files that is and how many are new, and discards exactly those', async () => {
                    git_('add', 'login.txt');
                    mkdirSync(join(gitOnMachine.folder, 'src'));
                    writeFileSync(join(gitOnMachine.folder, 'src/new.ts'), 'new\n');
                    await begin(shares, SESSION);
                    // What appears while Voice still speaks was in no sentence.
                    call.speakExactWords({ lastWords: () => writeFileSync(join(gitOnMachine.folder, 'later.txt'), 'later\n') });
                    const done = await call.calls('discardChanges', everything);
                    expect(done, JSON.stringify(done)).toMatchObject({ status: 'success' });
                    expect(call.readBacks).toEqual([`Discard your changes to 2 files on main ${place()}. 1 of them is new and will be deleted.\nThis can’t be undone.`]);
                    expect(git_('status', '--porcelain')).toBe('?? later.txt');
                    expect(call.requests()).toEqual([]);
                });

                it('discards nothing when the person speaks over it', async () => {
                    await begin(shares, SESSION);
                    call.speakExactWords({ spoken: call.talkOver });
                    expect(await asks('scm.change.discard', everything)).toMatchObject({ status: 'error', errorCode: 'approval_canceled' });
                    expect(git_('status', '--porcelain')).toContain('login.txt');
                });

                it('says that there is nothing to discard, and asks nothing', async () => {
                    git_('checkout', '--', 'login.txt');
                    await begin(shares, SESSION);
                    call.speakExactWords();
                    const answered = await asks('scm.change.discard', everything);
                    expect(answered).toMatchObject({ status: 'error', errorDetails: { explanation: 'There are no changes to discard.' } });
                    expect(call.readBacks).toEqual([]);
                    expect(call.requests()).toEqual([]);
                });

                it('asks for one tap about that list while Voice may not approve requests', async () => {
                    await begin(shares, SESSION, { canApproveRequests: false });
                    call.speakExactWords();
                    expect(await asks('scm.change.discard', everything)).toMatchObject({ output: { result: { voiceApprovalGuidance: 'tap_required' } } });
                    expect(call.requests()).toMatchObject([{ status: 'open', actionArgs: { entries: [{ path: 'login.txt', kind: 'modified' }] } }]);
                    expect(git_('status', '--porcelain')).toContain('login.txt');
                });
            });

            it('asks on the card when it may not say where', async () => {
                await begin({ shareSessionSummary: false }, SESSION);
                call.speakExactWords();
                expect(await asks('scm.commit.create', commitAll)).toMatchObject({ output: { result: { kind: 'approval_request_created' } } });
                expect(call.readBacks).toEqual([]);
                expect(git_('log', '--format=%s')).toBe('First');
            });

            it.each(['words over it', 'words over its end', 'hang-up'])('does nothing after %s', async how => {
                await begin(shares, SESSION);
                call.speakExactWords(how === 'words over it' ? { spoken: call.talkOver } : how === 'words over its end' ? { lastWords: call.talkOver } : { spoken: call.hangUp });
                const answered = asks('scm.commit.create', commitAll);
                await vi.waitFor(() => expect(call.readBacks).toHaveLength(1), { timeout: 10_000 });
                if (how !== 'hang-up') expect(await answered).toMatchObject({ status: 'error', errorCode: 'approval_canceled' });
                await new Promise(resolve => setTimeout(resolve, 100));
                expect(git_('log', '--format=%s')).toBe('First');
                expect(call.requests()).toEqual([]);
            });

            it('leaves it to a tap while Voice may not approve requests', async () => {
                await begin(shares, SESSION, { canApproveRequests: false });
                call.speakExactWords();
                expect(await asks('scm.commit.create', commitAll)).toMatchObject({ output: { result: { voiceApprovalGuidance: 'tap_required' } } });
                expect(call.readBacks).toEqual([]);
                expect(git_('log', '--format=%s')).toBe('First');
                expect(call.requests()).toMatchObject([{ status: 'open' }]);
            });
        });

        it('asks once before a commit the person set to ask first, and a spoken yes is enough', async () => {
            await begin(shares, SESSION, { asksFirst: 'scm.commit.create' });
            call.speakExactWords();
            const asked = await asks('scm.commit.create', { message: 'Fix the login button', scope: { kind: 'all-pending' } });
            expect(asked, JSON.stringify(asked)).toMatchObject({ output: { result: { kind: 'approval_request_created', voiceApprovalGuidance: 'spoken_decision' } } });
            expect(call.readBacks).toEqual([]);
            expect(git_('log', '--format=%s')).toBe('First');
            await call.reads();
            call.personSpeaks();
            expect(await says(idOf(asked))).toMatchObject({ status: 'success' });
            // The yes runs it once and brings no second question.
            expect(git_('log', '--format=%s')).toBe('Fix the login button\nFirst');
            expect(call.requests()).toMatchObject([{ status: 'executed' }]);
            expect(call.readBacks).toEqual([]);
        });

        it('asks nothing about a commit the person allowed', async () => {
            await begin(shares, SESSION, { allows: 'scm.commit.create' });
            call.speakExactWords();
            expect(await asks('scm.commit.create', { message: 'Fix the login button', scope: { kind: 'all-pending' } })).toMatchObject({ status: 'success' });
            expect(call.requests()).toEqual([]);
            expect(git_('log', '--format=%s')).toBe('Fix the login button\nFirst');
        });

        it('asks for a commit that Voice starts by itself', async () => {
            call = await startCall(shares, SESSION);
            call.speakExactWords();
            expect(await asks('scm.commit.create', { message: 'Fix', scope: { kind: 'all-pending' } })).toMatchObject({ output: { result: { kind: 'approval_request_created' } } });
            expect(call.readBacks).toEqual([]);
            expect(git_('log', '--format=%s')).toBe('First');
        });

        it('says that no Session is chosen when there is none', async () => {
            await begin(shares);
            expect(await asks('scm.commit.create', { message: 'Fix' })).toMatchObject({ status: 'error', errorCode: 'session_not_selected' });
            expect(call.requests()).toEqual([]);
        });
    });

    it('names the computer whose share it is about to leave, and does nothing when the person talks over that', async () => {
        await begin({ shareSessionSummary: true });
        call.speakExactWords({ spoken: call.talkOver });
        const answered = await call.calls('action_execute', { actionId: 'machines.access.leave', input: { serverId: 'srv_voice_asks', machineId: MACHINE } });
        expect(answered, JSON.stringify(answered)).toMatchObject({ status: 'error', errorCode: 'approval_canceled' });
        expect(call.readBacks).toEqual([expect.stringContaining('Desk')]);
        expect(home.requests.filter(request => request.method === 'DELETE')).toEqual([]);
        expect(call.requests()).toEqual([]);
    });

    const turnsOff = () => call.calls('action_execute', { actionId: 'settings.set', input: { anchor: 'spaces.enabled', value: false } });
    it('changes a harmless setting at once', async () => {
        await begin();
        call.speakExactWords();
        expect(await turnsOff()).toMatchObject({ status: 'success' });
        expect(call.saved()).toBe(1);
        expect(call.requests()).toEqual([]);
    });

    it('asks once before a harmless setting the person set to ask first', async () => {
        await begin({}, null, { asksFirst: 'settings.set' });
        call.speakExactWords();
        const asked = await turnsOff();
        expect(asked, JSON.stringify(asked)).toMatchObject({ output: { result: { kind: 'approval_request_created' } } });
        expect(call.saved()).toBe(0);
        await call.reads();
        call.personSpeaks();
        expect(await says((asked.output.result ?? asked.output).artifactId)).toMatchObject({ status: 'success' });
        expect(call.saved()).toBe(1);
        expect(call.readBacks).toEqual([]);
        expect(call.requests()).toMatchObject([{ status: 'executed' }]);
    });

    it('takes back a question nobody answered when the call ends', async () => {
        await begin();
        await asksForSetting(1100);
        await call.reads();
        call.hangUp();
        await vi.waitFor(() => expect(call.requests()).toMatchObject([{ status: 'canceled' }]));
        expect(call.saved()).toBe(0);
    });

    it('takes no spoken yes for a request that came after the call ended here, because nobody was asked', async () => {
        await begin();
        call.hangUp();
        const asked = await asksForSetting(1100);
        await call.reads();
        call.personSpeaks();
        const { artifactId } = asked.output.result ?? asked.output;
        expect(await says(artifactId)).toMatchObject({ status: 'error' });
        expect(call.requests()).toMatchObject([{ status: 'open' }]);
        expect(call.saved()).toBe(0);
    });

    it('takes the answer by a tap too, and tells Voice how it ended', async () => {
        await begin();
        const asked = await asksForSetting(1100);
        await call.reads();
        await call.tap((asked.output.result ?? asked.output).artifactId);
        await vi.waitFor(() => expect(call.told).toHaveLength(1));
        expect(call.saved()).toBe(1);
        expect(call.waiting()).toEqual([]);
    });

    it('needs nobody any more once the request was approved on another device, while what it does still runs', async () => {
        await begin();
        const { renderScreen } = await import('@/dev/testkit');
        const { useVoiceAttemptControl, VOICE_ATTEMPT_IDLE_TARGET_GLOBAL } = await import('@/components/voice/attempt/useVoiceAttemptControl');
        const { VoiceIsland } = await import('@/components/voice/presence/VoiceIsland');
        const anchorRef = { current: null };
        const Bar = () => createElement(VoiceIsland, { voice: useVoiceAttemptControl(VOICE_ATTEMPT_IDLE_TARGET_GLOBAL), phone: true, width: 366,
            anchorRef, sectionOpen: false, onOpenSection: () => {}, shouldSuppressPress: () => false });
        let save = () => {};
        call.saveWaitsFor(new Promise<void>(resolve => { save = resolve; }));
        const bar = await renderScreen(createElement(Bar));
        try {
            let asked: Record<string, any> = {};
            await act(async () => { asked = await asksForSetting(1100); });
            await vi.waitFor(() => expect(bar.getTextContent()).toContain(t('voicePresence.captions.needsYou')));
            let decided: Promise<unknown> = Promise.resolve();
            act(() => { decided = call.tap((asked.output.result ?? asked.output).artifactId); });
            await vi.waitFor(() => expect(call.requests()).toMatchObject([{ status: 'executing' }]));
            await vi.waitFor(() => expect(bar.getTextContent()).not.toContain(t('voicePresence.captions.needsYou')));
            expect(bar.getTextContent()).toContain(t('workStatus.buckets.working'));
            expect(call.saved()).toBe(0);

            await act(async () => { save(); await decided; });
            await vi.waitFor(() => expect(call.told).toHaveLength(1));
            expect(call.saved()).toBe(1);
            expect(bar.getTextContent()).not.toContain(t('workStatus.buckets.working'));
        } finally {
            save();
            await bar.unmount();
        }
    });

    it('says in the bar that Voice needs the person, with what is asked on the card and both ways to answer', async () => {
        await begin();
        const { renderScreen } = await import('@/dev/testkit');
        const { useVoiceAttemptControl, VOICE_ATTEMPT_IDLE_TARGET_GLOBAL } = await import('@/components/voice/attempt/useVoiceAttemptControl');
        const { VoiceIsland } = await import('@/components/voice/presence/VoiceIsland');
        const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
        const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
        const anchorRef = { current: null };
        const ClosedBar = () => createElement(VoiceIsland, { voice: useVoiceAttemptControl(VOICE_ATTEMPT_IDLE_TARGET_GLOBAL), phone: true, width: 366,
            anchorRef, sectionOpen: false, onOpenSection: () => {}, shouldSuppressPress: () => false });
        const OpenCard = () => {
            const model = useVoiceSurfaceModel({ variant: 'sidebar' });
            return model ? createElement(VoiceGlance, { model, presentation: 'popover' }) : null;
        };
        const bar = await renderScreen(createElement(ClosedBar));
        const card = await renderScreen(createElement(OpenCard));
        try {
            let asked: Record<string, any> = {};
            await act(async () => { asked = await asksForSetting(1100); });
            await vi.waitFor(() => expect(bar.getTextContent()).toContain(t('voicePresence.captions.needsYou')));
            await vi.waitFor(() => expect(card.findByTestId('voice-waiting-approval')).not.toBeNull());
            await vi.waitFor(() => expect(card.getTextContent()).toContain('1.1 s'));
            expect(card.getTextContent()).toContain(t('voicePresence.needsYouHint.spoken'));
            await act(async () => { await call.reads(); call.personSpeaks(); await says((asked.output.result ?? asked.output).artifactId); });
            await vi.waitFor(() => expect(card.findByTestId('voice-waiting-approval')).toBeNull());
            expect(bar.getTextContent()).not.toContain(t('voicePresence.captions.needsYou'));
        } finally {
            await card.unmount();
            await bar.unmount();
        }
    });
});
