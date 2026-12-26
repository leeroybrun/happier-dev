import React from 'react';
import { View, type TextStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { readBundledAgentPresentation } from '@happier-dev/agents/presentation';
import { normalizeAgentCatalogId } from '@/agents/backendCatalog/agentCatalogProjection';
import { getResolvedBackendCatalogEntries } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { useDaemonMergedProjectionSummary } from '@/agents/backendCatalog/useDaemonMergedProjectionInputs';
import { useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useSessionMachineId, useSessionServerId } from '@/sync/store/hooks';
import { useAcpCatalogDataForServer } from '@/sync/store/useAcpCatalog';
import type { PlanOutputV1 } from '@happier-dev/protocol/messages/structured/planOutputV1';
import { useAdoptStructuredPlanTasks } from '@/components/sessions/plans/useAdoptStructuredPlanTasks';
import { useOptionalSessionTranscriptSource } from '@/components/sessions/transcript/source/SessionTranscriptSourceContext';
import {
    ExecutionRunResultLayout,
    type ExecutionRunResultPresentation,
} from '@/components/sessions/runs/ExecutionRunResultLayout';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Text } from '@/components/ui/text/Text';
import { MarkdownView } from '@/components/markdown/MarkdownView';
import { StructuredFindText, useStructuredFindState, type StructuredFindTextBlock } from '@/components/sessions/transcript/structured/structuredFindText';
import { Typography } from '@/constants/Typography';
import { sync } from '@/sync/sync';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';

function buildRecommendedBackend(title: string | null) {
    return title ? {
        label: { id: 'structured-plan-recommendedBackend:label', text: t('session.planOutput.recommendedBackend') },
        value: { id: 'structured-plan-recommendedBackend:value', text: title },
    } : null;
}

function PlanRecommendedBackend({ backendId, sessionId }: Readonly<{ backendId: string; sessionId: string }>) {
    const source = useOptionalSessionTranscriptSource();
    const sourceServerId = source?.sessionId === sessionId ? source.serverId : null;
    const sessionServerId = useSessionServerId(sessionId, sourceServerId === null);
    const serverId = sourceServerId ?? sessionServerId;
    const machineId = useSessionMachineId(sessionId);
    const gate = useLayoutPresentationSignal();
    const { inputs } = useDaemonMergedProjectionSummary({ machineId, serverId, gate });
    const normalizedId = normalizeAgentCatalogId(backendId);
    const bundled = readBundledAgentPresentation(normalizedId);
    const accountCatalog = useAcpCatalogDataForServer(serverId, undefined, { enabled: bundled === null });
    const title = getResolvedBackendCatalogEntries({
        enabledAgentIds: bundled ? [normalizedId] : [],
        retainedAcpCatalogRecord: accountCatalog,
        discoveredBackendIds: inputs?.discoveredBackendIds ?? undefined,
        mergedBackendProjectionById: inputs?.mergedBackendProjectionById,
        mergedProviderProjectionById: inputs?.mergedProviderProjectionById,
    }).find(entry => entry.backendId === normalizedId || entry.backendTargetKey === backendId)?.title
        ?? bundled?.name ?? null;
    const content = buildRecommendedBackend(title);
    if (!content) return null;
    return (
        <View style={stylesheet.section}>
            <StructuredFindText blockId={content.label.id} text={content.label.text} selectable accessibilityRole="header" style={stylesheet.sectionTitle} />
            <StructuredFindText blockId={content.value.id} text={content.value.text} selectable style={stylesheet.sectionItem} />
        </View>
    );
}

function buildPlanOutputContent(payload: PlanOutputV1, options: Readonly<{
    canSendMessages?: boolean;
    presentation?: ExecutionRunResultPresentation;
}>) {
    const block = (id: string, text: string) => ({ id: `structured-plan-${id}`, text });
    const prose = (id: string, text: string) => ({ ...block(id, text), format: 'markdown' as const });
    const risks = payload.risks ?? [];
    const milestones = payload.milestones ?? [];
    return {
        header: options.presentation === 'page' ? null : block('header', t('session.planOutput.title')),
        summary: prose('summary', payload.summary),
        sections: (payload.sections ?? []).slice(0, 10).map((section, sectionIndex) => ({
            key: section.title,
            title: block(`section:${sectionIndex}:title`, section.title),
            items: section.items.slice(0, 12).map((text, index) => prose(`section:${sectionIndex}:item:${index}`, text)),
        })),
        risks: risks.length > 0 ? {
            label: block('risks:label', t('session.planOutput.risks')),
            items: risks.slice(0, 12).map((text, index) => prose(`risk:${index}`, text)),
        } : null,
        milestones: milestones.length > 0 ? {
            label: block('milestones:label', t('session.planOutput.milestones')),
            items: milestones.slice(0, 12).map((milestone, index) => ({
                title: block(`milestone:${index}:title`, milestone.title),
                details: milestone.details ? prose(`milestone:${index}:details`, milestone.details) : null,
            })),
        } : null,
        tasks: (payload.tasks ?? []).map(task => ({
            title: block(`task:${task.id}:title`, task.title),
            details: task.details ? prose(`task:${task.id}:details`, task.details) : null,
        })),
        adopt: options.canSendMessages === true ? block('adopt', t('session.planOutput.adoptPlan')) : null,
    };
}

/** Find shares displayed semantic fields and slice limits; host action labels stay outside its corpus. */
export function projectPlanOutputFindText(payload: PlanOutputV1, options: Readonly<{
    canSendMessages?: boolean;
    presentation?: ExecutionRunResultPresentation;
}> = {}): readonly StructuredFindTextBlock[] {
    const content = buildPlanOutputContent(payload, options);
    // Find has no Machine or Account catalog. Only a declared bundled name is available here.
    const recommendedBackend = buildRecommendedBackend(payload.recommendedBackendId
        ? readBundledAgentPresentation(normalizeAgentCatalogId(payload.recommendedBackendId))?.name ?? null
        : null);
    return [
        ...(content.header ? [content.header] : []),
        content.summary,
        ...content.sections.flatMap((section) => [section.title, ...section.items]),
        ...(recommendedBackend ? [recommendedBackend.label, recommendedBackend.value] : []),
        ...(content.risks ? [content.risks.label, ...content.risks.items] : []),
        ...(content.milestones ? [content.milestones.label, ...content.milestones.items.flatMap((milestone) => [
            milestone.title, ...(milestone.details ? [milestone.details] : []),
        ])] : []),
        ...content.tasks.flatMap(task => [task.title, ...(task.details ? [task.details] : [])]),
    ];
}

/**
 * A plan's result: its summary in words, its sections, risks and milestones, and one primary —
 * Adopt plan. The transcript shows it as a card (`message`); the Run page shows it as the page
 * itself with Adopt plan pinned at its foot (`page`, agents lab RP1).
 */
type PlanOutputMessageCardProps = Readonly<{
    payload: PlanOutputV1;
    sessionId: string;
    canSendMessages: boolean;
    presentation?: ExecutionRunResultPresentation;
    /** Page only: what closes the result's body (the Run's steps disclosure). */
    after?: React.ReactNode;
}>;

export function PlanOutputMessageCard(props: PlanOutputMessageCardProps) {
    return props.payload.tasks?.length
        ? <PlanOutputWithTaskAdoption {...props} />
        : <PlanOutputMessageCardBody {...props} />;
}

function PlanOutputWithTaskAdoption(props: PlanOutputMessageCardProps) {
    const source = useOptionalSessionTranscriptSource();
    const serverId = source?.sessionId === props.sessionId ? source.serverId : null;
    const adoptTasks = useAdoptStructuredPlanTasks(props.sessionId, serverId);
    return <PlanOutputMessageCardBody {...props} adoptTasks={adoptTasks} serverId={serverId} />;
}

function PlanOutputMessageCardBody(props: PlanOutputMessageCardProps & Readonly<{
    adoptTasks?: ReturnType<typeof useAdoptStructuredPlanTasks>;
    serverId?: string | null;
}>) {
    const styles = stylesheet;
    const [error, setError] = React.useState<string | null>(null);
    const [isSending, setIsSending] = React.useState(false);
    const canSendMessagesRef = React.useRef(props.canSendMessages === true);
    const content = buildPlanOutputContent(props.payload, props);
    const find = useStructuredFindState();
    const written = (block: StructuredFindTextBlock, textStyle: TextStyle) => <MarkdownView key={block.id} markdown={block.text}
        profile="document" textStyle={textStyle} findSourceRanges={find.ranges(block.id)} findActive={find.findActive} />;

    React.useLayoutEffect(() => {
        canSendMessagesRef.current = props.canSendMessages === true;
    }, [props.canSendMessages]);

    const handleAdopt = React.useCallback(() => {
        if (!canSendMessagesRef.current) return;
        fireAndForget((async () => {
            setError(null);
            setIsSending(true);
            try {
                const tasks = props.payload.tasks;
                const taskIds = props.adoptTasks && tasks?.length
                    ? await props.adoptTasks({ kind: 'plan_run', id: props.payload.runRef.runId }, tasks)
                    : undefined;
                const wire = {
                    kind: 'plan_output.v1',
                    runRef: props.payload.runRef,
                    summary: props.payload.summary,
                    sections: props.payload.sections,
                    risks: props.payload.risks ?? [],
                    milestones: props.payload.milestones ?? [],
                    tasks,
                    taskIds,
                    recommendedBackendId: props.payload.recommendedBackendId,
                };
                const text = `@happier/plan.adopt\n${JSON.stringify(wire)}`;
                await sync.submitMessage(props.sessionId, text, 'Adopt plan', undefined, {
                    callerSurface: 'plan_output_adopt',
                    ...(props.serverId ? { serverId: props.serverId } : {}),
                });
            } catch (e) {
                setError(e instanceof Error ? e.message : t('session.planOutput.failedToAdopt'));
            } finally {
                setIsSending(false);
            }
        })(), { tag: 'PlanOutputMessageCard.adoptPlan' });
    }, [props.adoptTasks, props.payload, props.serverId, props.sessionId]);

    return (
        <ExecutionRunResultLayout
            presentation={props.presentation ?? 'message'}
            testID="plan-output"
            after={props.after}
            footActions={content.adopt ? (
                <RoundButton
                    testID="adopt-plan-button"
                    size="small"
                    title={<StructuredFindText blockId={content.adopt.id} text={isSending ? t('session.planOutput.sending') : content.adopt.text} selectable={false} useDefaultTypography={false} />}
                    accessibilityLabel={t('session.planOutput.a11y.adoptPlan')}
                    disabled={isSending}
                    loading={isSending}
                    onPress={handleAdopt}
                />
            ) : null}
        >
            {content.header ? (
                <StructuredFindText blockId={content.header.id} text={content.header.text} selectable accessibilityRole="header" style={styles.headerText} />
            ) : null}
            {written(content.summary, styles.lead)}

            {content.sections.map((section) => (
                <View key={section.key} style={styles.section}>
                    <StructuredFindText blockId={section.title.id} text={section.title.text} selectable accessibilityRole="header" style={styles.sectionTitle} />
                    {section.items.map((item) => written(item, styles.sectionItem))}
                </View>
            ))}

            {props.payload.recommendedBackendId ? (
                <PlanRecommendedBackend backendId={props.payload.recommendedBackendId} sessionId={props.sessionId} />
            ) : null}

            {content.risks ? (
                <View style={styles.section}>
                    <StructuredFindText blockId={content.risks.label.id} text={content.risks.label.text} selectable accessibilityRole="header" style={styles.sectionTitle} />
                    {content.risks.items.map((risk) => written(risk, styles.sectionItem))}
                </View>
            ) : null}

            {content.milestones ? (
                <View style={styles.section}>
                    <StructuredFindText blockId={content.milestones.label.id} text={content.milestones.label.text} selectable accessibilityRole="header" style={styles.sectionTitle} />
                    {content.milestones.items.map((milestone) => (
                        <View key={milestone.title.id} style={styles.milestone}>
                            <StructuredFindText blockId={milestone.title.id} text={milestone.title.text} selectable style={styles.milestoneTitle} />
                            {milestone.details ? written(milestone.details, styles.sectionItem) : null}
                        </View>
                    ))}
                </View>
            ) : null}

            {content.tasks.length > 0 ? (
                <View style={styles.section}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>{t('tools.names.todoList')}</Text>
                    {content.tasks.map(task => (
                        <View key={task.title.id} style={styles.milestone}>
                            <StructuredFindText blockId={task.title.id} text={task.title.text} selectable style={styles.milestoneTitle} />
                            {task.details ? written(task.details, styles.sectionItem) : null}
                        </View>
                    ))}
                </View>
            ) : null}

            {error ? <Text selectable style={styles.errorText}>{error}</Text> : null}
        </ExecutionRunResultLayout>
    );
}

const stylesheet = StyleSheet.create((theme) => ({
    headerText: {
        color: theme.colors.text.primary,
        ...Typography.variant('heading'),
    },
    lead: {
        ...Typography.default(),
        color: theme.colors.text.primary,
        fontSize: 15,
        lineHeight: 22,
    },
    section: {
        gap: theme.space.s6,
    },
    sectionTitle: {
        color: theme.colors.text.primary,
        ...Typography.variant('label', 'semiBold'),
    },
    sectionItem: {
        color: theme.colors.text.secondary,
        ...Typography.variant('body'),
    },
    milestone: {
        gap: theme.space.s2,
    },
    milestoneTitle: {
        color: theme.colors.text.primary,
        ...Typography.variant('body', 'semiBold'),
    },
    errorText: {
        color: theme.colors.state.danger.textForeground,
        ...Typography.variant('body'),
    },
}));
