import type { ActionExecuteFailure, ActionFailureCauseV1 } from '../actions/actionExecutionResult.js';
import * as z from '../zodRuntimePolicy.js';

/** Failed authority/custody facts only: no ids, policy values or credential content. */
export const ApprovalStaleReasonSchema = z.enum([
  'origin_not_current', 'origin_version', 'origin_invalid', 'origin_action_changed',
  'currentness_owner_unavailable', 'currentness_read_failed',
  'home_changed', 'home_unavailable', 'machine_changed', 'account_changed', 'account_unavailable',
  'credential_changed', 'credential_not_current', 'credential_expired', 'target_unavailable', 'plugin_source_changed',
  'automation_run_changed', 'session_changed', 'permission_changed', 'run_occurrence_changed',
  'requester_account_unavailable',
  'workflow_authorization_unavailable', 'workflow_authorization_changed',
  'spawn_policy_unavailable', 'spawn_policy_changed',
  'directory_approval_missing', 'directory_changed', 'live_invocation_unavailable',
  // The request predates recording the start's Profile version; only a new request can show what will run.
  'launch_profile_unrecorded',
]);
export type ApprovalStaleReason = z.infer<typeof ApprovalStaleReasonSchema>;
export type ReportApprovalOriginStale = (reason: ApprovalStaleReason, failureCause?: ActionFailureCauseV1) => void;
export const ApprovalStaleFailureDetailsSchema = z.strictObject({ reason: ApprovalStaleReasonSchema });

/** Lost private custody is availability; changed authority or subject facts are staleness. */
export function buildApprovalOriginFailure(reason: ApprovalStaleReason, failureCause?: ActionFailureCauseV1): ActionExecuteFailure {
  const errorCode = reason === 'live_invocation_unavailable' ? 'approval_origin_unavailable' : 'approval_stale';
  const error = reason === 'credential_not_current'
    ? 'The API token that requested this Action is no longer valid. Start it again as yourself.'
    : errorCode;
  return { ok: false, errorCode, error, details: { reason }, ...(failureCause ? { failureCause } : {}) };
}
