import { useMachineFavorites } from '@/sync/store/settingsWriters';
import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { useAuthoringMemoryField } from '@/sync/domains/state/storage';
import { getMachineSentenceName } from '@/utils/sessions/machineDisplayNames';
import { getSessionName } from '@/utils/sessions/sessionUtils';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import * as React from 'react';
import { View } from 'react-native';
import { evaluateSessionHandoffWorkspaceTransferSourcePathSafety } from '@happier-dev/protocol/sessions/control/handoff/workspaceTransferSourcePathSafety';
import { resolveAgentExecutionTargetFromSessionMetadata } from '@happier-dev/agents';
import { readBundledAgentPresentation } from '@happier-dev/agents/presentation';
import { resolveBundledAgentRoutingIdV1 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contributionIdentity';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { HandoffWorkspaceActionV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import type { CustomModalInjectedProps } from '@/modal';
import { useModalCardChrome } from '@/modal/components/card/useModalCardChrome';
import { resolveActionDescription, resolveActionTitle } from '@/text/actionTitles';
import { t } from '@/text';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Switch } from '@/components/ui/forms/Switch';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { Item } from '@/components/ui/lists/Item';
import { ExpandableItem } from '@/components/ui/lists/ExpandableItem';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Text } from '@/components/ui/text/Text';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { retryableLazy } from '@/components/ui/performance/retryableLazy';
import {
    buildSessionHandoffWorkspaceAction,
    normalizeSessionHandoffDefaults,
    parseSessionHandoffIgnoredIncludeGlobs,
    SESSION_HANDOFF_ADVANCED_WORKSPACE_SYNC_MODE_OPTIONS,
    SESSION_HANDOFF_COMMON_WORKSPACE_SYNC_MODE_OPTIONS,
    SESSION_HANDOFF_DIRECT_TARGET_MODE_OPTIONS,
    SESSION_HANDOFF_WORKSPACE_SYNC_MODE_OPTIONS,
    type SessionHandoffWorkspaceMode,
} from '@/sync/domains/sessionHandoff/sessionHandoffDefaults';
import { resolveSessionHandoffPickerSourceMachineId } from '@/sync/domains/sessionHandoff/resolveSessionHandoffPickerSourceMachineId';
import { useSessionHandoffExistingStateAvailability } from '@/sync/domains/sessionHandoff/useSessionHandoffExistingStateAvailability';
import {
    isWorkspaceSyncHandoffAgainstOneWayLink,
    selectWorkspaceSyncRelationshipSummariesForHandoff,
    selectWorkspaceSyncLinkedHandoffChoice,
    type WorkspaceSyncRelationshipSummary,
} from '@/sync/domains/sessionHandoff/workspaceSyncRelationshipModel';
import { resolveWorkspaceSyncModeTranslationKey } from '@/sync/domains/sessionHandoff/workspaceSyncPresentation';
import { useWorkspaceSyncRelationshipTopology } from '@/sync/domains/sessionHandoff/useWorkspaceSyncRelationshipSummaries';
import { useWorkspaceSyncEngineReadiness } from '@/sync/domains/sessionHandoff/useWorkspaceSyncEngineReadiness';
import {
    resolveSessionHandoffStartBlockedTranslationKey,
    resolveSessionHandoffStartReadiness,
} from '@/sync/domains/sessionHandoff/resolveSessionHandoffStartReadiness';
import {
    useMachineListForServer,
    useMachineListStatusForServer,
    useMachineRecordValues,
    useScopedSessionHandoffRecency,
    useSession,
    useSessionListRenderable,
    useSessionProjectScmIsRepo,
    useSetting,
} from '@/sync/domains/state/storage';
import { orderMachinesByRecentIds } from '@/utils/sessions/recentMachines';
import { canAttemptMachineSpawn } from '@/sync/domains/machines/identity/resolveMachineSpawnReadiness';
import { useMachineReachabilityRevision } from '@/sync/domains/machines/reachability/useMachineReachabilityRevision';
import { resolveMachineReachability } from '@/sync/domains/machines/reachability/machineReachability';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { readExternalSessionLink } from '@/sync/domains/session/external/readExternalSessionLink';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readSessionMetadataLayoutVersion } from '@/sync/engine/sessions/parsePlainSessionPayload';
import { useStableRecentPathsForMachine } from '@/utils/sessions/useStableRecentPathsForMachine';
import { machineMetadataPlatformToTarget } from '@/utils/path/machinePlatform';
import { resolveAbsolutePath } from '@/utils/path/pathUtils';
import { normalizeLocalPathForComparison } from '@/utils/path/resolvePathRelativeToRoot';
import { useActiveServerSnapshot } from '@/hooks/server/useActiveServerSnapshot';
import { resolveServerScopedMachines } from '@/sync/domains/machines/resolveServerScopedMachines';
import { areServerProfileIdentifiersEquivalent, getServerProfileLegacyServerIds } from '@/sync/domains/server/serverProfiles';

import type { SessionHandoffPickerResult } from './openSessionHandoffPicker';
import { WorkspaceActivationContentPolicyFields, WorkspaceActivationDestinationFields, WorkspaceActivationModeField } from '@/components/workspaces/activation/WorkspaceActivationEditor';
import { createWorkspaceSyncConflictDetailsResource } from '@/components/workspaces/sync/workspaceSyncConflictDetailsTab';
import { HAPPIER_PAGE_METRICS } from '@happier-dev/plugin-ui/presentation/pageMetrics';
import { useActionApprovalContinuation } from '@/components/approvals/useActionApprovalContinuation';
import { readServerAccountScopeOwnerLifetime } from '@/sync/domains/scope/serverAccountScope';
import { readManagedMachineSelectionName, type ManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { readForeignMachineRole } from '@/sync/domains/machines/canManageMachine';
import { movesSessionByRecap } from '@/sync/domains/sessionHandoff/moveSessionByRecap';
import { SESSION_HANDOFF_AGENT_VERSION_UNSUPPORTED, SESSION_HANDOFF_SANDBOX_PRESET_REQUIRED } from '@/sync/domains/sessionHandoff/executeSessionHandoffAction';
import { NoticeLine } from '@/components/ui/lists/NoticeLine';
import { ModalBackButton } from '@/modal/components/card/ModalBackButton';
import { useDeviceType } from '@/utils/platform/responsive';
import { useRouter } from 'expo-router';
import { openNewSessionSourceContextNavigation } from '@/components/sessions/new/navigation/newSessionSourceContextNavigation';
import type { ManagedMachineConfigurationRequest } from '@/components/sessions/new/components/machineSelection/ManagedMachineSelectionOffers';
const SessionHandoffMachineSelectionContent = React.lazy(async () => ({
    default: (await import('./SessionHandoffMachineSelectionContent')).SessionHandoffMachineSelectionContent,
}));
// New Session's one "New machine" review, presented in this sheet's place instead of a second dialog over it.
const ManagedMachineSelectionConfiguration = React.lazy(async () => ({
    default: (await import('@/components/settings/machines/managed/ManagedOneOffMachineFlow')).ManagedOneOffMachineFlow,
}));

export type SessionHandoffPickerModalProps = CustomModalInjectedProps & Readonly<{
    sessionId: string;
    sourceMachineId?: string | null;
    serverId: string | null;
    onResolve: (value: SessionHandoffPickerResult | null) => void;
    onRequestClose?: () => void;
    awaitingAdmission?: boolean;
    inlineErrorCode?: string | null;
}>;

const stylesheet = StyleSheet.create((theme) => ({
    body: {
        flex: 1,
    },
    footer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 10,
    },
    // A phone is too narrow for the reason beside two actions: it takes its own line above them.
    footerPhone: {
        flexWrap: 'wrap',
    },
    // The reason reads on the sheet in both themes (the bare text default is dark ink on a dark sheet).
    blockedReason: {
        flex: 1,
        color: theme.colors.text.secondary,
    },
    blockedReasonPhone: {
        width: '100%',
        color: theme.colors.text.secondary,
    },
}));

function normalizeId(raw: unknown): string {
    return String(raw ?? '').trim();
}

function relationshipEndpointTitle(summary: WorkspaceSyncRelationshipSummary): string {
    const separator = summary.relationship.mode === 'keep_both_in_sync' ? ' ↔ ' : ' → ';
    return `${summary.alpha.label}${separator}${summary.beta.label}`;
}

const EMPTY_PATH_SELECTION_FAVORITES = [] as const;
const ignorePathSelectionRequestClose = () => {};

const LazyAgentSetupForm = retryableLazy(() =>
    import('@/components/machines/agents/AgentSetupForm').then(module => ({ default: module.AgentSetupForm })),
);

export function SessionHandoffPickerModal({ onClose, setChrome, onResolve, sessionId, sourceMachineId, serverId, inlineErrorCode, awaitingAdmission = false }: SessionHandoffPickerModalProps) {
    const { binding } = useServerCredentialAccountScopeBinding(serverId);
    const scope = binding?.isCurrent() ? binding.scope : null;
    useMachineReachabilityRevision(scope != null, scope ?? undefined);
    const { theme } = useUnistyles();
    const styles = stylesheet;
    const actionSpec = getActionSpec('session.handoff');
    const actionTitle = resolveActionTitle(actionSpec.id, actionSpec);

    const [selectedMachineId, setSelectedMachineId] = React.useState<string | null>(null);
    const {
        ready: handoffRecencyReady,
        recentMachineIds,
        recentPathsForSelectedMachine,
    } = useScopedSessionHandoffRecency(serverId, selectedMachineId);
    const sessionRecord = useSession(sessionId);
    const sessionRenderable = useSessionListRenderable(sessionId);
    const normalizedServerId = normalizeId(serverId);
    const activeServer = useActiveServerSnapshot();
    const activeServerId = normalizeId(activeServer.serverId);
    const serverIdAliases = React.useMemo(
        () => (normalizedServerId ? getServerProfileLegacyServerIds(normalizedServerId) : []),
        [normalizedServerId],
    );
    const targetsActiveServer = React.useMemo(() => {
        if (!normalizedServerId || !activeServerId) return false;
        if (normalizedServerId === activeServerId || serverIdAliases.includes(activeServerId)) return true;
        return areServerProfileIdentifiersEquivalent(normalizedServerId, activeServerId);
    }, [activeServerId, normalizedServerId, serverIdAliases]);
    const scopedMachines = useMachineListForServer(normalizedServerId, normalizedServerId.length > 0);
    const scopedMachineStatus = useMachineListStatusForServer(normalizedServerId);
    const activeServerMachines = useMachineRecordValues(targetsActiveServer);
    const [favoriteMachineIds, toggleFavoriteMachineId] = useMachineFavorites('first');
    const recentMachinePaths = useAuthoringMemoryField('recentMachinePaths');
    const sessionHandoffDefaultsRaw = useSetting('sessionHandoffDefaultsV1');
    const relationshipSummaries = useWorkspaceSyncRelationshipTopology(serverId ?? undefined);
    const sessionHandoffDefaults = React.useMemo(
        () => normalizeSessionHandoffDefaults(sessionHandoffDefaultsRaw),
        [sessionHandoffDefaultsRaw],
    );
    const [openWorkspaceSyncModeMenu, setOpenWorkspaceSyncModeMenu] = React.useState(false);
    const [openAdvancedWorkspaceModeMenu, setOpenAdvancedWorkspaceModeMenu] = React.useState(false);
    const [openDirectTargetModeMenu, setOpenDirectTargetModeMenu] = React.useState(false);

    const allServerMachines = React.useMemo(() => {
        if (!normalizedServerId) return [];
        return [...(resolveServerScopedMachines({
            serverId: normalizedServerId,
            serverIdAliases,
            activeServerId,
            activeMachines: activeServerMachines,
            machineListByServerId: { [normalizedServerId]: scopedMachines },
            machineListStatusByServerId: { [normalizedServerId]: scopedMachineStatus },
        }) ?? [])];
    }, [activeServerId, activeServerMachines, normalizedServerId, scopedMachineStatus, scopedMachines, serverIdAliases]);
    const currentSessionMetadata = React.useMemo(() => {
        if (sessionRecord) return readSessionOwnerMetadataView(sessionRecord);
        if (readSessionMetadataLayoutVersion(sessionRenderable?.metadataLayoutVersion) !== 0) return null;
        return sessionRenderable?.metadata ?? null;
    }, [sessionRecord, sessionRenderable]);
    const resolvedSourceMachineId = React.useMemo(
        () => resolveSessionHandoffPickerSourceMachineId({
            sourceMachineId,
            sessionMetadata: currentSessionMetadata,
        }),
        [currentSessionMetadata, sourceMachineId],
    );
    const sourceMachine = React.useMemo(() => {
        if (!resolvedSourceMachineId) return null;
        return allServerMachines.find((machine: any) => normalizeId(machine?.id) === resolvedSourceMachineId) ?? null;
    }, [allServerMachines, resolvedSourceMachineId]);
    const canAttemptSourceMachine = canAttemptMachineSpawn({
        machine: sourceMachine,
        selectedMachineId: resolvedSourceMachineId,
        scope,
    }) && sourceMachine?.availability?.kind !== 'locked'
        && (!sourceMachine?.access || sourceMachine.access.accessState === 'ready');
    const resolvedSourceRootPath = React.useMemo(
        () => resolveAbsolutePath(
            normalizeId(currentSessionMetadata?.path),
            currentSessionMetadata?.homeDir ?? sourceMachine?.metadata?.homeDir,
        ),
        [currentSessionMetadata, sourceMachine],
    );
    const workspaceSourcePathSafety = React.useMemo(() => {
        const sourceHomeDir = currentSessionMetadata?.homeDir;
        const fallbackSourceHomeDir = sourceMachine?.metadata?.homeDir;
        return evaluateSessionHandoffWorkspaceTransferSourcePathSafety({
            sourcePath: resolvedSourceRootPath,
            sourceHomeDir,
            fallbackSourceHomeDir,
        });
    }, [currentSessionMetadata?.homeDir, resolvedSourceRootPath, sourceMachine?.metadata?.homeDir]);
    const isExternalSession = Boolean(
        readExternalSessionLink(currentSessionMetadata),
    );
    // Which session, and where it runs now (lab scene 4); the Action's own description stays for agents.
    const sessionName = sessionRecord ? getSessionName(sessionRecord, serverId) : sessionRenderable ? getSessionName(sessionRenderable, serverId) : null;
    const sourceMachineName = sourceMachine ? getMachineSentenceName(sourceMachine, undefined, allServerMachines) : currentSessionMetadata?.host ?? null;
    const subtitle = sessionName && sourceMachineName
        ? t('sessionHandoff.sheetSubtitle', { session: sessionName, machine: sourceMachineName })
        : resolveActionDescription(actionSpec) ?? undefined;
    const machines = React.useMemo(() => {
        return allServerMachines.filter((machine: any) => {
            const machineId = normalizeId(machine?.id);
            if (!machineId) return false;
            if (machine?.revokedAt) return false;
            return true;
        });
    }, [allServerMachines]);
    const favoriteMachines = React.useMemo(() => {
        const byId = new Map(machines.map((machine: any) => [machine?.id, machine] as const));
        return favoriteMachineIds.map((id) => byId.get(id)).filter(Boolean) as any[];
    }, [favoriteMachineIds, machines]);

    const recentMachines = React.useMemo(() => {
        return orderMachinesByRecentIds(machines, recentMachineIds);
    }, [machines, recentMachineIds]);

    const [managedTarget, setManagedTarget] = React.useState<ManagedMachineSelectionDraft | null>(null);
    const [machineMenuOpenRequest, requestMachineMenuOpen] = React.useReducer((count: number) => count + 1, 0);
    // A preset's "New machine" review stands in this sheet's place until it is used or left.
    const [configurationRequest, setConfigurationRequest] = React.useState<ManagedMachineConfigurationRequest | null>(null);
    const closeConfiguration = React.useCallback(() => setConfigurationRequest(null), []);
    const phoneLayout = useDeviceType() === 'phone';
    const router = useRouter();
    // The receiving Machine's refusal belongs to the machine it refused; a new choice clears it.
    const [refusalCode, setRefusalCode] = React.useState(inlineErrorCode);
    const [choiceChangedSinceRefusal, setChoiceChangedSinceRefusal] = React.useState(false);
    if (refusalCode !== inlineErrorCode) {
        setRefusalCode(inlineErrorCode);
        setChoiceChangedSinceRefusal(false);
    }
    const machineRefusal = choiceChangedSinceRefusal ? null
        : inlineErrorCode === SESSION_HANDOFF_SANDBOX_PRESET_REQUIRED ? { testID: 'session-handoff-sandbox-preset-required',
            title: t('sessionHandoff.failure.targetRequiresSandboxPreset'), choose: t('sessionHandoff.failure.chooseSandboxPreset') }
        : inlineErrorCode === SESSION_HANDOFF_AGENT_VERSION_UNSUPPORTED ? { testID: 'session-handoff-agent-version',
            title: t('sessionHandoff.failure.targetAgentVersion'), choose: t('sessionHandoff.failure.chooseAnotherMachine') }
        : null;
    const [targetPath, setTargetPath] = React.useState<string | null>(null);
    const { approvalId, openApproval, requestApproval } = useActionApprovalContinuation({
        scopeKey: JSON.stringify([serverId, scope?.accountId, sessionId]),
        serverId: serverId ?? '',
        onExecuted: () => {},
    });
    React.useEffect(() => {
        if (approvalId) openApproval();
    }, [approvalId, openApproval]);
    const sourceWithoutFolder = readSessionDirectoryKind(currentSessionMetadata) === 'managed';
    const selectedMachine = React.useMemo(
        () => machines.find((machine: any) => normalizeId(machine?.id) === normalizeId(selectedMachineId)) ?? null,
        [machines, selectedMachineId],
    );
    const sourceRole = readForeignMachineRole(sourceMachine, scope?.accountId);
    const foreignSource = sourceRole !== undefined;
    const movedSession = sessionRecord ?? sessionRenderable;
    const movesByRecap = Boolean(movedSession && movesSessionByRecap({ session: movedSession, sourceRole,
        targetRole: readForeignMachineRole(selectedMachine, scope?.accountId) }));
    const canAttemptSelectedMachine = managedTarget !== null || canAttemptMachineSpawn({ machine: selectedMachine, selectedMachineId, scope });
    const recentTargetPaths = useStableRecentPathsForMachine({
        machineId: selectedMachineId,
        recentMachinePaths,
        sessionPaths: handoffRecencyReady ? recentPathsForSelectedMachine : null,
        cacheScopeKey: normalizeId(serverId) || null,
    });
    const targetMachineHomeDir = String(selectedMachine?.metadata?.homeDir ?? '').trim() || '/home';
    const resolvedTargetPath = React.useMemo(
        () => resolveAbsolutePath(targetPath?.trim() ?? '', targetMachineHomeDir),
        [targetMachineHomeDir, targetPath],
    );
    const workspaceTargetPathSafety = React.useMemo(
        () => evaluateSessionHandoffWorkspaceTransferSourcePathSafety({
            sourcePath: resolvedTargetPath,
            sourceHomeDir: targetMachineHomeDir,
        }),
        [resolvedTargetPath, targetMachineHomeDir],
    );
    const recentTargetPathOptions = React.useMemo(
        () => recentTargetPaths.map((path, index) => ({ path, lastUsedAt: index })),
        [recentTargetPaths],
    );
    const [selectedRelationshipId, setSelectedRelationshipId] = React.useState<string | null>(null);
    const [selectedLinkedWorkspace, setSelectedLinkedWorkspace] = React.useState(false);
    const handleTargetPathChange = React.useCallback((path: string) => {
        if (awaitingAdmission) return;
        setTargetPath(path.trim() || null);
        setSelectedRelationshipId(null);
        setSelectedLinkedWorkspace(false);
    }, [awaitingAdmission]);
    const isSameMachine = Boolean(resolvedSourceMachineId && selectedMachineId === resolvedSourceMachineId);
    const [transferSessionData, setTransferSessionData] = React.useState(true);
    const existingStateAvailability = useSessionHandoffExistingStateAvailability({ serverId, sourceMachineId: resolvedSourceMachineId, targetMachineId: selectedMachineId });
    const canChooseExistingState = !movesByRecap && !sourceWithoutFolder && !managedTarget && !isSameMachine;
    const existingStateRequested = canChooseExistingState && !transferSessionData;
    const transferChoiceDisabled = awaitingAdmission || existingStateAvailability !== 'available';
    const transferHintKey = existingStateAvailability === 'checking'
        ? 'sessionHandoff.transferSessionData.checking'
        : 'sessionHandoff.transferSessionData.updateRequired';
    const normalizedSourcePath = normalizeLocalPathForComparison(resolvedSourceRootPath);
    const normalizedTargetPath = normalizeLocalPathForComparison(resolvedTargetPath);
    const sameMachineDestinationAllowed = Boolean(normalizedSourcePath && normalizedTargetPath && normalizedTargetPath !== normalizedSourcePath);
    const [workspaceSyncModeOverride, setWorkspaceSyncMode] = React.useState<SessionHandoffWorkspaceMode | null>(null);
    const workspaceSyncMode = sourceWithoutFolder ? 'copy_once' : workspaceSyncModeOverride
        ?? (isSameMachine ? 'none' : managedTarget ? 'copy_once' : sessionHandoffDefaults.workspaceSyncMode);
    const [advancedExpanded, setAdvancedExpanded] = React.useState(
        sessionHandoffDefaults.workspaceSyncMode === 'mirror_exactly' || sessionHandoffDefaults.workspaceSyncMode === 'keep_both_in_sync',
    );
    // Version-controlled files need a Git repository; the choice stays the person's.
    const sourceIsRepo = useSessionProjectScmIsRepo(sessionId, serverId);
    const [contentSelectionOverride, setContentSelection] = React.useState<'git_worktree' | 'all_files' | null>(null);
    const contentSelection = contentSelectionOverride ?? (sourceIsRepo === false ? 'all_files' : 'git_worktree');
    const [includeIgnoredMode, setIncludeIgnoredMode] = React.useState<'exclude' | 'include_selected'>(sessionHandoffDefaults.includeIgnoredMode);
    const [ignoredIncludeGlobsDraft, setIgnoredIncludeGlobsDraft] = React.useState(
        () => sessionHandoffDefaults.ignoredIncludeGlobs.join(', '),
    );
    const ignoredIncludeGlobs = React.useMemo(
        () => parseSessionHandoffIgnoredIncludeGlobs(ignoredIncludeGlobsDraft),
        [ignoredIncludeGlobsDraft],
    );
    const [directTargetMode, setDirectTargetMode] = React.useState<'keep_direct' | 'convert_to_persisted'>(sessionHandoffDefaults.directTargetMode);
    const matchingRelationshipSummaries = React.useMemo(
        () => selectWorkspaceSyncRelationshipSummariesForHandoff(relationshipSummaries, {
            source: {
                serverId: normalizeId(serverId),
                machineId: resolvedSourceMachineId ?? '',
                rootPath: resolvedSourceRootPath,
            },
            target: {
                serverId: normalizeId(serverId),
                machineId: normalizeId(selectedMachineId),
                rootPath: resolvedTargetPath,
            },
        }),
        [relationshipSummaries, resolvedSourceMachineId, resolvedSourceRootPath, resolvedTargetPath, selectedMachineId, serverId],
    );
    const linkedWorkspaceChoice = React.useMemo(
        () => selectWorkspaceSyncLinkedHandoffChoice(relationshipSummaries, {
            source: {
                serverId: normalizeId(serverId),
                machineId: resolvedSourceMachineId ?? '',
                rootPath: resolvedSourceRootPath,
            },
            target: {
                serverId: normalizeId(serverId),
                machineId: normalizeId(selectedMachineId),
                rootPath: resolvedTargetPath,
            },
        }),
        [relationshipSummaries, resolvedSourceMachineId, resolvedSourceRootPath, resolvedTargetPath, selectedMachineId, serverId],
    );
    const selectedRelationshipSummary = React.useMemo(
        () => matchingRelationshipSummaries.find((summary) => summary.relationshipId === selectedRelationshipId) ?? null,
        [matchingRelationshipSummaries, selectedRelationshipId],
    );
    React.useEffect(() => {
        if (selectedRelationshipId && !selectedRelationshipSummary) {
            setSelectedRelationshipId(null);
        }
    }, [selectedRelationshipId, selectedRelationshipSummary]);
    React.useEffect(() => {
        if (selectedLinkedWorkspace && !linkedWorkspaceChoice) setSelectedLinkedWorkspace(false);
    }, [linkedWorkspaceChoice, selectedLinkedWorkspace]);
    const relationshipChoiceItems = React.useMemo(
        () => matchingRelationshipSummaries.map((summary, index) => ({
            id: `existing-relationship-${index}`,
            relationshipId: summary.relationshipId,
            title: relationshipEndpointTitle(summary),
            subtitle: t(resolveWorkspaceSyncModeTranslationKey(summary.relationship.mode) ?? 'workspaceSync.mode.keepSynced'),
        })),
        [matchingRelationshipSummaries],
    );
    const selectedRelationshipChoice = React.useMemo(
        () => relationshipChoiceItems.find((item) => item.relationshipId === selectedRelationshipId) ?? null,
        [relationshipChoiceItems, selectedRelationshipId],
    );
    const selectedWorkspaceSyncMode = React.useMemo(
        () => SESSION_HANDOFF_WORKSPACE_SYNC_MODE_OPTIONS.find((option) => option.id === workspaceSyncMode)
            ?? SESSION_HANDOFF_WORKSPACE_SYNC_MODE_OPTIONS[0],
        [workspaceSyncMode],
    );
    // Files keep coming here from that folder; without another way there, the Session goes back alone.
    const againstOneWayLink = React.useMemo(() => !existingStateRequested && matchingRelationshipSummaries.length === 0 && !linkedWorkspaceChoice
        && isWorkspaceSyncHandoffAgainstOneWayLink(relationshipSummaries, {
            source: {
                serverId: normalizeId(serverId),
                machineId: resolvedSourceMachineId ?? '',
                rootPath: resolvedSourceRootPath,
            },
            target: {
                serverId: normalizeId(serverId),
                machineId: normalizeId(selectedMachineId),
                rootPath: resolvedTargetPath,
            },
        }), [existingStateRequested, linkedWorkspaceChoice, matchingRelationshipSummaries, relationshipSummaries, resolvedSourceMachineId, resolvedSourceRootPath, resolvedTargetPath, selectedMachineId, serverId]);
    const filesStayHere = existingStateRequested || againstOneWayLink;
    const workspacePolicyControlsDisabled = filesStayHere || workspaceSyncMode === 'none';

    const handleCancel = React.useCallback(() => {
        onResolve(null);
        onClose();
    }, [onClose, onResolve]);

    const parsedWorkspaceAction = React.useMemo(() => {
        if (filesStayHere || movesByRecap) return HandoffWorkspaceActionV1Schema.parse({ kind: 'none' });
        if (!sourceWithoutFolder && selectedLinkedWorkspace && linkedWorkspaceChoice) return HandoffWorkspaceActionV1Schema.parse({ kind: 'linked_workspace' });
        const candidate = buildSessionHandoffWorkspaceAction({
            workspaceSyncRelationshipId: sourceWithoutFolder ? undefined : selectedRelationshipSummary?.relationshipId,
            workspaceSyncMode,
            contentSelection: sourceWithoutFolder ? 'all_files' : contentSelection,
            includeIgnoredMode: sourceWithoutFolder ? 'exclude' : includeIgnoredMode,
            ignoredIncludeGlobs: sourceWithoutFolder ? [] : ignoredIncludeGlobs,
        });
        if (!candidate) return null;
        const parsed = HandoffWorkspaceActionV1Schema.safeParse(candidate);
        return parsed.success ? parsed.data : null;
    }, [contentSelection, filesStayHere, ignoredIncludeGlobs, includeIgnoredMode, linkedWorkspaceChoice, movesByRecap, selectedLinkedWorkspace, selectedRelationshipSummary?.relationshipId, sourceWithoutFolder, workspaceSyncMode]);

    const workspaceEngineRequired = !movesByRecap && !sourceWithoutFolder && !filesStayHere && Boolean(selectedRelationshipSummary || selectedLinkedWorkspace || workspaceSyncMode !== 'none');
    const sourceEngineReadiness = useWorkspaceSyncEngineReadiness(
        workspaceEngineRequired && resolvedSourceMachineId
            ? { serverId, machineId: resolvedSourceMachineId }
            : null,
    );
    const targetEngineReadiness = useWorkspaceSyncEngineReadiness(
        workspaceEngineRequired && selectedMachineId
            ? { serverId, machineId: selectedMachineId }
            : null,
    );
    const startReadiness = resolveSessionHandoffStartReadiness({
        targetMachineSelected: Boolean(selectedMachine || managedTarget),
        targetMachineAttemptable: canAttemptSelectedMachine,
        // A recap is read from the Session itself, not from the computer it leaves.
        sourceMachineAttemptable: canAttemptSourceMachine || movesByRecap,
        relationshipRequested: !sourceWithoutFolder && !existingStateRequested && Boolean(selectedRelationshipId || selectedLinkedWorkspace),
        relationshipResolved: Boolean(selectedRelationshipSummary || (selectedLinkedWorkspace && linkedWorkspaceChoice)),
        workspaceActionResolved: Boolean(parsedWorkspaceAction),
        workspaceEngineRequired,
        machineCarrierRequired: Boolean(
            resolvedSourceMachineId
            && (managedTarget || (selectedMachineId && resolvedSourceMachineId !== selectedMachineId))
        ),
        sourcePathAllowed: workspaceSourcePathSafety.allowed,
        // The target daemon allocates a no-folder session's private folder itself.
        targetPathAllowed: sourceWithoutFolder || (
            (!isSameMachine || sameMachineDestinationAllowed && !movesByRecap)
            && (!workspaceEngineRequired || workspaceTargetPathSafety.allowed)
        ),
        sourceEngineReadiness,
        targetEngineReadiness: managedTarget ? null : targetEngineReadiness,
    });
    const blockedReasonKey = resolveSessionHandoffStartBlockedTranslationKey(startReadiness);

    const handleStart = React.useCallback(() => {
        if (awaitingAdmission) return;
        if (!binding?.isCurrent()) return;
        const targetMachineId = normalizeId(selectedMachineId);
        const sourceRootPath = normalizeId(currentSessionMetadata?.path);
        if (!startReadiness.canStart) return;
        if (!targetMachineId && !managedTarget) return;
        if (!canAttemptSelectedMachine) return;
        if (existingStateRequested && existingStateAvailability !== 'available') return;
        if (!sourceWithoutFolder && !existingStateRequested && selectedRelationshipId && !selectedRelationshipSummary) return;
        if (!sourceWithoutFolder && !existingStateRequested && selectedLinkedWorkspace && !linkedWorkspaceChoice) return;
        if (workspaceEngineRequired && !workspaceSourcePathSafety.allowed) return;
        if (workspaceEngineRequired && !sourceWithoutFolder && !workspaceTargetPathSafety.allowed) return;
        if (!parsedWorkspaceAction) return;
        const reviewSummary = sourceWithoutFolder || existingStateRequested ? null : selectedRelationshipSummary ?? (selectedLinkedWorkspace && linkedWorkspaceChoice
            ? relationshipSummaries.find((summary) => linkedWorkspaceChoice.relationshipIds.includes(summary.relationshipId))
            : null);
        onResolve({
            ...(managedTarget ? { managedTarget: {
                draft: managedTarget,
                lifetime: readServerAccountScopeOwnerLifetime(binding),
                onApprovalPending: requestApproval,
            } } : { targetMachineId }),
            stateTransfer: existingStateRequested ? 'existing' : 'transfer',
            targetMachineLabel: managedTarget
                ? readManagedMachineSelectionName(managedTarget)
                : selectedMachine ? getMachineSentenceName(selectedMachine, undefined, allServerMachines) : targetMachineId,
            // The progress dialog's "<session> · <source> → <machine>" line uses the names this sheet shows.
            ...(sessionName ? { sessionLabel: sessionName } : {}),
            ...(sourceMachineName ? { sourceMachineLabel: sourceMachineName } : {}),
            // A no-folder session gets its own private folder on the target; no path is chosen here.
            ...(resolvedTargetPath && !sourceWithoutFolder ? { targetPath: resolvedTargetPath } : {}),
            ...(sourceRootPath ? { sourceRootPath } : {}),
            targetSessionStorageMode: isExternalSession
                ? (directTargetMode === 'convert_to_persisted' ? 'persisted' : 'direct')
                : 'persisted',
            workspaceAction: parsedWorkspaceAction,
            ...(reviewSummary ? { workspaceSyncReviewResource: createWorkspaceSyncConflictDetailsResource(
                reviewSummary,
                selectedLinkedWorkspace && linkedWorkspaceChoice ? linkedWorkspaceChoice.sourceWorkspaceRefId : undefined,
            ) } : {}),
            ...(reviewSummary ? { workspaceSyncReviewRelationshipIds: selectedLinkedWorkspace && linkedWorkspaceChoice
                ? linkedWorkspaceChoice.relationshipIds : [reviewSummary.relationshipId] } : {}),
        });
    }, [awaitingAdmission, binding, canAttemptSelectedMachine, currentSessionMetadata?.path, directTargetMode, existingStateAvailability, existingStateRequested, sourceWithoutFolder, isExternalSession, linkedWorkspaceChoice, managedTarget, onResolve, parsedWorkspaceAction, relationshipSummaries, requestApproval, resolvedTargetPath, selectedLinkedWorkspace, selectedMachine, selectedMachineId, selectedRelationshipId, selectedRelationshipSummary, sessionName, sourceMachineName, startReadiness.canStart, workspaceEngineRequired, workspaceSourcePathSafety.allowed, workspaceTargetPathSafety.allowed]);

    const selectMachine = (machineId: string) => {
        if (awaitingAdmission) return;
        setChoiceChangedSinceRefusal(true);
        setManagedTarget(null);
        setTransferSessionData(true);
        setSelectedMachineId(normalizeId(machineId) || null);
        handleTargetPathChange('');
    };
    const toggleFavorite = (machine: NonNullable<typeof selectedMachine>) => {
        if (awaitingAdmission) return;
        toggleFavoriteMachineId(machine.id);
    };

    const canStart = startReadiness.canStart && (!existingStateRequested || existingStateAvailability === 'available');
    // The source can't hand anything over: the sheet says so once and offers the step that works (continue from
    // its retained history on another machine), never a form that can't succeed.
    // Only a source the inventory shows and the current Account can't reach: an inventory still loading, a
    // presence not yet answered, or an Account binding not yet current isn't a verdict.
    const sourceUnavailable = !movesByRecap && scope !== null && sourceMachine !== null && !canAttemptSourceMachine && !awaitingAdmission
        && resolveMachineReachability(scope, sourceMachine) !== 'unknown';
    const continueElsewhere = React.useCallback(() => {
        if (!binding?.isCurrent()) return;
        // The sheet's Account binding retires with the sheet, so the sheet closes once New Session has opened.
        void openNewSessionSourceContextNavigation({
            sourceSessionId: sessionId,
            forkPoint: { type: 'latest' },
            serverId,
            accountLifetime: readServerAccountScopeOwnerLifetime(binding),
            navigateToNewSession: route => router.push(route as never),
        }).finally(handleCancel);
    }, [binding, handleCancel, router, serverId, sessionId]);

    const footer = React.useMemo(() => {
        const reason = awaitingAdmission ? (
            <Text testID="session-handoff-awaiting-admission" style={phoneLayout ? styles.blockedReasonPhone : styles.blockedReason} accessibilityLiveRegion="polite">
                {t('sessionHandoff.awaitingAdmission')}
            </Text>
        ) : blockedReasonKey && !sourceUnavailable ? (
            <Text
                testID="session-handoff-start-blocked-reason"
                style={phoneLayout ? styles.blockedReasonPhone : styles.blockedReason}
                accessibilityLiveRegion="polite"
            >
                {t(blockedReasonKey)}
            </Text>
        ) : null;
        const actions = [
            <RoundButton key="cancel" display="inverted" title={t(awaitingAdmission || sourceUnavailable ? 'common.close' : 'common.cancel')} onPress={handleCancel} />,
            sourceUnavailable ? null : <RoundButton
                key="start"
                testID="session-handoff-start"
                title={actionTitle}
                onPress={handleStart}
                disabled={!canStart || awaitingAdmission}
                accessibilityHint={awaitingAdmission ? t('sessionHandoff.awaitingAdmission') : blockedReasonKey ? t(blockedReasonKey) : undefined}
            />,
        ];
        return (
            <View style={[styles.footer, phoneLayout && styles.footerPhone]}>
                {reason}
                {actions}
            </View>
        );
    }, [actionTitle, awaitingAdmission, blockedReasonKey, canStart, handleCancel, handleStart, phoneLayout, sourceUnavailable, styles.blockedReason, styles.blockedReasonPhone, styles.footer, styles.footerPhone]);

    const chrome = React.useMemo(() => configurationRequest ? {
        // The same sheet, at the same size, shows the review; its back returns to the handoff choices.
        kind: 'card' as const,
        title: t('managedMachines.picker.newMachine'),
        leading: <ModalBackButton testID="session-handoff-configuration-back" accessibilityLabel={t('common.back')} onPress={closeConfiguration} />,
        // The frame merges chrome: each body names every field the other one sets.
        subtitle: null,
        footer: null,
        testID: 'session-handoff-modal',
        dimensions: { width: HAPPIER_PAGE_METRICS.dialogWidthPx.wide, maxHeightRatio: 0.92 },
        phonePresentation: 'sheet' as const,
    } : {
        kind: 'card' as const,
        title: actionTitle,
        subtitle,
        leading: null,
        testID: 'session-handoff-modal',
        dimensions: { width: HAPPIER_PAGE_METRICS.dialogWidthPx.wide, maxHeightRatio: 0.92 },
        phonePresentation: 'sheet' as const,
        footer,
    }, [actionTitle, closeConfiguration, configurationRequest, footer, subtitle]);

    useModalCardChrome(setChrome, chrome);

    const toggleTransferSessionData = () => { if (!transferChoiceDisabled) setTransferSessionData(!transferSessionData); };
    useCurrentUiContextLocalCommands(configurationRequest ? [
        { key: 'back', title: t('common.back'), invoke: closeConfiguration },
    ] : [
        { key: 'cancel', title: t(awaitingAdmission || sourceUnavailable ? 'common.close' : 'common.cancel'), invoke: handleCancel },
        ...(sourceUnavailable ? [{ key: 'continue', title: t('common.continue'), invoke: continueElsewhere }] : awaitingAdmission ? [] : [
            { key: 'machine', title: t('newSession.selectMachineTitle'), invoke: () => { requestMachineMenuOpen(); } },
            ...(canChooseExistingState && !transferChoiceDisabled ? [{ key: 'transfer-data',
                title: t('sessionHandoff.transferSessionData.title'), invoke: toggleTransferSessionData }] : []),
        ]),
    ], { foregroundOverlay: true });

    if (configurationRequest) return (
        <View style={styles.body}>
            <React.Suspense fallback={null}>
                <ManagedMachineSelectionConfiguration {...configurationRequest} onClose={closeConfiguration} />
            </React.Suspense>
        </View>
    );

    if (sourceUnavailable) return (
        <View style={styles.body}>
            <ItemList presentation="grouped" style={{ paddingTop: 0 }}>
                <SurfaceStateCard
                    testID="session-handoff-retained-history"
                    kind="warning"
                    // The sheet's whole body: why it can't move, then what Continue does, each its own sentence
                    // (a line state would join them with " · ").
                    layout="inline"
                    title={t('machineRequester.handoffUnavailable')}
                    reason={t('machineRequester.resumeElsewhere', { machine: sourceMachine ? getMachineSentenceName(sourceMachine, undefined, allServerMachines) : currentSessionMetadata?.host ?? t('status.unknown') })}
                    action={{ testID: 'session-handoff-retained-history:continue', label: t('common.continue'), onPress: continueElsewhere }}
                />
            </ItemList>
        </View>
    );

    const missingAgent = !choiceChangedSinceRefusal && inlineErrorCode === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING
        ? resolveAgentExecutionTargetFromSessionMetadata(currentSessionMetadata) : null;
    const missingAgentId = missingAgent
        ? resolveBundledAgentRoutingIdV1(missingAgent.identity) ?? buildQualifiedPluginContributionKey(missingAgent.identity) : null;
    const missingAgentMachineName = missingAgentId && selectedMachine ? getMachineSentenceName(selectedMachine, undefined, allServerMachines) : null;

    return (
            <View style={styles.body}>
                <ItemList presentation="grouped" keyboardAware style={{ paddingTop: 0 }} pointerEvents={awaitingAdmission ? 'none' : 'auto'} importantForAccessibility={awaitingAdmission ? 'no-hide-descendants' : 'auto'}>
                    <WorkspaceActivationDestinationFields
                        disabled={awaitingAdmission}
                        machineNotice={machineRefusal ? (
                            <SurfaceStateCard
                                testID={machineRefusal.testID}
                                kind="warning"
                                size="line"
                                title={machineRefusal.title}
                                action={{ testID: `${machineRefusal.testID}:choose`, label: machineRefusal.choose, onPress: requestMachineMenuOpen }}
                            />
                        ) : missingAgent && missingAgentId && selectedMachine && missingAgentMachineName && serverId ? (
                            <>
                                <SurfaceStateCard
                                    testID="session-handoff-agent-missing"
                                    kind="warning"
                                    size="line"
                                    title={t('machineAgents.spawnCliMissing', {
                                        agent: readBundledAgentPresentation(missingAgentId)?.name ?? missingAgent.identity.localId,
                                        machine: missingAgentMachineName,
                                    })}
                                />
                                <React.Suspense fallback={null}>
                                    <LazyAgentSetupForm
                                        testID="session-handoff-agent-setup"
                                        serverId={serverId}
                                        machineId={selectedMachine.id}
                                        machineName={missingAgentMachineName}
                                        agentId={missingAgentId}
                                        definitionId={missingAgent.definitionId}
                                        layout="compact"
                                    />
                                </React.Suspense>
                            </>
                        ) : null}
                        machine={{
                            machines: machines as any, selectedMachine: selectedMachine as any, serverId: serverId ?? undefined,
                            recentMachines: recentMachines as any, favoriteMachines: favoriteMachines as any,
                            showFavorites: favoriteMachines.length > 0, showRecent: recentMachines.length > 0,
                            showSearch: true, presentation: 'dropdown', showCliGlyphs: false,
                            autoDetectCliGlyphs: false, disableOfflineMachines: true,
                            testIdPrefix: 'session-handoff-machine',
                            dropdownTestID: 'session-handoff-machine-dropdown-trigger',
                            dropdownOpenRequest: machineMenuOpenRequest,
                            onSelect: machine => selectMachine(machine.id),
                            onToggleFavorite: toggleFavorite,
                            dropdownSubtitle: managedTarget ? (() => {
                                const name = readManagedMachineSelectionName(managedTarget);
                                return name ? t('sessionHandoff.managedTarget.selected', { name }) : t('managedMachines.picker.newMachine');
                            })()
                                : selectedMachine ? getMachineSentenceName(selectedMachine, undefined, allServerMachines) : undefined,
                            renderDropdownContent: serverId ? ({ maxHeight, requestClose }) => <React.Suspense fallback={null}><SessionHandoffMachineSelectionContent
                                serverId={serverId}
                                machines={machines}
                                selectedMachine={selectedMachine}
                                recentMachines={recentMachines}
                                favoriteMachines={favoriteMachines}
                                selectedManagedMachine={managedTarget}
                                sourceFolder={currentSessionMetadata}
                                onSelectMachine={selectMachine}
                                onSelectManagedMachine={(draft) => {
                                    if (awaitingAdmission || !binding?.isCurrent()) return;
                                    setChoiceChangedSinceRefusal(true);
                                    setSelectedMachineId(null);
                                    setManagedTarget(draft);
                                    setTransferSessionData(true);
                                    handleTargetPathChange(resolvedSourceRootPath);
                                }}
                                onToggleFavorite={toggleFavorite}
                                presentManagedMachineConfiguration={setConfigurationRequest}
                                maxHeight={maxHeight}
                                requestClose={() => requestClose('selection')}
                            /></React.Suspense> : undefined,
                        }}
                        path={{
                            machineHomeDir: targetMachineHomeDir, initialValue: targetPath ?? '',
                            initialSuggestionMode: 'history', favorites: EMPTY_PATH_SELECTION_FAVORITES,
                            recents: recentTargetPathOptions, machineId: selectedMachineId,
                            serverId: normalizeId(serverId) || null,
                            machinePlatform: machineMetadataPlatformToTarget(selectedMachine?.metadata?.platform),
                            onCommit: handleTargetPathChange, onChangeDraftPath: handleTargetPathChange,
                            onRequestClose: ignorePathSelectionRequestClose,
                        }}
                        pathTitle={t('machine.launchNewSessionInDirectory')}
                        fixedFolderLabel={sourceWithoutFolder
                            ? t('session.folderless.privateFolderOn', {
                                machine: selectedMachine ? getMachineSentenceName(selectedMachine, undefined, allServerMachines)
                                    : readManagedMachineSelectionName(managedTarget) ?? normalizeId(selectedMachineId),
                            })
                            : null}
                    />
                    {movesByRecap && (selectedMachine || managedTarget) ? (
                        <NoticeLine
                            testID="session-handoff-goes-on-from-recap"
                            iconName="info"
                            iconColor={theme.colors.text.secondary}
                            title={t('sessionHandoff.goesOnFromRecap', { machine: selectedMachine ? getMachineSentenceName(selectedMachine, undefined, allServerMachines)
                                : readManagedMachineSelectionName(managedTarget) ?? t('managedMachines.picker.newMachine') })}
                            wrap
                        />
                    ) : null}
                    {managedTarget && !movesByRecap ? <ItemGroup>
                        <Item
                            testID="session-handoff-transfer-session-data-new-machine"
                            title={t('sessionHandoff.transferSessionData.title')}
                            subtitle={t('sessionHandoff.transferSessionData.alwaysOnForNewMachine')}
                            subtitleLines={0}
                            // A fact, not an unavailable choice: an info row at full ink whose locked switch only draws.
                            mode="info"
                            rightElement={<Switch value disabled accessibilityLabel={t('sessionHandoff.transferSessionData.title')}
                                accessibilityHint={t('sessionHandoff.transferSessionData.alwaysOnForNewMachine')} />}
                        />
                    </ItemGroup> : null}
                    {canChooseExistingState ? <ItemGroup>
                        <Item
                            title={t('sessionHandoff.transferSessionData.title')}
                            subtitle={t(existingStateAvailability === 'available' ? 'sessionHandoff.transferSessionData.subtitle' : transferHintKey)}
                            rightElement={<Switch testID="session-handoff-transfer-session-data" value={transferSessionData}
                                disabled={transferChoiceDisabled}
                                accessibilityLabel={t('sessionHandoff.transferSessionData.title')}
                                accessibilityHint={transferChoiceDisabled ? t(transferHintKey) : t('sessionHandoff.transferSessionData.subtitle')}
                                onValueChange={(value) => { if (!transferChoiceDisabled) setTransferSessionData(value); }} />}
                            disabled={transferChoiceDisabled}
                            onPress={toggleTransferSessionData}
                            showChevron={false}
                        />
                        {inlineErrorCode === 'existing_session_state_unavailable' ? <Text testID="session-handoff-session-data-error" accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: theme.colors.text.destructive }}>{t('sessionHandoff.transferSessionData.sessionMissing')}</Text> : null}
                    </ItemGroup> : null}
                    {!sourceWithoutFolder && !movesByRecap ? <ItemGroup
                        title={t('settingsSession.handoff.groupTitle')}
                    >
                        <WorkspaceActivationModeField
                            open={openWorkspaceSyncModeMenu}
                            onOpenChange={setOpenWorkspaceSyncModeMenu}
                            selectedId={filesStayHere ? 'none' : selectedLinkedWorkspace && linkedWorkspaceChoice ? 'linked_workspace' : selectedRelationshipChoice?.id ?? workspaceSyncMode}
                            title={filesStayHere ? t('settingsSession.handoff.workspaceMode.title') : selectedLinkedWorkspace && linkedWorkspaceChoice
                                    ? t('settingsSession.handoff.workspaceMode.linkedTitle', { hub: linkedWorkspaceChoice.hubMachineName })
                                    : selectedRelationshipChoice?.title ?? t('settingsSession.handoff.workspaceMode.title')}
                            // The value beside the label names the mode (its menu says what each does); the row
                            // describes only what that value doesn't: why it is locked, or which route it takes.
                            subtitle={existingStateRequested ? t('sessionHandoff.transferSessionData.workspaceRequiresTransfer')
                                : againstOneWayLink ? t('settingsSession.handoff.workspaceMode.linkedOtherDirection') : selectedLinkedWorkspace && linkedWorkspaceChoice
                                    ? linkedWorkspaceChoice.routeLabel
                                    : selectedRelationshipChoice?.subtitle}
                            testID="session-handoff-workspace-sync-mode-trigger"
                            disabled={awaitingAdmission || filesStayHere}
                            items={[
                                ...SESSION_HANDOFF_COMMON_WORKSPACE_SYNC_MODE_OPTIONS.map((item) => ({
                                    id: item.id,
                                    title: t(item.titleKey),
                                    subtitle: t(item.subtitleKey),
                                })),
                                ...relationshipChoiceItems.map(({ id, title, subtitle }) => ({ id, title, subtitle })),
                                ...(linkedWorkspaceChoice ? [{
                                    id: 'linked_workspace',
                                    title: t('settingsSession.handoff.workspaceMode.linkedTitle', { hub: linkedWorkspaceChoice.hubMachineName }),
                                    subtitle: linkedWorkspaceChoice.routeLabel,
                                }] : []),
                            ]}
                            onSelect={(itemId) => {
                                if (awaitingAdmission || filesStayHere) return;
                                const relationshipChoice = relationshipChoiceItems.find((item) => item.id === itemId);
                                if (relationshipChoice) {
                                    setSelectedRelationshipId(relationshipChoice.relationshipId);
                                    setSelectedLinkedWorkspace(false);
                                    setOpenWorkspaceSyncModeMenu(false);
                                    return;
                                }
                                if (itemId === 'linked_workspace' && linkedWorkspaceChoice) {
                                    setSelectedRelationshipId(null);
                                    setSelectedLinkedWorkspace(true);
                                    setOpenWorkspaceSyncModeMenu(false);
                                    return;
                                }
                                setSelectedRelationshipId(null);
                                setSelectedLinkedWorkspace(false);
                                setWorkspaceSyncMode(itemId as SessionHandoffWorkspaceMode);
                                setOpenWorkspaceSyncModeMenu(false);
                            }}
                        />
                        {!selectedRelationshipSummary && !selectedLinkedWorkspace && !againstOneWayLink ? <ExpandableItem
                            testID="session-handoff-advanced"
                            expanded={advancedExpanded}
                            onExpandedChange={(expanded) => { if (!awaitingAdmission) setAdvancedExpanded(expanded); }}
                            header={(state) => (
                                <Item
                                    {...state.headerProps}
                                    title={t('settingsSession.handoff.advanced.title')}
                                    subtitle={t('settingsSession.handoff.advanced.subtitle')}
                                />
                            )}
                        >
                            <ItemGroup>
                                <WorkspaceActivationModeField
                                    open={openAdvancedWorkspaceModeMenu}
                                    onOpenChange={setOpenAdvancedWorkspaceModeMenu}
                                    selectedId={existingStateRequested ? 'none' : workspaceSyncMode}
                                    title={t('settingsSession.handoff.advanced.modeTitle')}
                                    subtitle={t(existingStateRequested ? 'sessionHandoff.transferSessionData.workspaceRequiresTransfer' : selectedWorkspaceSyncMode.subtitleKey)}
                                    testID="session-handoff-advanced-workspace-mode-trigger"
                                    disabled={awaitingAdmission || existingStateRequested}
                                    items={SESSION_HANDOFF_ADVANCED_WORKSPACE_SYNC_MODE_OPTIONS.map((item) => ({
                                        id: item.id,
                                        title: t(item.titleKey),
                                        subtitle: t(item.subtitleKey),
                                    }))}
                                    onSelect={(itemId) => {
                                        if (awaitingAdmission || existingStateRequested) return;
                                        setSelectedRelationshipId(null);
                                        setWorkspaceSyncMode(itemId as SessionHandoffWorkspaceMode);
                                        setOpenAdvancedWorkspaceModeMenu(false);
                                    }}
                                />
                                <WorkspaceActivationContentPolicyFields
                                    contentSelection={contentSelection}
                                    onContentSelectionChange={setContentSelection}
                                    includeIgnoredMode={includeIgnoredMode}
                                    onIncludeIgnoredModeChange={setIncludeIgnoredMode}
                                    patternsDraft={ignoredIncludeGlobsDraft}
                                    onPatternsDraftChange={setIgnoredIncludeGlobsDraft}
                                    disabled={workspacePolicyControlsDisabled || awaitingAdmission}
                                    testIdPrefix="session-handoff"
                                />
                            </ItemGroup>
                        </ExpandableItem> : null}
                    </ItemGroup> : null}
                    {managedTarget ? (
                        <NoticeLine
                            testID="session-handoff-managed-creates-first"
                            iconName="info"
                            iconColor={theme.colors.text.secondary}
                            title={t('sessionHandoff.managedTarget.createsFirst')}
                            wrap
                        />
                    ) : null}
                    {isExternalSession ? (
                        <ItemGroup
                            title={t('settingsSession.handoff.directTargetMode.groupTitle')}
                            description={t('settingsSession.handoff.directTargetMode.groupFooter')}
                        >
                            <DropdownMenu
                                open={openDirectTargetModeMenu}
                                onOpenChange={setOpenDirectTargetModeMenu}
                                variant="selectable"
                                search={false}
                                selectedId={directTargetMode}
                                showCategoryTitles={false}
                                matchTriggerWidth={true}
                                connectToTrigger={true}
                                rowKind="item"
                                itemTrigger={{
                                    title: t('settingsSession.handoff.directTargetMode.title'),
                                    subtitle: t('settingsSession.handoff.directTargetMode.subtitle'),
                                    itemProps: { disabled: awaitingAdmission },
                                }}
                                items={SESSION_HANDOFF_DIRECT_TARGET_MODE_OPTIONS.map((item) => ({
                                    id: item.id,
                                    title: t(item.titleKey),
                                    subtitle: t(item.subtitleKey),
                                }))}
                                onSelect={(itemId) => {
                                    if (awaitingAdmission) return;
                                    setDirectTargetMode(itemId as 'keep_direct' | 'convert_to_persisted');
                                    setOpenDirectTargetModeMenu(false);
                                }}
                            />
                        </ItemGroup>
                    ) : null}
                </ItemList>
            </View>
    );
}
