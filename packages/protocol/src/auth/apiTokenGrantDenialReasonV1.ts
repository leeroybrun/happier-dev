import { z } from '../zodRuntimePolicy.js';

export const ApiTokenGrantDenialReasonV1Schema = z.enum([
  'action_not_granted',
  'credential_grant_updating',
  'credential_grant_unavailable',
  'target_required',
  'target_not_granted',
  'create_not_granted',
  'automation_not_granted',
  'environment_not_granted',
  /** A limited token can't start an Agent, in a Session or in the background, on the person's own computer. */
  'run_agent_start_not_granted',
  /** The Account is encrypted: a token can't start work on its computers yet. */
  'encrypted_account_not_supported',
  /** The token was revoked, or expired, before the work started. */
  'credential_not_current',
  /** A token plans the setup of one computer per call. */
  'one_computer_per_plan',
]);
export type ApiTokenGrantDenialReasonV1 = z.infer<typeof ApiTokenGrantDenialReasonV1Schema>;

export function readApiTokenGrantDenialMessageV1(reason: ApiTokenGrantDenialReasonV1, actionId: string | undefined): string | undefined {
  return reason === 'action_not_granted' && actionId
    ? `The token does not allow ${actionId}, so create a token that allows it or start as yourself.`
    : undefined;
}
