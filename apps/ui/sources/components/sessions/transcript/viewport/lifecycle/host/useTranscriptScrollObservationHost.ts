import * as React from 'react';
import { Platform, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { sync } from '@/sync/sync';
import { resolveDetachedInputAnchorCaptureState } from '@/components/sessions/transcript/viewport/prepend/host/useTranscriptViewportAnchorCaptureHost';
import {
    type TranscriptViewportTelemetryObservationReason,
    type TranscriptViewportTelemetryEvent,
    type TranscriptViewportTelemetryWebTrigger,
} from '@/components/sessions/transcript/scroll/transcriptViewportTelemetry';
import type {
    ChatTranscriptListItem,
    TranscriptViewportChangeState,
} from '@/components/sessions/transcript/chatListTypes';
import {
    getWebTranscriptDistanceFromBottom,
    isWebTranscriptScrollable,
    type WebTranscriptScrollMetrics,
} from '@/components/sessions/transcript/webTranscriptScrollMetrics';
import type { TranscriptListShellPlatformInteractionProps } from '@/components/sessions/transcript/viewport/shell/TranscriptListShell';
import type { WebScrollMovementFact } from '@/components/sessions/transcript/scroll/resolveWebGenuineScrollMovement';
import { applyTranscriptLifecycleScrollObservationPlan } from '@/components/sessions/transcript/viewport/lifecycle/lifecycleHostScrollObservationApplier';
import {
    observeTranscriptScrollIngress,
    type TranscriptScrollIngressCallbacks,
    type TranscriptScrollIngressPlatform,
} from '@/components/sessions/transcript/viewport/lifecycle/scrollIngressObservation';
import {
    applyTranscriptContentSizeObservation,
    applyTranscriptLayoutObservation,
    type TranscriptContentSizeObservationApplierEffects,
    type TranscriptLayoutObservationApplierEffects,
} from '@/components/sessions/transcript/viewport/lifecycle/layoutContentSizeObservationApplier';
import type {
    TranscriptViewportLifecycle,
    TranscriptViewportLifecycleEffect,
    TranscriptViewportLifecycleEvent,
} from '@/components/sessions/transcript/viewport/lifecycle/lifecycle';
import type {
    TranscriptLifecycleHost,
    TranscriptLifecycleHostLocalInteractionPlan,
    TranscriptLifecycleHostNativeGestureTakeoverPlan,
    TranscriptLifecycleHostNativeTouchIntentPlan,
    TranscriptLifecycleHostNativeTouchReleasePlan,
    TranscriptLifecycleHostScrollObservationPlan,
} from '@/components/sessions/transcript/viewport/lifecycle/lifecycleHost';
import {
    resolveNativeTrustedBottomArrivalEffects,
    type NativeTrustedBottomArrivalEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/nativeTrustedBottomArrival';
import {
    resolveNativeReturnToLiveTailApplyEffects,
    type NativeReturnToLiveTailApplyEffect,
    type NativeSettledReturnToLiveTailDrainEffect,
    type NativeSettledReturnToLiveTailReturnEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/nativeReturnToLiveTail';
import {
    resolveNativeMomentumSettleAwayReleaseStateEffects,
    type NativeMomentumSettleAwayReleaseStateEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/nativeMomentumSettleAwayRelease';
import {
    resolveNativeBottomFollowRearmAdoptionDecision,
    type NativeBottomFollowRearmAdoptionEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/nativeBottomFollowRearmAdoption';
import {
    resolveNativeBottomFollowRearmResetEffects,
    type NativeBottomFollowRearmResetEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/nativeBottomFollowRearmReset';
import {
    resolveWebImmediateReleaseLiveTailApplyEffects,
    type WebImmediateReleaseLiveTailApplyEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/webImmediateReleaseLiveTail';
import {
    resolveWebUserScrollIntentTimestampApplyEffects,
    resolveWebUserScrollTakeoverApplyEffects,
    type WebUserScrollIntentTimestampApplyEffect,
    type WebUserScrollTakeoverApplyEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/webUserScrollIntent';
import {
    resolveNativeDragActiveMirrorApplyEffects,
    resolveNativeMomentumActiveMirrorApplyEffects,
    type NativeDragActiveMirrorApplyEffect,
    type NativeMomentumActiveMirrorApplyEffect,
} from '@/components/sessions/transcript/viewport/lifecycle/nativeActiveMirror';
import {
    readNativeTouchPageY,
    TRANSCRIPT_NATIVE_TOUCH_ESCAPE_MOVE_THRESHOLD_PX,
} from '@/components/sessions/transcript/scroll/nativeTouchEvent';
import { readNativeAbsoluteScrollOffset } from '@/components/sessions/transcript/viewport/driver/readNativeAbsoluteScrollOffset';
import type { ScrollableChatListRef } from '@/components/sessions/transcript/viewport/transcriptScrollableListTypes';
import type { TranscriptBottomFollowModeState, TranscriptScrollPinEvent, TranscriptScrollPinState } from '@/components/sessions/transcript/scroll/transcriptBottomFollowMode';
import type { TranscriptViewportMode, TranscriptViewportOwner } from '@/components/sessions/transcript/viewport/transcriptViewportTypes';
import type { EntryRestoreOwner, EntryRestoreOwnerEffect } from '@/components/sessions/transcript/viewport/entryRestore/entryRestoreOwner';
import type { TranscriptPrependHost } from '@/components/sessions/transcript/viewport/prepend/host/useTranscriptPrependHost';
import type {
    TranscriptOlderPaginationScrollMetrics,
    TranscriptOlderPaginationSnapshot,
} from '@/components/sessions/transcript/pagination/useTranscriptOlderPagination';
import type { TranscriptMeasurementHost } from '@/components/sessions/transcript/measurement/transcriptMeasurementHost';
import type { TranscriptJumpTarget } from '@/components/sessions/transcript/viewport/jump/transcriptJumpTargetTypes';
import type { TranscriptTargetWindowState } from '@/components/sessions/transcript/viewport/window/transcriptTargetWindowTypes';
import type { TranscriptBlankRecoveryEffect } from '@/components/sessions/transcript/viewport/visibility/blankRecoveryOwner';
import type { ScrollObservedTelemetryParams } from '@/components/sessions/transcript/viewport/telemetryHost/viewportEvents';
import {
    registerWebTranscriptKeyboardOwner,
    type WebTranscriptKeyboardVerticalDirection,
} from '@/components/sessions/transcript/viewport/lifecycle/webTranscriptKeyboardOwner';
import { useTranscriptTargetWindowContinuationOwner } from '@/components/sessions/transcript/viewport/window/useTranscriptTargetWindowContinuationOwner';
import { useCommittedTranscriptRef } from './useCommittedTranscriptRef';

import type {
    TranscriptUserScrollIntentOwner,
    TranscriptUserScrollIntentTimestampReader,
} from '@/components/sessions/transcript/viewport/driver/userScrollIntentOwner';

type MutableRef<T> = { current: T };
type ScrollObservationPlan = TranscriptLifecycleHostScrollObservationPlan;
type NativeScrollAcceptedViewportPaintEffect = ScrollObservationPlan['acceptedViewportPaintEffects'][number];
type GenericScrollObservationViewportStateEffect = Extract<TranscriptViewportLifecycleEffect, { type: 'apply-generic-observed-viewport-state' }>;
type GenericScrollObservationReadOnlyVisibleBottomEffect = Extract<TranscriptViewportLifecycleEffect, { type: 'apply-generic-read-only-visible-bottom-state' }>;
type GenericScrollObservationSuppressionEffect = Extract<TranscriptViewportLifecycleEffect, { type: 'suppress-generic-scroll-observation' }>;
type GenericScrollObservationAnchorCaptureCancellationEffect = Extract<TranscriptViewportLifecycleEffect, { type: 'cancel-scheduled-viewport-anchor-capture' }>;
type NativeGestureTakeoverPlan = TranscriptLifecycleHostNativeGestureTakeoverPlan;

type NativeTouchIntentApplyEffect = TranscriptLifecycleHostNativeTouchIntentPlan['nativeTouchIntentEffects'][number];
type NativeTouchReleaseLiveTailStateEffect = TranscriptLifecycleHostNativeTouchReleasePlan['nativeTouchReleaseStateEffects'][number];
type LocalTranscriptInteractionIntentApplyEffect = TranscriptLifecycleHostLocalInteractionPlan['localInteractionIntentEffects'][number];
type ViewportLifecycleTransition = ReturnType<TranscriptViewportLifecycle['dispatch']>;
type WebViewportTelemetryDiagnosticsInput = Readonly<{
    listContentHeight?: number;
    listLayoutHeight?: number;
    metrics?: WebTranscriptScrollMetrics | null;
    paginationPhase?: TranscriptOlderPaginationSnapshot['phase'];
    paginationSuspendedReasons?: TranscriptOlderPaginationSnapshot['suspendedReasons'];
    programmaticWebWrite: boolean;
    scrollable?: boolean;
    trigger: TranscriptViewportTelemetryWebTrigger;
}>;

export type TranscriptScrollObservationHostDeps = Readonly<{
    activeTargetWindowTargetRef: MutableRef<TranscriptJumpTarget | null>;
    applyBlankRecoveryEffects: (effects: readonly TranscriptBlankRecoveryEffect[]) => void;
    applyNativeBottomFollowCompletionHostEffects: (effects: ScrollObservationPlan['nativeBottomFollowCompletionEffects']) => void;
    applyNativeDragActiveMirrorEffectsRef: MutableRef<(effects: readonly NativeDragActiveMirrorApplyEffect[]) => void>;
    applyNativeUserScrollTakeoverHostEffects: (effects: ScrollObservationPlan['nativeUserScrollTakeoverEffects']) => void;
    applyEntryRestoreOwnerEffects: (effects: readonly EntryRestoreOwnerEffect[]) => void;
    bottomFollowModeStateRef: MutableRef<TranscriptBottomFollowModeState>;
    commitBottomFollowModeState: (state: TranscriptBottomFollowModeState) => void;
    commitJumpToBottomDistanceForVisibility: (distanceFromBottom: number) => void;
    commitScrollPinEvent: (event: TranscriptScrollPinEvent) => void;
    commitScrollPinState: (state: TranscriptScrollPinState) => void;
    currentSessionIdRef: MutableRef<string>;
    dispatchViewportLifecycleEvent: (event: TranscriptViewportLifecycleEvent) => ViewportLifecycleTransition;
    emitViewportChange: ((nextState: TranscriptViewportChangeState) => void) | undefined;
    entryRestoreOwner: EntryRestoreOwner;
    firstPaintTelemetryRef: MutableRef<{ recorded: boolean } | null>;
    getBottomFollowGestureActiveRef: MutableRef<() => boolean>;
    hasNativeContentMeasurementForCurrentSession: () => boolean;
    hasNativeInitialViewportAppliedForCurrentSession: () => boolean;
    isLoaded: boolean;
    isWarmKeepAliveInstance: boolean;
    /** Re-debounces (never destroys) a pending viewport anchor capture on external movement. */
    deferViewportAnchorCapture: () => void;
    invalidateViewportAnchorCapture: () => void;
    lastExplicitWebScrollIntentAtMsRef: MutableRef<number>;
    lastPinOffsetForIntentRef: MutableRef<number | null>;
    lastRouteJumpProtectionClearingWebMovementAtMsRef: MutableRef<number>;
    lastScrollOffsetForIntentRef: MutableRef<number | null>;
    lastUserScrollIntentAtMsRef: TranscriptUserScrollIntentTimestampReader;
    userScrollIntent: TranscriptUserScrollIntentOwner;
    latestCommittedActivityKey: string | null | undefined;
    lifecycleHost: TranscriptLifecycleHost;
    markNativeInitialViewportAppliedForCurrentSession: () => void;
    listContentHeightRef: MutableRef<number>;
    listDataRef: MutableRef<readonly ChatTranscriptListItem[]>;
    listLayoutHeightRef: MutableRef<number>;
    listRef: MutableRef<ScrollableChatListRef | null>;
    loadOlderInFlightRef: MutableRef<boolean>;
    measurementHost: Pick<TranscriptMeasurementHost, 'observeContentSizeChange'>;
    nativeBottomFollowRearmedAfterDragRef: MutableRef<boolean>;
    nativeListDragActiveRef: MutableRef<boolean>;
    nativeMomentumScrollActiveRef: MutableRef<boolean>;
    nativeMountSettleDeadlineReachedRef: MutableRef<boolean>;
    nativeMountSettleStable: boolean;
    nativePrependTelemetryStateRef: MutableRef<(sessionId?: string) => ReturnType<TranscriptPrependHost['nativeTelemetryState']>>;
    nativeTranscriptTouchStartYRef: MutableRef<number | null>;
    observeNativeBlankRecovery: TranscriptScrollIngressCallbacks['observeNativeBlankRecovery'];
    observeNativeConfirmation: TranscriptScrollIngressCallbacks['observeNativeConfirmation'];
    observeNativeEntryRestoreHostFacts: TranscriptScrollIngressCallbacks['observeNativeEntryRestoreHostFacts'];
    observeNativePrependOwner: () => void;
    observeMountSettleMetrics: TranscriptScrollIngressCallbacks['observeMountSettleMetrics'];
    observeTranscriptNavigationVisibility: TranscriptScrollIngressCallbacks['observeTranscriptNavigationVisibility'];
    olderPagination: Readonly<{
        getSnapshot(): TranscriptOlderPaginationSnapshot;
        isReadyForLoad(): boolean;
        isNearOlderEdge(input: Readonly<{
            offsetY: number;
            scrollable: boolean;
            trigger?: TranscriptOlderPaginationScrollMetrics['trigger'];
            itemsToOlderEdge?: number | null;
        }>): boolean;
        onScrollObservation(input: Readonly<{
            offsetY: number;
            scrollable: boolean;
            trigger?: TranscriptOlderPaginationScrollMetrics['trigger'];
            itemsToOlderEdge?: number | null;
        }>): void;
    }>;
    pendingJumpSeqViewportPromotionRef: MutableRef<unknown | null>;
    pinEnabled: boolean;
    pinEnabledRef: MutableRef<boolean>;
    pinThresholdPx: number;
    pinThresholdPxRef: MutableRef<number>;
    platformOS: typeof Platform.OS;
    preemptExplicitJumpForUserTakeover(): void;
    preemptEntryRestoreTransaction: () => void;
    prependHost: TranscriptPrependHost;
    promotedJumpSeqViewportProtectionRef: MutableRef<{ promotedAtMs: number; seq: number; sessionId: string } | null>;
    promotePendingJumpSeqViewportSnapshot: TranscriptScrollIngressCallbacks['promotePendingJumpSeqViewportSnapshot'];
    readCurrentNativeDistanceFromBottom: (override?: Readonly<{ contentHeight?: number; layoutHeight?: number }>) => number | null;
    recordFirstListPaint: () => void;
    recordListLayoutWidth: (width: number | undefined) => void;
    recordScrollObservedTelemetry: (params: ScrollObservedTelemetryParams) => void;
    recordStablePaintTelemetry: (metrics: Readonly<{ contentHeight: number; distanceFromBottom: number; layoutHeight: number }>, options: Readonly<{ nativeViewportObserved: boolean }>) => void;
    recordNativeVisibleWindowTelemetry: TranscriptScrollIngressCallbacks['recordNativeVisibleWindowTelemetry'];
    recordViewportTelemetryEvent: (
        event: Readonly<Record<string, unknown> & {
            mode: TranscriptViewportMode;
            type: TranscriptViewportTelemetryEvent['type'];
        }>,
        options?: Readonly<{ sessionId?: string }>,
    ) => void;
    resolveEffectiveListPaintMetrics: () => { contentHeight: number; distanceFromBottom: number; layoutHeight: number } | null;
    resolveNativeObservedScrollOffset: (rawOffsetY: number, metrics: Readonly<{ contentHeight: number; layoutHeight: number }>) => { canonicalOffsetY: number; distanceFromLiveTailPx: number } | null;
    /**
     * Estimate-immune item-space edge proximity for the older-pagination machine
     * (`resolveItemsToOlderEdge` over the driver fact seam's visible source range).
     * Native only; undefined/null on web or when the list cannot report a reliable
     * genuine-subset visible range yet.
     */
    readItemsToOlderEdge?: () => number | null;
    readItemsToNewerEdge?: () => number | null;
    resolveTranscriptMountSettleBottomDistanceNoiseFloorPx: () => number | null;
    resolveViewportReachedEdge: (edge: 'start' | 'end') => 'older' | 'newer';
    resolveViewportTelemetryMode: (mode?: TranscriptViewportMode) => TranscriptViewportMode;
    resolveWebScrollMetrics: () => WebTranscriptScrollMetrics | null;
    resolveWebViewportTelemetryDiagnostics: (params: WebViewportTelemetryDiagnosticsInput) => Record<string, unknown>;
    sessionActive: boolean;
    sessionEntryViewportRef: MutableRef<{ sessionId: string; shouldFollowBottom: boolean } | null>;
    sessionId: string;
    shouldCommitContentHeightState: (height: number) => boolean;
    /** Applies what a measured content height moves without the host rendering (see `shouldCommitContentHeightState`). */
    observeUncommittedContentHeight: () => void;
    shouldIgnoreNativeInvalidScrollObservation: (rawOffsetY: number, distanceFromLiveTailPx: number) => boolean;
    shouldSuppressGenericViewportStateForProtectedJumpSeq: () => boolean;
    showFirstPaintPlaceholder: boolean;
    targetWindowActiveRef: MutableRef<boolean>;
    targetWindowEdgeLoadInFlightRef: MutableRef<'newer' | 'older' | null>;
    targetWindowHostFacts: Readonly<{
        activeWindowState: TranscriptTargetWindowState | null;
    }>;
    updateNativeInitialViewportPendingObservation: (value: boolean) => void;
    updateNativeViewportPaintObserved: (value: boolean) => void;
    viewportCommandController: Readonly<{ activeOwner(): TranscriptViewportOwner }>;
    wantsPinnedRef: MutableRef<boolean>;
    composerInsetHeightRef: MutableRef<number>;
    routeJumpSeq: number | null;
    runEntryRestoreAttempt: () => void;
    scheduleViewportAnchorCaptureRef: MutableRef<(state: TranscriptViewportChangeState, options?: Readonly<{ suppressAnchorCapture?: boolean }>) => void>;
    scrollPinRef: MutableRef<TranscriptScrollPinState>;
    userIntentRecentMs: number;
    verifyWebEntryRestoreTransaction: () => void;
    setListContentHeight: (height: number) => void;
    setListLayoutHeight: (height: number) => void;
}>;

export type TranscriptScrollObservationHost = Readonly<{
    adoptNativeFollowingForTrustedBottomArrival: (distanceFromBottom: number | null) => void;
    recordLocalTranscriptInteractionIntent: () => void;
    observeCommittedProjectionLayout: () => void;
    onContentSizeChange: (_: number, h: number) => void;
    onEndReached: () => void;
    onLayout: (e: LayoutChangeEvent) => void;
    onMomentumScrollBegin: () => void;
    onMomentumScrollEnd: () => void;
    onScroll: (
        e: NativeSyntheticEvent<NativeScrollEvent>,
        webMovementFact?: WebScrollMovementFact,
    ) => void;
    onScrollBeginDrag: () => void;
    onScrollEndDrag: () => void;
    onStartReached: () => void;
    platformInteractionProps: TranscriptListShellPlatformInteractionProps;
}>;

export function useTranscriptScrollObservationHost(
    deps: TranscriptScrollObservationHostDeps,
): TranscriptScrollObservationHost {
    const applyImmediateWebReleaseApplyEffects = React.useCallback((
        effects: readonly WebImmediateReleaseLiveTailApplyEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type !== 'web-immediate-release-live-tail') continue;
            deps.wantsPinnedRef.current = false;
        }
    }, [
        deps.sessionId,
        deps.wantsPinnedRef,
    ]);
    const applyImmediateWebReleaseLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ) => {
        applyImmediateWebReleaseApplyEffects(resolveWebImmediateReleaseLiveTailApplyEffects({
            effects,
            sessionId: deps.sessionId,
        }));
    }, [
        applyImmediateWebReleaseApplyEffects,
        deps.sessionId,
    ]);
    const applyNativeMomentumActiveMirrorApplyEffects = React.useCallback((
        effects: readonly NativeMomentumActiveMirrorApplyEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            deps.nativeMomentumScrollActiveRef.current = effect.active;
        }
    }, [deps.nativeMomentumScrollActiveRef, deps.sessionId]);
    const applyNativeMomentumActiveMirrorLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ) => {
        if (deps.platformOS === 'web') return;
        applyNativeMomentumActiveMirrorApplyEffects(resolveNativeMomentumActiveMirrorApplyEffects({
            effects,
            sessionId: deps.sessionId,
        }));
    }, [
        applyNativeMomentumActiveMirrorApplyEffects,
        deps.platformOS,
        deps.sessionId,
    ]);
    const applyNativeDragActiveMirrorApplyEffects = React.useCallback((
        effects: readonly NativeDragActiveMirrorApplyEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            deps.nativeListDragActiveRef.current = effect.active;
        }
        deps.applyNativeDragActiveMirrorEffectsRef.current(effects);
    }, [
        deps.applyNativeDragActiveMirrorEffectsRef,
        deps.nativeListDragActiveRef,
        deps.sessionId,
    ]);
    const applyNativeDragActiveMirrorLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ) => {
        if (deps.platformOS === 'web') return;
        applyNativeDragActiveMirrorApplyEffects(resolveNativeDragActiveMirrorApplyEffects({
            effects,
            sessionId: deps.sessionId,
        }));
    }, [
        applyNativeDragActiveMirrorApplyEffects,
        deps.platformOS,
        deps.sessionId,
    ]);
    const applyNativeBottomFollowRearmResetEffects = React.useCallback((
        effects: readonly NativeBottomFollowRearmResetEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type !== 'reset-native-bottom-follow-rearm') continue;
            deps.nativeBottomFollowRearmedAfterDragRef.current = false;
        }
    }, [deps.nativeBottomFollowRearmedAfterDragRef, deps.sessionId]);
    const applyNativeBottomFollowRearmResetLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ) => {
        if (deps.platformOS === 'web') return;
        applyNativeBottomFollowRearmResetEffects(resolveNativeBottomFollowRearmResetEffects({
            effects,
            sessionId: deps.sessionId,
        }));
    }, [
        applyNativeBottomFollowRearmResetEffects,
        deps.platformOS,
        deps.sessionId,
    ]);
    const applyNativeTouchReleaseLiveTailStateEffects = React.useCallback((
        effects: readonly NativeTouchReleaseLiveTailStateEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type !== 'apply-native-touch-release-live-tail-state') continue;
            deps.wantsPinnedRef.current = false;
            deps.commitScrollPinState({ ...deps.scrollPinRef.current, isPinned: false });
        }
    }, [
        deps.commitScrollPinState,
        deps.sessionId,
        deps.wantsPinnedRef,
    ]);
    const releaseLiveTailForImmediateWebUserIntent = React.useCallback(() => {
        const transition = deps.dispatchViewportLifecycleEvent({
            sessionId: deps.sessionId,
            source: 'web-immediate-user-intent',
            type: 'release-live-tail-intent',
        });
        applyImmediateWebReleaseLifecycleEffects(transition.effects);
    }, [
        applyImmediateWebReleaseLifecycleEffects,
        deps.dispatchViewportLifecycleEvent,
        deps.sessionId,
    ]);
    const applyWebUserScrollTakeoverApplyEffects = React.useCallback((
        effects: readonly WebUserScrollTakeoverApplyEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type === 'web-user-scroll-preempt-entry-restore') {
                deps.preemptEntryRestoreTransaction();
            } else {
                deps.preemptExplicitJumpForUserTakeover();
            }
        }
    }, [
        deps.preemptExplicitJumpForUserTakeover,
        deps.preemptEntryRestoreTransaction,
        deps.sessionId,
    ]);
    const applyWebUserScrollTakeoverLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ) => {
        applyWebUserScrollTakeoverApplyEffects(resolveWebUserScrollTakeoverApplyEffects({
            effects,
            sessionId: deps.sessionId,
        }));
    }, [
        applyWebUserScrollTakeoverApplyEffects,
        deps.sessionId,
    ]);
    const applyWebUserScrollIntentTimestampApplyEffects = React.useCallback((
        effects: readonly WebUserScrollIntentTimestampApplyEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            deps.userScrollIntent.recordInput({ atMs: effect.timestampMs });
        }
    }, [deps.sessionId, deps.userScrollIntent]);
    const applyWebUserScrollIntentTimestampLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ) => {
        applyWebUserScrollIntentTimestampApplyEffects(resolveWebUserScrollIntentTimestampApplyEffects({
            effects,
            sessionId: deps.sessionId,
        }));
    }, [
        applyWebUserScrollIntentTimestampApplyEffects,
        deps.sessionId,
    ]);

    const scheduleDetachedInputAnchorCapture = React.useCallback(() => {
        // Unforgeable input while measurably detached schedules the debounced anchor capture
        // directly and corrects a stale want-pin bit: the generic observation effect that
        // maintains both can starve for a whole detach when giant-row layout churn defeats
        // scroll-frame genuineness classification (live A->B->A RED 2026-07-11).
        const captureState = resolveDetachedInputAnchorCaptureState(
            deps.resolveWebScrollMetrics(),
            deps.pinThresholdPxRef.current,
        );
        if (!captureState) return;
        deps.wantsPinnedRef.current = false;
        deps.scheduleViewportAnchorCaptureRef.current(captureState);
    }, [
        deps.pinThresholdPxRef,
        deps.resolveWebScrollMetrics,
        deps.scheduleViewportAnchorCaptureRef,
        deps.wantsPinnedRef,
    ]);
    const stopScrollEventPropagationOnWeb = React.useCallback((event: unknown) => {
        if (deps.platformOS !== 'web') return;
        const nowMs = Date.now();
        deps.lastExplicitWebScrollIntentAtMsRef.current = nowMs;
        scheduleDetachedInputAnchorCapture();
        const transition = deps.dispatchViewportLifecycleEvent({
            sessionId: deps.sessionId,
            type: 'web-user-scroll-takeover',
        });
        applyWebUserScrollTakeoverLifecycleEffects(transition.effects);
        const timestampTransition = deps.dispatchViewportLifecycleEvent({
            sessionId: deps.sessionId,
            timestampMs: nowMs,
            type: 'web-user-scroll-intent-timestamp',
        });
        applyWebUserScrollIntentTimestampLifecycleEffects(timestampTransition.effects);
        const deltaY = (event as { deltaY?: unknown })?.deltaY;
        if (typeof deltaY === 'number' && Number.isFinite(deltaY) && deltaY < 0) {
            releaseLiveTailForImmediateWebUserIntent();
        }
        // Must stay a bound call: React synthetic events read `this.nativeEvent` inside
        // stopPropagation, so a detached invocation crashes on web.
        const eventWithStop = event as { stopPropagation?: () => void } | null | undefined;
        if (typeof eventWithStop?.stopPropagation === 'function') eventWithStop.stopPropagation();
    }, [
        applyWebUserScrollIntentTimestampLifecycleEffects,
        applyWebUserScrollTakeoverLifecycleEffects,
        deps.dispatchViewportLifecycleEvent,
        deps.lastExplicitWebScrollIntentAtMsRef,
        deps.platformOS,
        deps.sessionId,
        releaseLiveTailForImmediateWebUserIntent,
        scheduleDetachedInputAnchorCapture,
    ]);
    const markUserScrollIntentOnWeb = React.useCallback(() => {
        if (deps.platformOS !== 'web') return;
        const nowMs = Date.now();
        deps.lastExplicitWebScrollIntentAtMsRef.current = nowMs;
        scheduleDetachedInputAnchorCapture();
        const transition = deps.dispatchViewportLifecycleEvent({
            sessionId: deps.sessionId,
            type: 'web-user-scroll-takeover',
        });
        applyWebUserScrollTakeoverLifecycleEffects(transition.effects);
        const timestampTransition = deps.dispatchViewportLifecycleEvent({
            sessionId: deps.sessionId,
            timestampMs: nowMs,
            type: 'web-user-scroll-intent-timestamp',
        });
        applyWebUserScrollIntentTimestampLifecycleEffects(timestampTransition.effects);
    }, [
        applyWebUserScrollIntentTimestampLifecycleEffects,
        applyWebUserScrollTakeoverLifecycleEffects,
        deps.dispatchViewportLifecycleEvent,
        deps.lastExplicitWebScrollIntentAtMsRef,
        deps.platformOS,
        deps.sessionId,
        scheduleDetachedInputAnchorCapture,
    ]);
    const recordWebKeyboardViewportInput = React.useCallback((
        verticalDirection: WebTranscriptKeyboardVerticalDirection,
    ): void => {
        if (deps.platformOS !== 'web') return;
        // Keyboard is first-class movement evidence. Record it before browser default
        // scrolling; the renderer preserves only follow-affirming movement toward a held end.
        markUserScrollIntentOnWeb();
        deps.listRef.current?.notifyViewportInput?.({ kind: 'keyboard', verticalDirection });
    }, [deps.listRef, deps.platformOS, markUserScrollIntentOnWeb]);
    React.useEffect(() => {
        if (deps.platformOS !== 'web' || typeof document === 'undefined') return;
        return registerWebTranscriptKeyboardOwner({
            document,
            onViewportKeyboardInput: recordWebKeyboardViewportInput,
            resolveScroller: () => deps.resolveWebScrollMetrics()?.element ?? null,
        });
    }, [
        deps.platformOS,
        deps.resolveWebScrollMetrics,
        recordWebKeyboardViewportInput,
    ]);
    const applyNativeGestureTakeoverPlan = React.useCallback((plan: NativeGestureTakeoverPlan) => {
        if (deps.platformOS === 'web') return;
        deps.commitBottomFollowModeState(plan.state.bottomFollowState);
        deps.applyNativeUserScrollTakeoverHostEffects(plan.nativeUserScrollTakeoverEffects);
        deps.markNativeInitialViewportAppliedForCurrentSession();
        applyNativeBottomFollowRearmResetEffects(plan.nativeBottomFollowRearmResetEffects);
        applyNativeDragActiveMirrorApplyEffects(plan.nativeDragActiveMirrorEffects);
        applyNativeMomentumActiveMirrorApplyEffects(plan.nativeMomentumActiveMirrorEffects);
    }, [
        applyNativeBottomFollowRearmResetEffects,
        applyNativeDragActiveMirrorApplyEffects,
        applyNativeMomentumActiveMirrorApplyEffects,
        deps.applyNativeUserScrollTakeoverHostEffects,
        deps.commitBottomFollowModeState,
        deps.markNativeInitialViewportAppliedForCurrentSession,
        deps.platformOS,
    ]);
    const recordNativeGestureTakeover = React.useCallback((nowMs?: number) => {
        if (deps.platformOS === 'web') return;
        const plan = deps.lifecycleHost.planNativeGestureTakeover({
            sessionId: deps.sessionId,
            timestampMs: nowMs ?? Date.now(),
        });
        applyNativeGestureTakeoverPlan(plan);
    }, [
        applyNativeGestureTakeoverPlan,
        deps.lifecycleHost,
        deps.platformOS,
        deps.sessionId,
    ]);
    const hasActiveNativeViewportRestore = React.useCallback(() => (
        deps.entryRestoreOwner.hasOpenTransaction(deps.sessionId) ||
        deps.prependHost.hasOpenNativeTransaction()
    ), [
        deps.entryRestoreOwner,
        deps.prependHost,
        deps.sessionId,
    ]);
    const applyNativeTouchIntentHostEffects = React.useCallback((
        effects: readonly NativeTouchIntentApplyEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            switch (effect.type) {
                case 'native-touch-record-intent-timestamp':
                    deps.userScrollIntent.recordInput({ atMs: effect.timestampMs });
                    break;
            }
        }
    }, [
        deps.lastUserScrollIntentAtMsRef,
        deps.sessionId,
    ]);
    const recordNativeTranscriptTouchStartIntent = React.useCallback((event?: unknown) => {
        if (deps.platformOS === 'web') return;
        deps.nativeTranscriptTouchStartYRef.current = readNativeTouchPageY(event);
    }, [deps.nativeTranscriptTouchStartYRef, deps.platformOS]);
    const recordNativeTranscriptTouchEndIntent = React.useCallback(() => {
        if (deps.platformOS === 'web') return;
        deps.nativeTranscriptTouchStartYRef.current = null;
    }, [deps.nativeTranscriptTouchStartYRef, deps.platformOS]);
    const recordNativeTranscriptTouchIntent = React.useCallback((event?: unknown) => {
        if (deps.platformOS === 'web') return;
        const hasActiveNativeRestore = hasActiveNativeViewportRestore();
        const currentY = readNativeTouchPageY(event);
        const startY = deps.nativeTranscriptTouchStartYRef.current;
        if (startY == null && currentY != null) {
            deps.nativeTranscriptTouchStartYRef.current = currentY;
        }
        const movedVertically =
            startY != null &&
            currentY != null &&
            Math.abs(currentY - startY) >= TRANSCRIPT_NATIVE_TOUCH_ESCAPE_MOVE_THRESHOLD_PX;
        if (movedVertically && !hasActiveNativeRestore && deps.wantsPinnedRef.current) {
            deps.nativeTranscriptTouchStartYRef.current = currentY;
            recordNativeGestureTakeover();
            const releaseThresholdPx = deps.pinThresholdPxRef.current;
            const plan = deps.lifecycleHost.planNativeTouchRelease({
                distanceFromLiveTailPx: releaseThresholdPx + 1,
                pinThresholdPx: releaseThresholdPx,
                sessionId: deps.sessionId,
            });
            deps.commitBottomFollowModeState(plan.state.bottomFollowState);
            applyNativeTouchReleaseLiveTailStateEffects(plan.nativeTouchReleaseStateEffects);
            applyNativeBottomFollowRearmResetEffects(plan.nativeBottomFollowRearmResetEffects);
            return;
        }
        const nowMs = Date.now();
        const plan = deps.lifecycleHost.planNativeTouchIntent({
            hasActiveNativeViewportRestore: hasActiveNativeRestore,
            sessionId: deps.sessionId,
            timestampMs: nowMs,
        });
        applyNativeTouchIntentHostEffects(plan.nativeTouchIntentEffects);
    }, [
        applyNativeBottomFollowRearmResetEffects,
        applyNativeTouchIntentHostEffects,
        applyNativeTouchReleaseLiveTailStateEffects,
        deps.commitBottomFollowModeState,
        deps.lifecycleHost,
        deps.nativeTranscriptTouchStartYRef,
        deps.pinThresholdPxRef,
        deps.platformOS,
        deps.sessionId,
        deps.wantsPinnedRef,
        hasActiveNativeViewportRestore,
        recordNativeGestureTakeover,
    ]);
    const recordNativeListDragEscapeIntent = React.useCallback(() => {
        recordNativeGestureTakeover();
    }, [recordNativeGestureTakeover]);
    const platformInteractionProps = React.useMemo<TranscriptListShellPlatformInteractionProps>(() => {
        if (deps.platformOS === 'web') {
            return {
                onWheel: stopScrollEventPropagationOnWeb,
                onTouchMove: stopScrollEventPropagationOnWeb,
                onPointerDown: markUserScrollIntentOnWeb,
                onMouseDown: markUserScrollIntentOnWeb,
            };
        }
        return {
            onTouchCancel: recordNativeTranscriptTouchEndIntent,
            onTouchEnd: recordNativeTranscriptTouchEndIntent,
            onTouchMove: recordNativeTranscriptTouchIntent,
            onTouchStart: recordNativeTranscriptTouchStartIntent,
        };
    }, [
        deps.platformOS,
        markUserScrollIntentOnWeb,
        recordNativeTranscriptTouchEndIntent,
        recordNativeTranscriptTouchIntent,
        recordNativeTranscriptTouchStartIntent,
        stopScrollEventPropagationOnWeb,
    ]);
    const applyLocalTranscriptInteractionIntentApplyEffects = React.useCallback((
        effects: readonly LocalTranscriptInteractionIntentApplyEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            switch (effect.type) {
                case 'local-interaction-record-intent-timestamp':
                    deps.userScrollIntent.recordInput({ atMs: effect.timestampMs });
                    break;
            }
        }
    }, [
        deps.lastUserScrollIntentAtMsRef,
        deps.sessionId,
    ]);
    const recordLocalTranscriptInteractionIntent = React.useCallback(() => {
        const nowMs = Date.now();
        const plan = deps.lifecycleHost.planLocalInteractionIntent({
            sessionId: deps.sessionId,
            timestampMs: nowMs,
        });
        deps.commitBottomFollowModeState(plan.state.bottomFollowState);
        applyLocalTranscriptInteractionIntentApplyEffects(
            plan.localInteractionIntentEffects,
        );
    }, [
        applyLocalTranscriptInteractionIntentApplyEffects,
        deps.commitBottomFollowModeState,
        deps.lifecycleHost,
        deps.sessionId,
    ]);

    const applyNativeTrustedBottomArrivalEffects = React.useCallback((
        effects: readonly NativeTrustedBottomArrivalEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type === 'adopt-native-trusted-bottom-arrival') {
                deps.userScrollIntent.revokeInputEvidence();
                // A trusted arrival at the bottom IS the reader back at the live tail.
                deps.userScrollIntent.releaseLiveTailParking();
                deps.nativeBottomFollowRearmedAfterDragRef.current = true;
                deps.wantsPinnedRef.current = true;
                deps.lastPinOffsetForIntentRef.current = effect.distanceFromLiveTailPx;
                deps.commitJumpToBottomDistanceForVisibility(effect.distanceFromLiveTailPx);
                deps.commitScrollPinState({ ...deps.scrollPinRef.current, isPinned: true, newActivityCount: 0 });
                deps.emitViewportChange?.(effect.viewportState);
            }
        }
    }, [
        deps.commitJumpToBottomDistanceForVisibility,
        deps.commitScrollPinState,
        deps.emitViewportChange,
        deps.lastPinOffsetForIntentRef,
        deps.lastUserScrollIntentAtMsRef,
        deps.nativeBottomFollowRearmedAfterDragRef,
        deps.sessionId,
        deps.wantsPinnedRef,
    ]);
    const adoptNativeFollowingForTrustedBottomArrival = React.useCallback((distanceFromBottom: number | null) => {
        if (deps.platformOS === 'web') return;
        applyNativeTrustedBottomArrivalEffects(resolveNativeTrustedBottomArrivalEffects({
            distanceFromLiveTailPx: distanceFromBottom,
            sessionId: deps.sessionId,
        }));
    }, [
        applyNativeTrustedBottomArrivalEffects,
        deps.platformOS,
        deps.sessionId,
    ]);
    const drainDeferredNewerMessages = React.useCallback((params: Readonly<{
        distanceFromBottom: number;
        pinned: boolean;
    }>) => {
        sync.maybeDrainDeferredNewerMessages(deps.sessionId, {
            isPinned: params.pinned,
            distanceFromBottomPx: params.distanceFromBottom,
        });
    }, [deps.sessionId]);
    const applyNativeReturnToLiveTailApplyEffects = React.useCallback((
        effects: readonly NativeReturnToLiveTailApplyEffect[],
    ): boolean => {
        let appliedReturn = false;
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type === 'adopt-native-return-to-live-tail') {
                adoptNativeFollowingForTrustedBottomArrival(effect.distanceFromLiveTailPx);
                appliedReturn = true;
                continue;
            }
            if (effect.type === 'drain-native-return-to-live-tail') {
                drainDeferredNewerMessages({
                    distanceFromBottom: effect.distanceFromLiveTailPx,
                    pinned: effect.isPinned,
                });
            }
        }
        return appliedReturn;
    }, [
        adoptNativeFollowingForTrustedBottomArrival,
        deps.sessionId,
        drainDeferredNewerMessages,
    ]);
    const applyNativeReturnToLiveTailLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ): boolean => {
        if (deps.platformOS === 'web') return false;
        return applyNativeReturnToLiveTailApplyEffects(resolveNativeReturnToLiveTailApplyEffects({
            effects,
            sessionId: deps.sessionId,
        }));
    }, [
        applyNativeReturnToLiveTailApplyEffects,
        deps.platformOS,
        deps.sessionId,
    ]);
    const applyNativeSettledReturnToLiveTailReturnEffects = React.useCallback((
        effects: readonly NativeSettledReturnToLiveTailReturnEffect[],
    ): boolean => {
        let appliedReturn = false;
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type === 'adopt-native-settled-return-to-live-tail') {
                adoptNativeFollowingForTrustedBottomArrival(effect.distanceFromLiveTailPx);
                appliedReturn = true;
                continue;
            }
            if (effect.type === 'capture-native-settled-return-anchor') {
                deps.scheduleViewportAnchorCaptureRef.current(effect.viewportState);
            }
        }
        return appliedReturn;
    }, [
        adoptNativeFollowingForTrustedBottomArrival,
        deps.scheduleViewportAnchorCaptureRef,
        deps.sessionId,
    ]);
    const applyNativeSettledReturnToLiveTailDrainEffects = React.useCallback((
        effects: readonly NativeSettledReturnToLiveTailDrainEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type !== 'drain-native-settled-return-to-live-tail') continue;
            drainDeferredNewerMessages({
                distanceFromBottom: effect.distanceFromLiveTailPx,
                pinned: effect.isPinned,
            });
        }
    }, [deps.sessionId, drainDeferredNewerMessages]);
    const applyGenericScrollObservationViewportStateApplyEffects = React.useCallback((
        effects: readonly GenericScrollObservationViewportStateEffect[],
        params: Readonly<{ recordAcceptedViewportPaintObservation: () => void }>,
    ): boolean => {
        let applied = false;
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            applied = true;
            if (deps.shouldSuppressGenericViewportStateForProtectedJumpSeq()) continue;
            const { state } = effect;
            deps.lastPinOffsetForIntentRef.current = state.lastDistanceFromLiveTailPx;
            // The reader's measured position, into the intent owner's durable parked fact. The
            // owner parks only while raw input is live and releases on any arrival inside the pin
            // band, so growth below a following reader cannot park them, and a false park heals.
            // Fed on BOTH observation paths, including the renderer-owned one: Legend owns
            // continuous follow here, so the read-only path is the only position the app sees.
            deps.userScrollIntent.observeDistanceFromLiveTail({
                atMs: Date.now(),
                distanceFromLiveTailPx: state.lastDistanceFromLiveTailPx,
                pinThresholdPx: deps.pinThresholdPxRef.current,
            });
            deps.lastScrollOffsetForIntentRef.current = state.nextScrollOffsetPx;
            deps.wantsPinnedRef.current = state.wantsPinned;
            deps.emitViewportChange?.(state.viewportState);
            deps.scheduleViewportAnchorCaptureRef.current(state.anchorCapture.viewportState, {
                suppressAnchorCapture: state.anchorCapture.suppressAnchorCapture,
            });
            deps.commitJumpToBottomDistanceForVisibility(state.jumpButtonDistanceFromLiveTailPx);
            deps.commitScrollPinEvent(state.scrollPinEvent);
            params.recordAcceptedViewportPaintObservation();
            if (deps.platformOS !== 'web') {
                drainDeferredNewerMessages({
                    distanceFromBottom: state.drain.distanceFromLiveTailPx,
                    pinned: state.drain.isPinned,
                });
            }
        }
        return applied;
    }, [
        deps.commitJumpToBottomDistanceForVisibility,
        deps.commitScrollPinEvent,
        deps.emitViewportChange,
        deps.lastPinOffsetForIntentRef,
        deps.lastScrollOffsetForIntentRef,
        deps.platformOS,
        deps.scheduleViewportAnchorCaptureRef,
        deps.sessionId,
        deps.shouldSuppressGenericViewportStateForProtectedJumpSeq,
        deps.wantsPinnedRef,
        drainDeferredNewerMessages,
    ]);
    const applyGenericScrollObservationViewportStateEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
        params: Readonly<{ recordAcceptedViewportPaintObservation: () => void }>,
    ): boolean => {
        const applyEffects = effects.filter((effect): effect is GenericScrollObservationViewportStateEffect => (
            effect.sessionId === deps.sessionId &&
            effect.type === 'apply-generic-observed-viewport-state'
        ));
        return applyGenericScrollObservationViewportStateApplyEffects(applyEffects, params);
    }, [
        applyGenericScrollObservationViewportStateApplyEffects,
        deps.sessionId,
    ]);
    const applyGenericScrollObservationReadOnlyVisibleBottomEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ): boolean => {
        let applied = false;
        for (const effect of effects) {
            if (
                effect.sessionId !== deps.sessionId ||
                effect.type !== 'apply-generic-read-only-visible-bottom-state'
            ) continue;
            const typed = effect as GenericScrollObservationReadOnlyVisibleBottomEffect;
            applied = true;
            const { state } = typed;
            deps.lastPinOffsetForIntentRef.current = state.lastDistanceFromLiveTailPx;
            // The reader's measured position, into the intent owner's durable parked fact. The
            // owner parks only while raw input is live and releases on any arrival inside the pin
            // band, so growth below a following reader cannot park them, and a false park heals.
            // Fed on BOTH observation paths, including the renderer-owned one: Legend owns
            // continuous follow here, so the read-only path is the only position the app sees.
            deps.userScrollIntent.observeDistanceFromLiveTail({
                atMs: Date.now(),
                distanceFromLiveTailPx: state.lastDistanceFromLiveTailPx,
                pinThresholdPx: deps.pinThresholdPxRef.current,
            });
            deps.commitJumpToBottomDistanceForVisibility(state.jumpButtonDistanceFromLiveTailPx);
            deps.commitScrollPinEvent(state.scrollPinEvent);
        }
        return applied;
    }, [
        deps.commitJumpToBottomDistanceForVisibility,
        deps.commitScrollPinEvent,
        deps.lastPinOffsetForIntentRef,
        deps.sessionId,
    ]);
    const applyGenericScrollObservationSuppressionEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ): boolean => effects.some((effect): effect is GenericScrollObservationSuppressionEffect => (
        effect.sessionId === deps.sessionId &&
        effect.type === 'suppress-generic-scroll-observation'
    )), [deps.sessionId]);
    const applyGenericScrollObservationAnchorCaptureCancellationEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ): boolean => {
        const applied = effects.some((effect): effect is GenericScrollObservationAnchorCaptureCancellationEffect => (
            effect.sessionId === deps.sessionId &&
            effect.type === 'cancel-scheduled-viewport-anchor-capture'
        ));
        // Untrusted/passive movement must re-debounce the pending capture, not destroy it:
        // hard invalidation here let a trailing Legend estimate-correction scroll inside the
        // debounce window permanently drop shallow-detach anchor persistence, so re-entry
        // restored the live tail instead of the detached position (live A->B->A RED
        // 2026-07-11). The capture reads fresh geometry at fire time, so deferring until
        // movement quiesces captures the settled truth.
        if (applied) deps.deferViewportAnchorCapture();
        return applied;
    }, [deps.deferViewportAnchorCapture, deps.sessionId]);
    const applyNativeMomentumSettleAwayReleaseStateEffects = React.useCallback((
        effects: readonly NativeMomentumSettleAwayReleaseStateEffect[],
    ): boolean => {
        let appliedRelease = false;
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type !== 'apply-native-momentum-settle-away-release-state') continue;
            deps.wantsPinnedRef.current = false;
            // A native momentum settle that landed away from the tail IS the reader parking.
            deps.userScrollIntent.observeDistanceFromLiveTail({
                atMs: Date.now(),
                distanceFromLiveTailPx: effect.distanceFromLiveTailPx,
                pinThresholdPx: deps.pinThresholdPxRef.current,
            });
            deps.lastPinOffsetForIntentRef.current = effect.distanceFromLiveTailPx;
            deps.commitJumpToBottomDistanceForVisibility(effect.distanceFromLiveTailPx);
            deps.commitScrollPinEvent(effect.scrollPinEvent);
            deps.emitViewportChange?.(effect.viewportState);
            deps.scheduleViewportAnchorCaptureRef.current(effect.viewportState);
            appliedRelease = true;
        }
        return appliedRelease;
    }, [
        deps.commitJumpToBottomDistanceForVisibility,
        deps.commitScrollPinEvent,
        deps.emitViewportChange,
        deps.lastPinOffsetForIntentRef,
        deps.scheduleViewportAnchorCaptureRef,
        deps.sessionId,
        deps.wantsPinnedRef,
    ]);
    const applyNativeMomentumSettleAwayReleaseLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ): boolean => {
        if (deps.platformOS === 'web') return false;
        return applyNativeMomentumSettleAwayReleaseStateEffects(resolveNativeMomentumSettleAwayReleaseStateEffects({
            effects,
            pinEnabled: deps.pinEnabledRef.current,
            sessionId: deps.sessionId,
            wantsPinned: deps.wantsPinnedRef.current,
        }));
    }, [
        applyNativeMomentumSettleAwayReleaseStateEffects,
        deps.pinEnabledRef,
        deps.platformOS,
        deps.sessionId,
        deps.wantsPinnedRef,
    ]);
    const applyNativeBottomFollowRearmAdoptionEffects = React.useCallback((
        effects: readonly NativeBottomFollowRearmAdoptionEffect[],
    ) => {
        for (const effect of effects) {
            if (effect.sessionId !== deps.sessionId) continue;
            if (effect.type !== 'adopt-native-bottom-follow-rearm') continue;
            adoptNativeFollowingForTrustedBottomArrival(effect.distanceFromLiveTailPx);
        }
    }, [
        adoptNativeFollowingForTrustedBottomArrival,
        deps.sessionId,
    ]);
    const applyNativeBottomFollowRearmLifecycleEffects = React.useCallback((
        effects: readonly TranscriptViewportLifecycleEffect[],
    ): boolean => {
        if (deps.platformOS === 'web') return false;
        const decision = resolveNativeBottomFollowRearmAdoptionDecision({
            effects,
            hasRearmedNativeBottomFollow: deps.nativeBottomFollowRearmedAfterDragRef.current,
            sessionId: deps.sessionId,
        });
        applyNativeBottomFollowRearmAdoptionEffects(decision.effects);
        return decision.consumed;
    }, [
        applyNativeBottomFollowRearmAdoptionEffects,
        deps.nativeBottomFollowRearmedAfterDragRef,
        deps.platformOS,
        deps.sessionId,
    ]);
    const recordNativeListDragEndIntent = React.useCallback(() => {
        if (deps.platformOS === 'web') return;
        const dragSession = deps.bottomFollowModeStateRef.current.dragSession;
        const distanceFromBottom =
            dragSession?.latestDistanceFromBottom ??
            deps.readCurrentNativeDistanceFromBottom() ??
            null;
        const transition = deps.dispatchViewportLifecycleEvent({
            distanceFromLiveTailPx: distanceFromBottom,
            pinThresholdPx: deps.pinThresholdPx,
            sessionId: deps.sessionId,
            type: 'gesture-end',
        });
        applyNativeDragActiveMirrorLifecycleEffects(transition.effects);
        const appliedLifecycleReturn = applyNativeReturnToLiveTailLifecycleEffects(transition.effects);
        const appliedLifecycleRearm = applyNativeBottomFollowRearmLifecycleEffects(transition.effects);
        if (appliedLifecycleReturn || appliedLifecycleRearm) return;
        applyNativeBottomFollowRearmResetLifecycleEffects(transition.effects);
    }, [
        applyNativeBottomFollowRearmLifecycleEffects,
        applyNativeBottomFollowRearmResetLifecycleEffects,
        applyNativeDragActiveMirrorLifecycleEffects,
        applyNativeReturnToLiveTailLifecycleEffects,
        deps.bottomFollowModeStateRef,
        deps.dispatchViewportLifecycleEvent,
        deps.pinThresholdPx,
        deps.platformOS,
        deps.readCurrentNativeDistanceFromBottom,
        deps.sessionId,
    ]);
    const recordNativeMomentumScrollBeginIntent = React.useCallback(() => {
        if (deps.platformOS === 'web') return;
        const transition = deps.dispatchViewportLifecycleEvent({
            sessionId: deps.sessionId,
            type: 'native-momentum-scroll-begin',
        });
        applyNativeMomentumActiveMirrorLifecycleEffects(transition.effects);
    }, [
        applyNativeMomentumActiveMirrorLifecycleEffects,
        deps.dispatchViewportLifecycleEvent,
        deps.platformOS,
        deps.sessionId,
    ]);
    const recordNativeMomentumScrollEndSettle = React.useCallback(() => {
        if (deps.platformOS === 'web') return;
        const momentumEndTransition = deps.dispatchViewportLifecycleEvent({
            sessionId: deps.sessionId,
            type: 'native-momentum-scroll-end',
        });
        applyNativeMomentumActiveMirrorLifecycleEffects(momentumEndTransition.effects);
        const distanceFromBottom = deps.readCurrentNativeDistanceFromBottom();
        const transition = deps.dispatchViewportLifecycleEvent({
            distanceFromLiveTailPx: distanceFromBottom,
            pinThresholdPx: deps.pinThresholdPx,
            sessionId: deps.sessionId,
            type: 'momentum-settle',
        });
        if (applyNativeReturnToLiveTailLifecycleEffects(transition.effects)) return;
        if (applyNativeBottomFollowRearmLifecycleEffects(transition.effects)) return;
        if (applyNativeMomentumSettleAwayReleaseLifecycleEffects(transition.effects)) {
            applyNativeBottomFollowRearmResetLifecycleEffects(transition.effects);
        }
    }, [
        applyNativeBottomFollowRearmLifecycleEffects,
        applyNativeBottomFollowRearmResetLifecycleEffects,
        applyNativeMomentumActiveMirrorLifecycleEffects,
        applyNativeMomentumSettleAwayReleaseLifecycleEffects,
        applyNativeReturnToLiveTailLifecycleEffects,
        deps.dispatchViewportLifecycleEvent,
        deps.pinThresholdPx,
        deps.platformOS,
        deps.readCurrentNativeDistanceFromBottom,
        deps.sessionId,
    ]);

    const applyNativeAcceptedViewportPaintEffects = React.useCallback((
        effects: readonly NativeScrollAcceptedViewportPaintEffect[],
    ): boolean => {
        if (deps.platformOS === 'web') return false;
        let applied = false;
        for (const effect of effects) {
            if (
                effect.type !== 'record-accepted-viewport-paint' ||
                effect.sessionId !== deps.sessionId
            ) {
                continue;
            }
            applied = true;
            deps.updateNativeViewportPaintObserved(true);
            if (deps.firstPaintTelemetryRef.current?.recorded === false) {
                deps.recordFirstListPaint();
            }
            if (!deps.showFirstPaintPlaceholder) {
                const paintMetrics = deps.resolveEffectiveListPaintMetrics() ?? {
                    contentHeight: effect.fallbackMetrics.contentHeight,
                    distanceFromBottom: effect.fallbackMetrics.distanceFromLiveTailPx,
                    layoutHeight: effect.fallbackMetrics.layoutHeight,
                };
                deps.recordStablePaintTelemetry(paintMetrics, {
                    nativeViewportObserved: true,
                });
            }
        }
        return applied;
    }, [
        deps.firstPaintTelemetryRef,
        deps.platformOS,
        deps.recordFirstListPaint,
        deps.recordStablePaintTelemetry,
        deps.resolveEffectiveListPaintMetrics,
        deps.sessionId,
        deps.showFirstPaintPlaceholder,
        deps.updateNativeViewportPaintObserved,
    ]);
    const applyLifecycleHostScrollObservationPlan = React.useCallback((
        plan: ScrollObservationPlan,
        callbacks: Readonly<{
            continueAfterEarlyEffects: () => void;
            recordNativeScrollObservation: (reason: TranscriptViewportTelemetryObservationReason) => void;
        }>,
    ): boolean => {
        return applyTranscriptLifecycleScrollObservationPlan(plan, {
            applyGenericScrollObservationAnchorCaptureCancellationEffects,
            applyGenericScrollObservationReadOnlyVisibleBottomEffects,
            applyGenericScrollObservationSuppressionEffects,
            applyGenericScrollObservationViewportStateEffects,
            applyNativeAcceptedViewportPaintEffects,
            applyNativeBottomFollowCompletionEffects: deps.applyNativeBottomFollowCompletionHostEffects,
            applyNativeSettledReturnToLiveTailDrainEffects,
            applyNativeSettledReturnToLiveTailReturnEffects,
            applyNativeUserScrollTakeoverEffects: deps.applyNativeUserScrollTakeoverHostEffects,
            applyWebUserScrollIntentTimestampLifecycleEffects,
            applyWebUserScrollTakeoverLifecycleEffects,
            commitBottomFollowModeState: deps.commitBottomFollowModeState,
            continueAfterEarlyEffects: callbacks.continueAfterEarlyEffects,
            markNativeInitialViewportApplied: deps.markNativeInitialViewportAppliedForCurrentSession,
            recordNativeScrollObservation: callbacks.recordNativeScrollObservation,
        });
    }, [
        applyGenericScrollObservationAnchorCaptureCancellationEffects,
        applyGenericScrollObservationReadOnlyVisibleBottomEffects,
        applyGenericScrollObservationSuppressionEffects,
        applyGenericScrollObservationViewportStateEffects,
        applyNativeAcceptedViewportPaintEffects,
        applyNativeSettledReturnToLiveTailDrainEffects,
        applyNativeSettledReturnToLiveTailReturnEffects,
        applyWebUserScrollIntentTimestampLifecycleEffects,
        applyWebUserScrollTakeoverLifecycleEffects,
        deps.applyNativeBottomFollowCompletionHostEffects,
        deps.applyNativeUserScrollTakeoverHostEffects,
        deps.commitBottomFollowModeState,
        deps.markNativeInitialViewportAppliedForCurrentSession,
    ]);

    const targetWindowContinuationOwner = useTranscriptTargetWindowContinuationOwner({
        activeTargetWindowTargetRef: deps.activeTargetWindowTargetRef,
        activeWindowState: deps.targetWindowHostFacts.activeWindowState,
        isReadyForLoad: deps.olderPagination.isReadyForLoad,
        isWarmKeepAliveInstance: deps.isWarmKeepAliveInstance,
        sessionId: deps.sessionId,
        targetWindowEdgeLoadInFlightRef: deps.targetWindowEdgeLoadInFlightRef,
    });
    const observeOlderPaginationScroll = React.useCallback((params: Readonly<{
        offsetY: number;
        layoutHeight: number;
        contentHeight: number;
        distanceFromBottom: number;
        itemsToOlderEdgeOverride?: number;
        webMetrics?: WebTranscriptScrollMetrics | null;
        trigger?: TranscriptOlderPaginationScrollMetrics['trigger'];
    }>) => {
        const usesWebDomMetrics = deps.platformOS === 'web' && params.webMetrics != null;
        const layoutHeight = usesWebDomMetrics ? params.webMetrics!.clientHeight : params.layoutHeight;
        const contentHeight = usesWebDomMetrics ? params.webMetrics!.scrollHeight : params.contentHeight;
        const offsetY = usesWebDomMetrics ? params.webMetrics!.scrollTop : params.offsetY;
        const distanceFromBottom = usesWebDomMetrics
            ? getWebTranscriptDistanceFromBottom(params.webMetrics!)
            : params.distanceFromBottom;
        const scrollable = usesWebDomMetrics
            ? isWebTranscriptScrollable(params.webMetrics!, 16)
            : layoutHeight > 0 && contentHeight > layoutHeight + 16;
        const followGateOpen = deps.platformOS === 'web'
            ? !(deps.wantsPinnedRef.current && distanceFromBottom <= deps.pinThresholdPx)
            : deps.bottomFollowModeStateRef.current.mode !== 'following' && !deps.wantsPinnedRef.current;
        // Native px offsets above are estimate-derived; attach the estimate-immune
        // item-space proximity from the driver fact seam so the pagination machine can
        // arm before the literal top (single attach point for scroll + edge-reached).
        const itemsToOlderEdge = deps.platformOS === 'web'
            ? null
            : params.itemsToOlderEdgeOverride ?? deps.readItemsToOlderEdge?.() ?? null;
        const itemsToNewerEdge = deps.platformOS === 'web'
            ? null
            : deps.readItemsToNewerEdge?.() ?? null;
        const paginationObservation = {
            offsetY,
            scrollable: scrollable && followGateOpen,
            trigger: params.trigger,
            itemsToOlderEdge,
        };
        if (deps.targetWindowActiveRef.current) {
            const underfilled = layoutHeight > 0 && contentHeight <= layoutHeight + 16;
            targetWindowContinuationOwner.observeProximity({
                older: underfilled || deps.olderPagination.isNearOlderEdge({
                    ...paginationObservation,
                    scrollable,
                }),
                newer: underfilled || deps.olderPagination.isNearOlderEdge({
                    itemsToOlderEdge: itemsToNewerEdge,
                    offsetY: distanceFromBottom,
                    scrollable,
                    trigger: params.trigger,
                }),
            });
            return deps.targetWindowEdgeLoadInFlightRef.current !== null;
        }
        deps.olderPagination.onScrollObservation(paginationObservation);
        const loadOlderInFlightAfterObservation = deps.loadOlderInFlightRef.current;
        if (deps.platformOS === 'web') {
            const snapshot = deps.olderPagination.getSnapshot();
            deps.recordViewportTelemetryEvent({
                type: 'scroll-observed',
                mode: deps.resolveViewportTelemetryMode(),
                reason: 'observed',
                offsetY,
                layoutHeight,
                contentHeight,
                distanceFromBottom,
                ...deps.resolveWebViewportTelemetryDiagnostics({
                    metrics: params.webMetrics,
                    listContentHeight: params.contentHeight,
                    listLayoutHeight: params.layoutHeight,
                    paginationPhase: snapshot.phase,
                    paginationSuspendedReasons: snapshot.suspendedReasons,
                    programmaticWebWrite: false,
                    scrollable: scrollable && followGateOpen,
                    trigger: params.trigger ?? 'scroll',
                }),
            });
        }
        return loadOlderInFlightAfterObservation;
    }, [
        deps.bottomFollowModeStateRef,
        deps.loadOlderInFlightRef,
        deps.olderPagination,
        deps.pinThresholdPx,
        deps.platformOS,
        deps.recordViewportTelemetryEvent,
        deps.resolveViewportTelemetryMode,
        deps.resolveWebViewportTelemetryDiagnostics,
        deps.wantsPinnedRef,
        deps.readItemsToOlderEdge,
        deps.readItemsToNewerEdge,
        deps.targetWindowActiveRef,
        deps.targetWindowEdgeLoadInFlightRef,
        targetWindowContinuationOwner,
    ]);

    const observePaginationEdgeReachedNudge = React.useCallback((visualEdge: 'older' | 'newer') => {
        if (deps.targetWindowActiveRef.current) {
            targetWindowContinuationOwner.observeReachedEdge(visualEdge);
            return;
        }
        if (visualEdge !== 'older') return;
        const liveWebMetrics = deps.platformOS === 'web' ? deps.resolveWebScrollMetrics() : null;
        const rawEdgeOffset = liveWebMetrics
            ? liveWebMetrics.scrollTop
            : readNativeAbsoluteScrollOffset(deps.listRef.current);
        if (typeof rawEdgeOffset !== 'number') return;
        const layoutH = liveWebMetrics?.clientHeight ?? deps.listLayoutHeightRef.current;
        const contentH = liveWebMetrics?.scrollHeight ?? deps.listContentHeightRef.current;
        const nativeObservedOffset = liveWebMetrics
            ? null
            : deps.resolveNativeObservedScrollOffset(rawEdgeOffset, { contentHeight: contentH, layoutHeight: layoutH });
        const canonicalEdgeOffset = liveWebMetrics ? rawEdgeOffset : nativeObservedOffset?.canonicalOffsetY;
        if (typeof canonicalEdgeOffset !== 'number') return;
        observeOlderPaginationScroll({
            offsetY: canonicalEdgeOffset,
            layoutHeight: layoutH,
            contentHeight: contentH,
            distanceFromBottom: liveWebMetrics
                ? Math.max(0, Math.trunc(contentH - layoutH - canonicalEdgeOffset))
                : nativeObservedOffset?.distanceFromLiveTailPx ?? 0,
            webMetrics: liveWebMetrics,
            trigger: 'edge-reached',
        });
    }, [
        deps.listContentHeightRef,
        deps.listLayoutHeightRef,
        deps.listRef,
        deps.platformOS,
        deps.resolveNativeObservedScrollOffset,
        deps.resolveWebScrollMetrics,
        deps.targetWindowActiveRef,
        observeOlderPaginationScroll,
        targetWindowContinuationOwner,
    ]);
    const observeCommittedProjectionLayout = React.useCallback(() => {
        if (!deps.sessionActive || deps.isWarmKeepAliveInstance) return;
        const liveWebMetrics = deps.platformOS === 'web' ? deps.resolveWebScrollMetrics() : null;
        const layoutHeight = liveWebMetrics?.clientHeight ?? deps.listLayoutHeightRef.current;
        const contentHeight = liveWebMetrics?.scrollHeight ?? deps.listContentHeightRef.current;
        const rawOffsetY = liveWebMetrics
            ? liveWebMetrics.scrollTop
            : readNativeAbsoluteScrollOffset(deps.listRef.current);
        const nativeObservedOffset = liveWebMetrics || typeof rawOffsetY !== 'number'
            ? null
            : deps.resolveNativeObservedScrollOffset(rawOffsetY, {
                contentHeight,
                layoutHeight,
            });
        if (!deps.targetWindowActiveRef.current) {
            const committedItemsToOlderEdge = deps.platformOS === 'web'
                ? null
                : deps.readItemsToOlderEdge?.() ?? null;
            if (deps.platformOS !== 'web' && committedItemsToOlderEdge == null) return;
            observeOlderPaginationScroll({
                contentHeight,
                distanceFromBottom: liveWebMetrics
                    ? getWebTranscriptDistanceFromBottom(liveWebMetrics)
                    : nativeObservedOffset?.distanceFromLiveTailPx ?? Number.MAX_SAFE_INTEGER,
                itemsToOlderEdgeOverride: committedItemsToOlderEdge ?? undefined,
                layoutHeight,
                offsetY: liveWebMetrics
                    ? liveWebMetrics.scrollTop
                    : nativeObservedOffset?.canonicalOffsetY ?? Number.MAX_SAFE_INTEGER,
                trigger: 'layout-committed',
                webMetrics: liveWebMetrics,
            });
            return;
        }
        observeOlderPaginationScroll({
            contentHeight,
            distanceFromBottom: liveWebMetrics
                ? getWebTranscriptDistanceFromBottom(liveWebMetrics)
                : nativeObservedOffset?.distanceFromLiveTailPx ?? Number.MAX_SAFE_INTEGER,
            layoutHeight,
            offsetY: liveWebMetrics
                ? liveWebMetrics.scrollTop
                : nativeObservedOffset?.canonicalOffsetY ?? Number.MAX_SAFE_INTEGER,
            trigger: 'scroll',
            webMetrics: liveWebMetrics,
        });
    }, [
        deps.isWarmKeepAliveInstance,
        deps.listContentHeightRef,
        deps.listLayoutHeightRef,
        deps.listRef,
        deps.platformOS,
        deps.readItemsToNewerEdge,
        deps.readItemsToOlderEdge,
        deps.resolveNativeObservedScrollOffset,
        deps.resolveWebScrollMetrics,
        deps.sessionActive,
        deps.targetWindowActiveRef,
        observeOlderPaginationScroll,
    ]);

    const transcriptScrollIngressPlatform: TranscriptScrollIngressPlatform =
        deps.platformOS === 'web' ? 'web' : 'native';
    const transcriptScrollIngressCallbacks = React.useMemo<TranscriptScrollIngressCallbacks>(() => ({
        activeViewportCommandOwner: () => deps.viewportCommandController.activeOwner(),
        applyEntryRestoreOwnerEffects: deps.applyEntryRestoreOwnerEffects,
        applyNativePrependOwnerEffects: deps.prependHost.applyNativeEffects,
        applyScrollObservationPlan: applyLifecycleHostScrollObservationPlan,
        commitOpenNativeEntryRestoreVisibleState(distanceFromLiveTailPx) {
            if (deps.isLoaded && deps.listDataRef.current.length > 0) {
                deps.updateNativeViewportPaintObserved(true);
                if (deps.firstPaintTelemetryRef.current?.recorded === false) {
                    deps.recordFirstListPaint();
                }
            }
            const visibleDistanceFromBottom =
                deps.entryRestoreOwner.visibleDistanceForOpenNativeEntry({
                    observedDistanceFromBottom: distanceFromLiveTailPx,
                    sessionId: deps.sessionId,
                });
            if (visibleDistanceFromBottom == null) return;
            deps.commitJumpToBottomDistanceForVisibility(visibleDistanceFromBottom);
            deps.commitScrollPinEvent({
                type: 'scroll',
                enabled: deps.pinEnabled,
                offsetY: visibleDistanceFromBottom,
                pinnedOffsetThresholdPx: deps.pinThresholdPx,
            });
        },
        drainDeferredNewerMessages,
        hasOpenNativeEntryRestoreTransaction: () =>
            deps.entryRestoreOwner.hasOpenTransaction(deps.sessionId),
        hasOpenNativePrependTransaction: () =>
            deps.prependHost.hasOpenNativeTransaction(),
        invalidateViewportAnchorCapture: deps.invalidateViewportAnchorCapture,
        lifecycleHost: deps.lifecycleHost,
        observeMountSettleMetrics: deps.observeMountSettleMetrics,
        observeNativeConfirmation: deps.observeNativeConfirmation,
        observeNativeEntryRestoreHostFacts: deps.observeNativeEntryRestoreHostFacts,
        observeNativeBlankRecovery: deps.observeNativeBlankRecovery,
        observeNativePrependOwner: deps.observeNativePrependOwner,
        observeOlderPaginationScroll,
        observeTranscriptNavigationVisibility: deps.observeTranscriptNavigationVisibility,
        preemptEntryRestoreTransaction: deps.preemptEntryRestoreTransaction,
        promotePendingJumpSeqViewportSnapshot: deps.promotePendingJumpSeqViewportSnapshot,
        recordNativeScrollObservation(input) {
            deps.recordScrollObservedTelemetry({
                offsetY: input.canonicalOffsetY,
                rawOffsetY: input.rawOffsetY,
                canonicalOffsetY: input.canonicalOffsetY,
                layoutHeight: input.layoutHeight,
                contentHeight: input.contentHeight,
                distanceFromBottom: input.distanceFromBottom,
                reason: input.reason,
            });
        },
        recordWebRouteJumpProtectionClearingMovement(timestampMs) {
            deps.lastRouteJumpProtectionClearingWebMovementAtMsRef.current = timestampMs;
        },
        recordNativeVisibleWindowTelemetry: deps.recordNativeVisibleWindowTelemetry,
        resolveWebScrollMetrics: deps.resolveWebScrollMetrics,
        shouldIgnoreNativeInvalidScrollObservation: deps.shouldIgnoreNativeInvalidScrollObservation,
        trustedNativePrependScroll: deps.prependHost.trustedNativeScroll,
        updateNativeViewportPaintObserved: deps.updateNativeViewportPaintObserved,
        verifyWebEntryRestoreTransaction: deps.verifyWebEntryRestoreTransaction,
    }), [
        applyLifecycleHostScrollObservationPlan,
        deps.applyEntryRestoreOwnerEffects,
        deps.commitJumpToBottomDistanceForVisibility,
        deps.commitScrollPinEvent,
        deps.entryRestoreOwner,
        deps.firstPaintTelemetryRef,
        deps.invalidateViewportAnchorCapture,
        deps.isLoaded,
        deps.lastRouteJumpProtectionClearingWebMovementAtMsRef,
        deps.lifecycleHost,
        deps.listDataRef,
        deps.observeMountSettleMetrics,
        deps.observeNativeBlankRecovery,
        deps.observeNativeConfirmation,
        deps.observeNativeEntryRestoreHostFacts,
        deps.observeNativePrependOwner,
        deps.observeTranscriptNavigationVisibility,
        deps.pinEnabled,
        deps.pinThresholdPx,
        deps.preemptEntryRestoreTransaction,
        deps.prependHost,
        deps.promotePendingJumpSeqViewportSnapshot,
        deps.recordFirstListPaint,
        deps.recordNativeVisibleWindowTelemetry,
        deps.recordScrollObservedTelemetry,
        deps.resolveWebScrollMetrics,
        deps.sessionId,
        deps.shouldIgnoreNativeInvalidScrollObservation,
        deps.updateNativeViewportPaintObserved,
        deps.verifyWebEntryRestoreTransaction,
        deps.viewportCommandController,
        drainDeferredNewerMessages,
        observeOlderPaginationScroll,
    ]);

    const layoutObservationApplierEffects = React.useMemo<TranscriptLayoutObservationApplierEffects>(() => ({
        commitLayoutHeight: (height: number) => {
            deps.listLayoutHeightRef.current = height;
            deps.setListLayoutHeight(height);
            // A settled web transcript keeps streamed heights in the ref only; a new pane height is
            // judged against the current content, in the same render.
            if (deps.platformOS === 'web') deps.setListContentHeight(deps.listContentHeightRef.current);
        },
        observeMountSettleMetrics: () => {
            deps.observeMountSettleMetrics({
                distanceFromBottom: deps.lastPinOffsetForIntentRef.current ?? 0,
                nowMs: Date.now(),
            });
        },
        recordLayoutMeasuredTelemetry: ({ contentHeight, layoutHeight }) => {
            deps.recordViewportTelemetryEvent({
                type: 'layout-measured',
                mode: deps.resolveViewportTelemetryMode(),
                reason: 'layout-change',
                layoutHeight,
                contentHeight,
            });
        },
        recordNativeVisibleWindowTelemetry: deps.recordNativeVisibleWindowTelemetry,
        runEntryRestoreAttempt: deps.runEntryRestoreAttempt,
    }), [
        deps.listContentHeightRef,
        deps.listLayoutHeightRef,
        deps.lastPinOffsetForIntentRef,
        deps.observeMountSettleMetrics,
        deps.platformOS,
        deps.recordNativeVisibleWindowTelemetry,
        deps.recordViewportTelemetryEvent,
        deps.resolveViewportTelemetryMode,
        deps.runEntryRestoreAttempt,
        deps.setListContentHeight,
        deps.setListLayoutHeight,
    ]);
    const contentSizeObservationApplierEffects = React.useMemo<TranscriptContentSizeObservationApplierEffects>(() => ({
        commitContentHeight: (measuredContentHeight: number) => {
            deps.listContentHeightRef.current = measuredContentHeight;
            if (deps.shouldCommitContentHeightState(measuredContentHeight)) {
                deps.setListContentHeight(measuredContentHeight);
            } else {
                deps.observeUncommittedContentHeight();
            }
        },
        observeMountSettleMetrics: () => {
            deps.observeMountSettleMetrics({
                distanceFromBottom: deps.lastPinOffsetForIntentRef.current ?? 0,
                nowMs: Date.now(),
            });
        },
        recordContentMeasuredTelemetry: ({ contentHeight, layoutHeight, reason }) => {
            deps.recordViewportTelemetryEvent({
                type: 'content-measured',
                mode: deps.resolveViewportTelemetryMode(),
                reason,
                layoutHeight,
                contentHeight,
            });
        },
        recordNativeVisibleWindowTelemetry: deps.recordNativeVisibleWindowTelemetry,
        runEntryRestoreAttempt: deps.runEntryRestoreAttempt,
    }), [
        deps.listContentHeightRef,
        deps.lastPinOffsetForIntentRef,
        deps.observeMountSettleMetrics,
        deps.observeUncommittedContentHeight,
        deps.recordNativeVisibleWindowTelemetry,
        deps.recordViewportTelemetryEvent,
        deps.resolveViewportTelemetryMode,
        deps.runEntryRestoreAttempt,
        deps.setListContentHeight,
        deps.shouldCommitContentHeightState,
    ]);

    const onLayout = React.useCallback((e: LayoutChangeEvent) => {
        const layout = e?.nativeEvent?.layout;
        deps.recordListLayoutWidth(layout?.width);
        const h = layout?.height;
        applyTranscriptLayoutObservation({
            contentHeight: deps.listContentHeightRef.current,
            layoutHeight: typeof h === 'number' ? h : Number.NaN,
            layoutHeightChanged: deps.listLayoutHeightRef.current !== h,
            platformOS: deps.platformOS,
            shouldRestoreNativeEntry: deps.sessionEntryViewportRef.current?.shouldFollowBottom === false,
        }, layoutObservationApplierEffects);
    }, [
        deps.listContentHeightRef,
        deps.listLayoutHeightRef,
        deps.platformOS,
        deps.recordListLayoutWidth,
        deps.sessionEntryViewportRef,
        layoutObservationApplierEffects,
    ]);
    const onContentSizeChange = React.useCallback((_: number, h: number) => {
        const contentSizeObservation = deps.measurementHost.observeContentSizeChange({
            composerInsetHeight: deps.composerInsetHeightRef.current,
            latestCommittedActivityKey: deps.latestCommittedActivityKey ?? null,
            platform: deps.platformOS === 'web' ? 'web' : 'native',
            previousMeasuredContentHeight: deps.listContentHeightRef.current,
            rawContentHeight: h,
            sessionActive: deps.sessionActive,
            sessionId: deps.sessionId,
        });
        applyTranscriptContentSizeObservation({
            layoutHeight: deps.listLayoutHeightRef.current,
            observation: contentSizeObservation,
            platformOS: deps.platformOS,
            shouldRestoreNativeEntry: deps.sessionEntryViewportRef.current?.shouldFollowBottom === false,
        }, contentSizeObservationApplierEffects);
    }, [
        deps.composerInsetHeightRef,
        deps.latestCommittedActivityKey,
        deps.listContentHeightRef,
        deps.listLayoutHeightRef,
        deps.measurementHost,
        deps.platformOS,
        deps.sessionActive,
        deps.sessionEntryViewportRef,
        deps.sessionId,
        contentSizeObservationApplierEffects,
    ]);
    const observeScroll = (
        e: NativeSyntheticEvent<NativeScrollEvent>,
        webMovementFact?: WebScrollMovementFact,
    ) => {
        observeTranscriptScrollIngress({
            bottomFollowModeState: deps.bottomFollowModeStateRef.current,
            configuredBottomDistanceNoiseFloorPx:
                deps.resolveTranscriptMountSettleBottomDistanceNoiseFloorPx(),
            eventNativeEvent: e?.nativeEvent,
            hasNativeContentMeasurement: deps.hasNativeContentMeasurementForCurrentSession(),
            hasNativeInitialViewportApplied: deps.hasNativeInitialViewportAppliedForCurrentSession(),
            hasRenderedItems: deps.listDataRef.current.length > 0,
            isLoaded: deps.isLoaded,
            isWarmKeepAliveInstance: deps.isWarmKeepAliveInstance,
            lastScrollOffsetForIntent: deps.lastScrollOffsetForIntentRef.current,
            lastUserScrollIntentAtMs: deps.lastUserScrollIntentAtMsRef.current,
            loadOlderInFlight: deps.loadOlderInFlightRef.current,
            measuredContentHeight: deps.listContentHeightRef.current,
            measuredLayoutHeight: deps.listLayoutHeightRef.current,
            nativeListDragActive: deps.nativeListDragActiveRef.current,
            nativeMomentumScrollActive: deps.nativeMomentumScrollActiveRef.current,
            nativeMountSettleDeadlineReached: deps.nativeMountSettleDeadlineReachedRef.current,
            nativeMountSettleStable: deps.nativeMountSettleStable,
            nowMs: Date.now(),
            pinEnabled: deps.pinEnabled,
            pinThresholdPx: deps.pinThresholdPx,
            platform: transcriptScrollIngressPlatform,
            sessionEntry: {
                sessionId: deps.sessionEntryViewportRef.current?.sessionId ?? null,
                shouldFollowBottom:
                    deps.sessionEntryViewportRef.current?.shouldFollowBottom,
            },
            sessionId: deps.sessionId,
            userIntentRecentMs: deps.userIntentRecentMs,
            wantsPinned: deps.wantsPinnedRef.current,
            ...(webMovementFact ? { webMovementFact } : {}),
        }, transcriptScrollIngressCallbacks);
    };
    // Legend can invoke these during child layout. Keep the producer identities
    // stable while publishing current scroll/pagination state before that phase;
    // layout observations must not feed fresh callback props back into Legend.
    const scrollCallbacks = {
        onScroll: observeScroll,
        onStartReached: () => observePaginationEdgeReachedNudge(deps.resolveViewportReachedEdge('start')),
        onEndReached: () => observePaginationEdgeReachedNudge(deps.resolveViewportReachedEdge('end')),
    };
    const scrollCallbacksRef = React.useRef(scrollCallbacks);
    useCommittedTranscriptRef(scrollCallbacksRef, scrollCallbacks);
    const onScroll = React.useCallback<TranscriptScrollObservationHost['onScroll']>((event, webMovementFact) => {
        scrollCallbacksRef.current.onScroll(event, webMovementFact);
    }, []);
    const onStartReached = React.useCallback(() => scrollCallbacksRef.current.onStartReached(), []);
    const onEndReached = React.useCallback(() => scrollCallbacksRef.current.onEndReached(), []);

    return React.useMemo(() => ({
        adoptNativeFollowingForTrustedBottomArrival,
        recordLocalTranscriptInteractionIntent,
        observeCommittedProjectionLayout,
        onContentSizeChange,
        onEndReached,
        onLayout,
        onMomentumScrollBegin: recordNativeMomentumScrollBeginIntent,
        onMomentumScrollEnd: recordNativeMomentumScrollEndSettle,
        onScroll,
        onScrollBeginDrag: recordNativeListDragEscapeIntent,
        onScrollEndDrag: recordNativeListDragEndIntent,
        onStartReached,
        platformInteractionProps,
    }), [
        adoptNativeFollowingForTrustedBottomArrival,
        recordLocalTranscriptInteractionIntent,
        observeCommittedProjectionLayout,
        onContentSizeChange,
        onEndReached,
        onLayout,
        onScroll,
        onStartReached,
        platformInteractionProps,
        recordNativeListDragEndIntent,
        recordNativeListDragEscapeIntent,
        recordNativeMomentumScrollBeginIntent,
        recordNativeMomentumScrollEndSettle,
    ]);
}
