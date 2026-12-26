// @happier-test-preparation host-native
// @happier-test-required-tools docker
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

import { DatabaseEditsApplyInputV1Schema, DatabaseOperationResultV1Schema, DatabaseStatsOperationInputV1Schema, DatabaseWriteStatementInputV1Schema } from '@happier-dev/plugin-sdk/database';
import { DATABASE_DESCRIBE_ACTION_ID_V1, DATABASE_EDITS_APPLY_ACTION_ID_V1, DATABASE_STATS_READ_ACTION_ID_V1, DATABASE_STATEMENT_RUN_ACTION_ID_V1, DATABASE_PLUGIN_ID_V1, type DatabaseActionIdV1 } from '@happier-dev/database-protocol';
import { databaseActionLocalIdV1 } from '@happier-dev/database-protocol';
import { ArtifactAccessRecipientCensusResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { MachineAccessGrantsListResultV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { ApprovalQueueListResultV1Schema } from '@happier-dev/protocol/approvals/approvalRequestPublicRead';
import { ActionOperationAcceptedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { StoredTargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { bindExternalActionExecutionAuthorizationHttpPathV1,
  ExternalActionExecutionAuthorizationRequestV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { projectAutomationDatabaseFindingSubjectV1 } from '@happier-dev/protocol/automations/automationSubjectV1';
import {
  DeploymentEnvironmentGetResultV1Schema,
  DeploymentReceiptGetResultV1Schema,
} from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { PluginEventAutomationSetupResultV1Schema } from '@happier-dev/protocol/automations/event-setup-result';
import { PluginAvailabilityActionHttpPathsV1, PluginAvailabilityMaterializationsReadActionOutputV1Schema } from '@happier-dev/protocol/plugins/availability/actions';
import { ProjectSourcesReadOutputV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { WorkflowActionOutputSchemasV1 } from '@happier-dev/protocol/workflows/actionsV1';

import { createCredentialedAccountArtifactStore } from '../../../../apps/cli/src/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '../../../../apps/cli/src/api/client/serverHttpBaseUrl';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { DATABASE_FINDING_EVENT_REF, DATABASE_FINDING_SETUP_LOCAL_ID } from '../../../plugins/database-workbench/src/insights/events';
import { fetchJson } from '../../src/testkit/http';
import { settleReviewedSessionMcpAction, startSessionMcpAgent } from '../../src/testkit/sessionMcpAgent';
import { waitFor } from '../../src/testkit/timing';
import { startDatabaseWorkbenchFixture } from '../../src/testkit/databaseWorkbench';
import { trackDatabaseWorkbenchDeployments } from '../../src/testkit/databaseWorkbenchDeployments';
import { provisionDatabaseWorkbenchEnvironment } from '../../src/testkit/databaseWorkbenchEnvironment';
import { repoRootDir } from '../../src/testkit/paths';


// TS.P3.F3-own-server-editors (D15): CLI executor → server + PostgreSQL → enrolled daemon →
// native catalog PostgreSQL deployment. G1 control P3-F3-known-good-editor-write: an editor's
// Apply commits as the bounded `happier_rw` login before any refusal counts. F5a covers the
// chosen-Team member's Environment access before and after membership withdrawal.
it('TS.P3.F3: an editor applies through the bounded write role; editing off, missing role and server-file reads refuse', async () => {
  const started = Date.now();
    const step = (label: string) => console.info(`TS.P3.F3 +${Math.round((Date.now() - started) / 1000)}s ${label}`);
  const testDir = await mkdtemp(join(tmpdir(), 'happier-dbw-f3own-'));
  const automation = { HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1' };
  const admissionPath = bindExternalActionExecutionAuthorizationHttpPathV1(ACTION_INVOKE_ACTION_ID_V1);
  let applyEnvironmentId: string | undefined;
  let writeAdmissions = 0;
  let writeRoleAcquisitions = 0;
  const fixture = await startDatabaseWorkbenchFixture({
    testDir, serverEnv: automation, guestReachableHome: { host: '127.0.0.1' },
    captureRequestBody: request => applyEnvironmentId !== undefined && request.path === admissionPath,
    beforeForwardResponse(request) {
      if (!applyEnvironmentId || request.method !== 'POST' || request.statusCode !== 200) return;
      if (request.path === `/v1/deployments/environments/${encodeURIComponent(applyEnvironmentId)}/secret-launch-admission`) {
        writeRoleAcquisitions++;
      }
      if (request.path !== admissionPath || !request.body?.complete || request.body.truncated) return;
      const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(JSON.parse(request.body.text));
      const admission = 'deploymentReadAdmission' in envelope ? envelope.deploymentReadAdmission : undefined;
      if (admission && 'databaseTarget' in admission && admission.access === 'write'
        && admission.environmentId === applyEnvironmentId
        && admission.action.pluginId === DATABASE_PLUGIN_ID_V1
        && admission.action.localId === databaseActionLocalIdV1(DATABASE_EDITS_APPLY_ACTION_ID_V1)) writeAdmissions++;
    },
  });
  const deployments = trackDatabaseWorkbenchDeployments(fixture, testDir);
  await deployments.run(async () => {
    const owner = await fixture.createAccount('f3-owner');
    await fixture.claimHomeOwner(owner);
    const machine = await fixture.enrollDaemon(owner, {
      env: { ...automation, HAPPIER_WEB_LATENCY_TRACE: '1' },
      cliLaunchSpec: {
        command: process.execPath,
        args: [
          '--import',
          resolve(
            repoRootDir(),
            'packages/cli-common/registerSourceRuntime.mjs',
          ),
          resolve(repoRootDir(), 'apps/cli/src/index.ts'),
        ],
        cwd: repoRootDir(),
      },
    });
    step('enrolled');
    const { reviewed, asPerson, ownerCli, onMachine, address, initial, targetLinkId, deployed, target,
      admin, password, bind, update, writeRole } = await provisionDatabaseWorkbenchEnvironment(
      fixture, owner, machine, deployments, 'F3 editors',
    );
    await admin(
      "CREATE TABLE dbw_f3 (id integer PRIMARY KEY, note text); INSERT INTO dbw_f3 VALUES (1, 'before'), (2, 'before')",
    );
    step('deployed and table seeded');
    // The signed Person settles any Ask from the terminal automation requester.
    const invoke = (actionId: DatabaseActionIdV1, input: unknown) =>
      ownerCli.executeReviewed(
        'action.invoke',
        {
          action: {
            pluginId: DATABASE_PLUGIN_ID_V1,
            localId: databaseActionLocalIdV1(actionId),
          },
          input,
        },
        onMachine('action.invoke'),
      );
    const read = { operation: 'statement.run', mode: 'read', target,
      statement: { sql: 'SELECT current_user', parameters: [] } };
    expect(await invoke(DATABASE_STATEMENT_RUN_ACTION_ID_V1, read))
      .toMatchObject({ ok: false, errorCode: 'read_role_setup_required' });
    await bind([{ purpose: 'dataRole', service: 'database', role: 'readOnlyPassword', source: await password('F3 read') }]);
    const retry = await invoke(DATABASE_STATEMENT_RUN_ACTION_ID_V1, read);
    if (!retry.ok) throw new Error(`F3 own-server read retry refused (${retry.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(retry.result)).toMatchObject({ ok: true, results: [
      { rows: [{ cells: [{ type: 'text', value: 'happier_ro' }] }] },
    ] });
    step('own-server read refused, bootstrapped through bindings.set, and retried as happier_ro');
    await bind([{ ...writeRole, source: await password('F3 write') }]);
    expect(
      (
        await admin(
          "SELECT rolsuper::text || rolcreaterole::text FROM pg_roles WHERE rolname = 'happier_rw'",
        )
      ).stdout.trim(),
    ).toBe('falsefalse');
    step('bindings set (write role bootstrapped)');
    await update({ dataEditorMode: 'managers', dataAgentAccess: 'read' });
    // P4 F9 shares the existing native deployment and bounded reader binding.
    const stats = DatabaseStatsOperationInputV1Schema.parse({ operation: 'stats.read', target,
      request: { kind: 'stats.read', group: 'tables', selection: { relation: { schema: 'public', name: 'dbw_f3' } } } });
    const expectedStats = { ok: true, operation: 'stats.read', observation: {
      status: 'available', group: 'tables', scope: { database: target.database },
    } };
    const control = await invoke(DATABASE_STATS_READ_ACTION_ID_V1, stats);
    if (!control.ok) throw new Error(`F9 Environment owner Stats refused (${control.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(control.result)).toMatchObject(expectedStats);

    const viewer = await fixture.createAccount('f9-environment-viewer');
    const outsider = await fixture.createAccount('f9-environment-outsider');
    const ownerId = readAccountIdFromToken(owner.credentials.token);
    if (!ownerId) throw new Error('F9 owner Account identity unavailable');

    async function grantTeamMachineUse(member: typeof viewer, name: string) {
      const accountId = readAccountIdFromToken(member.credentials.token);
      if (!accountId) throw new Error(`F9 ${name} member Account identity unavailable`);
      const team = TeamSummaryV1Schema.parse(await reviewed('teams.create', {
        v: 1, name, initialOwnerAccountId: ownerId, requestKey: randomUUID(),
      }));
      await reviewed('teams.members.add', {
        v: 1, teamId: team.id, accountId, role: 'member', historyAccess: 'all_existing',
      });
      const principal = { kind: 'team', teamId: team.id } as const;
      // The Home takes a Machine grant only from the person's App sign-in, never from the CLI's.
      await asPerson('machines.access.grant.set', { ...machine.target, principal, level: 'view' });
      return { accountId, principal };
    }

    const reader = await grantTeamMachineUse(viewer, 'F9 readers');
    const other = await grantTeamMachineUse(outsider, 'F9 other Team');
    await reviewed('machines.access.prepareKeys', machine.target);
    for (const member of [viewer, outsider]) {
      const access = await member.executeAsPerson('machines.access.grants.list', machine.target);
      if (!access.ok) throw new Error(`F9 Team member Machine access refused (${access.errorCode})`);
      expect(MachineAccessGrantsListResultV1Schema.parse(access.result)).toMatchObject({
        access: { role: 'use', accessState: 'ready' },
      });
    }

    const projectAddress = { serverId: fixture.serverId, sourceId: initial.projectSourceId };
    const source = ProjectSourcesReadOutputV1Schema.parse(await asPerson('projects.sources.read', projectAddress));
    if (!source.ok) throw new Error(`F9 Environment Project read refused (${source.error})`);
    const audience = [{ principal: reader.principal, level: 'view' as const }];
    // Use the Person entry that prepares E2EE artifact envelopes when saving the Source audience.
    const saved = await owner.execute('projects.sources.update', {
      ...projectAddress, expectedRevision: source.source.revision, patch: { audience },
    }, { presentUserConfirmation: { actionId: 'projects.sources.update' } });
    expect(saved).toMatchObject({ ok: true, result: { ok: true } });
    expect(await viewer.executeAsPerson('projects.sources.read', projectAddress)).toMatchObject({
      ok: true, result: { ok: true, source: { audience } },
    });

    const deployment = DeploymentEnvironmentGetResultV1Schema.parse(
      await asPerson('deployments.environments.get', address),
    );
    if (!deployment.ok) throw new Error(`F9 Environment read refused (${deployment.error})`);
    const link = deployment.targetLinks.find(candidate => candidate.id === targetLinkId);
    if (!link || link.activeDeploymentId !== deployed.deploymentId) {
      throw new Error('F9 Target Link did not select the native deployment as active');
    }
    const receipt = DeploymentReceiptGetResultV1Schema.parse(
      await asPerson('deployments.receipts.get', { ...address, deploymentId: link.activeDeploymentId }),
    );
    if (!receipt.ok || !receipt.deployment.contentArtifactId) {
      throw new Error('F9 active deployment Receipt content is unavailable');
    }
    const artifacts = [
      { kind: 'Environment', id: deployment.environment.contentArtifactId },
      { kind: 'Target Link', id: link.contentArtifactId },
      { kind: 'active Receipt', id: receipt.deployment.contentArtifactId },
    ];
    let viewerHasReceiptEnvelope = false;
    for (const { kind, id } of artifacts) {
      const census = await fetchJson<unknown>(
        `${fixture.server.baseUrl}/v1/artifacts/${encodeURIComponent(id)}/access/recipients`,
        { headers: { Authorization: `Bearer ${owner.auth.token}` } },
      );
      expect(census.status, `F9 ${kind} recipient census`).toBe(200);
      const { recipients } = ArtifactAccessRecipientCensusResponseV1Schema.parse(census.data);
      expect(recipients.some(row => row.recipientAccountId === other.accountId && Boolean(row.encryptedDataKey)),
        `F9 other Team received an encrypted ${kind} envelope`).toBe(false);
      if (kind === 'active Receipt') {
        viewerHasReceiptEnvelope = recipients.some(
          row => row.recipientAccountId === reader.accountId && Boolean(row.encryptedDataKey),
        );
      }
    }

    const description = await invoke(DATABASE_DESCRIBE_ACTION_ID_V1, { operation: 'describe', target });
    if (!description.ok) throw new Error(`F9 Environment description refused (${description.errorCode})`);
    const described = DatabaseOperationResultV1Schema.parse(description.result);
    if (!described.ok || described.operation !== 'describe') throw new Error('F9 Environment did not describe the selected database');
    const automationSubject = described.descriptor.automationSubject;
    if (!automationSubject?.ok) throw new Error('F9 selected database did not expose an Automation subject');
    const { machineId } = machine.target;
    const path = PluginAvailabilityActionHttpPathsV1['account.plugins.availability.materializations.read'];
    const available = await fetchJson<unknown>(fixture.server.baseUrl + path, {
      method: 'POST', headers: { Authorization: `Bearer ${owner.credentials.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pluginIds: [DATABASE_PLUGIN_ID_V1] }),
    });
    expect(available.status).toBe(200);
    const materialization = PluginAvailabilityMaterializationsReadActionOutputV1Schema.parse(available.data).snapshots
      .find(row => row.machineId === machineId)?.materializations
      .find(row => row.pluginId === DATABASE_PLUGIN_ID_V1 && row.enabled && row.trustState === 'trusted');
    if (!materialization) throw new Error('F9 Environment source omitted its live Workbench materialization');
    const event = await reviewed('action.invoke', {
      action: { pluginId: DATABASE_PLUGIN_ID_V1, localId: DATABASE_FINDING_SETUP_LOCAL_ID },
      input: { v: 1, subject: projectAutomationDatabaseFindingSubjectV1(address.serverId, target), sourceScope: machine.target },
    }, true);
    const eventSource = PluginEventAutomationSetupResultV1Schema.parse(event);
    const armed = WorkflowActionOutputSchemasV1['workflow.trigger.add'].parse(await reviewed('workflow.trigger.add', {
      project: { machineId, directory: machine.workspaceDir },
      target: { kind: 'inline', definition: { version: 1, blocks: [{ kind: 'action', id: 'read-selected-database',
        actionId: DATABASE_DESCRIBE_ACTION_ID_V1, input: { operation: { kind: 'literal', value: 'describe' },
          target: { kind: 'literal', value: target } } }] } },
      trigger: { kind: 'pluginEvent', enabled: true, eventRef: DATABASE_FINDING_EVENT_REF,
        sourceInstanceId: eventSource.sourceInstanceId, sourceContractVersion: eventSource.sourceContractVersion,
        sourceConfig: eventSource.sourceConfig, displayLabel: eventSource.displayLabel, maximumObservationAgeMs: null,
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
          machineId, pluginId: materialization.pluginId, materializationId: materialization.materializationId,
        } }, filter: { v: 1, all: [{ op: 'eq', field: '/observation/kind', value: 'tables' }] } },
    }));
    // One App stays signed in while it waits; a sign-in per look runs into the Home's sign-in limit.
    const expectRuns = (count: number) => owner.withPersonActionClient(execute => waitFor(async () => {
      const result = await execute('workflow.run.list', { origin: 'automation' });
      if (!result.ok) throw new Error(`F9 Run list refused (${result.errorCode})`);
      const runs = WorkflowActionOutputSchemasV1['workflow.run.list'].parse(result.result).runs.filter(run =>
        run.origin.kind === 'automation' && run.origin.automationId === armed.set.automationId);
      expect(runs.length).toBeLessThanOrEqual(count);
      return runs.length === count && runs.every(run => run.state === 'succeeded');
    }, { timeoutMs: 90_000, intervalMs: 100, failFast: true, context: `F9 Environment Worker settled ${count} Run(s)` }));

    const invokeAsPerson = (account: typeof owner, actionId: DatabaseActionIdV1, input: unknown) => {
      const action = { pluginId: DATABASE_PLUGIN_ID_V1, localId: databaseActionLocalIdV1(actionId) };
      return account.executeAsPerson('action.invoke', { action, input },
        { externalActionTarget: { kind: 'machine', machineId } }, { action, machineId });
    };
    const readAsViewer = await invokeAsPerson(viewer, DATABASE_STATS_READ_ACTION_ID_V1, stats);
    const readAsOutsider = await invokeAsPerson(outsider, DATABASE_STATS_READ_ACTION_ID_V1, stats);
    expect(readAsOutsider).toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    const viewerOutcome = readAsViewer.ok ? 'admitted' : readAsViewer.errorCode;
    expect(viewerHasReceiptEnvelope, `F9 Source viewer active Receipt envelope (Stats: ${viewerOutcome})`).toBe(true);
    if (!readAsViewer.ok) throw new Error(`F9 Environment reader refused (${readAsViewer.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(readAsViewer.result)).toMatchObject(expectedStats);
    step('F9 viewer Receipt and Stats passed; other Team refused without envelopes');
    const ownerRead = await invoke(DATABASE_STATS_READ_ACTION_ID_V1, stats);
    if (!ownerRead.ok) throw new Error(`F9 Environment owner read refused (${ownerRead.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(ownerRead.result)).toMatchObject(expectedStats);
    // One Run after two reads: a viewer's read never starts the owner's trigger.
    await expectRuns(1);
    step('F9 the owner read started the armed Run; the Team viewer read started none');

    const agent = await startSessionMcpAgent({ testDir, directory: machine.workspaceDir, daemonState: machine.daemon.state,
      executeAsPerson: owner.executeAsPerson });
    try {
      const readAsAgent = await agent.execute(DATABASE_STATS_READ_ACTION_ID_V1, stats);
      if (!readAsAgent.ok) throw new Error(`F9 Environment Agent refused (${readAsAgent.errorCode})`);
      expect(DatabaseOperationResultV1Schema.parse(readAsAgent.result)).toMatchObject(expectedStats);
      await expectRuns(2);
      await reviewed('workflow.trigger.remove', { automationId: armed.set.automationId, triggerId: armed.triggerId });
      step('F9 selected Environment Agent and Worker passed');

      const changePolicy = (mode: 'allowed' | 'ask_first') => asPerson('actions.policy.set', {
        actionId: DATABASE_STATEMENT_RUN_ACTION_ID_V1, audience: 'agent', mode,
      });
      const execute = (statements: ReturnType<typeof DatabaseWriteStatementInputV1Schema.parse>['statements']) =>
        agent.execute(DATABASE_STATEMENT_RUN_ACTION_ID_V1, DatabaseWriteStatementInputV1Schema.parse({
          operation: 'statement.run', target, mode: 'write', executionMode: 'transaction', statements,
        }));
      const note = async () => (await admin('SELECT note FROM dbw_f3 WHERE id=1')).stdout.trim();
      const approvals = async (execute: (actionId: 'approval.request.list', input: unknown) => ReturnType<typeof owner.executeAsPerson>
        = owner.executeAsPerson) => {
        const listed = await execute('approval.request.list', {});
        if (!listed.ok) throw new Error(`F10 approval list refused (${listed.errorCode})`);
        return ApprovalQueueListResultV1Schema.parse(listed.result).items.filter(item => item.sessionId === agent.sessionId);
      };
      const finish = (result: Awaited<ReturnType<typeof execute>>) =>
        settleReviewedSessionMcpAction(result, { serverId: fixture.serverId, serverHttpBaseUrl: fixture.server.baseUrl,
          token: owner.credentials.token, execute: owner.executeAsPerson,
          decide: async () => { throw new Error('An approval must be reviewed before observing its operation'); } });
      const replaceNote = (value: string) => ({
        sql: 'UPDATE dbw_f3 SET note=$1 WHERE id=1',
        parameters: [{ type: 'text' as const, value }],
      });
      const expectNativeWrite = async (result: Awaited<ReturnType<typeof finish>>, value: string) => {
        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error(`Deployed Agent write refused (${result.errorCode})`);
        expect(DatabaseOperationResultV1Schema.parse(result.result)).toMatchObject({
          ok: true, operation: 'statement.run', results: [ { affectedRows: '1' } ],
        });
        expect(await note()).toBe(value);
      };
      await update({ dataAgentAccess: 'readWriteNoApproval' });
      await changePolicy('allowed');
      const baseline = await note();
      const baselineApprovals = await approvals();
      await expectNativeWrite(await finish(await execute([replaceNote('f10-control')])), 'f10-control');
      expect(await approvals()).toEqual(baselineApprovals);
      step('P3-F10-known-good-agent-write passed on exact deployed target');

      await update({ dataAgentAccess: 'read' });
      expect(await finish(await execute([replaceNote('must-not-run')])))
        .toMatchObject({ ok: false, errorCode: 'database_agent_access_read_only' });
      await update({ dataAgentAccess: 'none' });
      expect(await finish(await agent.execute(DATABASE_STATS_READ_ACTION_ID_V1, stats)))
        .toMatchObject({ ok: false, errorCode: 'database_agent_access_none' });
      expect(await note()).toBe('f10-control');
      expect(await approvals()).toEqual(baselineApprovals);

      const readApproval = async (artifactId: string) => {
        const record = await runWithServerHttpBaseUrl(fixture.server.baseUrl,
          () => createCredentialedAccountArtifactStore(owner.credentials).read(artifactId));
        if (typeof record?.body !== 'string') throw new Error('Deployed Agent review omitted the Artifact body');
        return StoredTargetActionApprovalRequestV1Schema.parse(JSON.parse(record.body));
      };
      async function reviewBatch(value: string, priorValue: string) {
        const before = new Set((await approvals()).map(item => item.artifactId));
        const after = async (execute?: Parameters<typeof approvals>[0]) => (await approvals(execute)).filter(item => !before.has(item.artifactId));
        const statements = [
          { sql: 'SELECT txid_current() AS transaction_id', parameters: [] },
          replaceNote(value),
          { sql: 'SELECT txid_current() AS transaction_id', parameters: [] },
        ];
        const result = await execute(statements);
        if (!result.ok) throw new Error(`Deployed Agent batch refused (${result.errorCode})`);
        ActionOperationAcceptedResultSchema.parse(result.result);
        await owner.withPersonActionClient(execute => waitFor(async () => (await after(execute)).some(item => item.status === 'open'),
          { context: 'deployed Agent review' }));
        const opened = await after();
        expect(opened).toMatchObject([{ status: 'open' }]);
        const { artifactId } = opened[0]!;
        expect(await note()).toBe(priorValue);
        expect(await readApproval(artifactId)).toMatchObject({
          status: 'open', input: { target, statements: [
            statements[0], { ...statements[1], parameters: [{ type: 'text', value: '[REDACTED]' }] }, statements[2],
          ] },
        });
        await asPerson('approval.request.decide', { artifactId, decision: 'approve' });
        const applied = await finish(result);
        if (!applied.ok) throw new Error(`Deployed Agent review failed (${applied.errorCode})`);
        const native = DatabaseOperationResultV1Schema.parse(applied.result);
        expect(native).toMatchObject({ ok: true, results: [
          { rows: [{ cells: [expect.objectContaining({ value: expect.stringMatching(/^\d+$/u) })] }] },
          { affectedRows: '1' }, { rows: [{ cells: [expect.any(Object)] }] },
        ] });
        if (!native.ok || native.operation !== 'statement.run') throw new Error('Expected deployed batch result');
        expect(native.results[2]?.rows).toEqual(native.results[0]?.rows);
        expect(await note()).toBe(value);
        expect(await after()).toMatchObject([{ artifactId }]);
        expect(await readApproval(artifactId)).toMatchObject({ status: 'executed', input: null });
      }
      await update({ dataAgentAccess: 'readWriteAsk' });
      await reviewBatch('f10-target-ask', 'f10-control');
      await update({ dataAgentAccess: 'readWriteNoApproval' });
      await changePolicy('ask_first');
      await reviewBatch('f10-preference-ask', 'f10-target-ask');

      await changePolicy('allowed');
      const priorRollback = await approvals();
      const failed = await finish(await execute([
        replaceNote('must-roll-back'),
        { sql: "INSERT INTO dbw_f3 VALUES (1, 'duplicate')", parameters: [] },
        replaceNote('must-not-run'),
      ]));
      expect(failed).toMatchObject({ ok: true, result: {
        ok: false, status: 'failed', cause: { source: 'engine', code: '23505', statementIndex: 1 },
      } });
      expect(await note()).toBe('f10-preference-ask');
      expect(await approvals()).toEqual(priorRollback);
      await expectNativeWrite(await finish(await execute([replaceNote(baseline)])), baseline);
      expect(await approvals()).toEqual(priorRollback);
      await update({ dataAgentAccess: 'read' });
      step('P3-F10 deployed level, Ask floors, redaction, rollback and replay passed');
    } finally { await agent.stop(); }

    const apply = (note: string, before = 'committed', ids = ['1']) =>
      invokeAsPerson(
        owner,
        DATABASE_EDITS_APPLY_ACTION_ID_V1,
        DatabaseEditsApplyInputV1Schema.parse({
          operation: 'edits.apply',
          target,
          relation: { schema: 'public', name: 'dbw_f3' },
          changes: ids.map(id => ({
              kind: 'update',
              key: [{ column: 'id', value: { type: 'integer', value: id } }],
              original: [{ column: 'note', value: { type: 'text', value: before } }],
              values: [
                {
                  column: 'note',
                  value: { kind: 'value', cell: { type: 'text', value: note } },
                },
              ],
          })),
        }),
      );

    // G1: the editor's Apply commits through happier_rw.
    const probe = await invokeAsPerson(owner, DATABASE_STATEMENT_RUN_ACTION_ID_V1, {
      operation: 'statement.run', mode: 'read', target,
      statement: { sql: 'SELECT note FROM dbw_f3 WHERE id = 1', parameters: [] },
    });
    if (!probe.ok) throw new Error(`F3 editor read refused (${probe.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(probe.result)).toMatchObject({
      ok: true, operation: 'statement.run',
      results: [{ rows: [{ cells: [{ type: 'text', value: 'before' }] }] }],
    });
    applyEnvironmentId = address.environmentId;
    const committed = await apply('committed', 'before', ['1', '2']).finally(() => { applyEnvironmentId = undefined; });
    if (!committed.ok) throw new Error(`F3 editor Apply refused (${committed.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(committed.result)).toMatchObject({ ok: true, status: 'committed', updated: '2' });
    // PostgreSQL stamps both updated tuples with the transaction that wrote them.
    expect((await admin("SELECT count(*) || '/' || count(DISTINCT xmin::text) FROM dbw_f3 WHERE note = 'committed'"))
      .stdout.trim()).toBe('2/1');
    expect({ writeAdmissions, writeRoleAcquisitions }).toEqual({ writeAdmissions: 1, writeRoleAcquisitions: 1 });
    console.info('P3-F3-known-good-editor-write passed');

    // The write login has no server-file reach.
    step('G1 passed; file read next');
    const fileRead = await invokeAsPerson(
      owner,
      DATABASE_STATEMENT_RUN_ACTION_ID_V1,
      DatabaseWriteStatementInputV1Schema.parse({
        operation: 'statement.run',
        mode: 'write',
        target,
        executionMode: 'transaction',
        statements: [
          { sql: "SELECT pg_read_file('/etc/hostname')", parameters: [] },
        ],
      }),
    );
    expect(
      fileRead.ok && DatabaseOperationResultV1Schema.parse(fileRead.result),
    ).toMatchObject({ ok: false, code: 'database_engine_error' });
    // Editing Off refuses the person at the caller.
    step('editing off next');
    await update({ dataEditorMode: 'off' });
    expect(await apply('editing-off')).toMatchObject({
      ok: false,
      errorCode: 'database_editing_off',
    });
    // Without its own binding the writer is not set up.
    await update({ dataEditorMode: 'managers' });
    step('remove write role next');
    await bind([], [writeRole]);
    const retryApply = () => apply('retry committed');
    expect(await retryApply()).toMatchObject({
      ok: false,
      errorCode: 'write_role_setup_required',
    });
    expect(
      (await admin('SELECT note FROM dbw_f3 WHERE id = 1')).stdout.trim(),
    ).toBe('committed');
    await bind([{ ...writeRole, source: await password('F3 replacement write') }]);
    const retried = await retryApply();
    if (!retried.ok) throw new Error(`F3 editor Apply retry refused (${retried.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(retried.result)).toMatchObject({ ok: true, status: 'committed', updated: '1' });
    expect((await admin('SELECT note FROM dbw_f3 WHERE id = 1')).stdout.trim()).toBe('retry committed');

    // Hold the real database request after admission. The Machine grant stays
    // live so the next refusal witnesses Environment access withdrawal.
    const holder = Promise.allSettled([admin(
      "SET application_name = 'dbw_f3_admission_holder'; BEGIN; LOCK TABLE dbw_f3 IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(600)",
    )]);
    const releaseLock = () => admin("SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE application_name = 'dbw_f3_admission_holder' AND state = 'active'");
    let activeRead: ReturnType<typeof invokeAsPerson> | undefined;
    try {
      await waitFor(async () => (await admin("SELECT count(*) FROM pg_stat_activity WHERE application_name = 'dbw_f3_admission_holder' AND wait_event = 'PgSleep'"))
        .stdout.trim() === '1', { context: 'F3 native blocker owns the table lock' });
      activeRead = invokeAsPerson(viewer, DATABASE_STATEMENT_RUN_ACTION_ID_V1, {
        ...read, statement: { sql: 'SELECT note FROM dbw_f3 WHERE id = 2 /* DBW_F3_ADMITTED_READ */', parameters: [] },
      });
      void activeRead.catch(() => {});
      await waitFor(async () => (await admin("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%DBW_F3_ADMITTED_READ%'"))
        .stdout.trim() === '1', { context: 'F3 signed member operation reached the native lock' });

      const current = ProjectSourcesReadOutputV1Schema.parse(await asPerson('projects.sources.read', projectAddress));
      if (!current.ok) throw new Error(`F3 Environment Project read refused (${current.error})`);
      expect(await owner.execute('projects.sources.update', {
        ...projectAddress, expectedRevision: current.source.revision, patch: { audience: [] },
      }, { presentUserConfirmation: { actionId: 'projects.sources.update' } })).toMatchObject({ ok: true, result: { ok: true } });
      expect(await invokeAsPerson(viewer, DATABASE_STATEMENT_RUN_ACTION_ID_V1, read))
        .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });

      await releaseLock();
      const finished = await activeRead;
      if (!finished.ok) throw new Error(`F3 admitted member read refused (${finished.errorCode})`);
      expect(DatabaseOperationResultV1Schema.parse(finished.result)).toMatchObject({
        ok: true, operation: 'statement.run', results: [{ rows: [{ cells: [{ type: 'text', value: 'committed' }] }] }],
      });
    } finally {
      await releaseLock();
      await Promise.allSettled([holder, activeRead]);
    }
  });
}, 1_200_000);
