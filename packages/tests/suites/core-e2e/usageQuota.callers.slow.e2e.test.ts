import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import {
  ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1,
  EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1,
  ExternalActionResponseEnvelopeV1Schema,
  type ActionExecuteResult,
} from '@happier-dev/protocol';
import { AccountApiTokensCreateActionOutputV1Schema } from '@happier-dev/protocol/auth/accountApiTokens';
import { ConnectedServiceQuotaGetResultV1Schema } from '@happier-dev/protocol/connect/providerAccountUsageHistory';
import { PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH } from '@happier-dev/protocol/crypto/privateLabelRecipientCensusV1';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contributionKey';
import { WorkflowInvocationListResultV1Schema, WorkflowRunStartResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';

import { prepareCliPrivateLabel } from '../../../../apps/cli/src/api/privateLabels';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { connect } from '../../../sdk/src/index.public';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { connectStdioMcp, parseMcpActionExecuteResult } from '../../src/testkit/externalMcp';
import { fetchJson } from '../../src/testkit/http';
// @ts-expect-error The live kit is plain JavaScript.
import { connectClaudeQuotaAccounts, QUOTA_METER_ID, startClaudeQuotaVendor } from '../../src/testkit/liveQa/usageLiveQuotaVendor.mjs';
import { resolveCliTestLaunchSpec } from '../../src/testkit/process/cliLaunchSpec';
import { createRunDirs } from '../../src/testkit/runDir';
import { runCliJson } from '../../src/testkit/uiE2e/cliJson';

const run = createRunDirs({ runLabel: 'usage-quota-callers' });

function resultOf(action: string, result: ActionExecuteResult) {
  if (!result.ok) throw new Error(`${action} failed: ${result.errorCode}`);
  return result.result;
}

it('shares observed quota across callers and keeps one personal pace target after two CLI writes', async () => {
  const testDir = run.testDir('quota');
  const features = {
    HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1',
    HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1',
    HAPPIER_FEATURE_CONNECTED_SERVICES_QUOTAS__ENABLED: '1',
  };
  const fixture = await startProjectDaemonFixture({
    testDir, dbProvider: 'sqlite', daemonAuthentication: 'existing-terminal', personActionSurface: 'coreAction',
    serverEnv: { ...features, HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain' },
  });
  const retire: Array<() => Promise<void>> = [];
  onTestFinished(async () => {
    try { await fixture.stop(); }
    finally { await Promise.all(retire.map(stop => stop())); }
  });
  const account = await fixture.createAccount('quota-owner', { encryptionMode: 'plain' });
  await fixture.claimHomeOwner(account);
  const daemonEnv = { ...features, NODE_OPTIONS: fixture.sourceOptions };
  const accountId = 'quota-fixture';
  const vendor = await startClaudeQuotaVendor({ scratch: testDir, env: daemonEnv, accountIds: [accountId] }, retire);
  const home = new URL(fixture.server.baseUrl);
  const ref = { service: vendor.service, accountId };
  const startMs = Date.now();
  const resetsAt = Math.ceil(startMs / 1000) * 1000 + 2 * 60 * 60 * 1000;
  vendor.expose(accountId, resetsAt, 40);
  const pacingTarget = { id: 'five-hour-target', scope: { kind: 'personal' }, meterId: QUOTA_METER_ID, utilizationFraction: 0.7 };
  await connectClaudeQuotaAccounts({
    home, credentials: account.credentials, vendor, settings: { usagePacingTargetsV1: [pacingTarget] },
  });
  const machine = await fixture.enrollDaemon(account, { env: daemonEnv });
  const machineId = machine.target.machineId;
  const target = { kind: 'machine' as const, machineId, project: { machineId, directory: machine.workspaceDir } };

  await account.withPersonActionClient(async execute => {
    const act: typeof execute = (id, input) => execute(id, input, { externalActionTarget: target });
    resultOf('enable account status for the stand-in', await act('settings.set', {
      anchor: 'agents.accountStatus', value: { serviceKey: buildQualifiedPluginContributionKey(vendor.service), value: true },
    }));
    const refresh = async () => resultOf('quota refresh', await act('connectedServices.quota.refresh', { account: ref, machineId }));
    const source = { bindingKind: 'account' as const, ref };
    const parse = ConnectedServiceQuotaGetResultV1Schema.parse;
    const readAcceptedQuota = async () => parse(resultOf('person quota read', await act('connectedServices.quota.get', { source })));
    const meter = (quota: Awaited<ReturnType<typeof readAcceptedQuota>>) =>
      quota.current?.meters.find(row => row.meterId === QUOTA_METER_ID);
    const observe = async (utilizationPct: number) =>
      expect.poll(async () => ({
        meter: meter(await readAcceptedQuota()),
        vendorReads: vendor.countUsageReads(accountId),
      }), { timeout: 120_000 }).toMatchObject({ meter: { utilizationPct, resetsAt } });
    // The daemon creates the first observation. Refresh addresses an existing quota source.
    await observe(40);
    vendor.expose(accountId, resetsAt, 63);
    await refresh();
    await observe(63);
    const input = { source, history: { range: { startAtMs: startMs, endAtMs: Date.now() + 1 }, pageSize: 10 } };
    const expected = parse(resultOf('person quota read', await act('connectedServices.quota.get', input)));
    expect(expected.current?.meters.find(meter => meter.meterId === QUOTA_METER_ID)?.utilizationPct).toBe(63);
    expect(expected.history?.entries.flatMap(entry => entry.snapshot.meters.map(row => row.utilizationPct))).toEqual(expect.arrayContaining([40, 63]));
    expect(expected.targets).toContainEqual(pacingTarget);
    expect(expected.pace.find(row => row.meterId === QUOTA_METER_ID)?.value.status).toBe('available');

    const { run: workflow } = WorkflowRunStartResultV1Schema.parse(resultOf('start Workflow', await act('workflow.run.start', {
      runId: randomUUID(), source: { kind: 'inline', definition: { version: 1, blocks: [{
        kind: 'action', id: 'read-quota', actionId: 'connectedServices.quota.get', input: {
          source: { kind: 'literal', value: input.source }, history: { kind: 'literal', value: input.history },
        },
      }] } },
    })));
    expect(resultOf('wait for Workflow', await act('workflow.run.wait', { runId: workflow.id, conditions: ['attention', 'terminal'] })))
      .toMatchObject({ observation: 'terminal', run: { id: workflow.id, state: 'succeeded' } });
    const history = WorkflowInvocationListResultV1Schema.parse(resultOf('Workflow invocation history', await act('workflow.run.invocations.list', {
      runId: workflow.id, includeContent: true,
    })));
    const completed = history.invocationDetails?.find(row => row.progress.invocationPath.blockId === 'read-quota');
    expect(completed?.index.lifecycle).toBe('completed');
    expect(parse(completed?.progress.result)).toEqual(expected);

    const launch = await resolveCliTestLaunchSpec({ testDir, env: process.env }, { preferSourceEntrypoint: true });
    onTestFinished(() => launch.cleanup?.());
    const invokeCli = async (label: string, actionId: string, actionInput: unknown) => {
      const cli = await runCliJson({
        testDir, cliHomeDir: machine.homeDir, serverUrl: fixture.actionServerApiUrl, webappUrl: home.origin,
        env: { ...process.env, ...daemonEnv }, cliLaunchSpec: launch, label,
        args: ['actions', 'invoke', actionId, '--server-id', machine.cliServerId,
          '--machine-id', machineId, '--input-json', JSON.stringify(actionInput), '--yes', '--json'],
      });
      expect(cli).toMatchObject({ ok: true, kind: 'actions_invoke' });
      return cli.data;
    };
    expect(parse(await invokeCli('quota-read', 'connectedServices.quota.get', input))).toEqual(expected);
    const { client } = await connectStdioMcp({ command: launch.command, args: [...launch.args, 'mcp', 'serve'],
      cwd: launch.cwd, env: { ...process.env, ...launch.env, CI: '1', HAPPIER_HOME_DIR: machine.homeDir, HAPPIER_SERVER_URL: fixture.actionServerApiUrl } });
    try {
      const read = await client.callTool({ name: 'action_execute', arguments: { actionId: 'connectedServices.quota.get', input } });
      expect(parse(resultOf('external MCP quota read', parseMcpActionExecuteResult(read)))).toEqual(expected);
    } finally { await client.close(); }

    const ownerId = readAccountIdFromToken(account.auth.token);
    if (!ownerId) throw new Error('Expected the test Account ID');
    const tokenId = randomUUID();
    const label = await prepareCliPrivateLabel({
      endpoint: home.origin, token: account.auth.token, accountId: ownerId, accountMode: 'plain', homeId: fixture.serverId,
      recipientCensusPath: PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH,
      binding: { entity: 'account_api_token', field: 'label', id: tokenId }, value: 'Quota callers',
    });
    const issued = await fetchJson<unknown>(new URL(ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, home).href, {
      method: 'POST',
      headers: { Authorization: `Bearer ${account.auth.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokenId, label }),
    });
    expect(issued.status).toBe(200);
    const { token } = AccountApiTokensCreateActionOutputV1Schema.parse(issued.data);
    const readHttp = async (actionId: string, actionInput: unknown) => {
      const requestId = randomUUID();
      const path = `${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}${encodeURIComponent(actionId)}`;
      const response = await fetchJson<unknown>(new URL(path, home).href, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ v: 1, requestId, target, input: actionInput }),
      });
      expect(response.status).toBe(200);
      const envelope = ExternalActionResponseEnvelopeV1Schema.parse(response.data);
      expect(envelope).toMatchObject({ actionId, requestId });
      return resultOf(`signed HTTP ${actionId}`, envelope.execution);
    };
    const sdk = connect({ endpoint: home.origin, token });
    try {
      expect(parse(await sdk.actions.connectedServices.quota.get(input, { target }))).toEqual(expected);
    } finally { await sdk.close(); }
    expect(parse(await readHttp('connectedServices.quota.get', input))).toEqual(expected);

    const anchor = 'session.providerLimits.personalPaceTarget';
    expect(await readHttp('settings.get', { anchor })).toMatchObject({ value: null });
    const preference = { anchor, value: 0.6 };
    const personalTarget = { id: 'personal', scope: { kind: 'personal' }, utilizationFraction: preference.value };
    for (const press of [1, 2]) {
      await invokeCli(`personal-pace-target-${press}`, 'settings.set', preference);
      expect(await readHttp('settings.get', { anchor }), `read preference after press ${press}`)
        .toMatchObject({ value: preference.value });
      const quota = parse(await readHttp('connectedServices.quota.get', input));
      expect(quota.targets, `quota targets after press ${press}`).toHaveLength(expected.targets.length + 1);
      expect(quota.targets).toEqual(expect.arrayContaining([...expected.targets, personalTarget]));
    }
  });
});
