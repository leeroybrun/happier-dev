import * as React from 'react';
import { useTranscriptWorkflowRunCardsAvailable, useTranscriptWorkflowRunStarts } from './source/useTranscriptWorkflowRuns';
import { readSessionBotV1 } from '@happier-dev/protocol/sessions/identity/sessionBotV1';
import { resolveTranscriptToolVisibility } from './resolveTranscriptToolVisibility';
import {
    useStorage,
    useSessionPendingMessages,
    useSessionReferenceTarget,
    useSetting,
} from '@/sync/domains/state/storage';
import { buildSessionMetadataStabilitySignatureValue, buildStableJsonSignature } from '@/sync/domains/session/metadata/sessionMetadataStability';
import { useActiveServerAccountScope, useServerScopedMachine } from '@/sync/store/hooks';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { useSessionTranscriptSource } from './source/SessionTranscriptSourceContext';
import {
    EMPTY_MESSAGE_IDS,
    EMPTY_MESSAGES_BY_ID,
} from '@/components/sessions/transcript/chatListEmptyValues';
import type {
    ChatListInternalProps,
    ChatListProps,
} from '@/components/sessions/transcript/chatListTypes';
import { useTranscriptSessionCommon } from '@/components/sessions/transcript/transcriptSessionCommon';
import { useStableValueBySignature } from '@/components/sessions/transcript/items/stableValueBySignature';
import { preloadEnrichedMarkdownRuntime } from '@/components/markdown/enriched/preloadEnrichedMarkdownRuntime';
import { useSessionManagedWorkflowRuns } from '@/components/workflows/run/useContextManagedWorkflowRuns';
import { useSessionComposedReviewRuns } from '@/components/reviews/useSessionComposedReviewRuns';
import { useTranscriptRootDerivedItems } from '@/components/sessions/transcript/items/useTranscriptRootDerivedItems';
import { normalizeTranscriptTurnToolCallsGroupStrategy } from '@/components/sessions/transcript/turnGrouping/buildTranscriptTurns';
import { useTranscriptPlanSteps } from '@/components/sessions/transcript/planSteps/useTranscriptPlanSteps';
import { useTranscriptMarkerInputs } from '@/components/sessions/transcript/markers/useTranscriptMarkerInputs';
import { projectTranscriptTurnEnds } from '@/components/sessions/transcript/markers/transcriptMarkers';
import { useTranscriptRootNavigationState } from '@/components/sessions/transcript/navigation/useTranscriptRootNavigationState';
import { useTranscriptRootPendingRequests } from '@/components/sessions/transcript/items/useTranscriptRootPendingRequests';
import { useTranscriptRootRollbackActions } from '@/components/sessions/transcript/items/useTranscriptRootRollbackActions';
import { useTranscriptRootThinkingState } from '@/components/sessions/transcript/thinking/useTranscriptRootThinkingState';
import { useTranscriptRootMessages } from '@/components/sessions/transcript/items/useTranscriptRootMessages';
import {
    resolveTranscriptEventEmphasisByMessageId,
    resolveTranscriptHostWakeCountByMessageId,
} from '@/components/sessions/transcript/events/transcriptEventEmphasis';
import { resolveTranscriptRuntimeIssueRepeatCountByMessageId } from '@/components/sessions/transcript/events/runtimeIssueRepeatProjection';
import { isEmbedWindowContext } from '@/embed/isEmbedWindowContext';
import type { Message } from "@happier-dev/session-core/messages";
import { isRecoveredHistoryTranscriptObservation } from "@happier-dev/session-core/messages";
import { readExternalSessionOperationPresentationFromMetadata } from '@/components/sessions/transcript/items/externalSessionOperationMetadata';
import { useExternalSessionOperationTranscriptDismissal } from '@/components/sessions/transcript/items/useExternalSessionOperationTranscriptDismissal';
import { useExternalSessionOperationOwnerHydration } from '@/components/sessions/transcript/items/useExternalSessionOperationOwnerHydration';
import { readSessionOwnerMetadataView, readSessionOwnerMetadataViewPreferences } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import { useSessionMachineReachability } from '@/components/sessions/model/useSessionMachineReachability';
import { isPendingMessageInDelivery } from '@/sync/domains/pending/pendingTranscriptProjection';
import { useMachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { usePreferredServerIdForSession } from '@/sync/runtime/orchestration/serverScopedRpc/usePreferredServerIdForSession';
import { createSessionActionTarget } from '@/components/sessions/actions/sessionActionContext';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { usePluginUiProjectionCurrentness } from '@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness';
import { SESSION_MESSAGE_ACTION_PROJECTION_SECTIONS, TRANSCRIPT_ACTIVITY_PROJECTION_SECTIONS } from '@/sync/domains/plugins/ui/projectionSections';
import { useDaemonProjectionPluginSlices } from '@/agents/backendCatalog/useDaemonProjectionPluginSlices';
import { useMountedClientActionDemand } from '@/components/appShell/plugins/mountedClientActionDemand';
import { createPluginUiProjectedActionResolver } from '@/sync/domains/plugins/ui/projection';
import { usePluginTranscriptActivities } from '@/components/sessions/transcript/items/usePluginTranscriptActivities';
import { buildV2PluginProjectionById } from '@/agents/backendCatalog/daemonContributionRegistryProjectionAdapters';
import { useScopedPluginUiProjection } from '@/components/plugins/projection/useScopedPluginUiProjection';
import {
    openPluginContributedActionSessionReference,
} from '@/components/plugins/actions/openPluginContributedAction';
import {
    createPluginMessageActionHost,
    type PluginMessageActionHost,
} from '@/components/sessions/transcript/messageActions/PluginMessageActions';
import {
    createPluginContributedActionController,
    type PluginContributedActionCurrentSnapshot,
} from '@/components/plugins/actions/pluginContributedActionController';
import {
    usePluginUiClientExecutableRegistrationRevision,
} from '@/components/plugins/reactNative/clientExecutableContributions';
import { useOptionalCurrentUiContextReader } from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import { usePluginSurfaceDestinationNavigationBinding } from '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation';

export function resolveLatestCommittedActivityKey(params: Readonly<{
    messageIdsOldestFirst: readonly string[];
    messagesById: Readonly<Record<string, Message>>;
}>): string | null {
    for (let index = params.messageIdsOldestFirst.length - 1; index >= 0; index -= 1) {
        const id = params.messageIdsOldestFirst[index]!;
        const message = params.messagesById[id];
        if (!message || !isRecoveredHistoryTranscriptObservation(message)) return id;
    }
    return null;
}

const selectMachineRecordExists = (machine: Machine | null): boolean => machine !== null;

export function resolveExternalSessionOperationMachineSubscriptionTarget(params: Readonly<{
    isExactOwner: boolean;
    machineId: string | null;
    hasPresentation: boolean;
}>): string | null {
    return params.isExactOwner && params.hasPresentation
        ? params.machineId
        : null;
}

function buildNumericRecordSignature(record: Readonly<Record<string, number>>): string {
    let signature = '';
    for (const key in record) {
        if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
        signature = signature ? `${signature}|${key}:${record[key]}` : `${key}:${record[key]}`;
    }
    return signature;
}

export function useChatListRootState(props: ChatListProps) {
    const sessionSurfaceKey = props.sessionSurfaceKey;
    const currentUiContextReader = useOptionalCurrentUiContextReader();
    const destinationNavigation = usePluginSurfaceDestinationNavigationBinding();
    const {
        fork,
        forkAwareMessageDescriptors,
        forkedTranscriptEnabled,
        isLoaded,
        messageIdsOldestFirst,
        messagesById,
    } = useTranscriptRootMessages(props.session.id);
    const { messages: pendingMessages, discarded: discardedPendingMessages } = useSessionPendingMessages(props.session.id);
    const sessionServerId = usePreferredServerIdForSession({
        serverId: props.session.serverId,
        sessionId: props.session.id,
    });
    // Read only while a message is in delivery: that one waits when the Session's computer goes away.
    const computerUnreachable = useSessionMachineReachability(
        pendingMessages.some(isPendingMessageInDelivery) ? props.session.id : '',
        sessionServerId,
    ).machineReachability === 'unreachable';
    const transcriptGroupingMode = useSetting('transcriptGroupingMode');
    const transcriptGroupToolCalls = useSetting('transcriptGroupToolCalls');
    const transcriptToolCalls = useSetting('transcriptToolCalls');
    const transcriptTurnToolCallsGroupStrategy = useSetting('transcriptTurnToolCallsGroupStrategy');
    const transcriptSessionCommon = useTranscriptSessionCommon();
    const toolViewTimelineChromeMode = transcriptSessionCommon.toolChrome.toolViewTimelineChromeMode;

    const activeServerAccountScope = useActiveServerAccountScope();
    const sessionTurns = props.session.sessionTurns?.turns;
    const turnEnds = React.useMemo(() => projectTranscriptTurnEnds(sessionTurns), [sessionTurns]);
    const {
        sessionMessagePins,
        setRailHistoryDemand,
        togglePersistedSessionMessagePin,
        transcriptNavigationEntries,
    } = useTranscriptRootNavigationState({
        activeServerAccountScope,
        forkedTranscriptEnabled,
        forkMetadataByMessageId: forkAwareMessageDescriptors?.metadataByMessageId,
        messageIdsOldestFirst,
        messagesById,
        sessionId: props.session.id,
        turnEnds,
    });
    const pendingUserActionRequests = useTranscriptRootPendingRequests({
        messageIdsOldestFirst,
        messagesById,
        session: props.session,
    });
    const sharedSessionMetadataSignature = React.useMemo(
        () => buildStableJsonSignature(buildSessionMetadataStabilitySignatureValue(props.session.metadata ?? null)),
        [props.session.metadata],
    );
    const stableSharedSessionMetadata = useStableValueBySignature(
        props.session.metadata,
        sharedSessionMetadataSignature,
    );
    const externalSessionOperationPresentation = React.useMemo(
        () => readExternalSessionOperationPresentationFromMetadata(stableSharedSessionMetadata),
        [stableSharedSessionMetadata],
    );
    const ownerMetadata = readSessionOwnerMetadataView(props.session);
    const sessionMetadataSignature = React.useMemo(
        () => ownerMetadata === (props.session.metadata ?? null)
            ? sharedSessionMetadataSignature
            : buildStableJsonSignature(buildSessionMetadataStabilitySignatureValue(ownerMetadata)),
        [ownerMetadata, props.session.metadata, sharedSessionMetadataSignature],
    );
    const stableSessionMetadata = useStableValueBySignature(ownerMetadata, sessionMetadataSignature);
    const operationMachineId = React.useMemo(
        () => resolveSessionMachineId(stableSessionMetadata),
        [stableSessionMetadata],
    );
    const isExactOwner = React.useMemo(() => createSessionActionTarget({
        session: props.session,
        currentUserId: activeServerAccountScope?.accountId ?? null,
    }).isOwnedByCurrentUser, [
        activeServerAccountScope?.accountId,
        props.session,
    ]);
    const operationMachineSubscriptionTarget =
        resolveExternalSessionOperationMachineSubscriptionTarget({
            hasPresentation: externalSessionOperationPresentation !== null,
            isExactOwner,
            machineId: operationMachineId,
        });
    const operationMachineExists = useServerScopedMachine(
        sessionServerId,
        operationMachineSubscriptionTarget ?? '',
        selectMachineRecordExists,
    ) === true;
    const operationPresence = useMachinePresenceSummary(sessionServerId, operationMachineSubscriptionTarget);
    const operationMachineReachable = operationPresence.reachability === 'reachable';
    // Only this store-owned server-backed deletion fact means the target is
    // permanently gone. Session cache eviction and archiving intentionally do
    // not retire its contextual Resource LKG.
    const sessionReferenceTarget = useSessionReferenceTarget(props.session.id, props.session.serverId);
    // A transcript activity is local, live Resource state. Bind it through the
    // same session machine/server authority as the existing session operation;
    // shared/read-only viewers do not probe a local plugin Resource.
    const pluginActivityProjection = usePluginUiProjectionCurrentness({
        // Activities read only their Transcript Activity declarations (UI family);
        // the complete UI catalogue belongs to its own presenting consumers.
        sections: TRANSCRIPT_ACTIVITY_PROJECTION_SECTIONS,
        machineId: operationMachineId,
        serverId: sessionServerId,
        enabled: isExactOwner,
    });
    const pluginActivityLifetime = pluginActivityProjection.accountLifetime;
    const {
        activities: pluginTranscriptActivities,
        dismissedActivityIds: dismissedPluginTranscriptActivityIds,
        onDismissActivity: onDismissPluginTranscriptActivity,
    } = usePluginTranscriptActivities({
        accountLifetime: pluginActivityLifetime,
        interactionEnabled: pluginActivityProjection.interactionEnabled,
        machineId: pluginActivityProjection.machineId,
        platform: pluginActivityProjection.platform,
        pluginUiProjection: pluginActivityProjection.pluginUiProjection,
        serverId: pluginActivityProjection.serverId,
        sessionId: props.session.id,
        sessionRemoved: sessionReferenceTarget.deleted,
    });
    // Observe client-executable registration revisions only while this transcript actually has
    // plugin transcript activities whose action-availability projection depends on them.
    const clientExecutableRegistrationRevision = usePluginUiClientExecutableRegistrationRevision(
        undefined,
        pluginTranscriptActivities.length > 0,
    );
    const externalSessionOperationOwnerTarget = React.useMemo(() => (
        operationMachineSubscriptionTarget === null
            ? null
            : {
                machineId: operationMachineSubscriptionTarget,
                machineOnline:
                    operationMachineExists && operationMachineReachable,
                machineStatusKnown: operationMachineExists && operationPresence.reachability !== 'unknown',
                serverId: sessionServerId,
            }
    ), [
        operationMachineExists,
        operationMachineReachable,
        operationPresence.reachability,
        operationMachineSubscriptionTarget,
        sessionServerId,
    ]);
    const externalSessionOperationOwnerHydration =
        useExternalSessionOperationOwnerHydration({
            isExactOwner,
            machineId: operationMachineId,
            machineOnline:
                operationMachineExists && operationMachineReachable,
            ownerScopeKey: activeServerAccountScope
                ? serverAccountScopeKeySuffix(activeServerAccountScope)
                : null,
            presentation: externalSessionOperationPresentation,
            serverId: sessionServerId,
            sessionId: props.session.id,
        });
    // Offered ONLY while the exact owner's own status read failed: `not_owner`/`offline`
    // readers are not recovering anything by re-reading, and `loading`/`ready` have no
    // failure to recover from. Gating here keeps the row a pure presentation of the
    // hydration owner's status rather than a second decision-maker.
    const externalSessionOperationOwnerCheckAgain =
        externalSessionOperationOwnerHydration.status === 'unavailable'
            ? externalSessionOperationOwnerHydration.checkAgain
            : null;
    const {
        dismissal: externalSessionOperationDismissal,
        onDismiss: onDismissExternalSessionOperation,
    } = useExternalSessionOperationTranscriptDismissal({
        sessionId: props.session.id,
        presentation: externalSessionOperationPresentation,
    });

    const toolVisibility = resolveTranscriptToolVisibility({
        sessionOverride: readSessionOwnerMetadataViewPreferences(stableSessionMetadata)?.toolCalls,
        isBot: readSessionBotV1(props.session.metadata?.bot) !== null,
        accountToolCalls: transcriptToolCalls,
        groupingMode: transcriptGroupingMode,
        groupToolCalls: transcriptGroupToolCalls === true && toolViewTimelineChromeMode === 'activity_feed',
        collapsedPreviewCount: transcriptSessionCommon.toolChrome.transcriptToolCallsCollapsedPreviewCount,
    });
    const groupingMode = toolVisibility.groupingMode;
    const groupToolCalls = toolVisibility.groupToolCalls;
    const toolChromeCommon = React.useMemo(() => ({
        ...transcriptSessionCommon.toolChrome,
        toolCalls: toolVisibility.toolCalls,
        showToolCalls: toolVisibility.showToolCalls,
        transcriptToolCallsCollapsedPreviewCount: toolVisibility.collapsedPreviewCount,
    }), [transcriptSessionCommon.toolChrome, toolVisibility.collapsedPreviewCount, toolVisibility.showToolCalls, toolVisibility.toolCalls]);
    const toolCallsGroupStrategy =
        normalizeTranscriptTurnToolCallsGroupStrategy(transcriptTurnToolCallsGroupStrategy);
    // Only plan-step grouping reads the plan; other strategies never project it.
    const planSteps = useTranscriptPlanSteps(
        groupToolCalls && toolCallsGroupStrategy === 'by_plan_step' ? stableSessionMetadata : null,
    );

    const latestCommittedActivityKey = React.useMemo(
        () => resolveLatestCommittedActivityKey({
            messageIdsOldestFirst,
            messagesById,
        }),
        [messageIdsOldestFirst, messagesById],
    );
    const { rollbackActionsByMessageId } = useTranscriptRootRollbackActions({
        messageIdsOldestFirst,
        forkMessageMetadataById: forkAwareMessageDescriptors?.metadataByMessageId ?? null,
        messagesById,
        session: props.session,
        sessionMetadataSignature,
    });
    // The shell Session does not move with thinking (it changes several times a turn); this list reads it live.
    const liveThinkingScope = React.useMemo(
        () => ({ sessions: [props.session.id] as const }),
        [props.session.id],
    );
    const liveSessionThinking = useStorage((state) => state.sessions[props.session.id]?.thinking, liveThinkingScope);
    const sessionThinking = (liveSessionThinking ?? props.session.thinking) === true;
    const activeThinkingMessageId = useTranscriptRootThinkingState({
        latestCommittedActivityKey,
        sessionId: props.session.id,
        sessionThinking,
    });
    const transcriptSource = useSessionTranscriptSource();
    const hasWorkflowPrompt = transcriptSource.useHasWorkflowPrompt?.();
    const workflowRunCardsAvailable = useTranscriptWorkflowRunCardsAvailable(transcriptSource.serverId);
    const workflowRunStarts = useTranscriptWorkflowRunStarts(transcriptSource.sessionId, transcriptSource.serverId,
        transcriptSource.kind === 'app' && workflowRunCardsAvailable);
    const indexedEventEmphasis = transcriptSource.useEventEmphasis?.(
        forkedTranscriptEnabled ? null : messageIdsOldestFirst, props.session.active === true,
    );
    const eventEmphasisByMessageId = React.useMemo(() => (
        indexedEventEmphasis ?? resolveTranscriptEventEmphasisByMessageId({
            messageIdsOldestFirst,
            messagesById,
            sessionActive: props.session.active === true,
        })
    ), [indexedEventEmphasis, messageIdsOldestFirst, messagesById, props.session.active]);
    const hostWakeCounts = React.useMemo(() => (
        resolveTranscriptHostWakeCountByMessageId({ messageIdsOldestFirst, messagesById })
    ), [messageIdsOldestFirst, messagesById]);
    const hostWakeCountsSignature = React.useMemo(
        () => buildNumericRecordSignature(hostWakeCounts),
        [hostWakeCounts],
    );
    // Rows re-render only when a wake's count changes, not on every transcript update.
    const hostWakeCountByMessageId = useStableValueBySignature(
        hostWakeCounts,
        hostWakeCountsSignature,
    );
    const visitorPendingMessages = isEmbedWindowContext() ? pendingMessages : undefined;
    const runtimeIssueRepeatCounts = React.useMemo(() => (
        resolveTranscriptRuntimeIssueRepeatCountByMessageId({
            messageIdsOldestFirst,
            messagesById,
            workflowRunStarts,
            pendingMessages: visitorPendingMessages,
        })
    ), [messageIdsOldestFirst, messagesById, workflowRunStarts, visitorPendingMessages]);
    const runtimeIssueRepeatCountsSignature = React.useMemo(
        () => buildNumericRecordSignature(runtimeIssueRepeatCounts),
        [runtimeIssueRepeatCounts],
    );
    // Only the drawn failure row of a repeated run reads this; it changes only when a run grows.
    const runtimeIssueRepeatCountByMessageId = useStableValueBySignature(
        runtimeIssueRepeatCounts,
        runtimeIssueRepeatCountsSignature,
    );
    const interaction = transcriptSource.useInteraction();
    // Trigger Runs that fired from this Session's turn ends, read through the one Account Run owner, so a
    // Run that wrote no turn (Keep going checked done) still gets its fold (07 U9).
    const originRuns = useSessionManagedWorkflowRuns({
        sessionId: props.session.id,
        serverId: sessionServerId,
        enabled: transcriptSource.kind === 'app',
    });
    // Reviews this Session started whose reviewers run detached reach it only through their Workflow Run's fold.
    const reviewRuns = useSessionComposedReviewRuns({
        sessionId: props.session.id,
        serverId: sessionServerId,
        enabled: transcriptSource.kind === 'app',
    });
    // Message Actions share the exact Home's Account + Machine catalog. Live
    // transcript Activities above retain their Machine-owned Resource demand.
    const pluginMessageActionProjection = useScopedPluginUiProjection({
        sections: SESSION_MESSAGE_ACTION_PROJECTION_SECTIONS,
        machineId: operationMachineId,
        serverId: sessionServerId,
        enabled: isExactOwner,
    });
    const pluginMessageActionSlices = useDaemonProjectionPluginSlices({
        machineId: pluginMessageActionProjection.machineId,
        serverId: pluginMessageActionProjection.serverId,
        accountLifetime: pluginMessageActionProjection.accountLifetime,
    });
    // The Session's slices are not the AppShell's complete catalogue: they feed
    // its executable owner as mounted demand, so their client Actions register.
    const pluginMessageActionClientSource = React.useMemo(() => {
        const projection = pluginMessageActionProjection.pluginUiProjection;
        const machineId = pluginMessageActionProjection.machineId;
        return projection && machineId && isExactOwner ? { projection,
            directMachineAuthority: { machineId, serverId: pluginMessageActionProjection.serverId } } : null;
    }, [isExactOwner, pluginMessageActionProjection.machineId, pluginMessageActionProjection.pluginUiProjection,
        pluginMessageActionProjection.serverId]);
    useMountedClientActionDemand(pluginMessageActionProjection.accountLifetime, pluginMessageActionClientSource);
    const resolvePluginMessageActionSnapshotRef = React.useRef<() => PluginContributedActionCurrentSnapshot | null>(() => null);
    const pluginMessageActionScope = React.useMemo(
        () => new AbortController(),
        [
            isExactOwner,
            interaction.canSendMessages,
            pluginMessageActionProjection.accountLifetime,
            pluginMessageActionProjection.interactionEnabled,
            pluginMessageActionProjection.machineId,
            pluginMessageActionProjection.serverId,
            props.session.id,
        ],
    );
    React.useEffect(() => () => pluginMessageActionScope.abort(), [pluginMessageActionScope]);
    const hasPluginMessageActionSnapshot = isExactOwner
        && interaction.canSendMessages === true
        && pluginMessageActionProjection.interactionEnabled === true
        && pluginMessageActionProjection.pluginUiProjection !== null;
    // Build the V2 plugin projection map and action resolver lazily on first read
    // (when a message action menu opens or a plugin transcript activity resolves)
    // instead of paying that cost eagerly on every Session mount/switch.
    const resolvePluginMessageActionSnapshot = React.useMemo<() => PluginContributedActionCurrentSnapshot | null>(() => {
        const projection = pluginMessageActionProjection.pluginUiProjection;
        if (
            !isExactOwner
            || interaction.canSendMessages !== true
            || pluginMessageActionProjection.interactionEnabled !== true
            || !projection
        ) {
            return () => null;
        }
        let cached: PluginContributedActionCurrentSnapshot | null = null;
        return () => {
            if (cached) return cached;
            const resolveContributedAction = createPluginUiProjectedActionResolver(projection.actionsById);
            cached = {
                pluginProjectionById: buildV2PluginProjectionById({
                    generation: projection.generation,
                    installedPackagesById: projection.installedPackagesById,
                    actionsById: projection.actionsById,
                    resourcesById: projection.resourcesById,
                }),
                pluginUiProjection: projection,
                resolveContributedAction,
                pluginSlices: pluginMessageActionSlices,
                host: {
                    machineId: pluginMessageActionProjection.machineId,
                    serverId: pluginMessageActionProjection.serverId,
                    sessionId: props.session.id,
                    signal: pluginMessageActionScope.signal,
                    accountLifetime: pluginMessageActionProjection.accountLifetime,
                    ...(destinationNavigation ? { openSurface: destinationNavigation.openSurface } : {}),
                    ...(currentUiContextReader
                        ? { readCurrentUiContext: currentUiContextReader.readCurrentUiContext }
                        : {}),
                    isCurrent: () => !pluginMessageActionScope.signal.aborted
                        && resolvePluginMessageActionSnapshotRef.current()?.host.signal === pluginMessageActionScope.signal,
                    isActionCurrent: (identity) => {
                        const action = resolveContributedAction(identity);
                        return action !== null
                            && resolvePluginMessageActionSnapshotRef.current()?.resolveContributedAction?.(identity) === action;
                    },
                },
            };
            return cached;
        };
    }, [
        interaction.canSendMessages,
        isExactOwner,
        currentUiContextReader,
        destinationNavigation,
        pluginMessageActionProjection.accountLifetime,
        pluginMessageActionProjection.interactionEnabled,
        pluginMessageActionProjection.machineId,
        pluginMessageActionProjection.serverId,
        pluginMessageActionProjection.pluginUiProjection,
        pluginMessageActionScope,
        pluginMessageActionSlices,
        props.session.id,
    ]);
    resolvePluginMessageActionSnapshotRef.current = resolvePluginMessageActionSnapshot;
    // Transcript Activity rows retain only opaque Action capability references.
    // Re-resolve each one through the same current Session controller that owns
    // catalog Actions; the row neither caches a descriptor nor creates a local
    // input/dispatch path.
    const pluginTranscriptActivityActionController = React.useMemo(() => (
        hasPluginMessageActionSnapshot
            ? createPluginContributedActionController({
                resolveCurrent: () => resolvePluginMessageActionSnapshotRef.current(),
            })
            : null
    ), [
        clientExecutableRegistrationRevision,
        pluginMessageActionScope,
        hasPluginMessageActionSnapshot,
        pluginMessageActionProjection.pluginUiProjection?.actionsById,
        pluginMessageActionProjection.pluginUiProjection?.installedPackagesById,
        pluginMessageActionProjection.pluginUiProjection?.translationsByPluginId,
    ]);
    const isPluginTranscriptActivityActionAvailable = React.useCallback((action: Readonly<{
        pluginId: string;
        localId: string;
    }>): boolean => (
        pluginTranscriptActivityActionController?.isSessionReferenceAvailable(action) === true
    ), [pluginTranscriptActivityActionController]);
    // Action admission is resolved before the synthetic transcript item is
    // built. That final item is the shared input to both the card and its
    // measurement signature, so an offline Action cannot leave a hidden row's
    // reservation behind in the virtualizer.
    const { groupedItems, transcriptMaxTurnEntriesPerListItem } = useTranscriptRootDerivedItems({
        discardedPendingMessages,
        fork,
        forkAwareMessageDescriptors,
        forkedTranscriptEnabled,
        groupToolCalls,
        groupingMode,
        hasWorkflowPrompt: forkedTranscriptEnabled ? undefined : hasWorkflowPrompt,
        messageIdsOldestFirst,
        messagesById,
        pendingMessages,
        pendingUserActionRequests,
        computerUnreachable,
        externalSessionOperationDismissal,
        externalSessionOperationPresentation,
        externalSessionOperationProgress:
            externalSessionOperationOwnerHydration.progress,
        pluginTranscriptActivities,
        dismissedPluginTranscriptActivityIds,
        isPluginTranscriptActivityActionAvailable,
        sessionId: props.session.id,
        sessionTurns: props.session.sessionTurns?.turns ?? null,
        triggerRuns: originRuns.runs,
        reviewRuns,
        workflowRunStarts,
        toolCallsGroupStrategy,
        planSteps,
    });
    const onOpenPluginTranscriptActivityAction = React.useCallback((action: Readonly<{
        pluginId: string;
        localId: string;
    }>): void => {
        if (!pluginTranscriptActivityActionController) return;
        fireAndForget(openPluginContributedActionSessionReference({
            controller: pluginTranscriptActivityActionController,
            action,
            signal: pluginMessageActionScope.signal,
        }), { tag: 'PluginTranscriptActivity.openAction' });
    }, [pluginMessageActionScope, pluginTranscriptActivityActionController]);
    const pluginMessageActionHost = React.useMemo<PluginMessageActionHost | null>(() => (
        hasPluginMessageActionSnapshot
            ? createPluginMessageActionHost({
                resolveCurrent: () => resolvePluginMessageActionSnapshotRef.current(),
                sessionId: props.session.id,
                signal: pluginMessageActionScope.signal,
            })
            : null
    ), [
        pluginMessageActionScope,
        hasPluginMessageActionSnapshot,
        pluginMessageActionProjection.pluginUiProjection?.actionsById,
        pluginMessageActionProjection.pluginUiProjection?.installedPackagesById,
        pluginMessageActionProjection.pluginUiProjection?.translationsByPluginId,
        props.session.id,
    ]);
    const internalMessagesById = forkedTranscriptEnabled ? messagesById : EMPTY_MESSAGES_BY_ID;
    const transcriptMarkers = useTranscriptMarkerInputs(
        props.session,
        messageIdsOldestFirst.length > 0,
        transcriptSessionCommon.messageDisplay.accountActorViewerScope ?? null,
        turnEnds,
    );

    return {
        boundary: {
            eligibleMessageIdsInOrder: messageIdsOldestFirst,
            key: sessionSurfaceKey,
            sessionId: props.session.id,
            selectionEnabled: transcriptSessionCommon.messageDisplay.transcriptMessageSelectionEnabled === true,
        },
        pluginMessageActionHost,
        runtimeIssueRepeatCountByMessageId,
        internalProps: {
            metadata: stableSessionMetadata,
            sessionId: props.session.id,
            sessionServerId,
            sessionSurfaceKey,
            sessionActive: props.session.active === true,
            sessionThinking,
            groupingMode,
            forkedTranscriptEnabled,
            items: groupedItems,
            transcriptMarkers,
            planSteps,
            maxTurnEntriesPerListItem: transcriptMaxTurnEntriesPerListItem,
            transcriptNavigationEntries,
            onRailHistoryDemandChange: setRailHistoryDemand,
            messagePins: sessionMessagePins,
            onToggleMessagePin: togglePersistedSessionMessagePin,
            messagesById: internalMessagesById,
            messageIdsOldestFirst: forkAwareMessageDescriptors?.messageIdsOldestFirst ?? EMPTY_MESSAGE_IDS,
            eventEmphasisByMessageId,
            hostWakeCountByMessageId,
            forkMessageMetadataById: forkAwareMessageDescriptors?.metadataByMessageId ?? null,
            committedMessagesCount: messageIdsOldestFirst.length,
            latestCommittedActivityKey,
            activeThinkingMessageId,
            rollbackActionsByMessageId,
            isLoaded,
            approvalRequests: props.approvalRequests,
            interaction,
            jumpToSeq: props.jumpToSeq ?? null,
            jumpToMessageId: props.jumpToMessageId ?? null,
            followBottomIntentKey: props.followBottomIntentKey ?? null,
            onJumpLanded: props.onJumpLanded,
            onViewportChange: props.onViewportChange,
            onEditPendingMessage: props.onEditPendingMessage,
            onDismissExternalSessionOperation,
            onDismissPluginTranscriptActivity,
            onOpenPluginTranscriptActivityAction,
            onExternalSessionOperationActionResult:
                externalSessionOperationOwnerHydration.onActionResult,
            onCheckAgainExternalSessionOperation:
                externalSessionOperationOwnerCheckAgain,
            externalSessionOperationOwnerTarget,
            isWarmKeepAliveInstance: props.isWarmKeepAliveInstance === true,
            routeHydrationPending: props.routeHydrationPending === true,
            forkCommon: transcriptSessionCommon.fork,
            messageDisplayCommon: transcriptSessionCommon.messageDisplay,
            toolChromeCommon,
            toolRouteCommon: transcriptSessionCommon.toolRoute,
        } satisfies ChatListInternalProps,
    };
}

export function requestSessionOpenInitialFill(): void {
    fireAndForget(preloadEnrichedMarkdownRuntime(), { tag: 'ChatList.preloadEnrichedMarkdownRuntime' });
}
