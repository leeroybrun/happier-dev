// @happier-test-preparation host-native
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createCredentialedAccountArtifactStore } from '../../../../apps/cli/src/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '../../../../apps/cli/src/api/client/serverHttpBaseUrl';
import { PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionsV1';
import { ApprovalQueueListResultV1Schema } from '@happier-dev/protocol/approvals/approvalRequestPublicRead';
import { SESSION_APPROVAL_CONSENTS_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/actions/sessionApprovalConsentsV1';
import { StoredTargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { ActionApprovalRequestCreatedResultSchema, ActionOperationAcceptedResultSchema, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ACTION_OPERATION_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { ActionOperationGetV1ResponseSchema, readActionOperationTerminalResultV1 } from '@happier-dev/protocol/actions/operations/v1';
import { DATABASE_ACCESS_READ_ACTION_ID_V1, DATABASE_ACCESS_SET_ACTION_ID_V1, DATABASE_CELL_READ_ACTION_ID_V1,
  DATABASE_DESCRIBE_ACTION_ID_V1, DATABASE_EDITS_APPLY_ACTION_ID_V1, DATABASE_INSIGHTS_BRIEF_BUILD_ACTION_ID_V1, DATABASE_RELATIONS_LIST_ACTION_ID_V1,
  DATABASE_ROWS_READ_ACTION_ID_V1, DATABASE_SCHEMAS_LIST_ACTION_ID_V1, DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1,
  DATABASE_STATEMENT_RUN_ACTION_ID_V1, DATABASE_STRUCTURE_READ_ACTION_ID_V1, DATABASE_TARGETS_CONNECT_ACTION_ID_V1 } from '../../../database-protocol/src/actionIdsDatabaseV1';
import {
    DatabaseEditsApplyInputV1Schema,
    DatabaseOperationResultV1Schema,
    DatabaseRowsReadInputV1Schema,
    DatabaseWriteStatementInputV1Schema,
} from '@happier-dev/plugin-sdk/database';
import { DatabaseDescriptorV1Schema as DatabaseTargetsConnectResultV1Schema } from '@happier-dev/plugin-sdk/database';
import { installDatabaseWorkbenchPluginFixture, startDatabaseWorkbenchAgent, startDatabaseWorkbenchInsightsFixture } from '../../src/testkit/databaseWorkbench';
import { startSessionMcpAgent } from '../../src/testkit/sessionMcpAgent';
import { createRunDirs } from '../../src/testkit/runDir';
import { startDatabaseWorkbenchDecryptCensus } from '../../src/testkit/process/databaseWorkbenchDecryptCensus.mjs';
import { withWorkspaceSourceRuntime } from '../../src/testkit/process/tsxImportHook';
import { waitFor } from '../../src/testkit/timing';

const run = createRunDirs({ runLabel: 'core' });
const ISSUE_ROUTE = '/v1/actions/action.invoke/execution-authorization';
const VERIFY_ROUTE = '/v1/actions/action.invoke/execution-authorization/verify';
const CURRENTNESS_ROUTE = '/v1/account/encryption/currentness';
const ENCRYPTION_ROUTE = '/v1/account/encryption';

async function settleDatabaseAction(
  fixture: Awaited<ReturnType<typeof startDatabaseWorkbenchInsightsFixture>>,
  result: ActionExecuteResult,
): Promise<ActionExecuteResult> {
  if (!result.ok) return result;
  const accepted = ActionOperationAcceptedResultSchema.safeParse(result.result);
  if (!accepted.success) return result;
  const { machineId, operationId } = accepted.data;
  const observed = await fixture.owner.execute(ACTION_OPERATION_GET_ACTION_ID_V1, {
    ...fixture.machine.target, machineId, operationId, waitForTerminal: true,
  });
  if (!observed.ok) throw new Error(`F10 operation observation refused (${observed.errorCode})`);
  const receipt = ActionOperationGetV1ResponseSchema.parse(observed.result);
  if (receipt.kind !== 'found') throw new Error(`F10 operation ${operationId} could not be found`);
  const terminal = readActionOperationTerminalResultV1(receipt.operation);
  if (!terminal) throw new Error(`F10 operation ${operationId} did not settle (${receipt.operation.state})`);
  return terminal;
}

async function prepare() {
  const testDir = run.testDir('dbw-agent-f10');
  const decryptCensusPath = join(testDir, 'decrypt-census');
  await writeFile(decryptCensusPath, '');
  const decryptPreload = new URL('../../src/testkit/process/databaseWorkbenchDecryptCensus.mjs', import.meta.url).href;
  const censusEnv = { HAPPIER_E2E_DBW_DECRYPT_CENSUS_PATH: decryptCensusPath };
  const fixture = await startDatabaseWorkbenchInsightsFixture({
    testDir, advertiseRequestObservationEndpoint: true,
    serverPreloadModules: [decryptPreload], serverEnv: censusEnv,
    daemonEnv: { ...censusEnv, NODE_OPTIONS: `${withWorkspaceSourceRuntime(process.env).NODE_OPTIONS} --import ${decryptPreload}` },
  });
  let agent: Awaited<ReturnType<typeof startDatabaseWorkbenchAgent>> | undefined;
  try {
    await fixture.postgres.sql('happier', 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
    agent = await startDatabaseWorkbenchAgent(fixture, testDir);
    const saved = await fixture.owner.execute('secrets.create', {
      name: 'F10 native target', kind: 'other', value: fixture.postgres.selectedDatabaseUrl,
    }, { presentUserConfirmation: { actionId: 'secrets.create' } });
    if (!saved.ok) throw new Error(`F10 secret creation refused (${saved.errorCode})`);
    const secret = PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1['secrets.create'].parse(saved.result);
    const { source: _source, ...scope } = fixture.targets.selected;
    const connected = await fixture.executeDatabase(DATABASE_TARGETS_CONNECT_ACTION_ID_V1,
      { scope, savedSecretRef: secret.secretRef, label: 'F10 selected native database' });
    if (!connected.ok) throw new Error(`F10 Connect refused (${connected.errorCode})`);
    const descriptor = DatabaseTargetsConnectResultV1Schema.parse(connected.result);
    const input = DatabaseRowsReadInputV1Schema.parse({ operation: 'rows.read', target: descriptor.target,
      relation: { schema: 'public', name: 'sentinel' }, columns: ['id', 'target'], order: [], page: { rows: 1 } });
    const access = await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1,
      { target: descriptor.target, agentAccess: 'read' });
    expect(access).toMatchObject({ ok: true, result: { ok: true, agentAccess: 'read' } });
    const agentControl = await agent.execute(DATABASE_ROWS_READ_ACTION_ID_V1, input);
    expect(agentControl.ok, JSON.stringify(agentControl)).toBe(true);
    if (!agentControl.ok) throw new Error(`F10 agent read control refused (${agentControl.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(agentControl.result)).toMatchObject({ ok: true, operation: 'rows.read',
      result: { rows: [{ cells: [{ type: 'integer', value: '1' }, { type: 'text', value: 'dbw_selected' }] }] } });
    console.info('F10-known-good-agent-read-and-Agent-turn passed', fixture.runtime);
    let clientDecrypts = 0;
    const stopCensus = startDatabaseWorkbenchDecryptCensus(() => { clientDecrypts++; });
    const snapshot = async () => {
      // The proxy fronts the authenticated Home address. The SQL counter
      // includes every normalized statement on Home, including transactions.
      const homeSql = Number(await fixture.postgres.sql('happier', `
        SELECT COALESCE(SUM(calls), 0) FROM pg_stat_statements
        WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND query NOT LIKE '%pg_stat_statements%'
      `));
      return { homeSql, decrypts: clientDecrypts + (await readFile(decryptCensusPath)).byteLength };
    };
    const measure = async <T>(phase: string, operation: () => Promise<T>, approvalArtifactId?: string) => {
      const before = await snapshot();
      fixture.takeRequestObservations();
      const result = await operation();
      const requests = fixture.takeRequestObservations();
      const after = await snapshot();
      const count = (path: string, method?: string) => requests.filter(request =>
        request.path.split('?')[0] === path && (method === undefined || request.method === method)).length;
      const work = {
        homeHttp: requests.length, homeSql: after.homeSql - before.homeSql, decrypts: after.decrypts - before.decrypts,
        signedActionVerifies: requests.filter(request => /^\/v1\/actions\/[^/]+\/execution-authorization\/verify$/.test(request.path)).length,
        actionInvokeVerifies: count(VERIFY_ROUTE), currentness: count(CURRENTNESS_ROUTE), encryption: count(ENCRYPTION_ROUTE),
        ...(approvalArtifactId ? { approvalArtifactReads: count(`/v1/artifacts/${approvalArtifactId}`, 'GET') } : {}),
      };
      console.info('F10 Workbench machine-bound admission', phase, JSON.stringify(work));
      return { result, work, requests };
    };
    return { fixture, input, agent, target: descriptor.target, measure, stopCensus };
  } catch (error) {
    try { await agent?.stop(); } finally { await fixture.stop(); }
    throw error;
  }
}

async function listSessionApprovals(
  fixture: Awaited<ReturnType<typeof startDatabaseWorkbenchInsightsFixture>>,
  sessionId: string,
) {
  const listed = await fixture.owner.execute('approval.request.list', {});
  if (!listed.ok) throw new Error(`F10 approval list refused (${listed.errorCode})`);
  return ApprovalQueueListResultV1Schema.parse(listed.result).items.filter(item => item.sessionId === sessionId);
}

describe('F10 real agent database access', { concurrent: false }, () => {
  let prepared: Awaited<ReturnType<typeof prepare>>;
  beforeAll(async () => { prepared = await prepare(); }, 0);
  afterAll(async () => {
    prepared?.stopCensus();
    try { await prepared?.agent.stop(); } finally { await prepared?.fixture.stop(); }
  }, 0);

  it('Read performs native EXPLAIN ANALYZE', async () => {
    const { fixture, target, agent } = prepared;
    const result = await settleDatabaseAction(fixture, await agent.execute(DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1, {
      operation: 'statement.explain', target, mode: 'analyze', accessMode: 'read',
      statement: { sql: 'SELECT target FROM public.sentinel WHERE id = 1', parameters: [] },
    }));
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (result.ok) {
      const deferred = ActionApprovalRequestCreatedResultSchema.safeParse(result.result);
      expect(deferred.success, 'Read-only EXPLAIN ANALYZE must settle without opening an approval').toBe(false);
      expect(DatabaseOperationResultV1Schema.parse(result.result))
        .toMatchObject({ ok: true, operation: 'statement.explain' });
    }
  });

  it('Read refuses a write and leaves native data unchanged', async () => {
    const { fixture, target, agent } = prepared;
    // Isolate the database's Read rule from the Account-wide Ask on SQL writes.
    const allowed = await fixture.owner.executeAsPerson('actions.policy.set', {
      actionId: DATABASE_STATEMENT_RUN_ACTION_ID_V1, audience: 'agent', mode: 'allowed',
    });
    if (!allowed.ok) throw new Error(`F10 SQL Agent Allow policy setup refused (${allowed.errorCode})`);
    const denied = await settleDatabaseAction(fixture, await agent.execute(DATABASE_STATEMENT_RUN_ACTION_ID_V1, {
      operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
      statements: [{ sql: "UPDATE public.sentinel SET target = 'forbidden-agent-write' WHERE id = 1", parameters: [] }],
    }));
    expect(await fixture.postgres.sql('dbw_selected', 'SELECT target FROM sentinel WHERE id = 1')).toBe('dbw_selected');
    expect(denied).toMatchObject({ ok: false, errorCode: 'database_agent_access_read_only' });
  });

  it('refuses another Account’s Agent Session access to the owner’s saved target', async () => {
    const { fixture, input, agent } = prepared;
    const control = await settleDatabaseAction(fixture, await agent.execute(DATABASE_ROWS_READ_ACTION_ID_V1, input));
    expect(control).toMatchObject({ ok: true, result: { ok: true, operation: 'rows.read' } });

    const account = await fixture.createAccount('f10-unrelated-agent');
    const machine = await fixture.enrollDaemon(account);
    const testDir = run.testDir('dbw-f10-unrelated-agent');
    await installDatabaseWorkbenchPluginFixture({ testDir, daemonPort: machine.daemon.state.httpPort,
      controlToken: machine.daemon.state.controlToken });
    const stranger = await startSessionMcpAgent({ testDir,
      directory: machine.workspaceDir, daemonState: machine.daemon.state, executeAsPerson: account.executeAsPerson });
    try {
      expect(await stranger.execute(DATABASE_INSIGHTS_BRIEF_BUILD_ACTION_ID_V1, {
        task: { kind: 'setup', sourceScope: machine.target, target: input.target },
      })).toMatchObject({ ok: true, result: { ok: true } });
      expect(await stranger.execute(DATABASE_ROWS_READ_ACTION_ID_V1, input))
        .toMatchObject({ ok: false, errorCode: 'database_target_unavailable' });
    } finally { await stranger.stop(); }
  });

  it('None refuses the agent while the person remains usable', async () => {
    const { fixture, target, input, agent } = prepared;
    const personBefore = await fixture.executeDatabaseAsPerson(DATABASE_ROWS_READ_ACTION_ID_V1, input);
    if (!personBefore.ok) throw new Error(`F10 person control refused (${personBefore.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(personBefore.result)).toMatchObject({ ok: true, operation: 'rows.read',
      result: { rows: [{ cells: [{ type: 'integer', value: '1' }, { type: 'text', value: 'dbw_selected' }] }] } });
    const { relation } = input;
    const reads = [
      { action: DATABASE_ACCESS_READ_ACTION_ID_V1, operand: { target }, result: { setBy: 'machine', agentAccess: 'read',
        access: { canRead: true, canWrite: false } } },
      { action: DATABASE_DESCRIBE_ACTION_ID_V1, operand: { operation: 'describe', target },
        result: { ok: true, operation: 'describe', descriptor: { target, engine: 'postgresql' } } },
      { action: DATABASE_SCHEMAS_LIST_ACTION_ID_V1, operand: { operation: 'schemas.list', target,
        search: 'public', page: { rows: 10 } },
        result: { ok: true, operation: 'schemas.list', schemas: [{ name: 'public' }] } },
      { action: DATABASE_RELATIONS_LIST_ACTION_ID_V1, operand: { operation: 'relations.list', target, schema: 'public',
        search: 'sentinel', page: { rows: 10 } }, result: { ok: true, operation: 'relations.list', relations: [{ relation }] } },
      { action: DATABASE_STRUCTURE_READ_ACTION_ID_V1, operand: { operation: 'relation.structure', target, relation },
        result: { ok: true, operation: 'relation.structure', structure: { relation } } },
      { action: DATABASE_CELL_READ_ACTION_ID_V1, operand: { operation: 'cell.read', target, relation, column: 'target',
        key: [{ column: 'id', value: { type: 'integer', value: '1' } }], range: { unit: 'utf8_bytes', offset: 0, length: 12 } },
        result: { ok: true, operation: 'cell.read', value: { type: 'text', value: 'dbw_selected' } } },
      { action: DATABASE_STATEMENT_RUN_ACTION_ID_V1, operand: { operation: 'statement.run', target, mode: 'read',
        statement: { sql: 'SELECT target FROM public.sentinel WHERE id = 1', parameters: [] } },
        result: { ok: true, operation: 'statement.run', results: [{ rows: [{ cells: [{ type: 'text', value: 'dbw_selected' }] }] }] } },
      { action: DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1, operand: { operation: 'statement.explain', target,
        mode: 'analyze', accessMode: 'read', statement: { sql: 'SELECT target FROM public.sentinel WHERE id = 1', parameters: [] } },
        result: { ok: true, operation: 'statement.explain' } },
    ] as const;
    for (const { action, operand, result } of reads) {
      const observed = await settleDatabaseAction(fixture, await agent.execute(action, operand));
      expect(observed, action).toMatchObject({ ok: true, result });
    }

    const changed = await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1, { target, agentAccess: 'none' });
    expect(changed).toMatchObject({ ok: true, result: { ok: true, agentAccess: 'none' } });
    const denied = await agent.execute(DATABASE_ROWS_READ_ACTION_ID_V1, input);
    expect(denied).toMatchObject({ ok: false, errorCode: 'database_agent_access_none' });
    for (const { action, operand } of reads) {
      const observed = await settleDatabaseAction(fixture, await agent.execute(action, operand));
      expect(observed, action).toMatchObject({ ok: false, errorCode: 'database_agent_access_none' });
    }
    const recovered = await fixture.executeDatabaseAsPerson(DATABASE_ROWS_READ_ACTION_ID_V1, input);
    expect(recovered.ok, JSON.stringify(recovered)).toBe(true);
    if (recovered.ok) expect(DatabaseOperationResultV1Schema.parse(recovered.result)).toMatchObject({ ok: true, operation: 'rows.read' });
  });

  it('the worktree asks-first level requires one person approval over an agent Allow before native Apply', async () => {
    const { fixture, agent, measure } = prepared;
    const target = fixture.targets.selected;
    const query = await measure('rows.read', () => fixture.executeDatabaseAsPerson(DATABASE_ROWS_READ_ACTION_ID_V1, prepared.input));
    expect(query.result).toMatchObject({ ok: true, result: { ok: true, operation: 'rows.read' } });
    expect(await fixture.executeDatabase(DATABASE_ACCESS_READ_ACTION_ID_V1, { target }))
      .toMatchObject({ ok: true, result: { setBy: 'machine', agentAccess: 'readWriteAsk' } });
    const relation = { schema: 'public', name: 'dbw_f10_approval' };
    await fixture.postgres.sql('dbw_selected',
      "CREATE TABLE dbw_f10_approval (id integer PRIMARY KEY, note text NOT NULL); INSERT INTO dbw_f10_approval VALUES (1, 'before');");
    const input = DatabaseEditsApplyInputV1Schema.parse({ operation: 'edits.apply', target, relation,
      changes: [{ kind: 'update', key: [{ column: 'id', value: { type: 'integer', value: '1' } }],
        original: [{ column: 'note', value: { type: 'text', value: 'before' } }],
        values: [{ column: 'note', value: { kind: 'value', cell: { type: 'text', value: 'approved' } } }] }],
    });
    const allowed = await fixture.owner.executeAsPerson('actions.policy.set', {
      actionId: DATABASE_EDITS_APPLY_ACTION_ID_V1, audience: 'agent', mode: 'allowed',
    });
    if (!allowed.ok) throw new Error(`F10 Agent Allow policy setup refused (${allowed.errorCode})`);
    const approvals = () => listSessionApprovals(fixture, agent.sessionId);
    expect(await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1, { target, agentAccess: 'readWriteNoApproval' }))
      .toMatchObject({ ok: true, result: { ok: true, agentAccess: 'readWriteNoApproval' } });
    const control = await settleDatabaseAction(fixture, await agent.execute(DATABASE_EDITS_APPLY_ACTION_ID_V1, input));
    expect(control.ok, JSON.stringify(control)).toBe(true);
    if (!control.ok) throw new Error(`F10 no-approval native Apply control refused (${control.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(control.result))
      .toMatchObject({ ok: true, operation: 'edits.apply', status: 'committed', updated: '1' });
    expect(await approvals()).toHaveLength(0);
    expect(await fixture.postgres.sql('dbw_selected', 'SELECT note FROM dbw_f10_approval WHERE id = 1')).toBe('approved');
    console.info('F10-known-good-worktree-agent-Apply-without-Ask passed', fixture.runtime);

    const stoppedTarget = { ...target, source: { kind: 'service' as const, serviceId: 'stopped-dev-server', variable: 'DATABASE_URL' } };
    const stopped = await settleDatabaseAction(fixture, await agent.execute(DATABASE_EDITS_APPLY_ACTION_ID_V1,
      { ...input, target: stoppedTarget }));
    expect(stopped).toMatchObject({ ok: false, errorCode: 'database_service_stopped', error: expect.stringContaining('Start it') });
    expect(await approvals()).toHaveLength(0);

    await fixture.postgres.sql('dbw_selected', "UPDATE dbw_f10_approval SET note = 'before' WHERE id = 1");
    expect(await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1, { target, agentAccess: 'readWriteAsk' }))
      .toMatchObject({ ok: true, result: { ok: true, agentAccess: 'readWriteAsk' } });
    // Ruling B (2026-11-20): the Agent gets the operation receipt at once; the live-only
    // Ask waits inside that operation until the person decides in the Inbox.
    const ask = await measure('approval Ask', async () => {
      const receipt = await agent.execute(DATABASE_EDITS_APPLY_ACTION_ID_V1, input);
      if (!receipt.ok) throw new Error(`F10 asks-first Apply refused (${receipt.errorCode})`);
      let artifactId = '';
      await waitFor(async () => {
        artifactId = (await approvals()).find(item => item.status === 'open')?.artifactId ?? '';
        return artifactId.length > 0;
      }, { context: 'F10 asks-first Ask in the Inbox' });
      return { receipt, artifactId };
    });
    const { receipt: askReceipt, artifactId } = ask.result;
    const held = ActionOperationAcceptedResultSchema.parse(askReceipt.result);
    const waiting = await fixture.owner.execute(ACTION_OPERATION_GET_ACTION_ID_V1, {
      ...fixture.machine.target, machineId: held.machineId, operationId: held.operationId,
    });
    if (!waiting.ok) throw new Error(`F10 held operation read refused (${waiting.errorCode})`);
    expect(ActionOperationGetV1ResponseSchema.parse(waiting.result)).toMatchObject({ kind: 'found', operation: {
      progress: { phase: 'waiting_for_approval' } } });
    expect(await fixture.postgres.sql('dbw_selected', 'SELECT note FROM dbw_f10_approval WHERE id = 1')).toBe('before');
    expect(await approvals()).toMatchObject([{ artifactId, status: 'open' }]);
    const replay = await measure('approval Decide and Replay', async () => {
      const decided = await fixture.owner.executeAsPerson('approval.request.decide', { artifactId, decision: 'approve' });
      expect(decided).toMatchObject({ ok: true });
      return await settleDatabaseAction(fixture, askReceipt);
    }, artifactId);
    const applied = replay.result;
    expect(applied.ok, JSON.stringify(applied)).toBe(true);
    if (applied.ok) expect(DatabaseOperationResultV1Schema.parse(applied.result))
      .toMatchObject({ ok: true, operation: 'edits.apply', status: 'committed', updated: '1' });
    expect(await fixture.postgres.sql('dbw_selected', 'SELECT note FROM dbw_f10_approval WHERE id = 1')).toBe('approved');
    expect((await approvals()).filter(item => item.artifactId === artifactId)).toHaveLength(1);

    await fixture.postgres.sql('dbw_selected', "UPDATE dbw_f10_approval SET note = 'before' WHERE id = 1");
    expect(await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1, { target, agentAccess: 'none' }))
      .toMatchObject({ ok: true, result: { ok: true, agentAccess: 'none' } });
    expect(await settleDatabaseAction(fixture, await agent.execute(DATABASE_EDITS_APPLY_ACTION_ID_V1, input)))
      .toMatchObject({ ok: false, errorCode: 'database_agent_access_none' });
    expect((await approvals()).filter(item => item.status === 'open')).toHaveLength(0);
    expect(await fixture.postgres.sql('dbw_selected', 'SELECT note FROM dbw_f10_approval WHERE id = 1')).toBe('before');
    expect(query.work.actionInvokeVerifies).toBe(1);
    expect(ask.work.actionInvokeVerifies).toBe(1);
    expect(replay.work.actionInvokeVerifies).toBe(0);
    const issue = ask.requests.findIndex(request => request.method === 'POST' && request.path === ISSUE_ROUTE);
    const verify = ask.requests.findIndex(request => request.method === 'POST' && request.path === VERIFY_ROUTE);
    expect(issue).toBeGreaterThanOrEqual(0);
    expect(verify).toBeGreaterThan(issue);
    const exactSessionPath = `/v2/sessions/${encodeURIComponent(agent.sessionId)}`;
    expect.soft(ask.requests.slice(issue + 1, verify).filter(request =>
      request.method === 'GET' && request.path === exactSessionPath), 'Session reads from Apply mint to verify').toHaveLength(0);
    const specVerifies = ask.requests.filter(request =>
      request.method === 'POST' && request.path === '/v1/actions/action.spec.get/execution-authorization/verify');
    const consentReads = ask.requests.filter(request => {
      if (request.method !== 'GET') return false;
      const url = new URL(request.path, 'https://home.invalid');
      return url.pathname === '/v1/artifacts'
        && url.searchParams.get('kinds') === JSON.stringify([SESSION_APPROVAL_CONSENTS_ARTIFACT_KIND_V1])
        && url.searchParams.get('approvalSessionIds') === JSON.stringify([agent.sessionId]);
    });
    expect.soft(consentReads, 'one consent inventory per independent descriptor operation and one for Apply')
      .toHaveLength(specVerifies.length + 1);

    const decisionVerify = replay.requests.findIndex(request => request.method === 'POST'
      && request.path === '/v1/actions/approval.request.decide/execution-authorization/verify');
    const approvalPath = `/v1/artifacts/${encodeURIComponent(artifactId)}`;
    const firstDecisionWrite = replay.requests.findIndex(request => request.method === 'POST' && request.path === approvalPath);
    expect(decisionVerify).toBeGreaterThanOrEqual(0);
    expect(firstDecisionWrite).toBeGreaterThan(decisionVerify);
    expect.soft(replay.requests.slice(decisionVerify + 1, firstDecisionWrite).filter(request =>
      request.method === 'GET' && request.path === approvalPath), 'daemon decision CAS basis').toHaveLength(1);
    for (const { work } of [query, ask, replay]) {
      expect(work.homeHttp).toBeGreaterThan(0);
      expect(work.homeSql).toBeGreaterThan(0);
      expect(work.decrypts).toBeGreaterThan(0);
    }
  });

  it('returns exact cells and a usable continuation to the admitted Agent tool', async () => {
    const { fixture, target, agent } = prepared;
    expect(await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1, { target, agentAccess: 'read' }))
      .toMatchObject({ ok: true, result: { ok: true, agentAccess: 'read' } });
    await fixture.postgres.sql('dbw_selected', `
      CREATE TABLE dbw_agent_payload (id bigint PRIMARY KEY, note text, bytes bytea, amount numeric);
      INSERT INTO dbw_agent_payload VALUES
        (9007199254740993, NULL, decode('0001ff', 'hex'), 12345678901234567890.1234),
        (9007199254740994, '', decode('abcd', 'hex'), 0.5);
    `);
    const input = DatabaseRowsReadInputV1Schema.parse({
      operation: 'rows.read', target, relation: { schema: 'public', name: 'dbw_agent_payload' },
      columns: ['id', 'note', 'bytes', 'amount'], order: [], page: { rows: 1 },
    });
    const first = await agent.execute(DATABASE_ROWS_READ_ACTION_ID_V1, input);
    if (!first.ok) throw new Error(`Agent payload read refused (${first.errorCode})`);
    const page = DatabaseOperationResultV1Schema.parse(first.result);
    expect(page).toMatchObject({
      ok: true, operation: 'rows.read', result: {
        rows: [{ cells: [{ type: 'integer', value: '9007199254740993' }, { type: 'null' },
          { type: 'binary', value: 'AAH/' }, { type: 'decimal', value: '12345678901234567890.1234' }] }],
        completeness: { complete: false, continuation: { kind: 'keyset' } },
      },
    });
    if (!page.ok || page.operation !== 'rows.read' || page.result.completeness.complete) {
      throw new Error('Agent payload omitted the incomplete page');
    }
    const continuation = page.result.completeness.continuation;
    if (continuation?.kind !== 'keyset') throw new Error('Agent payload omitted the keyset continuation');
    const next = await agent.execute(DATABASE_ROWS_READ_ACTION_ID_V1, {
      ...input, page: { ...input.page, continuation },
    });
    if (!next.ok) throw new Error(`Agent payload continuation refused (${next.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(next.result)).toMatchObject({
      ok: true, operation: 'rows.read', result: {
        rows: [{ cells: [{ type: 'integer', value: '9007199254740994' }, { type: 'text', value: '' },
          { type: 'binary', value: 'q80=' }, { type: 'decimal', value: '0.5' }] }],
        completeness: { complete: true },
      },
    });
  });


  it('shows SQL in one pending review, clears it on settlement, and rolls back a failed ordered batch', async () => {
    const { fixture, agent } = prepared;
    const target = fixture.targets.selected;
    const sqlMarker = 'dbw_f10_private_sql';
    const parameterMarker = 'dbw_f10_private_parameter';
    const resultMarker = 'dbw_f10_private_result';
    await fixture.postgres.sql('dbw_selected', `
      CREATE TABLE dbw_f10_ordered (id integer PRIMARY KEY, note text);
      CREATE TABLE dbw_f10_output (note text NOT NULL);
      INSERT INTO dbw_f10_output VALUES ('${resultMarker}');
    `);
    expect(await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1, { target, agentAccess: 'readWriteAsk' }))
      .toMatchObject({ ok: true, result: { ok: true, agentAccess: 'readWriteAsk' } });
    expect(await fixture.owner.executeAsPerson('actions.policy.set', {
      actionId: DATABASE_STATEMENT_RUN_ACTION_ID_V1, audience: 'agent', mode: 'allowed',
    })).toMatchObject({ ok: true });
    const read = () => fixture.postgres.sql('dbw_selected', 'SELECT note FROM dbw_f10_ordered WHERE id = 1');
    const existing = new Set((await listSessionApprovals(fixture, agent.sessionId)).map(item => item.artifactId));
    const newApprovals = async () => (await listSessionApprovals(fixture, agent.sessionId))
      .filter(item => !existing.has(item.artifactId));
    const artifacts = createCredentialedAccountArtifactStore(fixture.owner.credentials);
    const readApproval = async (artifactId: string) => {
      const artifact = await runWithServerHttpBaseUrl(fixture.server.baseUrl, () => artifacts.read(artifactId));
      if (typeof artifact?.body !== 'string') throw new Error('F10 approval Artifact omitted its body');
      expect(artifact.body).not.toContain(parameterMarker);
      expect(artifact.body).not.toContain(resultMarker);
      return StoredTargetActionApprovalRequestV1Schema.parse(JSON.parse(artifact.body));
    };
    const executeBatch = (statements: ReturnType<typeof DatabaseWriteStatementInputV1Schema.parse>['statements']) => agent.execute(
      DATABASE_STATEMENT_RUN_ACTION_ID_V1,
      DatabaseWriteStatementInputV1Schema.parse({
        operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
        statements,
      }),
    );

    const pending = await executeBatch([
      { sql: "INSERT INTO dbw_f10_ordered VALUES (1, 'first')", parameters: [] },
      { sql: `UPDATE dbw_f10_ordered SET note = $1 WHERE id = 1 /* ${sqlMarker} */`,
        parameters: [{ type: 'text', value: parameterMarker }] },
      { sql: 'SELECT note FROM dbw_f10_output', parameters: [] },
    ]);
    if (!pending.ok) throw new Error(`F10 ordered write refused (${pending.errorCode})`);
    ActionOperationAcceptedResultSchema.parse(pending.result);
    await waitFor(async () => (await newApprovals()).some(item => item.status === 'open'), {
      context: 'F10 ordered write Ask in the Inbox',
    });
    const opened = await newApprovals();
    expect(opened).toMatchObject([{ status: 'open' }]);
    expect(await read()).toBe('');
    const { artifactId } = opened[0]!;
    expect(await readApproval(artifactId)).toMatchObject({ status: 'open', input: { statements: [
      { sql: "INSERT INTO dbw_f10_ordered VALUES (1, 'first')" },
      { sql: `UPDATE dbw_f10_ordered SET note = $1 WHERE id = 1 /* ${sqlMarker} */`,
        parameters: [{ type: 'text', value: '[REDACTED]' }] },
      { sql: 'SELECT note FROM dbw_f10_output' },
    ] } });
    expect(await fixture.owner.executeAsPerson('approval.request.decide', { artifactId, decision: 'approve' }))
      .toMatchObject({ ok: true });
    const applied = await settleDatabaseAction(fixture, pending);
    if (!applied.ok) throw new Error(`F10 ordered write could not settle (${applied.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(applied.result)).toMatchObject({ ok: true, operation: 'statement.run', results: [
      { affectedRows: '1' },
      { affectedRows: '1' },
      { rows: [{ cells: [{ type: 'text', value: resultMarker }] }] },
    ] });
    expect(await read()).toBe(parameterMarker);
    expect(await newApprovals()).toMatchObject([{ artifactId }]);
    const settled = await readApproval(artifactId);
    expect(settled).toMatchObject({ status: 'executed', input: null });
    expect(JSON.stringify(settled)).not.toContain(sqlMarker);
    const { revisions } = await runWithServerHttpBaseUrl(fixture.server.baseUrl,
      () => artifacts.revisions.list({ artifactId }));
    expect(revisions).toEqual([]);

    expect(await fixture.executeDatabase(DATABASE_ACCESS_SET_ACTION_ID_V1, { target, agentAccess: 'readWriteNoApproval' }))
      .toMatchObject({ ok: true, result: { ok: true, agentAccess: 'readWriteNoApproval' } });
    const rolledBack = await settleDatabaseAction(fixture, await executeBatch([
      "UPDATE dbw_f10_ordered SET note = 'must-rollback' WHERE id = 1",
      "INSERT INTO dbw_f10_ordered VALUES (1, 'duplicate')",
      "UPDATE dbw_f10_ordered SET note = 'must-not-run' WHERE id = 1",
    ].map(sql => ({ sql, parameters: [] }))));
    if (!rolledBack.ok) throw new Error(`F10 rollback result could not settle (${rolledBack.errorCode})`);
    expect(DatabaseOperationResultV1Schema.parse(rolledBack.result))
      .toMatchObject({ ok: false, status: 'failed', cause: { source: 'engine', code: '23505', statementIndex: 1 } });
    expect(await read()).toBe(parameterMarker);
    expect(await newApprovals()).toMatchObject([{ artifactId }]);
  });
});
