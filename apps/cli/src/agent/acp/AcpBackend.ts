import { projectSessionRuntimeFailureCause } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readNativeStartupFailureDetail } from '@/agent/runtime/session/errors/nativeStartupFailureDetail';
/**
 * AcpBackend - Agent Client Protocol backend using official SDK
 *
 * This module provides a universal backend implementation using the official
 * @agentclientprotocol/sdk. Agent-specific behavior (timeouts, filtering,
 * error handling) is delegated to TransportHandler implementations.
 *
 * A.15.2 marker: runtime definition normalization belongs in
 * agent/acp/runtime/definition; this file remains the low-level ACP process
 * client and must not regain catalog/configured/plugin normalization logic.
 * F-ACP-5 deferral: the larger AcpBackend structural split is intentionally
 * left for a coordinated window; this slice only fixes launch/permission seams.
 */

import type { AcpProviderJournalFollower } from '@/plugins/runtime/context/transcripts/acpProviderJournal';
import { AcpProviderTurns, type AcpProviderTurnLifecycle } from './turn/providerTurns';
import type { AgentAcpProviderTurnSourceFactory, AgentAcpRuntimeOptions } from '@happier-dev/plugin-sdk/agents/runtime';
import { readDistinctNativeForkChildSessionId } from '@happier-dev/plugin-sdk/agents/runtime';
import { AgentRuntimeJsonValueV1Schema } from '@happier-dev/protocol/runtime/agentSessionV1';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { spawnSupervisedPluginProcess, type SupervisedPluginProcess } from '@/plugins/runtime/exec/processSupervisor';
import { observeProcessLaunch } from '@/processes/launchNotification';
import { resolveAgentSessionHolderLaunch, SessionHolderChild } from '@/subprocess/supervision/sessionHolder';
import { createSessionHolderAdoption, type SessionHolderAdoption } from '@/subprocess/supervision/sessionHolderAdoption';
import { ACP_SESSION_HOLDER_HANDSHAKE } from './acpSessionHolderHandshake';
import { SpawnFailureError } from '@/processes/spawnFailure/classifySpawnFailure';
import {
  RequestError,
  type SessionNotification,
  type RequestPermissionResponse,
  type InitializeResponse,
  type NewSessionRequest,
  type McpServerStdio,
  type ForkSessionRequest,
  type LoadSessionRequest,
  type ListSessionsRequest,
  type ListSessionsResponse,
  type PromptRequest,
  type SetSessionModeRequest,
  type ContentBlock,
  type Stream,
} from '@agentclientprotocol/sdk/unstable';
import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';
import { AGENT_STARTUP_FAILURE_PREVIEWS } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { randomUUID } from 'node:crypto';
import { currentWorkspaceSource } from '@/workspaces/source/workspaceSource';
import { createAcpWorkspaceTerminal } from './connection/acpWorkspaceTerminal';
import { createWriteStream } from 'node:fs';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { join } from 'node:path';
import { resolveAcpRawIoCapture } from './connection/resolveAcpRawIoCapture';
import type {
  AgentMessage,
  SessionId,
  StartSessionResult,
} from '../core';
import type { AgentAcpCompletionEvidenceOutcome, AgentSessionMcpLaunchConfig } from '@happier-dev/plugin-sdk/agents/runtime';
import { PluginError, type JsonValue } from '@happier-dev/plugin-sdk';
import type {
  AcpPromptSubmissionResult,
  AcpPromptSubmissionSettledResult,
  CatalogAcpBackend,
} from './runtime/acpRuntimeBackendContract';
import { logger } from '@/ui/logger';
import { buildScopedProcessEnv } from '@/utils/processEnv/buildScopedProcessEnv';
import { finalizeSessionChildEnvironment } from '@/session/runtime/control/finalizeSessionChildEnvironment';
import { withHostProcessOwnerEnvironment } from '@/processes/ownerTag';
import { delay } from '@/utils/time';
import { createSubprocessStderrAppender, type BoundedTextFileAppender } from '@/agent/runtime/subprocessArtifacts';
import { createAcpStderrLogSummarizer } from './diagnostics/summarizeAcpStderrForLogs';
import packageJson from '../../../package.json' with { type: 'json' };
import {
  type TransportHandler,
  type StderrContext,
  DefaultTransport,
} from '../transport';
import { classifyProviderOutputFailure } from '@/agent/runtime/classifyProviderOutputFailure';
import {
  type HandlerContext,
  type SessionUpdate,
  DEFAULT_IDLE_TIMEOUT_MS,
} from './sessionUpdateHandlers';
import type { AcpNativeChildUpdateContext } from './updates/types';
import { LegacyAcpToolRuntime, type LegacyAcpToolRuntimeOptions } from './toolCalls/legacy/runtime';
import type { MergedAcpToolResult } from './toolCalls/types';
import { createAcpRequestFailureLogRecord, withRetry } from './withRetry';
import { recoverMcpSessionStart } from './connection/recoverMcpSessionStart';
import { isClosedNodeStreamWriteError, nodeToWebStreams } from './nodeToWebStreams';
import { buildAcpSpawnSpec } from './acpSpawn';
import type { AcpPermissionHandler } from './permissions/acpPermissionHandler';
import { AcpReplayCapture, type AcpReplayEvent } from './history/acpReplayCapture';
import { createAcpFilteredStdoutReadable, type DroppedStdoutLine } from './createAcpFilteredStdoutReadable';
import { createAcpNdJsonStream } from './createAcpNdJsonStream';
import { bindHolderReplayRecord, carryHolderReplayRange, getHolderReplayRange, getHolderReplayRecord } from '@happier-dev/agent-session-host/sessionHolderReplayPosition';
import { createEventShapeLoggerForLog } from '@/diagnostics/eventShapeForLog';
import { buildTokenCountAgentMessageFromUsageObservation } from '@/usage/legacy/legacyUsageTransport';
import {
  buildAcpPromptUsageObservation,
  buildAcpSessionUpdateUsageObservation,
  buildAcpUsageUpdateObservation,
} from './usage/buildAcpUsageObservation';
import {
  buildInitializeRequest,
  createAcpClientFsMethods,
  isAcpFsEnabled,
} from './fs/acpClientFsMethods';
import { buildAcpModelPickerMetadata } from './connection/acpModelPickerMetadata';
import {
  makeAbortError,
  resolveIdleWithoutAssistantMessageTimeoutMs,
  resolvePostPromptNoUpdatesTimeoutMs,
  resolvePostToolCallIdleTimeoutMs,
  resolvePromptLivenessTimeoutMs,
  resolveTurnHardCapTimeoutMs,
  resolveTurnInactivityTimeoutMs,
} from './timeouts/acpBackendTimeouts';
import type {
  SessionConfigOption,
  SessionModeState,
  SessionModel,
  SessionModelProjector,
  SessionModelState,
} from './sessionSettings/sessionSettingsState';
import {
  normalizeSessionConfigOptions,
  readSessionConfigOptionsFromSessionResponse,
  observeDeclaredSessionModesWhenOmitted,
  readSessionModeStateFromSessionResponse,
  readSessionModelStateFromSessionResponse,
  readSessionModelStateFromConfigOptions,
  composeDeclaredSelectorModelState,
  resolveSessionModelConfigOption,
} from './sessionSettings/sessionSettingsState';
import { createAcpClientHandlers } from './createAcpClientHandlers';
import {
  createAcpClientConnection,
  type AcpClientConnection,
} from './connection/createAcpClientConnection';
import {
  createAcpNetworkStream,
  type AcpBackendNetworkTransport,
} from './connection/createAcpNetworkStream';
import type {
  AcpExtensionContextFactory,
  AcpExtensionRegistration,
} from './connection/types';
import { handleAcpSessionNotification, isPromptTurnSessionUpdate } from './updates/handleSessionNotification';
import { extractTextFromContentBlock } from './updates/content';
import type { AcpFailedTurnContinuationDecider, AcpTurnOutcome } from './turn/outcome';
import { mapStopReasonToAcpTurnOutcome, readPromptStopReason, type AcpPromptStopReasonProjector } from './turn/completion';
import { abortPendingAcpPermissionRequests } from './permissions/permissionFinalization';
import { resolveCanonicalAbsolutePath, resolveCanonicalAbsolutePathComparisonIdentity } from '@happier-dev/cli-common/path';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { realpathWithAbsentSuffix } from '@/utils/path/physicalAncestorPath';
import {
  readAdvertisedAuthMethodIds,
  readBoundedInitializeMetadata,
  validateAuthenticationSelection,
  type AcpAuthenticationSelection,
  type AcpAuthenticationSelector,
} from './AcpAuthentication';

export type { AcpPermissionHandler } from './permissions/acpPermissionHandler';
export { isAcpFsEnabled, buildInitializeRequest, createAcpClientFsMethods } from './fs/acpClientFsMethods';

type AcpPromptOptions = Readonly<{
  metadata?: Readonly<Record<string, unknown>>;
  localInputId?: string | null;
  localInputIds?: readonly string[];
  userMessageSeq?: number | null;
  userMessageSeqs?: readonly number[];
}>;
export type {
  SessionConfigOptionValueId,
  SessionConfigOption,
  SessionMode,
  SessionModeState,
  SessionModel,
  SessionModelState,
} from './sessionSettings/sessionSettingsState';

export type AcpSessionModelAdapter = Readonly<{
  projectModelState?: (input: Readonly<{
    normalizedModelState: Readonly<SessionModelState>;
  }>) => Readonly<SessionModelState>;
  projectModelId?: (input: Readonly<{
    modelId: string;
    modelState: Readonly<SessionModelState> | null;
  }>) => string;
  resolveModelUpdate?: (input: Readonly<{
    modelId: string;
    modelState: Readonly<SessionModelState> | null;
  }>) => Readonly<{
    modelId: string;
    requestMeta?: Readonly<Record<string, unknown>>;
    /** Advertised config options applied after the model, e.g. an effort a retired model id encoded. */
    configOptions?: Readonly<Record<string, string>>;
  }> | null | undefined;
}>;

/**
 * Retry configuration for ACP operations
 */
const RETRY_CONFIG = {
  /** Maximum number of attempts for transient initialize/authenticate failures */
  maxAttempts: 3,
  /** Base delay between retries in ms */
  baseDelayMs: 1000,
  /** Maximum delay between retries in ms */
  maxDelayMs: 5000,
} as const;

function isAcpPromptRequestRejectedBeforeEffect(error: unknown): boolean {
  // JSON-RPC request validation establishes the agent never processed this request.
  return error instanceof RequestError && (error.code === -32600 || error.code === -32601 || error.code === -32602);
}

class AcpStartupTimeoutError extends Error {
  readonly retryable = false;

  constructor(message: string) {
    super(message);
    this.name = 'AcpStartupTimeoutError';
  }
}


const MAX_RECENT_STDERR_DIAGNOSTICS = 3;
const MAX_STARTUP_DIAGNOSTIC_CHARS = 1_200;

/** The established best-effort bound for one graceful ACP teardown call. */
const GRACEFUL_TEARDOWN_BOUND_MS = 2_000;

/**
 * Races one graceful-teardown ACP call against {@link GRACEFUL_TEARDOWN_BOUND_MS}
 * and says which side won, so a peer that accepts the call and never answers is
 * distinguishable from a completed one. The losing timer is always cleared: a
 * teardown that already settled must not leave a two-second handle holding the
 * runtime open. Rejections still propagate to the caller's own handling.
 */
async function withGracefulTeardownBound(
  call: Promise<unknown>,
): Promise<'settled' | 'timed_out'> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      call.then(() => 'settled' as const),
      new Promise<'timed_out'>((resolve) => {
        timer = setTimeout(() => resolve('timed_out'), GRACEFUL_TEARDOWN_BOUND_MS);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// SessionNotification payload shape differs across ACP SDK versions (some use `update`, some use `updates[]`).
// We normalize dynamically in `handleSessionUpdate` and avoid relying on the SDK type here.
type MutableSessionNotificationEnvelope = Omit<SessionNotification, 'update'> & {
  update?: unknown;
  updates?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function getString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  return typeof value === 'string' ? value : null;
}


function truncateStartupDiagnostic(value: string): string {
  const trimmed = redactBugReportSensitiveText(String(value ?? '').trim());
  if (trimmed.length <= MAX_STARTUP_DIAGNOSTIC_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_STARTUP_DIAGNOSTIC_CHARS)}...`;
}

function createCompletionEvidenceError(
  outcome: Extract<AgentAcpCompletionEvidenceOutcome, { kind: 'failed' }>,
  fallbackMessage: string,
): Error {
  const message = redactBugReportSensitiveText(outcome.message ?? fallbackMessage).trim().slice(0, 1_024);
  return Object.assign(new Error(message || fallbackMessage),
    outcome.diagnostic ? { diagnostic: outcome.diagnostic } : {});
}

export type { AcpAuthenticationSelection, AcpAuthenticationSelector } from './AcpAuthentication';

export type AcpSetModelResponseProjector = (input: Readonly<{
  response: unknown;
  requestedModelId: string;
  requestMeta: Readonly<Record<string, unknown>> | null;
  targetModel: SessionModel;
}>) => SessionModel | null;

export type AcpNegotiatedSessionCapabilities = Readonly<{
  loadSession: boolean;
  /** `sessionCapabilities.resume`: reopen a session without replaying its history. */
  resumeSession: boolean;
  listSessions: boolean;
  forkSession: boolean;
  closeSession: boolean;
  deleteSession: boolean;
}>;

const NO_NEGOTIATED_SESSION_CAPABILITIES: AcpNegotiatedSessionCapabilities = Object.freeze({
  loadSession: false,
  resumeSession: false,
  listSessions: false,
  forkSession: false,
  closeSession: false,
  deleteSession: false,
});

function requireForkedSessionId(value: unknown, sourceSessionId: SessionId): SessionId {
  const childSessionId = readDistinctNativeForkChildSessionId(value, sourceSessionId);
  if (!childSessionId) {
    throw new Error('ACP history fork response did not include a valid provider session id');
  }
  return childSessionId;
}

/**
 * Configuration for AcpBackend
 */
export interface AcpBackendOptions {
  projectToolChildObservations?: LegacyAcpToolRuntimeOptions['projectToolChildObservations'];

  /** Agent name for identification */
  agentName: string;

  /** Working directory for the agent */
  cwd: string;

  /** Physical launcher cwd; ACP Session requests retain the logical cwd. */
  launcherCwd?: string;

  /** Command to spawn the ACP agent. Required unless `networkTransport` is set. */
  command?: string;

  /** Arguments for the agent command */
  args?: string[];

  /** Environment variables to pass to the agent */
  env?: NodeJS.ProcessEnv;

  /** Environment variable names to remove from the final child environment */
  unsetEnv?: readonly string[];

  /** The host Exec owner supplied the complete process tuple. */
  hostFinalizedLaunch?: true;
  /** Attach a host-approved launch to its exact Run's process custody. */
  superviseProcess?: (spawn: () => SupervisedPluginProcess) => SupervisedPluginProcess;

  /** `primary`: the Session's own Agent, adopted by a respawned runner after a crash. */
  sessionHolderRole?: 'primary';
  sessionHolderTranscriptCredit?: true;
  /** Broker overlay names admitted by the host for this primary native launch. */
  sessionHolderProviderEnvironmentKeys?: readonly string[];

  /** Opaque host launch frame, not ACP data and never included in IO capture. */
  stdinPreamble?: Uint8Array;

  windowsVerbatimArguments?: boolean;

  /** Runner-private final child-launch substitution seam. */
  transformAgentChildLaunchEnvironment?: (
    environment: Readonly<Record<string, string>>,
  ) => Readonly<Record<string, string>>;

  /** Connects the canonical ACP client lifecycle to a declared network endpoint. */
  networkTransport?: AcpBackendNetworkTransport;

  /** MCP servers to make available to the agent */
  mcpServers?: Readonly<Record<string, AgentSessionMcpLaunchConfig>>;

  /** Optional permission handler for tool approval */
  permissionHandler?: AcpPermissionHandler;
  executionRun?: boolean;
  providerTurnSource?: AgentAcpProviderTurnSourceFactory;
  providerTurnLifecycle?: AcpProviderTurnLifecycle;
  providerJournalFollower?: AcpProviderJournalFollower;
  initialSessionModeId?: string;
  disableSessionModeUpdates?: boolean;
  /** Provider opt-in to reopen with an advertised `session/resume` (see `AgentAcpRuntimeOptions`). */
  preferSessionResume?: boolean;
  resolveSessionModeIds?: (agentVersion: string | undefined) => readonly string[];
  sessionModesWhenOmitted?: AgentAcpRuntimeOptions['sessionModesWhenOmitted'];
  configuredOmittedSessionModeId?: string;
  /** Additional mode ids that only the admitted permission control can select. */
  permissionSessionModeIds?: readonly string[];
  /** Advertised modes that only decide about asking; the permission mode sets them, so they are not offered. */
  approvalLevelModeIds?: readonly string[];

  /** Native ingress receipt, before transcript projection; the Session host owns liveness. */

  /** Optional per-backend ACP fs capability override */
  fsEnabled?: boolean;

  /** Transport handler for agent-specific behavior (timeouts, filtering, etc.) */
  transportHandler?: TransportHandler;

  /** Optional callback to check if prompt has change_title instruction */
  hasChangeTitleInstruction?: (prompt: string) => boolean;

  /**
   * Optional ACP authentication method to invoke after `initialize`, before `newSession` / `loadSession`.
   *
   * This is primarily used by agents like Codex ACP that advertise auth methods but do not auto-authenticate
   * from environment variables until the `authenticate` method is called.
   */
  authMethodId?: string;
  isAuthenticationSetupFailure?: import('./connection/types').AcpClientConnectionOptions['isAuthenticationSetupFailure'];

  /** Optional ACP authenticate metadata forwarded as `_meta`. */
  authMeta?: Record<string, unknown>;

  /** Selects authentication from the final bounded initialize response. */
  authSelector?: AcpAuthenticationSelector;

  /** Whether the ACP agent should advertise its parameterized model picker. */
  parameterizedModelPicker?: boolean;
  nativeChildCapabilities?: Readonly<Record<string, true>>;
  hasDistinctChildSessions?: true;

  /** Declarative ACP config-option id used instead of legacy session/set_model. */
  modelConfigOptionId?: string;

  /** Provider-owned pure augmentation of normalized ACP model metadata. */
  projectModel?: SessionModelProjector;

  /** Provider-owned projection and reversible identity mapping for the complete model snapshot. */
  sessionModelAdapter?: AcpSessionModelAdapter;

  /** Provider-owned projection for non-standard prompt usage fields and accounting semantics. */
  projectPromptUsage?: (input: Readonly<{
    usage: unknown;
    promptResponse: unknown;
    providerSessionId: string;
    signal: AbortSignal;
    env: Readonly<NodeJS.ProcessEnv>;
  }>) => unknown;

  /** Plugin-owned interpretation of nonstandard prompt stop reasons. */
  projectPromptStopReason?: AcpPromptStopReasonProjector;
  emitPromptResponseHistory?: boolean;

  /** Agent projection of native terminal evidence (request error data, prompt response `_meta`). */
  projectTerminalEvidence?: import('./connection/types').AcpTerminalEvidenceProjector;

  /** Private child-host seam that awaits a complete projected model snapshot. */
  prepareSessionModels?: (
    sessionResponse: unknown,
  ) => Promise<SessionModelState | null>;

  /** Provider-owned interpretation of an acknowledged legacy set-model response without standard model state. */
  projectSetModelResponse?: AcpSetModelResponseProjector;

  /** Private child-host seam for an awaitable acknowledged legacy set-model projection. */
  projectSetModelResponseAwaitable?: (
    input: Parameters<AcpSetModelResponseProjector>[0],
  ) => Promise<SessionModel | null>;

  readMessageLaunchToolCallId?: (update: unknown) => string | null;
  readBackgroundReplyId?: (notification: unknown) => string | null;
  observeAssistantHistory?: boolean;
  readNativeChildLaunchToolCallId?: (update: unknown) => string | null;

  /** Private child-host seam that awaits provider-owned tool projection before canonical handling. */
  prepareToolUpdate?: (
    update: SessionUpdate,
    context: Readonly<{ toolCallCountSincePrompt: number; nativeChild?: AcpNativeChildUpdateContext }>,
  ) => Promise<SessionUpdate | null>;

  resolveToolNameAwaitable?: Parameters<typeof createAcpClientHandlers>[0]['resolveToolNameAwaitable'];

  /** Host-owned raw `session/prompt` transform immediately before ACP dispatch. */
  transformPromptRequest?: (
    request: PromptRequest,
    options: Readonly<{ signal: AbortSignal }>,
  ) => Promise<PromptRequest>;

  /** Closed custom ACP methods registered on the canonical client connection. */
  extensions?: ReadonlyArray<AcpExtensionRegistration>;

  /** Raw diagnostic capture is unavailable on an ACP connection that carries secrets. */
  disableRawIoCapture?: boolean;

  /** Runtime-scoped context factory for custom ACP methods. */
  createExtensionContext?: AcpExtensionContextFactory;

  /** Observes the subprocess terminal fact without taking lifecycle ownership from the caller. */
  onProcessExit?: (exit: Readonly<{ code: number | null; signal: NodeJS.Signals | null }>) => void;

  /** Observes unintentional loss of the usable provider connection, including its mandatory journal source. */
  onConnectionLost?: (loss: Readonly<{ detail: string }>) => void;

  observePlan?: HandlerContext['observePlan'];

  /** Observes only accumulator-owned terminal result publications. */
  onPublishedTerminalToolResult?: (result: MergedAcpToolResult) => void;
}

/**
 * A folder's comparison identity through its symlink-free spelling; the lexical identity when the
 * filesystem cannot answer (a foreign spelling, or a permission error on an ancestor).
 */
async function resolvePhysicalFolderIdentity(folder: string): Promise<string | null> {
  const canonical = resolveCanonicalAbsolutePath(folder);
  // Another platform's spelling (a Windows drive path seen on POSIX) has no physical alias here.
  if (!canonical) return resolveCanonicalAbsolutePathComparisonIdentity(folder);
  try {
    return resolveCanonicalAbsolutePathComparisonIdentity(await realpathWithAbsentSuffix(canonical.path));
  } catch {
    return resolveCanonicalAbsolutePathComparisonIdentity(canonical.path);
  }
}

type AcpMessageHandler = (message: AgentMessage, liveSessionInfo?: true) => void;

/** Neither an answer nor any other sign that the Agent has the prompt came in time. */
class AcpPromptUnansweredError extends Error {}

/**
 * ACP backend using the official @agentclientprotocol/sdk
 */
export class AcpBackend implements CatalogAcpBackend {
  private listeners: AcpMessageHandler[] = [];
  private dispatchedPromptTurnGeneration: number | null = null;
  private process: ChildProcess | SessionHolderChild | null = null;
  /** The one process supervisor's handle for `process`; Stop goes through it. */
  private supervised: SupervisedPluginProcess | null = null;
  private stderrArtifactPath: string | null = null;
  private recentStderrDiagnostics: { summary: string; turnGeneration: number; lastErrorLine?: string }[] = [];
  private lastProcessExit: Readonly<{ code: number | null; signal: NodeJS.Signals | null }> | null = null;
  private readonly summarizeStderrForLogs = createAcpStderrLogSummarizer();
  private readonly sessionUpdateShapeLogger = createEventShapeLoggerForLog({ logger, scope: 'acp-backend' });
  private connection: AcpClientConnection | null = null;
  private workspaceTerminal: ReturnType<typeof createAcpWorkspaceTerminal> | undefined;
  private closeNetworkTransport: (() => void) | null = null;
  private acpSessionId: string | null = null;
  private acceptsImageInput = false;
  private negotiatedAgentVersion: string | undefined;
  private negotiatedSessionCapabilities = NO_NEGOTIATED_SESSION_CAPABILITIES;
  private disposed = false;
  private replayCapture: Readonly<{ sessionId: SessionId; capture: AcpReplayCapture }> | null = null;
  /** Sole legacy ACP tool lifecycle owner. */
  private readonly toolCalls: LegacyAcpToolRuntime;
  /** Unanswered provider permission requests by tool call; the provider may stop waiting and close the call. */
  private readonly unansweredPermissionWithdrawals = new Map<string, AbortController>();
  /** Unanswered requests for calls the provider source kept past their turn; owned by that native session. */
  private readonly permissionsRetainedPastTurn = new Set<string>();
  /** Pending permission requests that need response */
  private pendingPermissions = new Map<string, (response: RequestPermissionResponse) => void>();

  /** Map from permission request ID to real tool call ID for tracking */
  private permissionToToolCallMap = new Map<string, string>();

  /** Cache last selected permission option per tool call id (handles duplicate permission prompts) */
  private lastSelectedPermissionOptionIdByToolCallId = new Map<string, string>();

  /** Track if we just sent a prompt with change_title instruction */
  private recentPromptHadChangeTitle = false;

  private sessionModeState: SessionModeState | null = null;
  private agentCapabilities: JsonValue = null;
  private agentInitializationMetadata: JsonValue = null;
  private sessionModelState: SessionModelState | null = null;
  private sessionModelsDerivedFromConfigOptions = false;
  private sessionConfigOptionsState: ReadonlyArray<SessionConfigOption> | null = null;

  getSessionModeState(): SessionModeState | null {
    return this.sessionModeState;
  }

  getSessionWorkflowModeState(): SessionModeState | null {
    const state = this.sessionModeState;
    const { approvalLevelModeIds } = this.options;
    if (state && approvalLevelModeIds?.length) {
      // `default` is the reserved mode id for following the permission setting.
      return { currentModeId: approvalLevelModeIds.includes(state.currentModeId) ? 'default' : state.currentModeId,
        availableModes: state.availableModes.filter(mode => !approvalLevelModeIds.includes(mode.id)) };
    }
    const workflowIds = this.options.resolveSessionModeIds?.(this.negotiatedAgentVersion);
    if (!state || !workflowIds || !this.options.permissionSessionModeIds) return state;
    return { ...state, availableModes: state.availableModes.filter(mode => workflowIds.includes(mode.id)) };
  }

  getSessionModelState(): SessionModelState | null {
    return this.sessionModelState;
  }

  getSessionConfigOptionsState(): ReadonlyArray<SessionConfigOption> | null {
    return this.sessionConfigOptionsState;
  }

  getSessionModelConfigOptionId(): string | null {
    return this.sessionConfigOptionsState
      ? resolveSessionModelConfigOption(this.sessionConfigOptionsState, this.options.modelConfigOptionId)?.id ?? null
      : null;
  }

  getLastTurnOutcome(): AcpTurnOutcome | null {
    return this.lastTurnOutcome;
  }

  supportsImagePrompts(): boolean {
    return this.acceptsImageInput;
  }

  getAgentCapabilities(): JsonValue {
    return this.agentCapabilities;
  }

  getAgentInitializationMetadata(): JsonValue {
    return this.agentInitializationMetadata;
  }

  getNegotiatedAgentVersion(): string | undefined {
    return this.negotiatedAgentVersion;
  }

  getNegotiatedSessionCapabilities(): AcpNegotiatedSessionCapabilities {
    return this.negotiatedSessionCapabilities;
  }

  private settlePendingPromptSubmissionEffect(
    turnGeneration: number,
    evidence: 'provider-effect' | 'completion' | 'custody-unknown' = 'provider-effect',
  ): boolean {
    if (
      !this.pendingPromptSubmissionEffectResolver
      || this.pendingPromptSubmissionTurnGeneration !== turnGeneration
    ) {
      return false;
    }
    const resolveProviderEffect = this.pendingPromptSubmissionEffectResolver;
    this.pendingPromptSubmissionEffectResolver = null;
    this.pendingPromptSubmissionTurnGeneration = null;
    resolveProviderEffect(evidence);
    return true;
  }

  private observePromptTurnEffect(): void {
    const observedTurnGeneration = this.turnGeneration;
    this.sawPromptTurnEffectSincePrompt = true;
    // Let a request-scoped response from the same transport batch settle custody first.
    setImmediate(() => this.settlePendingPromptSubmissionEffect(observedTurnGeneration)).unref?.();
  }

  /** A codec has recognized live, prompt-correlated retry evidence on the opened Session. */
  submitPromptRetryEvidence(): void {
    if (this.waitingForResponse && this.dispatchedPromptTurnGeneration === this.turnGeneration
      && this.pendingPromptSubmissionTurnGeneration === this.turnGeneration
      && !this.sawPromptTurnEffectSincePrompt) {
      this.observePromptTurnEffect();
    }
  }

  private observeAcpTransportMessageWritten(message: unknown): void {
    const record = asRecord(message);
    if (record?.method !== 'session/prompt') return;
    const params = asRecord(record.params);
    const sessionId = typeof params?.sessionId === 'string' ? params.sessionId : null;
    if (!sessionId) return;
    const waiterIndex = this.promptTransportWriteWaiters.findIndex(
      (waiter) => waiter.sessionId === sessionId,
    );
    if (waiterIndex < 0) return;
    const [waiter] = this.promptTransportWriteWaiters.splice(waiterIndex, 1);
    waiter?.resolve();
  }

  private createAcpPromptTransportWriteReceipt(sessionId: string): Readonly<{
    written: Promise<void>;
    cancel: () => void;
  }> {
    let waiter!: { sessionId: string; resolve: () => void };
    const written = new Promise<void>((resolve) => {
      waiter = { sessionId, resolve };
      this.promptTransportWriteWaiters.push(waiter);
    });
    return {
      written,
      cancel: () => {
        const index = this.promptTransportWriteWaiters.indexOf(waiter);
        if (index >= 0) this.promptTransportWriteWaiters.splice(index, 1);
      },
    };
  }

  /** Host-private sink for provider evidence correlated by the public session owner. */
  submitCompletionEvidence(outcome: AgentAcpCompletionEvidenceOutcome): boolean {
    if (this.disposed || !this.waitingForResponse || this.isCurrentTurnGenerationClosed()) {
      return false;
    }
    this.settlePendingPromptSubmissionEffect(this.turnGeneration, 'completion');
    this.finalizeTurnOutcome(
      outcome.kind === 'completed'
        ? { kind: 'completed', stopReason: 'end_turn' }
        : outcome.kind === 'cancelled'
          ? { kind: 'aborted', stopReason: 'cancelled' }
          : { kind: 'failed', error: createCompletionEvidenceError(outcome, 'Provider reported prompt failure') },
    );
    return true;
  }

  /** Track tool calls count since last prompt (to identify first tool call) */
  private toolCallCountSincePrompt = 0;
  /** Timeout for emitting 'idle' status after last message chunk */
  private idleTimeout: NodeJS.Timeout | null = null;
  private turnGeneration = 0;
  private closedTurnGeneration: number | null = null;
  private pendingTurnOutcome: AcpTurnOutcome | null = null;
  private lastTurnOutcome: AcpTurnOutcome | null = null;
  private turnHardCapTimeout: NodeJS.Timeout | null = null;
  private turnInactivityTimeout: NodeJS.Timeout | null = null;
  private turnInactivityTimeoutMs: number | null = null;
  private permissionFlushTurnGeneration: number | null = null;
  private prePromptResponseUpdateGuard: 'none' | 'completed' | 'terminal' = 'none';
  /** The turn whose prompt the Agent has ended last. Nothing of that turn can follow its answer. */
  private endedPromptTurnGeneration: number | null = null;
  private dropPromptTurnUpdatesUntilPromptResponse = false;
  private pendingPromptResponseTurnGeneration: number | null = null;
  /**
   * Steering prompts sent with session/prompt that have not answered yet, for one turn generation.
   * Agents that steer by superseding (agy acp) answer the earlier prompt with a stop reason as soon
   * as the steer arrives and keep working; the turn ends when the newest outstanding prompt answers.
   */
  private outstandingSteerPrompts: Readonly<{ generation: number; count: number }> | null = null;
  /** Turn generation whose primary prompt a steer superseded; that steer's response now ends the turn. */
  private deferredPromptTurnOutcome: { outcome: AcpTurnOutcome; source: 'primary' | 'steer' } | null = null;
  private failedTurnContinuation: AcpFailedTurnContinuationDecider | null = null;
  /** The answered turn whose continuation is in flight, settled on its answer if the Agent refuses the continuation. */
  private continuedTurn: Readonly<{ generation: number; outcome: AcpTurnOutcome }> | null = null;
  /** Provider permission/question requests Happier has not answered yet. */
  private unansweredProviderInputRequestCount = 0;
  /**
   * Turn generation whose steering waits for the provider's next session update: after Happier answers
   * a provider permission/question, or after the provider rejected a steer, the running prompt may
   * still be blocked on that answer and agents such as agy refuse a steer prompt meanwhile.
   */
  private inFlightSteerHeldTurnGeneration: number | null = null;
  private rawPromptRequest: Promise<unknown> | null = null;
  private providerTurnSourceEnv: Readonly<NodeJS.ProcessEnv> = {};
  private rawPromptRequestTurnGeneration: number | null = null;
  private idleStatusDeferredUntilPromptResponse = false;

  /** Transport handler for agent-specific behavior */
  private readonly transport: TransportHandler;

  constructor(private options: AcpBackendOptions) {
    this.transport = options.transportHandler ?? new DefaultTransport(options.agentName);
    if (options.providerTurnSource && options.providerTurnLifecycle) {
      this.providerTurns = new AcpProviderTurns(options.providerTurnSource, options.providerTurnLifecycle, {
        sessionId: () => this.acpSessionId,
        cwd: options.cwd,
        env: () => Object.freeze({ ...this.providerTurnSourceEnv }),
        followJournal: options.providerJournalFollower,
        isDisposed: () => this.disposed,
        foregroundActive: () => !this.providerTurns?.isActive() && this.waitingForResponse && !this.isCurrentTurnGenerationClosed(),
        agentVersion: () => this.negotiatedAgentVersion,
        canBegin: () => !this.waitingForResponse && this.rawPromptRequest === null && this.sessionCancellation === null,
        begin: () => {
          this.turnGeneration++;
          this.closedTurnGeneration = null;
          this.pendingTurnOutcome = null;
          this.lastTurnOutcome = null;
          this.permissionFlushTurnGeneration = null;
          this.pendingPromptResponseTurnGeneration = null;
          this.prePromptResponseUpdateGuard = 'none';
          this.dropPromptTurnUpdatesUntilPromptResponse = false;
          this.waitingForResponse = true;
          this.responseCompletionError = null;
          this.sawSessionUpdateSincePrompt = false;
          this.sawAssistantMessageSincePrompt = false;
          this.lastSelectedPermissionOptionIdByToolCallId.clear();
          this.clearTurnTimers();
          this.clearResponseCompletionTimeout();
          this.emit({ type: 'status', status: 'running' });
        },
        update: async update => {
          const value = AgentRuntimeJsonValueV1Schema.parse(update);
          if (!asRecord(value) || !['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'plan', 'usage_update']
            .includes(String(update.sessionUpdate))) throw new Error('Invalid provider continuation update');
          await this.handleSessionUpdate({ sessionId: this.acpSessionId!, update } as SessionNotification, 'provider');
        },
        releaseClaimedUpdates: async updates => {
          const sessionId = this.acpSessionId;
          if (!sessionId) return;
          for (const update of updates) {
            if (this.acpSessionId !== sessionId || !this.waitingForResponse || this.isCurrentTurnGenerationClosed()) break;
            await this.handleSessionUpdate({ sessionId, update } as SessionNotification, 'released');
          }
        },
        finish: async (outcome, options) => {
          if (outcome.kind === 'failed') this.failPendingResponseWait(createCompletionEvidenceError(outcome, 'Provider continuation failed'));
          else this.finalizeTurnOutcome(outcome.kind === 'cancelled'
            ? { kind: 'aborted', stopReason: 'cancelled' }
            : { kind: 'completed', stopReason: 'end_turn' }, options?.retainToolCallIds);
        },
        fail: error => {
          this.failPendingResponseWait(error);
          this.emit({ type: 'status', status: 'error', detail: error.message });
          // Fatal journal loss retires the runtime; an intentionally detached child's exit does not.
          this.options.onConnectionLost?.({ detail: error.message });
          void this.cleanupInitializedProcessConnection({ graceMs: 250 });
        },
      });
    }

    this.toolCalls = new LegacyAcpToolRuntime({
      sessionId: () => this.acpSessionId ?? 'acp-session-uninitialized',
      turnId: () => `legacy-turn:${this.turnGeneration}`,
      sidechainId: null,
      projectToolChildObservations: options.projectToolChildObservations,
      emit: (message) => this.emit(message),
      transport: this.transport,
      onBecameActive: () => {
        if (this.idleTimeout) {
          clearTimeout(this.idleTimeout);
          this.idleTimeout = null;
        }
        this.emit({ type: 'status', status: 'running' });
      },
      onBecameIdle: () => this.scheduleIdleStatusAfterToolCompletion(),
      // Agents give up on an unanswered subagent request and fail its call; its request is withdrawn with it.
      onPermissionAbandoned: (toolCallId) => this.unansweredPermissionWithdrawals.get(toolCallId)?.abort(),
      ...(options.onPublishedTerminalToolResult
        ? { onPublishedTerminalResult: options.onPublishedTerminalToolResult }
        : {}),
    });
  }

  onMessage(handler: AcpMessageHandler): void {
    this.listeners.push(handler);
  } 

  offMessage(handler: AcpMessageHandler): void {
    const index = this.listeners.indexOf(handler);
    if (index !== -1) {
      this.listeners.splice(index, 1);
    }
  }

  private emit(msg: AgentMessage, liveSessionInfo?: true): void {
    if (this.disposed) return;
    for (const listener of this.listeners) {
      try {
        listener(msg, liveSessionInfo);
      } catch (error) {
        logger.warn('[AcpBackend] Error in message handler:', error);
      }
    }
  }

  private recordStderrDiagnostic(summary: string, lastErrorLine?: string): void {
    const diagnostic = truncateStartupDiagnostic(summary);
    if (!diagnostic) return;
    this.recentStderrDiagnostics = [
      ...this.recentStderrDiagnostics,
      {
        summary: diagnostic,
        turnGeneration: this.turnGeneration,
        ...(lastErrorLine ? { lastErrorLine: truncateStartupDiagnostic(lastErrorLine) } : {}),
      },
    ].slice(-MAX_RECENT_STDERR_DIAGNOSTICS);
  }

  private buildStartupFailureDiagnosticSuffix(): string {
    const parts: string[] = [];
    if (this.lastProcessExit) {
      const { code, signal } = this.lastProcessExit;
      parts.push(signal ? `process exit: Signal: ${signal}` : `process exit: Exit code: ${code ?? 1}`);
    }
    if (this.recentStderrDiagnostics.length > 0) {
      parts.push(`recent stderr: ${this.recentStderrDiagnostics.map(({ summary }) => summary).join(' | ')}`);
    }
    if (this.stderrArtifactPath) {
      parts.push(`stderr artifact: ${this.stderrArtifactPath}`);
    }
    if (parts.length === 0) return '';
    return ` (${parts.map(truncateStartupDiagnostic).join('; ')})`;
  }

  private projectStartupTransportFailure(error: unknown): unknown {
    if (this.disposed || !(error instanceof Error) || error.name === 'AbortError'
      || 'diagnostic' in error || 'failureCause' in error) {
      return error;
    }
    // The holder records the native status before publishing transcript-credit completion.
    const signal = this.process?.signalCode ?? this.lastProcessExit?.signal;
    const exitCode = this.process?.exitCode ?? this.lastProcessExit?.code;
    if (!isClosedNodeStreamWriteError(error)
      && ('code' in error || !(this.connection?.signal.aborted || signal || exitCode != null))) {
      return error;
    }
    const nativeOsError = /\(os error (\d+)\)/u.exec(this.recentStderrDiagnostics.map(({ summary }) => summary).join(' | '))?.[1];
    const providerErrorCode = nativeOsError ? `os_error_${nativeOsError}` : signal ?? exitCode;
    return Object.assign(new Error(AGENT_STARTUP_FAILURE_PREVIEWS.agent_startup_transport_failed, { cause: error }), {
      code: 'agent_startup_transport_failed' as const,
      failureCause: {
        phase: 'client_start' as const,
        failureReason: 'unclassified_provider_error' as const,
        ...readNativeStartupFailureDetail(new Error(`${error.message}${this.buildStartupFailureDiagnosticSuffix()}`)),
        ...(providerErrorCode == null ? {} : { providerErrorCode }),
      },
    });
  }

  private createStartupTimeoutError(operation: string, timeoutMs: number): Error {
    const error = new AcpStartupTimeoutError(
      `${operation} timeout after ${timeoutMs}ms - ${this.transport.agentName} did not respond${this.buildStartupFailureDiagnosticSuffix()}`,
    );
    // The timeout owner knows which handshake step failed. Keep that fact
    // when the host removes native prose from its public startup attestation.
    return Object.assign(error, { failureCause: {
      phase: operation === 'Authenticate' ? 'authentication' : operation === 'Initialize' ? 'client_start' : 'thread_open',
      failureReason: 'unclassified_provider_error',
      ...readNativeStartupFailureDetail(error),
      providerErrorCode: `acp_${operation.toLowerCase().replaceAll(' ', '_')}_timeout`,
    } });
  }

  private buildAcpMcpServersForSessionRequest(): McpServerStdio[] {
    return Object.entries(this.options.mcpServers ?? {}).map(([name, config]) => ({
      name,
      command: config.command,
      args: [...(config.args ?? [])],
      env: config.env
        ? Object.entries(config.env).map(([envName, envValue]) => ({ name: envName, value: envValue }))
        : [],
    } satisfies McpServerStdio));
  }

  /** Capture composed launch settings for observers before runner-private credential substitution. */
  private buildSpawnEnv(): NodeJS.ProcessEnv {
    const environment = finalizeSessionChildEnvironment({
      environment: buildScopedProcessEnv({
        baseEnv: this.options.hostFinalizedLaunch ? {} : sessionProcessEnvironment(),
        explicitEnv: this.options.env,
        unsetEnvKeys: this.options.unsetEnv,
      }),
      explicitEnvironment: this.options.env,
      stackProcessKind: null,
    });
    this.providerTurnSourceEnv = Object.freeze({ ...environment });
    if (!this.options.transformAgentChildLaunchEnvironment) {
      return withHostProcessOwnerEnvironment(environment);
    }
    return withHostProcessOwnerEnvironment(this.options.transformAgentChildLaunchEnvironment(
      Object.freeze(Object.fromEntries(
        Object.entries(environment).filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === 'string',
        ),
      )),
    ));
  }

  /** Revoke source ownership synchronously; observer cleanup cannot prevent native teardown. */
  private async stopProviderTurnSource(): Promise<void> {
    try {
      const outcome = await withGracefulTeardownBound(this.providerTurns?.stop() ?? Promise.resolve());
      if (outcome === 'timed_out') {
        logger.debug('[AcpBackend] Provider source cleanup exceeded the graceful teardown bound');
      }
    } catch (error) {
      logger.debug('[AcpBackend] Provider source cleanup failed (non-fatal)', error);
    }
  }

  /** Detach native resources before killing the child, while revoked observer cleanup proceeds independently. */
  private async cleanupInitializedProcessConnection(params: { graceMs: number }): Promise<void> {
    const sourceStopped = this.stopProviderTurnSource();
    const supervised = this.supervised;
    const child = this.process;
    const connection = this.connection;
    const closeNetworkTransport = this.closeNetworkTransport;
    this.process = null;
    this.supervised = null;
    this.providerTurnSourceEnv = {};
    this.connection = null;
    this.closeNetworkTransport = null;
    this.acpSessionId = null;
    this.sessionHolderAdoption = null;
    this.adoptingHeldAgent = false;
    this.acceptsImageInput = false;
    this.agentInitializationMetadata = null;
    this.negotiatedAgentVersion = undefined;
    this.negotiatedSessionCapabilities = NO_NEGOTIATED_SESSION_CAPABILITIES;

    connection?.close(undefined, { timeoutMs: params.graceMs });
    closeNetworkTransport?.();

    if (supervised) {
      try {
        await supervised.dispose('runtimeRecovery');
      } catch {
        // best-effort cleanup; the supervisor reports uncertain settlement
      } finally {
        if (child instanceof SessionHolderChild) child.releaseTranscriptCredit();
      }
    }

    await connection?.closed.catch(() => undefined);
    await sourceStopped;
  }

  /** Prepare one source snapshot and native transport; failed initialization releases both through the existing cleanup owner. */
  private async createConnectionAndInitialize(params: { operationId: string }): Promise<{ initTimeout: number }> {
    logger.debug(`[AcpBackend] Starting transport + initializing connection (op=${params.operationId})`);

    if (this.process || this.connection) {
      throw new Error('ACP backend is already initialized');
    }

    try {
      const networkTransport = this.options.networkTransport;
      const rawIoCapture = resolveAcpRawIoCapture(this.options.disableRawIoCapture);
      let stream: Stream;
      let settleHeldProcessExit: (() => void) | undefined;
      const pendingHolderDispatch = new Set<Promise<void>>();
      const journalOwnedNotifications = new WeakSet<object>();
      let waitForHolderOutput = false;
      if (networkTransport) {
        if (this.options.command) {
          throw new Error('ACP backend cannot configure both a command and a network transport');
        }
        const networkStream = createAcpNetworkStream(networkTransport, {
          ...rawIoCapture,
          onMessageWritten: (message) => {
            this.observeAcpTransportMessageWritten(message);
          },
        });
        this.closeNetworkTransport = networkStream.closeTransport;
        stream = networkStream;
      } else {
        const command = this.options.command?.trim();
        if (!command) {
          throw new Error('ACP backend requires a command or network transport');
        }
      // Spawn the ACP agent process through the one process supervisor (Windows
      // .cmd resolution is already applied by the spawn spec / host finalizer).
      const spawnEnv = this.buildSpawnEnv();
      const spec = buildAcpSpawnSpec({
        command,
        args: this.options.args || [],
        cwd: this.options.launcherCwd ?? this.options.cwd,
        env: spawnEnv,
        ...(this.options.hostFinalizedLaunch ? { hostFinalizedLaunch: true } : {}),
        ...(this.options.windowsVerbatimArguments === undefined ? {} : { windowsVerbatimArguments: this.options.windowsVerbatimArguments }),
      });

      this.recentStderrDiagnostics = [];
      this.lastProcessExit = null;
      this.stderrArtifactPath = null;

      // Host-finalized Agent launches are held exactly like Exec Agent launches. A
      // missing holder is the typed `session_holder_unavailable` refusal, not a spawn failure.
      const holder = this.options.hostFinalizedLaunch
        ? resolveAgentSessionHolderLaunch({ role: this.options.sessionHolderRole ?? 'auxiliary' }) : null;
      if (this.disposed) throw new Error('Backend has been disposed');
      let creditHolder: SessionHolderChild | undefined;
      try {
        this.adoptingHeldAgent = holder?.kind === 'adopt';
        const spawnProcess = () => spawnSupervisedPluginProcess({
          command: spec.command,
          args: spec.args,
          ...(spec.options.cwd ? { cwd: String(spec.options.cwd) } : {}),
          ...(spec.options.env ? { env: spec.options.env } : {}),
          // ACP reads its own stdout/stderr streams; the supervisor retains neither.
          pipeStdout: true,
          maxStderrBytes: 0,
          ...(this.options.sessionHolderProviderEnvironmentKeys ? { providerEnvironmentKeys: this.options.sessionHolderProviderEnvironmentKeys } : {}),
          ...(holder ? { sessionHolder: holder } : {}),
          spawnOptions: {
            detached: process.platform !== 'win32',
            ...(spec.options.windowsVerbatimArguments === undefined ? {} : { windowsVerbatimArguments: spec.options.windowsVerbatimArguments }),
          },
        });
        this.supervised = this.options.superviseProcess ? this.options.superviseProcess(spawnProcess) : spawnProcess();
        this.process = this.supervised.child;
        const spawnedProcess = this.process;
        creditHolder = this.options.sessionHolderTranscriptCredit && spawnedProcess instanceof SessionHolderChild
          && spawnedProcess.role === 'primary' ? spawnedProcess : undefined;
        creditHolder?.enableTranscriptCommitCredit();
        waitForHolderOutput = creditHolder !== undefined;
        // Install lifecycle observers before stderr artifact setup yields to I/O.
        // Failed spawns emit `error` on the next tick, even with valid stdio pipes.
        this.process.on('error', (err) => {
          if (this.process !== spawnedProcess) return;
          logger.debug(`[AcpBackend] Process error:`, err);
          this.failPendingResponseWait(err instanceof Error ? err : new Error(String(err)));
          this.emit({ type: 'status', status: 'error', detail: err.message });
        });
        const publishProcessExit = (code: number | null, signal: NodeJS.Signals | null) => {
          // Intentional cleanup detaches the child before killing it; that is not runtime failure.
          if (this.process !== spawnedProcess) return;
          const hasSignal = typeof signal === 'string' && signal.trim().length > 0;
          const hasNonZeroCode = typeof code === 'number' && Number.isFinite(code) && code !== 0;
          const hasUnknownExit = code === null && !hasSignal;
          if (!this.disposed && (hasSignal || hasNonZeroCode || hasUnknownExit)) {
            logger.debug(`[AcpBackend] Process exited with code ${code}, signal ${signal}`);
            const detail = hasSignal ? `Signal: ${signal}` : `Exit code: ${typeof code === 'number' ? code : 1}`;
            this.lastProcessExit = { code, signal };
            this.failPendingResponseWait(new Error(detail));
            this.emit({ type: 'status', status: 'error', detail });
          }
          if (!this.disposed) this.options.onProcessExit?.({ code, signal });
        };
        this.process.on('exit', (code, signal) => {
          if (waitForHolderOutput) settleHeldProcessExit = () => publishProcessExit(code, signal);
          else publishProcessExit(code, signal);
        });
        // A PID proves OS spawn admission. Otherwise await the native spawn/error
        // fact so an absent executable never proceeds into protocol initialization.
        if (typeof this.process.pid !== 'number') await once(this.process, 'spawn');
      } catch (error) {
        throw new SpawnFailureError(error, { syscall: 'spawn' });
      }
        const transcriptHolder = creditHolder;
	    const spawnedProcess = this.process;
	    observeProcessLaunch(spawnedProcess);

	    if (!spawnedProcess.stdin || !spawnedProcess.stdout || !spawnedProcess.stderr) {
	      throw new Error('Failed to create stdio pipes');
	    }

	    // Best-effort stderr artifact capture for diagnostics.
	    let stderrAppender: BoundedTextFileAppender | null = null;
	    try {
	      stderrAppender = await createSubprocessStderrAppender({
	        agentName: this.options.agentName,
	        pid: typeof spawnedProcess.pid === 'number' ? spawnedProcess.pid : null,
	        label: 'acp',
	      });
	    } catch (error) {
	      logger.debug('[AcpBackend] Failed to create stderr artifact appender (non-fatal)', error);
	    }
	    this.stderrArtifactPath = stderrAppender?.path ?? null;

    // Retirement can precede the final bytes from inherited stderr. Only this
    // child's pipe owns artifact completion, independently of backend disposal.
    const closeStderrArtifact = () => { void stderrAppender?.close().catch(() => {}); };
    if (spawnedProcess.stderr.closed) closeStderrArtifact();
    else spawnedProcess.stderr.once('close', closeStderrArtifact);

	    // Handle stderr output via transport handler
	    spawnedProcess.stderr.on('data', (data: Buffer) => {
	      const text = data.toString();
	      if (!text.trim()) return;

	      stderrAppender?.append(text);
      if (this.process !== spawnedProcess || this.disposed) return;

	      // Build context for transport handler
	      const activeToolCallIds = this.activeToolCallIds();
	      const hasActiveInvestigation = this.transport.isInvestigationTool
	        ? Array.from(activeToolCallIds).some(id => this.transport.isInvestigationTool!(id))
	        : false;

      const context: StderrContext = {
        activeToolCalls: activeToolCallIds,
        hasActiveInvestigation,
      };

      const stderrResult = this.transport.handleStderr?.(text, context) ?? null;
      const diagnostic = stderrResult?.suppress ? null : this.summarizeStderrForLogs(text);
      const stderrSummary = diagnostic?.summary;
      if (stderrSummary) {
        this.recordStderrDiagnostic(stderrSummary, diagnostic.lastErrorLine);
        logger.debug(
          hasActiveInvestigation
            ? `[AcpBackend] 🔍 Agent stderr (during investigation): ${stderrSummary}`
            : `[AcpBackend] Agent stderr: ${stderrSummary}`,
        );
      }

      // Let transport handler process stderr and optionally emit messages
      if (stderrResult?.message) {
        this.emit(stderrResult.message);
        // If the transport surfaces a fatal error via a status message, record it as the response
        // completion error. This must not depend on `waitingForResponse` because idle/cancel signals
        // can race with stderr delivery (especially under parallel load).
        if (stderrResult.message.type === 'status' && stderrResult.message.status === 'error') {
          const detail =
            typeof stderrResult.message.detail === 'string' && stderrResult.message.detail.trim()
              ? stderrResult.message.detail
              : 'ACP transport reported an error';
          this.failPendingResponseWait(new Error(detail));
        }
      }
    });

    // Create Web Streams from Node streams
    const streams = nodeToWebStreams(
      spawnedProcess.stdin,
      spawnedProcess.stdout,
      rawIoCapture.bytesDirectory,
    );
    const writable = streams.writable;
    const readable = streams.readable;

    if (this.options.stdinPreamble !== undefined && !this.adoptingHeldAgent) {
      // The existing bridge already observes stdin errors. Write directly so
      // selected launch material never enters its ACP raw-IO capture, and join
      // the write before installing the peer that can send initialize.
      await new Promise<void>((resolve, reject) => {
        if (!this.process?.stdin) return reject(new Error('Failed to create stdio pipes'));
        this.process.stdin.write(this.options.stdinPreamble!, error => error ? reject(error) : resolve());
      });
    }

    const transport = this.transport;

    const droppedStdoutCapture = (() => {
      const baseDir = rawIoCapture.droppedOutputDirectory;
      if (!baseDir) return null;

      const maxBytesRaw = (sessionProcessEnvironment().HAPPIER_ACP_CAPTURE_DROPPED_MAX_BYTES ?? '').toString().trim();
      const maxBytes = (() => {
        const n = Number(maxBytesRaw);
        return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 2_000_000;
      })();

      try {
        const stream = createWriteStream(join(baseDir, 'acp.stdout.dropped.jsonl'), { flags: 'a' });
        let written = 0;
        stream.on('error', (error) => {
          logger.debug('[AcpBackend] Ignoring dropped-stdout capture stream error', error);
        });
        return {
          write: (entry: DroppedStdoutLine) => {
            if (written >= maxBytes) return;
            const payload = JSON.stringify({ ts: Date.now(), ...entry });
            const next = payload + '\n';
            written += Buffer.byteLength(next, 'utf8');
            try {
              stream.write(next);
            } catch {
              // ignore capture failures
            }
          },
          close: () => {
            try {
              stream.end();
            } catch {
              // ignore
            }
          },
        } as const;
      } catch (error) {
        logger.debug('[AcpBackend] Failed to set up dropped-stdout capture', error);
        return null;
      }
    })();

    const maxMultilineBytesRaw = (sessionProcessEnvironment().HAPPIER_ACP_MULTILINE_JSON_MAX_BYTES ?? '').toString().trim();
    const maxMultilineBytes = (() => {
      const n = Number(maxMultilineBytesRaw);
      return Number.isFinite(n) && n > 0 ? Math.trunc(n) : undefined;
    })();

    let filteredCount = 0;
    const filteredReadable = createAcpFilteredStdoutReadable({
      readable,
      transport,
      onDroppedLine: (entry) => {
        filteredCount++;
        droppedStdoutCapture?.write(entry);

        // Some ACP agents incorrectly emit error output to stdout (instead of stderr), which gets
        // filtered out as non-JSON and can otherwise leave the UI "stuck" with no visible failure.
        // Best-effort: classify error-like dropped stdout lines during an in-flight prompt turn and
        // surface them as status:error + a rejected waitForResponseComplete().
        if (this.waitingForResponse && !this.responseCompletionError && entry.reason === 'transport_filter_null') {
          const raw = entry.line;
          const trimmed = raw.trim();
          if (trimmed) {
            const context: StderrContext = {
              activeToolCalls: this.activeToolCallIds(),
              hasActiveInvestigation: this.transport.isInvestigationTool
                ? Array.from(this.activeToolCallIds()).some((id) => this.transport.isInvestigationTool!(id))
                : false,
            };

            const transportResult = this.transport.handleStderr?.(raw, context);
            const transportMessage = transportResult?.message ?? null;
            if (transportMessage) {
              this.emit(transportMessage);
              if (transportMessage.type === 'status' && transportMessage.status === 'error') {
                const detailRaw =
                  typeof transportMessage.detail === 'string' && transportMessage.detail.trim()
                    ? transportMessage.detail
                    : trimmed;
                const detail = redactBugReportSensitiveText(detailRaw);
                this.failPendingResponseWait(new Error(detail));
              }
              return;
            }

            const analysisText = trimmed.length > 5000 ? trimmed.slice(0, 5000) : trimmed;
            const lower = analysisText.toLowerCase();
            const outputFailure = classifyProviderOutputFailure(analysisText);
            const looksLikeError =
              lower.startsWith('error:') ||
              lower.includes('error:') ||
              lower.includes('exception') ||
              lower.includes('traceback') ||
              lower.includes('invalid_request') ||
              lower.includes('invalid request') ||
              lower.includes('forbidden') ||
              lower.includes('permission denied') ||
              outputFailure.authenticationError ||
              outputFailure.providerStatusFailure ||
              (lower.includes('exceeds') && lower.includes('bytes') && trimmed.includes('>'));
            if (!looksLikeError) return;

            const redacted = redactBugReportSensitiveText(trimmed);
            const detail = redacted.length > 500 ? `${redacted.slice(0, 500)}…` : redacted;
            this.emit({ type: 'status', status: 'error', detail });
            this.failPendingResponseWait(new Error(detail));
          }
        }
      },
      onDone: () => {
        if (filteredCount > 0) {
          logger.debug(
            `[AcpBackend] Filtered out ${filteredCount} non-JSON/malformed lines from ${transport.agentName} stdout`,
          );
        }
        droppedStdoutCapture?.close();
      },
      maxMultilineBytes,
      ...(transcriptHolder ? { acceptDiscardedRange: range => transcriptHolder.acceptTranscriptRange(range) } : {}),
    });

    // Attribute notifications by wire order before SDK callbacks and journal settlement can yield.
    let foregroundPrompt: { id: string | number; generation: number; responded: boolean } | undefined;
    const ndJsonStream = createAcpNdJsonStream(writable, filteredReadable, {
      ...rawIoCapture,
      onMessageWriting: (message) => {
        if (!this.providerTurns?.foregroundUpdatesEndAtPromptResponse()
          || this.dispatchedPromptTurnGeneration !== this.turnGeneration
          || foregroundPrompt?.generation === this.turnGeneration) return;
        const frame = asRecord(message);
        if (frame?.method !== 'session/prompt' || asRecord(frame.params)?.sessionId !== this.acpSessionId
          || (typeof frame.id !== 'string' && typeof frame.id !== 'number')) return;
        foregroundPrompt = { id: frame.id, generation: this.turnGeneration, responded: false };
      },
      onMessageReading: (message) => {
        if (!foregroundPrompt || foregroundPrompt.generation !== this.turnGeneration) return;
        const frame = asRecord(message);
        if (!frame) return;
        if (frame.id === foregroundPrompt.id && !('method' in frame) && ('result' in frame || 'error' in frame)) {
          foregroundPrompt.responded = true;
        }
        if (!foregroundPrompt.responded || !this.providerTurns?.foregroundUpdatesEndAtPromptResponse()
          || this.replayCapture || frame.method !== 'session/update') return;
        const notification = asRecord(frame.params);
        if (notification?.sessionId === this.acpSessionId && isPromptTurnSessionUpdate(notification.update)) {
          journalOwnedNotifications.add(notification);
        }
      },
      onMessageWritten: (message) => {
        this.observeAcpTransportMessageWritten(message);
      },
      ...(transcriptHolder ? { onHolderRecord: (message, range) => {
        if ('method' in message && message.method === 'session/update') {
          bindHolderReplayRecord(range, {
            adopted: transcriptHolder.adoptedMeta !== null,
            acceptRange: value => transcriptHolder.acceptTranscriptRange(value),
          });
        } else if ('method' in message) {
          transcriptHolder.acceptTranscriptRange(range);
        }
      } } : {}),
      sessionHolderAdoption: (deliver, settleInOrder) => createSessionHolderAdoption({
        child: spawnedProcess, handshake: ACP_SESSION_HOLDER_HANDSHAKE, deliver, settleInOrder,
        ...(transcriptHolder ? {
          acceptResponse: (range, afterTerminalTurn) => transcriptHolder.acceptTranscriptResponse(range, afterTerminalTurn),
        } : {}),
      }),
    });
    this.sessionHolderAdoption = ndJsonStream.sessionHolderAdoption;
    stream = ndJsonStream;
      }

    const providerClientHandlers = createAcpClientHandlers({
      onSessionUpdate: (notification) => {
        const record = getHolderReplayRecord(notification);
        if (journalOwnedNotifications.has(notification)) {
          record?.finishDispatch();
          return;
        }
        if (!record) return this.handleSessionUpdate(notification);
        const dispatch = this.handleSessionUpdate(notification).then(() => record.finishDispatch());
        pendingHolderDispatch.add(dispatch);
        const retire = () => { pendingHolderDispatch.delete(dispatch); };
        void dispatch.then(retire, retire);
        return dispatch;
      },
      transport: this.transport,
      emit: (message) => this.emit(message),
      permissionHandler: this.options.permissionHandler,
      executionRun: this.options.executionRun,
      resolveToolNameAwaitable: this.options.resolveToolNameAwaitable,
      createHandlerContext: () => this.createHandlerContext(),
      getToolNameContext: () => ({
        recentPromptHadChangeTitle: this.recentPromptHadChangeTitle,
        toolCallCountSincePrompt: this.toolCallCountSincePrompt,
      }),
      getActiveSessionId: () => this.acpSessionId,
      beforePermissionRequest: async (sessionId, toolCallId) => {
        if (sessionId === this.acpSessionId) await this.providerTurns?.catchUp(toolCallId);
      },
      capturePermissionRequest: (sessionId, toolCallId) => {
        const turnGeneration = this.turnGeneration;
        const acpSessionId = this.acpSessionId;
        const scope = this.transport.getPermissionRequestScope?.() ?? 'turn';
        const child = acpSessionId !== null && sessionId !== acpSessionId && this.options.hasDistinctChildSessions
          ? this.toolCalls.readRunningNativeChild(sessionId) : null;
        const admitted = (sessionId === acpSessionId || child !== null) && !this.disposed
          && (scope === 'turn'
            ? this.waitingForResponse && !this.isCurrentTurnGenerationClosed()
            : this.options.permissionHandler !== undefined);
        const ownsTurn = () => turnGeneration === this.turnGeneration
          && this.waitingForResponse && !this.isCurrentTurnGenerationClosed();
        const outlivedItsTurn = () => acpSessionId === this.acpSessionId && this.permissionsRetainedPastTurn.has(toolCallId);
        const isCurrent = () => admitted && acpSessionId === this.acpSessionId && !this.disposed
          && (!child || this.toolCalls.readRunningNativeChild(sessionId)?.turnId === child.turnId)
          && (scope === 'session' || ownsTurn() || outlivedItsTurn());
        return {
          scope,
          isCurrent,
          ...(admitted && this.requiresExplicitApprovalForUnattributedWork() ? { requireExplicitApproval: true as const } : {}),
          cancel: async (failure) => {
            if (child || scope !== 'turn' || !isCurrent() || !ownsTurn()) return;
            // Check ownership before atomically failing and cancelling this exact prompt.
            if (failure) this.failPendingResponseWait(failure);
            await this.cancel(sessionId);
          },
        };
      },
      emitPermissionResponse: async (requestId, approved) => {
        logger.debug(`[AcpBackend] Permission response event (UI only): ${requestId} = ${approved}`);
        this.emit({ type: 'permission-response', id: requestId, approved });
      },
      clearTrackedToolCall: (toolCallId, reason) => this.clearTrackedToolCall(toolCallId, reason),
      incrementToolCallCountSincePrompt: () => {
        this.toolCallCountSincePrompt++;
      },
      toolCalls: this.toolCalls,
      lastSelectedPermissionOptionIdByToolCallId: this.lastSelectedPermissionOptionIdByToolCallId,
      trackUnansweredPermission: (toolCallId) => {
        const controller = new AbortController();
        this.unansweredPermissionWithdrawals.set(toolCallId, controller);
        return {
          signal: controller.signal,
          release: () => {
            if (this.unansweredPermissionWithdrawals.get(toolCallId) !== controller) return;
            this.unansweredPermissionWithdrawals.delete(toolCallId);
            this.permissionsRetainedPastTurn.delete(toolCallId);
          },
        };
      },
    });
    const answerElicitation = providerClientHandlers.createElicitation;
    const clientHandlers: typeof providerClientHandlers = {
      ...providerClientHandlers,
      // A running prompt waiting on these answers cannot take a steer; hold steering until it moves on.
      requestPermission: (request) => this.answerProviderInputRequest(
        async () => await providerClientHandlers.requestPermission(request),
      ),
      ...(answerElicitation
        ? { createElicitation: (request) => this.answerProviderInputRequest(async () => await answerElicitation(request)) }
        : {}),
    };

    const fsEnabled = this.options.fsEnabled ?? isAcpFsEnabled();
    const beforeWorkspaceRequest = async (sessionId: string) => {
      if (sessionId !== this.acpSessionId) throw new Error('ACP workspace session mismatch');
      await this.providerTurns?.catchUp();
      if (this.options.providerTurnSource) {
        const generation = this.turnGeneration;
        const assertCurrent = () => {
          if (sessionId !== this.acpSessionId || this.disposed || this.sessionCancellation
            || generation !== this.turnGeneration || !this.waitingForResponse || this.isCurrentTurnGenerationClosed()) {
            throw new Error('ACP workspace request has no active provider turn');
          }
        };
        assertCurrent();
        return { assertCurrent, ...(this.requiresExplicitApprovalForUnattributedWork()
          ? { requireExplicitApproval: true as const } : {}) };
      }
      return undefined;
    };
    if (fsEnabled) {
      Object.assign(
        clientHandlers,
        createAcpClientFsMethods({
          cwd: this.options.cwd,
          permissionHandler: this.options.permissionHandler,
          beforeRequest: beforeWorkspaceRequest,
        })
      );
    }

    const workspaceSource = currentWorkspaceSource();
    const workspaceTerminal = workspaceSource.kind === 'target' && workspaceSource.rootPath && this.options.permissionHandler
      ? createAcpWorkspaceTerminal({
          source: workspaceSource, rootPath: workspaceSource.rootPath, permissionHandler: this.options.permissionHandler,
          beforeRequest: beforeWorkspaceRequest,
          onCleanupFailure: error => logger.warnLocalFile('[AcpBackend] Failed to stop workspace terminal', error),
        })
      : undefined;
    this.workspaceTerminal = workspaceTerminal;
    this.connection = createAcpClientConnection({
      name: 'happier-cli',
      isAuthenticationSetupFailure: this.options.isAuthenticationSetupFailure,
      ...(this.options.projectTerminalEvidence ? { projectTerminalEvidence: this.options.projectTerminalEvidence } : {}),
      transport: stream,
      handlers: workspaceTerminal ? { ...clientHandlers, terminal: workspaceTerminal.handlers } : clientHandlers,
      ...(this.options.extensions ? { extensions: this.options.extensions } : {}),
      createExtensionContext: (method, signal, requestId) => {
        return this.options.createExtensionContext?.(method, signal, requestId) ?? { method, signal };
      },
    });
    if (workspaceTerminal) {
      void this.connection.closed.then(async () => {
        if (this.workspaceTerminal === workspaceTerminal) this.workspaceTerminal = undefined;
        await workspaceTerminal.dispose();
      });
    }
    if (waitForHolderOutput) {
      void this.connection.closed.then(async () => {
        await Promise.allSettled(pendingHolderDispatch);
        waitForHolderOutput = false;
        settleHeldProcessExit?.();
      });
    }
    if (networkTransport) {
      const connection = this.connection;
      void connection.closed.then(() => {
        if (this.disposed || this.connection !== connection) return;
        const detail = 'ACP network connection closed';
        this.failPendingResponseWait(new Error(detail));
        this.emit({ type: 'status', status: 'error', detail });
        this.options.onConnectionLost?.({ detail });
      });
    }

    // Initialize the connection with timeout and retry
    const initRequest = buildInitializeRequest({
      clientName: 'happier-cli',
      clientVersion: packageJson.version,
      fsEnabled,
      terminalEnabled: workspaceTerminal !== undefined,
      elicitationEnabled: typeof this.options.permissionHandler?.handleElicitation === 'function',
      nativeChildCapabilities: this.options.nativeChildCapabilities,
      ...(typeof this.options.parameterizedModelPicker === 'boolean'
        ? { parameterizedModelPicker: this.options.parameterizedModelPicker }
        : {}),
    });

    // Some ACP agents (notably Gemini CLI) can swallow early stdin before their ACP
    // stdio bridge is ready. Waiting briefly avoids poisoning the channel.
    const initDelay = (() => {
      const raw = this.transport.getInitDelayMs?.();
      return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
    })();
    if (initDelay > 0) {
      logger.debug(`[AcpBackend] Waiting ${initDelay}ms before initialize (${this.transport.agentName})...`);
      await delay(initDelay);
    }

    const initTimeout = this.transport.getInitTimeout();
    logger.debug(`[AcpBackend] Initializing connection (timeout: ${initTimeout}ms)...`);

    const initResponse = await withRetry(
      async () => {
        let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
        try {
          const result = await Promise.race([
            this.connection!.peer.initialize(initRequest).then((res) => {
              if (timeoutHandle) {
                clearTimeout(timeoutHandle);
                timeoutHandle = null;
              }
              return res;
            }),
            new Promise<never>((_, reject) => {
              timeoutHandle = setTimeout(() => {
                reject(this.createStartupTimeoutError('Initialize', initTimeout));
              }, initTimeout);
            }),
          ]);
          return result;
        } finally {
          if (timeoutHandle) {
            clearTimeout(timeoutHandle);
          }
        }
      },
      {
        operationName: 'Initialize',
        maxAttempts: RETRY_CONFIG.maxAttempts,
        baseDelayMs: RETRY_CONFIG.baseDelayMs,
        maxDelayMs: RETRY_CONFIG.maxDelayMs,
      }
    );

    logger.debug(`[AcpBackend] Initialize completed`);

    const agentInfo = asRecord((initResponse as InitializeResponse).agentInfo);
    this.negotiatedAgentVersion = typeof agentInfo?.version === 'string' ? agentInfo.version : undefined;
    const agentCapabilities = asRecord((initResponse as InitializeResponse).agentCapabilities);
    // The SDK response came from JSON-RPC; keep opaque extension leaves for plugin codecs.
    this.agentCapabilities = agentCapabilities as JsonValue;
    this.agentInitializationMetadata = asRecord(asRecord(initResponse)?._meta) as JsonValue;
    const promptCapabilities = asRecord(agentCapabilities?.promptCapabilities);
    const sessionCapabilities = asRecord(agentCapabilities?.sessionCapabilities);
    this.acceptsImageInput = promptCapabilities?.image === true;
    this.negotiatedSessionCapabilities = Object.freeze({
      loadSession: agentCapabilities?.loadSession === true,
      resumeSession: asRecord(sessionCapabilities?.resume) !== null,
      listSessions: asRecord(sessionCapabilities?.list) !== null,
      forkSession: asRecord(sessionCapabilities?.fork) !== null,
      closeSession: asRecord(sessionCapabilities?.close) !== null,
      deleteSession: asRecord(sessionCapabilities?.delete) !== null,
    });

    const advertisedMethodIds = readAdvertisedAuthMethodIds(initResponse);
    const staticAuthMethodId = typeof this.options.authMethodId === 'string'
      ? this.options.authMethodId.trim()
      : '';
    const selectedAuth = this.options.authSelector
      ? await this.options.authSelector(Object.freeze({
          advertisedMethodIds,
          initializeMetadata: readBoundedInitializeMetadata(initResponse),
          agentVersion: this.negotiatedAgentVersion ?? null,
        }))
      : staticAuthMethodId
        ? { methodId: staticAuthMethodId, ...(this.options.authMeta ? { metadata: this.options.authMeta } : {}) }
        : null;
    if (selectedAuth) {
      const authentication = validateAuthenticationSelection(selectedAuth, advertisedMethodIds);

      logger.debug(`[AcpBackend] Authenticating with methodId=${authentication.methodId}...`);
      await withRetry(
        async () => {
          let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
          try {
            const result = await Promise.race([
              this.connection!.peer.authenticate({
                methodId: authentication.methodId,
                ...(authentication.metadata ? { _meta: authentication.metadata } : {}),
              }).then((res) => {
                if (timeoutHandle) {
                  clearTimeout(timeoutHandle);
                  timeoutHandle = null;
                }
                return res;
              }),
              new Promise<never>((_, reject) => {
                timeoutHandle = setTimeout(() => {
                  reject(this.createStartupTimeoutError('Authenticate', initTimeout));
                }, initTimeout);
              }),
            ]);
            return result;
          } finally {
            if (timeoutHandle) {
              clearTimeout(timeoutHandle);
            }
          }
        },
        {
          operationName: 'Authenticate',
          maxAttempts: RETRY_CONFIG.maxAttempts,
          baseDelayMs: RETRY_CONFIG.baseDelayMs,
          maxDelayMs: RETRY_CONFIG.maxDelayMs,
        },
      );
      logger.debug(`[AcpBackend] Authenticate completed`);
    }

    return { initTimeout };
  } catch (error) {
    logger.debug(
      '[AcpBackend] Initialization failed; cleaning up process/connection',
      createAcpRequestFailureLogRecord({ operation: 'Initialize', error }),
    );
    // A native write can report the closed pipe before the ACP peer aborts.
    // Preserve explicit RPC/auth refusals and cancellation.
    const failure = this.projectStartupTransportFailure(error);
    await this.cleanupInitializedProcessConnection({ graceMs: 250 });
    throw failure;
  }
}

  /** Return a native session only after required mode and journal ownership are established; tear down partial startup on failure. */
  async startSession(): Promise<StartSessionResult> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }

    this.emit({ type: 'status', status: 'starting' });
    // Reset per-session caches
    this.lastSelectedPermissionOptionIdByToolCallId.clear();
    this.toolCalls.reset();

    try {
      const { initTimeout } = await this.createConnectionAndInitialize({ operationId: randomUUID() });

      // `session/new` may have created provider state as soon as the request is emitted. A
      // timeout, disconnect, or transport failure is therefore ambiguous and must not trigger
      // another request on this connection. The existing catch path cleans up the ambiguous
      // connection/process before a caller may explicitly choose a fresh start attempt.
      const pickerMetadata = buildAcpModelPickerMetadata(this.options.parameterizedModelPicker);
      const newSessionRequest: NewSessionRequest = {
        cwd: this.options.cwd,
        mcpServers: this.buildAcpMcpServersForSessionRequest(),
        ...(pickerMetadata ? { _meta: pickerMetadata } : {}),
      };

      logger.debug(`[AcpBackend] Creating new session...`);

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      const sessionResponse = await recoverMcpSessionStart({
        operation: 'NewSession',
        mcpServers: newSessionRequest.mcpServers,
        continued: notice => this.emit({ type: 'event', name: 'mcp_start_recovered', payload: notice }),
        start: mcpServers => Promise.race([
          this.connection!.peer.newSession({ ...newSessionRequest, mcpServers }).then((res) => {
            if (timeoutHandle) {
              clearTimeout(timeoutHandle);
              timeoutHandle = null;
            }
            return res;
          }),
          new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => {
              reject(this.createStartupTimeoutError('New session', initTimeout));
            }, initTimeout);
          }),
        ]).finally(() => {
          if (timeoutHandle) clearTimeout(timeoutHandle);
        }),
      });
      const sessionId = readNonBlankOpaqueIdentifier(sessionResponse.sessionId);
      if (!sessionId) {
        throw new Error('New session response did not include a session id');
      }
      this.acpSessionId = sessionId;
      this.sessionHolderAdoption?.release();
      logger.debug(`[AcpBackend] Session created: ${sessionId}`);

      const initialSessionResponse = await this.applyInitialSessionMode(sessionResponse,
        this.options.configuredOmittedSessionModeId ?? this.options.sessionModesWhenOmitted?.buildModeId);
      this.seedSessionModesFromSessionResponse(initialSessionResponse);
      await this.seedSessionModelsFromSessionResponse(initialSessionResponse);
      this.seedSessionConfigOptionsFromSessionResponse(initialSessionResponse);
      await this.providerTurns?.start();

      this.emitIdleStatus();

      return { sessionId };

    } catch (error) {
      // Log to file only, not console
      logger.debug(
        '[AcpBackend] Error starting session:',
        createAcpRequestFailureLogRecord({ operation: 'StartSession', error }),
      );
      const failure = this.projectStartupTransportFailure(error);
      this.emit({ 
        type: 'status', 
        status: 'error', 
        detail: error instanceof Error ? error.message : String(error) 
      });
      await this.cleanupInitializedProcessConnection({ graceMs: 250 });
      throw failure;
    }
  }

  /** Resume the requested native session with required mode and source ownership; never substitute a new session. */
  async loadSession(sessionId: SessionId): Promise<StartSessionResult> {
    return await this.openLoadedSession(sessionId);
  }

  private async openLoadedSession(sessionId: SessionId, replay?: AcpReplayCapture): Promise<StartSessionResult> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }

    const normalized = readNonBlankOpaqueIdentifier(sessionId) ?? '';
    if (!normalized) {
      throw new Error('Session ID is required');
    }

    this.emit({ type: 'status', status: 'starting' });
    // Reset per-session caches
    this.lastSelectedPermissionOptionIdByToolCallId.clear();
    this.toolCalls.reset();

    try {
      const { initTimeout } = await this.createConnectionAndInitialize({ operationId: randomUUID() });
      const sessionResponse = await this.loadSessionOnCurrentConnection(normalized, initTimeout, undefined, replay);

      const retainedMode = this.acpSessionId === normalized ? this.sessionModeState?.currentModeId : undefined;
      this.acpSessionId = normalized;
      logger.debug(`[AcpBackend] Session loaded: ${normalized}`);

      const initialSessionResponse = this.isDrainingExitedHolder()
        ? sessionResponse
        : await this.applyInitialSessionMode(sessionResponse, retainedMode ?? this.options.configuredOmittedSessionModeId);
      this.seedSessionModesFromSessionResponse(initialSessionResponse);
      await this.seedSessionModelsFromSessionResponse(initialSessionResponse);
      this.seedSessionConfigOptionsFromSessionResponse(initialSessionResponse);
      await this.providerTurns?.start();

      if (this.resumeHeldPrompt()) {
        // The held output belongs to the resumed turn: it flows once the Session
        // runtime opened that turn (`releaseResumedHeldOutput`), never before it.
        return { sessionId: normalized };
      }
      this.emitIdleStatus();
      // The backend knows its Session again: the Agent's held output may flow.
      this.sessionHolderAdoption?.release();
      return { sessionId: normalized };
    } catch (error) {
      logger.debug(
        '[AcpBackend] Error loading session:',
        createAcpRequestFailureLogRecord({ operation: 'LoadSession', error }),
      );
      const failure = this.projectStartupTransportFailure(error);
      this.emit({
        type: 'status',
        status: 'error',
        detail: error instanceof Error ? error.message : String(error)
      });
      await this.cleanupInitializedProcessConnection({ graceMs: 250 });
      throw failure;
    }
  }

  async loadSessionWithReplayCapture(
    sessionId: SessionId,
    options?: Readonly<{ kind: 'detached'; cwd?: string; metadata?: LoadSessionRequest['_meta'] }>,
  ): Promise<StartSessionResult & { replay: AcpReplayEvent[] }> {
    const capture = new AcpReplayCapture();
    if (options?.kind === 'detached') {
      if (this.disposed || this.acpSessionId) {
        throw new Error('Detached ACP replay requires a connection without an active session');
      }
      const selected = readNonBlankOpaqueIdentifier(sessionId);
      if (!selected) throw new Error('Session ID is required');
      const { initTimeout } = this.connection
        ? { initTimeout: this.transport.getInitTimeout() }
        : await this.createConnectionAndInitialize({ operationId: randomUUID() });
      await this.loadSessionOnCurrentConnection(selected, initTimeout, {
        method: 'load',
        cwd: options.cwd,
        metadata: options.metadata,
      }, capture);
      return { sessionId: selected, replay: capture.finalize() };
    }
    const result = await this.openLoadedSession(sessionId, capture);
    return { ...result, replay: capture.finalize() };
  }

  /**
   * Fork an existing session using ACP session/fork (UNSTABLE).
   *
   * This is only available when the agent advertises session.fork; callers should
   * treat failures as "not supported" and fall back to other mechanisms.
   */
  async forkSession(params: Readonly<{
    sessionId: SessionId;
    cwd?: string;
    metadata?: ForkSessionRequest['_meta'];
    projectRefusal?: (error: RequestError) => Error | null;
  }>): Promise<StartSessionResult> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }

    const normalized = readNonBlankOpaqueIdentifier(params.sessionId) ?? '';
    if (!normalized) {
      throw new Error('Session ID is required');
    }

    this.emit({ type: 'status', status: 'starting' });

    try {
      if (!this.connection) {
        await this.createConnectionAndInitialize({ operationId: randomUUID() });
      }
      const connection = this.connection;
      if (!connection?.peer) {
        const error = new Error(`${this.transport.agentName} does not support ACP session/fork`);
        throw Object.assign(error, {
            failureCause: { ...readNativeStartupFailureDetail(error),
              ...projectSessionRuntimeFailureCause(error, 'thread_open', 'agent.launch') },
          });
      }
      // The handshake is the runtime authority here exactly as it is for
      // `session/load`. Discovering non-support from a `-32601` reply means the
      // request already went out, and an Agent that answers `session/fork` with
      // any other error — or implements it without advertising
      // `sessionCapabilities.fork` — would be forked on an unnegotiated method.
      if (!this.negotiatedSessionCapabilities.forkSession) {
        throw new PluginError({
          code: 'agent_session_fork_unavailable',
          message: `${this.transport.agentName} did not negotiate ACP session/fork support during initialize`,
          effectAttempted: false,
        });
      }

      const request: ForkSessionRequest = {
        sessionId: normalized,
        cwd: typeof params.cwd === 'string' && params.cwd.trim().length > 0 ? params.cwd.trim() : this.options.cwd,
        mcpServers: this.buildAcpMcpServersForSessionRequest(),
      };

      if (params.metadata) request._meta = params.metadata;
      const response = await connection.peer.forkSession(request, params.projectRefusal).catch((error) => {
        if (error instanceof RequestError && error.code === -32601) {
          throw Object.assign(new Error(`${this.transport.agentName} does not support ACP session/fork`, { cause: error }), {
            failureCause: { ...readNativeStartupFailureDetail(error),
              ...projectSessionRuntimeFailureCause(error, 'thread_open', 'agent.launch') },
          });
        }
        throw error;
      });
      const forkedSessionId = requireForkedSessionId(response?.sessionId, normalized);

      this.acpSessionId = forkedSessionId;
      this.sessionHolderAdoption?.release();
      const initialSessionResponse = await this.applyInitialSessionMode(response);
      this.seedSessionModesFromSessionResponse(initialSessionResponse);
      await this.seedSessionModelsFromSessionResponse(initialSessionResponse);
      this.seedSessionConfigOptionsFromSessionResponse(initialSessionResponse);
      await this.providerTurns?.start();
      this.emitIdleStatus();

      return { sessionId: forkedSessionId };
    } catch (error) {
      logger.debug(
        '[AcpBackend] Error forking session:',
        createAcpRequestFailureLogRecord({ operation: 'ForkSession', error }),
      );
      const failure = this.projectStartupTransportFailure(error);
      this.emit({
        type: 'status',
        status: 'error',
        detail: error instanceof Error ? error.message : String(error),
      });
      await this.cleanupInitializedProcessConnection({ graceMs: 250 });
      throw failure;
    }
  }

  /**
   * ACP `cwd` is a listing filter, not an identity. Omitting it defaults to this
   * backend's own workspace; an explicit `null` asks the Agent for every session
   * it owns, which is the only truthful request when the caller has no workspace.
   */
  async listSessions(
    params: Readonly<{ cwd?: string | null; cursor?: string; metadata?: ListSessionsRequest['_meta'] }> = {},
  ): Promise<ListSessionsResponse> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }
    if (!this.connection) {
      await this.createConnectionAndInitialize({ operationId: randomUUID() });
    }
    const peer = this.connection?.peer;
    if (!peer) {
      throw new Error(`${this.transport.agentName} does not support ACP session/list`);
    }
    if (!this.negotiatedSessionCapabilities.listSessions) {
      throw new Error(
        `${this.transport.agentName} did not negotiate ACP session/list support during initialize`,
      );
    }
    const cwd = params.cwd === undefined ? this.options.cwd : params.cwd;
    const request: ListSessionsRequest = {
      ...(cwd === null ? {} : { cwd }),
      ...(params.cursor === undefined ? {} : { cursor: params.cursor }),
      ...(params.metadata === undefined ? {} : { _meta: params.metadata }),
    };
    const response = await peer.listSessions(request);
    // `cwd` is a filter the Agent may ignore (agy 1.5.25 answers every session of every folder,
    // without a cursor), so a session that reports another folder is dropped here. One that reports
    // no folder is kept: the Agent did not say it belongs elsewhere. Folders are compared physically
    // (symlinks, home, separators, Windows case), so one folder named two ways is kept.
    const requestedFolder = typeof cwd === 'string' ? await resolvePhysicalFolderIdentity(cwd) : null;
    if (!requestedFolder || !Array.isArray(response?.sessions)) return response;
    const listedFolders = new Map<string, Promise<string | null>>();
    const kept = await Promise.all(response.sessions.map(async (session) => {
      const listedCwd = typeof session?.cwd === 'string' && session.cwd.trim() ? session.cwd : null;
      if (!listedCwd) return true;
      let identity = listedFolders.get(listedCwd);
      if (!identity) {
        identity = resolvePhysicalFolderIdentity(listedCwd);
        listedFolders.set(listedCwd, identity);
      }
      return await identity === requestedFolder;
    }));
    return { ...response, sessions: response.sessions.filter((_session, index) => kept[index]) };
  }

  /** The model the Agent gives a new conversation, or null when it offers none. ACP tells it only by opening one. */
  async readNewSessionModelId(): Promise<string | null> {
    const peer = this.connection?.peer;
    if (!peer) throw new Error('Session not started');
    const response = await peer.newSession({ cwd: this.options.cwd, mcpServers: [] });
    if (this.negotiatedSessionCapabilities.closeSession) {
      await peer.closeSession({ sessionId: response.sessionId }).catch((error: unknown) => {
        logger.debug('[AcpBackend] Closing the conversation opened for its model failed', error);
      });
    }
    const state = readSessionModelStateFromConfigOptions(response, this.options.modelConfigOptionId)
      ?? readSessionModelStateFromSessionResponse(response);
    return state?.availableModels.some(model => model.id === state.currentModelId) ? state.currentModelId : null;
  }

  async closeSession(sessionId: SessionId): Promise<void> {
    await this.runNegotiatedSessionLifecycleOperation('close', sessionId);
  }

  async deleteSession(sessionId: SessionId): Promise<void> {
    await this.runNegotiatedSessionLifecycleOperation('delete', sessionId);
  }

  private async runNegotiatedSessionLifecycleOperation(
    operation: 'close' | 'delete',
    sessionId: SessionId,
  ): Promise<void> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }
    const normalized = readNonBlankOpaqueIdentifier(sessionId);
    if (!normalized) {
      throw new Error('Session ID is required');
    }
    if (!this.connection) {
      await this.createConnectionAndInitialize({ operationId: randomUUID() });
    }
    const peer = this.connection?.peer;
    if (!peer) {
      throw new Error(`${this.transport.agentName} does not support ACP session/${operation}`);
    }
    const negotiated = operation === 'close'
      ? this.negotiatedSessionCapabilities.closeSession
      : this.negotiatedSessionCapabilities.deleteSession;
    if (!negotiated) {
      throw new Error(
        `${this.transport.agentName} did not negotiate ACP session/${operation} support during initialize`,
      );
    }
    if (operation === 'close') {
      await peer.closeSession({ sessionId: normalized });
    } else {
      await peer.deleteSession({ sessionId: normalized });
    }
  }

  async requestExtension<Response = unknown, Params = unknown>(
    method: string,
    params?: Params,
    options?: Readonly<{ signal?: AbortSignal; timeoutMs?: number }>,
  ): Promise<Response> {
    if (this.disposed || !this.connection) {
      await this.initializeForSessionOperation();
    }
    const peer = this.connection?.peer;
    if (!peer) {
      throw new Error(`${this.transport.agentName} does not support ACP extension requests`);
    }
    return await peer.requestExtension<Response, Params>(method, params, options);
  }

  async initializeForSessionOperation(): Promise<void> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }
    if (!this.connection) {
      await this.createConnectionAndInitialize({ operationId: randomUUID() });
    }
  }

  async resumeExtensionForkSource(source: Readonly<{ sessionId: SessionId; cwd: string }>): Promise<void> {
    // Prepare the peer's retained session without adopting or publishing it as
    // this runtime's child. The fork extension still owns the mutation.
    await this.loadSessionOnCurrentConnection(source.sessionId, this.transport.getInitTimeout(), {
      cwd: source.cwd,
      method: 'resume',
    });
  }

  async loadExtensionForkSession(params: Readonly<{
    sourceSessionId: SessionId;
    childSessionId: string | null;
    forkResponse: unknown;
    childSessionMethod?: 'load' | 'resume';
  }>): Promise<StartSessionResult> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }
    if (!this.connection) {
      throw new Error('ACP extension fork requires its initialized provider connection');
    }
    const childSessionId = requireForkedSessionId(params.childSessionId, params.sourceSessionId);
    this.lastSelectedPermissionOptionIdByToolCallId.clear();
    this.toolCalls.reset();

    try {
      const sessionResponse = await this.loadSessionOnCurrentConnection(
        childSessionId,
        this.transport.getInitTimeout(),
        params.childSessionMethod ? { method: params.childSessionMethod } : undefined,
      );
      this.acpSessionId = childSessionId;
      logger.debug(`[AcpBackend] Extension-forked session loaded: ${childSessionId}`);

      // Some extension contracts carry supplemental provider state, while the
      // standard session/load response is the authoritative active-session state.
      if (!this.restrictsSessionModes) this.seedSessionModesFromSessionResponse(params.forkResponse);
      await this.seedSessionModelsFromSessionResponse(params.forkResponse);
      this.seedSessionConfigOptionsFromSessionResponse(params.forkResponse);
      const initialSessionResponse = await this.applyInitialSessionMode(sessionResponse);
      this.seedSessionModesFromSessionResponse(initialSessionResponse);
      await this.seedSessionModelsFromSessionResponse(initialSessionResponse);
      this.seedSessionConfigOptionsFromSessionResponse(initialSessionResponse);
      await this.providerTurns?.start();

      this.emitIdleStatus();
      return { sessionId: childSessionId };
    } catch (error) {
      logger.debug('[AcpBackend] Error loading extension-forked session:', error);
      this.emit({
        type: 'status',
        status: 'error',
        detail: error instanceof Error ? error.message : String(error),
      });
      await this.cleanupInitializedProcessConnection({ graceMs: 250 });
      throw error;
    }
  }

  private async loadSessionOnCurrentConnection(
    sessionId: string,
    timeoutMs: number,
    open?: Readonly<{ cwd?: string; method: 'load' | 'resume'; metadata?: LoadSessionRequest['_meta'] }>,
    replay?: AcpReplayCapture,
  ): Promise<unknown> {
    const connection = this.connection;
    if (!connection?.peer) {
      throw new Error('ACP session/load requires an initialized provider connection');
    }
    // An adopted held Agent's open Session is answered from the stored handshake
    // (`ACP_SESSION_HOLDER_HANDSHAKE`): the Agent itself is never asked to load it.
    const reentersHeldSession = this.sessionHolderAdoption ? await this.sessionHolderAdoption.adopted : false;
    // Happier keeps its own transcript, so a provider that opts in reopens with `session/resume` (no
    // history replay) when the Agent advertises it, and with `session/load` while a caller captures the
    // replayed history. The Agent restores neither model nor mode here; the caller re-applies them.
    const resume = (open ? open.method === 'resume' : this.options.preferSessionResume === true)
      && this.negotiatedSessionCapabilities.resumeSession && !replay;
    if (open?.method === 'resume' && !resume) {
      throw new Error(`${this.transport.agentName} did not negotiate ACP session/resume support for native fork`);
    }
    if (!resume && !this.negotiatedSessionCapabilities.loadSession && !reentersHeldSession) {
      throw new Error(
        `${this.transport.agentName} did not negotiate ACP session/load support during initialize`,
      );
    }
    const request: LoadSessionRequest = {
      sessionId,
      cwd: open?.cwd ?? this.options.cwd,
      mcpServers: this.buildAcpMcpServersForSessionRequest(),
      ...(open?.metadata === undefined ? {} : { _meta: open.metadata }),
    };

    logger.debug(`[AcpBackend] ${resume ? 'Resuming' : 'Loading'} session: ${sessionId}`);

    // `session/load` (like `session/resume`) may have mutated provider session state as soon as the
    // request is emitted, exactly like `session/new`. A timeout, disconnect,
    // or transport failure is ambiguous and must not replay the load. Only a
    // definite named MCP startup rejection permits one changed request. Callers
    // tear the ambiguous connection/process down, and a refused resume never degrades
    // into `session/new`.
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    return await recoverMcpSessionStart({
      operation: 'LoadSession',
      mcpServers: request.mcpServers,
      continued: notice => this.emit({ type: 'event', name: 'mcp_start_recovered', payload: notice }),
      start: async mcpServers => {
        // Only a native session/load replays history. A held Agent answers from its stored handshake.
        if (replay && !reentersHeldSession) this.replayCapture = { sessionId, capture: replay };
        try {
          return await Promise.race([
            resume ? connection.peer.resumeSession({ ...request, mcpServers })
              : connection.peer.loadSession({ ...request, mcpServers }),
            new Promise<never>((_, reject) => {
              timeoutHandle = setTimeout(() => {
                reject(this.createStartupTimeoutError('Load session', timeoutMs));
              }, timeoutMs);
            }),
          ]);
        } finally {
          if (timeoutHandle) clearTimeout(timeoutHandle);
          this.replayCapture = null;
        }
      },
    });
  }

  /**
   * Create handler context for session update processing
   */
  private createHandlerContext(): HandlerContext {
    return {
      transport: this.transport,
      toolCalls: this.toolCalls,
      idleTimeout: this.idleTimeout,
      ...(!this.replayCapture && this.options.observePlan ? { observePlan: this.options.observePlan } : {}),
      recentPromptHadChangeTitle: this.recentPromptHadChangeTitle,
      toolCallCountSincePrompt: this.toolCallCountSincePrompt,
      emit: (msg) => this.emit(msg),
      emitIdleStatus: () => this.emitIdleStatus(),
      scheduleIdleStatusAfterToolCompletion: () => this.scheduleIdleStatusAfterToolCompletion(),
      clearIdleTimeout: () => {
        if (this.idleTimeout) {
          clearTimeout(this.idleTimeout);
          this.idleTimeout = null;
        }
      },
      setIdleTimeout: (callback, ms) => this.scheduleResponseIdleTimeout(callback, ms),
    };
  }

  /** Provider-owned records name the executed model; a failing reader only leaves usage without one. */
  private readProviderExecutedModelId(): string | null {
    try {
      return this.providerTurns?.readExecutedModelId() ?? null;
    } catch (error) {
      logger.debug('[AcpBackend] Provider executed-model read failed', error);
      return null;
    }
  }

  private activeToolCallIds(): Set<string> {
    return new Set(this.toolCalls.activeCalls().map((call) => call.toolCallId));
  }

  isRunningNativeChild(toolCallId: string): boolean {
    return this.toolCalls.readRunningNativeChild(toolCallId) !== null;
  }

  observeNativeChild(evidence: Readonly<{ parentSessionId: string; childSessionId: string } &
    ({ status: 'running'; label: string } | { status: 'completed' | 'failed' | 'cancelled' })>): void {
    if (this.disposed || evidence.parentSessionId !== this.acpSessionId
      || evidence.childSessionId === evidence.parentSessionId) return;
    const toolCallId = evidence.childSessionId;
    const child = this.toolCalls.readRunningNativeChild(toolCallId);
    if (evidence.status === 'running') {
      if (child || !this.waitingForResponse || this.isCurrentTurnGenerationClosed()) return;
      this.toolCalls.handleRawUpdate({ sessionUpdate: 'tool_call', toolCallId, status: 'in_progress',
        title: evidence.label, kind: 'SubAgent', rawInput: { description: evidence.label },
        toolMetadata: { nativeSubagent: { kind: 'launch' } } });
    } else if (child) {
      this.toolCalls.handleRawUpdate({ sessionUpdate: 'tool_call_update', toolCallId, status: evidence.status }, child.turnId);
    }
  }

  private readNativeChildUpdateContext(
    record: Record<string, unknown> | null,
    type: string | undefined,
    currentTurnClosed: boolean,
  ): AcpNativeChildUpdateContext | null {
    if (type !== 'tool_call' && type !== 'tool_call_update' && type !== 'agent_message_chunk' && type !== 'agent_thought_chunk') return null;
    const launchToolCallId = this.options.readNativeChildLaunchToolCallId?.(record) ?? null;
    const childId = launchToolCallId ?? (type === 'tool_call_update' && typeof record?.toolCallId === 'string' ? record.toolCallId : null);
    if (!childId) return null;
    const child = this.toolCalls.readRunningNativeChild(childId);
    if (!launchToolCallId && !child) return null;
    return {
      launchToolCallId,
      turnId: child?.turnId ?? null,
      retained: child !== null && (currentTurnClosed || child.fromPriorTurn),
    };
  }

  /** Normalize updates through shared publishers, excluding competing ACP prompt output while a journal continuation owns the turn. */
  private async handleSessionUpdate(params: SessionNotification, source: 'live' | 'provider' | 'released' = 'live'): Promise<void> {
    const replayCapture = this.replayCapture;
    if (replayCapture && params.sessionId !== replayCapture.sessionId) return;
    if (source === 'live' && !replayCapture && params.sessionId === this.acpSessionId && this.providerTurns) {
      const update = asRecord(params.update);
      if (update && await this.providerTurns.claimLiveUpdate(update)) return;
    }
    if (this.providerTurns?.isActive() && source !== 'provider' && isPromptTurnSessionUpdate(params.update)) return;
    const foreign = this.acpSessionId !== null && params.sessionId !== this.acpSessionId;
    const raw = asRecord(params) ?? {};
    let nativeChildUpdates: Map<unknown, AcpNativeChildUpdateContext> | undefined;
    const filteredNotification = (() => {
      if (replayCapture) return params;
      const currentTurnClosed = this.isCurrentTurnGenerationClosed();
      const dropClosedTurnUpdates = !this.waitingForResponse && currentTurnClosed;
      const needsTurnUpdateFiltering = dropClosedTurnUpdates || this.prePromptResponseUpdateGuard !== 'none'
        || this.dropPromptTurnUpdatesUntilPromptResponse;
      const backgroundReplyId = source === 'live' && !foreign && this.acpSessionId !== null
        ? this.options.readBackgroundReplyId?.(params) : null;
      if (!foreign && !needsTurnUpdateFiltering && !this.options.nativeChildCapabilities && !backgroundReplyId) return params;
      const distinctChild = foreign && this.options.hasDistinctChildSessions
        ? this.toolCalls.readRunningNativeChild(params.sessionId) : null;
      const sourceUpdates = raw.update !== undefined
        ? (Array.isArray(raw.update) ? raw.update : [raw.update])
        : (Array.isArray(raw.updates) ? raw.updates : []);
      if (sourceUpdates.length === 0) return params;

      const processable: unknown[] = [];
      for (const update of sourceUpdates) {
        const record = asRecord(update);
        const sessionUpdateType = typeof record?.sessionUpdate === 'string' ? record.sessionUpdate : undefined;
        if (foreign) {
          if (distinctChild && (sessionUpdateType === 'agent_message_chunk' || sessionUpdateType === 'agent_thought_chunk'
            || sessionUpdateType === 'tool_call' || sessionUpdateType === 'tool_call_update')) {
            (nativeChildUpdates ??= new Map()).set(update, {
              launchToolCallId: params.sessionId, turnId: distinctChild.turnId, distinctSession: true,
              retained: currentTurnClosed || distinctChild.fromPriorTurn,
            });
            processable.push(update);
          } else if (!distinctChild && !isPromptTurnSessionUpdate(update)) {
            processable.push(update);
          }
          continue;
        }
        const nativeChild = this.options.nativeChildCapabilities
          ? this.readNativeChildUpdateContext(record, sessionUpdateType, currentTurnClosed) : null;
        if (nativeChild) (nativeChildUpdates ??= new Map()).set(update, nativeChild);
        if (backgroundReplyId && !nativeChild && sessionUpdateType === 'agent_message_chunk') {
          const text = extractTextFromContentBlock(record?.content);
          if (text) {
            this.emit(carryHolderReplayRange(params, {
              type: 'model-output', textDelta: text, messageId: backgroundReplyId, sessionScoped: true,
            }));
            continue;
          }
        }
        if (nativeChild?.retained && needsTurnUpdateFiltering) {
          processable.push(update);
          continue;
        }
        if (!needsTurnUpdateFiltering) {
          if (backgroundReplyId) processable.push(update);
          continue;
        }
        const isRetainedClosedTurnToolUpdate =
          dropClosedTurnUpdates
          && sessionUpdateType === 'tool_call_update'
          && typeof record?.toolCallId === 'string'
          && this.toolCalls.hasRetainedCall(record.toolCallId);
        if (dropClosedTurnUpdates && isPromptTurnSessionUpdate(update) && !isRetainedClosedTurnToolUpdate) {
          continue;
        }
        if (!isPromptTurnSessionUpdate(update)) {
          processable.push(update);
          continue;
        }
        const isCurrentPromptUserBoundary =
          this.prePromptResponseUpdateGuard === 'terminal'
          && this.dropPromptTurnUpdatesUntilPromptResponse
          && this.waitingForResponse
          && sessionUpdateType === 'user_message_chunk';
        if (isCurrentPromptUserBoundary) {
          // A terminal prior turn can still emit late output after its successor starts.
          // ACP's user-message update is the explicit boundary for the newly issued prompt,
          // so retain the stale-output fence until this boundary instead of waiting for the
          // prompt RPC (some agents stream the complete successor turn before returning it).
          this.prePromptResponseUpdateGuard = 'none';
          this.dropPromptTurnUpdatesUntilPromptResponse = false;
          processable.push(update);
          continue;
        }
        if (this.prePromptResponseUpdateGuard === 'none' && !this.dropPromptTurnUpdatesUntilPromptResponse) {
          processable.push(update);
          continue;
        }

        const promptResponseStillPending =
          this.pendingPromptSubmissionTurnGeneration === this.turnGeneration;
        const canAcceptCompletedGuardUpdate =
          this.prePromptResponseUpdateGuard === 'completed' &&
          !this.dropPromptTurnUpdatesUntilPromptResponse &&
          (promptResponseStillPending || sessionUpdateType === 'agent_message_chunk' || sessionUpdateType === 'agent_thought_chunk');
        const canAcceptTerminalGuardUpdate =
          this.prePromptResponseUpdateGuard === 'terminal' &&
          !this.dropPromptTurnUpdatesUntilPromptResponse &&
          !promptResponseStillPending &&
          (sessionUpdateType === 'agent_message_chunk' || sessionUpdateType === 'agent_thought_chunk');

        if (canAcceptCompletedGuardUpdate || canAcceptTerminalGuardUpdate) {
          this.prePromptResponseUpdateGuard = 'none';
          processable.push(update);
          continue;
        }

        if (this.prePromptResponseUpdateGuard !== 'none') {
          this.dropPromptTurnUpdatesUntilPromptResponse = true;
        }
      }

      if (!foreign && !needsTurnUpdateFiltering && !backgroundReplyId) return params;
      if (processable.length === 0) {
        logger.debug('[AcpBackend] Dropping prompt-turn session/update before current prompt response');
        return null;
      }

      const notification: MutableSessionNotificationEnvelope = { ...params };
      if (raw.update !== undefined) {
        notification.update = Array.isArray(raw.update) ? processable : processable[0];
      } else {
        delete notification.update;
      }
      notification.updates = raw.update === undefined && Array.isArray(raw.updates) ? processable : raw.updates;
      return notification;
    })();
    if (!filteredNotification) return;
    // The provider moved on after the answer or rejection that held steering.
    if (!foreign) this.inFlightSteerHeldTurnGeneration = null;

    const replay = getHolderReplayRange(params);
    const emit = (message: AgentMessage) => {
      if (message.type !== 'event' || message.name !== 'session_info_update') {
        this.emit(carryHolderReplayRange(params, message));
        return;
      }
      if (this.acpSessionId && params.sessionId !== this.acpSessionId) return;
      const liveSessionInfo = source === 'live' && !replayCapture && params.sessionId === this.acpSessionId;
      this.emit(carryHolderReplayRange(params, message), liveSessionInfo ? true : undefined);
    };
    await handleAcpSessionNotification({
      notification: filteredNotification as SessionNotification,
      agentName: this.options.agentName,
      transport: this.transport,
      replayCapture: replayCapture?.capture ?? null,
      sessionUpdateShapeLogger: this.sessionUpdateShapeLogger,
      waitingForResponse: this.waitingForResponse,
      onResponseTrafficObserved: (observedPromptTurnEffect) => {
        this.sawSessionUpdateSincePrompt = true;
        if (observedPromptTurnEffect) this.observePromptTurnEffect();
        if (this.postPromptCompletionIdleTimeout) {
          clearTimeout(this.postPromptCompletionIdleTimeout);
          this.postPromptCompletionIdleTimeout = null;
        }
        if (this.postIdleWithoutAssistantMessageTimeout) {
          clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
          this.postIdleWithoutAssistantMessageTimeout = null;
        }
        this.bumpResponseCompletionTimeout();
        this.bumpTurnInactivityTimeout();
      },
      onAssistantMessageObserved: () => {
        this.sawAssistantMessageSincePrompt = true;
      },
      observeAssistantHistory: this.options.observeAssistantHistory === true
        && source === 'live' && !replayCapture && params.sessionId === this.acpSessionId,
      ...(this.options.readMessageLaunchToolCallId
        ? { readMessageLaunchToolCallId: this.options.readMessageLaunchToolCallId }
        : {}),
      nativeChildUpdates,
      ...(this.options.prepareToolUpdate
        ? { prepareToolUpdate: this.options.prepareToolUpdate }
        : {}),
      createHandlerContext: () => {
        const context = this.createHandlerContext();
        return replay ? { ...context, emit } : context;
      },
      setToolCallCountSincePrompt: (count) => {
        this.toolCallCountSincePrompt = count;
      },
      getToolCallCountSincePrompt: () => this.toolCallCountSincePrompt,
      emit,
      readExecutedModelId: () => this.readProviderExecutedModelId(),
      sessionModeState: this.sessionModeState,
      disableSessionModeUpdates: this.options.disableSessionModeUpdates,
      ...(this.restrictsSessionModes ? {
        observeRestrictedSessionMode: (modeId: string) => {
          if (!this.replayCapture) this.publishRestrictedSessionMode(modeId, true, emit);
        },
      } : {}),
      setSessionModeState: (state) => {
        this.sessionModeState = state;
      },
      sessionModelState: this.sessionModelState,
      setSessionModelState: (state) => {
        this.sessionModelState = state;
      },
      ...(this.options.sessionModelAdapter?.projectModelId
        ? { projectModelId: this.options.sessionModelAdapter.projectModelId }
        : {}),
      deriveSessionModelState: (configOptions) => {
        const rawState = readSessionModelStateFromConfigOptions(
          { configOptions },
          this.options.modelConfigOptionId,
        );
        if (rawState) {
          const state = this.options.sessionModelAdapter?.projectModelState?.({ normalizedModelState: rawState }) ?? rawState;
          this.sessionModelsDerivedFromConfigOptions = true;
          return state;
        }
        if (!this.sessionModelsDerivedFromConfigOptions) return undefined;
        this.sessionModelsDerivedFromConfigOptions = false;
        return null;
      },
      sessionConfigOptionsState: this.sessionConfigOptionsState,
      setSessionConfigOptionsState: (state) => {
        this.sessionConfigOptionsState = state;
      },
    });
  }

  async catchUpProviderTurns(): Promise<void> { await this.providerTurns?.catchUp(); }

  createRetainedChildReplayReader(child: Parameters<AcpProviderTurns['createRetainedChildReplayReader']>[0]) {
    return this.providerTurns?.createRetainedChildReplayReader(child) ?? null;
  }

  /** Require the declared native safety mode even when mode UI is disabled, and reject providers that do not advertise it. */
  private async applyInitialSessionMode(response: unknown, omittedModeId?: string): Promise<unknown> {
    if (this.restrictsSessionModes) this.sessionModeState = null;
    const modeId = this.options.initialSessionModeId;
    const rawResponse = asRecord(response);
    const setMode = (modeId: string) => this.connection!.peer.setSessionMode({ sessionId: this.acpSessionId!, modeId });
    if (!modeId) {
      // A loaded native Session can already own an unfinished plan. Require a
      // retained or explicitly configured mode before setting it on reopen.
      const observed = await observeDeclaredSessionModesWhenOmitted({
        sessionResponse: response, declaration: this.options.sessionModesWhenOmitted,
        initializeMetadata: this.agentInitializationMetadata, modeId: omittedModeId, setMode,
      });
      return observed ? { ...rawResponse, modes: observed } : response;
    }
    const state = readSessionModeStateFromSessionResponse(response);
    const modes = asRecord(rawResponse?.modes);
    if (!rawResponse || !state?.availableModes.some(mode => mode.id === modeId)) {
      throw new Error('Required ACP session mode is unavailable');
    }
    // Native mode reports can omit inherited automatic-approval settings.
    await setMode(modeId);
    return { ...rawResponse, modes: { ...modes, currentModeId: modeId } };
  }

  private seedSessionModesFromSessionResponse(sessionResponse: unknown): void {
    if (this.options.disableSessionModeUpdates) return;
    const workflowIds = this.options.resolveSessionModeIds?.(this.negotiatedAgentVersion);
    const allowedModeIds = workflowIds && [...workflowIds, ...(this.options.permissionSessionModeIds ?? [])];
    const state = readSessionModeStateFromSessionResponse(sessionResponse, allowedModeIds);
    if (!state) return;
    if (allowedModeIds && !state.availableModes.some(mode => mode.id === state.currentModeId)) return;
    this.sessionModeState = state;
    this.emit({ type: 'event', name: 'session_modes_state', payload: this.sessionModeState });
  }

  private publishRestrictedSessionMode(modeId: string, observed: boolean, emit = (message: AgentMessage) => this.emit(message)): void {
    const state = this.sessionModeState;
    if (!state || modeId === state.currentModeId || !state.availableModes.some(mode => mode.id === modeId)) return;
    const workflowIds = this.options.resolveSessionModeIds?.(this.negotiatedAgentVersion)
      ?? this.options.sessionModesWhenOmitted?.availableModes.map(mode => mode.id);
    const buildModeId = this.options.initialSessionModeId ?? this.options.sessionModesWhenOmitted?.buildModeId;
    const completedWorkflow = observed && buildModeId !== undefined && state.currentModeId !== buildModeId
      && workflowIds?.includes(state.currentModeId)
      && (modeId === buildModeId || !workflowIds.includes(modeId));
    this.sessionModeState = { ...state, currentModeId: modeId };
    emit({ type: 'event', name: 'current_mode_update', payload: {
      currentModeId: modeId,
      ...(completedWorkflow ? { completedModeId: state.currentModeId } : {}),
    } });
  }

  private get restrictsSessionModes(): boolean {
    return Boolean(this.options.resolveSessionModeIds || this.options.sessionModesWhenOmitted);
  }

  private get hidesSessionConfigModeControls(): boolean {
    return this.options.disableSessionModeUpdates === true || this.restrictsSessionModes;
  }

  private async seedSessionModelsFromSessionResponse(sessionResponse: unknown): Promise<void> {
    const standardState = this.options.prepareSessionModels
      ? await this.options.prepareSessionModels(sessionResponse)
      : readSessionModelStateFromSessionResponse(sessionResponse, this.options.projectModel);
    const selectorState = this.options.modelConfigOptionId
      ? readSessionModelStateFromConfigOptions(sessionResponse, this.options.modelConfigOptionId)
      : null;
    let rawState = standardState ?? readSessionModelStateFromConfigOptions(sessionResponse, this.options.modelConfigOptionId);
    if (selectorState) rawState = composeDeclaredSelectorModelState(selectorState, standardState);
    if (!rawState) return;
    const state = this.options.sessionModelAdapter?.projectModelState?.({
      normalizedModelState: rawState,
    }) ?? rawState;
    this.sessionModelsDerivedFromConfigOptions = selectorState !== null || standardState === null;
    this.sessionModelState = state;
    this.emit({ type: 'event', name: 'session_models_state', payload: this.sessionModelState });
  }

  private seedSessionConfigOptionsFromSessionResponse(sessionResponse: unknown): void {
    const configOptions = readSessionConfigOptionsFromSessionResponse(sessionResponse, this.hidesSessionConfigModeControls);
    if (!configOptions) return;
    this.sessionConfigOptionsState = configOptions;
    this.emit({ type: 'event', name: 'config_options_state', payload: { configOptions } });
  }

  private async projectSetModelResponse(
    response: unknown,
    requestedModelId: string,
    requestMeta: Readonly<Record<string, unknown>> | null,
    targetModel: SessionModel,
  ): Promise<SessionModel | null> {
    return this.options.projectSetModelResponseAwaitable
      ? await this.options.projectSetModelResponseAwaitable({ response, requestedModelId, requestMeta, targetModel })
      : this.options.projectSetModelResponse?.({ response, requestedModelId, requestMeta, targetModel }) ?? null;
  }

  async setSessionConfigOption(sessionId: SessionId, configId: string, valueId: string): Promise<void> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }
    if (!this.connection || !this.acpSessionId) {
      throw new Error('Session not started');
    }
    const normalizedSessionId = readNonBlankOpaqueIdentifier(sessionId) ?? '';
    if (!normalizedSessionId) {
      throw new Error('Session ID is required');
    }
    if (normalizedSessionId !== this.acpSessionId) {
      throw new Error('Session ID does not match the active ACP session');
    }

    const normalizedConfigId = readNonBlankOpaqueIdentifier(configId) ?? '';
    if (!normalizedConfigId) {
      throw new Error('Config ID is required');
    }
    if (typeof valueId !== 'string') {
      throw new Error('Config value must be a string');
    }
    const normalizedValueId = valueId;
    if (this.restrictsSessionModes && normalizedConfigId === 'mode') {
      if (this.options.permissionSessionModeIds) throw new Error('ACP mode is owned by session controls');
      await this.setSessionMode(normalizedSessionId, normalizedValueId);
      return;
    }
    if (this.hidesSessionConfigModeControls
      && !this.sessionConfigOptionsState?.some(option => option.id === normalizedConfigId)) {
      throw new Error('Config option is unavailable or disabled by provider policy');
    }

    const response = await this.connection.peer.setSessionConfigOption({
      sessionId: normalizedSessionId,
      configId: normalizedConfigId,
      value: normalizedValueId,
    });

    const configOptionsCandidate = response?.configOptions;
    const configOptionsRaw = Array.isArray(configOptionsCandidate) ? configOptionsCandidate : null;
    if (configOptionsRaw) {
      const next = normalizeSessionConfigOptions(configOptionsRaw, this.hidesSessionConfigModeControls,
        this.restrictsSessionModes ? modeId => this.publishRestrictedSessionMode(modeId, true) : undefined);
      const isModelSelector = resolveSessionModelConfigOption(next, this.options.modelConfigOptionId)?.id === normalizedConfigId;
      const rawModelState = readSessionModelStateFromConfigOptions(
        { configOptions: next },
        this.options.modelConfigOptionId,
      );
      if (rawModelState) {
        const requestedModelId = isModelSelector ? normalizedValueId : rawModelState.currentModelId;
        if (rawModelState.currentModelId !== requestedModelId) {
          throw new Error('ACP config-option response selected a different model');
        }
        // Config-option replies replace the selector catalog. Agent-specific
        // projectors may retain controls previously observed on other models.
        if (this.options.projectSetModelResponse || this.options.projectSetModelResponseAwaitable) {
          const availableModels = rawModelState.availableModels.map((model) => ({
            ...this.sessionModelState?.availableModels.find((previous) => previous.id === model.id),
            ...model,
          }));
          const target = availableModels.find((model) => model.id === rawModelState.currentModelId);
          const projected = target ? await this.projectSetModelResponse(response, requestedModelId, null, target) : null;
          const validated = readSessionModelStateFromSessionResponse({ models: {
            currentModelId: rawModelState.currentModelId,
            availableModels: availableModels.map((model) => model.id === target?.id && projected ? projected : model),
          } });
          if (!validated || (projected && projected.id !== target?.id)) {
            throw new Error('ACP model projector returned an invalid model');
          }
          rawModelState.availableModels = validated.availableModels;
        }
        const modelState = this.options.sessionModelAdapter?.projectModelState?.({
          normalizedModelState: rawModelState,
        }) ?? rawModelState;
        this.sessionModelsDerivedFromConfigOptions = true;
        if (!isDeepStrictEqual(this.sessionModelState, modelState)) {
          this.sessionModelState = modelState;
          this.emit({ type: 'event', name: 'session_models_state', payload: modelState });
        }
      } else if (this.sessionModelsDerivedFromConfigOptions) {
        this.sessionModelsDerivedFromConfigOptions = false;
        this.sessionModelState = null;
        this.emit({ type: 'event', name: 'session_models_state', payload: null });
      }
      if (!isDeepStrictEqual(this.sessionConfigOptionsState, next)) {
        this.sessionConfigOptionsState = next;
        this.emit({ type: 'event', name: 'config_options_update', payload: { configOptions: next } });
      }
    }
  }

  // Promise resolver for waitForIdle - set when waiting for response to complete
  private idleResolver: ((outcome?: AcpTurnOutcome) => void) | null = null;
  private idleRejecter: ((error: Error) => void) | null = null;
  private waitingForResponse = false;
  /** This launch attached to an Agent a previous runner started. */
  private adoptingHeldAgent = false;
  private sessionHolderAdoption: SessionHolderAdoption | null = null;
  private providerTurns: AcpProviderTurns | null = null;
  private sessionCancellation: Promise<void> | null = null;
  private responseCompletionError: Error | null = null;
  private postPromptCompletionIdleTimeout: NodeJS.Timeout | null = null;
  private postIdleWithoutAssistantMessageTimeout: NodeJS.Timeout | null = null;
  private sawSessionUpdateSincePrompt = false;
  private sawPromptTurnEffectSincePrompt = false;
  private sawAssistantMessageSincePrompt = false;
  private pendingPromptSubmissionTurnGeneration: number | null = null;
  private pendingPromptSubmissionEffectResolver: ((evidence: 'provider-effect' | 'completion' | 'custody-unknown') => void) | null = null;
  private promptTransportWriteWaiters: Array<{
    sessionId: string;
    resolve: () => void;
  }> = [];
  private responseCompletionTimeoutMs: number | null = null;
  private responseCompletionTimeout: NodeJS.Timeout | null = null;
  private responseCompletionTimeoutRejecter: (() => void) | null = null;

  private clearResponseCompletionTimeout(): void {
    if (this.responseCompletionTimeout) {
      clearTimeout(this.responseCompletionTimeout);
      this.responseCompletionTimeout = null;
    }
    this.responseCompletionTimeoutMs = null;
    this.responseCompletionTimeoutRejecter = null;
  }

  private clearTurnHardCapTimeout(): void {
    if (this.turnHardCapTimeout) {
      clearTimeout(this.turnHardCapTimeout);
      this.turnHardCapTimeout = null;
    }
  }

  private clearTurnInactivityTimeout(): void {
    if (this.turnInactivityTimeout) {
      clearTimeout(this.turnInactivityTimeout);
      this.turnInactivityTimeout = null;
    }
  }

  private clearTurnTimers(): void {
    this.clearTurnHardCapTimeout();
    this.clearTurnInactivityTimeout();
    this.turnInactivityTimeoutMs = null;
  }

  private scheduleTurnHardCapTimeout(turnGeneration: number): void {
    this.clearTurnHardCapTimeout();
    const capMs = resolveTurnHardCapTimeoutMs();
    if (capMs == null) {
      return;
    }
    this.turnHardCapTimeout = setTimeout(() => {
      this.turnHardCapTimeout = null;
      if (this.disposed) return;
      if (turnGeneration !== this.turnGeneration) return;
      if (!this.waitingForResponse) return;

      logger.debug(`[AcpBackend] Turn hard cap elapsed after ${capMs}ms`);
      if (this.connection && this.acpSessionId) {
        void this.connection.peer
          .cancel({ sessionId: this.acpSessionId })
          .catch((error) => logger.debug('[AcpBackend] Error cancelling after turn hard cap:', error));
      }
      this.emit({
        type: 'status',
        status: 'error',
        detail: `ACP turn timed out after ${capMs}ms`,
      });
      // Metadata traffic does not prove consumption. The existing cap still owns
      // settlement when neither output nor a prompt response has been observed.
      this.settlePendingPromptSubmissionEffect(turnGeneration,
        this.sawPromptTurnEffectSincePrompt ? 'provider-effect' : 'custody-unknown');
      this.finalizeTurnOutcome({ kind: 'timed_out', capMs });
    }, capMs);
    this.turnHardCapTimeout.unref?.();
  }

  private bumpTurnInactivityTimeout(): void {
    if (!this.waitingForResponse) return;
    const timeoutMs = this.turnInactivityTimeoutMs;
    if (timeoutMs == null || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return;

    const turnGeneration = this.turnGeneration;
    this.clearTurnInactivityTimeout();
    this.turnInactivityTimeout = setTimeout(() => {
      this.turnInactivityTimeout = null;
      if (turnGeneration !== this.turnGeneration) return;
      if (!this.waitingForResponse) return;
      this.failPendingResponseWait(
        new Error(`ACP turn inactivity timeout after ${timeoutMs}ms without session/update traffic`),
      );
    }, timeoutMs);
    this.turnInactivityTimeout.unref?.();
  }

  private closeCurrentTurnGeneration(): void {
    this.closedTurnGeneration = this.turnGeneration;
    this.deferredPromptTurnOutcome = null;
  }

  private isCurrentTurnGenerationClosed(): boolean {
    return this.closedTurnGeneration === this.turnGeneration;
  }

  private clearActiveToolCallStateForTerminalTurn(
    reason: string,
    status: 'completed' | 'failed' | 'cancelled' = 'failed',
    retainToolCallIds?: readonly string[],
  ): void {
    this.toolCalls.terminalizeTurn(status, retainToolCallIds);
    logger.debug(`[AcpBackend] Terminalized active tool state after ${reason}`);
  }

  private resolvePermissionFlushReasonForOutcome(outcome: AcpTurnOutcome): string {
    switch (outcome.kind) {
      case 'completed':
        return 'ACP turn ended';
      case 'aborted':
        return 'ACP turn cancelled';
      case 'failed':
        return 'ACP turn failed';
      case 'refused':
        return 'ACP turn refused';
      case 'unknown':
        return 'ACP turn ended with unknown stop reason';
      case 'timed_out':
        return 'ACP turn timed out';
    }
  }

  private abortPendingPermissionsForCurrentTurn(reason: string, options?: Readonly<{ keepRetainedPastTurn?: boolean }>): void {
    if (this.permissionFlushTurnGeneration === this.turnGeneration) return;
    this.permissionFlushTurnGeneration = this.turnGeneration;
    if (options?.keepRetainedPastTurn !== true) this.permissionsRetainedPastTurn.clear();
    void abortPendingAcpPermissionRequests(this.options.permissionHandler, reason, (error) => {
      logger.infoFile('[AcpBackend] Pending permission cancellation persistence failed', {
        event: 'permission_request_cancellation_persistence_failed',
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }, options);
  }

  /**
   * Native work the provider source cannot attribute may belong to the active turn or to resumed background work, so it
   * keeps the active turn's authority only when all of them were admitted under it; anything else needs an explicit decision.
   */
  private requiresExplicitApprovalForUnattributedWork(): boolean {
    return this.providerTurns?.hasUnattributedWork() === true
      && this.options.providerTurnLifecycle?.sharesUnattributedPolicy?.() !== true;
  }

  /** Close the current generation and its pending permissions before resolving the public composer's completion waiter. */
  private finalizeTurnOutcome(outcome: AcpTurnOutcome, retainToolCallIds?: readonly string[]): void {
    if (this.providerTurns && !this.providerTurns.isActive()) {
      const foregroundOutcome = outcome.kind === 'completed'
        ? { kind: 'completed' as const }
        : outcome.kind === 'aborted' ? { kind: 'cancelled' as const } : { kind: 'failed' as const };
      retainToolCallIds = this.providerTurns.onForegroundTurnFinished(foregroundOutcome);
    }
    if (outcome.kind === 'completed' && (this.options.nativeChildCapabilities || this.options.hasDistinctChildSessions)) {
      const liveChildIds = this.toolCalls.listRunningNativeChildIds();
      if (liveChildIds.length > 0) {
        retainToolCallIds = [...(retainToolCallIds ?? []), ...liveChildIds];
      }
    }
    this.clearTurnTimers();
    this.clearResponseCompletionTimeout();
    if (this.postPromptCompletionIdleTimeout) {
      clearTimeout(this.postPromptCompletionIdleTimeout);
      this.postPromptCompletionIdleTimeout = null;
    }
    if (this.postIdleWithoutAssistantMessageTimeout) {
      clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
      this.postIdleWithoutAssistantMessageTimeout = null;
    }
    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
      this.idleTimeout = null;
    }

    const reason = this.resolvePermissionFlushReasonForOutcome(outcome);
    this.lastTurnOutcome = outcome;
    this.pendingTurnOutcome = outcome;
    this.prePromptResponseUpdateGuard = 'none';
    this.dropPromptTurnUpdatesUntilPromptResponse = false;
    this.pendingPromptResponseTurnGeneration = null;
    this.idleStatusDeferredUntilPromptResponse = false;
    // Requests for calls the provider source keeps past this turn stay open with those calls.
    const completed = outcome.kind === 'completed';
    for (const toolCallId of completed ? retainToolCallIds ?? [] : []) {
      if (this.unansweredPermissionWithdrawals.has(toolCallId)
        && this.options.permissionHandler?.retainPendingRequestPastTurn?.(toolCallId) === true) {
        this.permissionsRetainedPastTurn.add(toolCallId);
      }
    }
    this.abortPendingPermissionsForCurrentTurn(reason, {
      keepRetainedPastTurn: completed && this.permissionsRetainedPastTurn.size > 0,
    });
    this.clearActiveToolCallStateForTerminalTurn(
      reason,
      outcome.kind === 'completed' || outcome.kind === 'refused'
        ? 'completed'
        : outcome.kind === 'aborted' || outcome.kind === 'unknown'
          ? 'cancelled'
          : 'failed',
      outcome.kind === 'completed' ? retainToolCallIds : undefined,
    );
    this.closeCurrentTurnGeneration();
    this.waitingForResponse = false;

    if (outcome.kind !== 'timed_out') {
      this.emit({ type: 'status', status: 'idle' });
    }

    if (this.idleResolver) {
      const resolve = this.idleResolver;
      this.idleResolver = null;
      this.idleRejecter = null;
      this.pendingTurnOutcome = null;
      resolve(outcome);
    }
  }

  /**
   * An adopted Agent may still be answering the previous runner's prompt. That
   * prompt becomes this backend's current turn: its replayed updates stream as
   * usual and the Agent's answer settles it. True when a prompt was resumed.
   */
  private resumeHeldPrompt(): boolean {
    const held = this.sessionHolderAdoption?.heldRequests().find(request => request.method === 'session/prompt');
    const peer = this.connection?.peer;
    if (!held || !peer) return false;
    const turnGeneration = this.turnGeneration + 1;
    this.turnGeneration = turnGeneration;
    this.closedTurnGeneration = null;
    this.prePromptResponseUpdateGuard = 'none';
    this.dropPromptTurnUpdatesUntilPromptResponse = false;
    this.pendingTurnOutcome = null;
    this.lastTurnOutcome = null;
    this.pendingPromptResponseTurnGeneration = turnGeneration;
    this.idleStatusDeferredUntilPromptResponse = false;
    this.waitingForResponse = true;
    this.responseCompletionError = null;
    this.emit({ type: 'status', status: 'running' });
    void held.response.then(async (answer) => {
      if ('error' in answer) {
        const error = asRecord(answer.error);
        const requestError = new RequestError(Number(error?.code ?? -32603), String(error?.message ?? 'ACP prompt failed'), error?.data);
        this.failPendingResponseWait(peer.normalizeRequestError(requestError, 'prompt'));
        return;
      }
      await this.handlePromptResponseForTurn(answer.result, turnGeneration);
    });
    return true;
  }

  hasHolderTranscriptCredit(): boolean {
    return this.options.sessionHolderTranscriptCredit === true && this.process instanceof SessionHolderChild
      && this.process.role === 'primary';
  }

  /** An exited primary holder is attached only to drain the existing Session. */
  isDrainingExitedHolder(): boolean {
    return this.adoptingHeldAgent && this.process instanceof SessionHolderChild
      && this.process.role === 'primary' && this.process.hasExitedAgent;
  }

  /** This launch attached to an Agent a previous runner started, with that runner's start arguments. */
  hasAdoptedAgent(): boolean {
    return this.adoptingHeldAgent;
  }

  /** After adopt: the Agent is still answering the previous runner's prompt (resumed as this backend's turn). */
  hasResumedHeldPrompt(): boolean {
    return this.adoptingHeldAgent && this.pendingPromptResponseTurnGeneration !== null;
  }

  /**
   * The Session runtime opened the resumed held prompt's turn: the Agent output
   * held since the previous runner was lost is delivered into that turn.
   */
  releaseResumedHeldOutput(): void {
    this.sessionHolderAdoption?.release();
  }

  private async handlePromptResponseForTurn(
    promptResponse: unknown,
    turnGeneration: number,
    readPromptUsage?: (promptResponse: unknown) => Promise<AgentMessage | null>,
    source: 'primary' | 'steer' = 'primary',
    projectedOutcome?: AcpTurnOutcome,
  ): Promise<boolean> {
    const telemetry = readPromptUsage ? await readPromptUsage(promptResponse) : null;
    if (this.disposed) return true;
    // Completion evidence settles lifecycle before some Agents return prompt usage.
    if (telemetry) this.emit(telemetry);
    if (turnGeneration !== this.turnGeneration) return true;
    if (this.closedTurnGeneration === turnGeneration) return true;

    const stopReason = readPromptStopReason(promptResponse);
    if (source === 'primary' && this.pendingPromptResponseTurnGeneration === turnGeneration) {
      this.pendingPromptResponseTurnGeneration = null;
    }
    if (this.prePromptResponseUpdateGuard === 'terminal') {
      this.dropPromptTurnUpdatesUntilPromptResponse = false;
    }
    if (stopReason === null) {
      this.settlePromptTurnOutcome(null, turnGeneration);
      return false;
    }

    let outcome = projectedOutcome ?? mapStopReasonToAcpTurnOutcome(stopReason, this.options.projectPromptStopReason);
    if (outcome.kind === 'completed' && this.options.emitPromptResponseHistory) {
      this.emit({ type: 'event', name: 'prompt_response_history', payload: asRecord(promptResponse)?._meta });
    }
    if (outcome.kind === 'refused') {
      const detail = readNativeStartupFailureDetail(asRecord(promptResponse)?.error);
      if (detail.providerErrorMessage || detail.providerErrorCode !== undefined) {
        outcome.error = Object.assign(new Error(detail.providerErrorMessage ?? 'ACP prompt refused'),
          detail.providerErrorCode === undefined ? {} : { code: detail.providerErrorCode });
      }
    }
    if ((outcome.kind === 'refused' || outcome.kind === 'completed' || (outcome.kind === 'aborted' && !this.sessionCancellation))
      && this.options.projectTerminalEvidence) {
      // A stop reason alone can be the Agent's failure evidence (e.g. a quota refusal without `_meta`).
      const meta = AgentRuntimeJsonValueV1Schema.safeParse(asRecord(promptResponse)?._meta);
      const diagnostic = this.options.projectTerminalEvidence(
        { kind: 'prompt_response', stopReason, meta: meta.success ? meta.data : null },
        { providerSessionId: this.acpSessionId },
      );
      if (diagnostic) {
        if (outcome.kind === 'aborted') {
          outcome = { kind: 'failed', error: createCompletionEvidenceError(
            { kind: 'failed', ...(diagnostic.message ? { message: diagnostic.message } : {}), diagnostic }, 'ACP prompt failed',
          ) };
        } else {
          outcome.diagnostic = diagnostic;
        }
      }
    }
    if (outcome.kind === 'aborted' && !this.sessionCancellation) {
      const lastErrorLine = this.recentStderrDiagnostics.findLast(diagnostic =>
        diagnostic.turnGeneration === turnGeneration && diagnostic.lastErrorLine,
      )?.lastErrorLine;
      const message = 'The Agent ended the turn itself.';
      outcome = { kind: 'failed', error: new Error(lastErrorLine ? `${message} ${lastErrorLine}` : message) };
    }
    this.settlePromptTurnOutcome({ outcome, source }, turnGeneration);
    return true;
  }

  private settlePromptTurnOutcome(answer: typeof this.deferredPromptTurnOutcome, turnGeneration: number): void {
    if (!this.isTurnGenerationAwaitingAnswer(turnGeneration)) return;
    if (answer && (answer.source === 'steer' || this.deferredPromptTurnOutcome?.source !== 'steer')) {
      this.deferredPromptTurnOutcome = answer;
    }
    if (this.pendingPromptResponseTurnGeneration === turnGeneration || this.countOutstandingSteerPrompts(turnGeneration) > 0) {
      return;
    }
    const finalOutcome = this.deferredPromptTurnOutcome?.outcome;
    this.deferredPromptTurnOutcome = null;
    if (!finalOutcome) {
      const shouldReplayDeferredIdle = this.idleStatusDeferredUntilPromptResponse
        && this.toolCalls.activeCalls().length === 0;
      this.idleStatusDeferredUntilPromptResponse = false;
      if (shouldReplayDeferredIdle) this.emitIdleStatus();
      return;
    }
    if (this.failedTurnContinuation
      && (finalOutcome.kind === 'completed' || finalOutcome.kind === 'refused')
      && !this.providerTurns?.isActive()) {
      void this.continueAnsweredTurn(finalOutcome, turnGeneration, this.failedTurnContinuation);
      return;
    }
    this.finalizeTurnOutcome(finalOutcome);
  }

  /**
   * The Session decides whether a turn the Agent answered continues with one more prompt to the same
   * session (a transient Agent failure after the model had already answered). The turn stays open
   * while the decision runs and while the continuation is answered, like an outstanding steer; the
   * continuation's own answer is decided again, so the decider owns the budget.
   */
  setFailedTurnContinuation(decide: AcpFailedTurnContinuationDecider): void {
    this.failedTurnContinuation = decide;
  }

  /** Whether this turn generation still waits on its answer, with nothing else having settled it. */
  private isTurnGenerationAwaitingAnswer(turnGeneration: number): boolean {
    return !this.disposed
      && turnGeneration === this.turnGeneration
      && this.closedTurnGeneration !== turnGeneration
      && this.waitingForResponse;
  }

  /**
   * Ask the Session whether an answered turn continues; send its continuation within the same turn
   * generation (the in-flight steer path) or settle the turn on the answer it already has. A
   * continuation the Agent refuses settles the turn on that answer, so the failure still surfaces.
   */
  private async continueAnsweredTurn(
    outcome: AcpTurnOutcome,
    turnGeneration: number,
    decide: AcpFailedTurnContinuationDecider,
  ): Promise<void> {
    let prompt: string | null = null;
    try {
      prompt = await decide({ outcome });
    } catch (error) {
      logger.warn('[AcpBackend] Failed-turn continuation decision failed; settling the turn', error);
    }
    if (!this.isTurnGenerationAwaitingAnswer(turnGeneration)) return;
    if (!prompt || !this.acpSessionId) {
      this.finalizeTurnOutcome(outcome);
      return;
    }
    this.continuedTurn = { generation: turnGeneration, outcome };
    const submission = await this.sendSteerPrompt(this.acpSessionId, prompt, 'continuation');
    const result = submission.kind === 'submitted_to_transport' ? await submission.settlement : submission;
    if (result.kind === 'rejected_before_effect' || result.kind === 'effect_may_have_occurred') {
      this.settleRefusedContinuation(turnGeneration, result.error);
    }
  }

  /**
   * A refused prompt in a continued turn with no other prompt left to answer it settles the turn on
   * the answer it continued; while a steer is still outstanding, that steer's answer settles it.
   */
  private settleRefusedContinuation(turnGeneration: number, error: unknown): boolean {
    const continued = this.continuedTurn;
    if (continued?.generation !== turnGeneration || this.countOutstandingSteerPrompts(turnGeneration) > 0
      || !this.isTurnGenerationAwaitingAnswer(turnGeneration)) return false;
    this.continuedTurn = null;
    logger.warn('[AcpBackend] Agent refused the failed-turn continuation; settling the turn', error);
    this.finalizeTurnOutcome(continued.outcome);
    return true;
  }

  /** Whether a steer prompt can reach the running turn now, rather than waiting on a provider input request. */
  isInFlightSteerWindowOpen(): boolean {
    return this.unansweredProviderInputRequestCount === 0
      && this.inFlightSteerHeldTurnGeneration !== this.turnGeneration;
  }

  /** Count a provider permission/question while Happier answers it, then hold steering until the provider moves on. */
  private async answerProviderInputRequest<T>(answer: () => Promise<T>): Promise<T> {
    const turnGeneration = this.turnGeneration;
    this.unansweredProviderInputRequestCount += 1;
    try {
      return await answer();
    } finally {
      this.unansweredProviderInputRequestCount -= 1;
      this.inFlightSteerHeldTurnGeneration = turnGeneration;
    }
  }

  private countOutstandingSteerPrompts(turnGeneration: number): number {
    return this.outstandingSteerPrompts?.generation === turnGeneration ? this.outstandingSteerPrompts.count : 0;
  }

  private adjustOutstandingSteerPrompts(turnGeneration: number, delta: 1 | -1): void {
    if (turnGeneration !== this.turnGeneration) return;
    const count = Math.max(0, this.countOutstandingSteerPrompts(turnGeneration) + delta);
    this.outstandingSteerPrompts = count > 0 ? { generation: turnGeneration, count } : null;
  }

  private bumpResponseCompletionTimeout(): void {
    if (!this.waitingForResponse) return;

    const timeoutMs = this.responseCompletionTimeoutMs;
    const rejecter = this.responseCompletionTimeoutRejecter;
    if (timeoutMs == null || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return;
    if (!rejecter) return;

    if (this.responseCompletionTimeout) {
      clearTimeout(this.responseCompletionTimeout);
      this.responseCompletionTimeout = null;
    }

    this.responseCompletionTimeout = setTimeout(() => {
      this.responseCompletionTimeout = null;
      // Avoid stale timeouts firing after the waiter has already been cleared.
      if (this.responseCompletionTimeoutRejecter === rejecter) {
        rejecter();
      }
    }, Math.trunc(timeoutMs));
    this.responseCompletionTimeout.unref?.();
  }

  private failPendingResponseWait(error: Error): void {
    // Multiple sources can surface the same underlying failure (stderr parsing, transport errors, process exit).
    // Preserve the first error to keep `waitForResponseComplete()` deterministic and avoid churn.
    if (this.responseCompletionError) {
      // Prefer surfacing a non-abort failure over a late "Cancelled by user" abort, so fatal transport
      // errors don't get masked by incidental cancellation (for example permission-denied shutdown).
      const existing = this.responseCompletionError;
      const existingIsAbort = existing.name === 'AbortError';
      const incomingIsAbort = error.name === 'AbortError';
      if (existingIsAbort && !incomingIsAbort) {
        logger.debug('[AcpBackend] Replacing abort response completion error with non-abort error', {
          existing: existing.message,
          incoming: error.message,
        });
        this.responseCompletionError = error;
        return;
      }

      logger.debug('[AcpBackend] Additional response completion error observed (ignored)', error);
      return;
    }
    this.responseCompletionError = error;
    this.waitingForResponse = false;
    this.prePromptResponseUpdateGuard = 'none';
    this.dropPromptTurnUpdatesUntilPromptResponse = false;
    this.pendingPromptResponseTurnGeneration = null;
    this.idleStatusDeferredUntilPromptResponse = false;
    this.lastTurnOutcome = { kind: 'failed', error };
    this.closeCurrentTurnGeneration();
    const reason = error.name === 'AbortError' || error.message === 'Cancelled by user' ? 'Cancelled by user' : 'ACP turn failed';
    this.abortPendingPermissionsForCurrentTurn(reason);
    this.clearActiveToolCallStateForTerminalTurn(
      reason,
      error.name === 'AbortError' || error.message === 'Cancelled by user' ? 'cancelled' : 'failed',
    );
    this.clearTurnTimers();
    this.clearResponseCompletionTimeout();
    if (this.postPromptCompletionIdleTimeout) {
      clearTimeout(this.postPromptCompletionIdleTimeout);
      this.postPromptCompletionIdleTimeout = null;
    }
    if (this.postIdleWithoutAssistantMessageTimeout) {
      clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
      this.postIdleWithoutAssistantMessageTimeout = null;
    }
    if (this.idleRejecter) {
      this.idleRejecter(error);
    }
    this.idleResolver = null;
    this.idleRejecter = null;
  }

  /** Reject overlapping prompt, continuation or cancellation ownership before dispatch, then preserve evidence of provider acceptance. */
  async sendPrompt(
    sessionId: SessionId,
    prompt: string | readonly ContentBlock[],
    options: AcpPromptOptions = {},
  ): Promise<AcpPromptSubmissionResult> {
    // Check if prompt contains change_title instruction (via optional callback)
    const promptText = typeof prompt === 'string'
      ? prompt
      : prompt
          .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
          .map((block) => block.text)
          .join('\n');
    const promptHasChangeTitle = this.options.hasChangeTitleInstruction?.(promptText) ?? false;

    // Reset tool call counter and set flag
    this.toolCallCountSincePrompt = 0;
    this.recentPromptHadChangeTitle = promptHasChangeTitle;
    
    if (promptHasChangeTitle) {
      logger.debug('[AcpBackend] Prompt contains change_title instruction - will auto-approve first "other" tool call if it matches pattern');
    }
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }

    if (!this.connection || !this.acpSessionId) {
      throw new Error('Session not started');
    }
    if (this.rawPromptRequest !== null || this.providerTurns?.isActive() || this.sessionCancellation) {
      throw new Error('Previous ACP prompt request is still settling');
    }

    // ACP tool-call ids are only turn-scoped. Preserve same-turn prompt replay,
    // but never reuse an allow-once response for a later turn with the same raw id.
    this.lastSelectedPermissionOptionIdByToolCallId.clear();
    this.emit({ type: 'status', status: 'running' });
    const previousTurnOutcome = this.isCurrentTurnGenerationClosed() ? this.lastTurnOutcome : null;
    // An Agent answers a prompt after the last output of its turn, so nothing late can follow and
    // the next answer may stream without repeating the person's message. After a local stop or
    // timeout the fence holds until that answer arrives.
    // Nor is there output to keep out after a prompt the Agent never gave a sign of having.
    const previousPromptEnded = previousTurnOutcome?.kind === 'refused'
      || (previousTurnOutcome?.kind !== 'completed' && this.endedPromptTurnGeneration === this.turnGeneration)
      || (previousTurnOutcome?.kind === 'failed'
        && (previousTurnOutcome.error instanceof RequestError || previousTurnOutcome.error instanceof AcpPromptUnansweredError));
    const turnGeneration = this.turnGeneration + 1;
    this.turnGeneration = turnGeneration;
    this.closedTurnGeneration = null;
    this.prePromptResponseUpdateGuard =
      previousPromptEnded
        ? 'none'
        : previousTurnOutcome?.kind === 'completed'
          ? 'completed'
          : previousTurnOutcome
            ? 'terminal'
            : 'none';
    this.dropPromptTurnUpdatesUntilPromptResponse = this.prePromptResponseUpdateGuard === 'terminal';
    this.pendingTurnOutcome = null;
    this.lastTurnOutcome = null;
    this.permissionFlushTurnGeneration = null;
    // The public ACP session already owns a bounded, turn-correlated pre-acknowledgement
    // buffer. Keep response-idle observations provisional until this exact prompt request
    // settles (or correlated terminal evidence settles the turn), so a provider that streams
    // its complete turn before returning session/prompt cannot close the generation and make
    // the remaining same-turn updates look stale.
    this.pendingPromptResponseTurnGeneration = turnGeneration;
    this.idleStatusDeferredUntilPromptResponse = false;
    this.waitingForResponse = true;
    this.responseCompletionError = null;
    this.sawSessionUpdateSincePrompt = false;
    this.sawPromptTurnEffectSincePrompt = false;
    this.sawAssistantMessageSincePrompt = false;
    this.pendingPromptSubmissionTurnGeneration = null;
    this.pendingPromptSubmissionEffectResolver = null;
    this.clearResponseCompletionTimeout();
    if (this.postPromptCompletionIdleTimeout) {
      clearTimeout(this.postPromptCompletionIdleTimeout);
      this.postPromptCompletionIdleTimeout = null;
    }
    if (this.postIdleWithoutAssistantMessageTimeout) {
      clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
      this.postIdleWithoutAssistantMessageTimeout = null;
    }
    this.turnInactivityTimeoutMs = resolveTurnInactivityTimeoutMs();
    this.scheduleTurnHardCapTimeout(turnGeneration);
    this.bumpTurnInactivityTimeout();

    const handlePromptError = (error: unknown): Error => {
      logger.debug('[AcpBackend] Error sending prompt:');

      const normalizedError = error instanceof Error ? error : new Error(String(error));
      this.failPendingResponseWait(normalizedError);

      // Extract error details for better error handling
      let errorDetail: string;
      if (error instanceof Error) {
        errorDetail = error.message;
      } else if (typeof error === 'object' && error !== null) {
        const errObj = error as Record<string, unknown>;
        // Try to extract structured error information
        const fallbackMessage = (typeof errObj.message === 'string' ? errObj.message : undefined) || String(error);
        if (errObj.code !== undefined) {
          errorDetail = JSON.stringify({ code: errObj.code, message: fallbackMessage });
        } else if (typeof errObj.message === 'string') {
          errorDetail = errObj.message;
        } else {
          errorDetail = String(error);
        }
      } else {
        errorDetail = String(error);
      }

      this.emit({
        type: 'status',
        status: 'error',
        detail: errorDetail,
      });

      return normalizedError;
    };

    const classifyPromptSubmissionError = (error: unknown): AcpPromptSubmissionSettledResult => {
      const normalizedError = handlePromptError(error);
      if (this.sawPromptTurnEffectSincePrompt) {
        return { kind: 'effect_observed_without_prompt_response' };
      }
      if (error instanceof RequestError) {
        // Only JSON-RPC request validation proves the prompt was not processed.
        // Provider errors (including Gemini's HTTP-shaped 400/429 codes) end
        // session/prompt and must settle through the normal failed-turn path.
        if (!isAcpPromptRequestRejectedBeforeEffect(error)) {
          return { kind: 'accepted_by_prompt_response' };
        }
        return { kind: 'rejected_before_effect', error: normalizedError };
      }
      return { kind: 'effect_may_have_occurred', error: normalizedError };
    };

    try {
      // Never log prompt contents (can include secrets).
      logger.debug(`[AcpBackend] Sending prompt (text length: ${promptText.length})`);

      const contentBlocks: ContentBlock[] = typeof prompt === 'string'
        ? [{ type: 'text', text: prompt }]
        : [...prompt];

      const rawPromptRequest: PromptRequest = {
        sessionId: this.acpSessionId,
        prompt: contentBlocks,
        ...(options.metadata ? { _meta: options.metadata } : {}),
      };
      const promptRequest = this.options.transformPromptRequest
        ? await this.options.transformPromptRequest(rawPromptRequest, {
            signal: this.connection.signal,
          })
        : rawPromptRequest;

      const completionContext = { providerSessionId: promptRequest.sessionId, signal: this.connection.signal,
        env: this.providerTurnSourceEnv };
      const readPromptUsage = async (promptResponse: unknown): Promise<AgentMessage | null> => {
        const observation = await buildAcpPromptUsageObservation({
          provider: this.options.agentName,
          promptResponse,
          readExecutedModelId: () => this.readProviderExecutedModelId(),
          ...(this.options.projectPromptUsage
            ? { projectUsage: input => this.options.projectPromptUsage!({ ...input, ...completionContext }) }
            : {}),
        });
        const telemetry = observation ? buildTokenCountAgentMessageFromUsageObservation(observation) : null;
        return telemetry ? { ...telemetry,
            ...(typeof options.metadata?.promptId === 'string' ? { turnId: options.metadata.promptId } : {}),
          } : null;
      };

      const correlatedProviderEffectSentinel = Symbol('acp-correlated-provider-effect');
      const correlatedProviderCompletionSentinel = Symbol('acp-correlated-provider-completion');
      const unknownProviderCustodySentinel = Symbol('acp-unknown-provider-custody');
      const promptLivenessTimeoutSentinel = Symbol('acp-prompt-liveness-timeout');
      const correlatedProviderEffect = new Promise<
        typeof correlatedProviderEffectSentinel | typeof correlatedProviderCompletionSentinel | typeof unknownProviderCustodySentinel
      >((resolve) => {
        this.pendingPromptSubmissionTurnGeneration = turnGeneration;
        this.pendingPromptSubmissionEffectResolver = (evidence) => resolve(
          evidence === 'completion'
            ? correlatedProviderCompletionSentinel
            : evidence === 'custody-unknown'
              ? unknownProviderCustodySentinel
              : correlatedProviderEffectSentinel,
        );
      });
      const promptLivenessTimeoutMs = resolvePromptLivenessTimeoutMs(this.transport);
      let promptLivenessTimeout: ReturnType<typeof setTimeout> | null = null;
      const promptTransportWriteReceipt = this.createAcpPromptTransportWriteReceipt(promptRequest.sessionId);
      this.dispatchedPromptTurnGeneration = turnGeneration;
      const promptPromise = this.connection.peer.prompt(promptRequest);
      this.rawPromptRequest = promptPromise;
      this.rawPromptRequestTurnGeneration = turnGeneration;
      const clearRawPromptOwnership = (): void => {
        if (
          this.rawPromptRequest === promptPromise
          && this.rawPromptRequestTurnGeneration === turnGeneration
        ) {
          this.rawPromptRequest = null;
          this.rawPromptRequestTurnGeneration = null;
        }
      };
      const endPrompt = (): void => {
        this.endedPromptTurnGeneration = Math.max(this.endedPromptTurnGeneration ?? 0, turnGeneration);
        if (this.turnGeneration !== turnGeneration + 1 || this.prePromptResponseUpdateGuard !== 'terminal') return;
        this.prePromptResponseUpdateGuard = 'none';
        this.dropPromptTurnUpdatesUntilPromptResponse = false;
      };
      void promptPromise.then(response => {
        clearRawPromptOwnership();
        // Some Agents acknowledge a prompt at once and then work; only a stop reason ends it.
        if (readPromptStopReason(response) !== null) endPrompt();
      }, error => {
        clearRawPromptOwnership();
        if (error instanceof RequestError) endPrompt();
      });
      const promptRaceInputs: Promise<unknown>[] = [
        promptPromise,
        correlatedProviderEffect,
      ];
      if (promptLivenessTimeoutMs !== null) {
        promptRaceInputs.push(new Promise<typeof promptLivenessTimeoutSentinel>((resolve) => {
          promptLivenessTimeout = setTimeout(() => {
            promptLivenessTimeout = null;
            resolve(promptLivenessTimeoutSentinel);
          }, promptLivenessTimeoutMs);
          promptLivenessTimeout.unref?.();
        }));
      }

      const settlePromptSubmission = async (): Promise<AcpPromptSubmissionSettledResult> => {
      let promptSubmissionEvidence: any;
      try {
        promptSubmissionEvidence = await Promise.race(promptRaceInputs);
      } finally {
        if (promptLivenessTimeout) {
          clearTimeout(promptLivenessTimeout);
          promptLivenessTimeout = null;
        }
      }
      await this.providerTurns?.catchUp();
      logger.debug('[AcpBackend] Prompt request sent to ACP connection');

      const scheduleNoUpdateCompletionIfNeeded = (): void => {
        if (
          !this.waitingForResponse
          || this.toolCalls.activeCalls().length > 0
          || this.sawSessionUpdateSincePrompt
        ) return;
        const noUpdatesTimeoutMs = resolvePostPromptNoUpdatesTimeoutMs(this.transport);
        if (noUpdatesTimeoutMs === null) return;
        const graceMs = Math.max(100, noUpdatesTimeoutMs);
        this.postPromptCompletionIdleTimeout = setTimeout(() => {
          this.postPromptCompletionIdleTimeout = null;
          if (this.responseCompletionError) return;
          if (!this.waitingForResponse) return;
          if (this.sawSessionUpdateSincePrompt) return;
          if (this.toolCalls.activeCalls().length > 0) return;
          const exitCode = this.process?.exitCode;
          if (typeof exitCode === 'number' && Number.isFinite(exitCode) && exitCode !== 0) {
            this.failPendingResponseWait(new Error(`Exit code: ${exitCode}`));
            return;
          }
          const signalCode = this.process?.signalCode;
          if (typeof signalCode === 'string' && signalCode.trim().length > 0) {
            this.failPendingResponseWait(new Error(`Signal: ${signalCode}`));
            return;
          }
          this.emitIdleStatus();
        }, graceMs);
      };

      if (promptSubmissionEvidence === promptLivenessTimeoutSentinel) {
        throw new AcpPromptUnansweredError(
          `Timeout waiting for the ACP prompt response or correlated provider-effect evidence after ${promptLivenessTimeoutMs}ms`,
        );
      }

      if (promptSubmissionEvidence === unknownProviderCustodySentinel) {
        clearRawPromptOwnership();
        return {
          kind: 'effect_may_have_occurred',
          error: new Error('ACP turn hard cap elapsed before prompt-turn effect was observed'),
        };
      }

      if (promptSubmissionEvidence === correlatedProviderEffectSentinel) {
        // Correlated provider output/completion proves provider effect even when
        // the prompt response itself remains pending.
        this.pendingPromptResponseTurnGeneration = turnGeneration;
        void promptPromise
          .then(async (res: unknown) => {
            const completedTurn = await this.handlePromptResponseForTurn(res, turnGeneration, readPromptUsage);
            if (!completedTurn) scheduleNoUpdateCompletionIfNeeded();
          })
          .catch((error) => {
            if (this.pendingPromptResponseTurnGeneration === turnGeneration) {
              this.pendingPromptResponseTurnGeneration = null;
              this.idleStatusDeferredUntilPromptResponse = false;
            }
            if (this.disposed || turnGeneration !== this.turnGeneration || this.closedTurnGeneration === turnGeneration) return;
            handlePromptError(error);
          });
        return { kind: 'effect_observed_without_prompt_response' };
      }

      if (promptSubmissionEvidence === correlatedProviderCompletionSentinel) {
        this.pendingPromptResponseTurnGeneration = turnGeneration;
        void promptPromise
          .then(async (res: unknown) => {
            const completedTurn = await this.handlePromptResponseForTurn(res, turnGeneration, readPromptUsage);
            if (!completedTurn) scheduleNoUpdateCompletionIfNeeded();
          })
          .catch(() => {
            if (this.pendingPromptResponseTurnGeneration === turnGeneration) {
              this.pendingPromptResponseTurnGeneration = null;
              this.idleStatusDeferredUntilPromptResponse = false;
            }
          });
        return { kind: 'accepted_by_correlated_provider_effect' };
      }

      this.pendingPromptSubmissionEffectResolver = null;
      this.pendingPromptSubmissionTurnGeneration = null;

      const promptResponse: any = promptSubmissionEvidence;

      // Best-effort: emit token usage when the ACP agent reports it in the PromptResponse.
      // ACP standardizes per-turn usage under `usage` (RFC: session-usage).
      const promptResponseCompletedTurn = await this.handlePromptResponseForTurn(promptResponse, turnGeneration, readPromptUsage);
      if (promptResponseCompletedTurn) {
        return { kind: 'accepted_by_prompt_response' };
      }
      
      // Don't emit 'idle' here - it will be emitted after all message chunks are received
      // The idle timeout in handleSessionUpdate will emit 'idle' after the last chunk
      //
      // However, some ACP agents complete the prompt turn without emitting any session/update
      // events (no message chunks, no tool calls). In that case, we must still unblock
      // `waitForResponseComplete()` so callers don't degrade into a generic timeout.
      //
      // Guard: only emit when we are still waiting (i.e. no idle was already observed), there are
      // no active tool calls, and we have *not yet observed any session/update traffic* for this prompt.
      scheduleNoUpdateCompletionIfNeeded();

      return { kind: 'accepted_by_prompt_response' };
      };
      const settlement = settlePromptSubmission().catch((error: unknown) => {
        this.pendingPromptSubmissionEffectResolver = null;
        this.pendingPromptSubmissionTurnGeneration = null;
        const outcome = classifyPromptSubmissionError(error);
        if (outcome.kind === 'effect_may_have_occurred') {
          // The local generation settled. A late response can only release its own request.
          clearRawPromptOwnership();
        }
        return outcome;
      }).finally(() => {
        promptTransportWriteReceipt.cancel();
      });
      const transportWriteSentinel = Symbol('acp-prompt-submitted-to-transport');
      const firstEvidence = await Promise.race([
        settlement,
        promptTransportWriteReceipt.written.then(
          (): typeof transportWriteSentinel => transportWriteSentinel,
        ),
      ]);
      if (firstEvidence === transportWriteSentinel) {
        return {
          kind: 'submitted_to_transport' as const,
          settlement,
        };
      }
      return firstEvidence;
    } catch (error) {
      this.pendingPromptSubmissionEffectResolver = null;
      this.pendingPromptSubmissionTurnGeneration = null;
      return classifyPromptSubmissionError(error);
    }
  }

  async sendSteerPrompt(
    sessionId: SessionId,
    prompt: string | readonly ContentBlock[],
    purpose: 'steer' | 'continuation' = 'steer',
  ): Promise<AcpPromptSubmissionResult> {
    const connection = this.connection;
    const turnGeneration = this.turnGeneration;
    const normalizedSessionId = readNonBlankOpaqueIdentifier(sessionId);
    if (!connection || !normalizedSessionId || this.acpSessionId !== normalizedSessionId
      || this.sessionCancellation || !this.isTurnGenerationAwaitingAnswer(turnGeneration)) {
      return { kind: 'rejected_before_effect', error: new Error('ACP turn is no longer available for steering') };
    }

    const rawPromptRequest: PromptRequest = {
      sessionId: normalizedSessionId,
      prompt: typeof prompt === 'string' ? [{ type: 'text', text: prompt }] : [...prompt],
    };
    let promptRequest: PromptRequest;
    try {
      promptRequest = this.options.transformPromptRequest
        ? await this.options.transformPromptRequest(rawPromptRequest, { signal: connection.signal })
        : rawPromptRequest;
    } catch (error) {
      return { kind: 'rejected_before_effect', error: error instanceof Error ? error : new Error(String(error)) };
    }
    if (connection !== this.connection || this.sessionCancellation || !this.isTurnGenerationAwaitingAnswer(turnGeneration)) {
      return { kind: 'rejected_before_effect', error: new Error('ACP turn is no longer available for steering') };
    }

    const transportWriteReceipt = this.createAcpPromptTransportWriteReceipt(promptRequest.sessionId);
    const transportWriteSentinel = Symbol('acp-steer-transport-write');
    this.adjustOutstandingSteerPrompts(turnGeneration, 1);
    const { promise: settlement, resolve: resolveSettlement } = Promise.withResolvers<AcpPromptSubmissionSettledResult>();
    void connection.peer.prompt(promptRequest).then(
      async (response) => {
        transportWriteReceipt.cancel();
        this.adjustOutstandingSteerPrompts(turnGeneration, -1);
        const stopReason = readPromptStopReason(response);
        const outcome = stopReason === null ? undefined
          : mapStopReasonToAcpTurnOutcome(stopReason, this.options.projectPromptStopReason);
        const accepted = outcome !== undefined && (purpose === 'continuation' || outcome.kind === 'completed');
        resolveSettlement(accepted ? { kind: 'accepted_by_prompt_response' } : {
          kind: 'effect_may_have_occurred',
          error: new Error(`ACP steer did not confirm delivery (${stopReason ?? 'missing stop reason'})`),
        });
        if (!this.providerTurns?.isActive()) {
          if (accepted) await this.handlePromptResponseForTurn(response, turnGeneration, undefined, 'steer', outcome);
          else this.settlePromptTurnOutcome(null, turnGeneration);
        }
      },
      (error: unknown) => {
        transportWriteReceipt.cancel();
        this.adjustOutstandingSteerPrompts(turnGeneration, -1);
        const normalized = error instanceof Error ? error : new Error(String(error));
        resolveSettlement({
          kind: isAcpPromptRequestRejectedBeforeEffect(error) ? 'rejected_before_effect' : 'effect_may_have_occurred',
          error: normalized,
        });
        if (error instanceof RequestError) {
          if (!this.providerTurns?.isActive()) this.settlePromptTurnOutcome(null, turnGeneration);
          if (this.isTurnGenerationAwaitingAnswer(turnGeneration)) this.inFlightSteerHeldTurnGeneration = turnGeneration;
        } else if (this.isTurnGenerationAwaitingAnswer(turnGeneration)) {
          this.failPendingResponseWait(normalized);
          this.emit({ type: 'status', status: 'error', detail: normalized.message });
        }
      },
    ).catch((error: unknown) => {
      if (this.isTurnGenerationAwaitingAnswer(turnGeneration)) {
        this.failPendingResponseWait(error instanceof Error ? error : new Error(String(error)));
      }
    });
    const response = await Promise.race([
      settlement,
      transportWriteReceipt.written.then((): typeof transportWriteSentinel => transportWriteSentinel),
    ]);
    if (response === transportWriteSentinel) return { kind: 'submitted_to_transport', settlement };
    return response;
  }

  async setSessionMode(sessionId: SessionId, modeId: string, selection?: Readonly<{ ignoreUnavailable: boolean }>): Promise<void> {
    if (this.options.disableSessionModeUpdates) throw new Error('ACP native mode changes are unavailable');
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }
    if (!this.connection || !this.acpSessionId) {
      throw new Error('Session not started');
    }

    const normalizedSessionId = readNonBlankOpaqueIdentifier(sessionId) ?? '';
    if (!normalizedSessionId) {
      throw new Error('Session ID is required');
    }
    if (normalizedSessionId !== this.acpSessionId) {
      throw new Error('Session ID does not match the active ACP session');
    }
    const normalizedModeId = readNonBlankOpaqueIdentifier(modeId) ?? '';
    if (!normalizedModeId) {
      throw new Error('Mode ID is required');
    }

    const advertised = this.sessionModeState?.availableModes.some(mode => mode.id === normalizedModeId);
    if (this.restrictsSessionModes) {
      if (!advertised) {
        if (selection?.ignoreUnavailable) return;
        throw new Error('ACP session mode is unavailable');
      }
      if (this.sessionModeState?.currentModeId === normalizedModeId) return;
    }
    // Default means no explicit override unless the backend advertises that id.
    if (normalizedModeId === 'default' && !advertised) return;
    if (this.sessionModeState && !advertised) {
      throw new Error('ACP session mode is unavailable');
    }

    const request: SetSessionModeRequest = { sessionId: normalizedSessionId, modeId: normalizedModeId };
    await this.connection.peer.setSessionMode(request);

    if (this.restrictsSessionModes) {
      this.publishRestrictedSessionMode(normalizedModeId, false);
      return;
    }
    if (this.sessionModeState) {
      this.sessionModeState = { ...this.sessionModeState, currentModeId: normalizedModeId };
    }

    this.emit({ type: 'event', name: 'current_mode_update', payload: { currentModeId: normalizedModeId } });
  }

  async setSessionModel(
    sessionId: SessionId,
    modelId: string,
    requestMeta?: Readonly<Record<string, unknown>>,
    selection?: Readonly<{ allowUnlisted: boolean }>,
  ): Promise<void> {
    if (this.disposed) {
      throw new Error('Backend has been disposed');
    }
    if (!this.connection || !this.acpSessionId) {
      throw new Error('Session not started');
    }

    const normalizedSessionId = readNonBlankOpaqueIdentifier(sessionId) ?? '';
    if (!normalizedSessionId) {
      throw new Error('Session ID is required');
    }
    if (normalizedSessionId !== this.acpSessionId) {
      throw new Error('Session ID does not match the active ACP session');
    }

    const normalizedModelId = readNonBlankOpaqueIdentifier(modelId) ?? '';
    if (!normalizedModelId) {
      throw new Error('Model ID is required');
    }

    const resolvedUpdate = this.options.sessionModelAdapter?.resolveModelUpdate?.({
      modelId: normalizedModelId,
      modelState: this.sessionModelState,
    });
    // Resolve once before catalog admission so a native restart refusal reaches
    // the host. A codec result alone does not admit an unlisted model; a retired
    // id it maps onto an advertised model is admitted as that model.
    const isAdvertised = (id: string) => this.sessionModelState!.availableModels.some(model => model.id === id);
    if (selection && !selection.allowUnlisted
      && this.sessionModelState && this.sessionModelState.availableModels.length > 0
      && normalizedModelId !== this.sessionModelState.currentModelId
      && !isAdvertised(normalizedModelId)
      && !(resolvedUpdate?.configOptions && isAdvertised(resolvedUpdate.modelId))) {
      throw new PluginError({ code: 'acp_model_not_available',
        message: 'The requested model is not advertised by this Agent.' });
    }
    const providerModelId = resolvedUpdate?.modelId ?? normalizedModelId;
    const providerRequestMeta = resolvedUpdate?.requestMeta ?? requestMeta;

    const modelConfigOptionId = this.options.modelConfigOptionId
      ?? resolveSessionModelConfigOption(this.sessionConfigOptionsState ?? [])?.id;
    if (modelConfigOptionId) {
      await this.setSessionConfigOption(
        normalizedSessionId,
        modelConfigOptionId,
        providerModelId,
      );
      for (const [configId, valueId] of Object.entries(resolvedUpdate?.configOptions ?? {})) {
        await this.setSessionConfigOption(normalizedSessionId, configId, valueId);
      }
      return;
    }
    if (resolvedUpdate?.configOptions) {
      throw new PluginError({ code: 'acp_model_not_available',
        message: 'This Agent does not advertise a model config option for the requested model.' });
    }

    const response = await this.connection.peer.setSessionModelLegacy({
      sessionId: normalizedSessionId,
      modelId: providerModelId,
      ...(providerRequestMeta ? { _meta: providerRequestMeta } : {}),
    });
    let returnedState = this.options.prepareSessionModels
      ? await this.options.prepareSessionModels(response)
      : readSessionModelStateFromSessionResponse(response, this.options.projectModel);
    const observedCatalog = returnedState !== null;
    let fromLegacyAcknowledgement = false;
    // Legacy ACP set_model acknowledges success with an object containing only
    // optional metadata. It does not have to repeat the session/new catalog.
    if (
      !returnedState
      && !this.options.projectSetModelResponse
      && !this.options.projectSetModelResponseAwaitable
      && response !== null
      && typeof response === 'object'
      && !Array.isArray(response)
      && !('models' in response)
      && this.sessionModelState?.availableModels.some((model) => model.id === normalizedModelId)
    ) {
      fromLegacyAcknowledgement = true;
      returnedState = { ...this.sessionModelState, currentModelId: normalizedModelId };
    }
    if (
      !returnedState
      && (this.options.projectSetModelResponse
        || this.options.projectSetModelResponseAwaitable)
      && this.sessionModelState
    ) {
      const targetModel = this.sessionModelState.availableModels.find((model) => model.id === normalizedModelId);
      const projected = targetModel
        ? await this.projectSetModelResponse(response, providerModelId, providerRequestMeta ?? null, targetModel)
        : null;
      if (projected) {
        const candidate = readSessionModelStateFromSessionResponse({
          models: {
            currentModelId: normalizedModelId,
            availableModels: this.sessionModelState.availableModels.map((model) => (
              model.id === normalizedModelId ? projected : model
            )),
          },
        });
        if (candidate?.availableModels.some((model) => model.id === normalizedModelId)) {
          returnedState = candidate;
        }
      }
    }
    if (returnedState) {
      returnedState = this.options.sessionModelAdapter?.projectModelState?.({
        normalizedModelState: returnedState,
      }) ?? returnedState;
    }
    if (!returnedState) {
      throw new Error('ACP session/set_model did not return model state');
    }
    const projectedModelId = this.options.sessionModelAdapter?.projectModelId?.({
      modelId: providerModelId,
      modelState: returnedState,
    }) ?? normalizedModelId;
    if (returnedState.currentModelId !== projectedModelId) {
      throw new Error('ACP session/set_model returned a different current model');
    }
    const catalogChanged = returnedState.availableModels !== this.sessionModelState?.availableModels;
    this.sessionModelState = fromLegacyAcknowledgement
      ? { ...returnedState, currentModelEvidence: 'request_ack' }
      : returnedState;
    this.emit(observedCatalog
      ? { type: 'event', name: 'session_models_state', payload: returnedState }
      : { type: 'event', name: 'current_model_update', payload: {
          currentModelId: returnedState.currentModelId, catalogChanged,
        } });
  }

  /**
   * Wait for the response to complete (idle status after all chunks received)
   * Call this after sendPrompt to wait for Gemini to finish responding
   */
  private clearTrackedToolCall(toolCallId: string, reason: string): void {
    const wasActive = this.toolCalls.readCall(toolCallId) !== null;
    this.toolCalls.terminalizeCall(toolCallId, 'cancelled');
    if (wasActive) {
      logger.debug(
        `[AcpBackend] Terminalized tracked tool call ${toolCallId} after ${reason}. Active tool calls: ${this.toolCalls.activeCalls().length}`,
      );
    }

    if (this.toolCalls.activeCalls().length === 0) {
      // Tool completion often precedes trailing assistant message chunks. Respect the transport's
      // post-tool quiet period before emitting idle so `waitForResponseComplete()` does not settle
      // prematurely (especially for OpenCode-family agents).
      this.scheduleIdleStatusAfterToolCompletion();
    }
  }

  async waitForResponseComplete(timeoutMs?: number | null): Promise<void>;
  async waitForResponseComplete(timeoutMs?: number | null): Promise<AcpTurnOutcome | void> {
    if (this.responseCompletionError) {
      throw this.responseCompletionError;
    }
    if (this.pendingTurnOutcome) {
      const outcome = this.pendingTurnOutcome;
      this.pendingTurnOutcome = null;
      return outcome;
    }
    if (!this.waitingForResponse) {
      return; // Already completed or no prompt sent
    }

    return new Promise<AcpTurnOutcome | void>((resolve, reject) => {
      const rejectTimeout = () => {
        const error = new Error('Timeout waiting for response to complete');
        this.idleResolver = null;
        this.idleRejecter = null;
        this.waitingForResponse = false;
        this.prePromptResponseUpdateGuard = 'none';
        this.dropPromptTurnUpdatesUntilPromptResponse = false;
        this.pendingPromptResponseTurnGeneration = null;
        this.idleStatusDeferredUntilPromptResponse = false;
        this.closeCurrentTurnGeneration();
        this.lastTurnOutcome = { kind: 'failed', error };
        this.abortPendingPermissionsForCurrentTurn('ACP response wait timeout');
        this.clearActiveToolCallStateForTerminalTurn('response wait timeout');
        this.clearTurnTimers();
        this.clearResponseCompletionTimeout();
        reject(error);
      };

      // Treat the timeout as a stall budget. While the agent continues emitting session/update
      // traffic, `handleSessionUpdate()` will keep bumping this timeout forward.
      const stallTimeoutMs =
        typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
          ? Math.trunc(timeoutMs)
          : null;
      if (typeof stallTimeoutMs === 'number') {
        this.responseCompletionTimeoutMs = stallTimeoutMs;
        this.responseCompletionTimeoutRejecter = rejectTimeout;
        this.bumpResponseCompletionTimeout();
      } else {
        this.clearResponseCompletionTimeout();
        this.responseCompletionTimeoutMs = null;
        this.responseCompletionTimeoutRejecter = null;
      }

      this.idleResolver = (outcome?: AcpTurnOutcome) => {
        this.clearResponseCompletionTimeout();
        this.idleResolver = null;
        this.idleRejecter = null;
        this.waitingForResponse = false;
        resolve(outcome);
      };
      this.idleRejecter = (error: Error) => {
        this.clearResponseCompletionTimeout();
        this.clearTurnTimers();
        this.idleResolver = null;
        this.idleRejecter = null;
        this.waitingForResponse = false;
        reject(error);
      };
    });
  }

  async waitForTurnCompletion(timeoutMs?: number | null): Promise<void> {
    await this.waitForResponseComplete(timeoutMs);
  }

  /**
   * Helper to emit idle status and resolve any waiting promises
   */
  private finalizeIdleStatus(): void {
    if (this.postPromptCompletionIdleTimeout) {
      clearTimeout(this.postPromptCompletionIdleTimeout);
      this.postPromptCompletionIdleTimeout = null;
    }
    if (this.postIdleWithoutAssistantMessageTimeout) {
      clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
      this.postIdleWithoutAssistantMessageTimeout = null;
    }
    this.clearTurnTimers();
    this.clearResponseCompletionTimeout();
    this.emit({ type: 'status', status: 'idle' });
    this.clearActiveToolCallStateForTerminalTurn('idle finalization');
    this.closeCurrentTurnGeneration();
    // Avoid races where the idle signal arrives before `waitForResponseComplete()` starts waiting.
    // In that case, `idleResolver` is still null, so we must also clear `waitingForResponse` here.
    this.waitingForResponse = false;
    // Resolve any waiting promises
    if (this.idleResolver) {
      logger.debug('[AcpBackend] Resolving idle waiter');
      this.idleResolver();
    }
  }

  /**
   * Apply foreground idle heuristics only when no provider continuation owns completion and every
   * session/prompt of the turn (primary and steers) has answered: a steer's own response ends the turn.
   */
  private emitIdleStatus(): void {
    if (this.providerTurns?.isActive()) return;
    if (
      this.waitingForResponse
      && (this.pendingPromptResponseTurnGeneration === this.turnGeneration
        || this.countOutstandingSteerPrompts(this.turnGeneration) > 0)
    ) {
      this.idleStatusDeferredUntilPromptResponse = true;
      logger.debug('[AcpBackend] Deferring idle status until prompt response arrives');
      return;
    }

    const idleWithoutAssistantMessageTimeoutMs = resolveIdleWithoutAssistantMessageTimeoutMs(this.transport);
    const shouldDelayIdleResolution =
      this.waitingForResponse
      && !this.sawAssistantMessageSincePrompt
      && idleWithoutAssistantMessageTimeoutMs > 0;

    if (shouldDelayIdleResolution) {
      if (this.postIdleWithoutAssistantMessageTimeout) {
        clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
      }
      logger.debug(
        `[AcpBackend] Delaying idle resolution for ${idleWithoutAssistantMessageTimeoutMs}ms because no assistant message chunk has arrived yet`,
      );
      this.postIdleWithoutAssistantMessageTimeout = setTimeout(() => {
        this.postIdleWithoutAssistantMessageTimeout = null;
        if (this.responseCompletionError) return;
        if (!this.waitingForResponse) return;
        if (this.toolCalls.activeCalls().length > 0) return;
        if (this.sawAssistantMessageSincePrompt) return;
        logger.debug('[AcpBackend] Assistant message still absent after idle grace; finalizing idle status');
        this.finalizeIdleStatus();
      }, idleWithoutAssistantMessageTimeoutMs);
      this.postIdleWithoutAssistantMessageTimeout.unref?.();
      return;
    }

    this.finalizeIdleStatus();
  }

  /** Schedule foreground quiet-period completion without allowing tool inactivity to end a journal-owned continuation. */
  private scheduleIdleStatusAfterToolCompletion(): void {
    if (this.providerTurns?.isActive()) return;
    if (this.toolCalls.activeCalls().length > 0) return;
    // Tool terminalization is also used by failure/cancellation cleanup. Once the response owner
    // has stopped waiting, an on-idle callback must not resolve a still-installed waiter or emit a
    // later idle status over the terminal outcome.
    if (!this.waitingForResponse) return;

    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
      this.idleTimeout = null;
    }

    const idleTimeoutMs = resolvePostToolCallIdleTimeoutMs(this.transport);
    this.scheduleResponseIdleTimeout(() => {
      if (!this.waitingForResponse) return;
      if (this.toolCalls.activeCalls().length > 0) {
        logger.debug('[AcpBackend] Skipping post-tool idle emission because a tool call became active again');
        return;
      }
      logger.debug('[AcpBackend] Post-tool quiet period elapsed, emitting idle status');
      this.emitIdleStatus();
    }, idleTimeoutMs);
  }

  private scheduleResponseIdleTimeout(callback: () => void, delayMs: number): void {
    this.idleStatusDeferredUntilPromptResponse = false;
    const turnGeneration = this.turnGeneration;
    this.idleTimeout = setTimeout(() => {
      if (turnGeneration !== this.turnGeneration) return;
      this.idleTimeout = null;
      callback();
    }, delayMs);
    this.idleTimeout.unref?.();
  }

  /** Stop native work independently of publication, then recover through the canonical startup deadline. */
  private async cancelProviderSession(sessionId: string): Promise<void> {
    const cancelledTurnGeneration = this.turnGeneration;
    const foregroundCancellation = this.rawPromptRequest && this.connection
      ? this.connection.peer.cancel({ sessionId }).then(
        // As in cancelAcpSession: the prompt is stopped, not lost, when the connection closes before it showed any effect.
        () => { this.settlePendingPromptSubmissionEffect(cancelledTurnGeneration, 'completion'); },
        error => logger.debug('[AcpBackend] Foreground cancel before close failed', error))
      : undefined;
    this.failPendingResponseWait(makeAbortError('Cancelled by user'));
    const sourceStopped = this.stopProviderTurnSource();
    this.toolCalls.terminalizeTurn('cancelled');
    if (!this.connection) { await sourceStopped; return; }
    try {
      let restart = !this.negotiatedSessionCapabilities.closeSession;
      if (!restart) {
        try {
          const outcome = await withGracefulTeardownBound(Promise.all([
            this.connection.peer.closeSession({ sessionId }), foregroundCancellation,
          ]));
          restart = outcome === 'timed_out';
          if (restart) logger.warnLocalFile('[AcpBackend] Native session close timed out; restarting connection');
        } catch (error) {
          logger.warnLocalFile('[AcpBackend] Native session close failed; restarting connection', error);
          restart = true;
        }
      }
      if (this.disposed) {
        // Runner termination disposes concurrently with this cancellation; dispose owns native
        // close and process teardown, so reopening (and replaying) the session only delays Stop.
        await sourceStopped;
      } else if (restart) {
        if (foregroundCancellation) await withGracefulTeardownBound(foregroundCancellation);
        await this.cleanupInitializedProcessConnection({ graceMs: 250 });
        await sourceStopped;
        await this.loadSession(sessionId);
      } else {
        await sourceStopped;
        const response = await this.loadSessionOnCurrentConnection(
          sessionId, this.transport.getInitTimeout(), undefined, new AcpReplayCapture(),
        );
        this.rawPromptRequest = null;
        this.rawPromptRequestTurnGeneration = null;
        this.lastSelectedPermissionOptionIdByToolCallId.clear();
        this.toolCalls.reset();
        const initialSessionResponse = await this.applyInitialSessionMode(response, this.sessionModeState?.currentModeId);
        this.seedSessionModesFromSessionResponse(initialSessionResponse);
        await this.seedSessionModelsFromSessionResponse(initialSessionResponse);
        this.seedSessionConfigOptionsFromSessionResponse(initialSessionResponse);
        await this.providerTurns?.start();
      }
    } catch (error) {
      await this.cleanupInitializedProcessConnection({ graceMs: 250 });
      // Cleanup detaches the process/connection observers; explicitly retire unrecoverable runtimes.
      this.options.onConnectionLost?.({ detail: error instanceof Error ? error.message : String(error) });
      throw error;
    }
    this.finalizeTurnOutcome({ kind: 'aborted', stopReason: 'cancelled' });
    this.emit({ type: 'status', status: 'stopped', detail: 'Cancelled by user' });
  }

  /** Keep cancellation in charge of the session until it has released prompt ownership. */
  async cancel(sessionId: SessionId): Promise<void> {
    if (this.sessionCancellation) return this.sessionCancellation;
    const { promise: cancellation, resolve, reject } = Promise.withResolvers<void>();
    this.sessionCancellation = cancellation;
    void this.cancelCurrentSession(sessionId).then(resolve, reject);
    try {
      await cancellation;
    } finally {
      if (this.sessionCancellation === cancellation) this.sessionCancellation = null;
    }
  }

  private async cancelCurrentSession(sessionId: SessionId): Promise<void> {
    if (this.acpSessionId === sessionId && this.workspaceTerminal) {
      await this.workspaceTerminal.stopWhile(() => this.cancelAcpSession(sessionId));
    } else {
      await this.cancelAcpSession(sessionId);
    }
  }

  private async cancelAcpSession(sessionId: SessionId): Promise<void> {
    if (this.acpSessionId === sessionId && this.providerTurns?.isOpen()) {
      await this.cancelProviderSession(sessionId);
      return;
    }

    const cancelledTurnGeneration = this.turnGeneration;

    if (this.postPromptCompletionIdleTimeout) {
      clearTimeout(this.postPromptCompletionIdleTimeout);
      this.postPromptCompletionIdleTimeout = null;
    }
    if (this.postIdleWithoutAssistantMessageTimeout) {
      clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
      this.postIdleWithoutAssistantMessageTimeout = null;
    }
    this.clearTurnTimers();
    this.prePromptResponseUpdateGuard = 'none';
    this.dropPromptTurnUpdatesUntilPromptResponse = false;
    this.pendingPromptResponseTurnGeneration = null;
    this.idleStatusDeferredUntilPromptResponse = false;

    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
      this.idleTimeout = null;
    }

    this.toolCalls.terminalizeTurn('cancelled');

    const connection = this.connection;
    const acpSessionId = this.acpSessionId;
    const rawPromptRequest = this.rawPromptRequest;
    if (!connection || !acpSessionId) return;

    const cancelAcknowledged = connection.peer
      .cancel({ sessionId: acpSessionId })
      .then(
        () => true,
        (error) => {
          logger.debug('[AcpBackend] Error cancelling:', error);
          return false;
        },
      );
    const rawPromptSettled = rawPromptRequest
      ? rawPromptRequest.then(() => undefined, () => undefined)
      : Promise.resolve();
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const cancellationSettled = await Promise.race([
      cancelAcknowledged.then(async (acknowledged) => {
        if (acknowledged) return true;
        await rawPromptSettled;
        return false;
      }),
      new Promise<false>((resolve) => {
        timeout = setTimeout(() => resolve(false), 5_000);
        timeout.unref?.();
      }),
    ]);
    if (timeout) clearTimeout(timeout);

    let cleanedUpCancelledConnection = false;
    if (
      cancellationSettled
      && rawPromptRequest !== null
      && this.rawPromptRequest === rawPromptRequest
    ) {
      this.settlePendingPromptSubmissionEffect(cancelledTurnGeneration, 'completion');
      // An acknowledged ACP cancellation closes this turn's provider custody even when the
      // original prompt RPC settles later. Release only the local request owner so a successor
      // prompt can start; the old response remains fenced by its closed turn generation.
      this.rawPromptRequest = null;
      this.rawPromptRequestTurnGeneration = null;
    } else if (
      !cancellationSettled
      && this.connection === connection
      && this.acpSessionId === acpSessionId
    ) {
      await this.cleanupInitializedProcessConnection({ graceMs: 250 });
      cleanedUpCancelledConnection = true;
      if (this.rawPromptRequest === rawPromptRequest) {
        this.rawPromptRequest = null;
        this.rawPromptRequestTurnGeneration = null;
      }
    }

    if (
      this.turnGeneration === cancelledTurnGeneration
      && (
        cleanedUpCancelledConnection
        || (
          this.connection === connection
          && this.acpSessionId === acpSessionId
        )
      )
    ) {
      // Publish terminal turn state only after this cancellation has released
      // its raw prompt ownership. A permission denial otherwise lets the host
      // admit the next input while that exact prompt is still settling.
      if (this.waitingForResponse) {
        this.failPendingResponseWait(makeAbortError('Cancelled by user'));
      }
      this.emit({ type: 'status', status: 'stopped', detail: 'Cancelled by user' });
    }
  }

  /** Release native resources even when an observer rejects or cannot finish draining. */
  async dispose(options?: Readonly<{ preserveProviderSession: boolean }>): Promise<void> {
    if (this.disposed) return;

    logger.debug('[AcpBackend] Disposing backend');
    this.disposed = true;
    const sourceStopped = this.stopProviderTurnSource();
    this.providerTurnSourceEnv = {};

    if (this.waitingForResponse || this.responseCompletionTimeout) {
      this.failPendingResponseWait(makeAbortError('Backend disposed'));
      this.clearResponseCompletionTimeout();
    }

    // Try graceful shutdown first
    if (options?.preserveProviderSession !== true && this.connection && this.acpSessionId) {
      try {
        // Send cancel to stop any ongoing work
        await withGracefulTeardownBound(
          this.connection.peer.cancel({ sessionId: this.acpSessionId }),
        );
      } catch (error) {
        logger.debug('[AcpBackend] Error during graceful shutdown:', error);
      }
      // Killing the local process only releases local resources. An Agent that
      // negotiated `session/close` owns session resources beyond this process (a
      // remote/cloud session, a shared worker), so release them explicitly before
      // the transport goes away. A refusal or a silent peer must not hold up the
      // teardown below.
      if (this.negotiatedSessionCapabilities.closeSession) {
        try {
          const outcome = await withGracefulTeardownBound(
            this.connection.peer.closeSession({ sessionId: this.acpSessionId }),
          );
          if (outcome === 'timed_out') {
            // A peer that accepts `session/close` and never answers would
            // otherwise be indistinguishable from a completed release, so the
            // unreleased Agent-side session is reported on the daemon's
            // default-enabled debug log before teardown continues.
            logger.debug(
              '[AcpBackend] ACP session/close did not settle within the graceful teardown bound; continuing disposal',
              { agentName: this.options.agentName, sessionId: this.acpSessionId },
            );
          }
        } catch (error) {
          logger.debug('[AcpBackend] Error closing ACP session during shutdown:', error);
        }
      }
    }
    const connection = this.connection;
    const closeNetworkTransport = this.closeNetworkTransport;
    this.closeNetworkTransport = null;
    const processConnectionGraceMs = 1000;
    connection?.close(undefined, { timeoutMs: processConnectionGraceMs });
    closeNetworkTransport?.();

    // Kill the whole process tree (some ACP CLIs spawn child processes).
    if (this.supervised) {
      try {
        await this.supervised.dispose('caller');
      } catch (error) {
        logger.debug('[AcpBackend] Failed to kill process tree (non-fatal):', error);
      } finally {
        if (this.process instanceof SessionHolderChild) this.process.releaseTranscriptCredit();
        this.process = null;
        this.supervised = null;
      }
    }
    await connection?.closed.catch(() => undefined);
    await sourceStopped;

    // Clear timeouts
    if (this.postPromptCompletionIdleTimeout) {
      clearTimeout(this.postPromptCompletionIdleTimeout);
      this.postPromptCompletionIdleTimeout = null;
    }
    if (this.postIdleWithoutAssistantMessageTimeout) {
      clearTimeout(this.postIdleWithoutAssistantMessageTimeout);
      this.postIdleWithoutAssistantMessageTimeout = null;
    }
    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
      this.idleTimeout = null;
    }
    this.clearTurnTimers();
    this.pendingPromptResponseTurnGeneration = null;
    this.rawPromptRequest = null;
    this.rawPromptRequestTurnGeneration = null;
    this.idleStatusDeferredUntilPromptResponse = false;

    // Clear state
    this.listeners = [];
    this.connection = null;
    this.acpSessionId = null;
    this.toolCalls.dispose();
    this.pendingPermissions.clear();
    this.permissionToToolCallMap.clear();
    this.lastSelectedPermissionOptionIdByToolCallId.clear();
  }
}
