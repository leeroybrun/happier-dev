import { executeInternalTaskAction } from '@happier-dev/protocol/todos/todoActionOperationsV1';
import type { InternalTaskActionId, InternalTaskActionOutput } from '@happier-dev/protocol/actions/internalTaskActions';
import type { ItemSharesV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { createTodoAccountKvTransport } from '@/sync/domains/todos/todoAccountKvTransport';
import { createServerFetchForActiveServer, type ServerFetch } from '@/sync/http/client';
import { bindAccountEncryptionObservation, readAccountEncryptionObservationBinding } from '@/sync/http/accountEncryptionObservationBinding';
import { sync } from '@/sync/sync';
import { parseToken } from '@/utils/auth/parseToken';
import { randomUUID } from '@/platform/randomUUID';
import { createUiTaskResourceOptions } from '@/sync/domains/todos/taskResourceTransport';
import type { LazyActionAccountContext } from './actionAccountContext';

function captureActiveTaskAccount(signal?: AbortSignal) {
  const lifetime = captureActiveServerAccountScopeLifetime();
  const credentials = sync?.getCredentials();
  if (!lifetime || !credentials) return null;
  const snapshot = getActiveServerSnapshot();
  const requireCurrent = () => {
    if (signal?.aborted || !lifetime.isCurrent() || snapshot.serverId !== lifetime.scope.serverId
      || parseToken(credentials.token) !== lifetime.scope.accountId) {
      throw Object.assign(new Error('task_scope_mismatch'), { code: 'task_scope_mismatch' });
    }
  };
  const capturedRequest = createServerFetchForActiveServer(snapshot, {
    credentials, signal, isCurrent: () => { try { requireCurrent(); return true; } catch { return false; } },
  });
  const request: ServerFetch = (path, init, options) => {
    requireCurrent();
    return capturedRequest(path, init, options);
  };
  bindAccountEncryptionObservation(request, readAccountEncryptionObservationBinding(capturedRequest, credentials) ?? undefined);
  return { scope: lifetime.scope, credentials, request, requireCurrent };
}

export async function executeInternalTaskHostAction(args: Readonly<{
  actionId: InternalTaskActionId; input: unknown; shares?: ItemSharesV1; signal?: AbortSignal;
}>, admittedAccount?: LazyActionAccountContext): Promise<InternalTaskActionOutput> {
  const account = admittedAccount ? {
    scope: admittedAccount.accountLifetime.scope, credentials: admittedAccount.credentials, request: admittedAccount.request,
    requireCurrent: () => { args.signal?.throwIfAborted(); admittedAccount.assertCurrent(); },
    resolveEncryption: async () => (await admittedAccount.resolveAccountEncryption(args.signal)).encryption,
  } : captureActiveTaskAccount(args.signal);
  if (!account) return { status: 'unavailable' };
  const { scope, ...transport } = account;
  const options = { ...transport, ...scope, signal: args.signal };
  return executeInternalTaskAction({ ...args, scope, requireCurrent: transport.requireCurrent, createId: randomUUID,
    port: createTodoAccountKvTransport(options),
    resources: createUiTaskResourceOptions(options),
  });
}
