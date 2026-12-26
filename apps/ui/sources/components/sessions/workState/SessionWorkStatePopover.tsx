import * as React from 'react';

import { AgentInputContentPopover } from '@/components/sessions/agentInput/components/AgentInputContentPopover';
import { SessionBotFace } from '@/components/sessions/bots/face/SessionBotFace';
import type { SessionBotFaceFacts } from '@/components/sessions/bots/face/sessionBotFaceFacts';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { Text } from '@/components/ui/text/Text';
import { Item } from '@/components/ui/lists/Item';
import { openActionOperationDetail } from '@/components/inbox/actionOperations/openActionOperationDetail';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { projectComingUp } from '@/components/sessions/work/SessionWorkComingUp';
import { WorkItemRow } from '@/components/sessions/work/WorkItemRow';
import { WorkSection } from '@/components/sessions/work/WorkSection';
import type { WorkItem } from '@/components/sessions/work/workProjection';
import { describeWorkStatusBucket } from '@/components/work/status/workStatusBuckets';
import { formatNextScheduledRunTime, readNextScheduledRunRefreshAtMs } from '@/components/workflows/triggers/formatTriggerSummary';
import { useResourceAutomationPreview } from '@/components/workflows/triggers/useResourceAutomationsSection';
import { useSessionListRuntimeDeadlineNowMs } from '@/hooks/session/sessionListRuntimeClock';
import { resolvePortableServerIdentityForRoutingId } from '@/sync/domains/server/resolvePortableServerIdentityForRoutingId';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { SessionWorkStateSnapshot } from '@/sync/domains/session/workState/sessionWorkStateTypes';
import { t } from '@/text';

import { renderSessionManagedWorkflowSection } from './SessionManagedWorkflowSection';
import { renderSessionWorkflowActivitySection } from './SessionWorkflowActivitySection';
import type { SessionManagedWorkflowRunsState } from '@/components/workflows/run/useContextManagedWorkflowRuns';
import type { GoalActionCapabilities } from './goalActionVisibility';
import type { SessionWorkflowActivityState } from './useSessionWorkflowActivity';
import {
    useSessionWorkStateGoalController,
    type SessionWorkStateGoalOperationResult,
    type SessionWorkStateGoalSetRequest,
} from './useSessionWorkStateGoalController';

/**
 * The above-AgentInput work-state badge popover. A thin wrapper over the shared
 * `useSessionWorkStateGoalController` hook, adding the popover surface. The dirty-close guard and
 * goal read/edit logic live in the controller (D4) — this wrapper no longer owns a duplicate
 * `dirtyRef`; the AgentInput goal chip reuses the SAME controller, so both entry points stay in
 * lockstep.
 */
export function SessionWorkStatePopover(props: Readonly<{
    open: boolean;
    anchorRef: React.RefObject<any>;
    snapshot: SessionWorkStateSnapshot | null;
    /**
     * The workers this Session leads, by state (Work's own `groupWorkByState`): the popover names each one that
     * needs you and each one still running, as Work does, and a row opens Work (lab S2). A running Project command
     * opens its own details with the output. Running Workflows keep their own section here.
     */
    work?: Readonly<{
        needsYou: readonly WorkItem[];
        running: readonly WorkItem[];
        onOpenWork: () => void;
        scheduleAddress?: SessionAddress;
    }>;
    bot?: Readonly<{
        name: string;
        purpose?: string;
        face?: SessionBotFaceFacts;
        paused: boolean;
        onTogglePause?: () => void;
        onOpenWork: () => void;
    }>;
    // UIW3: live workflow activity (headline + loaded run detail). The popover renders the Active
    // Workflows section from this; omit for goal-only surfaces (e.g. the AgentInput goal chip).
    workflowActivity?: SessionWorkflowActivityState;
    /**
     * Managed Workflow Runs this Session started. They are a different contract
     * from observed native activity above, so they render as their own section
     * rather than being merged into it.
     */
    managedWorkflowRuns?: SessionManagedWorkflowRunsState;
    onOpenManagedWorkflowRun?: (runId: string, invocationId?: string) => void;
    editableGoal?: boolean;
    /** The badge already names the goal's state (its presentation's `namesGoalStatus`). */
    anchorNamesGoalStatus?: boolean;
    // Provider goal-action profile for the "Set goal" form (no goal item yet) so the Codex-only
    // budget editor stays hidden on providers that don't support it (e.g. Claude). QA-CHIP-2.
    goalActionCapabilityProfile?: GoalActionCapabilities | null;
    onRequestClose: () => void;
    onSetGoal?: (request: SessionWorkStateGoalSetRequest, signal?: AbortSignal) => Promise<SessionWorkStateGoalOperationResult>;
    onClearGoal?: (signal?: AbortSignal) => Promise<SessionWorkStateGoalOperationResult>;
}>) {
    const managedWorkflowSection = props.managedWorkflowRuns !== undefined
        && props.onOpenManagedWorkflowRun !== undefined
        ? renderSessionManagedWorkflowSection({
            state: props.managedWorkflowRuns,
            onOpenRun: props.onOpenManagedWorkflowRun,
        })
        : null;
    const observedWorkflowSection = props.workflowActivity
        ? renderSessionWorkflowActivitySection(props.workflowActivity)
        : null;
    const workflowSection = observedWorkflowSection || managedWorkflowSection ? (
        <>
            {observedWorkflowSection}
            {managedWorkflowSection}
        </>
    ) : null;
    const { bot, work } = props;
    const running = work?.running.filter((item) => item.kind !== 'workflow_run') ?? [];
    const { onRequestClose } = props;
    const onOpenWork = work?.onOpenWork;
    const openItem = React.useCallback((item: WorkItem) => {
        if (item.open.kind !== 'action_operation') {
            onOpenWork?.();
            return;
        }
        onRequestClose();
        openActionOperationDetail(item.open);
    }, [onOpenWork, onRequestClose]);
    const workersSection = work && (work.needsYou.length > 0 || running.length > 0) ? (
        <>
            {/* Named as Work names its state sections, so the popover and the pane read the same words. */}
            <SessionWorkStateWorkers testID="session-work-state-needs-you" title={describeWorkStatusBucket('needs_you')}
                items={work.needsYou} onOpen={openItem} />
            <SessionWorkStateWorkers testID="session-work-state-running-workers" title={describeWorkStatusBucket('working')}
                items={running} onOpen={openItem} />
        </>
    ) : null;
    const { content, guardedRequestClose } = useSessionWorkStateGoalController({
        open: props.open,
        snapshot: props.snapshot,
        editableGoal: props.editableGoal === true,
        goalActionCapabilityProfile: props.goalActionCapabilityProfile ?? null,
        workersSection,
        workflowSection,
        showEmptyGoalControls: false,
        goalStatusShownByAnchor: props.anchorNamesGoalStatus === true,
        onRequestClose: props.onRequestClose,
        onSetGoal: props.onSetGoal,
        onClearGoal: props.onClearGoal,
    });

    const homeId = props.open && work?.scheduleAddress
        ? resolvePortableServerIdentityForRoutingId(work.scheduleAddress.serverId) : null;
    return (
        <AgentInputContentPopover
            open={props.open}
            anchorRef={props.anchorRef}
            onRequestClose={guardedRequestClose}
            maxWidthCap={420}
            maxHeightCap={520}
            testID="session-work-state-popover-surface"
            // The Bot's own row leads the popover (lab session-orchestration S2); the popover title only names it.
            header={bot ? { title: bot.name, placement: 'label' } : undefined}
            content={() => <>
                {bot ? <SessionWorkStateBotHeader bot={bot} /> : null}
                {content}
                {homeId && work?.scheduleAddress ? <SessionWorkStateNextRun homeId={homeId} sessionId={work.scheduleAddress.sessionId} /> : null}
            </>}
        />
    );
}

/**
 * The next scheduled run of this Session's automations, and when it runs ("14:00"): read only while a surface that
 * shows it is mounted (the Work popover, a Bot row's hover card); its clock wakes only at that run's next boundary.
 */
export function useSessionNextScheduledRun(homeId: string, sessionId: string): Readonly<{ title: string; when: string }> | null {
    const subject = React.useMemo(() => ({ kind: 'session' as const, serverId: homeId, sessionId }), [homeId, sessionId]);
    const { selectedRows } = useResourceAutomationPreview(subject);
    const { nextRun } = React.useMemo(() => projectComingUp(selectedRows), [selectedRows]);
    const readNextRefresh = React.useCallback((nowMs: number) => readNextScheduledRunRefreshAtMs(nextRun?.atMs ?? null, nowMs), [nextRun]);
    const nowMs = useSessionListRuntimeDeadlineNowMs(readNextRefresh, nextRun !== null);
    return nextRun ? { title: nextRun.title, when: formatNextScheduledRunTime(nextRun.atMs, true, nowMs) } : null;
}

function SessionWorkStateNextRun({ homeId, sessionId }: Readonly<{ homeId: string; sessionId: string }>) {
    const nextRun = useSessionNextScheduledRun(homeId, sessionId);
    return nextRun ? <ItemGroup>
        <Item testID="session-work-state-next-run" mode="info" title={t('sessionWork.comingUp.title')}
            subtitle={nextRun.title} detail={nextRun.when} />
    </ItemGroup> : null;
}

/** One state's workers as Work lists them: its section and each worker's own row, so both surfaces read alike. */
function SessionWorkStateWorkers(props: Readonly<{
    testID: string;
    title: string;
    items: readonly WorkItem[];
    onOpen: (item: WorkItem) => void;
}>) {
    if (props.items.length === 0) return null;
    return (
        <WorkSection testID={props.testID} title={props.title} count={props.items.length}>
            {props.items.map((item) => <WorkItemRow key={item.key} item={item} onOpen={props.onOpen} />)}
        </WorkSection>
    );
}

type SessionWorkStateBot = NonNullable<React.ComponentProps<typeof SessionWorkStatePopover>['bot']>;

/**
 * Who this work belongs to, as one row (lab S2, owner R6: no separate Bot card): the face, the name with Pause or
 * Resume and Open Work › on its line, and the purpose beneath. Needs you, Running, Workflows and Next follow.
 */
function SessionWorkStateBotHeader(props: Readonly<{ bot: SessionWorkStateBot }>) {
    const { bot } = props;
    return (
        <View testID="session-work-state-bot-header" style={styles.botHeader}>
            {bot.face ? <SessionBotFace facts={bot.face} size={BOT_HEADER_FACE_PX} motion={false} /> : null}
            <View style={styles.botHeaderText}>
                <View style={styles.botHeaderTitleRow}>
                    <Text variant="label" emphasis="semiBold" numberOfLines={1} style={styles.botHeaderName}>{bot.name}</Text>
                    {bot.onTogglePause ? (
                        <RoundButton
                            testID="session-work-state-bot-toggle-pause"
                            size="small"
                            display="secondary"
                            title={t(bot.paused ? 'sessionWork.botControls.resume' : 'sessionWork.botControls.pause')}
                            // Pause carries its glyph; Resume is the word alone (lab R6 `ph7`).
                            leading={bot.paused ? undefined : <Icon name="pause" size={ICON_SIZE.xs} />}
                            onPress={bot.onTogglePause}
                        />
                    ) : null}
                    <TextLinkButton
                        testID="session-work-state-bot-open-work"
                        size="meta"
                        // A destination, so it ends in the chevron (lab R6 `ph7`); the name is read without it.
                        label={`${t('sessionWork.botControls.openWork')} ›`}
                        accessibilityLabel={t('sessionWork.botControls.openWork')}
                        onPress={bot.onOpenWork}
                    />
                </View>
                {bot.purpose ? (
                    <Text variant="meta" numberOfLines={2} style={styles.botHeaderPurpose}>{bot.purpose}</Text>
                ) : null}
            </View>
        </View>
    );
}

/** The identity size every Bot header uses (lab S2 and the hover card). */
const BOT_HEADER_FACE_PX = 32;

const styles = StyleSheet.create((theme) => ({
    botHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: theme.space.s12,
        paddingHorizontal: theme.space.s12,
        paddingTop: theme.space.s12,
        paddingBottom: theme.space.s12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.border.subtle,
    },
    botHeaderText: {
        flex: 1,
        minWidth: 0,
        gap: theme.space.s4,
    },
    botHeaderTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.s8,
    },
    botHeaderName: {
        flex: 1,
        minWidth: 0,
        color: theme.colors.text.primary,
    },
    botHeaderPurpose: {
        color: theme.colors.text.secondary,
    },
}));
