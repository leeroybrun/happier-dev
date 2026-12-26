import { createClaudeRuntimeAuthIdentity } from '../../../auth/services/runtime/requestIdentity.js';

import {
    AgentRuntimeJsonValueSchema,
    canPublishSessionResumeIdentity,
    type AgentSessionHostServices,
    type AgentExecutionRunHooksServiceV1,
    type AgentSessionHookServerStartRequest,
    type AgentSessionConversationRollbackControl,
    projectAgentSessionRollbackReceipt,
    type AgentSessionProviderBinding,
    type AgentSessionRuntime,
    type AgentSessionRuntimeEvent,
    type AgentSessionSkillDelivery,
    type AgentSessionMcpToolPolicy,
    type SessionContextUsageSnapshotV1,
} from '@happier-dev/plugin-sdk/agents/runtime';
import { isAsyncSubagentLaunchToolResult, isGenericSubagentToolName } from '@happier-dev/plugin-sdk/sessions/subagents';
import { AgentInputImageUnavailableError, readAgentInputImageReferences, resolveVerifiedAgentInputImages, type AgentSessionInputFilesService, type AgentSessionRuntimeContext } from '@happier-dev/plugin-sdk/agents/runtime';
import { createClaudeMcpUsageWitness, type ClaudeMcpNativeInventory } from './mcpUsage.js';
import { createClaudeBackgroundTaskCauses, startsClaudeRun, type ClaudeBackgroundTaskCauses } from './backgroundTaskCauses.js';
import { createClaudeSkillUsageWitness } from './skillUsage.js';
import { CLAUDE_MCP_CONFIG_UNAVAILABLE_CODE, readClaudeMcpStartupFailure } from '../../../mcp/managedPolicy.js';
import { parseMcpToolWireNameV1 } from '@happier-dev/plugin-sdk/agents/runtime';
import { buildClaudeMcpConfigArgs, materializeClaudeMcpConfigArgsForSpawn } from '../../../mcp/materializeConfigArgs.js';
import {
    redactBugReportSensitiveText,
    PluginError,
    type JsonValue,
} from '@happier-dev/plugin-sdk';
import type { SessionWorkStateV1 } from '@happier-dev/plugin-sdk/sessions/work-state';
import type { SessionGoalControlFailureV1 } from '@happier-dev/plugin-sdk/agents/runtime';
import { createClaudeRuntimeActivityPublisher } from '../../shared/runtimeActivityPublisher.js';
import {
    projectClaudeImageInputRefusal,
    readClaudePendingLocalId,
} from '../../providerOperations.js';
import { raceWithTimeout } from '@happier-dev/plugin-sdk/async';
import { projectProviderSessionFailureCause, projectSessionRuntimeFailureCause, readProviderErrorDiagnosticFacts } from '@happier-dev/plugin-sdk/sessions';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import {
    createClaudePermissionEngine,
    type ClaudePermissionEngine,
} from '../../../permissions/createClaudePermissionEngine.js';
import {
    buildClaudeHookPluginHooks,
    buildClaudeHookPluginManifest,
} from '../../../hooks/settings.js';
import { buildDefaultPermissionHookResponse } from '../../../hooks/protocol.js';
import { sessionStartKeepsConversation } from '../../../hooks/sessionStart.js';
import { resolveClaudePermissionHookCeilingMs, resolveClaudePermissionHookTimeoutSeconds } from '../../../hooks/permissionHookTimeout.js';
import {
    CLAUDE_RESUME_STATE_MISSING_CODE,
    createClaudeSdkNoResultError,
    isClaudeResumeStateMissing,
    queryWithContext,
    type ClaudeSdkQueryContext,
} from '../../../sdk/query.js';
import { ClaudeSdkQuery, type ClaudeSdkPromptTransportOutcome } from '../../../sdk/query.js';
import { isClaudeEmptyTaskNotificationResult, readClaudeStartedUserMessageUuids } from '../../../sdk/promptSettlement.js';
import type {
    CanCallToolCallback,
    McpElicitationCallback,
    PermissionResult,
    QueryOptions,
    SDKAssistantMessage,
    SDKMessage,
    SDKResultMessage,
    SDKSystemMessage,
    SDKUserMessage,
} from '../../../sdk/types.js';
import { createClaudeTaskNotificationToolResultProjector, readClaudeTaskLifecycleEnvelope } from '../../../transcripts/taskNotification.js';
import { readClaudeNativeChildJournalModel } from '../../../transcripts/nativeChildModel.js';
import { readClaudeNativePeerMessage } from '../../../transcripts/nativeSemanticProjection.js';
import { readClaudeToolResultMediaRequests } from '../../../transcripts/toolResultMedia.js';
import { buildClaudeJsonlPartLocalId, buildClaudeJsonlProviderFactLocalIdFromParts } from '../../../transcripts/providerFactIdentity.js';
import { readClaudeJsonlRowTimestampMs } from '../../../transcripts/jsonlReplaySuppression.js';
import { recordClaudeRuntimeProviderAccountUsageSnapshot } from '../../accountUsage.js';
import { buildClaudeLiveContextUsageSnapshot } from '../../../usage/liveContextSnapshot.js';
import { buildClaudeAssistantUsageObservation } from '../../../usage/buildAssistantObservation.js';
import { readClaudeCompactionMetadata } from '../../../transcripts/compactionMetadata.js';
import { buildClaudeSdkResultUsageObservation, resolveClaudeSdkResultMainModelId } from '../../../usage/buildSdkResultObservation.js';
import type {
    ClaudeTokenUsage,
    ClaudeUsageObservation,
    ClaudeUsageObservationSubscription,
} from '../../../usage/types.js';
import { resolveClaudePermissionModeFromRuntimeMode } from '../../permissionMode.js';
import { isClaudeUltracodeSupportedModelId } from '../../reasoningEffort.js';
import { getClaudeProjectPath } from '../../../surfaces/sessions/handoff/path.js';
import type {
    ClaudeProviderPromptDeliveryOutcomeCallback,
    ClaudeRuntimePromptSubmissionOutcome,
    ClaudeRuntimeTurnOperations,
} from '../../providerOperations.js';
import {
    ClaudeProviderEventSchema,
    ClaudeSdkTurnCheckpointSchema,
    ClaudeSdkUuidSchema,
    readClaudeProviderEvent,
    type ClaudeHistoricalSourceEvent,
    type ClaudeProviderEvent,
    type ClaudeSourceTranscriptObservation,
} from '../../providerEvents.js';
import {
    buildClaudeSessionRuntimeIssue,
    projectClaudeRuntimeIssueQuotaWindows,
    mapClaudeProviderFailureToUsageDetails,
    type ClaudeSessionRuntimeIssue,
    type ClaudeSessionRuntimeIssueSource,
    type ClaudeSessionRuntimeUsageLimitDetails,
} from '../../issues/runtimeIssues.js';
import {
    createClaudeUnifiedWorkflowRuntime,
} from '../../../workflowRecords/index.js';
import { createClaudeUnifiedGoalRuntime } from '../../terminal/unified/goalRuntime.js';
import { computeClaudeSubscriptionAccessTokenFingerprint } from '../../../auth/services/cloud/refreshBridge.js';
import {
    CLAUDE_AUTHENTICATION_FAILED_CODE,
    isClaudeNativeAssistantApiError,
    normalizeClaudeProviderErrorCode,
    readClaudeSignInFailure,
    readClaudeSubscriptionRuntimeAuthSelectionFromEnv,
} from '../../../auth/services/runtime/index.js';
import {
    createClaudeAgentSdkGoalStatusTail,
    type ClaudeAgentSdkGoalStatusTail,
} from './goalStatusTail.js';
import {
    extractTextDeltaFromStreamEvent,
    extractTextStartFromStreamEvent,
    extractToolResultBlocksFromSdkMessage,
    extractToolUseBlocksFromSdkMessage,
    hasClaudeAgentSdkDefinitiveSubagentRuntimeAuthFailureEvidence,
    readClaudeAgentSdkResultFailure,
    readClaudeAgentSdkResultFailureCode,
    shouldSurfaceClaudeAgentSdkRuntimeFailure,
} from './streamEvents.js';
import { createClaudeAgentSdkRetryProgress } from './retryProgress.js';
import { readClaudeAgentSdkBoundProviderRetryAuthFailure } from './runtimeAuthRetryDecision.js';
import { buildClaudeSdkQueryLaunchOptions } from './launchOptions.js';
import { createClaudeLocalTerminalTurn, readClaudeTypedPrompt } from './localTerminalTurn.js';
import { createClaudeSdkCompactionControl } from './compactionControl.js';
import {
    createClaudeProviderActivityLedger,
    isClaudeProviderActivityHookObservationLoss,
    isReplayClaudeAgentSdkMessage,
    normalizeClaudeProviderTaskEvent,
    readClaudeProviderTaskToolTarget,
    type ClaudeProviderTaskActivity,
    type ClaudeProviderTaskIdentity,
} from './providerActivity.js';
import {
    applyClaudeProviderTaskActivity,
    publishClaudeProviderTaskInventory,
    readClaudeRuntimeConfigEffortUpdate,
    readClaudeRuntimeConfigModelUpdate,
    readClaudeRuntimeConfigUltracodeUpdate,
    readClaudeRuntimeString,
    respondToClaudePermission,
} from '../../shared/runtimeHelpers.js';
import { createClaudePermissionHookHandler } from '../../shared/permissionHookHandler.js';
import { isClaudePrimaryNativeActivity } from '../../nativeActivity.js';
import { buildClaudeHookSettingsOverlay } from '../../../hooks/settings.js';
import { readClaudeNativeCommands } from '../../../transcripts/nativeCommands.js';
import { resolveClaudeLaunchSettingsOverlayArgs, type ClaudeProviderSettingsEnv } from '../../launchSettings.js';
import { buildClaudePluginDirArgs } from '../../pluginDirArgs.js';
import { buildClaudeEffortCliArgs } from '../../reasoningEffort.js';
import { buildClaudePermissionModeArgs, mapToClaudePermissionMode, type ClaudeProviderPermissionMode } from '../../permissionMode.js';
import { materializeClaudeStartupInstructions } from '../../startupInstructions.js';
import { prepareClaudeTerminalConfigHome } from '../../terminal/configHome.js';
import { createClaudeAgentSdkResumeIdentityOwner } from './resumeIdentity.js';
import type { ClaudeUnifiedTerminalContext } from '../../terminal/unified/turnOperations.js';
import {
    readClaudeAssistantModelId,
    readClaudeMainChainAssistantModelId,
    type ClaudeEffectiveModelEvidence,
    type ClaudeEffectiveModelEvidenceSubscription,
} from '../../effectiveModelEvidence.js';
import type {
    ClaudeRemoteAdvancedOptions,
} from '../../../../protocol/remoteSettings.js';

function readAgentToolInputRecord(value: unknown): Readonly<Record<string, JsonValue>> | null {
    const parsed = AgentRuntimeJsonValueSchema.safeParse(value);
    return parsed.success && parsed.data !== null && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? parsed.data as Readonly<Record<string, JsonValue>>
        : null;
}

function deniedToolInterception(message: string): PermissionResult {
    return { behavior: 'deny', message, interrupt: true };
}

type ClaudeAgentSdkContextBase = Readonly<{
    logger: ClaudeUnifiedTerminalContext['logger'];
    agentRuntime: Readonly<{
        exec: ClaudeSdkQueryContext;
        toolExecution: ClaudeUnifiedTerminalContext['agentRuntime']['toolExecution'];
        nativeHome?: ClaudeUnifiedTerminalContext['agentRuntime']['nativeHome'];
        inputFiles?: AgentSessionInputFilesService;
        hooks?: AgentExecutionRunHooksServiceV1;
    }>;
}>;

export type ClaudeAgentSdkSessionContext = ClaudeAgentSdkContextBase & Readonly<{
    agentRuntime: ClaudeAgentSdkContextBase['agentRuntime'] & Readonly<{
        awaitTurnPublication?: (turnId: string, signal?: AbortSignal) => Promise<void>;
        /** The host's `adoptsHeldAgent`: this runner adopts the Agent its crashed predecessor left running. */
        adoptsHeldAgent?: boolean;
        /** The host's `startsRemote`: the first prompt of this new Session arrives through the host. */
        startsRemote?: boolean;
        modes?: ClaudeUnifiedTerminalContext['agentRuntime']['modes'];
        sessionHooks: ClaudeUnifiedTerminalContext['agentRuntime']['sessionHooks'];
        transcripts: ClaudeUnifiedTerminalContext['agentRuntime']['transcripts'];
        accountUsage: ClaudeUnifiedTerminalContext['agentRuntime']['accountUsage'];
    }>;
    sessions: Readonly<{
        current: ClaudeUnifiedTerminalContext['sessions']['current'] & Readonly<{
            mcp?: Pick<NonNullable<AgentSessionRuntimeContext['services']['sessions']['current']>['mcp'], 'elicit'>;
        }>;
    }>;
}>;

export type ClaudeAgentSdkExecutionRunContext = ClaudeAgentSdkContextBase & Readonly<{
    agentRuntime: ClaudeAgentSdkContextBase['agentRuntime'] & Readonly<{
        fileFollow: ClaudeUnifiedTerminalContext['agentRuntime']['transcripts']['fileFollow'];
    }>;
    sessions?: never;
}>;

export type ClaudeAgentSdkContext = ClaudeAgentSdkSessionContext | ClaudeAgentSdkExecutionRunContext;

type ProviderEventMessage = ClaudeProviderEvent;
type ClaudeProviderFailureEvidence = Readonly<{
    code: string;
    source: ClaudeSessionRuntimeIssueSource;
    preview: string | null;
    occurredAtMs?: number;
    failureCause?: ClaudeSessionRuntimeIssue['failureCause'];
    usageLimit?: ClaudeSessionRuntimeUsageLimitDetails | null;
}>;
import { readClaudeProviderIdentityValue } from '../../../../protocol/providerIdentity.js';
import { normalizeClaudeToolNameToCanonicalToolNameV2 } from '../../../transcripts/toolUseNames.js';
const readString = readClaudeRuntimeString;
const CLAUDE_CONTEXT_USAGE_REFRESH_CONFIG_OPTION_ID = 'context_usage_refresh';

function isSdkSystemMessage(message: SDKMessage): message is SDKSystemMessage {
    return message.type === 'system';
}

function isSdkAssistantMessage(message: unknown): message is SDKAssistantMessage {
    return isRecord(message) && message.type === 'assistant'
        && typeof message.message === 'object'
        && message.message !== null
        && !Array.isArray(message.message);
}

function isSdkResultMessage(message: SDKMessage): message is SDKResultMessage {
    return message.type === 'result';
}

function readSdkAssistantModelId(message: SDKMessage): string | null {
    return readClaudeMainChainAssistantModelId(message);
}

function readSdkAssistantUsage(message: SDKMessage): ClaudeTokenUsage | null {
    if (!isSdkAssistantMessage(message)) return null;
    const rawUsage = (message.message as Readonly<Record<string, unknown>>).usage;
    const usage = isRecord(rawUsage) ? rawUsage : null;
    if (!usage) return null;
    const inputTokens = readNonnegativeInteger(usage.input_tokens);
    const outputTokens = readNonnegativeInteger(usage.output_tokens);
    const cacheCreationTokens = readNonnegativeInteger(usage.cache_creation_input_tokens);
    const cacheReadTokens = readNonnegativeInteger(usage.cache_read_input_tokens);
    const outputDetails = isRecord(usage.output_tokens_details) ? usage.output_tokens_details : null;
    const thinkingTokens = readNonnegativeInteger(outputDetails?.thinking_tokens);
    const creation = isRecord(usage.cache_creation) ? usage.cache_creation : null;
    const longWrite = readNonnegativeInteger(creation?.ephemeral_1h_input_tokens);
    const shortWrite = readNonnegativeInteger(creation?.ephemeral_5m_input_tokens);
    if (
        inputTokens === null
        && outputTokens === null
        && cacheCreationTokens === null
        && cacheReadTokens === null
    ) return null;
    return {
        ...(inputTokens !== null ? { input_tokens: inputTokens } : {}),
        ...(outputTokens !== null ? { output_tokens: outputTokens } : {}),
        ...(cacheCreationTokens !== null
            ? { cache_creation_input_tokens: cacheCreationTokens }
            : {}),
        ...(cacheReadTokens !== null ? { cache_read_input_tokens: cacheReadTokens } : {}),
        ...(thinkingTokens !== null ? { output_tokens_details: { thinking_tokens: thinkingTokens } } : {}),
        ...(longWrite !== null || shortWrite !== null ? { cache_creation: {
            ...(longWrite !== null ? { ephemeral_1h_input_tokens: longWrite } : {}),
            ...(shortWrite !== null ? { ephemeral_5m_input_tokens: shortWrite } : {}),
        } } : {}),
    };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readNonnegativeInteger(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? Math.trunc(value)
        : null;
}

function readRefreshedAccessToken(value: unknown): string | null {
    if (!isRecord(value) || value.status !== 'refreshed' || !isRecord(value.result)) return null;
    return readString(value.result.accessToken);
}

type ClaudeSdkFileCheckpoint = Readonly<{ inputId: string; userMessageId: string }>;

function createDeferred(publishTurnTerminal = true): Readonly<{
    promise: Promise<void>;
    resolve(): void;
    reject(error: Error): void;
    /**
     * One canonical terminal event per turn. The claim lives on the turn, not on the message
     * loop, so the stream owner and the local cancellation owner cannot both publish one.
     */
    claimTerminalPublication(): boolean;
    observeFileCheckpoint(witness: ClaudeSdkFileCheckpoint): void;
    readFileCheckpoint(): ClaudeSdkFileCheckpoint | undefined;
}> {
    let resolvePromise: (() => void) | null = null;
    let rejectPromise: ((error: Error) => void) | null = null;
    // Native controls have a transport completion, but do not own a host turn.
    let terminalPublished = !publishTurnTerminal;
    let fileCheckpoint: ClaudeSdkFileCheckpoint | undefined;
    const promise = new Promise<void>((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });
    return {
        promise,
        resolve() {
            resolvePromise?.();
        },
        reject(error) {
            rejectPromise?.(error);
        },
        observeFileCheckpoint(witness) {
            fileCheckpoint = witness;
        },
        readFileCheckpoint: () => fileCheckpoint,
        claimTerminalPublication() {
            if (terminalPublished) return false;
            terminalPublished = true;
            return true;
        },
    };
}

type DeferredCompletion = ReturnType<typeof createDeferred>;

const PROVIDER_ERROR_PREVIEW_MAX_LENGTH = 800;

function readClaudeSdkStartupFailure(error: unknown) {
    return isClaudeResumeStateMissing(error)
        ? { code: CLAUDE_RESUME_STATE_MISSING_CODE, retryable: false } as const
        : readClaudeMcpStartupFailure(error);
}

function projectPromptTransportOutcome(outcome: ClaudeSdkPromptTransportOutcome): ClaudeRuntimePromptSubmissionOutcome {
    if (outcome.kind === 'accepted') return outcome;
    const reason = sanitizeProviderErrorPreview(outcome.error.message) ?? 'Claude SDK prompt transport failed.';
    const startupFailure = readClaudeSdkStartupFailure(outcome.error);
    const failureCause = projectSessionRuntimeFailureCause(outcome.error, startupFailure ? 'client_start' : 'turn_start', 'agent.turn');
    if (outcome.kind === 'rejected_before_effect' && outcome.code) {
        return { kind: outcome.kind, reason, code: outcome.code, retryable: outcome.retryable, failureCause };
    }
    return startupFailure?.code === CLAUDE_RESUME_STATE_MISSING_CODE
        ? { kind: 'rejected_before_effect', reason, ...startupFailure, failureCause }
        : { kind: outcome.kind, reason, ...startupFailure, failureCause };
}

function sanitizeProviderErrorPreview(value: unknown): string | null {
    const raw = readString(value);
    if (!raw) return null;
    const redacted = redactBugReportSensitiveText(raw)
        .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, 'Bearer [redacted]')
        .replace(/\bsk-ant-[A-Za-z0-9._~+/=-]+/giu, 'sk-ant-[redacted]');
    return redacted.length > PROVIDER_ERROR_PREVIEW_MAX_LENGTH
        ? `${redacted.slice(0, PROVIDER_ERROR_PREVIEW_MAX_LENGTH)}...`
        : redacted;
}

function summarizeFailureStderr(stderr: string | undefined): string | null {
    if (!stderr?.trim()) return null;
    // Native stderr can echo prompts as well as credentials. Emit only a bounded
    // classification, never an excerpt or the missing native session identity.
    if (/\bNo (?:conversation|session) found\b/iu.test(stderr)) {
        return 'Native resume state not found (details redacted)';
    }
    return 'Native stderr present (details redacted)';
}

function readFailureDiagnosticCode(code: string): string {
    // The provider's error field is free-form; normalization alone does not make
    // it safe to log. Retain known machine codes, not arbitrary provider text.
    switch (code) {
        case CLAUDE_AUTHENTICATION_FAILED_CODE:
        case 'provider_endpoint_auth_required':
        case 'claude_error_during_execution':
        case 'claude_error_max_turns':
        case 'claude_sdk_result_error':
        case 'claude_sdk_no_result':
        case 'claude_sdk_stream_error':
        case 'claude_agent_sdk_resume_identity_mismatch':
        case CLAUDE_RESUME_STATE_MISSING_CODE:
        case CLAUDE_MCP_CONFIG_UNAVAILABLE_CODE:
            return code;
        default:
            return 'Unrecognized failure code (details redacted)';
    }
}

function readAssistantText(message: SDKAssistantMessage): string | null {
    const content = message.message.content;
    if (!Array.isArray(content)) return null;
    const text = content
        .map((block) => block.type === 'text' ? readString(block.text) : null)
        .filter((part): part is string => part !== null)
        .join('\n\n')
        .trim();
    return text.length > 0 ? text : null;
}

function readMessageId(message: unknown, fallback: string): string {
    const record = isRecord(message) ? message : null;
    return readString(record?.uuid)
        ?? readString(record?.id)
        ?? readString(record?.request_id)
        ?? fallback;
}

function readSdkFailureUsageLimit(
    message: SDKMessage,
    rejectedAllowance: ClaudeSessionRuntimeUsageLimitDetails | null,
): ClaudeSessionRuntimeUsageLimitDetails | null {
    const terminal = mapClaudeProviderFailureToUsageDetails(message);
    if (!rejectedAllowance || !terminal || terminal.providerLimitId || terminal.recoverability === 'switch_account'
        || (terminal.limitCategory !== 'rate_limit' && terminal.limitCategory !== 'usage_limit')
        || (terminal.quotaScope !== 'unknown' && terminal.quotaScope !== 'account')
        || !isClaudePrimaryNativeActivity(message)) return terminal;
    return { ...rejectedAllowance, retryAfterMs: terminal.retryAfterMs ?? rejectedAllowance.retryAfterMs };
}

/** Claude may put a typed provider refusal inside its generic authentication wrapper. */
function readStructuredProviderRefusal(
    message: SDKMessage,
    usageLimit: ClaudeSessionRuntimeUsageLimitDetails | null,
    usesConfiguredProvider: boolean,
): ClaudeProviderFailureEvidence | null {
    const record = message as Readonly<Record<string, unknown>>;
    const nativeCode = record.api_error_type ?? record.apiErrorType;
    const httpStatus = record.api_error_status ?? record.apiErrorStatus;
    if (typeof nativeCode !== 'string' || typeof httpStatus !== 'number' || !Number.isInteger(httpStatus)
        || httpStatus < 400 || httpStatus > 599 || httpStatus === 401 || httpStatus === 403) return null;
    const { code: providerErrorCode } = readProviderErrorDiagnosticFacts({ code: nativeCode });
    if (!providerErrorCode) return null;
    // Classify the actual type without Claude's generic wrapper or an ambiguous HTTP 403.
    const decoded = projectProviderSessionFailureCause(undefined, 'turn', { code: providerErrorCode });
    if (decoded?.phase === 'authentication') return null;
    const occurredAtMs = readClaudeJsonlRowTimestampMs(record) ?? Date.now();
    if (usageLimit?.limitCategory === 'usage_limit') {
        return {
            code: 'claude.provider.usage_limit', source: 'usage_limit', occurredAtMs, preview: null, usageLimit,
            failureCause: { phase: 'turn', failureReason: 'usage_limit', httpStatus, providerErrorCode },
        };
    }
    if (httpStatus === 429) {
        return {
            code: usesConfiguredProvider ? 'provider_endpoint_rate_limited' : 'claude.provider.rate_limit',
            occurredAtMs,
            source: usesConfiguredProvider ? 'agent_session_error' : 'agent_status_error',
            preview: usesConfiguredProvider ? null : 'Too many requests. Try again shortly.',
            failureCause: { phase: 'turn', failureReason: 'rate_limit', httpStatus, providerErrorCode },
            usageLimit,
        };
    }
    // The vendor types an empty balance as an invalid request; Claude itself says that it is billing.
    const billing = record.error === 'billing_error';
    const said = billing ? null : sanitizeProviderErrorPreview(isSdkAssistantMessage(message) ? readAssistantText(message) : record.result);
    return {
        code: normalizeClaudeProviderErrorCode(billing ? 'billing_error' : providerErrorCode),
        occurredAtMs,
        source: 'agent_session_error',
        preview: billing ? 'The provider refused this for billing. Add credit there, or choose another model.' : null,
        failureCause: { phase: 'turn', failureReason: 'unclassified_provider_error', httpStatus, providerErrorCode,
            ...(said ? { providerErrorMessage: said } : {}) },
        usageLimit,
    };
}

function readSdkProviderRefusal(
    message: SDKAssistantMessage | SDKResultMessage,
    usageLimit: ClaudeSessionRuntimeUsageLimitDetails | null,
    usesConfiguredProvider: boolean,
): ClaudeProviderFailureEvidence | null {
    const failure = readClaudeSignInFailure(message, usesConfiguredProvider);
    if (failure?.failureCause.failureReason !== 'plan') {
        const structured = readStructuredProviderRefusal(message, usageLimit, usesConfiguredProvider);
        if (structured) return structured;
    }
    if (!failure) return null;
    const text = isSdkAssistantMessage(message) ? readAssistantText(message) : message.result;
    const preview = sanitizeProviderErrorPreview(text);
    const permissionRefusal = failure.failureCause.failureReason === 'unclassified_provider_error';
    const billing = permissionRefusal && 'error' in message && message.error === 'billing_error';
    return {
        ...failure,
        occurredAtMs: readClaudeJsonlRowTimestampMs(message) ?? Date.now(),
        preview: failure.sanitizedPreview ?? (billing
            ? 'The provider refused this for billing. Add credit there, or choose another model.'
            : permissionRefusal ? null : preview),
        failureCause: permissionRefusal && preview && !billing
            ? { ...failure.failureCause, providerErrorMessage: preview }
            : failure.failureCause,
        usageLimit,
    };
}

function readProviderFailureEvidence(
    message: SDKMessage,
    rejectedAllowance: ClaudeSessionRuntimeUsageLimitDetails | null,
    usesConfiguredProvider: boolean,
): ClaudeProviderFailureEvidence | null {
    if (!isSdkAssistantMessage(message)) return null;
    const record = message as Readonly<Record<string, unknown>>;
    const providerErrorCode = readString(record.error);
    if (!providerErrorCode && !isClaudeNativeAssistantApiError(record) && !record.api_error_type && !record.apiErrorType) return null;
    if (!shouldSurfaceClaudeAgentSdkRuntimeFailure(message)) return null;
    const usageLimit = readSdkFailureUsageLimit(message, rejectedAllowance);
    const failure = readSdkProviderRefusal(message, usageLimit, usesConfiguredProvider);
    if (failure) return failure;
    const preview = sanitizeProviderErrorPreview(readAssistantText(message));
    const failureCause: ClaudeProviderFailureEvidence['failureCause'] = preview && !usageLimit
        && (providerErrorCode === 'max_output_tokens' || message.message.stop_reason === 'refusal')
        ? { phase: 'turn', failureReason: 'unclassified_provider_error', providerErrorMessage: preview }
        : undefined;
    return {
        code: normalizeClaudeProviderErrorCode(providerErrorCode ?? 'provider_error'),
        occurredAtMs: readClaudeJsonlRowTimestampMs(record) ?? Date.now(),
        source: 'agent_session_error',
        preview,
        ...(failureCause ? { failureCause } : {}),
        usageLimit,
    };
}

function buildResultFailureEvidence(
    message: SDKResultMessage,
    rejectedAllowance: ClaudeSessionRuntimeUsageLimitDetails | null,
    usesConfiguredProvider: boolean,
): ClaudeProviderFailureEvidence {
    const usageLimit = readSdkFailureUsageLimit(message, rejectedAllowance);
    const failure = readSdkProviderRefusal(message, usageLimit, usesConfiguredProvider);
    if (failure) return failure;
    const preview = sanitizeProviderErrorPreview(readClaudeAgentSdkResultFailure(message) ?? message.result);
    const code = normalizeClaudeProviderErrorCode(readClaudeAgentSdkResultFailureCode(message));
    // Without words of its own, Claude names only the kind of error.
    const said = preview?.replace(/^error_[a-z_]+(?:: |$)/u, '');
    return {
        code,
        occurredAtMs: readClaudeJsonlRowTimestampMs(message) ?? Date.now(),
        source: 'agent_session_error',
        preview,
        failureCause: said && !usageLimit ? {
            phase: 'turn', failureReason: 'unclassified_provider_error', providerErrorCode: code, providerErrorMessage: said,
        } : undefined,
        usageLimit,
    };
}

function createResultError(message: SDKResultMessage, failure: ClaudeProviderFailureEvidence): Error {
    const subtype = readString(message.subtype) ?? 'unknown';
    const details = [
        `is_error=${message.is_error === true ? 'true' : 'false'}`,
        `code=${failure.code}`,
        failure.preview ? `preview=${failure.preview}` : null,
    ].filter((part): part is string => part !== null);
    return new Error(`Claude Agent SDK turn failed with result subtype ${subtype} (${details.join(', ')})`);
}

function createProviderFailureError(failure: ClaudeProviderFailureEvidence): Error {
    const details = [
        `code=${failure.code}`,
        failure.preview ? `preview=${failure.preview}` : null,
    ].filter((part): part is string => part !== null);
    return new Error(`Claude Agent SDK provider failure (${details.join(', ')})`);
}

function readTimeoutMs(value: unknown): number | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const timeoutMs = (value as Readonly<Record<string, unknown>>).timeoutMs;
    return typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? Math.trunc(timeoutMs)
        : null;
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number | null): Promise<T> {
    if (timeoutMs === null) return await operation;
    const result = await raceWithTimeout(operation, timeoutMs);
    switch (result.type) {
        case 'resolved':
            return result.value;
        case 'rejected':
            throw result.error;
        case 'timeout':
            throw new Error(`Timed out after ${timeoutMs}ms`);
    }
}

const readEffortFromRuntimeConfigUpdate = readClaudeRuntimeConfigEffortUpdate;
const readUltracodeFromRuntimeConfigUpdate = readClaudeRuntimeConfigUltracodeUpdate;

async function* createPromptStream(prompt: SDKUserMessage['message']['content'], uuid: string): AsyncIterable<SDKUserMessage> {
    yield {
        type: 'user',
        uuid,
        message: {
            role: 'user',
            content: prompt,
        },
    };
}

async function resolvePromptContent(
    prompt: string,
    structuredInput: unknown,
    inputFiles?: AgentSessionInputFilesService,
): Promise<SDKUserMessage['message']['content']> {
    const references = readAgentInputImageReferences(structuredInput);
    if (references?.length === 0) return prompt;
    const images = await resolveVerifiedAgentInputImages(references, inputFiles);
    const content: Exclude<SDKUserMessage['message']['content'], string> = [{ type: 'text', text: prompt }];
    for (const image of images) {
        content.push({ type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.base64 } });
    }
    return content;
}

function createIdlePromptStream(signal: AbortSignal): AsyncIterable<SDKUserMessage> {
    return {
        [Symbol.asyncIterator]() {
            return {
                next: async (): Promise<IteratorResult<SDKUserMessage>> => {
                    if (signal.aborted) return { done: true, value: undefined };
                    await new Promise<void>((resolve) => {
                        signal.addEventListener('abort', () => resolve(), { once: true });
                    });
                    return { done: true, value: undefined };
                },
            };
        },
    };
}

function readSdkSidechainId(value: unknown): string | undefined {
    return isRecord(value) ? readClaudeProviderIdentityValue(value.parent_tool_use_id) ?? undefined : undefined;
}

function mapSdkRuntimeEvent(params: Readonly<{
    message: SDKMessage;
    sessionId: string;
    turnId: string | null;
}>): ProviderEventMessage | null {
    const text = extractTextDeltaFromStreamEvent(params.message)
        ?? extractTextStartFromStreamEvent(params.message);
    if (text) {
        const sidechainId = readSdkSidechainId(params.message);
        const turnId = params.turnId && !isReplayClaudeAgentSdkMessage(params.message) && !sidechainId
            ? params.turnId.trim() : undefined;
        const event: Extract<ProviderEventMessage, { kind: 'message-delta' }> = {
            sessionId: params.sessionId.trim(),
            emittedAtMs: Date.now(),
            kind: 'message-delta',
            ...(sidechainId ? { sidechainId } : {}),
            ...(turnId !== undefined ? { turnId } : {}),
            delta: { text },
        };
        // The SDK projection already admitted text and provider identity. Keep
        // the schema's diagnostic if the local envelope is ever invalid.
        return event.sessionId && turnId !== '' && Number.isSafeInteger(event.emittedAtMs) && event.emittedAtMs >= 0
            ? event : ClaudeProviderEventSchema.parse(event);
    }
    if (isSdkResultMessage(params.message) && !params.turnId) return null;
    if (isSdkResultMessage(params.message) && readClaudeAgentSdkResultFailureCode(params.message) === null) {
        return ClaudeProviderEventSchema.parse({
            sessionId: params.sessionId,
            emittedAtMs: Date.now(),
            kind: 'turn-complete',
            turnId: params.turnId,
            summary: {
                agentId: 'claude',
                result: params.message.result ?? null,
            },
        });
    }
    return readClaudeProviderEvent(params.message);
}

function nativeChildModelEvent(sessionId: string, sidechainId: string, modelId: string): ProviderEventMessage {
    return ClaudeProviderEventSchema.parse({
        sessionId,
        emittedAtMs: Date.now(),
        kind: 'transcript-agent-message-committed',
        sidechainId,
        agentId: 'claude',
        localId: JSON.stringify(['claude-child-model', sidechainId, modelId]),
        body: { type: 'message', message: '' },
        meta: { sidechainAssistantModelId: modelId },
    });
}

function mapSdkTranscriptEvent(params: Readonly<{
    message: unknown;
    sessionId: string;
    sequence: number;
    turnId: string | null;
}>): ProviderEventMessage | null {
    const peerMessage = readClaudeNativePeerMessage(params.message);
    const text = peerMessage?.text
        ?? (isSdkAssistantMessage(params.message) ? readAssistantText(params.message) : null);
    if (!text) return null;
    const record = params.message as Readonly<Record<string, unknown>>;
    // Main-chain native text is also observed by ordered JSONL follow. Both
    // readers must publish the same fact identity. SDK-only error diagnostics
    // and child messages do not have that main-chain text projection.
    const sourceLocalId = record.isSidechain !== true && !readSdkSidechainId(params.message)
        && record.isApiErrorMessage !== true
        ? buildClaudeJsonlProviderFactLocalIdFromParts({
            type: readString(record.type) ?? '',
            id: readString(record.uuid) ?? '',
        })
        : null;
    return ClaudeProviderEventSchema.parse({
        sessionId: params.sessionId,
        emittedAtMs: Date.now(),
        kind: 'transcript-agent-message-committed',
        ...(params.turnId && isSdkAssistantMessage(params.message)
            && !isReplayClaudeAgentSdkMessage(params.message) && !readSdkSidechainId(params.message)
            ? { turnId: params.turnId } : {}),
        ...(readSdkSidechainId(params.message) ? { sidechainId: readSdkSidechainId(params.message) } : {}),
        agentId: 'claude',
        localId: sourceLocalId ?? `claude-sdk-${readMessageId(params.message, `assistant-${params.sequence}`)}`,
        body: {
            type: 'message',
            message: text,
            ...(peerMessage ? { peer: peerMessage.peer } : {}),
        },
        meta: {
            source: 'claude-agent-sdk',
        },
    });
}

/**
 * Claude sends a finished thinking block as its own message before the answer streams.
 * Ordered JSONL follow reads the same block later; both publish one fact identity.
 */
function mapSdkThinkingEvent(message: SDKMessage, sessionId: string, turnId: string | null): ProviderEventMessage | null {
    if (!isSdkAssistantMessage(message) || readSdkSidechainId(message)) return null;
    const block = Array.isArray(message.message.content) ? message.message.content[0] : null;
    const localId = buildClaudeJsonlProviderFactLocalIdFromParts({ type: 'assistant', id: readString(message.uuid) ?? '' });
    if (!localId || !isRecord(block) || block.type !== 'thinking' || !readString(block.thinking)) return null;
    return ClaudeProviderEventSchema.parse({
        sessionId,
        emittedAtMs: Date.now(),
        kind: 'transcript-agent-message-committed',
        ...(turnId && !isReplayClaudeAgentSdkMessage(message) ? { turnId } : {}),
        agentId: 'claude',
        localId: buildClaudeJsonlPartLocalId(localId, 'thinking', 0),
        body: { type: 'message', message: block.thinking, thinking: true },
        meta: { source: 'claude-agent-sdk' },
    });
}

function mapResultTranscriptEvent(params: Readonly<{
    message: SDKResultMessage;
    sessionId: string;
    sequence: number;
    turnId: string | null;
    emptyAnswerNotice: boolean;
}>): ProviderEventMessage | null {
    const text = params.message.structured_output === undefined
        ? readString(params.message.result) ?? (params.emptyAnswerNotice ? 'Claude finished without returning an answer.' : null)
        : JSON.stringify(params.message.structured_output);
    if (!text) return null;
    return ClaudeProviderEventSchema.parse({
        sessionId: params.sessionId,
        emittedAtMs: Date.now(),
        kind: 'transcript-agent-message-committed',
        ...(params.turnId ? { turnId: params.turnId } : {}),
        agentId: 'claude',
        localId: `claude-sdk-result-${readMessageId(params.message, `result-${params.sequence}`)}`,
        body: {
            type: 'message',
            message: text,
        },
        meta: {
            source: 'claude-agent-sdk-result',
        },
    });
}

function mapSdkResultUsageTranscriptEvent(params: Readonly<{
    message: SDKResultMessage;
    sessionId: string;
    sequence: number;
    modelId: string | null;
}>): ProviderEventMessage | null {
    const usage = isRecord(params.message.usage) ? params.message.usage : null;
    const modelUsage = isRecord(params.message.modelUsage) ? params.message.modelUsage : null;
    const providerSessionId = readClaudeProviderIdentityValue(params.message.session_id);
    const subtype = readString(params.message.subtype);
    if (!usage || !modelUsage || !providerSessionId || !subtype) return null;
    const messageId = readMessageId(params.message, `result-${params.sequence}`);
    return ClaudeProviderEventSchema.parse({
        sessionId: params.sessionId,
        emittedAtMs: Date.now(),
        kind: 'transcript-agent-message-committed',
        agentId: 'claude',
        localId: `claude-sdk-result-usage-${messageId}`,
        body: {
            type: 'result',
            subtype,
            uuid: messageId,
            session_id: providerSessionId,
            usage,
            modelUsage,
            total_cost_usd: params.message.total_cost_usd,
        },
        meta: {
            source: 'claude-agent-sdk-result-usage',
            ...(params.modelId ? { modelId: params.modelId } : {}),
        },
    });
}

type SdkToolCall = { name: string; observedModelId?: string };

function mapSdkToolResultRuntimeEvents(params: Readonly<{
    message: unknown;
    resultMessage: unknown;
    sessionId: string;
    turnId: string | null;
    toolCallsById?: ReadonlyMap<string, SdkToolCall>;
    emittedAtMs?: number;
    canStopChild?: (toolUseId: string) => boolean;
}>): ProviderEventMessage[] {
    const result = isRecord(params.resultMessage) ? params.resultMessage : null;
    const sidechainId = readSdkSidechainId(params.message) ?? readClaudeProviderIdentityValue(result?.sidechainId);
    return extractToolResultBlocksFromSdkMessage(params.resultMessage).map(block => {
        const toolName = params.toolCallsById?.get(block.toolUseId)?.name;
        const output = isRecord(block.output) && isAsyncSubagentLaunchToolResult(block.output)
            && params.canStopChild?.(block.toolUseId)
            ? { ...block.output, nativeChildControl: { stop: true } }
            : block.output;
        return ClaudeProviderEventSchema.parse({
            sessionId: params.sessionId,
            emittedAtMs: params.emittedAtMs ?? Date.now(),
            kind: 'tool-result',
            ...(sidechainId ? { sidechainId } : {}),
            ...(params.turnId && !isReplayClaudeAgentSdkMessage(params.message) ? { turnId: params.turnId } : {}),
            toolCallId: block.toolUseId,
            output,
            ...(block.isError === undefined ? {} : { isError: block.isError }),
            ...(toolName ? { toolName } : {}),
        });
    });
}

function mapSdkToolRuntimeEvents(params: Readonly<{
    message: SDKMessage;
    sessionId: string;
    turnId: string | null;
    toolCallsById: Map<string, SdkToolCall>;
    taskNotificationProjector: ReturnType<typeof createClaudeTaskNotificationToolResultProjector>;
    canStopChild: (toolUseId: string) => boolean;
}>): Readonly<{
    events: ProviderEventMessage[];
    projectedTaskResult: boolean;
    historical?: Readonly<{ providerSessionId: string; events: ProviderEventMessage[] }>;
}> {
    const events: ProviderEventMessage[] = [];
    const sidechainId = readSdkSidechainId(params.message);
    for (const block of extractToolUseBlocksFromSdkMessage(params.message)) {
        if (!params.toolCallsById.has(block.id)) params.toolCallsById.set(block.id, { name: block.name });
        events.push(ClaudeProviderEventSchema.parse({
            sessionId: params.sessionId,
            emittedAtMs: Date.now(),
            kind: 'tool-call',
            ...(sidechainId ? { sidechainId } : {}),
            ...(params.turnId && !isReplayClaudeAgentSdkMessage(params.message) ? { turnId: params.turnId } : {}),
            toolCallId: block.id,
            toolName: block.name,
            toolInput: block.input,
        }));
    }
    const taskProjection = params.taskNotificationProjector.project(params.message, sidechainId ? { sidechainId } : undefined);
    const historicalProviderSessionId = taskProjection?.historicalProviderSessionId;
    const toolResults = mapSdkToolResultRuntimeEvents({
        message: params.message,
        resultMessage: taskProjection ? taskProjection.message : params.message,
        sessionId: params.sessionId,
        turnId: historicalProviderSessionId ? null : params.turnId,
        ...(historicalProviderSessionId && taskProjection?.message
            ? { emittedAtMs: readClaudeJsonlRowTimestampMs(taskProjection.message) ?? undefined } : {}),
        toolCallsById: params.toolCallsById,
        canStopChild: params.canStopChild,
    });
    if (historicalProviderSessionId && toolResults.length > 0) {
        return { events, projectedTaskResult: true, historical: { providerSessionId: historicalProviderSessionId, events: toolResults } };
    }
    events.push(...toolResults);
    return { events, projectedTaskResult: taskProjection !== null };
}

export type ClaudeAgentSdkTurnOperationsParams = Readonly<{
    ctx: ClaudeAgentSdkContext;
    queryContext?: ClaudeSdkQueryContext;
    permissionEngine?: ClaudePermissionEngine;
    directory: string;
    launchEnv: Readonly<Record<string, string>>;
    providerSettingsEnv?: ClaudeProviderSettingsEnv;
    advancedOptions?: ClaudeRemoteAdvancedOptions;
    settingSources?: QueryOptions['settingSources'];
    permissionMode: string;
    allowedTools?: readonly string[];
    unlistedTools?: 'ask' | 'deny';
    workspaceWrites?: 'allow' | 'deny';
    nativeSandbox?: 'on' | 'off';
    happierSessionId?: string | null;
    executionRunId?: string;
    abortSignal?: AbortSignal;
    initialModelId?: string | null;
    /** Named at the launch while no model is chosen; see `resolveClaudeOwnModelAfterProvider`. */
    ownModelAfterProvider?: string | null;
    supportsEffort?: boolean;
    supportsSystemPromptSnapshotOff?: boolean;
    startupInstructions?: string;
    initialEffort?: string | null;
    initialUltracode?: boolean;
    providerModel?: AgentSessionProviderBinding['model'];
    initialProviderSessionId?: string | null;
    materializedForkChildProviderSessionId?: string;
    mcpServers?: Readonly<Record<string, unknown>> | null;
    mcpToolPolicy?: Readonly<Record<string, AgentSessionMcpToolPolicy>>;
    skills?: AgentSessionSkillDelivery;
    publishSdkMessages?: boolean;
    publishTranscriptMessages?: boolean;
    /**
     * Opt-in goal + Dynamic Workflow work-state ingress (session/UI path only). When `true` the
     * runner feeds every `SDKMessage` to the workflow activity runtime (durable
     * `activity/workflow_run.v1` records + headline) and the goal source (the system-init
     * `slash_commands` `/goal` capability), and tails the persisted transcript JSONL for the
     * file-only `goal_status` attachments. Execution runs leave it off (no session work-state).
     */
    enableSessionWorkState?: boolean;
    observeTodoWrite?: (row: unknown) => void;
    /**
     * Session-bound runtimes install authenticated Claude lifecycle hooks and only promote the
     * native transcript after the submitted prompt is proven as provider-accepted and materialized.
     * Execution runtimes intentionally leave this off because they do not own resumable sessions.
     */
    enableSessionResumability?: boolean;
    enableFileCheckpointing?: boolean;
    /** Read whenever Claude becomes idle: the quiet period after which its process ends, or null to keep it. */
    readIdleReleaseMs?: () => Promise<number | null>;
    /** Native AgentRuntime work-state projection; omitting it preserves the legacy metadata owner. */
    publishGoalWorkState?: (snapshot: SessionWorkStateV1) => void | Promise<void>;
}>;

export type ClaudeAgentSdkNativeOperations = ClaudeRuntimeTurnOperations & Readonly<{
    setGoal?: ReturnType<typeof createClaudeUnifiedGoalRuntime>['setGoal'];
    clearGoal?: ReturnType<typeof createClaudeUnifiedGoalRuntime>['clearGoal'];
    compact: NonNullable<AgentSessionRuntime['compact']>;
    controlNativeSubagent: NonNullable<AgentSessionRuntime['controlNativeSubagent']>;
    conversationRollback?: AgentSessionConversationRollbackControl;
    isTurnInFlight(): boolean;
    canSteerPrompt(): boolean;
    setSteerAvailabilityListener(listener: ((available: boolean) => void) | null): void;
    refreshSkills: NonNullable<AgentSessionRuntime['refreshSkills']>;
    observeSourceTranscript(input: ClaudeSourceTranscriptObservation): Promise<void>;
    subscribeCanonicalAgentSessionEvents: ReturnType<typeof createClaudeRuntimeActivityPublisher>['subscribe'];
    subscribeEffectiveModel: ClaudeEffectiveModelEvidenceSubscription;
    subscribeUsageObservation: ClaudeUsageObservationSubscription;
    setOnPromptDeliveryOutcome(handler: ClaudeProviderPromptDeliveryOutcomeCallback | null): void;
    /** Once the runtime is watched: adopt a held Agent when the host handed one over (no-op otherwise). */
    startHeldAgentAdoption(): void;
}>;

function isClaudeAgentSdkSessionContext(
    context: ClaudeAgentSdkContext,
): context is ClaudeAgentSdkSessionContext {
    return context.sessions !== undefined;
}

export function createClaudeAgentSdkTurnOperations(
    params: ClaudeAgentSdkTurnOperationsParams,
): ClaudeAgentSdkNativeOperations {
    const runtimeAuthIdentity = createClaudeRuntimeAuthIdentity({launchEnv: params.launchEnv, nativeHome: params.ctx.agentRuntime.nativeHome, logger: params.ctx.logger});
    const mcpServerKeys = new Set(Object.keys(params.mcpServers ?? {}));
    let currentSkills = params.skills;
    const skillOverrides = Object.fromEntries((params.skills?.nativeDisables ?? []).map(item => [item.name, 'off' as const]));
    const sessionContext = isClaudeAgentSdkSessionContext(params.ctx) ? params.ctx : null;
    if (params.unlistedTools === 'deny' && !params.happierSessionId && !params.ctx.agentRuntime.hooks
        && (params.allowedTools ?? []).some(rule => !rule.startsWith('mcp__') && rule.includes('('))) {
        throw new PluginError({ code: 'claude_scoped_tool_policy_requires_session_hooks', retryable: false,
            message: 'Scoped Claude tools require the Session-owned permission hook.' });
    }
    const permissionEngine = params.permissionEngine
        ?? (sessionContext
            ? createClaudePermissionEngine(sessionContext)
            : (() => { throw new Error('Claude detached execution requires an explicit permission engine.'); })());
    const listeners = new Set<(event: ClaudeProviderEvent) => void>();
    const effectiveModelListeners = new Set<(evidence: ClaudeEffectiveModelEvidence) => void>();
    const usageObservationListeners = new Set<(observation: ClaudeUsageObservation) => void>();
    let providerSessionId = readClaudeProviderIdentityValue(params.materializedForkChildProviderSessionId);
    const initialProviderSessionId = providerSessionId ?? readClaudeProviderIdentityValue(params.initialProviderSessionId);
    let resumableProviderSessionId: string | null = null;
    let pendingResumeProviderSessionId = initialProviderSessionId;
    let activeQuery: ClaudeSdkQuery | null = null;
    // Held-Agent adoption (`adoptHeldAgent`) or the start at open (`startAgentBeforeFirstPrompt`): `adopting` while `agentStartAtOpen` is
    // pending, then `adopted` (its turn runs as the active query, or the idle Agent is
    // retained for the next prompt) or `none`. Prompts and control requests wait for it.
    let agentStartAtOpen: Promise<void> | null = null;
    // The adopted Agent's query until a turn or a prompt claims it.
    let adoptedQuery: ClaudeSdkQuery | null = null;
    let disposeQuery: ClaudeSdkQuery | null = null;
    // `startedAtOpen`: launched ahead of the Session's first prompt and not yet prompted.
    let retainedIdleQuery: Readonly<{
        query: ClaudeSdkQuery;
        unpublishedLaunchEffort: string | null;
        startedAtOpen?: true;
        mcpInventory?: ClaudeMcpNativeInventory;
        /** Its reader is still attached: background work can wake Claude. The reader opens the next turn itself. */
        attended?: true;
    }> | null = null;
    let activeProviderTask: Readonly<{ taskId: string; ownerScope?: object }> | null = null;
    let idleReleaseTimer: ReturnType<typeof setTimeout> | undefined;
    let hasActiveGoal = false;
    /** Processes in which Claude created a team, whose members end with the process. */
    const queriesWithTeam = new WeakSet<ClaudeSdkQuery>();
    const cancelledQueries = new WeakMap<ClaudeSdkQuery, string>();
    let activeCompletion: DeferredCompletion | null = null;
    let lastTurnCompletionFailure: Error | null = null;
    const backgroundQueries = new Set<ClaudeSdkQuery>();
    let turnInFlight = false;
    let pendingSubmission: { cancelled: boolean } | null = null;
    /** The turn Claude opened itself, to answer background work. */
    let selfStartedTurn: Readonly<{ turnId: string; completion: DeferredCompletion }> | null = null;
    /** A person's message written to an attended process. Its turn begins when Claude reaches the message. */
    let waitingTurn: Readonly<{
        query: ClaudeSdkQuery; uuid: string; turnId: string | null; hostTurnId: string | null;
        completion: DeferredCompletion; submission: { cancelled: boolean };
        settle(begun: boolean): void;
    }> | null = null;
    let turnSequence = 0;
    let currentTurnId: string | null = null;
    let currentPermissionMode = params.permissionMode;
    const livePermissionModeFor = (mode: string): ClaudeProviderPermissionMode =>
        params.unlistedTools === 'deny' ? 'dontAsk' : mapToClaudePermissionMode(mode);
    let synchronizedNativePermissionMode: ClaudeProviderPermissionMode | null = livePermissionModeFor(currentPermissionMode);
    let permissionModeUpdate = Promise.resolve();
    let currentWorkspaceWrites = params.workspaceWrites ?? 'allow';
    let currentModelId: string | null = readString(params.initialModelId);
    let currentProviderModel = params.providerModel;
    let currentFallbackModel: string | null = null;
    const supportsEffort = params.supportsEffort !== false;
    let currentEffort: string | null = supportsEffort ? readString(params.initialEffort) : null;
    let currentUltracode = supportsEffort && params.initialUltracode === true;
    let currentOutputSchema: Parameters<AgentSessionRuntime['send']>[0]['input']['outputSchema'];

    /** Keeps a settled query's live process for the next prompt; only the newest live query qualifies. */
    function retainIdleQueryForNextTurn(
        query: ClaudeSdkQuery,
        unpublishedLaunchEffort: string | null,
        mcpInventory: ClaudeMcpNativeInventory | undefined,
        attended = false,
    ): boolean {
        if (runtimeDisposed || disposeQuery !== query || query.readExitResult() !== null) return false;
        // A cancellation belonged to the settled turn; the next turn on this process starts clean.
        cancelledQueries.delete(query);
        retainedIdleQuery = { query, unpublishedLaunchEffort, mcpInventory, ...(attended ? { attended } : {}) };
        void releaseWhenIdle(retainedIdleQuery);
        return true;
    }

    /**
     * Ends a retained process after the quiet period the person chose; the next prompt resumes the
     * conversation in a new one. Work that lives only in this process keeps it running.
     */
    async function releaseWhenIdle(retained: NonNullable<typeof retainedIdleQuery>): Promise<void> {
        clearTimeout(idleReleaseTimer);
        const quietMs = await params.readIdleReleaseMs?.() ?? null;
        if (quietMs === null || runtimeDisposed || retainedIdleQuery !== retained) return;
        clearTimeout(idleReleaseTimer);
        idleReleaseTimer = setTimeout(async () => {
            const isBusy = () => {
                const { scheduledWake } = providerActivityLedger.getSnapshot();
                return turnInFlight || pendingSubmission !== null || waitingTurn !== null
                    || hasActiveGoal || queriesWithTeam.has(retained.query)
                    || (scheduledWake !== undefined && scheduledWake.outcome === undefined)
                    || providerActivityLedger.hasUnsettledProviderTasks();
            };
            if (isBusy()) return await releaseWhenIdle(retained);
            const isStillWanted = await params.readIdleReleaseMs?.() ?? null;
            if (isStillWanted === null || runtimeDisposed || retainedIdleQuery !== retained || isBusy()) return;
            params.ctx.logger.info('[ClaudeAgentSdk] Ending the idle Claude process', { quietMs });
            await invalidateRetainedQueryReuse().catch(error => {
                params.ctx.logger.warn('[ClaudeAgentSdk] Could not end the idle Claude process', { error });
            });
        }, quietMs);
        idleReleaseTimer.unref?.();
    }

    /** Ends the turn that owns this completion. A person's message can wait behind a turn Claude started itself. */
    function releaseActiveTurn(completion: DeferredCompletion): void {
        if (activeCompletion !== completion) return;
        activeCompletion = null;
        turnInFlight = pendingSubmission !== null;
        settleUnfollowedSourceHistory();
        if (selfStartedTurn?.completion !== completion) return;
        selfStartedTurn = null;
        if (waitingTurn) currentTurnId = waitingTurn.hostTurnId;
    }

    /** The retained idle query while its process lives; an exited one is retired here. */
    function readLiveRetainedQuery(): ClaudeSdkQuery | null {
        const retained = retainedIdleQuery;
        if (!retained || retained.query.readExitResult() === null) return retained?.query ?? null;
        retainedIdleQuery = null;
        if (adoptedQuery === retained.query) adoptedQuery = null;
        void retained.query.dispose().catch(() => undefined);
        return null;
    }

    async function invalidateRetainedQueryReuse(): Promise<void> {
        if (adoptedQuery && adoptedQuery === retainedIdleQuery?.query) adoptedQuery = null;
        // disposeQuery is also the existing eligibility witness for a trailing cancellation
        // result. Clear it so an old query cannot become reusable after this setting change.
        disposeQuery = null;
        const retained = retainedIdleQuery;
        retainedIdleQuery = null;
        // Its background work still runs: the reader closes the process when that has ended.
        if (retained && waitingTurn?.query !== retained.query
            && !(retained.attended && providerActivityLedger.hasUnsettledProviderTasks(retained.query))) await retained.query.dispose();
    }

    /** Retires the Claude started at open while it is still unprompted (a turn never reused it). */
    async function retireAgentStartedAtOpen(): Promise<void> {
        if (retainedIdleQuery?.startedAtOpen) await invalidateRetainedQueryReuse();
    }

    let contextUsageRefreshPromise: Promise<boolean> | null = null;
    const noTools = params.unlistedTools === 'deny' && params.allowedTools?.length === 0;
    const noToolsLaunchOptions = noTools
        ? { tools: [], allowedTools: [], unlistedTools: 'deny' as const }
        : null;
    const mcpServers = noTools ? undefined : params.mcpServers;
    // Claude Code's non-interactive SDK omits interaction tools such as AskUserQuestion unless
    // the process has a native permission host. Ordinary Sessions therefore use the SDK callback;
    // confined launches retain the hook bridge because its PreToolUse owner enforces scoped rules.
    const permissionHooksEnabled = params.unlistedTools === 'deny';
    const sessionWorkStateEnabled = params.enableSessionWorkState === true;
    const publishSdkToolEvents = params.publishSdkMessages === true || params.publishTranscriptMessages === true;
    const happierSessionId = readString(params.happierSessionId);
    let promotedTranscriptPath: string | null = null;
    type SessionHookBinding = Readonly<{ pluginDir: string; dispose(): Promise<void> }>;
    type LocalTerminalHookBinding = Readonly<{
        plan: Extract<Awaited<ReturnType<NonNullable<AgentSessionRuntime['prepareTerminalPresentation']>>>, { kind: 'terminal_launch' }>['plan'];
        hooks: SessionHookBinding;
    }>;
    let sessionHookBinding: SessionHookBinding | null = null;
    let sessionHookSetupPromise: Promise<SessionHookBinding | null> | null = null;
    let preparedLocalHookBinding: LocalTerminalHookBinding | null = null;

    let runtimeDisposed = false;
    let steerAvailabilityListener: ((available: boolean) => void) | null = null;
    let lastSteerAvailability: boolean | undefined;
    const readSteerQuery = () => !runtimeDisposed && turnInFlight && activeCompletion ? activeQuery : null;
    const publishSteerAvailability = (available = readSteerQuery() !== null) => {
        if (!steerAvailabilityListener || available === lastSteerAvailability) return;
        lastSteerAvailability = available;
        steerAvailabilityListener(available);
    };
    let runtimeDisposePromise: Promise<void> | null = null;
    /** What a Stop could not release; the next Stop tries exactly this again. */
    let unreleased: Array<Readonly<{ dispose(): Promise<void> }>> = [];
    const releaseAll = async (owners: ReadonlyArray<Readonly<{ dispose(): Promise<void> }>>): Promise<unknown[]> => {
        const results = await Promise.allSettled(owners.map(async owner => await owner.dispose()));
        return results.flatMap((result, index) => {
            if (result.status === 'fulfilled') return [];
            unreleased.push(owners[index]!);
            return [result.reason];
        });
    };
    const pendingNativeStarts: Array<Readonly<{
        providerSessionId: string; payload: Readonly<Record<string, unknown>>; observedAt: number;
    }>> = [];
    let orderedSourceBinding: {
        providerSessionId: string;
        replay: 'historical' | 'fresh';
        handle: Readonly<{ dispose(): Promise<void> }> | null;
        acquisition: Promise<void> | null;
        publishHistorical?: ClaudeSourceTranscriptObservation['publishHistorical'];
    } | null = null;
    const providerActivityLedger = createClaudeProviderActivityLedger();
    const taskNotificationProjector = createClaudeTaskNotificationToolResultProjector();
    const runtimeActivityPublisher = createClaudeRuntimeActivityPublisher({
        sessionId: happierSessionId ?? 'claude-agent-sdk',
    });
    // Centralized Dynamic Workflow ACTIVITY runtime (mirrors the unified runner). Turns the
    // `Workflow`/`Task`/`task_*`/`workflow_progress` events on the live SDK stream into durable
    // `activity/workflow_run.v1` records (record-FIRST via the private host-owned System Records port)
    // plus the compact typed workflow headline.
    const workflowFileFollow = sessionContext?.agentRuntime.transcripts.fileFollow;
    const memberTranscriptProof = Boolean(workflowFileFollow?.followOwnedPrompt);
    if (sessionWorkStateEnabled && (!sessionContext || !workflowFileFollow)) {
        throw new Error('Claude Session work-state requires Session-owned services.');
    }
    const workflowRuntime = sessionWorkStateEnabled
        ? createClaudeUnifiedWorkflowRuntime({
            backendId: 'claude',
            agentId: 'claude',
            getCurrentClaudeSessionId: () => providerSessionId,
            writeSystemRecord: async (request) =>
                await sessionContext!.sessions.current.writeSystemRecord(request),
            readSystemRecord: async (request) =>
                await sessionContext!.sessions.current.readSystemRecord(request),
            publishHeadlines: async (bundle) => {
                await sessionContext!.sessions.current.workflowActivity.publishHeadlines(bundle);
            },
            fileFollow: workflowFileFollow!,
            onProviderTaskActivity: (activity) => {
                const didChange = applyProviderTaskActivity(activity);
                if (didChange && activity.type === 'terminal' && activeProviderTask?.taskId === activity.taskId) {
                    reconcileActiveProviderTask();
                }
            },
            logError: (message, error) => { params.ctx.logger.debug(`[ClaudeAgentSdk] ${message}`, { error }); },
            // On `warn`, not `debug`: a session process runs at `info`, so a debug line here could
            // never be seen in the situation it exists to report.
            reportShapeDrift: (message) => { params.ctx.logger.warn(`[ClaudeAgentSdk] ${message}`); },
        })
        : null;
    // Centralized native `/goal` runtime. The SOURCE observes the live SDK stream (system-init
    // `slash_commands` => `/goal` capability) AND the file-only `goal_status` attachments via the
    // narrow JSONL tail below; the effector injects a literal `/goal …` user turn.
    const goalControlObservations = new Set<(snapshot: SessionWorkStateV1, publication: Promise<void>, afterGoalCommandAdmission: boolean) => void>();
    const goalRuntime = sessionWorkStateEnabled
        ? createClaudeUnifiedGoalRuntime({
            backendId: 'claude',
            agentId: 'claude',
            getCurrentClaudeSessionId: () => providerSessionId,
            ...(params.publishGoalWorkState
                ? { publishWorkStateSnapshot: (snapshot: SessionWorkStateV1, afterGoalCommandAdmission = false) => {
                    hasActiveGoal = snapshot.items.some(item => item.kind === 'goal' && item.status === 'active');
                    const publication = Promise.resolve().then(() => params.publishGoalWorkState!(snapshot));
                    for (const observe of goalControlObservations) observe(snapshot, publication, afterGoalCommandAdmission);
                    return publication;
                } }
                : {}),
            injectGoalCommand: async (message) => {
                const outcome = await operations.sendProviderTurnPrompt(message, undefined, false);
                if (outcome.kind !== 'accepted') {
                    throw new Error('Claude SDK did not accept the native Goal command');
                }
            },
            logError: (message, error) => { params.ctx.logger.debug(`[ClaudeAgentSdk] ${message}`, { error }); },
        })
        : null;
    let goalStatusTail: ClaudeAgentSdkGoalStatusTail | null = null;
    let goalStatusTranscriptPath: string | null = null;
    const retiringGoalStatusTails = new Set<Promise<void>>();
    let lastEffectiveModelEvidenceKey: string | null = null;

    async function settleGoalControl(
        effect: () => Promise<unknown>,
        matches: (snapshot: SessionWorkStateV1) => boolean,
        waitForNativeCompletion = false,
    ): Promise<unknown> {
        // Let the transport's existing busy refusal decide without retiring the
        // in-flight command's observation boundary.
        if (turnInFlight) return await effect();
        goalRuntime?.source.beginGoalCommandObservation(null);
        let observed = false;
        let confirm!: () => void;
        let refuse!: (error: unknown) => void;
        class SettlementError extends Error {
            constructor(readonly phase: SessionGoalControlFailureV1['phase'], cause: unknown) {
                super('session_goal_control_work_state_unavailable', { cause });
            }
        }
        const inPhase = async <T>(phase: SessionGoalControlFailureV1['phase'], run: () => Promise<T>): Promise<T> => {
            try { return await run(); } catch (cause) { throw new SettlementError(phase, cause); }
        };
        const acknowledgement = new Promise<void>((resolve, reject) => { confirm = resolve; refuse = reject; });
        // Native file evidence may arrive while the transport is still admitting
        // the command; retain its exact host publication receipt for this caller.
        acknowledgement.catch(() => undefined);
        const observe = (snapshot: SessionWorkStateV1, publication: Promise<void>, afterGoalCommandAdmission: boolean) => {
            if (observed || (!waitForNativeCompletion && !afterGoalCommandAdmission) || !matches(snapshot)) return;
            observed = true;
            void publication.then(confirm, cause => refuse(new SettlementError('host_publication_rejected', cause)));
        };
        goalControlObservations.add(observe);
        // Confirm the native Goal publication, even while Claude continues its
        // resulting work. Native completion is only a failure/drain boundary.
        try {
            const result = await inPhase('native_effect', effect);
            if (isRecord(result) && result.ok === false) return { ...result,
                goalControlFailure: { phase: 'native_effect' } satisfies SessionGoalControlFailureV1 };
            const completion = inPhase('provider_completion', () => operations.waitForProviderTurnCompletion()).then(async () => {
                if (!observed) await inPhase('tail_drain', async () => { await goalStatusTail?.drainNow(); });
                if (!observed) throw new SettlementError('missing_matching_publication', new Error('Native Goal state was not published'));
                await acknowledgement;
            });
            await (waitForNativeCompletion ? completion : Promise.race([acknowledgement, completion]));
            return result;
        } catch (cause) {
            return { ok: false, errorCode: 'session_goal_control_work_state_unavailable', error: 'session_goal_control_work_state_unavailable',
                goalControlFailure: { phase: cause instanceof SettlementError ? cause.phase : 'native_effect' } satisfies SessionGoalControlFailureV1 };
        } finally {
            goalControlObservations.delete(observe);
            goalRuntime?.source.beginGoalCommandObservation(null);
        }
    }

    function publishEffectiveModel(evidence: ClaudeEffectiveModelEvidence): void {
        const modelId = readString(evidence.modelId);
        if (!modelId) return;
        const contextWindowTokens = readNonnegativeInteger(evidence.contextWindowTokens);
        const reasoningEffort = readString(evidence.reasoningEffort);
        const key = `${modelId}|${contextWindowTokens ?? ''}|${reasoningEffort ?? ''}`;
        if (key === lastEffectiveModelEvidenceKey) return;
        lastEffectiveModelEvidenceKey = key;
        const published = Object.freeze({
            modelId,
            ...(contextWindowTokens && contextWindowTokens > 0 ? { contextWindowTokens } : {}),
            ...(reasoningEffort ? { reasoningEffort } : {}),
        });
        for (const listener of effectiveModelListeners) listener(published);
    }

    function retireGoalStatusTail(tail: ClaudeAgentSdkGoalStatusTail): Promise<void> {
        const retirement = tail.dispose().catch(() => undefined).finally(() => {
            retiringGoalStatusTails.delete(retirement);
        });
        retiringGoalStatusTails.add(retirement);
        return retirement;
    }

    // Narrow side-follow of the persisted transcript JSONL for the file-only `goal_status`
    // attachments (not present on the live SDK stream). Native Goal reads consume
    // the identity owner's authenticated current SessionStart candidate. Resume
    // publication still requires its separate accepted-prompt proof: /goal is
    // persisted as command markup and cannot supply an exact person-prompt match.
    function ensureGoalStatusTail(candidatePath?: string): void {
        // The member proof opens only the one accepted-prompt file through native execution.
        if (memberTranscriptProof) return;
        if (!goalRuntime) return;
        const transcriptPath = candidatePath ?? promotedTranscriptPath ?? (
            params.enableSessionResumability !== true && providerSessionId
                ? join(
                    getClaudeProjectPath(
                        params.directory,
                        undefined,
                        params.launchEnv,
                    ),
                    `${providerSessionId}.jsonl`,
                )
                : null
        );
        if (!transcriptPath) return;
        if (goalStatusTail && goalStatusTranscriptPath === transcriptPath) return;
        if (goalStatusTail) void retireGoalStatusTail(goalStatusTail);
        goalStatusTranscriptPath = transcriptPath;
        const goalSource = goalRuntime.source;
        goalSource.resetGoalCommandObservation();
        goalStatusTail = createClaudeAgentSdkGoalStatusTail({
            ctx: sessionContext!,
            transcriptPath,
            observeGoalStatusRow: (row) => {
                localTerminalTurn.observeTranscriptRow(row);
                return goalSource.observeTranscriptMessage(row);
            },
            resetGoalCommandObservation: () => goalSource.resetGoalCommandObservation(),
        });
    }

    const resumeIdentityOwner = (params.enableSessionResumability === true || sessionWorkStateEnabled) && happierSessionId
        ? createClaudeAgentSdkResumeIdentityOwner({
            ctx: sessionContext!,
            expectedInitialProviderSessionId: initialProviderSessionId,
            onProviderSessionId: observeProviderSessionId,
            onTranscriptCandidateActivated: ({ transcriptPath }) => {
                if (promotedTranscriptPath !== null && promotedTranscriptPath !== transcriptPath) {
                    resumableProviderSessionId = null;
                    pendingResumeProviderSessionId = null;
                    clearPromotedTranscriptForRekey();
                    // Retract only the old resume proof; the new authenticated
                    // candidate can already supply its own native Goal evidence.
                    if (providerSessionId) publishProviderSessionId(providerSessionId, true);
                }
                ensureGoalStatusTail(transcriptPath);
            },
            onTranscriptPromoted: async ({ providerSessionId: provenProviderSessionId, transcriptPath, isCurrent }) => {
                if (!isCurrent()) return;
                if (memberTranscriptProof && providerSessionId !== provenProviderSessionId) {
                    observeProviderSessionId(provenProviderSessionId);
                }
                if (providerSessionId !== provenProviderSessionId) return;
                if (params.enableSessionResumability === true && promotedTranscriptPath !== transcriptPath) {
                    ensureGoalStatusTail(transcriptPath);
                }
                if (!isCurrent() || providerSessionId !== provenProviderSessionId) return;
                if (params.enableSessionResumability === true) {
                    resumableProviderSessionId = provenProviderSessionId;
                    pendingResumeProviderSessionId = null;
                    promotedTranscriptPath = transcriptPath;
                    // The accepted native prompt proves this matched identity. Publish
                    // it before follow admission, whose hosted reader consumes it.
                    publishProviderSessionId(provenProviderSessionId);
                }
                // A fresh SessionStart precedes creation of Claude's JSONL file.
                // This accepted-prompt proof supplies the materialized transcript.
                await bindOrderedSourceHistory(provenProviderSessionId, {}, true);
                if (!isCurrent() || providerSessionId !== provenProviderSessionId) return;
                if (params.enableSessionResumability !== true) return;
                ensureGoalStatusTail();
            },
        })
        : null;

    function observeNativeWorkflowHook(
        nativeSessionId: string,
        payload: Readonly<Record<string, unknown>>,
        observedAt: number,
        startupReplay?: true,
    ): void {
        workflowRuntime?.observeTranscriptMessage({ ...payload, session_id: nativeSessionId }, {
            authenticatedHook: true, observedAt, ...(startupReplay ? { startupReplay } : {}),
        });
    }

    /**
     * Between turns, history that can't be followed says nothing about work that still runs: the
     * ledger keeps every task it knows. Without this the Session would never count as idle again,
     * and its computer never sleep. The next prompt tries to follow it once more.
     */
    function settleUnfollowedSourceHistory(): void {
        if (turnInFlight || !orderedSourceBinding || orderedSourceBinding.acquisition) return;
        providerActivityLedger.noteSourceBaselineComplete(orderedSourceBinding);
    }

    async function bindOrderedSourceHistory(
        nativeSessionId: string,
        payload: Readonly<Record<string, unknown>>,
        transcriptMaterialized = false,
    ): Promise<void> {
        if (!workflowRuntime || runtimeDisposed || memberTranscriptProof) return;
        let binding = orderedSourceBinding;
        if (binding?.providerSessionId !== nativeSessionId) {
            if (binding) {
                await binding.acquisition;
                await binding.handle?.dispose();
                providerActivityLedger.noteSourceBaselineComplete(binding);
            }
            if (runtimeDisposed) return;
            binding = { providerSessionId: nativeSessionId,
                replay: sessionStartKeepsConversation(payload) || initialProviderSessionId === nativeSessionId ? 'historical' : 'fresh',
                handle: null, acquisition: null };
            orderedSourceBinding = binding;
            // An unacquired baseline is a scoped unknown observation, not a lost
            // native stream. Successful acquisition retires only this pending scope;
            // genuine observation-loss flags and outstanding tasks remain intact.
            providerActivityLedger.noteSourceBaselinePending(binding);
            reconcileProviderTaskRuntimeActivityForCurrentQuery('source-baseline-pending');
        }
        if (binding.handle || binding.acquisition) {
            await binding.acquisition;
            return;
        }
        if (binding.replay === 'fresh' && !transcriptMaterialized && !sessionStartKeepsConversation(payload)) return;
        const currentBinding = binding;
        const acquisition = Promise.resolve().then(async () => {
            const followSource = sessionContext?.agentRuntime.transcripts.followSource;
            if (!followSource) throw new Error('Claude SDK work-state requires ordered source transcript following');
            const handle = await followSource({
                providerSessionId: nativeSessionId,
                replay: currentBinding.replay,
                ...(publishSdkToolEvents ? { runtimeOwnsLiveToolEvents: true } : {}),
            });
            if (runtimeDisposed || orderedSourceBinding !== currentBinding) { await handle.dispose(); return; }
            currentBinding.handle = handle;
            const noteSourceLost = (): void => {
                if (runtimeDisposed || orderedSourceBinding !== currentBinding || currentBinding.handle !== handle) return;
                providerActivityLedger.noteSourceBaselinePending(currentBinding);
                settleUnfollowedSourceHistory();
                reconcileProviderTaskRuntimeActivityForCurrentQuery('source-follow-lost');
            };
            void handle.failure?.then(noteSourceLost, noteSourceLost);
            for (const receipt of pendingNativeStarts.splice(0)) {
                if (receipt.providerSessionId !== nativeSessionId) continue;
                observeNativeWorkflowHook(nativeSessionId, receipt.payload, receipt.observedAt, true);
            }
            providerActivityLedger.noteSourceBaselineComplete(currentBinding);
            reconcileProviderTaskRuntimeActivityForCurrentQuery('source-baseline-acquired');
        }).catch((error) => {
            params.ctx.logger.warn('[ClaudeAgentSdk] ordered source transcript baseline failed', { error });
            // History observation does not decide the live SDK turn's outcome.
            // Keep its baseline pending while the turn runs; an authenticated SessionStart can
            // retry without turning accepted prompt proof into a JSONL read failure.
        });
        currentBinding.acquisition = acquisition;
        try { await acquisition; }
        finally {
            currentBinding.acquisition = null;
            if (!currentBinding.handle && orderedSourceBinding === currentBinding && !runtimeDisposed) {
                settleUnfollowedSourceHistory();
                reconcileProviderTaskRuntimeActivityForCurrentQuery('source-baseline-failed');
            }
        }
    }

    const localTerminalTurn = createClaudeLocalTerminalTurn({
        nextTurnId: () => `claude-agent-sdk-turn-${turnSequence += 1}`,
        readSessionId: readRuntimeEventSessionId,
        publish: publishRuntimeEvent,
    });

    async function observeSessionHook(
        providerSessionId: string,
        payload: Readonly<Record<string, unknown>>,
        ownerScope?: object,
        ownedSubmitSignal?: AbortSignal,
        wakeOwner = ownerScope,
    ): Promise<void> {
        if (runtimeDisposed) return;
        const observedAt = Date.now();
        if ((wakeOwner !== undefined)
            && providerActivityLedger.observeScheduledWakeHook(payload, observedAt, wakeOwner)) {
            await reconcileProviderTaskRuntimeActivityForCurrentQuery('scheduled-wake');
        }
        const lifecycle = readClaudeTaskLifecycleEnvelope(payload);
        const bufferedNativeStart = !memberTranscriptProof && lifecycle?.knownOnly === true && lifecycle.resumed === true
            && (orderedSourceBinding?.providerSessionId !== providerSessionId || !orderedSourceBinding.handle);
        if (bufferedNativeStart) {
            pendingNativeStarts.push({ providerSessionId, payload, observedAt });
        } else if (lifecycle) {
            observeNativeWorkflowHook(providerSessionId, payload, observedAt);
        }
        if (!bufferedNativeStart || ownerScope) observeProviderTaskActivity(payload, providerSessionId, ownerScope);
        await resumeIdentityOwner?.observeSessionHook(providerSessionId, payload,
            ownedSubmitSignal ? { ownedSubmitSignal } : ownerScope ? 'local_terminal' : 'sdk');
        if (readString(payload.hook_event_name ?? payload.hookEventName ?? payload.eventName) === 'SessionStart') {
            // The native process must be able to continue while its ordered source
            // baseline is acquired. The binding owns acquisition and its disposal.
            void bindOrderedSourceHistory(providerSessionId, payload).catch(error => {
                params.ctx.logger.warn('[ClaudeAgentSdk] ordered source transcript baseline failed', { error });
            });
        }
        if (ownerScope) localTerminalTurn.observeHook(payload);
        const explicitResumeFailure = resumeIdentityOwner?.readExplicitResumeFailure();
        if (explicitResumeFailure) {
            lastTurnCompletionFailure = explicitResumeFailure;
            activeCompletion?.reject(explicitResumeFailure);
        }
    }

    async function createSessionHookBinding(readOwnerScope?: () => object | null): Promise<SessionHookBinding | null> {
        const hookInstanceId = happierSessionId ?? (params.unlistedTools === 'deny' ? params.executionRunId : null);
        if (!hookInstanceId) return null;
        const sessionHooks = sessionContext?.agentRuntime.sessionHooks;
        const detachedHooks = params.ctx.agentRuntime.hooks;
        const hooks = sessionHooks ?? detachedHooks;
        if (!hooks) {
            if (!happierSessionId) return null;
            throw new Error('Claude Session hooks are unavailable for a Session-bound runtime.');
        }
        return await (async () => {
            const permissionHookTimeoutSeconds = resolveClaudePermissionHookTimeoutSeconds({ env: params.launchEnv });
            const handlePermissionHook = permissionHooksEnabled ? createClaudePermissionHookHandler({
                agentRuntime: params.ctx.agentRuntime,
                permissionEngine: { canCallTool: resolvePermissionAfterInterception },
            }) : null;
            const hookRequest: AgentSessionHookServerStartRequest = {
                ...(readOwnerScope ? { lifetime: 'invocation' as const } : {}),
                onSessionHook: async (providerSessionId, payload) => {
                    const ownerScope = readOwnerScope?.();
                    if (readOwnerScope && !ownerScope) return;
                    await observeSessionHook(providerSessionId, payload, ownerScope ?? undefined);
                },
                ...(handlePermissionHook ? {
                    onPermissionHook: handlePermissionHook,
                    defaultPermissionHookResponse: data => buildDefaultPermissionHookResponse(data, params.unlistedTools),
                    permissionRequestTimeoutMs: resolveClaudePermissionHookCeilingMs({ explicitSeconds: permissionHookTimeoutSeconds }),
                } : {}),
            };
            const server = sessionHooks && happierSessionId
                ? await sessionHooks.startServer({ ...hookRequest, providerId: 'claude', sessionId: happierSessionId,
                    lifecycle: { kind: 'session', sessionId: happierSessionId } })
                : await detachedHooks!.startServer(hookRequest);
            try {
                const assets = await hooks.resolveForwarderAssets();
                const hooksJson = buildClaudeHookPluginHooks({
                    permissionHookTimeoutSeconds,
                    transport: readOwnerScope ? 'terminal' : 'sdk',
                    port: server.port,
                    nodeExecutable: assets.nodeExecutable,
                    sessionForwarderScript: assets.sessionForwarderScript,
                    ...(permissionHooksEnabled ? {
                        permissionForwarderScript: assets.permissionForwarderScript,
                        enableLocalPermissionBridge: true,
                        unlistedTools: params.unlistedTools,
                    } : {}),
                    ...(server.sessionHookSecretFile
                        ? { sessionHookSecretFile: server.sessionHookSecretFile }
                        : {}),
                    ...(permissionHooksEnabled && server.permissionHookSecretFile
                        ? { permissionHookSecretFile: server.permissionHookSecretFile }
                        : {}),
                });
                const manifest = buildClaudeHookPluginManifest({ instanceId: hookInstanceId });
                const pluginRequest = {
                    ...(readOwnerScope ? { lifetime: 'invocation' as const } : {}),
                    files: [
                        { path: '.claude-plugin/plugin.json', json: manifest },
                        { path: 'hooks/hooks.json', json: hooksJson },
                    ],
                };
                const pluginDir = sessionHooks && happierSessionId
                    ? await sessionHooks.createPluginDir({ ...pluginRequest, providerId: 'claude',
                        lifecycle: { kind: 'session', sessionId: happierSessionId } })
                    : await detachedHooks!.createPluginDir(pluginRequest);
                return { pluginDir, async dispose() {
                    const results = await Promise.allSettled([hooks.disposePluginDir(pluginDir), server.dispose()]);
                    const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
                    if (failures.length === 0) return;
                    params.ctx.logger.warn('[ClaudeAgentSdk] Session hook resource cleanup failed', {
                        error: 'claude_session_hook_cleanup_failed',
                    });
                    if (failures.length === 1) throw failures[0];
                    throw new AggregateError(failures, 'Claude Session hook resource cleanup failed', { cause: failures[0] });
                } };
            } catch (error) {
                try {
                    await server.dispose();
                } catch (cleanupError) {
                    params.ctx.logger.warn('[ClaudeAgentSdk] Session hook resource cleanup failed', {
                        error: 'claude_session_hook_cleanup_failed',
                    });
                    throw Object.assign(new AggregateError([error, cleanupError], 'Claude Session hook preparation and cleanup failed', { cause: error }), {
          failureCause: projectSessionRuntimeFailureCause(error, 'client_start', 'agent.launch'),
        });
                }
                throw error;
            }
        })();
    }

    async function ensureSessionHookPluginDir(): Promise<string | null> {
        // SessionStart precedes SDK initialization. The existing authenticated startup hook
        // admits the transcript for resume identity and Goal following; later hooks use stdio.
        if (!permissionHooksEnabled && !resumeIdentityOwner) return null;
        if (sessionHookBinding) return sessionHookBinding.pluginDir;
        sessionHookSetupPromise ??= createSessionHookBinding().then(binding => {
            sessionHookBinding = binding;
            return binding;
        }).finally(() => { sessionHookSetupPromise = null; });
        return (await sessionHookSetupPromise)?.pluginDir ?? null;
    }

    function observeSessionWorkStateMessage(message: SDKMessage): void {
        if (!sessionWorkStateEnabled) return;
        // ONE live channel, two provider-clean sources: workflow activity + goal capability.
        workflowRuntime?.observeTranscriptMessage(message, {
            historicalReplay: isReplayClaudeAgentSdkMessage(message),
        });
        goalRuntime?.source.observeTranscriptMessage(message);
        params.observeTodoWrite?.(message);
    }

    function publishRuntimeEvent(event: ClaudeProviderEvent | null): void {
        if (!event) return;
        if (event.kind === 'turn-failed') event = { ...event,
            issue: projectClaudeRuntimeIssueQuotaWindows(event.issue, runtimeAuthIdentity.readQuotaWindows()) };
        for (const listener of Array.from(listeners)) {
            listener(event);
        }
    }

    function publishHistoricalSourceEvent(event: ClaudeHistoricalSourceEvent,
        publishHistorical: ClaudeSourceTranscriptObservation['publishHistorical']): void | Promise<void> {
        return publishHistorical ? publishHistorical(event) : publishRuntimeEvent(event);
    }

    async function publishHistoricalToolResults(events: readonly ProviderEventMessage[],
        publishHistorical: ClaudeSourceTranscriptObservation['publishHistorical']): Promise<void> {
        for (const event of events) {
            if (event.kind === 'tool-result') await publishHistoricalSourceEvent(event, publishHistorical);
        }
    }

    function publishUsageObservation(observation: ClaudeUsageObservation | null): void {
        if (!observation) return;
        for (const listener of usageObservationListeners) listener(observation);
    }

    function publishContextUsage(snapshot: SessionContextUsageSnapshotV1): void {
        publishRuntimeEvent(ClaudeProviderEventSchema.parse({
            sessionId: readRuntimeEventSessionId(),
            emittedAtMs: snapshot.observedAtMs,
            kind: 'transcript-agent-message-committed',
            agentId: 'claude',
            localId: `claude-context-usage-${snapshot.observedAtMs}`,
            body: {
                type: 'token_count',
                source: 'claude-sdk-context-usage',
                modelId: snapshot.modelId,
                context_used_tokens: snapshot.usedTokens,
                context_window_tokens: snapshot.windowTokens,
                contextSnapshot: snapshot,
            },
            meta: {
                source: 'claude-agent-sdk-context-usage',
            },
        }));
    }

    async function requestAndPublishContextUsage(turnQuery: ClaudeSdkQuery): Promise<boolean> {
        if (contextUsageRefreshPromise) return await contextUsageRefreshPromise;
        contextUsageRefreshPromise = (async () => {
            const response = await turnQuery.getContextUsage();
            const snapshot = buildClaudeLiveContextUsageSnapshot({
                response,
                observedAtMs: Date.now(),
            });
            if (!snapshot) return false;
            publishContextUsage(snapshot);
            return true;
        })().finally(() => {
            contextUsageRefreshPromise = null;
        });
        return await contextUsageRefreshPromise;
    }

    function buildQueryLaunchOptions(hookPluginDir: string | null) {
        return buildClaudeSdkQueryLaunchOptions(params, {
            skills: currentSkills, permissionMode: currentPermissionMode, workspaceWrites: currentWorkspaceWrites,
            modelId: currentModelId, providerModel: currentProviderModel, fallbackModel: currentFallbackModel,
            effort: currentEffort, ultracode: currentUltracode, hookPluginDir, mcpServers, skillOverrides,
            resolvePermission, onMcpElicitation, getOAuthToken: getClaudeSdkOAuthToken,
        });
    }

    async function withControlQuery<T>(operation: (query: ClaudeSdkQuery) => Promise<T>): Promise<T | null> {
        // A second Agent launch would replace the held one the host keeps for the next runner.
        if (agentStartAtOpen) await agentStartAtOpen;
        const retainedQuery = readLiveRetainedQuery();
        const reusableQuery = activeQuery ?? compactionControl.readQuery() ?? adoptedQuery ?? retainedQuery;
        if (reusableQuery) return await operation(reusableQuery);
        const contextUsageProviderSessionId = params.enableSessionResumability === true
            ? resumableProviderSessionId ?? pendingResumeProviderSessionId
            : providerSessionId;
        if (!contextUsageProviderSessionId) return null;

        const hookPluginDir = await ensureSessionHookPluginDir();
        const idleController = new AbortController();
        const transientQuery = createOwnedQuery({
            prompt: createIdlePromptStream(idleController.signal),
            options: { ...buildQueryLaunchOptions(hookPluginDir).options, resume: contextUsageProviderSessionId },
        });
        try {
            return await operation(transientQuery);
        } finally {
            idleController.abort();
            await transientQuery.dispose().catch(() => undefined);
        }
    }

    async function requestContextUsageOnDemand(): Promise<boolean> {
        return await withControlQuery(requestAndPublishContextUsage) ?? false;
    }

    const conversationRollback: AgentSessionConversationRollbackControl = {
        supportedModes: ['workspace_only'],
        async rollback(request, options) {
            const checkpoint = ClaudeSdkTurnCheckpointSchema.safeParse(request.affectedTurns[0].providerCheckpoint);
            if (!checkpoint.success || typeof checkpoint.data === 'string') {
                return { status: 'unavailable', retryable: false,
                    diagnostic: { code: 'claude_sdk_file_checkpoint_unavailable', severity: 'error' } };
            }
            const { userMessageId } = checkpoint.data;
            try {
                const result = await withControlQuery(query => query.rewindFiles(userMessageId, options?.signal));
                if (!result?.canRewind) {
                    return { status: 'unavailable', retryable: false,
                        diagnostic: { code: 'claude_sdk_file_checkpoint_unavailable', severity: 'error' } };
                }
                return projectAgentSessionRollbackReceipt('workspace_only', result.skippedLinks
                    ? {
                        code: 'claude_sdk_file_rewind_skipped_paths', severity: 'error',
                        message: 'Claude skipped some paths. Other files may have been restored.',
                    }
                    : true);
            } catch (error) {
                if (error instanceof Error && error.message === 'No file checkpoint found for this message.') {
                    return { status: 'unavailable', retryable: false,
                        diagnostic: { code: 'claude_sdk_file_checkpoint_unavailable', severity: 'error' } };
                }
                return { status: 'outcomeUnknown',
                    diagnostic: { code: 'claude_sdk_file_rewind_outcome_unknown', severity: 'error' } };
            }
        },
        async reconcile() {
            // Claude does not expose a history of applied rewind_files requests.
            return { status: 'unavailable', retryable: false,
                diagnostic: { code: 'claude_sdk_file_rewind_outcome_unknown', severity: 'error' } };
        },
    };

    const sdkRequestClocks = new WeakMap<SDKMessage, number>();
    function createOwnedQuery(config: Parameters<typeof queryWithContext>[1], readTurnId?: () => string | null): ClaudeSdkQuery {
        if (runtimeDisposed) throw new Error('Claude Agent SDK runtime is disposed.');
        let inference: { id: string; sessionId: string | null; startedAtMs: number } | null = null;
        const turnQuery = queryWithContext(params.queryContext ?? params.ctx.agentRuntime.exec, {
            ...config,
            // Apply the Run ceiling after advanced/native options, including idle control queries.
            options: {
                ...config.options,
                ...noToolsLaunchOptions,
                beforePromptGeneration: async ({ signal }) => {
                    const turnId = readTurnId?.();
                    if (turnId) await sessionContext?.agentRuntime.awaitTurnPublication?.(turnId, signal);
                },
                onSessionHook: async (payload, { signal }) => {
                    const nativeSessionId = readClaudeProviderIdentityValue(payload.session_id);
                    if (!nativeSessionId) return;
                    const hooks = sessionContext?.agentRuntime.sessionHooks ?? params.ctx.agentRuntime.hooks;
                    await hooks?.observeSessionHook({ providerSessionId: nativeSessionId, payload });
                    const ownedSubmitSignal = payload.hook_event_name === 'UserPromptSubmit'
                        && readTurnId && (activeQuery === turnQuery || retainedIdleQuery?.query === turnQuery) ? signal : undefined;
                    await observeSessionHook(nativeSessionId, payload, undefined, ownedSubmitSignal, turnQuery);
                },
            },
            onMessageReceived(message) {
                if (isClaudePrimaryNativeActivity(message)) {
                    const nativeSessionId = readString(message.session_id);
                    const sameSession = !nativeSessionId || !providerSessionId || nativeSessionId === providerSessionId;
                    if (!sameSession && isSdkSystemMessage(message)
                        && (message.subtype === 'init' || message.subtype === 'compact_boundary')) inference = null;
                    if (sameSession && isSdkResultMessage(message)) inference = null;
                    if (sameSession && message.type === 'stream_event' && isRecord(message.event)
                        && message.event.type === 'message_start') {
                        const start = isRecord(message.event.message) ? message.event.message : null;
                        const id = readString(start?.id);
                        if (id && inference === null && activeQuery !== turnQuery
                            && (retainedIdleQuery?.query === turnQuery || backgroundQueries.has(turnQuery))
                            && providerActivityLedger.consumeScheduledWake(turnQuery)) {
                            reconcileProviderTaskRuntimeActivityForCurrentQuery('native-turn-start');
                        }
                        inference = id ? { id, sessionId: nativeSessionId, startedAtMs: Date.now() } : null;
                    }
                    if (sameSession && isSdkAssistantMessage(message) && inference
                        && readString(message.message.id) === inference.id
                        && nativeSessionId === inference.sessionId) {
                        sdkRequestClocks.set(message, inference.startedAtMs);
                    }
                }
                if (!isReplayClaudeAgentSdkMessage(message)) {
                    for (const block of extractToolUseBlocksFromSdkMessage(message)) {
                        providerActivityLedger.observeToolUse(turnQuery, block.id, readClaudeProviderTaskToolTarget(
                            block.name, block.input, readString(message.session_id) ?? providerSessionId,
                        ));
                    }
                }
                config.onMessageReceived?.(message);
            },
            onObservationLost(reason) {
                inference = null;
                if (retainedIdleQuery?.query === turnQuery) retainedIdleQuery = null;
                providerActivityLedger.noteObservationLost(turnQuery);
                reconcileProviderTaskRuntimeActivityForCurrentQuery(reason);
                if (reason === 'dispose_failed') {
                    params.ctx.logger.warn('[ClaudeAgentSdk] Owned process cleanup failed', {
                        code: 'CLAUDE_SDK_PROCESS_CLEANUP_FAILED', ...providerActivityLedger.getSnapshot(),
                    });
                }
                config.onObservationLost?.(reason);
            },
            onProcessExited(result) {
                if (retainedIdleQuery?.query === turnQuery) {
                    retainedIdleQuery = null;
                    void turnQuery.dispose().catch(() => undefined);
                }
                if (result.providerStopped === true) {
                    providerActivityLedger.noteProviderStopped(turnQuery, result);
                    if (activeProviderTask?.ownerScope === turnQuery) reconcileActiveProviderTask();
                } else {
                    providerActivityLedger.noteObservationLost(turnQuery);
                }
                reconcileProviderTaskRuntimeActivityForCurrentQuery('owned-process-exited');
                config.onProcessExited?.(result);
            },
        });
        providerActivityLedger.registerOwner(turnQuery);
        return turnQuery;
    }

    function applyProviderTaskActivity(activity: ClaudeProviderTaskActivity, ownerScope?: object): boolean {
        return applyClaudeProviderTaskActivity({
            activity,
            ...(ownerScope ? { ownerScope } : {}),
            ledger: providerActivityLedger,
            runtimeActivityPublisher,
            logger: params.ctx.logger,
            logPrefix: '[ClaudeAgentSdk]',
        });
    }

    function reconcileActiveProviderTask(): void {
        const identity = providerActivityLedger.getActiveProviderTasks().at(-1);
        const owner = identity ? providerActivityLedger.getProviderTaskOwner(identity) : undefined;
        activeProviderTask = identity ? {
            taskId: identity.taskId,
            ...(owner ? { ownerScope: owner } : {}),
        } : null;
    }

    function observeProviderTaskActivity(message: unknown, contextualSessionId?: string, ownerScope?: object): boolean {
        const event = normalizeClaudeProviderTaskEvent(
            message,
            contextualSessionId ?? providerSessionId ?? undefined,
        );
        if (event.activity && ownerScope === undefined && isRecord(message)
            && readString(message.hook_event_name ?? message.hookEventName ?? message.eventName)) {
            const toolUseId = readString(message.tool_use_id ?? message.toolUseId);
            const toolCall = toolUseId ? providerActivityLedger.resolveToolUse(toolUseId) : null;
            const exactOwner = event.activity.type === 'terminal' && toolCall?.target
                ? toolCall.target.sessionId === event.activity.sessionId && toolCall.target.taskId === event.activity.taskId
                    ? toolCall.targetOwner : undefined
                : toolCall?.ownerScope;
            if (exactOwner instanceof ClaudeSdkQuery) ownerScope = exactOwner;
        }
        let didObserveActivity = false;
        if (event.activity) {
            didObserveActivity = applyProviderTaskActivity(event.activity, ownerScope);
            if (!didObserveActivity && event.activity.type === 'terminal') return false;
        }

        if (event.interruptTarget?.type === 'active') {
            const taskOwner = event.activity ? providerActivityLedger.getProviderTaskOwner(event.activity) : undefined;
            if (taskOwner) ownerScope = taskOwner;
            activeProviderTask = { taskId: event.interruptTarget.taskId, ...(ownerScope ? { ownerScope } : {}) };
        } else if (
            event.interruptTarget?.type === 'terminal'
            && activeProviderTask?.taskId === event.interruptTarget.taskId
            && (activeProviderTask.ownerScope === undefined || activeProviderTask.ownerScope === ownerScope)
        ) {
            reconcileActiveProviderTask();
        }
        return didObserveActivity;
    }

    function reconcileProviderTaskRuntimeActivityForCurrentQuery(reason: string): Promise<void> {
        return publishClaudeProviderTaskInventory({
            ledger: providerActivityLedger,
            runtimeActivityPublisher,
            logger: params.ctx.logger,
            logPrefix: '[ClaudeAgentSdk]',
            reason,
        });
    }

    type ResultTurn = Readonly<{
        completion: DeferredCompletion;
        message: SDKResultMessage;
        messageSequence: number;
        publishedTranscriptText: boolean;
        turnQuery: ClaudeSdkQuery;
        turnId: string | null;
        modelId: string | null;
    }>;

    function publishResultUsage(message: SDKResultMessage, observedAtMs: number, modelId: string | null): void {
        const observation = buildClaudeSdkResultUsageObservation({
            modelId,
            ...(currentProviderModel ? { modelSource: 'provider' } : {}),
            observedAtMs,
            result: message,
        });
        publishUsageObservation(observation);
        if (params.publishTranscriptMessages === true && observation?.contextSnapshot) {
            publishContextUsage(observation.contextSnapshot);
        }
    }

    function publishResultEvidence(turn: ResultTurn, publishTranscript = true, emptyAnswerNotice = false): void {
        const observedAtMs = Date.now();
        if (params.publishTranscriptMessages === true) {
            publishRuntimeEvent(mapSdkResultUsageTranscriptEvent({
                message: turn.message,
                sessionId: readString(params.happierSessionId) ?? providerSessionId ?? 'claude-agent-sdk',
                sequence: turn.messageSequence,
                modelId: turn.modelId,
            }));
        }
        publishResultUsage(turn.message, observedAtMs, turn.modelId);
        if (publishTranscript && (params.publishTranscriptMessages === true || params.publishSdkMessages === true)
            && (!turn.publishedTranscriptText || turn.message.structured_output !== undefined)) {
            const resultTranscriptEvent = mapResultTranscriptEvent({
                message: turn.message,
                sessionId: readString(params.happierSessionId) ?? providerSessionId ?? 'claude-agent-sdk',
                sequence: turn.messageSequence,
                turnId: activeCompletion === turn.completion && !cancelledQueries.has(turn.turnQuery) ? turn.turnId : null,
                emptyAnswerNotice,
            });
            if (resultTranscriptEvent) publishRuntimeEvent(resultTranscriptEvent);
        }
    }

    function completeSuccessfulTurn(
        turn: ResultTurn,
        publishTerminal: (event: ClaudeProviderEvent) => void,
        turnHasPerson: boolean,
    ): void {
        // A Run hands its last text on as the result, so a sentence of ours must not stand there.
        const emptyAnswerNotice = turnHasPerson && !params.executionRunId && turn.message.result === ''
            && turn.message.stop_reason === 'end_turn' && turn.message.terminal_reason === 'completed';
        publishResultEvidence(turn, true, emptyAnswerNotice);
        if (activeQuery === turn.turnQuery) activeQuery = null;
        releaseActiveTurn(turn.completion);
        publishSteerAvailability();
        publishTerminal(mapSdkRuntimeEvent({
            message: turn.message,
            sessionId: readRuntimeEventSessionId(),
            turnId: turn.turnId ?? 'claude-agent-sdk-turn',
        })!);
        reconcileProviderTaskRuntimeActivityForCurrentQuery('foreground-result');
        turn.completion.resolve();
    }

    function completeProviderBackgroundObservation(turnQuery: ClaudeSdkQuery): void {
        providerActivityLedger.completeQueryObservation(turnQuery);
        backgroundQueries.delete(turnQuery);
        if (backgroundQueries.size === 0) {
            reconcileProviderTaskRuntimeActivityForCurrentQuery('background-observation-complete');
        }
    }

    /**
     * Publishes the resume id and, when this generation already materialized
     * one, the transcript path holding that id's conversation.
     * `promotedTranscriptPath` is only set by `onTranscriptPromoted`, which
     * fires after a submitted prompt materialized in that exact transcript for
     * that exact id — so the pair published here is matched by construction, and
     * a re-key clears the path before the new id is published.
     */
    function publishProviderSessionId(nextSessionId: string, isExistingResume = false): void {
        const nativeSessionLogPath = providerSessionId === nextSessionId
            ? promotedTranscriptPath
            : null;
        if (memberTranscriptProof && !nativeSessionLogPath) return;
        if (!canPublishSessionResumeIdentity({
            isExistingResume: isExistingResume
                || pendingResumeProviderSessionId === nextSessionId
                || initialProviderSessionId === nextSessionId,
            // Without native resumability, identity comes from the SDK's
            // running prompt query, not an idle SessionStart hook.
            hasResumeEvidence: Boolean(nativeSessionLogPath) || params.enableSessionResumability !== true,
        })) return;
        publishRuntimeEvent(ClaudeProviderEventSchema.parse({
            sessionId: readString(params.happierSessionId) ?? nextSessionId,
            emittedAtMs: Date.now(),
            kind: 'session-id-publish',
            publishedSessionId: nextSessionId,
            source: 'claude-agent-sdk',
            ...(nativeSessionLogPath ? { nativeSessionLogPath } : {}),
        }));
    }

    function clearPromotedTranscriptForRekey(): void {
        const previousTranscriptPath = promotedTranscriptPath;
        if (!previousTranscriptPath) return;
        promotedTranscriptPath = null;
        const previousGoalStatusTail = goalStatusTail;
        goalStatusTail = null;
        goalStatusTranscriptPath = null;
        if (previousGoalStatusTail) void retireGoalStatusTail(previousGoalStatusTail);
    }

    function observeProviderSessionId(value: unknown): void {
        const nextSessionId = readClaudeProviderIdentityValue(value);
        if (!nextSessionId) return;
        const identityChanged = providerSessionId !== nextSessionId;
        if (identityChanged) {
            resumableProviderSessionId = null;
            if (pendingResumeProviderSessionId !== nextSessionId) {
                pendingResumeProviderSessionId = null;
            }
        }
        providerSessionId = nextSessionId;
        if (identityChanged) clearPromotedTranscriptForRekey();
        publishProviderSessionId(nextSessionId);
        if (params.enableSessionResumability !== true) ensureGoalStatusTail();
    }

    function readRuntimeEventSessionId(): string {
        if (params.publishTranscriptMessages === true) {
            return readString(params.happierSessionId) ?? providerSessionId ?? 'claude-agent-sdk';
        }
        return providerSessionId ?? readString(params.happierSessionId) ?? 'claude-agent-sdk';
    }

    const sessionMcp = sessionContext?.sessions.current.mcp;
    const onMcpElicitation: McpElicitationCallback | null = sessionMcp ? async (request, { requestId, signal }) => {
        const prompt = readString(request.message);
        const result = await sessionMcp.elicit({
            requestId,
            serverName: readString(request.mcp_server_name) ?? 'MCP server',
            toolName: 'elicitation',
            input: request,
            ...(prompt ? { prompt } : {}),
            ...(request.mode !== 'url' && request.requested_schema !== undefined ? { schema: request.requested_schema } : {}),
        }, { signal });
        if (result.status === 'accepted') {
            return { action: 'accept', ...(request.mode === 'url' ? {} : { content: result.content ?? {} }) };
        }
        return { action: result.status === 'declined' ? 'decline' : 'cancel' };
    } : null;

    async function resolvePermission(
        toolName: string,
        input: unknown,
        options: Parameters<CanCallToolCallback>[2],
    ): Promise<PermissionResult> {
        const parsedInput = readAgentToolInputRecord(input);
        if (!parsedInput) return deniedToolInterception('Claude supplied invalid tool input.');
        let interception: Awaited<ReturnType<AgentSessionHostServices['toolExecution']['before']>>;
        try {
            interception = await params.ctx.agentRuntime.toolExecution.before({
                callId: readString(options.toolUseId) ?? options.requestId ?? `claude-sdk:${randomUUID()}`,
                name: toolName,
                input: parsedInput,
            }, { signal: options.signal });
        } catch {
            return deniedToolInterception('Tool interception failed.');
        }
        if (interception.status === 'rejected') {
            return { behavior: 'deny', message: interception.message ?? 'Tool execution was rejected.' };
        }
        if (interception.status === 'failed') {
            return deniedToolInterception('Tool interception failed.');
        }
        const transformedInput = readAgentToolInputRecord(interception.input);
        if (!transformedInput) {
            return deniedToolInterception('Tool interception returned invalid input.');
        }
        return resolvePermissionAfterInterception(toolName, transformedInput, options);
    }

    async function resolvePermissionAfterInterception(
        toolName: string,
        input: unknown,
        options: Parameters<ClaudePermissionEngine['canCallTool']>[2] = {},
    ): Promise<PermissionResult> {
        if (noTools) {
            return { behavior: 'deny', message: 'Tools are disabled for this execution run.', interrupt: true };
        }
        const result = await permissionEngine.canCallTool(toolName, input, options);
        if (result.behavior === 'allow' && Array.isArray(result.updatedPermissions)
            && result.updatedPermissions.some((update: unknown) => isRecord(update) && update.type === 'setMode'
                && typeof update.mode === 'string' && update.mode !== synchronizedNativePermissionMode)) {
            // An approval updates the receiving Claude process. Other live queries
            // and future launches still use their own configured mode.
            synchronizedNativePermissionMode = null;
        }
        return result;
    }

    const claudeSubscriptionRuntimeAuthSelection = readClaudeSubscriptionRuntimeAuthSelectionFromEnv(params.launchEnv);
    const claudeSubscriptionRuntimeAuthSelectionJson = readAgentToolInputRecord(
        claudeSubscriptionRuntimeAuthSelection,
    );
    const refreshRuntimeAuth = sessionContext?.sessions.current.auth?.services?.refreshRuntimeAuth;
    let lastClaudeSdkOAuthTokenFingerprint: string | null = null;
    let pendingClaudeSdkOAuthRefreshAttempt: Readonly<{
        expectedCredentialRevision: string;
        refreshAttemptId: string;
    }> | null = null;
    const requestClaudeSdkRuntimeAuthRefresh = (
        claudeSubscriptionRuntimeAuthSelection
        && claudeSubscriptionRuntimeAuthSelectionJson
        && typeof refreshRuntimeAuth === 'function'
    )
        ? async (input: Readonly<{
            reason: string;
            signal?: AbortSignal;
            failingAccessTokenFingerprint?: string | null;
        }>): Promise<unknown> => {
            // The SDK calls this again after a delivered token fails; carry only the previous
            // token fingerprint so the daemon can adopt a newer stored token before forcing rotation.
            const expectedCredentialRevision = claudeSubscriptionRuntimeAuthSelection.credentialRevision;
            const refreshAttempt = pendingClaudeSdkOAuthRefreshAttempt?.expectedCredentialRevision === expectedCredentialRevision
                ? pendingClaudeSdkOAuthRefreshAttempt
                : Object.freeze({
                    expectedCredentialRevision,
                    refreshAttemptId: `claude-auth-refresh-${randomUUID()}`,
                });
            pendingClaudeSdkOAuthRefreshAttempt = refreshAttempt;
            const refreshRequest = {
                agentId: 'claude',
                serviceId: 'claude-subscription',
                refreshAttemptId: refreshAttempt.refreshAttemptId,
                targetId: readString(params.happierSessionId),
                selection: claudeSubscriptionRuntimeAuthSelectionJson,
                expectedCredentialRevision,
                reason: input.reason,
                ...(input.failingAccessTokenFingerprint !== undefined
                    ? { failingAccessTokenFingerprint: input.failingAccessTokenFingerprint }
                    : {}),
            };
            const result = await refreshRuntimeAuth(refreshRequest, { signal: input.signal });
            const accessToken = readRefreshedAccessToken(result);
            if (accessToken) {
                pendingClaudeSdkOAuthRefreshAttempt = null;
                lastClaudeSdkOAuthTokenFingerprint = computeClaudeSubscriptionAccessTokenFingerprint(accessToken);
            }
            return result;
        }
        : null;
    const getClaudeSdkOAuthToken = requestClaudeSdkRuntimeAuthRefresh
        ? async (options: { signal: AbortSignal }): Promise<string | null> => {
            const result = await requestClaudeSdkRuntimeAuthRefresh({
                reason: 'claude_agent_sdk_oauth_token_refresh',
                signal: options.signal,
                failingAccessTokenFingerprint: lastClaudeSdkOAuthTokenFingerprint,
            });
            return readRefreshedAccessToken(result);
        }
        : null;

    function publishSdkTurnCheckpoint(
        completion: DeferredCompletion, turnId: string | null, assistantMessageId?: string,
    ): void {
        const file = completion.readFileCheckpoint();
        const providerCheckpoint = file
            ? { kind: 'claude_sdk_user_message_id' as const, userMessageId: file.userMessageId,
                ...(assistantMessageId ? { assistantMessageId } : {}) }
            : assistantMessageId;
        if (!turnId || !providerCheckpoint) return;
        // The host accepts one checkpoint per turn. Both vendor positions are fixed
        // now, so rewind and historical fork can share the same persisted evidence.
        publishRuntimeEvent({
            kind: 'sdk-turn-checkpoint',
            sessionId: readRuntimeEventSessionId(),
            emittedAtMs: Date.now(),
            turnId,
            providerCheckpoint,
            ...(file ? { inputId: file.inputId } : {}),
        });
    }

    function publishCancelledTurnTerminal(completion: DeferredCompletion, reason: string, turnId: string | null): void {
        if (!completion.claimTerminalPublication()) return;
        publishSdkTurnCheckpoint(completion, turnId);
        publishRuntimeEvent(ClaudeProviderEventSchema.parse({
            sessionId: readRuntimeEventSessionId(),
            emittedAtMs: Date.now(),
            kind: 'turn-cancelled',
            turnId: turnId ?? 'claude-agent-sdk-turn',
            reason,
        }));
    }

    /**
     * A user cancellation is a local authority decision, not a provider observation: the turn ends
     * as soon as the interrupt is dispatched. Waiting for the provider's trailing interruption
     * result left `waitForProviderTurnCompletion` unsettled and `turnInFlight` latched whenever a
     * wedged CLI never answered, so the session could never accept another prompt. The interrupted
     * query keeps draining so its trailing result can still retain the process for the next turn.
     */
    function settleUserCancelledTurn(turnQuery: ClaudeSdkQuery): void {
        if (activeQuery !== turnQuery) return;
        const completion = activeCompletion;
        if (!completion) return;
        const cancelledTurnId = currentTurnId;
        releaseActiveTurn(completion);
        publishSteerAvailability();
        lastTurnCompletionFailure = null;
        reconcileProviderTaskRuntimeActivityForCurrentQuery('user-cancelled');
        publishCancelledTurnTerminal(completion, 'user_request', cancelledTurnId);
        completion.resolve();
    }

    async function consumeTurnMessages(
        turnQuery: ClaudeSdkQuery,
        completion: DeferredCompletion,
        turnId: string | null,
        launchEffort?: string | null,
        mcpInventory?: ClaudeMcpNativeInventory,
        /** The same process went on to this turn: the row that opened it, and what its reader already knows. */
        handover?: Readonly<{ message: SDKMessage; toolCallsById: Map<string, SdkToolCall>; causes: ClaudeBackgroundTaskCauses }>,
        /** The host knows no person for a turn that was running before this process read it. */
        turnHasPerson = true,
    ): Promise<void> {
        const mcpUsage = createClaudeMcpUsageWitness(
            Object.keys(params.mcpServers ?? {}).filter(name => name !== 'happier'), Date.now(), mcpInventory,
        );
        const skillUsage = createClaudeSkillUsageWitness();
        let sawResult = false;
        let retainQueryForNextTurn = false;
        let messageSequence = 0;
        let publishedTranscriptText = false;
        let rejectedAllowance: ClaudeSessionRuntimeUsageLimitDetails | null = null;
        const usesConfiguredProvider = currentProviderModel !== undefined;
        let foregroundCompleted = false;
        const projectRetryProgress = createClaudeAgentSdkRetryProgress();
        const readForegroundTurnId = (): string | null => !foregroundCompleted
            && !cancelledQueries.has(turnQuery) && activeCompletion === completion ? turnId : null;
        let sdkResultSubtype: string | null = null;
        let observedMainModelId: string | null = null;
        let completedMessageCandidate: Readonly<{ uuid: unknown; sessionId: unknown }> | null = null;
        let unpublishedLaunchEffort = launchEffort ?? null;
        const toolCallsById = handover?.toolCallsById ?? new Map<string, SdkToolCall>();
        const causes = handover?.causes ?? createClaudeBackgroundTaskCauses(event => publishRuntimeEvent(ClaudeProviderEventSchema.parse({
            ...event, sessionId: readRuntimeEventSessionId(), emittedAtMs: Date.now(),
        })));
        let openingMessage = handover?.message ?? null;
        let handedOver = false;
        /** Claude has answered: what it says next opens another run. */
        let answered = false;
        let runNamesMessage = false;
        /** Claude names a failure in an answer and again in the result of that run. */
        let runFailed = false;
        /** How many of its own Agents worked when Claude stopped to wait for them. Null when it doesn't wait for one. */
        let awaitedAgents: number | null = null;
        const continueWith = (message: SDKMessage, next: Readonly<{ completion: DeferredCompletion; turnId: string | null; hasPerson: boolean }>): void => {
            handedOver = true;
            causes.endTurn();
            if (retainedIdleQuery?.query === turnQuery) retainedIdleQuery = null;
            backgroundQueries.delete(turnQuery);
            cancelledQueries.delete(turnQuery);
            activeCompletion = next.completion;
            activeQuery = turnQuery;
            turnInFlight = true;
            publishSteerAvailability();
            providerActivityLedger.resumeQueryObservation(turnQuery);
            void consumeTurnMessages(turnQuery, next.completion, next.turnId, unpublishedLaunchEffort,
                mcpUsage.readReusableInventory(), { message, toolCallsById, causes }, next.hasPerson);
        };
        const publishSkillUsage = (usedTurnId: string | null): void => {
            const skills = skillUsage.finish();
            if (usedTurnId && skills.length) publishRuntimeEvent(ClaudeProviderEventSchema.parse({ kind: 'skill-usage',
                sessionId: readRuntimeEventSessionId(), turnId: usedTurnId, emittedAtMs: Date.now(), skills }));
        };
        const publishMcpUsage = (usedTurnId: string | null, processEnds: boolean): void => {
            if (usedTurnId && Object.keys(params.mcpServers ?? {}).length > 0) {
                publishRuntimeEvent(ClaudeProviderEventSchema.parse({ kind: 'mcp-tool-usage',
                    sessionId: readRuntimeEventSessionId(), turnId: usedTurnId, emittedAtMs: Date.now(),
                    ...mcpUsage.finish(Date.now(), processEnds) }));
            }
        };
        const completeOpenTurn = (): void => {
            if (foregroundCompleted) return;
            publishSkillUsage(readForegroundTurnId());
            publishMcpUsage(readForegroundTurnId(), false);
            releaseActiveTurn(completion);
            publishTerminal(ClaudeProviderEventSchema.parse({ kind: 'turn-complete', sessionId: readRuntimeEventSessionId(),
                emittedAtMs: Date.now(), turnId: turnId ?? 'claude-agent-sdk-turn' }));
            reconcileProviderTaskRuntimeActivityForCurrentQuery('open-turn-complete');
            completion.resolve();
        };
        /** Claude reached the message of a person: a turn it had started itself ends here. */
        const beginWaitingTurn = (message: SDKMessage): boolean => {
            const next = waitingTurn;
            if (next?.query !== turnQuery || !readClaudeStartedUserMessageUuids(message).includes(next.uuid)) return false;
            completeOpenTurn();
            waitingTurn = null;
            lastTurnCompletionFailure = null;
            if (pendingSubmission === next.submission) pendingSubmission = null;
            currentTurnId = next.hostTurnId;
            continueWith(message, { completion: next.completion, turnId: next.turnId, hasPerson: true });
            next.settle(true);
            return true;
        };
        const beginSelfStartedTurn = (message: SDKMessage): boolean => {
            if (!startsClaudeRun(message)) return false;
            const endsFailedRun = runFailed && message.type === 'result';
            runFailed = false;
            if (endsFailedRun) return false;
            const openTurnId = answered && !runNamesMessage && turnHasPerson ? readForegroundTurnId() : null;
            // A turn kept open for its own Agent answers only its own work: its person asked for nothing else.
            if (foregroundCompleted ? retainedIdleQuery?.query !== turnQuery && waitingTurn?.query !== turnQuery
                : !openTurnId || !(causes.hasUnanswered() ? causes.answersOtherThan(openTurnId) : awaitedAgents !== null && countWorkingAgents() >= awaitedAgents)) return false;
            completeOpenTurn();
            const cause = causes.takeCause();
            const nextTurnId = `claude-agent-sdk-turn-${randomUUID()}`;
            const next = createDeferred();
            next.promise.catch(() => undefined);
            currentTurnId = nextTurnId;
            selfStartedTurn = { turnId: nextTurnId, completion: next };
            lastTurnCompletionFailure = null;
            publishRuntimeEvent(ClaudeProviderEventSchema.parse({ kind: 'turn-start', sessionId: readRuntimeEventSessionId(),
                emittedAtMs: Date.now(), turnId: nextTurnId, startedBy: 'provider', ...(cause ?? {}) }));
            if (cause) publishRuntimeEvent(ClaudeProviderEventSchema.parse({ kind: 'provider-continuation-released',
                sessionId: readRuntimeEventSessionId(), emittedAtMs: Date.now(), continuationId: cause.continuationId }));
            continueWith(message, { completion: next, turnId: nextTurnId, hasPerson: cause !== null });
            return true;
        };
        const foregroundAgents = new Map<string, string>();
        const isForegroundAgent = ({ sessionId, taskId }: ClaudeProviderTaskIdentity): boolean =>
            foregroundAgents.get(taskId) === sessionId;
        const countWorkingAgents = (): number => [...foregroundAgents.keys()].filter(taskId => providerActivityLedger
            .hasUnsettledProviderTasks(turnQuery, identity => identity.taskId === taskId && isForegroundAgent(identity))).length;
        const publishTerminal = (event: ClaudeProviderEvent, assistantMessageId?: string): void => {
            if (!completion.claimTerminalPublication()) return;
            publishSdkTurnCheckpoint(completion, turnId, assistantMessageId);
            if (event.kind === 'turn-failed') {
                const exit = turnQuery.readExitResult();
                params.ctx.logger.warn('[ClaudeAgentSdk] Turn failed', {
                    sessionId: readString(params.happierSessionId) ?? event.sessionId,
                    turnId: event.turnId,
                    code: readFailureDiagnosticCode(event.issue.code),
                    source: event.issue.source,
                    sdkResultSubtype,
                    processExitObserved: exit !== null,
                    exitCode: exit?.exitCode ?? null,
                    signal: exit?.signal ?? null,
                    stderrSummary: summarizeFailureStderr(exit?.stderr),
                });
            }
            publishRuntimeEvent(event);
        };
        const publishFailedTerminal = (
            error: Error,
            source: ClaudeSessionRuntimeIssueSource,
            code: string,
        ): void => {
            const startupFailure = readClaudeSdkStartupFailure(error);
            publishTerminal(ClaudeProviderEventSchema.parse({
                sessionId: readRuntimeEventSessionId(),
                emittedAtMs: Date.now(),
                kind: 'turn-failed',
                turnId: turnId ?? 'claude-agent-sdk-turn',
                issue: buildClaudeSessionRuntimeIssue({
                    code: startupFailure?.code ?? code,
                    source,
                    occurredAt: Date.now(),
                    agentId: 'claude',
                    sanitizedPreview: sanitizeProviderErrorPreview(error.message),
                    failureCause: projectSessionRuntimeFailureCause(error, startupFailure ? 'client_start' : 'turn', 'agent.turn'),
                }),
            }));
        };
        const publishProviderFailureTerminal = (failure: ClaudeProviderFailureEvidence): void => {
            publishTerminal(ClaudeProviderEventSchema.parse({
                sessionId: readRuntimeEventSessionId(),
                emittedAtMs: Date.now(),
                kind: 'turn-failed',
                turnId: turnId ?? 'claude-agent-sdk-turn',
                issue: buildClaudeSessionRuntimeIssue({
                    code: failure.code,
                    source: failure.source,
                    occurredAt: failure.occurredAtMs ?? Date.now(),
                    agentId: 'claude',
                    sanitizedPreview: failure.preview,
                    failureCause: failure.failureCause,
                    usageLimit: failure.usageLimit,
                }),
            }));
        };
        const publishCancelledTerminal = (reason: string): void => {
            publishCancelledTurnTerminal(completion, reason, turnId);
        };
        try {
            while (true) {
                const nextMessage = openingMessage ? null : await turnQuery.next();
                if (nextMessage?.done) break;
                const message: SDKMessage = openingMessage ?? nextMessage!.value;
                openingMessage = null;
                if (isClaudeEmptyTaskNotificationResult(message)) continue;
                if (beginWaitingTurn(message) || beginSelfStartedTurn(message)) return;
                if (isSdkSystemMessage(message) && message.subtype === 'init') {
                    runNamesMessage = readClaudeStartedUserMessageUuids(message).length > 0;
                }
                if (answered && !runNamesMessage && startsClaudeRun(message)) {
                    // This turn was kept open for the answer to its own Agent, so the answer has its person already.
                    answered = false;
                    const cause = causes.takeCause();
                    if (cause) publishRuntimeEvent(ClaudeProviderEventSchema.parse({ kind: 'provider-continuation-released',
                        sessionId: readRuntimeEventSessionId(), emittedAtMs: Date.now(), continuationId: cause.continuationId }));
                }
                const retryProgress = projectRetryProgress(message, readForegroundTurnId(), readRuntimeEventSessionId());
                if (retryProgress) publishRuntimeEvent(ClaudeProviderEventSchema.parse(retryProgress));
                if (isSdkResultMessage(message)) {
                    sdkResultSubtype = message.subtype === 'success'
                        || message.subtype === 'error_max_turns'
                        || message.subtype === 'error_during_execution'
                        ? message.subtype : 'Unrecognized result subtype (details redacted)';
                }
                if (!isReplayClaudeAgentSdkMessage(message)) {
                    mcpUsage.observe(message);
                    skillUsage.observe(message);
                }
                const commands = readClaudeNativeCommands(message);
                if (commands !== null) {
                    publishRuntimeEvent(ClaudeProviderEventSchema.parse({
                        kind: 'available-commands', sessionId: readRuntimeEventSessionId(),
                        emittedAtMs: Date.now(), commands,
                    }));
                }
                messageSequence += 1;
                const assistantSidechainId = isSdkAssistantMessage(message) ? readSdkSidechainId(message) : undefined;
                const childModelId = assistantSidechainId ? readClaudeAssistantModelId(message) : null;
                const assistantModelId = assistantSidechainId ? null : readSdkAssistantModelId(message);
                if (publishSdkToolEvents && assistantSidechainId && childModelId) {
                    const child = toolCallsById.get(assistantSidechainId);
                    if (child?.observedModelId !== childModelId) {
                        if (child) child.observedModelId = childModelId;
                        publishRuntimeEvent(nativeChildModelEvent(readRuntimeEventSessionId(), assistantSidechainId, childModelId));
                    }
                }
                if (publishSdkToolEvents && providerSessionId && isSdkSystemMessage(message)
                    && message.subtype === 'task_notification' && !isReplayClaudeAgentSdkMessage(message)) {
                    const settled = readClaudeTaskLifecycleEnvelope(message);
                    if (settled?.taskId && settled.toolUseId && settled.sourceSessionId === providerSessionId
                        && (settled.status === 'complete' || settled.status === 'failed' || settled.status === 'cancelled')) {
                        const child = toolCallsById.get(settled.toolUseId);
                        if (child && !child.observedModelId && isGenericSubagentToolName(child.name)) {
                            // Fast foreground calls can settle without an SDK child assistant row.
                            const transcriptPath = promotedTranscriptPath
                                ?? join(getClaudeProjectPath(params.directory, undefined, params.launchEnv), `${providerSessionId}.jsonl`);
                            const modelId = await readClaudeNativeChildJournalModel(transcriptPath, providerSessionId, settled.taskId);
                            if (modelId) {
                                child.observedModelId = modelId;
                                publishRuntimeEvent(nativeChildModelEvent(readRuntimeEventSessionId(), settled.toolUseId, modelId));
                            }
                        }
                    }
                }
                if (assistantModelId) {
                    observedMainModelId = assistantModelId;
                    if (activeQuery === turnQuery) {
                        publishEffectiveModel({ modelId: assistantModelId,
                            ...(unpublishedLaunchEffort ? { reasoningEffort: unpublishedLaunchEffort } : {}) });
                        unpublishedLaunchEffort = null;
                    }
                }
                if (isClaudeProviderActivityHookObservationLoss(message, providerSessionId)) {
                    providerActivityLedger.noteObservationLost(turnQuery);
                    reconcileProviderTaskRuntimeActivityForCurrentQuery('hook-response-observation-lost');
                }
                if (
                    requestClaudeSdkRuntimeAuthRefresh
                    && !currentProviderModel
                    && hasClaudeAgentSdkDefinitiveSubagentRuntimeAuthFailureEvidence(message)
                ) {
                    await requestClaudeSdkRuntimeAuthRefresh({
                        reason: 'claude_agent_sdk_subagent_oauth_revoked',
                    }).catch(() => undefined);
                }
                const providerRetryAuthFailure = currentProviderModel && readForegroundTurnId()
                    ? readClaudeAgentSdkBoundProviderRetryAuthFailure(message)
                    : undefined;
                if (message.type === 'rate_limit_event' && readForegroundTurnId() && isClaudePrimaryNativeActivity(message)) {
                    const nativeSessionId = readClaudeProviderIdentityValue(message.session_id);
                    if (!nativeSessionId || !providerSessionId || nativeSessionId === providerSessionId) {
                        // The quota event describes availability. Only the same turn's failed
                        // assistant or result can turn it into a Session issue.
                        const allowance = mapClaudeProviderFailureToUsageDetails(message);
                        rejectedAllowance = allowance?.limitCategory === 'usage_limit'
                            && allowance.overage?.status !== 'allowed' && allowance.overage?.status !== 'allowed_warning'
                            ? allowance : null;
                    }
                }
                const nextProviderFailure: ClaudeProviderFailureEvidence | null = providerRetryAuthFailure
                    ? { ...providerRetryAuthFailure, preview: providerRetryAuthFailure.sanitizedPreview ?? null }
                    : readProviderFailureEvidence(message, rejectedAllowance, usesConfiguredProvider);
                observeSessionWorkStateMessage(message);
                if (isSdkSystemMessage(message) && !isReplayClaudeAgentSdkMessage(message)) {
                    let warning: string | null = null;
                    if (message.subtype === 'informational' && message.level === 'warning') {
                        warning = sanitizeProviderErrorPreview(message.content);
                    } else if (message.subtype === 'session_writes_lost' && Array.isArray(message.lost) && message.lost.includes('transcript')) {
                        warning = 'Claude could not save this conversation.';
                        if (message.error_code === 'EDQUOT') warning = 'Claude could not save this conversation because the disk quota was exceeded.';
                        if (message.error_code === 'ENOSPC') warning = 'Claude could not save this conversation because the disk is full.';
                    }
                    const turnId = readForegroundTurnId();
                    if (warning) publishRuntimeEvent(ClaudeProviderEventSchema.parse({
                        kind: 'transcript-agent-message-committed', sessionId: readRuntimeEventSessionId(),
                        emittedAtMs: Date.now(), agentId: 'claude',
                        localId: `claude-sdk-notice-${readString(message.uuid) ?? randomUUID()}`,
                        ...(turnId ? { turnId } : {}),
                        body: { type: 'message', message: warning }, meta: { source: 'claude-agent-sdk' },
                    }));
                }
                if (isSdkSystemMessage(message) && message.subtype === 'compact_boundary'
                    && !isReplayClaudeAgentSdkMessage(message)) {
                    const compactMetadata = isRecord(message.compact_metadata) ? message.compact_metadata : null;
                    publishRuntimeEvent(ClaudeProviderEventSchema.parse({
                        kind: 'context-compaction', sessionId: readRuntimeEventSessionId(), emittedAtMs: Date.now(),
                        compactionId: readString(message.uuid) ?? randomUUID(), phase: 'completed',
                        trigger: compactMetadata?.trigger === 'auto' ? 'automatic'
                            : compactMetadata?.trigger === 'manual' ? 'manual' : 'unknown',
                        ...readClaudeCompactionMetadata(message),
                        ...(readForegroundTurnId() ? { turnId: readForegroundTurnId() } : {}),
                    }));
                }
                const completedBackgroundTasks = observeProviderTaskActivity(message, undefined, turnQuery)
                    && sawResult
                    && !providerActivityLedger.hasUnsettledProviderTasks(turnQuery);
                if (params.enableSessionWorkState === true && message.type === 'user'
                    && readForegroundTurnId() && isClaudePrimaryNativeActivity(message)) {
                    const launch = readClaudeTaskLifecycleEnvelope(message);
                    if (launch?.subtype === 'async-launch' && launch.taskId && launch.toolUseId) {
                        const toolName = toolCallsById.get(launch.toolUseId)?.name;
                        const sessionId = launch.sourceSessionId ?? providerSessionId;
                        if (toolName && isGenericSubagentToolName(toolName) && sessionId) {
                            foregroundAgents.set(launch.taskId, sessionId);
                        }
                    }
                }
                const isSuccessfulResultMessage = isSdkResultMessage(message)
                    && readClaudeAgentSdkResultFailureCode(message) === null;
                if (nextProviderFailure || (isSdkResultMessage(message) && !isSuccessfulResultMessage)) {
                    // Recovery needs the same persisted conversation proof as a
                    // successful turn. Drain pending native rows before failure
                    // publication, so a fresh quota turn can retain its identity.
                    await resumeIdentityOwner?.settleCurrentCandidate();
                }
                // The failed-turn issue carries the limit's message and its reset.
                // Publishing it as assistant output would say it twice, or append it to the recovered answer.
                const isUsageLimitFailure = Boolean(nextProviderFailure?.usageLimit);
                if (!isUsageLimitFailure && !isSdkResultMessage(message) && (params.publishSdkMessages === true
                    || (params.publishTranscriptMessages === true && message.type === 'stream_event'))) {
                    const runtimeEvent = mapSdkRuntimeEvent({
                        message,
                        sessionId: providerSessionId ?? readString(params.happierSessionId) ?? 'claude-agent-sdk',
                        turnId: readForegroundTurnId(),
                    });
                    publishRuntimeEvent(runtimeEvent);
                }
                if (extractToolUseBlocksFromSdkMessage(message)
                    .some(block => normalizeClaudeToolNameToCanonicalToolNameV2(block.name) === 'AgentTeamCreate')) queriesWithTeam.add(turnQuery);
                // The task projector decides first: a correlated hand-back waits for its terminal
                // notification instead of becoming peer text. Publication order stays text before tool events.
                const toolRuntimeEvents = publishSdkToolEvents
                    ? mapSdkToolRuntimeEvents({
                        message,
                        sessionId: readRuntimeEventSessionId(),
                        turnId: readForegroundTurnId(),
                        toolCallsById,
                        taskNotificationProjector,
                        canStopChild: toolUseId => !isReplayClaudeAgentSdkMessage(message)
                            && providerSessionId !== null
                            && providerActivityLedger.resolveNativeChild(providerSessionId, toolUseId, turnQuery) !== null,
                    })
                    : null;
                if (!isUsageLimitFailure && nextProviderFailure?.failureCause?.phase !== 'authentication'
                    && nextProviderFailure?.preview !== null
                    && (params.publishTranscriptMessages === true || params.publishSdkMessages === true)
                    && toolRuntimeEvents?.projectedTaskResult !== true) {
                    const transcriptSessionId = readString(params.happierSessionId) ?? providerSessionId ?? 'claude-agent-sdk';
                    if (params.publishTranscriptMessages === true) {
                        publishRuntimeEvent(mapSdkThinkingEvent(message, transcriptSessionId, readForegroundTurnId()));
                    }
                    const transcriptEvent = mapSdkTranscriptEvent({
                        message,
                        sessionId: transcriptSessionId,
                        sequence: messageSequence,
                        turnId: readForegroundTurnId(),
                    });
                    if (transcriptEvent) {
                        if (isSdkAssistantMessage(message) && !isReplayClaudeAgentSdkMessage(message)
                            && !readSdkSidechainId(message)) publishedTranscriptText = true;
                        publishRuntimeEvent(transcriptEvent);
                    }
                }
                if (isSdkAssistantMessage(message)) {
                    if (params.publishTranscriptMessages === true && readForegroundTurnId()
                        && isClaudePrimaryNativeActivity(message)) {
                        const endsWithToolCall = message.message.content.some(part => part.type === 'tool_use');
                        completedMessageCandidate = message.error || endsWithToolCall
                            ? null : { uuid: message.uuid, sessionId: message.session_id };
                    }
                    const usage = readSdkAssistantUsage(message);
                    publishUsageObservation(buildClaudeAssistantUsageObservation({
                        nativeRecordId: readString(message.uuid),
                        inferenceId: readString(message.message.id),
                        nativeSessionId: readString(message.session_id),
                        turnId: !isReplayClaudeAgentSdkMessage(message) && !readString(message.parent_tool_use_id)
                            ? readForegroundTurnId() : null,
                        modelId: assistantSidechainId ? childModelId : readClaudeAssistantModelId(message),
                        ...(currentProviderModel ? { modelSource: 'provider' } : {}),
                        observedAtMs: Date.now(),
                        ...(!isReplayClaudeAgentSdkMessage(message) && isClaudePrimaryNativeActivity(message)
                            && readForegroundTurnId() && sdkRequestClocks.has(message)
                            ? { requestStartedAtMs: sdkRequestClocks.get(message) } : {}),
                        usage: usage ?? {},
                    }));
                }
                if (publishSdkToolEvents) {
                    for (const { request: media } of readClaudeToolResultMediaRequests(message)) {
                        const publisher = params.ctx.sessions?.current.media;
                        if (!publisher?.publishToolResultMedia) {
                            params.ctx.logger.warn('[ClaudeAgentSdk] Session tool-result media capability is unavailable');
                            continue;
                        }
                        try {
                            await publisher.publishToolResultMedia(media);
                        } catch {
                            // The media owner records diagnostics; preserve the tool's text and lifecycle.
                            params.ctx.logger.warn('[ClaudeAgentSdk] Tool-result media publication failed');
                        }
                    }
                    for (const runtimeEvent of toolRuntimeEvents?.events ?? []) {
                        publishRuntimeEvent(runtimeEvent);
                    }
                    const historical = toolRuntimeEvents?.historical;
                    const sourceBinding = orderedSourceBinding;
                    if (historical && sourceBinding?.providerSessionId === historical.providerSessionId) {
                        // The terminal report came from the earlier baseline. Its local custody
                        // can proceed without blocking the current SDK output stream.
                        void publishHistoricalToolResults(historical.events, sourceBinding.publishHistorical).catch(error => {
                            params.ctx.logger.warn('[ClaudeAgentSdk] Historical tool-result custody failed', { error });
                        });
                    }
                }
                causes.observe(message, readForegroundTurnId(), turnHasPerson);
                // Claude says nothing about an Agent somebody stopped, so this turn doesn't wait for it.
                if (awaitedAgents !== null && isSdkSystemMessage(message) && message.subtype === 'task_notification'
                    && message.status === 'stopped') awaitedAgents = countWorkingAgents();
                if (completedBackgroundTasks) {
                    completeProviderBackgroundObservation(turnQuery);
                    // Claude answers what ended, so its process stays. One whose settings were replaced
                    // has a successor in the same conversation and was only waiting for this work.
                    if (retainedIdleQuery?.query !== turnQuery && waitingTurn?.query !== turnQuery) return;
                }
                if (nextProviderFailure) {
                    if (activeQuery === turnQuery) activeQuery = null;
                    releaseActiveTurn(completion);
                    publishSteerAvailability();
                    reconcileProviderTaskRuntimeActivityForCurrentQuery('provider-error');
                    publishProviderFailureTerminal(nextProviderFailure);
                    const providerError = createProviderFailureError(nextProviderFailure);
                    lastTurnCompletionFailure = providerError;
                    completion.reject(providerError);
                    if (waitingTurn?.query !== turnQuery) return;
                    foregroundCompleted = true;
                    runFailed = message.type !== 'result';
                    continue;
                }
                if (!isSdkResultMessage(message)) {
                    if (isSdkSystemMessage(message) && (message.subtype === 'thinking_tokens' || message.subtype === 'status')) {
                        params.ctx.logger.debug('Unread Claude SDK event', { type: `system/${message.subtype}` });
                    }
                    continue;
                }
                const explicitResumeFailure = resumeIdentityOwner?.validateSdkResultProviderSessionId(
                    message.session_id,
                );
                if (explicitResumeFailure) {
                    publishFailedTerminal(
                        explicitResumeFailure,
                        'stream_error',
                        explicitResumeFailure.code,
                    );
                    lastTurnCompletionFailure = explicitResumeFailure;
                    completion.reject(explicitResumeFailure);
                    return;
                }
                const modelUsage = isRecord(message.modelUsage) ? message.modelUsage : null;
                // Aggregate usage may include children. Only this query's main assistant, or
                // one unambiguous usage model, can identify the main model and its context.
                const resultModelId = resolveClaudeSdkResultMainModelId({ observedMainModelId, modelUsage });
                if (modelUsage) {
                    if (activeQuery === turnQuery && resultModelId) {
                        const usage = isRecord(modelUsage[resultModelId]) ? modelUsage[resultModelId] : null;
                        publishEffectiveModel({
                            modelId: resultModelId,
                            contextWindowTokens: readNonnegativeInteger(usage?.contextWindow),
                        });
                    }
                }
                // Drain any pending workflow activity at turn end so durable records + headline
                // land promptly (best-effort; a publish failure must not affect turn completion).
                if (workflowRuntime) void workflowRuntime.flush().catch(() => undefined);
                // Query owns native prompt attribution; this ordered consumer owns turn lifecycle.
                const settlement = turnQuery.settleForegroundResult(message);
                const resultTurn = {
                    completion,
                    message,
                    messageSequence,
                    publishedTranscriptText,
                    turnQuery,
                    turnId: settlement === 'foreign' ? null : turnId,
                    modelId: resultModelId,
                };
                answered = true;
                if (
                    !foregroundCompleted
                    && !cancelledQueries.has(turnQuery)
                    && settlement !== 'complete'
                ) {
                    const failure = isSuccessfulResultMessage ? null : buildResultFailureEvidence(message, rejectedAllowance, usesConfiguredProvider);
                    awaitedAgents = null;
                    publishResultEvidence(resultTurn, failure?.preview !== null
                        && (settlement !== 'foreign' || params.publishTranscriptMessages === true));
                    completedMessageCandidate = null;
                    if (failure) {
                        params.ctx.logger.warn('[ClaudeAgentSdk] Earlier result failed while user turns remain queued', {
                            error: createResultError(message, failure),
                        });
                    }
                    rejectedAllowance = null;
                    reconcileProviderTaskRuntimeActivityForCurrentQuery('result-with-queued-user-turns');
                    continue;
                }
                const foregroundTurnId = readForegroundTurnId();
                if (isSuccessfulResultMessage && foregroundTurnId && foregroundAgents.size > 0
                    && providerActivityLedger.hasUnsettledProviderTasks(turnQuery, isForegroundAgent)) {
                    // The native Stop ends this inference while the accepted Session turn still
                    // owes a response to the Agent's notification. Keep consuming its query.
                    awaitedAgents = countWorkingAgents();
                    publishResultEvidence(resultTurn);
                    completedMessageCandidate = null;
                    publishedTranscriptText = false;
                    rejectedAllowance = null;
                    continue;
                }
                causes.endTurn();
                publishSkillUsage(foregroundTurnId);
                if (isSuccessfulResultMessage) {
                    sawResult = true;
                    const hasBackgroundTasks = providerActivityLedger.hasUnsettledProviderTasks(turnQuery);
                    const shouldContinueForBackgroundTasks = hasBackgroundTasks || causes.hasUnanswered() || waitingTurn?.query === turnQuery;
                    if (!hasBackgroundTasks) providerActivityLedger.completeQueryObservation(turnQuery);
                    publishMcpUsage(foregroundTurnId, !shouldContinueForBackgroundTasks);
                    // Native persistence can settle after SessionStart without another hook.
                    // Publish the existing candidate's durable proof before completing this turn.
                    await resumeIdentityOwner?.settleCurrentCandidate();
                    // One Claude process serves the Session (streaming input, as 0.2 did). Retain it
                    // before the turn settles so the next prompt is written into it, unless a newer
                    // query superseded it or a launch-only setting change invalidates it
                    // (`invalidateRetainedQueryReuse`).
                    const isRetained = retainIdleQueryForNextTurn(turnQuery, unpublishedLaunchEffort,
                        mcpUsage.readReusableInventory(), shouldContinueForBackgroundTasks);
                    retainQueryForNextTurn = isRetained && !shouldContinueForBackgroundTasks;
                    const assistantMessageId = readForegroundTurnId() && completedMessageCandidate
                        && message.isSynthetic !== true
                        && completedMessageCandidate.sessionId === readClaudeProviderIdentityValue(message.session_id)
                        ? ClaudeSdkUuidSchema.safeParse(completedMessageCandidate.uuid).data
                        : undefined;
                    completeSuccessfulTurn(resultTurn, event => publishTerminal(event, assistantMessageId), turnHasPerson);
                    foregroundCompleted = true;
                    if (hasBackgroundTasks) backgroundQueries.add(turnQuery);
                    if (hasBackgroundTasks || waitingTurn?.query === turnQuery || (isRetained && shouldContinueForBackgroundTasks)) continue;
                } else {
                    sawResult = true;
                    publishResultUsage(message, Date.now(), resultModelId);
                    const cancellationReason = cancelledQueries.get(turnQuery);
                    if (cancellationReason === 'user_request') {
                        cancelledQueries.delete(turnQuery);
                        if (activeQuery === turnQuery) activeQuery = null;
                        releaseActiveTurn(completion);
                        publishSteerAvailability();
                        reconcileProviderTaskRuntimeActivityForCurrentQuery('result-cancelled');
                        publishCancelledTerminal(cancellationReason);
                        lastTurnCompletionFailure = null;
                        completion.resolve();
                        // The local cancellation already ended this turn, so a next prompt may have
                        // opened a newer query before this trailing result landed. Only the newest
                        // query may be retained; an already-superseded one is disposed below.
                        const hasBackgroundTasks = providerActivityLedger.hasUnsettledProviderTasks(turnQuery);
                        const isAttended = hasBackgroundTasks || causes.hasUnanswered() || waitingTurn?.query === turnQuery;
                        const isRetained = retainIdleQueryForNextTurn(turnQuery, unpublishedLaunchEffort, mcpUsage.readReusableInventory(), isAttended);
                        if (isRetained && isAttended) {
                            foregroundCompleted = true;
                            if (hasBackgroundTasks) backgroundQueries.add(turnQuery);
                            continue;
                        }
                        retainQueryForNextTurn = isRetained;
                        return;
                    }
                    if (activeQuery === turnQuery) activeQuery = null;
                    releaseActiveTurn(completion);
                    publishSteerAvailability();
                    providerActivityLedger.completeQueryObservation(turnQuery);
                    reconcileProviderTaskRuntimeActivityForCurrentQuery('result-error');
                    const failure = buildResultFailureEvidence(message, rejectedAllowance, usesConfiguredProvider);
                    publishProviderFailureTerminal(failure);
                    const resultError = createResultError(message, failure);
                    lastTurnCompletionFailure = resultError;
                    completion.reject(resultError);
                    if (waitingTurn?.query === turnQuery) {
                        // Claude still reaches the message that was sent meanwhile.
                        foregroundCompleted = true;
                        continue;
                    }
                }
                return;
            }
            if (!sawResult || providerActivityLedger.hasUnsettledProviderTasks(turnQuery)) {
                providerActivityLedger.noteObservationLost(turnQuery);
                reconcileProviderTaskRuntimeActivityForCurrentQuery('query-observation-lost');
            }
            if (!sawResult) {
                const noResultError = createClaudeSdkNoResultError(turnQuery.readExitResult());
                const cancellationReason = cancelledQueries.get(turnQuery);
                if (cancellationReason) publishCancelledTerminal(cancellationReason);
                else publishFailedTerminal(noResultError, 'agent_process_exit', 'claude_sdk_no_result');
                lastTurnCompletionFailure = noResultError;
                completion.reject(noResultError);
            }
        } catch (error) {
            providerActivityLedger.noteObservationLost(turnQuery);
            reconcileProviderTaskRuntimeActivityForCurrentQuery('query-error-observation-lost');
            if (foregroundCompleted) {
                backgroundQueries.delete(turnQuery);
                if (backgroundQueries.size === 0) {
                    reconcileProviderTaskRuntimeActivityForCurrentQuery('background-query-error');
                }
                return;
            }
            reconcileProviderTaskRuntimeActivityForCurrentQuery('turn-error');
            const turnError = error instanceof Error ? error : new Error(String(error));
            const cancellationReason = cancelledQueries.get(turnQuery);
            if (cancellationReason) publishCancelledTerminal(cancellationReason);
            else publishFailedTerminal(turnError, 'stream_error', 'claude_sdk_stream_error');
            lastTurnCompletionFailure = turnError;
            completion.reject(turnError);
        } finally {
            // The next turn of this process has its own reader now.
            if (!handedOver) await finishReading();
        }

        async function finishReading(): Promise<void> {
            causes.dispose();
            if (!retainQueryForNextTurn && retainedIdleQuery?.query === turnQuery) retainedIdleQuery = null;
            if (backgroundQueries.has(turnQuery)) {
                backgroundQueries.delete(turnQuery);
                if (backgroundQueries.size === 0 && !turnInFlight) {
                    reconcileProviderTaskRuntimeActivityForCurrentQuery('turn-finally');
                }
            }
            // A retained query may already run the next turn: only its own completion is cleared.
            if (activeQuery === turnQuery && !retainQueryForNextTurn) activeQuery = null;
            releaseActiveTurn(completion);
            publishSteerAvailability();
            if (waitingTurn?.query === turnQuery) {
                waitingTurn.settle(false);
                waitingTurn = null;
            }
            if (!retainQueryForNextTurn && !backgroundQueries.has(turnQuery)) {
                await turnQuery.dispose().catch(() => undefined);
            }
        }
    }

    /** Session-level observation for a query that serves Session turns (launched per prompt or adopted). */
    function observeSessionQueryMessage(query: ClaudeSdkQuery, message: SDKMessage): void {
        const nativeSessionId = readClaudeProviderIdentityValue(message.session_id);
        const establishesIdentity = isSdkSystemMessage(message)
            && (message.subtype === 'init' || message.subtype === 'compact_boundary');
        if (activeQuery === query && isClaudePrimaryNativeActivity(message)
            && (establishesIdentity || !nativeSessionId || !providerSessionId || nativeSessionId === providerSessionId)) {
            if (params.enableSessionResumability !== true
                && ((isSdkSystemMessage(message) && message.subtype !== 'hook_response')
                    || isSdkResultMessage(message))) {
                observeProviderSessionId(message.session_id);
            }
        }
        if (isReplayClaudeAgentSdkMessage(message) || (isClaudePrimaryNativeActivity(message)
            && nativeSessionId && providerSessionId && nativeSessionId !== providerSessionId)) return;
        if (!sessionContext) {
            runtimeAuthIdentity.observeQuotaEvidence(message);
            return;
        }
        const usesConfiguredProvider = currentProviderModel !== undefined;
        const primaryFailure = readProviderFailureEvidence(message, null, usesConfiguredProvider)
            ?? (isSdkResultMessage(message)
                && readClaudeAgentSdkResultFailureCode(message) !== null
                && shouldSurfaceClaudeAgentSdkRuntimeFailure(message)
                ? buildResultFailureEvidence(message, null, usesConfiguredProvider) : null);
        void recordClaudeRuntimeProviderAccountUsageSnapshot({
            ctx: sessionContext,
            runtimeAuthIdentity,
            evidence: message,
            sessionId: readString(params.happierSessionId) ?? providerSessionId ?? 'claude-agent-sdk',
            launchEnv: params.launchEnv,
            ...(primaryFailure?.usageLimit ? { policyDisposition: 'evidence_only' } as const : {}),
        });
    }

    /**
     * Runner respawn after a crash (`agentRuntime.adoptsHeldAgent`): the Agent the crashed
     * runner started still runs in the Session holder, maybe mid-turn. Its query starts now,
     * so this runner's first Agent launch is the one that adopts it. Whether a turn is still
     * running comes from the holder's stored state (`readHeldAgentTurn`), never from output
     * or time:
     * - `turn`: the rest of that turn is read outside a prompt as a provider-started turn
     *   (the host maps it onto the Session turn the crashed runner admitted);
     * - otherwise the live Agent is retained, and the next prompt reuses it.
     */
    async function adoptHeldAgent(): Promise<void> {
        const hookPluginDir = await ensureSessionHookPluginDir();
        if (runtimeDisposed) return;
        const resume = readCurrentResumeProviderSessionId();
        const { options, launchEffort } = buildQueryLaunchOptions(hookPluginDir);
        const idle = new AbortController();
        const query = createOwnedQuery({
            prompt: createIdlePromptStream(idle.signal),
            options: { ...options, ...(resume ? { resume } : {}) },
            // The adopted Agent keeps serving this Session's later turns.
            onMessageReceived: message => observeSessionQueryMessage(query, message),
            onObservationLost: () => {
                idle.abort();
                if (adoptedQuery === query) adoptedQuery = null;
            },
        }, () => currentTurnId);
        adoptedQuery = query;
        disposeQuery = query;
        const held = await query.readHeldAgentTurn();
        if (runtimeDisposed || adoptedQuery !== query) return;
        if (held !== 'turn') {
            retainedIdleQuery = { query, unpublishedLaunchEffort: launchEffort };
            void releaseWhenIdle(retainedIdleQuery);
            return;
        }
        adoptedQuery = null;
        turnSequence += 1;
        currentTurnId = `claude-agent-sdk-turn-${turnSequence}`;
        publishRuntimeEvent(ClaudeProviderEventSchema.parse({
            sessionId: readRuntimeEventSessionId(),
            emittedAtMs: Date.now(),
            kind: 'turn-start',
            turnId: currentTurnId,
            startedBy: 'provider',
        }));
        turnInFlight = true;
        lastTurnCompletionFailure = null;
        const completion = createDeferred();
        completion.promise.catch(() => undefined);
        activeCompletion = completion;
        activeQuery = query;
        publishSteerAvailability();
        void consumeTurnMessages(query, completion, currentTurnId, launchEffort, undefined, undefined, false);
    }

    let onPromptDeliveryOutcome: ClaudeProviderPromptDeliveryOutcomeCallback | null = null;
    async function reserveHostPromptEcho(): Promise<string> {
        // Claude stream-json preserves the supplied UUID in its native user row.
        // Reserve it before transport: ordered source catch-up can start as soon
        // as Claude admits this prompt, including host-only WorkerUpdate context.
        const uuid = randomUUID();
        const localId = buildClaudeJsonlProviderFactLocalIdFromParts({ type: 'user', id: uuid });
        if (localId) await sessionContext?.agentRuntime.transcripts.markSourceFactConsumed?.({ localId, reason: 'host_prompt_echo' });
        return uuid;
    }
    const compactionListeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
    const compactionControl = createClaudeSdkCompactionControl({
        sessionId: readRuntimeEventSessionId(),
        signal: params.abortSignal,
        isUnavailable: () => runtimeDisposed,
        isBusy: () => turnInFlight || backgroundQueries.size > 0,
        readResumeIdentity: () => params.enableSessionResumability === true
            ? resumableProviderSessionId ?? pendingResumeProviderSessionId
            : providerSessionId ?? pendingResumeProviderSessionId,
        async launch(prompt, resume, signal) {
            await invalidateRetainedQueryReuse();
            const hookPluginDir = await ensureSessionHookPluginDir();
            const uuid = await reserveHostPromptEcho();
            if (signal.aborted || runtimeDisposed) throw new Error('Claude compact query was cancelled before launch.');
            await runtimeAuthIdentity.captureRequest();
            if (signal.aborted || runtimeDisposed) throw new Error('Claude compact query was cancelled before launch.');
            const compactQuery = createOwnedQuery({ prompt: createPromptStream(prompt, uuid),
                options: { ...buildQueryLaunchOptions(hookPluginDir).options, resume,
                    abort: signal },
                onMessageReceived(message) {
                    if (isSdkResultMessage(message) && isClaudePrimaryNativeActivity(message)
                        && (!message.session_id || message.session_id === resume)) {
                        providerActivityLedger.completeQueryObservation(compactQuery);
                    }
                },
            });
            return compactQuery;
        },
        publish: event => { for (const listener of compactionListeners) listener(event); },
    });
    let terminalStartupInstructions: ReturnType<typeof materializeClaudeStartupInstructions> | undefined;
    let terminalMcpConfig: ReturnType<typeof materializeClaudeMcpConfigArgsForSpawn> | undefined;
    // The terminal launch's merged settings, as a private file (one per launch plan).
    let terminalLaunchArgs: ReturnType<typeof materializeClaudeMcpConfigArgsForSpawn> | undefined;
    /**
     * A new Session the host starts under remote control (`agentRuntime.startsRemote`) gets its
     * first prompt through the host only after the host's remaining startup (runtime publication,
     * pending-queue materialization, turn preparation and admission). Claude Code boots for about
     * a second before it reads a prompt, so it starts here on an idle prompt stream, with the same
     * launch options a first turn would use, and is retained: the first prompt reuses it like any
     * retained Agent. A launch-setting change disposes it before that prompt (the turn launches a
     * fresh one, as before); a resume id or a local terminal start retires it.
     */
    async function startAgentBeforeFirstPrompt(): Promise<void> {
        const hookPluginDir = await ensureSessionHookPluginDir();
        if (runtimeDisposed || readCurrentResumeProviderSessionId() || turnInFlight || pendingSubmission
            || disposeQuery || readLiveRetainedQuery()) return;
        const { options, launchEffort } = buildQueryLaunchOptions(hookPluginDir);
        const idle = new AbortController();
        const query = createOwnedQuery({
            prompt: createIdlePromptStream(idle.signal),
            options,
            onMessageReceived: message => observeSessionQueryMessage(query, message),
            onObservationLost: () => idle.abort(),
        }, () => currentTurnId);
        disposeQuery = query;
        retainedIdleQuery = { query, unpublishedLaunchEffort: launchEffort, startedAtOpen: true };
    }

    const readCurrentResumeProviderSessionId = () => params.enableSessionResumability === true
        ? resumableProviderSessionId ?? pendingResumeProviderSessionId
        : providerSessionId ?? pendingResumeProviderSessionId;
    const operations: ClaudeAgentSdkNativeOperations & Readonly<{
        sendProviderTurnPrompt(
            prompt: string,
            meta?: Parameters<ClaudeRuntimeTurnOperations['sendProviderTurnPrompt']>[1],
            publishTurnTerminal?: boolean,
        ): Promise<ClaudeRuntimePromptSubmissionOutcome>;
        prepareTerminalPresentation: NonNullable<AgentSessionRuntime['prepareTerminalPresentation']>;
        observeTerminalExecution: NonNullable<AgentSessionRuntime['observeTerminalExecution']>;
    }> = {
        runtimeAuthIdentity,
        ...(goalRuntime ? {
            setGoal: (objective: string | undefined, options?: Readonly<{ status?: string; tokenBudget?: number | null }>) =>
                settleGoalControl(() => goalRuntime.setGoal(objective, options), snapshot =>
                    snapshot.items.some(item => item.kind === 'goal' && item.status === 'active' && item.title === objective?.trim())),
            clearGoal: () => settleGoalControl(() => goalRuntime.clearGoal(), snapshot =>
                // Clear has no native goal_status: its command completion is the
                // native ACK, while the source owns removal of the published item.
                !snapshot.items.some(item => item.kind === 'goal'), true),
        } : {}),
        async refreshSkills(request, options) {
            if (runtimeDisposed) throw new Error('Claude Agent SDK runtime is disposed.');
            options?.signal?.throwIfAborted();
            const nextSkills = { ...request.skills, nativeDisables: params.skills?.nativeDisables ?? [] };
            if (nextSkills.pluginRoot !== currentSkills?.pluginRoot) {
                await invalidateRetainedQueryReuse();
            }
            currentSkills = nextSkills;
            // A fresh query loads currentSkills at launch. Reload only the live
            // query; an idle refresh needs no additional Claude process.
            const query = activeQuery ?? retainedIdleQuery?.query;
            if (query) await query.reloadSkills(options);
            return { kind: 'applied' };
        },
        async prepareTerminalPresentation() {
            if (runtimeDisposed) throw new Error('Claude Agent SDK runtime is disposed.');
            await resumeIdentityOwner?.settleCurrentCandidate();
            const resumeFailure = resumeIdentityOwner?.readExplicitResumeFailure();
            if (resumeFailure) throw resumeFailure;
            let binding: LocalTerminalHookBinding | null = null;
            const hooks = await createSessionHookBinding(() => binding && providerActivityLedger.isTerminalOwnerObserved(binding) ? binding : null);
            if (runtimeDisposed) {
                await hooks?.dispose();
                throw new Error('Claude Agent SDK runtime is disposed.');
            }
            const hookPluginDir = hooks?.pluginDir ?? null;
            try {
                await prepareClaudeTerminalConfigHome(params.launchEnv);
                const resumeId = readCurrentResumeProviderSessionId();
                terminalStartupInstructions ??= params.startupInstructions
                    ? materializeClaudeStartupInstructions(params.startupInstructions) : undefined;
                terminalMcpConfig ??= materializeClaudeMcpConfigArgsForSpawn(buildClaudeMcpConfigArgs(mcpServers, params.launchEnv), message => params.ctx.logger.warn(message));
                await terminalLaunchArgs?.cleanup();
                terminalLaunchArgs = materializeClaudeMcpConfigArgsForSpawn(resolveClaudeLaunchSettingsOverlayArgs({
                        args: [
                            ...(resumeId ? ['--resume', resumeId] : []),
                            ...(terminalStartupInstructions?.args ?? []),
                            ...(params.supportsSystemPromptSnapshotOff === true ? ['--system-prompt-snapshot', 'off'] : []),
                            ...buildClaudePluginDirArgs({ hookPluginDir, skills: currentSkills }),
                            ...(currentModelId || params.ownModelAfterProvider ? ['--model', currentModelId || params.ownModelAfterProvider!] : []),
                            ...buildClaudeEffortCliArgs({ modelId: currentModelId, effort: currentEffort,
                                ...(currentProviderModel ? { providerModel: currentProviderModel } : {}) }),
                            ...buildClaudePermissionModeArgs(currentPermissionMode),
                            ...terminalMcpConfig.args,
                        ],
                        interactionKind: 'interactive_terminal',
                        launchEnv: params.launchEnv,
                        cwd: params.directory,
                        skillOverrides,
                        mcpToolPolicy: params.mcpToolPolicy,
                        permissionMode: mapToClaudePermissionMode(currentPermissionMode),
                        launchSettings: currentUltracode && isClaudeUltracodeSupportedModelId(currentModelId, currentProviderModel)
                            ? { ultracode: true } : {},
                        workspaceWrites: currentWorkspaceWrites,
                        nativeSandbox: params.nativeSandbox,
                        providerSettingsEnv: params.providerSettingsEnv,
                        allowedTools: noToolsLaunchOptions?.allowedTools ?? params.allowedTools,
                        unlistedTools: noToolsLaunchOptions?.unlistedTools ?? params.unlistedTools,
                    }), message => params.ctx.logger.warn(message), ['--settings']);
                const plan: LocalTerminalHookBinding['plan'] = {
                    requiredFiles: [...terminalMcpConfig.requiredFiles, ...terminalLaunchArgs.requiredFiles, ...(terminalStartupInstructions?.requiredFiles ?? [])],
                    argv: terminalLaunchArgs.args,
                    environment: { values: params.launchEnv, unset: [] },
                    process: { stdio: 'inherit', windowsHide: true },
                    presentation: {
                        onLaunch: { target: 'local', reason: 'claude_sdk_terminal_start' },
                        onExit: { target: 'remote', reason: 'claude_sdk_terminal_exit' },
                    },
                };
                if (hooks) {
                    const previousPrepared = preparedLocalHookBinding;
                    binding = { plan, hooks };
                    preparedLocalHookBinding = binding;
                    await previousPrepared?.hooks.dispose();
                }
                return { kind: 'terminal_launch', plan };
            } catch (error) {
                if (binding && preparedLocalHookBinding === binding) preparedLocalHookBinding = null;
                try {
                    await hooks?.dispose();
                } catch (cleanupError) {
                    throw Object.assign(new AggregateError([error, cleanupError], 'Claude terminal preparation and cleanup failed', { cause: error }), {
          failureCause: projectSessionRuntimeFailureCause(error, 'client_start', 'agent.launch'),
        });
                }
                throw error;
            }
        },
        async observeTerminalExecution(input) {
            const pending = preparedLocalHookBinding?.plan === input.plan ? preparedLocalHookBinding : null;
            // Only this factory registers terminal scopes; its object retains the resources and plan.
            const owned = providerActivityLedger.getRegisteredTerminalOwners()
                .map(scope => scope as LocalTerminalHookBinding).find(scope => scope.plan === input.plan);
            const binding = pending ?? owned;
            if (!binding || (owned && input.kind === 'launch_failed')) return;
            if (input.kind === 'started') {
                if (runtimeDisposed || !pending) return;
                preparedLocalHookBinding = null;
                providerActivityLedger.registerTerminalOwner(binding);
                // The local terminal Agent owns the conversation now; an unprompted SDK Agent is no one's.
                await retireAgentStartedAtOpen();
                return;
            }
            if (pending) preparedLocalHookBinding = null;
            if (owned) {
                localTerminalTurn.terminalEnded();
                if (input.kind === 'provider_stopped' && (input.exitCode !== null || input.signal !== null)) {
                    providerActivityLedger.noteProviderStopped(binding, input);
                } else {
                    providerActivityLedger.noteObservationLost(binding);
                }
                reconcileProviderTaskRuntimeActivityForCurrentQuery(`local-terminal-${input.kind}`);
            }
            await binding.hooks.dispose();
        },
        async observeSourceTranscript(input) {
            // A replay already carries the typed messages as rows; live rows reach only this observer.
            const typed = runtimeDisposed || input.phase === 'initial_replay' ? null
                : readClaudeTypedPrompt(input.row, readRuntimeEventSessionId());
            if (typed) await input.publishHistorical?.(typed);
            const sourceBinding = orderedSourceBinding;
            if (runtimeDisposed || input.phase !== 'initial_replay'
                || input.providerSessionId !== sourceBinding?.providerSessionId) return;
            if (input.publishHistorical) sourceBinding.publishHistorical = input.publishHistorical;
            const projection = taskNotificationProjector.project(input.row, undefined, input.providerSessionId);
            const replayRow = projection?.message ?? input.row;
            const emittedAtMs = isRecord(replayRow) ? readClaudeJsonlRowTimestampMs(replayRow) ?? Date.now() : Date.now();
            const publishTranscript = params.publishTranscriptMessages === true || params.publishSdkMessages === true;
            if (publishTranscript && projection?.message) {
                await publishHistoricalToolResults(mapSdkToolResultRuntimeEvents({
                    message: input.row, resultMessage: projection.message,
                    sessionId: readRuntimeEventSessionId(), turnId: null, emittedAtMs,
                }), input.publishHistorical);
            } else if (publishTranscript && !projection && readClaudeNativePeerMessage(input.row)?.peer.handback) {
                const event = mapSdkTranscriptEvent({
                    message: input.row, sessionId: readRuntimeEventSessionId(), sequence: 0, turnId: null,
                });
                if (event?.kind === 'transcript-agent-message-committed') {
                    await publishHistoricalSourceEvent({ ...event, emittedAtMs }, input.publishHistorical);
                }
            }
            workflowRuntime?.observeTranscriptMessage(input.row, { historicalReplay: true });
            params.observeTodoWrite?.(input.row);
        },
        compact: compactionControl.compact,
        ...(params.enableFileCheckpointing ? { conversationRollback } : {}),
        isTurnInFlight: () => turnInFlight,
        canSteerPrompt: () => readSteerQuery() !== null,
        setSteerAvailabilityListener(listener) {
            if (!listener) publishSteerAvailability(false);
            steerAvailabilityListener = listener;
            lastSteerAvailability = undefined;
            publishSteerAvailability();
        },
        subscribeCanonicalAgentSessionEvents(listener) {
            compactionListeners.add(listener);
            const unsubscribe = runtimeActivityPublisher.subscribe(listener);
            return () => { compactionListeners.delete(listener); unsubscribe(); };
        },
        subscribeEffectiveModel(listener) {
            effectiveModelListeners.add(listener);
            return () => effectiveModelListeners.delete(listener);
        },
        subscribeUsageObservation(listener) {
            usageObservationListeners.add(listener);
            return () => usageObservationListeners.delete(listener);
        },
        startHeldAgentAdoption() {
            if (agentStartAtOpen || sessionContext?.agentRuntime.adoptsHeldAgent !== true) return;
            agentStartAtOpen = adoptHeldAgent().catch((error: unknown) => {
                params.ctx.logger.warn('[ClaudeAgentSdk] Held Agent adoption failed', { error });
            });
        },
        beginProviderTurn(turnId) {
            currentTurnId = readString(turnId);
            if (!currentTurnId) {
                turnSequence += 1;
                currentTurnId = `claude-agent-sdk-turn-${turnSequence}`;
            }
            publishRuntimeEvent(ClaudeProviderEventSchema.parse({
                sessionId: readRuntimeEventSessionId(),
                emittedAtMs: Date.now(),
                kind: 'turn-start',
                turnId: currentTurnId,
                startedBy: 'host',
            }));
        },
        async startProviderSession(opts) {
            const requestedResumeId = readClaudeProviderIdentityValue(opts?.resumeId);
            if (requestedResumeId && providerSessionId === null) {
                pendingResumeProviderSessionId = requestedResumeId;
                // A Claude started at open began a new conversation, not this one.
                if (agentStartAtOpen) await agentStartAtOpen;
                await retireAgentStartedAtOpen();
            }
            return providerSessionId;
        },
        async sendProviderTurnPrompt(prompt, meta, publishTurnTerminal: boolean = true) {
            // While adopting, a held turn may still be running: decide after the holder said.
            if (agentStartAtOpen) await agentStartAtOpen;
            const compactionCompletion = compactionControl.readCompletion();
            if (compactionCompletion) await compactionCompletion;
            if (runtimeDisposed) {
                return {
                    kind: 'rejected_before_effect',
                    reason: 'Claude Agent SDK runtime is disposed.',
                };
            }
            if (turnInFlight) {
                if (selfStartedTurn) currentTurnId = selfStartedTurn.turnId;
                return {
                    kind: 'rejected_before_effect',
                    reason: 'Claude Agent SDK turn is already running.',
                };
            }
            turnInFlight = true;
            const hostTurnId = currentTurnId;
            const submittedTurnId = publishTurnTerminal ? hostTurnId : null;
            const submission = { cancelled: false };
            pendingSubmission = submission;
            try {
                lastTurnCompletionFailure = null;
                const promptContent = await resolvePromptContent(prompt, meta?.structuredInput, params.ctx.agentRuntime.inputFiles);
                reconcileProviderTaskRuntimeActivityForCurrentQuery('new-turn');
                const completion = createDeferred(publishTurnTerminal);
                completion.promise.catch(() => undefined);
                const hookPluginDir = await ensureSessionHookPluginDir();
                if (submission.cancelled) {
                    throw new Error('Claude Agent SDK turn was cancelled before provider submission.');
                }
                if (runtimeDisposed) {
                    throw new Error('Claude Agent SDK runtime is disposed.');
                }
                await resumeIdentityOwner?.settleCurrentCandidate();
                if (submission.cancelled) {
                    throw new Error('Claude Agent SDK turn was cancelled before provider submission.');
                }
                if (runtimeDisposed) {
                    throw new Error('Claude Agent SDK runtime is disposed.');
                }
                resumeIdentityOwner?.recordSubmittedPrompt(prompt);
                const resumeProviderSessionId = readCurrentResumeProviderSessionId();
                const publishTransportOutcome = (
                    outcome: ClaudeRuntimePromptSubmissionOutcome,
                    nativeUserMessageId: string,
                ): void => {
                    const localIds = [
                        ...(readClaudePendingLocalId(meta?.localId)
                            ? [readClaudePendingLocalId(meta?.localId)!]
                            : []),
                        ...(meta?.localIds ?? [])
                            .map(readClaudePendingLocalId)
                            .filter((value): value is string => value !== null),
                    ].filter((value, index, values) => values.indexOf(value) === index);
                    if (localIds.length !== 1) return;
                    const inputId = localIds[0]!;
                    if (params.enableFileCheckpointing && submittedTurnId && outcome.kind === 'accepted') {
                        completion.observeFileCheckpoint({inputId, userMessageId: nativeUserMessageId});
                    }
                    const userMessageSeq = Number.isSafeInteger(meta?.userMessageSeq) && meta!.userMessageSeq! >= 0
                        ? meta!.userMessageSeq!
                        : null;
                    const userMessageSeqs = (meta?.userMessageSeqs ?? [])
                        .filter((seq, index, values) => Number.isSafeInteger(seq) && seq >= 0 && values.indexOf(seq) === index);
                    const identity = {
                        localInputId: inputId,
                        userMessageSeq,
                        ...(userMessageSeqs.length === 0 ? {} : { userMessageSeqs }),
                    };
                    if (outcome.kind === 'accepted') {
                        onPromptDeliveryOutcome?.({
                            type: 'input-accepted',
                            ...identity,
                            delivery: { kind: 'newTurn', turnId: submittedTurnId ?? 'claude-agent-sdk-turn' },
                        });
                    } else if (outcome.kind === 'rejected_before_effect') {
                        const message = sanitizeProviderErrorPreview(outcome.reason);
                        onPromptDeliveryOutcome?.({
                            type: 'input-rejected',
                            ...identity,
                            diagnostic: {
                                code: outcome.code ?? 'claude_sdk_prompt_rejected_before_transport',
                                severity: 'error',
                                ...(message ? { message } : {}),
                            },
                            retryable: outcome.retryable ?? true,
                        });
                    } else if (outcome.kind === 'effect_may_have_occurred') {
                        const message = sanitizeProviderErrorPreview(outcome.reason);
                        onPromptDeliveryOutcome?.({
                            type: 'input-custody-unknown',
                            ...identity,
                            issue: {
                                code: outcome.code ?? 'claude_sdk_prompt_transport_ambiguous',
                                severity: 'error',
                                ...(message ? { message } : {}),
                            },
                        });
                    }
                };
                while (true) {
                    const pendingPermissionModeUpdate = permissionModeUpdate;
                    await pendingPermissionModeUpdate;
                    if (pendingPermissionModeUpdate === permissionModeUpdate) break;
                }
                if (submission.cancelled) {
                    throw new Error('Claude Agent SDK turn was cancelled before provider submission.');
                }
                if (runtimeDisposed) {
                    throw new Error('Claude Agent SDK runtime is disposed.');
                }
                const nativeUserMessageId = await reserveHostPromptEcho();
                if (!publishTurnTerminal) goalRuntime?.source.beginGoalCommandObservation(nativeUserMessageId);
                if (submission.cancelled || runtimeDisposed) {
                    throw new Error('Claude Agent SDK turn was cancelled before provider submission.');
                }
                await runtimeAuthIdentity.captureRequest();
                if (submission.cancelled || runtimeDisposed) {
                    throw new Error('Claude Agent SDK turn was cancelled before provider submission.');
                }
                // Native schema constraints are launch options, so a changed or removed
                // constraint uses the existing Session process-replacement owner.
                if (JSON.stringify(currentOutputSchema) !== JSON.stringify(meta?.outputSchema)) {
                    await invalidateRetainedQueryReuse();
                    currentOutputSchema = meta?.outputSchema;
                }
                if (selfStartedTurn) {
                    currentTurnId = selfStartedTurn.turnId;
                    throw new Error('Claude Agent SDK turn is already running.');
                }
                readLiveRetainedQuery();
                const retained = retainedIdleQuery;
                if (retained) {
                    if (adoptedQuery === retained.query) adoptedQuery = null;
                    const retainedQuery = retained.query;
                    const begun = retained.attended ? new Promise<boolean>(settle => {
                        waitingTurn = { query: retainedQuery, uuid: nativeUserMessageId, turnId: submittedTurnId,
                            hostTurnId, completion, submission, settle };
                    }) : null;
                    const transportOutcome = await retainedQuery.sendUserMessage(promptContent, nativeUserMessageId);
                    const outcome = projectPromptTransportOutcome(transportOutcome);
                    if (outcome.kind === 'rejected_before_effect' && waitingTurn?.submission === submission) waitingTurn = null;
                    if (outcome.kind !== 'rejected_before_effect' && await begun) {
                        // The reader reached the message in Claude's own order and opened its turn.
                        publishTransportOutcome(outcome, nativeUserMessageId);
                        if (submission.cancelled) {
                            // Stop came after the message was written and before Claude reached it.
                            cancelledQueries.set(retainedQuery, 'user_request');
                            await retainedQuery.interrupt();
                            settleUserCancelledTurn(retainedQuery);
                        }
                        return outcome;
                    }
                    if (outcome.kind === 'rejected_before_effect' && outcome.code === 'input_stopped_before_read') {
                        // The person stopped Claude while this message was waiting behind another turn.
                        if (pendingSubmission === submission) pendingSubmission = null;
                        turnInFlight = selfStartedTurn !== null;
                        publishSteerAvailability();
                        publishTransportOutcome(outcome, nativeUserMessageId);
                        return outcome;
                    }
                    if (outcome.kind !== 'rejected_before_effect') {
                        publishTransportOutcome(outcome, nativeUserMessageId);
                        if (retainedIdleQuery?.query === retainedQuery) retainedIdleQuery = null;
                        activeCompletion = completion;
                        activeQuery = retainedQuery;
                        publishSteerAvailability();
                        providerActivityLedger.resumeQueryObservation(retainedQuery);
                        if (pendingSubmission === submission) pendingSubmission = null;
                        disposeQuery = retainedQuery;
                        void consumeTurnMessages(
                            retainedQuery, completion, submittedTurnId, retained.unpublishedLaunchEffort, retained.mcpInventory,
                        );
                        // A retained process emits no new SessionStart, which is where a relaunch
                        // retried an unacquired ordered-source baseline; retry it at this prompt instead.
                        const pendingSource = orderedSourceBinding;
                        if (pendingSource && !pendingSource.handle && !pendingSource.acquisition) {
                            void bindOrderedSourceHistory(pendingSource.providerSessionId, {}, true).catch(error => {
                                params.ctx.logger.warn('[ClaudeAgentSdk] ordered source transcript baseline failed', { error });
                            });
                        }
                        return outcome;
                    }
                    // The retained process refused the prompt before any effect (it closed or
                    // exited while idle): retire it and launch a process for this prompt.
                    if (retainedIdleQuery === retained) retainedIdleQuery = null;
                    await retainedQuery.dispose().catch(() => undefined);
                    if (submission.cancelled || runtimeDisposed) {
                        throw new Error('Claude Agent SDK turn was cancelled before provider submission.');
                    }
                }
                const { options, launchEffort } = buildQueryLaunchOptions(hookPluginDir);
                const turnQuery = createOwnedQuery({
                    prompt: createPromptStream(promptContent, nativeUserMessageId),
                    options: { ...options, ...(resumeProviderSessionId ? { resume: resumeProviderSessionId } : {}),
                        ...(currentOutputSchema === undefined ? {} : { outputFormat: { type: 'json_schema', schema: currentOutputSchema } }) },
                    onMessageReceived: message => observeSessionQueryMessage(turnQuery, message),
                }, () => currentTurnId);
                activeCompletion = completion;
                activeQuery = turnQuery;
                publishSteerAvailability();
                if (pendingSubmission === submission) pendingSubmission = null;
                disposeQuery = turnQuery;
                void consumeTurnMessages(turnQuery, completion, submittedTurnId, launchEffort);
                const transportOutcome = await turnQuery.promptTransportOutcome;
                const outcome = projectPromptTransportOutcome(transportOutcome);
                publishTransportOutcome(outcome, nativeUserMessageId);
                return outcome;
            } catch (error) {
                turnInFlight = selfStartedTurn !== null;
                publishSteerAvailability();
                if (pendingSubmission === submission) pendingSubmission = null;
                if (error instanceof AgentInputImageUnavailableError) {
                    return {
                        ...projectClaudeImageInputRefusal(error),
                        failureCause: projectSessionRuntimeFailureCause(error, 'turn_start', 'agent.turn'),
                    };
                }
                const startupFailure = readClaudeSdkStartupFailure(error);
                const outcome: ClaudeRuntimePromptSubmissionOutcome = {
                    kind: 'rejected_before_effect',
                    ...startupFailure,
                    failureCause: projectSessionRuntimeFailureCause(error, startupFailure ? 'client_start' : 'turn_start', 'agent.turn'),
                    reason: sanitizeProviderErrorPreview(
                        error instanceof Error ? error.message : String(error),
                    ) ?? 'Claude SDK prompt setup failed.',
                };
                return outcome;
            }
        },
        async steerProviderTurn(message, meta) {
            if (runtimeDisposed) {
                return {
                    kind: 'rejected_before_effect',
                    reason: 'Claude Agent SDK runtime is disposed.',
                };
            }
            const turnQuery = readSteerQuery();
            const completion = activeCompletion;
            if (!turnQuery) {
                return {
                    kind: 'rejected_before_effect', code: 'native_steer_requires_turn_admission',
                    reason: 'Claude Agent SDK has no active turn to steer.',
                };
            }
            let content: SDKUserMessage['message']['content'];
            try { content = await resolvePromptContent(message, meta?.structuredInput, params.ctx.agentRuntime.inputFiles); }
            catch (error) {
                if (!(error instanceof AgentInputImageUnavailableError)) throw error;
                return projectClaudeImageInputRefusal(error);
            }
            const uuid = await reserveHostPromptEcho();
            if (readSteerQuery() !== turnQuery || activeCompletion !== completion) {
                return { kind: 'rejected_before_effect', code: 'native_steer_requires_turn_admission',
                    reason: 'Claude Agent SDK turn settled before steer submission.' };
            }
            return projectPromptTransportOutcome(await turnQuery.sendUserMessage(content, uuid));
        },
        async waitForProviderTurnCompletion(opts) {
            const timeoutMs = readTimeoutMs(opts);
            if (!activeCompletion && lastTurnCompletionFailure) throw lastTurnCompletionFailure;
            await withTimeout(activeCompletion?.promise ?? Promise.resolve(), timeoutMs);
        },
        subscribeProviderEvents(handler) {
            listeners.add(handler);
            return () => {
                listeners.delete(handler);
            };
        },
        setOnPromptDeliveryOutcome(handler) {
            onPromptDeliveryOutcome = handler;
        },
        async respondToProviderPermission(requestId, approved) {
            return sessionContext
                ? respondToClaudePermission({ ctx: sessionContext, provider: 'claude', requestId, approved })
                : { delivered: false, reason: 'no_active_session' };
        },
        async controlNativeSubagent(request, options) {
            if (request.command.kind !== 'stop') return { status: 'unsupported' };
            const signal = options?.signal;
            signal?.throwIfAborted();
            if (runtimeDisposed) return { status: 'unavailable' };
            const child = providerSessionId ? providerActivityLedger.resolveNativeChild(providerSessionId, request.toolId) : null;
            if (!(child?.ownerScope instanceof ClaudeSdkQuery)) return { status: 'not_running' };
            try {
                await child.ownerScope.stopTask(child.taskId, signal);
                return { status: 'requested' };
            } catch {
                signal?.throwIfAborted();
                return { status: 'rejected' };
            }
        },
        async cancelProviderTurn(expectedTurnId?: string) {
            if (expectedTurnId !== undefined && currentTurnId !== expectedTurnId) return false;
            if (pendingSubmission && !selfStartedTurn) {
                pendingSubmission.cancelled = true;
                currentTurnId = null;
                return true;
            }
            const turnQuery = (turnInFlight ? activeQuery : null) ?? activeProviderTask?.ownerScope;
            if (!(turnQuery instanceof ClaudeSdkQuery)) return false;
            const cancelledProviderTask = activeProviderTask;
            const cancelledTurnId = currentTurnId;
            cancelledQueries.set(turnQuery, 'user_request');
            const providerTaskId = !turnInFlight && activeProviderTask
                && activeProviderTask.ownerScope === turnQuery
                ? activeProviderTask.taskId : undefined;
            if (providerTaskId) {
                try {
                    await turnQuery.stopTask(providerTaskId);
                    if (activeProviderTask === cancelledProviderTask) activeProviderTask = null;
                    if (activeQuery === turnQuery) activeQuery = null;
                    if (currentTurnId === cancelledTurnId) currentTurnId = null;
                    backgroundQueries.delete(turnQuery);
                    return true;
                } catch (error) {
                    params.ctx.logger.debug(
                        '[ClaudeAgentSdk] Targeted provider task cancellation failed; interrupting query',
                        { error },
                    );
                }
            }
            await turnQuery.interrupt();
            if (providerActivityLedger.clearScheduledWake(turnQuery)) {
                reconcileProviderTaskRuntimeActivityForCurrentQuery('scheduled-wake-interrupted');
            }
            backgroundQueries.delete(turnQuery);
            settleUserCancelledTurn(turnQuery);
            if (currentTurnId === cancelledTurnId) currentTurnId = null;
            return true;
        },
        readProviderIdentity() {
            return { sessionId: providerSessionId };
        },
        async updateProviderConfiguration(update) {
            const configOption = isRecord(update.configOption) ? update.configOption : null;
            const configOptionId = readString(configOption?.id);
            if (
                !supportsEffort
                && (configOptionId === 'reasoning_effort' || configOptionId === 'effort' || configOptionId === 'ultracode')
            ) {
                return { status: 'unsupported' as const, reason: 'effort_unsupported_by_installed_cli' };
            }
            let launchSettingsChanged = false;
            if ((update.workspaceWrites === 'allow' || update.workspaceWrites === 'deny')
                && update.workspaceWrites !== currentWorkspaceWrites) {
                if (turnInFlight || pendingSubmission || backgroundQueries.size > 0
                    || providerActivityLedger.hasUnsettledProviderTasks()) {
                    return { status: 'requires_restart' as const, reason: 'role_policy_restart_required' };
                }
                const previousQuery = disposeQuery !== retainedIdleQuery?.query ? disposeQuery : null;
                await invalidateRetainedQueryReuse();
                await previousQuery?.dispose();
                currentWorkspaceWrites = update.workspaceWrites;
                launchSettingsChanged = true;
            }
            if (readString(configOption?.id) === CLAUDE_CONTEXT_USAGE_REFRESH_CONFIG_OPTION_ID) {
                try {
                    const refreshed = await requestContextUsageOnDemand();
                    return refreshed
                        ? { status: 'applied' as const }
                        : { status: 'unsupported' as const, reason: 'context_usage_unavailable' };
                } catch (error) {
                    params.ctx.logger.debug(
                        '[ClaudeAgentSdk] On-demand context usage refresh failed (non-fatal)',
                        { error },
                    );
                    return { status: 'failed' as const, reason: 'context_usage_refresh_failed' };
                }
            }
            const nextProviderModel = update.providerBinding === undefined
                ? undefined
                : update.providerBinding.model;
            const effectiveProviderModel = nextProviderModel ?? currentProviderModel;
            const permissionMode = readString(update.permissionMode);
            if (permissionMode) {
                const updatePermissionMode = permissionModeUpdate.then(async (): ReturnType<ClaudeRuntimeTurnOperations['updateProviderConfiguration']> => {
                    const nativeMode = livePermissionModeFor(permissionMode);
                    if (permissionMode === currentPermissionMode && nativeMode === synchronizedNativePermissionMode) return;
                    const liveQueries = new Set([
                        activeQuery,
                        readLiveRetainedQuery(),
                        ...backgroundQueries,
                    ].filter((query): query is ClaudeSdkQuery => query !== null));
                    // Set this before sending so a mode-changing approval received
                    // during the write can invalidate it without losing the observation.
                    synchronizedNativePermissionMode = nativeMode;
                    try {
                        await Promise.all([...liveQueries].map(query => query.setPermissionMode(nativeMode)));
                    } catch (error) {
                        synchronizedNativePermissionMode = null;
                        params.ctx.logger.warn('[ClaudeAgentSdk] Live permission mode update failed', { error });
                        return { status: 'failed' as const, reason: 'permission_mode_update_failed',
                            failureCause: projectSessionRuntimeFailureCause(error, 'turn_start', 'agent.turn') };
                    }
                    currentPermissionMode = permissionMode;
                });
                permissionModeUpdate = updatePermissionMode.then(() => undefined, () => undefined);
                const outcome = await updatePermissionMode;
                if (outcome) return outcome;
            }

            const ultracodeWasActive = currentUltracode && isClaudeUltracodeSupportedModelId(currentModelId, currentProviderModel);
            const modelId = readClaudeRuntimeConfigModelUpdate(update.modelId, effectiveProviderModel);
            const fallbackModel = readClaudeRuntimeConfigModelUpdate(update.fallbackModel, effectiveProviderModel);
            const effort = readEffortFromRuntimeConfigUpdate(update);
            const ultracode = readUltracodeFromRuntimeConfigUpdate(update);
            const changesModel = modelId !== undefined && modelId !== currentModelId;
            const changesEffort = effort !== undefined && effort !== currentEffort;
            if (turnInFlight && activeQuery && nextProviderModel === undefined
                && fallbackModel === undefined && ultracode === undefined && !currentUltracode
                && (changesModel || changesEffort)) {
                try {
                    await activeQuery.applyFlagSettings({
                        ...(changesModel ? { model: modelId } : {}),
                        ...(changesEffort ? { effortLevel: effort } : {}),
                    }, params.abortSignal);
                } catch (error) {
                    return { status: 'failed' as const, reason: 'claude_live_settings_refused',
                        failureCause: projectSessionRuntimeFailureCause(error, 'turn_start', 'agent.turn') };
                }
                if (changesModel) currentModelId = modelId;
                if (changesEffort) currentEffort = effort;
                return { status: 'applied' as const, timing: 'current_window' as const };
            }
            if (modelId !== undefined) {
                launchSettingsChanged ||= currentModelId !== modelId;
                currentModelId = modelId;
            }

            if (fallbackModel !== undefined) {
                launchSettingsChanged ||= currentFallbackModel !== fallbackModel;
                currentFallbackModel = fallbackModel;
            }

            if (effort) {
                launchSettingsChanged ||= currentEffort !== effort;
                currentEffort = effort;
            } else if (effort === null) {
                launchSettingsChanged ||= currentEffort !== null;
                currentEffort = null;
            }

            if (ultracode !== undefined) {
                currentUltracode = ultracode;
            }
            if (nextProviderModel) {
                currentProviderModel = nextProviderModel;
            }
            launchSettingsChanged ||= ultracodeWasActive !== (
                currentUltracode && isClaudeUltracodeSupportedModelId(currentModelId, currentProviderModel)
            );
            if (launchSettingsChanged) {
                await invalidateRetainedQueryReuse();
            }
            // Launch controls describe the next query even when the requested value is unchanged.
            if (launchSettingsChanged || modelId !== undefined || fallbackModel !== undefined
                || effort !== undefined || ultracode !== undefined) {
                return { status: 'applied' as const, timing: 'before_next_prompt' as const };
            }
            return undefined;
        },
        async disposeProviderSession() {
            if (runtimeDisposePromise) return await runtimeDisposePromise;
            const failWith = (errors: readonly unknown[]): void => {
                if (errors.length === 1) throw errors[0];
                if (errors.length > 1) {
                    throw new AggregateError(errors, 'Claude SDK session cleanup failed', { cause: errors[0] });
                }
            };
            const alreadyStopped = runtimeDisposed;
            runtimeDisposed = true;
            clearTimeout(idleReleaseTimer);
            publishSteerAvailability();
            runtimeDisposePromise = (async () => {
                if (alreadyStopped) {
                    const owners = unreleased;
                    unreleased = [];
                    failWith(await releaseAll(owners));
                    return;
                }
                await compactionControl.dispose();
                const queriesToDispose = new Set(
                    providerActivityLedger.getRegisteredQueryOwners()
                        .filter((owner): owner is ClaudeSdkQuery => owner instanceof ClaudeSdkQuery),
                );
                const cleanupErrors: unknown[] = [];
                const pendingLocalHooks = preparedLocalHookBinding;
                preparedLocalHookBinding = null;
                const localHooksToDispose = providerActivityLedger.getRegisteredTerminalOwners()
                    .map(scope => scope as LocalTerminalHookBinding);
                for (const scope of localHooksToDispose) providerActivityLedger.noteObservationLost(scope);
                if (localHooksToDispose.length > 0) reconcileProviderTaskRuntimeActivityForCurrentQuery('local-terminal-disposed');
                try {
                    if (activeQuery) {
                        cancelledQueries.set(activeQuery, 'runtime_disposed');
                        queriesToDispose.add(activeQuery);
                    }
                    if (disposeQuery) queriesToDispose.add(disposeQuery);
                    if (retainedIdleQuery) queriesToDispose.add(retainedIdleQuery.query);
                    for (const queryToDispose of backgroundQueries) {
                        queriesToDispose.add(queryToDispose);
                    }
                    activeQuery = null;
                    adoptedQuery = null;
                    disposeQuery = null;
                    retainedIdleQuery = null;
                    activeProviderTask = null;
                    activeCompletion = null;
                    selfStartedTurn = null;
                    lastTurnCompletionFailure = null;
                    backgroundQueries.clear();
                    reconcileProviderTaskRuntimeActivityForCurrentQuery('runtime-dispose');
                    turnInFlight = false;
                    pendingSubmission = null;
                    await sessionHookSetupPromise?.catch(() => undefined);
                    pendingNativeStarts.length = 0;
                    const sourceBinding = orderedSourceBinding;
                    orderedSourceBinding = null;
                    await sourceBinding?.acquisition?.catch((error: unknown) => {
                        params.ctx.logger.warn('[ClaudeAgentSdk] ordered source transcript baseline failed during disposal', { error });
                    });
                    await sourceBinding?.handle?.dispose();
                    if (workflowRuntime) {
                        // Workflow runs, their agents and their `Task` children all live INSIDE this
                        // query, so this teardown is the observation that they are over — resolve them
                        // BEFORE the drain that publishes the query's last rows, or they stay painted
                        // live until some later process's reconcile grace expires.
                        try {
                            workflowRuntime.finalizeInterruptedActivityOnShutdown();
                        } catch {
                            // Non-fatal: the startup reconcile still resolves these rows later.
                        }
                        await workflowRuntime.flush().catch(() => undefined);
                        workflowRuntime.dispose();
                    }
                    await resumeIdentityOwner?.dispose().catch(() => undefined);
                    const tail = goalStatusTail;
                    goalStatusTail = null;
                    if (tail) await retireGoalStatusTail(tail);
                    await Promise.all(Array.from(retiringGoalStatusTails));
                } catch (error) {
                    cleanupErrors.push(error);
                } finally {
                    const hooksToDispose = sessionHookBinding;
                    sessionHookBinding = null;
                    cleanupErrors.push(...await releaseAll([
                        ...(pendingLocalHooks ? [pendingLocalHooks.hooks] : []),
                        ...localHooksToDispose.map(scope => scope.hooks),
                        ...(hooksToDispose ? [hooksToDispose] : []),
                    ]));
                    await terminalStartupInstructions?.cleanup().catch(() => {
                        params.ctx.logger.warn('[ClaudeAgentSdk] Terminal startup instruction cleanup failed', {
                            error: 'terminal_startup_instruction_cleanup_failed',
                        });
                    });
                    terminalStartupInstructions = undefined;
                    cleanupErrors.push(...await releaseAll([...queriesToDispose]));
                    effectiveModelListeners.clear();
                    usageObservationListeners.clear();
                    try {
                        await terminalMcpConfig?.cleanup();
                    } catch (error) {
                        cleanupErrors.push(error);
                    } finally {
                        terminalMcpConfig = undefined;
                    }
                    try {
                        await terminalLaunchArgs?.cleanup();
                    } catch (error) {
                        cleanupErrors.push(error);
                    } finally {
                        terminalLaunchArgs = undefined;
                    }
                }
                failWith(cleanupErrors);
            })().catch((error: unknown) => {
                runtimeDisposePromise = null;
                throw error;
            });
            await runtimeDisposePromise;
        },
    };

    // Opened now, not when watched: the host watches only after its own remaining startup.
    if (sessionContext?.agentRuntime.startsRemote === true && sessionContext.agentRuntime.adoptsHeldAgent !== true) {
        agentStartAtOpen = startAgentBeforeFirstPrompt().catch((error: unknown) => {
            params.ctx.logger.warn('[ClaudeAgentSdk] Agent start before the first prompt failed', { error });
        });
    }
    return operations;
}
