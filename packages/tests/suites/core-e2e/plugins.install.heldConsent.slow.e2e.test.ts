import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it } from 'vitest';

import {
  admitAccountWritePolicy, buildAccountStoredContentCompatibilityHttpHeadersV1,
  CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
} from '@happier-dev/protocol';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, AccountEncryptionCurrentnessResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1, ConnectedAccountCatalogRowMutationResponseV1Schema,
  emptyConnectedAccountCatalogRecordV1, sealConnectedAccountCatalogContentV1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ApprovalRequestGetResultV1Schema } from '@happier-dev/protocol/approvals/approvalRequestPublicRead';
import { ActionAutomationIndexV1Schema, AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { openAutomationStoredWorkflowDefinitionV2 } from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import { WorkflowDefinitionCreateResultV1Schema, WorkflowRunGetResultV1Schema, WorkflowRunListResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { WorkflowTriggerWriteResultV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';

import { getAutomationDefinition } from '../../../../apps/cli/src/api/automations';
import { runWithServerHttpBaseUrl } from '../../../../apps/cli/src/api/client/serverHttpBaseUrl';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { createTestNpmTarball } from '../../../../apps/cli/src/plugins/distribution/testkit/npmTarball';
import { createPluginManifestV2Fixture } from '../../../../apps/cli/src/plugins/testkit/manifestV2Fixture';
import { createCliAutomationEncryptionResolver } from '../../../../apps/cli/src/session/actions/workflowTriggers';
import { fetchJson } from '../../src/testkit/http';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { fakeClaudeFixturePath } from '../../src/testkit/fakeClaude';
import { waitFor } from '../../src/testkit/timing';

const installAction = 'plugins.install';
let postgres: Awaited<ReturnType<typeof startDatabaseWorkbenchPostgres>> | undefined;
let fixture: Awaited<ReturnType<typeof startProjectDaemonFixture>> | undefined;

afterEach(async () => {
  try {
    await fixture?.stop();
  } finally {
    await postgres?.stop();
  }
});

async function writePluginCandidate(testDir: string, name: string) {
  const path = join(testDir, `${name}.tgz`);
  await writeFile(path, await createTestNpmTarball([
    { name: 'package/package.json', body: JSON.stringify({ name: `@acme/${name}`, version: '1.0.0',
      keywords: ['happier-plugin'], files: ['.happier-plugin'], happier: { manifest: '.happier-plugin/plugin.json' } }) },
    { name: 'package/.happier-plugin/plugin.json', body: JSON.stringify(createPluginManifestV2Fixture({
      id: `acme.${name}`, version: '1.0.0', engines: undefined, entrypoints: undefined,
    })) },
  ]));
  return path;
}

it('answers real held plugin installs through the Action and runs Allow in the retained Session Project', async () => {
  const testDir = await mkdtemp(join(tmpdir(), 'happier-held-plugin-consent-'));
  postgres = await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  const automationEnv = { HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1', HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1' };
  const home = await startProjectDaemonFixture({
    testDir, dbProvider: 'postgres', personActionSurface: 'coreAction', daemonAuthentication: 'existing-terminal',
    daemonEnv: { ...automationEnv, HAPPIER_CLAUDE_PATH: fakeClaudeFixturePath() },
    serverEnv: { DATABASE_URL: postgres.homeDatabaseUrl, ...automationEnv,
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain' },
  });
  fixture = home;
  const author = await home.createAccount('check-author', { encryptionMode: 'plain' });
  const installer = await home.createAccount('installer', { encryptionMode: 'plain' });
  const compatibilityHeaders = buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION);
  const installerHeaders = { Authorization: `Bearer ${installer.credentials.token}`, ...compatibilityHeaders };
  const currentness = await fetchJson<unknown>(`${home.server.baseUrl}${ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1}`,
    { headers: installerHeaders });
  expect(currentness.status).toBe(200);
  const { mode, settingsVersion, accountScopedWriteV2At } = AccountEncryptionCurrentnessResponseSchema.parse(currentness.data);
  if (mode !== 'plain' || settingsVersion === undefined) {
    throw new Error('Installer Account currentness omitted its Plain mode or settings version');
  }
  const purposes = await fetchJson<unknown>(`${home.server.baseUrl}${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`, {
    method: 'POST', headers: { ...installerHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedRevision: 'absent', sourceSettingsVersion: settingsVersion,
      content: sealConnectedAccountCatalogContentV1({
        writePolicy: admitAccountWritePolicy({ mode, accountScopedWriteV2At: accountScopedWriteV2At ?? null }),
        mode, material: null, record: emptyConnectedAccountCatalogRecordV1('purposes'),
      }),
    }),
  });
  expect(purposes.status).toBe(200);
  expect(ConnectedAccountCatalogRowMutationResponseV1Schema.parse(purposes.data).status).toBe('updated');
  expect((await home.claimHomeOwner(author)).result.status).toBe('claimed');
  const authorId = readAccountIdFromToken(author.credentials.token);
  const installerId = readAccountIdFromToken(installer.credentials.token);
  if (!authorId || !installerId) throw new Error('Shared plugin check requires two Account identities');
  const team = await author.executeAsPerson('teams.create', {
    v: 1, name: 'Plugin check authors', requestKey: randomUUID(), initialOwnerAccountId: authorId,
  });
  if (!team.ok) throw new Error(`Plugin check Team creation refused (${team.errorCode})`);
  const teamId = TeamSummaryV1Schema.parse(team.result).id;
  const membership = await author.executeAsPerson('teams.members.add', {
    v: 1, teamId, accountId: installerId, role: 'member', historyAccess: 'from_membership',
  });
  if (!membership.ok) throw new Error(`Plugin installer membership refused (${membership.errorCode})`);
  expect(membership.result).toMatchObject({ accountId: installerId, status: 'active' });

  const authorMachine = await home.enrollDaemon(author);
  const machine = await home.enrollDaemon(installer);
  const machineId = machine.target.machineId;
  const grant = await installer.executeAsPerson('machines.access.grant.set', {
    ...machine.target, principal: { kind: 'account', accountId: authorId }, level: 'admin',
  });
  expect(grant, JSON.stringify(grant)).toMatchObject({ ok: true, result: { kind: 'saved' } });
  const { metadata } = await home.assertKnownGoodSessionControl(installer, machine);
  if (typeof metadata.path !== 'string' || !metadata.path) throw new Error('The created Session has no Project directory');
  const project = { machineId, directory: metadata.path };
  const projectTarget = { kind: 'machine', machineId, project } as const;

  // A real install on this fixture calibrates archive acquisition, plugin review and daemon execution before the check exists.
  const controlArchive = await writePluginCandidate(testDir, 'install-control');
  const cli = await installer.actionsFromEnrolledCli(machine);
  const actionTarget = { kind: 'machine', machineId } as const;
  const control = await cli.executeReviewed(installAction, { kind: 'archive', path: controlArchive, machineId },
    { externalActionTarget: projectTarget });
  expect(control, JSON.stringify(control)).toMatchObject({ ok: true, result: { outcome: 'applied' } });

  const created = await author.executeAsPerson('workflow.definition.create', { definitionId: randomUUID(),
    metadata: { title: 'Review plugin install' }, definition: {
      version: 1, defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      blocks: [{ kind: 'step', id: 'check', document: { text: 'Complete the plugin check.', references: [], attachments: [] } }],
    } });
  if (!created.ok) throw new Error(created.errorCode);
  const workflow = WorkflowDefinitionCreateResultV1Schema.parse(created.result);
  expect(await author.executeAsPerson('artifact.access.grants.set', {
    artifactId: workflow.definitionId,
    principal: { kind: 'team', teamId }, accessLevel: 'view',
  })).toMatchObject({ ok: true });
  const linked = await author.executeAsPerson('workflow.trigger.add', {
    workflow: workflow.definitionId, visibleTeamId: teamId,
    project: { machineId: authorMachine.target.machineId, directory: authorMachine.workspaceDir },
    trigger: { kind: 'action', actionIds: [installAction], enabled: true, phase: 'before', mode: 'wait', onFailure: 'ask',
      subject: { kind: 'machine', ...machine.target } },
  });
  if (!linked.ok) throw new Error(linked.errorCode);
  const saved = WorkflowTriggerWriteResultV1Schema.parse(linked.result);
  if (!saved.triggerId) throw new Error('Missing published check identity');
  const check = { automationId: saved.set.automationId, triggerId: saved.triggerId };

  const readApproval = async (artifactId: string) => {
    const result = await cli.execute('approval.request.get', { artifactId });
    if (!result.ok) throw new Error(result.errorCode);
    return ApprovalRequestGetResultV1Schema.parse(result.result).request;
  };
  const invoke = async (name: string, target: typeof actionTarget | typeof projectTarget) => {
    const path = await writePluginCandidate(testDir, name);
    const result = await cli.execute(installAction, { kind: 'archive', path, machineId }, { externalActionTarget: target });
    expect(result, result.ok ? undefined : JSON.stringify({ code: result.errorCode, cause: result.failureCause })).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(result.errorCode);
    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(result.result);
    const pendingConsent = [expect.objectContaining({ ...check, decision: 'pending' })];
    expect(await readApproval(artifactId)).toMatchObject({ status: 'open', actionId: installAction,
      executionOriginV1: { machineId, target },
      automaticChecks: { phase: 'consent', humanApprovalRequired: true, consents: pendingConsent } });
    const approved = await installer.executeAsPerson('approval.request.decide', { artifactId, decision: 'approve' });
    expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { ok: true } });
    expect(await readApproval(artifactId)).toMatchObject({ status: 'open',
      automaticChecks: { phase: 'consent', humanDecision: { kind: 'approve' }, consents: pendingConsent } });
    return artifactId;
  };
  const decide = async (artifactId: string, decision: 'allow' | 'skip') => {
    const result = await installer.executeAsPerson('approval.request.decide', {
      artifactId, decision: 'approve', triggerConsent: { ...check, decision },
    });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { ok: true } });
    const receipt = await readApproval(artifactId);
    expect(receipt).toMatchObject({ automaticChecks: { consents: [expect.objectContaining({ ...check, decision })] } });
    return receipt;
  };

  const skipped = await decide(await invoke('install-skip', actionTarget), 'skip');
  expect(skipped).toMatchObject({ automaticChecks: { phase: 'passed', runs: [],
    notices: [expect.objectContaining({ ...check, code: 'action_automation_skipped', reason: 'consentSkipped' })],
  } });

  const approvedId = await invoke('install-allow', projectTarget);
  await decide(approvedId, 'allow');

  const index = await fetchJson<unknown>(`${home.server.baseUrl}${AUTOMATION_ACTION_INDEX_HTTP_PATH_V1}`,
    { headers: installerHeaders });
  expect(index.status).toBe(200);
  const consentRows = ActionAutomationIndexV1Schema.parse(index.data).rows.filter(row =>
    row.consentFor?.automationId === check.automationId && row.consentFor?.triggerId === check.triggerId);
  expect(consentRows).toHaveLength(1);
  const consent = await runWithServerHttpBaseUrl(home.server.baseUrl,
    () => getAutomationDefinition({ token: installer.credentials.token, automationId: consentRows[0]!.automationId }));
  if (consent?.executionRecipe?.v !== 2) throw new Error('Missing saved actor-consent recipe');
  const encryption = await createCliAutomationEncryptionResolver({ credentials: installer.credentials,
    serverHttpBaseUrl: home.server.baseUrl })();
  const opened = openAutomationStoredWorkflowDefinitionV2({ workflow: consent.executionRecipe.workflow, encryption });
  expect(opened).toMatchObject({ kind: 'available', definition: { workspace: { directory: project.directory } } });

  const listRuns = async () => {
    const listed = await cli.execute('workflow.run.list', { sourceArtifactId: workflow.definitionId, starter: 'current_account' });
    if (!listed.ok) throw new Error(listed.errorCode);
    return WorkflowRunListResultV1Schema.parse(listed.result).runs;
  };
  await waitFor(async () => (await listRuns()).length > 0, { context: 'Allowed plugin check starts its Run', failFast: true });
  const runs = await listRuns();
  expect(runs).toHaveLength(1);
  const detail = await cli.execute('workflow.run.get', { runId: runs[0]!.id });
  if (!detail.ok) throw new Error(detail.errorCode);
  expect(WorkflowRunGetResultV1Schema.parse(detail.result).acceptedContext).toMatchObject({
    machineId, workspaceTarget: { project },
  });
  expect(await readApproval(approvedId)).toMatchObject({
    automaticChecks: { runs: [expect.objectContaining({ runId: runs[0]!.id })] },
  });
});
