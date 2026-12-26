import type { AccountEncryptionMigrateRequest, AccountEncryptionMigrateSuccessResponse } from '@happier-dev/protocol/account/encryptionMigrate';

type Params = Readonly<{
  request: AccountEncryptionMigrateRequest;
  migrate(request: AccountEncryptionMigrateRequest): Promise<AccountEncryptionMigrateSuccessResponse>;
  /** Runs first after the commit: this device's own record of the mode, which its later reads need. */
  settleCommitted?(): Promise<void>;
  activateTargetMode(): void | Promise<void>;
  isCurrent?(): boolean;
  /** Default: the developer log. */
  reportLocalFailure?(error: unknown): void;
}>;

/**
 * The Home's answer decides whether the requested mode committed. Report failures applying it on this device
 * alongside the committed result.
 */
export async function runAccountEncryptionModeMigration(
  params: Params,
): Promise<AccountEncryptionMigrateSuccessResponse> {
  const result = await params.migrate(params.request);
  if (result.mode !== params.request.toMode) {
    throw new Error('Invalid Account mode migration response');
  }
  const report = params.reportLocalFailure
    ?? (error => console.info('[accountEncryption] local step after a committed change', error));
  try { await params.settleCommitted?.(); } catch (error) { report(error); }
  // Switching Homes retires the local projection.
  if (params.isCurrent && !params.isCurrent()) return result;
  try { await params.activateTargetMode(); } catch (error) { report(error); }
  return result;
}
