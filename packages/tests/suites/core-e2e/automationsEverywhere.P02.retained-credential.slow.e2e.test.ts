import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import tweetnacl from 'tweetnacl';

import { API_TOKEN_FULL_GRANT_V1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, AccountApiTokensCreateActionOutputV1Schema } from '@happier-dev/protocol/auth/accountApiTokens';
import { formatAccountApiTokenCredentialV1 } from '@happier-dev/protocol/auth/accountApiTokenCredentialV1';
import { deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH } from '@happier-dev/protocol/crypto/privateLabelRecipientCensusV1';
import { wrapApiTokenEncryptionAccessV2 } from '@happier-dev/protocol/crypto/apiTokenEncryptionAccess';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';

import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ApprovalRequestGetResultV1Schema } from '@happier-dev/protocol/approvals/approvalRequestPublicRead';
import { WorkflowTriggerWriteResultV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { readActionAutomationIndexUpdateV1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { buildTestAccountCliAuthCredentials } from '../../src/testkit/cliAuth';
import { createTestAccountRecoveryAuth, createTestTerminalAuth } from '../../src/testkit/auth';
import { fetchJson } from '../../src/testkit/http';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { prepareCliPrivateLabel } from '../../../../apps/cli/src/api/privateLabels';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { connect, HappierActionError, HappierTransportError } from '../../../../packages/sdk/src/index.public';
import { createUserScopedSocketCollector } from '../../src/testkit/socketClient';
import { waitFor } from '../../src/testkit/timing';
import { createCliActionExecutorFromCredentials } from '../../../../apps/cli/src/session/actions/createCliActionExecutorFromCredentials';
import { decodeStoredCredentials } from '../../../../apps/cli/src/persistence';
import { applyCliActionAutomationUpdateV1 } from '../../../../apps/cli/src/api/actionAutomations';

describe('AE.P02 retained CLI credential', () => {
  let fixture: Awaited<ReturnType<typeof startProjectDaemonFixture>> | undefined;
  afterEach(async () => { await fixture?.stop(); fixture = undefined; }, 0);

  it('keeps a retained CLI executor on the pushed Account index when a second real terminal credential binds', async () => {
    const testDir = await mkdtemp(join(tmpdir(), 'ae-p02-retained-before-'));
    fixture = await startProjectDaemonFixture({ testDir,
      serverEnv: { HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1' } });
    const actor = await fixture.createAccount('actor');
    const machine = await fixture.enrollDaemon(actor, { env: { HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1' } });
    const retained = createCliActionExecutorFromCredentials({ credentials: actor.credentials,
      serverId: fixture.serverId, serverIdentityId: fixture.serverId, serverApiUrl: fixture.actionServerApiUrl,
      machineId: machine.target.machineId });
    const invoke = (name: string) => retained.execute('account.name.set', { name }, {
      surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' }, actionRequestId: randomUUID(),
      serverId: fixture!.serverId, serverIdentityId: fixture!.serverId, defaultSessionMachineId: machine.target.machineId });
    const readApproval = async (artifactId: string) => {
      const result = await actor.execute('approval.request.get', { artifactId });
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (!result.ok) throw new Error(result.errorCode);
      return ApprovalRequestGetResultV1Schema.parse(result.result).request;
    };
    const control = await invoke('Retained control');
    expect(control.ok, JSON.stringify(control)).toBe(true);
    if (!control.ok) throw new Error(control.errorCode);
    const baseline = ActionApprovalRequestCreatedResultSchema.parse(control.result);
    expect(await actor.executeAsPerson('approval.request.decide', { artifactId: baseline.artifactId, decision: 'approve' }))
      .toMatchObject({ ok: true });
    await waitFor(async () => (await readApproval(baseline.artifactId)).status === 'executed',
      { failFast: true, context: 'Retained CLI executor warms its empty index through a successful Account effect' });

    const secondAuth = await createTestTerminalAuth(fixture.server.baseUrl, actor.auth);
    expect(secondAuth.token).not.toBe(actor.credentials.token);
    const credentials = decodeStoredCredentials(buildTestAccountCliAuthCredentials({ auth: secondAuth, mode: 'dataKey' }));
    if (!credentials) throw new Error('Second terminal credentials unavailable');
    const second = createCliActionExecutorFromCredentials({ credentials, serverId: fixture.serverId,
      serverIdentityId: fixture.serverId, serverApiUrl: fixture.actionServerApiUrl });
    expect(await second.execute('account.profile.get', {}, { surface: 'cli', authority: 'present_user',
      actionCaller: { kind: 'host' }, actionRequestId: randomUUID() })).toMatchObject({ ok: true });
    const socket = createUserScopedSocketCollector(fixture.server.baseUrl, credentials.token);
    socket.connect();
    try {
      await waitFor(() => socket.isConnected(), { context: 'Second authenticated terminal receives Account updates' });
      const linked = await actor.executeAsPerson('workflow.trigger.add', {
        actionApproval: 'automatic', project: { machineId: machine.target.machineId, directory: machine.workspaceDir },
        target: { kind: 'inline', definition: { version: 1, inputs: [], blocks: [
          { kind: 'action', id: 'check', actionId: 'machines.command.run', input: {
            command: { kind: 'literal', value: process.platform === 'win32'
              ? 'powershell -NoProfile -Command "[IO.File]::WriteAllText(\'retained-check.txt\', \'check\'); exit 7"'
              : 'printf check > retained-check.txt; exit 7' },
          } },
        ] } }, trigger: { kind: 'action', phase: 'before', mode: 'wait', onFailure: 'refuse',
          enabled: true, actionIds: ['account.name.set'] },
      });
      expect(linked.ok, JSON.stringify(linked)).toBe(true);
      if (!linked.ok) throw new Error(linked.errorCode);
      const saved = WorkflowTriggerWriteResultV1Schema.parse(linked.result);
      let pushed: unknown;
      await waitFor(() => {
        pushed = socket.getEvents().find(event => event.kind === 'update'
          && event.payload.body?.t === 'automation-upsert'
          && event.payload.body.automationId === saved.set.automationId
          && event.payload.body.actionIndex !== undefined);
        return pushed !== undefined;
      }, { context: 'Home publishes the newly saved Action index row to the second terminal' });
      const update = socket.getEvents().find(event => event === pushed);
      if (!update || update.kind !== 'update') throw new Error('Action index update unavailable');
      expect(readActionAutomationIndexUpdateV1(update.payload.body)).toMatchObject({ automationId: saved.set.automationId,
        rows: [expect.objectContaining({ triggerId: saved.triggerId, phase: 'before' })] });
      // Deliver the real socket payload through the same adapter consumed by ApiMachine.
      applyCliActionAutomationUpdateV1({ token: credentials.token, serverHttpBaseUrl: fixture.actionServerApiUrl,
        body: update.payload.body });
      const original = await invoke('Must be refused');
      expect(original.ok, JSON.stringify(original)).toBe(true);
      if (!original.ok) throw new Error(original.errorCode);
      const pending = ActionApprovalRequestCreatedResultSchema.parse(original.result);
      expect(await readApproval(pending.artifactId)).toMatchObject({ automaticChecks: {
        selected: [expect.objectContaining({ automationId: saved.set.automationId, triggerId: saved.triggerId })], runs: [],
      } });
      expect(await actor.executeAsPerson('approval.request.decide', { artifactId: pending.artifactId, decision: 'approve' }))
        .toMatchObject({ ok: true });
      await waitFor(async () => (await readApproval(pending.artifactId)).status === 'failed',
        { failFast: true, context: 'Retained CLI before check reaches a terminal daemon Run before the Account effect' });
      expect(await readApproval(pending.artifactId)).toMatchObject({ execution: { ok: false,
        errorCode: 'action_interception_rejected' }, automaticChecks: { phase: 'refused',
        runs: [expect.any(Object)], results: [expect.objectContaining({ outcome: 'failed' })] } });
      expect(await readFile(join(machine.workspaceDir, 'retained-check.txt'), 'utf8')).toBe('check');
      expect(await actor.executeAsPerson('account.profile.get', {})).toMatchObject({ ok: true,
        result: { name: 'Retained control' } });
    } finally { socket.close(); }
  });

});

it('returns the original signed API requester’s encrypted terminal approval receipt only with approval and content access', async () => {
  const postgres = await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  try {
    const home = await startProjectDaemonFixture({
      testDir: await mkdtemp(join(tmpdir(), 'approval-receipt-')),
      personActionSurface: 'coreAction',
      observeActionRequests: true, advertiseRequestObservationEndpoint: true,
      serverEnv: { DATABASE_URL: postgres.homeDatabaseUrl },
    });
    try {
      const account = await home.createAccount('receipt-owner');
      const machine = await home.enrollDaemon(account);
      const target = { kind: 'machine', machineId: machine.target.machineId } as const;
      const endpoint = home.actionServerApiUrl;
      const clients: ReturnType<typeof connect>[] = [];
      const connectRequester = async (
        requester: typeof account,
        { approve, canOpenContent }: { approve: boolean; canOpenContent: boolean },
      ) => {
        const present = await createTestAccountRecoveryAuth(endpoint, requester.auth, 'ml-dsa-65');
        const accountId = readAccountIdFromToken(present.token);
        if (!accountId) throw new Error('Approval fixture requires an enrolled Account');
        const contentRoot = deriveAccountContentRootV2(requester.auth.accountSigningSeed);
        const contentPrivateKey = deriveAccountMachineKeyFromRecoverySecret(requester.auth.accountSigningSeed);
        const tokenId = randomUUID();
        const wrappingSecret = randomBytes(32);
        try {
          const accountXWingPublicKey = await deriveAccountXWingDraft11PublicKey(contentRoot);
          const pins = { accountId, serverIdentityId: home.serverId,
            contentPublicKey: Buffer.from(tweetnacl.box.keyPair.fromSecretKey(contentPrivateKey).publicKey).toString('base64'),
            accountXWingPublicKey: Buffer.from(accountXWingPublicKey).toString('base64url') };
          const label = await prepareCliPrivateLabel({ endpoint, token: present.token, accountId, accountMode: 'e2ee',
            homeId: home.serverId, readXWingPublicKey: async () => accountXWingPublicKey,
            recipientCensusPath: PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH,
            binding: { entity: 'account_api_token', field: 'label', id: tokenId }, value: 'Approval receipt regression' });
          const access = canOpenContent ? await wrapApiTokenEncryptionAccessV2({
            context: { ...pins, tokenId }, wrappingSecret, contentPrivateKey, contentRoot, randomBytes,
          }) : undefined;
          const response = await fetchJson<unknown>(new URL(ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, endpoint).href, {
            method: 'POST', headers: { Authorization: `Bearer ${present.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ tokenId, label, grant: { ...API_TOKEN_FULL_GRANT_V1, approve },
              ...(access ? { encryption: { access } } : {}) }),
          });
          expect(response.status).toBe(200);
          const created = AccountApiTokensCreateActionOutputV1Schema.parse(response.data);
          expect(created.apiToken).toMatchObject({ grant: { approve }, hasEncryptionAccess: canOpenContent });
          const token = canOpenContent ? formatAccountApiTokenCredentialV1({
            ...pins, bearer: created.token, wrappingSecret: wrappingSecret.toString('base64url'),
          }) : created.token;
          const client = connect({ endpoint, token });
          clients.push(client);
          return client;
        } finally {
          wrappingSecret.fill(0);
          contentPrivateKey.fill(0);
          contentRoot.fill(0);
        }
      };
      try {
        const original = await connectRequester(account, { approve: true, canOpenContent: true });
        const keyless = await connectRequester(account, { approve: true, canOpenContent: false });
        const ungranted = await connectRequester(account, { approve: false, canOpenContent: true });
        const name = 'Approved by the person';
        const pending = ActionApprovalRequestCreatedResultSchema.parse(
          await original.actions.execute('account.name.set', { name }, { target }));
        const input = { artifactId: pending.artifactId };
        expect(await account.executeAsPerson('approval.request.decide', { ...input, decision: 'approve' })).toMatchObject({ ok: true });
        await waitFor(async () => {
          const ownerRead = await account.execute('approval.request.get', input);
          if (!ownerRead.ok) throw new Error(ownerRead.errorCode);
          return ApprovalRequestGetResultV1Schema.parse(ownerRead.result).request.status === 'executed';
        }, { failFast: true, context: 'the person sees the terminal approval receipt' });
        expect(await account.execute('account.profile.get', {})).toMatchObject({ ok: true, result: { name } });
        await expect(keyless.actions.execute('approval.request.get', input, { target })).rejects.toMatchObject({ code: 'client_required' });
        await expect(ungranted.actions.execute('approval.request.get', input, { target })).rejects.toMatchObject({ code: 'credential_scope_denied' });

        const otherAccount = await home.createAccount('unrelated-receipt-reader');
        const otherMachine = await home.enrollDaemon(otherAccount);
        const otherRequester = await connectRequester(otherAccount, { approve: true, canOpenContent: true });
        const otherTarget = { kind: 'machine', machineId: otherMachine.target.machineId } as const;
        home.takeRequestObservations();
        await expect(otherRequester.actions.execute('approval.request.get', input, { target: otherTarget }))
          .rejects.toMatchObject({ code: 'approval_not_found' });
        // The unrelated caller targets its own Machine, so the exact Artifact
        // access check must refuse before returning encrypted receipt content.
        const artifactPath = `/v1/artifacts/${encodeURIComponent(input.artifactId)}`;
        const foreignReadStatuses = home.takeRequestObservations()
          .filter(({ method, path }) => method === 'GET' && path === artifactPath)
          .map(({ statusCode }) => statusCode);
        expect(foreignReadStatuses).toContain(404);
        expect(foreignReadStatuses.every(status => status === 404)).toBe(true);

        const read = await original.actions.execute('approval.request.get', input, { target }).then(
          result => ({ receipt: ApprovalRequestGetResultV1Schema.parse(result) }),
          (error: unknown) => {
            if (!(error instanceof HappierActionError || error instanceof HappierTransportError)) throw error;
            return { errorCode: error.code };
          },
        );
        expect(read, 'the original signed API requester receives its retained approval outcome').toMatchObject({
          receipt: { artifactId: pending.artifactId, request: {
            actionId: 'account.name.set', status: 'executed', execution: { ok: true },
          } },
        });
        expect(home.requestProxy?.entries()).toEqual(expect.arrayContaining([
          expect.objectContaining({ method: 'POST', path: '/v1/actions/approval.request.get', statusCode: 200 }),
        ]));
      } finally {
        await Promise.all(clients.map(client => client.close()));
      }
    } finally { await home.stop(); }
  } finally { await postgres.stop(); }
});
