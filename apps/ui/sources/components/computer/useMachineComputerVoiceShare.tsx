import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { resolveComputerAccess, type ComputerSelectedTargetResponseV1 } from '@happier-dev/protocol/computer/v1';

import type { VoiceVisualComputerBinding, VoiceVisualGuidancePresentationResult } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';

import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Text } from '@/components/ui/text/Text';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { useVoiceAttemptControl, VOICE_ATTEMPT_IDLE_TARGET_GLOBAL } from '@/components/voice/attempt/useVoiceAttemptControl';
import { Modal } from '@/modal';
import { createComputerControlClient, subscribeToComputerSourceRetirement, type ComputerActionExecute, type ComputerMachinePersonScope } from '@/sync/domains/computer/computerControlClient';
import { readProductionMachineRpcLocalMachineId } from '@/sync/domains/machines/peer/mediation/rpc/productionRoute';
import { readServerAccountScopeOwnerLifetime, areServerAccountScopesEqual, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { t } from '@/text';
import { desktopHostKind, desktopHostPlatform } from '@/utils/platform/desktopHost';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { readVoiceSharePictureDelivery, getLocalVoiceVisualSessionAddress } from '@/voice/session/voiceSessionStore';
import { readLocalVoicePictureDestination } from '@/voice/local/localVoiceSessionPicture';
import { readVoiceVisualPreferences } from '@/voice/visual/readVoiceVisualPreferences';
import type { VoiceVisualFeatureRegistration } from '@/voice/visual/registerVoiceVisualFeature';
import { resolveComputerRegionWatchMessage } from '@/voice/visual/resolveComputerRegionWatchMessage';

import type { HeldComputerAnnotationProps } from './HeldComputerAnnotation';
import { startComputerRegionWatch, type ComputerScreenPicture } from './computerPicture';
import type { ComputerScreenStreamRequest } from './ComputerScreenStreamScope';

type NativeGuidance = Extract<VoiceVisualGuidancePresentationResult, { ok: true }>;
type GuidancePresentation = Readonly<{
    binding: VoiceVisualComputerBinding;
    pictureId: string;
    state: Readonly<{ handle: NativeGuidance } | { code: string }>;
}>;

function readGuidanceFailureCode(error: unknown): string {
    return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? error.code : 'native_failure';
}

const noSubscription = () => () => {};
const readNoComputerShare = () => null;
const styles = StyleSheet.create(theme => ({
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s8, paddingVertical: theme.space.s8 },
}));

export function useMachineComputerVoiceShare(input: Readonly<{
    feature: Extract<VoiceVisualFeatureRegistration, { available: true }> | null;
    scope: ComputerMachinePersonScope;
    accountLifetime: ServerAccountScopeLifetime;
    selection: ComputerSelectedTargetResponseV1 | null;
    targetTitle?: string | null;
    execute: ComputerActionExecute;
    streamInput?: ComputerScreenStreamRequest;
}>) {
    const { feature, scope, accountLifetime, selection, targetTitle, execute } = input;
    const sourceId = selection?.sourceId;
    const readShare = feature?.readComputerShare ?? readNoComputerShare;
    const binding = React.useSyncExternalStore(feature?.subscribeShare ?? noSubscription, readShare, readShare);
    const active = binding && binding.sourceId === sourceId && binding.source.machineId === scope.machineId
        && areServerAccountScopesEqual(binding.accountScope, accountLifetime.scope) ? binding : null;
    const [editing, setEditing] = React.useState(false);
    const [pending, setPending] = React.useState(false);
    const mount = React.useRef<AbortController | null>(null);
    React.useLayoutEffect(() => {
        const lifetime = new AbortController();
        mount.current = lifetime;
        setPending(false);
        setEditing(false);
        return () => lifetime.abort();
    }, [accountLifetime, feature, sourceId]);

    React.useLayoutEffect(() => {
        setEditing(false);
        setPending(false);
    }, [active]);
    const subscribe = active?.marks.subscribe ?? noSubscription;
    const readMarks = active?.marks.read ?? readNoComputerShare;
    const marks = React.useSyncExternalStore(subscribe, readMarks, readMarks);
    const picture = marks?.picture;
    const guidance = marks?.voice;
    const regionWatch = getLocalVoiceVisualSessionAddress() ? null : feature?.regionWatch;
    const readRegion = () => active && regionWatch ? regionWatch.read(active) : null;
    const region = React.useSyncExternalStore(regionWatch?.subscribe ?? noSubscription, readRegion, readRegion);
    const watchingRegion = region?.status === 'watching';
    const watchStream = active && watchingRegion ? regionWatch?.readStream(active) : null;
    const nativeHere = !!active && desktopHostKind() === 'tauri' && desktopHostPlatform() === 'macos'
        && readProductionMachineRpcLocalMachineId(accountLifetime.scope.serverId) === scope.machineId;
    const nativePicture = React.useMemo(() => {
        let current: ComputerScreenPicture | null = null;
        const listeners = new Set<() => void>();
        return {
            read: () => current,
            available: () => current?.up === true && !!current.nativeGeometry,
            subscribe(listener: () => void) {
                listeners.add(listener);
                return () => { listeners.delete(listener); };
            },
            report(next: ComputerScreenPicture) {
                current = next;
                for (const listener of listeners) listener();
            },
        };
    }, [active]);
    const nativeReady = React.useSyncExternalStore(nativePicture.subscribe, nativePicture.available, nativePicture.available);
    const guidedPictureId = guidance?.marks.length ? picture?.id : null;
    const [presentation, setPresentation] = React.useState<GuidancePresentation | null>(null);
    const currentPresentation = nativeReady && nativeHere && presentation?.binding === active
        && presentation?.pictureId === guidedPictureId ? presentation : null;
    React.useEffect(() => {
        if (!feature || !active || !nativeHere || !nativeReady || !guidedPictureId) return;
        const lifetime = new AbortController();
        const publish = (state: GuidancePresentation['state']) => {
            if (!lifetime.signal.aborted && !active.signal.aborted) {
                setPresentation({ binding: active, pictureId: guidedPictureId, state });
            }
        };
        // Any handle or fallback from the previous geometry belongs to its retired presentation.
        setPresentation(null);
        void (async () => {
            try {
                const { primaryMonitor } = await import('@tauri-apps/api/window');
                const monitor = await primaryMonitor();
                if (lifetime.signal.aborted) return;
                if (!monitor) { publish({ code: 'surface_unavailable' }); return; }
                const shown = await feature.showComputerDesktopGuidance(active, {
                    read: nativePicture.read, subscribe: nativePicture.subscribe,
                    primaryDisplayHeight: monitor.size.height / monitor.scaleFactor,
                }, lifetime.signal);
                if (!shown.ok) { publish({ code: readGuidanceFailureCode(shown.error) }); return; }
                publish({ handle: shown });
                const terminal = await shown.done;
                if (!lifetime.signal.aborted && !active.signal.aborted) {
                    setPresentation(current => current && 'handle' in current.state && current.state.handle === shown
                        ? { ...current, state: { code: terminal.code } } : current);
                }
            } catch (error) {
                publish({ code: readGuidanceFailureCode(error) });
            }
        })();
        return () => lifetime.abort();
    }, [active, feature, guidedPictureId, nativeHere, nativePicture, nativeReady]);
    const nativeState = currentPresentation?.state;
    const nativeHandle = nativeState && 'handle' in nativeState ? nativeState.handle : null;
    const nativeRefusal = nativeState && 'code' in nativeState ? nativeState.code : null;

    async function setGuidanceMode(mode: 'point' | 'draw') {
        if (!nativeHandle || !currentPresentation) return;
        try {
            await nativeHandle.annotate(mode);
        } catch (error) {
            setPresentation(held => held === currentPresentation ? { ...held, state: { code: readGuidanceFailureCode(error) } } : held);
            fireAndForget(nativeHandle.close(), { tag: 'computer.voice.nativeGuidance.close' });
        }
    }

    // The same start serves the button and a spoken "tell me when this changes".
    const startRegionWatch = active && regionWatch && input.streamInput
        ? (continuing?: boolean) => startComputerRegionWatch(regionWatch, active, input.streamInput!, continuing) : null;
    React.useEffect(() => {
        if (active && startRegionWatch) regionWatch?.offer(active, startRegionWatch);
    });
    const onPictureChange = nativeHere ? nativePicture.report : undefined;
    function toggleRegionWatch() {
        const viewer = mount.current?.signal;
        if (!active || !regionWatch || !viewer || viewer.aborted) return;
        if (watchingRegion) feature?.stopWatching(active);
        else startRegionWatch?.();
    }
    function leaveHeldPicture() {
        setEditing(false);
        active?.marks.present(null);
    }
    const regionMessage = resolveComputerRegionWatchMessage(region);
    const target = selection?.selectedTarget;
    const provider = selection?.provider;
    const heldAnnotation: HeldComputerAnnotationProps | undefined = active && marks && picture?.uri && (editing || guidance?.marks.length)
        ? {
            id: picture.id, source: { uri: picture.uri, ...picture.image }, document: marks.person,
            guidance: guidance ?? undefined,
            // The person works on this picture now, so it stays when they took back the last mark.
            onGuidanceChange: next => { setEditing(true); active.marks.update(picture, 'voice', next.marks); },
            onDocumentChange: document => { active.marks.update(picture, 'person', document.marks); },
            onInteract: leaveHeldPicture,
            onPoint: point => { feature?.recordComputerPoint(active, picture.id, point); },
            ...(regionWatch ? { onWatchRegion: toggleRegionWatch, watchingRegion } : {}),
        } : undefined;

    function stopVoiceSharing() {
        if (active) feature?.stopSharing(active);
        setEditing(false);
        setPending(false);
    }

    if (!feature || !sourceId || !target || !provider) return { heldAnnotation, controls: null, stopVoiceSharing, onPictureChange, watchStream };
    const registered = feature;

    async function share(processingDestination: string) {
        const lifetime = mount.current;
        if (!lifetime || lifetime.signal.aborted || !sourceId || !target || !provider) return;
        setPending(true);
        try {
            const sessionAddress = getLocalVoiceVisualSessionAddress();
            const session = sessionAddress && readLocalVoicePictureDestination(sessionAddress);
            const availableAccess = session ? 'see' : resolveComputerAccess(selection?.access ?? selection?.approvalDisplay.access);
            const defaultAccess = readVoiceVisualPreferences(accountLifetime.scope).defaultAccess;
            const pictureDelivery = readVoiceSharePictureDelivery();
            const reviewShare = (access: typeof availableAccess) => registered.reviewComputerShare({
                source: { machineId: scope.machineId, target, provider }, access, processingDestination: session?.title ?? pictureDelivery.destination ?? processingDestination,
                ...(!session && pictureDelivery.destination ? { imageDestination: pictureDelivery.destination } : {}), ...(targetTitle ? { title: targetTitle } : {}),
            }, { sourceId, accountLifetime: readServerAccountScopeOwnerLifetime(accountLifetime), signal: lifetime.signal });
            const review = reviewShare(availableAccess === 'use' ? defaultAccess : availableAccess);
            const disclosure = review.disclosure;
            const sourceTitle = targetTitle || t('computerUse.presentation.tabFallback');
            const agent = disclosure.processingDestination;
            const display = t('computerUse.picker.wholeDisplayBody', { display: sourceTitle });
            // "See only" is where sharing starts; the person can also let Voice click and type here.
            const offersUse = availableAccess === 'use' && disclosure.access === 'see';
            const title = t('computerUse.picker.voiceShareTitle', { source: sourceTitle });
            const use = t('computerUse.picker.voiceShareUse');
            const received = session ? t(session.acceptsPictures ? 'computerUse.picker.voiceShareScreenshots'
                : 'common.imageInputUnsupported', { agent })
                : pictureDelivery.seesPictures ? t(offersUse ? 'computerUse.picker.voiceShareScreenshots'
                : disclosure.access === 'see' ? 'computerUse.picker.accessSeeHint' : 'computerUse.picker.accessUseHint', { agent })
                : [t('computerUse.picker.voiceShareTextOnly', { agent }), ...(disclosure.access === 'use' ? [use] : [])].join(' ');
            const body = [received, ...(disclosure.mayIncludeNotifications ? [display] : [])].join('\n\n');
            const dialog = { signal: lifetime.signal, confirmText: t('computerUse.picker.share') };
            const { confirmed, checked } = offersUse
                ? await Modal.confirm(title, body, { ...dialog, toggle: { label: t('computerUse.picker.accessValue'), description: use } })
                : { confirmed: await Modal.confirm(title, body, dialog), checked: false };
            if (!confirmed) return;
            // Without this answer the share still works; the Machine then asks at Voice's first use.
            if (selection && !selection.consentGranted) {
                const consent = await createComputerControlClient(scope, execute, accountLifetime).consentToTarget(target, availableAccess);
                if (lifetime.signal.aborted || (consent.ok && consent.value.sourceId !== sourceId)) return;
            }
            const next = await (checked ? reviewShare('use') : review).share();
            if (!('marks' in next) || next.signal.aborted) return;
            subscribeToComputerSourceRetirement({ ...scope, serverId: accountLifetime.scope.serverId }, next.sourceId, next.signal, next.release);
        } finally {
            if (!lifetime.signal.aborted) setPending(false);
        }
    }

    async function annotate() {
        if (!active || active.signal.aborted) return;
        if (picture?.uri) { setEditing(true); return; }
        const paneSignal = mount.current?.signal;
        if (!paneSignal || paneSignal.aborted) return;
        setPending(true);
        try {
            const answer = await execute('computer.capture', { ...active.source, sourceId: active.sourceId }, {
                surface: 'ui', authority: 'present_user', runtimeAccountId: accountLifetime.scope.accountId,
                expectedAccountId: accountLifetime.scope.accountId, serverId: accountLifetime.scope.serverId, signal: active.signal,
            });
            if (active.signal.aborted) return;
            const presented = registered.presentComputerCapture(active, answer);
            if (paneSignal.aborted) return;
            if (presented.ok && active.marks.read()?.picture.uri) setEditing(true);
            else Modal.alert(t('computerUse.presentation.screenUnavailableTitle', { machine: targetTitle ?? scope.machineId }),
                t('computerUse.presentation.screenUnavailableBody'));
        } finally {
            if (!active.signal.aborted && !paneSignal.aborted) setPending(false);
        }
    }

    return {
        heldAnnotation, stopVoiceSharing, onPictureChange, watchStream,
        controls: <View style={styles.actions}>
            {active ? <>
                {nativeHandle ? <>
                    <RoundButton size="small" display="secondary" testID="computer-voice-guidance-point"
                        title={t('voicePresence.nativeGuidance.point')} onPress={() => void setGuidanceMode('point')} />
                    <RoundButton size="small" display="secondary" testID="computer-voice-guidance-draw"
                        title={t('files.annotate.tools.freehand')} onPress={() => void setGuidanceMode('draw')} />
                </> : null}
                {guidedPictureId && (!nativeHere || !nativeReady || nativeRefusal) ? <SurfaceStateCard
                    kind="unavailable" size="line" testID="computer-voice-guidance-fallback"
                    title={t(nativeHere ? 'voicePresence.nativeGuidance.viewerFallback' : 'voicePresence.nativeGuidance.localMacOnly')}
                    diagnosticCode={nativeRefusal} /> : null}
                <RoundButton size="small" display="secondary" testID="computer-voice-mark" disabled={pending}
                    title={t(editing ? 'common.done' : 'files.annotate.annotate')} onPress={() => {
                        if (editing) setEditing(false);
                        else fireAndForget(annotate(), { tag: 'computer.voice.annotate', logError: false });
                    }} />
                {watchingRegion && !heldAnnotation ? <RoundButton size="small" display="secondary" testID="computer-voice-watch-stop"
                    title={t('voicePresence.heldPicture.stopWatch')} onPress={toggleRegionWatch} /> : null}
                <RoundButton size="small" display="secondary" testID="computer-voice-stop"
                    title={t('voicePresence.stopSharing')} onPress={stopVoiceSharing} />
            </> : <ShareWithVoice disabled={pending} onShare={share} />}
            {active && regionMessage ? <Text variant="meta" testID="computer-voice-watch-result">{regionMessage}</Text> : null}
        </View>,
    };
}

function ShareWithVoice({ disabled, onShare }: Readonly<{
    disabled: boolean; onShare(destination: string): Promise<void>;
}>) {
    const { serviceTitle } = useVoiceAttemptControl(VOICE_ATTEMPT_IDLE_TARGET_GLOBAL);
    return <RoundButton size="small" display="secondary" testID="computer-voice-share"
        title={t('voicePresence.share')} disabled={disabled || !serviceTitle}
        onPress={() => { if (serviceTitle) fireAndForget(onShare(serviceTitle), { tag: 'computer.voice.share', logError: false }); }} />;
}
