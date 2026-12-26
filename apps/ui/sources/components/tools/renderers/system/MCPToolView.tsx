import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { glassContentFill } from '@/components/ui/glass/glassSurfacePaint';
import type { ToolViewProps } from '../core/_registry';
import { ToolSectionView } from '../../shell/presentation/ToolSectionView';
import { CodeView } from '@/components/ui/media/CodeView';
import { maybeParseJson } from '@happier-dev/protocol/activity/parseJson';
import { Text } from '@/components/ui/text/Text';
import { t } from '@/text';
import { toolTextBlock, type ToolDisplayTextProjector } from '../core/toolDisplayTextTypes';
import { ToolFindText, useToolFindState } from '../core/ToolFindText';
import { readTranscriptProjectCommandCall } from '@/components/sessions/transcript/references/transcriptProjectCommandReference';
import { ProjectCommandToolBody } from './ProjectCommandToolBody';
import { readTranscriptMachineResourcesCall } from '@/components/sessions/transcript/references/transcriptMachineResourcesReference';
import { MachineResourcesToolBody } from './MachineResourcesToolBody';
import { readSessionSectionMoveFact, SessionSectionMoveResult } from './SessionSectionMoveResult';
import { Typography } from '@/constants/Typography';
import { resolveToolActionFailure, type ToolActionFailurePresentation } from '@/components/tools/shell/presentation/resolveToolActionFailure';
import { TechnicalDetailsDisclosure } from '@/components/ui/lists/TechnicalDetailsDisclosure';
import { useThemeActionCardPresentation } from '@/components/sessions/transcript/references/transcriptThemeAction';
import { ThemeActionResult } from './ThemeActionResult';
import { formatMCPTitle, formatMCPToolSubtitle, formatMCPSubtitle } from './mcpToolTitle';

export { formatMCPTitle, formatMCPToolSubtitle, formatMCPSubtitle };

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as UnknownRecord;
}

function truncate(text: string, maxChars: number): string {
    if (text.length <= maxChars) return text;
    return text.slice(0, Math.max(0, maxChars - 1)) + '…';
}

function getResultText(result: unknown): string | null {
    const parsed = maybeParseJson(result);
    const obj = asRecord(parsed);
    if (!obj) return typeof parsed === 'string' ? parsed : null;
    const content = typeof obj.content === 'string' ? obj.content : Array.isArray(obj.content)
        ? obj.content.map((block) => asRecord(block)?.text).filter((text): text is string => typeof text === 'string').join('\n')
        : null;
    const candidates = [obj.text, obj.message, obj.result, obj.output, content, obj.stdout];
    for (const c of candidates) {
        if (typeof c === 'string' && c.trim()) return c;
    }
    return null;
}

function getMCPDisplay(tool: ToolViewProps['tool']) {
    return {
        title: formatMCPTitle(tool.name, undefined, tool.input),
        subtitle: formatMCPToolSubtitle(tool.name, tool.input),
        input: JSON.stringify(maybeParseJson(tool.input), null, 2) ?? '',
        output: JSON.stringify(maybeParseJson(tool.result), null, 2) ?? '',
        resultText: getResultText(tool.result),
    };
}

export const projectMCPDisplayText: ToolDisplayTextProjector = (tool) => {
    const display = getMCPDisplay(tool);
    return [
        ...toolTextBlock('tool-body-title', display.title),
        ...toolTextBlock('tool-body-subtitle', display.subtitle),
        ...toolTextBlock('tool-input-label', t('toolView.input')),
        ...toolTextBlock('tool-input', display.input),
        ...toolTextBlock('tool-output-preview', tool.state === 'completed' ? display.resultText : null),
        ...toolTextBlock('tool-output-label', tool.state === 'completed' && tool.result != null ? t('toolView.output') : null),
        ...toolTextBlock('tool-output', tool.state === 'completed' && tool.result != null ? display.output : null),
    ];
};

/**
 * A refused or failed Action call, through the one failure presenter: one sentence (unless the header already says
 * the cause in words), then its typed code under Technical details. The raw payload is never the explanation.
 */
function ActionFailureDetail({ failure }: Readonly<{ failure: ToolActionFailurePresentation }>) {
    const fallback = failure.outcome === 'refused'
        ? t('toolView.actionOutcome.refusedReason') : t('toolView.actionOutcome.failedReason');
    const sentence = failure.summary ? null : fallback;
    const lines = [
        { key: 'code', label: t('workflows.run.technical.failureCode'), value: failure.code },
        ...(failure.cause ? [{ key: 'cause', label: t('approvals.failureTechnicalLabels.causeCode'), value: failure.cause }] : []),
    ];
    return (
        <>
            {sentence ? <Text testID="mcp-tool-action-failure" style={styles.failureSentence}>{sentence}</Text> : null}
            <TechnicalDetailsDisclosure testID="mcp-tool-action-failure-details" title={t('approvals.technicalDetails')} lines={lines} />
        </>
    );
}

function renderMCPToolSummary(tool: ToolViewProps['tool']) {
    const failure = resolveToolActionFailure(tool);
    const resultText = tool.state === 'completed' ? getResultText(tool.result) : null;
    const outcome = failure ? <ActionFailureDetail failure={failure} />
        : resultText ? <CodeView code={truncate(resultText, 800)} /> : null;
    return outcome ? (
        <ToolSectionView>
            <View style={styles.container}>{outcome}</View>
        </ToolSectionView>
    ) : null;
}

export const MCPToolView = React.memo<ToolViewProps>(({ tool, detailLevel, messageId, serverId, sessionId, messages }) => {
    const find = useToolFindState(messageId);
    const showSummary = detailLevel === 'summary' && !find.active;
    const theme = useThemeActionCardPresentation(showSummary, tool, messages, messageId, sessionId);
    const summary = React.useMemo(() => showSummary ? renderMCPToolSummary(tool) : null, [showSummary, tool]);
    if (detailLevel === 'title') return null;

    if (showSummary) {
        // An acknowledged section move reads as what happened, with its Undo on the header (lab `clsections:agent`).
        const sectionMove = readSessionSectionMoveFact(tool);
        if (sectionMove) return <SessionSectionMoveResult fact={sectionMove} serverId={serverId} />;
        if (theme) return theme.visible ? <ThemeActionResult presentation={theme} fallback={summary} /> : null;
        const projectCommandCall = readTranscriptProjectCommandCall(tool);
        const machineResourcesCall = projectCommandCall ? null : readTranscriptMachineResourcesCall(tool);
        // An agent's finite Project command shows its run's output, not the acknowledgement JSON.
        if (machineResourcesCall) return <MachineResourcesToolBody call={machineResourcesCall} serverId={serverId} />;
        return projectCommandCall
            ? <ProjectCommandToolBody tool={tool} call={projectCommandCall} serverId={serverId} fallback={summary} />
            : summary;
    }

    // Full view: show raw-ish input + output (ToolFullView already provides debug toggles).
    const { title, subtitle, resultText, input, output } = getMCPDisplay(tool);
    return (
        <ToolSectionView fullWidth>
            <View style={styles.container}>
                <ToolFindText style={styles.title} numberOfLines={2} text={title} blockId="tool-body-title" messageId={messageId} />
                {subtitle ? (
                    <ToolFindText style={styles.subtitle} numberOfLines={3} text={subtitle} blockId="tool-body-subtitle" messageId={messageId} />
                ) : null}
                <View style={styles.section}>
                    <ToolFindText style={styles.sectionTitle} text={t('toolView.input')} blockId="tool-input-label" messageId={messageId} />
                    <CodeView code={input} findRanges={find.ranges('tool-input')} />
                </View>
                {tool.state === 'completed' && tool.result != null ? (
                    <View style={styles.section}>
                        <ToolFindText style={styles.sectionTitle} text={t('toolView.output')} blockId="tool-output-label" messageId={messageId} />
                        {find.active && resultText ? <CodeView code={resultText} findRanges={find.ranges('tool-output-preview')} /> : null}
                        <CodeView code={output} findRanges={find.ranges('tool-output')} />
                    </View>
                ) : null}
            </View>
        </ToolSectionView>
    );
});

const styles = StyleSheet.create((theme) => ({
    container: {
        padding: theme.space.s12,
        borderRadius: 8,
        backgroundColor: glassContentFill(theme.colors.surface.inset, theme.colors, { nested: true }),
        gap: theme.space.s10,
    },
    title: {
        fontSize: 12,
        color: theme.colors.text.secondary,
        fontFamily: 'Menlo',
    },
    subtitle: {
        fontSize: 12,
        color: theme.colors.text.secondary,
        fontFamily: 'Menlo',
    },
    section: {
        gap: theme.space.s6,
    },
    failureSentence: {
        color: theme.colors.text.secondary,
        ...Typography.variant('meta'),
    },
    sectionTitle: {
        fontSize: 12,
        color: theme.colors.text.secondary,
        fontFamily: 'Menlo',
    },
}));
