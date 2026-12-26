import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import { isJsonObject } from '@happier-dev/protocol/json/strictJsonValue';
import * as React from 'react';
import { usePluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import { openChatWithFindSeed } from '@/components/appShell/panes/fileFindSeedHandoff';
import { Platform, View } from 'react-native';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { COMMAND_SURFACE_DETAIL_PANE, type CommandSurfaceLayout } from '@/modal/components/card/commandSurfaceCard';
import { useDeviceType } from '@/utils/platform/responsive';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { useKeyboardShortcutLabel } from '@/keyboard/shortcutLabels';
import { useKeyboardShortcutAssignment } from '@/components/settings/keyboard/useKeyboardShortcutAssignment';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { useRouter } from 'expo-router';

import { isMemoryDocumentSearchHitV1, isMemoryExternalTranscriptSearchHitV1, isMemorySessionSearchHitV1, type MemorySearchCorpusV1, type MemorySearchHitV1 } from '@happier-dev/protocol/memory/memorySearch';
import { normalizeMemorySearchSessionId } from '@/sync/domains/memory/applyMemorySearchSessionEligibility';

import { useAppShellPluginUiProjection, useAppShellPluginUiProjectionSubscription } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { usePluginUiClientExecutableRegistrationRevision } from '@/components/plugins/reactNative/clientExecutableContributions';
import { useOptionalCurrentUiContextReader } from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import { PLUGIN_SEARCH_SECTIONS, useScopedPluginUiProjection } from '@/components/plugins/projection/useScopedPluginUiProjection';
import { usePluginSurfaceDestinationNavigationBinding } from '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation';
import type { Command } from '@/components/appShell/commandPalette/types';
import { readCommandPaletteOptionCommand, type CommandPaletteOptionActions } from '@/components/appShell/commandPalette/buildCommandPaletteSelectionListSections';
import { Modal } from '@/modal';
import { alertActionExecutionFailure } from '@/sync/ops/actions/alertActionExecutionFailure';
import { useNavigateToSession } from '@/hooks/session/useNavigateToSession';
import { useAuth } from '@/auth/context/AuthContext';
import { setActiveServerAndSwitch } from '@/sync/domains/server/activeServerSwitch';
import { resolveRoutineServerSelectionScope } from '@/sync/domains/server/selection/serverSelectionScope';
import { isDesktopHost } from '@/utils/platform/desktopHost';
import { createPluginConnectionSettlement } from '@/components/plugins/surfaces/connectionSettlement';
import type { PluginSurfaceOpenHandler } from '@/components/plugins/surfaces/openPluginSurface';
import { useSessionRecordingVisibility } from '@/hooks/session/useSessionListRecordingPrivacy';
import { readSessionRecordingVisibility } from '@/sync/store/sessionRecordingVisibility';
import { demandSessionListContent } from '@/sync/domains/session/useSessionContentDemand';
import { useOptionalAppPaneContext } from '@/components/appShell/panes/AppPaneProvider';
import { useResolvedSettingsPageCatalog } from '@/components/settings/catalog/runtime/useResolvedSettingsPageCatalog';
import type { ResolvedSettingsPageNode } from '@/components/settings/catalog/types';
import { buildSettingsSearchRows, indexSettingsSearchPages } from '@/components/settings/shell/settingsSearchRows';
import {
    SelectionList,
    createDefaultDynamicSectionCache,
    type SelectionListDynamicSectionCache,
    type SelectionListOption,
    type SelectionListFilter,
    type SelectionListInputBehavior,
    type SelectionListStep,
    type SelectionListSectionDescriptor,
} from '@/components/ui/selectionList';
import {
    useSessionJoinFacts,
    useSessionOrganizationProjections,
    useActiveMachineFacts,
    useMachineListByServerId,
    useScopedMachineNameInventories,
} from '@/sync/store/hooks';
import { getSyncSingleton } from '@/sync/runtime/getSyncSingleton';
import { areServerAccountScopesEqual, createServerAccountScope, readServerAccountScopeOwnerLifetime } from '@/sync/domains/scope/serverAccountScope';
import { useActiveServerAccountScope, useWorkspaceRefs, storage, useStorage } from '@/sync/domains/state/storage';

import {
    captureActiveServerAccountScopeLifetime,
    type ActiveServerAccountScopeLifetime,
} from '@/sync/domains/scope/activeServerAccountScope';
import {
    useServerCredentialAccountScopes,
    type ServerCredentialAccountScopeBinding,
} from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { searchConversationsForAccount } from '@/sync/ops/searchConversations';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
import { describeConversationSearchCoverage } from './conversationSearchCoverage';
import { openConversationSearchResult } from '@/sync/ops/openConversationSearchResult';
import { useConversationSearch } from '@/sync/domains/search/useConversationSearch';
import { hasConversationSearchScanFallback } from '@/sync/domains/search/searchConversations';
import {
    useMemorySearchProvider,
} from '@/sync/domains/memory/useMemorySearchProvider';
import {
    captureMemorySearchSessionReadAuthority,
    readMemorySearchSessionForServerScope,
    type MemorySearchSessionRead,
} from '@/sync/domains/memory/hydrateMemorySearchSessionTargets';
import { searchWorkspaceFiles, workspaceFileSearchCache } from '@/sync/domains/workspaces/files/workspaceFileSearch';
import { searchWorkspaceFileContents } from '@/sync/domains/workspaces/files/workspaceFileContentSearch';
import { useWorkspaceReplace, type WorkspaceReplaceMatcher } from '@/sync/domains/workspaces/files/workspaceFileReplace';
import { unsavedWorkspaceFilePaths } from '@/components/appShell/panes/details/workspace/detailsTabChrome';
import { useKeyboardShortcutHandlers } from '@/keyboard/KeyboardShortcutProvider';
import { useReplaceUndoOnClose } from './replace/useReplaceUndoOnClose';
import { buildReplaceReviewSections, REPLACE_OPTION_PREFIX, ReplaceField, ReplaceFooterAction, ReplaceResultSummary } from './replace/replaceReview';
import { boundedReplyHints } from './searchBoundedReplyHints';
import { parseSearchFileTarget } from '@/utils/url/sessionFileDeepLink';
import { resolveMachineAbsolutePath } from '@/sync/domains/fileSystem/resolveMachineAbsolutePath';
import { isAbsoluteLocalPath, resolvePathRelativeToRoot } from '@/utils/path/resolvePathRelativeToRoot';
import { IconButton } from '@/components/ui/buttons/IconButton';
import { Text } from '@/components/ui/text/Text';
import { searchWorkspaceCommits } from '@/scm/search/searchWorkspaceCommits';
import { readMachineControlTargetForSession } from '@/sync/ops/sessionMachineTarget';
import { resolveWorkspaceTargetForSession } from '@/sync/domains/session/resolveWorkspaceTargetForSession';
import { createWorkspaceRefScopeFinder, findWorkspaceRefByScope } from '@/sync/domains/workspaces/workspaceRefs';
import type { WorkspaceRefV1 } from '@/sync/domains/workspaces/workspaceRefModel';
import { useMachinePresenceSummaries, useMachinePresenceSummary, type MachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { resolveVisibleMachinesForActiveServerFromState } from '@/sync/store/domains/machines/resolveMachinesForActiveServerFromState';
import { isWorkspaceScopeReachable } from '@/sync/domains/workspaces/workspaceReachability';
import { getSessionName } from '@/utils/sessions/sessionUtils';
import { useSessionSearchContentDemand, useSessionSearchInventory } from './useSessionSearchInventory';
import { readSessionWorkStatusFacts } from '@/components/work/status/sessionWorkStatusFacts';
import { isWorkStatusNeedsYou, resolveWorkStatusTone } from '@/components/work/status/resolveWorkStatusTone';
import { Icon } from '@/components/ui/icons/Icon';
import { SegmentedTabBar } from '@/components/ui/navigation/SegmentedTabBar';
import { getMachineSentenceName, resolveMachineDisplayNames, resolveSettledMachineDisplayNames } from '@/utils/sessions/machineDisplayNames';
import { t } from '@/text';
import { transcriptSearchUnavailableHint } from './transcriptSearchUnavailableHint';
import { presentCommitSearchFailure, presentContentSearchError, presentFileSearchError } from './universalSearchMachineFailures';
import { readSessionListRowsForServerId } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import { readSessionRowPresentationAgentId } from '@/sync/domains/session/presentation/readSessionPresentationAgentId';
import {
    buildCanonicalSessionListPrimarySearchText,
    buildCanonicalSessionListSearchText,
} from '@/components/sessions/shell/useSessionListSearchTextByKey';
import { buildSessionOrganizationListViewState } from '@/sync/domains/session/organization/viewState';
import { sessionTagKey } from '@/components/sessions/shell/sessionTagUtils';
import type { TerminalJumpTarget } from '@/components/sessions/terminal/jump/terminalJumpTarget';
import { useTerminalJumpStep } from '@/components/sessions/terminal/jump/useTerminalJumpStep';
import { useTerminalJumpScopeChrome } from '@/components/sessions/terminal/jump/useTerminalJumpScopeChrome';

import { activateUniversalSearchResult } from './activateUniversalSearchResult';
import { readUniversalSearchHomeName } from './universalSearchOptionProjection';
import { useWorkspaceFileOpener } from '@/components/workspaces/files/useWorkspaceFileOpener';
import {
    applyUniversalSearchQueryPresentation,
    buildUniversalSearchBaseSections,
    buildUniversalSearchSections,
    EMPTY_QUERY_RECENT_LIMIT,
    EXTERNAL_CONVERSATION_SEARCH_OPTION_ID,
    ALL_FILE_MATCHES_OPTION_ID,
    MORE_FILES_OPTION_ID,
    FILE_CONTENT_FOLDER_OPTION_PREFIX,
    findCommandForOptionId,
    type UniversalSearchFolderSuggestion,
    type UniversalSearchProjectEntity,
    type UniversalSearchSessionEntity,
    type UniversalSearchSettingsPageEntity,
    type UniversalSearchSource,
} from './buildUniversalSearchSections';
import { ExternalConversationSearchResults, type ExternalConversationSearchResultsProps } from './ExternalConversationSearchResults';
import { buildPluginSearchProviderSections, type PluginSearchActivationOutcome } from './pluginSearchProviderSections';
import {
    buildUniversalSearchScopeKey,
    buildUniversalSearchWorkspaceScopeKey,
    buildUniversalSearchSessionTitleKey,
    buildUniversalSearchOptionId,
    UNIVERSAL_SEARCH_SOURCE_IDS,
    UNIVERSAL_SEARCH_PAGE_SIZE,
    type UniversalSearchResult,
} from './universalSearchResult';
import { UniversalSearchNativeHost } from './native/UniversalSearchNativeHost';
import { runUniversalSearchActivation } from './runUniversalSearchActivation';
import { isUniversalSearchTargetCurrent } from './isUniversalSearchTargetCurrent';
import { prepareUniversalSearchResult } from './prepareUniversalSearchResult';
import { buildUniversalSearchWorkspaceFileResults } from './workspaceFileSearchResults';
import { useQuickOpenFileSources } from '@/components/workspaces/files/useQuickOpenEmptyState';
import { createSessionPaneScopeId } from '@/components/sessions/panes/sessionPaneScopeId';
import { buildProjectPaneScopeId } from '@/components/projects/detail/projectPaneScope';
import { buildDetailsWorkspaceStateView } from '@/components/appShell/panes/details/workspace/detailsWorkspaceSelectors';
import { resolveOpenDetailsFilePath } from '@/components/workspaces/files/resolveOpenDetailsFilePath';
import { matchWorkspaceFileNames } from '@/sync/domains/workspaces/files/workspaceFileSearchMatcher';
import { selectRecentWorkspaceFiles, workspacePathToFileSearchItem } from '@/sync/domains/workspaces/files/recentWorkspaceFiles';
import { resolveWorkspaceFileQueryLimit, resolveWorkspaceFileSearchPageAvailability, type WorkspaceFileQueryPaging } from '@/sync/domains/workspaces/files/workspaceFileSearchPaging';
import { tryBuildWorkspaceCacheKey, workspaceScopeFromProject } from '@/sync/domains/workspaces/workspaceScope';
import { createWorkspaceSymbolSearchSource, type WorkspaceSymbolSearchInput } from './workspaceSymbolSearchSource';
import { useOpenProject } from '@/components/projects/useOpenProject';
import { useAddressedProjectCheckoutCensuses } from '@/components/projects/detail/useAddressedProjectCheckoutCensus';
import { isProjectAccountRowsCensusComplete } from '@/sync/store/domains/projectAccountRows';
import { useServerProfilesGeneration } from '@/hooks/server/useServerProfilesGeneration';
import {
    areServerProfileIdentifiersEquivalent,
    getActiveServerSnapshot,
    subscribeActiveServer,
    listServerProfiles,
    resolveServerProfileScopeId,
    resolveServerProfileScopeIdForIdentifier,
} from '@/sync/domains/server/serverProfiles';
import {
    canonicalizeUniversalSearchScopeSeed,
    type UniversalSearchScopeSeed,
    type UniversalSearchSourceFocus,
} from './UniversalSearchRuntimeContext';
import { resolveHomeDisplayLabel } from '@/components/settings/server/homeDisplayName';
import { formatPathRelativeToHome } from '@/utils/sessions/formatPathRelativeToHome';
import { Typography } from '@/constants/Typography';
import {
    buildUniversalSearchScopeChoices,
    buildUniversalSearchScopeKeyFromSeed,
} from './universalSearchScope';

const styles = StyleSheet.create(() => ({
    root: { flex: 1, minHeight: 0, width: '100%' },
}));

type PendingActivation = Readonly<{
    run(): Promise<PluginSearchActivationOutcome>;
    machineClientPluginId?: string;
}>;
const MEMORY_SEARCH_CORPORA: readonly MemorySearchCorpusV1[] = ['documents', 'sessions', 'external_transcripts'];
const sameMachineReachability = (left: MachinePresenceSummary, right: MachinePresenceSummary) =>
    left.reachability === right.reachability;

function useUniversalSearchDynamicCache(
    scope: UniversalSearchScopeSeed,
    credentialBinding: ServerCredentialAccountScopeBinding | null,
    pluginAccountLifetime: ActiveServerAccountScopeLifetime | null,
    pluginAccountLifetimeRevision: number,
): SelectionListDynamicSectionCache {
    const key = `${scope.serverId ?? ''}\u0000${scope.accountId ?? ''}\u0000${credentialBinding?.revision ?? -1}\u0000${pluginAccountLifetimeRevision}`;
    const cache = React.useMemo(() => createDefaultDynamicSectionCache(), [key]);
    React.useEffect(() => {
        const credentialRetirement = credentialBinding?.onRetire(() => cache.clear()) ?? null;
        const pluginRetirement = pluginAccountLifetime?.onRetire(() => cache.clear()) ?? null;
        return () => {
            credentialRetirement?.dispose();
            pluginRetirement?.dispose();
            cache.clear();
        };
    }, [cache, credentialBinding, key, pluginAccountLifetime]);
    return cache;
}

const EMPTY_SESSION_ENTITIES: readonly UniversalSearchSessionEntity[] = [];

/**
 * Per-row results kept while every other input of their derivation is unchanged. The store keeps an
 * unchanged Session row's identity, so a list publish derives again only the rows it replaced.
 */
function useRowDerivationCache<Value>(inputs: readonly unknown[]): WeakMap<object, Value> {
    const cache = React.useRef<Readonly<{ inputs: readonly unknown[]; byRow: WeakMap<object, Value> }> | null>(null);
    const current = cache.current;
    if (current && current.inputs.length === inputs.length && current.inputs.every((input, index) => input === inputs[index])) {
        return current.byRow;
    }
    const byRow = new WeakMap<object, Value>();
    cache.current = { inputs, byRow };
    return byRow;
}

function useCurrentPluginAccountLifetime(): Readonly<{
    lifetime: ActiveServerAccountScopeLifetime | null;
    revision: number;
}> {
    const [, renderRetirement] = React.useReducer((value: number) => value + 1, 0);
    const lifetime = captureActiveServerAccountScopeLifetime();
    const identity = React.useRef({ lifetime, revision: 0 });
    if (identity.current.lifetime !== lifetime) {
        identity.current = { lifetime, revision: identity.current.revision + 1 };
    }
    React.useEffect(() => {
        if (!lifetime) return;
        const retirement = lifetime.onRetire(renderRetirement);
        return () => retirement.dispose();
    }, [lifetime]);
    return { lifetime, revision: identity.current.revision };
}

/** Every catalog page by id, so a settings result stays current only while its page is offered. */
function settingsPageNodesById(nodes: readonly ResolvedSettingsPageNode[]): ReadonlyMap<string, ResolvedSettingsPageNode> {
    const result = new Map<string, ResolvedSettingsPageNode>();
    const visit = (items: readonly ResolvedSettingsPageNode[]) => {
        for (const item of items) {
            result.set(item.id, item);
            if (item.children) visit(item.children);
        }
    };
    visit(nodes);
    return result;
}

function memoryHitResult(hit: MemorySearchHitV1, serverId: string, accountId: string, title: string, query: string): UniversalSearchResult {
    const sessionId = normalizeMemorySearchSessionId(hit.sessionId);
    return {
        id: `${sessionId}:${hit.seqFrom}:${hit.seqTo}`,
        scopeKey: buildUniversalSearchScopeKey([accountId, serverId, sessionId, hit.seqFrom, hit.seqTo]),
        sourceId: UNIVERSAL_SEARCH_SOURCE_IDS.transcript,
        kind: 'message',
        title,
        subtitle: hit.summary,
        target: { kind: 'session', serverId, accountId, sessionId, seq: hit.seqFrom,
            find: { query, options: { matchCase: false, regex: false }, target: { kind: 'seq', seq: hit.seqFrom } } },
    };
}

export type UniversalSearchControllerProps = Readonly<{
    commands: readonly Command[];
    /** An imperative modal receives the opener captured by its retained Workspace owner. */
    openWorkspaceFile?: ReturnType<typeof useWorkspaceFileOpener>['open'];
    /** P7/PAGE supplies the existing active document holder; Search never loads a second document. */
    symbols?: WorkspaceSymbolSearchInput;
    initialQuery?: string;
    initialSource?: UniversalSearchSourceFocus;
    /** Open Text in files with the Replace field shown (⌘⇧H). */
    initialReplace?: boolean;
    activeSessionId?: string | null;
    initialScope?: UniversalSearchScopeSeed;
    /** Generic palette discovery spans credential-bound Homes; explicit source searches retain their scope. */
    sessionDiscoveryScope?: 'allHomes';
    /** Open in the Terminals scope of this session pane (Jump to a terminal, terminal lab B4). */
    terminalJump?: TerminalJumpTarget;
    presentation: 'modal' | 'route';
    /** The frame the card needs: compact for everything, `detail` while a detail column sits beside the list. */
    onSurfaceLayoutChange?(layout: CommandSurfaceLayout): void;
    /** Demand saved workflow definitions lazily once a query needs them. */
    onDemandSavedWorkflows?(): void;
    onRequestClose(): void;
}>;

function resolveInitialScope(props: Pick<UniversalSearchControllerProps, 'activeSessionId' | 'initialScope'>): UniversalSearchScopeSeed {
    if (props.initialScope) return canonicalizeUniversalSearchScopeSeed(props.initialScope);
    const activeAccountScope = captureActiveServerAccountScopeLifetime()?.scope;
    return canonicalizeUniversalSearchScopeSeed({
        accountId: activeAccountScope?.accountId ?? null,
        serverId: activeAccountScope?.serverId ?? null,
        sessionId: props.activeSessionId ?? null,
        machineId: null,
        rootPath: null,
    });
}

export function UniversalSearchController(props: UniversalSearchControllerProps): React.ReactElement {
    const { theme } = useUnistyles();
    const { open: inheritedOpenFile } = useWorkspaceFileOpener();
    const openFile = props.openWorkspaceFile ?? inheritedOpenFile;
    const deviceType = useDeviceType();
    const textInFilesShortcut = useKeyboardShortcutLabel('search.textInFiles');
    const { assignShortcut } = useKeyboardShortcutAssignment();
    const [scope, setScope] = React.useState<UniversalSearchScopeSeed>(() => resolveInitialScope(props));
    const [scopeChosen, setScopeChosen] = React.useState(false);
    const [scopePickerOpen, setScopePickerOpen] = React.useState(false);
    const startsInSymbols = props.initialSource === 'files' && props.initialQuery?.startsWith('@') === true;
    const [query, setQuery] = React.useState(() => startsInSymbols ? props.initialQuery!.slice(1) : props.initialQuery ?? '');
    const [source, setSource] = React.useState<UniversalSearchSourceFocus | undefined>(startsInSymbols ? 'symbols' : props.initialSource);
    const activationGeneration = React.useRef(0);
    // Handlers handed to the list keep one identity for the controller's lifetime: every row receives
    // `onSelect`, so a new identity on any controller render would re-render each visible row.
    // A nested step (a command's second step) searches on its own. The root keeps the query that
    // opened the step, so the row it came from stays put and going back returns to that query.
    const [nestedStepQuery, setNestedStepQuery] = React.useState<string | null>(null);
    const changeQuery = useEventCallback((value: string) => {
        activationGeneration.current += 1;
        if (nestedStepQuery !== null) setNestedStepQuery(value);
        else if (source === 'files' && value.startsWith('@')) {
            setSource('symbols');
            setQuery(value.slice(1));
        } else setQuery(value);
    });
    const requestClose = useEventCallback(() => {
        activationGeneration.current += 1;
        props.onRequestClose();
    });
    const [matchCase, setMatchCase] = React.useState(false);
    const [regex, setRegex] = React.useState(false);
    // Opening Replace explicitly arms the review, including deletion with an empty replacement.
    const [replaceOpen, setReplaceOpen] = React.useState(() => props.initialReplace === true && props.initialSource === 'fileContent');
    const [replacement, setReplacement] = React.useState('');
    const replaceToggledOpen = React.useRef(false);
    const [selectedOptionId, setSelectedOptionId] = React.useState<string | null>(null);
    const [externalConversationSearch, setExternalConversationSearch] = React.useState<Pick<ExternalConversationSearchResultsProps, 'target' | 'query' | 'machineLabel' | 'accountLifetime'> | null>(null);
    // The Terminals scope (Jump): one session's terminals until the person drops the scope with ⌫
    // on an empty field or the chip's ×, then the ordinary search over everything.
    const [terminalScope, setTerminalScope] = React.useState<TerminalJumpTarget | null>(() => props.terminalJump ?? null);
    const terminalJump = useTerminalJumpStep({ target: terminalScope, query });
    const committedResultRef = React.useRef<UniversalSearchResult | null>(null);
    const commitSearchResult = React.useCallback((result: UniversalSearchResult) => {
        committedResultRef.current = result;
    }, []);
    const committedPluginActivationRef = React.useRef<PendingActivation | null>(null);
    const profilesGeneration = useServerProfilesGeneration();
    const profiles = React.useMemo(() => listServerProfiles(), [profilesGeneration]);
    const profileServerIds = React.useMemo(() => profiles.map(resolveServerProfileScopeId), [profiles]);
    const credentialBindings = useServerCredentialAccountScopes(profileServerIds);
    const selectedCredentialBinding = scope.serverId
        ? credentialBindings.get(scope.serverId) ?? null
        : null;
    const selectedCredentialIsCurrent = selectedCredentialBinding?.isCurrent() === true
        && selectedCredentialBinding.accountId === scope.accountId;
    React.useEffect(() => {
        if (!externalConversationSearch) return;
        const retirement = externalConversationSearch.accountLifetime.onRetire(() => setExternalConversationSearch(null));
        return () => retirement.dispose();
    }, [externalConversationSearch]);
    React.useEffect(() => {
        if (!scope.serverId || !selectedCredentialBinding || scope.accountId === selectedCredentialBinding.accountId) return;
        setScope((current) => current.serverId === scope.serverId
            ? { ...current, accountId: selectedCredentialBinding.accountId }
            : current);
    }, [scope.accountId, scope.serverId, selectedCredentialBinding]);
    const hasRemoteSearchQuery = query.trim().length > 0;
    const hasSessionDiscoveryQuery = source === undefined && terminalScope === null && hasRemoteSearchQuery;
    const memoryProvider = useMemorySearchProvider(scope.serverId
        ? { kind: 'exact', serverId: scope.serverId, machineId: scope.machineId }
        : { kind: 'none' }, { enabled: hasSessionDiscoveryQuery, corpora: MEMORY_SEARCH_CORPORA, conversationSearch: true });
    const homeCredentialRevision = selectedCredentialBinding?.revision ?? -1;
    const pluginAccount = useCurrentPluginAccountLifetime();
    const dynamicSectionCache = useUniversalSearchDynamicCache(
        scope,
        selectedCredentialBinding,
        pluginAccount.lifetime,
        pluginAccount.revision,
    );
    const navigateToSession = useNavigateToSession();
    const paneContext = useOptionalAppPaneContext();
    const router = useRouter();
    const openProject = useOpenProject();
    const settingsCatalog = useResolvedSettingsPageCatalog();
    const sessions = useSessionJoinFacts();
    const isSessionVisible = useSessionRecordingVisibility();
    const canonicalScopeServerId = scope.serverId
        ? resolveServerProfileScopeIdForIdentifier(scope.serverId)
        : null;
    const discoverAcrossHomes = props.sessionDiscoveryScope === 'allHomes' && !scopeChosen && hasSessionDiscoveryQuery;
    const discoveryBindings = React.useMemo(() => discoverAcrossHomes
        ? [...credentialBindings.values()].filter(binding => binding.isCurrent())
        : selectedCredentialIsCurrent && selectedCredentialBinding ? [selectedCredentialBinding] : [],
    [discoverAcrossHomes, credentialBindings, selectedCredentialBinding, selectedCredentialIsCurrent]);
    const [discoverHydratedSessions, setDiscoverHydratedSessions] = React.useState(false);
    const { rows: sessionListRowsByServerId, serverIds: sessionSearchServerIds, status: sessionInventoryStatus } = useSessionSearchInventory({
        bindings: discoveryBindings, discover: hasSessionDiscoveryQuery,
        discoverHydrated: discoverHydratedSessions,
    });
    const dirtyTargetMachineLists = useMachineListByServerId();
    const dirtyTargetMachineListStatus = useStorage(state => state.machineListStatusByServerId);
    const activeWorkspaceRefs = useWorkspaceRefs();
    const activeProjectScope = useActiveServerAccountScope();
    const addressedProjectBindings = React.useMemo(() => terminalScope ? [] : discoveryBindings.filter(binding =>
        binding.accountId !== activeProjectScope?.accountId
        || !areServerProfileIdentifiersEquivalent(binding.serverId, activeProjectScope.serverId)),
    [activeProjectScope, discoveryBindings, terminalScope]);
    const addressedProjectCensuses = useAddressedProjectCheckoutCensuses(addressedProjectBindings);
    const workspaceRefs = React.useMemo(() => {
        if (addressedProjectBindings.length === 0) return activeWorkspaceRefs;
        const addressedServerIds = new Set(addressedProjectBindings.map(binding => binding.serverId));
        return [
            ...activeWorkspaceRefs.filter(ref => !addressedServerIds.has(resolveServerProfileScopeIdForIdentifier(ref.serverId))),
            ...addressedProjectBindings.flatMap(binding => binding.isCurrent()
                ? addressedProjectCensuses.get(binding)?.workspaceRefs.filter(ref => areServerProfileIdentifiersEquivalent(ref.serverId, binding.serverId)) ?? []
                : []),
        ];
    }, [activeWorkspaceRefs, addressedProjectBindings, addressedProjectCensuses]);
    const projectInventoryStatus = addressedProjectBindings.some(binding => !addressedProjectCensuses.has(binding))
        ? 'loading'
        : addressedProjectBindings.some(binding => !isProjectAccountRowsCensusComplete(addressedProjectCensuses.get(binding)))
            || (scope.serverId && !selectedCredentialBinding && !areServerProfileIdentifiersEquivalent(scope.serverId, activeProjectScope?.serverId ?? ''))
            ? 'error' : undefined;
    const sessionOrganizationProjections = useSessionOrganizationProjections(sessionSearchServerIds);
    const sessionOrganizationListViewStates = React.useMemo(() => new Map(sessionSearchServerIds.map(serverId => [serverId,
        buildSessionOrganizationListViewState({ serverId, projection: sessionOrganizationProjections[serverId] ?? null }),
    ])), [sessionOrganizationProjections, sessionSearchServerIds]);
    const appShellPluginProjection = useAppShellPluginUiProjection(value => ({
        serverId: value.serverId,
        pluginUiProjection: value.pluginUiProjection,
        interactionEnabled: value.interactionEnabled,
    }));
    const addressedPluginHome = canonicalScopeServerId !== null && scope.machineId === null
        && !areServerProfileIdentifiersEquivalent(canonicalScopeServerId, getActiveServerSnapshot().serverId);
    const addressedPluginLifetime = addressedPluginHome && selectedCredentialIsCurrent && selectedCredentialBinding
        ? readServerAccountScopeOwnerLifetime(selectedCredentialBinding) : null;
    const scopedPluginProjectionEnabled = hasRemoteSearchQuery && canonicalScopeServerId !== null
        && (scope.machineId !== null || addressedPluginLifetime !== null);
    const scopedPluginProjection = useScopedPluginUiProjection({
        serverId: canonicalScopeServerId,
        machineId: scope.machineId,
        enabled: scopedPluginProjectionEnabled,
        sections: PLUGIN_SEARCH_SECTIONS,
        accountLifetime: addressedPluginHome ? addressedPluginLifetime : undefined,
        addressedCensus: addressedPluginHome,
    });
    const appShellProjectionMatchesScope = Boolean(
        !addressedPluginHome && canonicalScopeServerId
        && (appShellPluginProjection.serverId == null
            || areServerProfileIdentifiersEquivalent(
                appShellPluginProjection.serverId,
                canonicalScopeServerId,
            )),
    );
    const pluginProjection = !scopedPluginProjectionEnabled && appShellProjectionMatchesScope
        ? appShellPluginProjection
        : scopedPluginProjection;
    const currentUiContextReader = useOptionalCurrentUiContextReader();
    const pluginNavigationBinding = usePluginSurfaceDestinationNavigationBinding();
    const appShellPluginPublication = useAppShellPluginUiProjectionSubscription();
    const { refreshFromActiveServer } = useAuth();
    const openPluginSurface = React.useMemo<PluginSurfaceOpenHandler | undefined>(() => {
        const open = pluginNavigationBinding?.openSurface;
        if (!open || !addressedPluginLifetime) return open;
        return async request => {
            const switched = await setActiveServerAndSwitch({
                serverId: addressedPluginLifetime.scope.serverId,
                scope: resolveRoutineServerSelectionScope(Platform.OS, isDesktopHost()),
                refreshAuth: refreshFromActiveServer,
            });
            const { scope } = addressedPluginLifetime;
            const isCurrent = () => addressedPluginLifetime.isCurrent()
                && areServerProfileIdentifiersEquivalent(scope.serverId, getActiveServerSnapshot().serverId);
            const unavailable = { ok: false, code: 'unavailable', reason: 'plugin_surface_open_origin_unavailable' } as const;
            if (switched === 'blocked' || !isCurrent()) return unavailable;
            // The Home switch admits the Account before the App Shell commits its destinations.
            const settlement = createPluginConnectionSettlement();
            const unsubscribe = appShellPluginPublication.subscribe(settlement.notify);
            const unsubscribeHome = subscribeActiveServer(settlement.notify);
            const retirement = addressedPluginLifetime.onRetire(settlement.notify);
            try {
                await getSyncSingleton().ensurePluginAccountAvailability();
                await settlement.wait({
                    isCurrent,
                    isPending: () => {
                        const current = appShellPluginPublication.getSnapshot();
                        return !areServerAccountScopesEqual(current.accountLifetime?.scope, scope)
                            || current.accountCensusPending === true;
                    },
                });
                return isCurrent() ? await open(request, scope) : unavailable;
            } finally {
                retirement.dispose();
                unsubscribeHome();
                unsubscribe();
            }
        };
    }, [addressedPluginLifetime, appShellPluginPublication, pluginNavigationBinding, refreshFromActiveServer]);

    const machines = useActiveMachineFacts();
    const pluginHomeMachines = React.useMemo(() => !scope.machineId && canonicalScopeServerId && hasRemoteSearchQuery
        ? resolveVisibleMachinesForActiveServerFromState(storage.getState(), { serverId: canonicalScopeServerId }) : [],
    [canonicalScopeServerId, dirtyTargetMachineLists, dirtyTargetMachineListStatus, hasRemoteSearchQuery, machines, scope.machineId]);
    const pluginHomeMachineIds = React.useMemo(() => pluginHomeMachines.map(machine => machine.id), [pluginHomeMachines]);
    const pluginHomePresence = useMachinePresenceSummaries(canonicalScopeServerId, pluginHomeMachineIds, selectedCredentialBinding);
    const pluginSearchHomeMachines = React.useMemo(() => {
        const names = resolveMachineDisplayNames(pluginHomeMachines);
        return pluginHomeMachines.map((machine, index) => ({
            machineId: machine.id, name: names.get(machine.id) ?? '', reachable: pluginHomePresence[index]?.reachability === 'reachable',
        }));
    }, [pluginHomeMachines, pluginHomePresence]);
    // The names machines shown together go by: same-named machines read apart, as the session list header says them.
    const machineNameById = React.useMemo(() => resolveMachineDisplayNames(machines), [machines]);
    // A row's line of facts never prints the "Loading…" placeholder as if it were the Machine's name.
    const settledMachineNameById = React.useMemo(() => resolveSettledMachineDisplayNames(machines, machineNameById), [machineNameById, machines]);
    const sessionMachineInventories = useScopedMachineNameInventories(sessionSearchServerIds);
    const sessionMachineNamesByServerId = React.useMemo(() => new Map(Object.entries(sessionMachineInventories).map(([serverId, rows]) => {
        const homeMachines = rows ?? [];
        return [serverId, resolveSettledMachineDisplayNames(homeMachines, resolveMachineDisplayNames(homeMachines))];
    })), [sessionMachineInventories]);
    const homeNames = React.useMemo(() => new Map(profiles.map(profile => [resolveServerProfileScopeId(profile), profile.name])), [profiles]);
    const machineHomeById = React.useMemo(() => new Map(
        machines.flatMap((machine) => machine.metadata?.homeDir ? [[machine.id, machine.metadata.homeDir] as const] : []),
    ), [machines]);
    // A Session row's Project, and its search entity, derived once per row object (see useRowDerivationCache).
    const rowWorkspaces = useRowDerivationCache<WorkspaceRefV1 | null>([canonicalScopeServerId, workspaceRefs, profiles]);
    const readRowWorkspace = React.useMemo(() => {
        let findWorkspace: ReturnType<typeof createWorkspaceRefScopeFinder> | null = null;
        return (row: object, scope: Parameters<ReturnType<typeof createWorkspaceRefScopeFinder>>[0]): WorkspaceRefV1 | null => {
            if (rowWorkspaces.has(row)) return rowWorkspaces.get(row) ?? null;
            const workspace = (findWorkspace ??= createWorkspaceRefScopeFinder(workspaceRefs))(scope);
            rowWorkspaces.set(row, workspace);
            return workspace;
        };
    }, [rowWorkspaces, workspaceRefs]);
    const hasQuery = query.trim().length > 0;
    const pinnedSessionIds = canonicalScopeServerId ? sessionOrganizationProjections[canonicalScopeServerId]?.pinnedSessionIds : undefined;
    const pinnedSessionSearchIds = React.useMemo(() => canonicalScopeServerId && scope.accountId && selectedCredentialIsCurrent
        ? pinnedSessionIds?.map(sessionId =>
            buildUniversalSearchSessionTitleKey(scope.accountId!, canonicalScopeServerId, sessionId))
        : undefined, [canonicalScopeServerId, scope.accountId, selectedCredentialIsCurrent, pinnedSessionIds]);
    const rowSessionEntities = useRowDerivationCache<UniversalSearchSessionEntity>([discoveryBindings,
        sessionMachineNamesByServerId, sessionOrganizationListViewStates, readRowWorkspace]);
    const sessionEntities = React.useMemo<readonly UniversalSearchSessionEntity[]>(() => {
        if (source !== undefined || terminalScope !== null) return EMPTY_SESSION_ENTITIES;
        const nowMs = Date.now();
        // A derived row keeps the answer it was derived with, so a publish reads work status only for rows it replaced.
        const readNeedsYou = (session: NonNullable<ReturnType<typeof readSessionListRowsForServerId>>[string]): boolean =>
            rowSessionEntities.get(session)?.needsYou
            ?? isWorkStatusNeedsYou(resolveWorkStatusTone({ kind: 'session', facts: readSessionWorkStatusFacts(session, nowMs) }));
        const deriveSessionEntity = (
            binding: ServerCredentialAccountScopeBinding,
            canonicalServerId: string,
            session: NonNullable<ReturnType<typeof readSessionListRowsForServerId>>[string],
            needsYou: boolean,
        ): UniversalSearchSessionEntity => {
            const retained = rowSessionEntities.get(session);
            if (retained) return retained;
            const sessionTags = sessionOrganizationListViewStates.get(canonicalServerId)?.sessionTagsV1;
            const metadata = session.metadata;
            // A no-folder session is a chat, not a project: its private folder is never a label or a scope.
            const withoutFolder = readSessionDirectoryKind(metadata) === 'managed';
            const path = !withoutFolder && typeof metadata?.path === 'string' ? metadata.path : '';
            const machineId = typeof metadata?.machineId === 'string' ? metadata.machineId : '';
            const workspace = path && machineId
                ? readRowWorkspace(session, { serverId: canonicalServerId, machineId, rootPath: path })
                : null;
            // One quiet meta line: the project, then the machine it runs on ("happier · MacBook Pro").
            const projectLabel = withoutFolder
                ? t('session.folderless.chats')
                : workspace?.label?.trim() || path.split(/[\\/]/).filter(Boolean).pop() || '';
            const subtitle = [projectLabel, sessionMachineNamesByServerId.get(canonicalServerId)?.get(machineId)].filter(Boolean).join(' · ');
            // The Session list's own mark owner decides which Agent leads the row.
            const agentId = readSessionRowPresentationAgentId(session);
            const entity: UniversalSearchSessionEntity = {
                sessionId: session.id,
                serverId: canonicalServerId,
                accountId: binding.accountId,
                title: getSessionName(session, canonicalServerId),
                ...(subtitle ? { subtitle } : {}),
                searchText: buildCanonicalSessionListSearchText({
                    sessionId: session.id,
                    renderable: session,
                    tags: (sessionTags?.[sessionTagKey(canonicalServerId, session.id)] ?? [])
                        .flatMap((tag) => tag.display.status === 'available' ? [tag.display.value] : []),
                    workspaceDisplayLabel: workspace?.label ?? null,
                }),
                exactSearchText: buildCanonicalSessionListPrimarySearchText({
                    sessionId: session.id,
                    renderable: session,
                    workspaceDisplayLabel: workspace?.label ?? null,
                }),
                ...(agentId ? { agentId } : {}),
                updatedAt: session.updatedAt,
                needsYou,
            };
            rowSessionEntities.set(session, entity);
            return entity;
        };

        if (!hasQuery) {
            const pinnedSet = pinnedSessionSearchIds && pinnedSessionSearchIds.length > 0
                ? new Set(pinnedSessionSearchIds)
                : null;
            const pinnedCandidates: Array<{
                binding: ServerCredentialAccountScopeBinding;
                canonicalServerId: string;
                session: NonNullable<ReturnType<typeof readSessionListRowsForServerId>>[string];
                needsYou: boolean;
            }> = [];
            const unpinnedCandidates: Array<{
                binding: ServerCredentialAccountScopeBinding;
                canonicalServerId: string;
                session: NonNullable<ReturnType<typeof readSessionListRowsForServerId>>[string];
                needsYou: boolean;
            }> = [];
            for (const binding of discoveryBindings) {
                const canonicalServerId = binding.serverId;
                const rows = readSessionListRowsForServerId(sessionListRowsByServerId, canonicalServerId) ?? {};
                for (const session of Object.values(rows)) {
                    if (!isSessionVisible({ serverId: canonicalServerId, sessionId: session.id })) continue;
                    const needsYou = readNeedsYou(session);
                    const candidate = { binding, canonicalServerId, session, needsYou };
                    if (pinnedSet?.has(buildUniversalSearchSessionTitleKey(binding.accountId, canonicalServerId, session.id))) {
                        pinnedCandidates.push(candidate);
                    } else {
                        unpinnedCandidates.push(candidate);
                    }
                }
            }
            unpinnedCandidates.sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || b.session.updatedAt - a.session.updatedAt);
            const selected = [...pinnedCandidates, ...unpinnedCandidates.slice(0, EMPTY_QUERY_RECENT_LIMIT)];
            return selected
                .map(({ binding, canonicalServerId, session, needsYou }) => deriveSessionEntity(binding, canonicalServerId, session, needsYou))
                .sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || b.updatedAt - a.updatedAt);
        }

        return discoveryBindings.flatMap(binding => {
            const canonicalServerId = binding.serverId;
            const rows = readSessionListRowsForServerId(sessionListRowsByServerId, canonicalServerId) ?? {};
            return Object.values(rows)
                .filter(session => isSessionVisible({ serverId: canonicalServerId, sessionId: session.id }))
                .map((session) => {
                    return deriveSessionEntity(binding, canonicalServerId, session, readNeedsYou(session));
                });
        }).sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || b.updatedAt - a.updatedAt);
    }, [discoverAcrossHomes, hasQuery, isSessionVisible, pinnedSessionSearchIds, rowSessionEntities, readRowWorkspace, sessionMachineNamesByServerId, discoveryBindings, sessionListRowsByServerId, sessionOrganizationListViewStates, source, terminalScope]);
    useSessionSearchContentDemand({
        rows: sessionListRowsByServerId,
        serverIds: sessionSearchServerIds,
        discover: hasSessionDiscoveryQuery,
        sourceSessionId: source === undefined ? null : scope.sessionId,
        displayed: hasQuery ? EMPTY_SESSION_ENTITIES : sessionEntities,
    });
    const sessionNameByTarget = React.useMemo(
        () => new Map(sessionEntities.map((session) => [
            buildUniversalSearchSessionTitleKey(session.accountId, session.serverId, session.sessionId),
            session.title,
        ])),
        [sessionEntities],
    );
    // A folder was last used when it was opened or when a session in it last moved, whichever is later.
    const sessionUseByWorkspaceId = React.useMemo(() => {
        const lastUse = new Map<string, number>();
        if (!canonicalScopeServerId || !selectedCredentialIsCurrent) return lastUse;
        for (const session of Object.values(readSessionListRowsForServerId(sessionListRowsByServerId, canonicalScopeServerId) ?? {})) {
            let workspace: WorkspaceRefV1 | null;
            if (rowWorkspaces.has(session)) workspace = rowWorkspaces.get(session) ?? null;
            else {
                const metadata = session.metadata;
                if (readSessionDirectoryKind(metadata) === 'managed' || typeof metadata?.path !== 'string' || typeof metadata.machineId !== 'string') {
                    rowWorkspaces.set(session, null);
                    continue;
                }
                workspace = readRowWorkspace(session, { serverId: canonicalScopeServerId, machineId: metadata.machineId, rootPath: metadata.path });
            }
            if (workspace) lastUse.set(workspace.id, Math.max(lastUse.get(workspace.id) ?? 0, session.updatedAt));
        }
        return lastUse;
    }, [canonicalScopeServerId, readRowWorkspace, rowWorkspaces, selectedCredentialIsCurrent, sessionListRowsByServerId]);
    const projects = React.useMemo<readonly UniversalSearchProjectEntity[]>(() => {
        const accountsByServer = new Map(discoveryBindings.map(binding => [binding.serverId, binding.accountId]));
        return workspaceRefs.flatMap((workspace) => {
            const serverId = resolveServerProfileScopeIdForIdentifier(workspace.serverId);
            const accountId = accountsByServer.get(serverId);
            if (!accountId) return [];
            const projectScope = workspaceScopeFromProject(workspace, workspace.rootPath);
            const lastOpenedAtMs = workspace.lastOpenedAtMs ?? workspace.createdAtMs;
            return [{
                ...projectScope,
                workspaceRefId: workspace.id,
                serverId,
                accountId,
                title: workspace.label?.trim() || workspace.rootPath.split(/[\\/]/).filter(Boolean).pop() || workspace.rootPath,
                // Where it lives, as session rows say it: the path from the machine's home, then the machine.
                subtitle: [formatPathRelativeToHome(workspace.rootPath, serverId === canonicalScopeServerId ? machineHomeById.get(projectScope.machineId) : undefined),
                    (serverId === canonicalScopeServerId ? settledMachineNameById : sessionMachineNamesByServerId.get(serverId))?.get(projectScope.machineId)].filter(Boolean).join(' · '),
                lastOpenedAtMs,
                lastUsedAtMs: Math.max(lastOpenedAtMs, serverId === canonicalScopeServerId ? sessionUseByWorkspaceId.get(workspace.id) ?? 0 : 0),
            }];
        }).sort((a, b) => b.lastUsedAtMs - a.lastUsedAtMs);
    }, [canonicalScopeServerId, machineHomeById, discoveryBindings, sessionMachineNamesByServerId, sessionUseByWorkspaceId, settledMachineNameById, workspaceRefs]);

    const settingsPages = React.useMemo(() => indexSettingsSearchPages(settingsCatalog.tree), [settingsCatalog.tree]);
    const settingsById = React.useMemo(() => settingsPageNodesById(settingsCatalog.tree), [settingsCatalog.tree]);
    // One Settings group: the pages the query names, then individual settings, projected by the
    // same row owner as the Settings rail.
    const searchSettingsPages = React.useCallback((value: string): UniversalSearchSettingsPageEntity[] => {
        const { pageRows, settingRows } = buildSettingsSearchRows(settingsCatalog.search(value), settingsPages);
        return [...pageRows, ...settingRows].map((row) => ({
            id: row.kind === 'setting' ? `setting:${row.id}` : row.id,
            route: row.route,
            title: row.title,
            ...(row.subtitle ? { subtitle: row.subtitle } : {}),
            ...(row.pathLabel ? { pathLabel: row.pathLabel } : {}),
        }));
    }, [settingsCatalog.search, settingsPages]);

    const conversationScopeKey = buildUniversalSearchScopeKeyFromSeed(scope);
    const conversationMachineNames = canonicalScopeServerId ? sessionMachineNamesByServerId.get(canonicalScopeServerId) : undefined;
    const indexedConversationMachineId = scope.machineScope === 'all' ? null : scope.machineId ?? memoryProvider.daemonTarget?.machineId ?? null;
    const searchesMachineConversations = selectedCredentialIsCurrent && memoryProvider.conversation?.daemonEnabled === true;
    const conversationMachinePresence = useMachinePresenceSummary(canonicalScopeServerId,
        searchesMachineConversations ? indexedConversationMachineId : null, selectedCredentialBinding, sameMachineReachability);
    // Messages reuse a settled query until the Machines it searches or their reachability change.
    const conversationMachineKey = !searchesMachineConversations ? '' : indexedConversationMachineId
        ? JSON.stringify([indexedConversationMachineId, conversationMachinePresence.reachability])
        : JSON.stringify(pluginHomeMachineIds.map((id, index) => [id, pluginHomePresence[index]?.reachability]));
    const transcript = React.useMemo<UniversalSearchSource>(() => {
        if (!canonicalScopeServerId || !scope.accountId) return { status: 'absent' };
        if (!selectedCredentialIsCurrent || !memoryProvider.queryAvailable || !memoryProvider.conversation) {
            return { status: 'unavailable', resolverKey: `transcript:${conversationScopeKey}:${homeCredentialRevision}`,
                hint: transcriptSearchUnavailableHint(memoryProvider.unavailableReason) };
        }
        const providers = memoryProvider.conversation;
        return {
            status: 'ready',
            resolverKey: `conversations:${conversationScopeKey}:${homeCredentialRevision}:${JSON.stringify(providers)}:${isSessionVisible.cacheKey}:${conversationMachineKey}`,
            resolve: async (value, signal, onProgress) => {
                const lifetime = selectedCredentialBinding;
                if (!lifetime?.isCurrent() || lifetime.accountId !== scope.accountId) return [];
                const project = (response: Awaited<ReturnType<typeof searchConversationsForAccount>>) => {
                    const currentVisibility = readSessionRecordingVisibility();
                    const results = response.hits.flatMap<UniversalSearchResult>(row => {
                        if (row.mode !== 'indexed') return [];
                        const hit = row.hit;
                        if (isMemoryExternalTranscriptSearchHitV1(hit)) {
                            if (!row.machineId) return [];
                            return [{ id: buildUniversalSearchScopeKey([row.machineId, hit.source.sourceKey, hit.source.nativeSessionId, hit.sourceItemId]),
                                scopeKey: conversationScopeKey, sourceId: UNIVERSAL_SEARCH_SOURCE_IDS.transcript, kind: 'externalConversation',
                                // An Agent's own conversation has no Happier title: the Agent names the row, the match says why.
                                title: resolveAgentCatalogTitle(hit.source.agentId),
                                conversation: { snippet: hit.summary, query: value, agentId: hit.source.agentId,
                                    machineLabel: conversationMachineNames?.get(row.machineId) ?? getMachineSentenceName(undefined), atMs: hit.createdAtToMs },
                                target: { kind: 'externalConversation', serverId: canonicalScopeServerId,
                                    accountId: lifetime.accountId, machineId: row.machineId, agentId: hit.source.agentId,
                                    sourceKey: hit.source.sourceKey, candidate: { remoteSessionId: hit.source.nativeSessionId, updatedAtMs: hit.createdAtToMs },
                                    sourceItemId: hit.sourceItemId, query: value } }];
                        }
                        if (isMemoryDocumentSearchHitV1(hit)) {
                            const topic = typeof hit.location === 'object' ? hit.location.title : null;
                            const location = typeof hit.location === 'object' ? hit.location.type : hit.location;
                            const identity = [hit.ref.serverId, hit.ref.artifactId, location, topic, hit.factId];
                            return [{ id: buildUniversalSearchScopeKey(identity),
                                scopeKey: buildUniversalSearchScopeKey([lifetime.accountId, canonicalScopeServerId, ...identity]),
                                sourceId: UNIVERSAL_SEARCH_SOURCE_IDS.transcript, kind: 'memoryDocument', title: hit.summary,
                                target: { kind: 'memoryDocument', serverId: canonicalScopeServerId, accountId: lifetime.accountId,
                                    ref: hit.ref, location: hit.location, ...(hit.factId !== undefined ? { factId: hit.factId } : {}) } }];
                        }
                        if (!currentVisibility({ serverId: canonicalScopeServerId, sessionId: normalizeMemorySearchSessionId(hit.sessionId) })) return [];
                        const freshRow = readSessionListRowsForServerId(storage.getState().sessionListRowsByServerId, canonicalScopeServerId)?.[hit.sessionId];
                        const title = (freshRow ? getSessionName(freshRow, canonicalScopeServerId) : '')
                            || sessionNameByTarget.get(buildUniversalSearchSessionTitleKey(lifetime.accountId, canonicalScopeServerId, hit.sessionId));
                        return [{ ...memoryHitResult(hit, canonicalScopeServerId, lifetime.accountId,
                            title && title !== hit.summary ? title : t('sessionsList.sessionFallbackLabel'), value),
                            conversation: { snippet: hit.summary, query: value, atMs: hit.createdAtToMs } }];
                    });
                    // Which machines were not fully covered, by name and reason. A machine whose index is off
                    // is only worth saying when every machine was asked; otherwise the Home answers for it.
                    const coverage = describeConversationSearchCoverage({ machines: response.machines, homeStatus: response.homeStatus, failures: response.failures,
                        machineName: (machineId) => conversationMachineNames?.get(machineId),
                        ...(scope.machineScope === 'all' ? {} : { omit: ['disabled-by-settings'] as const }) });
                    const documentHint = response.machines.some(machine => machine.documents === 'ready') ? null
                        : response.machines.some(machine => machine.documents === 'pending') ? t('memorySearchSettings.status.indexing')
                        : t('memoryContext.memory.documentSearchUnavailable');
                    // One cause per line: a machine gap already explains missing documents, so the Memory clause waits its turn.
                    // Nothing found while a machine was not fully searched: one line inside Messages names the query, then the gap.
                    if (results.length === 0 && coverage) return { results, emptyHint: t('conversationSearch.noMessagesMatch', { query: value, coverage }), resultHint: coverage };
                    return { results, resultHint: coverage || documentHint || '' };
                };
                // A hit is titled by its Session, which the cached list may not hold: ask for the Sessions hit, and only those.
                const demandHitTitles = async (response: Awaited<ReturnType<typeof searchConversationsForAccount>>) => {
                    const visible = readSessionRecordingVisibility();
                    const hitSessions = response.hits.flatMap(row => row.mode === 'indexed' && isMemorySessionSearchHitV1(row.hit)
                        && visible({ serverId: canonicalScopeServerId, sessionId: normalizeMemorySearchSessionId(row.hit.sessionId) })
                        ? [{ serverId: canonicalScopeServerId, sessionId: row.hit.sessionId }] : []);
                    // A Session that cannot be read keeps the generic label; the hit itself still shows.
                    await demandSessionListContent(hitSessions).catch(() => {});
                };
                const response = await searchConversationsForAccount({
                    query: { v: 1, query: value, scope: { type: 'global' }, mode: 'auto', corpora: [...MEMORY_SEARCH_CORPORA], maxResults: 20 },
                    accountLifetime: lifetime, providers, mode: 'indexed', signal,
                    onProgress: onProgress ? response => {
                        if (!signal.aborted && lifetime.isCurrent()) onProgress(project(response));
                    } : undefined,
                    ...(indexedConversationMachineId ? { machineIds: [indexedConversationMachineId] } : {}),
                });
                if (signal.aborted || !lifetime.isCurrent()) return [];
                // Progress rows may carry the generic label; the settled result names every hit.
                await demandHitTitles(response);
                if (signal.aborted || !lifetime.isCurrent()) return [];
                return project(response);
            },
        };
    }, [canonicalScopeServerId, conversationMachineKey, conversationMachineNames, conversationScopeKey, homeCredentialRevision, indexedConversationMachineId, memoryProvider, scope.accountId, scope.machineScope,
        isSessionVisible, selectedCredentialBinding, selectedCredentialIsCurrent, sessionNameByTarget]);
    const activeSession = React.useMemo(
        () => scope.serverId && scope.accountId && pluginAccount.lifetime?.isCurrent() === true
            && areServerAccountScopesEqual(
                pluginAccount.lifetime.scope,
                createServerAccountScope(scope.serverId, scope.accountId),
            )
            ? sessions.find((session) => session.id === scope.sessionId
            && Boolean(scope.serverId)
            && areServerProfileIdentifiersEquivalent(session.serverId, scope.serverId)
            && readSessionListRowsForServerId(sessionListRowsByServerId, scope.serverId)?.[session.id] !== undefined) ?? null
            : null,
        [pluginAccount.lifetime, scope.accountId, scope.serverId, scope.sessionId, sessionListRowsByServerId, sessions],
    );
    const workspaceScope = React.useMemo(() => {
        if (scope.serverId && scope.machineId && scope.rootPath) {
            return { serverId: scope.serverId, machineId: scope.machineId, rootPath: scope.rootPath,
                ...(scope.workspace ? { workspace: scope.workspace } : {}) };
        }
        if (!activeSession) return null;
        const serverId = resolveServerProfileScopeIdForIdentifier(scope.serverId);
        const accountId = scope.accountId?.trim() ?? '';
        if (!serverId || !accountId) return null;
        const target = readMachineControlTargetForSession({
            serverId,
            accountId,
            sessionId: activeSession.id,
        });
        if (!target || !serverId || !target.machineId || !target.basePath) return null;
        return { serverId, machineId: target.machineId, rootPath: target.basePath };
    }, [activeSession, scope.accountId, scope.machineId, scope.rootPath, scope.serverId, scope.workspace]);
    const workspaceResolverKey = workspaceScope
        ? `${tryBuildWorkspaceCacheKey(workspaceScope)}:${selectedCredentialBinding?.accountId ?? ''}:${selectedCredentialBinding?.revision ?? -1}`
        : '';
    React.useEffect(() => {
        activationGeneration.current += 1;
        return () => { activationGeneration.current += 1; };
    }, [props.symbols, query, source, workspaceResolverKey]);
    const [filePaging, setFilePaging] = React.useState<WorkspaceFileQueryPaging | null>(null);
    const fileLimit = resolveWorkspaceFileQueryLimit({ scope: workspaceScope, query,
        pageSize: UNIVERSAL_SEARCH_PAGE_SIZE, paging: filePaging })!;
    const loadMoreFiles = useEventCallback(() => setFilePaging(previous => ({ scope: workspaceScope, query,
        pages: previous?.scope === workspaceScope && previous.query === query ? previous.pages + 1 : 2 })));
    const workspaceRef = React.useMemo(
        () => workspaceScope ? findWorkspaceRefByScope(workspaceRefs, workspaceScope) : null,
        [workspaceRefs, workspaceScope],
    );
    const workspaceActivationAvailable = Boolean(activeSession || workspaceRef);
    const readSymbolsInput = React.useCallback(() => {
        const input = props.symbols;
        if (!input || !workspaceScope || !selectedCredentialBinding?.isCurrent()
            || selectedCredentialBinding.accountId !== scope.accountId || input.target.accountId !== scope.accountId
            || !input.isCurrent() || !input.accountLifetime.isCurrent()
            || input.accountLifetime.scope.accountId !== input.target.accountId
            || !areServerProfileIdentifiersEquivalent(input.accountLifetime.scope.serverId, workspaceScope.serverId)) return null;
        const workspaceKey = tryBuildWorkspaceCacheKey(workspaceScope);
        if (!workspaceKey || workspaceKey !== tryBuildWorkspaceCacheKey(input.target.scope)) return null;
        const addressed = input.target.workspaceRefId
            ? input.target.workspaceRefId === workspaceRef?.id
            : input.target.sessionId !== null && input.target.sessionId === activeSession?.id;
        return addressed ? input : null;
    }, [activeSession?.id, props.symbols, scope.accountId, selectedCredentialBinding, workspaceRef?.id, workspaceScope]);
    const symbolsInput = readSymbolsInput();
    const paneDetails = React.useMemo(() => {
        const scopeId = activeSession ? createSessionPaneScopeId(activeSession.id, workspaceScope?.serverId)
            : workspaceRef ? buildProjectPaneScopeId(workspaceRef.id, workspaceScope?.serverId) : null;
        const details = scopeId ? paneContext?.state.scopes[scopeId]?.details : null;
        return details ? buildDetailsWorkspaceStateView(details) : null;
    }, [activeSession, paneContext?.state.scopes, workspaceRef, workspaceScope?.serverId]);
    const activeFilePath = React.useMemo(() => symbolsInput ? symbolsInput.target.path : resolveOpenDetailsFilePath(paneDetails), [paneDetails, symbolsInput]);
    const symbolsSource = React.useMemo<UniversalSearchSource>(() => symbolsInput
        ? createWorkspaceSymbolSearchSource(symbolsInput)
        : { status: 'unavailable', resolverKey: `${workspaceResolverKey}|${activeFilePath ?? ''}`,
            // Until the file's language services answer, the line says so for that file (never a bare "Unavailable").
            hint: activeFilePath ? t('universalSearch.quickOpen.symbolsUnavailable', { file: activeFilePath.split('/').at(-1) ?? activeFilePath })
                : t('universalSearch.quickOpen.symbolsNeedFile') },
    [activeFilePath, symbolsInput, workspaceResolverKey]);
    const quickOpenSources = useQuickOpenFileSources({ scope: workspaceScope, sessionId: activeSession?.id, activeFilePath });
    const recentFileResults = React.useMemo(() => workspaceScope && scope.accountId ? buildUniversalSearchWorkspaceFileResults({
        files: quickOpenSources.recent, scope: workspaceScope, accountId: scope.accountId,
        workspaceRefId: workspaceRef?.id ?? null, sessionId: activeSession?.id ?? null,
    }) : [], [activeSession?.id, quickOpenSources.recent, scope.accountId, workspaceRef?.id, workspaceScope]);
    // Workspace search and its offline hint share the canonical machine-liveness owner.
    const workspaceMachinePresence = useMachinePresenceSummary(workspaceScope?.serverId, workspaceScope?.machineId);
    const workspaceScopeReachable = workspaceMachinePresence.reachability === 'reachable';
    const workspaceScopeUnreachable = workspaceMachinePresence.reachability === 'unreachable';
    const workspaceSearchAvailable = workspaceActivationAvailable && selectedCredentialIsCurrent;
    const offlineMachineName = workspaceScope ? machineNameById.get(workspaceScope.machineId) : undefined;
    const machineLabel = offlineMachineName ?? t('universalSearch.thisMachine');
    const workspaceUnavailableHint = !workspaceScopeUnreachable
        ? t('universalSearch.content.unavailable')
        : offlineMachineName
        ? t('externalSessions.browseMachineOfflineTitle', { machine: offlineMachineName })
        : t('newSession.machineOfflineInlineTitle');
    // Changed files keep their +/− wherever they list: Changed in this session and typed results (lab FB2, FB2t).
    const changedFileLines = React.useMemo(() => ({ get: quickOpenSources.changeForPath }), [quickOpenSources.changeForPath]);
    const emptyFileProjection = React.useMemo(() => {
        if (source !== 'files' || !workspaceScope || !scope.accountId) return undefined;
        const accountId = scope.accountId;
        const scopeKey = buildUniversalSearchWorkspaceScopeKey(accountId, workspaceScope);
        const changedFileSource = {
            count: quickOpenSources.changed.length,
            getOptionId: (index: number) => buildUniversalSearchOptionId(UNIVERSAL_SEARCH_SOURCE_IDS.files, scopeKey, quickOpenSources.changed[index]!.fullPath),
            getResult: (index: number) => buildUniversalSearchWorkspaceFileResults({
                files: [workspacePathToFileSearchItem(quickOpenSources.changed[index]!.fullPath)],
                scope: workspaceScope, accountId, workspaceRefId: workspaceRef?.id ?? null, sessionId: activeSession?.id ?? null,
                changes: changedFileLines,
            })[0]!,
        };
        // The structural corpus belongs to this inventory projection, never to each query/result batch.
        return buildUniversalSearchSections({
            query: '', source: 'files', homeNames, commands: [], sessions: [], projects: [], searchSettingsPages: () => [],
            transcript: { status: 'absent' }, files: { status: 'absent' }, commits: { status: 'absent' }, pluginSections: [],
            recentFiles: recentFileResults, changedFileSource, changedFilesScope: activeSession ? 'session' : 'folder',
            ...(workspaceScopeUnreachable ? { filesStatusHint: t('universalSearch.quickOpen.offline', { machine: machineLabel }) } : {}),
            onCommitResult: commitSearchResult,
        }, 'virtualized');
    }, [commitSearchResult, activeSession?.id, changedFileLines, homeNames, machineLabel, quickOpenSources.changed, recentFileResults, scope.accountId, source, workspaceRef?.id, workspaceScope, workspaceScopeUnreachable]);
    const emptyFileSelection = React.useRef('');
    React.useEffect(() => {
        const basis = `${workspaceResolverKey}|${source ?? ''}|${query}`;
        if (emptyFileSelection.current === basis) return;
        if (source !== 'files' || query.trim()) { emptyFileSelection.current = basis; return; }
        if (!quickOpenSources.defaultSelectedPath || !workspaceScope || !scope.accountId) return;
        emptyFileSelection.current = basis;
        setSelectedOptionId(buildUniversalSearchOptionId(UNIVERSAL_SEARCH_SOURCE_IDS.files,
            buildUniversalSearchWorkspaceScopeKey(scope.accountId, workspaceScope), quickOpenSources.defaultSelectedPath));
    }, [query, quickOpenSources.defaultSelectedPath, scope.accountId, source, workspaceResolverKey, workspaceScope]);
    const files = React.useMemo<UniversalSearchSource>(() => {
        // An offline folder is said once, under Text in files (lab ST "Machine offline"); this group steps aside.
        if (!workspaceScope || !workspaceSearchAvailable || !selectedCredentialBinding) return source === 'files'
            ? { status: 'unavailable', resolverKey: `${workspaceResolverKey}|missing`, hint: t('universalSearch.content.unavailable') } : { status: 'absent' };
        if (!workspaceScopeReachable && source !== 'files') return { status: 'absent' };
        return {
            status: 'ready',
            resolverKey: `${workspaceResolverKey}|${fileLimit}`,
            loadMore: loadMoreFiles,
            resolve: async (value, signal) => {
                const parsedTarget = parseSearchFileTarget(value);
                if (parsedTarget && ((parsedTarget.serverId && !areServerProfileIdentifiersEquivalent(parsedTarget.serverId, workspaceScope.serverId)) || (parsedTarget.sessionId && parsedTarget.sessionId !== activeSession?.id) || (parsedTarget.workspaceRefId && parsedTarget.workspaceRefId !== workspaceRef?.id))) return [];
                const path = parsedTarget?.rootPath
                    ? resolveMachineAbsolutePath({ rootPath: parsedTarget.rootPath, requestPath: parsedTarget.path, pathKind: 'workspace_entry' })
                    : parsedTarget?.path ?? value;
                const absolute = isAbsoluteLocalPath(path.replace(/\\/g, '/'));
                const parsedPath = absolute ? resolvePathRelativeToRoot({ path, root: workspaceScope.rootPath }) : parsedTarget ? path.replace(/\\/g, '/') : null;
                if ((parsedTarget || absolute) && parsedPath === null) return [];
                const searchQuery = parsedPath ?? value;
                if (workspaceScopeUnreachable) {
                    const index = workspaceFileSearchCache.readLocalIndex(workspaceScope, selectedCredentialBinding, quickOpenSources);
                    // Nothing recent or changed to fall back on: the line says only that the machine isn't answering.
                    if (!index || index.files.length === 0) return { results: [], emptyHint: workspaceUnavailableHint };
                    const literalFile = index.byPath.get(value);
                    const matches = index.search(searchQuery);
                    const matchingRecent = new Set(matchWorkspaceFileNames(quickOpenSources.recent, searchQuery).map(file => file.fullPath));
                    const recent = quickOpenSources.recent.filter(file => matchingRecent.has(file.fullPath));
                    const ordered = [...recent, ...matches.filter(file => !matchingRecent.has(file.fullPath))];
                    const items = literalFile ? [literalFile, ...ordered.filter(file => file.fullPath !== literalFile.fullPath)] : ordered;
                    return { results: buildUniversalSearchWorkspaceFileResults({ files: items, changes: changedFileLines,
                        accountId: selectedCredentialBinding.accountId, scope: workspaceScope,
                        workspaceRefId: workspaceRef?.id ?? null, sessionId: activeSession?.id ?? null,
                    }).map(result => !literalFile && parsedTarget?.anchor && result.target.kind === 'workspaceFile'
                        ? { ...result, target: { ...result.target, anchor: parsedTarget.anchor } } : result),
                        resultHint: t('universalSearch.quickOpen.offline', { machine: machineLabel }) };
                }
                const searchFilePage = async (query: string) => {
                    try {
                        return await searchWorkspaceFiles({
                            scope: workspaceScope, query, limit: fileLimit, resultType: 'file',
                            accountLifetime: selectedCredentialBinding, signal, includeCoverage: true,
                        });
                    } catch (error) {
                        throw presentFileSearchError(error, { machine: machineLabel });
                    }
                };
                const [page, literalPage] = await Promise.all([
                    searchFilePage(parsedPath ?? value),
                    parsedTarget && !parsedTarget.sessionId && !parsedTarget.workspaceRefId && parsedPath !== value ? searchFilePage(value) : Promise.resolve(null),
                ]);
                if (signal.aborted || !selectedCredentialBinding.isCurrent()) return [];
                const literalFile = literalPage?.items.find(file => file.fullPath === value);
                const pageItems = literalFile ? [literalFile, ...page.items.filter(file => file.fullPath !== literalFile.fullPath)]
                    : [...page.items, ...(literalPage?.items ?? []).filter((candidate) => !page.items.some((item) => item.fullPath === candidate.fullPath))];
                const existingPaths = page.corpusTruncated ? null : workspaceFileSearchCache.readFilePaths(workspaceScope, selectedCredentialBinding);
                const recentMatches = new Set(matchWorkspaceFileNames(quickOpenSources.recentPaths.map(workspacePathToFileSearchItem), searchQuery).map(file => file.fullPath));
                const recentPaths = literalFile ? [] : selectRecentWorkspaceFiles(quickOpenSources.recentPaths, existingPaths, recentMatches);
                const recentSet = new Set(recentPaths);
                const fileItems = [...recentPaths.map(workspacePathToFileSearchItem), ...pageItems.filter(file => !recentSet.has(file.fullPath))];
                const fileResults = buildUniversalSearchWorkspaceFileResults({
                    files: fileItems,
                    changes: changedFileLines,
                    accountId: selectedCredentialBinding.accountId,
                    scope: workspaceScope,
                    workspaceRefId: workspaceRef?.id ?? null,
                    sessionId: activeSession?.id ?? null,
                });
                return {
                    results: fileResults.map((result) => {
                        if (literalFile || !parsedTarget?.anchor || !parsedPath || result.target.kind !== 'workspaceFile') return result;
                        const actualPath = resolvePathRelativeToRoot({ path: `${workspaceScope.rootPath}/${result.target.path}`, root: workspaceScope.rootPath });
                        const targetPath = resolvePathRelativeToRoot({ path: `${workspaceScope.rootPath}/${parsedPath}`, root: workspaceScope.rootPath });
                        const exactPath = actualPath !== null && targetPath !== null ? actualPath === targetPath : result.target.path === parsedPath;
                        return exactPath || (!parsedTarget.sessionId && !parsedTarget.workspaceRefId)
                            ? { ...result, target: { ...result.target, anchor: parsedTarget.anchor, ...(parsedTarget.anchorSource ? { anchorSource: parsedTarget.anchorSource } : {}) } } : result;
                    }),
                    hasMore: resolveWorkspaceFileSearchPageAvailability(page, fileLimit).canLoadMore,
                    ...boundedReplyHints({ rowCount: fileResults.length, incomplete: page.corpusTruncated || literalPage?.corpusTruncated === true }),
                };
            },
        };
    }, [activeSession?.id, changedFileLines, fileLimit, loadMoreFiles, machineLabel, workspaceScopeUnreachable, workspaceUnavailableHint, quickOpenSources.changed, quickOpenSources.recent, quickOpenSources.recentPaths, selectedCredentialBinding, source, workspaceRef?.id, workspaceResolverKey, workspaceScope, workspaceScopeReachable, workspaceSearchAvailable]);
    const [rootTooBroadScopeKey, setRootTooBroadScopeKey] = React.useState<string | null>(null);
    const isScopeRootTooBroad = Boolean(workspaceScope && rootTooBroadScopeKey === workspaceResolverKey);
    const alternateProjectFolders = React.useMemo(() => projects.filter(project => project.serverId === canonicalScopeServerId
        && !(workspaceScope && project.machineId === workspaceScope.machineId && project.rootPath === workspaceScope.rootPath)),
    [canonicalScopeServerId, projects, workspaceScope]);
    const hasAlternateProjectFolders = alternateProjectFolders.length > 0;
    const fileContentFolderLabel = workspaceScope
        ? workspaceRef?.label?.trim() || workspaceScope.rootPath.split(/[\\/]/).filter(Boolean).pop() : undefined;
    const fileContent = React.useMemo<UniversalSearchSource>(() => {
        // No folder in scope (or a refused broad root when project folders exist): the section builder offers the recent folders instead.
        if (!workspaceScope || (isScopeRootTooBroad && hasAlternateProjectFolders)) return { status: 'absent' };
        if (!workspaceSearchAvailable || !selectedCredentialBinding) return source === 'fileContent' ? { status: 'unavailable', resolverKey: `${workspaceResolverKey}|missing`, hint: t('universalSearch.content.unavailable') } : { status: 'absent' };
        if (!workspaceScopeReachable) return { status: 'unavailable', resolverKey: `${workspaceResolverKey}|offline`, hint: workspaceUnavailableHint };
        return {
            status: 'ready', resolverKey: `${workspaceResolverKey}|${matchCase}|${regex}`,
            resolve: async (value, signal) => {
                const page = await searchWorkspaceFileContents({ scope: workspaceScope, accountLifetime: selectedCredentialBinding, query: value, matchCase, regex, signal });
                if (signal.aborted || !selectedCredentialBinding.isCurrent()) throw Object.assign(new Error('Search cancelled'), { name: 'AbortError' });
                if (page.error) {
                    if (page.error === 'root_too_broad') setRootTooBroadScopeKey(workspaceResolverKey);
                    const presented = presentContentSearchError(page.error, { machine: machineLabel, group: t('universalSearch.content.textInFiles') });
                    if (presented.kind === 'failure') throw presented.failure;
                    return { results: [], emptyHint: presented.hint, resultHint: presented.hint };
                }
                const scopeKey = buildUniversalSearchWorkspaceScopeKey(selectedCredentialBinding.accountId, workspaceScope);
                const results: UniversalSearchResult[] = page.items.flatMap((file) => file.matches.map((match) => {
                    const anchor = { kind: 'fileLine' as const, startLine: match.line };
                    return { id: `${file.path}:${match.line}:${match.column16}`, sourceId: UNIVERSAL_SEARCH_SOURCE_IDS.fileContent, scopeKey, kind: 'workspaceFile', title: file.path, subtitle: `${file.path}:${match.line}`, fileContent: { path: file.path, ...match }, target: { kind: 'workspaceFile' as const, scope: workspaceScope, path: file.path, anchor, find: { query: value, options: { matchCase, regex }, target: { kind: 'file' as const, path: file.path, anchor } }, workspaceRefId: workspaceRef?.id ?? null, sessionId: activeSession?.id ?? null, serverId: workspaceScope.serverId, accountId: selectedCredentialBinding.accountId } };
                }));
                // No lines: one statement inside the group that names the query and the folder (lab ST "No text matches").
                if (results.length === 0) return { results, hasMore: page.hasMore, emptyHint: t(page.coverage === 'partial'
                    ? 'universalSearch.content.noTextMatchesPartial' : 'universalSearch.content.noTextMatches',
                { scope: fileContentFolderLabel ?? machineLabel, query: value }) };
                return { results, hasMore: page.hasMore,
                    ...(page.coverage === 'partial' ? { resultHint: t('universalSearch.content.partial') } : {}) };
            },
        };
    }, [activeSession?.id, fileContentFolderLabel, hasAlternateProjectFolders, isScopeRootTooBroad, matchCase, regex, selectedCredentialBinding, source, workspaceRef?.id, workspaceResolverKey, workspaceScope, workspaceScopeReachable, workspaceSearchAvailable, workspaceUnavailableHint, machineLabel]);
    // Replace reviews a folder: with none in scope the scope first offers the recent folders.
    const replaceMatcher = React.useMemo<WorkspaceReplaceMatcher | null>(() => source === 'fileContent' && replaceOpen && workspaceScope
        && query.length > 0 && !terminalJump ? { query, replacement, matchCase, regex } : null, [matchCase, query, regex, replaceOpen, replacement, source, terminalJump, workspaceScope]);
    // Files with an unsaved editor draft are never written by replace; they are listed and skipped.
    const unsavedPaths = React.useMemo(() => unsavedWorkspaceFilePaths({ accountId: scope.accountId, workspaceScope,
        paneScopes: paneContext?.state.scopes, workspaceRefs, sessionState: storage.getState() }),
    [paneContext?.state.scopes, scope.accountId, workspaceScope, workspaceRefs, sessions, sessionListRowsByServerId, machines,
        dirtyTargetMachineLists, dirtyTargetMachineListStatus]);
    const replaceModel = useWorkspaceReplace({
        scope: replaceMatcher && selectedCredentialIsCurrent ? workspaceScope : null,
        available: workspaceScopeReachable,
        accountLifetime: selectedCredentialIsCurrent ? selectedCredentialBinding : null,
        matcher: replaceMatcher, unsavedPaths,
    });
    useReplaceUndoOnClose(replaceModel, replaceModel.undoOnClose
        ? machineNameById.get(replaceModel.undoOnClose.machineId) ?? t('universalSearch.thisMachine')
        : machineLabel);
    const reviewActive = replaceMatcher !== null;
    const commits = React.useMemo<UniversalSearchSource>(() => {
        // An offline folder is said once, under Text in files (lab ST "Machine offline"); this group steps aside.
        if (!workspaceScope || !workspaceSearchAvailable || !selectedCredentialBinding || !workspaceScopeReachable) return { status: 'absent' };
        return {
            status: 'ready',
            resolverKey: workspaceResolverKey,
            resolve: async (value, signal) => {
                const outcome = await searchWorkspaceCommits({
                    scope: workspaceScope,
                    accountId: selectedCredentialBinding.accountId,
                    accountIsCurrent: () => selectedCredentialBinding.isCurrent(),
                    query: value,
                    limit: 20,
                    signal,
                });
                if (outcome.status === 'unavailable') {
                    throw presentCommitSearchFailure(outcome, { machine: machineLabel, folder: workspaceScope.rootPath }) ?? new Error(outcome.message ?? outcome.reason);
                }
                if (outcome.status === 'recentOnly') {
                    return {
                        results: [],
                        emptyHint: t('universalSearch.commitsUpdateRequired'),
                    };
                }
                return outcome.entries.map((entry) => ({
                    id: entry.sha,
                    scopeKey: buildUniversalSearchWorkspaceScopeKey(selectedCredentialBinding.accountId, workspaceScope),
                    sourceId: UNIVERSAL_SEARCH_SOURCE_IDS.commits,
                    kind: 'workspaceCommit',
                    title: entry.subject,
                    subtitle: `${entry.shortSha} · ${entry.authorName}`,
                    target: { kind: 'workspaceCommit', scope: workspaceScope, sha: entry.sha, workspaceRefId: workspaceRef?.id ?? null, sessionId: activeSession?.id ?? null, serverId: workspaceScope.serverId, accountId: selectedCredentialBinding.accountId },
                }));
            },
        };
    }, [activeSession?.id, selectedCredentialBinding, workspaceRef?.id, workspaceResolverKey, workspaceScope, workspaceScopeReachable, workspaceSearchAvailable, workspaceUnavailableHint, machineLabel]);

    const accountLifetime = addressedPluginHome ? addressedPluginLifetime : pluginAccount.lifetime;
    const pluginLifetimeRevision = addressedPluginHome ? homeCredentialRevision : pluginAccount.revision;
    const currentPluginProjectionRef = React.useRef(pluginProjection.pluginUiProjection);
    currentPluginProjectionRef.current = pluginProjection.pluginUiProjection;
    const readCurrentAddressedPluginProjection = React.useCallback(() => currentPluginProjectionRef.current, []);
    const pluginScopeIsCurrent = React.useCallback((pluginId: string, occurrenceId: string) => {
        const current = currentPluginProjectionRef.current;
        return accountLifetime !== null
            && accountLifetime.isCurrent()
            && Object.values(current?.searchProvidersById ?? {}).some((provider) => (
                provider.pluginId === pluginId && provider.occurrenceId === occurrenceId
            ));
    }, [accountLifetime]);
    const clientRegistrationRevision = usePluginUiClientExecutableRegistrationRevision();
    const localizePluginText = usePluginLocalizedTextResolver({ projection: pluginProjection.pluginUiProjection });
    const catalogueProjection = appShellProjectionMatchesScope ? appShellPluginProjection.pluginUiProjection : null;
    const catalogueProjectionRef = React.useRef(catalogueProjection);
    catalogueProjectionRef.current = catalogueProjection;
    const readCurrentCatalogueProjection = React.useCallback(() => catalogueProjectionRef.current, []);
    const pluginSections = React.useMemo(() => buildPluginSearchProviderSections({
        catalogueProjection: {
            projection: catalogueProjection,
            scope: { serverId: scope.serverId, machineId: null, interactionEnabled: appShellPluginProjection.interactionEnabled },
            readCurrent: readCurrentCatalogueProjection,
        },
        projection: pluginProjection.pluginUiProjection,
        homeMachines: pluginSearchHomeMachines,
        homeNames,
        localize: localizePluginText,
        scopedLaunchFacts: {
            serverId: scope.serverId,
            machineId: scope.machineId,
            interactionEnabled: pluginProjection.interactionEnabled,
        },
        accountLifetime,
        accountLifetimeRevision: pluginLifetimeRevision,
        readAddressedAccountProjection: addressedPluginHome ? readCurrentAddressedPluginProjection : undefined,
        isOccurrenceCurrent: pluginScopeIsCurrent,
        readCurrentUiContext: currentUiContextReader?.readCurrentUiContext,
        openSurface: openPluginSurface,
        onCommitActivation: (run, machineClientPluginId) => {
            committedPluginActivationRef.current = { run, machineClientPluginId };
        },
    }), [accountLifetime, addressedPluginHome, appShellPluginProjection.interactionEnabled, catalogueProjection, clientRegistrationRevision, currentUiContextReader, homeNames, localizePluginText, openPluginSurface, pluginLifetimeRevision, pluginProjection, pluginScopeIsCurrent, pluginSearchHomeMachines, readCurrentAddressedPluginProjection, readCurrentCatalogueProjection, scope.machineId, scope.serverId]);

    const accountIdByServerId = React.useMemo(() => new Map(
        [...credentialBindings].map(([serverId, binding]) => [serverId, binding.accountId]),
    ), [credentialBindings]);
    const scopeKey = buildUniversalSearchScopeKeyFromSeed(scope);
    const { scopeChoices, selectedScopeChoice, readScopeChoices } = React.useMemo(() => {
        const readChoices = (workspaces = workspaceRefs, resolveSessions = true) => buildUniversalSearchScopeChoices({
            accountIdByServerId,
            profiles,
            workspaces,
            sessions: resolveSessions ? sessions : [],
            readMachineTarget: readMachineControlTargetForSession,
            includeAllMachines: true,
            allMachinesLabel: t('conversationSearch.scopeAllMachines'),
        });
        // Closed chrome needs descriptors, not the workspace × Session target join.
        const choices = readChoices(workspaceRefs, scopePickerOpen);
        // The selected label has always matched the complete scope, including the first
        // admitted Session. Resolve only its workspace while the choices are not presented.
        const selectedChoices = !scopePickerOpen && workspaceScope
            ? readChoices(workspaceRefs.filter(workspace => tryBuildWorkspaceCacheKey(workspaceScopeFromProject(workspace, workspace.rootPath)) === tryBuildWorkspaceCacheKey(workspaceScope)))
            : choices;
        return { scopeChoices: choices, selectedScopeChoice: selectedChoices.find(choice => choice.key === scopeKey), readScopeChoices: readChoices };
    }, [accountIdByServerId, profiles, scopeKey, scopePickerOpen, sessions, workspaceRefs, workspaceScope]);
    // The scope chip exists only when there is a choice to make. With one Home (and no workspace
    // scopes) it would restate the obvious, so Search shows no chip at all.
    const hasScopeChoice = scopeChoices.length > 1;
    const currentScopeProfile = profiles.find((profile) => areServerProfileIdentifiersEquivalent(profile.id, scope.serverId));
    const currentScopeLabel = selectedScopeChoice?.label
        ?? (currentScopeProfile ? resolveHomeDisplayLabel(currentScopeProfile, currentScopeProfile.id) : null)
        ?? scope.rootPath?.split(/[\\/]/).filter(Boolean).pop()
        ?? '';
    // The Home (or workspace) scope is a SelectionList filter: one chip beside the field that opens the
    // choices, the same chip every picker uses.
    const scopeFilters = React.useMemo<ReadonlyArray<SelectionListFilter> | undefined>(() => hasScopeChoice ? [{
        id: 'scope',
        label: t('universalSearch.scopeFilterLabel'),
        valueLabel: currentScopeLabel,
        // The chip shows what the scope is: a Home, or every machine in it.
        icon: <Icon name={scope.machineScope === 'all' ? 'desktop' : 'house'} size={12} color={theme.colors.text.secondary} />,
        options: scopeChoices.map((choice) => choice.scope.machineScope === 'all'
            ? { id: choice.key, label: choice.label, subtitle: t('conversationSearch.scopeAllMachinesSubtitle'),
                icon: <Icon name="desktop" size={14} color={theme.colors.text.secondary} /> }
            // A folder scope says where it lives, as project rows do, so two "happier" folders read apart.
            : choice.scope.rootPath && choice.scope.machineId
                ? { id: choice.key, label: choice.label, subtitle: [formatPathRelativeToHome(choice.scope.rootPath, machineHomeById.get(choice.scope.machineId)),
                    machineNameById.get(choice.scope.machineId)].filter(Boolean).join(' · ') }
                : { id: choice.key, label: choice.label }),
        selectedId: scopeKey,
        // The Home is where the search looks: its chip stays on the field's row at every width. On a phone
        // it draws only its glyph, so the field keeps room for its placeholder; the popover keeps the name.
        pairsWithSearch: true,
        iconOnly: deviceType === 'phone',
        open: scopePickerOpen,
        onOpenChange: setScopePickerOpen,
        onChange: (choiceKey: string) => {
            const choice = scopeChoices.find((candidate) => candidate.key === choiceKey);
            if (!choice) return;
            setSelectedOptionId(null);
            setScopeChosen(true);
            setScope(choice.scope);
        },
        testID: 'universal-search:scope',
    }] : undefined, [currentScopeLabel, deviceType, hasScopeChoice, machineHomeById, machineNameById, scope.machineScope, scopeChoices, scopeKey, scopePickerOpen, theme.colors.text.secondary]);

    const conversationMachineId = scope.machineId ?? workspaceScope?.machineId ?? null;
    const scanAvailability = useConversationSearch({ query: { v: 1, query: '', scope: { type: 'global' }, mode: 'auto' },
        mode: 'indexed', providers: { homeSessions: false, daemonEnabled: memoryProvider.conversation?.daemonEnabled === true }, accountLifetime: selectedCredentialBinding,
        ...(scope.machineScope !== 'all' ? { machineIds: conversationMachineId ? [conversationMachineId] : [] } : {}),
        enabled: hasSessionDiscoveryQuery && selectedCredentialIsCurrent,
    });
    const beginExternalConversationSearch = React.useCallback((value: string) => {
        const machineId = conversationMachineId ?? scanAvailability.result?.machines.find(machine => machine.standardSearchEnabled)?.machineId;
        if (!machineId || !canonicalScopeServerId || !scope.accountId
            || !selectedCredentialBinding?.isCurrent() || selectedCredentialBinding.accountId !== scope.accountId) return;
        const machineLabel = conversationMachineNames?.get(machineId) ?? getMachineSentenceName(undefined);
        setExternalConversationSearch({
            target: { machineId, serverId: canonicalScopeServerId, accountId: scope.accountId },
            ...(scope.machineScope === 'all' ? { machineIds: scanAvailability.result?.machines.map(machine => machine.machineId) ?? [] } : {}),
            query: value, machineLabel, accountLifetime: selectedCredentialBinding,
        });
    }, [canonicalScopeServerId, conversationMachineId, conversationMachineNames, scanAvailability.result, scope.accountId, scope.machineScope, selectedCredentialBinding]);
    const selectSource = React.useCallback((next: string) => {
        activationGeneration.current += 1;
        setSelectedOptionId(null);
        setSource(next === 'fileContent' || next === 'files' || next === 'symbols' ? next : undefined);
        if (next !== 'fileContent') { setMatchCase(false); setRegex(false); setReplaceOpen(false); }
    }, []);
    const showAllFileMatches = React.useCallback(() => selectSource('fileContent'), [selectSource]);
    const searchEverything = React.useCallback(() => selectSource('everything'), [selectSource]);
    const fileContentScopeLabel = workspaceScope ? [
        fileContentFolderLabel,
        machineNameById.get(workspaceScope.machineId) ?? workspaceScope.machineId,
    ].filter(Boolean).join(' · ') : undefined;
    // No folder in scope (or a refused broad root): Text in files offers the recent project folders instead of guessing one.
    const fileContentFolders = React.useMemo<ReadonlyArray<UniversalSearchFolderSuggestion>>(() => workspaceScope && !isScopeRootTooBroad
        ? []
        : alternateProjectFolders.map((project) => ({
                id: project.workspaceRefId,
                name: project.title,
                ...(project.subtitle ? { subtitle: project.subtitle } : {}),
                onSelect: () => {
                    setRootTooBroadScopeKey(null);
                    setSelectedOptionId(null);
                    setScopeChosen(true);
                    setScope(readScopeChoices(workspaceRefs.filter(workspace => workspace.id === project.workspaceRefId && areServerProfileIdentifiersEquivalent(workspace.serverId, project.serverId)))
                        .find(choice => choice.scope.machineId === project.machineId && choice.scope.rootPath === project.rootPath)?.scope
                        ?? { accountId: project.accountId, serverId: project.serverId, machineId: project.machineId, rootPath: project.rootPath,
                            ...(project.workspace ? { workspace: project.workspace } : {}), sessionId: null });
                },
            })), [alternateProjectFolders, isScopeRootTooBroad, readScopeChoices, workspaceRefs, workspaceScope]);
    // Opening a reviewed row (its file at the line) goes through the same activation as a Text in files hit.
    const commitReplaceOpen = React.useCallback((path: string, line: number) => {
        if (!workspaceScope || !selectedCredentialBinding) return;
        const anchor = { kind: 'fileLine' as const, startLine: line };
        committedResultRef.current = { id: `${path}:${line}`, sourceId: UNIVERSAL_SEARCH_SOURCE_IDS.fileContent,
            scopeKey: buildUniversalSearchWorkspaceScopeKey(selectedCredentialBinding.accountId, workspaceScope),
            kind: 'workspaceFile', title: path, subtitle: `${path}:${line}`,
            target: { kind: 'workspaceFile', scope: workspaceScope, path, anchor,
                find: { query, options: { matchCase, regex }, target: { kind: 'file', path, anchor } },
                workspaceRefId: workspaceRef?.id ?? null, sessionId: activeSession?.id ?? null,
                serverId: workspaceScope.serverId, accountId: selectedCredentialBinding.accountId } };
    }, [activeSession?.id, matchCase, query, regex, selectedCredentialBinding, workspaceRef?.id, workspaceScope]);
    const replaceSections = React.useMemo(() => replaceMatcher ? buildReplaceReviewSections({
        model: replaceModel, matcher: replaceMatcher, scopeLabel: fileContentFolderLabel ?? t('universalSearch.content.textInFiles'),
        machineLabel, available: Boolean(workspaceScope && workspaceSearchAvailable && selectedCredentialBinding),
        reachable: workspaceScopeReachable, commitOpen: commitReplaceOpen, compact: deviceType === 'phone',
        ...(props.presentation === 'modal' ? { onLeaveForApproval: requestClose } : {}),
    }) : null, [props.presentation, requestClose, commitReplaceOpen, deviceType, fileContentFolderLabel, machineLabel, replaceMatcher, replaceModel, selectedCredentialBinding, workspaceScope, workspaceScopeReachable, workspaceSearchAvailable]);
    const handleChooseTarget = useEventCallback((id: string, option: SelectionListOption) => handleSelect(id, option, 'preview', 'ask'));
    const handleAssignShortcut = useEventCallback((id: string, option: SelectionListOption) => handleSelect(id, option, 'preview', 'assign'));
    const commandActions = React.useMemo<CommandPaletteOptionActions>(() => ({
        onChooseTarget: handleChooseTarget,
        onAssignShortcut: handleAssignShortcut,
    }), [handleChooseTarget, handleAssignShortcut]);
    const externalConversationSearchConfig = React.useMemo(() => (
        (conversationMachineId || scope.machineScope === 'all') && canonicalScopeServerId && selectedCredentialIsCurrent
            ? {
                standardSearchEnabled: hasConversationSearchScanFallback(scanAvailability.result),
                // Every machine in scope is scanned when the scope says so; the row then names no single machine.
                ...(scope.machineScope !== 'all' && conversationMachineId ? {
                    machineLabel: conversationMachineNames?.get(conversationMachineId) ?? getMachineSentenceName(undefined),
                } : {}),
                onSearch: beginExternalConversationSearch,
            }
            : undefined
    ), [beginExternalConversationSearch, canonicalScopeServerId, conversationMachineId, conversationMachineNames, scanAvailability.result, scope.machineScope, selectedCredentialIsCurrent]);
    const previousSearchSections = React.useRef<readonly SelectionListSectionDescriptor[]>([]);
    const baseSearchSections = React.useMemo(() => source === 'files' && !hasQuery && emptyFileProjection?.virtualizedOptionSource
        ? emptyFileProjection : buildUniversalSearchBaseSections({
        hasQuery,
        homeNames,
        previousSections: previousSearchSections.current,
        commands: props.commands,
        commandActions,
        sessions: sessionEntities,
        pinnedSessionIds: pinnedSessionSearchIds,
        sessionInventoryStatus,
        projectInventoryStatus,
        projects,
        searchSettingsPages,
        settingsSearchRevision: settingsCatalog.searchRevision,
        transcript,
        files,
        recentFiles: recentFileResults,
        changedFilesScope: activeSession ? 'session' : 'folder',
        ...(workspaceScope && workspaceScopeUnreachable ? { filesStatusHint: t('universalSearch.quickOpen.offline', { machine: machineLabel }) } : {}),
        ...(source === 'files' && fileContentFolderLabel ? { filesNoMatch: { scopeLabel: fileContentFolderLabel, onSearchEverything: searchEverything } } : {}),
        symbols: symbolsSource,
        fileContent,
        fileContentScopeLabel,
        fileContentFolders,
        onShowAllFileMatches: showAllFileMatches,
        source,
        commits,
        pluginSections,
        onCommitResult: commitSearchResult,
    }, 'virtualized'), [commandActions, commitSearchResult, activeFilePath, activeSession, searchEverything, fileContentFolderLabel, emptyFileProjection, commits, fileContent, fileContentFolders, fileContentScopeLabel, files, pluginSections, projectInventoryStatus, projects, props.commands, hasQuery, homeNames, recentFileResults, searchSettingsPages, sessionEntities, sessionInventoryStatus, pinnedSessionSearchIds, settingsCatalog.searchRevision, showAllFileMatches, source, symbolsSource, transcript, workspaceResolverKey, workspaceScope, workspaceScopeUnreachable, machineLabel]);
    previousSearchSections.current = baseSearchSections.sections;
    const hasLocalQueryMatch = React.useMemo(() => {
        const trimmed = query.trim();
        if (!trimmed || !hasSessionDiscoveryQuery) return false;
        const normalized = trimmed.toLowerCase();
        return baseSearchSections.sections.some((section) => {
            if (section.kind !== 'static' || section.options.length === 0) return false;
            return section.options.some((option) => (
                option.label.toLowerCase().includes(normalized)
                || (option.subtitle?.toLowerCase().includes(normalized) ?? false)
                || (option.searchText?.toLowerCase().includes(normalized) ?? false)
                || (option.exactSearchText?.split('\n').some((value) => value.trim().toLowerCase() === normalized) ?? false)
            ));
        });
    }, [baseSearchSections.sections, hasSessionDiscoveryQuery, query]);
    const savedWorkflowsDemandedRef = React.useRef(false);
    React.useEffect(() => {
        if (!hasSessionDiscoveryQuery) {
            setDiscoverHydratedSessions(false);
            savedWorkflowsDemandedRef.current = false;
            return;
        }
        if (!hasLocalQueryMatch) {
            setDiscoverHydratedSessions(true);
        }
        if (!savedWorkflowsDemandedRef.current && (!hasLocalQueryMatch || /\bworkflow/i.test(query))) {
            savedWorkflowsDemandedRef.current = true;
            props.onDemandSavedWorkflows?.();
        }
    }, [hasLocalQueryMatch, hasSessionDiscoveryQuery, props.onDemandSavedWorkflows, query]);
    const searchSections = React.useMemo(() => applyUniversalSearchQueryPresentation(baseSearchSections, {
        query,
        source,
        externalConversationSearch: externalConversationSearchConfig,
    }), [baseSearchSections, externalConversationSearchConfig, query, source]);
    const highlightLabelQueryMatches = !replaceSections && !(source === 'fileContent' && !workspaceScope);
    const sections = replaceSections ?? searchSections.sections;
    const rootStep = React.useMemo<SelectionListStep>(() => ({
        id: 'universal-search',
        virtualization: 'force',
        // Quick open names its one job (lab FB2 "Go to file").
        inputPlaceholder: source === 'files' ? t('projects.code.goToFile') : t('commandPalette.placeholder'),
        // Text in files with no folder lists the recent ones; with none, it says how to get one.
        emptyStateLabel: source === 'fileContent' && !workspaceScope ? t('universalSearch.content.noFolder')
            : source === 'fileContent' && query.length === 0 ? t('universalSearch.content.placeholder') : t('selectionList.emptyMatch'),
        sections,
        ...(!replaceSections && searchSections.virtualizedOptionSource ? { virtualizedOptionSource: searchSections.virtualizedOptionSource } : {}),
        // The review is the Machine's answer for the typed query; the field never narrows it further.
        // With no folder in scope the query is what the chosen folder will be searched for, not a filter on folders.
        ...(replaceSections || (source === 'fileContent' && !workspaceScope) ? { disableInputFilter: true } : {}),
        // Quiet key hints; SelectionList shows the footer only with a hardware keyboard.
        // In Text in files every row is a line: Return opens it there, and ⌫ on the empty field goes back
        // to everything (lab G1s). With text hits inline, the hint names the shortcut to the scope (lab G1).
        footerHints: replaceSections ? [
            { id: 'move', label: '↑↓', description: t('commandPalette.hints.move') },
            ...(replaceModel.results ? [{ id: 'open', label: '↵', description: t('commandPalette.hints.open') }] : [
                { id: 'include', label: '↵', description: t('universalSearch.replace.includeHint') },
                { id: 'open', label: '⌘↵', description: t('commandPalette.hints.openAtLine') },
            ]),
        ] : source === 'files' ? [
            // Lab FB2: ⌘↵ opens the file beside, ⌫ on the empty field leaves the scope.
            { id: 'move', label: '↑↓', description: t('commandPalette.hints.move') },
            { id: 'open', label: '↵', description: t('commandPalette.hints.open') },
            { id: 'beside', label: '⌘↵', description: t('files.pane.menu.openBeside') },
            { id: 'everything', label: '⌫', description: t('universalSearch.quickOpen.searchEverything') },
            { id: 'close', label: 'esc', description: t('commandPalette.hints.close') },
        ] : source === 'fileContent' ? [
            { id: 'move', label: '↑↓', description: t('commandPalette.hints.move') },
            // With no folder in scope the rows choose a folder, so no line opens yet.
            ...(workspaceScope ? [{ id: 'open', label: '↵', description: t('commandPalette.hints.openAtLine') }] : []),
            { id: 'everything', label: '⌫', description: t('universalSearch.content.everything') },
            { id: 'close', label: 'esc', description: t('commandPalette.hints.close') },
        ] : [
            { id: 'move', label: '↑↓', description: t('commandPalette.hints.move') },
            { id: 'open', label: '↵', description: t('commandPalette.hints.open') },
            ...(workspaceScope && query.trim().length > 0 && textInFilesShortcut
                ? [{ id: 'text-in-files', label: textInFilesShortcut, description: t('universalSearch.content.textInFiles') }] : []),
            { id: 'close', label: 'esc', description: t('commandPalette.hints.close') },
        ],
    }), [query, replaceModel.results, replaceSections, searchSections.virtualizedOptionSource, sections, source, textInFilesShortcut, workspaceScope]);

    const leaveTerminalScope = React.useCallback(() => {
        setSelectedOptionId(null);
        setTerminalScope(null);
    }, []);
    const terminalScopeChrome = useTerminalJumpScopeChrome(terminalJump !== null, leaveTerminalScope);
    const activateTerminalJump = React.useCallback((optionId: string, placement: 'bottom' | 'details') => {
        if (!terminalJump) return;
        setSelectedOptionId(optionId);
        void runUniversalSearchActivation({
            prepare: () => terminalJump.hasOption(optionId),
            dismiss: props.onRequestClose,
            activate: () => terminalJump.activate(optionId, placement),
            presentFailure: () => { Modal.alert(t('common.error'), t('errors.searchFailed')); },
        });
    }, [props.onRequestClose, terminalJump]);
    const handleTerminalJumpSelect = React.useCallback((optionId: string) => activateTerminalJump(optionId, 'bottom'), [activateTerminalJump]);
    const handleTerminalJumpDetails = React.useCallback((optionId: string) => activateTerminalJump(optionId, 'details'), [activateTerminalJump]);

    const isBuiltInTargetCurrent = React.useCallback((target: UniversalSearchResult['target']) => {
        if (target.kind === 'workspaceSymbol') {
            const input = readSymbolsInput();
            if (!input || (!input.getWorkspaceSymbols && target.path !== input.target.path) || target.workspaceRefId !== input.target.workspaceRefId
                || target.sessionId !== input.target.sessionId
                || tryBuildWorkspaceCacheKey(target.scope) !== tryBuildWorkspaceCacheKey(input.target.scope)) return false;
        }
        const targetServerId = 'serverId' in target ? target.serverId : null;
        const targetAccountId = 'accountId' in target ? target.accountId : null;
        const activationBindings = target.kind === 'project' ? credentialBindings : paneContext?.fileFindSeedAccountBindings ?? credentialBindings;
        const targetBinding = targetServerId
            ? activationBindings.get(resolveServerProfileScopeIdForIdentifier(targetServerId)) ?? null
            : null;
        return isUniversalSearchTargetCurrent({
            target,
            accountScope: targetServerId && profiles.some((profile) => areServerProfileIdentifiersEquivalent(profile.id, targetServerId))
                ? {
                    serverId: resolveServerProfileScopeIdForIdentifier(targetServerId),
                    accountId: targetAccountId ?? '',
                    current: targetAccountId !== null
                        && targetBinding !== null
                        && areServerProfileIdentifiersEquivalent(targetBinding.serverId, targetServerId)
                        && targetBinding.accountId === targetAccountId
                        && targetBinding.isCurrent(),
                }
                : null,
            workspaces: workspaceRefs,
            settingsPages: settingsById,
            resolveSessionWorkspaceTarget: resolveWorkspaceTargetForSession,
            // Opening an addressed Project on another Home reads its Account row, not its daemon.
            isWorkspaceScopeReachable: workspace => (target.kind === 'project'
                && !areServerProfileIdentifiersEquivalent(target.serverId, activeProjectScope?.serverId ?? ''))
                || isWorkspaceScopeReachable(workspace),
        });
    }, [activeProjectScope, credentialBindings, paneContext, profiles, readSymbolsInput, settingsById, workspaceRefs]);

    const readExactSessionForActivation = React.useCallback(async (target: Readonly<{
        serverId: string;
        accountId: string;
        sessionId: string;
    }>): Promise<MemorySearchSessionRead> => {
        const binding = credentialBindings.get(
            resolveServerProfileScopeIdForIdentifier(target.serverId),
        ) ?? null;
        if (
            !binding
            || !binding.isCurrent()
            || binding.accountId !== target.accountId
            || !areServerProfileIdentifiersEquivalent(binding.serverId, target.serverId)
        ) return { ok: false };

        const controller = new AbortController();
        const retirement = binding.onRetire(() => controller.abort());
        let authority: Awaited<ReturnType<typeof captureMemorySearchSessionReadAuthority>> | null = null;
        try {
            authority = await captureMemorySearchSessionReadAuthority({
                serverId: target.serverId,
                accountId: target.accountId,
            });
            if (controller.signal.aborted || !binding.isCurrent()) return { ok: false };
            const read = await readMemorySearchSessionForServerScope({
                target: {
                    sessionKey: buildUniversalSearchScopeKey([
                        target.accountId,
                        target.serverId,
                        target.sessionId,
                    ]),
                    ...target,
                },
                authority,
                signal: controller.signal,
            });
            return !controller.signal.aborted && binding.isCurrent()
                ? read
                : { ok: false };
        } catch {
            return { ok: false };
        } finally {
            retirement.dispose();
            await authority?.release();
        }
    }, [credentialBindings]);

    const handleSelect = useEventCallback((optionId: string, option: SelectionListOption, intent: 'preview' | 'beside' = 'preview', commandIntent: 'current' | 'ask' | 'assign' = 'current') => {
        if (optionId === EXTERNAL_CONVERSATION_SEARCH_OPTION_ID || optionId === ALL_FILE_MATCHES_OPTION_ID || optionId === MORE_FILES_OPTION_ID
            || optionId.startsWith(FILE_CONTENT_FOLDER_OPTION_PREFIX)) {
            committedResultRef.current = null;
            committedPluginActivationRef.current = null;
            setSelectedOptionId(null);
            return;
        }
        // A review row includes or leaves out its matches in place; only a committed open leaves the surface.
        if (optionId.startsWith(REPLACE_OPTION_PREFIX) && !committedResultRef.current) return;
        const result = committedResultRef.current;
        const pluginActivation = committedPluginActivationRef.current;
        const command = result || pluginActivation ? null : findCommandForOptionId(props.commands, optionId)
            ?? readCommandPaletteOptionCommand(option);
        committedResultRef.current = null;
        committedPluginActivationRef.current = null;
        setSelectedOptionId(optionId);
        const sourceAccountIsCurrent = () => {
            if (!result || !('accountId' in result.target)) return true;
            const target = result.target;
            const serverId = 'scope' in target ? target.scope.serverId : target.serverId;
            const binding = credentialBindings.get(resolveServerProfileScopeIdForIdentifier(serverId));
            return binding?.isCurrent() === true && binding.accountId === target.accountId;
        };
        // The Home credential owns the accepted open after the Search reader is dismissed.
        const projectBinding = result?.target.kind === 'project'
            ? credentialBindings.get(resolveServerProfileScopeIdForIdentifier(result.target.serverId)) : undefined;
        const projectLifetime = projectBinding ? readServerAccountScopeOwnerLifetime(projectBinding) : undefined;
        const generation = activationGeneration.current;
        void runUniversalSearchActivation({
            isCurrent: () => activationGeneration.current === generation,
            prepare: () => result
                ? sourceAccountIsCurrent() && prepareUniversalSearchResult(result.target, {
                    isTargetCurrent: isBuiltInTargetCurrent,
                    readExactSession: readExactSessionForActivation,
                })
                : pluginActivation
                    ? accountLifetime?.isCurrent() === true
                    : command !== null,
            // Shortcut capture keeps this mounted writer's Account context until the person finishes.
            dismiss: commandIntent === 'assign' ? () => {} : props.onRequestClose,
            machineClientPluginId: pluginActivation?.machineClientPluginId,
            openWithDismissal: commandIntent === 'assign' || (commandIntent === 'ask' && command?.chooseTarget)
                ? undefined : command?.openWithDismissal,
            activate: async () => {
                if (result) {
                    const outcome = await activateUniversalSearchResult(result.target, {
                        openExternalConversation: async target => {
                            const binding = credentialBindings.get(resolveServerProfileScopeIdForIdentifier(target.serverId));
                            if (!binding?.isCurrent() || binding.accountId !== target.accountId) return false;
                            return await openConversationSearchResult({ target, accountLifetime: binding,
                                state: { requestToken: 0, linkingCandidateKey: null },
                                openSession: (sessionId, destination, seed) => openChatWithFindSeed({
                                    handoff: paneContext?.fileFindSeedHandoff, destination: { sessionId, serverId: destination.serverId ?? '' },
                                    seed, authority: paneContext?.fileFindSeedAccountBindings.get(resolveServerProfileScopeIdForIdentifier(destination.serverId)),
                                    open: () => navigateToSession(sessionId, { serverId: destination.serverId ?? undefined }),
                                }),
                            });
                        },
                        navigateToSession: (sessionId, options) => {
                            const { find, ...destination } = options ?? {};
                            return openChatWithFindSeed({
                                handoff: paneContext?.fileFindSeedHandoff,
                                destination: { sessionId, serverId: destination.serverId ?? '' }, seed: find,
                                // The destination owns launch custody after Search dismisses.
                                authority: paneContext?.fileFindSeedAccountBindings.get(resolveServerProfileScopeIdForIdentifier(destination.serverId)),
                                open: () => navigateToSession(sessionId, destination),
                            });
                        },
                        push: (path) => { router.push(path as never); },
                        openProject,
                        ...(projectLifetime ? { projectAccount: { lifetime: projectLifetime, isCurrent: projectLifetime.isCurrent } } : {}),
                        currentSessionId: props.activeSessionId,
                        openFile,
                        isTargetCurrent: result.target.kind === 'project' ? undefined : isBuiltInTargetCurrent,
                    }, { intent });
                    return outcome.ok ? true : outcome.reason === 'cancelled' ? null : false;
                }
                if (pluginActivation) {
                    const outcome = await pluginActivation.run();
                    return outcome.ok ? true : outcome;
                }
                if (command) {
                    if (commandIntent === 'assign') {
                        if (!command.shortcutCommandId) return null;
                        await assignShortcut(command.shortcutCommandId, command.title);
                    }
                    else if (commandIntent === 'ask' && command.chooseTarget) await command.chooseTarget();
                    else await command.action();
                    return true;
                }
                return false;
            },
            presentFailure: (failure) => {
                if (!failure || 'errorCode' in failure) {
                    if (failure?.errorCode === 'not_found') {
                        Modal.alert(t('errors.sessionDeleted'), t('errors.sessionDeletedDescription'));
                    } else {
                        Modal.alert(t('common.error'), t('errors.searchFailed'));
                    }
                    return;
                }
                const details = 'details' in failure ? failure.details : undefined;
                alertActionExecutionFailure({
                    ...failure,
                    errorCode: failure.code,
                    details: { ...(isJsonObject(details) ? details : {}), reason: failure.reason },
                }, { fallbackMessage: t('errors.searchFailed'), closedCodesOnly: true });
            },
        });
    });

    const handleCommandSelect = useEventCallback((optionId: string, option: SelectionListOption) => {
        // ⌘↵ on a reviewed match opens its file at the line, beside, like a Text in files hit.
        const match = /^replace:match:(.*):(\d+):\d+$/u.exec(optionId);
        if (match) commitReplaceOpen(match[1]!, Number(match[2]));
        else if (optionId.startsWith(REPLACE_OPTION_PREFIX)) return;
        handleSelect(optionId, option, 'beside');
    });
    useKeyboardShortcutHandlers(React.useMemo(() => ({
        'search.replace.apply': () => {
            if (!reviewActive || !replaceModel.canApply) return 'pass';
            void replaceModel.apply();
            return 'handled';
        },
    }), [replaceModel, reviewActive]));

    const activeRootStep = terminalJump?.step ?? rootStep;
    const activeStepIdRef = React.useRef<string | null>(null);
    const handleActiveStepChange = useEventCallback((step: SelectionListStep) => {
        const previousStepId = activeStepIdRef.current;
        activeStepIdRef.current = step.id;
        // The controller owns the query. Mount and content refreshes retain it; a nested step starts
        // its own search, and leaving it returns to the root's query.
        if (step.id !== activeRootStep.id) setNestedStepQuery('');
        else if (nestedStepQuery !== null) setNestedStepQuery(null);
        else if (previousStepId !== null && previousStepId !== step.id) changeQuery('');
    });
    const inputQuery = nestedStepQuery ?? query;
    // Find lab G1s: Text in files is a scope token that × (or ⌫ on an empty field) removes; Search over
    // everything shows no source chip. The way in is the "All matches" row, ⌘⇧F, or its command.
    const sourceFilters = React.useMemo<readonly SelectionListFilter[]>(() => source ? [{
        id: 'source',
        label: t('tools.names.search'),
        // Names the folder and machine it searches (lab G1s "Text in happier · MacBook Pro"), not only what it searches.
        valueLabel: source === 'files' ? t('universalSearch.quickOpen.filesInScope', { scope: fileContentFolderLabel ?? t('universalSearch.sections.files') })
            : source === 'symbols' ? symbolsInput?.getWorkspaceSymbols ? t('files.pane.intelligence.workspaceSymbols')
                : activeFilePath ? t('universalSearch.quickOpen.symbolsInFile', { file: activeFilePath.split('/').at(-1) ?? activeFilePath }) : t('universalSearch.quickOpen.symbolsNeedFile')
            : fileContentScopeLabel ? t('universalSearch.content.textInScope', { scope: fileContentScopeLabel }) : t('universalSearch.content.textInFiles'),
        // The chip row beneath the field on a phone names the folder alone (lab G1sp "Text in happier"); the machine stays in the name.
        ...(source === 'fileContent' && fileContentFolderLabel ? { rowValueLabel: t('universalSearch.content.textInScope', { scope: fileContentFolderLabel }) } : {}),
        // The token carries what it searches: a file for quick open (lab FB2), code for symbols, Aa for text.
        icon: <Icon name={source === 'files' ? 'file' : source === 'symbols' ? 'code' : 'text-aa'} size={12} color={theme.colors.text.secondary} />,
        active: true,
        onClear: () => selectSource(source === 'symbols' ? 'files' : 'everything'),
        clearAccessibilityLabel: t('universalSearch.content.everything'),
        testID: 'universal-search:source',
    }] : [], [activeFilePath, fileContentFolderLabel, fileContentScopeLabel, selectSource, source, theme.colors.text.secondary]);
    const combinedFilters = React.useMemo(() => [...(scopeFilters ?? []), ...sourceFilters], [scopeFilters, sourceFilters]);
    // ⌫ on an empty field drops the Text in files token, as it leaves the Terminals scope (lab G1s).
    const sourceInputBehavior = React.useMemo<SelectionListInputBehavior | undefined>(() => source ? {
        onBackspaceAtEnd: (input) => {
            if (input.length > 0) return null;
            selectSource(source === 'symbols' ? 'files' : 'everything');
            return '';
        },
    } : undefined, [selectSource, source]);
    const activeFilters = terminalJump ? terminalScopeChrome.filters : combinedFilters;
    // Aa and .* read as the Find bar's toggles (lab G1s): quiet mono glyphs, no well at rest, the accent ink when on.
    const optionGlyph = (glyph: string, on: boolean) => <Text style={[Typography.mono(), Typography.variant('meta'), { fontWeight: '600', color: on ? theme.colors.state.active.textForeground : theme.colors.text.secondary }]}>{glyph}</Text>;
    // One find over a project (Code's Go to file, Text in files): Files and Text switch in place, keeping the folder and the query.
    // A phone's band keeps the field wide: the same glyphs as the source token, the words as their names.
    const findModeIcons = deviceType === 'phone';
    const findModeTabs = React.useMemo(() => [
        { id: 'files' as const, label: t('universalSearch.content.findFiles'),
            ...(findModeIcons ? { icon: <Icon name="file" size={14} color={theme.colors.text.secondary} /> } : {}) },
        { id: 'fileContent' as const, label: t('universalSearch.content.findText'),
            ...(findModeIcons ? { icon: <Icon name="text-aa" size={14} color={theme.colors.text.secondary} /> } : {}) },
    ], [findModeIcons, theme.colors.text.secondary]);
    const findModeSwitch = !terminalJump && workspaceScope && (source === 'files' || source === 'fileContent')
        ? <SegmentedTabBar<'files' | 'fileContent'> compact segmentSizing="content" accessibilityLabel={t('universalSearch.content.findMode')}
            tabs={findModeTabs} activeTabId={source} onSelectTab={selectSource} testIDPrefix="universal-search:find-mode" />
        : null;
    const textOptions = source === 'fileContent' && !terminalJump;
    const inputSuffix = findModeSwitch || textOptions ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.s4 }}>{findModeSwitch}{textOptions ? <>
        <IconButton testID="universal-search:match-case" variant="plain" icon={optionGlyph('Aa', matchCase)}interactiveTargetGapPx={4} accessibilityRole="switch" accessibilityLabel={t('universalSearch.content.matchCase')} tooltip={t('universalSearch.content.matchCase')} checked={matchCase} onPress={() => setMatchCase((value) => !value)} />
        <IconButton testID="universal-search:regex" variant="plain" icon={optionGlyph('.*', regex)}interactiveTargetGapPx={4} accessibilityRole="switch" accessibilityLabel={t('universalSearch.content.regex')} tooltip={t('universalSearch.content.regex')} checked={regex} onPress={() => setRegex((value) => !value)} />
        {replaceOpen ? null : <IconButton testID="universal-search:replace-toggle" variant="plain" icon={<Icon name="arrows-left-right" size={14} color={theme.colors.text.secondary} />}interactiveTargetGapPx={4} accessibilityLabel={t('universalSearch.replace.show')} tooltip={t('universalSearch.replace.show')} onPress={() => { replaceToggledOpen.current = true; setReplaceOpen(true); }} />}
    </> : null}</View> : null;
    const replaceField = source === 'fileContent' && replaceOpen && !terminalJump
        // Return in the field never applies (a danger write); ⌥⌘↵ or the button does, after the review.
        ? <ReplaceField value={replacement} onChangeText={setReplacement} onHide={() => setReplaceOpen(false)} autoFocus={replaceToggledOpen.current} />
        : null;
    // Until a preview is on screen the list itself says why (first preview, error): no action to offer yet.
    const replaceFooter = reviewActive && (replaceModel.preview || replaceModel.applying || replaceModel.results)
        ? <ReplaceFooterAction model={replaceModel} compact={deviceType === 'phone'} onDone={requestClose} />
        : null;
    const replaceSummary = reviewActive ? <ReplaceResultSummary model={replaceModel} machineLabel={machineLabel}
        onLeaveForApproval={props.presentation === 'modal' ? requestClose : undefined} /> : null;
    // Full-screen on a phone-width browser (the command surface's phone presentation): the band ends with
    // its way out, as the native Search plane's close does (lab G1sp "Cancel").
    const phoneCancel = Platform.OS === 'web' && props.presentation === 'modal' && deviceType === 'phone'
        // Its own box: a text link aligns to the top of a row, and the band centres its controls.
        ? <View><TextLinkButton testID="universal-search:cancel" tone="strong" label={t('common.cancel')} onPress={requestClose} /></View>
        : null;
    const bandSuffix = inputSuffix || phoneCancel ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.s8 }}>{inputSuffix}{phoneCancel}</View> : null;
    // Text in files and the conversation results show a detail column; everything else is the compact palette.
    // Quick open previews the selected file beside the list as well (lab FB2), and `@` the symbol in it (LS3).
    const surfaceLayout: CommandSurfaceLayout = !terminalJump && (source === 'fileContent' || source === 'files' || source === 'symbols' || externalConversationSearch !== null) ? 'detail' : 'compact';
    const onSurfaceLayoutChange = props.onSurfaceLayoutChange;
    React.useEffect(() => { onSurfaceLayoutChange?.(surfaceLayout); }, [onSurfaceLayoutChange, surfaceLayout]);
    const activeSelect = useEventCallback((optionId: string, option: SelectionListOption) => (
        terminalJump ? handleTerminalJumpSelect(optionId) : handleSelect(optionId, option)
    ));
    const activeCommandSelect = useEventCallback((optionId: string, option: SelectionListOption) => (
        terminalJump ? handleTerminalJumpDetails(optionId) : handleCommandSelect(optionId, option)
    ));
    const activeAlternateSelect = useEventCallback((optionId: string, option: SelectionListOption) => (
        terminalJump ? handleTerminalJumpSelect(optionId) : handleChooseTarget(optionId, option)
    ));
    const listAccessibilityLabel = terminalJump ? t('terminalWorkspace.jump.title') : t('tools.names.search');
    if (externalConversationSearch?.accountLifetime.isCurrent()) {
        return <ExternalConversationSearchResults {...externalConversationSearch}
            homeName={readUniversalSearchHomeName(homeNames, externalConversationSearch.target.serverId)}
            onBack={() => setExternalConversationSearch(null)}
            onRequestClose={props.onRequestClose}
            onOpenSession={async (sessionId, target, find) => {
                const authority = paneContext?.fileFindSeedAccountBindings.get(resolveServerProfileScopeIdForIdentifier(target.serverId));
                await openChatWithFindSeed({
                    handoff: paneContext?.fileFindSeedHandoff,
                    destination: { sessionId, serverId: target.serverId ?? '' }, seed: find, authority,
                    open: () => navigateToSession(sessionId, {
                        ...(target.serverId ? { serverId: target.serverId } : {}),
                    }),
                });
            }}
        />;
    }
    if (Platform.OS !== 'web' && props.presentation === 'route') {
        return <UniversalSearchNativeHost rootStep={activeRootStep} query={inputQuery} onChangeQuery={changeQuery} onActiveStepChange={handleActiveStepChange} onSelect={activeSelect} onCommandSelect={activeCommandSelect} onAlternateSelect={activeAlternateSelect} onRequestClose={requestClose} selectedOptionId={selectedOptionId} listAccessibilityLabel={listAccessibilityLabel} filters={activeFilters} inputSuffix={inputSuffix} inputAccessoryRow={replaceField} bodyHeader={replaceSummary} footerAction={replaceFooter} inputBehavior={terminalJump ? terminalScopeChrome.inputBehavior : sourceInputBehavior} dynamicSectionCache={dynamicSectionCache} highlightLabelQueryMatches={highlightLabelQueryMatches} />;
    }
    return (
        <View style={styles.root} testID="universal-search-host">
            <SelectionList rootStep={activeRootStep} selectionMark="enter" optionPresentation="menu" inputValue={inputQuery} onChangeInputValue={changeQuery} onActiveStepChange={handleActiveStepChange} onSelect={activeSelect} onCommandSelect={activeCommandSelect} onAlternateSelect={activeAlternateSelect} onRequestClose={requestClose} selectedOptionId={selectedOptionId} listAccessibilityLabel={listAccessibilityLabel} filters={activeFilters} inputSuffix={bandSuffix} inputAccessoryRow={replaceField} bodyHeader={replaceSummary} footerAction={replaceFooter} inputBehavior={terminalJump ? terminalScopeChrome.inputBehavior : sourceInputBehavior} autoFocusInputOnWeb fillAvailableSpace dynamicSectionCache={dynamicSectionCache} highlightLabelQueryMatches={highlightLabelQueryMatches}
                // Lab G1s: the code preview column belongs to the Text in files scope; inline hits open their context in the row (G1).
                {...((source === 'fileContent' || source === 'files' || source === 'symbols') && !terminalJump ? { detailPane: COMMAND_SURFACE_DETAIL_PANE } : {})} />
        </View>
    );
}
