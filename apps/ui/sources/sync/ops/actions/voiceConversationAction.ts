import { isPluginError } from '@happier-dev/protocol/plugins/errors';
import { VoiceConversationActionInputSchemas, type VoiceConversationActionId, type VoiceConversationStatus } from '@happier-dev/protocol/actions/voiceConversationActionFamily';
import { Platform } from 'react-native';
import { readMicrophonePermissionState, requestMicrophonePermission, resolveMicrophoneSettingsOpener, type MicrophonePermissionState } from '@/utils/platform/microphonePermissions';
import { storage } from '@/sync/domains/state/storage';
import { voiceSettingsParse, readVoiceProviderSettingsConfig } from '@/sync/domains/settings/voiceSettings';
import { getFocusedSessionAddress } from '@/sync/domains/session/sessionSurfaceVisibility';
import { getFocusedDesktopAppWindowSurface } from '@/desktop/window/appWindowSurface';
import { resolveDesktopWindowContext } from '@/desktop/window/isDesktopAuxiliaryWindowContext';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { isRuntimeFeatureEnabled } from '@/sync/domains/features/featureDecisionInputs';
import { getConnectedServiceRegistrySnapshot } from '@/sync/domains/connectedServices/connectedServiceRegistry';
import { resolveVoiceIdleTarget, useVoiceTargetStore, type VoiceStartIntent, type VoiceIdleTarget } from '@/voice/runtime/voiceTargetStore';
import { createDefaultVoiceProviderRegistry } from '@/voice/registry/defaultRegistry';
import { resolveVoicePresentedProviderId } from '@/voice/settings/resolveVoiceProviderId';
import { canVoiceAdapterStartNewConversation, resolveVoiceAdapterSurfaceCapabilities } from '@/voice/session/voiceAdapterRegistry';
import { voiceSessionManager } from '@/voice/session/voiceSession';
import { dismissVoiceSessionEndedAttempt, getVoiceSessionEndedAttempt,
    getRegisteredVoiceVisualFeature, getVoiceSessionAttemptId, getVoiceSessionPresentedAttemptId, getVoiceSessionPresentedBinding, getVoiceSessionRestartTarget } from '@/voice/session/voiceSessionStore';
import { resolveVoiceBindingBySessionId } from '@/voice/binding/resolveVoiceBindingBySessionId';
import { resolveVoiceExecutionMachinePresentationFromState } from '@/voice/credentials/useExecutionMachinePresentation';
import { resolveVoiceStartAdmission, resolveCurrentVoiceRuntimePlatform } from '@/components/voice/surface/resolveVoiceStartAdmission';
import { resolveVoiceSnapshotRecoveryAction, resolveVoiceSurfaceRecovery } from '@/components/voice/surface/resolveVoiceSurfaceRecovery';
import { resolveVoiceConnectRecoveryTarget } from '@/components/voice/surface/resolveVoiceConnectRecoveryTarget';
import { projectVoiceAttemptControlSnapshot } from '@/components/voice/attempt/projectVoiceAttemptControlSnapshot';
import { projectVoiceAttemptPresentation } from '@/components/voice/attempt/projectVoiceAttemptPresentation';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
import { resolveVoiceServiceTitle } from '@/voice/registry/voiceProviderPresentation';
import { createPluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import { t, tLoose } from '@/text';
import { executeVoiceAttemptRecovery, readRetainedVoiceQuotaAttempt, resolveVoiceAttemptRecoveryAvailable, resolveVoiceAttemptRecoveryRuntimeTarget,
    resolveVoiceMicrophoneRecovery,
    VOICE_MOVE_HERE_FAILED_CODE, type VoiceAttemptRecoveryContext } from '@/components/voice/attempt/voiceAttemptRecovery';
import { HappyError } from '@/utils/errors/errors';
import type { VoiceAdapterSurfaceCapabilities } from '@/voice/session/types';
import type { VoiceMachineRecoveryAction } from '@/voice/runtime/machine/voiceConversationRuntimeTypes';
import { areServerAccountScopesEqual, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { getActiveServerAccountScope } from '@/sync/domains/scope/activeServerAccountScope';
import { resolveVoiceConversationNavigationAddress } from '@/voice/binding/resolveVoiceConversationNavigationAddress';
import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import { resolveSessionRoutePathForSurface } from '@/components/workspaceCockpit/session/sessionCockpitState';
import { SETTINGS_ROUTES } from '@/components/settings/catalog/routes';
import { revealVoiceCompanionSection, setVoiceGlanceOpen, setVoiceSetupOpen, setVoicePresencePosition } from '@/components/voice/presence/voiceCompanionSectionReveal';
import { areVoiceTurnsShown, setVoiceActivityFeedExpanded } from '@/components/voice/surface/voiceActivityFeedExpansionStore';
import { createUiSessionSpawnUserAttemptId } from '@/sync/domains/session/spawn/spawnSessionNonce';
import { voiceConversationBindingResolver } from '@/voice/binding/VoiceConversationBindingResolver';
import { readVoiceSessionOwnerMetadataFromState } from '@/voice/shared/readVoiceSessionOwnerMetadata';
import { isVoiceConversationCustodySessionMetadata, isVoiceConversationSystemSessionMetadata } from '@/voice/persistence/voiceConversationSystemSessionLookup';
import { isVoiceTranscriptHistorySession } from '@/voice/persistence/voiceTranscriptHistorySession';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { sync } from '@/sync/sync';
import type { VoiceConversationSelection } from '@/voice/binding/voiceConversationBindingTypes';
import { readSafeVoiceRuntimeFailureCode } from '@/voice/runtime/voiceRuntimeFailureCode';
import { getConnectedAccountCatalogValue } from '@/sync/store/settings/connectedAccountCatalogSnapshot';
import { resolveSavedSecretReference } from '@/sync/store/settings/savedSecretCatalogSnapshot';

const registry = createDefaultVoiceProviderRegistry();

async function readConversation(target: VoiceStartIntent = { kind: 'default' }, presentUser = false): Promise<Readonly<{
    ownsVoiceRuntime: boolean;
    voice: VoiceConversationStatus;
    idleTarget: VoiceIdleTarget;
    context: VoiceAttemptRecoveryContext;
    recoveryAction: VoiceMachineRecoveryAction | null;
    errorReason: string | null | undefined;
    setupIncomplete: boolean;
    capabilities: VoiceAdapterSurfaceCapabilities | null;
    navigation: Readonly<{ href: unknown }> | null;
}>> {
    const ownsVoiceRuntime = resolveDesktopWindowContext().role === 'primary';
    let state = storage.getState();
    let voiceSettings = voiceSettingsParse(state.settings.voice);
    let snapshot = voiceSessionManager.getSnapshot();
    let providerId = resolveVoicePresentedProviderId(snapshot, voiceSettings, registry) ?? 'off';
    let capabilities = resolveVoiceAdapterSurfaceCapabilities(providerId, voiceSettings);
    let voiceAgentEnabled = true;
    let voiceEnabled = true;
    // A probe can await a changed selection. Reload its actual inputs without recursive calls or a second cache.
    for (;;) {
        voiceEnabled = snapshot.status !== 'disconnected' || providerId === 'off'
            || await isRuntimeFeatureEnabled({ featureId: 'voice' });
        voiceAgentEnabled = snapshot.status !== 'disconnected' || capabilities?.requiresVoiceAgentFeature !== true
            || await isRuntimeFeatureEnabled({ featureId: 'voice.agent' });
        const latestState = storage.getState();
        const latestSnapshot = voiceSessionManager.getSnapshot();
        if (latestState.settings.voice === state.settings.voice && latestSnapshot.adapterId === snapshot.adapterId) {
            state = latestState;
            break;
        }
        state = latestState;
        voiceSettings = voiceSettingsParse(state.settings.voice);
        snapshot = latestSnapshot;
        providerId = resolveVoicePresentedProviderId(snapshot, voiceSettings, registry) ?? 'off';
        capabilities = resolveVoiceAdapterSurfaceCapabilities(providerId, voiceSettings);
    }
    const idleTarget = resolveVoiceIdleTarget({ intent: target, scopeDefault: voiceSettings.ui.scopeDefault,
        restartTarget: getVoiceSessionRestartTarget(providerId, state.profileScope),
        allowsGlobalStart: capabilities?.allowsGlobalStart === true, focusedSessionAddress: getFocusedSessionAddress(),
        focusedWindowSurface: getFocusedDesktopAppWindowSurface(), currentAccountId: state.profileScope?.accountId,
        lastFocusedSessionAddress: useVoiceTargetStore.getState().lastFocusedSessionAddress });
    const admission = resolveVoiceStartAdmission({ bindingScope: idleTarget.kind,
        daemonLocalVoiceUnavailable: !voiceAgentEnabled, globalStartAuthorized: idleTarget.kind === 'global' && capabilities?.allowsGlobalStart === true,
        providerId, platform: resolveCurrentVoiceRuntimePlatform(Platform.OS), providerSettings: registry.get(providerId)?.providerSettings ?? null,
        registry, startSessionId: idleTarget.kind === 'session' ? idleTarget.sessionAddress?.sessionId ?? null : null, voiceSettings,
        credentialContext: { settings: state.settings,
            connectedPurposes: getConnectedAccountCatalogValue(state.profileScope, 'purposes').value,
            resolveSavedSecret: ref => resolveSavedSecretReference(state.profileScope, state.settings.secrets, ref, { includeMaterial: false }) } });
    // Feature probes can await: read the incumbent again before any command is offered or dispatched.
    snapshot = voiceSessionManager.getSnapshot();
    const attemptId = getVoiceSessionPresentedAttemptId();
    const capturedTarget = voiceSessionManager.getAttemptTargetSessionAddress();
    const binding = getVoiceSessionPresentedBinding()
        ?? (snapshot.sessionId ? resolveVoiceBindingBySessionId({ sessionId: snapshot.sessionId, adapterId: snapshot.adapterId }) : null);
    const ended = snapshot.status === 'disconnected' ? getVoiceSessionEndedAttempt() : null;
    const visibleEnded = ended && areServerAccountScopesEqual(ended.accountScope, state.profileScope) ? ended : null;
    const bindingScope = attemptId ? (capturedTarget ? 'session' : 'global') : idleTarget.kind;
    const startAddress = idleTarget.kind === 'session' ? idleTarget.sessionAddress : null;
    const recoveryAddress = capturedTarget ?? (attemptId ? null : startAddress);
    const recoverySession = recoveryAddress ? state.sessions[recoveryAddress.sessionId] : null;
    const metadata = recoverySession?.serverId === recoveryAddress?.serverId && recoverySession ? readSessionOwnerMetadataView(recoverySession) : null;
    const executionMachine = attemptId ? null : resolveVoiceExecutionMachinePresentationFromState(state);
    const admittedRecovery = snapshot.recoveryTarget;
    const agent = attemptId ? admittedRecovery?.agentRuntime : capabilities?.agentRuntime;
    const machineId = attemptId ? admittedRecovery?.machineId
        : bindingScope === 'session' ? metadata?.machineId : executionMachine?.machineId;
    const runtimeRecoveryTarget = resolveVoiceAttemptRecoveryRuntimeTarget({ agentRuntime: agent ?? null, machineId,
        serverId: attemptId ? admittedRecovery?.serverId
            : bindingScope === 'session' ? recoveryAddress?.serverId : state.profileScope?.serverId });
    const entry = registry.get(providerId);
    const context = { attemptSessionId: snapshot.sessionId, startSessionId: startAddress?.sessionId ?? null,
        providerError: snapshot.errorProviderError,
        microphone: resolveVoiceMicrophoneRecovery(snapshot.errorCode),
        globalStartAuthorized: bindingScope === 'global', runtimeRecoveryTarget,
        connectRecoveryTarget: resolveVoiceConnectRecoveryTarget({ uxDiagnostic: snapshot.errorConnectedServiceDiagnostic,
            agentRuntime: agent ?? null, bindingScope, runtimeTarget: runtimeRecoveryTarget,
            provider: entry ? { sourcePluginId: entry.source.kind === 'bundled' || entry.source.kind === 'external' ? entry.source.pluginId : null,
                connectedServicesBinding: entry.providerSettings?.connectedServicesBinding ?? null } : null,
            providerConfig: bindingScope === 'session' ? null : readVoiceProviderSettingsConfig(voiceSettings, providerId),
            sessionMetadata: metadata, connectedServiceEntries: getConnectedServiceRegistrySnapshot().entries }) };
    const recoveryAction = resolveVoiceSnapshotRecoveryAction(snapshot);
    const recovery = resolveVoiceSurfaceRecovery(recoveryAction, snapshot.errorMessage);
    const setupIncomplete = !admission.connectedServicesBindingReady || !admission.credentialReady;
    const control = projectVoiceAttemptControlSnapshot({ snapshot, capturing: false,
        startAdmitted: ownsVoiceRuntime && voiceEnabled && admission.canStart,
        hasRecovery: ownsVoiceRuntime && recoveryAction !== 'none' && resolveVoiceAttemptRecoveryAvailable(recovery, context, setupIncomplete),
        setupOffered: ownsVoiceRuntime && (idleTarget.kind === 'global' || startAddress !== null) });
    const voice: VoiceConversationStatus = { attemptId, adapterId: snapshot.adapterId, sessionId: snapshot.sessionId,
        status: snapshot.status, mode: snapshot.mode, target: attemptId
            ? (visibleEnded?.targetSessionAddress ?? capturedTarget) ? { kind: 'session', sessionAddress: visibleEnded?.targetSessionAddress ?? capturedTarget } : { kind: 'global' }
            : idleTarget,
        conversationSessionAddress: ended ? visibleEnded?.conversationSessionAddress ?? null
            : binding?.conversationSessionAddress ?? null,
        targetSessionAddress: ended ? visibleEnded?.targetSessionAddress ?? null
            : binding?.targetSessionAddress ?? capturedTarget,
        canStart: control.canStart, canStop: control.canStop, canMute: control.canMute,
        canCommitInput: control.canCommitInput === true, canHoldToTalk: (presentUser || state.localSettings.voiceHoldToTalkEnabled === true)
            && (snapshot.status === 'connected' ? snapshot.canHoldToTalk === true
                : control.canStart && capabilities?.holdToTalk === true),
        muted: control.muted, canDismissFailedAttempt: control.canDismissFailedAttempt === true,
        canDismissEnded: ended !== null, recoveryAction, availability: control.availability,
        inUseVoice: snapshot.status === 'connected' ? snapshot.inUseVoice ?? null : null,
        presentation: projectVoiceAttemptPresentation({
            control, attemptId, ended: visibleEnded !== null, errorCode: snapshot.errorCode, errorMessage: snapshot.errorMessage,
            errorConnectedServiceDiagnostic: snapshot.errorConnectedServiceDiagnostic,
            errorProviderMessage: snapshot.errorProviderMessage,
            errorProviderError: snapshot.errorProviderError,
            errorUsageLimit: snapshot.errorUsageLimit,
            errorFailureCause: snapshot.errorFailureCause,
            recoveryAction, recoveryContext: context,
            serviceTitle: entry ? resolveVoiceServiceTitle(entry, tLoose, createPluginLocalizedTextResolver({ projection: null })) : t('voicePresence.title'),
            agentTitle: agent ? resolveAgentCatalogTitle(agent.localId) : null,
            agentMachineLabel: attemptId ? admittedRecovery?.machineLabel ?? null
                : runtimeRecoveryTarget?.machineId === executionMachine?.machineId ? executionMachine?.machineLabel ?? null : null,
        }) };
    const navigationBinding = ended ? visibleEnded : binding;
    const navigationAddress = navigationBinding && navigationBinding.conversationSessionAddress
        ? resolveVoiceConversationNavigationAddress({ ...navigationBinding, conversationSessionAddress: navigationBinding.conversationSessionAddress }) : null;
    const navigation = navigationBinding ? { href: navigationAddress
        ? buildScopedSessionRouteHref({ sessionId: navigationAddress.sessionId, serverId: navigationAddress.serverId })
        : SETTINGS_ROUTES.voiceHistory } : null;
    return { ownsVoiceRuntime, voice, idleTarget, context, recoveryAction, errorReason: snapshot.errorMessage, setupIncomplete, capabilities, navigation };
}

export async function executeVoiceConversationAction(
    actionId: Exclude<VoiceConversationActionId, 'ui.voice_global.conversations.list'>,
    input: unknown,
    deps: Readonly<{ navigate: (href: unknown) => void | Promise<void>; isCurrent?: () => boolean; signal?: AbortSignal;
        /** Where a Run named without its Session is looked up. */
        run?: Readonly<{ scope: ServerAccountScope; sessionId: string | null }>;
        /** The person's controls decide whether to offer a hold, including a configured desktop shortcut. */
        presentUser?: boolean }>,
): Promise<Readonly<{ status: 'completed'; voice: VoiceConversationStatus; permission?: MicrophonePermissionState }>
    | Readonly<{ status: 'unavailable'; code: string; voice: VoiceConversationStatus; permission?: MicrophonePermissionState }>> {
    const parsed = VoiceConversationActionInputSchemas[actionId].safeParse(input);
    const requested = parsed.success && 'target' in parsed.data ? parsed.data.target : undefined;
    // What to watch is not where a call starts.
    const current = await readConversation(!requested || requested.kind === 'run' || requested.kind === 'marked_region' || requested.kind === 'browser' || 'sessionId' in requested
        ? undefined : requested, deps.presentUser);
    const unavailable = (code: string) => ({ status: 'unavailable' as const, code, voice: current.voice,
        ...(actionId === 'ui.voice_global.setup.microphone.permission.request' ? { permission: 'unknown' as const } : {}) });
    if (deps.isCurrent?.() === false) return unavailable('voice_action_account_changed');
    if (!parsed.success) return unavailable('invalid_voice_action_input');
    // History is ordinary local navigation. The retained primary owns every Voice runtime effect.
    if (!current.ownsVoiceRuntime && actionId !== 'ui.voice_global.conversations.open') return unavailable('voice_presentation_unavailable');
    const value = parsed.data;
    let conversationSelection: VoiceConversationSelection | undefined;
    let continuedTarget: import('@/sync/domains/session/sessionAddress').SessionAddress | null | undefined;
    if (actionId === 'ui.voice_global.continue_conversation' || actionId === 'ui.voice_global.conversations.open') {
        if (!('conversationSessionAddress' in value) || !value.conversationSessionAddress) return unavailable('invalid_voice_action_input');
        const address = value.conversationSessionAddress;
        if (!areServerProfileIdentifiersEquivalent(address.serverId, getActiveServerSnapshot().serverId)) return unavailable('voice_conversation_home_not_mounted');
        await sync.ensureSessionVisibleForMessageRoute(address.sessionId, { serverId: address.serverId, hydrateMessages: false });
        if (deps.isCurrent?.() === false) return unavailable('voice_action_account_changed');
        const state = storage.getState();
        const metadata = readVoiceSessionOwnerMetadataFromState(state, address);
        const isConversation = isVoiceConversationCustodySessionMetadata(metadata);
        if (actionId === 'ui.voice_global.conversations.open') {
            if (!isConversation && !isVoiceTranscriptHistorySession({
                active: state.sessions[address.sessionId]?.active, metadata,
            })) return unavailable('session_unavailable');
            await deps.navigate(buildScopedSessionRouteHref({ sessionId: address.sessionId, serverId: address.serverId }));
            return { status: 'completed', voice: current.voice };
        }
        if (!isConversation) return unavailable('session_unavailable');
        if (!isVoiceConversationSystemSessionMetadata(metadata)) return unavailable('voice_conversation_retired');
        const binding = voiceConversationBindingResolver.resolveByConversationSessionId({ conversationSessionId: address.sessionId });
        continuedTarget = binding?.targetSessionAddress ?? null;
        conversationSelection = { kind: 'continue', conversationSessionAddress: address };
    }
    if (actionId === 'ui.voice_global.get') return { status: 'completed', voice: current.voice };
    if (actionId === 'ui.voice_global.setup.microphone.permission.request') {
        const permission = readMicrophonePermissionState(await requestMicrophonePermission());
        return permission === 'granted' ? { status: 'completed', permission, voice: current.voice }
            : { status: 'unavailable', permission, code: permission === 'denied' ? 'voice_microphone_permission_denied'
                : permission === 'unavailable' ? 'voice_microphone_unavailable' : 'voice_microphone_permission_unavailable', voice: current.voice };
    }
    if (actionId === 'ui.voice_global.setup.system_settings.open') {
        const openSettings = resolveMicrophoneSettingsOpener();
        if (!openSettings) return unavailable('voice_system_settings_unavailable');
        try { await openSettings(); }
        catch { return unavailable('voice_system_settings_unavailable'); }
        return { status: 'completed', voice: current.voice };
    }
    if (actionId === 'ui.voice_global.watch.start') {
        if (!('target' in value) || !value.target || !('kind' in value.target)) return unavailable('invalid_voice_action_input');
        const target = value.target;
        const { attemptId } = current.voice;
        const feature = attemptId && current.voice.status === 'connected' ? await getRegisteredVoiceVisualFeature(attemptId) : null;
        if (!voiceSessionManager.matchesAttempt(attemptId) || !feature?.available) return unavailable('voice_watch_unavailable');
        let refused: string | null = 'invalid_voice_action_input';
        if (target.kind === 'marked_region') refused = feature.regionWatch.startShared(target.mode === 'continuous');
        else if (target.kind === 'browser') refused = feature.browserWatch.startShared(target.locator, target.mode === 'continuous');
        else if (target.kind === 'run' || (target.kind === 'session' && 'sessionId' in target)) {
            const sessionId = target.sessionId ?? deps.run?.sessionId;
            if (!deps.run || !sessionId) return unavailable('session_unavailable');
            const { startNamedRunWatch, startNamedSessionWatch } = await import('@/voice/visual/voiceRunWatch');
            refused = target.kind === 'session' ? await startNamedSessionWatch(feature.runWatch, deps.run.scope, sessionId, deps.signal)
                : await startNamedRunWatch(feature.runWatch, { scope: deps.run.scope, sessionId, runId: target.runId }, deps.signal);
        }
        return refused ? unavailable(refused) : { status: 'completed', voice: current.voice };
    }
    const openCompanion = async () => {
        const address = getFocusedSessionAddress() ?? current.voice.targetSessionAddress ?? current.voice.conversationSessionAddress;
        if (!address) return false;
        await deps.navigate(resolveSessionRoutePathForSurface(address.sessionId, 'companion', { serverId: address.serverId }));
        return true;
    };
    let presented: boolean | null = null;
    switch (actionId) {
        case 'ui.voice_global.glance.open': presented = setVoiceGlanceOpen(true); break;
        case 'ui.voice_global.glance.close': presented = setVoiceGlanceOpen(false); break;
        case 'ui.voice_global.companion.reveal': presented = revealVoiceCompanionSection() || await openCompanion(); break;
        case 'ui.voice_global.setup.open': presented = setVoiceSetupOpen(true); break;
        case 'ui.voice_global.setup.close': presented = setVoiceSetupOpen(false); break;
        case 'ui.voice_global.position.set':
            presented = 'x' in value && 'y' in value && setVoicePresencePosition({ x: value.x, y: value.y }); break;
        case 'ui.voice_global.transcript.set_visible':
            if (!('visible' in value)) return unavailable('invalid_voice_action_input');
            if (value.visible && current.voice.canDismissEnded) {
                if (!current.navigation) return unavailable('voice_conversation_navigation_unavailable');
                await deps.navigate(current.navigation.href);
                presented = true;
            } else {
                if (value.visible && !areVoiceTurnsShown(voiceSettingsParse(storage.getState().settings.voice), getVoiceSessionAttemptId())) return unavailable('voice_transcript_unavailable');
                presented = !value.visible || revealVoiceCompanionSection() || setVoiceGlanceOpen(true) || await openCompanion();
            }
            if (presented) setVoiceActivityFeedExpanded(value.visible);
            break;
    }
    if (presented !== null) return presented ? { status: 'completed', voice: current.voice } : unavailable('voice_presentation_unavailable');
    // Preparation can await feature availability. A start admitted at rest must never become
    // toggle's End command for an attempt another surface started while this caller was waiting.
    if (!voiceSessionManager.matchesAttempt(current.voice.attemptId)) return unavailable('stale_voice_attempt');
    let startFailureCode: string | null = null;
    const startConversation = async (startMuted?: boolean): Promise<void> => {
        try {
            await voiceSessionManager.toggle(continuedTarget !== undefined ? continuedTarget
                : current.idleTarget.kind === 'session' ? current.idleTarget.sessionAddress : null, conversationSelection, startMuted);
        } catch (error) {
            if (isPluginError(error)) throw error;
            startFailureCode = readSafeVoiceRuntimeFailureCode(error);
            if (!startFailureCode) throw error;
        }
    };
    const holdInput = async (sessionId: string): Promise<boolean> => {
        const held = voiceSessionManager.beginHoldToTalk(sessionId);
        if (!held) return false;
        // Retire a pending capture immediately; waiting for ready before cancel can reopen the mic after release.
        const cancel = () => { void held.cancel().catch(() => undefined); };
        deps.signal?.addEventListener('abort', cancel, { once: true });
        try {
            if (deps.signal?.aborted) cancel();
            if (await held.ready && deps.isCurrent?.() !== false && !deps.signal?.aborted) return true;
            await held.cancel();
            return false;
        } finally { deps.signal?.removeEventListener('abort', cancel); }
    };
    if (actionId === 'ui.voice_global.start' || actionId === 'ui.voice_global.new_conversation' || actionId === 'ui.voice_global.continue_conversation') {
        const latest = voiceSessionManager.getSnapshot();
        if (!current.voice.canStart || latest.status !== 'disconnected' || latest.canStop) return unavailable('voice_start_unavailable');
        if (actionId === 'ui.voice_global.new_conversation') {
            if (!canVoiceAdapterStartNewConversation(current.capabilities, current.idleTarget.kind)) {
                return unavailable('voice_new_conversation_unavailable');
            }
            conversationSelection = { kind: 'new', creationKey: createUiSessionSpawnUserAttemptId() };
        }
        await startConversation('muted' in value && value.muted === true);
    } else if (actionId === 'ui.voice_global.hold_begin' && 'expectedAttempt' in value && value.expectedAttempt === null) {
        const latest = voiceSessionManager.getSnapshot();
        if (!current.voice.canHoldToTalk || latest.status !== 'disconnected' || latest.canStop) return unavailable('voice_hold_unavailable');
        // Letting go while it connects ends the start itself: nothing was captured, so nothing is sent.
        const abandon = () => { void voiceSessionManager.stop(voiceSessionManager.getSnapshot().sessionId ?? '').catch(() => undefined); };
        if (deps.signal?.aborted) return unavailable('voice_hold_unavailable');
        deps.signal?.addEventListener('abort', abandon, { once: true });
        try { await startConversation(true); }
        finally { deps.signal?.removeEventListener('abort', abandon); }
        if (deps.signal?.aborted) return unavailable('voice_hold_unavailable');
        const started = voiceSessionManager.getSnapshot();
        if (!startFailureCode && (started.status !== 'connected' || !started.sessionId || !await holdInput(started.sessionId))) {
            return unavailable('voice_hold_unavailable');
        }
    } else {
        if (!('expectedAttempt' in value) || typeof value.expectedAttempt !== 'string'
            || !voiceSessionManager.matchesAttempt(value.expectedAttempt)) return unavailable('stale_voice_attempt');
        const sessionId = current.voice.sessionId;
        switch (actionId) {
            case 'ui.voice_global.open_conversation':
                if (!current.navigation) return unavailable('voice_conversation_navigation_unavailable');
                await deps.navigate(current.navigation.href); break;
            case 'ui.voice_global.end':
                if ((!current.voice.canStop && !current.voice.canDismissFailedAttempt) || !sessionId) return unavailable('voice_end_unavailable');
                await voiceSessionManager.stop(sessionId); break;
            case 'ui.voice_global.set_muted':
                if (!current.voice.canMute || !sessionId || !('muted' in value) || typeof value.muted !== 'boolean') return unavailable('voice_mute_unavailable');
                await voiceSessionManager.setMuted(sessionId, value.muted); break;
            case 'ui.voice_global.dismiss':
                if (!('kind' in value)) return unavailable('voice_dismiss_unavailable');
                if (value.kind === 'ended' && current.voice.canDismissEnded) dismissVoiceSessionEndedAttempt();
                else if (value.kind === 'failed' && current.voice.canDismissFailedAttempt) await voiceSessionManager.dismissFailedAttempt(sessionId);
                else return unavailable('voice_dismiss_unavailable');
                break;
            case 'ui.voice_global.recover': {
                const retained = readRetainedVoiceQuotaAttempt(getActiveServerAccountScope());
                const quotaBinding = retained?.attemptId === value.expectedAttempt ? retained.binding : undefined;
                try {
                    if (!await executeVoiceAttemptRecovery({ ...current, expectedAttempt: value.expectedAttempt,
                        ...(quotaBinding ? { quotaBinding } : {}),
                        ...('choice' in value ? { choice: value.choice } : {}),
                        isCurrent: deps.isCurrent, navigate: deps.navigate })) return unavailable('voice_recovery_unavailable');
                } catch (error) {
                    if (error instanceof HappyError && error.code === VOICE_MOVE_HERE_FAILED_CODE) return unavailable(error.code);
                    if (!quotaBinding || isPluginError(error)) throw error;
                    startFailureCode = readSafeVoiceRuntimeFailureCode(error);
                    if (!startFailureCode) throw error;
                }
                break;
            }
            case 'ui.voice_global.turn_control':
                if (!sessionId || !('control' in value)) return unavailable('voice_turn_control_unavailable');
                if (value.control === 'commit_input') {
                    if (!current.voice.canCommitInput) return unavailable('voice_commit_unavailable');
                    await voiceSessionManager.commitInput(sessionId);
                } else if (value.control === 'interrupt') {
                    if (current.capabilities?.bargeInEnabled !== true || current.voice.mode !== 'speaking' || current.voice.muted) return unavailable('voice_interrupt_unavailable');
                    await voiceSessionManager.bargeIn(sessionId);
                } else {
                    if (current.voice.status !== 'connected') return unavailable('voice_cancel_unavailable');
                    const canCancelReply = current.capabilities?.cancelResponse === 'immediate'
                        && (current.voice.mode === 'thinking' || current.voice.mode === 'speaking');
                    if (!canCancelReply) {
                        const attemptId = current.voice.attemptId;
                        const feature = attemptId ? await getRegisteredVoiceVisualFeature(attemptId) : null;
                        if (!voiceSessionManager.matchesAttempt(attemptId) || !feature?.available || !feature.canStopSharedWork()) {
                            return unavailable('voice_cancel_unavailable');
                        }
                    }
                    await voiceSessionManager.interrupt(sessionId);
                }
                break;
            case 'ui.voice_global.hold_begin':
                if (!current.voice.canHoldToTalk || !sessionId || !await holdInput(sessionId)) return unavailable('voice_hold_unavailable');
                break;
            case 'ui.voice_global.hold_release':
            case 'ui.voice_global.hold_cancel':
                if (!sessionId || !await voiceSessionManager.finishHoldToTalk(sessionId, actionId === 'ui.voice_global.hold_release' ? 'release' : 'cancel')) return unavailable('voice_hold_unavailable');
                break;
            default: return unavailable('voice_action_unsupported');
        }
    }
    if (deps.isCurrent?.() === false) return unavailable('voice_action_account_changed');
    const resultVoice = (await readConversation(current.idleTarget, deps.presentUser)).voice;
    if (deps.isCurrent?.() === false) return unavailable('voice_action_account_changed');
    return startFailureCode
        ? { status: 'unavailable', code: startFailureCode, voice: resultVoice }
        : { status: 'completed', voice: resultVoice };
}
