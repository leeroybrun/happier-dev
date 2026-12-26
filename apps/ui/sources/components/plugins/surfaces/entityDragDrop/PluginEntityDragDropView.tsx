import * as React from 'react';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { I18nManager, Platform, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { DragSourceProps, DropTargetProps } from '@happier-dev/plugin-ui';
import { HAPPIER_CARRIED_SOURCE_OPACITY, HappierRowOperationContext, describeHappierDropAnnouncement, resolveHappierDropChooserSections, resolveHappierStagedMoveKey } from '@happier-dev/plugin-ui/presentation';

import { EntityDragGripChooser } from '@/components/ui/treeDragDrop/ui/EntityDragGripChooser';
import { usePluginUiClientExecutableRegistrationRevision } from '@/components/plugins/reactNative/clientExecutableContributions';
import { PoliteAccessibilityStatus } from '@/components/ui/accessibility/PoliteAccessibilityStatus';
import { createEntityDragGestureAdapter, ENTITY_DRAG_ACTIVATION_DISTANCE_PX } from '@/components/ui/treeDragDrop/entityDragGestureAdapter';
import { useEntityDragSourceState, useEntityDropTargetState } from '@/components/ui/treeDragDrop/entityDragDropHooks';
import { useEntityDragChooser } from '@/components/ui/treeDragDrop/useEntityDragChooser';
import { useSessionListMoveSheet } from '@/components/sessions/shell/move-sheet/useSessionListMoveSheet';
import { isSecondaryEntityRowControl, useEntityDragDomBinding, useEntityDropDomBinding } from '@/components/ui/treeDragDrop/useEntityDragDomBinding';
import { useDragSessionWindowBounds } from '@/components/ui/treeDragDrop/registry/useDragSessionWindowBounds';
import { EntityDragGripTrigger, EntityStagedMoveDock, useEntityStagedMoveHints } from '@/components/ui/treeDragDrop/ui/EntityReleasePreview';
import { EntityDropSettledFeedback } from '@/components/ui/treeDragDrop/ui/EntityDropSettledFeedback';
import { useEntityDropOutcome } from '@/components/ui/treeDragDrop/ui/entityDropOutcome';
import { TreeDropOutline } from '@/components/ui/treeDragDrop/ui/TreeDropOutline';
import { EntityDragEnclosingItemContext } from '@/components/ui/treeDragDrop/entityDragEnclosingItem';
import type { EntityDragCarry, EntityDropDestination } from '@/components/ui/treeDragDrop/entityDragDropTypes';
import { useHoverCapablePrimaryPointer } from '@/utils/platform/webMobileHeuristics';
import { t } from '@/text';

import type { PluginEntityDragDropBinding } from './pluginEntityDragDropBinding';

const ParentTarget = React.createContext<string | undefined>(undefined);
const EMPTY_CHOOSER_SECTIONS: ReturnType<typeof resolveHappierDropChooserSections> = Object.freeze([]);
const NOOP_SUBSCRIBE = () => () => {};
const CARRIED_OPACITY_STYLE = Object.freeze({ opacity: HAPPIER_CARRIED_SOURCE_OPACITY });
const RESTING_OPACITY_STYLE = Object.freeze({ opacity: 1 });
const GRIP_ROW_STYLE = Object.freeze({ flexDirection: 'row' as const, alignItems: 'center' as const });
const GRIP_BODY_STYLE = Object.freeze({ flex: 1, minWidth: 0 });
const OUTLINE_OVERLAY_STYLE = Object.freeze({ position: 'absolute' as const, top: 0, bottom: 0, left: 0, right: 0 });
const OUTLINE_FLEX_STYLE = Object.freeze({ flex: 1 });

function canStartRowCarry(event: DragEvent, host: HTMLElement): boolean {
    return !isSecondaryEntityRowControl(event, host) && !window.getSelection()?.toString();
}

function useMemoizedJsonKey(value: unknown): string {
    const cache = React.useRef<{ value: unknown; key: string } | null>(null);
    if (cache.current !== null && Object.is(cache.current.value, value)) return cache.current.key;
    const key = JSON.stringify(value);
    cache.current = { value, key };
    return key;
}

/** Presentation/input adapter only. All registration, admission and writes remain with the mount binding. */
export function PluginEntityDragSourceView(props: DragSourceProps & Readonly<{ binding: PluginEntityDragDropBinding }>) {
    const { binding } = props;
    React.useEffect(() => props.disabled ? undefined : binding.demandSource(props.sourceId), [binding, props.sourceId, props.disabled]);
    const mountId = React.useId();
    const referenceKey = useMemoizedJsonKey(props.reference);
    const mounted = React.useRef<ReturnType<PluginEntityDragDropBinding['mountSource']>>(null);
    const revision = usePluginUiClientExecutableRegistrationRevision();
    const reference = React.useRef(props.reference);
    reference.current = props.reference;
    // The host destination row this entry sits in (its page): workspace drops open that page.
    const getEnclosingItem = React.useContext(EntityDragEnclosingItemContext);
    const prepared = React.useMemo(() => props.disabled ? null : binding.prepareSource({
        mountId, sourceId: props.sourceId, reference: reference.current, ...(getEnclosingItem ? { getEnclosingItem } : {}),
    }), [binding, mountId, props.sourceId, referenceKey, props.disabled, revision, getEnclosingItem]);
    const latest = React.useRef(prepared);
    latest.current = prepared;
    const runtime = binding.runtime;
    const sourceId = prepared?.id ?? '';
    const state = useEntityDragSourceState(runtime, sourceId);
    const pointerInteraction = useHoverCapablePrimaryPointer();
    const enabled = prepared !== null;
    const chooser = useEntityDragChooser(runtime, sourceId);
    const chooserOpen = chooser.open;
    const setChooserOpen = chooser.onOpenChange;
    const { openMoveSheet } = useSessionListMoveSheet();
    const [selected, setSelected] = React.useState<EntityDropDestination | null>(null);
    const keyboardCarry = React.useRef<EntityDragCarry | null>(null);
    const gestureAdapter = React.useRef<ReturnType<typeof createEntityDragGestureAdapter> | null>(null);
    const didEnd = React.useRef(false);
    const retire = React.useCallback(() => {
        mounted.current?.dispose();
        mounted.current = null;
        gestureAdapter.current?.cancel();
        keyboardCarry.current?.cancel('source-retired');
    }, []);
    React.useEffect(() => {
        mounted.current = latest.current?.register() ?? null;
        return retire;
    }, [binding, mountId, props.sourceId, referenceKey, props.disabled, retire]);
    React.useEffect(() => {
        if (props.disabled || mounted.current?.isCurrent()) return;
        retire();
        mounted.current = latest.current?.register() ?? null;
    }, [binding, mountId, props.sourceId, props.disabled, retire, revision]);
    const onDropOutcome = React.useRef(props.onDropOutcome);
    onDropOutcome.current = props.onDropOutcome;
    const hasDropOutcome = props.onDropOutcome !== undefined;
    React.useEffect(() => {
        if (!hasDropOutcome || !sourceId) return;
        let settled = false;
        const onUpdate = () => {
            const snapshot = runtime.getSnapshot();
            if (snapshot.sourceId === sourceId && snapshot.phase === 'settled' && snapshot.outcome) {
                if (!settled) { settled = true; onDropOutcome.current?.(snapshot.outcome); }
            } else settled = false;
        };
        return runtime.subscribeSource ? runtime.subscribeSource(sourceId, onUpdate) : runtime.subscribe(onUpdate);
    }, [runtime, sourceId, hasDropOutcome]);
    const attachDrag = useEntityDragDomBinding({ runtime, sourceId, enabled: enabled && pointerInteraction,
        canStart: canStartRowCarry, describe: () => runtime.describeSource(sourceId)?.title ?? '' });
    const gesture = React.useMemo(() => Gesture.Pan().minDistance(ENTITY_DRAG_ACTIVATION_DISTANCE_PX).runOnJS(true)
        .enabled(enabled && !pointerInteraction && props.organizing === true)
        .onStart(event => {
            didEnd.current = false;
            const carry = mounted.current?.begin('pointer');
            gestureAdapter.current = carry ? createEntityDragGestureAdapter(carry) : null;
            gestureAdapter.current?.update({ x: event.absoluteX, y: event.absoluteY });
        })
        .onUpdate(event => {
            gestureAdapter.current?.update({ x: event.absoluteX, y: event.absoluteY });
            runtime.autoscroll();
        })
        .onEnd((event, success) => {
            didEnd.current = true;
            const adapter = gestureAdapter.current;
            if (!adapter) return;
            if (!success) { void adapter.end(false); return; }
            void adapter.end(true, { x: event.absoluteX, y: event.absoluteY });
        })
        .onFinalize(() => { if (!didEnd.current) gestureAdapter.current?.finalize(); }),
    [binding, runtime, enabled, pointerInteraction, props.organizing]);
    React.useEffect(() => {
        if (props.organizing !== true) gestureAdapter.current?.cancel();
    }, [props.organizing]);

    const gripEnabled = enabled && !pointerInteraction && props.organizing === true;
    const destinations = chooser.destinations;
    const sections = React.useMemo(() => !chooserOpen || !gripEnabled ? EMPTY_CHOOSER_SECTIONS : resolveHappierDropChooserSections({
        options: destinations.map((destination, index) => ({
            id: String(index), label: destination.label ?? (destination.admission.status === 'allowed'
                ? destination.admission.effect.preview.verb : destination.admission.reason.message),
            ...(destination.label === undefined && destination.admission.status === 'allowed'
                ? { detail: destination.admission.effect.preview.target } : {}),
            refusedReason: destination.admission.status === 'refused' ? destination.admission.reason.message : null,
        })),
        unavailableTitle: t('entityDragDrop.chooser.unavailable'),
    }), [chooserOpen, gripEnabled, destinations]);
    const handleStagedKey = (key: string, repeat: boolean): boolean => {
        if (!enabled) return false;
        const carrying = runtime.getSnapshot().sourceId === sourceId && runtime.getSnapshot().phase === 'carrying';
        const intent = resolveHappierStagedMoveKey({ key, repeat, staged: carrying, rtl: I18nManager.isRTL });
        if (!intent) return false;
        if (intent === 'pickUp') {
            const carry = mounted.current?.begin('keyboard');
            keyboardCarry.current = carry ?? null;
            const destination = runtime.getDestinations(sourceId)[0] ?? null;
            setSelected(destination);
            if (destination) carry?.choose(destination.targetId, destination.destination);
        } else if (intent === 'cancel') {
            keyboardCarry.current?.cancel('keyboard-escape'); keyboardCarry.current = null; setSelected(null);
        } else if (intent === 'drop') {
            void keyboardCarry.current?.release(); keyboardCarry.current = null; setSelected(null);
        } else if (intent === 'previous' || intent === 'next') {
            const current = runtime.getDestinations(sourceId);
            const index = selected ? current.findIndex(option => option.targetId === selected.targetId
                && sameStrictJsonValue(option.destination, selected.destination, { omitUndefinedObjectMembers: true })) : -1;
            const destination = current[Math.max(0, Math.min(current.length - 1, index + (intent === 'previous' ? -1 : 1)))];
            if (destination) { setSelected(destination); keyboardCarry.current?.choose(destination.targetId, destination.destination); }
        }
        return true;
    };
    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.defaultPrevented || event.target !== event.currentTarget || !handleStagedKey(event.key, event.repeat)) return;
        event.preventDefault(); event.stopPropagation();
    };
    const title = prepared?.describe()?.title ?? '';
    const label = t('entityDragDrop.organize.grip', { item: title });
    const isKeyboardCarrying = () => {
        const snapshot = runtime.getSnapshot();
        return keyboardCarry.current !== null && snapshot.sourceId === sourceId && snapshot.phase === 'carrying' && runtime.getPointer() === null;
    };
    const rowOpHandlers = React.useRef({ handleStagedKey, isKeyboardCarrying, openMoveSheet, title });
    rowOpHandlers.current = { handleStagedKey, isKeyboardCarrying, openMoveSheet, title };
    const moveLabel = t('commandPalette.hints.move');
    const mentionLabel = t('entityDragDrop.composer.mentionInComposer');
    const rowOperation = React.useMemo(() => ({
        // A row menu item: the menu already names its row, so the verb alone (the grip keeps the full name).
        id: 'entity.move', label: moveLabel, disabled: !enabled,
        onSelect: () => { if (!rowOpHandlers.current.isKeyboardCarrying()) rowOpHandlers.current.handleStagedKey(' ', false); },
        onKeyDown: (key: string, event: unknown) => {
            const input = event as Readonly<{ repeat?: boolean }>;
            return rowOpHandlers.current.isKeyboardCarrying() && rowOpHandlers.current.handleStagedKey(key, input.repeat === true);
        },
        additionalOperations: [{ id: 'entity.mentionInComposer', label: mentionLabel, disabled: !enabled,
            onSelect: () => { void rowOpHandlers.current.openMoveSheet({ runtime, sourceLabel: rowOpHandlers.current.title, composerOnly: true,
                prepareSource: () => mounted.current ? { sourceId: mounted.current.id, dispose: () => {} } : null }); } }],
    }), [enabled, mentionLabel, moveLabel, runtime]);
    const grip = gripEnabled ? <EntityDragGripChooser
        open={chooserOpen} onOpenChange={setChooserOpen} sections={sections} closeOnSelect={false}
        onSelect={key => { void chooser.select(destinations[Number(key)]); }}
        trigger={({ toggle }) => <GestureDetector gesture={gesture}><EntityDragGripTrigger onPress={toggle} accessibilityLabel={label}
            active={state.active} density="touch" expanded={chooserOpen} tabIndex={props.tabIndex} /></GestureDetector>} /> : null;
    const settledMatch = React.useMemo(() => ({ sourceId }), [sourceId]);
    return <EntityDropSettledFeedback runtime={runtime} match={settledMatch} {...(props.testID ? { testID: props.testID } : {})}>
        <HappierRowOperationContext.Provider value={rowOperation}><View ref={attachDrag} testID={props.testID}
            style={state.active ? CARRIED_OPACITY_STYLE : RESTING_OPACITY_STYLE}
            {...(Platform.OS === 'web' ? { onKeyDown, tabIndex: enabled ? props.tabIndex ?? 0 : undefined, role: 'group' as const, accessibilityLabel: label } : {})}>
            <View style={grip ? GRIP_ROW_STYLE : undefined}>{grip}<View style={grip ? GRIP_BODY_STYLE : undefined}>{props.children}</View></View>
            <PluginSourceStagedFeedback binding={binding} sourceId={sourceId} testID={props.testID} />
        </View></HappierRowOperationContext.Provider>
    </EntityDropSettledFeedback>;
}

const PluginSourceStagedDock = React.memo(function PluginSourceStagedDock(props: Readonly<{
    outcome: NonNullable<ReturnType<typeof useEntityDropOutcome>>;
}>) {
    const hints = useEntityStagedMoveHints();
    return <EntityStagedMoveDock outcome={props.outcome} hints={hints} />;
});

const PluginSourceStagedFeedback = React.memo(function PluginSourceStagedFeedback(props: Readonly<{ binding: PluginEntityDragDropBinding; sourceId: string; testID?: string }>) {
    const runtime = props.binding.runtime;
    const subscribe = React.useCallback((listener: () => void) => {
        if (!props.sourceId) return NOOP_SUBSCRIBE();
        return runtime.subscribeSource ? runtime.subscribeSource(props.sourceId, listener) : runtime.subscribe(listener);
    }, [props.sourceId, runtime]);
    const snapshot = React.useSyncExternalStore(subscribe, () => {
        if (!props.sourceId) return null;
        const current = runtime.getSnapshot();
        return current.sourceId === props.sourceId && runtime.getPointer() === null ? current : null;
    }, () => null);
    const staged = snapshot && (snapshot.phase === 'carrying' || snapshot.phase === 'pending') ? snapshot : null;
    const outcome = useEntityDropOutcome(staged);
    const announcement = describeHappierDropAnnouncement(outcome);
    return <>
        {outcome ? <PluginSourceStagedDock outcome={outcome} /> : null}
        <PoliteAccessibilityStatus statusTestID={`${props.testID ?? props.sourceId}.status`}
            transitionKey={announcement} announcement={announcement} />
    </>;
});

export function PluginEntityDropTargetView(props: DropTargetProps & Readonly<{ binding: PluginEntityDragDropBinding }>) {
    const parentId = React.useContext(ParentTarget);
    const mountId = React.useId();
    const node = React.useRef<unknown>(null);
    const mounted = React.useRef<ReturnType<PluginEntityDragDropBinding['mountTarget']> | null>(null);
    const revision = usePluginUiClientExecutableRegistrationRevision();
    const input = React.useRef(props.input);
    input.current = props.input;
    const { binding } = props;
    React.useEffect(() => props.disabled ? undefined : binding.demandTarget(props.targetId), [binding, props.targetId, props.disabled]);
    const inputKey = useMemoizedJsonKey(props.input ?? null);
    const hostBounds = useDragSessionWindowBounds(binding.runtime, node);
    const getBounds = hostBounds.getBounds;
    const refreshBounds = hostBounds.measure;
    const prepared = React.useMemo(() => props.disabled ? null : binding.prepareTarget({
        mountId, targetId: props.targetId, input: input.current, getBounds, refreshBounds, parentId,
    }), [binding, mountId, props.targetId, inputKey, props.disabled, parentId, getBounds, refreshBounds, revision]);
    const latest = React.useRef(prepared);
    latest.current = prepared;
    const targetId = prepared?.id ?? '';
    React.useEffect(() => {
        mounted.current = latest.current?.register() ?? null;
        return () => { mounted.current?.dispose(); mounted.current = null; };
    }, [binding, mountId, props.targetId, inputKey, props.disabled, parentId, getBounds, refreshBounds]);
    React.useEffect(() => {
        if (props.disabled || mounted.current?.isCurrent()) return;
        mounted.current?.dispose();
        mounted.current = latest.current?.register() ?? null;
    }, [binding, mountId, props.targetId, props.disabled, revision, parentId, getBounds, refreshBounds]);
    const dropOptions = React.useMemo(() => ({ beforeRelease: hostBounds.invalidate }), [hostBounds.invalidate]);
    const attachDrop = useEntityDropDomBinding(props.disabled ? undefined : binding.runtime, dropOptions);
    const attach = React.useCallback((value: unknown) => {
        node.current = value;
        hostBounds.invalidate();
        attachDrop(value);
    }, [attachDrop, hostBounds]);
    const snapshot = useEntityDropTargetState(binding.runtime, targetId);
    const outlineVisual = React.useMemo(() => ({ kind: 'outline' as const, targetId }), [targetId]);
    return <ParentTarget.Provider value={targetId || parentId}><View ref={attach} testID={props.testID} style={props.style}
        onLayout={hostBounds.onLayout}>
        {props.children}
        {snapshot?.admission?.status === 'allowed' && (snapshot.phase === 'carrying' || snapshot.phase === 'pending') ? <View pointerEvents="none" style={OUTLINE_OVERLAY_STYLE}>
            <TreeDropOutline visual={outlineVisual} style={OUTLINE_FLEX_STYLE} />
        </View> : null}
    </View></ParentTarget.Provider>;
}
