import { readRecord } from '../../../inputs/inputRecords.js';
import { resolveSessionIdFromInput, resolveServerIdForExecutionRunScope } from '../sessionScope.js';
import { resolveExecutionRunLaunchOrigin, buildExecutionRunCallOptions, checkDetachedExecutionRunProtocolV2, normalizeExecutionBackendTargetValue, resolveFanoutTeamCredentialModel, resolveFanoutConnectedServicesSelections, fanoutStarts, readFanoutPlace, classifyExecutionRunStartFailure } from '../executionRuns.js';
import { createPermissionPolicyResult, resolveAgentExecutionRunPermission } from '../callerContext.js';
import { EXECUTION_RUN_ACTION_PERMISSION_MODES, defaultExecutionRunPermissionMode } from '../../executionRunActionPermissionMode.js';
import { resolveRunStartModelAndConfig } from '../agentStartAdmission.js';
import { normalizeId } from '../inputReading.js';
import { completeActionResult, completeExecutionRunServiceActionResult } from '../resultProjection.js';
import { NativeSubagentControlResultV1Schema, type SubagentRefInputV1, type SubagentStatusV1, type SubagentLifecycleDetailV1 } from '../../../sessions/subagents/subagentRefV1.js';
import type { ActionExecutorContext, ActionExecutorDeps } from '../types.js';
import type { CoreInvocation, DispatchFacts, PreparedCoreAdmission } from '../coreInvocation.js';
import type { ActionExecuteResult } from '../types.js';
import { SESSION_SUBAGENTS_CONTROL_ACTION_ID, SESSION_SUBAGENTS_GET_ACTION_ID, SESSION_SUBAGENTS_LIST_ACTION_ID, SIDE_QUESTION_START_ACTION_ID } from '../../actionIds.js';
import type { SubagentControlInput, SubagentReadOperand } from '../../specs/session/subagents.js';
import { readLlmTaskPermissionModeV1, resolveLlmTaskRunnerV1 } from '../../../llm/tasks/llmTaskRunnerSelection.js';
import { parseBackendTargetKeyV2 } from '../../../backends/targets/backendTargetRefV2.js';



export async function dispatchAgentsSubagents1(inv: Pick<CoreInvocation, 'actionId' | 'data' | 'parsed' | 'ctx' | 'deps'> & Readonly<{
  startExecutionRunWithSelection: (sessionId: Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>[0], input: Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>[1], opts: Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>[2], context: ActionExecutorContext) => ReturnType<NonNullable<ActionExecutorDeps['executionRunStart']>>;
}>): Promise<ActionExecuteResult | null> {
  const { actionId, data, parsed, ctx, deps, startExecutionRunWithSelection } = inv;

  if (actionId === SIDE_QUESTION_START_ACTION_ID) {
    const sessionId = resolveSessionIdFromInput(parsed.data, ctx);
    if (!sessionId) return { ok: false, errorCode: 'session_not_selected', error: 'session_not_selected' };
    if (!deps.readSideQuestionLaunchPreferences) {
      return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
    }
    const preferences = await deps.readSideQuestionLaunchPreferences(sessionId, ctx);
    if ('ok' in preferences) return preferences;
    const { runner } = preferences;
    // Another person's Session gets no Run, no message and no notice. The question keeps only its address.
    const replay = preferences.detached && preferences.replay ? { ...preferences.replay, sessionId } : preferences.replay;
    const selection = 'mode' in runner ? null : resolveLlmTaskRunnerV1({ task: 'side_question', choice: runner, candidates: [] });
    if (selection?.ok === false) {
      return { ok: false, errorCode: selection.errorCode, error: selection.errorCode, details: selection };
    }
    const explicit = selection?.runner;
    // An inherited runner follows the applied Session selection on its host.
    const backendTarget = explicit ? parseBackendTargetKeyV2(explicit.modelSelection.agentTargetKey) : null;
    if (explicit && !backendTarget) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    const serverId = resolveServerIdForExecutionRunScope(deps, ctx, sessionId);
    const options = buildExecutionRunCallOptions(ctx.authority, serverId, ctx.signal, undefined, preferences.machineId, undefined, undefined, ctx);
    const result = await startExecutionRunWithSelection(preferences.detached ? null : sessionId, {
      ...(backendTarget ? { backendTarget } : {}),
      intent: 'side_question',
      instructions: data.question,
      ...(preferences.detached ? {} : { launchOrigin: { kind: 'session' } }),
      runClass: 'bounded',
      retentionPolicy: 'resumable',
      ioMode: 'streaming',
      permissionMode: readLlmTaskPermissionModeV1('side_question', runner.permissionMode),
      ...(explicit ? {
        modelSelection: explicit.modelSelection,
        connectedServices: explicit.connectedServices,
        sessionConfigOptionOverrides: explicit.sessionConfigOptionOverrides,
      } : {}),
      replay,
    }, options, ctx);
    const started = completeExecutionRunServiceActionResult('execution.run.start', result);
    return preferences.detached && started.ok
      ? { ...started, result: { ...readRecord(started.result), machineId: preferences.machineId } } : started;
  }

      if (actionId === 'subagents.plan.start' || actionId === 'subagents.delegate.start' || actionId === 'voice_agent.start') {
        const detached = actionId === 'subagents.plan.start' && readRecord(data.target).kind === 'detached';
        const sessionId = detached ? null : resolveSessionIdFromInput(parsed.data, ctx);
        if (!detached && !sessionId) return { ok: false, errorCode: 'session_not_selected', error: 'session_not_selected' };
        const machineTarget = detached && ctx.externalActionTarget?.kind === 'machine'
          ? ctx.externalActionTarget : undefined;
        const serverId = resolveServerIdForExecutionRunScope(deps, ctx, sessionId);
        const opts = buildExecutionRunCallOptions(
          ctx.authority,
          serverId, ctx.signal,
          detached ? ctx.defaultSessionId : undefined,
          detached ? machineTarget?.machineId ?? ctx.executionRunTargetMachineId : undefined,
          detached ? ctx.executionRunPermissionRequestStore : undefined,
          detached ? ctx.executionRunWorkflowObservationSink : undefined,
          ctx,
        );

        const backendTargetKeys: readonly string[] = Array.isArray(data.backendTargetKeys)
          ? data.backendTargetKeys
          : [];
        // A Role without an Agent of its own runs on the Session's Agent, as `execution.run.start` does.
        const startKeys = backendTargetKeys.length > 0 ? backendTargetKeys
          : typeof data.roleId === 'string' ? [data.roleId] : [];
        const teamCredentialModel = resolveFanoutTeamCredentialModel(data, backendTargetKeys);
        if (!teamCredentialModel.ok) {
          return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
        }
        if (
          data.teamCredentialSessionBindingConsent
          && (data.teamCredentialSessionBindingConsent as Readonly<{ sessionId: string }>).sessionId !== sessionId
        ) {
          return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
        }
        if (data.profileId && backendTargetKeys.length !== 1) {
          return {
            ok: false,
            errorCode: 'execution_run_profile_requires_single_engine',
            error: 'execution_run_profile_requires_single_engine',
          };
        }
        const instructions = String(data.instructions ?? '').trim();
        const intent: 'plan' | 'delegate' | 'voice_agent' =
          actionId === 'subagents.plan.start' ? 'plan' : actionId === 'subagents.delegate.start' ? 'delegate' : 'voice_agent';
        if (intent === 'voice_agent' && teamCredentialModel.selection) {
          return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
        }
        const permissionModeDefault = defaultExecutionRunPermissionMode(intent);
        const requestedPermissionMode = data.permissionMode;
        const executionRunPermission = resolveAgentExecutionRunPermission(
          ctx,
          requestedPermissionMode,
          EXECUTION_RUN_ACTION_PERMISSION_MODES,
        );
        if (!executionRunPermission.ok) {
          return executionRunPermission.error;
        }
        const permissionDecision = executionRunPermission.permissionDecision;
        if (permissionDecision?.ok === false) {
          return createPermissionPolicyResult(ctx, permissionDecision);
        }
        const permissionMode = permissionDecision?.ok === true
          ? permissionDecision.requestedMode
          : requestedPermissionMode ?? permissionModeDefault;
        const executionRunOpts = executionRunPermission.causalPermissionAuthority
          ? {
              ...(opts ?? {}),
              causalPermissionAuthority: executionRunPermission.causalPermissionAuthority,
            }
          : opts;

          let executionRunDispatchOpts = executionRunOpts;
          const connectedSelections = resolveFanoutConnectedServicesSelections(data, startKeys);
          if (!connectedSelections.ok) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
          const runScopedAgentBindings = data.roleId !== undefined || data.launchProfileId !== undefined
            || teamCredentialModel.selection !== null;
          if (detached || data.secretReferenceOverlay || runScopedAgentBindings) {
            const capability = await checkDetachedExecutionRunProtocolV2(
              deps,
              sessionId,
              executionRunOpts,
              {
                startAndWait: false,
                runScopedAgentBindings,
                secretReferenceOverlay: data.secretReferenceOverlay !== undefined,
              },
            );
            if (!capability.ok) return classifyExecutionRunStartFailure(capability, 'noRunCreated');
            executionRunDispatchOpts = capability.opts;
          }
          const runOptions = resolveRunStartModelAndConfig(data);
          if (!runOptions.ok) {
            return runOptions.error;
          }
          const {
            teamCredentialSessionBindingConsent: _teamCredentialSessionBindingConsent,
            secretReferenceOverlay: _secretReferenceOverlay,
            presetSecretReferences: _presetSecretReferences,
            requiredMachineSecretNames: _requiredMachineSecretNames,
            approvalProfileId: _approvalProfileId,
            ...runIntentInput
          } = data;
          const display = actionId === 'subagents.delegate.start' ? data.display : undefined;
          const results = await fanoutStarts({
            keys: startKeys,
            recordActionOutputDiagnostic: deps.recordActionOutputDiagnostic,
            startOne: async (startKey, index) => {
              const backendTargetKey = backendTargetKeys.length > 0 ? startKey : undefined;
              const targetSelection = connectedSelections.selections.get(startKey)!;
              const connectedServices = targetSelection.bindings;
              const connectedServicesDefaultServiceIds = targetSelection.defaultServiceIds;
              return startExecutionRunWithSelection(
                sessionId,
                {
                  ...readFanoutPlace(ctx, index),
                  intent: data.intent ?? intent,
                  ...(typeof data.roleId === 'string' ? { roleId: data.roleId } : {}),
                  ...(typeof data.launchProfileId === 'string' ? { launchProfileId: data.launchProfileId } : {}),
                  ...(data.workspaceWrites ? { workspaceWrites: data.workspaceWrites } : {}),
                  ...(machineTarget?.project ? { cwd: machineTarget.project.directory } : {}),
                  ...(data.roleId && data.backendTarget ? { backendTarget: data.backendTarget }
                    : backendTargetKey === undefined ? {} : { backendTarget: normalizeExecutionBackendTargetValue(backendTargetKey) }),
                  instructions,
                  ...(display !== undefined ? { display } : {}),
                  ...(data.childSelection !== undefined ? { childSelection: data.childSelection } : {}),
                  ...(data.modelSelection !== undefined ? { modelSelection: data.modelSelection } : {}),
                  ...(intent === 'voice_agent' && typeof data.chatModelId === 'string' ? { chatModelId: data.chatModelId } : {}),
                  ...(intent === 'voice_agent' && typeof data.commitModelId === 'string' ? { commitModelId: data.commitModelId } : {}),
                  permissionMode,
                  ...(data.approvalProfileId !== undefined ? { approvalProfileId: data.approvalProfileId } : {}),
                  retentionPolicy: data.retentionPolicy ?? 'ephemeral',
                  runClass: data.runClass ?? 'bounded',
                  ioMode: data.ioMode ?? 'request_response',
                  ...(data.notifyParentOnCompletion !== undefined
                    ? { notifyParentOnCompletion: data.notifyParentOnCompletion }
                    : {}),
                  launchOrigin: resolveExecutionRunLaunchOrigin(ctx),
                  ...(typeof data.profileId === 'string' && data.profileSourceCustody
                    ? {
                        profileId: data.profileId,
                        profileSourceCustody: data.profileSourceCustody,
                      }
                    : {}),
                  ...(teamCredentialModel.selection
                    ? {
                        modelId: teamCredentialModel.selection.modelId,
                        teamCredentialModel: teamCredentialModel.selection,
                        ...(data.teamCredentialSessionBindingConsent
                          ? { teamCredentialSessionBindingConsent: data.teamCredentialSessionBindingConsent }
                          : {}),
                      }
                    : runOptions.options.modelId
                      ? { modelId: runOptions.options.modelId }
                      : {}),
                  ...(runOptions.options.sessionConfigOptionOverrides
                    ? { sessionConfigOptionOverrides: runOptions.options.sessionConfigOptionOverrides }
                    : {}),
                  ...(connectedServices !== undefined ? { connectedServices } : {}),
                  ...(connectedServicesDefaultServiceIds.length > 0
                    ? { connectedServicesDefaultServiceIds }
                    : {}),
                  ...(data.secretReferenceOverlay
                    ? { secretReferenceOverlay: data.secretReferenceOverlay }
                    : {}),
                  ...(data.presetSecretReferences ? { presetSecretReferences: data.presetSecretReferences } : {}),
                  ...(data.requiredMachineSecretNames ? { requiredMachineSecretNames: data.requiredMachineSecretNames } : {}),
                  ...(!data.intent || data.intent === intent
                    ? intent === 'voice_agent'
                      // Voice owns a closed two-role input; generic launch fields are not its intent data.
                      ? (data.intentInput !== undefined ? { intentInput: data.intentInput } : {})
                      : { intentInput: { ...runIntentInput, ...(backendTargetKey === undefined ? {} : { backendTargetKey }) } }
                    : {}),
                },
                { ...executionRunDispatchOpts, ...(ctx.agentStartWorkDepth !== undefined ? { workDepth: ctx.agentStartWorkDepth, agentStartContext: ctx.agentStartContext, workspaceWrites: ctx.agentStartWorkspaceWrites, sessionAgentSpawnPolicyV1: ctx.sessionAgentSpawnPolicyV1 } : {}) }, ctx,
              );
            },
          });

          return { ok: true, result: { intent, sessionId, results } };
        }
  return null;
}

export async function dispatchAgentsSubagents2(inv: Pick<CoreInvocation, 'actionId' | 'deps' | 'data' | 'ctx' | 'parsed'>): Promise<ActionExecuteResult | null> {
  const { actionId, deps, data, ctx, parsed } = inv;

        if (actionId === SESSION_SUBAGENTS_LIST_ACTION_ID) {
          if (!deps.subagentsList) {
            return { ok: false, errorCode: 'unsupported_action', error: `unsupported_action:${actionId}` };
          }
          const parentSessionId = resolveSessionIdFromInput(parsed.data, ctx);
          if (!parentSessionId) return { ok: false, errorCode: 'session_not_selected', error: 'session_not_selected' };
          const res = await deps.subagentsList({
            parentSessionId,
            ...(typeof data.beforeSeq === 'number' ? { beforeSeq: data.beforeSeq } : {}),
          }, ctx);
          return completeActionResult(res);
        }

        if (actionId === SESSION_SUBAGENTS_CONTROL_ACTION_ID) {
          if (!deps.subagentsControl) {
            return { ok: false, errorCode: 'unsupported_action', error: `unsupported_action:${actionId}` };
          }
          const outcome = await deps.subagentsControl(parsed.data as SubagentControlInput, ctx);
          const receipt = NativeSubagentControlResultV1Schema.safeParse(outcome);
          if (receipt.success && receipt.data.status !== 'requested') {
            const errorCode = `native_subagent_${receipt.data.status}`;
            return { ok: false, errorCode, error: errorCode };
          }
          return completeActionResult(outcome);
        }

        if (actionId === SESSION_SUBAGENTS_GET_ACTION_ID) {
          if (!deps.subagentsGet) {
            return { ok: false, errorCode: 'unsupported_action', error: `unsupported_action:${actionId}` };
          }
          const res = await deps.subagentsGet(parsed.data as SubagentReadOperand, ctx);
          return completeActionResult(res);
        }

        if (actionId === 'sessions.subagents.watch') {
          if (!deps.subagentsWatch) {
            return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:sessions.subagents.watch' };
          }
          const parentSessionId = normalizeId(data.parentSessionId) || normalizeId(ctx.defaultSessionId);
          const res = await deps.subagentsWatch({
            ...(parentSessionId ? { parentSessionId } : {}),
            ...(normalizeId(data.id) ? { id: normalizeId(data.id) } : {}),
          });
          return completeActionResult(res);
        }

        if (actionId === 'sessions.subagents.upsert') {
          if (!deps.subagentsUpsert) {
            return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:sessions.subagents.upsert' };
          }
          const res = await deps.subagentsUpsert({
            input: parsed.data as SubagentRefInputV1,
            caller: ctx.actionCaller ?? { kind: 'host' as const },
          });
          return completeActionResult(res);
        }

        if (actionId === 'sessions.subagents.updateStatus') {
          if (!deps.subagentsUpdateStatus) {
            return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:sessions.subagents.updateStatus' };
          }
          const res = await deps.subagentsUpdateStatus({
            input: parsed.data as {
              id: string;
              parentSessionId: string;
              status: SubagentStatusV1;
              lifecycleDetail?: SubagentLifecycleDetailV1;
              completedAt?: number;
            },
            caller: ctx.actionCaller ?? { kind: 'host' as const },
          });
          return completeActionResult(res);
        }

        if (actionId === 'sessions.subagents.complete') {
          if (!deps.subagentsComplete) {
            return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:sessions.subagents.complete' };
          }
          const res = await deps.subagentsComplete({
            input: parsed.data as {
              id: string;
              parentSessionId: string;
              status?: Extract<SubagentStatusV1, 'completed' | 'failed' | 'aborted'>;
              lifecycleDetail?: SubagentLifecycleDetailV1;
              completedAt?: number;
            },
            caller: ctx.actionCaller ?? { kind: 'host' as const },
          });
          return completeActionResult(res);
        }
  return null;
}
