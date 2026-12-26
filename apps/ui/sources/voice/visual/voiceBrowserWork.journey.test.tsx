/// <reference lib="dom" />
// @vitest-environment jsdom
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readVoiceHostText, type VoiceHostTextNow } from '@/voice/session/types';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { ActionExecuteFailureSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { approvalArtifactBodyMatchesHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { BrowserAutomationActionRequestV1Schema } from '@happier-dev/protocol/browser/automation/v1';

import { t } from '@/text';
import { renderScreen } from '@/dev/testkit';
import { createActionExecutorBoundaryFixture } from '@/dev/testkit/fixtures/actionExecutorBoundary';
import { loadBrowserAutomationMachineForTests, loadBrowserDaemonRuntimeForTests } from '@/dev/testkit/harness/browserDaemonRuntime';
import { voiceRunActionClientRpcMethod } from '@happier-dev/protocol/actions/clientDispatchV1';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createDeferred } from '@/dev/testkit';
import { createRealtimeBargeInCoordinator } from '../runtime/realtime/createRealtimeBargeInCoordinator';
import type { BrowserRuntimeControlAdapter } from '@/sync/domains/browser/actions/runtimeActionExecutor';
import { createReviewedFormPage } from '../../../../cli/src/daemon/browser/automation/adapters/reviewedForm.testkit';

const machineEffect = vi.fn<(input: unknown, signal?: AbortSignal, context?: ActionExecutorContext) => Promise<unknown>>();

const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
await loadSyncSingletonForTests();
const { admitVoiceVisualTurn, createVoiceToolHandlers } = await import('../tools/handlers');
const { beginVoiceSessionRuntimePreparation, resetVoiceSessionStoreForTests, setVoiceSessionSnapshot, getVoiceSessionAttemptId } = await import('../session/voiceSessionStore');
const { registerVoiceGlancePresentation } = await import('@/components/voice/presence/voiceCompanionSectionReveal');
const { createVoiceSpokenDecisionLedger, registerActiveVoiceDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
const { createRealtimeToolBarrierForVoiceHandlers } = await import('../tools/defaultRealtimeToolBarrier');
const { readVoicePrivacySettings } = await import('@/sync/domains/settings/readVoicePrivacySettings');
const { registerVoiceAdapters, resetVoiceAdapterRegistryForTests } = await import('../session/voiceAdapterRegistry');
const { VOICE_AGENT_GLOBAL_SESSION_ID } = await import('../agent/voiceAgentGlobalSessionId');
const { VoiceBrowserWorkCard, resolveVoiceBrowserWorkAnnouncement } = await import('@/components/voice/presence/VoiceBrowserWorkCard');
const { VoiceVisualControls } = await import('@/components/voice/presence/VoiceBrowserControls');
const { storage } = await import('@/sync/domains/state/storage');
const { resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
const { writeApprovalRequestArtifact } = await import('@/sync/ops/actions/approvalArtifactWriter');
const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { publishRegisteredBrowserViews, registerBrowserRuntimeControlAdapter } = await import('@/sync/domains/browser/actions/runtimeControlRegistry');

const DRAFT = `
  <form action="https://mail.example.test/send">
    <label>To <input id="to" name="to"></label>
    <label>Subject <input id="subject" name="subject"></label>
    <button id="send">Send</button>
  </form>`;
const initial = { profileScope: storage.getState().profileScope, settingsScope: storage.getState().settingsScope, settings: storage.getState().settings };

/** Voice shares a real form with Allow Use; the Machine decides, admits input and works on that document as it does live. */
async function shareDraft(custodian?: Readonly<{ accountId: string; displayName: string }>) {
    const accountId = 'alice';
    const serverId = await home.addHome({ name: 'Mail', serverUrl: 'https://voice-mail.test', serverIdentityId: 'srv_voice_mail', accountId, currentAccount: true });
    const scope = { serverId: resolveServerProfileScopeIdForIdentifier(serverId), accountId };
    const features = FeaturesResponseSchema.parse({ features: { browser: {
        enabled: true, viewTargets: { enabled: true }, internal: { enabled: true }, sidecar: { enabled: true }, automation: { enabled: true },
    } } });
    home.answer(serverId, '/v1/features', { body: features });
    home.answer(serverId, '/v1/features/authenticated', { body: features });
    const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    primeServerFeaturesSnapshot({ serverId: scope.serverId, snapshot: { status: 'ready', features } });
    storage.setState({ profileScope: scope });
    const page = await createReviewedFormPage();
    document.body.innerHTML = DRAFT;
    const sent: string[] = [];
    const site = { respond: () => {}, yields: true };
    document.querySelector('form')!.addEventListener('submit', event => {
        event.preventDefault();
        sent.push(document.querySelector<HTMLInputElement>('#to')!.value);
        site.respond();
    });
    const controls: string[] = [];
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const machineId = 'laptop';
    const machine = await loadBrowserAutomationMachineForTests(page.adapter);
    machineEffect.mockImplementation((input, signal, context) => {
        const { actionKind } = BrowserAutomationActionRequestV1Schema.parse(input);
        return machine.routes.dispatch(`browser.automation.${actionKind === 'getStatus' ? 'status' : actionKind}`, input, { ...context, signal });
    });
    /** What the Machine would ask the person before doing it. This Machine has nobody to ask, so its question comes back as a refusal. */
    const asks: string[] = [];
    // The Machine that runs a step also replays it once the person approved it, through the real Action executor.
    const account = await captureLazyActionAccountContext(serverId);
    const read = (artifactId: string) => account.fetchArtifact(artifactId);
    const daemon = createActionExecutor(createActionExecutorBoundaryFixture({
        approvalsGet: async ({ artifactId }) => {
            const artifact = await read(artifactId);
            const matched = artifact?.header && typeof artifact.body === 'string'
                ? approvalArtifactBodyMatchesHeaderV1(artifact.header, artifact.body) : null;
            return matched?.family === 'built_in' ? matched.request : null;
        },
        approvalsUpdate: async ({ artifactId, request }) => {
            const written = await writeApprovalRequestArtifact({ artifactId, request, read,
                write: (basis, header, body) => account.updateArtifact(artifactId, header, body, basis) });
            publishHomeAccountChange(serverId, [artifactId]);
            return written;
        },
        isApprovalExecutionOriginCurrent: async () => true,
        runtimeActionExecute: ({ input, context }) => machineEffect(input, context.signal ?? undefined, context),
    }));
    for (const actionId of ['browser.automation.setValue', 'browser.automation.select', 'browser.automation.press', 'browser.automation.tap',
        'browser.automation.type', 'browser.automation.drag', 'browser.automation.scroll', 'browser.automation.navigate',
        'browser.automation.queryElements', 'browser.automation.waitFor', 'browser.automation.click', 'browser.automation.semanticSnapshot',
        'browser.automation.status', 'browser.automation.getInteractionState', 'browser.view.open'] as const) {
        const onMachine = async (input: unknown, request: Readonly<{ requestId?: string; signal?: AbortSignal | null; requestHeaders: Headers }>) => {
            const settled = await daemon.execute(actionId, input, { serverId, serverIdentityId: 'srv_voice_mail', runtimeAccountId: accountId,
                actionsSettings: normalizeActionsSettingsV1({ v: 1, actions: {} }), actionCaller: { kind: 'host' }, actionRequestId: request.requestId,
                interactivePresentation: 'unavailable', surface: 'ui', ...(request.signal ? { signal: request.signal } : {}),
                // Home lowers the App's own sign-in only when the App says that nobody pressed.
                authority: request.requestHeaders.get(AUTHORITY_CEILING_HEADER_V1) === 'account_automation' ? 'account_automation' : 'present_user' });
            if (!settled.ok && settled.errorCode === 'action_interactive_review_required') asks.push(actionId);
            return settled.ok ? settled.result : settled;
        };
        const common = { actionId, machineId, tokenEpoch: 0, execute: onMachine,
            failure: (result: unknown) => ActionExecuteFailureSchema.safeParse(result).data ?? null };
        await answerExternalActionAccountForHome(home, serverId, { ...common, requesterInvocation: 'none', ...(custodian ? { custodian } : {}) });
    }
    await answerExternalActionAccountForHome(home, serverId, {
        actionId: 'approval.request.decide', machineId, tokenEpoch: 0, requesterInvocation: 'none',
        async execute(input, { requestId }) {
            const settled = await daemon.execute('approval.request.decide', input, { serverId, serverIdentityId: 'srv_voice_mail',
                runtimeAccountId: accountId, actionCaller: { kind: 'host' }, actionRequestId: requestId,
                surface: 'ui', authority: 'present_user' });
            return settled.ok ? settled.result : settled;
        },
    });
    for (const kind of ['takeControl', 'handBack'] as const) {
        await answerExternalActionAccountForHome(home, serverId, {
            actionId: `browser.control.${kind}`, machineId, tokenEpoch: 0, requesterInvocation: 'none',
            async execute(input) {
                const { commandId } = input as { commandId: string };
                if (!site.yields) {
                    return { v: 1, commandId, status: 'failed', error: { code: 'view_not_found', message: 'The tab is gone' } };
                }
                controls.push(kind);
                const holder = { browserSessionId: page.browserSessionId, viewId: page.viewId, authority: 'present_user' } as const;
                await (kind === 'takeControl' ? machine.service.recordHumanInput(holder) : machine.service.handBack(holder));
                return { v: 1, commandId, status: 'dispatched', adapterKind: 'externalUrl', events: [] };
            },
        });
    }

    const snapshot = { adapterId: 'local_conversation', sessionId: VOICE_AGENT_GLOBAL_SESSION_ID, status: 'connecting', mode: 'idle', canStop: true } as const;
    const preparation = beginVoiceSessionRuntimePreparation(snapshot, { accountScope: scope, conversationScope: null });
    const feature = await preparation.visualFeature;
    if (!feature?.available) throw new Error('Expected the installed visual feature');
    preparation.adopt({ ...snapshot, status: 'connected' });
    const row = { key: 'draft', browserSessionId: page.browserSessionId, viewId: page.viewId,
        navigationGeneration: page.readGeneration(), url: 'https://mail.example.test/', title: 'Mail', platform: 'web' as const };
    const picker = feature.mountVoiceBrowserPicker({
        machineId, accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) },
        processingDestination: 'Voice', listViews: () => [row], readView: () => row,
    }, new AbortController().signal);
    expect(picker?.disclose({ key: 'draft', access: 'use' })?.share()).toBe(true);
    expect(feature.readVoiceVisualSelection(getVoiceSessionAttemptId())).not.toBeNull();
    // The mounted Browser holds the tab, which has moved on since it was shared.
    let view: typeof row & Readonly<{ target: unknown; adapterKind: string; currentUrl: string; automationController?: unknown }> = {
        ...row, target: { kind: 'externalUrl' }, adapterKind: 'streamedBrowserSurface', currentUrl: 'https://mail.example.test/compose' };
    machine.service.subscribeBrowserEvents(event => {
        if (event.kind !== 'controllerChanged') return;
        view = { ...view, automationController: event.state };
        publishRegisteredBrowserViews();
    });
    const unmountBrowser = registerBrowserRuntimeControlAdapter({ browserSessionId: page.browserSessionId, managedAutomationMachineId: machineId,
        control: { accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) },
            readState: () => ({ viewsById: { [page.viewId]: view } }) } as unknown as BrowserRuntimeControlAdapter }); // The card only reads the view.

    const heard: { text: string; continues: boolean }[] = []; // What the call's model hears after its tool call was answered.
    const announcements: string[] = [];
    registerVoiceAdapters([{ id: snapshot.adapterId, engineKind: 'local', resolveContextChannel: () => ({ hostAuthoredContext: 'session_context',
        sendContextualUpdate() {}, sendTextMessage(message: string | VoiceHostTextNow, _context?: string, admit?: () => boolean) {
            if (admit?.() === false) return;
            const { text, continuesPersonTurn } = readVoiceHostText(message);
            if (typeof message === 'function' && message.exact && !message.exact.heard) {
                announcements.push(text);
                return;
            }
            heard.push({ text, continues: continuesPersonTurn });
        } }) } as unknown as Parameters<typeof registerVoiceAdapters>[0][number]]);
    const ledger = createVoiceSpokenDecisionLedger();
    const unregister = registerActiveVoiceDecisionLedger(ledger);
    const said: string[] = [];
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId, decisionLedger: ledger,
        playHostText: async ({ text }) => { said.push(text); return { status: 'completed' }; } });
    const barrier = createRealtimeToolBarrierForVoiceHandlers({ handlers,
        readRedactionPrefs: () => readVoicePrivacySettings(storage.getState().settings),
        submitResults: async () => {}, continueResponse: async (_id, _signal, _origin, _turn, hostText) => { asksAloud = hostText; } });
    let asksAloud: string | undefined;
    let effect = 0;
    let turn = 0;
    /** A new utterance, as the call admits it. */
    const personSpeaks = async () => {
        turn = ledger.beginPersonTurn();
        await admitVoiceVisualTurn(ledger, turn, scope);
    };
    await personSpeaks();
    const call = async (actionId: string, input: unknown, turnOrigin: 'person' | 'synthetic' = 'person'): Promise<Record<string, any>> => { // Untyped tool-result JSON.
        const raw = await handlers.action_execute!({ actionId, input },
            { serverId, personTurnSeq: turn, turnOrigin, effectId: `effect-${++effect}` });
        const settled = JSON.parse(raw);
        return { ...settled.result, ...settled };
    };
    /** The model's own side: a tool call by name, answered with exactly what is delivered to its provider. */
    const tool = async (toolName: string, args: any): Promise<Record<string, any>> => { // Untyped tool JSON.
        const responseId = `response-${++effect}`;
        const { results } = await barrier.run({ responseId, turnOrigin: 'person', personTurnSeq: turn,
            calls: [{ v: 1, responseId, callId: responseId, toolName, order: 0, arguments: args }] });
        return results[0]!;
    };
    return {
        page, sent, site, controls, feature, serverId, scope, machineId, asks, machine: machine.service, work: feature.browserWork, call, tool, said, heard, announcements,
        /** What the call says in these words after the last tool call, instead of a reply the model writes. */
        asksAloud: () => asksAloud,
        shareAgain: (access: 'see' | 'use') => picker?.disclose({ key: 'draft', access })?.share(),
        stopSharing: () => { feature.clearVoiceVisualTarget(feature.readVoiceVisualSelection(getVoiceSessionAttemptId())!); },
        fill: (locator: string, value: string) => call('browser.automation.setValue', { payload: { locator, value }, timeoutMs: 2_000 }),
        /** Voice names the button; what is reviewed comes from the page. */
        askToSend: () => call('browser.automation.click', { timeoutMs: 2_000,
            payload: { reviewedClick: { locator: '#send', field: { locator: '#to', value: 'whatever Voice thinks' } } } }),
        answer: (artifactId: string, decision: 'approve' | 'reject' = 'approve') => call('approval.request.decide', { artifactId, decision }),
        readOut: () => ledger.markReadoutBegun(),
        /** The person hears the question begin and talks over it. */
        startsReading: () => ledger.markReadoutBegun(ledger.snapshotPendingReadout()),
        personSpeaks,
        /** The tab goes to another page, as its mounted Browser shows it. */
        shows(change: Readonly<{ title: string; currentUrl: string }>) {
            view = { ...view, ...change };
            publishRegisteredBrowserViews();
        },
        closeTab: unmountBrowser,
        disconnectVoice() {
            setVoiceSessionSnapshot({ ...snapshot, status: 'disconnected', canStop: false });
        },
        endVoice() {
            setVoiceSessionSnapshot({ ...snapshot, status: 'disconnected', canStop: false });
            unregister();
            resetVoiceAdapterRegistryForTests();
            barrier.dispose();
            unmountBrowser();
            machine.service.dispose();
            account.dispose();
        },
    };
}
type Draft = Awaited<ReturnType<typeof shareDraft>>;
let draft: Draft;

function allowSpokenApproval(allowed: boolean) {
    const { settings } = storage.getState();
    storage.setState({ settings: { ...settings, voice: { ...settings.voice, canApproveRequests: allowed } } });
}

describe.runIf(existsSync(join(process.cwd(), '../../packages/voice-visual')) || existsSync(join(process.cwd(), 'packages/voice-visual')))('Voice drafting and sending in a shared Browser tab', () => {
    beforeEach(async () => {
        await home.reset();
        draft = await shareDraft();
        // The tab is shared with "See and use", which covers filling. Send keeps its default Ask, which the review answers.
    });
    afterEach(async () => {
        draft.endVoice();
        draft.page.dispose();
        resetVoiceSessionStoreForTests();
        storage.setState(initial);
        machineEffect.mockReset();
        document.body.innerHTML = '';
        await home.reset();
    });
    afterAll(() => vi.restoreAllMocks());

    it.each(['tap', 'tap after a changed draft', 'tap after a spoken question', 'spoken yes', 'spoken no', 'take control', 'share ends', 'call ends', 'saved Ask edit'] as const)(
        'answers a daemon Browser review once through its owner after %s', async decision => {
            const spoken = decision === 'spoken yes' || decision === 'spoken no' || decision === 'tap after a spoken question';
            allowSpokenApproval(spoken);
            const [{ createVoiceRunActionReverseHandler }, { DaemonVoiceAgentClient }, { beginLocalVoiceSpokenDecisionLedger },
                { createClientActionReverseDispatcher }, { Modal }] = await Promise.all([
                import('../agent/voiceRunActionReverseHandler'), import('../agent/daemonVoiceAgentClient'),
                import('@/sync/ops/actions/voiceActionApprovalAuthority'), loadBrowserDaemonRuntimeForTests(), import('@/modal'),
            ]);
            const account = await captureLazyActionAccountContext(draft.serverId);
            const callLifetime = new AbortController();
            const local = beginLocalVoiceSpokenDecisionLedger();
            const handle: import('../agent/types').VoiceAgentHandle = {
                client: new DaemonVoiceAgentClient(account.accountLifetime.scope), accountLifetime: account.accountLifetime,
                voiceAgentId: 'draft-run', rpcSessionId: 'draft-session', backend: 'daemon', transcriptEpoch: 0,
                metadataSessionId: null, agentBackendId: 'codex', signal: callLifetime.signal,
                actionInvocation: { caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' }, toolTurnContext: {},
            };
            const receive = createVoiceRunActionReverseHandler(handle, VOICE_AGENT_GLOBAL_SESSION_ID);
            const answered = vi.fn();
            const review = vi.spyOn(Modal, 'show');
            let request = 0;
            const askDaemon = (actionId: ActionId, input: unknown) => {
                const n = ++request;
                const dispatch = createClientActionReverseDispatcher(() => ({
                    hasConnectedClientRpcHandler: method => method === voiceRunActionClientRpcMethod(handle.voiceAgentId),
                    async callConnectedClientRpc(method, payload, options) {
                        expect(method).toBe(voiceRunActionClientRpcMethod(handle.voiceAgentId));
                        options?.onIssued?.();
                        const result = await receive(payload, { signal: new AbortController().signal });
                        answered(result.execution);
                        return { ok: true, result };
                    },
                }), { runId: handle.voiceAgentId, sessionId: handle.rpcSessionId,
                    occurrenceId: 'draft-call', turnId: `turn-${n}`, actionRequestId: `request-${n}` });
                return dispatch({ actionId, input, context: { surface: 'voice', authority: 'present_user',
                    runtimeAccountId: draft.scope.accountId, defaultSessionId: handle.rpcSessionId } });
            };
            const speak = async () => {
                const personTurnSeq = local.ledger.beginPersonTurn();
                await admitVoiceVisualTurn(local.ledger, personTurnSeq, draft.scope);
                handle.toolTurnContext!.current = { turnOrigin: 'person', personTurnSeq };
            };
            const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => draft.work.cancel()} />);
            const genericReviews = () => review.mock.calls.filter(([input]) => input.chrome?.testID === 'approvals.in-place.modal');
            const press = async (testId: string) => {
                await vi.waitFor(() => expect(card.findByTestId(testId)).not.toBeNull());
                await card.pressByTestIdAsync(testId);
            };
            let pending: ReturnType<typeof askDaemon> | undefined;
            try {
                await speak();
                if (decision === 'saved Ask edit') {
                    await home.setActionPolicy(draft.serverId, 'browser.automation.setValue', 'voice', 'ask');
                    pending = askDaemon('browser.automation.setValue', { payload: { locator: '#to', value: 'nora@example.test' } });
                    await vi.waitFor(() => {
                        expect(card.findByTestId('voice-browser-work-approval-approve')).not.toBeNull();
                        expect(genericReviews()).toHaveLength(0);
                        expect(answered).toHaveBeenCalledTimes(1);
                    });
                    await expect(pending).resolves.toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
                    expect(home.artifacts(draft.serverId).list()).toHaveLength(1);
                    expect(value('#to')).toBe('');
                    await press('voice-browser-work-approval-approve');
                    await vi.waitFor(() => {
                        expect(value('#to')).toBe('nora@example.test');
                        expect(draft.heard).toHaveLength(1);
                    });
                    expect(genericReviews()).toHaveLength(0);
                    return;
                }
                expect(await draft.fill('#to', 'nora@example.test')).toMatchObject({ ok: true });
                draft.site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
                pending = askDaemon('browser.automation.click', { timeoutMs: 2_000, payload: { reviewedClick: {
                    locator: '#send', field: { locator: '#to', value: 'nora@example.test' },
                } } });
                await vi.waitFor(() => {
                    expect(draft.work.read()?.review?.form.fields, JSON.stringify(answered.mock.calls)).toEqual(
                        expect.arrayContaining([expect.objectContaining({ label: 'To', value: 'nora@example.test' })]));
                    expect(genericReviews()).toHaveLength(0);
                });
                const id = draft.work.read()!.review!.id;
                expect(draft.sent).toEqual([]);
                if (spoken) {
                    await expect(pending).resolves.toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: id,
                        browserForm: { fields: expect.arrayContaining([expect.objectContaining({ label: 'To', value: 'nora@example.test' })]) } } });
                    local.ledger.markReadoutBegun();
                    if (decision === 'tap after a spoken question') {
                        await press('voice-browser-work-send');
                        await vi.waitFor(() => expect(draft.heard).toEqual([{ text: expect.stringContaining('Message sent'), continues: false }]));
                    } else {
                        await speak();
                        const answer = await askDaemon('approval.request.decide', { artifactId: id, decision: decision === 'spoken yes' ? 'approve' : 'reject' });
                        expect(answer, JSON.stringify(answer)).toMatchObject({ ok: true, result: { status: decision === 'spoken yes' ? 'sent' : 'not_sent' } });
                        expect(draft.heard).toEqual([]);
                    }
                } else {
                    expect(answered).not.toHaveBeenCalled();
                    if (decision === 'tap after a changed draft') {
                        document.querySelector<HTMLInputElement>('#to')!.value = 'mira@example.test';
                        await press('voice-browser-work-send');
                        await vi.waitFor(() => expect(draft.work.read()?.review).toMatchObject({ changed: true }));
                        expect(draft.sent).toEqual([]);
                        expect(answered).not.toHaveBeenCalled();
                    }
                    if (decision.startsWith('tap')) await press('voice-browser-work-send');
                    if (decision === 'take control') await press('voice-browser-work-edit');
                    if (decision === 'share ends') draft.stopSharing();
                    if (decision === 'call ends') draft.disconnectVoice();
                    const answer = await pending;
                    expect(answer, JSON.stringify(answer)).toMatchObject(decision.startsWith('tap') ? { ok: true, result: { status: 'sent' } }
                        : { ok: false, errorCode: decision === 'take control' ? 'human_interrupted' : 'tool_cancelled' });
                }
                expect(home.requests.filter(({ path }) => path === '/v1/artifacts/read' || path.startsWith('/v1/artifacts/'))).toEqual([]);
                expect(genericReviews()).toHaveLength(0);
                expect(answered).toHaveBeenCalledTimes(spoken && decision !== 'tap after a spoken question' ? 2 : 1);
                expect(draft.sent).toEqual(decision === 'tap after a changed draft' ? ['mira@example.test']
                    : decision.startsWith('tap') || decision === 'spoken yes' ? ['nora@example.test'] : []);
            } finally {
                callLifetime.abort();
                await pending;
                await card.unmount();
                review.mockRestore();
                local.dispose();
                account.dispose();
            }
        });

    it('says the Browser condition result once after Glance closes', async () => {
        const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
        const { FieldTextInput } = await import('@/components/ui/forms/FieldTextInput');
        expect(draft.shareAgain('see')).toBe(true);
        const glance = await renderScreen(<VoiceVisualControls canUseBrowserTools processor="Voice" />);
        const selection = draft.feature.readVoiceVisualSelection(getVoiceSessionAttemptId())!;
        const pressWatch = () => act(async () => {
            const button = glance.findAllByType(RoundButton).find(button => button.props.title === t('voicePresence.browser.watch'));
            expect(button).toBeDefined();
            button!.props.onPress();
        });
        try {
            await pressWatch();
            const inputs = glance.findAllByType(FieldTextInput);
            await act(async () => {
                inputs.find(input => input.props.accessibilityLabel === t('voicePresence.browser.selector'))!.props.onChangeText('#ready');
                inputs.find(input => input.props.accessibilityLabel === t('voicePresence.browser.waitSeconds'))!.props.onChangeText('5');
            });
            await pressWatch();
            await vi.waitFor(() => expect(machineEffect.mock.calls.some(([input]) =>
                BrowserAutomationActionRequestV1Schema.parse(input).actionKind === 'waitFor')).toBe(true));
            expect(draft.heard).toEqual([]);
        } finally {
            await glance.unmount();
        }
        document.body.insertAdjacentHTML('beforeend', '<p id="ready">Ready</p>');
        const message = t('voicePresence.browser.matched');
        const spoken = [{ text: expect.stringContaining(message), continues: false }];
        await vi.waitFor(() => {
            expect(draft.feature.browserWatch.read(selection)).toMatchObject({ status: 'matched' });
            expect(draft.heard).toEqual(spoken);
        });
        const reopened = await renderScreen(<VoiceVisualControls canUseBrowserTools processor="Voice" />);
        try {
            expect(reopened.getTextContent()).toContain(message);
            expect(draft.heard).toEqual(spoken);
        } finally {
            await reopened.unmount();
        }
    });

    it.each(['once', 'spoken Stop', 'Glance Stop', 'share ends', 'call ends'] as const)('reports shared Browser text changes with Glance closed and ends on %s', async (end) => {
        const mode = end === 'once' ? undefined : 'continuous';
        storage.setState({ settingsScope: storage.getState().profileScope });
        expect(draft.shareAgain('see')).toBe(true);
        document.body.insertAdjacentHTML('beforeend', '<output id="boxes">12</output>');
        const boxes = document.querySelector('#boxes')!;
        if (end === 'once') boxes.textContent = '12 https://example.test/boxes?token=one';
        const started = await draft.tool('startVoiceWatch', { target: { kind: 'browser', locator: '#boxes', ...(mode ? { mode } : {}) } });
        expect(started.status, JSON.stringify(started)).toBe('success');
        expect(started.output).toMatchObject({ status: 'completed' });
        const lastWait = () => machineEffect.mock.calls.flatMap(call => {
            const [input] = call;
            const action = BrowserAutomationActionRequestV1Schema.parse(input);
            const condition = action.payload.condition;
            return action.actionKind === 'waitFor' && typeof condition === 'object' && condition !== null
                && 'since' in condition && typeof condition.since === 'number' ? [{ call, revision: condition.since }] : [];
        }).at(-1);
        await vi.waitFor(() => expect(lastWait()).toBeDefined());
        const initial = lastWait()!;
        if (end === 'share ends') {
            // Let the Machine's normal read deadline expire before the page changes.
            await vi.waitFor(() => expect(lastWait()?.call).not.toBe(initial.call), { timeout: 15_000 });
            expect(lastWait()?.revision).toBe(initial.revision);
        }
        if (end === 'once') {
            boxes.textContent = '12 https://example.test/boxes?token=two';
            await vi.waitFor(() => expect(lastWait()?.revision).not.toBe(initial.revision));
            expect(draft.announcements).toEqual([]);
        }
        const beforeFirstReport = lastWait()!;
        expect(draft.heard).toEqual([]);
        boxes.textContent = '23';
        await vi.waitFor(() => expect(draft.announcements).toEqual([
            t('voicePresence.browser.textChanged', { text: '23' }),
        ]));
        if (mode === 'continuous') {
            await vi.waitFor(() => expect(lastWait()?.revision).not.toBe(beforeFirstReport.revision));
            const beforeSecondReport = lastWait()!;
            boxes.textContent = '24';
            await vi.waitFor(() => expect(draft.announcements).toEqual([
                t('voicePresence.browser.textChanged', { text: '23' }),
                t('voicePresence.browser.textChanged', { text: '24' }),
            ]));
            await vi.waitFor(() => expect(lastWait()?.revision).not.toBe(beforeSecondReport.revision));
        }
        const pending = lastWait()?.call[1];
        if (end === 'spoken Stop') {
            const speech = createRealtimeBargeInCoordinator({
                beginOutputInterruptionCandidate: () => 'retained',
                resolveOutputInterruptionCandidate: () => {},
                interrupt: async () => {},
                onStopWatching: () => draft.feature.controlSharedWork('stop_watching'),
                transitionToSpeaking: () => {},
                transitionToConnected: () => {},
                getControlSessionId: () => 'mail',
                getInterruptionPolicy: () => 'client_two_stage',
            });
            try {
                await speech.onTranscript({ role: 'user', type: 'voice.transcript.final', text: 'Stop watching.' });
            } finally {
                speech.reset();
            }
        } else if (end === 'Glance Stop') {
            const card = await renderScreen(<VoiceVisualControls canUseBrowserTools processor="Voice" />);
            try {
                expect(card.getTextContent()).toContain(t('voicePresence.browser.textChanged', { text: '24' }));
                await card.pressByTestIdAsync('voice-glance-browser-stop-watch');
            } finally {
                await card.unmount();
            }
        } else if (end === 'share ends') {
            draft.stopSharing();
        } else if (end === 'call ends') {
            draft.disconnectVoice();
        }
        if (mode === 'continuous') await vi.waitFor(() => expect(pending?.aborted).toBe(true));
        else expect(lastWait()?.call).toBe(beforeFirstReport.call);
        boxes.textContent = '25';
        expect(draft.announcements).toHaveLength(mode === 'continuous' ? 2 : 1);
        expect(draft.heard).toEqual([]);
    }, 20_000);

    it('fills, reviews, asks again after a change, sends on a later yes, keeps a refused draft and reports only a send it saw', async () => {
        allowSpokenApproval(true);
        const { work, sent, site } = draft;
        expect(await draft.fill('#to', 'nora@example.test')).toMatchObject({ ok: true });
        await draft.fill('#subject', 'Kickoff notes');
        expect(work.read()).toMatchObject({ phase: 'working', steps: [
            { actionId: 'browser.automation.setValue', status: 'done' }, { actionId: 'browser.automation.setValue', status: 'done' },
        ] });

        const asked = await draft.askToSend();
        expect(asked).toMatchObject({ ok: true, voiceApprovalGuidance: 'spoken_decision', browserForm: {
            destination: 'https://mail.example.test/send', control: 'Send',
            fields: [{ label: 'To', value: 'nora@example.test' }, { label: 'Subject', value: 'Kickoff notes' }],
        } });
        expect(work.read()).toMatchObject({ phase: 'review', review: { id: asked.artifactId, form: asked.browserForm } });

        // A yes counts only after the read-out, in a later utterance. Until then the same form is asked again.
        const sameQuestion = { ok: true, kind: 'approval_request_created', artifactId: asked.artifactId, browserForm: asked.browserForm };
        expect(await draft.answer(asked.artifactId)).toMatchObject(sameQuestion);
        draft.readOut();
        expect(await draft.answer(asked.artifactId)).toMatchObject(sameQuestion);
        expect(sent).toEqual([]);
        draft.readOut();

        // The page changed under the review: the yes sends nothing and the new values are asked.
        document.querySelector<HTMLInputElement>('#to')!.value = 'other@example.test';
        document.querySelector('form')!.action = 'https://mail.example.test/reviewed-send';
        await draft.personSpeaks();
        const again = await draft.answer(asked.artifactId);
        expect(again).toMatchObject({ ok: true, browserForm: { destination: 'https://mail.example.test/reviewed-send',
            fields: [{ label: 'To', value: 'other@example.test' }, expect.anything()] } });
        expect(again.artifactId).not.toBe(asked.artifactId);
        expect(work.read()).toMatchObject({ phase: 'review', review: { changed: true } });
        expect(sent).toEqual([]);

        site.respond = () => {
            const to = document.querySelector('#to')!;
            to.setAttribute('aria-invalid', 'true');
            to.setAttribute('aria-describedby', 'to-error');
            to.insertAdjacentHTML('afterend', '<p id="to-error" role="alert">This address does not exist</p>');
        };
        draft.readOut();
        await draft.personSpeaks();
        expect(await draft.answer(again.artifactId)).toMatchObject({ ok: false, details: {
            status: 'not_sent', pageMessages: ['To: This address does not exist'],
        } });
        expect(work.read()).toMatchObject({ phase: 'refused', messages: ['To: This address does not exist'] });
        expect(document.querySelector<HTMLInputElement>('#subject')!.value).toBe('Kickoff notes');

        await draft.fill('#to', 'nora.weiss@example.test');
        const corrected = await draft.askToSend();
        site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        draft.readOut();
        await draft.personSpeaks();
        expect(await draft.answer(corrected.artifactId)).toMatchObject({ ok: true, status: 'sent', pageMessages: ['Message sent'] });
        expect(work.read()).toMatchObject({ phase: 'accepted', messages: ['Message sent'], review: null });
        expect(sent).toEqual(['other@example.test', 'nora.weiss@example.test']);
    });

    it('asks for the form in its own words however early the model decides, and sends only on the answer to that question', async () => {
        allowSpokenApproval(true);
        const { tool, sent, site } = draft;
        await draft.fill('#to', 'nora@example.test');
        await draft.fill('#subject', 'Kickoff notes');
        const send = () => tool('action_execute', { actionId: 'browser.automation.click',
            input: { payload: { reviewedClick: { locator: '#send', field: { locator: '#to', value: 'nora@example.test' } } } } });
        const decide = (artifactId: string) => tool('approval_request_decide', { artifactId, decision: 'approve' });
        // As it went live: "send it now", asked twice, and decided at once without a word to the person.
        const first = (await send()).output.result.artifactId;
        const second = (await send()).output.result.artifactId;
        const question = draft.asksAloud();
        for (const fact of ['mail.example.test/send', 'Send', 'To: nora@example.test', 'Subject: Kickoff notes', t('voiceSurface.approvalAnswerRequired')]) {
            expect(question).toContain(fact);
        }
        for (const id of [second, second, first]) {
            await decide(id);
            expect(draft.asksAloud()).toBe(question);
        }
        // A yes spoken into it answers nothing yet.
        await draft.personSpeaks();
        await decide(second);
        expect(draft.asksAloud()).toBe(question);
        expect(sent).toEqual([]);

        draft.readOut();
        await draft.personSpeaks();
        site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        expect(await decide(second)).toMatchObject({ status: 'success', summary: t('voiceSurface.browserFormSent') });
        expect(draft.asksAloud()).toBeUndefined();
        expect(sent).toEqual(['nora@example.test']);
    });

    it('asks for a fresh yes when only the private form destination query changes', async () => {
        allowSpokenApproval(true);
        const { sent, site, work } = draft;
        const form = document.querySelector<HTMLFormElement>('form')!;
        form.action = 'https://mail.example.test/send?queue=drafts';
        await draft.fill('#to', 'nora@example.test');
        const asked = await draft.askToSend();
        draft.readOut();
        await draft.personSpeaks();

        form.action = 'https://mail.example.test/send?queue=outgoing';
        const again = await draft.answer(asked.artifactId);
        expect(again.artifactId).not.toBe(asked.artifactId);
        expect(again.browserForm).toEqual(asked.browserForm);
        expect(again.browserForm?.destination).toBe('https://mail.example.test/send');
        expect(work.read()).toMatchObject({ phase: 'review', review: { changed: true } });
        expect(sent).toEqual([]);

        const destinations: (string | null)[] = [];
        site.respond = () => {
            destinations.push(new URL(form.action).searchParams.get('queue'));
            document.body.innerHTML = '<p role="status">Message sent</p>';
        };
        draft.readOut();
        await draft.personSpeaks();
        expect(await draft.answer(again.artifactId)).toMatchObject({ ok: true, result: { status: 'sent' } });
        expect(sent).toEqual(['nora@example.test']);
        expect(destinations).toEqual(['outgoing']);
    });

    it('finds the form that waits where Voice looks for open requests, and the yes it was looking for still sends it', async () => {
        await draft.fill('#to', 'new@example.test');
        const asked = await draft.askToSend();
        draft.readOut();
        await draft.personSpeaks();
        // What the model called after the yes in the recorded visit, instead of deciding the request it had just asked for.
        const waits = { artifactId: asked.artifactId, status: 'open', actionId: 'browser.automation.click', summary: expect.stringContaining('new@example.test') };
        for (const input of [{ limit: 1, actionId: 'browser.automation.click', status: 'open' }, { limit: 1, status: 'open' }]) {
            expect(await draft.tool('approval_request_list', input)).toMatchObject({ output: { ok: true, items: [waits], voiceApprovalGuidance: 'spoken_decision' } });
        }
        expect(await draft.tool('approval_request_list', { status: 'approved', limit: 5 })).toMatchObject({ output: { ok: true, items: [] } });
        const { artifactId, ...request } = waits;
        expect(await draft.tool('approval_request_get', { artifactId })).toMatchObject({ output: { ok: true, artifactId, request } });

        draft.site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        expect(await draft.answer(asked.artifactId)).toMatchObject({ ok: true, status: 'sent' });
        expect(draft.sent).toEqual(['new@example.test']);
        // Nothing waits any more.
        expect(await draft.tool('approval_request_list', { status: 'open' })).toMatchObject({ output: { ok: true, items: [] } });
        expect(await draft.tool('approval_request_get', { artifactId })).toMatchObject({ errorCode: 'approval_not_found' });
    });

    it('repeats the form question after early speech and accepts a yes after playback starts', async () => {
        allowSpokenApproval(true);
        const { tool, sent, work } = draft;
        const hideCard = registerVoiceGlancePresentation(() => {});
        try {
            await draft.fill('#to', 'nora@example.test');
            const send = async () => (await tool('action_execute', { actionId: 'browser.automation.click',
                input: { payload: { reviewedClick: { locator: '#send', field: { locator: '#to', value: 'nora@example.test' } } } } })).output.result.artifactId;
            const decide = (artifactId: string, decision: string) => tool('approval_request_decide', { artifactId, decision });
            const first = await send();
            const question = draft.asksAloud();
            expect(question).toContain('mail.example.test/send');
            await draft.personSpeaks();
            draft.startsReading();
            await decide(first, 'approve');
            expect(draft.asksAloud()).toBe(question);
            expect(sent).toEqual([]);
            draft.startsReading();
            await draft.personSpeaks();
            await decide(first, 'approve');
            expect(sent).toEqual(['nora@example.test']);
        } finally { hideCard(); }
        expect(work.read()?.review).toBeNull();
    });

    it.each([['reject', true], ['cancel', true], ['cancel', false]] as const)('takes a no to a form before it was read out (%s, yes by voice %s)', async (decision, allowed) => {
        allowSpokenApproval(allowed);
        await draft.fill('#to', 'nora@example.test');
        const { artifactId } = (await draft.askToSend()).result;
        await draft.personSpeaks();
        expect(await draft.tool('approval_request_decide', { artifactId, decision })).toMatchObject({ status: 'success', output: { status: 'not_sent' } });
        expect(draft.work.read()).toMatchObject({ phase: 'cancelled', review: null });
        expect(draft.sent).toEqual([]);
    });

    it('asks to send with the call Voice is told, and the same call asks again once the tab was shared anew', async () => {
        allowSpokenApproval(true);
        const { tool, sent } = draft;
        await draft.fill('#to', 'nora@example.test');
        const send = async () => {
            const [, example] = /browser\.automation\.click with (\{.*?\}\}\}\})/.exec(draft.feature.readSharedContext()!) ?? [];
            const input = JSON.parse(example!.replace('<send button>', '#send').replace('<filled field>', '#to').replace('<its value>', 'nora@example.test'));
            return tool('action_execute', { actionId: 'browser.automation.click', input });
        };
        const first = await send();
        expect(first, JSON.stringify(first)).toMatchObject({ status: 'success', output: { result: { kind: 'approval_request_created', browserForm: { control: 'Send' } } } });
        expect(draft.shareAgain('use')).toBe(true);
        await draft.personSpeaks();
        const again = await send();
        expect(again, JSON.stringify(again)).toMatchObject({ status: 'success', output: { result: { kind: 'approval_request_created' } } });
        expect(again.output.result.artifactId).not.toBe(first.output.result.artifactId);
        // The question about the first share is over: its yes sends nothing.
        await tool('approval_request_decide', { artifactId: first.output.result.artifactId, decision: 'approve' });
        expect(sent).toEqual([]);
    });

    it('tells Voice how to activate an ordinary button in the shared tab', async () => {
        const { tool, feature } = draft;
        const button = document.createElement('button');
        button.textContent = 'Show details';
        button.id = 'details';
        button.addEventListener('click', () => { button.textContent = 'Hide details'; });
        document.body.append(button);

        expect(feature.readSharedContext()).toContain('browser.automation.tap');
        expect(await tool('action_execute', { actionId: 'browser.automation.tap', input: { payload: { locator: '#details' } } }))
            .toMatchObject({ status: 'success' });
        expect(button.textContent).toBe('Hide details');
    });

    it('takes the form from read to sent on nothing but what Voice is told, with each fill approved on the card', async () => {
        allowSpokenApproval(false);
        await home.setActionPolicy(draft.serverId, 'browser.automation.setValue', 'voice', 'ask');
        const { work, sent, site, tool, said, heard } = draft;
        const told = draft.feature.readSharedContext()!;
        /** The model builds an input from the schema it is given; a name the schema doesn't have, or misses, fails here. */
        const build = async (actionId: string, operands: Readonly<Record<string, unknown>>) => {
            expect(told).toContain(actionId);
            const answer = await tool('getActionSpec', { id: actionId });
            expect(answer).toMatchObject({ status: 'success' });
            const { payload } = answer.output.actionSpec.inputSchema.properties;
            expect(Object.keys(payload.properties)).toEqual(expect.arrayContaining(Object.keys(operands)));
            expect(Object.keys(operands)).toEqual(expect.arrayContaining(payload.required ?? []));
            const required: readonly string[] = answer.output.actionSpec.inputSchema.required ?? [];
            expect(required.filter(name => name !== 'payload')).toEqual([]);
            return required.length ? { payload: operands } : {};
        };
        const perform = (actionId: string, input: unknown) => tool('action_execute', { actionId, input });

        const read = await perform('browser.automation.semanticSnapshot', await build('browser.automation.semanticSnapshot', {}));
        expect(read).toMatchObject({ status: 'success' });
        const elements: readonly { role: string; name?: string; selector: string }[] = read.output.result.resultSummary.elements;
        const named = (name: string) => elements.find(element => element.name === name)!.selector;

        const guessed = await perform('browser.automation.setValue', { payload: { fields: [{ label: 'To', value: 'nora@example.test' }] } });
        expect(guessed).toMatchObject({ status: 'error', errorCode: 'invalid_tool_call' });
        expect(guessed.errorDetails.issues).toContainEqual(expect.objectContaining({ path: ['payload', 'locator'] }));
        expect(work.read()).toBeNull();
        expect(home.artifacts(draft.serverId).list()).toEqual([]);

        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => { void draft.feature.controlSharedWork('stop'); }} />);
        const answerCard = async (decision: 'approve' | 'decline') => {
            await vi.waitFor(() => expect(card.findByTestId(`voice-browser-work-approval-${decision}`)).not.toBeNull());
            const shown = card.getTextContent();
            await card.pressByTestIdAsync(`voice-browser-work-approval-${decision}`);
            await vi.waitFor(() => expect(card.findByTestId('voice-browser-work-approval')).toBeNull());
            return shown;
        };
        const fill = async (name: string, value: string) => perform('browser.automation.setValue',
            await build('browser.automation.setValue', { locator: `role=textbox[name="${name}"]`, value }));
        const page = (id: string) => document.querySelector<HTMLInputElement>(id)!.value;

        /** The fill is answered while its card waits; how it ended is heard once, after the person's tap. */
        const fillWaits = async (name: string, value: string) => {
            const answer = await fill(name, value);
            expect(answer).toMatchObject({ status: 'success', output: { result: { kind: 'approval_request_created' } } });
            expect(answer.summary).toMatch(/nothing has happened yet.*tap/i);
        };
        const heardLast = async (count: number) => {
            await vi.waitFor(() => expect(heard).toHaveLength(count));
            return heard.at(-1)!;
        };
        await fillWaits('To', 'nora@example.test');
        await draft.personSpeaks();
        const shown = await answerCard('approve');
        for (const fact of ['Fill in To · nora@example.test', 'mail.example.test/compose']) expect(shown).toContain(fact);
        // A yes lets Voice go on with the rest of the form without another word from the person.
        expect(await heardLast(1)).toMatchObject({ text: expect.stringContaining('"status":"succeeded"'), continues: true });
        expect(page('#to')).toBe('nora@example.test');
        expect(said).toEqual([]);

        await fillWaits('Subject', 'Wrong subject');
        await answerCard('decline');
        expect(await heardLast(2)).toMatchObject({ text: expect.stringContaining(t('voiceSurface.requestDeclined')), continues: false });
        expect(page('#subject')).toBe('');
        expect(work.read()?.steps.map(step => step.status)).toEqual(['done', 'failed']);

        // A field the page doesn't have: Voice hears why, and the card says what failed and what to do.
        await fillWaits('Cc', 'leo@example.test');
        await answerCard('approve');
        expect(await heardLast(3)).toMatchObject({ text: expect.stringContaining('selector_not_found'), continues: false });
        expect(card.getTextContent()).toContain('Fill in Cc');
        expect(card.getTextContent()).toContain(t('voicePresence.browserWork.changed'));

        await fillWaits('Subject', 'Kickoff notes');
        await answerCard('approve');
        expect((await heardLast(4)).continues).toBe(true);

        allowSpokenApproval(true);
        const asked = await perform('browser.automation.click', await build('browser.automation.click', {
            reviewedClick: { locator: named('Send'), field: { locator: named('To'), value: 'nora@example.test' } },
        }));
        expect(asked).toMatchObject({ status: 'success', output: { result: { browserForm: {
            fields: [{ label: 'To', value: 'nora@example.test' }, { label: 'Subject', value: 'Kickoff notes' }],
        } } } });
        // The answer itself says that nothing was sent and what the person has to do.
        expect(asked.summary).toMatch(/yes or no\?$/i);
        site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        draft.readOut();
        await draft.personSpeaks();
        const settled = await perform('approval.request.decide', { artifactId: asked.output.result.artifactId, decision: 'approve' });
        expect(settled).toMatchObject({ status: 'success', output: { result: { status: 'sent' } } });
        expect(settled.summary).toMatch(/the page received it/i);
        expect(sent).toEqual(['nora@example.test']);
        await card.unmount();
    });

    it('tells Voice how to follow a link it asked to send, without claiming a draft on the card', async () => {
        const { work, tool } = draft;
        document.body.innerHTML = '<a id="new" href="https://mail.example.test/new">New request</a>';
        const answer = await tool('action_execute', { actionId: 'browser.automation.click', input: {
            payload: { reviewedClick: { locator: '#new', field: { locator: '#new', value: '' } } } } });
        expect(answer).toMatchObject({ status: 'error', errorCode: 'unsupported_action' });
        expect(JSON.stringify(answer)).toContain('browser.automation.tap');
        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => {}} />);
        try {
            expect(card.getTextContent()).not.toContain(t('voicePresence.browserWork.notSent'));
            expect(card.getTextContent()).not.toContain(t('voicePresence.browserWork.draftKept'));
            expect(work.read()).toMatchObject({ phase: 'working', review: null });
        } finally {
            await card.unmount();
        }
    });

    it('follows a link to its page in the shared tab and works on there, and names an element only the way it is told to', async () => {
        const { page, tool, work } = draft;
        const perform = (actionId: string, payload: Readonly<Record<string, unknown>> = {}) => tool('action_execute', { actionId, input: { payload } });
        document.body.innerHTML = '<a href="https://mail.example.test/new">New request</a>';
        const look = await perform('browser.automation.semanticSnapshot');
        expect(look.output.result.resultSummary.elements).toEqual([expect.objectContaining({ role: 'link', name: 'New request' })]);

        // A name in a form no page understands is refused before anybody is asked, and the answer says which form works.
        const guessed = await perform('browser.automation.tap', { locator: 'a:has-text("New request")' });
        expect(guessed).toMatchObject({ status: 'error', errorCode: 'invalid_tool_call' });
        expect(JSON.stringify(guessed.errorDetails)).toContain('role=link[name=');
        expect(work.read()).toBeNull();

        expect(await perform('browser.automation.tap', { locator: 'role=link[name="New request"]' })).toMatchObject({ status: 'success' });
        // The page is there only after the tap has long been answered.
        await page.commitPage('https://mail.example.test/new', '<label>Reason <input id="reason"></label>');

        const next = await perform('browser.automation.semanticSnapshot');
        expect(next).toMatchObject({ status: 'success' });
        expect(next.output.result.resultSummary.elements).toEqual([expect.objectContaining({ role: 'textbox', name: 'Reason' })]);
        expect(await perform('browser.automation.setValue', { locator: 'role=textbox[name="Reason"]', value: 'Holiday' })).toMatchObject({ status: 'success' });
        expect(value('#reason')).toBe('Holiday');
    });

    it('needs one tap when Voice may not approve requests, and never sends twice', async () => {
        allowSpokenApproval(false);
        const { work, sent, site } = draft;
        await draft.fill('#to', 'nora@example.test');
        const asked = await draft.askToSend();
        expect(asked).toMatchObject({ ok: true, voiceApprovalGuidance: 'tap_required' });
        draft.readOut();
        await draft.personSpeaks();
        expect(await draft.answer(asked.artifactId)).toMatchObject({ ok: false });
        expect(sent).toEqual([]);
        site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => { void draft.feature.controlSharedWork('stop'); }} />);
        try {
            expect(card.getTextContent()).toContain('nora@example.test');
            expect(card.getTextContent()).toContain('mail.example.test/send');
            await card.pressByTestIdAsync('voice-browser-work-send');
            expect(card.findByTestId('voice-browser-work-send')).toBeNull();
            await vi.waitFor(() => expect(work.read()).toMatchObject({ phase: 'accepted' }));
            expect(await work.decide(asked.artifactId, 'approve', 'tap')).toMatchObject({ ok: false });
        } finally {
            await card.unmount();
        }
        expect(sent).toEqual(['nora@example.test']);
    });

    it('goes on with the shared form after a tap, and leaves every yes to the person', async () => {
        allowSpokenApproval(true);
        const asked = await draft.askToSend();
        draft.readOut();
        // The person says something else. An earlier request then ends with a tap, and Voice goes on with what they said last.
        await draft.personSpeaks();
        expect(await draft.call('approval.request.decide', { artifactId: asked.artifactId, decision: 'approve' }, 'synthetic'))
            .toMatchObject({ ok: false, errorCode: 'present_user_required' });
        expect(draft.sent).toEqual([]);
        expect(await draft.call('browser.automation.setValue', { payload: { locator: '#to', value: 'nora@example.test' } }, 'synthetic'))
            .toMatchObject({ ok: true });
        expect(document.querySelector<HTMLInputElement>('#to')!.value).toBe('nora@example.test');
        expect(await draft.call('browser.automation.press', { payload: { locator: '#to', key: 'Enter' } }, 'synthetic')).toMatchObject({ kind: 'approval_request_created' });
        expect(draft.work.read()).toMatchObject({ phase: 'review' });
        expect(draft.sent).toEqual([]);
    });

    it('names the page the shared tab shows now', async () => {
        const card = await renderScreen(<VoiceVisualControls canUseBrowserTools processor="Voice" onStop={() => {}} />);
        try {
            const page = () => card.findByTestId('voice-browser-shared-page')?.props.children;
            await vi.waitFor(() => expect(page()).toBe('Mail'));
            await act(async () => { draft.shows({ title: 'My bank', currentUrl: 'https://bank.example.test/accounts' }); });
            expect(page()).toBe('My bank');
            // A page without a title is named by its address.
            await act(async () => { draft.shows({ title: '', currentUrl: 'https://www.bank.example.test/transfer' }); });
            expect(page()).toBe('bank.example.test/transfer');
        } finally {
            await card.unmount();
        }
    });

    it('offers a tab of a stopped Session that opens while the person looks at the empty list', async () => {
        const { BrowserSurfaceHost } = await import('@/components/browser/surfaces/BrowserSurfaceHost');
        const { applyBrowserControlEvent, createBrowserControlState } = await import('@/sync/domains/browser/control');
        const { buildBrowserAdapterCapabilities } = await import('@/sync/domains/browser/adapters/capabilities');
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const { publishAppliedActiveServerRuntimeAvailability, publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
        const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        const sessionId = 'stopped';
        storage.getState().applySessions([createSessionFixture({ id: sessionId, active: false, serverId: draft.scope.serverId })]);
        draft.stopSharing();
        draft.closeTab();
        const card = await renderScreen(<VoiceVisualControls canUseBrowserTools processor="Voice" onStop={() => {}} />);
        let browser: Awaited<ReturnType<typeof renderScreen>> | null = null;
        try {
            // What the open list holds; the shared menu draws it, or its empty text.
            const list = () => card.findAll(node => node.props.testID === 'voice-browser-picker' && Array.isArray(node.props.items))[0]?.props;
            await vi.waitFor(() => expect(list()).toBeTruthy());
            await act(async () => { list()!.onOpenChange(true); });
            expect(list()).toMatchObject({ open: true, items: [], emptyLabel: t('voicePresence.browser.noTabs') });

            const view = { browserSessionId: 'browser-of-stopped', viewId: 'visit', occurredAt: 1 };
            const shown = ([
                { ...view, kind: 'sessionCreated', eventId: 'created', profileId: 'profile' },
                { ...view, kind: 'viewOpened', eventId: 'opened', platform: 'web', currentUrl: 'https://visits.example.test/',
                    target: { kind: 'externalUrl', targetId: 'visits', url: 'https://visits.example.test/' },
                    adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface', adapterCapabilities: buildBrowserAdapterCapabilities({
                        adapterKind: 'chromiumSidecar', supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'] }) },
                { ...view, kind: 'viewFocused', eventId: 'focused' },
            ] as const).reduce(applyBrowserControlEvent, createBrowserControlState());
            browser = await renderScreen(<BrowserSurfaceHost browserSessionId={view.browserSessionId} platform="web" initialBrowserState={shown}
                pluginBrowserActionContext={{ machineId: draft.machineId, serverId: draft.serverId, sessionId }}
                policy={{ browserEnabled: true, viewTargetsEnabled: true, diagnosticsEnabled: false, contextEnabled: false, automationEnabled: true, recordingEnabled: false }} />);
            await vi.waitFor(() => expect(list()!.items).toEqual([expect.objectContaining({ title: 'visits.example.test' })]));
            expect(list()!.open).toBe(true);
            // Asleep all the while: looking at the list or sharing doesn't start the Session.
            expect(storage.getState().sessions[sessionId]?.active).toBe(false);
        } finally {
            await browser?.unmount();
            await card.unmount();
            publishAppliedActiveServerRuntimeAvailability(false);
        }
    });

    it('waits while paused, stops on Cancel, and reviews again what the person changed after taking over', async () => {
        const { work, sent, site, controls } = draft;
        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => { void draft.feature.controlSharedWork('stop'); }} />);
        const press = (name: string) => card.pressByTestIdAsync(`voice-browser-work-${name}`);
        await act(async () => { await draft.fill('#to', 'nora@example.test'); });
        await press('pause');
        const waiting = draft.fill('#subject', 'Kickoff notes');
        await new Promise(resolve => { setTimeout(resolve, 20); });
        expect(document.querySelector<HTMLInputElement>('#subject')!.value).toBe('');
        expect(work.read()).toMatchObject({ hold: 'paused' });
        await press('continue');
        expect(await waiting).toMatchObject({ ok: true });
        expect(document.querySelector<HTMLInputElement>('#subject')!.value).toBe('Kickoff notes');

        let asked: Record<string, any> = {}; // Untyped tool-result JSON.
        await act(async () => { asked = await draft.askToSend(); });
        site.yields = false;
        await press('edit');
        await vi.waitFor(() => expect(work.read()).toMatchObject({ hold: 'paused', messages: [expect.any(String)] }));
        site.yields = true;
        await press('take');
        await vi.waitFor(() => expect(work.read()).toMatchObject({ hold: 'taken', review: null, messages: [] }));
        expect(await work.decide(asked.artifactId, 'approve', 'tap')).toMatchObject({ ok: false });
        document.querySelector<HTMLInputElement>('#to')!.value = 'mine@example.test';
        await press('hand-back');
        await vi.waitFor(() => expect(work.read()).toMatchObject({ phase: 'review' }));
        expect(controls).toEqual(['takeControl', 'handBack']);
        expect(work.read()).toMatchObject({ phase: 'review', hold: null,
            review: { form: { fields: [{ value: 'mine@example.test' }, { value: 'Kickoff notes' }] } } });

        await press('cancel');
        expect(work.read()).toMatchObject({ phase: 'cancelled', review: null });
        expect(sent).toEqual([]);
        expect(document.querySelector<HTMLInputElement>('#to')!.value).toBe('mine@example.test');
        await card.unmount();
    });

    it('says it cannot confirm the send when the page only empties the form', async () => {
        allowSpokenApproval(true);
        const { feature, sent, site, work } = draft;
        await draft.fill('#to', 'nora@example.test');
        const asked = await draft.askToSend();
        draft.readOut();
        await draft.personSpeaks();
        let clicks = 0;
        document.querySelector('#send')!.addEventListener('click', () => { clicks += 1; });
        site.respond = () => { document.querySelector<HTMLInputElement>('#to')!.value = ''; };

        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => { void feature.controlSharedWork('stop'); }} />);
        try {
            let result: Awaited<ReturnType<typeof draft.tool>> | undefined;
            await act(async () => {
                result = await draft.tool('approval_request_decide', { artifactId: asked.artifactId, decision: 'approve' });
            });
            const outcome = t('voicePresence.browserWork.formEmptiedUnconfirmed');
            expect(result).toMatchObject({
                status: 'error', errorCode: 'outcome_unknown', summary: outcome,
            });
            expect(card.getTextContent()).toContain(outcome);
            expect(work.read()).toMatchObject({ phase: 'unconfirmed', review: null, messages: [outcome] });
            expect(clicks).toBe(1);
            expect(sent).toEqual(['nora@example.test']);
        } finally {
            await card.unmount();
        }
    });

    it.each([
        { source: 'Voice card', clicked: false, confirmed: false },
        { source: 'Voice card', clicked: true, confirmed: true },
        { source: 'Browser toolbar', clicked: true, confirmed: true },
        { source: 'Browser toolbar', clicked: true, confirmed: false },
    ])('$source takes over while the click is sending (clicked: $clicked, confirmed: $confirmed)', async ({ source, clicked, confirmed }) => {
        const { feature, machine, page, sent, site, work } = draft;
        const reached = createDeferred<void>();
        const release = createDeferred<void>();
        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => { void feature.controlSharedWork('stop'); }} />);
        let deciding: ReturnType<typeof draft.tool> | undefined;
        let taking: Promise<unknown> | undefined;
        try {
            allowSpokenApproval(true);
            await act(async () => { await draft.fill('#to', 'nora@example.test'); });
            let asked!: Awaited<ReturnType<typeof draft.askToSend>>;
            await act(async () => { asked = await draft.askToSend(); });
            await vi.waitFor(() => expect(card.findByTestId('voice-browser-work-send')).not.toBeNull());
            draft.readOut();
            await draft.personSpeaks();
            if (confirmed) site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
            page.beforeReply(method => {
                if (clicked ? method !== 'Runtime.evaluate' || sent.length === 0 : method !== 'Page.createIsolatedWorld') return;
                page.beforeReply(undefined);
                reached.resolve();
                return release.promise;
            });
            await act(async () => {
                deciding = draft.tool('approval_request_decide', { artifactId: asked.artifactId, decision: 'approve' });
                await reached.promise;
            });
            expect(work.read()?.phase).toBe('sending');
            expect(sent).toHaveLength(Number(clicked));
            if (source === 'Voice card') await card.pressByTestIdAsync('voice-browser-work-take');
            else taking = machine.recordHumanInput({ ...page, authority: 'present_user' });
            await vi.waitFor(() => expect(machine.getStatus(page)).toMatchObject({ controller: 'human', interruptionSettling: true }));
            await act(async () => {
                release.resolve();
                await deciding;
                await taking;
            });
            expect(await deciding).toMatchObject(confirmed
                ? { status: 'success', output: { status: 'sent' }, summary: t('voiceSurface.browserFormSent') }
                : { status: 'error', errorCode: clicked ? 'outcome_unknown' : 'user_canceled',
                    summary: clicked ? `${t('browserTool.clickedPage')}. ${t('voicePresence.browserWork.unconfirmed')}` : t('voicePresence.browserWork.notSent') });
            const outcome = t(confirmed ? 'voicePresence.browserWork.sent'
                : clicked ? 'voicePresence.browserWork.unconfirmed' : 'voicePresence.browserWork.notSent');
            await vi.waitFor(() => expect(card.findByTestId('voice-browser-work-hand-back')).not.toBeNull());
            expect(card.getTextContent()).toContain(outcome);
            expect(resolveVoiceBrowserWorkAnnouncement(work.read())).toContain(outcome);
            if (clicked && !confirmed) expect(card.getTextContent()).toContain(t('browserTool.clickedPage'));
            expect(machine.getStatus(page)).toMatchObject({ controller: 'human', interruptionSettling: false, uncertain: false });
            await card.pressByTestIdAsync('voice-browser-work-hand-back');
            await vi.waitFor(() => expect(card.findByTestId('voice-browser-work-hand-back')).toBeNull());
            await draft.answer(asked.artifactId);
            expect(work.read()?.review).toBeNull();
            expect(sent).toHaveLength(Number(clicked));
            expect(draft.asks).toEqual([]);
        } finally {
            page.beforeReply(undefined);
            release.resolve();
            await deciding;
            await taking;
            await card.unmount();
        }
    });

    it('does not call a step done while its own approval is still open', async () => {
        await home.setActionPolicy(draft.serverId, 'browser.automation.setValue', 'voice', 'ask');
        expect(await draft.fill('#to', 'nora@example.test')).toMatchObject({ ok: true, kind: 'approval_request_created' });
        await vi.waitFor(() => expect(draft.work.read()).toMatchObject({ phase: 'working', steps: [{ status: 'asked' }] }));
        // The person's own Stop takes the request back; nothing is left to approve and nothing was filled.
        draft.work.cancel();
        const artifacts = home.artifacts(draft.serverId);
        await vi.waitFor(() => expect(JSON.parse(artifacts.readPlainBody(artifacts.list()[0]!.id)!).status).toBe('canceled'));
        expect(draft.heard).toEqual([]);
        expect(draft.work.read()).toMatchObject({ phase: 'cancelled', messages: [] });
        expect(document.querySelector<HTMLInputElement>('#to')!.value).toBe('');
        // The App asked with nothing sent; the Machine never saw the step.
        expect(setValueReachedTheMachine()).toBe(false);
        expect(draft.asks).toEqual([]);
    });

    it('goes on with what the person asks for after they stopped it between two steps', async () => {
        await draft.fill('#to', 'nora@example.test');
        await draft.feature.controlSharedWork('stop');
        // The reply that was stopped learns it from its next step.
        await draft.personSpeaks();
        expect(await draft.fill('#subject', 'Kickoff notes')).toMatchObject({ ok: true });
        expect(document.querySelector<HTMLInputElement>('#subject')!.value).toBe('Kickoff notes');
    });

    const value = (id: string) => document.querySelector<HTMLInputElement>(id)!.value;
    const setValueReachedTheMachine = () => machineEffect.mock.calls.some(([input]) => (input as { actionKind?: string }).actionKind === 'setValue');

    it('fills every field of the shared tab without a question, asks once to send, and is recorded as the agent throughout', async () => {
        allowSpokenApproval(true);
        const { asks, machine, page, sent, site, work } = draft;
        document.querySelector('#subject')!.parentElement!.insertAdjacentHTML('afterend', '<label>Body <input id="body" name="body"></label>');
        for (const [id, text] of [['#to', 'nora@example.test'], ['#subject', 'Kickoff notes'], ['#body', 'See you there']] as const) {
            expect(await draft.fill(id, text)).toMatchObject({ ok: true });
            expect(value(id)).toBe(text);
        }
        expect(asks).toEqual([]);
        expect(home.artifacts(draft.serverId).list()).toEqual([]);

        const asked = await draft.askToSend();
        expect(work.read()).toMatchObject({ phase: 'review' });
        expect(sent).toEqual([]);
        site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        draft.readOut();
        await draft.personSpeaks();
        expect(await draft.answer(asked.artifactId)).toMatchObject({ ok: true, status: 'sent' });
        expect(sent).toEqual(['nora@example.test']);
        expect(asks).toEqual([]);
        const did = machine.getTimeline(page).entries.map(entry => [entry.actionKind, entry.requesterKind]);
        expect(did).toEqual([['setValue', 'agent'], ['setValue', 'agent'], ['setValue', 'agent'], ['queryElements', 'agent'], ['click', 'agent']]);
    });

    /** One step of each kind that sends nothing. */
    const STEPS = [
        ['browser.automation.setValue', { payload: { locator: '#to', value: 'nora@example.test' } }],
        ['browser.automation.tap', { payload: { locator: '#more' } }],
        ['browser.automation.type', { payload: { locator: '#subject', text: 'Kickoff' } }],
        ['browser.automation.press', { payload: { locator: '#subject', key: 'Tab' } }],
        ['browser.automation.drag', { payload: { from: '#to', to: '#subject' } }],
        ['browser.automation.scroll', { payload: { deltaY: 100 } }],
        ['browser.automation.navigate', { payload: { url: 'https://mail.example.test/drafts' } }],
    ] as const;

    it('takes every kind of step in the shared tab without a question', async () => {
        document.body.insertAdjacentHTML('beforeend', '<button id="more" type="button">More</button>');
        const tapped = vi.fn();
        document.querySelector('#more')!.addEventListener('click', tapped);
        const questions: string[] = [];
        for (const [actionId, input] of STEPS) {
            const before = home.artifacts(draft.serverId).list().length;
            const step = draft.call(actionId, input);
            await vi.waitFor(() => expect(draft.work.read()?.steps.at(-1)).toMatchObject({ actionId, status: expect.not.stringMatching('running') }));
            if (home.artifacts(draft.serverId).list().length > before) questions.push(actionId);
            else expect(await step, actionId).toMatchObject({ ok: true });
        }
        expect(questions).toEqual([]);
        expect(draft.asks).toEqual([]);
        expect(tapped).toHaveBeenCalledOnce();
        expect(draft.sent).toEqual([]);
    });

    it.each([
        ['a tap on its button', 'browser.automation.tap', { locator: '#send' }],
        ['Enter in a field', 'browser.automation.press', { locator: '#to', key: 'Enter' }],
    ] as const)('shows the form before %s sends it, and sends it on the yes', async (_name, actionId, payload) => {
        allowSpokenApproval(true);
        await draft.fill('#to', 'nora@example.test');
        const asked = await draft.call(actionId, { payload });
        expect(asked).toMatchObject({ ok: true, kind: 'approval_request_created', browserForm: { control: 'Send' } });
        expect(draft.work.read()).toMatchObject({ phase: 'review', steps: [{ actionId: 'browser.automation.setValue', status: 'done' }],
            review: { form: { fields: [{ label: 'To', value: 'nora@example.test' }, { label: 'Subject', value: '' }] } } });
        expect(draft.sent).toEqual([]);
        expect(home.artifacts(draft.serverId).list()).toEqual([]);

        draft.site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        draft.readOut();
        await draft.personSpeaks();
        expect(await draft.answer(asked.artifactId)).toMatchObject({ ok: true, status: 'sent' });
        expect(draft.sent).toEqual(['nora@example.test']);
        expect(draft.asks).toEqual([]);
    });

    it.each([
        ['browser.automation.tap', { locator: '#send' }, 'card'],
        ['browser.automation.press', { locator: '#to', key: 'Enter' }, 'voice'],
        ['browser.automation.click', { reviewedClick: { locator: '#send', field: { locator: '#to', value: 'nora@example.test' } } }, 'voice'],
    ] as const)('binds Ask for %s to the reviewed draft (%j, %s)', async (actionId, payload, answerBy) => {
        allowSpokenApproval(true);
        await home.setActionPolicy(draft.serverId, actionId, 'voice', 'ask');
        await draft.fill('#to', 'nora@example.test');
        const asked = await draft.call(actionId, { payload, timeoutMs: 2_000 });
        expect(asked).toMatchObject({ kind: 'approval_request_created', browserForm: {
            fields: [{ label: 'To', value: 'nora@example.test' }, { label: 'Subject', value: '' }],
        } });
        expect(home.artifacts(draft.serverId).list()).toEqual([]);
        document.querySelector<HTMLInputElement>('#to')!.value = 'updated@example.test';
        document.querySelector<HTMLInputElement>('#subject')!.value = 'Revised subject';
        draft.site.respond = () => { document.body.innerHTML = '<p role="status">Message sent</p>'; };
        const card = answerBy === 'card' ? await renderScreen(<VoiceBrowserWorkCard onStop={() => {}} />) : null;
        const answer = async (id: string) => {
            if (card) {
                await vi.waitFor(() => expect(card.findByTestId('voice-browser-work-send')).not.toBeNull());
                await card.pressByTestIdAsync('voice-browser-work-send');
            } else {
                draft.readOut();
                await draft.personSpeaks();
                return draft.answer(id);
            }
        };
        try {
            await answer(asked.artifactId);
            expect(draft.sent).toEqual([]);
            await vi.waitFor(() => expect(draft.work.read()?.review).toMatchObject({ changed: true, form: { fields: [
                { label: 'To', value: 'updated@example.test' }, { label: 'Subject', value: 'Revised subject' },
            ] } }));
            const revised = draft.work.read()?.review;
            expect(revised?.id).not.toBe(asked.artifactId);
            await answer(revised!.id);
            await vi.waitFor(() => expect(draft.work.read()?.phase).toBe('accepted'));
            expect(draft.sent).toEqual(['updated@example.test']);
            expect(home.artifacts(draft.serverId).list()).toEqual([]);
        } finally {
            await card?.unmount();
        }
    });

    it('asks for a tap on a tab shared to see only', async () => {
        expect(draft.shareAgain('see')).toBe(true);
        await draft.personSpeaks();
        expect(await draft.call('browser.automation.tap', { payload: { locator: '#subject' } })).toMatchObject({ kind: 'approval_request_created' });
        expect(machineEffect).not.toHaveBeenCalled();
    });

    it('still asks for another tab', async () => {
        const actionId = 'browser.view.open';
        void draft.call(actionId, { url: 'https://mail.example.test/other' });
        await vi.waitFor(() => expect(draft.work.read()?.steps.at(-1)).toMatchObject({ actionId, status: 'asked' }));
        expect(home.artifacts(draft.serverId).list()).toHaveLength(1);
        // A step can't name a tab, so it can't reach one that isn't shared.
        expect(await draft.call('browser.automation.setValue', { payload: { locator: '#to', value: 'x' }, viewId: 'other' })).toMatchObject({ ok: false });
        expect(machineEffect).not.toHaveBeenCalled();
        expect(draft.sent).toEqual([]);
    });

    it('asks before each step on a tab shared to see only, and does it on the tap', async () => {
        const { heard, work, tool } = draft;
        expect(draft.shareAgain('see')).toBe(true);
        await draft.personSpeaks();
        expect(draft.feature.readSharedContext()).toContain('browser.automation.setValue');
        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => {}} />);
        try {
            for (const [count, decision, shown] of [[1, 'decline', ''], [2, 'approve', 'nora@example.test']] as const) {
                expect(await tool('action_execute', { actionId: 'browser.automation.setValue', input: { payload: { locator: '#to', value: 'nora@example.test' } } }))
                    .toMatchObject({ status: 'success', output: { result: { kind: 'approval_request_created' } } });
                expect(work.read()?.steps.at(-1)).toMatchObject({ status: 'asked' });
                expect(value('#to')).toBe('');
                await vi.waitFor(() => expect(card.findByTestId(`voice-browser-work-approval-${decision}`)).not.toBeNull());
                // The call's status word above already says that Voice needs the person.
                expect(card.getTextContent()).not.toContain(t('voicePresence.captions.needsYou'));
                await card.pressByTestIdAsync(`voice-browser-work-approval-${decision}`);
                await vi.waitFor(() => expect(heard).toHaveLength(count));
                expect(value('#to')).toBe(shown);
            }
        } finally {
            await card.unmount();
        }
    });

    it.each(['stopped', 'stopped on the way'] as const)('fills nothing once the share is %s', async (share) => {
        if (share === 'stopped') draft.stopSharing();
        const unsubscribe = draft.work.subscribe(() => {
            if (share !== 'stopped on the way' || draft.work.read()?.steps[0]?.status !== 'running') return;
            unsubscribe();
            queueMicrotask(draft.stopSharing);
        });
        const filling = draft.fill('#to', 'nora@example.test');
        expect(await filling).toMatchObject({ ok: false });
        expect(value('#to')).toBe('');
        expect(setValueReachedTheMachine()).toBe(false);
    });

    it('asks for nothing any more once a step was approved, while the Machine still does it', async () => {
        expect(draft.shareAgain('see')).toBe(true);
        await draft.personSpeaks();
        const machine = machineEffect.getMockImplementation()!;
        const reached = createDeferred<void>();
        const mayGoOn = createDeferred<void>();
        const card = await renderScreen(<VoiceBrowserWorkCard onStop={() => {}} />);
        try {
            await draft.tool('action_execute', { actionId: 'browser.automation.setValue', input: { payload: { locator: '#to', value: 'nora@example.test' } } });
            await vi.waitFor(() => expect(card.findByTestId('voice-browser-work-approval-approve')).not.toBeNull());
            machineEffect.mockImplementation(async (...args) => { reached.resolve(); await mayGoOn.promise; return machine(...args); });
            await card.pressByTestIdAsync('voice-browser-work-approval-approve');
            await reached.promise;
            await vi.waitFor(() => expect(draft.work.read()?.steps.at(-1)).toMatchObject({ status: 'running' }));
            await act(async () => { mayGoOn.resolve(); });
            await vi.waitFor(() => expect(draft.work.read()?.steps.at(-1)).toMatchObject({ status: 'done' }));
            expect(value('#to')).toBe('nora@example.test');
        } finally {
            mayGoOn.resolve();
            await card.unmount();
        }
    });

    it('shows one Stop while Voice works in the tab: the reply\'s own, or the card\'s where a reply can\'t be stopped', async () => {
        const { VoiceGlance } = await import('@/components/voice/presence/VoiceGlance');
        const { useVoiceSurfaceModel } = await import('@/components/voice/surface/useVoiceSurfaceModel');
        const Glance = ({ canCancelTurn }: Readonly<{ canCancelTurn: boolean }>) => {
            const model = useVoiceSurfaceModel({ variant: 'sidebar' });
            return model ? <VoiceGlance model={{ ...model, mode: 'thinking', canCancelTurn, canBargeIn: false }} presentation="popover" /> : null;
        };
        const { settings } = storage.getState();
        storage.setState({ settings: { ...settings, voice: { ...settings.voice, providerId: 'local_conversation' } } });
        await draft.fill('#to', 'nora@example.test');
        const glance = await renderScreen(<Glance canCancelTurn />);
        const stops = () => ['voice-glance-transport-cancel-reply', 'voice-browser-work-cancel', 'voice-glance-computer-stop-work']
            .filter(id => glance.findByTestId(id) !== null);
        try {
            await vi.waitFor(() => expect(glance.findByTestId('voice-browser-work-take')).not.toBeNull());
            expect(stops()).toEqual(['voice-glance-transport-cancel-reply']);
            await glance.update(<Glance canCancelTurn={false} />);
            expect(stops()).toEqual(['voice-browser-work-cancel']);
            // Cancel puts the form aside, which is something else than stopping a reply.
            await glance.update(<Glance canCancelTurn />);
            await act(async () => { await draft.askToSend(); });
            expect(stops()).toEqual(['voice-glance-transport-cancel-reply', 'voice-browser-work-cancel']);
        } finally {
            await glance.unmount();
        }
    });

    it('asks for the same step from a Session, a Workflow or a plugin, and for a tab nobody shared', async () => {
        const { createFrontDoorActionExecute } = await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
        const execute = createFrontDoorActionExecute();
        const { asks, page, scope, machineId } = draft;
        const shared = { surface: 'voice', authority: 'account_automation', voiceActionTransport: 'mounted_client', shareConsentGranted: true,
            serverId: scope.serverId, expectedAccountId: scope.accountId, externalActionTarget: { kind: 'machine', machineId }, defaultSessionId: null } as const;
        const step = (automationRequestId: string) => ({ v: 1, automationRequestId, browserSessionId: page.browserSessionId, viewId: page.viewId,
            navigationGeneration: page.readGeneration(), requestedBy: 'agent', requesterRef: { kind: 'account', id: scope.accountId },
            actionKind: 'setValue', payload: { locator: '#to', value: automationRequestId }, timeoutMs: 2_000 });
        const { shareConsentGranted: _share, ...unshared } = shared;
        const origins: Readonly<Record<string, ActionExecutorContext>> = {
            unshared,
            session: { ...shared, defaultSessionId: 'mail' },
            agent: { ...shared, surface: 'agent' },
            workflow: { ...shared, actionCaller: { kind: 'workflowRun', runId: 'run', authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } } },
            plugin: { ...shared, actionCaller: { kind: 'plugin', pluginId: 'acme.tools', contributionLocalId: 'fill' } },
        };
        const answers: Record<string, unknown> = {};
        for (const [origin, context] of Object.entries(origins)) {
            const result = await execute('browser.automation.setValue' satisfies ActionId, step(origin), context);
            answers[origin] = result.ok ? result.result : result.errorCode;
        }
        expect(answers).toEqual({
            unshared: expect.objectContaining({ kind: 'approval_request_created' }),
            session: 'action_interactive_review_required',
            agent: 'action_interactive_review_required',
            workflow: 'action_interactive_review_required',
            // A plugin that isn't mounted here is refused before anyone is asked.
            plugin: 'plugin_mounted_caller_unavailable',
        });
        expect(asks).toHaveLength(3);
        expect(machineEffect).not.toHaveBeenCalled();
        expect(await execute('browser.automation.setValue', step('voice'), shared)).toMatchObject({ ok: true });
        expect(value('#to')).toBe('voice');
    });

    it.each(['has control', 'enters a password'] as const)('neither fills nor sends while the person %s', async (holds) => {
        allowSpokenApproval(true);
        const { machine, page, sent, work } = draft;
        await draft.fill('#to', 'nora@example.test');
        const asked = await draft.askToSend();
        if (holds === 'has control') await machine.recordHumanInput({ ...page, authority: 'present_user' });
        else await machine.getInputControl(page).beginConfidentialityHold();

        draft.readOut();
        await draft.personSpeaks();
        const refused = await draft.tool('approval_request_decide', { artifactId: asked.artifactId, decision: 'approve' });
        expect(refused).toMatchObject({ status: 'error', errorCode: holds === 'has control' ? 'human_interrupted' : 'policy_denied' });
        expect(sent).toEqual([]);
        // Nothing was clicked, so the card doesn't leave the outcome open.
        expect(work.read()).toMatchObject(holds === 'has control' ? { phase: 'working', hold: 'taken', review: null } : { phase: 'refused' });
        // Typing by hand took the page, which a person who looks away can't see: the call says so, and what gives it back.
        if (holds === 'has control') expect(draft.asksAloud()).toBe(t('voicePresence.browserWork.youHaveControl'));
        else expect(await draft.fill('#subject', 'Kickoff notes')).toMatchObject({ ok: false });
        expect(value('#subject')).toBe('');
        expect(draft.asks).toEqual([]);

        // Once the person is done, the form is read again for the review and that reading is enough to send it.
        if (holds === 'has control') {
            await draft.feature.controlSharedWork('continue');
            expect(work.read()).toMatchObject({ phase: 'review', hold: null });
        } else expect(machine.getInputControl(page).clearConfidentialityHold()).toBe(true);
        const again = await draft.askToSend();
        draft.readOut();
        await draft.personSpeaks();
        await draft.answer(again.artifactId);
        expect(sent).toEqual(['nora@example.test']);
    });

    /** The person types another address into the open tab; the Machine then holds it for them. */
    const visitByHand = async () => {
        const { machine, page } = draft;
        const command = { kind: 'navigate' as const, commandId: 'by-hand', browserSessionId: page.browserSessionId, viewId: page.viewId,
            url: 'https://mail.example.test/' };
        expect(await machine.executeControlCommand(command, 'present_user', async () => ({ v: 1, commandId: 'by-hand', status: 'dispatched',
            adapterKind: 'externalUrl', events: [] }))).toMatchObject({ ok: true });
        expect(machine.getStatus(page)).toMatchObject({ controller: 'human' });
    };

    it('works in a tab the person used before they shared it with "use", and stops again when they use it afterwards', async () => {
        const { machine, page, controls } = draft;
        await visitByHand();
        expect(await draft.fill('#to', 'held@example.test')).toMatchObject({ ok: false, errorCode: 'human_interrupted' });
        // Letting Voice look hands nothing over.
        expect(draft.shareAgain('see')).toBe(true);
        expect(controls).toEqual([]);
        expect(machine.getStatus(page)).toMatchObject({ controller: 'human' });

        expect(draft.shareAgain('use')).toBe(true);
        await vi.waitFor(() => expect(machine.getStatus(page)).toMatchObject({ controller: 'none' }));
        await draft.personSpeaks();
        expect(await draft.call('browser.automation.semanticSnapshot', {})).toMatchObject({ ok: true });
        expect(await draft.fill('#to', 'nora@example.test')).toMatchObject({ ok: true });

        await visitByHand();
        expect(await draft.fill('#to', 'late@example.test')).toMatchObject({ ok: false, errorCode: 'human_interrupted' });
        expect(value('#to')).toBe('nora@example.test');
        expect(controls).toEqual(['handBack']);
    });

    it('leaves a tab alone that nobody holds when it is shared', async () => {
        const { machine, page, controls } = draft;
        const { controlEpoch } = machine.getStatus(page);
        expect(draft.shareAgain('use')).toBe(true);
        await draft.personSpeaks();
        expect(await draft.fill('#to', 'nora@example.test')).toMatchObject({ ok: true });
        expect(machine.getStatus(page)).toMatchObject({ controller: 'none', controlEpoch });
        expect(controls).toEqual([]);
    });

    it.each(['status', 'waitFor', 'getInteractionState'] as const)('requires a page observation after Hand back even if Voice calls %s', async (read) => {
        const { page, tool, feature } = draft;
        const perform = (actionId: string, payload: Readonly<Record<string, unknown>> = {}) => tool('action_execute', { actionId, input: { payload } });
        expect(await draft.fill('#to', 'first@example.test')).toMatchObject({ ok: true });
        const requestAtMachine = () => BrowserAutomationActionRequestV1Schema.parse(machineEffect.mock.calls.at(-1)?.[0]);
        const observedGeneration = requestAtMachine().navigationGeneration;
        const dispatch = machineEffect.getMockImplementation()!;
        const awaitingDispatch = createDeferred<void>();
        const dispatchEdit = createDeferred<void>();
        machineEffect.mockImplementationOnce(async (...args) => {
            awaitingDispatch.resolve();
            await dispatchEdit.promise;
            return dispatch(...args);
        });
        const earlier = draft.fill('#to', 'earlier@example.test');
        try {
            await awaitingDispatch.promise;
            await feature.controlSharedWork('take_over');
            await page.commitPage('https://mail.example.test/new',
                '<form><label>New recipient <input id="to" value="second@example.test"></label></form>');
            await feature.controlSharedWork('continue');
        } finally {
            dispatchEdit.resolve();
        }

        expect(await earlier).toMatchObject({ ok: false, errorCode: 'stale_navigation' });
        expect(await draft.fill('#to', 'obsolete@example.test')).toMatchObject({ ok: false, errorCode: 'stale_navigation' });
        expect(value('#to')).toBe('second@example.test');
        expect(draft.work.read()?.messages).toEqual([t('voicePresence.browserWork.changed')]);
        const readsBefore = machineEffect.mock.calls.length;
        await perform(`browser.automation.${read}`, read === 'waitFor' ? { locator: '#to' } : {});
        expect(machineEffect.mock.calls.slice(readsBefore).map(([input]) => BrowserAutomationActionRequestV1Schema.parse(input).actionKind))
            .toContain(read === 'status' ? 'getStatus' : read);
        expect(await draft.fill('#to', 'still-obsolete@example.test')).toMatchObject({ ok: false, errorCode: 'stale_navigation' });
        expect(requestAtMachine()).toMatchObject({ navigationGeneration: observedGeneration });
        expect(value('#to')).toBe('second@example.test');
        const fresh = await perform('browser.automation.semanticSnapshot');
        expect(fresh.output.result.resultSummary.elements).toContainEqual(expect.objectContaining({ name: 'New recipient' }));
        expect(await draft.fill('#to', 'fresh@example.test')).toMatchObject({ ok: true });
        expect(value('#to')).toBe('fresh@example.test');
    });

    it('does not renew the old Send review on a different document after Hand back', async () => {
        expect(await draft.fill('#to', 'first@example.test')).toMatchObject({ ok: true });
        const review = await draft.askToSend();
        expect(review).toMatchObject({ ok: true, artifactId: expect.any(String) });
        await draft.work.takeOver();
        await draft.page.commitPage('https://mail.example.test/new', DRAFT);
        document.querySelector<HTMLInputElement>('#to')!.value = 'second@example.test';
        await draft.work.handBack();

        expect(draft.work.read()).toMatchObject({ phase: 'refused', review: null, messages: [t('voicePresence.browserWork.changed')] });
        expect(await draft.fill('#to', 'obsolete@example.test')).toMatchObject({ ok: false, errorCode: 'stale_navigation' });
        expect(value('#to')).toBe('second@example.test');
        expect(await draft.call('browser.automation.semanticSnapshot', {})).toMatchObject({ ok: true });
        expect(await draft.askToSend()).toMatchObject({ ok: true,
            browserForm: { fields: [expect.objectContaining({ value: 'second@example.test' }), expect.anything()] } });
        expect(draft.work.read()?.review?.id).not.toBe(review.artifactId);
    });

    it('reads back an explicitly asked field edit and takes one later spoken yes', async () => {
        allowSpokenApproval(true);
        await home.setActionPolicy(draft.serverId, 'browser.automation.setValue', 'voice', 'ask');
        const asked = await draft.tool('action_execute', { actionId: 'browser.automation.setValue',
            input: { payload: { locator: 'role=textbox[name="To"]', value: 'approved@example.test' } } });
        const { artifactId } = asked.output.result;
        expect(draft.asksAloud()).toContain('Fill in To · approved@example.test');
        const approve = () => draft.tool('approval_request_decide', { artifactId, decision: 'approve' });
        expect(await approve()).toMatchObject({ status: 'success', output: { artifactId, kind: 'approval_request_created' } });
        expect(value('#to')).not.toBe('approved@example.test');

        draft.startsReading();
        await draft.personSpeaks();
        expect(await approve()).toMatchObject({ status: 'success' });
        await vi.waitFor(() => expect(value('#to')).toBe('approved@example.test'));
        await approve();
        expect(home.artifacts(draft.serverId).list()).toHaveLength(1);
        expect(machineEffect.mock.calls.filter(([input]) => BrowserAutomationActionRequestV1Schema.parse(input).actionKind === 'setValue')).toHaveLength(1);
    });

    it.each(['Voice', 'Browser toolbar'] as const)('cancels the queued Browser edit on Take control from %s and keeps the person’s text after Hand back', async (source) => {
        const dispatch = machineEffect.getMockImplementation()!;
        const atMachine = createDeferred<void>();
        const release = createDeferred<void>();
        machineEffect.mockImplementationOnce(async (...args) => {
            atMachine.resolve();
            await release.promise;
            return dispatch(...args);
        });
        const firstReturned = vi.fn();
        const first = draft.fill('#to', 'interrupted@example.test').then(firstReturned);
        await atMachine.promise;
        draft.work.pause();
        const queuedReturned = vi.fn();
        const queued = draft.fill('#subject', 'Voice draft').then(queuedReturned);
        const writes = () => machineEffect.mock.calls.filter(([input]) => BrowserAutomationActionRequestV1Schema.parse(input).actionKind === 'setValue');
        try {
            // Let the mounted Action reach the paused step before the toolbar takes control.
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
            expect(writes()).toHaveLength(1);
            if (source === 'Voice') await draft.work.takeOver();
            else await draft.machine.recordHumanInput({ ...draft.page, authority: 'present_user' });
            document.querySelector<HTMLInputElement>('#subject')!.value = 'Written by the person';
            await vi.waitFor(() => expect(queuedReturned).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ok: false, errorCode: 'tool_cancelled' })), { timeout: 500 });
            expect(firstReturned).not.toHaveBeenCalled();
            expect(writes()).toHaveLength(1);
            release.resolve();
            await vi.waitFor(() => expect(firstReturned).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ok: false, errorCode: 'human_interrupted' })), { timeout: 500 });
        } finally {
            release.resolve();
            await draft.work.handBack();
            await Promise.all([first, queued]);
        }
        expect(writes()).toHaveLength(1);
        expect(draft.work.read()?.steps).toHaveLength(1);
        expect(value('#subject')).toBe('Written by the person');
        expect(await draft.fill('#to', 'before-read@example.test')).toMatchObject({ ok: false, errorCode: 'stale_navigation' });
        expect(await draft.call('browser.automation.semanticSnapshot', {})).toMatchObject({ ok: true });
        expect(await draft.fill('#to', 'after-read@example.test')).toMatchObject({ ok: true });
        expect(value('#subject')).toBe('Written by the person');
    });

    const requestSend = () => draft.tool('action_execute', { actionId: 'browser.automation.click',
        input: { payload: { reviewedClick: { locator: '#send', field: { locator: '#to', value: 'nora@example.test' } } } } });

    it('speaks the form refusal while the person holds the page', async () => {
        allowSpokenApproval(true);
        await draft.fill('#to', 'nora@example.test');
        await visitByHand();

        expect(await requestSend()).toMatchObject({ status: 'error', errorCode: 'human_interrupted',
            errorDetails: { explanation: t('voicePresence.browserWork.youHaveControl') } });
        expect(draft.asksAloud()).toBe(t('voicePresence.browserWork.youHaveControl'));
    });

    it('settles a repeated form request while the person holds the page', async () => {
        allowSpokenApproval(true);
        await draft.fill('#to', 'nora@example.test');
        await visitByHand();
        expect(await requestSend()).toMatchObject({ status: 'error', errorCode: 'human_interrupted' });

        let repeated: Awaited<ReturnType<typeof requestSend>> | undefined;
        void requestSend().then(result => { repeated = result; });
        await vi.waitFor(() => expect(repeated).toMatchObject({ status: 'error', errorCode: 'human_interrupted' }));
        expect(draft.asksAloud()).toBeUndefined();
        expect(draft.sent).toEqual([]);
    });

    it.each(['Browser toolbar', 'Voice continue'] as const)('reads and asks for the current form after %s hands back control', async (source) => {
        allowSpokenApproval(true);
        const { sent, work, machine, page } = draft;
        await draft.fill('#to', 'nora@example.test');
        await visitByHand();
        expect(await requestSend()).toMatchObject({ status: 'error', errorCode: 'human_interrupted' });
        expect(work.read()).toMatchObject({ phase: 'working', hold: 'taken', review: null });
        document.querySelector<HTMLInputElement>('#to')!.value = 'updated@example.test';
        machineEffect.mockClear();

        if (source === 'Voice continue') await draft.feature.controlSharedWork('continue');
        else await machine.handBack({ ...page, authority: 'present_user' });

        await vi.waitFor(() => expect(work.read()).toMatchObject({
            phase: 'review', hold: null, review: { form: { control: 'Send' } },
        }));
        const review = work.read()!.review!;
        expect(JSON.stringify(review.form)).toContain('updated@example.test');
        await draft.personSpeaks();
        expect(await requestSend()).toMatchObject({ status: 'success', output: { result: { artifactId: review.id } } });
        expect(draft.asksAloud()).toContain(t('voicePresence.browserWork.ready'));
        expect(machineEffect.mock.calls.filter(([input]) => BrowserAutomationActionRequestV1Schema.parse(input).actionKind === 'queryElements'))
            .toHaveLength(1);
        expect(sent).toEqual([]);
    });

    it('reads the form when Hand back reaches the mounted Browser before the refused call returns', async () => {
        const { machine, page, work } = draft;
        await draft.fill('#to', 'nora@example.test');
        await visitByHand();
        const dispatch = machineEffect.getMockImplementation()!;
        const refused = createDeferred<void>();
        const deliver = createDeferred<void>();
        machineEffect.mockImplementationOnce(async (...args) => {
            const result = await dispatch(...args);
            refused.resolve();
            await deliver.promise;
            return result;
        });
        const send = requestSend();
        try {
            await refused.promise;
            expect(await machine.handBack({ ...page, authority: 'present_user' })).toEqual({ ok: true });
        } finally {
            deliver.resolve();
        }
        expect(await send).toMatchObject({ status: 'error', errorCode: 'human_interrupted' });
        await vi.waitFor(() => expect(work.read()).toMatchObject({ phase: 'review', hold: null }));
    });

    it('forgets the work when the share ends', async () => {
        const { work } = draft;
        await draft.fill('#to', 'nora@example.test');
        work.pause();
        const waiting = draft.fill('#subject', 'Never');
        draft.endVoice();
        expect(await waiting).toMatchObject({ ok: false });
        expect(work.read()).toBeNull();
    });

    it.each(['confirmed', 'unknown'] as const)('stops the next Browser step on spoken Stop with a %s in-flight result', async (outcome) => {
        const original = machineEffect.getMockImplementation()!;
        const entered = createDeferred<void>();
        const release = createDeferred<void>();
        machineEffect.mockImplementationOnce(async (input, signal) => {
            entered.resolve();
            await release.promise;
            return outcome === 'confirmed' ? original(input, signal) : { v: 1, status: 'interrupted', completion: 'unknown' };
        });
        const reply = vi.fn(async () => {});
        const speech = createRealtimeBargeInCoordinator({
            beginOutputInterruptionCandidate: () => 'retained',
            resolveOutputInterruptionCandidate: () => {},
            interrupt: async () => {},
            onStop: () => draft.feature.controlSharedWork('stop'),
            continueAfterConfirmedSpeech: reply,
            transitionToSpeaking: () => {},
            transitionToConnected: () => {},
            getControlSessionId: () => 'mail',
            getInterruptionPolicy: () => 'client_two_stage',
        });
        const running = draft.fill('#to', 'nora@example.test');
        try {
            await Promise.race([
                entered.promise,
                running.then(result => { throw new Error(`The Browser step did not enter the Machine: ${JSON.stringify(result)}`); }),
            ]);
            await speech.onTranscript({ role: 'user', type: 'voice.transcript.final', text: 'Stop.' });
        } finally {
            release.resolve();
            speech.reset();
        }
        if (outcome === 'confirmed') {
            expect(await running).toMatchObject({ ok: true });
            expect(document.querySelector<HTMLInputElement>('#to')!.value).toBe('nora@example.test');
        } else {
            expect(await running).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
        }
        expect(await draft.fill('#subject', 'Later')).toMatchObject({ ok: false });
        expect(document.querySelector<HTMLInputElement>('#subject')!.value).toBe('');
        expect(draft.work.read()).toMatchObject({ phase: 'cancelled', steps: [{ status: outcome === 'confirmed' ? 'done' : 'failed' }] });
        expect(draft.work.read()?.messages).toHaveLength(outcome === 'confirmed' ? 0 : 1);
        expect(reply).not.toHaveBeenCalled();
    });
});

describe.runIf(existsSync(join(process.cwd(), '../../packages/voice-visual')) || existsSync(join(process.cwd(), 'packages/voice-visual')))("Voice filling a shared tab on another person's computer", () => {
    it('fills and presses a key without a question', async () => {
        await home.reset();
        draft = await shareDraft({ accountId: 'bob', displayName: 'Bob' });
        try {
            expect(await draft.fill('#to', 'nora@example.test')).toMatchObject({ ok: true });
            expect(document.querySelector<HTMLInputElement>('#to')!.value).toBe('nora@example.test');
            expect(draft.asks).toEqual([]);
            expect(await draft.call('browser.automation.press', { payload: { key: 'Tab' } })).toMatchObject({ ok: true });
            expect(draft.asks).toEqual([]);
            expect(home.artifacts(draft.serverId).list()).toEqual([]);
        } finally {
            draft.endVoice();
            draft.page.dispose();
            resetVoiceSessionStoreForTests();
            storage.setState(initial);
            machineEffect.mockReset();
            document.body.innerHTML = '';
            await home.reset();
        }
    });
});
