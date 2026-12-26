import { readActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { AGENT_START_REFUSAL_CODES_V1 } from '@happier-dev/protocol/account/settings/agentStartRefusalCodesV1';
import { DEPLOYMENT_TELEMETRY_NOT_SET_UP_V1, isDeploymentTelemetryNotSetUpV1 } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ACCOUNT_UPGRADE_REQUIRED_MESSAGE, ACCOUNT_UPGRADE_REQUIRED_REASON, PQ_ACCOUNT_FOREIGN_MACHINE, PQ_ACCOUNT_FOREIGN_MACHINE_MESSAGE } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { refuseExternalActionPhase } from '@/daemon/externalActions/externalActionPhase';

const isAgentStartRefusalCode = (code: string | undefined): code is typeof AGENT_START_REFUSAL_CODES_V1[number] =>
  (AGENT_START_REFUSAL_CODES_V1 as readonly (string | undefined)[]).includes(code);

/** Diagnostic outcome of the incumbent issuer, never a second admission decision. */
export type ExternalActionIssuerRefusal = Readonly<{
  ok: false;
  phase: 'preparation' | 'mint' | 'binding' | 'requester_bootstrap';
  requiredFact: string;
  code?: string;
  requestId?: string;
  details?: unknown;
  failureCause?: ActionExecuteFailure['failureCause'];
}>;

/** Existing Action failure vocabulary carries the issuer's decision to the agent. */
export function projectSessionActionIssuerRefusal(refusal: ExternalActionIssuerRefusal,
  machineId?: string, signal?: AbortSignal, actionId?: string): ActionExecuteFailure {
  if (signal?.aborted) return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
  const phase = `session.authorization.${refusal.phase}`;
  const errorCode = refusal.code ?? 'action_forbidden';
  const failureCause = refusal.failureCause ?? readActionFailureCauseV1({ phase, errorClass: 'Error', errorCode, httpStatus: null });
  if (refusal.phase === 'mint' && errorCode === PQ_ACCOUNT_FOREIGN_MACHINE && actionId === SESSION_SPAWN_NEW_ACTION_ID_V1) {
    const upgradeRequired = !('kind' in failureCause) && failureCause.nativeErrorReason === ACCOUNT_UPGRADE_REQUIRED_REASON;
    return { ok: false, errorCode,
      error: upgradeRequired ? ACCOUNT_UPGRADE_REQUIRED_MESSAGE : PQ_ACCOUNT_FOREIGN_MACHINE_MESSAGE,
      ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
      details: { reason: errorCode, phase },
      failureCause };
  }
  // Home's Agent-start admission (target availability, Machine reach, ...)
  // refused before minting; retain that owner's typed result and details
  // instead of inventing a missing Account authorization.
  if (isAgentStartRefusalCode(refusal.code)) return {
    ok: false, errorCode: refusal.code, error: refusal.code,
    ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
    ...(refusal.details === undefined ? {} : { details: refusal.details }),
    failureCause,
  };
  if (failureCause.phase === 'session.authorization.mint' && failureCause.errorCode === 'access_removed') {
    return { ok: false, errorCode, error: errorCode,
      ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
      details: { reason: failureCause.errorCode }, failureCause };
  }
  // Home admitted the read and found no collector: the owner's answer and its way to set one up, not an access refusal.
  if (isDeploymentTelemetryNotSetUpV1(refusal.code, refusal.details)) return {
    ok: false, errorCode: DEPLOYMENT_TELEMETRY_NOT_SET_UP_V1, error: DEPLOYMENT_TELEMETRY_NOT_SET_UP_V1,
    ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
    details: refusal.details, failureCause,
  };
  // Home's Machine admission named the Manage requirement. Reconnecting cannot
  // grant Manage, so the reason and remedy follow that typed cause; the remedy
  // is the Machine availability diagnostic's existing Manage remedy.
  if (refusal.failureCause && !('kind' in refusal.failureCause)
    && refusal.failureCause.errorCode === 'machine_manage_required') {
    return { ok: false, errorCode, error: errorCode,
      ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
      details: { reason: refusal.failureCause.errorCode, phase, requiredFact: 'machine_manage_role',
        remedy: 'request_machine_manage_access' },
      failureCause: refusal.failureCause };
  }
  const ownerDetails = refusal.details && typeof refusal.details === 'object' ? refusal.details : {};
  const requiredFact = 'requiredFact' in ownerDetails && typeof ownerDetails.requiredFact === 'string'
    ? ownerDetails.requiredFact : refusal.requiredFact;
  const remedy = 'remedy' in ownerDetails && typeof ownerDetails.remedy === 'string'
    ? ownerDetails.remedy : refusal.phase === 'mint'
      ? 'Reconnect this Account to its Home, then retry from a fresh Session'
      : refusal.phase === 'binding'
        ? 'Update Home and this Machine, then retry from a fresh Session'
        : 'Start a fresh Session on the connected Machine, then retry the action';
  // Only our static branch fact is logged, never Home details, proof, or input.
  refuseExternalActionPhase(phase, machineId, undefined, { refusalBranch: refusal.requiredFact });
  return { ok: false, errorCode, error: errorCode,
    ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
    details: { ...ownerDetails, reason: 'external_authorization_refused', phase: 'phase' in ownerDetails ? ownerDetails.phase : phase, requiredFact, remedy },
    failureCause };
}
