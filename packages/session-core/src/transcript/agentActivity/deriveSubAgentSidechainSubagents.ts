import { compareTranscriptMessagesOldestFirst } from '../../messages/index.js';
import { readToolCallStartedAtMs, readToolCallFinishedAtMs, readToolCallObservedAtMs } from './toolCallActivityTimestamps.js';
import type { Message, ToolCallMessage } from '../../messages/index.js';
import { buildToolCallMessageRouteId } from '../../messages/index.js';

import type { SessionSubagent } from './subagentTypes.js';
import { NativeSubagentControlCapabilitiesV1Schema } from '@happier-dev/protocol/sessions/subagents';
import { isAsyncSubAgentLaunchToolResult, isGenericSubAgentToolName, isStoppedSubAgentToolResult, readSubAgentToolResultRecord, readSubAgentToolResultStatus, readSubAgentToolSidechainId } from '@happier-dev/protocol/tools/v2';
import { resolvePendingPermissionRouteForSubAgentTool } from './resolvePendingPermissionRouteForSubAgentTool.js';

function readNonEmptyString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function readSubAgentDisplayTitle(toolMessage: ToolCallMessage): string {
    const input = readSubAgentToolResultRecord(toolMessage.tool.input);
    return readNonEmptyString(input?.name)
        ?? readNonEmptyString(input?.label)
        ?? readNonEmptyString(input?.description)
        ?? readNonEmptyString(input?.title)
        ?? readNonEmptyString(readSubAgentToolResultRecord(toolMessage.tool.result)?.title)
        ?? readNonEmptyString(input?.prompt)
        ?? toolMessage.tool.name;
}

/**
 * The model the subagent ran on, when its result names it. Read from the result, never the launch
 * input: the input carries what was requested (an alias, or "inherit"), the result what ran.
 */
function readSubAgentResultModel(toolMessage: ToolCallMessage): string | null {
    const result = toolMessage.tool.result;
    return result && typeof result === 'object' && !Array.isArray(result)
        ? readNonEmptyString((result as Record<string, unknown>).model)
        : null;
}

/**
 * The agent's state, which is not always the launching call's state.
 *
 * The generic sub-agent tool launches ASYNCHRONOUSLY: the call returns within milliseconds carrying
 * only a launch acknowledgement (`status: 'async_launched'`), the agent then runs for as long as
 * its work takes, and its real result supersedes that acknowledgement later. Reading the
 * acknowledgement as the agent's answer drew every live sub-agent as finished seconds after it
 * started. `isAsyncSubAgentLaunchToolResult` is the shared owner of that question, so this row and
 * the agent runtime's activity headline cannot disagree about it.
 *
 * Launch acknowledgements cannot hide a failed call. Explicit interruption is cancellation,
 * including when a transport represents its terminal result as a tool error.
 */
function deriveSubAgentStatus(toolMessage: ToolCallMessage): SessionSubagent['status'] {
    if (toolMessage.tool.state === 'running') return 'running';
    if (toolMessage.tool.state === 'completed' || toolMessage.tool.state === 'error') {
        const result = toolMessage.tool.result;
        if (isStoppedSubAgentToolResult(result)) return 'cancelled';
        if (toolMessage.tool.state === 'completed') {
            if (isAsyncSubAgentLaunchToolResult(result)) return 'running';
            // Sessions from 0.2 can hold a run whose outcome was never seen.
            return readSubAgentToolResultStatus(result) === 'unknown' ? 'unknown' : 'succeeded';
        }
    }
    if (toolMessage.tool.state === 'error') return 'failed';
    return 'unknown';
}

export function deriveSubAgentSidechainSubagents(params: Readonly<{
    messages: readonly Message[];
    providerLabel?: string | null;
    excludedSidechainIds?: ReadonlySet<string>;
}>): readonly SessionSubagent[] {
    const subagents = new Map<string, { message: ToolCallMessage; subagent: SessionSubagent }>();
    const { providerLabel } = params;

    for (const message of params.messages) {
        if (!message || message.kind !== 'tool-call') continue;
        const toolMessage = message as ToolCallMessage;
        if (!isGenericSubAgentToolName(toolMessage.tool?.name ?? '')) continue;

        const sidechainId = readSubAgentToolSidechainId(toolMessage.tool, toolMessage.tool.name);
        if (!sidechainId) continue;
        if (params.excludedSidechainIds?.has(sidechainId)) continue;

        const id = `subagent_sidechain:${sidechainId}`;
        const previous = subagents.get(id);
        if (previous && compareTranscriptMessagesOldestFirst(previous.message, toolMessage) >= 0) continue;

        const toolId = typeof toolMessage.tool.id === 'string' ? toolMessage.tool.id.trim() : '';
        const defaultToolMessageRouteId = buildToolCallMessageRouteId({
            toolId: toolId || null,
            fallbackMessageId: toolMessage.id,
        });
        const toolMessageRouteId = resolvePendingPermissionRouteForSubAgentTool({
            messages: params.messages,
            toolMessage,
        }) ?? defaultToolMessageRouteId;
        const startedAtMs = readToolCallStartedAtMs(toolMessage);
        const updatedAtMs = readToolCallObservedAtMs(toolMessage);
        const finishedAtMs = readToolCallFinishedAtMs(toolMessage);
        const model = toolMessage.tool.subagentModelId ?? readSubAgentResultModel(toolMessage);
        const status = deriveSubAgentStatus(toolMessage);
        const control = toolId && status === 'running'
            ? NativeSubagentControlCapabilitiesV1Schema.safeParse(
                readSubAgentToolResultRecord(toolMessage.tool.result)?.nativeChildControl
                    ?? readSubAgentToolResultRecord(toolMessage.tool.input)?.nativeChildControl,
            )
            : null;
        const stopToolId = control?.success && control.data.stop ? (control.data.toolId ?? toolId) : null;
        subagents.set(id, { message: toolMessage, subagent: {
            id,
            kind: 'subagent_sidechain',
            status,
            display: {
                title: readSubAgentDisplayTitle(toolMessage),
                ...(model ? { subtitle: model } : {}),
                ...(providerLabel ? { providerLabel } : {}),
            },
            transcript: {
                sidechainId,
                toolMessageRouteId: toolMessageRouteId ?? toolMessage.id,
                ...(toolId ? { toolId } : {}),
                ...(stopToolId ? { nativeControlToolId: stopToolId } : {}),
            },
            recipient: null,
            capabilities: {
                canOpen: true,
                canSend: false,
                canStop: stopToolId !== null,
                canLaunchChild: false,
                canDelete: false,
                canOpenAdvancedRun: false,
            },
            timestamps: {
                ...(startedAtMs !== null ? { startedAtMs } : {}),
                ...(updatedAtMs !== null ? { updatedAtMs } : {}),
                ...(finishedAtMs !== null ? { finishedAtMs } : {}),
            },
        } });
    }

    return Array.from(subagents.values(), (entry) => entry.subagent);
}
