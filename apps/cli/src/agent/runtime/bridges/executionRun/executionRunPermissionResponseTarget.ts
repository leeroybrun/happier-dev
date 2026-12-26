import {
  AgentStateRequestStore,
  type AgentStateResponseTargetDispatch,
} from '@/agent/permissions/agentStateRequestStore';
import type { AgentState } from '@/api/types';
import {
  readExecutionRunParentSessionPermissionResponseTarget,
  type ExecutionRunParentSessionPermissionResponseTarget,
} from '@/agent/executionRuns/policy/executionRunPermissionInteractionPolicy';
import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import { logger } from '@/ui/logger';
import type { PermissionResult } from '@/agent/permissions/BasePermissionHandler';
import { resolveNativePermissionChoice } from '@/agent/permissions/nativePermissionChoice';
import { StructuredQuestionAnswersV1Schema, StructuredQuestionAnswerDetailsV1Schema } from '@happier-dev/protocol/tools/structuredQuestionAnswersV1';

export type { ExecutionRunParentSessionPermissionResponseTarget };

export type ExecutionRunPermissionRequestStore = Readonly<
  Pick<AgentStateRequestStore, 'publishRequest' | 'registerResponseTargetHandler'>
  & Partial<Pick<AgentStateRequestStore,
    'rebindPersistenceTargetFrom' | 'listOutstandingRequests' | 'readOutstandingRequest'
    | 'publishRequestAndWait' | 'completeRequest' | 'retireCompletedRequestsForTurn' | 'cancelRunRequests'
    | 'captureRequestApplication' | 'withRunRequestApplication' | 'readAppliedCompletion' | 'recoverAppliedCompletions' | 'subscribeToRunRequestChanges'
    | 'hasPermissionResponseClaim'>>
>;

/** Standalone detached requests belong to the live Run, with an exact response binding for each turn. */
export function createStandaloneExecutionRunPermissionStore(runId: string): ExecutionRunPermissionRequestStore {
  let state: AgentState = {};
  return new AgentStateRequestStore({
    logPrefix: '[DETACHED EXECUTION RUN]',
    target: {
      scopeId: runId,
      readState: () => state,
      updateState: update => { state = update(state); },
    },
  });
}

/** Transport projection over the request owner: never retains or decides permissions. */
export function observeExecutionRunPermissionStore(
  store: ExecutionRunPermissionRequestStore,
  changed: () => void,
): ExecutionRunPermissionRequestStore {
  return {
    ...(store.hasPermissionResponseClaim ? { hasPermissionResponseClaim: (id) => store.hasPermissionResponseClaim!(id) } : {}),
    ...(store.captureRequestApplication ? { captureRequestApplication: (id) => store.captureRequestApplication!(id) } : {}),
    ...(store.withRunRequestApplication ? {
      withRunRequestApplication: (id, apply) => store.withRunRequestApplication!(id, apply),
    } : {}),
    ...(store.readAppliedCompletion ? { readAppliedCompletion: (params) => store.readAppliedCompletion!(params) } : {}),
    ...(store.recoverAppliedCompletions ? { recoverAppliedCompletions: () => store.recoverAppliedCompletions!() } : {}),
    ...(store.listOutstandingRequests ? { listOutstandingRequests: () => store.listOutstandingRequests!() } : {}),
    ...(store.readOutstandingRequest ? { readOutstandingRequest: (id) => store.readOutstandingRequest!(id) } : {}),
    publishRequest: (params) => {
      if (store.publishRequestAndWait) {
        void store.publishRequestAndWait(params).then(changed).catch((error: unknown) => {
          logger.debug('[EXECUTION RUN] Failed to publish permission request (non-fatal)', error);
        });
      } else { store.publishRequest(params); changed(); }
    },
    ...(store.publishRequestAndWait ? { publishRequestAndWait: async (params: Parameters<NonNullable<ExecutionRunPermissionRequestStore['publishRequestAndWait']>>[0]) => {
      await store.publishRequestAndWait!(params); changed();
    } } : {}),
    ...(store.completeRequest ? { completeRequest: async (params: Parameters<NonNullable<ExecutionRunPermissionRequestStore['completeRequest']>>[0]) => {
      const completed = await store.completeRequest!(params); changed(); return completed;
    } } : {}),
    ...(store.cancelRunRequests ? { cancelRunRequests: async (runId: string) => {
      await store.cancelRunRequests!(runId); changed();
    } } : {}),
    ...(store.retireCompletedRequestsForTurn ? { retireCompletedRequestsForTurn: async (id: string) => {
      await store.retireCompletedRequestsForTurn!(id); changed();
    } } : {}),
    registerResponseTargetHandler: (...params) => store.registerResponseTargetHandler(...params),
  };
}

/** The one way an input gets its request store: questions go there and answers come back to this controller. */
export function bindExecutionRunInputPermissionStore(
  controller: Pick<ExecutionRunBackendController, 'currentInputPermissionRequestStore'>,
  input: Readonly<{ localInputId: string; turnId?: string; store: ExecutionRunPermissionRequestStore }>,
  handleResponse: (dispatch: AgentStateResponseTargetDispatch) => Promise<boolean>,
): void {
  controller.currentInputPermissionRequestStore = {
    ...input,
    releaseResponseTarget: input.store.registerResponseTargetHandler('execution_run_host_bridge', handleResponse,
      { application: 'beforeCompletion' }),
  };
}

export type ExecutionRunPermissionRequestStoreProvider = () => ExecutionRunPermissionRequestStore | null | undefined;

export function readExecutionRunPermissionResponseTargetFromDispatch(
  dispatch: AgentStateResponseTargetDispatch,
): ExecutionRunParentSessionPermissionResponseTarget | null {
  return readExecutionRunParentSessionPermissionResponseTarget(dispatch.responseTarget);
}

export function readExecutionRunPermissionResponseApprovedFromDispatch(
  dispatch: AgentStateResponseTargetDispatch,
): boolean | null {
  const completed = dispatch.completedRequest;
  const status = typeof completed.status === 'string' ? completed.status.trim() : '';
  if (status === 'approved') return true;
  if (status === 'denied' || status === 'canceled' || status === 'cancelled') return false;

  const decision = typeof completed.decision === 'string' ? completed.decision.trim() : '';
  if (
    decision === 'approved'
    || decision === 'approved_for_session'
    || decision === 'approved_execpolicy_amendment'
  ) {
    return true;
  }
  if (decision === 'denied' || decision === 'abort') return false;
  return null;
}

/** Read the incumbent completion's native offer or structured answer without reducing it to a boolean. */
export function readExecutionRunPermissionResponseFromDispatch(
  dispatch: AgentStateResponseTargetDispatch,
): PermissionResult | boolean | null {
  const completed = dispatch.completedRequest;
  if (completed.nativeChoices != null) {
    return resolveNativePermissionChoice(completed.nativeChoices, completed.nativeChoice)?.result ?? null;
  }
  if (completed.structuredAnswersV1 !== undefined) {
    const answers = StructuredQuestionAnswersV1Schema.safeParse(completed.structuredAnswersV1);
    const details = completed.answerDetails === undefined ? undefined
      : StructuredQuestionAnswerDetailsV1Schema.safeParse(completed.answerDetails);
    if (!answers.success || (details && !details.success)) return null;
    return { decision: 'approved', answers: answers.data,
      ...(details?.success ? { answerDetails: details.data } : {}) };
  }
  return readExecutionRunPermissionResponseApprovedFromDispatch(dispatch);
}
