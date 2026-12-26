import type { ACTION_ID_FAMILIES_V1, ComputerVoiceShareActionId } from '../actions/actionIds.js';
import type { BrowserVoiceViewActionIdV1 } from '../actions/actionIdsBrowser.js';
import type { ActionExecuteResult } from '../actions/actionExecutionResult.js';
import type { MediaAnnotationActionRequestV1, MediaAnnotationReadResultV1, MediaAnnotationApplyResultV1 } from '../actions/mediaAnnotationAction.js';
import type { BrowserAutomationActionKindV1 } from '../browser/automation/kinds.js';
import type { BrowserCommandV1, DaemonBrowserViewListRequestV1 } from '../browser/control/v1.js';
import type { BrowserPlatformV1 } from '../browser/view/v1.js';
import type { ComputerCaptureGeometryV1, ComputerProviderIdV1, ComputerTargetV1 } from '../computer/v1.js';
import type { ExecutionRunTerminalStatus } from '../execution/runs/waitForTerminal.js';
import type { ImageMarksDocumentV1, ImageMarksImageV1, ImagePointV1 } from '../sessions/media/imageMarksV1.js';

/** Host ports for optional Voice visual assistance, shared by the host and feature implementation. */
type AccountScope = Readonly<{ serverId: string; accountId: string }>;
type Retirement = Readonly<{ dispose(): void }>;

type AccountLifetime = Readonly<{
    scope: AccountScope;
    isCurrent(): boolean;
    onRetire(cancel: () => void): Retirement;
}>;

export type VoiceVisualFeatureHost = Readonly<{
    attemptId: string;
    signal: AbortSignal;
    readAccountScope(): AccountScope | null;
    accountScopesEqual(a: AccountScope | null, b: AccountScope): boolean;
    createBrowserViewId(): string;
    hasConcealedBrowserDraft?(selection: VoiceVisualSelection): boolean;
    /** @deprecated Browser tool bindings are read from the Action catalog. */
    readBrowserAction?(actionId: string): Readonly<{
        id: VoiceVisualBrowserActionId;
        kind: BrowserAutomationActionKindV1;
    }> | null;
    mergeSignals(signals: readonly [AbortSignal, AbortSignal | undefined]): Retirement & { signal: AbortSignal };
}>;

type BrowserTarget = Readonly<{
    browserSessionId: string;
    viewId: string;
    navigationGeneration: number;
}>;
type BrowserRow = Readonly<{ key: string; title: string | null; url: string | null }>;
type BrowserView = BrowserRow & BrowserTarget & Readonly<{ platform?: BrowserPlatformV1 }>;

export type VoiceVisualAccess = 'see' | 'use';
export type VoiceVisualSelection = Readonly<{
    attemptId: string;
    accountScope: AccountScope;
    machineId: string;
    access: VoiceVisualAccess;
    target: BrowserTarget;
    imageDestination?: string;
    signal: AbortSignal;
}>;

export type VoiceVisualBrowserPickerInput = Readonly<{
    accountLifetime: AccountLifetime;
    machineId: string;
    processingDestination: string;
    imageDestination?: string;
    /** Browser's mounted managed views for the supplied Account and Machine. */
    listViews(): readonly BrowserView[];
    readView(key: string): BrowserView | null;
}>;

type BrowserShare = Readonly<{
    disclosure: Readonly<{
        source: BrowserRow;
        processingDestination: string;
        data: readonly ['page_text', 'page_structure', 'screenshots'];
        access: VoiceVisualAccess;
    }>;
    share(): boolean;
}>;

export type VoiceVisualBrowserPicker = Readonly<{
    rows: readonly BrowserRow[];
    disclose(choice: Readonly<{ key: string; access: VoiceVisualAccess }>): BrowserShare | null;
}>;

export type VoiceVisualBrowserCall = Readonly<{
    actionId: string;
    actionRequestId: string;
    operands: Readonly<Record<string, unknown>>;
    /** The share captured at turn entry. A later share cannot retarget this turn. */
    selection: VoiceVisualSelection | null;
    /** A form read on Hand back can only resume the review on its original page. */
    stayOnObservedPage?: boolean;
    signal?: AbortSignal;
}>;

export type VoiceVisualBrowserActionId = typeof ACTION_ID_FAMILIES_V1.browser_automation[number] | BrowserVoiceViewActionIdV1;

type BrowserViewActionRequest = DaemonBrowserViewListRequestV1 | Extract<BrowserCommandV1, { kind: 'openView' | 'focusView' }>;

export type VoiceVisualBrowserActionDispatch<Result> = (
    actionId: VoiceVisualBrowserActionId,
    request: Readonly<BrowserTarget & {
        v: 1;
        automationRequestId: string;
        actionKind: BrowserAutomationActionKindV1;
        requestedBy: 'agent';
        requesterRef: Readonly<{ kind: 'account'; id: string }>;
        payload: Readonly<Record<string, unknown>>;
        timeoutMs: unknown;
    }> | Readonly<(Pick<BrowserTarget, 'browserSessionId' | 'viewId'> | BrowserViewActionRequest) & { actionKind?: never }>,
    context: Readonly<{
        surface: 'voice';
        authority: 'account_automation';
        voiceActionTransport: 'mounted_client';
        /** The tab is still shared with "See and use", checked when the step starts. */
        shareConsentGranted?: true;
        serverId: string;
        expectedAccountId: string;
        externalActionTarget: Readonly<{ kind: 'machine'; machineId: string }>;
        defaultSessionId: null;
        actionRequestId: string;
        signal: AbortSignal;
    }>,
) => Promise<Result>;

export type VoiceVisualMountedBrowserPicker = VoiceVisualBrowserPicker & Readonly<{ cancelDisclosure(): void }>;

type RefusalCode = 'target_unavailable' | 'access_denied' | 'invalid_tool_call' | 'tool_cancelled';
export type VoiceVisualRefusal = Readonly<{ ok: false; errorCode: RefusalCode; error: RefusalCode }>;

export type VoiceVisualComputerShare = Readonly<{
    source: Readonly<{ machineId: string; provider: ComputerProviderIdV1; target: ComputerTargetV1 }>;
    access: VoiceVisualAccess;
    processingDestination: string;
    imageDestination?: string;
    /** What the person shared, in the words they chose it by. */
    title?: string;
}>;

export type VoiceVisualHeldPicture = Readonly<{
    id: string;
    image: ImageMarksImageV1;
    uri?: string;
    geometry?: ComputerCaptureGeometryV1;
}>;
type PictureMarks = Readonly<{
    picture: VoiceVisualHeldPicture;
    person: ImageMarksDocumentV1;
    voice: ImageMarksDocumentV1;
}>;
export type VoiceVisualPictureMarksController = Readonly<{
    present(picture: VoiceVisualHeldPicture | null): void;
    read(): PictureMarks | null;
    subscribe(listener: () => void): () => void;
    update(picture: VoiceVisualHeldPicture, author: 'person' | 'voice', marks: ImageMarksDocumentV1['marks']): boolean;
}>;

export type VoiceVisualComputerBinding = VoiceVisualComputerShare & Readonly<{
    accountScope: AccountScope;
    sourceId: string;
    signal: AbortSignal;
    marks: VoiceVisualPictureMarksController;
    release(): void;
}>;
type ComputerShareReview = Readonly<{
    disclosure: VoiceVisualComputerShare & Readonly<{ mayIncludeNotifications: boolean }>;
    share(): Promise<VoiceVisualComputerBinding | VoiceVisualRefusal>;
}>;
type ComputerVoiceActionDispatch = (input: Readonly<Record<string, unknown>>, scope: Readonly<{
    account: AccountScope; machineId: string; signal: AbortSignal;
}>) => Promise<ActionExecuteResult>;

export type VoiceVisualCapture = Readonly<{ kind: 'image' | 'recording' }>;
export type VoiceVisualHandoffDestination = Readonly<{ serverId: string; sessionId: string }>;
export type VoiceVisualDraftReceipt = Readonly<{ destination: VoiceVisualHandoffDestination; attachmentIds: readonly string[] }>;
type HandoffRefusal = Readonly<{ ok: false; errorCode: string }>;
type CaptureReview<Media> = Readonly<{ capture: Media; signal: AbortSignal }>;
type DraftAttached = Readonly<{ ok: true; receipt: VoiceVisualDraftReceipt }>;
export type VoiceVisualHandoffHost<Media, AttachRefusal> = Readonly<{
    attach(capture: Media, destination: VoiceVisualHandoffDestination, signal: AbortSignal): Promise<DraftAttached | AttachRefusal>;
}>;
export type VoiceVisualHandoff<Media, AttachRefusal> = Readonly<{
    offer(capture: Media, sourceSignal: AbortSignal): CaptureReview<Media> | null;
    dismiss(review: CaptureReview<Media>): void;
    attach(review: CaptureReview<Media>, destination: VoiceVisualHandoffDestination): Promise<DraftAttached | AttachRefusal | VoiceVisualRefusal>;
}>;

export type VoiceMediaImagePart = Readonly<{
    kind: 'image';
    mimeType: `image/${string}`;
    /** Pixels prepared for disclosure by the source, including any redaction. */
    bytes: Uint8Array;
    marks?: ImageMarksDocumentV1;
    /** The Computer capture these pixels come from, so input can address this picture. */
    captureId?: string;
}>;
type ImagePart = VoiceMediaImagePart;
type AudioPart = Readonly<{ kind: 'audio'; mimeType: `audio/${string}`; bytes: Uint8Array }>;
type DescriptionPart = Readonly<{ kind: 'image_description'; text: string }>;
export type VoiceMediaInput = Readonly<{
    turnId: string;
    text: string;
    /** Ephemeral parts. The transport encodes these separately from retained text. */
    parts: readonly (ImagePart | AudioPart | DescriptionPart)[];
}>;
export type VoiceVisualMediaSource = Readonly<{
    label: string;
    signal: AbortSignal;
    readImage(signal: AbortSignal): Promise<ImagePart | null>;
    isCurrent?(): boolean;
}>;
type MediaRefusal = 'observation_unavailable' | 'audio_unavailable' | 'tool_cancelled';
export type VoiceVisualMediaResult<Result> = Readonly<{ status: 'sent'; result: Result }> | Readonly<{ status: 'refused'; code: MediaRefusal }>;

export type MountedVoiceVisualTurn = Readonly<{
    turnId: string;
    text: string;
    audio?: AudioPart;
    accountScope: AccountScope;
    source: VoiceVisualMediaSource;
    /** Resolved from the person's explicit selection for this Home. */
    helper?: Readonly<{
        destination: string;
        accountScope: AccountScope;
        describeImage(image: ImagePart, signal: AbortSignal): Promise<string>;
    }>;
}>;

export type MountedVoiceVisualTurnPorts<Result> = Readonly<{
    native: string | null;
    audio?: boolean;
    prepare(media?: VoiceMediaInput, signal?: AbortSignal): Result;
}>;

export type VoiceVisualWatchKind = 'run' | 'region' | 'browser';
export type VoiceVisualWatchUnavailable = Readonly<{ status: 'unavailable'; code: string; cause?: unknown }>;
type WatchMatch = {
    run: Readonly<{ status: 'finished'; runStatus: ExecutionRunTerminalStatus }>;
    region: Readonly<{ status: 'changed' }>;
    browser: Readonly<{ status: 'matched' }> | Readonly<{ status: 'changed'; text: string; continuing: boolean }>;
};
export type VoiceWatchEvent<K extends VoiceVisualWatchKind> = WatchMatch[K] | VoiceVisualWatchUnavailable | Readonly<{ status: 'observing' }>;
export type VoiceVisualWatchSource<K extends VoiceVisualWatchKind> = Readonly<{
    kind: K;
    /** The admitted source’s lifetime, independent of viewer visibility. */
    signal: AbortSignal;
    continueOnChange?: boolean;
    subscribe(receive: (event: VoiceWatchEvent<K>) => void, signal: AbortSignal): (() => void) | undefined;
}>;
export type VoiceWatchSource = { [K in VoiceVisualWatchKind]: VoiceVisualWatchSource<K> }[VoiceVisualWatchKind];
export type VoiceVisualWatchState = Readonly<{ kind: VoiceVisualWatchKind }> & (
    | Exclude<VoiceWatchEvent<VoiceVisualWatchKind>, { status: 'observing' }>
    | Readonly<{ status: 'watching' | 'stopped' }>
);
/** One decoded live frame of a shared Computer source: row-major RGBA, `width * height * 4` bytes. */
export type VoiceVisualComputerFrame = VoiceVisualWatchUnavailable | Readonly<{ status: 'frame'; width: number; height: number; rgba: Uint8Array }>;
export type VoiceVisualBrowserCondition = WatchMatch['browser'] | VoiceVisualWatchUnavailable;
export type VoiceVisualRunWatchResult = WatchMatch['run'] | VoiceVisualWatchUnavailable;

export type VoiceVisualOverlayBounds = readonly [x: number, y: number, width: number, height: number];
export type VoiceVisualOverlayInput = 'pass_through' | 'pointer' | 'keyboard';
export type DesktopGuidancePlacement = Readonly<{ pictureKey: string; bounds: VoiceVisualOverlayBounds }>;
export type VoiceVisualHeldPoint = Readonly<{ pictureKey: string; point: ImagePointV1 }>;
export type VoiceVisualOverlayPresentation = Readonly<{ route: string; releaseShortcut: string }>;
type DesktopOverlayCommand =
    | [command: 'desktop_native_overlay_open', input: VoiceVisualOverlayPresentation & { bounds: VoiceVisualOverlayBounds }]
    | [command: 'desktop_native_overlay_set_bounds', input: { bounds: VoiceVisualOverlayBounds }]
    | [command: 'desktop_native_overlay_set_input', input: { input: VoiceVisualOverlayInput }]
    | [command: 'desktop_native_overlay_ready' | 'desktop_native_overlay_close'];
export type DesktopOverlayInvoke = (...args: DesktopOverlayCommand) => Promise<void>;
export type VoiceVisualGuidanceSource = Readonly<{
    initial: DesktopGuidancePlacement;
    signal: AbortSignal;
    /** The shared viewer receives a mark in its own picture coordinates. */
    recordPoint(point: VoiceVisualHeldPoint): void;
    /** A translation preserves pictureKey. Lost focus or a retired transform delivers null. */
    subscribe(receive: (placement: DesktopGuidancePlacement | null) => Promise<void>): () => void;
}>;
export type VoiceVisualGuidancePicture = DesktopGuidancePlacement & Readonly<{
    assistantDocument: ImageMarksDocumentV1;
    personDocument: ImageMarksDocumentV1;
}>;
export type VoiceVisualGuidancePresentationSource = Omit<VoiceVisualGuidanceSource, 'initial' | 'subscribe'> & Readonly<{
    initial: VoiceVisualGuidancePicture;
    recordDocument(pictureKey: string, document: ImageMarksDocumentV1): void;
    subscribe(receive: (picture: VoiceVisualGuidancePicture | null) => Promise<void>): () => void;
}>;
export type VoiceVisualGuidanceMode = 'point' | 'draw' | null;
export type VoiceVisualGuidanceRenderer = Readonly<{
    pictureKey: string;
    mode: VoiceVisualGuidanceMode;
    assistantDocument: ImageMarksDocumentV1;
    personDocument: ImageMarksDocumentV1;
    painted(): void;
    finish(): void;
    point(client: ImagePointV1, rect: DesktopOverlayClientRect): void;
    edit(document: ImageMarksDocumentV1): void;
}>;
export type DesktopOverlayClientRect = Readonly<{ left: number; top: number; width: number; height: number }>;
export type DesktopOverlayPort = Readonly<{
    listen(receive: (payload: unknown) => void): Promise<() => void>;
    send(payload: unknown): Promise<void>;
}>;
export type DesktopOverlayOwnerPort = DesktopOverlayPort & Readonly<{
    route: string;
    onFocusReleased(receive: () => void): Promise<() => void>;
}>;
export type VoiceVisualGuidanceTerminal = Readonly<{ code: string; error?: unknown; cleanupError?: unknown }>;
export type VoiceVisualGuidanceResult =
    | Readonly<{ ok: false; error: unknown; cleanupError?: unknown }>
    | Readonly<{
        ok: true;
        done: Promise<VoiceVisualGuidanceTerminal>;
        close(): Promise<VoiceVisualGuidanceTerminal>;
        point(mark: VoiceVisualHeldPoint): boolean;
        setInput(input: VoiceVisualOverlayInput): Promise<void>;
    }>;

export type VoiceVisualGuidancePresentationResult =
    | Extract<VoiceVisualGuidanceResult, { ok: false }>
    | (Pick<Extract<VoiceVisualGuidanceResult, { ok: true }>, 'ok' | 'done' | 'close'> & Readonly<{
        annotate(mode: VoiceVisualGuidanceMode): Promise<void>;
    }>);

export type VoiceVisualFeatureModule = Readonly<{
    available: true;
    readVoiceBrowserPicker(input: VoiceVisualBrowserPickerInput): VoiceVisualBrowserPicker | null;
    readVoiceVisualSelection(attemptId: string | null): VoiceVisualSelection | null;
    clearVoiceVisualTarget(selection: VoiceVisualSelection): void;
    executeBrowserAction<Result extends { ok: boolean }>(
        call: VoiceVisualBrowserCall,
        execute: VoiceVisualBrowserActionDispatch<Result>,
    ): Promise<Result | VoiceVisualRefusal>;
    mountVoiceBrowserPicker(input: VoiceVisualBrowserPickerInput, mountSignal: AbortSignal): VoiceVisualMountedBrowserPicker | null;
    createComputerShareDisclosure<Result>(
        proposal: VoiceVisualComputerShare,
        selectionSignal: AbortSignal,
        admit: (proposal: VoiceVisualComputerShare, signal: AbortSignal) => Promise<Result>,
    ): Readonly<{
        disclosure: VoiceVisualComputerShare & Readonly<{ mayIncludeNotifications: boolean }>;
        share(): Promise<Result | VoiceVisualRefusal>;
    }>;
    createVoicePictureMarks(selectionSignal: AbortSignal): VoiceVisualPictureMarksController;
    reviewComputerShare(proposal: VoiceVisualComputerShare, input: Readonly<{
        sourceId: string; accountLifetime: AccountLifetime; signal: AbortSignal;
    }>): ComputerShareReview;
    readComputerShare(): VoiceVisualComputerBinding | null;
    /** Any change of what is shared: a Computer source, a Browser tab, or nothing. */
    subscribeShare(listener: () => void): () => void;
    executeComputerAction(actionId: ComputerVoiceShareActionId, operands: Readonly<Record<string, unknown>> | null,
        scope: AccountScope, dispatch: ComputerVoiceActionDispatch, signal?: AbortSignal,
        heldShare?: VoiceVisualComputerBinding | null, refreshPicture?: boolean): Promise<ActionExecuteResult>;
    executeComputerAnnotation(request: MediaAnnotationActionRequestV1):
        MediaAnnotationReadResultV1 | MediaAnnotationApplyResultV1;
    presentComputerCapture(selection: VoiceVisualComputerBinding, answer: ActionExecuteResult): ActionExecuteResult;
    createVisualHandoff<Media extends VoiceVisualCapture, AttachRefusal extends HandoffRefusal>(
        host: VoiceVisualHandoffHost<Media, AttachRefusal>,
        reviewSignal?: AbortSignal,
    ): VoiceVisualHandoff<Media, AttachRefusal>;
    prepareMountedTurn<Result>(input: MountedVoiceVisualTurn, ports: MountedVoiceVisualTurnPorts<Result>): Promise<VoiceVisualMediaResult<Result>>;
    createVoiceWatch(
        publish: (state: VoiceVisualWatchState) => void, reportCleanupError: (error: unknown) => void, surfaceSignal?: AbortSignal,
    ): Readonly<{
        start<K extends VoiceVisualWatchKind>(source: VoiceVisualWatchSource<K>): void;
        stop(): void;
    }>;
    createRunWatchSource(signal: AbortSignal, waitForTerminal: (signal: AbortSignal) => Promise<VoiceVisualRunWatchResult>): VoiceVisualWatchSource<'run'>;
    /** The person's marked region of the held Computer picture, or the whole picture without one, compared across the share's live frames; null once the share ended. */
    createComputerRegionWatchSource(
        binding: VoiceVisualComputerBinding,
        subscribeFrames: (receive: (frame: VoiceVisualComputerFrame) => void, signal: AbortSignal) => () => void,
        continueOnChange?: boolean,
    ): VoiceVisualWatchSource<'region'> | null;
    createBrowserWatchSource(
        selection: VoiceVisualSelection,
        waitForCondition: (selection: VoiceVisualSelection, signal: AbortSignal) => Promise<VoiceVisualBrowserCondition>,
        continueOnChange?: boolean,
    ): VoiceVisualWatchSource<'browser'>;
    showDesktopGuidance(invoke: DesktopOverlayInvoke, source: VoiceVisualGuidanceSource, presentation: VoiceVisualOverlayPresentation):
        Promise<VoiceVisualGuidanceResult>;
}>;
