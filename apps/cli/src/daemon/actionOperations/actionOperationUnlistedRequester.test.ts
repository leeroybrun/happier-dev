import { expect, it } from 'vitest';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { DATABASE_STATEMENT_RUN_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { ACTION_OPERATION_CANCEL_ACTION_ID_V1, ACTION_OPERATION_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { projectDeploymentReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { retainVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import { createHostActionOperationRuntime } from './createHostActionOperationRuntime';

it('lets a person the owner record does not name find and stop only their own running Environment read', async () => {
  const machineId = 'machine', installationId = 'installation', serverId = 'srv_home';
  let sequence = 0;
  const runtime = createHostActionOperationRuntime({ serverId, machineId, resolveAccountId: async () => 'owner',
    custodyBinding: { serverId, installationId }, generateOperationId: () => `operation-${++sequence}` });
  const admission = (actorAccountId: string) => ({ actorAccountId, custodianAccountId: 'owner', machineId, installationId,
    role: 'use' as const, encryptionMode: 'e2ee' as const });
  const authorization = (accountId: string, actionId: string, requestId: string, facts: object) => ({ v: 1, token: 'admitted-at-ingress',
    binding: { actionId, accountId, custodianAccountId: 'owner', machineId, installationId, serverIdentityId: serverId, requestId,
      authentication: { kind: 'account', tokenEpoch: 1 }, target: { kind: 'machine', machineId }, requestEnvelopeDigest: 'digest',
      ...facts } }) as unknown as ExternalActionExecutionAuthorizationV1;
  const statement = (input: object) => projectDeploymentReadAdmissionV1(ACTION_INVOKE_ACTION_ID_V1, {
    action: parseQualifiedPluginActionId(DATABASE_STATEMENT_RUN_ACTION_ID_V1)!, input: { operation: 'statement.run',
      target: { kind: 'deployment_service', environment: { serverId, environmentId: 'environment', projectSourceId: 'source' },
        deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'app' }, ...input } });
  const read = statement({ mode: 'read', statement: { sql: 'SELECT pg_sleep(60)', parameters: [] } });
  const write = statement({ mode: 'write', executionMode: 'transaction', statements: [{ sql: 'DELETE FROM notes', parameters: [] }] });
  expect(read).toMatchObject({ access: 'read' });
  expect(write).toMatchObject({ access: 'write' });

  const actionId = 'happier.database/statement.run';
  const runs: Promise<unknown>[] = [];
  const finish: (() => void)[] = [];
  const start = async (accountId: string, requestId: string, facts: object = {}) => {
    const root = authorization(accountId, ACTION_INVOKE_ACTION_ID_V1, requestId, facts);
    runs.push(runtime.observePluginExecution({ actionId, title: 'Run', requestId, input: {},
      operation: { version: 1, visibility: 'activity', progress: 'indeterminate', cancellation: 'supported', presentation: { onStart: 'activity' } },
      rpcContext: { machineAdmission: admission(accountId), externalActionExecutionAuthorization: root },
      execute: async ({ signal }) => {
        await new Promise<void>(resolve => { finish.push(resolve); signal.addEventListener('abort', () => resolve(), { once: true }); });
        return signal.aborted ? { ok: false, errorCode: 'cancelled', error: 'cancelled' } : { ok: true, result: {} };
      } }));
    await new Promise<void>(resolve => setImmediate(resolve));
    const operationId = runtime.store.list({ accountId, machineId, requestIdentity: { actionId, requestId } }).items[0]?.operationId;
    if (!operationId) throw new Error(`${requestId} did not start`);
    return { accountId, operationId, requestId };
  };
  const ask = (accountId: string, asked: string, facts: object, named?: true) => ({ machineAdmission: admission(accountId),
    callerInputAuthorization: retainVerifiedExternalActionRequester({ isCurrent: async () => true, ...(named ? {} : { ownerShareUnlisted: true }),
      authorization: authorization(accountId, asked, 'stop', { requesterOperationRead: true, ...facts }) }) });
  const find = (accountId: string, requestId: string, facts: object = {}, named?: true) =>
    runtime.handlers.listV2({ requestIdentity: { actionId, requestId } }, ask(accountId, ACTION_OPERATION_LIST_ACTION_ID_V1, facts, named));
  const stop = (accountId: string, operationId: string, facts: object = {}, named?: true) =>
    runtime.handlers.cancel({ operationId }, ask(accountId, ACTION_OPERATION_CANCEL_ACTION_ID_V1, facts, named));
  const state = ({ accountId, operationId }: Awaited<ReturnType<typeof start>>) => runtime.store.get({ accountId, machineId }, operationId)?.state;
  const nothing = { items: [], nextCursor: null };
  const refused = { rpcErrorCode: 'machine_owner_share_required', message: 'The owner has to share this computer with you first.' };

  try {
    const own = await start('guest', 'own-read', { deploymentReadAdmission: read });
    const closed = [
      await start('owner', 'owner-read', { deploymentReadAdmission: read }),
      await start('reader', 'reader-read', { deploymentReadAdmission: read }),
      await start('guest', 'own-other-work'),
      await start('guest', 'own-write', { deploymentReadAdmission: write }),
      await start('guest', 'other-installation', { deploymentReadAdmission: read, installationId: 'replaced-installation' }),
    ];

    for (const operation of closed) {
      // What the new request states about itself decides nothing.
      const claimed = { deploymentReadAdmission: read };
      expect(await find('guest', operation.requestId, claimed)).toEqual(nothing);
      await expect(stop('guest', operation.operationId, claimed)).rejects.toMatchObject(refused);
      expect(state(operation)).toBe('running');
    }
    expect(await find('guest', 'never-started')).toEqual(nothing);
    await expect(stop('guest', 'never-started')).rejects.toMatchObject(refused);
    // Without the exact request it lists nothing, also not their own read.
    expect(await runtime.handlers.listV2({}, ask('guest', ACTION_OPERATION_LIST_ACTION_ID_V1, {}))).toEqual(nothing);

    for (const other of ['reader', 'stranger']) {
      expect(await find(other, own.requestId)).toEqual(nothing);
      await expect(stop(other, own.operationId)).rejects.toMatchObject(refused);
    }
    expect(await find('guest', own.requestId)).toMatchObject({ items: [{ operationId: own.operationId, state: 'running' }] });
    expect(await stop('guest', own.operationId)).toEqual({ kind: 'requested' });
    await runs[0];
    expect(state(own)).toBe('cancelled');
    // An ended read is no longer a running one.
    expect(await find('guest', own.requestId)).toEqual(nothing);
    await expect(stop('guest', own.operationId)).rejects.toMatchObject(refused);

    // Somebody the record names keeps reading and stopping all of their own work.
    expect(await find('guest', 'own-other-work', {}, true)).toMatchObject({ items: [{ operationId: closed[2]!.operationId }] });
    expect(await stop('guest', closed[2]!.operationId, {}, true)).toEqual({ kind: 'requested' });
  } finally {
    finish.forEach(release => release());
    await Promise.all(runs);
  }
});
