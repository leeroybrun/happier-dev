import * as React from 'react';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { WorkflowWaitSummary } from '@happier-dev/plugin-ui/presentation';

import { usePluginUiTheme } from '@/components/plugins/surfaces/pluginUiThemeProjection';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { t } from '@/text';
import { WorkflowRunStateMark } from '@/components/workflows/presentation/WorkflowLifecycleStatus';
import { describeWorkflowRunState } from '@/components/workflows/presentation/workflowLifecyclePresentation';
import { projectWorkflowWaitsByRun } from '@/components/workflows/presentation/projectWorkflowWaitsByRun';
import {
    formatWorkflowRunDisplayName,
    resolveWorkflowRunDisplayName,
} from '@/components/workflows/presentation/workflowRunDisplayName';
import { formatWorkflowRunOriginLabel } from '@/components/workflows/run/workflowRunDetailPresentation';

import type { SessionManagedWorkflowRunsState } from '@/components/workflows/run/useContextManagedWorkflowRuns';

/**
 * Managed Workflow Runs started from this Session.
 *
 * It sits beside the observed native-activity section and is deliberately not
 * merged with it: observed Claude activity is evidence about an agent's own
 * phases, while these rows are a managed Run with real lifecycle, custody and
 * recovery. Collapsing the two would be exactly the status guesser the plan
 * forbids.
 *
 * Run rows show the canonical state. Parked Wait rows open the exact invocation so the shared
 * Run body owns approvals, results and recovery.
 */

const styles = StyleSheet.create((theme) => ({
    meta: {
        ...Typography.variant('meta'),
        ...Typography.tabular(),
        color: theme.colors.text.secondary,
    },
    action: {
        ...Typography.variant('meta', 'semiBold'),
        color: theme.colors.text.secondary,
    },
    actionAttention: {
        color: theme.colors.text.primary,
    },
}));

type SectionProps = Readonly<{
    state: SessionManagedWorkflowRunsState;
    onOpenRun: (runId: string, invocationId?: string) => void;
    testIDPrefix?: string;
}>;

export function renderSessionManagedWorkflowSection(props: SectionProps): React.ReactElement | null {
    // A read that failed is reported whether or not it had rows: a stale list
    // is still the entry point to a Run that may be waiting on the person, so
    // the failure is stated beside the rows rather than replacing them.
    const readFailed = props.state.phase === 'failed' || props.state.refreshFailed;
    // Nothing to show is not a state worth a heading: an ordinary Session that
    // never started a workflow keeps its work-state surface unchanged.
    if (!readFailed && props.state.runs.length === 0) return null;
    return <ManagedWorkflowRows {...props} readFailed={readFailed} />;
}

function ManagedWorkflowRows(props: SectionProps & Readonly<{ readFailed: boolean }>): React.ReactElement {
    const { theme } = useUnistyles();
    const waitTheme = usePluginUiTheme(theme);
    const testIDPrefix = props.testIDPrefix ?? 'session-managed-workflows';
    const waitsByRunId = React.useMemo(() => projectWorkflowWaitsByRun(props.state.activeWaits), [props.state.activeWaits]);

    return (
        <ItemGroup testID={testIDPrefix} title={t('workflows.title')}>
            {props.readFailed ? (
                <Item
                    testID={`${testIDPrefix}-error`}
                    rowRole="menu"
                    mode="info"
                    showChevron={false}
                    showDivider={false}
                    title={t('workflows.loadFailedBody')}
                    titleLines={0}
                />
            ) : null}
            {props.state.runs.map((run) => {
                const title = formatWorkflowRunDisplayName(
                    resolveWorkflowRunDisplayName(props.state.metadataByRunId?.[run.id]),
                );
                const state = describeWorkflowRunState(run);
                const origin = formatWorkflowRunOriginLabel(run.origin);
                const waits = waitsByRunId.get(run.id);
                const needsReview = props.state.attentionRunIds.has(run.id) && !waits;
                return (
                    <React.Fragment key={run.id}>
                        <Item
                            testID={`${testIDPrefix}-run-${run.id}`}
                            rowRole="menu"
                            showDivider={false}
                            showChevron={false}
                            accessibilityLabel={t('workflows.run.openExact', { title })}
                            onPress={() => props.onOpenRun(run.id)}
                            icon={(
                                <WorkflowRunStateMark
                                    presentation={state}
                                    size={16}
                                    testID={`${testIDPrefix}-run-${run.id}-state-marker`}
                                />
                            )}
                            title={title}
                            subtitle={(
                                <Text
                                    testID={`${testIDPrefix}-run-${run.id}-state`}
                                    accessibilityLabel={state.label}
                                    style={[styles.meta, state.variant === 'neutral' ? null : { color: theme.colors.state[state.variant].textForeground }]}
                                    numberOfLines={1}
                                >
                                    {[state.label, origin].filter(Boolean).join(' · ')}
                                </Text>
                            )}
                            rightElement={(
                                <Text
                                    testID={`${testIDPrefix}-run-${run.id}-${needsReview ? 'review' : 'open'}`}
                                    style={[styles.action, needsReview ? styles.actionAttention : null]}
                                >
                                    {needsReview ? t('workflows.run.review') : t('workflows.run.open')}
                                </Text>
                            )}
                            // The Run's open asks read under its title, as part of the row; each opens its own wait.
                            bottomElement={waits?.map(wait => <WorkflowWaitSummary key={wait.invocationId} wait={wait} theme={waitTheme}
                                actionLabel={t('workflows.run.review')} onOpen={() => props.onOpenRun(run.id, wait.invocationId)} />)}
                            bottomElementInset="text"
                            bottomElementOutsidePressable
                        />
                    </React.Fragment>
                );
            })}
        </ItemGroup>
    );
}
