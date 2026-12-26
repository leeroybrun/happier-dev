import {
    query as agentSdkQuery,
    AbortError as AgentSdkAbortError,
    type CanUseTool,
    type Query as AgentSdkQueryType,
    type SpawnOptions as AgentSdkSpawnOptions,
    type SpawnedProcess as AgentSdkSpawnedProcess,
} from '@anthropic-ai/claude-agent-sdk';
import { redactBugReportSensitiveText } from '@happier-dev/protocol';

import { configuration } from '@/configuration';
import { parseSpecialCommand } from '@/cli/parsers/specialCommands';
import { logger } from '@/ui/logger';
import { PushableAsyncIterable } from '@/utils/PushableAsyncIterable';
import { recordToolTraceEvent } from '@/agent/tools/trace/toolTrace';

import type { EnhancedMode } from '@/backends/claude/loop';
import { keepClaudeAutoMode, mapToClaudeMode, readClaudeSetModeUpdate, resolveClaudeSdkPermissionModeFromEnhancedMode, shouldAllowClaudePermissionBypass } from '@/backends/claude/utils/permissionMode';
import { resolveClaudeSettingSources } from '@/backends/claude/utils/resolveClaudeSettingSources';
import type { ClaudeRemotePermissionOptions } from '@/backends/claude/utils/permissionHandler';
import { getDefaultClaudeCodePathForAgentSdk } from '@/backends/claude/sdk/utils';
import { normalizeAvailableCommands } from '@/agent/acp/commands/publishSlashCommands';
import type { SessionHookData } from '@/backends/claude/utils/startHookServer';
import { resolveClaudeSessionTranscriptPath } from '@/backends/claude/utils/claudeCheckSession';
import { getClaudeRemoteSystemPrompt } from '@/backends/claude/utils/remoteSystemPrompt';
import { parseClaudeSdkFlagOverridesFromArgs } from '@/backends/claude/remote/sdkFlagOverrides';
import { resolveClaudeRemoteSessionStartPlan } from '@/backends/claude/remote/sessionStartPlan';
import { resolveClaudeConfigDirOverride } from '@/backends/claude/utils/resolveClaudeConfigDirOverride';
import { resolveClaudeSessionEnvOverlay } from '@/backends/claude/spawn/resolveClaudeSessionEnvOverlay';
import { buildClaudeSubprocessEnv } from '@/backends/claude/spawn/buildClaudeSubprocessEnv';
import { logClaudeRuntimeAuthEnvDiagnostic } from '@/backends/claude/spawn/logClaudeRuntimeAuthEnvDiagnostic';
import { isCompactHookLocalCommandStdout } from '@/backends/claude/utils/isCompactHookLocalCommandStdout';
import { normalizeClaudeToolUseNamesInSdkMessage } from '@/backends/claude/utils/normalizeClaudeToolUseNames';
import { tryMergeUserMcpConfigArgsIntoHappierMcp } from '@/backends/claude/utils/mcpConfigMerge';
import { ensureClaudeJsRuntimeExecutable } from '@/backends/claude/utils/ensureClaudeJsRuntimeExecutable';
import {
    resolveModeEffortLevelsForModel,
    resolveClaudeEffortForModel,
    resolveClaudeUltracodeForModel,
} from '@/backends/claude/utils/claudeEffort';
import { withCurrentHappierSessionId } from '@/agent/runtime/session/currentSessionIdEnv';
import { resolveClaudeLaunchSettingsOverlayArg } from '@/backends/claude/utils/resolveClaudeLaunchSettingsOverlay';

import type { SDKMessage, SDKSystemMessage, SDKUserMessage } from '@/backends/claude/sdk';
import { readClaudeMainChainAssistantModelId } from '../sessionModels/readClaudeMainChainAssistantModelId';
import { ClaudeNativeProviderExitUnverifiedError, type PermissionResult } from '@/backends/claude/sdk/types';
import type { JsRuntime } from '@/backends/claude/runClaude';
import { createSubprocessStderrAppender, resolveSubprocessArtifactsDir } from '@/agent/runtime/subprocessArtifacts';
import { join } from 'node:path';
import { ChildProcess, spawn } from 'node:child_process';
import { killProcessTree } from '@/agent/runtime/process/killProcessTree';
import { createEventShapeLoggerForLog } from '@/diagnostics/eventShapeForLog';
import { readTailTextFile } from '@/utils/fs/readTailTextFile';
import { observeClaudeSdkProcess } from './agentSdk/observeClaudeSdkProcess';
import { buildClaudeAgentSdkHooks } from './agentSdk/buildClaudeAgentSdkHooks';
import {
    normalizeClaudeProviderTaskEvent,
    readClaudeSessionHookProviderTaskActivity,
} from '@/backends/claude/providerActivity/createClaudeProviderActivityLedger';
import type { createClaudeProviderRuntimeActivityAdapter } from '@/backends/claude/providerActivity/createClaudeProviderRuntimeActivityAdapter';
import {
    handleClaudeRuntimeActivityLoss,
    createClaudeRuntimeActivityEvidence,
    isReplaySdkMessage,
    publishClaudeProviderTaskRuntimeActivity,
    reconcileClaudeRuntimeActivity,
    type ClaudeRuntimeActivityEvidence,
} from './runtimeActivityEvidence';
import { ResolvedMentionContextTooLargeError } from '@/agent/runtime/prompt/resolveProviderPromptForDispatch';
import type { PendingInputSelection } from '@/agent/runtime/sessionInput/types';
import type { ClaudeRemoteProviderInput } from './providerPromptAcceptance';
import { isClaudeRequestInterruptedMessage, isClaudeRequestInterruptedText } from '../utils/readClaudeUserMessageText';
import { repairClaudeTranscriptAfterInterrupt } from './agentSdk/repairClaudeTranscriptAfterInterrupt';
import { readNonBlankOpaqueIdentifier } from '@/utils/opaqueIdentifiers';
import { parseCheckpointsCommand, parseRewindCommand } from './agentSdk/claudeAgentSdkSlashCommands';
import { completeClaudeRemoteClear } from './localCommands';
import { readClaudeSdkResultFailure, readClaudeSdkResultText } from './resultTurnBoundary';
import {
    mapClaudeRateLimitEventToQuotaEvidence,
    mapClaudeProviderFailureToUsageDetails,
    type NormalizedProviderUsageLimitDetailsV1,
} from '../connectedServices/mapClaudeRateLimitEventToUsageDetails';
import { classifyClaudeConnectedServiceRuntimeAuthFailure } from '../connectedServices/classifyClaudeConnectedServiceRuntimeAuthFailure';
import { resolveClaudeRuntimeAuthRetryDecision } from '../connectedServices/claudeRuntimeAuthRetryDecision';
import {
    buildClaudeTodoWriteWorkState,
    createClaudeTaskToolWorkStateTracker,
} from '@/backends/claude/workState/claudeWorkState';
import {
    buildClaudeCompactBoundaryEventIdentity,
    buildClaudeCompactionCompletedEvent,
    buildClaudeCompactionLifecycleId,
    buildClaudeCompactionStartedEvent,
    type ClaudeCompletionEvent,
} from '../contextCompactionEvents';
import {
    extractTextStartFromStreamEvent,
    extractTextDeltaFromStreamEvent,
    extractThinkingStartFromStreamEvent,
    extractThinkingDeltaFromStreamEvent,
    extractToolResultStartFromStreamEvent,
    extractToolUseInputJsonDeltaFromStreamEvent,
    extractToolUseStartFromStreamEvent,
    isContentBlockStopStreamEvent,
    isMessageStopStreamEvent,
    messageContainsToolResultForToolUseId,
    messageContainsToolUseId,
    recordSeenToolBlocks,
    stripSeenToolBlocksFromMessage,
} from './agentSdk/streamEventToolBlocks';
import type { StreamedTranscriptFlushSummary, StreamedTranscriptWriter } from '@/api/session/streamedTranscriptWriter';
import type { SessionWorkStateV1 } from '@/session/workState/sessionWorkStateMetadata';
import {
    createClaudeRemotePromptSettlementTracker,
    type ClaudeRemoteProviderAcceptedPrompt,
    type ClaudeRemoteProviderPromptAcceptedHandler,
    type ClaudeRemoteProviderPromptTransportFailureHandler,
} from './providerPromptAcceptance';
import type { ClaudeSubscriptionAuthTokensRefreshSelection } from '../connectedServices/claudeSubscriptionAuthTokensRefreshBridgeContract';
import {
    createClaudeSubscriptionAccessTokenRefreshCallback,
} from '../connectedServices/claudeSubscriptionAccessTokenRefresh';
import { resolveWindowsCommandInvocation } from '@happier-dev/cli-common/process';
import type { ClaudeEffectiveModelObservation } from '../sessionModels/effectiveModelUpdate';
import { isLivePrimaryClaudeProviderHook, isLivePrimaryClaudeProviderMessage, isSidechainSessionHook } from '../utils/sessionHookAttribution';

type AgentSdkQueryFactory = (params: {
    prompt: string | AsyncIterable<SDKUserMessage>;
    options?: Record<string, unknown>;
}) => AgentSdkQueryType;

function argsContainMcpConfigFlag(args?: string[] | null): boolean {
    const input = args ?? [];
    for (const arg of input) {
        if (arg === '--mcp-config') return true;
        if (typeof arg === 'string' && arg.startsWith('--mcp-config=')) return true;
    }
    return false;
}

function isRecordObject(value: unknown): value is Readonly<Record<string, unknown>> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isClaudeSdkInterruptResultText(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const text = value.trim();
    return isClaudeRequestInterruptedText(text)
        || isClaudeRequestInterruptedText(`[${text}]`)
        || (text === 'Interrupted by user');
}

function isLiveOwnedRootAssistantToolUseMessage(
    rawMessage: unknown,
    emittedMessage: unknown,
    isOwnedSessionId: (sessionId: string) => boolean,
): boolean {
    if (!isRecordObject(rawMessage) || !isRecordObject(emittedMessage)) return false;
    if (emittedMessage.type !== 'assistant') return false;
    if (isReplaySdkMessage(rawMessage)) return false;
    if (rawMessage.parent_tool_use_id !== null) return false;
    const sessionId = typeof rawMessage.session_id === 'string' ? rawMessage.session_id.trim() : '';
    if (!sessionId || !isOwnedSessionId(sessionId)) return false;
    const payload = isRecordObject(emittedMessage.message) ? emittedMessage.message : null;
    const content = payload && Array.isArray(payload.content) ? payload.content : null;
    if (!content) return false;
    return content.some((block) => isRecordObject(block) && block.type === 'tool_use');
}

export async function claudeRemoteAgentSdk(opts: {
            // Fixed parameters
            sessionId: string | null;
            happySessionId?: string | null;
            transcriptPath: string | null;
            path: string;
            claudeArgs?: string[];
            hookSettingsPath?: string;
        claudeExecutablePath?: string;
        /**
         * Optional anchor UUID for resuming a session at a specific assistant message.
         * Only applied when `resume` is set (i.e. we are resuming a prior session).
         */
        resumeSessionAt?: string | null;
    /**
     * Optional MCP servers to inject into the Claude Agent SDK invocation (e.g. Happier MCP).
     * This should be additive with the user's config (no strict MCP unless explicitly requested).
     */
    happierMcpServers?: Record<string, unknown>;
    signal?: AbortSignal;
    canCallTool: (
        toolName: string,
        input: unknown,
        mode: EnhancedMode,
        options: ClaudeRemotePermissionOptions,
    ) => Promise<PermissionResult>;
    /** JavaScript runtime to use for spawning Claude Code (default: 'node') */
    jsRuntime?: JsRuntime;

    // Dynamic parameters
    nextMessage: (selection?: PendingInputSelection) => Promise<ClaudeRemoteProviderInput | null>;
    onReady: (outcome?: 'interrupted') => void | Promise<void>;
    onSubagentFlush?: () => void | Promise<void>;
    isAborted: (toolCallId: string) => boolean;

    // Callbacks
    onSessionFound: (id: string, data?: SessionHookData) => void;
    /** Authenticated SDK hooks share the existing workflow observation channel without transcript output. */
    onSessionHook?: (data: SessionHookData) => void;
    onThinkingChange?: (thinking: boolean) => void;
    onProviderTurnFailed?: (error: Error) => void | Promise<void>;
    /** Capture request-scoped evidence at submission, never while reading queued input ahead. */
    onBeforeProviderPrompt?: () => void | Promise<void>;
    onProviderPromptStarted?: (promptMode?: EnhancedMode) => void | Promise<void>;
    onMessage: (message: SDKMessage) => void;
    /** Live provider ingress, before transcript filtering or buffering. */
    onProviderEvent?: () => void;
    /** Explicit query launch controls acknowledged by the provider's successful init. */
    onEffectiveModel?: (facts: ClaudeEffectiveModelObservation) => void;
    /** Correlation supplied by the workflow owner after onMessage has observed the same SDK fact. */
    isWorkflowProviderTaskId?: (taskId: string) => boolean;
    streamedTranscriptWriter?: StreamedTranscriptWriter | null;
    onCompletionEvent?: (event: ClaudeCompletionEvent) => void;
    onSessionReset?: () => void;
    setUserMessageSender?: (sender: ((message: SDKUserMessage) => void) | null) => void;
    onPromptAcceptedByProvider?: ClaudeRemoteProviderPromptAcceptedHandler | null;
    onHostPromptSubmitted?: ((uuid: string) => void) | null;
    onPromptTransportFailure?: ClaudeRemoteProviderPromptTransportFailureHandler | null;
    /** Exact availability of the SDK streaming-input boundary for the active foreground turn. */
    onInFlightSteerAvailabilityChange?: ((available: boolean) => void) | null;
    /**
     * Registers a best-effort interrupt handler that can stop the current turn without
     * terminating the underlying Claude Code subprocess.
     *
     * Used by the remote launcher to implement UI "Abort" without losing context.
     */
    setTurnInterrupt?: ((handler: (() => Promise<void>) | null) => void) | null;
    /** Shares the launcher's canonical metadata updates with the current streaming query. */
    setPermissionModeApplier?: ((apply: ((permissionMode: EnhancedMode['permissionMode']) => Promise<void>) | null) => void | Promise<void>) | null;
    onCheckpointCaptured?: (checkpointId: string) => void;
    onCapabilities?: (caps: { slashCommands?: string[]; slashCommandDetails?: Array<{ command: string; description?: string }>; models?: unknown[] }) => void;
    onWorkStateSnapshot?: (snapshot: SessionWorkStateV1) => void | Promise<void>;
    onRateLimitEvent?: (
        details: NormalizedProviderUsageLimitDetailsV1,
    ) => void | Promise<void>;
    /** Every quota window reported by one rate-limit event; they form one quota snapshot. */
    onQuotaEvidence?: (windows: readonly NormalizedProviderUsageLimitDetailsV1[]) => void | Promise<void>;
    onRuntimeAuthFailureEvent?: (error: unknown) => void | Promise<void>;
    runtimeActivityAdapter?: ReturnType<typeof createClaudeProviderRuntimeActivityAdapter> | null;
    providerRuntimeActivityEvidence?: ClaudeRuntimeActivityEvidence | null;
    claudeSubscriptionAccessTokenRefreshSelection?: ClaudeSubscriptionAuthTokensRefreshSelection | null;
    onWorkflowActivityObserverReady?: (() => void) | null;

    // Test seam
    createQuery?: AgentSdkQueryFactory;
    spawnClaudeCodeProcess?: ((options: AgentSdkSpawnOptions) => AgentSdkSpawnedProcess) | null;
}): Promise<void> {
    const recordTraceMarker = (params: { kind: string; payload: Record<string, unknown> }) => {
	        recordToolTraceEvent({
	            direction: 'outbound',
	            sessionId: opts.sessionId ?? 'unknown',
	            protocol: 'claude',
	            provider: 'claude',
	            kind: params.kind,
	            payload: params.payload,
	        });
	    };

	    const claudeConfigDir = resolveClaudeConfigDirOverride(process.env);
	    const { startFrom, shouldContinue } = resolveClaudeRemoteSessionStartPlan({
	        sessionId: opts.sessionId,
	        transcriptPath: opts.transcriptPath,
	        path: opts.path,
	        claudeConfigDir,
	        claudeArgs: opts.claudeArgs,
	    }, {
	        logPrefix: 'claudeRemoteAgentSdk',
	    });

    let compactionSequence = 0;
    let activeCompactionLifecycleId: string | null = null;
    const nextCompactionLifecycleId = (sessionId?: string | null) => buildClaudeCompactionLifecycleId({
        sessionId: sessionId ?? opts.sessionId ?? startFrom,
        sequence: ++compactionSequence,
    });
    const emitManualCompactionStarted = () => {
        const lifecycleId = nextCompactionLifecycleId();
        activeCompactionLifecycleId = lifecycleId;
        opts.onCompletionEvent?.(buildClaudeCompactionStartedEvent({ lifecycleId }));
    };
    const publishWorkStateSnapshot = (snapshot: SessionWorkStateV1) => {
        const ownedSourceFamilies = (snapshot as { ownedSourceFamilies?: unknown }).ownedSourceFamilies;
        const hasOwnedSourceFamilies = Array.isArray(ownedSourceFamilies) && ownedSourceFamilies.length > 0;
        if (!opts.onWorkStateSnapshot || (snapshot.items.length === 0 && !hasOwnedSourceFamilies)) return;
        void Promise.resolve(opts.onWorkStateSnapshot(snapshot)).catch((error) => {
            logger.debug('[claudeRemoteAgentSdk] Failed publishing work-state snapshot (non-fatal)', error);
        });
    };

    const isTodoProjectionToolName = (value: unknown): boolean => {
        if (typeof value !== 'string') return false;
        const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, '');
        return normalized === 'todowrite';
    };

    const taskToolWorkStateTracker = createClaudeTaskToolWorkStateTracker({
        backendId: 'claude',
        agentId: 'claude',
    });

    const publishTodoWriteWorkStateFromMessage = (message: SDKMessage) => {
        if (!message || typeof message !== 'object') return;
        const content = (message as any)?.message?.content;
        if (!Array.isArray(content)) return;
        for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            if ((block as any).type !== 'tool_use') continue;
            if (!isTodoProjectionToolName((block as any).name)) continue;
            publishWorkStateSnapshot(buildClaudeTodoWriteWorkState({
                backendId: 'claude',
                agentId: 'claude',
                updatedAt: Date.now(),
                input: (block as any).input,
            }));
        }
    };

    const publishTaskToolWorkStateFromMessage = (message: SDKMessage) => {
        const snapshot = taskToolWorkStateTracker.applyMessage(message, Date.now());
        if (snapshot) publishWorkStateSnapshot(snapshot);
    };
    const emitCompactionCompleted = (params?: Readonly<{
        providerSessionId?: string | null;
        trigger?: 'manual' | 'auto' | 'threshold' | 'overflow' | 'unknown';
        tokenCountBefore?: number;
        tokenCountSource?: string;
    }>) => {
        const lifecycleId = activeCompactionLifecycleId ?? nextCompactionLifecycleId(params?.providerSessionId);
        activeCompactionLifecycleId = null;
        opts.onCompletionEvent?.(buildClaudeCompactionCompletedEvent({
            lifecycleId,
            source: 'provider-event',
            trigger: params?.trigger ?? 'manual',
            ...(params?.providerSessionId ? { providerSessionId: params.providerSessionId } : {}),
            ...(typeof params?.tokenCountBefore === 'number' ? { tokenCountBefore: params.tokenCountBefore } : {}),
            ...(params?.tokenCountSource ? { tokenCountSource: params.tokenCountSource } : {}),
        }));
    };
    const readCompactBoundaryMetadata = (system: Record<string, unknown>) => {
        const metadata = system.compact_metadata;
        const record = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
            ? metadata as Record<string, unknown>
            : {};
        const rawTrigger = record.trigger;
        const trigger: 'manual' | 'auto' | 'threshold' | 'overflow' | 'unknown' | undefined =
            rawTrigger === 'manual' ||
                rawTrigger === 'auto' ||
                rawTrigger === 'threshold' ||
                rawTrigger === 'overflow' ||
                rawTrigger === 'unknown'
                ? rawTrigger
                : undefined;
        const rawPreTokens = record.pre_tokens;
        const tokenCountBefore = typeof rawPreTokens === 'number' && Number.isFinite(rawPreTokens)
            ? rawPreTokens
            : undefined;
        return {
            ...(trigger ? { trigger } : {}),
            ...(typeof tokenCountBefore === 'number'
                ? { tokenCountBefore, tokenCountSource: 'claude-compact-metadata.pre_tokens' }
                : {}),
        };
    };
    const readCompactBoundaryEventIdentity = (system: Record<string, unknown>) => buildClaudeCompactBoundaryEventIdentity({
        providerSessionId: typeof system.session_id === 'string' ? system.session_id : null,
        uuid: typeof system.uuid === 'string' ? system.uuid : null,
        timestamp: typeof system.timestamp === 'string' ? system.timestamp : null,
    });

    const initial = await opts.nextMessage();
    if (!initial) return;

    const promptSettlements = createClaudeRemotePromptSettlementTracker({
        onAccepted: opts.onPromptAcceptedByProvider,
        onHostPromptSubmitted: opts.onHostPromptSubmitted,
        onTransportFailure: opts.onPromptTransportFailure,
    });
    promptSettlements.track(initial);

    try {

    const specialCommand = parseSpecialCommand(initial.message);
    if (specialCommand.type === 'clear') {
        await completeClaudeRemoteClear(opts, () => promptSettlements.accept(initial));
        return;
    }

	    let isCompactCommand = false;
	    if (specialCommand.type === 'compact') {
	        logger.debug('[claudeRemoteAgentSdk] /compact command detected - will process as normal but with compaction behavior');
	        isCompactCommand = true;
	        emitManualCompactionStarted();
	    }

        let mode = initial.mode;
        let response: any;
        let runtimeFailure: { error: unknown } | null = null;
        let didSettleRuntimeActivityForCurrentTurn = false;
		    let latestClaudeSessionId: string | null =
		        typeof opts.sessionId === 'string' && opts.sessionId.trim().length > 0 ? opts.sessionId.trim() : startFrom ?? null;
		    let latestTranscriptPath: string | null =
		        typeof opts.transcriptPath === 'string' && opts.transcriptPath.trim().length > 0 ? opts.transcriptPath.trim() : null;
		    const recordSessionFound = (sessionId: string, data?: SessionHookData) => {
		        const normalized = typeof sessionId === 'string' ? sessionId.trim() : '';
		        if (normalized.length > 0) {
		            const previousPath = normalized === latestClaudeSessionId ? latestTranscriptPath : null;
		            latestClaudeSessionId = normalized;
		            // The one chokepoint where provider session identity moves (`init`, compact
		            // boundary, hook-reported resume). The ledger accumulates the lineage so a
		            // task started before a compaction is not foreign to its own ledger afterwards.
		            // Safe despite the later `const`: this closure only ever runs after the query
		            // options are built.
		            providerActivityLedger.noteOwnedSessionId(normalized);
		            const hookPath = readNonBlankOpaqueIdentifier(data?.transcriptPath ?? data?.transcript_path);
		            latestTranscriptPath = resolveClaudeSessionTranscriptPath(normalized, opts.path, hookPath ?? previousPath, claudeConfigDir);
		        }
		        opts.onSessionFound(normalized, data);
		    };

    const mergedMcp = tryMergeUserMcpConfigArgsIntoHappierMcp({
        baseMcpServers: (opts.happierMcpServers ?? Object.create(null)) as Record<string, unknown>,
        claudeArgs: opts.claudeArgs,
    });
    if (!mergedMcp && argsContainMcpConfigFlag(opts.claudeArgs)) {
        throw new Error('Invalid --mcp-config: expected JSON object with a { "mcpServers": { ... } } field.');
    }
    const effectiveMcpServers = mergedMcp ? mergedMcp.mergedMcpServers : opts.happierMcpServers;
    const effectiveClaudeArgs = mergedMcp ? mergedMcp.filteredClaudeArgs : opts.claudeArgs;

    // Use args with any --mcp-config stripped for override parsing and start-plan resolution.
    opts = {
        ...opts,
        claudeArgs: effectiveClaudeArgs,
        ...(effectiveMcpServers ? { happierMcpServers: effectiveMcpServers } : {}),
    };

    const argOverrides = parseClaudeSdkFlagOverridesFromArgs(opts.claudeArgs);
    const customSystemPrompt = argOverrides.customSystemPrompt ?? mode.customSystemPrompt;
    const appendSystemPrompt = argOverrides.appendSystemPrompt ?? mode.appendSystemPrompt;
    const remoteSystemPrompt = getClaudeRemoteSystemPrompt({ disableTodos: mode.claudeRemoteDisableTodos === true });
    const enableFileCheckpointing = mode.claudeRemoteEnableFileCheckpointing === true;
    const debugEnabled = mode.claudeRemoteDebugEnabled === true;
    const verboseEnabled = mode.claudeRemoteVerboseEnabled === true;
    const debugCategories = (() => {
        const raw = mode.claudeRemoteDebugCategories;
        if (!Array.isArray(raw)) return [] as string[];
        const set = new Set<string>();
        for (const value of raw) {
            set.add(value);
        }
        const out: string[] = [];
        for (const key of ['api', 'mcp', 'hooks', 'file', '1p'] as const) {
            if (set.has(key)) out.push(key);
        }
        return out;
    })();
    const settingSources = resolveClaudeSettingSources(mode);
    const advancedOptionsJsonRaw = typeof mode.claudeRemoteAdvancedOptionsJson === 'string'
        ? mode.claudeRemoteAdvancedOptionsJson.trim()
        : '';
    let advancedOptions: Record<string, unknown> | null = null;
    if (advancedOptionsJsonRaw.length > 0) {
        try {
            const parsed = JSON.parse(advancedOptionsJsonRaw) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                advancedOptions = parsed as Record<string, unknown>;
            } else {
                opts.onCompletionEvent?.('Invalid advanced Claude options JSON (must be an object); ignoring.');
            }
        } catch {
            opts.onCompletionEvent?.('Invalid advanced Claude options JSON; ignoring.');
        }
    }

    const abortController = new AbortController();
    const abortSignal = abortController.signal;
    if (opts.signal) {
        if (opts.signal.aborted) {
            abortController.abort();
        } else {
            opts.signal.addEventListener('abort', () => abortController.abort(), { once: true });
        }
    }

    const createQuery: AgentSdkQueryFactory = opts.createQuery ?? ((params) => agentSdkQuery(params as any) as any);
    const providerRuntimeActivityEvidence =
        opts.providerRuntimeActivityEvidence ?? createClaudeRuntimeActivityEvidence();
    const providerActivityLedger = providerRuntimeActivityEvidence.providerActivityLedger;
    // Seed ownership from the identity this runtime already knows, so the identity gate is armed
    // before the first `task_started` rather than only after the SDK reports `init`.
    if (latestClaudeSessionId) providerActivityLedger.noteOwnedSessionId(latestClaudeSessionId);
    const resolveReplacementProviderTaskInterruptId = (terminalTaskId: string): string | null => (
        providerActivityLedger
            .getActiveProviderTaskBlockers()
            .filter((blocker) => blocker.taskId !== terminalTaskId)
            .at(-1)?.taskId
        ?? null
    );
    const runtimeActivityEffectParams = {
        evidence: providerRuntimeActivityEvidence,
        logger,
        logPrefix: '[claudeRemoteAgentSdk]',
        runtimeActivityAdapter: opts.runtimeActivityAdapter,
    };
    const runtimeExecutable = await ensureClaudeJsRuntimeExecutable(opts.jsRuntime);

    const stderrAppender = await createSubprocessStderrAppender({
        agentName: 'claude',
        pid: process.pid,
        label: 'claude-code',
    });
    const debugFilePath = stderrAppender
        ? join(
            resolveSubprocessArtifactsDir({ agentName: 'claude' }),
            `claude-code-debug-${Date.now()}-pid-${process.pid}.log`,
        )
        : undefined;

    type RuntimeSettingsSnapshot = Readonly<{
        permissionMode: string;
        model: string | null;
        maxThinkingTokens: number | null | undefined;
    }>;

    const resolveDesiredRuntimeSettingsSnapshot = (resolvedMode: EnhancedMode): RuntimeSettingsSnapshot => {
        const permissionMode = resolveClaudeSdkPermissionModeFromEnhancedMode(resolvedMode);
        const model =
            typeof argOverrides.model === 'string'
                ? argOverrides.model
                : typeof resolvedMode.model === 'string'
                    ? resolvedMode.model
                    : null;

        const maxThinkingTokens =
            typeof resolvedMode.claudeRemoteMaxThinkingTokens === 'number' || resolvedMode.claudeRemoteMaxThinkingTokens === null
                ? resolvedMode.claudeRemoteMaxThinkingTokens
                : undefined;

        return { permissionMode, model, maxThinkingTokens };
    };

    let lastAppliedRuntimeSettings: RuntimeSettingsSnapshot = resolveDesiredRuntimeSettingsSnapshot(mode);

    let runtimeSettingsUpdate = Promise.resolve();
    const applyRuntimeSettingsUpdatesIfNeeded = (next: Partial<RuntimeSettingsSnapshot>): Promise<void> => {
        const update = runtimeSettingsUpdate.then(async () => {
            if (next.model !== undefined && next.model !== lastAppliedRuntimeSettings.model) {
                await response?.setModel?.(next.model ?? undefined);
                lastAppliedRuntimeSettings = { ...lastAppliedRuntimeSettings, model: next.model };
            }

            if (next.maxThinkingTokens !== lastAppliedRuntimeSettings.maxThinkingTokens && next.maxThinkingTokens !== undefined) {
                await response?.setMaxThinkingTokens?.(next.maxThinkingTokens ?? null);
                lastAppliedRuntimeSettings = { ...lastAppliedRuntimeSettings, maxThinkingTokens: next.maxThinkingTokens };
            }

            // Apply permission changes only after the other settings have been accepted.
            if (next.permissionMode !== undefined && next.permissionMode !== lastAppliedRuntimeSettings.permissionMode) {
                await response?.setPermissionMode?.(next.permissionMode);
                lastAppliedRuntimeSettings = { ...lastAppliedRuntimeSettings, permissionMode: next.permissionMode };
            }
        });
        // A rejected control must not poison later explicit prompt attempts or permission updates.
        // Metadata-driven permission updates never retry prompt-scoped model controls.
        runtimeSettingsUpdate = update.catch(() => {});
        return update;
    };

    const reportRuntimeSettingsFailure = (error: unknown, messageWasHeld: boolean): void => {
        const reason = redactBugReportSensitiveText(error instanceof Error ? error.message : String(error));
        const message = `Failed to update Claude runtime settings: ${reason}
Current model: ${lastAppliedRuntimeSettings.model ?? 'provider default'}.${messageWasHeld ? ' Message was not sent; retry it after choosing the model or settings you want.' : ''}`;
        logger.warnFile('[claudeRemoteAgentSdk] Runtime settings update failed', { reason, messageWasHeld });
        opts.onCompletionEvent?.(message);
    };

    const canCallToolWithModeTransitions = async (
        toolName: string,
        input: unknown,
        resolvedMode: EnhancedMode,
        options: ClaudeRemotePermissionOptions,
    ): Promise<PermissionResult> => {
        if (!isSidechainSessionHook({ agentId: options.agentId })) opts.onProviderEvent?.();
        const result = await opts.canCallTool(toolName, input, resolvedMode, options);

        const normalizedToolName = typeof toolName === 'string' ? toolName.trim() : '';
        const isExitPlanMode = normalizedToolName === 'ExitPlanMode' || normalizedToolName === 'exit_plan_mode';
        if (isExitPlanMode && result.behavior === 'allow') {
            // Claude starts in permissionMode=plan when agentModeId=plan.
            // Exiting plan mode happens inside the same assistant turn, before the next user message
            // can propagate a metadata-based agentMode update. We must immediately transition our
            // runtime mode and Claude's permission mode so subsequent tool calls in the same turn
            // are evaluated under the selected permissionMode (e.g. yolo → bypassPermissions).
            mode = { ...mode, agentModeId: null };

            const nextPermissionMode = (() => {
                const mapped = mapToClaudeMode(mode.permissionMode);
                return mapped === 'plan' ? 'default' : mapped;
            })();

            try {
                await applyRuntimeSettingsUpdatesIfNeeded({
                    ...resolveDesiredRuntimeSettingsSnapshot(mode), permissionMode: nextPermissionMode,
                });
            } catch (error) {
                logger.debug('[claudeRemoteAgentSdk] Failed to transition permission mode after ExitPlanMode (non-fatal)', error);
                opts.onCompletionEvent?.('Failed to transition permission mode after exiting plan mode (non-fatal); continuing.');
            }
        }

        if (result.behavior !== 'allow' || !readClaudeSetModeUpdate(result.updatedPermissions)) return result;
        await runtimeSettingsUpdate;
        // Approving a plan names the mode for the work that follows, so that choice is kept.
        const updatedPermissions = lastAppliedRuntimeSettings.permissionMode === 'auto' && !isExitPlanMode
            ? keepClaudeAutoMode(result.updatedPermissions)
            : result.updatedPermissions;
        // Claude changes its own mode from this reply, so a later choice must be compared with that mode.
        const permissionMode = readClaudeSetModeUpdate(updatedPermissions);
        if (permissionMode) lastAppliedRuntimeSettings = { ...lastAppliedRuntimeSettings, permissionMode };
        return { ...result, updatedPermissions };
    };

    const canUseTool = (
        toolName: string,
        input: Record<string, unknown>,
        options: Parameters<CanUseTool>[2],
    ): Promise<PermissionResult> => canCallToolWithModeTransitions(toolName, input, mode, {
        signal: options.signal,
        toolUseId: options.toolUseID,
        agentId: options.agentID,
        suggestions: options.suggestions,
        blockedPath: options.blockedPath,
        decisionReason: options.decisionReason,
        nativePrompt: true,
    });
    const { hooks } = buildClaudeAgentSdkHooks({
        onSessionFound: recordSessionFound,
        onSessionHook: (data) => {
            if (isLivePrimaryClaudeProviderHook(data, latestClaudeSessionId)) opts.onProviderEvent?.();
            opts.onSessionHook?.(data);
            const activity = readClaudeSessionHookProviderTaskActivity(data);
            if (!activity) return;
            publishClaudeProviderTaskRuntimeActivity({
                ...runtimeActivityEffectParams,
                activity,
            });
        },
    });

    let syntheticUuidCounter = 0;
    const createSyntheticUuid = () => `happier_synth_${process.pid}_${++syntheticUuidCounter}`;

    const resolvePreferredModelId = (): string | null => {
        const candidate = argOverrides.model ?? mode.model;
        return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate : null;
    };

    const normalizeSdkMessageForUiCompatibility = (message: SDKMessage, hints?: { defaultUuid?: string | null }) => {
        const preferredModelId = resolvePreferredModelId();

        const existingUuid = (message as any)?.uuid;
        const nextUuid =
            typeof existingUuid === 'string' && existingUuid.trim().length > 0
                ? existingUuid
                : typeof hints?.defaultUuid === 'string' && hints.defaultUuid.trim().length > 0
                    ? hints.defaultUuid
                    : createSyntheticUuid();

        const needsUuidPatch = nextUuid !== existingUuid;
        const needsModelPatch =
            message?.type === 'assistant' &&
            preferredModelId &&
            message &&
            typeof message === 'object' &&
            (message as any).message &&
            typeof (message as any).message === 'object' &&
            typeof (message as any).message.model !== 'string';

        if (!needsUuidPatch && !needsModelPatch) return message;

        return {
            ...(message as any),
            ...(needsUuidPatch ? { uuid: nextUuid } : null),
            ...(needsModelPatch
                ? {
                    message: {
                        ...(message as any).message,
                        model: preferredModelId,
                    },
                }
                : null),
        } as SDKMessage;
    };

    const emitMessage = (message: SDKMessage, hints?: { defaultUuid?: string | null }) => {
        const normalized = normalizeClaudeToolUseNamesInSdkMessage(message);
        publishTodoWriteWorkStateFromMessage(normalized);
        publishTaskToolWorkStateFromMessage(normalized);
        opts.onMessage(normalizeSdkMessageForUiCompatibility(normalized, hints));
    };

    const buildSystemPrompt = (): any => {
        if (customSystemPrompt) {
            return `${customSystemPrompt}\n\n${remoteSystemPrompt}`;
        }

        const append = (appendSystemPrompt ? `${appendSystemPrompt}\n\n` : '') + remoteSystemPrompt;
        return { type: 'preset', preset: 'claude_code', append };
    };

        const mappedPermissionMode = resolveClaudeSdkPermissionModeFromEnhancedMode(mode);
        const sessionEnvOverlay = resolveClaudeSessionEnvOverlay({
            claudeCodeExperimentalAgentTeamsEnabled: mode.claudeCodeExperimentalAgentTeamsEnabled,
            claudeCodeIncludeInNativeHistory: mode.claudeCodeIncludeInNativeHistory,
        });
        const resumeSessionAt =
            typeof opts.resumeSessionAt === 'string' && opts.resumeSessionAt.trim().length > 0
                ? opts.resumeSessionAt.trim()
                : null;
        const effortModelId = argOverrides.model ?? mode.model;
        const effortSupportedLevels = resolveModeEffortLevelsForModel(mode, effortModelId);
        const resolvedEffort = resolveClaudeEffortForModel({
            modelId: effortModelId,
            effort: argOverrides.effort ?? mode.reasoningEffort,
            supportedLevels: effortSupportedLevels,
        });
        // Ultracode is a session-only SETTING, not an effort level. The vendored Agent SDK
        // (0.2.123) has no typed `ultracode` option yet, so it rides the spawned CLI's
        // `--settings` overlay via extraArgs. Revisit on SDK bump (typed control request).
        const resolvedUltracode = resolveClaudeUltracodeForModel({
            modelId: effortModelId,
            ultracode: mode.ultracode,
            supportedLevels: effortSupportedLevels,
        });
        const claudeSubprocessEnv = withCurrentHappierSessionId({
            ...buildClaudeSubprocessEnv({ envOverlay: sessionEnvOverlay }),
        }, opts.happySessionId ?? '');
        const extraArgs = (() => {
            const out: Record<string, string | null> = Object.create(null);
            out['replay-user-messages'] = null;
            if (debugEnabled) out.debug = debugCategories.length > 0 ? debugCategories.join(',') : null;
            if (verboseEnabled) out.verbose = null;
            const settings = resolveClaudeLaunchSettingsOverlayArg({
                settingsPath: undefined,
                // Removed together with the generated settings file.
                overlayPath: opts.hookSettingsPath?.replace(/\.json$/, '.overlay.json'),
                cwd: opts.path,
                launchSettings: resolvedUltracode ? { ultracode: true } : {},
                // The subprocess environment intentionally strips Happier's selection marker.
                // Resolve launch policy from the runner before that boundary is sanitized.
                env: { ...process.env, ...sessionEnvOverlay, ...claudeSubprocessEnv },
            });
            if (settings) out.settings = settings;
            return Object.keys(out).length > 0 ? out : undefined;
        })();
        logClaudeRuntimeAuthEnvDiagnostic({
            logPrefix: 'claudeRemoteAgentSdk',
            sessionId: opts.sessionId ?? null,
            startFrom,
            runnerEnv: process.env,
            childEnv: claudeSubprocessEnv,
        });
        const claudeSubscriptionRefreshSelection = opts.claudeSubscriptionAccessTokenRefreshSelection ?? null;
        const daemonRefreshSessionId = opts.sessionId?.trim() || 'unknown';
        const queryOptions: Record<string, unknown> = {
            abortController,
            cwd: opts.path,
            // Claude Agent SDK: required so we receive `stream_event` deltas.
            // Without these, the remote launcher may select the Agent SDK runner (and strip
            // assistant {text,thinking} blocks), but we would never materialize output through
            // the streamed transcript writer (resulting in "thinking → online" with no reply).
            includePartialMessages: true,
            continue: shouldContinue || undefined,
            resume: startFrom ?? undefined,
            ...(startFrom && resumeSessionAt ? { resumeSessionAt } : {}),
            settingSources,
            // Agent SDK 0.2.123 defaults an absent `permissionMode` to "default" and then emits
            // `--permission-mode default`, which overrides `permissions.defaultMode` from the
            // selected settingSources. Its runtime treats null as the omit sentinel, so use that
            // at this external boundary while continuing to pass explicit non-default modes.
            permissionMode: mappedPermissionMode === 'default' ? null : mappedPermissionMode,
            allowDangerouslySkipPermissions: shouldAllowClaudePermissionBypass(claudeSubprocessEnv),
            ...(resolvedEffort ? { effort: resolvedEffort } : {}),
            model: argOverrides.model ?? mode.model,
            fallbackModel: argOverrides.fallbackModel ?? mode.fallbackModel,
            maxTurns: argOverrides.maxTurns,
            systemPrompt: buildSystemPrompt(),
            strictMcpConfig: mode.claudeRemoteStrictMcpServerConfig === true || argOverrides.strictMcpConfig,
            ...(opts.happierMcpServers ? { mcpServers: opts.happierMcpServers } : {}),
            env: claudeSubprocessEnv,
            executable: runtimeExecutable,
            pathToClaudeCodeExecutable: opts.claudeExecutablePath ?? getDefaultClaudeCodePathForAgentSdk(),
            enableFileCheckpointing: enableFileCheckpointing || undefined,
            extraArgs,
            maxThinkingTokens:
                typeof mode.claudeRemoteMaxThinkingTokens === 'number' ? mode.claudeRemoteMaxThinkingTokens : undefined,
            hooks,
            ...(typeof advancedOptions?.permissionPromptToolName === 'string'
                && advancedOptions.permissionPromptToolName.trim().length > 0
                ? { permissionPromptToolName: advancedOptions.permissionPromptToolName }
                : { canUseTool }),
            ...(claudeSubscriptionRefreshSelection ? {
                getOAuthToken: createClaudeSubscriptionAccessTokenRefreshCallback({
                    sessionId: daemonRefreshSessionId,
                    selection: claudeSubscriptionRefreshSelection,
                }),
            } : {}),
        };

        if (debugFilePath) {
            queryOptions.debugFile = debugFilePath;
        }
        if (stderrAppender) {
            queryOptions.stderr = (data: string) => {
                stderrAppender.append(data);
            };
        }

    if (advancedOptions) {
        const allowlistedKeys = [
            'plugins',
            'betas',
            'maxBudgetUsd',
            'sandbox',
            'additionalDirectories',
            'tools',
            'systemPrompt',
            'debug',
            'debugFile',
            'stderr',
        ] as const;

        for (const key of allowlistedKeys) {
            if (Object.prototype.hasOwnProperty.call(advancedOptions, key)) {
                const value = advancedOptions[key];
                if (key === 'stderr') {
                    if (typeof value === 'function') queryOptions[key] = value;
                    continue;
                }
                if (key === 'debugFile') {
                    if (typeof value === 'string') queryOptions[key] = value;
                    continue;
                }
                if (key === 'debug') {
                    if (typeof value === 'boolean') queryOptions[key] = value;
                    continue;
                }
                queryOptions[key] = value;
            }
        }
    }

    let thinking = false;
    const updateThinking = (newThinking: boolean) => {
        if (thinking !== newThinking) {
            thinking = newThinking;
            opts.onThinkingChange?.(thinking);
        }
    };

    const shapeLogger = createEventShapeLoggerForLog({ logger, scope: 'claude-agent-sdk' });

    const messages = new PushableAsyncIterable<SDKUserMessage>();

    const ownedProcess: {
        child: ChildProcess | null;
        exit: Promise<'exited' | 'spawn-failed'> | null;
        providerIsChild: boolean;
    } = { child: null, exit: null, providerIsChild: false };
    const sameArgs = (left: readonly string[], right: readonly string[]): boolean =>
        left.length === right.length && left.every((arg, index) => arg === right[index]);
    const matchesInvocation = (child: ChildProcess, command: string, args: readonly string[]): boolean =>
        child.spawnfile === command && sameArgs(child.spawnargs.slice(1), args);

    const defaultSpawnClaudeCodeProcess = (spawnOptions: AgentSdkSpawnOptions): AgentSdkSpawnedProcess => {
        const invocation = resolveWindowsCommandInvocation({
            command: spawnOptions.command,
            args: spawnOptions.args,
            env: spawnOptions.env,
        });
        const stderrHandler = typeof queryOptions.stderr === 'function'
            ? queryOptions.stderr as (data: string) => void
            : null;
        const debugValue = spawnOptions.env.DEBUG_CLAUDE_AGENT_SDK?.trim().toLowerCase();
        const debugEnabled = Boolean(
            debugValue
            && debugValue !== '0'
            && debugValue !== 'false'
            && debugValue !== 'off'
            && debugValue !== 'no',
        );
        const child = spawn(invocation.command, invocation.args, {
            cwd: spawnOptions.cwd,
            env: spawnOptions.env,
            signal: spawnOptions.signal,
            stdio: ['pipe', 'pipe', debugEnabled || stderrHandler ? 'pipe' : 'ignore'],
            windowsHide: true,
            ...(invocation.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
        });
        ownedProcess.child = child;
        // Windows shell shims insert a ComSpec command and shell arguments. A direct SDK
        // invocation keeps its provider/runtime arguments and belongs to this captured child.
        ownedProcess.providerIsChild = sameArgs(invocation.args, spawnOptions.args)
            && matchesInvocation(child, invocation.command, invocation.args);
        child.stderr?.on('data', (data: Buffer | string) => {
            const text = data.toString();
            if (debugEnabled) {
                logger.debug('[claudeRemoteAgentSdk:stderr]', text);
            }
            try {
                stderrHandler?.(text);
            } catch {
                // Match the SDK boundary: diagnostic callbacks cannot break process transport.
            }
        });
        return child as unknown as AgentSdkSpawnedProcess;
    };

    let disposeProviderMessageObservation: (() => void) | undefined;
    const spawnBaseProcess = opts.spawnClaudeCodeProcess ?? defaultSpawnClaudeCodeProcess;
    queryOptions.spawnClaudeCodeProcess = (spawnOptions: AgentSdkSpawnOptions): AgentSdkSpawnedProcess => {
        const child = spawnBaseProcess(spawnOptions);
        const providerIsChild = (ownedProcess.child === child && ownedProcess.providerIsChild)
            || (child instanceof ChildProcess && matchesInvocation(child, spawnOptions.command, spawnOptions.args));
        ownedProcess.child = child instanceof ChildProcess ? child : null;
        ownedProcess.providerIsChild = providerIsChild;
        ownedProcess.exit = new Promise((resolve) => {
            const settle = (outcome: 'exited' | 'spawn-failed') => {
                child.off('exit', onExit);
                child.off('error', onError);
                resolve(outcome);
            };
            const onExit = () => settle('exited');
            const onError = () => {
                // Node emits no exit after a failed spawn. Errors on a running child do not
                // prove it stopped; its assigned pid keeps cleanup waiting for actual exit.
                if ('pid' in child && child.pid === undefined) settle('spawn-failed');
            };
            child.once('exit', onExit);
            child.on('error', onError);
            if (child.exitCode !== null || ('signalCode' in child && child.signalCode != null)) onExit();
        });
        if (!opts.onProviderEvent) return child;
        const observation = observeClaudeSdkProcess(child, message => {
            if (abortSignal.aborted || !isLivePrimaryClaudeProviderMessage(message, providerActivityLedger.isOwnedSessionId)) return;
            // Receipt must seed the same additive lineage before later frames in a burst;
            // UI/transcript session discovery remains with the ordered projection below.
            const record = message as Record<string, unknown>;
            if (record.type === 'system' && (record.subtype === 'init' || record.subtype === 'compact_boundary')) {
                const sessionId = readNonBlankOpaqueIdentifier(record.session_id);
                if (sessionId) providerActivityLedger.noteOwnedSessionId(sessionId);
            }
            opts.onProviderEvent?.();
        });
        disposeProviderMessageObservation = observation.dispose;
        return observation.process;
    };
    let nextMessagePump: Promise<void> | null = null;
    const swallowOptionalPromise = async (promise: Promise<void> | null): Promise<void> => {
        if (!promise) return;
        await promise.catch(() => {});
    };

    const streamedTranscriptWriter = opts.streamedTranscriptWriter ?? null;
    let cleanupBufferedAssistantMessages: ((incoming: unknown) => void) | null = null;
    let lastTurnFlushSummary: StreamedTranscriptFlushSummary | null = null;

    const flushStreamedTranscriptWriter = async (
        reason: 'tool-call-boundary' | 'turn-end' | 'abort',
        interruptedReason?: string,
    ): Promise<StreamedTranscriptFlushSummary | null> => {
        if (!streamedTranscriptWriter) return null;
        const flushOpts = {
            reason,
            ...(reason === 'abort' && interruptedReason ? { interruptedReason } : {}),
        };
        try {
            return await streamedTranscriptWriter.flushAll(flushOpts);
        } catch (error) {
            logger.debug('[claudeRemoteAgentSdk] Failed flushing streamed transcript writer (non-fatal)', { error, reason });
            return null;
        }
    };

    // The launcher writer settles at Session journal admission.
    const admitStreamedOutputBeforeAcceptance = streamedTranscriptWriter
        ? () => flushStreamedTranscriptWriter('tool-call-boundary')
        : undefined;

	    let didRequestTurnInterrupt = false;
	    const repairTranscriptAfterAbort = async () => {
	        if (!didRequestTurnInterrupt && !abortSignal.aborted) return;
	        try {
	            await repairClaudeTranscriptAfterInterrupt({
	                sessionId: latestClaudeSessionId,
	                transcriptPath: latestTranscriptPath,
	                workDir: opts.path,
	                claudeConfigDir,
	            });
	        } catch {
	            // Best-effort: transcript repair should never crash the runner.
	        }
	    };

	    const normalizeSidechainIdForStream = (message: unknown): string | null => {
	        if (!message || typeof message !== 'object') return null;
	        const raw = (message as any).parent_tool_use_id;
        return readNonBlankOpaqueIdentifier(raw);
    };

    const extractAssistantAndThinkingTextFromAssistantMessage = (
        message: unknown,
    ): Readonly<{ assistantText: string | null; thinkingText: string | null }> => {
        if (!message || typeof message !== 'object') return { assistantText: null, thinkingText: null };
        const m = message as any;
        if (m.type !== 'assistant') return { assistantText: null, thinkingText: null };
        const content = m?.message?.content;
        if (!Array.isArray(content)) return { assistantText: null, thinkingText: null };

        const assistantParts: string[] = [];
        const thinkingParts: string[] = [];
        for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            if (block.type === 'text' && typeof (block as any).text === 'string') {
                assistantParts.push(String((block as any).text));
            } else if (block.type === 'thinking' && typeof (block as any).thinking === 'string') {
                thinkingParts.push(String((block as any).thinking));
            }
        }

        const assistantText = assistantParts.join('');
        const thinkingText = thinkingParts.join('');
        return {
            assistantText: assistantText.trim().length > 0 ? assistantText : null,
            thinkingText: thinkingText.trim().length > 0 ? thinkingText : null,
        };
    };

    const stripCoveredAssistantBlocks = (params: Readonly<{
        message: SDKMessage;
        stripAssistantText: boolean;
        stripThinkingText: boolean;
    }>): SDKMessage => {
        if (params.message.type !== 'assistant') return params.message;
        const content = Array.isArray((params.message as any)?.message?.content)
            ? ((params.message as any).message.content as unknown[])
            : null;
        if (!content) return params.message;
        if (!params.stripAssistantText && !params.stripThinkingText) return params.message;

        const stripped = content.filter((block) => {
            if (!block || typeof block !== 'object') return true;
            if (params.stripAssistantText && (block as any).type === 'text') return false;
            if (params.stripThinkingText && (block as any).type === 'thinking') return false;
            return true;
        });

        if (stripped.length === content.length) return params.message;
        return {
            ...(params.message as any),
            message: {
                ...((params.message as any).message ?? {}),
                content: stripped,
            },
        } as SDKMessage;
    };

	    try {
            if (initial.pendingProviderAction !== 'steer' && opts.onBeforeProviderPrompt) await opts.onBeforeProviderPrompt();
	        response = createQuery({
	            prompt: messages,
	            options: queryOptions,
        });
        await opts.setPermissionModeApplier?.(async (permissionMode) => {
            if (abortSignal.aborted) return;
            mode = { ...mode, permissionMode };
            try {
                await applyRuntimeSettingsUpdatesIfNeeded({
                    permissionMode: resolveClaudeSdkPermissionModeFromEnhancedMode(mode),
                });
            } catch (error) {
                reportRuntimeSettingsFailure(error, false);
            }
        });
        opts.onWorkflowActivityObserverReady?.();
        await opts.runtimeActivityAdapter?.activateObservation('claude-agent-sdk-provider-observer-installed');
        opts.setUserMessageSender?.((message: SDKUserMessage) => messages.push(message));
        messages.push({
            type: 'user',
            uuid: promptSettlements.submit(initial),
            session_id: '',
            parent_tool_use_id: null,
            message: {
                role: 'user',
                content: [{ type: 'text', text: initial.message }],
            },
        });

        let detachedTaskInterruptId: string | null = null;
        type ForegroundInterrupt = {
            reason: 'turn-interrupt' | 'pending-interrupt-and-send';
            request: Promise<boolean>;
            observedInterruption: boolean;
        };
        const createForegroundTurn = () => ({
            closing: false,
            released: new AbortController(),
            interrupt: null as ForegroundInterrupt | null,
        });
        let foregroundTurn: ReturnType<typeof createForegroundTurn> | null = createForegroundTurn();
        let idleInput = new AbortController();
        const requestForegroundInterrupt = (
            turn: NonNullable<typeof foregroundTurn>,
            reason: ForegroundInterrupt['reason'],
        ): Promise<boolean> => {
            if (turn.interrupt) return turn.interrupt.request;
            if (turn.closing || abortSignal.aborted || typeof response?.interrupt !== 'function') {
                return Promise.resolve(false);
            }
            const request = Promise.resolve().then(async () => {
                if (turn.closing || abortSignal.aborted) return false;
                try {
                    await response.interrupt();
                    return true;
                } catch (error) {
                    if (turn.interrupt?.request === request && !turn.interrupt.observedInterruption) {
                        turn.interrupt = null;
                    }
                    logger.warnFile('[claudeRemoteAgentSdk] Turn interrupt failed; the turn may still be running', { error });
                    return false;
                }
            });
            turn.interrupt = { reason, request, observedInterruption: false };
            return request;
        };

        const interruptTurn = async (): Promise<void> => {
            if (foregroundTurn) {
                await requestForegroundInterrupt(foregroundTurn, 'turn-interrupt');
                return;
            }
            const taskId = detachedTaskInterruptId;
            if (!taskId || typeof response?.stopTask !== 'function') return;
            try {
                await response.stopTask(taskId);
            } catch (error) {
                logger.warnFile('[claudeRemoteAgentSdk] Background task cancellation failed', { taskId, error });
            }
        };
        opts.setTurnInterrupt?.(interruptTurn);

        updateThinking(true);
        const streamingToolUses = new Map<
            string,
            { sessionId: string; parentToolUseId: string | null; id: string; name: string; inputJson: string; initialInput: unknown }
        >();
        const streamingToolResults = new Map<
            string,
            { sessionId: string; parentToolUseId: string | null; toolUseId: string; content: string; isError: boolean }
        >();
        const pendingToolUseMessages = new Map<string, { toolUseId: string; message: SDKMessage }>();
        const pendingToolResultMessages = new Map<string, { toolUseId: string; message: SDKMessage }>();
        const bufferedStreamEventAssistantMessages = new Map<
            string,
            { sessionId: string; parentToolUseId: string | null; text: string; thinking: string; lastUuid: string | null }
        >();
        let didPublishAssistantTextThisTurn = false;
        // Per-sidechain record of which scopes published assistant text this turn, so the result
        // fallback can skip re-emission for any scope that already reached the wire via any channel
        // (streamed deltas, full-message emit, stream-event buffer flush). Root is keyed as null.
        const sidechainsWithPublishedAssistantTextThisTurn = new Set<string | null>();
        // The streamed writer may flush a segment at a tool boundary before the SDK emits its
        // assembled assistant message. Keep exact per-scope coverage until that assembled
        // message arrives so already-durable text is not emitted a second time.
        const streamedAssistantTextAwaitingAssembly = new Map<string | null, string>();
        const streamedThinkingTextAwaitingAssembly = new Map<string | null, string>();
        const turnDiagnostics = {
            streamEventCount: 0,
            assistantMessageCount: 0,
            userMessageCount: 0,
            resultMessageCount: 0,
            systemMessageCount: 0,
            unknownMessageCount: 0,
            streamedTextDeltaChars: 0,
            streamedThinkingDeltaChars: 0,
            streamedToolUseDeltaChars: 0,
            didPublishAssistantTextThisTurn: false,
            didDurablyFlushAssistantTextThisTurn: false,
        };
        const resetTurnDiagnostics = () => {
            turnDiagnostics.streamEventCount = 0;
            turnDiagnostics.assistantMessageCount = 0;
            turnDiagnostics.userMessageCount = 0;
            turnDiagnostics.resultMessageCount = 0;
            turnDiagnostics.systemMessageCount = 0;
            turnDiagnostics.unknownMessageCount = 0;
            turnDiagnostics.streamedTextDeltaChars = 0;
            turnDiagnostics.streamedThinkingDeltaChars = 0;
            turnDiagnostics.streamedToolUseDeltaChars = 0;
            turnDiagnostics.didPublishAssistantTextThisTurn = false;
            turnDiagnostics.didDurablyFlushAssistantTextThisTurn = false;
        };
        const seen = { toolUseIds: new Set<string>(), toolResultIds: new Set<string>() };
        let lastCheckpointId: string | null = null;
        const checkpointIds: string[] = [];
        const checkpointIdSet = new Set<string>();
        let didFinalizeTurn = false;
        let awaitingNextTurnStart = false;
        let didReleaseTurnForResult = false;
        function recordCheckpointId(id: string) {
            if (checkpointIdSet.has(id)) return;
            checkpointIdSet.add(id);
            checkpointIds.push(id);
        }

        const isUserTextMessage = (message: unknown): boolean => {
            const msg = message as any;
            return (
                msg?.message?.role === 'user' &&
                ((typeof msg.message.content === 'string' && msg.message.content.trim().length > 0) ||
                    (Array.isArray(msg.message.content) &&
                        msg.message.content.some(
                            (c: any) => c?.type === 'text' && typeof c.text === 'string' && c.text.trim().length > 0,
                        )))
            );
        };

        const extractAssistantText = (message: unknown): string | null => {
            return extractAssistantAndThinkingTextFromAssistantMessage(message).assistantText;
        };

        const hasActiveProviderTasks = (): boolean => providerActivityLedger.hasActiveProviderTasks();

        const resetForegroundTurn = () => {
            lastTurnFlushSummary = null;
            didPublishAssistantTextThisTurn = false;
            sidechainsWithPublishedAssistantTextThisTurn.clear();
            streamedAssistantTextAwaitingAssembly.clear();
            streamedThinkingTextAwaitingAssembly.clear();
            didReleaseTurnForResult = false;
            didSettleRuntimeActivityForCurrentTurn = false;
        };

        const markAssistantTextPublished = (text: string | null | undefined, sidechainId: string | null) => {
            if (typeof text !== 'string' || text.trim().length === 0) return;
            didPublishAssistantTextThisTurn = true;
            turnDiagnostics.didPublishAssistantTextThisTurn = true;
            sidechainsWithPublishedAssistantTextThisTurn.add(sidechainId);
        };

        const appendStreamedTextAwaitingAssembly = (
            target: Map<string | null, string>,
            sidechainId: string | null,
            text: string,
        ) => {
            if (text.length === 0) return;
            target.set(sidechainId, `${target.get(sidechainId) ?? ''}${text}`);
        };

        const resolveAssistantSegmentFlushSummary = (
            summary: StreamedTranscriptFlushSummary | null,
            sidechainId: string | null,
        ): { sawText: boolean; didDurablyFlush: boolean } | null => {
            if (!summary) return null;
            const segmentSummaries = Array.isArray(summary.segments) ? summary.segments : [];
            const exact = segmentSummaries.find(
                (segment) => segment.kind === 'assistant' && segment.sidechainId === sidechainId,
            );
            if (exact) {
                return {
                    sawText: exact.sawText,
                    didDurablyFlush: exact.didDurablyFlush,
                };
            }
            if (sidechainId !== null) return null;
            return summary.assistantRoot;
        };

        const emitAssistantTextMessage = (params: {
            sessionId: string;
            parentToolUseId: string | null;
            assistantText: string;
            thinkingText?: string;
            defaultUuid?: string | null;
        }) => {
            const assistantText = params.assistantText.trim();
            const thinkingText = typeof params.thinkingText === 'string' ? params.thinkingText.trim() : '';
            if (assistantText.length === 0 && thinkingText.length === 0) return;
            const content = [
                ...(thinkingText.length > 0 ? [{ type: 'thinking' as const, thinking: params.thinkingText ?? '' }] : []),
                ...(assistantText.length > 0 ? [{ type: 'text' as const, text: params.assistantText }] : []),
            ];
            emitMessage({
                type: 'assistant',
                session_id: params.sessionId,
                parent_tool_use_id: params.parentToolUseId,
                ...(params.defaultUuid ? { uuid: params.defaultUuid } : null),
                message: {
                    role: 'assistant',
                    content,
                },
            } as any, params.defaultUuid ? { defaultUuid: params.defaultUuid } : undefined);
            markAssistantTextPublished(params.assistantText, params.parentToolUseId);
        };

        const maybeEmitResultAssistantFallback = (message: unknown, resultText: string | null): boolean => {
            if (!streamedTranscriptWriter || typeof resultText !== 'string' || resultText.trim().length === 0) {
                return false;
            }
            const sidechainId = normalizeSidechainIdForStream(message);
            // Belt-and-suspenders: if assistant text already reached the wire for THIS scope
            // (root or sidechain) via any channel this turn (streamed deltas, full-message emit,
            // buffered stream-event flush), re-emitting from the result message would duplicate
            // the message with a synthetic uuid. Durable flushing is the preferred signal; this
            // guard catches any other delivery path.
            if (sidechainsWithPublishedAssistantTextThisTurn.has(sidechainId)) {
                return false;
            }
            const assistantFlush = resolveAssistantSegmentFlushSummary(lastTurnFlushSummary, sidechainId);
            if (sidechainId === null) {
                if (assistantFlush?.didDurablyFlush === true) {
                    return false;
                }
            } else if (assistantFlush?.sawText !== true || assistantFlush.didDurablyFlush === true) {
                return false;
            }
            const sessionId = typeof (message as any)?.session_id === 'string' ? (message as any).session_id : '';
            const uuid = typeof (message as any)?.uuid === 'string' ? (message as any).uuid : null;
            emitAssistantTextMessage({
                sessionId,
                parentToolUseId: sidechainId,
                assistantText: resultText,
                defaultUuid: uuid,
            });
            logger.debug('[claudeRemoteAgentSdk] Materialized result assistant fallback after non-durable streamed flush', {
                sidechainId,
                resultTextLength: resultText.length,
            });
            return true;
        };

        const buildBufferedStreamEventAssistantMessageKey = (message: unknown) => {
            const sessionId = typeof (message as any)?.session_id === 'string' ? (message as any).session_id : '';
            const parentToolUseId = normalizeSidechainIdForStream(message);
            return {
                key: `${sessionId}::${parentToolUseId ?? ''}`,
                sessionId,
                parentToolUseId,
            };
        };

        const ensureBufferedStreamEventAssistantMessage = (message: unknown) => {
            const { key, sessionId, parentToolUseId } = buildBufferedStreamEventAssistantMessageKey(message);
            const uuid = typeof (message as any)?.uuid === 'string' ? (message as any).uuid : null;
            const existing = bufferedStreamEventAssistantMessages.get(key);
            if (!existing) {
                const created = {
                    sessionId,
                    parentToolUseId,
                    text: '',
                    thinking: '',
                    lastUuid: uuid,
                };
                bufferedStreamEventAssistantMessages.set(key, created);
                return created;
            }
            existing.lastUuid = uuid;
            return existing;
        };

	        const flushBufferedStreamEventAssistantMessage = (incoming: unknown) => {
	            const flushOne = (pending: {
	                sessionId: string;
	                parentToolUseId: string | null;
	                text: string;
	                thinking: string;
	                lastUuid: string | null;
	            }) => {
	                const pendingAssistantText = pending.text.trim();
	                const pendingThinkingText = pending.thinking.trim();
	                if (pendingAssistantText.length === 0 && pendingThinkingText.length === 0) return;

	                // When we have a streamed transcript writer, it is the single source of truth for assistant/thinking
	                // content. Stream-event buffering exists only to support legacy flows (no streamed writer) and to
	                // help with tool-block reconstruction. Never emit buffered assistant content in writer mode.
	                if (streamedTranscriptWriter) {
	                    markAssistantTextPublished(pendingAssistantText, pending.parentToolUseId);
	                    return;
	                }
	
	                const incomingAssistant = extractAssistantAndThinkingTextFromAssistantMessage(incoming);
	                const incomingAssistantText = incomingAssistant.assistantText?.trim() ?? '';
	                const incomingThinkingText = incomingAssistant.thinkingText?.trim() ?? '';

                if (
                    incoming &&
                    typeof incoming === 'object' &&
                    (incoming as any).type === 'assistant' &&
                    incomingAssistantText === pendingAssistantText &&
                    incomingThinkingText === pendingThinkingText
                ) {
                    markAssistantTextPublished(pendingAssistantText, pending.parentToolUseId);
                    return;
                }

                const defaultUuid = typeof pending.lastUuid === 'string' && pending.lastUuid.trim().length > 0
                    ? pending.lastUuid.trim()
                    : null;
                emitAssistantTextMessage({
                    sessionId: pending.sessionId,
                    parentToolUseId: pending.parentToolUseId,
                    assistantText: pending.text,
                    thinkingText: pending.thinking,
                    defaultUuid,
                });
            };

            if (!incoming) {
                const pendingEntries = Array.from(bufferedStreamEventAssistantMessages.values());
                bufferedStreamEventAssistantMessages.clear();
                for (const pending of pendingEntries) {
                    flushOne(pending);
                }
                return;
            }

            const { key } = buildBufferedStreamEventAssistantMessageKey(incoming);
            const pending = bufferedStreamEventAssistantMessages.get(key);
            if (!pending) return;
            bufferedStreamEventAssistantMessages.delete(key);
            flushOne(pending);
        };
        cleanupBufferedAssistantMessages = flushBufferedStreamEventAssistantMessage;

        const buildStreamEventToolBlockKey = (message: unknown) => {
            const sessionId = typeof (message as any)?.session_id === 'string' ? (message as any).session_id : '';
            const parentToolUseId = normalizeSidechainIdForStream(message);
            return {
                key: `${sessionId}::${parentToolUseId ?? ''}`,
                sessionId,
                parentToolUseId,
            };
        };

        const ABORTED = Symbol('aborted');
        const waitForAbort = (signal: AbortSignal): Promise<typeof ABORTED> =>
            new Promise((resolve) => {
                if (signal.aborted) {
                    resolve(ABORTED);
                    return;
                }
                signal.addEventListener('abort', () => resolve(ABORTED), { once: true });
            });

        const inputAborted = waitForAbort(abortSignal);
        const PREPARATION_REJECTED = Symbol('preparation rejected');
        const prepareInput = async <Result>(
            selected: ClaudeRemoteProviderInput,
            prepare: () => Promise<Result>,
        ) => {
            try {
                return await Promise.race([prepare(), inputAborted]);
            } catch (error) {
                if (abortSignal.aborted) return ABORTED;
                const reason = error instanceof ResolvedMentionContextTooLargeError ? 'payload_too_large' : undefined;
                logger.warnFile('[claudeRemoteAgentSdk] Prompt preparation failed before submission', error);
                promptSettlements.rejectBeforeEffect(selected, reason);
                return PREPARATION_REJECTED;
            }
        };
        const endProviderInput = () => {
            messages.end();
            try {
                response?.close?.();
            } catch {
                // Runner teardown owns process cleanup even if closing the input fails.
            }
        };

        const handleFileCheckpointCommand = async (
            next: ClaudeRemoteProviderAcceptedPrompt<EnhancedMode>,
            command: NonNullable<ReturnType<typeof parseCheckpointsCommand> | ReturnType<typeof parseRewindCommand>>,
        ): Promise<void> => {
            promptSettlements.accept(next);
            if (command.type === 'checkpoints') {
                if (!enableFileCheckpointing) {
                    opts.onCompletionEvent?.('No checkpoints are available unless file checkpointing is enabled.');
                    return;
                }

                if (checkpointIds.length === 0) {
                    opts.onCompletionEvent?.('No checkpoints have been captured yet.');
                    return;
                }

                opts.onCompletionEvent?.(
                    [
                        'Available checkpoints (newest first):',
                        ...checkpointIds
                            .slice()
                            .reverse()
                            .map((id) => `- ${id}`),
                        '',
                        'Note: Agent SDK rewind restores files only; it does not rewind the conversation.',
                        'To rewind: /rewind <checkpoint-id> --confirm',
                    ].join('\n'),
                );
                return;
            }

            if (!enableFileCheckpointing) {
                opts.onCompletionEvent?.('Rewind is not available unless file checkpointing is enabled.');
                return;
            }

            const checkpointId = command.checkpointId ?? lastCheckpointId;
            if (!checkpointId) {
                opts.onCompletionEvent?.('No checkpoint id is available yet. Send a normal message first, then try /rewind again.');
                return;
            }

            if (!command.confirmed) {
                opts.onCompletionEvent?.(
                    [
                        'Rewind is a destructive filesystem operation.',
                        'It restores files to a previous checkpoint and may discard your local file edits.',
                        '',
                        'Important: Agent SDK rewind restores files only; it does not rewind the conversation.',
                        '',
                        `To confirm, re-run: /rewind ${checkpointId} --confirm`,
                    ].join('\n'),
                );
                return;
            }

            const result: unknown = await response.rewindFiles?.(checkpointId, undefined);
            if (result && typeof result === 'object' && 'canRewind' in result && result.canRewind === false) {
                const error = 'error' in result && typeof result.error === 'string' ? result.error : 'Rewind failed';
                opts.onCompletionEvent?.(error);
                return;
            }

            emitMessage({
                type: 'system',
                subtype: 'happier',
                happierTraceMarker: 'checkpoint-rewind',
                checkpointId,
            });
            recordTraceMarker({ kind: 'checkpoint-rewind', payload: { marker: 'checkpoint-rewind', checkpointId } });
            opts.onCompletionEvent?.(`Rewound files to checkpoint ${checkpointId}`);
        };

        const waitForForegroundRelease = (turn: NonNullable<typeof foregroundTurn>) =>
            waitForAbort(AbortSignal.any([abortSignal, turn.released.signal]));

        const startForegroundTurn = () => {
            idleInput.abort();
            awaitingNextTurnStart = false;
            didFinalizeTurn = false;
            resetForegroundTurn();
            foregroundTurn = createForegroundTurn();
        };

        const scheduleNextMessagePump = () => {
            if (nextMessagePump) return;

            nextMessagePump = (async () => {
                try {
                    while (!abortSignal.aborted) {
                        const waitingForTurn = foregroundTurn;
                        const selection: PendingInputSelection = {
                            signal: AbortSignal.any([abortSignal, waitingForTurn?.released.signal ?? idleInput.signal]),
                            accepts: (action) => !waitingForTurn || action === 'steer' || action === 'interrupt_and_send',
                        };
                        const selected = await Promise.race([
                            opts.nextMessage(selection).then((prompt) => {
                                if (prompt) {
                                    promptSettlements.track(prompt);
                                    if (abortSignal.aborted) promptSettlements.rejectBeforeEffect(prompt);
                                }
                                return prompt;
                            }),
                            inputAborted,
                        ]);
                        if (selected === ABORTED || abortSignal.aborted) return;
                        if (!selected) {
                            if (selection.signal.aborted) continue;
                            endProviderInput();
                            return;
                        }

                        const activeTurn = foregroundTurn;
                        const action = selected.pendingProviderAction;
                        const steerTargetIsUnavailable = () => !waitingForTurn
                            || foregroundTurn !== waitingForTurn
                            || waitingForTurn.closing;
                        if (action === 'steer' && steerTargetIsUnavailable()) {
                            promptSettlements.rejectBeforeEffect(selected, 'steering_unavailable');
                            continue;
                        }
                        const prepare = selected.prepareForProvider;
                        const finalize = prepare
                            ? await prepareInput(selected, () => prepare(abortSignal))
                            : null;
                        if (finalize === ABORTED || abortSignal.aborted) return;
                        if (finalize === PREPARATION_REJECTED) continue;

                        if (action === 'interrupt_and_send' && activeTurn && foregroundTurn === activeTurn
                            && (!waitingForTurn || waitingForTurn === activeTurn)) {
                            const release = waitForForegroundRelease(activeTurn);
                            const requested = await Promise.race([
                                requestForegroundInterrupt(activeTurn, 'pending-interrupt-and-send'),
                                release,
                            ]);
                            if (requested === false && !activeTurn.closing) {
                                promptSettlements.rejectBeforeEffect(selected);
                                continue;
                            }
                            await release;
                        }
                        // Replay-seed finalization and live SDK settings belong to the replacement.
                        while (action !== 'steer' && foregroundTurn && !abortSignal.aborted) {
                            await waitForForegroundRelease(foregroundTurn);
                        }
                        if (abortSignal.aborted) return;
                        if (action === 'steer' && steerTargetIsUnavailable()) {
                            promptSettlements.rejectBeforeEffect(selected, 'steering_unavailable');
                            continue;
                        }

                        const next = finalize ? await prepareInput(selected, finalize) : selected;
                        if (next === ABORTED || abortSignal.aborted) return;
                        if (next === PREPARATION_REJECTED) continue;
                        promptSettlements.replaceUnsubmitted(selected, next);
                        if (!next) {
                            endProviderInput();
                            return;
                        }
                        const startsTurn = next.pendingProviderAction !== 'steer';
                        while (startsTurn && foregroundTurn && !abortSignal.aborted) {
                            await waitForForegroundRelease(foregroundTurn);
                        }
                        if (abortSignal.aborted) return;
                        if (!startsTurn && steerTargetIsUnavailable()) {
                            promptSettlements.rejectBeforeEffect(next, 'steering_unavailable');
                            continue;
                        }
                        const nextSpecial = parseSpecialCommand(next.message);
                        const localCommand = nextSpecial.type === 'clear' ? { type: 'clear' } as const
                            : parseCheckpointsCommand(next.message) ?? parseRewindCommand(next.message);
                        if (localCommand) {
                            const completesLocalTurn = !foregroundTurn;
                            if (startsTurn) await opts.onProviderPromptStarted?.(next.mode);
                            if (abortSignal.aborted) return;
                            if (localCommand.type === 'clear') {
                                await completeClaudeRemoteClear(opts, () => promptSettlements.accept(next));
                                endProviderInput();
                                return;
                            }
                            await handleFileCheckpointCommand(next, localCommand);
                            if (completesLocalTurn && !foregroundTurn) await opts.onReady();
                            continue;
                        }

                        mode = next.mode;
                        try {
                            await applyRuntimeSettingsUpdatesIfNeeded(resolveDesiredRuntimeSettingsSnapshot(next.mode));
                        } catch (error) {
                            reportRuntimeSettingsFailure(error, true);
                            promptSettlements.rejectBeforeEffect(next);
                            continue;
                        }

                        if (startsTurn) {
                            await opts.onBeforeProviderPrompt?.();
                            // Claude can begin an autonomous reaction while this prompt's settings
                            // or credentials are being prepared. The native turn retains ownership
                            // until its own result, even if this batch was collected while idle.
                            while (foregroundTurn && !abortSignal.aborted) {
                                await waitForForegroundRelease(foregroundTurn);
                            }
                        }
                        if (abortSignal.aborted) return;
                        if (!startsTurn && steerTargetIsUnavailable()) {
                            promptSettlements.rejectBeforeEffect(next, 'steering_unavailable');
                            continue;
                        }
                        lastTurnFlushSummary = null;
                        if (startsTurn) startForegroundTurn();
                        if (nextSpecial.type === 'compact') {
                            isCompactCommand = true;
                            emitManualCompactionStarted();
                        }

                        messages.push({
                            type: 'user',
                            uuid: promptSettlements.submit(next),
                            session_id: '',
                            parent_tool_use_id: null,
                            message: {
                                role: 'user',
                                content: [{ type: 'text', text: next.message }],
                            },
                        });

                        const turnStarted = startsTurn ? opts.onProviderPromptStarted?.(next.mode) : undefined;
                        updateThinking(true);
                        opts.onInFlightSteerAvailabilityChange?.(true);
                        await turnStarted;
                    }
                } finally {
                    nextMessagePump = null;
                }
            })();
        };

        const beginForegroundSettlement = () => {
            const turn = foregroundTurn;
            if (turn) turn.closing = true;
            opts.onInFlightSteerAvailabilityChange?.(false);
            return turn;
        };

        const finishForegroundSettlement = async (
            turn: typeof foregroundTurn,
            outcome?: 'interrupted',
        ) => {
            if (outcome) {
                // The Session publishes turn_aborted before the thinking edge can complete it.
                await opts.onReady(outcome);
                updateThinking(false);
            } else {
                await opts.onReady();
            }
            if (foregroundTurn === turn) {
                idleInput = new AbortController();
                foregroundTurn = null;
            }
            turn?.released.abort();
            scheduleNextMessagePump();
        };

        const finalizeCurrentTurn = async (params?: {
            completionEvent?: ClaudeCompletionEvent;
            publishResultFallback?: () => void;
        }) => {
            if (didFinalizeTurn) return;
            didFinalizeTurn = true;
            awaitingNextTurnStart = true;
            const settledTurn = beginForegroundSettlement();
            updateThinking(false);
            lastTurnFlushSummary = await flushStreamedTranscriptWriter('turn-end');
            turnDiagnostics.didDurablyFlushAssistantTextThisTurn = lastTurnFlushSummary?.assistantRoot.didDurablyFlush === true;
            logger.debug('[claudeRemoteAgentSdk] Turn summary', {
                ...turnDiagnostics,
                didPublishAssistantTextThisTurn,
            });
            await reconcileClaudeRuntimeActivity({
                ...runtimeActivityEffectParams,
                reason: 'claude_agent_sdk_foreground_finalized',
            });
            didSettleRuntimeActivityForCurrentTurn = true;
            resetTurnDiagnostics();
            if (params?.completionEvent) {
                opts.onCompletionEvent?.(params.completionEvent);
            }
            params?.publishResultFallback?.();
            await finishForegroundSettlement(settledTurn);
        };

        const reconcileRuntimeActivityForResult = async (interruptedReason?: ForegroundInterrupt['reason']) => {
            if (!hasActiveProviderTasks()) {
                detachedTaskInterruptId = null;
            }
            if (interruptedReason) {
                // A replacement prompt waits for this settlement, so do not wait for earlier rows' acknowledgements.
                lastTurnFlushSummary = await flushStreamedTranscriptWriter('abort', interruptedReason);
            } else {
                updateThinking(false);
                lastTurnFlushSummary = await flushStreamedTranscriptWriter('turn-end');
            }
            turnDiagnostics.didDurablyFlushAssistantTextThisTurn = lastTurnFlushSummary?.assistantRoot.didDurablyFlush === true;
            logger.debug('[claudeRemoteAgentSdk] Turn result summary', {
                ...turnDiagnostics,
                didPublishAssistantTextThisTurn,
                resultObserved: true,
                activeProviderTaskBlockers: providerActivityLedger.getActiveProviderTaskBlockers(),
                activeProviderTaskCount: providerActivityLedger.getActiveProviderTaskCount(),
            });
            await reconcileClaudeRuntimeActivity({
                ...runtimeActivityEffectParams,
                reason: 'claude_agent_sdk_foreground_result',
            });
            didSettleRuntimeActivityForCurrentTurn = true;
            resetTurnDiagnostics();
        };

        const releaseCurrentTurnForResult = async (params: {
            interruptedReason?: ForegroundInterrupt['reason'];
            publishResultFallback?: () => void;
        }) => {
            if (didFinalizeTurn || didReleaseTurnForResult) return;
            didReleaseTurnForResult = true;
            const settledTurn = beginForegroundSettlement();
            await reconcileRuntimeActivityForResult(params.interruptedReason);
            params.publishResultFallback?.();
            await finishForegroundSettlement(settledTurn, params.interruptedReason ? 'interrupted' : undefined);
        };

        const finalizeSubagentTurn = async () => {
            lastTurnFlushSummary = await flushStreamedTranscriptWriter('turn-end');
            logger.debug('[claudeRemoteAgentSdk] Subagent turn summary', {
                ...turnDiagnostics,
                didPublishAssistantTextThisTurn,
            });
            resetTurnDiagnostics();
            await opts.onSubagentFlush?.();
        };

        const noteTerminalProviderTask = async (
            activity: Readonly<{ type: 'terminal'; sessionId: string; taskId: string }>,
            options: { flushSubagent: boolean },
        ): Promise<boolean> => {
            const taskId = activity.taskId;
            publishClaudeProviderTaskRuntimeActivity({
                ...runtimeActivityEffectParams,
                activity,
            });
            if (taskId === detachedTaskInterruptId) {
                detachedTaskInterruptId = resolveReplacementProviderTaskInterruptId(taskId);
            }
            if (options.flushSubagent) {
                await finalizeSubagentTurn();
            }
            return true;
        };

        const reopenForegroundTurn = async (): Promise<void> => {
            startForegroundTurn();
            await opts.onProviderPromptStarted?.();
            updateThinking(true);
            opts.onInFlightSteerAvailabilityChange?.(true);
        };

        opts.onInFlightSteerAvailabilityChange?.(true);
        scheduleNextMessagePump();

        // Fire-and-forget capability publication.
        // This must not block the main streaming loop.
        const onCapabilities = opts.onCapabilities;
        if (onCapabilities) {
            void (async () => {
                try {
                    const [commandsResult, modelsResult] = await Promise.allSettled([
                        (response as any).supportedCommands?.(),
                        (response as any).supportedModels?.(),
                    ]);

                    const commandsRaw = commandsResult.status === 'fulfilled' ? commandsResult.value : null;
                    const modelsRaw = modelsResult.status === 'fulfilled' ? modelsResult.value : null;

                    const commandDetails = normalizeAvailableCommands(commandsRaw);

                    onCapabilities({
                        ...(Array.isArray(commandsRaw)
                            ? {
                                slashCommands: commandDetails.map((command) => command.command),
                                slashCommandDetails: commandDetails,
                            }
                            : {}),
                        ...(Array.isArray(modelsRaw) ? { models: modelsRaw } : {}),
                    });
                } catch {
                    // ignore
                }
            })();
        }

        let unpublishedLaunchEffort = resolvedUltracode ? 'xhigh' : queryOptions.effort;
        for await (const message of response as any) {
            const observedModelId = isReplaySdkMessage(message) ? null : readClaudeMainChainAssistantModelId(message);
            if (observedModelId) {
                const launchEffort = unpublishedLaunchEffort;
                unpublishedLaunchEffort = undefined;
                opts.onEffectiveModel?.({
                    modelId: observedModelId,
                    ...(typeof launchEffort === 'string' ? { reasoningEffort: launchEffort } : {}),
                });
            }
            // If we reconstructed tool blocks from stream events, prefer the assembled SDK message when it arrives
            // (avoid double-emitting the same tool_use/tool_result).
            //
            // Important: Claude Code can emit system/status/progress messages between stream_event stop and the
            // assembled assistant/user message. Do not flush pending tool blocks on those intermediary messages.
            // Publish earlier buffered output before a native echo or result settles Pending input.
            const incomingMessageType = (message as any)?.type;
            if (incomingMessageType === 'assistant' || incomingMessageType === 'user' || incomingMessageType === 'result') {
                flushBufferedStreamEventAssistantMessage(message);
                for (const [key, pendingToolUseMessage] of Array.from(pendingToolUseMessages.entries())) {
                    if (messageContainsToolUseId(message, pendingToolUseMessage.toolUseId)) {
                        pendingToolUseMessages.delete(key);
                    } else if (
                        incomingMessageType === 'user'
                        && pendingToolResultMessages.get(key)?.toolUseId !== pendingToolUseMessage.toolUseId
                        && !messageContainsToolResultForToolUseId(message, pendingToolUseMessage.toolUseId)
                    ) {
                        // Keep buffering until the assembled call arrives or a matching result proves it ran.
                        continue;
                    } else {
                        const deduped = stripSeenToolBlocksFromMessage(pendingToolUseMessage.message, seen);
                        if (deduped) {
                            emitMessage(deduped, { defaultUuid: pendingToolUseMessage.toolUseId });
                            recordSeenToolBlocks(deduped, seen);
                        }
                        pendingToolUseMessages.delete(key);
                    }
                }
                for (const [key, pendingToolResultMessage] of Array.from(pendingToolResultMessages.entries())) {
                    if (messageContainsToolResultForToolUseId(message, pendingToolResultMessage.toolUseId)) {
                        pendingToolResultMessages.delete(key);
                    } else {
                        const deduped = stripSeenToolBlocksFromMessage(pendingToolResultMessage.message, seen);
                        if (deduped) {
                            emitMessage(deduped, { defaultUuid: pendingToolResultMessage.toolUseId });
                            recordSeenToolBlocks(deduped, seen);
                        }
                        pendingToolResultMessages.delete(key);
                    }
                }
            }

            const promptAcceptance = promptSettlements.observeProviderMessage(message, admitStreamedOutputBeforeAcceptance);
            const isAcceptedPromptEcho = typeof promptAcceptance === 'boolean' ? promptAcceptance : await promptAcceptance;
            const inboundType = (() => {
                if (!message || typeof message !== 'object') return 'unknown';
                const raw = (message as any).type;
                return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : 'unknown';
            })();
            if (
                !isAcceptedPromptEcho
                && foregroundTurn?.interrupt
                && message?.parent_tool_use_id == null
                && !isReplaySdkMessage(message)
                && typeof message?.session_id === 'string'
                && providerActivityLedger.isOwnedSessionId(message.session_id)
                && isClaudeRequestInterruptedMessage(message)
            ) {
                foregroundTurn.interrupt.observedInterruption = true;
                // The text this interrupt cut short precedes the marker, so queue it first.
                await flushStreamedTranscriptWriter('abort', foregroundTurn.interrupt.reason);
            }
            shapeLogger.log(`inbound:${inboundType}`, message);
            if (inboundType === 'stream_event') {
                turnDiagnostics.streamEventCount += 1;
            } else if (inboundType === 'assistant') {
                turnDiagnostics.assistantMessageCount += 1;
            } else if (inboundType === 'user') {
                turnDiagnostics.userMessageCount += 1;
            } else if (inboundType === 'result') {
                turnDiagnostics.resultMessageCount += 1;
            } else if (inboundType === 'system') {
                turnDiagnostics.systemMessageCount += 1;
            } else {
                turnDiagnostics.unknownMessageCount += 1;
            }

            const runtimeAuthFailure = classifyClaudeConnectedServiceRuntimeAuthFailure({ error: message });
            if (runtimeAuthFailure) {
                const retryDecision = resolveClaudeRuntimeAuthRetryDecision(message);
                if (retryDecision.action === 'await_provider_retry') {
                    emitMessage(message as SDKMessage);
                    continue;
                }
                await opts.onRuntimeAuthFailureEvent?.(message);
                emitMessage(message as SDKMessage);
                return;
            } else {
                const quotaEvidence = mapClaudeRateLimitEventToQuotaEvidence(message);
                if (quotaEvidence.length > 0) {
                    await opts.onQuotaEvidence?.(quotaEvidence);
                }
                const rateLimitDetails = mapClaudeProviderFailureToUsageDetails(message);
                if (rateLimitDetails) {
                    await opts.onRateLimitEvent?.(rateLimitDetails);
                }
            }
            if (inboundType === 'rate_limit_event') {
                continue;
            }

            if (message && typeof message === 'object' && (message as any).type === 'stream_event') {
                // Resume can emit an earlier result before processing the supplied prompt.
                // A new live root message proves foreground work restarted; late deltas and
                // child output alone must not reopen an already completed turn.
                const isLiveOwnedRootStreamEvent = (
                    !isReplaySdkMessage(message)
                    && message.parent_tool_use_id === null
                    && typeof message.session_id === 'string'
                    && message.session_id.trim().length > 0
                    && providerActivityLedger.isOwnedSessionId(message.session_id)
                );
                const streamEventType = message.event?.type;
                if (isLiveOwnedRootStreamEvent && !foregroundTurn && streamEventType === 'message_start') {
                    await reopenForegroundTurn();
                }
                const clearFinalizeGuardForNextTurnStart = () => {
                    // Claude can emit the next turn's assistant output exclusively via stream_event
                    // messages (no assembled assistant/user message). If we finalized the previous
                    // turn (e.g. after a standalone /compact command), we still need to clear the
                    // "result finalize" guard so the next `result` message can finalize and allow
                    // queued prompts to continue flowing.
                    if (awaitingNextTurnStart && didFinalizeTurn) {
                        awaitingNextTurnStart = false;
                        didFinalizeTurn = false;
                    }
                };

                const toolUseStart = extractToolUseStartFromStreamEvent(message);
                if (toolUseStart) {
                    clearFinalizeGuardForNextTurnStart();
                    await flushStreamedTranscriptWriter('tool-call-boundary');
                    flushBufferedStreamEventAssistantMessage(message);
                    const { key, sessionId, parentToolUseId } = buildStreamEventToolBlockKey(message);
                    streamingToolUses.set(key, {
                        sessionId,
                        parentToolUseId,
                        id: toolUseStart.id,
                        name: toolUseStart.name,
                        inputJson: '',
                        initialInput: toolUseStart.input,
                    });
                    continue;
                }

                const toolResultStart = extractToolResultStartFromStreamEvent(message);
                if (toolResultStart) {
                    clearFinalizeGuardForNextTurnStart();
                    flushBufferedStreamEventAssistantMessage(message);
                    const { key, sessionId, parentToolUseId } = buildStreamEventToolBlockKey(message);
                    streamingToolResults.set(key, {
                        sessionId,
                        parentToolUseId,
                        toolUseId: toolResultStart.toolUseId,
                        content: toolResultStart.content ?? '',
                        isError: toolResultStart.isError ?? false,
                    });
                    continue;
                }

                const thinkingStart = extractThinkingStartFromStreamEvent(message);
                if (thinkingStart) {
                    clearFinalizeGuardForNextTurnStart();
                    const buffered = ensureBufferedStreamEventAssistantMessage(message);
                    buffered.thinking += thinkingStart;
                    turnDiagnostics.streamedThinkingDeltaChars += thinkingStart.length;
                    const sidechainId = normalizeSidechainIdForStream(message);
                    appendStreamedTextAwaitingAssembly(streamedThinkingTextAwaitingAssembly, sidechainId, thinkingStart);
                    streamedTranscriptWriter?.appendThinkingDelta(thinkingStart, { sidechainId });
                    continue;
                }

                const textStart = extractTextStartFromStreamEvent(message);
                if (textStart) {
                    clearFinalizeGuardForNextTurnStart();
                    const { key } = buildStreamEventToolBlockKey(message);
                    const streamingToolResult = streamingToolResults.get(key) ?? null;
                    if (!streamingToolResult) {
                        const buffered = ensureBufferedStreamEventAssistantMessage(message);
                        buffered.text += textStart;
                        turnDiagnostics.streamedTextDeltaChars += textStart.length;
                        const sidechainId = normalizeSidechainIdForStream(message);
                        appendStreamedTextAwaitingAssembly(streamedAssistantTextAwaitingAssembly, sidechainId, textStart);
                        streamedTranscriptWriter?.appendAssistantDelta(textStart, { sidechainId });
                    } else {
                        streamingToolResult.content += textStart;
                        turnDiagnostics.streamedToolUseDeltaChars += textStart.length;
                    }
                    continue;
                }

                const toolUseInputDelta = extractToolUseInputJsonDeltaFromStreamEvent(message);
                if (toolUseInputDelta) {
                    clearFinalizeGuardForNextTurnStart();
                    const { key } = buildStreamEventToolBlockKey(message);
                    const streamingToolUse = streamingToolUses.get(key);
                    if (streamingToolUse) {
                        streamingToolUse.inputJson += toolUseInputDelta;
                        turnDiagnostics.streamedToolUseDeltaChars += toolUseInputDelta.length;
                        continue;
                    }
                }

                const thinkingDelta = extractThinkingDeltaFromStreamEvent(message);
                if (thinkingDelta) {
                    clearFinalizeGuardForNextTurnStart();
                    const buffered = ensureBufferedStreamEventAssistantMessage(message);
                    buffered.thinking += thinkingDelta;
                    turnDiagnostics.streamedThinkingDeltaChars += thinkingDelta.length;
                    const sidechainId = normalizeSidechainIdForStream(message);
                    appendStreamedTextAwaitingAssembly(streamedThinkingTextAwaitingAssembly, sidechainId, thinkingDelta);
                    streamedTranscriptWriter?.appendThinkingDelta(thinkingDelta, { sidechainId });
                    continue;
                }

                const textDelta = extractTextDeltaFromStreamEvent(message);
                if (textDelta) {
                    clearFinalizeGuardForNextTurnStart();
                    const { key } = buildStreamEventToolBlockKey(message);
                    const streamingToolResult = streamingToolResults.get(key) ?? null;
                    if (!streamingToolResult) {
                        const buffered = ensureBufferedStreamEventAssistantMessage(message);
                        buffered.text += textDelta;
                        turnDiagnostics.streamedTextDeltaChars += textDelta.length;
                        const sidechainId = normalizeSidechainIdForStream(message);
                        appendStreamedTextAwaitingAssembly(streamedAssistantTextAwaitingAssembly, sidechainId, textDelta);
                        streamedTranscriptWriter?.appendAssistantDelta(textDelta, { sidechainId });
                    } else {
                        streamingToolResult.content += textDelta;
                        turnDiagnostics.streamedToolUseDeltaChars += textDelta.length;
                    }
                    continue;
                }

                if (isContentBlockStopStreamEvent(message)) {
                    const { key } = buildStreamEventToolBlockKey(message);
                    const streamingToolUse = streamingToolUses.get(key) ?? null;
                    if (streamingToolUse) {
                        if (seen.toolUseIds.has(streamingToolUse.id)) {
                            streamingToolUses.delete(key);
                            continue;
                        }
                        const inputFromJson = (() => {
                            const raw = streamingToolUse.inputJson.trim();
                            if (!raw) return null;
                            try {
                                return JSON.parse(raw) as unknown;
                            } catch {
                                return null;
                            }
                        })();

                        pendingToolUseMessages.set(key, {
                            toolUseId: streamingToolUse.id,
                            message: {
                                type: 'assistant',
                                session_id: streamingToolUse.sessionId,
                                parent_tool_use_id: streamingToolUse.parentToolUseId,
                                uuid: streamingToolUse.id,
                                message: {
                                    role: 'assistant',
                                    content: [
                                        {
                                            type: 'tool_use',
                                        id: streamingToolUse.id,
                                        name: streamingToolUse.name,
                                        input: inputFromJson ?? streamingToolUse.initialInput ?? {},
                                    },
                                ],
                            },
                        } as any,
                        });

                        streamingToolUses.delete(key);
                        continue;
                    }

                    const streamingToolResult = streamingToolResults.get(key) ?? null;
                    if (streamingToolResult) {
                        if (seen.toolResultIds.has(streamingToolResult.toolUseId)) {
                            streamingToolResults.delete(key);
                            continue;
                        }
                        pendingToolResultMessages.set(key, {
                            toolUseId: streamingToolResult.toolUseId,
                            message: {
                                type: 'user',
                                session_id: streamingToolResult.sessionId,
                                parent_tool_use_id: streamingToolResult.parentToolUseId,
                                uuid: streamingToolResult.toolUseId,
                                message: {
                                    role: 'user',
                                    content: [
                                        {
                                        type: 'tool_result',
                                        tool_use_id: streamingToolResult.toolUseId,
                                        content: streamingToolResult.content,
                                        is_error: Boolean((streamingToolResult as any).isError),
                                    },
                                ],
                            },
                        } as any,
                        });
                        streamingToolResults.delete(key);
                        continue;
                    }
                }

                if (isMessageStopStreamEvent(message)) {
                    flushBufferedStreamEventAssistantMessage(message);
                }

                continue;
            }

                const sdkMessage = message as SDKMessage;
                if (isCompactHookLocalCommandStdout(sdkMessage)) continue;
                const deduped = stripSeenToolBlocksFromMessage(sdkMessage, seen);
                if (!deduped) continue;

                // Reopen before publication accounting so the reset clears only the previous turn's evidence.
                const isLiveOwnedRootToolUseAssistant = isLiveOwnedRootAssistantToolUseMessage(
                    message,
                    deduped,
                    (sessionId) => providerActivityLedger.isOwnedSessionId(sessionId),
                );
                if (isLiveOwnedRootToolUseAssistant && !foregroundTurn) {
                    await reopenForegroundTurn();
                }

                let messageToEmit = deduped;
                if (incomingMessageType === 'assistant' && streamedTranscriptWriter) {
                    const { assistantText, thinkingText } = extractAssistantAndThinkingTextFromAssistantMessage(deduped);
                    const sidechainId = normalizeSidechainIdForStream(deduped);
                    let stripThinkingText = false;
                    let stripAssistantText = false;
                    if (typeof thinkingText === 'string' && thinkingText.length > 0) {
                        const didOverrideLiveSegment = streamedTranscriptWriter.overrideThinkingText(thinkingText, { sidechainId });
                        stripThinkingText = streamedThinkingTextAwaitingAssembly.get(sidechainId) === thinkingText
                            || didOverrideLiveSegment;
                    }
                    if (typeof assistantText === 'string' && assistantText.length > 0) {
                        const didOverrideLiveSegment = streamedTranscriptWriter.overrideAssistantText(assistantText, { sidechainId });
                        stripAssistantText = streamedAssistantTextAwaitingAssembly.get(sidechainId) === assistantText
                            || didOverrideLiveSegment;
                    }
                    streamedThinkingTextAwaitingAssembly.delete(sidechainId);
                    streamedAssistantTextAwaitingAssembly.delete(sidechainId);
                    messageToEmit = stripCoveredAssistantBlocks({
                        message: deduped,
                        stripAssistantText,
                        stripThinkingText,
                    });
                    markAssistantTextPublished(assistantText, sidechainId);
                } else if (incomingMessageType === 'assistant') {
                    markAssistantTextPublished(
                        extractAssistantText(deduped),
                        normalizeSidechainIdForStream(deduped),
                    );
                }

                // Pending owns the visible user message; the native acknowledgment can
                // contain provider-only replay context and must not become another message.
                if (!isAcceptedPromptEcho) emitMessage(messageToEmit);
                recordSeenToolBlocks(messageToEmit, seen);

                if (
                    awaitingNextTurnStart &&
                    didFinalizeTurn &&
                    (
                        incomingMessageType === 'assistant'
                        || incomingMessageType === 'user'
                        || incomingMessageType === 'result'
                    )
                ) {
                    awaitingNextTurnStart = false;
                    didFinalizeTurn = false;
                }

                const providerTaskFacts = isReplaySdkMessage(message)
                    ? null
                    : normalizeClaudeProviderTaskEvent(message);
                // A typed row that NAMES another session is not this runtime's to stop, read from
                // the same ownership owner the admission gate uses (PLAN 4.9.1 step 2). The target
                // stays deliberately broader than Activity membership - a task with no session id
                // is still actionable - but adopting a provably foreign one would ask the provider
                // to kill someone else's work AND silently replace the interrupt that stops ours.
                const isForeignProviderTaskRow = (
                    providerTaskFacts?.activity != null
                    && !providerActivityLedger.isOwnedSessionId(providerTaskFacts.activity.sessionId)
                );
                // A foreign row simply has no target here; the row itself still flows through every
                // handler below exactly as before.
                const providerTaskInterruptTarget = isForeignProviderTaskRow
                    ? null
                    : providerTaskFacts?.interruptTarget ?? null;
                if (providerTaskInterruptTarget?.type === 'active') {
                    const taskId = providerTaskInterruptTarget.taskId;
                    detachedTaskInterruptId = taskId;
                } else if (
                    providerTaskInterruptTarget?.type === 'terminal'
                    && providerTaskFacts?.activity === null
                ) {
                    const taskId = providerTaskInterruptTarget.taskId;
                    if (detachedTaskInterruptId === taskId) {
                        detachedTaskInterruptId = resolveReplacementProviderTaskInterruptId(taskId);
                    }
                }

                if (message && message.type === 'system') {
                    const system = message as SDKSystemMessage;
                    const subtype = (system as any).subtype;
                    const taskActivity = providerTaskFacts?.activity ?? null;

                    if (taskActivity) {
                        if (taskActivity.type === 'started') {
                            publishClaudeProviderTaskRuntimeActivity({
                                ...runtimeActivityEffectParams,
                                activity: taskActivity,
                            });
                        } else if (taskActivity.type === 'progress') {
                            publishClaudeProviderTaskRuntimeActivity({
                                ...runtimeActivityEffectParams,
                                activity: taskActivity,
                            });
                        } else if (taskActivity.type === 'terminal') {
                            await noteTerminalProviderTask(taskActivity, {
                                flushSubagent: subtype === 'task_notification',
                            });
                        }
                    }

                    if (subtype === 'init' || subtype === 'compact_boundary') {
                        if (system.session_id) {
                            const transcriptPath = latestClaudeSessionId === system.session_id ? latestTranscriptPath : null;
                            logger.debug(
                                subtype === 'compact_boundary'
                                    ? '[claudeRemoteAgentSdk] Compact boundary'
                                    : '[claudeRemoteAgentSdk] Session initialized',
                                {
                                    claudeSessionId: system.session_id,
                                    transcriptPath,
                                },
                            );
                            recordSessionFound(system.session_id, {
                                ...(transcriptPath ? { transcript_path: transcriptPath, transcriptPath } : {}),
                                ...(subtype === 'compact_boundary' ? { source: 'compact' } : {}),
                            });
                        }

                        if (subtype === 'compact_boundary') {
                            const wasStandaloneCompactCommand = isCompactCommand;
                            const providerEventId = readCompactBoundaryEventIdentity(system as Record<string, unknown>);
                            const completionEvent = buildClaudeCompactionCompletedEvent({
                                lifecycleId: activeCompactionLifecycleId
                                    ?? providerEventId
                                    ?? nextCompactionLifecycleId(system.session_id),
                                source: 'provider-event',
                                ...(providerEventId ? { providerEventId } : {}),
                                providerSessionId: typeof system.session_id === 'string' ? system.session_id : undefined,
                                ...readCompactBoundaryMetadata(system as Record<string, unknown>),
                            });
                            activeCompactionLifecycleId = null;
                            isCompactCommand = false;
                            if (wasStandaloneCompactCommand) {
                                await finalizeCurrentTurn({ completionEvent });
                            } else {
                                opts.onCompletionEvent?.(completionEvent);
                            }
                        } else if (isCompactCommand) {
                            emitCompactionCompleted();
                            isCompactCommand = false;
                            await finalizeCurrentTurn();
                        }
                    }
                }

            if (message && message.type === 'user') {
                const msg = message as any;
                if (
                    enableFileCheckpointing &&
                    isUserTextMessage(msg) &&
                    typeof msg.uuid === 'string' &&
                    msg.uuid.length > 0 &&
                    msg.uuid !== lastCheckpointId
                ) {
                    lastCheckpointId = msg.uuid;
                    recordCheckpointId(msg.uuid);
                    opts.onCheckpointCaptured?.(msg.uuid);
                }
                if (msg.message?.role === 'user' && Array.isArray(msg.message.content)) {
                    for (const c of msg.message.content) {
                        if (
                            c.type === 'tool_result'
                            && c.tool_use_id
                            && opts.isAborted(c.tool_use_id)
                            && !foregroundTurn?.interrupt
                        ) {
                            logger.debug('[claudeRemoteAgentSdk] Tool aborted, exiting claudeRemoteAgentSdk');
                            return;
                        }
                    }
                }
            }

            if (message && message.type === 'result') {
                // Init allocates the native identity before its JSONL exists.
                // A completed turn can now prove it at the existing Session owner.
                if (latestClaudeSessionId) {
                    recordSessionFound(latestClaudeSessionId, latestTranscriptPath
                        ? { transcript_path: latestTranscriptPath, transcriptPath: latestTranscriptPath }
                        : undefined);
                }
                const failure = readClaudeSdkResultFailure(message);
                const retainForeground = promptSettlements.shouldRetainForegroundForResult(message);
                const resultTurn = foregroundTurn;
                const interrupt = resultTurn?.interrupt;
                const interruptedReason = interrupt
                    && isLivePrimaryClaudeProviderMessage(message, providerActivityLedger.isOwnedSessionId)
                    && (interrupt.observedInterruption || (
                        message.subtype === 'error_during_execution'
                        && (readClaudeSdkResultText(message)?.split('\n').some(isClaudeSdkInterruptResultText)
                            || (Array.isArray(message.errors) && message.errors.some(isClaudeSdkInterruptResultText)))
                    )
                    ) ? interrupt.reason : undefined;
                if (interruptedReason && resultTurn) {
                    // This ordered result consumes the evidence even when another submitted
                    // prompt keeps the foreground active.
                    didRequestTurnInterrupt = true;
                    resultTurn.interrupt = null;
                }
                if (interruptedReason && !retainForeground) {
                    isCompactCommand = false;
                    activeCompactionLifecycleId = null;
                    await releaseCurrentTurnForResult({ interruptedReason });
                    continue;
                }
                if (failure && !retainForeground) {
                    beginForegroundSettlement();
                    await opts.onProviderTurnFailed?.(failure);
                    await reconcileRuntimeActivityForResult();
                    throw failure;
                }
                if (failure && !interruptedReason) opts.onCompletionEvent?.(failure.message);

                const resultText = readClaudeSdkResultText(message);
                if (!interruptedReason && !streamedTranscriptWriter && !didPublishAssistantTextThisTurn && resultText) {
                    const { key, sessionId, parentToolUseId } = buildBufferedStreamEventAssistantMessageKey(message);
                    bufferedStreamEventAssistantMessages.set(key, {
                        sessionId,
                        parentToolUseId,
                        text: resultText,
                        thinking: '',
                        lastUuid: typeof (message as any).uuid === 'string' ? (message as any).uuid : null,
                    });
                    flushBufferedStreamEventAssistantMessage(message);
                }

                if (retainForeground) {
                    // Preserve output from earlier or partially answered work until the submitted
                    // prompts have outcomes. Session backlog alone does not identify those prompts.
                    // Finish local transcript admission before continuing the already submitted prompts.
                    lastTurnFlushSummary = interruptedReason
                        ? await flushStreamedTranscriptWriter('abort', interruptedReason)
                        : await flushStreamedTranscriptWriter('turn-end');
                    if (!interruptedReason) maybeEmitResultAssistantFallback(message, resultText);
                    if (!didReleaseTurnForResult && !didFinalizeTurn) resetForegroundTurn();
                    if (isCompactCommand) {
                        emitCompactionCompleted();
                        isCompactCommand = false;
                    }
                    await reconcileClaudeRuntimeActivity({
                        ...runtimeActivityEffectParams,
                        reason: 'claude_agent_sdk_result_with_queued_user_turns',
                    });
                    continue;
                }

                const publishResultFallback = () => {
                    maybeEmitResultAssistantFallback(message, resultText);
                };
                if (didFinalizeTurn || didReleaseTurnForResult) {
                    publishResultFallback();
                } else {
                    if (isCompactCommand) {
                        isCompactCommand = false;
                        await finalizeCurrentTurn({
                            completionEvent: buildClaudeCompactionCompletedEvent({
                                lifecycleId: activeCompactionLifecycleId ?? nextCompactionLifecycleId(),
                                source: 'provider-event',
                            }),
                            publishResultFallback,
                        });
                        activeCompactionLifecycleId = null;
                    } else {
                        await releaseCurrentTurnForResult({ publishResultFallback });
                    }
                }
            }
        }
	    } catch (e) {
	        if (e instanceof AgentSdkAbortError) {
	            logger.debug('[claudeRemoteAgentSdk] Aborted');
	            return;
	        }
        runtimeFailure = { error: e };
        if (e && typeof e === 'object') {
            const err = e as any;
            const existing = err.happierClaudeCodeArtifacts;
            const artifacts =
                existing && typeof existing === 'object' && !Array.isArray(existing)
                    ? (existing as Record<string, unknown>)
                    : ({} as Record<string, unknown>);

            if (artifacts.debugFilePath === undefined) artifacts.debugFilePath = debugFilePath ?? null;
            if (artifacts.stderrFilePath === undefined) artifacts.stderrFilePath = stderrAppender?.path ?? null;

            const debugPath = typeof artifacts.debugFilePath === 'string' ? artifacts.debugFilePath : null;
            const stderrPath = typeof artifacts.stderrFilePath === 'string' ? artifacts.stderrFilePath : null;

            if (typeof artifacts.debugTail !== 'string') {
                artifacts.debugTail = debugPath
                    ? await readTailTextFile({ path: debugPath, maxBytes: configuration.filesReadMaxBytes }).catch(() => '')
                    : '';
            }
            if (typeof artifacts.stderrTail !== 'string') {
                artifacts.stderrTail = stderrPath
                    ? await readTailTextFile({ path: stderrPath, maxBytes: configuration.filesReadMaxBytes }).catch(() => '')
                    : '';
            }

            err.happierClaudeCodeArtifacts = artifacts;
        }
        throw e;
    } finally {
        abortController.abort();
        disposeProviderMessageObservation?.();
        await opts.setPermissionModeApplier?.(null);
        opts.onInFlightSteerAvailabilityChange?.(false);
        opts.setUserMessageSender?.(null);
        opts.setTurnInterrupt?.(null);
        if (!didSettleRuntimeActivityForCurrentTurn || providerActivityLedger.hasActiveProviderTasks()) {
            handleClaudeRuntimeActivityLoss({
                ...runtimeActivityEffectParams,
                reason: 'claude_agent_sdk_stream_finalized',
            });
        }
        updateThinking(false);
        cleanupBufferedAssistantMessages?.(null);

        await flushStreamedTranscriptWriter('abort', 'runner-finalize');

        await swallowOptionalPromise(nextMessagePump);

        try {
            const maybe = (response as any)?.close?.();
            await Promise.resolve(maybe);
        } catch {
            // ignore
        }

        try {
            // Agent SDK 0.2.123 close() can return before process exit.
            // Keep query cleanup authoritative until that owned process stops, so its late exit
            // cannot abandon a replacement query's tasks in the shared provider ledger.
            // Abort can set ChildProcess.killed while it is still alive, causing the SDK to skip
            // its delayed termination. The canonical process-tree owner finishes owned cleanup.
            const child = ownedProcess.child;
            let processTreeStopped = false;
            if (child && child.exitCode === null && child.signalCode === null) {
                processTreeStopped = (await killProcessTree(child)).rootObservedAlive;
            }
            if (ownedProcess.exit && await ownedProcess.exit === 'exited') {
                if (!ownedProcess.providerIsChild && !processTreeStopped) {
                    throw new ClaudeNativeProviderExitUnverifiedError();
                }
                handleClaudeRuntimeActivityLoss({
                    ...runtimeActivityEffectParams,
                    reason: 'claude_agent_sdk_process_exit',
                    providerStopped: true,
                });
            }
        } catch (cleanupError) {
            if (runtimeFailure) {
                throw new AggregateError(
                    [runtimeFailure.error, cleanupError],
                    'Claude Agent SDK runtime failed and process cleanup failed',
                    { cause: runtimeFailure.error },
                );
            }
            throw cleanupError;
        } finally {
            await repairTranscriptAfterAbort();
            await stderrAppender?.close().catch(() => {});
        }
    }
    } finally {
        promptSettlements.settleUnresolved();
    }
}
