import { admitTeamCredentialShareV1, teamCredentialShareNamesAccountV1, type TeamCredentialShareRefusalV1,
  type TeamCredentialSharesV1 } from '@happier-dev/protocol/teams/credentials/shareRecordV1';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol';
import type { PickPoolAccount } from '@happier-dev/cli-common/connectedAccounts';
import { computeTeamCredentialSourceMemberKeyV1 } from '@happier-dev/protocol/teams/credentials/directMaterialV1';
import type { TeamCredentialRouteV1 } from '@happier-dev/protocol/teams/credentials/deliveryV1';
import type { TeamCredentialSourceBindingV1, TeamCredentialSourceMemberV1 } from '@happier-dev/protocol/teams';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type { ApiMachineClient } from '@/api/apiMachine';
import { pickConnectedPoolAccount } from '@/daemon/connectedServices/accountGroups/selection/pickConnectedPoolAccount';
import { providerBrokerRetainedCurrentnessAffected } from './brokerRetainedCurrentnessInvalidation';
import { ProviderBrokerApplicationFailureError } from './providerBrokerApplicationFailure';

declare const admittedSource: unique symbol;

/** A Home-named source this Account's owner shared. Only the admission below creates one, and source openers accept nothing else. */
export interface AdmittedTeamCredentialSource<T extends TeamCredentialSourceBindingV1 = TeamCredentialSourceBindingV1> {
  readonly binding: T;
  /** Checks the account chosen for this use: a pool can gain accounts after it was shared. */
  requireAccount(account: QualifiedConnectedAccountRef): void;
  /** The same check for a chosen source member; refuses a member of another kind than the shared source. */
  requireMember(member: TeamCredentialSourceMemberV1): void;
  /** The same decision for a reader that leaves unshared pool accounts out. */
  names(account: QualifiedConnectedAccountRef): boolean;
  /** Present when this pool use must be selected within an encrypted share. */
  readonly poolShareResourceId?: string;
  /** Whether the owner allowed a readable copy for recipients whose Account is Plain. */
  readonly unencryptedRecipients: boolean;
  readonly [admittedSource]: true;
}

export type TeamCredentialShareRequest<T extends TeamCredentialSourceBindingV1 = TeamCredentialSourceBindingV1> = Readonly<{
  teamId: string;
  resourceId: string;
  source: T;
  /** Null for a question about the share itself; every opener names its route. */
  route: TeamCredentialRouteV1 | null;
}>;

/**
 * While the pool uses an account the share doesn't name, one Team use gets the shared account the pool's own rules put
 * first, without moving the pool. The accounts that already refused this request are left out.
 */
export function pickSharedPoolAccount(share: AdmittedTeamCredentialSource, use: Readonly<{
  modelId?: string; sourceRevision?: string; retainedMemberKey?: string; refusedMemberKeys?: ReadonlySet<string>; ownedOnly?: boolean;
  reportQuotaExhaustion?: true;
  recoverIdleQuota?: true;
}> = {}): PickPoolAccount | undefined {
  const resourceId = share.poolShareResourceId;
  if (share.binding.kind !== 'connected_pool'
    || (!resourceId && !use.modelId && !use.sourceRevision && !use.retainedMemberKey && !use.reportQuotaExhaustion)) return undefined;
  const { refusedMemberKeys } = use;
  const memberKey = ({ service, accountId }: QualifiedConnectedAccountRef) =>
    computeTeamCredentialSourceMemberKeyV1({ kind: 'connected_account', service, connectedAccountId: accountId });
  return pickConnectedPoolAccount({
    modelId: use.modelId,
    recoverIdleQuota: use.recoverIdleQuota,
    poolIncarnation: share.binding.poolIncarnation,
    ownedOnly: Boolean(resourceId || use.retainedMemberKey || use.ownedOnly),
    admitsAccount: share.names,
    retainsAccount: use.retainedMemberKey ? account => memberKey(account) === use.retainedMemberKey : undefined,
    exhaustedForRequest: refusedMemberKeys ? account => refusedMemberKeys.has(memberKey(account)) : undefined,
    onNoAdmittedAccount: resourceId ? () => { throw new TeamCredentialShareRefusedError(resourceId, 'source_not_shared'); } : undefined,
    onPoolQuotaExhausted: use.reportQuotaExhaustion ? resetAtMs => {
      throw new ProviderBrokerApplicationFailureError({
        ok: false,
        reasonCode: 'team_credential_usage_limit',
        ...(resetAtMs === null ? {} : {
          usageLimit: { resetsAtUtc: new Date(resetAtMs).toISOString() },
        }),
      });
    } : undefined,
  });
}

/** The sharer has to share again; `resourceId` is the existing share to update. */
export class TeamCredentialShareRefusedError extends ProviderBrokerApplicationFailureError {
  readonly code = 'share_again_required';
  constructor(readonly resourceId: string, readonly reason: TeamCredentialShareRefusalV1) {
    super({ ok: false, reasonCode: 'share_again_required' });
    this.message = 'The account owner has to share this account again';
    this.name = 'TeamCredentialShareRefusedError';
  }
}

/** Nothing is known about the share, so nothing opens and nothing already delivered is withdrawn. */
export class TeamCredentialShareRecordUnavailableError extends ProviderBrokerApplicationFailureError {
  readonly code = 'share_record_unavailable';
  constructor(cause: unknown) {
    super({ ok: false, reasonCode: 'share_record_unavailable' });
    this.message = 'The record of shared accounts could not be read';
    this.cause = cause;
    this.name = 'TeamCredentialShareRecordUnavailableError';
  }
}

/** The same refusal for owners that answer with a Provider error; anything else is not a share decision. */
export function readTeamCredentialShareProviderError(error: unknown) {
  return error instanceof TeamCredentialShareRefusedError || error instanceof TeamCredentialShareRecordUnavailableError
    ? { ...createProviderErrorV1(error.code), code: error.code } as const : null;
}

export type TeamCredentialShareAdmission = Readonly<{
  admit<T extends TeamCredentialSourceBindingV1>(request: TeamCredentialShareRequest<T>): Promise<AdmittedTeamCredentialSource<T>>;
  /** The Account change signal for the record, or a reconnect that may have missed one. */
  invalidate(): void;
}>;

/** Drops the kept record when it changes, when the Account changes, and when a renewed connection may have missed either. */
export function subscribeTeamCredentialShareChanges(
  apiMachine: Pick<ApiMachineClient, 'onManagedProviderRetainedCurrentnessInvalidation'>,
  admission: Pick<TeamCredentialShareAdmission, 'invalidate'>,
): () => void {
  return apiMachine.onManagedProviderRetainedCurrentnessInvalidation(change => {
    if (providerBrokerRetainedCurrentnessAffected(change, { facts: ['team-credential-shares'] })) admission.invalidate();
  });
}

/**
 * Decides whether the Home may use a source, from the record the owner's own devices wrote.
 * The record is read once and kept until it changes, so a request adds no Home read.
 * A Plain Account has no Account key and no record; its mode is the admitted Account mode.
 */
export function createTeamCredentialShareAdmission(input: Readonly<{
  read(): Promise<Readonly<{ mode: 'plain' } | { mode: 'e2ee'; shares: TeamCredentialSharesV1 }>>;
}>): TeamCredentialShareAdmission {
  let current: ReturnType<typeof input.read> | null = null;
  const readCurrent = () => {
    if (current) return current;
    const reading = input.read();
    current = reading;
    reading.catch(() => { if (current === reading) current = null; });
    return reading;
  };
  return Object.freeze({
    invalidate() { current = null; },
    async admit<T extends TeamCredentialSourceBindingV1>(request: TeamCredentialShareRequest<T>) {
      const record = await readCurrent().catch(error => { throw new TeamCredentialShareRecordUnavailableError(error); });
      const admitted = record.mode === 'plain' ? null : admitTeamCredentialShareV1(record.shares, request);
      if (admitted && !admitted.ok) throw new TeamCredentialShareRefusedError(request.resourceId, admitted.reason);
      const names = (account: QualifiedConnectedAccountRef) => !admitted || teamCredentialShareNamesAccountV1(admitted.share, account);
      const requireAccount = (account: QualifiedConnectedAccountRef) => {
        if (!names(account)) throw new TeamCredentialShareRefusedError(request.resourceId, 'source_not_shared');
      };
      return Object.freeze({
        binding: request.source,
        ...(admitted && request.source.kind === 'connected_pool' ? { poolShareResourceId: request.resourceId } : {}),
        unencryptedRecipients: !admitted || admitted.share.unencryptedRecipients,
        names,
        requireAccount,
        requireMember(member: TeamCredentialSourceMemberV1) {
          if (!admitted) return;
          const { source } = request;
          if (member.kind === 'connected_account') return requireAccount({ service: member.service, accountId: member.connectedAccountId });
          if (source.kind !== 'provider_connection' || source.connectionId !== member.connectionId
            || source.credentialSlotId !== member.credentialSlotId) {
            throw new TeamCredentialShareRefusedError(request.resourceId, 'source_not_shared');
          }
        },
      }) as AdmittedTeamCredentialSource<T>;
    },
  });
}
