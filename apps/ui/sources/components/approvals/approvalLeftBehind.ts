import * as React from 'react';
import { isMachineReplaced } from '@happier-dev/protocol/machines/identity/canonicalMachineId';
import { hasDeferredApprovalSessionResult, hasDeferredTargetApprovalSessionResult } from '@happier-dev/protocol/actions/executor/approvalResults';
import { ActionIdSchema, SECRET_REQUEST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { requiresConfidentialActionChoice } from '@happier-dev/protocol/actions/executor/confidentialInputs';
import { isApprovedTargetActionUnclaimed } from '@happier-dev/protocol/approvals/approvalAutomaticChecks';
import { isApprovalRequestV2TerminalStatus, type ApprovalRequest } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { canSendApprovalResultAgainV1 } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { isTargetApproval, resolveApprovalExecutor } from '@happier-dev/protocol/approvals/resolveApprovalExecutor';
import type { TargetActionApprovalRequestV1 } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';

import { useServerProfilesGeneration } from '@/hooks/server/useServerProfilesGeneration';
import { useApprovalAnswerInFlight } from '@/sync/domains/artifacts/approvalsDecidingHere';
import { isCloudComputerGone } from '@/sync/domains/machines/identity/filterVisibleMachines';
import { isMachineRevoked } from '@/sync/domains/machines/identity/resolveReplacementAwareMachineRpcTarget';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { resolveApprovalReplayRoute } from '@/sync/ops/actions/approvalReplayRoute';
import { useServerScopedMachineRecordSelection } from '@/sync/store/hooks';
import { t } from '@/text';
import { getMachineSentenceName } from '@/utils/sessions/machineDisplayNames';

import { readApprovalResultDelivery } from './approvalResultDelivery';

/** What the App that answered may leave undone when it is closed right after the press. */

/** Finished, a Session waits for the answer, and nothing records that it was sent. */
export function isApprovalAnswerUnrecorded(request: ApprovalRequest | TargetActionApprovalRequestV1): boolean {
  return isApprovalRequestV2TerminalStatus(request.status) && readApprovalResultDelivery(request) === undefined
    && (isTargetApproval(request) ? hasDeferredTargetApprovalSessionResult(request) : hasDeferredApprovalSessionResult(request));
}

type ExecutorComputerNotice = Readonly<{ kind: 'deleted' | 'starting'; text: string }>;

/** Read the executor in the approval's Home. Missing inventory carries no deletion or wake information. */
export function useApprovalExecutorComputer(
  request: ApprovalRequest | TargetActionApprovalRequestV1 | null | undefined,
  artifactId: string,
): ExecutorComputerNotice | null {
  const inFlight = useApprovalAnswerInFlight(artifactId);
  const serverProfilesGeneration = useServerProfilesGeneration();
  const target = React.useMemo(() => {
    if (!request || isApprovalRequestV2TerminalStatus(request.status)) return [];
    const executor = resolveApprovalExecutor(request);
    if (executor.kind !== 'daemon') return [];
    const origin = isTargetApproval(request) || request.v === 2 ? request.executionOriginV1 : undefined;
    const serverId = origin?.serverIdentityId?.trim()
      ? resolveApprovalReplayRoute(request)?.serverId
      : origin?.serverId.trim() || (isTargetApproval(request) ? request.replayPlacement?.serverId.trim() : null);
    return serverId ? [{ serverId, machineId: executor.machineId }] : [];
  }, [request, serverProfilesGeneration]);
  // The wake can begin before the daemon can record the first answer.
  const afterYes = inFlight === 'approve' || request?.status === 'approved' || request?.status === 'executing';
  const [deleted, startingMachine] = useServerScopedMachineRecordSelection(target, state => {
    const [address] = target;
    if (!address) return [false, null] as const;
    const machine = resolveServerScopedMachine(state, address.serverId, address.machineId);
    if (!isMachineReplaced(machine) && (isMachineRevoked(machine) || isCloudComputerGone(machine))) return [true, null] as const;
    return [false, afterYes && machine?.managedInputRuntime?.state === 'starting'
      ? getMachineSentenceName(machine) : null] as const;
  });
  if (deleted) return { kind: 'deleted', text: t('approvals.executorComputerDeleted') };
  if (startingMachine !== null) return { kind: 'starting', text: t('managedWake.starting', { machine: startingMachine }) };
  return null;
}

/** Approved and never started: the same approval can still start it, once. */
export function canStartApprovedRequest(
  request: ApprovalRequest | TargetActionApprovalRequestV1,
  computerNotice?: ExecutorComputerNotice | null,
): boolean {
  if (computerNotice || !isApprovedTargetActionUnclaimed(request)) return false;
  // A private value is entered for one run and never stored, so there is nothing to start this one with.
  if (!isTargetApproval(request)) {
    const action = ActionIdSchema.safeParse(request.actionId);
    if (request.actionId === SECRET_REQUEST_ACTION_ID_V1
      || action.success && requiresConfidentialActionChoice(action.data, request.preview)) return false;
  }
  const executor = resolveApprovalExecutor(request);
  // A computer that still holds a plugin Action's call takes the saved answer again, as one that runs the stored request does.
  return executor.kind === 'daemon' || (isTargetApproval(request)
    ? executor.kind === 'live_invocation' && executor.daemonMachineId !== undefined : executor.kind === 'app');
}

/** Started by the App that approved it, which alone can report how it went. */
export function runsInApprovingApp(request: ApprovalRequest | TargetActionApprovalRequestV1): boolean {
  return request.status === 'executing' && !isTargetApproval(request) && resolveApprovalExecutor(request).kind === 'app';
}

/** Something a person can still do for a request nobody finishes on its own. */
function needsPress(request: ApprovalRequest): boolean {
  return canStartApprovedRequest(request) || isApprovalAnswerUnrecorded(request)
    || isApprovalRequestV2TerminalStatus(request.status) && canSendApprovalResultAgainV1(readApprovalResultDelivery(request));
}

/** Said at the tool call that asked. */
export function isLeftBehindAtItsCall(request: ApprovalRequest, decidingHere = false): boolean {
  return !decidingHere && request.origin?.kind === 'transcript_tool_call' && (needsPress(request) || runsInApprovingApp(request));
}

/** Without a call to say it at, it waits above the composer. A withdrawn request asks for nothing. */
export function isLeftBehindWithoutCall(request: ApprovalRequest, decidingHere = false): boolean {
  return !decidingHere && request.origin?.kind !== 'transcript_tool_call' && request.status !== 'canceled' && needsPress(request);
}
