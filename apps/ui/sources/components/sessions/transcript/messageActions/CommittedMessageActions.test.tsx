import * as React from 'react';
import { act } from 'react-test-renderer';
import { findGestureByKind, type TestGestureChain } from '@/dev/testkit/mocks/gestureHandler';
import type { RowActionHoverHost } from './rowActionRevealHost';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserTextMessage, AgentTextMessage } from '@happier-dev/session-core/messages';
import type { TranscriptForkCommon } from '../transcriptSessionCommon';
import type { PluginProjectionEntry } from '@/agents/backendCatalog/daemonContributionRegistryProjectionAdapters';
import type { PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
const platformState = vi.hoisted(() => ({ os: 'ios' as 'ios' | 'android' | 'web' }));
vi.mock('react-native-gesture-handler', async () => (await import('@/dev/testkit/mocks/gestureHandler')).createGestureHandlerMock());
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn(async () => true) }));
vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({ Platform: { get OS() { return platformState.os; }, select: (values: Record<string, unknown>) => values[platformState.os] ?? values.default ?? values.web } });
});
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('@/text', async () => (await import('@/dev/testkit/mocks/text')).createTextModuleMock());
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock().module);
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);
// Home fixtures can reach React Native too: configure its native boundary before importing them.
const { createHomeGovernanceHarness, installHomeGovernanceBoundaries } = await import('@/dev/testkit/harness/homeGovernanceHarness');
const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
// Load consumers after the canonical native and HTTP boundaries are configured.
const { View } = await import('react-native');
const { renderScreen, standardCleanup, createSessionFixture, createTestSessionTranscriptSource, wrapWithSessionTranscriptSource, waitForTestEvent, createHydratedPlainMachineFixture } = await import('@/dev/testkit');
const { TranscriptMessageSelectionProvider } = await import('../messageSelection/TranscriptMessageSelectionContext');
const { ContextMenu } = await import('@/components/ui/forms/dropdown/ContextMenu');
const { settingsDefaults } = await import('@/sync/domains/settings/settings');
const { getStorage } = await import('@/sync/domains/state/storageStore');
const featuresClient = await import('@/sync/api/capabilities/serverFeaturesClient');
const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
const { CommittedMessageActions } = await import('./CommittedMessageActions');
const { AppSessionTranscriptSourceProvider } = await import('../source/appSessionTranscriptSource');
const { MessageQuickReactionPopover } = await import('../reactions/MessageReactionPopovers');
const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
const { TokenStorage } = await import('@/auth/storage/tokenStorage');
const { createPluginMessageActionHost, PluginMessageActionHostProvider } = await import('./PluginMessageActions');
const { resolveSelectableMessageText } = await import('../messageSelection/resolveSelectableMessageText');
const { EMPTY_PLUGIN_UI_PROJECTION } = await import('@/sync/domains/plugins/ui/projection');
const { createPluginUiTranslationRuntime, PluginUiTranslationRuntimeProvider } = await import('@/sync/domains/plugins/ui/i18n');
const { commitPreferredLanguage, getPreferredLanguage } = await import('@/text/preferredLanguage');
let serverId = '';
let credentials: AuthCredentials | null = null;
/** A coarse-pointer browser opens a message by tap; a fine pointer reveals it by hover (null). */
let webTouchRevealKey: string | null = null;
let activeFeatureSubscriptions = 0;
let restoreFeatureSubscriptionObservation = () => {};
beforeEach(async () => {
    platformState.os = 'ios';
    webTouchRevealKey = null;
    const { closeTranscriptRowTouchActions } = await import('./transcriptRowTouchReveal');
    closeTranscriptRowTouchActions();
    bodyRenders = 0;
    await home.reset();
    serverId = await home.addHome({ serverUrl: 'https://committed-actions.test', name: 'Action test', accountId: 'account-a' });
    credentials = await TokenStorage.getCredentialsForServerUrl('https://committed-actions.test');
    getStorage().setState({ profileScope: { serverId, accountId: 'account-a' }, settings: settingsDefaults, machineListByServerId: {} });
    const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
    getStorage().getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ experiments: true,
        featureToggles: { automations: true, workflows: true, voice: true },
        voice: { ...settingsDefaults.voice, providerId: 'local_conversation' },
    }, settingsDefaults));
    const features = createRootLayoutFeaturesResponse({ features: { voice: { enabled: true } } });
    home.answer(serverId, '/v1/features', { body: features });
    home.answer(serverId, '/v1/features/authenticated', { body: features });
    await featuresClient.getServerFeaturesSnapshot({ serverId, force: true });
    activeFeatureSubscriptions = 0;
    const subscribe = featuresClient.subscribeServerFeaturesSnapshot;
    // Observe the real feature-store lifetime without replacing its decision or subscriber.
    const observation = vi.spyOn(featuresClient, 'subscribeServerFeaturesSnapshot').mockImplementation((listener) => {
        activeFeatureSubscriptions += 1;
        const dispose = subscribe(listener);
        return () => { activeFeatureSubscriptions -= 1; dispose(); };
    });
    restoreFeatureSubscriptionObservation = () => observation.mockRestore();
});
afterEach(() => { standardCleanup(); restoreFeatureSubscriptionObservation(); });

const forkCommon: TranscriptForkCommon = {
    sessionReplayEnabled: true, sessionReplayMaxSeedChars: 1000, sessionReplayStrategy: 'recent_messages', sessionReplaySummaryRunnerV1: null,
    executionRunsEnabled: false, agentSwitchingEnabled: false,
    sessionForkSupportSource: { metadata: null },
};
const noop = () => {};
let nextBodyId = 0;
let bodyRenders = 0;

let linkPresses = 0;

function MessageBody(props: Readonly<{ row: React.ReactNode }>) {
    bodyRenders += 1;
    const [identity] = React.useState(() => String(++nextBodyId));
    return <View accessibilityLabel={identity} testID="committed-message-body">
        <View testID="message-text" />
        {/* A link, as React Native's pressable Text is: it claims the touch responder and presses on release. */}
        <View testID="message-link" onStartShouldSetResponder={() => true} onResponderRelease={() => { linkPresses += 1; }} />
        {props.row}
    </View>;
}

type TestNode = { props: Record<string, any>; parent: TestNode | null; type: unknown };

/**
 * A finger tap as iOS/Android deliver it (the platform boundary): React Native's responder goes to the deepest
 * view that claims it on touch start, bubbling up, and receives the release; every enabled gesture-handler Tap
 * on a detector around the touched view also recognises the tap.
 */
async function nativeTap(target: TestNode) {
    const asked = new Set<unknown>();
    const path: TestNode[] = [];
    for (let node: TestNode | null = target; node; node = node.parent) path.push(node);
    await act(async () => {
        // Capture runs from the root down before the bubble from the touched view up; either may claim.
        let claimed = false;
        for (const node of [...path].reverse()) {
            const capture = node.props?.onStartShouldSetResponderCapture;
            if (typeof capture !== 'function' || asked.has(capture)) continue;
            asked.add(capture);
            if (capture()) { node.props.onResponderGrant?.(); node.props.onResponderRelease?.(); claimed = true; break; }
        }
        for (let node: TestNode | null = claimed ? null : target; node; node = node.parent) {
            const claim = node.props?.onStartShouldSetResponder;
            if (typeof claim !== 'function' || asked.has(claim)) continue;
            asked.add(claim);
            if (claim()) { node.props.onResponderGrant?.(); node.props.onResponderRelease?.(); break; }
        }
        for (let node: TestNode | null = target; node; node = node.parent) {
            if (node.type !== 'GestureDetector') continue;
            const tap = findGestureByKind(node.props.gesture as TestGestureChain, 'tap');
            if (tap?.__config.enabled !== false) tap?.__handlers.onEnd?.({}, true);
        }
    });
}

function element(kind: 'user-text' | 'agent-text', overrides: Partial<typeof settingsDefaults> = {}, structured = false, id = 'm1', pinned = false, text = 'Useful prompt', unsupported = false, thinking = false, hoverProps?: RowActionHoverHost['hoverProps'], openDiscussionSource?: React.ComponentProps<typeof CommittedMessageActions>['openDiscussionSource'], committedMessageId = id, showActions = true, realID?: string, liveSource = false) {
    const message: UserTextMessage | AgentTextMessage = { kind, id, localId: id, text, createdAt: 1, seq: 5, transcriptBlockIndex: 0,
        ...(realID ? { realID } : {}),
        ...(kind === 'agent-text' ? { isThinking: thinking } : {}),
        messageActionReference: { v: 1, sessionId: 's1', messageId: committedMessageId, observedRevision: 'r1' } };
    const content = <InjectedAuthProvider credentials={credentials}><TranscriptMessageSelectionProvider sessionId="s1" eligibleMessageIdsInOrder={[id]}>
        <CommittedMessageActions message={message} sessionId="s1" serverId={serverId}
            selectableText={resolveSelectableMessageText({ message, isStructuredOnly: structured, hasAttachmentBlockToStrip: true })}
            copyText={message.text} isStructuredOnly={structured} hasUnsupportedContent={unsupported}
            canFork forkCommon={forkCommon} isForkAllowed={() => true}
            settings={{ ...settingsDefaults, ...overrides, workspacePath: null, debugInformationEnabled: false }}
            rollbackAction={{ target: { type: 'before_user_message', userMessageSeq: 5 }, restoredDraftText: message.text }}
            onToggleMessagePin={noop} messagePins={pinned ? [{ version: 1, sessionId: 's1', seq: 5, transcriptBlockIndex: 0,
                routeMessageId: `local:${id}`, role: kind === 'user-text' ? 'user' : 'assistant', pinnedAtMs: 1, label: null }] : []}
            showActions={showActions} showPinAction timestampText={null} invertTimestampAndActions={false}
            onActionsFocus={noop} onActionsBlur={noop} hoverProps={hoverProps} openDiscussionSource={openDiscussionSource}
            touchRevealKey={platformState.os === 'web' ? webTouchRevealKey : id}>
            {(row) => <MessageBody row={row} />}
        </CommittedMessageActions>
    </TranscriptMessageSelectionProvider></InjectedAuthProvider>;
    return liveSource ? <AppSessionTranscriptSourceProvider sessionId="s1" serverId={serverId}>{content}</AppSessionTranscriptSourceProvider>
        : wrapWithSessionTranscriptSource(content, createTestSessionTranscriptSource({ sessionId: 's1', serverId }));
}

/**
 * The Machine a plugin Action's host reports. A row lists a client-presented plugin Action only for a Machine the
 * person can manage (dce295267c5: Session identity alone does not admit Actions), so the Machine must be in the store.
 */
function seedHostMachine(machineId = 'machine-1') {
    getStorage().setState({ machineListByServerId: { [serverId]: [createHydratedPlainMachineFixture({ id: machineId, accountId: 'account-a' })] } });
}

type Screen = Awaited<ReturnType<typeof renderScreen>>;
type MenuItem = { id: string; testID?: string; disabled?: boolean; subtitle?: string };
/** The row's ⋯ menu (closed or open): the host's overflow actions, then plugin Actions. */
function overflow(screen: Screen) {
    return screen.findAll((node) => node.props?.testID === 'plugin-message-actions-overflow-menu' && Array.isArray(node.props.items))[0] ?? null;
}
const overflowItems = (screen: Screen): MenuItem[] => overflow(screen)?.props.items ?? [];
/** An action the revealed row offers: its row button, or its row under ⋯. */
function offered(screen: Screen, testID: string) {
    return screen.findHostByTestId(testID) ?? overflowItems(screen).find((item) => item.testID === testID) ?? null;
}

describe('Committed row and native menu availability', () => {
    it('offers the same reaction action on the row and through native hold only for supported server messages', async () => {
        const row = (realID?: string) => element('user-text', {}, false, 'reactable', false, 'Answer', false, false,
            undefined, undefined, 'reactable', true, realID, true);
        const screen = await renderScreen(row('committed-on-home'));
        const reactionId = 'transcript-message-react:reactable';
        expect(offered(screen, reactionId)).toBeNull();
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { reactions: { enabled: true } } } });
        home.answer(serverId, '/v1/features', { body: features });
        home.answer(serverId, '/v1/features/authenticated', { body: features });
        await act(async () => { await featuresClient.getServerFeaturesSnapshot({ serverId, force: true }); });
        expect(offered(screen, reactionId)).not.toBeNull();
        const hold = findGestureByKind(screen.findAllByType('GestureDetector')[0].props.gesture, 'longPress');
        await act(async () => { hold?.__handlers.onStart?.(); });
        const menu = screen.findByType(ContextMenu);
        expect(menu.props.items).toContainEqual(expect.objectContaining({ id: 'react', testID: reactionId }));
        await act(async () => { menu.props.onSelect('react'); });
        expect(screen.findByType(MessageQuickReactionPopover).props.testID).toBe('session-message-quick-react:committed-on-home');
        await screen.update(row());
        expect(offered(screen, reactionId)).toBeNull();
        expect(screen.findAllByType(MessageQuickReactionPopover)).toEqual([]);
    });

    it('keeps the most-used actions in the row, one glyph control each, and the rest under one ⋯ (owner 04/05)', async () => {
        const { MessageActionIconButton } = await import('./MessageActionIconButton');
        const ownerMetadata = { ...createSessionFixture().metadata!, work: { memoryEnabled: true } };
        const { projectSessionSharedMetadataV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const previousState = getStorage().getState();
        getStorage().getState().applySessions([createSessionFixture({ id: 's1', serverId, metadataLayoutVersion: 1,
            metadata: projectSessionSharedMetadataV1({ metadata: ownerMetadata }) as unknown as NonNullable<ReturnType<typeof createSessionFixture>['metadata']>,
            ownerMetadataView: ownerMetadata })]);
        const screen = await renderScreen(element('agent-text', { transcriptMessageSelectionEnabled: true }, false, 'answer', false,
            'Quoted answer', false, false, undefined, vi.fn(), 'answer'));
        try {
            const rowIds = screen.findAllByType(MessageActionIconButton).map((button) => button.props.testID);
            // The test voice runtime is ready, so Read aloud leads the row.
            expect(rowIds).toEqual(['transcript-message-readAloud:answer', 'transcript-message-copy:answer', 'transcript-message-select:answer',
                'transcript-message-rollback:answer', 'plugin-message-actions-overflow']);
            expect(overflowItems(screen).map((item) => item.id)).toEqual(expect.arrayContaining([
                'fork', 'pin', 'saveDecision', 'discuss', 'secondOpinion']));
            // One menu lists them: no second ⋯ and no action both in the row and under it.
            expect(overflowItems(screen).some((item) => ['readAloud', 'copy', 'select', 'rollback'].includes(item.id))).toBe(false);
        } finally {
            await screen.unmount();
            getStorage().setState(previousState, true);
        }
    });


    it.each(['unselected', 'opted-out'] as const)('retains disabled native and overflow setup entries for %s Voice', async scenario => {
        const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
        const { VOICE_SETTINGS_PROVIDER_FOCUS_TARGET } = await import('@/voice/settings/voiceSettingsRouteFocus');
        const { router } = await import('expo-router');
        const settings = getStorage().getState().settings;
        getStorage().getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({
            voice: { ...settings.voice, providerId: scenario === 'unselected' ? null : settings.voice.providerId },
            featureToggles: { ...settings.featureToggles, voice: scenario !== 'opted-out' },
        }, settings));
        const screen = await renderScreen(element('agent-text'));
        try {
            expect(screen.findHostByTestId('transcript-message-readAloud:m1')).toBeNull();
            const disabled = overflowItems(screen).find(item => item.id === 'readAloud');
            expect(disabled).toMatchObject({ disabled: true, subtitle: expect.any(String) });
            const menu = screen.findByType(ContextMenu);
            expect(menu.props.items.find((item: MenuItem) => item.id === 'readAloud')).toMatchObject({
                id: 'readAloud', disabled: true, subtitle: disabled!.subtitle,
            });
            const target = scenario === 'unselected' ? VOICE_SETTINGS_PROVIDER_FOCUS_TARGET : '/settings/features';
            await act(async () => { await overflow(screen)!.props.onSelect('readAloud:recovery'); });
            expect(router.push).toHaveBeenLastCalledWith(target);
            await act(async () => { await menu.props.onSelect('readAloud:recovery'); });
            expect(router.push).toHaveBeenLastCalledWith(target);
        } finally { await screen.unmount(); }
    });

    it.each(['machine', 'engine'] as const)('offers the canonical %s recovery from unavailable read-aloud', async (failure) => {
        const { writeLocalConversationVoiceSettings, readLocalConversationVoiceSettings } = await import('@/sync/domains/settings/voiceSettings');
        const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
        const { VOICE_SETTINGS_EXECUTION_MACHINE_FOCUS_TARGET, VOICE_SETTINGS_PROVIDER_FOCUS_TARGET } = await import('@/voice/settings/voiceSettingsRouteFocus');
        const { router } = await import('expo-router');
        const features = createRootLayoutFeaturesResponse({ features: {
            voice: { enabled: true },
        } });
        home.answer(serverId, '/v1/features', { body: features });
        home.answer(serverId, '/v1/features/authenticated', { body: features });
        await featuresClient.getServerFeaturesSnapshot({ serverId, force: true });
        const voice = getStorage().getState().settings.voice;
        const local = readLocalConversationVoiceSettings(voice);
        getStorage().getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({
            experiments: true, featureToggles: { voice: true, 'execution.runs': true, 'voice.agent': true, 'voice.daemonInference': true },
            voice: writeLocalConversationVoiceSettings({ ...voice, providerId: 'happier.voice.xai/realtime-grok',
                executionMachine: { mode: 'fixed', machineId: 'unreachable-machine' },
            }, { ...local, tts: { ...local.tts,
                provider: failure === 'machine' ? 'local_neural' : 'acme.speech/missing',
                localNeural: { ...local.tts.localNeural, model: 'kokoro', execution: 'daemon' },
            } }),
        }, getStorage().getState().settings));
        const screen = await renderScreen(element('agent-text'));
        // Speech that is not ready is no dead glyph in the row: it waits under ⋯ with its reason and recovery.
        expect(screen.findHostByTestId('transcript-message-readAloud:m1')).toBeNull();
        expect(overflowItems(screen).find((item) => item.id === 'readAloud')).toMatchObject({ disabled: true, subtitle: expect.any(String) });
        const destination = failure === 'machine' ? VOICE_SETTINGS_EXECUTION_MACHINE_FOCUS_TARGET : VOICE_SETTINGS_PROVIDER_FOCUS_TARGET;
        await act(async () => { await overflow(screen)!.props.onSelect('readAloud:recovery'); });
        expect(router.push).toHaveBeenLastCalledWith(destination);
        const menu = screen.findByType(ContextMenu);
        const recovery = menu.props.items.find((item: { id: string }) => item.id === 'readAloud:recovery');
        expect(recovery).toBeDefined();
        await act(async () => { await menu.props.onSelect(recovery.id); });
        expect(router.push).toHaveBeenLastCalledWith(destination);
        await screen.unmount();
    });

    it('offers read-aloud only for readable assistant answers and explains unavailable speech in the menu', async () => {
        const { writeLocalConversationVoiceSettings, readLocalConversationVoiceSettings } = await import('@/sync/domains/settings/voiceSettings');
        const { normalizeVoiceSettingsLocalDelta } = await import('@/sync/domains/settings/voiceSettingsPersistence');
        const voice = getStorage().getState().settings.voice;
        const local = readLocalConversationVoiceSettings(voice);
        getStorage().getState().applySettingsLocal(normalizeVoiceSettingsLocalDelta({ voice: writeLocalConversationVoiceSettings({ ...voice, providerId: 'local_conversation' }, {
            ...local, tts: { ...local.tts, provider: 'local_neural',
                localNeural: { ...local.tts.localNeural, model: 'kokoro', execution: 'daemon' } },
        }) }, getStorage().getState().settings));
        home.answer(serverId, '/v2/account/settings', { body: {
            content: { t: 'plain', v: getStorage().getState().settings }, version: 1,
        } });
        const screen = await renderScreen(element('agent-text'));
        expect(readLocalConversationVoiceSettings(getStorage().getState().settings.voice).tts.provider).toBe('local_neural');
        expect(screen.findHostByTestId('transcript-message-readAloud:m1')).toBeNull();
        const action = overflowItems(screen).find((item) => item.id === 'readAloud');
        expect(action).toMatchObject({ disabled: true, subtitle: expect.any(String) });
        // The same descriptor feeds the native menu, including its unavailable reason.
        const menu = screen.findByType(ContextMenu);
        const item = menu.props.items.find((candidate: { id: string }) => candidate.id === 'readAloud');
        expect(item).toMatchObject({ disabled: true, subtitle: action!.subtitle });
        for (const [kind, structured, text, unsupported, thinking] of [
            ['user-text', false, 'A person’s message', false, false],
            ['agent-text', true, 'Structured output', false, false],
            ['agent-text', false, 'Reasoning', false, true],
            ['agent-text', false, 'Unsupported', true, false],
            ['agent-text', false, '   ', false, false],
        ] as const) {
            await screen.update(element(kind, {}, structured, 'm1', false, text, unsupported, thinking));
            expect(offered(screen, 'transcript-message-readAloud:m1')).toBeNull();
        }
    });

    it('observes speech readiness only while an eligible row or native menu is revealed', async () => {
        const screen = await renderScreen(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false },
            false, 'answer', false, 'A readable answer', false, false, undefined, undefined, 'answer', false));
        expect(activeFeatureSubscriptions).toBe(0);
        const hold = findGestureByKind(screen.findAllByType('GestureDetector')[0].props.gesture, 'longPress');
        await act(async () => { hold?.__handlers.onStart?.(); });
        expect(activeFeatureSubscriptions).toBeGreaterThan(0);
        await act(async () => { screen.findByType(ContextMenu).props.onOpenChange(false); });
        expect(activeFeatureSubscriptions).toBe(0);
    });

    it('defers hidden row Action copy until native hold opens the menu without replacing the message body', async () => {
        const previousLanguage = getPreferredLanguage();
        commitPreferredLanguage('fr');
        const projection: PluginUiProjectionModel = { ...EMPTY_PLUGIN_UI_PROJECTION, translationsByPluginId: {
            'acme.preview': { id: 'translations:acme.preview', pluginId: 'acme.preview', contributionKind: 'translations',
                locales: ['en', 'fr', 'de'], resourceIdsByLocale: { en: 'copy-en', fr: 'copy-fr', de: 'copy-de' } },
        } };
        const reads: string[] = [];
        const runtime = createPluginUiTranslationRuntime({ projection, readResourceBytes: async (_source, _pluginId, resourceId) => {
            reads.push(resourceId);
            return new TextEncoder().encode(JSON.stringify({ 'preview.title': resourceId === 'copy-fr' ? 'Aperçu' : 'Preview' }));
        } });
        const contribution: PluginProjectionEntry = {
            pluginId: 'acme.preview', title: 'Preview', description: null, version: '1.0.0', enabled: true,
            generation: 7, generationLabel: '7', status: null, provenance: null, diagnostics: [], resources: [], editableSettingsGroups: [],
            actions: [{ id: 'preview', occurrenceId: null, title: 'Preview', description: null, icon: null,
                localizedPresentation: { title: { key: 'preview.title', fallback: 'Preview' } },
                scopes: ['message'], surfaces: ['ui'], placementBindings: ['rowAction'],
                inputHints: null, priority: null, dangerLevel: 'safe', confirmation: null, available: true }],
        };
        seedHostMachine();
        const host = createPluginMessageActionHost({ sessionId: 's1', resolveCurrent: () => ({
            pluginProjectionById: { 'acme.preview': contribution }, pluginUiProjection: projection,
            host: { machineId: 'machine-1', serverId, sessionId: 's1', isCurrent: () => true },
        }) });
        const screen = await renderScreen(<PluginUiTranslationRuntimeProvider runtime={runtime}>
            <PluginMessageActionHostProvider host={host}>
                {element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }, false, 'm1', false,
                    'Useful prompt', false, false, undefined, undefined, 'm1', false)}
            </PluginMessageActionHostProvider>
        </PluginUiTranslationRuntimeProvider>);
        try {
            const body = screen.findHostByTestId('committed-message-body');
            expect(reads).toEqual([]);
            const hold = findGestureByKind(screen.findAllByType('GestureDetector')[0].props.gesture as TestGestureChain, 'longPress')!;
            await act(async () => { hold.__handlers.onStart(); });
            expect(reads).toEqual(['copy-en', 'copy-fr']);
            expect(screen.findAllByType(ContextMenu)[0]?.props.items).toEqual(expect.arrayContaining([
                expect.objectContaining({ id: 'plugin:acme.preview/preview', title: 'Aperçu' }),
            ]));
            expect(screen.findHostByTestId('committed-message-body')).toBe(body);
        } finally { await screen.unmount(); runtime.dispose(); commitPreferredLanguage(previousLanguage); }
    });

    it.each([false, true])('tracks Save as decision from the layout-1 owner view without rerendering for unrelated Session updates (Bot: %s)', async (bot) => {
        const previousState = getStorage().getState();
        const ownerMetadata = { ...createSessionFixture().metadata!, ...(bot ? { bot: { kind: 'bot' as const } } : {}), work: { memoryEnabled: true } };
        const { projectSessionSharedMetadataV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const session = createSessionFixture({ id: 's1', serverId, metadataLayoutVersion: 1,
            // Session's retained Metadata type also carries the schema-produced public envelope.
            metadata: projectSessionSharedMetadataV1({ metadata: ownerMetadata }) as unknown as NonNullable<ReturnType<typeof createSessionFixture>['metadata']>,
            ownerMetadataView: ownerMetadata });
        let screen: Awaited<ReturnType<typeof renderScreen>> | null = null;
        try {
            getStorage().getState().applySessions([session]);
            screen = await renderScreen(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }));
            const menuHasDecision = () => screen!.findAllByType(ContextMenu)[0]?.props.items.some((item: { id: string }) => item.id === 'saveDecision');
            expect(menuHasDecision()).toBe(true);
            expect(offered(screen, 'transcript-message-save-decision:m1')).not.toBeNull();
            const renders = bodyRenders;
            await act(async () => {
                getStorage().getState().applySessions([createSessionFixture({ id: 'unrelated', serverId })]);
                getStorage().setState(state => ({ sessions: { ...state.sessions, s1: { ...session, updatedAt: 99 } } }));
            });
            expect(bodyRenders).toBe(renders);
            for (const ownerMetadataView of [{ ...ownerMetadata, work: { memoryEnabled: false } }, null, ownerMetadata]) {
                await act(async () => {
                    getStorage().setState(state => ({ sessions: { ...state.sessions, s1: { ...session, ownerMetadataView } } }));
                });
                const enabled = ownerMetadataView?.work.memoryEnabled === true;
                expect(offered(screen, 'transcript-message-save-decision:m1') !== null).toBe(enabled);
                expect(menuHasDecision()).toBe(enabled);
            }
        } finally {
            await screen?.unmount();
            getStorage().setState(previousState, true);
        }
    });

    it('opens the exact committed answer source through the shared row and native menu entry', async () => {
        const open = vi.fn();
        const screen = await renderScreen(element('agent-text', {}, false, 'answer', false, 'Quoted answer', false, false, undefined, open, 'committed-answer'));
        expect(offered(screen, 'transcript-message-secondOpinion:answer')).not.toBeNull();
        await act(async () => { await overflow(screen)!.props.onSelect('secondOpinion'); });
        expect(open).toHaveBeenCalledWith({ kind: 'session', message: {
            kind: 'session', session: { serverId, sessionId: 's1' }, messageId: 'committed-answer',
        } }, 'second_opinion');
        expect(offered(screen, 'transcript-message-discuss:answer')).not.toBeNull();
        const menu = screen.findAllByType(ContextMenu)[0];
        expect(menu?.props.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining(['secondOpinion', 'discuss']));
        await act(async () => { await menu!.props.onSelect('discuss'); });
        expect(open).toHaveBeenLastCalledWith({ kind: 'session', message: {
            kind: 'session', session: { serverId, sessionId: 's1' }, messageId: 'committed-answer',
        } }, 'discuss');
        await screen.update(element('agent-text', {}, false, 'thinking', false, 'Thinking', false, true, undefined, open));
        expect(offered(screen, 'transcript-message-secondOpinion:thinking')).toBeNull();
        expect(home.requestsFor('/v1/discussions/second-opinion/preview')).toHaveLength(0);
    });

    it('unlocks browser audio within the Read aloud press, before the speech is ready', async () => {
        const { resetWebAudioContextForTests } = await import('@/voice/output/webAudioContext');
        const resume = vi.fn(async () => undefined);
        const previousContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
        Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: class { resume = resume; } });
        resetWebAudioContextForTests();
        const previousOs = platformState.os;
        platformState.os = 'web';
        const screen = await renderScreen(element('agent-text', {}));
        try {
            const button = screen.findHostByTestId('transcript-message-readAloud:m1');
            if (!button) throw new Error('Missing Read aloud');
            await act(async () => {
                const reading = button.props.onPress();
                expect(resume).toHaveBeenCalledOnce();
                await reading;
            });
        } finally {
            await screen.unmount();
            platformState.os = previousOs;
            resetWebAudioContextForTests();
            if (previousContext) Object.defineProperty(globalThis, 'AudioContext', previousContext);
            else Reflect.deleteProperty(globalThis, 'AudioContext');
        }
    });

    it('says a failed read-aloud in the app notice instead of a blocking dialog', async () => {
        const { Modal } = await import('@/modal');
        const { readPresentationNotice, retirePresentationNotice } = await import('@/components/sessions/presentation/presentationNotices');
        const { t } = await import('@/text');
        retirePresentationNotice();
        const screen = await renderScreen(element('agent-text', {}));
        try {
            vi.mocked(Modal.alert).mockClear();
            const button = screen.findHostByTestId('transcript-message-readAloud:m1');
            if (!button) throw new Error('Missing Read aloud');
            // The test voice runtime is ready but has no speech engine behind it: the say Action refuses.
            await act(async () => { await button.props.onPress(); });
            expect(Modal.alert).not.toHaveBeenCalled();
            expect(readPresentationNotice()).toMatchObject({ severity: 'error', message: t('settingsVoice.local.machineErrors.tts_failed') });
        } finally {
            retirePresentationNotice();
            await screen.unmount();
        }
    });

    it('clears copied feedback after a refused retry and lets the message copy succeed again', async () => {
        const Clipboard = await import('expo-clipboard');
        const { Modal } = await import('@/modal');
        const { Icon } = await import('@/components/ui/icons/Icon');
        const screen = await renderScreen(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }));
        const glyph = () => screen.findHostByTestId('transcript-message-copy:m1-icon')!.findByType(Icon).props.name;
        const pressCopy = async () => {
            const button = screen.findHostByTestId('transcript-message-copy:m1');
            if (!button) throw new Error('Missing message copy action');
            await act(async () => { await button.props.onPress(); });
        };
        expect(glyph()).toBe('copy');
        await pressCopy();
        expect(glyph()).toBe('check');

        vi.mocked(Modal.alert).mockClear();
        vi.mocked(Clipboard.setStringAsync).mockResolvedValueOnce(false);
        await pressCopy();
        expect(Modal.alert).toHaveBeenCalledOnce();
        expect(glyph()).toBe('copy');

        await pressCopy();
        expect(glyph()).toBe('check');
        await screen.update(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }, false, 'm1', false, 'Changed message text'));
        expect(glyph()).toBe('copy');
        await pressCopy();
        expect(glyph()).toBe('check');
        await screen.update(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }, false, 'recycled', false, 'Changed message text'));
        expect(screen.findHostByTestId('transcript-message-copy:recycled-icon')!.findByType(Icon).props.name).toBe('copy');
    });

    it('copies a hidden Android row from the long-press menu when the menu closes', async () => {
        platformState.os = 'android';
        const Clipboard = await import('expo-clipboard');
        const { Modal } = await import('@/modal');
        const screen = await renderScreen(element('agent-text', {}, false, 'hidden-answer', false,
            'Useful prompt', false, false, undefined, undefined, 'hidden-answer', false));
        const hold = findGestureByKind(screen.findAllByType('GestureDetector')[0].props.gesture, 'longPress')!;
        await act(async () => { hold.__handlers.onStart(); });
        expect(screen.findByType(ContextMenu).props.open).toBe(true);
        vi.mocked(Clipboard.setStringAsync).mockClear();
        vi.mocked(Modal.alert).mockClear();
        const completed = waitForTestEvent(screen.subscribe, () => {
            expect(vi.mocked(Clipboard.setStringAsync).mock.calls.length + vi.mocked(Modal.alert).mock.calls.length)
                .toBeGreaterThan(0);
        });
        await screen.pressByTestIdAsync('transcript-message-copy:hidden-answer');
        await completed;
        expect(screen.findByType(ContextMenu).props.open).toBe(false);
        expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Useful prompt');
        expect(Modal.alert).not.toHaveBeenCalled();
    });

    it.each(['android', 'ios'] as const)('keeps the %s message passive while native hold and child copy stay usable', async (platform) => {
        platformState.os = platform;
        const Clipboard = await import('expo-clipboard');
        const screen = await renderScreen(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }));
        const body = screen.findHostByTestId('committed-message-body')!;
        for (let ancestor = body.parent; ancestor; ancestor = ancestor.parent) {
            expect(typeof ancestor.type === 'string' && String(ancestor.type) === 'Pressable').toBe(false);
        }
        const detector = screen.findAllByType('GestureDetector')[0];
        expect(detector).toBeDefined();
        const hold = findGestureByKind(detector.props.gesture as TestGestureChain, 'longPress')!;
        expect(hold.__config.enabled).toBe(true);
        expect(screen.findAllByType(ContextMenu)[0]?.props.open).toBe(false);
        await act(async () => { hold.__handlers.onStart(); });
        expect(screen.findAllByType(ContextMenu)[0]?.props.open).toBe(true);
        const copy = screen.findHostByTestId('transcript-message-copy:m1');
        if (!copy) throw new Error('Missing child copy action');
        vi.mocked(Clipboard.setStringAsync).mockClear();
        // The native press returns void while its clipboard Action is still pending.
        const copied = waitForTestEvent(screen.subscribe, () => {
            expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Useful prompt');
        });
        await act(async () => { copy.props.onPress(); });
        await copied;
        const identity = body.props.accessibilityLabel;
        // A structured-only recycled answer has no Read aloud entry either.
        await screen.update(element('agent-text', {
            transcriptMessageCopyActionEnabled: false, transcriptMessageForkActionEnabled: false,
            transcriptMessageRollbackActionEnabled: false, transcriptMessageSelectionEnabled: false,
            transcriptMessagePinActionEnabled: false, transcriptMessageSavePromptActionEnabled: false,
            transcriptMessageMakeRepeatableActionEnabled: false, transcriptMessagePluginActionsEnabled: false,
        }, true));
        expect(findGestureByKind(screen.findAllByType('GestureDetector')[0]?.props.gesture as TestGestureChain, 'longPress')!.__config.enabled).toBe(false);
        expect(screen.findHostByTestId('committed-message-body')?.props.accessibilityLabel).toBe(identity);
    });

    it('keeps web message content passive while hover tracking and child copy stay usable', async () => {
        platformState.os = 'web';
        const { installBrowserClipboardBoundary } = await import('@/dev/testkit/harness/browserClipboardBoundary');
        const writeText = vi.fn(async () => {});
        installBrowserClipboardBoundary(writeText);
        const onPointerEnter = vi.fn();
        const onPointerLeave = vi.fn();
        const initial = element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }, false, 'm1', false, 'Useful prompt', false, false, { onPointerEnter, onPointerMove: vi.fn(), onPointerLeave });
        const screen = await renderScreen(initial);
        const body = screen.findHostByTestId('committed-message-body')!;
        for (let ancestor = body.parent; ancestor; ancestor = ancestor.parent) {
            expect(typeof ancestor.type === 'string' && String(ancestor.type) === 'Pressable').toBe(false);
        }
        let wrapper = body.parent;
        while (wrapper && !(typeof wrapper.type === 'string' && typeof wrapper.props.onPointerEnter === 'function')) wrapper = wrapper.parent;
        if (!wrapper) throw new Error('Missing web hover host');
        await act(async () => { wrapper.props.onPointerEnter(); wrapper.props.onPointerLeave(); });
        expect(onPointerEnter).toHaveBeenCalledOnce();
        expect(onPointerLeave).toHaveBeenCalledOnce();
        expect(screen.findAllByType('GestureDetector')).toHaveLength(0);
        const copy = screen.findHostByTestId('transcript-message-copy:m1');
        if (!copy) throw new Error('Missing child copy action');
        await act(async () => { await copy.props.onPress(); });
        expect(writeText).toHaveBeenCalledWith('Useful prompt');
    });

    it('opens a message by native tap, and offers a screen reader one action that opens the closed row', async () => {
        const { renderHook } = await import('@/dev/testkit');
        const { useTranscriptRowTouchOpened } = await import('./transcriptRowTouchReveal');
        const opened = await renderHook(() => useTranscriptRowTouchOpened('m1'));
        const screen = await renderScreen(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }, false, 'm1', false,
            'Useful prompt', false, false, undefined, undefined, 'm1', false));
        try {
            const text = screen.findHostByTestId('message-text') as unknown as TestNode;
            const opener = screen.findHostByTestId('transcript-message-actions-row:m1')!;
            expect(opener.props.accessibilityRole).toBe('button');
            await act(async () => { opener.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }); });
            expect(opened.getCurrent()).toBe(true);
            await nativeTap(text);
            expect(opened.getCurrent()).toBe(false);
            await nativeTap(text);
            expect(opened.getCurrent()).toBe(true);
        } finally { await screen.unmount(); }
    });

    it('opens a link tapped inside a message on native without toggling the message actions', async () => {
        const { renderHook } = await import('@/dev/testkit');
        const { useTranscriptRowTouchOpened } = await import('./transcriptRowTouchReveal');
        const opened = await renderHook(() => useTranscriptRowTouchOpened('m1'));
        const screen = await renderScreen(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }, false, 'm1', false,
            'Useful prompt', false, false, undefined, undefined, 'm1', false));
        try {
            linkPresses = 0;
            await nativeTap(screen.findHostByTestId('message-link') as unknown as TestNode);
            expect(linkPresses).toBe(1);
            expect(opened.getCurrent()).toBe(false);
        } finally { await screen.unmount(); }
    });

    it('opens a message by tap or long-press on a coarse-pointer browser', async () => {
        platformState.os = 'web';
        webTouchRevealKey = 'm1';
        const { renderHook } = await import('@/dev/testkit');
        const { useTranscriptRowTouchOpened } = await import('./transcriptRowTouchReveal');
        const opened = await renderHook(() => useTranscriptRowTouchOpened('m1'));
        const screen = await renderScreen(element('agent-text', { transcriptMessageMakeRepeatableActionEnabled: false }, false, 'm1', false,
            'Useful prompt', false, false, undefined, undefined, 'm1', false));
        const body = screen.findHostByTestId('committed-message-body')!;
        let host = body.parent;
        while (host && !(typeof host.type === 'string' && typeof host.props.onClick === 'function')) host = host.parent;
        if (!host) throw new Error('Missing touch host');
        try {
            // Which taps count as body taps (not a link or an action) is decided in transcriptRowTouchReveal.test.tsx.
            await act(async () => { host.props.onClick({ target: null }); });
            expect(opened.getCurrent()).toBe(true);
            await act(async () => { host.props.onClick({ target: null }); });
            expect(opened.getCurrent()).toBe(false);
            await act(async () => { host.props.onContextMenu(); });
            expect(opened.getCurrent()).toBe(true);
        } finally { await screen.unmount(); }
    });

    it('does not republish an unavailable workflow capability into a second message-body render', async () => {
        const features = createRootLayoutFeaturesResponse();
        features.features.workflows.enabled = false;
        home.answer(serverId, '/v1/features', { body: features });
        home.answer(serverId, '/v1/features/authenticated', { body: features });
        await featuresClient.getServerFeaturesSnapshot({ serverId, force: true });
        const screen = await renderScreen(element('agent-text', {}, false, 'm1', false, 'Useful prompt', false, false,
            undefined, undefined, 'm1', false));
        expect(offered(screen, 'transcript-message-repeatable:m1')).toBeNull();
        expect(screen.findAllByType(ContextMenu)[0]?.props.items.some((item: { id: string }) => item.id === 'makeRepeatable')).toBe(false);
        expect(bodyRenders).toBe(1);
    });

    it('mounts no workflow availability subscription for a row whose actions are hidden, and opens it when they show', async () => {
        const off = { transcriptMessageMakeRepeatableActionEnabled: false };
        const baseline = await renderScreen(element('agent-text', off, false, 'm1', false, 'Useful prompt', false, false, undefined, undefined, undefined, false));
        const speechSubscriptions = activeFeatureSubscriptions;
        await baseline.unmount();
        const screen = await renderScreen(element('agent-text', {}, false, 'm1', false, 'Useful prompt', false, false, undefined, undefined, undefined, false));
        expect(activeFeatureSubscriptions).toBe(speechSubscriptions);
        await screen.update(element('agent-text', {}, false, 'm1', false, 'Useful prompt', false, false, undefined, undefined, undefined, true));
        expect(activeFeatureSubscriptions).toBeGreaterThan(speechSubscriptions);
        expect(offered(screen, 'transcript-message-repeatable:m1')).not.toBeNull();
    });

    it('subscribes only while Make repeatable is eligible, preserving a view-only recycled body and row/menu parity', async () => {
        const off = { transcriptMessageMakeRepeatableActionEnabled: false };
        const screen = await renderScreen(element('agent-text', off));
        const bodyIdentity = screen.findHostByTestId('committed-message-body')?.props.accessibilityLabel;
        const menu = () => screen.findAllByType(ContextMenu)[0]?.props.items ?? [];
        const speechSubscriptions = activeFeatureSubscriptions;
        expect(offered(screen, 'transcript-message-repeatable:m1')).toBeNull();
        await screen.update(element('agent-text'));
        expect(offered(screen, 'transcript-message-repeatable:m1')).not.toBeNull();
        expect(menu().some((item: { id: string }) => item.id === 'makeRepeatable')).toBe(true);
        expect(activeFeatureSubscriptions).toBeGreaterThan(speechSubscriptions);
        await screen.update(element('agent-text', off));
        expect(offered(screen, 'transcript-message-repeatable:m1')).toBeNull();
        expect(menu().some((item: { id: string }) => item.id === 'makeRepeatable')).toBe(false);
        expect(activeFeatureSubscriptions).toBe(speechSubscriptions);
        await screen.update(element('agent-text', off, false, 'recycled'));
        expect(offered(screen, 'transcript-message-repeatable:recycled')).toBeNull();
        await screen.update(element('agent-text', {}, false, 'recycled'));
        expect(offered(screen, 'transcript-message-repeatable:recycled')).not.toBeNull();
        for (const next of [
            element('agent-text', {}, false, 'thinking', false, 'Thinking', false, true),
            element('user-text', {}, false, 'user'),
            element('agent-text', {}, true, 'structured'),
            element('agent-text', {}, false, 'empty', false, '   '),
        ]) {
            await screen.update(next);
            expect(activeFeatureSubscriptions).toBe(0);
            expect(menu().some((item: { id: string }) => item.id === 'makeRepeatable')).toBe(false);
            expect(screen.findHostByTestId('committed-message-body')?.props.accessibilityLabel).toBe(bodyIdentity);
        }
    });

    it('retains Read aloud while all configurable message actions are off', async () => {
        const screen = await renderScreen(element('agent-text', {
            transcriptMessageCopyActionEnabled: false, transcriptMessageForkActionEnabled: false,
            transcriptMessageRollbackActionEnabled: false, transcriptMessageSelectionEnabled: false,
            transcriptMessagePinActionEnabled: false, transcriptMessageSavePromptActionEnabled: false,
            transcriptMessageMakeRepeatableActionEnabled: false, transcriptMessagePluginActionsEnabled: false,
        }));
        expect(screen.findByType(ContextMenu).props.items.map((item: { id: string }) => item.id)).toEqual(['readAloud']);
        expect(offered(screen, 'transcript-message-repeatable:m1')).toBeNull();
    });

    it.each([
        ['copy', 'transcriptMessageCopyActionEnabled'], ['fork', 'transcriptMessageForkActionEnabled'],
        ['rollback', 'transcriptMessageRollbackActionEnabled'], ['select', 'transcriptMessageSelectionEnabled'],
        ['pin', 'transcriptMessagePinActionEnabled'], ['savePrompt', 'transcriptMessageSavePromptActionEnabled'],
    ] as const)('%s disappears from mounted/recycled rows and menus when off', async (id, setting) => {
        const testSuffix = id === 'savePrompt' ? 'save-prompt' : id;
        for (const [kind, structured] of [['user-text', false], ['user-text', true], ['agent-text', false]] as const) {
            if (id === 'savePrompt' && (structured || kind === 'agent-text')) continue;
            const screen = await renderScreen(element(kind, {}, structured));
            expect(offered(screen, `transcript-message-${testSuffix}:m1`) !== null).toBe(true);
            expect(screen.findAllByType(ContextMenu)[0].props.items.some((item: { id: string }) => item.id === id)).toBe(true);
            await screen.update(element(kind, { [setting]: false }, structured));
            expect(offered(screen, `transcript-message-${testSuffix}:m1`) === null).toBe(true);
            expect(screen.findAllByType(ContextMenu)[0].props.items.some((item: { id: string }) => item.id === id)).toBe(false);
            await screen.update(element(kind, { [setting]: false }, structured, 'recycled'));
            expect(offered(screen, `transcript-message-${testSuffix}:recycled`) === null).toBe(true);
            await screen.unmount();
        }
    });

    it('keeps an existing pin removable with the Pin preference off', async () => {
        const screen = await renderScreen(element('agent-text', { transcriptMessagePinActionEnabled: false }, false, 'm1', true));
        expect(screen.findHostByTestId('transcript-message-pin:m1')?.props.accessibilityLabel).toBe('session.transcriptNavigation.unpinMessageA11y');
        expect(screen.findAllByType(ContextMenu)[0].props.items.some((item: { id: string }) => item.id === 'pin')).toBe(false);
    });

    it('does not offer Save for assistant or structured-only text', async () => {
        const screen = await renderScreen(element('agent-text'));
        expect(offered(screen, 'transcript-message-save-prompt:m1') === null).toBe(true);
        await screen.update(element('user-text', {}, true));
        expect(offered(screen, 'transcript-message-save-prompt:m1') === null).toBe(true);
    });

    it.each(['   ', '[attachments]\nfile\n[/attachments]'])('does not offer Save for empty or attachment-only text', async (text) => {
        const screen = await renderScreen(element('user-text', {}, false, 'm1', false, text));
        expect(offered(screen, 'transcript-message-save-prompt:m1')).toBeNull();
    });

    it('does not save an unsupported-content placeholder as a prompt', async () => {
        const screen = await renderScreen(element('user-text', {}, false, 'm1', false, 'Useful prompt', true));
        expect(offered(screen, 'transcript-message-save-prompt:m1')).toBeNull();
    });

    it('removes plugin row and long-press actions on mounted and recycled rows', async () => {
        const contribution: PluginProjectionEntry = {
            pluginId: 'acme.preview', title: 'Preview', description: null, version: '1.0.0', enabled: true,
            generation: 7, generationLabel: '7', status: null, provenance: null, diagnostics: [], resources: [], editableSettingsGroups: [],
            actions: [{ id: 'preview', occurrenceId: null, title: 'Preview', description: null, icon: null,
                scopes: ['message'], surfaces: ['ui'], placementBindings: ['rowAction', 'message.menu'],
                inputHints: null, priority: null, dangerLevel: 'safe', confirmation: null, available: true }],
        };
        seedHostMachine();
        const host = createPluginMessageActionHost({ sessionId: 's1', resolveCurrent: () => ({
            pluginProjectionById: { 'acme.preview': contribution }, host: { machineId: 'machine-1', serverId,
                expectedContributorOccurrenceId: 7, sessionId: 's1', isCurrent: () => true },
        }) });
        const row = (enabled: boolean, id = 'm1') => <PluginMessageActionHostProvider host={host}>
            {element('user-text', { transcriptMessagePluginActionsEnabled: enabled }, false, id)}
        </PluginMessageActionHostProvider>;
        const screen = await renderScreen(row(true));
        expect(screen.findHostByTestId('plugin-message-action:acme.preview/preview')).not.toBeNull();
        expect(screen.findAllByType(ContextMenu)[0].props.items.some((item: { id: string }) => item.id === 'plugin:acme.preview/preview')).toBe(true);
        await screen.update(row(false));
        expect(screen.findHostByTestId('plugin-message-action:acme.preview/preview')).toBeNull();
        expect(screen.findAllByType(ContextMenu)[0].props.items.some((item: { id: string }) => item.id === 'plugin:acme.preview/preview')).toBe(false);
        await screen.update(row(false, 'recycled'));
        expect(screen.findHostByTestId('plugin-message-action:acme.preview/preview')).toBeNull();
    });
});

describe('Committed message reactions', () => {
    const reaction = { kind: 'unicode', emoji: '👍' } as const;
    async function reactionLifetime() {
        const { captureServerCredentialAccountScopeLifetime, resolveServerCredentialAccountScope } =
            await import('@/sync/domains/scope/serverCredentialAccountScope');
        const account = await resolveServerCredentialAccountScope(serverId);
        if (account.kind !== 'bound') throw new Error('Expected the Home credential fixture to bind');
        return captureServerCredentialAccountScopeLifetime(account);
    }
    afterEach(async () => {
        const { clearSessionMessageReactions } = await import('@/sync/api/session/sessionMessageReactions');
        clearSessionMessageReactions();
    });

    it('reads and writes reactions under the server message id, never the reducer-local row id', async () => {
        const { setSessionMessageReactions } = await import('@/sync/api/session/sessionMessageReactions');
        const { deriveMessageReactionEqualityTokenV1 } = await import('@happier-dev/protocol/expressions/reactionEqualityV1');
        const { createPlainSessionByIdResponseFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        home.answer(serverId, '/v2/sessions/s1', { body: createPlainSessionByIdResponseFixture(createSessionFixture({ id: 's1', encryptionMode: 'plain' })) });
        const reactionsPath = '/v1/sessions/s1/messages/srv-m1/reactions';
        home.answer(serverId, reactionsPath, { body: { facts: [], wakeStatus: 'removed' } });
        const equalityToken = deriveMessageReactionEqualityTokenV1({ targetKind: 'session_message', targetId: 'srv-m1', actorId: 'account-a' }, reaction, null);
        // The transcript page publishes server-loaded reactions under the server row id.
        setSessionMessageReactions(await reactionLifetime(), 's1', 'srv-m1', [{ actorId: 'account-a', equalityToken, reaction }]);
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { reactions: { enabled: true } } } });
        home.answer(serverId, '/v1/features', { body: features });
        home.answer(serverId, '/v1/features/authenticated', { body: features });
        await featuresClient.getServerFeaturesSnapshot({ serverId, force: true });

        const screen = await renderScreen(element('user-text', {}, false, 'local-row-1', false, 'Useful prompt', false, false, undefined, undefined, 'srv-m1', true, 'srv-m1', true));
        const pill = screen.findHostByTestId('session-message-reactions:srv-m1:pill:unicode:👍');
        expect(pill, 'the server-loaded reaction shows on its row').not.toBeNull();
        await act(async () => {
            pill!.props.onPress();
            await vi.waitFor(() => expect(home.requestsFor(reactionsPath)).toHaveLength(1));
        });
        expect(home.requests.filter((request) => request.path.includes('/reactions')).map((request) => [request.method, request.path]))
            .toEqual([['PUT', reactionsPath]]);
    });

    it('offers no reaction strip for a row the server has not committed', async () => {
        const { setSessionMessageReactions } = await import('@/sync/api/session/sessionMessageReactions');
        setSessionMessageReactions(await reactionLifetime(), 's1', 'local-row-1', [{ actorId: 'account-a', equalityToken: 'x', reaction }]);
        const screen = await renderScreen(element('user-text', {}, false, 'local-row-1'));
        expect(screen.findHostByTestId('session-message-reactions:local-row-1')).toBeNull();
        expect(home.requests.filter((request) => request.path.includes('/reactions'))).toEqual([]);
    });
});
