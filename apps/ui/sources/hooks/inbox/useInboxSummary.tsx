import * as React from 'react';
import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';
import { AccountNoticeInvestigationBoundary } from './AccountNoticeInvestigationProvider';

import { useActivityOverviewSummary } from '@/activity/source/useActivityOverview';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useInboxActionOperationSummary } from '@/sync/domains/actionOperations/useActionOperations';
import { useActiveServerAccountScopeLifetime, useFriendRequestCount } from '@/sync/domains/state/storage';
import { useStorage } from '@/sync/domains/state/storageStore';
import { countInboxDiscussionItems, countInboxItems, countInboxNeedsYou } from '@/components/inbox/inboxCounts';
import { useInboxDiscussionAttention } from './useInboxDiscussionSource';
import { useInboxFriendRequestsVisible } from './useInboxFriendRequests';
import { useInboxSessionSource } from './useInboxSessionSource';
import { InboxExecutionRunSourceBoundary, useInboxExecutionRunCount, useInboxExecutionRunNeedsYouCount } from './useInboxExecutionRunSource';
import { InboxArtifactSourceBoundary, useInboxArtifactSource, useInboxArtifactOpenCount, useInboxArtifactNeedsYouCount, useInboxArtifactRowDemand, useInboxSourceReadsAdmitted } from './useInboxArtifactSource';

import { useAutomationAttentionSource, useWorkflowAttentionSource, WorkflowAttentionSourceBoundary } from './useWorkflowAttentionSource';
import { useManagedMachineDeletionAttention } from '@/activity/source/useManagedMachineDeletionSource';
import { useInboxMachineReachability } from './useInboxMachineReachability';
import { useInboxMachineSignInItems } from './useInboxMachineSignInItems';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { forEachActivitySummaryCandidate, readActivitySummaryFacts, areActivitySummaryFactsEqual, type ActivitySummaryFacts } from '@/activity/source/buildActivityOverviewFromSource';
import { createActivitySourceAddressTable } from '@/activity/source/activitySourceSessionAddresses';
import { useSharedActivitySourceProjection, type ActivitySourceProjectionInput } from '@/activity/source/sharedActivitySourceProjection';
import { sessionAddressKey, areSessionAddressesEqual, type SessionAddress } from '@/sync/domains/session/sessionAddress';

export type InboxSummary = Readonly<{
    count: number | null;
    /** The "Needs you" share of `count` (`countInboxNeedsYou`): what the rail counts in amber. */
    needsYouCount: number | null;
    hasContent: boolean | null;
}>;

const NO_ROWS: ArrayLike<unknown> = Object.freeze({ length: 0 });
const UNKNOWN_SUMMARY: InboxSummary = Object.freeze({ count: null, needsYouCount: null, hasContent: null });

export function useInboxSummary(): InboxSummary {
    const activity = useActivityOverviewSummary();
    const sessionSource = useInboxSessionSource();
    const artifactSource = useInboxArtifactSource();
    // The rail badge is waiting for nothing at launch: its own reads start once the destination is usable.
    // A surface that presents the summary demands it, and an open Inbox reads through its own model.
    const usable = useInboxSourceReadsAdmitted();
    const activeServerId = useStorage(state => state.profileScope?.serverId ?? null);
    const serverId = usable ? activeServerId : null;
    const lifetime = useActiveServerAccountScopeLifetime();
    const machineDeletionEntries = useManagedMachineDeletionAttention(serverId);
    const machineReachabilityEntries = useInboxMachineReachability(captureActiveServerAccountScopeLifetime());
    const machineSignInItems = useInboxMachineSignInItems(usable ? lifetime : null);
    const openApprovalCount = useInboxArtifactOpenCount();
    const artifactNeedsYouCount = useInboxArtifactNeedsYouCount();
    const friendRequestsVisible = useInboxFriendRequestsVisible();
    const friendRequestCount = useFriendRequestCount(usable && friendRequestsVisible);
    const actionOperations = useInboxActionOperationSummary();
    // Workflow attention is 03's window membership; the Inbox folds a step session's request
    // under its run, so a run is counted once here and its step rows are presentation.
    const workflowAttention = useWorkflowAttentionSource();
    const executionRuns = useInboxExecutionRunCount();
    const executionRunNeedsYouCount = useInboxExecutionRunNeedsYouCount();
    const automationAttention = useAutomationAttentionSource();
    const discussionAttention = useInboxDiscussionAttention(serverId);
    const discussionCount = React.useMemo(() => countInboxDiscussionItems(discussionAttention.source), [discussionAttention.source]);
    const discussionNeedsYouCount = React.useMemo(() => countInboxDiscussionItems(discussionAttention.source, 'needs_you'), [discussionAttention.source]);
    const visibleFriendRequestCount = friendRequestsVisible ? friendRequestCount : 0;
    // The one Inbox count formula, fed from the always-mounted narrow projections; an open Inbox
    // feeds the same formula from its model, so the badge, popover and page agree.
    const count = countInboxItems({
        sessions: activity.inboxContentCount,
        workflowRuns: workflowAttention.runIds.length,
        executionRuns,
        automationRuns: automationAttention.runIds.length,
        approvalsAndNotices: openApprovalCount,
        operations: actionOperations.count,
        friendRequests: visibleFriendRequestCount,
        discussions: discussionCount,
        machines: machineDeletionEntries.length + machineReachabilityEntries.length + machineSignInItems.length,
    });

    // The same "Needs you" formula the open Inbox uses, fed lengths from the narrow projections.
    const needsYouCount = countInboxNeedsYou({
        sessionPresentation: { sessionsNeedingAttention: { length: activity.inboxNeedsYouCount }, readySessions: NO_ROWS },
        workflowAttention, automationAttention,
        executionRunNeedsYouCount,
        discussionNeedsYouCount,
        openApprovals: { length: artifactNeedsYouCount }, openUsageNotices: NO_ROWS,
        actionOperationEntries: { length: actionOperations.count },
        machineDeletionEntries, machineSignInItems, friendRequests: NO_ROWS,
    });

    const sessionsAnswered = !sessionSource.loading && !sessionSource.retry;
    return React.useMemo(() => artifactSource.phase === 'current' ? {
        count: count > 0 || sessionsAnswered ? count : null,
        needsYouCount: needsYouCount > 0 || sessionsAnswered ? needsYouCount : null,
        hasContent: count > 0 || (sessionsAnswered ? false : null),
    } : UNKNOWN_SUMMARY, [count, needsYouCount, artifactSource.phase, sessionsAnswered]);
}

const InboxSummaryContext = React.createContext<StoreApi<InboxSummary> | null>(null);

/** Standalone specimens and surfaces use the same summary producer as the app shell. */
export function InboxSummaryBoundary(props: Readonly<{ children: React.ReactNode }>) {
    return React.useContext(InboxSummaryContext) ? <>{props.children}</> : <InboxSummaryProvider>{props.children}</InboxSummaryProvider>;
}

/** The excluded Session's own canonical summary fact, without mounting Inbox row details. */
export function useInboxSessionNeedsYou(address: SessionAddress | null, presented = true): boolean {
    const serverId = address?.serverId;
    const sessionId = address?.sessionId;
    const createProjector = React.useMemo(() => () => {
        const target = serverId && sessionId ? { serverId, sessionId } : null;
        let nowMs = Date.now();
        const table = createActivitySourceAddressTable<ActivitySummaryFacts>({ includeWarmSourceWhenNotReady: true,
            classify: (source, addresses) => {
                const facts = new Map<string, ActivitySummaryFacts>();
                if (!target || addresses && !addresses.some(address => areSessionAddressesEqual(address, target))) return facts;
                forEachActivitySummaryCandidate({ source, nowMs, includeWarmSourceWhenNotReady: true, addresses: [target] }, visited => {
                    facts.set(sessionAddressKey(visited.entry.address), readActivitySummaryFacts(visited, nowMs));
                });
                return facts;
            }, isSame: areActivitySummaryFactsEqual });
        let published = { needsYou: false, nextAttentionBoundaryMs: null as number | null };
        return { project: ({ source, nowMs: at, state }: ActivitySourceProjectionInput) => {
            nowMs = at;
            table.update(source, state);
            const facts = target ? table.entries().get(sessionAddressKey(target)) : undefined;
            const needsYou = facts?.inboxNeedsYou ?? false;
            const nextAttentionBoundaryMs = facts?.nextAttentionBoundaryMs ?? null;
            if (published.needsYou !== needsYou || published.nextAttentionBoundaryMs !== nextAttentionBoundaryMs) published = { needsYou, nextAttentionBoundaryMs };
            return published;
        }, observeUnchangedSource: (state: Parameters<typeof table.observeUnchangedSource>[0]) => table.observeUnchangedSource(state) };
    }, [serverId, sessionId]);
    return useSharedActivitySourceProjection(createProjector, (_previous, next) => next, { presented, changeDetection: 'identity' }).needsYou;
}

function InboxSummaryContextProvider(props: Readonly<{ children: React.ReactNode }>) {
    const summary = useInboxSummary();
    const [store] = React.useState(() => createStore<InboxSummary>(() => summary));
    React.useLayoutEffect(() => { store.setState(summary, true); }, [store, summary]);
    return (
        <InboxSummaryContext.Provider value={store}>
            {props.children}
        </InboxSummaryContext.Provider>
    );
}

/** The app shell's one Inbox summary owner; it also mounts the one workflow attention loader. */
export function InboxSummaryProvider(props: Readonly<{ children: React.ReactNode }>) {
    return (
        <AccountNoticeInvestigationBoundary><InboxArtifactSourceBoundary><WorkflowAttentionSourceBoundary>
            <InboxExecutionRunSourceBoundary><InboxSummaryContextProvider>{props.children}</InboxSummaryContextProvider></InboxExecutionRunSourceBoundary>
        </WorkflowAttentionSourceBoundary></InboxArtifactSourceBoundary></AccountNoticeInvestigationBoundary>
    );
}

const subscribeNothing = () => () => {};

export function useSharedInboxSummary(presented = true, options?: Readonly<{ exactArtifactCounts: boolean }>): InboxSummary {
    const layoutPresented = useLayoutPresentationActive();
    // Presenting exact counts demands the rows, which also admits the summary's own reads at once.
    useInboxArtifactRowDemand(presented && layoutPresented && options?.exactArtifactCounts === true);
    const store = React.useContext(InboxSummaryContext);
    if (!store) throw new Error('useSharedInboxSummary must be rendered under InboxSummaryProvider');
    const held = React.useRef(store.getState());
    const read = React.useCallback(() => presented ? store.getState() : held.current, [store, presented]);
    const summary = React.useSyncExternalStore(presented ? store.subscribe : subscribeNothing, read, read);
    if (presented) held.current = summary;
    return summary;
}
