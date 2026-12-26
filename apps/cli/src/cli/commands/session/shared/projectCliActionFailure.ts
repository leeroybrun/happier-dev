import { stripVTControlCharacters } from 'node:util';
import { MACHINE_REMOVE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/machineConnectionActionIdsV1';
import { API_TOKEN_PRESENT_USER_REFUSAL } from '@happier-dev/protocol/auth/accountApiTokenCredentialV1';
import { isSessionWithoutRequesterSignInCauseV1, SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import {
  APPROVAL_NOT_SUPPORTED_REASONS_V1,
  projectActionExecuteFailure,
  projectActionFailureForAgentV1,
  type ActionExecuteResult,
  type ActionFailureCauseV1,
} from '@happier-dev/protocol/actions/actionExecutionResult';
import { HomeMtlsMappingReviewV1Schema } from '@happier-dev/protocol/home/governance/settings';
import { isDeploymentTelemetryNotSetUpV1 } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import { readDeploymentInstallationReplacementRefusalV1, readDeploymentRefusalRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { ActionInputIssueSchema } from '@happier-dev/protocol/actions/executor/actionInputValidation';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { isRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { MACHINE_MANAGE_REQUIRED, MACHINE_MANAGE_REQUIRED_MESSAGE } from '@happier-dev/protocol/machines/machineAccessV1';
import { describeAccountRoleSettingsStartRefusalV1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { describeKeyHandoffRefusal } from '@/cli/actions/teamArtifactCustodyText';
import { configuration } from '@/configuration';
import { describeHomeCertificateActionFailure } from '@/server/homeClientCertificateFiles';
import { describeProviderRefusalV1, readProviderRefusalV1 } from '@happier-dev/protocol/providers/refusalTextV1';
import { readSessionRuntimeFailureCause } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type { SessionGoalControlFailureV1 } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateRpc';
import { describeTeamCredentialRefusal } from './teamCredentialRefusalText';

export type CliActionFailure = Readonly<{
  errorCode: string;
  errorMessage?: string;
  requestId?: string;
  candidates?: readonly string[];
  details?: unknown;
  failureCause?: ActionFailureCauseV1;
  effectAttempted?: boolean;
  goalControlFailure?: SessionGoalControlFailureV1;
  automationNotices?: ActionExecuteResult['automationNotices'];
}>;

export type CliActionFailurePresentationOptions = Readonly<{ actionId?: string; reviewStart?: boolean; modelId?: string }>;

/** The Agent itself refused the model once it had started; name the one that was asked for. */
function describeUnofferedModel(details: unknown, modelId: string | undefined): string | undefined {
  const cause = isRecord(details) && isRecord(details.launchError) ? details.launchError.failureCause : undefined;
  return modelId && isRecord(cause) && cause.code === 'native_model_not_selectable'
    ? `The Agent does not offer the model “${modelId}”. Choose another model, then try again.` : undefined;
}

const CERTIFICATE_REVIEW_REASONS = {
  relink_required: 'must connect their certificate again',
  collision: 'shares this certificate name with another Account',
  last_login: 'has no other way to sign in',
  team_required: 'needs it for a Team',
} as const;

/** Changing how certificates are recognised needs a review first; say who is affected and how to see the rest or go on. */
function describeCertificateMappingReview(details: unknown): string | undefined {
  const review = HomeMtlsMappingReviewV1Schema.safeParse(details).data;
  if (!review) return undefined;
  const { counts, items, nextCursor } = review.impact;
  const name = (value: string) => stripVTControlCharacters(value).replace(/\p{Cc}+/gu, ' ');
  return [
    `Nothing was saved. This changes how certificates are recognised: ${counts.automatic} move along, `
      + `${counts.needsAttention} need attention, ${counts.blocked} blocked.`,
    ...items.map(item => `  ${name(item.displayName ?? item.accountId)}: ${item.reason ? CERTIFICATE_REVIEW_REASONS[item.reason] : 'moves along'}`),
    ...(review.impact.teamRequiresCertificate ? ['  A Team accepts certificate sign-in only; it blocks this change.'] : []),
    ...(nextCursor ? [`To see more, repeat the command with --mtls-mapping-cursor ${nextCursor}`] : []),
    review.confirmation ? `To save it, repeat the command with --mtls-mapping-confirmation ${review.confirmation}`
      : 'Resolve the listed links, then repeat the command.',
  ].join('\n');
}

/** Home refused because no registered computer holds this terminal's sign-in: starting the daemon registers this one. */
export function describeUnregisteredComputerRefusal(details: unknown): string | undefined {
  return isRecord(details) && details.unregisteredComputer === true
    ? 'Your Account limits which computers agents can use, and this computer isn’t registered yet. Run `happier daemon start` to register this computer, then try again.'
    : undefined;
}

export function resolveActionFailureMessage(
  message: string | undefined,
  failureCause?: ActionFailureCauseV1,
  errorCode?: string,
  details?: unknown,
  options?: CliActionFailurePresentationOptions,
): string | undefined {
  const certificate = describeHomeCertificateActionFailure(failureCause, configuration.activeServerId);
  if (certificate) return certificate;
  const settings = describeAccountRoleSettingsStartRefusalV1({ errorCode, details, failureCause, reviewStart: options?.reviewStart });
  if (settings) return settings.message;
  const unregisteredComputer = describeUnregisteredComputerRefusal(details);
  if (unregisteredComputer) return unregisteredComputer;
  if (errorCode === 'invalid_parameters' && (!message || message === errorCode)
    && parseQualifiedPluginActionId(options?.actionId) && isRecord(details) && Array.isArray(details.issues)
    && details.issues.some(entry => {
      const issue = ActionInputIssueSchema.safeParse(entry).data;
      return issue?.code === 'unknown_action' && issue.path.length === 1 && issue.path[0] === 'id';
    })) {
    return 'No plugin on that computer offers this Action. Check the Action’s name and where the plugin is installed.';
  }
  if (errorCode === 'home_mtls_mapping_review') return describeCertificateMappingReview(details) ?? message;
  if (errorCode === 'session_crew_unavailable') return 'Could not change this Session’s Crew.';
  if (errorCode === 'session_model_not_saved') return 'The Session uses this model until it ends, but the choice isn’t saved. Only the owner of the Session can save it.';
  if (errorCode === 'session_role_not_saved') return 'Could not save the Role of this Session. Only its owner can, from the app or their own terminal.';
  if (errorCode === 'role_target_unavailable' && (!message || message === errorCode)) {
    return 'The selected Role is no longer available. Choose another Role before starting.';
  }
  if (errorCode === 'role_runs_as_mismatch' && (!message || message === errorCode)) {
    return 'This Role runs as a Session, so it can’t take a background task. Start a Session with it, or choose another Role.';
  }
  if (errorCode === 'workspace_unavailable' && options?.reviewStart && (!message || message === errorCode)) {
    return 'A Review reads changes from a Git repository, and none was found in this Session’s folder.';
  }
  if (errorCode === 'target_unavailable' && isRecord(details) && details.reason === 'profile_unavailable'
    && typeof details.presetId === 'string' && typeof details.presetName === 'string') {
    return `The Preset “${details.presetName}” is unavailable. Choose another setup for this Crew member.`;
  }
  if (errorCode === 'present_user_required' && message !== API_TOKEN_PRESENT_USER_REFUSAL) {
    // Account deletion names the app's own screen: the Home refused it, so there is no request to approve.
    if (isRecord(details) && isRecord(details.home) && typeof details.remedy === 'string') return details.remedy;
    if (options?.actionId === MACHINE_REMOVE_ACTION_ID_V1) {
      return 'Open Machines → Details → Remove machine in the signed-in Happier app.';
    }
    return 'Review and approve this Action in the Happier app.';
  }
  if (errorCode === 'recipient_key_unavailable' && isRecord(details) && details.reason === 'encryption_setup_required') {
    return 'Finish encryption setup on a signed-in device, or use your recovery key with `happier auth recovery-key login`.';
  }
  if (isSessionWithoutRequesterSignInCauseV1(failureCause)) return message && message !== errorCode ? message : SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1;
  if (errorCode === 'approvals_not_supported' && failureCause && 'nativeErrorReason' in failureCause
    && failureCause.nativeErrorReason === APPROVAL_NOT_SUPPORTED_REASONS_V1.requesterSignInRequired) {
    return 'This needs an approval, and that Machine can’t ask you for one. Do it in the Happier app, signed in to your Account.';
  }
  if (failureCause && 'nativeErrorReason' in failureCause && failureCause.nativeErrorReason === 'no_controller') {
    return 'This computer is paused, and only one of your devices can start it. Start it on its page in the Happier app, then try again.';
  }
  if (failureCause?.errorCode === MACHINE_MANAGE_REQUIRED) return MACHINE_MANAGE_REQUIRED_MESSAGE;
  if ((!message || message === errorCode) && errorCode === 'approval_execution_outcome_unknown'
    && isRecord(details) && details.reasonCode === 'credential_scope_denied') {
    return 'Approve this request in the Happier app. A terminal credential cannot approve its own request.';
  }
  // Only an open app can do this Action; its owner says which one the person has to open.
  if (isRecord(details) && details.reason === 'client_unavailable' && isRecord(details.recovery)
    && details.recovery.kind === 'connect_client' && typeof details.recovery.instruction === 'string') {
    return details.recovery.instruction;
  }
  if (errorCode === 'usage_limit') {
    const cause = readSessionRuntimeFailureCause({ details });
    if (cause?.code === 'usage_limit' && cause.phase === 'client_start') {
      const reset = new Date(cause.resetAtMs ?? NaN);
      const time = Number.isFinite(reset.getTime()) ? reset.toISOString().slice(0, 16).replace('T', ' ') : null;
      return time ? `The selected pool has reached its usage limits. Try again after ${time} UTC.`
        : 'The selected pool has reached its usage limits.';
    }
  }
  const provider = readProviderRefusalV1({ error: message, errorCode, details });
  if (provider) return describeProviderRefusalV1(provider, options?.modelId);
  const model = describeUnofferedModel(details, options?.modelId);
  if (model) return model;
  const handoff = !message || message === errorCode ? describeKeyHandoffRefusal(errorCode, details) : undefined;
  if (handoff) return handoff;
  const teamCredential = !message || message === errorCode ? describeTeamCredentialRefusal(errorCode, details) : undefined;
  if (teamCredential) return teamCredential;
  if (errorCode === 'artifact_encryption_material_unavailable' && (!message || message === errorCode)) {
    return readDeploymentRefusalRecoveryV1(errorCode, details)?.remedy ?? message;
  }
  if (isDeploymentTelemetryNotSetUpV1(errorCode, details) && (!message || message === errorCode)
    && typeof details === 'object' && details !== null && 'remedy' in details && typeof details.remedy === 'string') return details.remedy;
  const replacement = readDeploymentInstallationReplacementRefusalV1(errorCode, details);
  return replacement && (!message || message === errorCode) ? replacement.remedy : message;
}

export function projectCliActionFailure(failure: CliActionFailure, requestId?: string,
  options?: CliActionFailurePresentationOptions): Omit<CliActionFailure, 'errorCode' | 'errorMessage'> & Readonly<{ code: string; message?: string }> {
  const errorMessage = resolveActionFailureMessage(failure.errorMessage, failure.failureCause, failure.errorCode, failure.details, options);
  const projected = projectActionFailureForAgentV1(projectActionExecuteFailure({ ok: false, ...failure,
    error: errorMessage ?? failure.errorCode }, requestId));
  return {
    code: failure.errorCode,
    ...(projected.requestId === undefined ? {} : { requestId: projected.requestId }),
    ...(errorMessage || projected.error !== failure.errorCode ? { message: projected.error } : {}),
    ...(failure.candidates ? { candidates: failure.candidates } : {}),
    ...(projected.details !== undefined ? { details: projected.details } : {}),
    ...(projected.failureCause ? { failureCause: projected.failureCause } : {}),
    ...(projected.effectAttempted !== undefined ? { effectAttempted: projected.effectAttempted } : {}),
    ...(failure.goalControlFailure ? { goalControlFailure: failure.goalControlFailure } : {}),
  };
}
