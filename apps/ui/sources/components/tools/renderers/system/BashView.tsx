import { extractShellCommand, stripShellCommandPreludeForDisplay } from '@happier-dev/protocol/activity/shellCommand';
import * as React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { ToolCall } from "@happier-dev/session-core/messages";
import { ToolSectionView } from '../../shell/presentation/ToolSectionView';
import { CommandView } from '@/components/sessions/transcript/CommandView';
import { LIVE_TOOL_OUTPUT_MAX_CHARS } from '@happier-dev/protocol/activity/liveToolOutput';
import { maybeParseJson } from '@happier-dev/protocol/activity/parseJson';
import { extractStdStreams, tailTextWithEllipsis } from "@happier-dev/session-core/tools";
import { CodeView } from '@/components/ui/media/CodeView';
import { t } from '@/text';
import type { ToolViewProps } from '../core/_registry';
import { toolTextBlock, type ToolDisplayTextProjector } from '../core/toolDisplayTextTypes';
import { ToolFindText, useToolFindState } from '../core/ToolFindText';
import { parseToolUseError } from '@/utils/errors/toolErrorParser';
import { readHatchPetProgressPresentation } from '@/components/sessions/transcript/references/transcriptHatchPetProgress';
import { HatchPetProgressCard } from './HatchPetProgressCard';

function getBashDisplay(tool: ToolCall, full: boolean) {
    const { input, result, state } = tool;
    const rawCommand = extractShellCommand(input) ?? '';
    const rawCommandTrimmed = typeof rawCommand === 'string' ? rawCommand.trim() : String(rawCommand ?? '');
    // While a person is asked, they read exactly what will run: a variable set before a command can change what it does.
    const command = tool.permission?.status === 'pending' ? rawCommandTrimmed : stripShellCommandPreludeForDisplay(rawCommandTrimmed);
    const didStripPrelude = rawCommandTrimmed.length > 0 && command !== rawCommandTrimmed;
    const cwd = input?.cwd;

    // A running command shows what it has printed so far; its result replaces that.
    const parsedStreams = state === 'unavailable' ? null
        : extractStdStreams(result) ?? (state === 'running' ? extractStdStreams(input?._acp) : null);
    let unparsedOutput: string | null = null;
    let error: string | null = null;
    
    if (result && state === 'completed') {
        const parsedMaybe = maybeParseJson(result);
        if (typeof parsedMaybe === 'string') {
            unparsedOutput = parsedMaybe;
        } else if (!parsedStreams) {
            // When providers return a structured "bash result" envelope with empty stdout/stderr,
            // don't dump the entire object into the transcript.
            const obj = parsedMaybe && typeof parsedMaybe === 'object' && !Array.isArray(parsedMaybe) ? (parsedMaybe as Record<string, unknown>) : null;
            const hasStdEnvelope =
                !!obj &&
                ('stdout' in obj || 'stderr' in obj || 'aggregated_output' in obj || 'formatted_output' in obj);
            if (!hasStdEnvelope && full) {
                unparsedOutput = JSON.stringify(parsedMaybe);
            }
        }
    } else if (state === 'error') {
        error = typeof result === 'string' ? result : parseToolUseError(result).errorMessage;
    }

    const stdout = parsedStreams?.stdout || unparsedOutput;
    const stderr = parsedStreams?.stderr || null;
    const trimmedStderr = stderr?.trim();
    return {
        command, rawCommandTrimmed, didStripPrelude,
        workingDirectory: typeof cwd === 'string' && cwd.trim() ? t('tools.bashView.cwd', { cwd }) : null,
        stdout: stdout?.trim() ? stdout : null,
        stdoutIsStream: Boolean(parsedStreams?.stdout),
        stderr: trimmedStderr && trimmedStderr !== error?.trim() ? stderr : null,
        error,
    };
}

export const projectBashDisplayText: ToolDisplayTextProjector = (tool) => {
    const display = getBashDisplay(tool, true);
    return [
        ...toolTextBlock('tool-command', display.command),
        ...toolTextBlock('tool-command-cwd', display.workingDirectory),
        ...toolTextBlock('tool-stdout', display.stdout),
        ...toolTextBlock('tool-stderr', display.stderr),
        ...toolTextBlock('tool-error', display.error),
        ...toolTextBlock('tool-command-raw', display.didStripPrelude ? display.rawCommandTrimmed : null),
        ...toolTextBlock('tool-command-raw-title', display.didStripPrelude ? t('tools.bashView.commandDiffTitle') : null),
        ...toolTextBlock('tool-command-raw-hint', display.didStripPrelude ? t('tools.bashView.commandDiffHint') : null),
    ];
};

export const BashView = React.memo<ToolViewProps>((props) => {
    const find = useToolFindState(props.messageId);
    const { state } = props.tool;
    const isFullView = props.detailLevel === 'full' || find.active;
    // A Hatch pet phase draws the skill's own checklist instead of its command (one block; older snapshots step aside).
    const hatchProgress = React.useMemo(() => isFullView ? null : readHatchPetProgressPresentation({ tool: props.tool, messages: props.messages }),
        [isFullView, props.tool, props.messages]);
    const display = getBashDisplay(props.tool, isFullView);
    // What a person read while the command ran stays after its end for as long as this row stays open.
    // The call still carries that text; its complete output is stored apart and opens in the details.
    const [readWhileRunningId, setReadWhileRunningId] = React.useState<string | undefined>(undefined);
    if (state === 'running' && readWhileRunningId !== props.tool.id) setReadWhileRunningId(props.tool.id);
    const readStreams = state !== 'running' && readWhileRunningId !== undefined && readWhileRunningId === props.tool.id && !display.stdout && !display.stderr
        && props.tool.toolOutputAvailability?.status === 'available' ? extractStdStreams(props.tool.input?._acp) : null;
    const { command, rawCommandTrimmed, didStripPrelude, workingDirectory, error } = display;
    const maxStreamingChars = isFullView ? LIVE_TOOL_OUTPUT_MAX_CHARS : 2000;
    const maxCompletedChars = 6000;
    const liveStdout = readStreams?.stdout?.trim() ? readStreams.stdout : display.stdout;
    const liveStderr = readStreams?.stderr?.trim() ? readStreams.stderr : display.stderr;
    const streamingStdout = liveStdout ? (find.active ? liveStdout : tailTextWithEllipsis(liveStdout, maxStreamingChars)) : null;
    const streamingStderr = liveStderr ? (find.active ? liveStderr : tailTextWithEllipsis(liveStderr, maxStreamingChars)) : null;
    const completedStdout =
        display.stdout ? (isFullView || !display.stdoutIsStream ? display.stdout : tailTextWithEllipsis(display.stdout, maxCompletedChars)) : null;
    const completedStderr =
        display.stderr ? (isFullView ? display.stderr : tailTextWithEllipsis(display.stderr, maxCompletedChars)) : null;

    if (hatchProgress) return hatchProgress.visible ? <HatchPetProgressCard plan={hatchProgress.plan} /> : null;
    return (
        <>
            <ToolSectionView>
                <CommandView 
                    command={command}
                    stdout={state === 'running' || readStreams ? streamingStdout : completedStdout}
                    stderr={state === 'running' || readStreams ? streamingStderr : completedStderr}
                    error={error}
                    commandFindRanges={find.ranges('tool-command')}
                    stdoutFindRanges={find.ranges('tool-stdout')}
                    stderrFindRanges={find.ranges('tool-stderr')}
                    errorFindRanges={find.ranges('tool-error')}
                    hideEmptyOutput
                    fullWidth={isFullView}
                />
                {workingDirectory ? (
                    <ToolFindText selectable style={styles.workingDirectory} text={workingDirectory} blockId="tool-command-cwd" messageId={props.messageId} />
                ) : null}
            </ToolSectionView>
            {isFullView && didStripPrelude ? (
                <ToolSectionView title={t('tools.bashView.commandDiffTitle')} titleFindRanges={find.ranges('tool-command-raw-title')} fullWidth>
                    <ToolFindText style={styles.commandDiffHint} numberOfLines={3}
                        text={t('tools.bashView.commandDiffHint')} blockId="tool-command-raw-hint" messageId={props.messageId} />
                    <CodeView code={rawCommandTrimmed} findRanges={find.ranges('tool-command-raw')} />
                </ToolSectionView>
            ) : null}
        </>
    );
});

const styles = StyleSheet.create((theme) => ({
    workingDirectory: {
        marginTop: theme.space.s8,
        marginHorizontal: theme.space.s12,
        color: theme.colors.text.secondary,
    },
    commandDiffHint: {
        marginHorizontal: theme.space.s12,
        marginBottom: theme.space.s8,
        color: theme.colors.text.secondary,
    },
}));
