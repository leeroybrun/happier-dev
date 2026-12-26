import { COMPUTER_RECORDING_ACTION_IDS_V1 as recordingIds } from '@happier-dev/protocol/actions/actionIds';
import { presentBrowserRecordingActionFailure, presentRecordingStopOutcome } from '@/components/browser/recording/recordingActions';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { createComputerControlClient, type ComputerOutcome } from '@/sync/domains/computer/computerControlClient';
import { isRunningComputerRecording, readAnsweredComputerRecording } from '@/sync/domains/computer/computerRecording';
import { readPrivateEntryMediaSignal } from '@/components/ui/forms/privateEntry';
import type { DirectedVoicePlaybackControl } from '@/voice/runtime/input/resolveBackchannelDecision';
import { prepareVoicePicture } from './prepareVoicePicture';
import { readVoiceVisualPreferences } from './readVoiceVisualPreferences';
import { areServerAccountScopesEqual } from '@/sync/domains/scope/serverAccountScope';
import { subscribeRegisteredBrowserViews } from '@/sync/domains/browser/actions/runtimeControlRegistry';
import { readRegisteredBrowserContextAnnotationAdapter } from '@/sync/domains/browser/context/runtimeAnnotationRegistry';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { VoiceBrowserAutomationOperandsV1 } from '@happier-dev/protocol/browser/automation/v1';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { randomUUID } from '@/platform/randomUUID';
import type { ComputerRecordingSessionV1 } from '@happier-dev/protocol/computer/recording';
import type { ComputerActionResultV1, ComputerNativeGeometryV1 } from '@happier-dev/protocol/computer/v1';
import type { ImageMarksDocumentV1, ImagePointV1 } from '@happier-dev/protocol/sessions/media/imageMarksV1';
import {
    connectDesktopNativeOverlayPort,
    createDesktopNativeOverlayPort,
    invokeDesktopNativeOverlay,
} from '@/utils/platform/desktopNativeOverlay';

import type {
    DesktopOverlayInvoke,
    DesktopOverlayOwnerPort,
    DesktopOverlayPort,
    VoiceVisualFeatureHost,
    VoiceVisualFeatureModule,
    VoiceVisualComputerBinding,
    VoiceVisualBrowserActionDispatch,
    VoiceVisualGuidancePresentationResult,
    VoiceVisualGuidancePresentationSource,
    VoiceVisualGuidanceRenderer,
    VoiceVisualGuidanceResult,
    VoiceVisualGuidanceSource,
    VoiceVisualOverlayPresentation,
    VoiceMediaImagePart,
    VoiceVisualMediaResult,
    VoiceVisualMediaSource,
    MountedVoiceVisualTurn,
    MountedVoiceVisualTurnPorts,
    VoiceVisualSelection,
    VoiceVisualBrowserCondition,
    VoiceVisualComputerFrame,
    VoiceVisualRunWatchResult,
    VoiceVisualWatchState,
} from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

import { presentVoiceCard } from '@/components/voice/presence/voiceCompanionSectionReveal';
import type { ComputerWatchStream } from '@/components/computer/ComputerScreenStreamScope';
import { getStorage } from '@/sync/domains/state/storageStore';
import { readVoicePrivacySettings } from '@/sync/domains/settings/readVoicePrivacySettings';
import { selectVoiceCanApproveRequests } from '@/voice/context/voiceContextPrefs';
import { readSpokenApprovalQuestion } from '@/voice/context/spokenApprovalQuestion';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { VoiceRunWatchState } from './resolveVoiceRunWatchMessage';
import { createVoiceWaitingRequests, settleAskedAction, type VoiceWaitingRequests } from './voiceWaitingRequest';
import { createVoiceBrowserWork, type VoiceBrowserActionResult, type VoiceBrowserWork } from './voiceBrowserWork';
import { resolveOpenRequestOutcome } from '@/voice/context/spokenActionOutcome';

export type {
    VoiceVisualAccess,
    VoiceVisualBrowserCall,
    VoiceVisualBrowserPickerInput,
    VoiceVisualComputerBinding,
    VoiceVisualFeatureModule,
    VoiceVisualSelection,
} from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

const executeSharedComputerAction = createFrontDoorActionExecute();

/** What the Voice schema of one Browser Action admitted. A page Action has a payload and a deadline; a view Action has its own fields. */
type VoiceBrowserOperands = Readonly<Record<string, unknown>> & Partial<VoiceBrowserAutomationOperandsV1>;

/** The Session a watch speaks for, or the one Run of it. */
type VoiceWatchedSession = Readonly<{ address: SessionAddress; runId?: string }>;

type RegisteredVoiceVisualFeature = Omit<VoiceVisualFeatureModule,
    'showDesktopGuidance'
> & Readonly<{
    bindMountedBrowserTools(selection: VoiceVisualSelection | null, execute: VoiceVisualBrowserActionDispatch<ActionExecuteResult>):
        (id: string, input: unknown, requestId: string, signal?: AbortSignal, stopSignal?: AbortSignal) => Promise<VoiceBrowserActionResult>;
    /** The requests of this call that wait for the person's own tap. */
    waitingRequests: VoiceWaitingRequests;
    /** What Voice is doing in the shared tab: steps, a hold, the reviewed draft and what the page showed after Send. */
    browserWork: VoiceBrowserWork;
    canStopSharedWork(): boolean;
    controlSharedWork(control: Exclude<DirectedVoicePlaybackControl, 'hang_up' | 'stop_speaking'>): Promise<void>;
    stopWatching(selection?: VoiceVisualComputerBinding | VoiceVisualSelection): void;
    stopSharing(selection?: VoiceVisualComputerBinding | VoiceVisualSelection): void;
    publishComputerControlResult(selection: VoiceVisualComputerBinding, outcome: ComputerOutcome<ComputerActionResultV1>): void;
    readComputerControlResult(selection: VoiceVisualComputerBinding): ComputerOutcome<ComputerActionResultV1> | null;
    subscribeComputerControlResult(listener: () => void): () => void;
    /** Follows the recording Voice started: the card and an open viewer show it, and it stops when this share or its requested length ends. */
    followComputerRecording(selection: VoiceVisualComputerBinding, answer: unknown, durationMs?: unknown): void;
    /** What an open viewer's own Record, Stop or Discard answered. */
    publishComputerRecording(recording: ComputerRecordingSessionV1): void;
    readComputerRecording(): ComputerRecordingSessionV1 | null;
    /** The person's own Stop, also pressed for them once nobody is left who asked for this recording. */
    stopComputerRecording(selection: VoiceVisualComputerBinding, recording: ComputerRecordingSessionV1): Promise<void>;
    browserWatch: Readonly<{
        read(selection: VoiceVisualSelection): VoiceVisualWatchState | null;
        subscribe(listener: () => void): () => void;
        readSpoken(): boolean;
        start(selection: VoiceVisualSelection, input: VoiceBrowserAutomationOperandsV1, requestId: string,
            execute: VoiceVisualBrowserActionDispatch<ActionExecuteResult>): void;
        startShared(locator: string, continuing: boolean): string | null;
    }>;
    runWatch: Readonly<{
        read(runKey?: string): VoiceRunWatchState | null;
        subscribe(listener: () => void): () => void;
        /** Voice says the current result aloud, so a screen reader doesn't repeat it. */
        readSpoken(): boolean;
        /** `about` names the Session whose general notices this watch replaces: the one that holds the Run, or the watched Session itself. */
        start(runKey: string, wait: (signal: AbortSignal) => Promise<VoiceVisualRunWatchResult>, about?: VoiceWatchedSession): void;
        stop(runKey: string): void;
    }>;
    /** Watch the marked region or the whole picture. The viewer button uses the observation preference. */
    regionWatch: Readonly<{
        read(binding?: VoiceVisualComputerBinding): RegionWatchState | null;
        readStream(binding?: VoiceVisualComputerBinding): ComputerWatchStream | null;
        subscribe(listener: () => void): () => void;
        start(binding: VoiceVisualComputerBinding,
            frames: (receive: (frame: VoiceVisualComputerFrame) => void, signal: AbortSignal) => () => void,
            stream?: ComputerWatchStream, continuing?: boolean): void;
        /** Voice says the current result aloud, so a screen reader doesn't repeat it. */
        readSpoken(): boolean;
        /** The viewer of this share is the one that can open its frames; Voice starts the same watch through it. */
        offer(binding: VoiceVisualComputerBinding, start: (continuing: boolean) => void): void;
        /** Start watching the current share: what the person marked there, else all of it. A code says why it could not. */
        startShared(continuing: boolean): 'voice_watch_share_required' | 'voice_watch_unavailable' | null;
    }>;
    /** What Voice may look at now. It says so too when that is nothing, so a missing window, picture or clip is never a guess. */
    readSharedContext(mode?: 'text_only'): string;
    readAccountScope: VoiceVisualFeatureHost['readAccountScope'];
    recordComputerPoint(binding: VoiceVisualComputerBinding, pictureKey: string, point: ImagePointV1): boolean;
    subscribeSharedContext(listener: () => void): () => void;
    /** The picture a turn may carry, typed or spoken: only what is shared now, under the person's Visual observation choice. */
    readSharedObservation(label: string, delivery?: 'session_attachment'): SharedVoiceObservation | null;
    prepareSharedSpokenTurn(turnId: string, destination: string, signal: AbortSignal, requireDisclosedDestination?: boolean):
        Promise<VoiceVisualMediaResult<Readonly<{ images: readonly VoiceMediaImagePart[]; source: SharedVoiceObservation }>> | null>;
    readHeldComputerObservation(
        label: string,
        capture?: (selection: VoiceVisualComputerBinding, signal: AbortSignal) => Promise<boolean>,
        requireMarks?: boolean,
        addressed?: Readonly<{ selection: VoiceVisualComputerBinding; captureId: string }>,
        sessionAttachment?: boolean,
    ): VoiceVisualMediaSource | null;
    showDesktopGuidance(source: VoiceVisualGuidancePresentationSource, presentation: VoiceVisualOverlayPresentation):
        Promise<VoiceVisualGuidancePresentationResult>;
    showComputerDesktopGuidance(binding: VoiceVisualComputerBinding, picture: ComputerGuidancePicturePort, signal: AbortSignal):
        Promise<VoiceVisualGuidancePresentationResult>;
}>;

type SharedVoiceObservation = VoiceVisualMediaSource & Readonly<{ didSendImage?(): void }>;

function readSharedBrowserDraft(selection: VoiceVisualSelection) {
    return readRegisteredBrowserContextAnnotationAdapter({ ...selection.target, scope: selection.accountScope })
        ?.readFrozenDraft?.();
}

function readSharedBrowserObservation(
    selection: VoiceVisualSelection, label: string, snapshot: boolean,
    readPictureConcealment: OptionalVoiceVisualModule['readComputerPictureConcealment'],
    sentDrawings?: WeakSet<ImageMarksDocumentV1>,
    sessionAttachment = false,
): SharedVoiceObservation | null {
    const { accountScope, machineId, signal: shareSignal } = selection;
    const privateEntry = readPrivateEntryMediaSignal();
    const draft = readSharedBrowserDraft(selection);
    const concealment = draft && readPictureConcealment(draft.document);
    if (concealment === 'blur' && !sessionAttachment) return null;
    const marked = draft && (draft.document.crop || draft.document.marks.length) && !sentDrawings?.has(draft.document) ? draft : null;
    if (!marked && (!snapshot || concealment === 'crop')) return null;
    let isCapturedPageCurrent: (() => boolean) | undefined;
    const isCurrent = () => !privateEntry.aborted && !shareSignal.aborted
        && (isCapturedPageCurrent?.() ?? true)
        && (readSharedBrowserDraft(selection)?.document ?? null) === (draft?.document ?? null);
    return {
        label,
        signal: shareSignal,
        isCurrent,
        ...(marked && sentDrawings ? { didSendImage: () => { sentDrawings.add(marked.document); } } : {}),
        async readImage(signal) {
            const { readSharedBrowserView } = await import('./sharedBrowserView');
            const { browserSessionId, viewId } = selection.target;
            const readView = () => readSharedBrowserView(selection);
            const view = readView();
            if (signal.aborted || !isCurrent() || !view) return null;
            // The page this shared tab shows now, and still shows when the picture is ready.
            const target = { browserSessionId, viewId, navigationGeneration: marked?.navigationGeneration ?? view.navigationGeneration };
            isCapturedPageCurrent ??= () => readView()?.navigationGeneration === target.navigationGeneration;
            if (marked) {
                if (!isCurrent()) return null;
                const [{ flattenAnnotatedImage }, { focusMarkedImage, omitCoveredWords }] = await Promise.all([
                    import('@/components/ui/media/annotation/flattenImage'),
                    import('@/components/ui/media/annotation/imageMarkDisclosure'),
                ]);
                const result = await flattenAnnotatedImage(
                    marked.source, sessionAttachment ? omitCoveredWords(marked.document) : focusMarkedImage(marked.document),
                    { opaqueRedaction: sessionAttachment },
                );
                if (!result.ok || signal.aborted || !isCurrent()) return null;
                const image = { kind: 'image', mimeType: 'image/png', bytes: result.png } as const;
                if (sessionAttachment) return image;
                const picture = await prepareVoicePicture(image);
                return signal.aborted || !isCurrent() ? null : picture;
            }
            const [{ createManagedChromiumBrowserAnnotationCaptureProvider }, { storage }] = await Promise.all([
                import('@/sync/domains/browser/context/managedChromiumAnnotationProvider'),
                import('@/sync/domains/state/storage'),
            ]);
            if (signal.aborted || !isCurrent()) return null;
            const { serverId } = accountScope;
            const state = storage.getState();
            const machine = state.machineRecordsByServerId?.[serverId]?.[machineId]
                ?? state.machineListByServerId?.[serverId]?.find(candidate => candidate.id === machineId);
            const provider = createManagedChromiumBrowserAnnotationCaptureProvider({
                machineId, serverId, machineHappyHomeDir: machine?.metadata?.happyHomeDir, signal,
            });
            const outcome = await provider.captureViewport({ ...target, capturedAtMs: Date.now(),
                adapterKind: view.adapterKind, browserTarget: view.target });
            if (signal.aborted || !isCurrent() || outcome.status !== 'captured') return null;
            const prefix = 'data:image/png;base64,';
            const { uri } = outcome.source;
            if (!uri.startsWith(prefix)) return null;
            const image = { kind: 'image', mimeType: 'image/png', bytes: decodeBase64(uri.slice(prefix.length)) } as const;
            if (sessionAttachment) return image.bytes.length ? image : null;
            const picture = await prepareVoicePicture(image);
            return signal.aborted || !isCurrent() ? null : picture;
        },
    };
}

/** A region watch's state; a continuing Live Watch counts the changes it has reported. */
export type RegionWatchState = VoiceVisualWatchState | Readonly<{ kind: 'region'; status: 'watching'; changes: number }>;

type ComputerGuidancePicturePort = Readonly<{
    primaryDisplayHeight: number;
    read(): Readonly<{ up: boolean; nativeGeometry?: ComputerNativeGeometryV1 }> | null;
    subscribe(listener: () => void): () => void;
}>;

export type { MountedVoiceVisualTurn };

export async function prepareMountedVoiceVisualTurn<Result>(
    feature: VoiceVisualFeatureRegistration | null,
    input: MountedVoiceVisualTurn,
    ports: MountedVoiceVisualTurnPorts<Result>,
): Promise<VoiceVisualMediaResult<Result>> {
    const privateEntry = readPrivateEntryMediaSignal();
    if (!feature || privateEntry.aborted) return { status: 'refused', code: 'tool_cancelled' };
    if (!feature.available) return { status: 'sent', result: ports.prepare() };
    const lifetime = mergeAbortSignals([input.source.signal, privateEntry]);
    try {
        return await feature.prepareMountedTurn({ ...input, source: { ...input.source, signal: lifetime.signal } }, ports);
    } finally {
        lifetime.dispose();
    }
}

export type VoiceVisualFeatureRegistration =
    | RegisteredVoiceVisualFeature
    | Readonly<{
        available: false;
        reason: 'voice_visual_not_available';
        message: 'Voice visual assistance is not available in this build.';
        waitingRequests: VoiceWaitingRequests;
    }>;

type VoiceVisualAttemptHost = Pick<VoiceVisualFeatureHost, 'attemptId' | 'signal' | 'readAccountScope'> & Readonly<{
    interruptReply?(): void;
}>;

type OptionalVoiceVisualModule = Readonly<{
    createVoiceVisualFeature(host: VoiceVisualFeatureHost): VoiceVisualFeatureModule;
    readComputerPictureConcealment(document: ImageMarksDocumentV1): 'blur' | 'crop' | null;
    recordComputerPicturePoint(binding: VoiceVisualComputerBinding, pictureKey: string, point: ImagePointV1, makeMarkId: () => string): boolean;
    presentDesktopGuidance(
        open: (source: VoiceVisualGuidanceSource, presentation: VoiceVisualOverlayPresentation) => Promise<VoiceVisualGuidanceResult>,
        source: VoiceVisualGuidancePresentationSource,
        options: VoiceVisualOverlayPresentation,
        port: DesktopOverlayOwnerPort,
    ): Promise<VoiceVisualGuidancePresentationResult>;
    connectDesktopGuidancePresenter(
        port: DesktopOverlayPort,
        invoke: DesktopOverlayInvoke,
        receive: (snapshot: VoiceVisualGuidanceRenderer | null) => void,
    ): Promise<() => void>;
}>;

async function loadVoiceVisualFeature(): Promise<OptionalVoiceVisualModule | null> {
    try {
        // TypeScript allows the source to be absent. Metro sees the literal after stripping types
        // and can omit the unresolved dependency because the import is inside a try block.
        return await import('../../../../../packages/voice-visual/src/index.ts' as string);
    } catch {
        return null;
    }
}

// Whether this build carries the module never changes while the app runs, so the first answer is kept.
let settledVoiceVisualAvailability: boolean | undefined;

export async function isVoiceVisualFeatureAvailable(): Promise<boolean> {
    settledVoiceVisualAvailability = (await loadVoiceVisualFeature()) !== null;
    return settledVoiceVisualAvailability;
}

/** The settled answer, so a surface opened after the first check draws in place without a pop-in; `undefined` until then. */
export function readSettledVoiceVisualFeatureAvailability(): boolean | undefined {
    return settledVoiceVisualAvailability;
}

export async function connectRegisteredDesktopGuidancePresenter(
    receive: (snapshot: VoiceVisualGuidanceRenderer | null) => void,
): Promise<(() => void) | null> {
    const port = await connectDesktopNativeOverlayPort();
    if (!port) return null;
    const feature = await loadVoiceVisualFeature();
    return feature?.connectDesktopGuidancePresenter(port, invokeDesktopNativeOverlay, receive) ?? null;
}

export async function registerVoiceVisualFeature(
    attempt: VoiceVisualAttemptHost,
): Promise<VoiceVisualFeatureRegistration> {
    const [feature, { voiceHooks }, { formatVoiceRequestReport }] = await Promise.all([
        loadVoiceVisualFeature(),
        import('@/voice/context/voiceHooks'),
        import('@/voice/context/voiceRequestReport'),
    ]);
    // What Voice asks for waits with the call, whether or not this build can show it something.
    const waitingRequests = createVoiceWaitingRequests({
        signal: attempt.signal,
        present: presentVoiceCard,
        tell(end) {
            voiceHooks.onWatchReport(() => {
                const continues = end.continues();
                return { text: formatVoiceRequestReport(end, continues), continuesPersonTurn: continues };
            }, () => !attempt.signal.aborted);
        },
    });
    if (!feature) {
        return {
            available: false,
            reason: 'voice_visual_not_available',
            message: 'Voice visual assistance is not available in this build.',
            waitingRequests,
        };
    }

    const [{ isBrowserVoiceViewActionIdV1, readBrowserVoiceActionBindingV1 }, { findVoiceExecutionActionSpec }, { DaemonBrowserViewListResponseV1Schema }, {
        BrowserAutomationActionResultV1Schema, BrowserAutomationInterruptedResultV1Schema,
        BrowserReviewedClickPayloadV1Schema,
    }, { actionInputValidationFailure }, { resolveVoiceRunWatchMessage }, { resolveComputerRegionWatchMessage }, { resolveVoiceBrowserWatchMessage },
        { readSharedBrowserView }] = await Promise.all([
        import('@happier-dev/protocol/actions/actionIdsBrowser'),
        import('@happier-dev/protocol/actions/actionSpecs'),
        import('@happier-dev/protocol/browser/control/v1'),
        import('@happier-dev/protocol/browser/automation/v1'),
        import('@happier-dev/protocol/actions/executor/actionInputValidation'),
        import('./resolveVoiceRunWatchMessage'),
        import('./resolveComputerRegionWatchMessage'),
        import('./resolveVoiceBrowserWatchMessage'),
        import('./sharedBrowserView'),
    ]);
    // However the watch was started, its result is spoken once in this call. A call that ends reports nothing.
    const report = (message: string | null, isWanted: () => boolean) =>
        !!message && !attempt.signal.aborted && voiceHooks.onWatchReport(message, isWanted);
    // Ending a watch replaces its value here, which also takes back a result that still waits to be said.
    let runReports = {};
    let regionReports = {};
    let browserReports = {};
    const hasConcealedBrowserDraft = (selection: VoiceVisualSelection) => {
        const draft = readSharedBrowserDraft(selection);
        return !!draft && !!feature.readComputerPictureConcealment(draft.document);
    };
    const registered = feature.createVoiceVisualFeature({
        ...attempt,
        accountScopesEqual: areServerAccountScopesEqual,
        createBrowserViewId: randomUUID,
        hasConcealedBrowserDraft,
        mergeSignals: mergeAbortSignals,
    });
    function settleBrowserResult(result: ActionExecuteResult): ActionExecuteResult {
        if (!result.ok) return result;
        const engine = BrowserAutomationActionResultV1Schema.safeParse(result.result);
        if (engine.success) {
            if (engine.data.status === 'succeeded') return result;
            const errorCode = engine.data.errorCode ?? engine.data.status;
            return { ok: false, errorCode, error: errorCode, details: engine.data };
        }
        if (BrowserAutomationInterruptedResultV1Schema.safeParse(result.result).success) {
            return { ok: false, errorCode: 'outcome_unknown', error: 'outcome_unknown', details: result.result };
        }
        return result;
    }
    const runAutomation = (actionId: string, actionRequestId: string, operands: Readonly<Record<string, unknown>>,
        selection: VoiceVisualSelection | null, execute: VoiceVisualBrowserActionDispatch<ActionExecuteResult>, signal?: AbortSignal,
        stayOnObservedPage?: boolean) =>
        registered.executeBrowserAction({ actionId, actionRequestId, operands, selection, signal,
            ...(stayOnObservedPage ? { stayOnObservedPage } : {}) },
            async (id, request, context) => settleBrowserResult(await execute(id, request, context)));
    const executeBrowserControl = createFrontDoorActionExecute();
    const controlBrowser: Parameters<typeof createVoiceBrowserWork>[0]['control'] =
        (kind, { target: { browserSessionId, viewId }, accountScope, machineId, signal }) =>
            executeBrowserControl(`browser.control.${kind}`, { kind, commandId: randomUUID(), browserSessionId, viewId }, {
                surface: 'ui', authority: 'present_user', defaultSessionId: null, serverId: accountScope.serverId,
                expectedAccountId: accountScope.accountId, externalActionTarget: { kind: 'machine', machineId }, signal,
            });
    // Sharing a tab to be used hands it over: what the person did there before no longer keeps Voice out.
    registered.subscribeShare(() => {
        const selection = registered.readVoiceVisualSelection(attempt.attemptId);
        if (selection?.access !== 'use' || readSharedBrowserView(selection)?.automationController?.controller !== 'human') return;
        fireAndForget(controlBrowser('handBack', selection), { tag: 'VoiceBrowser.share.handBack' });
    });
    const browserWork = createVoiceBrowserWork({
        signal: attempt.signal,
        control: controlBrowser,
        interruptReply: attempt.interruptReply,
        readController: selection => readSharedBrowserView(selection)?.automationController,
        subscribeController: subscribeRegisteredBrowserViews,
        readApprovalGuidance: () => selectVoiceCanApproveRequests(getStorage().getState().settings) ? 'spoken_decision' : 'tap_required',
        announceReview(question, signal, isWanted, heard, readByModel, shownOnCard) {
            const text = resolveOpenRequestOutcome(question);
            if (text) voiceHooks.onWatchReport(Object.assign(() => ({ text, continuesPersonTurn: false }), {
                exact: { signal, heard, readByModel, shownOnCard },
            }), isWanted);
        },
        reportReview(result) {
            voiceHooks.onWatchReport(() => ({ text: formatVoiceRequestReport({ actionId: 'browser.automation.click',
                input: {}, result, continues: () => false }, false), continuesPersonTurn: false }), () => !attempt.signal.aborted);
        },
        present: presentVoiceCard,
        withdraw: artifactId => { waitingRequests.withdraw(artifactId); },
    });
    /** The person has just answered the review of this exact form, so Send runs as their own confirmed Action and isn't asked twice. */
    const send: VoiceVisualBrowserActionDispatch<ActionExecuteResult> = (id, request, { voiceActionTransport: _transport, ...context }) =>
        executeBrowserControl.confirmed(id, request, { ...context, surface: 'ui', authority: 'present_user' });
    const bindMountedBrowserTools: RegisteredVoiceVisualFeature['bindMountedBrowserTools'] = (selection, execute) => {
        return async (actionId, input, actionRequestId, signal, stopSignal) => {
            const binding = readBrowserVoiceActionBindingV1(actionId);
            // One check against the schema Voice was given, before anything asks the person or touches the page.
            const parsed = findVoiceExecutionActionSpec(actionId, 'mounted_client')?.surfaceBindings?.voice?.inputSchema?.safeParse(input ?? {});
            if (!binding || !parsed) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
            if (!parsed.success) return actionInputValidationFailure(parsed.error);
            const operands = parsed.data as VoiceBrowserOperands;
            // Reads and the emergency stop never wait and are not steps.
            if (!selection || binding.access !== 'use' || binding.kind === 'cancelActive') {
                return bindBrowserActions(selection, execute)(actionId, operands, actionRequestId, signal);
            }
            const { timeoutMs } = operands;
            const call = (id: string, payload: Readonly<Record<string, unknown>>, stayOnObservedPage?: boolean) => runAutomation(id, randomUUID(),
                { ...payload, ...(timeoutMs ? { timeoutMs } : {}) }, selection, readBrowserVoiceActionBindingV1(id)?.kind === 'click' ? send : execute,
                undefined, stayOnObservedPage);
            if (binding.kind !== 'click') {
                return waitingRequests.follow({
                    actionId: binding.id, input: operands, signal, stopSignal, subject: selection.signal,
                    run: ({ signal: running, ask, isWanted }) => browserWork.step({ id: actionRequestId, actionId, input: operands, selection, call, signal: running, isWanted }, (onAsked, onAnswered) =>
                        bindBrowserActions(selection, async (id, request, context) => {
                            const result = await execute(id, request, context);
                            const settings = getStorage().getState().settings;
                            return settleAskedAction({
                                result, actionId: id, requestId: actionRequestId, scope: selection.accountScope, onAnswered,
                                ask(artifactId, scope, question) {
                                    ask(artifactId, scope, question);
                                    onAsked(artifactId);
                                },
                                ...(selectVoiceCanApproveRequests(settings) ? { readSpokenQuestion: (artifactId, account) => readSpokenApprovalQuestion({
                                    artifactId, account, input: operands, prefs: readVoicePrivacySettings(settings),
                                }) } : {}),
                            });
                        })(actionId, operands, actionRequestId, running)),
                });
            }
            const { reviewedClick } = BrowserReviewedClickPayloadV1Schema.parse(operands.payload);
            return browserWork.reviewSubmit({ selection, proposal: reviewedClick, call, signal });
        };
    };
    const bindBrowserActions = (selection: VoiceVisualSelection | null, execute: VoiceVisualBrowserActionDispatch<ActionExecuteResult>) =>
        async (actionId: string, operands: VoiceBrowserOperands, actionRequestId: string, signal?: AbortSignal): Promise<ActionExecuteResult> => {
            if (isBrowserVoiceViewActionIdV1(actionId)) {
                return registered.executeBrowserAction({ actionId, actionRequestId, operands, selection, signal },
                    async (id, request, context) => {
                        const result = await execute(id, request, context);
                        if (!result.ok || readBrowserVoiceActionBindingV1(id)?.kind !== 'listViews' || !selection) return result;
                        const listed = DaemonBrowserViewListResponseV1Schema.safeParse(result.result);
                        if (!listed.success) return { ok: false, errorCode: 'invalid_rpc_response', error: 'invalid_rpc_response' };
                        const { browserSessionId, viewId } = selection.target;
                        const shown = readSharedBrowserView(selection);
                        const views = listed.data.views.some(view => view.browserSessionId === browserSessionId && view.viewId === viewId)
                            ? [{ viewId, title: shown?.title ?? null, url: shown?.currentUrl ?? null }]
                            : [];
                        return { ...result, result: { views } };
                    });
            }
            const { payload, timeoutMs } = operands;
            return runAutomation(actionId, actionRequestId, { ...payload, timeoutMs }, selection, execute, signal);
        };
    const runWatchListeners = new Set<() => void>();
    let watchedRun: string | null = null;
    let runWatchState: VoiceRunWatchState | null = null;
    let watchedSession: VoiceWatchedSession | null = null;
    let runWatchSpoken = false;
    const runWatch = registered.createVoiceWatch(state => {
        const name = watchedSession && !watchedSession.runId ? voiceHooks.readSessionName(watchedSession.address) : undefined;
        runWatchState = name === undefined ? state : { ...state, sessionName: name };
        if (watchedSession) {
            const { address, runId } = watchedSession;
            if (state.status === 'watching') voiceHooks.onSessionWatch(address, runId ? { runId } : 'watching');
            else if (state.status !== 'finished') voiceHooks.onSessionWatch(address, null);
            // The Session of a Run answers its end next. Nothing else is going on there, so the watch has that covered too.
            else if (!runId || !voiceHooks.isSessionWorking(address)) voiceHooks.onSessionWatch(address, 'told');
        }
        const reports = runReports;
        runWatchSpoken = report(resolveVoiceRunWatchMessage(runWatchState), () => runReports === reports);
        for (const listener of runWatchListeners) listener();
    }, error => fireAndForget(Promise.reject(error), { tag: 'VoiceRunWatch.cleanup' }));
    /** The person no longer wants to hear about it, so the general notices don't say it either. */
    const stopRunWatch = () => {
        if (runWatchState?.status !== 'watching') return;
        runWatch.stop();
        if (watchedSession && !watchedSession.runId) voiceHooks.onSessionWatch(watchedSession.address, 'told');
    };
    const browserWatchListeners = new Set<() => void>();
    let watchedBrowser: VoiceVisualSelection | null = null;
    let browserWatchState: VoiceVisualWatchState | null = null;
    let browserWatchSpoken = false;
    const browserWatch = registered.createVoiceWatch(state => {
        browserWatchState = state;
        if (state.status === 'stopped') browserReports = {};
        const reports = browserReports;
        const selection = watchedBrowser;
        const message = resolveVoiceBrowserWatchMessage(state);
        const isWanted = () => browserReports === reports && selection?.signal.aborted === false;
        browserWatchSpoken = state.kind === 'browser' && state.status === 'changed' && selection && message
            ? voiceHooks.onWatchReport(Object.assign(() => ({ text: message, continuesPersonTurn: false }), {
                exact: { signal: selection.signal },
            }), isWanted)
            : report(message, isWanted);
        for (const listener of browserWatchListeners) listener();
    }, error => fireAndForget(Promise.reject(error), { tag: 'VoiceBrowser.watch.cleanup' }));
    function startBrowserWatch(selection: VoiceVisualSelection,
        input: Readonly<{ payload: VoiceBrowserAutomationOperandsV1['payload']; timeoutMs?: number }>, requestId: string,
        execute: VoiceVisualBrowserActionDispatch<ActionExecuteResult>, textWatch?: Readonly<{ continuing: boolean }>) {
        if (attempt.signal.aborted) return;
        browserReports = {};
        watchedBrowser = selection;
        const dispatch = bindMountedBrowserTools(selection, execute);
        let baseline: { text: string; revision: number } | undefined;
        let nextRequestId: string | undefined = requestId;
        const wait = async (signal: AbortSignal): Promise<VoiceVisualBrowserCondition> => {
            while (!signal.aborted) {
                const operands = textWatch ? {
                    ...input,
                    payload: { ...input.payload, condition: { kind: 'text_changed', ...(baseline ? { since: baseline.revision } : {}) } },
                } : input;
                const result = await dispatch('browser.automation.waitFor', operands, nextRequestId ?? randomUUID(), signal);
                nextRequestId = undefined;
                if (!result.ok) {
                    // The Machine's normal Action deadline bounds each wait, while the share bounds the watch.
                    if (baseline && result.errorCode === 'timed_out'
                        && BrowserAutomationActionResultV1Schema.safeParse(result.details).data?.status === 'timed_out') continue;
                    return { status: 'unavailable', code: result.errorCode, cause: result };
                }
                const answer = BrowserAutomationActionResultV1Schema.safeParse(result.result);
                if (!answer.success || answer.data.status !== 'succeeded') {
                    return { status: 'unavailable', code: 'browser_condition_unavailable', cause: result };
                }
                if (!textWatch) return { status: 'matched' };
                const { text, revision } = answer.data.resultSummary;
                // An older host can answer the appearance wait without understanding the text condition.
                if (typeof text !== 'string' || typeof revision !== 'number') {
                    return { status: 'unavailable', code: 'browser_condition_unavailable', cause: result };
                }
                const changed = baseline !== undefined && baseline.text !== text;
                baseline = { text, revision };
                if (changed) return { status: 'changed', text, continuing: textWatch.continuing };
            }
            return { status: 'unavailable', code: 'browser_condition_unavailable' };
        };
        browserWatch.start(registered.createBrowserWatchSource(selection, (_held, signal) => wait(signal), textWatch?.continuing));
    }
    const regionWatchListeners = new Set<() => void>();
    let watchedRegion: {
        binding: VoiceVisualComputerBinding;
        stream?: ComputerWatchStream;
        continuing: boolean;
        changes: number;
    } | null = null;
    let regionWatchState: RegionWatchState | null = null;
    let regionWatchSpoken = false;
    let offeredRegionWatch: Readonly<{ binding: VoiceVisualComputerBinding; start: (continuing: boolean) => void }> | null = null;
    const publishRegion = (state: RegionWatchState) => {
        regionWatchState = state;
        const reports = regionReports;
        regionWatchSpoken = report(resolveComputerRegionWatchMessage(state), () => regionReports === reports);
        for (const listener of regionWatchListeners) listener();
    };
    const regionWatch = registered.createVoiceWatch(state => {
        const watched = watchedRegion;
        if (state.status === 'changed' && watched?.continuing) {
            publishRegion({ kind: 'region', status: 'watching', changes: ++watched.changes });
            return;
        }
        if (watched && state.status !== 'watching') watched.stream = undefined;
        publishRegion(state);
    }, error => fireAndForget(Promise.reject(error), { tag: 'VoiceComputer.regionWatch.cleanup' }));
    const showDesktopGuidance: RegisteredVoiceVisualFeature['showDesktopGuidance'] = async (source, presentation) => {
        try {
            const port = await createDesktopNativeOverlayPort(presentation.route);
            return await feature.presentDesktopGuidance(
                (source, options) => registered.showDesktopGuidance(invokeDesktopNativeOverlay, source, options),
                source, presentation, port,
            );
        } catch (error) {
            return { ok: false, error };
        }
    };
    let computerControlResult: Readonly<{
        selection: VoiceVisualComputerBinding; outcome: ComputerOutcome<ComputerActionResultV1>;
    }> | null = null;
    const computerControlListeners = new Set<() => void>();
    const publishComputerControlResult: RegisteredVoiceVisualFeature['publishComputerControlResult'] = (selection, outcome) => {
        if (selection.signal.aborted || registered.readComputerShare() !== selection) return;
        computerControlResult = { selection, outcome };
        for (const listener of computerControlListeners) listener();
    };
    let computerRecording: ComputerRecordingSessionV1 | null = null;
    const publishComputerRecording: RegisteredVoiceVisualFeature['publishComputerRecording'] = next => {
        // An older clip settling is no news while another recording runs.
        if (computerRecording && computerRecording.recordingId !== next.recordingId
            && isRunningComputerRecording(computerRecording) && !isRunningComputerRecording(next)) return;
        computerRecording = next;
        for (const listener of computerControlListeners) listener();
    };
    const stopComputerRecording: RegisteredVoiceVisualFeature['stopComputerRecording'] = async (
        { accountScope: { serverId, accountId } }, { machineId, sourceId, recordingId },
    ) => {
        const result = await executeSharedComputerAction(recordingIds.stop, { machineId, sourceId, recordingId }, {
            surface: 'ui', authority: 'present_user', defaultSessionId: null, serverId, runtimeAccountId: accountId, expectedAccountId: accountId,
            externalActionTarget: { kind: 'machine', machineId },
        });
        if (!result.ok) return presentBrowserRecordingActionFailure('stop', result);
        const recording = readAnsweredComputerRecording(result.result);
        // No recording in the answer: the person had already discarded it.
        if (!recording) return;
        publishComputerRecording(recording);
        presentRecordingStopOutcome(result.result);
    };
    // Drawings remain open in the Browser. The call carries each unchanged document with one Voice turn.
    const sentBrowserDrawings = new WeakSet<ImageMarksDocumentV1>();
    const mounted: RegisteredVoiceVisualFeature = {
        ...registered,
        canStopSharedWork() {
            if (waitingRequests.read().length) return true;
            const computer = registered.readComputerShare();
            if (computer) {
                const last = mounted.readComputerControlResult(computer);
                const stopped = last?.ok && last.value.status === 'interrupted';
                return !computer.signal.aborted && computer.access === 'use' && !stopped;
            }
            return browserWork.work.canStop();
        },
        async controlSharedWork(control) {
            if (control === 'stop_watching') return mounted.stopWatching();
            if (control === 'stop_sharing') return mounted.stopSharing();
            if (control === 'stop') waitingRequests.withdraw();
            const computer = registered.readComputerShare();
            if (computer && !computer.signal.aborted) {
                if (computer.access !== 'use') return;
                const { accountScope, source: { machineId }, signal } = computer;
                const client = createComputerControlClient({
                    serverId: accountScope.serverId, machineId,
                    source: { kind: 'machine-person', personId: accountScope.accountId },
                }, (id, input, context) => executeSharedComputerAction(id, input, {
                    ...context, expectedAccountId: accountScope.accountId,
                    externalActionTarget: { kind: 'machine', machineId }, signal,
                }));
                const outcome = await (control === 'continue' ? client.handBack() : client.interrupt());
                publishComputerControlResult(computer, outcome);
                return;
            }
            switch (control) {
                case 'pause': return browserWork.work.pause('voice');
                case 'take_over': return browserWork.work.takeOver('voice');
                case 'continue': return browserWork.work.resume();
                case 'stop': return browserWork.work.cancel();
            }
        },
        stopWatching(selection) {
            if (!selection || selection === watchedBrowser) {
                browserReports = {};
                browserWatch.stop();
            }
            if (!selection || selection === watchedRegion?.binding) {
                regionReports = {};
                regionWatch.stop();
            }
            if (!selection) {
                runReports = {};
                stopRunWatch();
            }
        },
        stopSharing(selection) {
            const computer = registered.readComputerShare();
            const browser = registered.readVoiceVisualSelection(attempt.attemptId);
            // The person ended what these watches look at, so they end without a result. A Run watch shares nothing and goes on.
            if (computer && (!selection || selection === computer)) {
                mounted.stopWatching(computer);
                computer.release();
            }
            if (browser && (!selection || selection === browser)) {
                mounted.stopWatching(browser);
                registered.clearVoiceVisualTarget(browser);
            }
        },
        publishComputerControlResult,
        readComputerControlResult: selection => computerControlResult?.selection === selection ? computerControlResult.outcome : null,
        subscribeComputerControlResult(listener) {
            computerControlListeners.add(listener);
            return () => { computerControlListeners.delete(listener); };
        },
        followComputerRecording(selection, answer, durationMs) {
            const recording = readAnsweredComputerRecording(answer);
            if (!recording) return;
            publishComputerRecording(recording);
            if (recording.stoppedAtMs !== undefined) return;
            const stop = () => fireAndForget(stopComputerRecording(selection, recording), { tag: 'VoiceComputer.recording.stop' });
            if (selection.signal.aborted) stop();
            else selection.signal.addEventListener('abort', stop, { once: true });
            // The Machine ends a timed recording itself; Stop at that moment only joins it and answers with the clip.
            // Past the longest delay a client timer can hold, the person's own Stop answers with the clip.
            if (typeof durationMs !== 'number' || durationMs > 2_147_483_647) return;
            setTimeout(() => {
                if (!selection.signal.aborted && computerRecording?.recordingId === recording.recordingId
                    && isRunningComputerRecording(computerRecording)) stop();
            }, durationMs);
        },
        publishComputerRecording,
        readComputerRecording: () => computerRecording,
        stopComputerRecording,
        readSharedContext(mode) {
            const textOnly = mode === 'text_only';
            const computer = registered.readComputerShare();
            if (!computer) {
                const browser = registered.readVoiceVisualSelection(attempt.attemptId);
                if (!browser) return 'Nothing is shared with Voice now, so there is no window, display or Browser tab to look at, click, type or send a form in, no marked picture and no recording to send. When asked for one, also as "this page" or "this form", say so and that it can be shared from the Voice card; ask for no Session and start none for it. Never send a message about a picture or recording without it.';
                const asks = browser.access === 'see' ? ' Make the call and let Happier ask for each step unless the person allowed that Action.' : '';
                return `A Browser tab is shared in ${browser.access} mode. Through action_execute, read field and button names and selectors with browser.automation.semanticSnapshot. getActionSpec gives each Action's payload. Use browser.automation.tap for links and ordinary buttons. Fill fields one at a time with browser.automation.setValue and report success only after it succeeds. To send a form, call browser.automation.click with {"payload":{"reviewedClick":{"locator":"<send button>","field":{"locator":"<filled field>","value":"<its value>"}}}}. The person reviews it before Send. Re-sharing ends the review. Repeat the call to ask again.${asks} Use these Actions for this tab without delegating to a coding session.`;
            }
            const source = computer.source.target.kind === 'window' ? 'Computer window' : 'Computer display';
            const observe = textOnly
                ? 'Read accessibility text through action_execute with computer.query.'
                : 'Call action_execute with computer.capture for an image or computer.query for accessibility.';
            const input = computer.access === 'use'
                ? ` Use computer.input through action_execute for requested input${textOnly ? '' : ' against the current capture'}.`
                : ` You can only ${textOnly ? 'read it' : 'look at it'}. When asked to click or type there, say that the person can share it again with See and use.`;
            const draw = textOnly ? '' : ' To point something out or draw on the picture, call media.annotation.apply through action_execute, never a mouse drag: {"target":{"kind":"capture","captureRef":"<captureId>"},"operations":[{"kind":"mark.add","mark":{"id":"1","kind":"arrow","from":{"x":500,"y":500},"to":{"x":640,"y":900},"color":"blue","size":"m"}}]}, or kind ellipse with rect {x,y,width,height}. Positions are 0..1000 of the picture.';
            const record = ' When asked to record, use computer.recording.start through action_execute, with durationMs only for a requested length, and computer.recording.stop to stop it.';
            const send = ` Only when the person asks to send ${textOnly ? '' : 'the marked picture or '}the recording, send a message to the existing Session they name, with heldItem. ${textOnly ? 'No' : 'Words about the picture do not send it, and no'} new Session is needed. Every other message goes without heldItem.`;
            return `A ${source} is shared in ${computer.access} mode. ${observe}${input}${draw}${record}${send} Handle requests about this source here without delegating to a coding session.`;
        },
        readAccountScope: attempt.readAccountScope,
        recordComputerPoint: (binding, pictureKey, point) => binding === registered.readComputerShare()
            && feature.recordComputerPicturePoint(binding, pictureKey, point, randomUUID),
        subscribeSharedContext: registered.subscribeShare,
        readSharedObservation(label, delivery) {
            const sessionAttachment = delivery === 'session_attachment';
            if (readPrivateEntryMediaSignal().aborted) return null;
            const computer = registered.readComputerShare();
            const browser = registered.readVoiceVisualSelection(attempt.attemptId);
            const scope = computer?.accountScope ?? browser?.accountScope;
            if (!scope) return null;
            const { observationMode } = readVoiceVisualPreferences(scope);
            const snapshot = observationMode === 'turn_snapshot' || observationMode === 'auto';
            if (!computer) return browser ? readSharedBrowserObservation(
                browser, label, snapshot, feature.readComputerPictureConcealment, sessionAttachment ? undefined : sentBrowserDrawings,
                sessionAttachment,
            ) : null;
            return mounted.readHeldComputerObservation(label, snapshot ? async (selection, signal) => {
                const result = await registered.executeComputerAction('computer.capture', {}, scope,
                    (input, { account, machineId, signal: captureSignal }) => executeSharedComputerAction('computer.capture', input, {
                        surface: 'ui', authority: 'present_user', defaultSessionId: null,
                        runtimeAccountId: account.accountId, expectedAccountId: account.accountId, serverId: account.serverId,
                        externalActionTarget: { kind: 'machine', machineId }, signal: captureSignal,
                    }), signal, selection);
                return result.ok && !selection.signal.aborted;
            } : undefined, !snapshot, undefined, sessionAttachment);
        },
        async prepareSharedSpokenTurn(turnId, destination, signal, requireDisclosedDestination) {
            if (requireDisclosedDestination) {
                const share = registered.readComputerShare() ?? registered.readVoiceVisualSelection(attempt.attemptId);
                if (share?.imageDestination !== destination) return null;
            }
            const accountScope = attempt.readAccountScope();
            const source = accountScope && mounted.readSharedObservation(
                'Shared visual source', requireDisclosedDestination ? 'session_attachment' : undefined,
            );
            if (!accountScope || !source || signal.aborted) return null;
            const lifetime = mergeAbortSignals([source.signal, signal, readPrivateEntryMediaSignal()]);
            try {
                const observation = await registered.prepareMountedTurn({
                    turnId, text: '', accountScope, source: { ...source, signal: lifetime.signal },
                }, { native: destination, prepare: media => media?.parts.filter(part => part.kind === 'image') ?? [] });
                if (observation.status === 'refused') return observation;
                const images = requireDisclosedDestination
                    ? await Promise.all(observation.result.map(prepareVoicePicture))
                    : observation.result;
                return images.length ? { status: 'sent', result: { images, source } }
                    : { status: 'refused', code: 'observation_unavailable' };
            } finally {
                lifetime.dispose();
            }
        },
        bindMountedBrowserTools,
        browserWork: browserWork.work,
        waitingRequests,
        readHeldComputerObservation(label, capture, requireMarks = false, addressed, sessionAttachment = false) {
            const privateEntry = readPrivateEntryMediaSignal();
            const selection = addressed?.selection ?? registered.readComputerShare();
            if (!selection || selection.signal.aborted || privateEntry.aborted) return null;
            const initial = selection.marks.read();
            // Cropped pixels are useful for a question, but cannot address the whole capture for input.
            if (addressed && (initial?.picture.id !== addressed.captureId || initial.person.crop)) return null;
            const annotated = !!(initial?.person.marks.length || initial?.person.crop || initial?.voice.marks.length);
            if ((!capture && !initial?.picture.uri) || (requireMarks && !annotated)) return null;
            let disclosed: ImageMarksDocumentV1 | undefined;
            const isCurrent = () => !privateEntry.aborted && !selection.signal.aborted
                && disclosed !== undefined && selection.marks.read()?.person === disclosed;
            return {
                label,
                signal: selection.signal,
                isCurrent,
                async readImage(signal) {
                    if (signal.aborted || selection.signal.aborted || privateEntry.aborted) return null;
                    let held = initial;
                    if (capture && !annotated) {
                        if (!await capture(selection, signal)) return null;
                        held = selection.marks.read();
                    }
                    const uri = held?.picture.uri;
                    if (!held || !uri) return null;
                    disclosed = held.person;
                    if (signal.aborted || !isCurrent()) return null;
                    const concealment = feature.readComputerPictureConcealment(held.person);
                    if (sessionAttachment && annotated) {
                        const { renderHeldComputerAttachment } = await import('./heldItemSend');
                        if (signal.aborted || !isCurrent()) return null;
                        const image = await renderHeldComputerAttachment(held, uri);
                        return image.ok && !signal.aborted && isCurrent()
                            ? { kind: 'image', mimeType: 'image/png', bytes: image.png }
                            : null;
                    }
                    if (concealment) {
                        const [{ flattenAnnotatedImage }, { omitCoveredWords }] = await Promise.all([
                            import('@/components/ui/media/annotation/flattenImage'),
                            import('@/components/ui/media/annotation/imageMarkDisclosure'),
                        ]);
                        if (signal.aborted || !isCurrent()) return null;
                        const image = await flattenAnnotatedImage({ uri, ...held.picture.image }, {
                            ...held.person, marks: held.person.marks.filter(mark => mark.kind === 'blur'),
                        }, { opaqueRedaction: true });
                        if (!image.ok || signal.aborted || !isCurrent()) return null;
                        const marks = omitCoveredWords(held.person).marks.filter(mark => mark.kind !== 'blur');
                        const picture = await prepareVoicePicture({ kind: 'image', mimeType: 'image/png', bytes: image.png,
                            ...(held.person.crop ? {} : { captureId: held.picture.id, ...(marks.length ? { marks: { ...held.person, marks } } : {}) }),
                        });
                        return !signal.aborted && isCurrent() ? picture : null;
                    }
                    const data = /^data:image\/(png|jpeg|webp);base64,/.exec(uri);
                    if (!data) return null;
                    const bytes = decodeBase64(uri.slice(data[0].length));
                    if (!bytes.length) return null;
                    if (sessionAttachment) return { kind: 'image', mimeType: `image/${data[1]}`, bytes };
                    const picture = await prepareVoicePicture({ kind: 'image', mimeType: `image/${data[1]}`, bytes, captureId: held.picture.id,
                        ...(held.person.marks.length ? { marks: held.person } : {}) });
                    return !signal.aborted && isCurrent() ? picture : null;
                },
            };
        },
        runWatch: {
            read: key => key === undefined || key === watchedRun ? runWatchState : null,
            subscribe(listener) {
                runWatchListeners.add(listener);
                return () => { runWatchListeners.delete(listener); };
            },
            readSpoken: () => runWatchSpoken,
            start(key, wait, about) {
                if (attempt.signal.aborted) return;
                // A new watch replaces a running one, whose Session the general notices report again.
                if (watchedSession && runWatchState?.status === 'watching') voiceHooks.onSessionWatch(watchedSession.address, null);
                watchedSession = about ?? null;
                watchedRun = key;
                runWatch.start(registered.createRunWatchSource(attempt.signal, wait));
            },
            stop(key) { if (key === watchedRun) stopRunWatch(); },
        },
        browserWatch: {
            read: selection => selection === watchedBrowser ? browserWatchState : null,
            readSpoken: () => browserWatchSpoken,
            subscribe(listener) {
                browserWatchListeners.add(listener);
                return () => { browserWatchListeners.delete(listener); };
            },
            start: startBrowserWatch,
            startShared(locator, continuing) {
                const selection = registered.readVoiceVisualSelection(attempt.attemptId);
                if (!selection || selection.signal.aborted) return 'voice_watch_share_required';
                startBrowserWatch(selection, { payload: { locator } }, randomUUID(), executeBrowserControl, { continuing });
                return null;
            },
        },
        regionWatch: {
            read: binding => !binding || binding === watchedRegion?.binding ? regionWatchState : null,
            readStream: binding => regionWatchState?.status === 'watching' && (!binding || binding === watchedRegion?.binding)
                ? watchedRegion?.stream ?? null : null,
            subscribe(listener) {
                regionWatchListeners.add(listener);
                return () => { regionWatchListeners.delete(listener); };
            },
            readSpoken: () => regionWatchSpoken,
            offer(binding, start) { offeredRegionWatch = { binding, start }; },
            startShared(continuing) {
                const share = registered.readComputerShare();
                if (!share || share.signal.aborted) return 'voice_watch_share_required';
                if (offeredRegionWatch?.binding !== share) return 'voice_watch_unavailable';
                offeredRegionWatch.start(continuing);
                return null;
            },
            start(binding, frames, stream, continueOnChange) {
                if (attempt.signal.aborted || binding !== registered.readComputerShare()) return;
                const continuing = continueOnChange ?? readVoiceVisualPreferences(binding.accountScope).observationMode === 'live_watch';
                const source = registered.createComputerRegionWatchSource(binding, frames, continuing);
                if (source) {
                    watchedRegion = { binding, stream, continuing, changes: 0 };
                    regionWatch.start(source);
                } else {
                    regionWatch.stop();
                    watchedRegion = { binding, continuing, changes: 0 };
                    publishRegion({ kind: 'region', status: 'unavailable', code: 'target_unavailable' });
                }
            },
        },
        showDesktopGuidance,
        async showComputerDesktopGuidance(binding, picture, signal) {
            const lifetime = mergeAbortSignals([binding.signal, signal]);
            let shown: VoiceVisualGuidancePresentationResult | undefined;
            try {
                const { createComputerDesktopGuidanceSource }: {
                    createComputerDesktopGuidanceSource(
                        binding: VoiceVisualComputerBinding, picture: ComputerGuidancePicturePort,
                        signal: AbortSignal, makeMarkId: () => string,
                    ): VoiceVisualGuidancePresentationSource | null;
                } = await import('../../../../../packages/voice-visual/src/desktopGuidancePresentation.ts' as string);
                const source = createComputerDesktopGuidanceSource(binding, picture, lifetime.signal, randomUUID);
                if (!source) return { ok: false, error: { code: 'picture_retired' } };
                shown = await showDesktopGuidance(source, { route: '/desktop/voice-guidance', releaseShortcut: 'Super+Shift+Escape' });
                if (shown.ok) void shown.done.then(lifetime.dispose);
                return shown;
            } catch (error) {
                return { ok: false, error };
            } finally {
                if (!shown?.ok) lifetime.dispose();
            }
        },
    };
    return mounted;
}
