import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { BrowserRecordingCapsule } from '@/components/browser/recording/BrowserRecordingCapsule';
import { PoliteAccessibilityStatus } from '@/components/ui/accessibility/PoliteAccessibilityStatus';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { machinePageHref } from '@/components/settings/machines/collection/machineCollectionModel';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { FieldTextInput } from '@/components/ui/forms/FieldTextInput';
import { Text } from '@/components/ui/text/Text';
import { Modal } from '@/modal';
import { randomUUID } from '@/platform/randomUUID';
import { listRegisteredManagedBrowserViews, subscribeRegisteredBrowserViews } from '@/sync/domains/browser/actions/runtimeControlRegistry';
import { formatBrowserDisplayUrl, selectBrowserViewDisplayHost } from '@/sync/domains/browser/shell';
import { isRunningComputerRecording } from '@/sync/domains/computer/computerRecording';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { useStorage } from '@/sync/domains/state/storage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { useMachineListForServerSelection } from '@/sync/store/hooks';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import {
    readVoiceSharePictureDelivery, getGlobalVoiceVisualAttemptId, getLocalVoiceVisualSessionAddress, getRegisteredVoiceVisualFeature, subscribeToVoiceSessionSnapshot,
} from '@/voice/session/voiceSessionStore';
import { readVoiceVisualPreferences } from '@/voice/visual/readVoiceVisualPreferences';
import type { VoiceVisualAccess, VoiceVisualFeatureRegistration, VoiceVisualSelection } from '@/voice/visual/registerVoiceVisualFeature';
import { useSharedBrowserView } from '@/voice/visual/sharedBrowserView';
import { resolveVoiceRunWatchMessage } from '@/voice/visual/resolveVoiceRunWatchMessage';
import { resolveComputerRegionWatchMessage } from '@/voice/visual/resolveComputerRegionWatchMessage';
import { resolveVoiceBrowserWatchMessage } from '@/voice/visual/resolveVoiceBrowserWatchMessage';
import { readLocalVoicePictureDestination } from '@/voice/local/localVoiceSessionPicture';

type Feature = Extract<VoiceVisualFeatureRegistration, { available: true }>;
type Choice = Readonly<{ item: DropdownMenuItem; share(): Promise<void> }>;
const readNoComputerShare = () => null;
const noSubscription = () => () => {};
const EMPTY_CHOICES: ReadonlyMap<string, Choice> = new Map();
const execute = createFrontDoorActionExecute();
const styles = StyleSheet.create(theme => ({
    column: { gap: theme.space.s8 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s8 },
    shared: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: theme.space.s8 },
    page: { flexDirection: 'row', flexShrink: 1, gap: theme.space.s4 },
    pageName: { flexShrink: 1 },
}));

type VisualControlsProps = Readonly<{ canUseBrowserTools: boolean; processor: string;
    /** Given while Voice works and nothing beside this stops that. */
    onStop?(): void }>;
const selectMachines = (machines: readonly Machine[]) => machines;

export function VoiceVisualControls({ canUseBrowserTools, processor, onStop }: VisualControlsProps) {
    const scope = useStorage(state => state.profileScope);
    const readAttempt = () => getGlobalVoiceVisualAttemptId(scope ?? null);
    const attemptId = React.useSyncExternalStore(subscribeToVoiceSessionSnapshot, readAttempt, readAttempt);
    return attemptId ? <AttemptVisualControls key={attemptId} attemptId={attemptId} scope={scope ?? null}
        canUseBrowserTools={canUseBrowserTools} processor={processor} onStop={onStop} /> : null;
}

function AttemptVisualControls({ attemptId, scope, canUseBrowserTools, processor, onStop }: VisualControlsProps & Readonly<{ attemptId: string; scope: Parameters<typeof readVoiceVisualPreferences>[0] | null }>) {
    const [mounted, setMounted] = React.useState<{ feature: Feature; signal: AbortSignal } | null>(null);
    React.useEffect(() => {
        const registration = getRegisteredVoiceVisualFeature(attemptId);
        if (!registration) return;
        const mount = new AbortController();
        fireAndForget(registration.then(feature => {
            if (feature?.available && !mount.signal.aborted) setMounted({ feature, signal: mount.signal });
        }), { tag: 'VoiceBrowser.register' });
        return () => mount.abort();
    }, [attemptId]);
    const readShare = mounted?.feature.readComputerShare ?? readNoComputerShare;
    const computerShare = React.useSyncExternalStore(
        mounted?.feature.subscribeShare ?? noSubscription, readShare, readShare,
    );
    const readComputerResult = () => computerShare ? mounted?.feature.readComputerControlResult(computerShare) ?? null : null;
    const controlResult = React.useSyncExternalStore(
        mounted?.feature.subscribeComputerControlResult ?? noSubscription, readComputerResult, readComputerResult,
    );
    const readRecording = () => mounted?.feature.readComputerRecording() ?? null;
    const recording = React.useSyncExternalStore(
        mounted?.feature.subscribeComputerControlResult ?? noSubscription, readRecording, readRecording,
    );
    const regionWatch = mounted?.feature.regionWatch;
    const readRegion = () => computerShare ? regionWatch?.read(computerShare) ?? null : null;
    const region = React.useSyncExternalStore(regionWatch?.subscribe ?? noSubscription, readRegion, readRegion);
    if (computerShare) {
        const name = computerShare.title ?? t('computerUse.presentation.tabFallback');
        const status = t('computerUse.request.shared', { target: name });
        const controlStatus = !controlResult ? null
            : !controlResult.ok ? resolveActionExecutionFailureMessage(
                controlResult.actionFailure ?? { ok: false, errorCode: controlResult.code }, t('common.requestFailed'),
            )
            : controlResult.value.status === 'interrupted'
                ? (controlResult.value.completion === 'unknown' ? t('computerUse.presentation.inputUnknown')
                    : t('computerUse.strip.pausedDetail', { target: controlResult.value.targetLabel ?? t('computerUse.presentation.tabFallback') }))
                : controlResult.value.status === 'failed'
                    ? resolveActionExecutionFailureMessage({ ok: false, errorCode: controlResult.value.code }, t('common.requestFailed'))
                    : controlResult.value.status === 'target_selection_required' ? t('computerUse.request.choose') : null;
        const watchStatus = resolveComputerRegionWatchMessage(region)
            || (region?.status === 'watching' ? t('voicePresence.heldPicture.watching') : '');
        return <View style={styles.column}>
            <View style={styles.shared}>
                <SharedName name={name} access={computerShare.access} testID="voice-glance-computer-shared" />
                {recording && recording.sourceId === computerShare.sourceId && isRunningComputerRecording(recording)
                    ? <BrowserRecordingCapsule recording={recording} testID="voice-glance-computer-recording"
                        onStop={() => fireAndForget(mounted!.feature.stopComputerRecording(computerShare, recording), { tag: 'VoiceComputer.recording.stop' })} />
                    : null}
            </View>
            {controlStatus && <Text variant="meta">{controlStatus}</Text>}
            {watchStatus ? <Text variant="meta">{watchStatus}</Text> : null}
            <PoliteAccessibilityStatus statusTestID="voice-computer-share-announcement"
                transitionKey={controlStatus ?? 'computer-shared'} announcement={controlStatus ?? status} />
            {onStop && mounted?.feature.canStopSharedWork() && <RoundButton size="small" display="secondary"
                testID="voice-glance-computer-stop-work" title={t('common.stop')} onPress={onStop} />}
            <View style={styles.row}>
                <RoundButton size="small" display="secondary" testID="voice-glance-computer-stop"
                    title={t('computerUse.picker.stopSharing')} onPress={() => mounted?.feature.stopSharing(computerShare)} />
                {region?.status === 'watching' && <RoundButton size="small" display="secondary" testID="voice-glance-computer-stop-watch"
                    title={t('voicePresence.heldPicture.stopWatch')} onPress={() => mounted?.feature.stopWatching(computerShare)} />}
            </View>
        </View>;
    }
    if (!mounted) return null;
    const summonShare = scope ? readVoiceVisualPreferences(scope).summonShare : 'none';
    if (summonShare === 'front_window' || summonShare === 'whole_display') {
        return <ComputerSummon serverId={scope?.serverId ?? null} />;
    }
    return canUseBrowserTools || getLocalVoiceVisualSessionAddress()
        ? <BrowserSharing {...mounted} attemptId={attemptId} processor={processor} canUseBrowserTools={canUseBrowserTools} /> : null;
}

/** Global Voice hands Computer selection to the Machine page's existing picker and share disclosure. */
function ComputerSummon({ serverId }: Readonly<{ serverId: string | null }>) {
    const router = useRouter();
    const machines = useMachineListForServerSelection(serverId, selectMachines);
    const [open, setOpen] = React.useState(true);
    const rows = machines.map(machine => ({
        id: machine.id,
        title: machine.metadata?.host?.trim() || machine.id,
    }));
    return <DropdownMenu
        testID="voice-computer-summon-picker"
        open={open}
        onOpenChange={setOpen}
        matchTriggerWidth={false}
        items={rows}
        emptyLabel={t('accountPopover.noMachines')}
        onSelect={machineId => {
            if (!serverId || !machines.some(machine => machine.id === machineId)) return;
            setOpen(false);
            const href = machinePageHref({ door: 'rail', target: { machineId, serverId }, page: 'computer' });
            router.push(`${href}${href.includes('?') ? '&' : '?'}voiceSummon=1` as never);
        }}
        trigger={({ toggle }) => <RoundButton size="small" display="secondary"
            title={t('computerUse.picker.titleMachine')} onPress={toggle} />}
    />;
}

function BrowserSharing({ feature, signal, attemptId, processor, canUseBrowserTools }: Readonly<{
    feature: Feature; signal: AbortSignal; attemptId: string; processor: string; canUseBrowserTools: boolean;
}>) {
    const [selection, setSelection] = React.useState(() => feature.readVoiceVisualSelection(attemptId));
    const [choices, setChoices] = React.useState<ReadonlyMap<string, Choice>>(EMPTY_CHOICES);
    const [open, setOpen] = React.useState(false);
    const [sharing, setSharing] = React.useState(false);
    const [shareUnavailable, setShareUnavailable] = React.useState(false);
    React.useEffect(() => {
        if (!selection) return;
        const clear = () => setSelection(current => current === selection ? null : current);
        if (selection.signal.aborted) clear();
        else selection.signal.addEventListener('abort', clear, { once: true });
        return () => selection.signal.removeEventListener('abort', clear);
    }, [selection]);

    const listChoices = React.useCallback(() => {
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime) {
            setChoices(EMPTY_CHOICES);
            return;
        }
        const sessionAddress = getLocalVoiceVisualSessionAddress();
        const session = sessionAddress && readLocalVoicePictureDestination(sessionAddress);
        const preferred = session ? 'see' : readVoiceVisualPreferences(accountLifetime.scope).defaultAccess;
        const nextChoices = new Map<string, Choice>();
        for (const { row, read, machineId } of listRegisteredManagedBrowserViews(accountLifetime.scope)) {
            const address = row.url ? formatBrowserDisplayUrl(row.url) : '';
            const title = row.title || address || t('computerUse.presentation.sourceBrowser');
            nextChoices.set(row.key, {
                item: { id: row.key, title, ...(row.title && address ? { subtitle: address } : {}) },
                async share() {
                    const pictureDelivery = readVoiceSharePictureDelivery();
                    const picker = feature.mountVoiceBrowserPicker({
                        accountLifetime, machineId, processingDestination: session?.title ?? pictureDelivery.destination ?? processor,
                        ...(!session && pictureDelivery.destination ? { imageDestination: pictureDelivery.destination } : {}),
                        listViews: () => [row], readView: read,
                    }, signal);
                    if (!picker) return;
                    const review = picker.disclose({ key: row.key, access: preferred });
                    if (!review) {
                        setShareUnavailable(true);
                        return;
                    }
                    setSharing(true);
                    try {
                        // The same question as sharing a window: it starts with looking, and the person can also let Voice use the tab.
                        const question = t('computerUse.picker.voiceShareTitle', { source: title });
                        const destination = review.disclosure.processingDestination;
                        const details = session
                            ? t(session.acceptsPictures ? 'computerUse.picker.voiceShareScreenshots' : 'common.imageInputUnsupported', { agent: destination })
                            : pictureDelivery.seesPictures ? t('voicePresence.browser.shareDetails', { processor: destination })
                            : t('computerUse.picker.voiceShareTextOnly', { agent: destination });
                        const use = t('computerUse.picker.voiceShareUse');
                        const dialog = { signal, confirmText: t('voicePresence.browser.chooseTab') };
                        const { confirmed, checked } = session
                            ? { confirmed: await Modal.confirm(question, details, dialog), checked: false }
                            : preferred === 'see'
                            ? await Modal.confirm(question, details, { ...dialog, toggle: { label: sharedAccessLabel('use'), description: use } })
                            : { confirmed: await Modal.confirm(question, `${details}\n\n${use}`, dialog), checked: false };
                        if (signal.aborted || !confirmed) return;
                        if ((checked ? picker.disclose({ key: row.key, access: 'use' }) : review)?.share()) setSelection(feature.readVoiceVisualSelection(attemptId));
                        else setShareUnavailable(true);
                    } finally {
                        picker.cancelDisclosure();
                        if (!signal.aborted) setSharing(false);
                    }
                },
            });
        }
        setChoices(nextChoices);
    }, [attemptId, feature, processor, signal]);
    const openPicker = React.useCallback((next: boolean) => {
        setOpen(next);
        if (!next) return;
        setShareUnavailable(false);
        listChoices();
    }, [listChoices]);
    // A tab that opens or moves on while the person looks at the list shows up in it.
    React.useEffect(() => open ? subscribeRegisteredBrowserViews(listChoices) : undefined, [open, listChoices]);

    const stagedSummon = React.useRef(false);
    React.useEffect(() => {
        if (stagedSummon.current) return;
        stagedSummon.current = true;
        const home = captureActiveServerAccountScopeLifetime();
        if (!feature.readVoiceVisualSelection(attemptId) && home
            && readVoiceVisualPreferences(home.scope).summonShare === 'active_browser_tab') {
            openPicker(true);
        }
    }, [attemptId, feature, openPicker]);

    const runWatchState = React.useSyncExternalStore(feature.runWatch.subscribe, feature.runWatch.read, feature.runWatch.read);
    const runWatchMessage = resolveVoiceRunWatchMessage(runWatchState);
    return <View style={styles.column}>
        {runWatchMessage ? <Text variant="meta" testID="voice-run-watch-result">{runWatchMessage}</Text> : null}
        {selection && <SharedPage selection={selection} />}
        <View style={styles.row}>
            <DropdownMenu
                testID="voice-browser-picker"
                open={open}
                onOpenChange={openPicker}
                // The chooser hangs from a small button: it takes its rows' width, not the button's.
                matchTriggerWidth={false}
                items={Array.from(choices.values(), choice => choice.item)}
                emptyLabel={t('voicePresence.browser.noTabs')}
                onSelect={id => {
                    const choice = choices.get(id);
                    setChoices(EMPTY_CHOICES);
                    if (choice) fireAndForget(choice.share(), { tag: 'VoiceBrowser.share' });
                }}
                trigger={({ toggle }) => <RoundButton size="small" display="secondary" disabled={sharing}
                    // Beside a shared tab it chooses another one, or lets Voice use this one too.
                    title={t(selection ? 'voicePresence.browser.changeShare' : 'voicePresence.browser.chooseTab')} onPress={toggle} />}
            />
            {selection && <RoundButton size="small" display="secondary"
                title={t('computerUse.picker.stopSharing')} onPress={() => feature.stopSharing(selection)} />}
        </View>
        {shareUnavailable && <Text variant="meta">{t('voicePresence.browser.shareUnavailable')}</Text>}
        {selection && canUseBrowserTools && <BrowserConditionWatch key={JSON.stringify([selection.target, selection.access])}
            feature={feature} selection={selection} />}
    </View>;
}

/** The page the shared tab shows now. */
function SharedPage({ selection }: Readonly<{ selection: VoiceVisualSelection }>) {
    const view = useSharedBrowserView(selection);
    const name = view?.title?.trim()
        || view && formatBrowserDisplayUrl(view.currentUrl, { displayHost: selectBrowserViewDisplayHost(view) })
        || t('computerUse.presentation.sourceBrowser');
    return <SharedName name={name} access={selection.access} testID="voice-browser-shared-page" />;
}

/** What is shared and what Voice may do there. A long name gives way, so the second stays readable. */
function SharedName({ name, access, testID }: Readonly<{ name: string; access: VoiceVisualAccess; testID: string }>) {
    return <View style={styles.page}>
        <Text variant="meta" numberOfLines={1} style={styles.pageName} testID={testID}>{name}</Text>
        <Text variant="meta">{`· ${sharedAccessLabel(access)}`}</Text>
    </View>;
}

function sharedAccessLabel(access: VoiceVisualAccess): string {
    return t(access === 'see' ? 'computerUse.picker.accessSee' : 'computerUse.picker.accessValue');
}

function BrowserConditionWatch({ feature, selection }: Readonly<{
    feature: Feature; selection: VoiceVisualSelection;
}>) {
    const [editing, setEditing] = React.useState(false);
    const [locator, setLocator] = React.useState('');
    const [seconds, setSeconds] = React.useState('');
    const watch = feature.browserWatch;
    const read = () => watch.read(selection);
    const state = React.useSyncExternalStore(watch.subscribe, read, read);
    const timeoutMs = Number(seconds) * 1000;
    const locatorValue = locator.trim();
    const message = resolveVoiceBrowserWatchMessage(state);
    const watching = state?.status === 'watching' || (state?.status === 'changed' && 'continuing' in state && state.continuing);
    return <View style={styles.column}>
        {watching ? <RoundButton size="small" display="secondary"
            testID="voice-glance-browser-stop-watch" title={t('voicePresence.browser.stopWatch')} onPress={() => feature.stopWatching(selection)} />
            : editing ? <>
                <FieldTextInput value={locator} onChangeText={setLocator} autoCapitalize="none" monospace
                    accessibilityLabel={t('voicePresence.browser.selector')} placeholder={t('voicePresence.browser.selector')} />
                <FieldTextInput value={seconds} onChangeText={setSeconds} inputMode="decimal"
                    accessibilityLabel={t('voicePresence.browser.waitSeconds')} placeholder={t('voicePresence.browser.waitSeconds')} />
                <RoundButton size="small" display="secondary" title={t('voicePresence.browser.watch')}
                    disabled={!locatorValue || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0}
                    onPress={() => {
                        setEditing(false);
                        watch.start(selection, { payload: { locator: locatorValue }, timeoutMs }, randomUUID(), execute);
                    }} />
            </> : <View style={styles.row}><RoundButton size="small" display="secondary"
                title={t('voicePresence.browser.watch')} onPress={() => setEditing(true)} /></View>}
        {message ? <Text variant="meta">{message}</Text> : null}
        <PoliteAccessibilityStatus statusTestID="voice-browser-watch-announcement"
            transitionKey={message || state?.status || 'idle'} announcement={watch.readSpoken() ? '' : message} />
    </View>;
}
