import type { AccountEncryptionCurrentnessResponse } from '../../account/encryptionMode.js';
import type { z } from '../../zodRuntimePolicy.js';
import type { ActionExecuteFailure } from '../../actions/actionExecutionResult.js';
import { isPrivateSessionSpawnRpcMethodV1 } from '../../machines/peer/mediation/rpc/governanceV1.js';
import { RPC_METHODS } from '../../rpc/methods.js';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '../../crypto/pairingProvisioning.js';
import type {
  SessionRequesterBootstrapRpcRequestV1,
  SessionRequesterHandoffBootstrapRpcRequestV1,
  SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema,
  SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema,
} from './sessionRequesterBootstrapV1.js';

export const INSTALLATION_KEY_REFUSAL_CODES_V1 = ['installation_key_unbound', 'installation_key_mismatch'] as const;
export const installationKeyRefusedMessage = (machine: string) => `Update or restart Happier on ${machine}, then try again. If it still fails, open Happier on a device where you signed in with your recovery key, or pair the computer again. Nothing was sent to it.`;

export const PQ_ACCOUNT_FOREIGN_MACHINE = 'pq_account_foreign_machine' as const;
export const PQ_ACCOUNT_FOREIGN_MACHINE_MESSAGE = "This Machine belongs to another person and can't open this Account's encrypted data. Start on one of your own Machines.";
/** The App says the same through errors.machineKeyPending; CLI and agents read this text with the typed recipient_key_pending code. */
export const RECIPIENT_KEY_PENDING_MESSAGE = "Access is waiting for this Machine’s encryption key. The owner’s Happier can deliver it when they’re online.";
const PAIRED_TERMINAL_SESSION_START_MESSAGE = "A CLI sign-in made by pairing can't start an encrypted Session on another person's Machine. Sign this CLI in with your recovery key (happier auth recovery-key login) or your email and password (happier auth email login), or start it from the Happier app.";

type RequesterCustodyRpcRequestUnionV1 =
  | SessionRequesterBootstrapRpcRequestV1
  | SessionRequesterHandoffBootstrapRpcRequestV1
  | z.infer<typeof SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema>
  | z.infer<typeof SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema>;

export type RequesterCustodyMachineRpcRequestDescriptorV1 =
  | Pick<SessionRequesterBootstrapRpcRequestV1, 'kind' | 'scope'>
  | Pick<Exclude<RequesterCustodyRpcRequestUnionV1, SessionRequesterBootstrapRpcRequestV1>, 'kind'>;

const REQUESTER_CUSTODY_BOOTSTRAP_SCOPE_RPC_METHOD_V1 = {
  session: RPC_METHODS.SESSION_SPAWN_NEW,
  workflow_trigger: RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY,
} as const satisfies Record<NonNullable<SessionRequesterBootstrapRpcRequestV1['scope']>, string>;

const REQUESTER_CUSTODY_NON_BOOTSTRAP_KIND_RPC_METHOD_V1 = {
  requester_session_handoff_bootstrap_v1: RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3,
  requester_session_handoff_preflight_bootstrap_v1: RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3,
  requester_session_handoff_workspace_capture_v1: RPC_METHODS.DAEMON_SESSION_HANDOFF_WORKSPACE_CAPTURE_V3,
} as const satisfies Record<
  Exclude<RequesterCustodyRpcRequestUnionV1['kind'], 'requester_session_bootstrap_v1'>,
  string
>;

export function resolveRequesterCustodyMachineRpcMethodV1(
  request: RequesterCustodyMachineRpcRequestDescriptorV1,
): string {
  if (request.kind === 'requester_session_bootstrap_v1') {
    return REQUESTER_CUSTODY_BOOTSTRAP_SCOPE_RPC_METHOD_V1[request.scope ?? 'session'];
  }
  return REQUESTER_CUSTODY_NON_BOOTSTRAP_KIND_RPC_METHOD_V1[request.kind];
}

export const REQUESTER_CUSTODY_MACHINE_RPC_METHODS_V1: ReadonlySet<string> = new Set([
  ...Object.values(REQUESTER_CUSTODY_BOOTSTRAP_SCOPE_RPC_METHOD_V1),
  ...Object.values(REQUESTER_CUSTODY_NON_BOOTSTRAP_KIND_RPC_METHOD_V1),
  // A handoff's first question to the target, before the Session stops: its other steps there need the requester's sign-in.
  RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET,
]);

export function isRequesterCustodyMachineRpcMethodV1(method: string): boolean {
  return REQUESTER_CUSTODY_MACHINE_RPC_METHODS_V1.has(method) || isPrivateSessionSpawnRpcMethodV1(method);
}

export function createPqAccountForeignMachineFailure(): ActionExecuteFailure & Readonly<{ errorCode: typeof PQ_ACCOUNT_FOREIGN_MACHINE }> {
  return {
    ok: false,
    errorCode: PQ_ACCOUNT_FOREIGN_MACHINE,
    error: PQ_ACCOUNT_FOREIGN_MACHINE_MESSAGE,
    effectAttempted: false,
    failureCause: {
      phase: 'execution_authorization',
      errorClass: 'Error',
      httpStatus: null,
      errorCode: PQ_ACCOUNT_FOREIGN_MACHINE,
    },
  };
}

/** A paired terminal signs in below the person's own Account sign-in, so it can't publish a scoped start's key and grants. */
export function createPairedTerminalSessionStartFailure(): ActionExecuteFailure & Readonly<{ errorCode: typeof PQ_ACCOUNT_FOREIGN_MACHINE }> {
  return {
    ...createPqAccountForeignMachineFailure(),
    error: PAIRED_TERMINAL_SESSION_START_MESSAGE,
    failureCause: {
      phase: 'execution_authorization',
      errorClass: 'Error',
      httpStatus: null,
      errorCode: PQ_ACCOUNT_FOREIGN_MACHINE,
      nativeErrorReason: 'paired_terminal_session_start',
    },
  };
}

/** The next step for an Account whose starts on another person's Machine need the upgrade first. */
export const ACCOUNT_UPGRADE_REQUIRED_MESSAGE = "Finish upgrading your Account’s encryption before starting on another person’s Machine.";
export const ACCOUNT_UPGRADE_REQUIRED_REASON = 'account_upgrade_required';

/** The sender refuses this itself: a start there would need an Account key on another person's Machine. */
export function createAccountUpgradeRequiredFailure(): ActionExecuteFailure & Readonly<{ errorCode: typeof PQ_ACCOUNT_FOREIGN_MACHINE }> {
  const failure = createPqAccountForeignMachineFailure();
  return { ...failure, error: ACCOUNT_UPGRADE_REQUIRED_MESSAGE,
    failureCause: { ...failure.failureCause!, nativeErrorReason: ACCOUNT_UPGRADE_REQUIRED_REASON } };
}

export const TEAM_PRESET_ENCRYPTED_ACCOUNT_MESSAGE = "This Team’s cloud computers can’t be started from an encrypted account yet. Choose one of your own computers, or a computer someone shared with you.";
export const TEAM_PRESET_ENCRYPTED_ACCOUNT_REASON = 'team_preset_encrypted_account';

/** A Team Preset's start on another person's controller has no encrypted form yet. */
export function createTeamPresetEncryptedAccountFailure() {
  const failure = createPqAccountForeignMachineFailure();
  return { ...failure, error: TEAM_PRESET_ENCRYPTED_ACCOUNT_MESSAGE,
    failureCause: { ...failure.failureCause!, nativeErrorReason: TEAM_PRESET_ENCRYPTED_ACCOUNT_REASON } };
}

export const PRESET_NEEDS_MANAGING_COMPUTER_MESSAGE = "No computer manages this preset, so it can’t be started from here. Choose one of your own computers to manage it.";
/** The Home makes a preset's computer for an Agent only from the person's own plain preset, on their own computer. */
export const PRESET_NEEDS_MANAGING_COMPUTER_REASON = 'preset_needs_managing_computer';

export const OWN_MACHINE_ACCOUNT_KEYS_PHASE = 'requester.own_machine_keys';
export const OWN_MACHINE_ACCOUNT_KEYS_MESSAGE = "This Machine doesn’t have your Account’s current encryption key. To continue, pair this Machine again.";

/** The person's own Machine works with the keys its daemon holds, and it holds none or older ones. */
export function createOwnMachineAccountKeysFailure(): ActionExecuteFailure {
  return { ok: false, errorCode: PAIRING_CONTENT_RELINK_REQUIRED, error: OWN_MACHINE_ACCOUNT_KEYS_MESSAGE, effectAttempted: false,
    failureCause: { phase: OWN_MACHINE_ACCOUNT_KEYS_PHASE, errorClass: 'Error', httpStatus: null, errorCode: PAIRING_CONTENT_RELINK_REQUIRED } };
}

export const ACCOUNT_KEY_PROOF_REQUIRED = 'account_key_proof_required' as const;
export const ACCOUNT_KEY_PROOF_REQUIRED_MESSAGE = "Happier couldn't confirm that this request came from one of your devices, so nothing ran. Update the App or CLI you used, then try again.";

/** The person's own Machine got a request in their name without a proof made with their Account's key. */
export function createAccountKeyProofRequiredFailure(): ActionExecuteFailure {
  return { ok: false, errorCode: ACCOUNT_KEY_PROOF_REQUIRED, error: ACCOUNT_KEY_PROOF_REQUIRED_MESSAGE, effectAttempted: false,
    failureCause: { phase: OWN_MACHINE_ACCOUNT_KEYS_PHASE, errorClass: 'Error', httpStatus: null, errorCode: ACCOUNT_KEY_PROOF_REQUIRED } };
}

/** Public Account enrollment data for the refusal shown at dispatch. */
export function hasSessionMachineAccountEnrollment(input: Pick<AccountEncryptionCurrentnessResponse,
  'accountScopedWriteV2At' | 'pqEnrollmentAvailable'> | null | undefined): boolean {
  return input?.accountScopedWriteV2At != null || input?.pqEnrollmentAvailable === true;
}

/**
 * No Account key leaves the person's devices, so work that reads Account content on another person's Machine is refused
 * for every encrypted Account. An enrolled Account still has the scoped Session or Review start. The Home asks this
 * early, also for older clients; the sending device refuses by itself.
 */
export function readSessionMachineEncryptionRefusal(input: Readonly<{
  actorAccountId: string;
  custodianAccountId: string | undefined;
  accountEncryptionMode: 'plain' | 'e2ee';
  enrolled: boolean;
  scopedStart?: boolean;
}>): (ActionExecuteFailure & Readonly<{ errorCode: typeof PQ_ACCOUNT_FOREIGN_MACHINE }>) | null {
  if (input.accountEncryptionMode !== 'e2ee' || !input.custodianAccountId || input.actorAccountId === input.custodianAccountId) return null;
  if (!input.enrolled) return createAccountUpgradeRequiredFailure();
  return input.scopedStart ? null : createPqAccountForeignMachineFailure();
}
