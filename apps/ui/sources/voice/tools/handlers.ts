import { buildAgentRequestSemanticSummary } from '@happier-dev/protocol/activity/agentRequestSummary';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { CurrentUiContextCommandInvokeInputSchema, CurrentUiContextReadInputSchema, getActionSpec, isVoiceSdkSafeActionSpec, listVoiceToolActionSpecs } from '@happier-dev/protocol/actions/actionSpecs';
import { SETTINGS_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/settingsDeclarationActionIdsV1';
import { parseSessionAwarenessListResultV1 } from '@happier-dev/protocol/sessions/awareness/action';
import { PluginContributionIdentityV1Schema } from '@happier-dev/protocol/plugins/contribution-identity';
import { ACTION_ID_FAMILIES_V1, APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, COMPUTER_CAPTURE_ACTION_ID, COMPUTER_INPUT_ACTION_ID, COMPUTER_RECORDING_ACTION_IDS_V1, CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID, CURRENT_UI_CONTEXT_READ_ACTION_ID, CURRENT_UI_CONTEXT_REVEAL_ACTION_ID, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_USER_ACTION_ANSWER_ACTION_ID_V1, isComputerVoiceShareActionId, isCurrentUiContextActionId, isScmActionIdV1, type ActionId, type ComputerVoiceShareActionId } from '@happier-dev/protocol/actions/actionIds';
import { EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID } from '@happier-dev/protocol/inputs/inputTypes';
import type { ExecutionRunOptionDetailV1 } from '@happier-dev/protocol/inputs/executionRunOptionDetailsV1';
import { MemorySearchResultV1Schema } from '@happier-dev/protocol/memory/memorySearch';
import { VoiceHeldItemV1Schema } from '@happier-dev/protocol/actions/specs/session/messages';
import { isBrowserVoiceActionIdV1 } from '@happier-dev/protocol/actions/actionIdsBrowser';
import { ComputerActionResultV1Schema } from '@happier-dev/protocol/computer/v1';
import { deriveActionChildRequestIdV1 } from '@happier-dev/protocol/workflows/workflowInvocationIdentityV1';
import { readSessionMemoryEnabledV1 } from '@happier-dev/protocol/sessions/context/sessionContextV1';
import type { VoiceAgentHandle } from '@/voice/agent/types';
import { executeCurrentUiContextAction, projectCurrentUiContextActionOutcome, readCurrentUiContextActionReader } from '@/components/appShell/currentUiContext/currentUiContextActionRuntime';
import { actionInputIssueFailure, actionInputValidationFailure } from '@happier-dev/protocol/actions/executor/actionInputValidation';
import { projectSessionReferenceFailure } from '@happier-dev/protocol/actions/executor/sessionScope';
import type { projectSessionSpawnNewActionResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import type { SessionExecutionTargetV1 } from '@happier-dev/protocol/sessions/creation/sessionExecutionTargetV1';
import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { resolveSessionProjectKeyV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import {
  PluginUiJsonValueV1Schema,
  type CurrentUiContextReadResultV1,
  type PluginUiJsonValueV1,
} from '@happier-dev/protocol/plugins/ui';

import { sync } from '@/sync/sync';
import { storage } from '@/sync/domains/state/storage';
import type { Session } from '@/sync/domains/state/storageTypes';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import { readCurrentProjectAccountRows, readProjectAccountWorkspaceRefs } from '@/sync/domains/workspaces/projectAccountRows';
import { admitProjectWorkspaceCensusForSubject } from '@/sync/domains/workspaces/projectWorkspaceCensusAdmission';
import { workspaceRefResolutionContextV1 } from '@/sync/domains/workspaces/workspaceRefs';
import { readStoredSessionMessages } from "@happier-dev/session-core/messages";
import {
  listPendingSessionRequests,
  type SessionPendingRequest,
} from '@/sync/domains/session/pending/listPendingSessionRequests';
import {
  resolveSessionListLookupSessionServerScopeFromState,
} from '@/sync/domains/session/listing/sessionListLookupState';
import {
  createFrontDoorActionExecute,
  requireActionSuccess,
} from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { randomUUID } from '@/platform/randomUUID';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { resolvePreferredServerIdForSessionId } from '@/sync/runtime/orchestration/serverScopedRpc/resolvePreferredServerIdForSessionId';
import { resolveAskUserQuestionDecisionAnswers } from '@/voice/requests/resolveAskUserQuestionDecisionAnswers';
import { areSessionAddressesEqual, normalizeSessionAddress, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { VoiceSessionBinding } from '@/voice/binding/voiceConversationBindingTypes';
import { isVoiceConversationSystemSessionMetadata } from '@happier-dev/protocol/voice/sessionBinding';
import { readVoiceSessionOwnerMetadataFromState } from '@/voice/shared/readVoiceSessionOwnerMetadata';
import { resolveVoiceContextSessionFromState } from '@/voice/context/resolveVoiceContextSession';
import { resolveVoiceActionSessionReferenceFromAdmittedCorpus } from './actionImpl/resolveVoiceActionSessionReference';
import { describeVoiceCurrentUi, type VoiceCurrentUiToolPort } from './currentUiContextToolPort';
import { resolveVoiceActionExecution, resolveVoiceExecutionSpec, VOICE_ACTION_EXECUTE_TOOL_NAME } from './voiceActionExecution';
import { isVoiceActionAvailableInState } from './resolveDisabledVoiceActionIds';
import { t } from '@/text';
import { jsonError, jsonOk, serializeVoiceActionExecuteResult, voiceToolDiscoveryResultByteBudget, type VoiceSpawnObservedSession } from './voiceActionResult';
import { announceVoiceApprovalTap, announceVoiceReplyAwaited, executeSpokenAction, includeBrowserReview, withSpokenActionAuthority, type SpokenActionTurnOrigin } from './executeSpokenAction';
import { createVoiceSpokenDecisionLedger, isVoiceActionApprovalPending, readLocalVoiceSpokenDecisionLedger, recordVoiceSpokenDecisionRequestsFromResult, resolveVoiceSpokenDecisionRequestKey, type VoiceSpokenDecisionLedger } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import { placeMemoryHits } from './actionImpl/placeMemoryHits';
import { bindVoiceSessionSpawnInput } from './actionImpl/bindSessionSpawnInput';
import { readVoiceSpawnAlternative } from './actionImpl/sessionSpawnAlternative';
import { readSessionSpawnNewFailure } from '@/sync/ops/actions/sessionSpawnFailurePresentation';
import type { VoiceHostTextPlayback } from '@happier-dev/plugin-sdk/voice/client';
import { VOICE_AGENT_SELECTION_UNAVAILABLE_ERROR_CODE } from '@/voice/agent/projectVoiceConfiguredAgentTarget';
import { classifyVoiceMachineError, type VoiceMachineError } from '@/voice/runtime/machine/voiceMachineError';
import type { AttachImage } from './realtimeToolBarrier';
import { captureVisualTools, readAdmittedVisualTurn } from '@/voice/visual/voiceVisualTurn';
import { isVoiceBrowserReviewId } from '@/voice/visual/voiceBrowserWork';
import type { AskVoiceApproval } from '@/voice/visual/voiceWaitingRequest';
import { getRegisteredVoiceVisualFeature } from '@/voice/session/voiceSessionStore';
import { readVoicePrivacySettings } from '@/sync/domains/settings/readVoicePrivacySettings';
import { getVoiceContextFormatterPrefs, selectVoiceCanApproveRequests } from '@/voice/context/voiceContextPrefs';
import { formatUserActionRequest } from '@/voice/context/contextFormatters';

export { serializeVoiceActionExecuteResult } from './voiceActionResult';
export { admitVoiceVisualTurn, finishVoiceVisualTurn } from '@/voice/visual/voiceVisualTurn';

type AgentRequestKind = SessionPendingRequest['kind'];
type PendingVoiceRequest = Readonly<{
  requestId: string;
  toolName: string;
  requestKind: AgentRequestKind;
}>;

export type VoiceToolEffectClass = 'read_only' | 'mutation' | 'external';

export type VoiceToolInvocationContext = Readonly<{
  signal?: AbortSignal;
  /** The person stopped this reply: a request still waiting for them is taken back, an effect already sent goes on. */
  stopSignal?: AbortSignal;
  effectId?: string;
  callId?: string;
  /** Host-captured Home scope; never accepted from tool arguments. */
  serverId?: string | null;
  /** Origin captured by the host turn runner; never accepted from tool arguments. */
  turnOrigin?: SpokenActionTurnOrigin;
  /** Host-captured monotonic person turn sequence for spoken decision proof. */
  personTurnSeq?: number;
  /** Shared by the calls in one admitted turn, including calls after a prior effect. */
  browserTurn?: object;
  attachImage?: AttachImage;
  /** The caller shows and settles an approval itself, so it does not wait with the call. */
  approvalStaysWithCaller?: true;
}>;

export type VoiceToolHandler = (parameters: unknown, context?: VoiceToolInvocationContext) => Promise<string>;

function normalizeId(raw: unknown): string {
  return String(raw ?? '').trim();
}

function resolveVoiceActionRequestId(context: VoiceToolInvocationContext | undefined): string | null {
  return normalizeId(context?.effectId) || normalizeId(context?.callId) || null;
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function resolveBoundMemoryProject(state: ReturnType<typeof storage.getState>, address: SessionAddress) {
  const session = resolveVoiceContextSessionFromState(address, state);
  if (!session) return null;
  const rows = readCurrentProjectAccountRows(state);
  const census = admitProjectWorkspaceCensusForSubject({
    subject: { kind: 'session', ownerAccountId: session.ownerAccountId, access: session.access, accessLevel: session.accessLevel },
    rowServerId: address.serverId, censusServerId: rows?.scope.serverId, viewerAccountId: rows?.scope.accountId,
    workspaceRefs: readProjectAccountWorkspaceRefs(state), sessionProjectKeyResolver: rows?.sessionProjectKeyResolver,
  });
  const metadata = census.workspaceRefs && readVoiceSessionOwnerMetadataFromState(state, address);
  if (!metadata) return null;
  const lookup = { ...metadata, machineId: resolveSessionMachineId(metadata) };
  const project = census.sessionProjectKeyResolver
    ? census.sessionProjectKeyResolver(lookup, address.serverId)
    : resolveSessionProjectKeyV1(lookup, address.serverId, census.workspaceRefs, workspaceRefResolutionContextV1());
  return project.kind === 'resolved' ? project.projectKey : null;
}

type VoiceActionInvocationInput = Readonly<{
  action: ReturnType<typeof PluginContributionIdentityV1Schema.parse>;
  input?: PluginUiJsonValueV1;
}>;

/**
 * ActionSpec deliberately exposes a heterogeneous input-schema union, so its
 * successful parse data is `unknown` at this boundary. Re-narrow the already
 * validated value through the canonical field schemas instead of giving the
 * Voice effect bridge an unchecked local cast.
 */
function readVoiceActionInvocationInput(value: unknown): VoiceActionInvocationInput | null {
  const record = asPlainObject(value);
  if (!record) return null;
  const action = PluginContributionIdentityV1Schema.safeParse(record.action);
  if (!action.success) return null;
  if (record.input === undefined) return { action: action.data };
  const input = PluginUiJsonValueV1Schema.safeParse(record.input);
  return input.success ? { action: action.data, input: input.data } : null;
}


function asSession(value: unknown): Session | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Session
    : null;
}

function toPendingVoiceRequest(request: SessionPendingRequest): PendingVoiceRequest {
  return {
    requestId: request.id,
    toolName: request.tool,
    requestKind: request.kind,
  };
}

function getPendingRequestsForSession(sessionId: string, session: unknown): PendingVoiceRequest[] {
  const messages = readStoredSessionMessages(storage.getState() as any, sessionId);
  const candidateSession = asSession(session);
  if (!candidateSession) {
    return [];
  }

  return listPendingSessionRequests(candidateSession, messages).map(toPendingVoiceRequest);
}

function listMatchingPendingRequestsAcrossSessions(
  kind: AgentRequestKind,
  explicitRequestId: unknown,
): Array<Readonly<{ sessionId: string; requestId: string }>> {
  const explicit = normalizeId(explicitRequestId);
  const sessions = (storage.getState() as any)?.sessions ?? {};
  const matches: Array<Readonly<{ sessionId: string; requestId: string }>> = [];

  for (const [sessionId, session] of Object.entries(sessions)) {
    const normalizedSessionId = normalizeId(sessionId);
    if (!normalizedSessionId) continue;
    const requests = getPendingRequestsForSession(normalizedSessionId, session).filter((request) => request.requestKind === kind);
    for (const request of requests) {
      if (explicit && request.requestId !== explicit) continue;
      matches.push({ sessionId: normalizedSessionId, requestId: request.requestId });
    }
  }

  return matches.filter((entry) => entry.sessionId.length > 0);
}

const ACTION_INVOKE_ACTION_ID: ActionId = 'action.invoke';

const CURRENT_UI_CONTEXT_READ_TOOL_NAME = String(
  getActionSpec(CURRENT_UI_CONTEXT_READ_ACTION_ID).bindings?.voiceClientToolName ?? '',
).trim();
const CURRENT_UI_CONTEXT_COMMAND_INVOKE_TOOL_NAME = String(
  getActionSpec(CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID).bindings?.voiceClientToolName ?? '',
).trim();
const ACTION_INVOKE_TOOL_NAME = String(
  getActionSpec(ACTION_INVOKE_ACTION_ID).bindings?.voiceClientToolName ?? '',
).trim();

export function hasRequiredVoiceCurrentUiPort(actionId: ActionId, port: VoiceCurrentUiToolPort | undefined): boolean {
  if (!isCurrentUiContextActionId(actionId)) return true;
  if (!port) return false;
  return actionId !== CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID || typeof port.invokeCurrentUiCommand === 'function';
}

function classifyVoiceEffect(sideEffectClass: NonNullable<ReturnType<typeof resolveVoiceExecutionSpec>>['sideEffectClass'] | undefined): VoiceToolEffectClass {
  if (!sideEffectClass) return 'external';
  if (sideEffectClass === 'none' || sideEffectClass === 'read') return 'read_only';
  if (sideEffectClass === 'external') return 'external';
  return 'mutation';
}

export function resolveVoiceToolEffectClass(toolName: string, parameters?: unknown): VoiceToolEffectClass {
  return classifyVoiceEffect(resolveVoiceExecutionSpec(toolName, parameters)?.sideEffectClass);
}

/** Stopped, declined, or a call Voice can correct from the named fields. */
const COMPUTER_INPUT_ANSWERS_WITH_THEIR_OWN_WORDS: ReadonlySet<string> = new Set(['tool_cancelled', 'approval_rejected', 'invalid_tool_call', 'invalid_parameters']);

/** Marks that did not reach the picture are a refusal Voice says as such, never a success it can mistake for a drawing. */
function explainRefusedDrawing(result: ActionExecuteResult): ActionExecuteResult {
  const missing = result.ok && asPlainObject(result.result)?.status === 'unavailable';
  if (result.ok && !missing) return result;
  return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable', ...(result.ok ? {} : result), details: {
    ...(result.ok ? {} : asPlainObject(result.details)),
    explanation: missing ? "I didn't draw anything: that picture is no longer the one on show, so I need to look again."
      : "I didn't draw anything on the picture.",
  } };
}

/** What the person hears when a press or typing was refused: a bare code was told as done. */
function formatVoiceComputerInputRefusal(code: string, access: 'see' | 'use' | undefined): string {
  if (access === 'see') {
    return `I didn't press or type anything, because I can only look at this. To let me use it, stop sharing and share it with Voice again with "${t('computerUse.picker.accessValue')}" on.`;
  }
  if (code === 'human_interrupted') return "I didn't press or type anything, because you have control. Say \"continue\" to hand it back to me.";
  if (code === 'observation_required' || code === 'stale_capture') return "I haven't pressed or typed anything yet. The window may have changed, so I need a new picture of it first.";
  return "That didn't work. I can't say that anything was pressed or typed.";
}

export function createVoiceToolHandlers(
  deps: Readonly<{
    /**
     * The host's Session resolver. It may acquire the authorized corpus, so the
     * result is awaited here; a host that already holds the answer may return it
     * directly rather than being forced to wrap it.
     */
    resolveSessionId: (explicitSessionId?: string | null) => string | null | Promise<string | null>;
    currentSessionAddress?: SessionAddress | null;
    /** Read the working binding at call time when the handler outlives a target selection. */
    resolveCurrentSessionAddress?: () => Promise<SessionAddress | null>;
    /** Host-owned conversation identity; Session metadata owns its carrier role. */
    voiceSessionBinding?: VoiceSessionBinding | null;
    /** Admitted conversation Home when global Voice has no coding Session. */
    currentServerId?: string | null;
    /** Start-admitted execution context; explicit tool operands still take precedence. */
    currentExecutionTarget?: SessionExecutionTargetV1 | null;
    currentUiContext?: VoiceCurrentUiToolPort;
    /** Reads the existing handle after first-turn Run initialization; never starts a Run. */
    readVoiceAgentHandle?: () => VoiceAgentHandle | undefined;
    /** Undefined uses Local's host-owned tool-result playback. */
    playHostText?: VoiceHostTextPlayback;
    /** Present a setup refusal through the connected attempt's existing recovery owner. */
    onSetupRequired?: (error: VoiceMachineError) => void;
    /** Conversation-scoped host ledger binding spoken approval/permission decisions to a follow-up person turn. */
    decisionLedger?: VoiceSpokenDecisionLedger;
  }>,
): Readonly<Record<string, VoiceToolHandler>> {
  const defaultDecisionLedger = deps.decisionLedger ?? createVoiceSpokenDecisionLedger();
  const resolveDecisionLedger = (): VoiceSpokenDecisionLedger => (
    deps.decisionLedger
    ?? readLocalVoiceSpokenDecisionLedger(deps.readVoiceAgentHandle?.())
    ?? defaultDecisionLedger
  );
  const conversationAddress = deps.voiceSessionBinding?.conversationSessionAddress;
  const carrierAddress = conversationAddress && isVoiceConversationSystemSessionMetadata(
    readVoiceSessionOwnerMetadataFromState(storage.getState(), conversationAddress),
  ) ? conversationAddress : null;
  const resolveSessionIdOrError = async (
    explicitSessionId?: string | null,
  ): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }> => {
    const sessionId = explicitSessionId || !deps.resolveCurrentSessionAddress
      ? await deps.resolveSessionId(explicitSessionId) : (await deps.resolveCurrentSessionAddress())?.sessionId;
    if (!sessionId) return { ok: false, error: 'error (no active session)' };
    return { ok: true, sessionId };
  };

  const selectPendingRequestId = (
    sessionId: string,
    session: unknown,
    kind: AgentRequestKind,
    explicitRequestId: unknown,
  ): { ok: true; requestId: string } | { ok: false; errorCode: string; payload?: Record<string, unknown> } => {
    const requests = getPendingRequestsForSession(sessionId, session).filter((request) => request.requestKind === kind);
    const explicit = normalizeId(explicitRequestId);
    if (explicit) {
      const exists = requests.some((request) => request.requestId === explicit);
      if (!exists) {
        return { ok: false, errorCode: 'permission_request_not_found', payload: { requestId: explicit } };
      }
      return { ok: true, requestId: explicit };
    }
    if (requests.length === 1) {
      return { ok: true, requestId: requests[0]!.requestId };
    }
    if (requests.length > 1) {
      return {
        ok: false,
        errorCode: kind === 'user_action' ? 'multiple_user_action_requests' : 'multiple_permission_requests',
        payload: { requestIds: requests.map((request) => request.requestId) },
      };
    }
    return { ok: false, errorCode: 'no_permission_request' };
  };

  const resolvePendingRequestRecord = (
    sessionId: string,
    session: unknown,
    kind: AgentRequestKind,
    requestId: string,
  ) => {
    const candidateSession = asSession(session);
    if (!candidateSession) return null;
    const messages = readStoredSessionMessages(storage.getState() as any, sessionId);
    return listPendingSessionRequests(candidateSession, messages)
      .find((request) => request.kind === kind && request.id === requestId) ?? null;
  };

  const resolvePendingRequestSession = async (
    resolvedSessionId: string,
    kind: AgentRequestKind,
    explicitRequestId: unknown,
    opts?: Readonly<{ explicitSessionIdProvided?: boolean }>,
  ): Promise<
    | { ok: true; sessionId: string; requestId: string }
    | { ok: false; errorCode: string; payload?: Record<string, unknown> }
  > => {
    const sessions = (storage.getState() as any)?.sessions ?? {};
    const resolvedSession = sessions?.[resolvedSessionId] ?? null;
    const selected = selectPendingRequestId(resolvedSessionId, resolvedSession, kind, explicitRequestId);
    if (selected.ok) {
      return { ok: true, sessionId: resolvedSessionId, requestId: selected.requestId };
    }

    let notFound: Exclude<typeof selected, { ok: true }> = selected;
    if (selected.errorCode === 'no_permission_request') {
      const ensureVisible = (sync as any).ensureSessionVisibleForMessageRoute;
      const refreshSessionMessages = (sync as any).refreshSessionMessages;
      await Promise.all([
        typeof ensureVisible === 'function'
          ? Promise.resolve(ensureVisible(resolvedSessionId, { forceRefresh: true })).catch(() => {})
          : undefined,
        typeof refreshSessionMessages === 'function'
          // The person waits for this answer; an unreadable transcript keeps retrying behind it.
          ? Promise.resolve(refreshSessionMessages(resolvedSessionId, { settleOnFirstAttempt: true })).catch(() => {
              notFound = { ok: false, errorCode: 'session_unavailable' };
            })
          : undefined,
      ]);
      const refreshedSessions = (storage.getState() as any)?.sessions ?? {};
      const refreshedResolvedSession = refreshedSessions?.[resolvedSessionId] ?? null;
      const refreshedSelected = selectPendingRequestId(resolvedSessionId, refreshedResolvedSession, kind, explicitRequestId);
      if (refreshedSelected.ok) {
        return { ok: true, sessionId: resolvedSessionId, requestId: refreshedSelected.requestId };
      }
      if (refreshedSelected.errorCode !== 'no_permission_request') {
        return refreshedSelected;
      }
    }

    if (opts?.explicitSessionIdProvided === true || selected.errorCode !== 'no_permission_request') {
      return notFound;
    }

    const matches = listMatchingPendingRequestsAcrossSessions(kind, explicitRequestId);
    if (matches.length === 0) {
      return notFound;
    }

    return {
      ok: false,
      errorCode: 'request_not_in_current_session',
      payload: { sessionIds: Array.from(new Set(matches.map((entry) => entry.sessionId))) },
    };
  };

  const actionExecuteOptions = {
    admittedVoiceBinding: {
      sessionAddress: deps.resolveCurrentSessionAddress ?? deps.currentSessionAddress ?? null,
      ...(deps.readVoiceAgentHandle ? {
        readInvocation: () => deps.readVoiceAgentHandle?.()?.actionInvocation,
      } : {}),
    },
    ...(deps.playHostText ? { onBlockingApprovalPending: ({ voiceApprovalGuidance, signal }) =>
      announceVoiceApprovalTap(voiceApprovalGuidance, deps.playHostText, signal) } : {}),
    onSessionReplyAwaited: signal => announceVoiceReplyAwaited(deps.playHostText, signal),
    admitSessionMessageTarget: ({ serverId, sessionId }) => {
      return areSessionAddressesEqual(
        carrierAddress,
        normalizeSessionAddress(serverId, sessionId),
      ) ? { ok: false, errorCode: 'voice_conversation_target_forbidden',
        error: 'This Voice conversation cannot receive coding requests. Choose a coding Session.' } : null;
    },
    resolveSessionReference: ({ sessionId, sessionTitle, context, signal }) =>
      resolveVoiceActionSessionReferenceFromAdmittedCorpus({ sessionId, sessionTitle, serverId: context.serverId, signal }),
    resolveServerIdForSessionId: (sessionId: string) => resolvePreferredServerIdForSessionId(sessionId) ?? null,
    resolveServerNameForSessionId: (sessionId: string) => resolveSessionListLookupSessionServerScopeFromState(storage.getState(), sessionId)?.serverName ?? null,
    listContributedActionDefinitions: selection => (
      readInvocationUiContext()?.listCurrentContributedActionDefinitions?.(undefined, selection) ?? []
    ),
    readContributedActionSchemas: async (id, signal) => (
      await readInvocationUiContext()?.readCurrentContributedActionSchemas?.(id, signal) ?? null
    ),
    uiCurrentContextAction: async request => {
      const port = readInvocationUiContext();
      return executeCurrentUiContextAction(request, { execute: actionExecute, context: request.context }, port ?? null);
    },
    // Runtime/privacy only: the executor owns effective profiled Actions settings.
    isActionEnabled: actionId => (deps.readVoiceAgentHandle || hasRequiredVoiceCurrentUiPort(actionId, deps.currentUiContext))
      && isVoiceActionAvailableInState(storage.getState(), actionId),
    readSessionMemoryEnabled: context => {
      const target = normalizeSessionAddress(context.serverId, context.defaultSessionId);
      return target ? readSessionMemoryEnabledV1(readVoiceSessionOwnerMetadataFromState(storage.getState(), target)) : undefined;
    },
  } satisfies NonNullable<Parameters<typeof createFrontDoorActionExecute>[1]>;
  const actionExecute = createFrontDoorActionExecute(undefined, actionExecuteOptions);

  function readToolAccountScope(ctx: VoiceToolInvocationContext | undefined) {
    const scope = deps.readVoiceAgentHandle?.()?.accountLifetime.scope ?? storage.getState().profileScope;
    const serverId = ctx?.serverId ?? deps.currentServerId;
    return scope && (!serverId || areServerProfileIdentifiersEquivalent(serverId, scope.serverId)) ? scope : null;
  }

  async function readTurnVisualTools(ctx: VoiceToolInvocationContext | undefined) {
    if (!ctx?.personTurnSeq || ctx.signal?.aborted) return null;
    const seq = ctx.personTurnSeq;
    const ledger = resolveDecisionLedger();
    if (seq !== ledger.currentPersonTurnSeq()) return null;
    const held = await readAdmittedVisualTurn(ledger, seq);
    const serverId = ctx.serverId ?? deps.currentServerId;
    return held && !ctx.signal?.aborted && (!serverId || areServerProfileIdentifiersEquivalent(serverId, held.scope.serverId)) ? held : null;
  }

  const execute = async (
    actionId: ActionId,
    parameters: unknown,
    ctx?: VoiceToolInvocationContext,
    canonicalResult = false,
    invocationExecute = actionExecute,
  ): Promise<string> => {
    let input = asPlainObject(parameters ?? {});
    if (isBrowserVoiceActionIdV1(actionId)) {
      if (ctx?.signal?.aborted) return jsonError('tool_cancelled');
      const held = await readTurnVisualTools(ctx);
      const execute = held?.feature.bindMountedBrowserTools(held.browser, invocationExecute);
      const requestId = resolveVoiceActionRequestId(ctx);
      const result = execute ? await execute(actionId, parameters,
        requestId ?? (classifyVoiceEffect(getActionSpec(actionId).sideEffectClass) === 'read_only'
          ? randomUUID() : ''), ctx?.signal, ctx?.stopSignal)
        : { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable' };
      if (result.ok && result.voiceApprovalGuidance === 'spoken_decision' && !isVoiceBrowserReviewId(asPlainObject(result.result)?.artifactId)) {
        recordVoiceSpokenDecisionRequestsFromResult(resolveDecisionLedger(), actionId, result);
      }
      return serializeVoiceActionExecuteResult(actionId, result, { canonicalResult });
    }
    const computer = isComputerVoiceShareActionId(actionId);
    if (computer || (ACTION_ID_FAMILIES_V1.media_annotation as readonly ActionId[]).includes(actionId)) {
      const scopeForAnnotation = computer ? null : readToolAccountScope(ctx);
      const held = await (computer ? readTurnVisualTools(ctx) : scopeForAnnotation && captureVisualTools(scopeForAnnotation));
      const format = (result: ActionExecuteResult) => serializeVoiceActionExecuteResult(actionId, result, { canonicalResult });
      if (!held) {
        return format({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' });
      }
      const { feature, scope } = held;
      if (!computer) {
        // One check against the schema Voice was given; the scope of the shared picture is bound here.
        const operands = getActionSpec(actionId).surfaceBindings?.voice?.inputSchema?.safeParse(input);
        const result = operands?.success === false ? actionInputValidationFailure(operands.error)
          : await executeSpokenAction(invocationExecute, actionId, { ...input, scope }, {
            surface: 'voice', voiceActionTransport: 'mounted_client', authority: 'account_automation',
            defaultSessionId: null, serverId: scope.serverId, expectedAccountId: scope.accountId,
            actionRequestId: resolveVoiceActionRequestId(ctx) ?? undefined, signal: ctx?.signal,
          }, ctx?.turnOrigin, deps.playHostText);
        return format(actionId === 'media.annotation.apply' ? explainRefusedDrawing(result) : result);
      }
      const requestId = resolveVoiceActionRequestId(ctx);
      const decisionTurn = { ledger: resolveDecisionLedger(), personTurnSeq: ctx?.personTurnSeq };
      const share = held.computer;
      const runComputer = (id: ComputerVoiceShareActionId, operands: Readonly<Record<string, unknown>>, refresh = false) => {
        const recordingStart = id === COMPUTER_RECORDING_ACTION_IDS_V1.start;
        const actionRequestId = requestId && refresh ? deriveActionChildRequestIdV1({
          parentActionId: actionId, childActionId: id, parentRequestId: requestId, position: 0,
        }) : requestId ?? (recordingStart ? randomUUID() : undefined);
        const run = (callSignal: AbortSignal | undefined, ask?: AskVoiceApproval, onAnswered = () => {}) =>
          feature.executeComputerAction(id, operands, scope, async (boundOperands, { account, machineId, signal }) => {
            const result = await executeSpokenAction(invocationExecute, id, boundOperands, {
              surface: 'voice', voiceActionTransport: 'mounted_client', authority: 'account_automation',
              defaultSessionId: null, serverId: account.serverId, expectedAccountId: account.accountId,
              externalActionTarget: { kind: 'machine', machineId }, actionRequestId, ...(ask && recordingStart ? {} : { signal }),
            }, ctx?.turnOrigin, deps.playHostText, decisionTurn);
            if (!ask || !share || !actionRequestId) return result;
            // A start that was sent is always followed to its answer: a call that ended meanwhile still has a recording to stop.
            const [{ settleAskedAction }, { readSpokenApprovalQuestion }] = await Promise.all([
              import('@/voice/visual/voiceWaitingRequest'), import('@/voice/context/spokenApprovalQuestion')]);
            const { settings } = storage.getState();
            const started = await settleAskedAction({ result, actionId: id, requestId: actionRequestId, scope: account, ask, onAnswered,
              ...(!recordingStart && ctx?.turnOrigin === 'person' && selectVoiceCanApproveRequests(settings) ? { readSpokenQuestion: (artifactId, reading) =>
                readSpokenApprovalQuestion({ artifactId, account: reading, input: operands, prefs: readVoicePrivacySettings(settings) }) } : {}) });
            if (recordingStart && started.ok) feature.followComputerRecording(share, started.result, operands.durationMs);
            return started;
          }, callSignal, share, refresh);
        // How input ended, for the card. Taken back, it is no failure to show.
        const settleInput = (result: ActionExecuteResult) => {
          const sent = result.ok && id === COMPUTER_INPUT_ACTION_ID ? ComputerActionResultV1Schema.safeParse(result.result) : null;
          if (share && sent?.success) feature.publishComputerControlResult(share, { ok: true, value: sent.data });
          else if (share && !result.ok && id === COMPUTER_INPUT_ACTION_ID) {
            feature.publishComputerControlResult(share, { ok: false, code: result.errorCode, actionFailure: result });
          }
          return result;
        };
        // The person may be asked first. The picture after a step belongs to that step, and ending a recording asks nobody.
        return share && actionRequestId && !refresh && id !== COMPUTER_RECORDING_ACTION_IDS_V1.stop
          ? feature.waitingRequests.follow({ actionId: id, input: operands, signal: ctx?.signal, stopSignal: ctx?.stopSignal,
            subject: share.signal, cardKey: id, run: async ({ signal, ask, isWanted, onSending }) => {
              const result = await run(signal, ask, onSending);
              return result.ok || isWanted() ? settleInput(result) : result;
            } })
          : run(ctx?.signal).then(settleInput);
      };
      const stopsRecording = actionId === COMPUTER_RECORDING_ACTION_IDS_V1.stop;
      const recording = stopsRecording ? feature.readComputerRecording() : null;
      if (stopsRecording && (!recording || recording.sourceId !== share?.sourceId)) {
        return format({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' });
      }
      const result = await runComputer(actionId, recording ? { recordingId: recording.recordingId } : input ?? {});
      if (stopsRecording && share && result.ok) feature.followComputerRecording(share, result.result);
      const settlement = result.ok && actionId === COMPUTER_INPUT_ACTION_ID ? ComputerActionResultV1Schema.safeParse(result.result) : null;
      const refusedInput = actionId !== COMPUTER_INPUT_ACTION_ID ? null
        : !result.ok ? result.errorCode : settlement?.success && settlement.data.status === 'failed' ? settlement.data.code : null;
      if (refusedInput && !COMPUTER_INPUT_ANSWERS_WITH_THEIR_OWN_WORDS.has(refusedInput)) {
        return format({ ok: false, errorCode: refusedInput, error: refusedInput, ...(result.ok ? {} : result), details: {
          ...(result.ok ? {} : asPlainObject(result.details)),
          explanation: formatVoiceComputerInputRefusal(refusedInput, share?.access),
        } });
      }
      if (!result.ok || !held.computer) return format(result);
      const capture = actionId === COMPUTER_CAPTURE_ACTION_ID;
      const sentInput = settlement?.success && (settlement.data.status === 'dispatched' || settlement.data.status === 'verified');
      const value = asPlainObject(result.result);
      if (!value || (!sentInput && !(capture && value.status === 'captured'))) return format(result);
      try {
        const fresh = sentInput ? await runComputer(COMPUTER_CAPTURE_ACTION_ID, {}, true) : result;
        if (!ctx?.attachImage) return format({ ...result, result: { ...value, imageStatus: 'unsupported' } });
        const receipt = fresh.ok ? asPlainObject(fresh.result) : null;
        const captureId = receipt?.status === 'captured' && typeof receipt.captureId === 'string' ? receipt.captureId : null;
        const source = captureId && feature.readHeldComputerObservation('Shared visual source', undefined, false, {
          selection: held.computer, captureId,
        });
        const image = source && await source.readImage(ctx.signal ?? source.signal);
        if (image && source && !ctx.signal?.aborted && source.isCurrent?.() !== false) {
          ctx.attachImage(image, source.signal, source.isCurrent);
          return format(sentInput ? { ...result, result: { ...value, observation: receipt,
            check: 'The input was sent; what it did is only in the attached picture. Look there before you answer, and say what the picture shows now. If it does not show the expected change, say so.',
          } } : result);
        }
      } catch (error) {
        fireAndForget(Promise.reject(error), { tag: 'VoiceConversation.computerObservation', logError: false });
      }
      return format({ ...result, result: { ...value, imageStatus: ctx?.attachImage ? 'unavailable' : 'unsupported',
        ...(sentInput ? { check: 'The input was sent, but no picture shows what it did. Say that you could not see the result.' } : {}) } });
    }
    const currentAddress = deps.resolveCurrentSessionAddress ? await deps.resolveCurrentSessionAddress()
      : deps.currentSessionAddress ?? null;
    const humanReturn = actionId === 'session.message.send' && input?.reply === 'return';
    const boundAddress = humanReturn ? currentAddress : null;
    if (humanReturn) {
      if (ctx?.signal?.aborted) return jsonError('tool_cancelled', 'tool_cancelled');
      // Tool arguments cannot select their own human source or supply authority.
      // The existing person approval owns admission of this captured operand.
      if (Object.prototype.hasOwnProperty.call(input, 'returnToSessionId')) {
        return serializeVoiceActionExecuteResult(actionId, actionInputIssueFailure({
          code: 'custom', path: ['returnToSessionId'],
        }));
      }
      if (!boundAddress) return jsonError('session_not_selected', 'session_not_selected');
      if (ctx?.serverId && !areServerProfileIdentifiersEquivalent(ctx.serverId, boundAddress.serverId)) {
        return jsonError('server_target_mismatch', 'server_target_mismatch');
      }
    }
    if (actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && input?.sessionTitle !== undefined) {
      const parsed = getActionSpec(SESSION_MESSAGE_SEND_ACTION_ID_V1).surfaceBindings?.voice?.inputSchema?.safeParse(input);
      if (parsed?.success === false) {
        return serializeVoiceActionExecuteResult(actionId, actionInputValidationFailure(parsed.error), { canonicalResult });
      }
      const sessionTitle = normalizeId(input.sessionTitle);
      const resolution = await resolveVoiceActionSessionReferenceFromAdmittedCorpus({
        sessionTitle, sessionId: normalizeId(input.sessionId),
        serverId: boundAddress?.serverId ?? ctx?.serverId, signal: ctx?.signal,
      });
      if (ctx?.signal?.aborted) return jsonError('tool_cancelled');
      if (resolution.kind !== 'unique') {
        return serializeVoiceActionExecuteResult(actionId, projectSessionReferenceFailure(resolution), { canonicalResult });
      }
      const { sessionTitle: _title, ...message } = input;
      input = { ...message, sessionId: resolution.address.sessionId };
      parameters = input;
      ctx = { ...ctx, serverId: resolution.address.serverId };
    }
    const hasNaturalSessionReference = Boolean(
      normalizeId(input?.sessionId) || normalizeId(input?.sessionTitle),
    );
    const capturedTargetServerId = normalizeId(input?.sessionId)
      && normalizeId(input?.sessionId) === normalizeId(currentAddress?.sessionId)
      ? currentAddress?.serverId
      : null;
    const defaultTarget = input && input.sessionId === undefined && !hasNaturalSessionReference
      && getActionSpec(actionId).sessionTarget?.field === 'sessionId' ? currentAddress : null;
    const isGit = isScmActionIdV1(actionId) && !!getActionSpec(actionId).bindings?.voiceActionById;
    // The Session named for a Git Action is where it runs, exactly like the Session of a call that has one.
    const gitSessionId = isGit && !getActionSpec(actionId).sessionTarget ? normalizeId(input?.sessionId) || null : null;
    const memoryQuery = actionId === 'memory.search' ? asPlainObject(input?.query) : null;
    const serverId = boundAddress?.serverId ?? defaultTarget?.serverId
      ?? ctx?.serverId ?? (normalizeId(input?.sessionTitle) ? null : capturedTargetServerId) ?? (
      !hasNaturalSessionReference ? currentAddress?.serverId ?? deps.currentServerId : null
    ) ?? (actionId === 'session.list' ? getActiveServerSnapshot().serverId : null)
      // A send that asks first asks on one Home: the named Session's own, as the send itself resolves it. So does Git.
      ?? ((actionId === 'session.message.send' || isGit) && typeof input?.sessionId === 'string'
        ? resolvePreferredServerIdForSessionId(input.sessionId.trim()) ?? null : null);
    let actionInput = boundAddress ? { ...input, returnToSessionId: boundAddress.sessionId }
      : defaultTarget ? { ...input, sessionId: defaultTarget.sessionId } : parameters;
    if (memoryQuery && memoryQuery.scope === undefined) {
      const projectRef = currentAddress
        && (!ctx?.serverId || areServerProfileIdentifiersEquivalent(ctx.serverId, currentAddress.serverId))
        ? resolveBoundMemoryProject(storage.getState(), currentAddress) : null;
      // No Project to search in, so nothing narrows the search.
      actionInput = { ...input, query: { ...memoryQuery, scope: projectRef ? { type: 'project', projectRef } : { type: 'global' } } };
    }
    if (actionId === SETTINGS_LIST_ACTION_ID_V1 && input) {
      const budget = voiceToolDiscoveryResultByteBudget(ctx?.callId);
      actionInput = { ...input, maxBytes: input.maxBytes === undefined ? budget
        : typeof input.maxBytes === 'number' ? Math.min(input.maxBytes, budget) : input.maxBytes };
    }
    if (actionId === 'agents.backends.list' && input && input.machineId === undefined
      && deps.currentExecutionTarget && serverId
      && areServerProfileIdentifiersEquivalent(serverId, deps.currentExecutionTarget.serverId)) {
      actionInput = { ...input, machineId: deps.currentExecutionTarget.machineId };
    }
    // A start that names no place runs on the computer of this call, in a private folder; a Project has its own default.
    if (actionId === 'session.spawn_new' && input
      && input.projectContext === undefined && input.sessionPlacement === undefined
      && input.managedTargetPlacement === undefined && input.managedCreation === undefined) {
      // A Preset, a Crew or another Session can bring its own folder.
      const bringsFolder = [input.directory, input.checkoutCreationDraft, input.profileId, input.crewId, input.crewRowId, input.sourceContext]
        .some(value => value != null);
      actionInput = { ...input,
        ...(deps.currentExecutionTarget && input.executionTarget === undefined ? { executionTarget: deps.currentExecutionTarget } : {}),
        ...(bringsFolder ? {} : { directory: { kind: 'managed' } }) };
    }
    const heldItem = actionId === 'session.message.send' && input?.heldItem !== undefined
      ? VoiceHeldItemV1Schema.safeParse(input.heldItem) : null;
    const visual = heldItem?.success ? await readTurnVisualTools(ctx) : null;
    if (heldItem) {
      if (!heldItem.success) return serializeVoiceActionExecuteResult(actionId, actionInputIssueFailure({ code: 'custom', path: ['heldItem'] }), { canonicalResult });
      const { heldItem: _heldItem, ...message } = asPlainObject(actionInput) ?? {};
      actionInput = message;
    }
    let spawnAgentTarget: AgentExecutionTargetV1 | undefined;
    let spawnSelection: Parameters<typeof readVoiceSpawnAlternative>[0] | undefined;
    if (actionId === 'session.spawn_new') {
      const bound = await bindVoiceSessionSpawnInput(actionInput);
      if (!bound.ok) {
        return serializeVoiceActionExecuteResult(actionId, bound, { canonicalResult });
      }
      actionInput = bound.input;
      spawnAgentTarget = bound.input.agentTarget;
      spawnSelection = bound.input;
    }
    // Git runs in the repository of the Session. A folder named here is made up, and the question would show it.
    if (isGit) {
      const { cwd: _cwd, ...request } = asPlainObject(actionInput) ?? {};
      if (gitSessionId) delete request.sessionId;
      actionInput = request;
    }
    const defaultSessionId = gitSessionId ?? currentAddress?.sessionId ?? (deps.resolveCurrentSessionAddress ? null : await deps.resolveSessionId(null));
    // Without a Session these are the Runs of all of them: the one list the Run forms choose from.
    const isRunAction = (ACTION_ID_FAMILIES_V1.execution_run_control as readonly ActionId[]).includes(actionId) && !normalizeId(input?.sessionId);
    const allRuns = actionId === 'execution.run.list' && isRunAction;
    const allRunsInput = { actionId: 'execution.run.list', fieldPath: 'sessionId', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID };
    const readAllRuns = (result: ActionExecuteResult) => result.ok
      ? (result.result as { executionRunDetails?: readonly ExecutionRunOptionDetailV1[] }).executionRunDetails : undefined;
    // That list also knows where a Run named by its id alone is, which no words of the person say.
    const namedRunId = isRunAction ? normalizeId(input?.runId) : null;
    const namedRun = namedRunId ? readAllRuns(await actionExecute('action.options.resolve', allRunsInput, { surface: 'voice', defaultSessionId: null,
      ...(serverId ? { serverId } : {}), ...(ctx?.signal ? { signal: ctx.signal } : {}) }))?.find(run => run.runId === namedRunId) : undefined;
    if (namedRun) actionInput = { ...asPlainObject(actionInput), sessionId: namedRun.sessionId ?? null };
    const actionRequestId = resolveVoiceActionRequestId(ctx);
    const decidesApproval = actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1;
    const waitingRequests = actionRequestId && (!ctx?.approvalStaysWithCaller || decidesApproval)
      ? (await getRegisteredVoiceVisualFeature())?.waitingRequests : undefined;
    const invoke = (sendExecute = invocationExecute, signal = ctx?.signal) => executeSpokenAction(sendExecute, allRuns ? 'action.options.resolve' : actionId, allRuns
      ? allRunsInput : actionInput, {
        surface: 'voice',
        voiceActionTransport: 'mounted_client',
        ...(actionId === 'session.spawn_new' ? { onSessionCreationPrepared: (selection: Parameters<typeof readVoiceSpawnAlternative>[0]) => {
          spawnAgentTarget = selection.agentTarget;
          spawnSelection = selection;
        } } : {}),
        ...(deps.readVoiceAgentHandle?.()?.accountLifetime.scope.accountId
          ? { expectedAccountId: deps.readVoiceAgentHandle()?.accountLifetime.scope.accountId } : {}),
        defaultSessionId: allRuns ? null : defaultSessionId,
        ...(namedRun?.machineId ? { executionRunTargetMachineId: namedRun.machineId } : {}),
        ...(serverId ? { serverId } : {}),
        ...(actionRequestId ? { actionRequestId } : {}),
        ...(signal ? { signal } : {}),
      }, ctx?.turnOrigin, deps.playHostText, { ledger: resolveDecisionLedger(), personTurnSeq: ctx?.personTurnSeq,
        ...(heldItem ? { reviewOnCard: true } : {}), ...(waitingRequests || ctx?.approvalStaysWithCaller ? {} : { unasked: true }) });
    let res: Awaited<ReturnType<typeof invoke>>;
    try {
      if (!heldItem?.success && waitingRequests && decidesApproval
        && (!ctx?.approvalStaysWithCaller || waitingRequests.readAsked(input?.artifactId))) {
        let title: string | null = null;
        if (input?.decision === 'reject' || input?.decision === 'cancel') {
          // A no counts at once, so Voice names what it left and a misheard one is noticed. A decided request no longer holds what it was about.
          const [{ readShortApprovalQuestion }, { resolveDefaultActionInvocationServerId }] = await Promise.all([
            import('@/voice/context/spokenApprovalQuestion'), import('@/sync/ops/actions/defaultActionExecutor'),
          ]);
          const decidedOn = resolveDefaultActionInvocationServerId(actionId, actionInput, { surface: 'voice', defaultSessionId, serverId },
            actionExecuteOptions.resolveServerIdForSessionId);
          if (decidedOn) title = await readShortApprovalQuestion(String(input.artifactId), decidedOn, readVoicePrivacySettings(storage.getState().settings));
        }
        const answer = invoke();
        waitingRequests.decided(input?.artifactId, answer);
        res = await answer;
        if (title && res.ok) res = { ...res, result: { ...asPlainObject(res.result), title } };
      } else if (!heldItem?.success && waitingRequests && actionRequestId && !ctx?.approvalStaysWithCaller) {
        res = await waitingRequests.follow({ actionId, input: actionInput, signal: ctx?.signal, stopSignal: ctx?.stopSignal,
          cardKey: actionRequestId, once: true, run: async ({ signal, ask, onSending }) => {
            const result = await invoke(undefined, signal);
            if (result.voiceApprovalGuidance === undefined || !isVoiceActionApprovalPending(result.ok ? result.result : null)) return result;
            const [{ settleAskedAction }, { resolveDefaultActionInvocationServerId }, { readSpokenApprovalQuestion }] = await Promise.all([
              import('@/voice/visual/voiceWaitingRequest'), import('@/sync/ops/actions/defaultActionExecutor'), import('@/voice/context/spokenApprovalQuestion'),
            ]);
            // The Home that ran the Action holds its request.
            const askedOn = resolveDefaultActionInvocationServerId(actionId, actionInput, { surface: 'voice', defaultSessionId, serverId },
              actionExecuteOptions.resolveServerIdForSessionId);
            return askedOn ? settleAskedAction({ result, actionId, requestId: actionRequestId, scope: { serverId: askedOn }, ask, onAnswered: onSending,
              ...(result.voiceApprovalGuidance === 'spoken_decision' ? { readSpokenQuestion: (artifactId, account) => readSpokenApprovalQuestion({
                artifactId, account, input: actionInput, prefs: readVoicePrivacySettings(storage.getState().settings) }) } : {}) }) : result;
          } });
      } else if (!heldItem?.success) res = await invoke();
      else if (!visual?.computer) res = { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable', details: { reason: 'held_item_unavailable' } };
      else {
        const share = visual.computer;
        const message = asPlainObject(actionInput) ?? {};
        const sessionId = normalizeId(message.sessionId);
        res = await visual.feature.waitingRequests.follow({ actionId, input: actionInput, signal: ctx?.signal, stopSignal: ctx?.stopSignal,
          subject: share.signal, cardKey: JSON.stringify([actionId, sessionId, heldItem.data]),
          run: async ({ signal, ask, isWanted, onSending }) => {
            const { prepareHeldItemSend } = await import('@/voice/visual/heldItemSend');
            const held = await prepareHeldItemSend({ share, item: heldItem.data, message: String(message.message ?? ''), sessionId, signal, isWanted, onSending });
            return held.ok ? await invoke(createFrontDoorActionExecute(undefined, { ...actionExecuteOptions, ...held.options,
              onBlockingApprovalPending: ({ artifactId, scope }) => { ask(artifactId, scope); } }), signal) : held;
          } });
      }
    } catch (error) {
      // An aborted invocation that throws supplied no completed disposition.
      // Present its cancellation as a tool result; unrelated failures still
      // propagate to their owner.
      if (ctx?.signal?.aborted) return jsonError('tool_cancelled', 'tool_cancelled');
      throw error;
    }
    res = await includeBrowserReview(actionId, actionInput, res);
    if (!res.ok && actionId === 'session.spawn_new' && res.errorCode === VOICE_AGENT_SELECTION_UNAVAILABLE_ERROR_CODE) {
      const error = classifyVoiceMachineError(Object.assign(new Error(res.errorCode), { code: res.errorCode }));
      if (!ctx?.signal?.aborted) deps.onSetupRequired?.(error);
      res = { ...res, errorCode: error.kind,
        details: { reason: error.reason, recoveryAction: error.recoveryAction } };
    }
    // Preserve the canonical effect disposition after dispatch. Reads remain
    // delivery-cancellable; effects may already have committed or be pending.
    if (ctx?.signal?.aborted && (
      isVoiceSdkSafeActionSpec(getActionSpec(actionId))
      || (!res.ok && res.errorCode === 'cancelled')
    )) {
      return jsonError('tool_cancelled', 'tool_cancelled');
    }
    const listed = allRuns ? readAllRuns(res)?.filter(run => input?.status === undefined || run.status === input.status) : undefined;
    if (listed && res.ok) {
      res = { ...res, result: { total: listed.length, runs: listed.slice(0, typeof input?.limit === 'number' ? input.limit : undefined)
        .map(({ machineId: _machineId, ...run }) => run) } };
    }
    const found = memoryQuery && res.ok ? MemorySearchResultV1Schema.safeParse(res.result) : null;
    const foundScope = found?.success ? readToolAccountScope(ctx) : null;
    if (found?.success && foundScope && res.ok) {
      res = { ...res, result: await placeMemoryHits(found.data, { query: String(memoryQuery?.query), scope: foundScope,
        context: { surface: 'voice', serverId: foundScope.serverId, ...(ctx?.signal ? { signal: ctx.signal } : {}) } }) };
    }
    let spawnObservedSession: VoiceSpawnObservedSession | undefined;
    if (actionId === 'session.spawn_new' && res.ok) {
      // The Action owner already validated its settlement. Only its success
      // supplies a child address; pending/approval never opens the source Session.
      // Voice starts Sessions on a Machine; its input has no way to name the Home as the place.
      const spawned = res.result as ReturnType<typeof projectSessionSpawnNewActionResultV1>;
      if (spawned.type === 'success') {
        const address = { sessionId: spawned.sessionId, serverId: spawned.executionTarget.serverId };
        // The input receipt describes admission. Attach the latest turn's state
        // when Sync has already published it for this newly created Session.
        if (spawned.disposition === 'created' && spawned.initialInput.status === 'accepted') {
          const session = resolveVoiceContextSessionFromState(address, storage.getState());
          if (session?.latestTurnStatus) {
            const issue = session.latestTurnStatus === 'failed' ? session.lastRuntimeIssue : null;
            spawnObservedSession = { id: address.sessionId, latestTurnStatus: session.latestTurnStatus,
              ...(issue ? { lastRuntimeIssue: { code: issue.code } } : {}) };
          }
        }
        // Presentation is best effort after creation: a navigation failure must
        // not turn a committed create into a retryable failure.
        fireAndForget(actionExecute('session.open', address, {
          surface: 'voice', defaultSessionId: address.sessionId, serverId: address.serverId,
        }).then(requireActionSuccess), { tag: 'VoiceTools.openCreatedSession' });
      }
    }
    const awareness = !canonicalResult && res.ok && actionId === 'session.list' ? parseSessionAwarenessListResultV1(res.result) : null;
    // Where Voice looks for "this", it also hears which Session is open. It is only named, never acted on.
    const screen = (res.ok ? actionId === 'session.list' : res.errorCode === 'session_not_selected')
      && isVoiceActionAvailableInState(storage.getState(), CURRENT_UI_CONTEXT_READ_ACTION_ID) ? readInvocationUiContext(ctx) : undefined;
    const openSession = screen && describeVoiceCurrentUi(screen, screen.readCurrentUiContext())?.session;
    if (openSession) res = res.ok ? { ...res, result: { ...asPlainObject(res.result), openSession } }
      : { ...res, details: { ...asPlainObject(res.details), openSession } };
    const spawnFailure = actionId === 'session.spawn_new' ? readSessionSpawnNewFailure(res) : null;
    const alternativeAgent = spawnFailure?.code === 'spawn_failed' && spawnSelection
      ? await readVoiceSpawnAlternative(spawnSelection, actionExecute, ctx?.signal) : undefined;
    const resultOptions = { canonicalResult, agentTarget: spawnAgentTarget, alternativeAgent, spawnFailure, spawnObservedSession };
    if (canonicalResult) return serializeVoiceActionExecuteResult(actionId, res, resultOptions);
    if (awareness) {
      return jsonOk({
        ...awareness,
        ...(openSession ? { openSession } : {}),
        sessions: awareness.sessions.map((session) => ({
          ...session,
          address: normalizeSessionAddress(serverId, session.sessionId),
        })),
      });
    }
    return serializeVoiceActionExecuteResult(actionId, res, resultOptions);
  };

  const answerUserActionRequest = async (
    parameters: unknown,
    context?: VoiceToolInvocationContext,
  ): Promise<string> => {
    const spec = getActionSpec('session.user_action.answer');
    const parsed = (spec.surfaceBindings?.voice?.inputSchema ?? spec.inputSchema).safeParse(parameters ?? {});
    if (!parsed.success) return jsonError('invalid_parameters', 'invalid_parameters');

    const data = asPlainObject(parsed.data);
    if (!data) return jsonError('invalid_parameters', 'invalid_parameters');
    const sessionIdParam = typeof data.sessionId === 'string' ? data.sessionId : null;
    const explicitSessionIdProvided = Boolean(normalizeId(sessionIdParam));
    const resolved = await resolveSessionIdOrError(sessionIdParam);
    if (!resolved.ok) return jsonError('session_not_selected', resolved.error);
    const ledger = resolveDecisionLedger();
    const notAnswered = 'Nothing was answered. Do not say that you answered the question.';
    const gone = `${notAnswered} That question is no longer waiting for an answer. Tell the person in your own words that the question is gone.`;
    const readQuestion = (sessionId: string, request: SessionPendingRequest | null) => {
      if (!request || context?.turnOrigin !== 'person') return null;
      const key = resolveVoiceSpokenDecisionRequestKey(SESSION_USER_ACTION_ANSWER_ACTION_ID_V1, { sessionId, requestId: request.id });
      if (key) ledger.recordRequestObserved(key);
      const prefs = getVoiceContextFormatterPrefs({ settings: storage.getState().settings, sessionId });
      if (!prefs.voiceSharePermissionRequests) return null;
      return { nextStep: formatUserActionRequest(sessionId, request.id, request.tool, request.arguments, prefs) };
    };
    const selected = await resolvePendingRequestSession(resolved.sessionId, 'user_action', data.requestId, {
      explicitSessionIdProvided,
    });
    if (!selected.ok) {
      const sessionId = resolved.sessionId;
      if (selected.errorCode === 'permission_request_not_found' && context?.turnOrigin === 'person' && data.disposition !== 'pass_up') {
        const session = storage.getState().sessions[sessionId];
        const replacement = selectPendingRequestId(sessionId, session, 'user_action', undefined);
        if (replacement.ok) {
          const question = readQuestion(sessionId, resolvePendingRequestRecord(sessionId, session, 'user_action', replacement.requestId));
          if (question) return jsonError('spoken_decision_required', 'spoken_decision_required', { sessionId, details: { nextStep: `${gone} ${question.nextStep}` } });
        }
      }
      return jsonError(selected.errorCode, selected.errorCode, { sessionId, ...(selected.payload ?? {}),
        details: { nextStep: selected.errorCode === 'permission_request_not_found' ? gone : notAnswered } });
    }
    const sessionId = selected.sessionId;
    const requestId = selected.requestId;
    if (context?.turnOrigin && context.turnOrigin !== 'person' && data.disposition !== 'pass_up') {
      return jsonError('present_user_required', 'present_user_required', { sessionId, requestId,
        details: { nextStep: `${notAnswered} Wait for the person to give their answer.` } });
    }
    const session = storage.getState().sessions[sessionId] ?? null;
    const requestRecord = resolvePendingRequestRecord(sessionId, session, 'user_action', requestId);
    const answers = Array.isArray(data.answers)
      ? data.answers
          .map((entry) => asPlainObject(entry))
          .filter(Boolean)
          .map((entry) => ({
            question: typeof entry!.question === 'string' ? entry!.question.trim() : '',
            values: Array.isArray(entry!.values)
              ? entry!.values.filter((value): value is string => typeof value === 'string')
              // Released 0.2.2 preview ActionSpec compatibility. Remove with the
              // protocol `answer` reader after that mixed-version window closes.
              : typeof entry!.answer === 'string'
                ? [entry!.answer]
                : [],
          }))
          .filter((entry) => entry.values.length > 0)
      : [];
    const decision = typeof data.decision === 'string' ? data.decision : null;
    const disposition = data.disposition === 'pass_up' ? data.disposition : undefined;
    const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
    const hasUpdatedPermissions = Object.prototype.hasOwnProperty.call(data, 'updatedPermissions');
    if (answers.length === 1 && !answers[0]!.question) {
      const questions = requestRecord ? buildAgentRequestSemanticSummary({
        kind: 'user_action', toolName: requestRecord.tool, toolInput: requestRecord.arguments,
      }).questions : [];
      const soleQuestion = questions.length === 1 ? questions[0]?.question : undefined;
      if (!soleQuestion) return jsonError('invalid_parameters', 'invalid_parameters', { sessionId, requestId,
        details: { nextStep: `${notAnswered} Specify which question the person answered.` } });
      answers[0]!.question = soleQuestion;
    }
    const directDecision =
      decision === 'approve'
        ? 'allow'
        : decision === 'reject'
          ? 'deny'
          : null;
    const derivedAnswers =
      answers.length === 0 && directDecision
        ? resolveAskUserQuestionDecisionAnswers(requestRecord, directDecision)
        : null;
    const answersPayload = answers.length > 0 ? answers : derivedAnswers;
    const decisionPayload = decision;
    if (!disposition && answers.length === 0 && !decision && (!derivedAnswers || derivedAnswers.length === 0)) {
      return jsonError('invalid_parameters', 'invalid_parameters', { sessionId });
    }

    // The question the person heard was replaced: their answer isn't for the new one, which is read out now.
    if (context?.turnOrigin === 'person' && !disposition && answers.length > 0
      && ledger.heardOnlyAnother(`user_action:${sessionId}:${requestId}`, `user_action:${sessionId}:`)) {
      const question = readQuestion(sessionId, requestRecord);
      return jsonError('spoken_decision_required', 'spoken_decision_required', { sessionId, requestId,
        details: { nextStep: question ? `${notAnswered} ${question.nextStep}` : notAnswered } });
    }

    const targetServerId = resolvePreferredServerIdForSessionId(sessionId);
    const res = await executeSpokenAction(
      actionExecute,
      'session.user_action.answer',
      {
        sessionId,
        requestId,
        ...(disposition ? { disposition } : {}),
        ...(answersPayload ? { answers: answersPayload } : {}),
        ...(decisionPayload ? { decision: decisionPayload } : {}),
        ...(reason ? { reason } : {}),
        ...(hasUpdatedPermissions ? { updatedPermissions: data.updatedPermissions } : {}),
      },
      {
        surface: 'voice',
        ...(deps.readVoiceAgentHandle?.()?.accountLifetime.scope.accountId
          ? { expectedAccountId: deps.readVoiceAgentHandle()?.accountLifetime.scope.accountId } : {}),
        serverId: targetServerId,
        defaultSessionId: sessionId,
        ...(resolveVoiceActionRequestId(context)
          ? { actionRequestId: resolveVoiceActionRequestId(context)! }
          : {}),
        ...(context?.signal ? { signal: context.signal } : {}),
      },
      context?.turnOrigin,
      deps.playHostText,
      { ledger, personTurnSeq: context?.personTurnSeq },
    );
    const question = !res.ok && res.errorCode === 'spoken_decision_required' ? readQuestion(sessionId, requestRecord) : null;
    return serializeVoiceActionExecuteResult('session.user_action.answer', !res.ok ? {
      ...res,
      details: { ...asPlainObject(res.details), nextStep: question ? `${notAnswered} ${question.nextStep}`
        : res.errorCode === 'permission_request_not_found' ? gone : notAnswered },
    } : res, {
      failurePayload: { sessionId, requestId },
      executedPayload: { status: 'done', sessionId, requestId },
    });
  };

  const readInvocationUiContext = (context?: VoiceToolInvocationContext): VoiceCurrentUiToolPort | undefined => {
    if (!deps.readVoiceAgentHandle) return deps.currentUiContext;
    const handle = deps.readVoiceAgentHandle();
    const invocation = handle?.actionInvocation;
    if (!handle || !invocation) return undefined;
    const actionContext = withSpokenActionAuthority({
      surface: invocation.surface, authority: invocation.authority,
      actionCaller: invocation.caller, serverId: handle.accountLifetime.scope.serverId,
      expectedAccountId: handle.accountLifetime.scope.accountId,
      ...(resolveVoiceActionRequestId(context) ? { actionRequestId: resolveVoiceActionRequestId(context)! } : {}),
      ...(context?.signal ? { signal: context.signal } : {}),
    }, context?.turnOrigin);
    return readCurrentUiContextActionReader(actionContext, { execute: actionExecute, context: actionContext }) ?? undefined;
  };

  const readCurrentUiContext = async (
    parameters: unknown,
    context?: VoiceToolInvocationContext,
  ): Promise<string> => {
    const parsed = CurrentUiContextReadInputSchema.safeParse(parameters ?? {});
    if (!parsed.success) return jsonError('invalid_parameters', 'invalid_parameters');
    if (context?.signal?.aborted) return jsonError('tool_cancelled', 'tool_cancelled');
    const currentUiContext = readInvocationUiContext(context);
    if (!currentUiContext || !isVoiceActionAvailableInState(storage.getState(), CURRENT_UI_CONTEXT_READ_ACTION_ID)) {
      return jsonError('current_ui_context_unavailable', 'current_ui_context_unavailable');
    }
    // The local App owns both this tool and the current renderer that can reveal the target.
    const input = { includeRevealTargets: parsed.data.includeRevealTargets ?? true };
    const admitted = JSON.parse(await execute(CURRENT_UI_CONTEXT_READ_ACTION_ID, input, context, true)) as ActionExecuteResult;
    if (admitted.ok !== true) return JSON.stringify(admitted);
    const snapshot = admitted.result;
    if (!snapshot) return jsonError('current_ui_context_unavailable', 'current_ui_context_unavailable');
    if (context?.signal?.aborted) return jsonError('tool_cancelled', 'tool_cancelled');
    // The provider owns this descriptor-only DTO. In particular, do not
    // resolve or serialize its private semantic command payload here.
    return JSON.stringify(describeVoiceCurrentUi(currentUiContext, snapshot as CurrentUiContextReadResultV1));
  };

  const invokeCurrentUiCommand = async (
    parameters: unknown,
    context?: VoiceToolInvocationContext,
  ): Promise<string> => {
    const parsed = CurrentUiContextCommandInvokeInputSchema.safeParse(parameters ?? {});
    if (!parsed.success) return jsonError('invalid_parameters', 'invalid_parameters');
    const commandInput = parsed.data;
    if (context?.signal?.aborted) return jsonError('tool_cancelled', 'tool_cancelled');
    const currentUiContext = readInvocationUiContext(context);
    if (
      !currentUiContext
      || typeof currentUiContext.invokeCurrentUiCommand !== 'function'
      || !isVoiceActionAvailableInState(storage.getState(), CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID)
    ) {
      return jsonError('current_ui_command_unavailable', 'current_ui_command_unavailable');
    }
    // Retain this invocation's spoken origin and working Session through nested
    // contributed Actions while the canonical executor admits the command itself.
    const commandExecute = createFrontDoorActionExecute(undefined, {
      ...actionExecuteOptions,
      uiCurrentContextAction: request => executeCurrentUiContextAction(request, undefined, {
        ...currentUiContext,
        invokeCurrentUiCommand: command => currentUiContext.invokeCurrentUiCommand!({
          ...command,
          spokenActionRequest: { actionRequestId: resolveVoiceActionRequestId(context) ?? undefined,
            turnOrigin: context?.turnOrigin, playHostText: deps.playHostText,
            resolveCurrentSessionAddress: deps.resolveCurrentSessionAddress ?? (async () => deps.currentSessionAddress ?? null) },
        }),
      }),
    });
    const admitted = JSON.parse(await execute(CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID, commandInput, context, true, commandExecute)) as ActionExecuteResult;
    return admitted.ok === true
      ? jsonOk({ result: asPlainObject(admitted.result)?.value })
      : JSON.stringify(admitted);
  };

  const invokeAction = async (
    parameters: unknown,
    context?: VoiceToolInvocationContext,
    canonicalResult = false,
  ): Promise<string> => {
    const refuse = (code: string) => canonicalResult
      ? serializeVoiceActionExecuteResult(ACTION_INVOKE_ACTION_ID, { ok: false, errorCode: code, error: code }, { canonicalResult })
      : jsonError(code, code);
    const parsed = getActionSpec(ACTION_INVOKE_ACTION_ID).inputSchema.safeParse(parameters ?? {});
    if (!parsed.success) return refuse('invalid_parameters');
    const actionInput = readVoiceActionInvocationInput(parsed.data);
    if (!actionInput) return refuse('invalid_parameters');
    if (context?.signal?.aborted) return refuse('tool_cancelled');
    const currentUiContext = readInvocationUiContext(context);
    if (
      !currentUiContext
      || typeof currentUiContext.invokeAction !== 'function'
      || !isVoiceActionAvailableInState(storage.getState(), ACTION_INVOKE_ACTION_ID)
    ) {
      return refuse('action_unavailable');
    }
    const outcome = await currentUiContext.invokeAction({
      action: actionInput.action,
      spokenActionRequest: { actionRequestId: resolveVoiceActionRequestId(context) ?? undefined,
        turnOrigin: context?.turnOrigin, playHostText: deps.playHostText,
        resolveCurrentSessionAddress: deps.resolveCurrentSessionAddress ?? (async () => deps.currentSessionAddress ?? null) },
      ...(actionInput.input === undefined ? {} : { input: actionInput.input }),
      ...(context?.signal ? { signal: context.signal } : {}),
    });
    if (canonicalResult) return serializeVoiceActionExecuteResult(ACTION_INVOKE_ACTION_ID,
      projectCurrentUiContextActionOutcome(outcome), { canonicalResult });
    // The shared dispatcher owns identity, policy, confirmation, target and
    // settlement. Voice projects only its bounded result, never a target
    // binding, raw Action input, or plugin/host diagnostic.
    if (outcome.ok) return jsonOk(outcome.result === undefined ? undefined : { result: outcome.result });
    const errorCode = outcome.errorCode ?? outcome.code;
    return jsonError(errorCode, errorCode);
  };

  const handlers: Record<string, VoiceToolHandler> = {};

  for (const spec of listVoiceToolActionSpecs()) {
    const actionId = spec.id as ActionId;
    const toolName = spec.bindings?.voiceClientToolName;
    if (
      !toolName
      || actionId === CURRENT_UI_CONTEXT_READ_ACTION_ID
      || actionId === CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID
      || actionId === ACTION_INVOKE_ACTION_ID
      || (actionId === CURRENT_UI_CONTEXT_REVEAL_ACTION_ID && (
        !(deps.readVoiceAgentHandle || hasRequiredVoiceCurrentUiPort(actionId, deps.currentUiContext))
        || !isVoiceActionAvailableInState(storage.getState(), actionId)
      ))
    ) continue;
    handlers[toolName] = async (parameters, context) => await execute(actionId, parameters, context);
  }

  if (
    CURRENT_UI_CONTEXT_READ_TOOL_NAME
    && (deps.readVoiceAgentHandle || hasRequiredVoiceCurrentUiPort(CURRENT_UI_CONTEXT_READ_ACTION_ID, deps.currentUiContext))
    && isVoiceActionAvailableInState(storage.getState(), CURRENT_UI_CONTEXT_READ_ACTION_ID)
  ) {
    handlers[CURRENT_UI_CONTEXT_READ_TOOL_NAME] = readCurrentUiContext;
  }
  if (
    CURRENT_UI_CONTEXT_COMMAND_INVOKE_TOOL_NAME
    && (deps.readVoiceAgentHandle || hasRequiredVoiceCurrentUiPort(CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID, deps.currentUiContext))
    && isVoiceActionAvailableInState(storage.getState(), CURRENT_UI_CONTEXT_COMMAND_INVOKE_ACTION_ID)
  ) {
    handlers[CURRENT_UI_CONTEXT_COMMAND_INVOKE_TOOL_NAME] = invokeCurrentUiCommand;
  }
  if (
    ACTION_INVOKE_TOOL_NAME
    && (deps.readVoiceAgentHandle || typeof deps.currentUiContext?.invokeAction === 'function')
    && isVoiceActionAvailableInState(storage.getState(), ACTION_INVOKE_ACTION_ID)
  ) {
    handlers[ACTION_INVOKE_TOOL_NAME] = invokeAction;
  }

  // Voice surface overrides (extra UX behavior).
  handlers.answerUserActionRequest = answerUserActionRequest;

  handlers[VOICE_ACTION_EXECUTE_TOOL_NAME] = async (parameters, context) => {
    const target = resolveVoiceActionExecution(parameters);
    if (!target) return JSON.stringify({ ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' });
    const actionId = target.spec.id as ActionId;
    const handler = target.toolName ? handlers[target.toolName] : undefined;
    if ((target.toolName && !handler) || !isVoiceActionAvailableInState(storage.getState(), actionId)) {
      return JSON.stringify({ ok: false, errorCode: 'action_unavailable', error: 'action_unavailable' });
    }
    if (actionId === ACTION_INVOKE_ACTION_ID) return invokeAction(target.input, context, true);
    // Reuse the same executor and host-captured turn origin for Voice overrides.
    if (!handler || (actionId !== SESSION_USER_ACTION_ANSWER_ACTION_ID_V1
      && handler !== readCurrentUiContext && handler !== invokeCurrentUiCommand)) {
      return execute(actionId, target.input, context, true);
    }
    const result: unknown = JSON.parse(await handler(target.input, context));
    const failure = asPlainObject(result);
    return JSON.stringify(failure?.ok === false
      ? { ok: false, errorCode: failure.errorCode, error: failure.errorCode, details: result }
      : { ok: true, result });
  };

  return Object.freeze(handlers);
}
