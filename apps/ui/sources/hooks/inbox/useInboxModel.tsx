import { resolveInstalledPluginText } from '@/sync/domains/plugins/ui/installedPluginText';
import * as React from 'react';
import { createAccountNoticeInvestigation } from './accountNoticeInvestigation';
import { AccountNoticeInvestigationBoundary, useAccountNoticeInvestigation } from './AccountNoticeInvestigationProvider';
export { createAccountNoticeInvestigation } from './accountNoticeInvestigation';

import { useSessionRecordingVisibility } from '@/hooks/session/useSessionListRecordingPrivacy';

import { useActivityOverview } from '@/activity/source/useActivityOverview';

import type { InboxSessionPresentation } from '@/activity/presentation/buildInboxSessionPresentation';
import { readAccountNoticeArtifactHeader, isOpenAccountNotice,
    type AccountNoticeArtifact, type OpenUsageNoticeArtifact } from '@/sync/domains/artifacts/usageNoticeArtifacts';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { buildInboxItems, selectInboxItemsForView, type InboxItem, type InboxItemView } from '@/components/inbox/inboxItems';
import { reviewRequesterPrincipal } from '@/components/reviews/reviewRequesterPresentation';
import { useSharePrincipalNames } from '@/components/sharing/sharePrincipalNames';
import { formatAutomationRunCauseLabel } from '@/components/automations/list/automationListFormatting';
import { useWorkflowReferenceTitles } from '@/components/workflows/presentation/workflowReferenceOptions';
import { useWorkflowInlineLabelsById } from '@/components/workflows/triggers/useWorkflowTriggerSetsById';
import { WORKFLOW_TRIGGER_SET_STORAGE_NAME } from '@happier-dev/protocol/workflows/workflowStepLabel';
import { useDaemonMergedProjectionInputs } from '@/agents/backendCatalog/useDaemonMergedProjectionInputs';
import type { DaemonMergedProjectionInputs } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import {
    type SessionBulkActionTarget,
} from '@/components/sessions/actions/sessionBulkActionTypes';
import { ArtifactActionOutputSchemasV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { USAGE_NOTICE_ARTIFACT_KIND_V1, AccountNoticeArtifactBodyV1Schema } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import { Modal } from '@/modal';
import { t } from '@/text';
import {
    useInboxActionOperations,
    useActiveActionOperations,
} from '@/sync/domains/actionOperations/useActionOperations';
import type { InboxActionOperationEntry } from '@/sync/domains/actionOperations/actionOperationSelectors';
import { actionOperationStore } from '@/sync/domains/actionOperations/actionOperationStore';
import { actionOperationAddress } from '@/sync/domains/actionOperations/qualifiedActionOperation';
import { useActiveServerAccountScopeLifetime, useAutomationCatalogRead, useAutomationDefinitionsById, useFriendsLoaded, useSessionDisplayNameProjections } from '@/sync/domains/state/storage';

import type { InboxWorkGroup } from '@/activity/presentation/buildInboxWorkGroups';

import { buildSessionOrganizationSessionKey } from '@/sync/domains/session/organization/keys';
import { storage } from '@/sync/domains/state/storageStore';
import type { Session } from '@/sync/domains/state/storageTypes';

import type { AutomationDefinitionRun } from '@/sync/domains/automations/automationTypes';
import { createWorkflowRunRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { captureActiveServerAccountScopeLifetime, selectActiveServerAccountScopeForServer } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerAccountScopesEqual, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent, getServerProfileById, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { registerMountedInboxReadOwner, type InboxActionReadSnapshot } from '@/sync/ops/actions/mountedWorkReadAction';
import { useAppShellPluginUiProjection } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { resolveApprovalHomeServerId } from '@/components/approvals/approvalHomeServerId';
import { useServerProfilesGeneration } from '@/hooks/server/useServerProfilesGeneration';
import { readableSessionDisplayTitle } from '@/utils/sessions/sessionDisplayTitle';
import type { SessionActivityAttention } from '@/activity/attention/activityAttentionTypes';





import { useInboxFriendRequests } from './useInboxFriendRequests';
import { InboxWorkProjectionBoundary, useInboxWorkProjection } from './useInboxWorkProjection';
import { useInboxPluginDeclarationCoverage } from './InboxPluginDeclarationDemand';
import { useInboxSessionReadMarking } from './useInboxSessionReadMarking';
import { useInboxMachineReachability, type InboxMachineReachabilityEntry } from './useInboxMachineReachability';
import { useManagedMachineDeletionAttention } from '@/activity/source/useManagedMachineDeletionSource';
import { projectExpectedHealthNotice } from '@/sync/domains/artifacts/projectExpectedHealthNotice';
import { retainKeyedRows } from '@/sync/domains/state/structuralSharing';
import { openInboxMachineSignInTarget, useInboxMachineSignInItems } from './useInboxMachineSignInItems';
import { retainManagedMachineInventory } from '@/components/settings/machines/managed/useManagedMachineInventory';
import type { ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { isActionApprovalRequiredForAccount } from '@/sync/domains/settings/actionsSettings';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { readManagedLaunchName } from '@/components/approvals/approvalReferenceReading';
import type { InboxMachineSignInItem, InboxMachineSignInTarget } from '@/components/inbox/inboxItems';
import { createActionExecuteFailureError, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';

import type { InboxPluginSessionControlInvoker } from './useInboxPluginSessionControls';
import { executeSessionTriage, type SessionTriageTarget } from '@/components/sessions/actions/sessionTriage';
import { presentActionExecutionResult } from '@/sync/ops/actions/alertActionExecutionFailure';
import { useInboxDiscussionSource } from './useInboxDiscussionSource';
import { InboxExecutionRunSourceBoundary, useInboxExecutionRunSource } from './useInboxExecutionRunSource';
import { InboxArtifactSourceBoundary, useInboxArtifactItems, type InboxArtifactSource } from './useInboxArtifactSource';
import { WorkflowAttentionSourceBoundary, type WorkflowAttentionSource } from './useWorkflowAttentionSource';
import { useAccountSignIns } from '@/components/settings/account/useAccountSignIns';
import { describeAccountSignIn } from '@/components/settings/account/accountSignInPresentation';
import { useMachineDisplayNamesById } from '@/sync/store/hooks';
import { useEventCallback } from '@/hooks/ui/useEventCallback';

/** Public summary only. ORC renders the item and opens the exact existing Run route. */
export type AutomationInboxItem = Readonly<{
    key: string;
    /** The same localized title and event label the Inbox row displays. */
    title?: string;
    causeLabel?: string;
    run: AutomationDefinitionRun;
    route: ReturnType<typeof createWorkflowRunRoute>;
}>;

export type InboxModel = Readonly<{
    noticeInvestigation: ReturnType<typeof createAccountNoticeInvestigation>;
    artifactSource: InboxArtifactSource;
    invokePluginSessionControl: InboxPluginSessionControlInvoker;
    source: ReturnType<typeof useActivityOverview>['source'];
    openApprovals: readonly DecryptedArtifact[];
    openUsageNotices: readonly OpenUsageNoticeArtifact[];
    dismissUsageNotice: (entry: OpenUsageNoticeArtifact) => Promise<void>;
    /** Includes resolved records so an already-open detail can report its owner's current state. */
    accountNotices: readonly AccountNoticeArtifact[];
    openAccountNotices: readonly AccountNoticeArtifact[];
    accountSignIns?: Pick<ReturnType<typeof useAccountSignIns>, 'ready' | 'signOut'> & Readonly<{
        names: ReadonlyMap<string, string>;
        retryNoticeClassification?: () => Promise<void>;
    }>;
    dismissAccountNotice: (entry: AccountNoticeArtifact) => Promise<void>;
    setAccountNoticeReminder: (entry: AccountNoticeArtifact, remindAt: number | null) => Promise<void>;
    items: readonly InboxItem[];
    /** Current canonical Activity facts, including Sessions that no longer need an answer. */
    sessionCandidates: readonly SessionActivityAttention[];
    discussionAttention: ReturnType<typeof useInboxDiscussionSource>;
    executionRunAttention: Pick<ReturnType<typeof useInboxExecutionRunSource>, 'loading' | 'failed' | 'retry'>;
    retrySessionList?: () => Promise<unknown>;
    markItemOpened: (item: InboxItem) => Promise<void>;
    friendRequests: ReturnType<typeof useInboxFriendRequests>['requests'];
    sessionPresentation: InboxSessionPresentation;
    targetBySessionAddress: ReadonlyMap<string, SessionBulkActionTarget>;
    actionOperationEntries: readonly InboxActionOperationEntry[];
    /** Updates data; operation custody and actual reachability are independent facts. */
    machineReachabilityEntries: readonly InboxMachineReachabilityEntry[];
    machineDeletionEntries: ReturnType<typeof useManagedMachineDeletionAttention>;
    /** Answers one pending machine sign-in through the member-client approval, on the active Account. */
    confirmMachineSignIn: (target: InboxMachineSignInTarget) => Promise<ActionExecuteResult>;
    pendingReadKeys: ReadonlySet<string>;
    /** Known unavailable Homes retain rows, but cannot accept a read acknowledgement. */
    readUnavailableReasonBySessionAddress: ReadonlyMap<string, string>;
    markAllReadUnavailableReason: string | null;
    markAllPending: boolean;
    isLoading: boolean;
    /** Every mounted Inbox source has completed its current read successfully. */
    isComplete: boolean;
    hasPrimaryAttention: boolean;
    hasContent: boolean;
    showCaughtUp: boolean;
    markRead: (targets: readonly SessionBulkActionTarget[]) => Promise<void>;
    resolveActionOperation: (entry: InboxActionOperationEntry) => void;
    /** Everything that needs the person, grouped by the work it belongs to (ORC R-10). */
    workGroups: readonly InboxWorkGroup[];
    /** Rows come from more than one Home, so each row names its Home; with one Home none repeats it. */
    spansHomes: boolean;
    /** The workflow input's freshness, for the one "couldn't refresh" line. */
    workflowAttention: WorkflowAttentionSource;
    automationAttention: WorkflowAttentionSource;
    automationAttentionItems: readonly AutomationInboxItem[];
    /** Settle: `session.attention.set {standing:false}` + `session.read_state.set read`. */
    settle: (session: Pick<Session, 'id' | 'serverId'>) => Promise<void>;
    /** Snooze (`remindAt`) or clear it (`null`) through `session.attention.set`. */
    setReminder: (session: Session, remindAt: number | null, signal?: AbortSignal) => Promise<void>;
}>;

const executeInboxAction = createFrontDoorActionExecute();

const executeInboxTriage = (actionId: Parameters<typeof executeInboxAction>[0], input: unknown, target: SessionTriageTarget, signal?: AbortSignal) =>
    executeInboxAction(actionId, input, {
        surface: 'ui', authority: 'present_user', signal, ...(target.serverId ? { serverId: target.serverId } : {}),
    });

const NO_SIGN_IN_ROWS: readonly Readonly<{ item: InboxMachineSignInItem; name: string | null }>[] = Object.freeze([]);
const NO_MANAGED_IDS: readonly string[] = Object.freeze([]);

/** Sign-in occurrences carry an exact address. Reuse one shared inventory subscription before exact reads. */
export function useInboxMachineSignInRows(items: readonly InboxMachineSignInItem[], lifetime: ServerAccountScopeLifetime | null) {
    const presented = useLayoutPresentationActive();
    const serverId = lifetime?.scope.serverId;
    const scopeServerId = serverId && (resolveServerProfileScopeIdForIdentifier(serverId) || serverId);
    const homeId = scopeServerId ? getServerProfileById(scopeServerId)?.serverIdentityId : undefined;
    const managedIdsKey = React.useMemo(() => {
        if (!homeId || items.length === 0) return '';
        const ids = [...new Set(items.flatMap(item =>
            item.machine.homeId === homeId ? [item.machine.id] : []))].sort();
        return ids.length === 0 ? '' : ids.join('\0');
    }, [items, homeId]);
    const [names, setNames] = React.useState<Readonly<{
        lifetime: ServerAccountScopeLifetime;
        homeId: string;
        byManagedId: ReadonlyMap<string, string | null>;
    }> | null>(null);
    React.useEffect(() => {
        if (!presented || !homeId || !scopeServerId || !lifetime?.isCurrent() || managedIdsKey === '') return;
        const managedIds = managedIdsKey ? managedIdsKey.split('\0') : NO_MANAGED_IDS;
        const managedIdSet = new Set(managedIds);
        let disposed = false;
        let batching = false;
        const exactReads = new Map<string, ReturnType<typeof retainManagedMachineInventory>>();
        const exactNames = new Map<string, string | null>();
        let sharedMachinesById = new Map<string, ManagedMachineV1>();

        const publishNames = () => {
            if (disposed || batching) return;
            setNames(previous => {
                const priorNames = previous?.lifetime === lifetime && previous.homeId === homeId ? previous.byManagedId : undefined;
                let changed = !priorNames || priorNames.size !== managedIds.length;
                const nextNames = new Map<string, string | null>();
                for (const managedId of managedIds) {
                    const sharedMachine = sharedMachinesById.get(managedId);
                    const name = sharedMachine !== undefined
                        ? readManagedLaunchName(sharedMachine) ?? null
                        : (exactNames.get(managedId) ?? null);
                    nextNames.set(managedId, name);
                    if (!changed && priorNames?.get(managedId) !== name) changed = true;
                }
                if (!changed) return previous;
                return { lifetime, homeId, byManagedId: nextNames };
            });
        };

        const openExactRead = (managedId: string) => {
            if (exactReads.has(managedId) || !lifetime.isCurrent()) return;
            exactReads.set(managedId, retainManagedMachineInventory(lifetime, exactEntry => {
                if (disposed) return;
                const machine = exactEntry.machines.find(row => row.id === managedId && row.homeId === homeId);
                const nextName = readManagedLaunchName(machine) ?? null;
                if (exactNames.get(managedId) === nextName) return;
                exactNames.set(managedId, nextName);
                publishNames();
            }, { managedId }));
        };

        // Respect explicit approval policy for exact managed-machine reads; otherwise
        // satisfy all own-fleet sign-ins through one shared inventory subscription.
        if (isActionApprovalRequiredForAccount('machines.managed.get', { surface: 'ui' }, {
            serverId: scopeServerId,
            accountId: lifetime.scope.accountId,
        })) {
            batching = true;
            for (const managedId of managedIds) openExactRead(managedId);
            batching = false;
            publishNames();
            return () => {
                disposed = true;
                for (const exactRead of exactReads.values()) exactRead.dispose();
                exactReads.clear();
            };
        }

        const sharedRead = retainManagedMachineInventory(lifetime, entry => {
            if (disposed) return;
            const matched = new Map<string, ManagedMachineV1>();
            for (const row of entry.machines) {
                if (row.homeId === homeId && managedIdSet.has(row.id)) matched.set(row.id, row);
            }
            sharedMachinesById = matched;
            for (const [managedId, exactRead] of exactReads) {
                if (matched.has(managedId)) {
                    exactRead.dispose();
                    exactReads.delete(managedId);
                    exactNames.delete(managedId);
                }
            }
            batching = true;
            if (entry.status !== 'loading') {
                for (const managedId of managedIds) {
                    if (!matched.has(managedId)) openExactRead(managedId);
                }
            }
            batching = false;
            publishNames();
        });

        return () => {
            disposed = true;
            sharedRead.dispose();
            for (const exactRead of exactReads.values()) exactRead.dispose();
            exactReads.clear();
        };
    }, [presented, lifetime, homeId, scopeServerId, managedIdsKey]);
    const previous = React.useRef(NO_SIGN_IN_ROWS);
    return React.useMemo(() => {
        if (items.length === 0) return previous.current = NO_SIGN_IN_ROWS;
        const currentNames = names && names.lifetime === lifetime && names.homeId === homeId ? names.byManagedId : null;
        const rows = items.map(item => ({ item, name: item.machine.homeId === homeId ? currentNames?.get(item.machine.id) ?? null : null }));
        previous.current = retainKeyedRows(previous.current, rows, row => `${row.item.key}:${row.name ?? ''}`);
        return previous.current;
    }, [items, names, lifetime, homeId]);
}

const InboxModelContext = React.createContext<InboxModel | null>(null);
type AutomationEventProjection = Readonly<{
    lifetime: NonNullable<ReturnType<typeof useActiveServerAccountScopeLifetime>>;
    inputs: DaemonMergedProjectionInputs;
}>;

/**
 * The mounted Inbox controller shared by every Inbox surface.
 *
 * It owns one Activity subscription/boundary clock, one presentation, and one
 * exact-address pending ledger. Surfaces only compose layout and navigation;
 * they cannot independently reinterpret attention or mark-read progress.
 */
function useCreateInboxModel(
    projection: NonNullable<ReturnType<typeof useInboxWorkProjection>>,
    eventProjections: ReadonlyMap<string, AutomationEventProjection>,
): InboxModel {
    const isRecordingVisible = useSessionRecordingVisibility();
    const { source, overview, workGroups, sessionPresentation, openApprovalEntries, artifactSource, profileScope, pluginSessionInbox,
        executionRuns, workflowAttention, workflowRunOnceDeliveries, automationAttention, automationRuns,
        attentionStandings, sessionsById, sessionListLoading, retrySessionList } = projection;
    const friends = useInboxFriendRequests();
    const { openApprovals, openUsageNotices, accountNotices: storedAccountNotices, nextBoundaryMs } = useInboxArtifactItems();
    const openNoticeSignInIds = React.useMemo(() => storedAccountNotices.flatMap(({ header }) =>
        header.signInId && isOpenAccountNotice(header) ? [header.signInId] : []), [storedAccountNotices]);
    const { signIns, loadFailure: signInsFailure, ready: signInsReady, refresh, signOut } = useAccountSignIns(
        openNoticeSignInIds.length > 0 ? profileScope : null, openNoticeSignInIds, false,
    );
    const signInNoticesPending = signIns === null && openNoticeSignInIds.length > 0;
    const signInsLoading = signInsReady && signInNoticesPending && !signInsFailure;
    const retryNoticeClassification = signInNoticesPending && signInsFailure ? refresh : undefined;
    const currentSignInId = signIns?.find(signIn => signIn.current)?.id;
    const signInMachineIds = React.useMemo(() => signIns?.flatMap(signIn => signIn.machineId ? [signIn.machineId] : []) ?? [], [signIns]);
    const signInMachineNames = useMachineDisplayNamesById(signInMachineIds, { serverId: profileScope?.serverId });
    const signInPresentation = React.useMemo(() => {
        const names = new Map<string, string>();
        const descriptions = new Map<string, string>();
        for (const signIn of signIns ?? []) {
            const { name: deviceName, kindName, method } = describeAccountSignIn(signIn, signIn.machineId ? signInMachineNames[signIn.machineId] : undefined);
            const name = deviceName ?? kindName;
            names.set(signIn.id, name);
            descriptions.set(signIn.id, method ? `${name} · ${method}` : name);
        }
        return { names, descriptions };
    }, [signIns, signInMachineNames]);
    const accountSignIns = React.useMemo(() => ({ ready: signInsReady, signOut, names: signInPresentation.names, retryNoticeClassification }),
        [signInsReady, signOut, signInPresentation.names, retryNoticeClassification]);
    const readableOperations = useActiveActionOperations();
    const previousNotices = React.useRef<readonly AccountNoticeArtifact[]>([]);
    const accountNotices = React.useMemo(() => {
        const next = storedAccountNotices
            .filter(({ header }) => !header.signInId || (header.signInId !== currentSignInId
                && (!isOpenAccountNotice(header) || !signInNoticesPending)))
            .map(entry => projectExpectedHealthNotice(entry, readableOperations, profileScope));
        previousNotices.current = retainKeyedRows(previousNotices.current, next, entry => entry.artifact.id);
        return previousNotices.current;
    }, [storedAccountNotices, readableOperations, profileScope, signInNoticesPending, currentSignInId]);
    const openAccountNotices = React.useMemo(() => accountNotices.filter(entry => isOpenAccountNotice(entry.header)), [accountNotices]);
    const reviewRequesterPrincipals = React.useMemo(() => {
        const ids = new Set<string>();
        for (const entry of openAccountNotices) {
            const principal = reviewRequesterPrincipal(entry.header.reviewAttention?.requestedBy, profileScope?.serverId);
            if (principal && principal.accountId !== profileScope?.accountId) ids.add(principal.accountId);
        }
        return [...ids].sort().map(accountId => ({ kind: 'account' as const, accountId }));
    }, [openAccountNotices, profileScope?.accountId, profileScope?.serverId]);
    const { names: reviewRequesterNames } = useSharePrincipalNames(reviewRequesterPrincipals, profileScope?.serverId ?? null);
    const profilesGeneration = useServerProfilesGeneration();
    const appPlugins = useAppShellPluginUiProjection(value => ({
        accountLifetime: value.accountLifetime,
        phase: value.phase,
        installedPackagesById: value.pluginUiProjection?.installedPackagesById,
    }));
    const pluginPackages = appPlugins.accountLifetime?.isCurrent()
        && areServerAccountScopesEqual(appPlugins.accountLifetime.scope, profileScope)
        && (appPlugins.phase === 'current' || appPlugins.phase === 'retainedOffline')
        ? appPlugins.installedPackagesById : null;
    const pluginDisplayNames = React.useMemo(() => new Map(Object.values(pluginPackages ?? {})
        .map(plugin => [plugin.id, resolveInstalledPluginText(plugin.id, 'displayName', plugin.displayName)] as const)), [pluginPackages]);
    const discussionAttention = useInboxDiscussionSource(profileScope?.serverId ?? null);
    const friendsLoaded = useFriendsLoaded();
    const actionOperationEntries = useInboxActionOperations();
    const machineReachabilityEntries = useInboxMachineReachability(captureActiveServerAccountScopeLifetime());
    const machineDeletionEntries = useManagedMachineDeletionAttention(profileScope?.serverId ?? null);
    const signInLifetime = useActiveServerAccountScopeLifetime();
    const machineSignIns = useInboxMachineSignInRows(useInboxMachineSignInItems(signInLifetime), signInLifetime);
    const confirmMachineSignIn = React.useCallback(async (target: InboxMachineSignInTarget): Promise<ActionExecuteResult> => signInLifetime
        ? openInboxMachineSignInTarget({ target, binding: signInLifetime })
        : { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' }, [signInLifetime]);

    const approvalSourceAddresses = React.useMemo(() => Object.values(openApprovalEntries).flatMap(entry => {
        const serverId = resolveApprovalHomeServerId(entry.source);
        const sessionId = entry.source.sessionId;
        return serverId && sessionId ? [{ serverId, sessionId, artifactId: entry.artifact.id }] : [];
    }), [openApprovalEntries, profilesGeneration]);
    // An approval names its source Session from encrypted content. Only the row that shows it demands that
    // content (InboxItemRow, ApprovalInboxCard); the whole backlog is never hydrated for a list.
    const approvalSourceTitles = useSessionDisplayNameProjections(approvalSourceAddresses, readableSessionDisplayTitle);
    const approvalSourceDisplayNames = React.useMemo(() => new Map(approvalSourceAddresses.map((address, index) =>
        [address.artifactId, isRecordingVisible(address) ? approvalSourceTitles[index] ?? null : null] as const)),
        [approvalSourceAddresses, approvalSourceTitles, isRecordingVisible]);
    const automationDefinitionsAreCurrent = selectActiveServerAccountScopeForServer(profileScope, automationAttention.serverId) !== null;
    const automationIds = React.useMemo(() => automationDefinitionsAreCurrent
        ? [...new Set(automationRuns.flatMap(row => row.automation ? [row.automation.automationId] : []))]
        : [], [automationRuns, automationDefinitionsAreCurrent]);
    const automations = useAutomationDefinitionsById(automationIds);
    useAutomationCatalogRead(automationDefinitionsAreCurrent && automationRuns.length > 0, automationAttention.serverId);
    const workflowRefs = React.useMemo(() => automationDefinitionsAreCurrent
        ? [...new Set(automationRuns.flatMap(row => {
            const ref = row.automation && automations[row.automation.automationId]?.workflowDefinitionId;
            return ref ? [ref] : [];
        }))]
        : [], [automationRuns, automations, automationDefinitionsAreCurrent]);
    const workflowTitle = useWorkflowReferenceTitles(workflowRefs, workflowRefs.length > 0);
    // A trigger set holds a storage label; the Runs page's own read names it by what it runs.
    const unnamedIds = React.useMemo(() => automationIds.filter(id => automations[id]?.workflowDefinitionId == null
        && automations[id]?.name === WORKFLOW_TRIGGER_SET_STORAGE_NAME), [automationIds, automations]);
    const inlineTitles = useWorkflowInlineLabelsById(unnamedIds, { demanded: unnamedIds.length > 0 });
    const automationAttentionItems = React.useMemo(() => automationRuns.flatMap((row): AutomationInboxItem[] => {
        const run = row.automation;
        if (!run) return [];
        const definition = automationDefinitionsAreCurrent ? automations[run.automationId] : undefined;
        const ref = definition?.workflowDefinitionId;
        const eventProjection = run.claimedByMachineId ? eventProjections.get(run.claimedByMachineId) : undefined;
        return [{
            key: `automation-run:${row.id}`,
            title: ref ? workflowTitle(ref) ?? t('workflows.triggers.row.workflowUnavailable')
                : definition?.name === WORKFLOW_TRIGGER_SET_STORAGE_NAME ? inlineTitles.get(run.automationId) ?? undefined : definition?.name,
            causeLabel: formatAutomationRunCauseLabel(run.cause, {
                machineId: run.claimedByMachineId, serverId: automationAttention.serverId,
                projection: automationDefinitionsAreCurrent && eventProjection?.lifetime.isCurrent()
                    ? eventProjection.inputs : null,
            }),
            run,
            route: createWorkflowRunRoute({ kind: 'occurrence', automationId: run.automationId, runId: row.id }, automationAttention.serverId),
        }];
    }), [automationRuns, automations, automationAttention.serverId, automationDefinitionsAreCurrent, eventProjections, workflowTitle, inlineTitles]);
    const automationPresentation = React.useMemo(() => new Map(automationAttentionItems.map(item => [item.key, item])),
        [automationAttentionItems]);
    const previousItems = React.useRef<readonly InboxItem[]>([]);
    const items = React.useMemo(() => {
        const next = buildInboxItems({ workGroups, sessionPresentation, isRecordingVisible, workflowServerId: workflowAttention.serverId,
            workflowRunOnceDeliveries, automationPresentation,
            accountServerId: profileScope?.serverId ?? null, notices: openAccountNotices, signInDescriptions: signInPresentation.descriptions,
            executionRuns: executionRuns.entries,
            machineDeletionEntries, machineSignIns,
            pluginSessionRows: pluginSessionInbox.rows,
            sessionsById, sessionListRowsByServerId: source.sessionListRowsByServerId,
            sessionMessagesById: source.sessionMessagesById, attentionStandings,
            discussions: discussionAttention.source, pluginDisplayNames, approvalSourceDisplayNames,
            reviewRequesterNames, viewerAccountId: profileScope?.accountId ?? null }, previousItems.current);
        previousItems.current = next;
        return next;
    }, [workGroups, sessionPresentation, isRecordingVisible, workflowAttention.serverId, workflowRunOnceDeliveries, automationPresentation, profileScope?.serverId, openAccountNotices, signInPresentation.descriptions, nextBoundaryMs, executionRuns.entries, machineDeletionEntries, machineSignIns, discussionAttention.source, pluginDisplayNames, approvalSourceDisplayNames, reviewRequesterNames, profileScope?.accountId, pluginSessionInbox.rows, sessionsById, source.sessionListRowsByServerId, source.sessionMessagesById, attentionStandings]);

    const spansHomes = React.useMemo(
        () => new Set(overview.candidates.map((candidate) => candidate.address?.serverId ?? candidate.serverId ?? '')).size > 1,
        [overview.candidates],
    );

    const markAllReadTargets = sessionPresentation.markAllReadTargets;
    const targetBySessionAddress = React.useMemo(
        () => new Map(markAllReadTargets.map((target) => [target.key, target] as const)),
        [markAllReadTargets],
    );
    const isLoading = (
        (friends.visible && !friendsLoaded)
        || artifactSource.phase === 'loading'
        || signInsLoading
        || (discussionAttention.loading && !discussionAttention.hasMore)
        || executionRuns.loading
        || sessionListLoading
        || (!source.isDataReady && overview.candidates.length === 0)
        || (workflowAttention.available && workflowAttention.phase === 'loading')
        || (automationAttention.available && automationAttention.phase === 'loading')
        || pluginSessionInbox.loading
    );
    const hasPrimaryAttention = openApprovals.length > 0
        || items.length > 0
        || openUsageNotices.length > 0
        || openAccountNotices.length > 0
        || automationAttentionItems.length > 0
        || workGroups.length > 0
        || sessionPresentation.sessionsNeedingAttention.length > 0
        || sessionPresentation.readySessions.length > 0
        || friends.requests.length > 0
        || actionOperationEntries.length > 0
        || machineReachabilityEntries.length > 0
        || machineDeletionEntries.length > 0;
    const isComplete = !isLoading
        && !retrySessionList
        && !signInNoticesPending
        && artifactSource.phase === 'current'
        && !executionRuns.failed
        && (!discussionAttention.available || discussionAttention.coverage === 'complete')
        && !pluginSessionInbox.failed
        && ![workflowAttention, automationAttention].some((attention) => attention.available
            && (attention.phase === 'failed' || attention.refreshFailed));
    const showCaughtUp = isComplete && !hasPrimaryAttention;
    const { pendingReadKeys, readUnavailableReasonBySessionAddress, markAllReadUnavailableReason, markAllPending, markRead } =
        useInboxSessionReadMarking(markAllReadTargets, source);
    // A folded row is one work item: dismissing it dismisses every attempt it stands for.
    const resolveActionOperation = React.useCallback((entry: InboxActionOperationEntry) => {
        for (const operation of entry.attempts ?? [entry.operation]) {
            actionOperationStore.dismissOperation(actionOperationAddress(operation.serverId, operation.snapshot.operationId));
        }
    }, []);

    const [noticeWrites] = React.useState(() => ({ current: new Map<string, Promise<void>>() }));
    const updateNotice = React.useCallback((entry: OpenUsageNoticeArtifact | AccountNoticeArtifact, intent: 'read' | 'dismiss'): Promise<void> => {
        const key = JSON.stringify([profileScope?.serverId, profileScope?.accountId, entry.artifact.id,
            entry.artifact.headerVersion, entry.artifact.bodyVersion, intent]);
        const pending = noticeWrites.current.get(key);
        if (pending) return pending;
        const write = (async () => {
        if (!profileScope || !readAccountNoticeArtifactHeader(entry.artifact, profileScope.accountId)) {
            throw new Error('usage_notice_unavailable');
        }
        const context = { surface: 'ui' as const, authority: 'present_user' as const,
            serverId: profileScope.serverId, expectedAccountId: profileScope.accountId };
        if (intent === 'dismiss') {
            const result = await executeInboxAction('inbox.notice.dismiss', {
                artifactId: entry.artifact.id,
                expectedRevision: { headerVersion: entry.artifact.headerVersion, bodyVersion: entry.artifact.bodyVersion },
            }, context);
            if (!result.ok) throw createActionExecuteFailureError(result);
            return;
        }
        const read = await executeInboxAction('artifact.get', { artifactId: entry.artifact.id }, context);
        if (!read.ok) throw new Error(read.errorCode ?? 'usage_notice_unavailable');
        const current = ArtifactActionOutputSchemasV1['artifact.get'].parse(read.result).artifact;
        const notice = current && readAccountNoticeArtifactHeader({ ...current, isDecrypted: true }, profileScope.accountId);
        if (!current || !notice || typeof current.body !== 'string'
            || current.artifactId !== entry.artifact.id
            || current.revision.headerVersion !== entry.artifact.headerVersion
            || current.revision.bodyVersion !== entry.artifact.bodyVersion) throw new Error('usage_notice_changed');
        // The retained usage schema has no read acknowledgement. Its stored-read
        // presentation adapter must never become a kind/content migration writer.
        if (current.header.kind === USAGE_NOTICE_ARTIFACT_KIND_V1 || !isOpenAccountNotice(notice)
            || notice.readAt !== undefined || ['decision', 'approval', 'blocked'].includes(notice.type)) return;
        const settleRecovery = notice.healthPhase === 'recovered';
        const result = await executeInboxAction('artifact.update', {
            artifactId: current.artifactId, expectedRevision: current.revision,
            header: { ...current.header, readAt: Date.now(),
                ...(settleRecovery ? { resolved: true } : {}) },
            body: settleRecovery ? JSON.stringify({ ...AccountNoticeArtifactBodyV1Schema.parse(JSON.parse(current.body)), resolved: true }) : current.body,
        }, context);
        if (!result.ok) throw new Error(result.errorCode ?? 'usage_notice_unavailable');
        })();
        noticeWrites.current.set(key, write);
        const clear = () => { if (noticeWrites.current.get(key) === write) noticeWrites.current.delete(key); };
        void write.then(clear, clear);
        return write;
    }, [profileScope]);
    const dismissUsageNotice = React.useCallback((entry: OpenUsageNoticeArtifact) => updateNotice(entry, 'dismiss'), [updateNotice]);
    const dismissAccountNotice = React.useCallback((entry: AccountNoticeArtifact) => updateNotice(entry, 'dismiss'), [updateNotice]);
    const setAccountNoticeReminder = React.useCallback(async (entry: AccountNoticeArtifact, remindAt: number | null) => {
        const result = await executeInboxAction('inbox.notice.reminder.set', {
            artifactId: entry.artifact.id,
            expectedRevision: { headerVersion: entry.artifact.headerVersion, bodyVersion: entry.artifact.bodyVersion },
            remindAt,
        }, { surface: 'ui', authority: 'present_user', serverId: profileScope?.serverId,
            expectedAccountId: profileScope?.accountId });
        if (!result.ok) throw createActionExecuteFailureError(result);
    }, [profileScope]);
    const noticeInvestigation = useAccountNoticeInvestigation();
    const markItemOpened = React.useCallback(async (item: InboxItem) => {
        if (item.view === 'needs_you' || item.read) return;
        try {
            if (item.producer === 'notice') {
                const entry = accountNotices.find(entry => entry.artifact.id === item.source.id);
                if (entry) await updateNotice(entry, 'read');
            } else if (item.source.kind === 'discussion') {
                await discussionAttention.markOpened(item);
            } else if (item.source.onceDeliveries?.length && (item.focus.kind === 'execution_run' || item.focus.kind === 'workflow_run' || item.focus.kind === 'automation_run')) {
                const source = item.focus.kind !== 'execution_run' ? { kind: 'workflow_run' as const, runId: item.focus.id }
                    : item.focus.machineId !== undefined ? { kind: 'execution_run' as const, machineId: item.focus.machineId, runId: item.focus.id }
                        : { kind: 'execution_run' as const, sessionId: item.focus.sessionId, runId: item.focus.id };
                if (!profileScope || !areServerProfileIdentifiersEquivalent(item.focus.serverId, profileScope.serverId)) throw new Error('action_account_scope_changed');
                await executionRuns.markOpened(source);
            } else if (item.view === 'updates' && item.source.kind === 'session') {
                const target = targetBySessionAddress.get(buildSessionOrganizationSessionKey(item.source.serverId, item.source.id));
                if (target) await markRead([target]);
            }
        } catch { Modal.alert(t('common.error'), t('errors.unknownError')); }
    }, [accountNotices, markRead, targetBySessionAddress, updateNotice, discussionAttention.markOpened, executionRuns.markOpened, profileScope]);

    const settle = React.useCallback(async (session: Pick<Session, 'id' | 'serverId'>) => {
        const serverId = session.serverId ?? null;
        try {
            const results = await executeSessionTriage({ verb: 'settle', targets: [{ sessionId: session.id, serverId }],
                execute: executeInboxTriage });
            for (const { result } of results) presentActionExecutionResult(result);
        } catch {
            Modal.alert(t('common.error'), t('inbox.work.settleFailed'));
        }
    }, []);
    const setReminder = React.useCallback(async (session: Session, remindAt: number | null, signal?: AbortSignal) => {
        const results = await executeSessionTriage({
            verb: 'snooze', remindAt,
            targets: [{ sessionId: session.id, serverId: session.serverId, agentStateVersion: session.agentStateVersion }],
            execute: (actionId, input, target) => executeInboxTriage(actionId, input, target, signal),
        });
        for (const { result } of results) {
            if (!result.ok) throw createActionExecuteFailureError(result);
            if (!signal?.aborted) presentActionExecutionResult(result);
        }
    }, []);

    const model = React.useMemo(() => ({
        noticeInvestigation,
        artifactSource,
        invokePluginSessionControl: pluginSessionInbox.invokeControl,
        source,
        openApprovals,
        openUsageNotices,
        dismissUsageNotice,
        accountNotices,
        openAccountNotices,
        accountSignIns,
        dismissAccountNotice,
        setAccountNoticeReminder,
        items,
        sessionCandidates: overview.candidates,
        discussionAttention,
        markItemOpened,
        friendRequests: friends.requests,
        sessionPresentation,
        targetBySessionAddress,
        actionOperationEntries,
        machineReachabilityEntries,
        machineDeletionEntries,
        confirmMachineSignIn,
        pendingReadKeys,
        readUnavailableReasonBySessionAddress,
        markAllReadUnavailableReason,
        markAllPending,
        isLoading,
        hasPrimaryAttention,
        isComplete,
        hasContent: hasPrimaryAttention,
        showCaughtUp,
        markRead,
        resolveActionOperation,
        workGroups,
        spansHomes,
        workflowAttention,
        executionRunAttention: executionRuns,
        retrySessionList,
        automationAttention,
        automationAttentionItems,
        settle,
        setReminder,
    }), [
        noticeInvestigation,
        artifactSource,
        pluginSessionInbox.invokeControl,
        spansHomes,
        actionOperationEntries,
        machineReachabilityEntries,
        machineDeletionEntries,
        confirmMachineSignIn,
        friends.requests,
        hasPrimaryAttention,
        isComplete,
        retrySessionList,
        isLoading,
        markAllPending,
        markRead,
        readUnavailableReasonBySessionAddress,
        markAllReadUnavailableReason,
        resolveActionOperation,
        openApprovals,
        openUsageNotices,
        dismissUsageNotice,
        accountNotices,
        openAccountNotices,
        accountSignIns,
        dismissAccountNotice,
        setAccountNoticeReminder,
        items,
        overview.candidates,
        discussionAttention,
        markItemOpened,
        pendingReadKeys,
        sessionPresentation,
        showCaughtUp,
        settle,
        setReminder,
        source,
        targetBySessionAddress,
        workGroups,
        workflowAttention,
        executionRuns,
        automationAttention,
        automationAttentionItems,
    ]);
    return model;
}

/** Mount at an open Inbox screen or popover boundary. */
type InboxModelProviderProps = Readonly<{
    children: React.ReactNode;
    hydratePendingRequests?: boolean;
    readAutomationEventTitles?: boolean;
    onActionReadSnapshot?: (snapshot: InboxActionReadSnapshot) => void;
}>;

export function InboxModelProvider({ children, ...options }: InboxModelProviderProps) {
    return (
        <AccountNoticeInvestigationBoundary>
        <InboxArtifactSourceBoundary><WorkflowAttentionSourceBoundary>
            <InboxExecutionRunSourceBoundary><InboxWorkProjectionBoundary
                waitForInitialResourceCoverage={options.onActionReadSnapshot !== undefined}
                readPendingRequests={options.hydratePendingRequests !== false}>
                <InboxModelReady {...options}>{children}</InboxModelReady>
            </InboxWorkProjectionBoundary></InboxExecutionRunSourceBoundary>
        </WorkflowAttentionSourceBoundary></InboxArtifactSourceBoundary>
        </AccountNoticeInvestigationBoundary>
    );
}

function InboxModelReady(props: InboxModelProviderProps) {
    const projection = useInboxWorkProjection();
    return projection ? <InboxModelContextProvider projection={projection} {...props} /> : null;
}

function InboxModelContextProvider(props: InboxModelProviderProps & Readonly<{ projection: NonNullable<ReturnType<typeof useInboxWorkProjection>> }>) {
    const [eventProjections, setEventProjections] = React.useState<ReadonlyMap<string, AutomationEventProjection>>(() => new Map());
    const lifetime = useActiveServerAccountScopeLifetime();
    const { automationRuns, automationAttention } = props.projection;
    const machineIds = React.useMemo(() => [...new Set(automationRuns.flatMap(({ automation: run }) =>
        run?.claimedByMachineId && run.cause.kind === 'trigger' && run.cause.triggerKind === 'pluginEvent'
            ? [run.claimedByMachineId] : []))], [automationRuns]);
    const publishEventProjection = React.useCallback((machineId: string, entry: AutomationEventProjection | null) => {
        setEventProjections(previous => {
            if (entry ? previous.get(machineId)?.inputs === entry.inputs && previous.get(machineId)?.lifetime === entry.lifetime
                : !previous.has(machineId)) return previous;
            const next = new Map(previous);
            if (entry) next.set(machineId, entry);
            else next.delete(machineId);
            return next;
        });
    }, []);
    const model = useCreateInboxModel(props.projection, eventProjections);
    const readModel = useEventCallback(() => model);
    const admitsRead = lifetime !== null && props.projection.profileScope !== null
        && areServerAccountScopesEqual(props.projection.profileScope, lifetime.scope);
    // Keep the address registered while the Account lifetime stands. Reads still
    // see the latest committed Inbox as its sources settle.
    React.useLayoutEffect(() => {
        if (props.onActionReadSnapshot || !admitsRead || !lifetime?.isCurrent()) return;
        return registerMountedInboxReadOwner({ scope: lifetime.scope, isCurrent: lifetime.isCurrent, read: readModel });
    }, [admitsRead, lifetime, readModel, props.onActionReadSnapshot]);
    return (
        <InboxModelContext.Provider value={model}>
            {admitsRead && lifetime && props.onActionReadSnapshot && <InboxActionReadSnapshotPublisher
                lifetime={lifetime} model={model} observed={props.projection.pluginSessionInbox.appliedBasis}
                onSnapshot={props.onActionReadSnapshot} />}
            {lifetime?.isCurrent() && automationAttention.serverId
                && areServerProfileIdentifiersEquivalent(lifetime.scope.serverId, automationAttention.serverId)
                ? machineIds.map(machineId => <InboxAutomationEventProjection key={machineId} machineId={machineId}
                    lifetime={lifetime} load={props.readAutomationEventTitles === true || props.onActionReadSnapshot !== undefined}
                    publish={publishEventProjection} />) : null}
            {props.children}
        </InboxModelContext.Provider>
    );
}

function InboxActionReadSnapshotPublisher({ lifetime, model, observed, onSnapshot }: Readonly<{
    lifetime: NonNullable<ReturnType<typeof useActiveServerAccountScopeLifetime>>;
    model: InboxModel;
    observed: NonNullable<ReturnType<typeof useInboxWorkProjection>>['pluginSessionInbox']['appliedBasis'];
    onSnapshot: (snapshot: InboxActionReadSnapshot) => void;
}>): null {
    const coverage = useInboxPluginDeclarationCoverage();
    const projection = useAppShellPluginUiProjection(value => ({
        resources: value.pluginUiProjection?.resourcesById,
        installations: value.pluginUiProjection?.installedPackagesById,
    }));
    React.useEffect(() => {
        if (!lifetime.isCurrent() || model.isLoading || coverage === 'pending'
            || observed?.resources !== projection.resources || observed?.installations !== projection.installations) return;
        onSnapshot({ model, liveItemsIncomplete: coverage === 'partial' });
    }, [coverage, lifetime, model, observed, onSnapshot, projection]);
    return null;
}

/** Presenters share the event catalog with explicit Inbox reads for the same Machine. */
function InboxAutomationEventProjection({ machineId, lifetime, load, publish }: Readonly<{
    machineId: string;
    lifetime: AutomationEventProjection['lifetime'];
    load: boolean;
    publish: (machineId: string, entry: AutomationEventProjection | null) => void;
}>): null {
    const { inputs } = useDaemonMergedProjectionInputs({
        machineId, serverId: lifetime.scope.serverId, accountLifetime: lifetime, sections: ['automationEligibleEvents'], load,
    });
    React.useEffect(() => {
        if (inputs) publish(machineId, { lifetime, inputs });
        return () => publish(machineId, null);
    }, [machineId, lifetime, inputs, publish]);
    return null;
}

/**
 * Test/isolated-screen fallback that becomes a no-op beneath an open-surface owner.
 * The creator hook only mounts in the provider branch, so consumers beneath an
 * existing owner never subscribe twice.
 */
export function InboxModelBoundary(props: Omit<InboxModelProviderProps, 'onActionReadSnapshot'>) {
    const existing = React.useContext(InboxModelContext);
    if (existing) return <>{props.children}</>;
    return <InboxModelProvider {...props} />;
}

export function useInboxModel(): InboxModel {
    const model = React.useContext(InboxModelContext);
    if (!model) {
        throw new Error('useInboxModel must be rendered under InboxModelProvider');
    }
    return model;
}

/** The list and mail-key navigation consume exactly the same canonical rows for all three views. */
export function useInboxItems(view: InboxItemView): readonly InboxItem[] {
    const model = useInboxModel();
    return React.useMemo(() => selectInboxItemsForView(model.items, view), [model.items, view]);
}

/** Narrow migration seam for badge hooks that can retain an isolated fallback. */
export function useOptionalInboxModel(): InboxModel | null {
    return React.useContext(InboxModelContext);
}
