import type { ConnectedAccountServiceKey } from '@happier-dev/protocol';
import { CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES } from '../../runs/materializeContract';
import type { ConnectedServiceAuthGroupSwitchResult } from '../switching/ConnectedServiceAuthGroupSwitchCoordinator';

type ConnectedServiceAuthGroupMemberExclusions = Extract<
  ConnectedServiceAuthGroupSwitchResult, { status: 'no_eligible_member' }
>['excluded'];

export class ConnectedServiceSpawnNoEligibleMemberError extends Error {
  readonly code = CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.noEligibleMember;
  readonly failureCause:
    | Readonly<{ code: 'usage_limit'; phase: 'client_start'; failureReason: 'usage_limit'; resetAtMs?: number }>
    | Readonly<{ code: typeof CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.noEligibleMember;
        phase: 'client_start'; failureReason: 'session_configuration_invalid' }>
    | undefined;
  constructor(
    readonly excluded: ConnectedServiceAuthGroupMemberExclusions,
    readonly serviceId: ConnectedAccountServiceKey,
    readonly retryAtMs: number | null = null,
  ) {
    super(`Connected-service account group has no eligible member${excluded.length > 0
      ? ` (${excluded.map(member => `${member.profileId}:${member.reason}`).join(', ')})`
      : ''}`);
    this.name = 'ConnectedServiceSpawnNoEligibleMemberError';
    if (excluded.length === 0) {
      this.failureCause = { code: this.code, phase: 'client_start', failureReason: 'session_configuration_invalid' };
      return;
    }
    this.failureCause = excluded.some(member => member.reason === 'quota_exhausted')
      && excluded.every(member => member.reason === 'quota_exhausted' || member.reason === 'disabled')
      ? { code: 'usage_limit', phase: 'client_start', failureReason: 'usage_limit',
          ...(retryAtMs === null ? {} : { resetAtMs: retryAtMs }) }
      : undefined;
  }
}
