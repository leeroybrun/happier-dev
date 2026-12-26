import type { AccountEncryptionIdentity } from '@happier-dev/sync-client';

import { readAccountIdFromToken, readCredentialEpochFromToken, tokenExpiresSoon } from '@/cloud/decodeJwtPayload';
import { configuration } from '@/configuration';
import { readStoredCredentials, type StoredCredentials } from '@/persistence';
import type { SessionHostLaunchRecordV1 } from '@/session/transport/rpc/localSessionRpcChannel';

type AdmittedAccount = NonNullable<SessionHostLaunchRecordV1['account']>;

/**
 * The Account a launch runs as when its credential is the Machine Account's stored sign-in: the one
 * identity rule the daemon (producer of the launch record) and the host (its hold) both apply.
 * Null for requester custody, API tokens and unreadable bearers: those keep their own per-launch read.
 */
export function readStoredCredentialLaunchIdentity(credentials: StoredCredentials): Readonly<{
  accountId: string; credentialEpoch: number;
}> | null {
  if (credentials.credentialProvenance === 'api_token' || credentials.requesterSessionCredentialScope) return null;
  const accountId = readAccountIdFromToken(credentials.token);
  const credentialEpoch = readCredentialEpochFromToken(credentials.token);
  return accountId === null || credentialEpoch === null ? null : { accountId, credentialEpoch };
}

/** The stored credential no longer names the Account the daemon admitted for this launch. */
export class SessionHostLaunchAccountChangedError extends Error {
  readonly code = 'session_launch_account_changed';
  /** The typed runtime cause the Session's end carries to the spawn result (existing `account_changed` reason). */
  readonly failureCause = { phase: 'authentication', failureReason: 'account_changed', retryable: true } as const;
  constructor() {
    super('The signed-in Account changed since this Session was admitted');
  }
}

/**
 * The host reuses its installed Account credentials while the daemon's observation holds the same
 * encryption identity. Each Add names the Account and credential epoch its daemon admitted. When
 * the host must read again, the saved sign-in must still match that admission. Memory only.
 */
export function createSessionHostCredentialHold(
  readInstalledCredentialIdentity: (account: AdmittedAccount) => AccountEncryptionIdentity | undefined,
  read: () => Promise<StoredCredentials | null> = () => readStoredCredentials(),
): Readonly<{ resolve(account: AdmittedAccount): Promise<StoredCredentials> }> {
  const held = new Map<string, Readonly<{ credentials: StoredCredentials; credentialEpoch: number; encryptionIdentity: AccountEncryptionIdentity }>>();
  return {
    async resolve(account) {
      const key = `${configuration.privateKeyFile}\u0000${account.accountId}`;
      const encryptionIdentity = readInstalledCredentialIdentity(account);
      const entry = held.get(key);
      // Each Session gets its own object, as its own read would give it: per-Session custody bound
      // onto one Session's credentials never reaches another.
      // A held token near expiry is read again: the stored sign-in carries its renewal.
      if (entry && entry.encryptionIdentity === encryptionIdentity && entry.credentialEpoch === account.credentialEpoch
        && !tokenExpiresSoon(entry.credentials.token)) return { ...entry.credentials };
      held.delete(key);
      const credentials = await read();
      const identity = credentials ? readStoredCredentialLaunchIdentity(credentials) : null;
      if (!credentials || identity?.accountId !== account.accountId || identity.credentialEpoch !== account.credentialEpoch) {
        throw new SessionHostLaunchAccountChangedError();
      }
      if (encryptionIdentity) held.set(key, { credentials: { ...credentials }, credentialEpoch: account.credentialEpoch, encryptionIdentity });
      return credentials;
    },
  };
}
