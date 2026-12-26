import { randomUUID } from 'node:crypto';
import { recordRequesterMachineNotice, requesterMachineNoticeKey } from '@happier-dev/protocol/machines/managed/requesterMachineNotice';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { connectUiPersonActionClient, installPersonTransientConfirmationBoundary } from '@happier-tests/ui-action-client';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { WORKFLOW_DEFINITION_GET_ACTION_ID_V1, WORKFLOW_RUN_GET_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { bindExternalActionExecutionAuthorizationHttpPathV1, externalActionExecutionAuthorizationRequestSchemaForActionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { WorkflowDefinitionCreateResultV1Schema, WorkflowDefinitionGetResultV1Schema, WorkflowRunGetResultV1Schema, WorkflowRunListResultV1Schema, WorkflowRunStartResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { SKILL_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/prompts/library/skills/skillActionSchemasV1';
import { MachineAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { UsageQueryBatchResultSchema } from '@happier-dev/protocol/usage/resolveUsagePageAggregation';
import { resolveUsageMeasuredTokens } from '@happier-dev/protocol/usage/usageAggregation';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { ExecutionRunListResponseSchema, ExecutionRunStartResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { dispatchOriginalAccountAction } from '../../../../apps/cli/src/api/externalActionExecutionAuthorization';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { createIsolatedFakeClaudeControlShim, readFakeClaudeLogEvents, waitForFakeClaudeUserText } from '../../src/testkit/fakeClaude';
import { createTempDirHandle, type TempDirHandle } from '../../src/testkit/fs/tempDir';
import { startTeamSetupFFixture, type TeamSetupFFixture } from '../../src/testkit/teamSetupF';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { listPendingQueueV2 } from '../../src/testkit/pendingQueueV2';
import { createRunDirs } from '../../src/testkit/runDir';
import { createCliAccountKvJsonTransport } from '../../../../apps/cli/src/api/client/accountKvJsonTransport';
import { readDecryptedSessionMetadataV2 } from '../../src/testkit/sessionHandoffMetadata';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { waitFor } from '../../src/testkit/timing';

let fixture: TeamSetupFFixture | undefined;
let database: Awaited<ReturnType<typeof startDatabaseWorkbenchPostgres>> | undefined;
let workspace: TempDirHandle | undefined;
afterEach(async () => {
  try { await fixture?.stop(); } finally {
    try { await database?.stop(); } finally { await workspace?.cleanup(); }
  }
}, 0);

it('MACH.J5 keeps a Can-use member Session acting as its member and refuses the next request after withdrawal', async () => {
  const startedAt = performance.now();
  const invocationId = randomUUID();
  const testDir = createRunDirs({ runLabel: 'core' }).testDir(`mach-member-journey-${invocationId}`);
  const vendor = await createIsolatedFakeClaudeControlShim({ testDir, invocationId,
    captureEnvironmentKeys: [], logFullStdin: true });
  const suppliedDatabaseUrl = process.env.HAPPIER_TEST_POSTGRES_DATABASE_URL;
  database = suppliedDatabaseUrl ? undefined : await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  fixture = await startTeamSetupFFixture({ testDir, dbProvider: 'postgres', serverEnv: {
    DATABASE_URL: suppliedDatabaseUrl ?? database!.homeDatabaseUrl,
  } });
  const owner = await fixture.createAccount('owner');
  const member = await fixture.createAccount('member');
  await fixture.claimHomeOwner(owner);
  const teamResult = await owner.executeAsPerson('teams.create', { v: 1, name: 'Member journey',
    initialOwnerAccountId: readAccountIdFromToken(owner.credentials.token), requestKey: randomUUID() });
  if (!teamResult.ok) throw new Error(`Member journey Team creation refused: ${JSON.stringify(teamResult)}`);
  const team = TeamSummaryV1Schema.parse(teamResult.result);
  const membership = await owner.executeAsPerson('teams.members.add', { v: 1, teamId: team.id,
    accountId: readAccountIdFromToken(member.credentials.token), role: 'member', historyAccess: 'all_existing' });
  if (!membership.ok) throw new Error(`Member journey Team join refused: ${JSON.stringify(membership)}`);
  workspace = await createTempDirHandle({ prefix: 'machine-member-journey-' });
  const machine = await fixture.enrollDaemon(owner, { workspaceDir: workspace.path,
    env: { HAPPIER_CLAUDE_PATH: vendor.executablePath } });
  const principal = { kind: 'account' as const, accountId: readAccountIdFromToken(member.credentials.token) };
  const grant = await owner.executeAsPerson('machines.access.grant.set', { ...machine.target, principal, level: 'view' });
  expect(grant).toMatchObject({ ok: true, result: { kind: 'saved' } });
  const memberAccess = () => member.execute('machines.access.grants.list', machine.target);
  let access = await memberAccess();
  const initialAccess = access.ok ? MachineAccessGrantsListResponseV1Schema.parse(access.result).access : null;
  let keyPreparation: Awaited<ReturnType<typeof owner.executeAsPerson>> | undefined;
  if (initialAccess?.accessState === 'key_pending') {
    // The Grant is already saved. Use the owner's existing Retry action for key delivery.
    keyPreparation = await owner.executeAsPerson('machines.access.prepareKeys', machine.target);
    access = await memberAccess();
  }
  expect(access, JSON.stringify(keyPreparation)).toMatchObject({ ok: true, result: { access: { accessState: 'ready' } } });
  const signInTarget = { machineId: machine.target.machineId, agentId: 'claude' };
  expect(await member.execute('machines.agents.signIn.status', signInTarget)).toMatchObject({ ok: true });
  const skillText = '---\nname: member-journey\ndescription: Member-owned Session skill\n---\nMember-only skill content.\n';
  const createdSkill = await member.executeAsPerson('skills.create', { name: 'member-journey', files: [
    { path: 'SKILL.md', contentKind: 'utf8', contentBase64: Buffer.from(skillText).toString('base64') },
  ] });
  expect(createdSkill).toMatchObject({ ok: true });
  if (!createdSkill.ok) throw new Error('Member skill creation refused');
  const skill = SKILL_ACTION_OUTPUT_SCHEMAS_V1['skills.create'].parse(createdSkill.result);
  // A member explicitly confirms the requester's credential disclosure in the
  // real UI review before creating a Session on someone else's Machine.
  const updatedAtMs = Date.now();
  const spawned = await member.executeAsPerson('session.spawn_new', {
    executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
    permissionMode: 'read-only', approvalProfileId: null,
    configuration: { mode: { value: null, updatedAtMs }, model: { value: null, updatedAtMs, selectionSource: 'explicit' },
      permissionIntent: { value: 'read-only', updatedAtMs }, options: {} },
    connectedServices: { v: 2, bindingsByServiceId: {} }, terminal: { mode: 'plain' },
  });
  if (!spawned.ok) throw new Error(`Member Session creation refused: ${JSON.stringify(spawned)}`);
  const session = SessionSpawnNewActionResultV1Schema.parse(spawned.result);
  expect(session).toMatchObject({ type: 'success' });
  if (session.type !== 'success') throw new Error(`Member Session creation failed: ${JSON.stringify(session)}`);
  expect(await member.readSessionMetadata(session.sessionId)).toMatchObject({ machineId: machine.target.machineId });
  // The member's outer Send carries the MCP action prompt. The inner Send must
  // execute with the same member authority and reach the provider exactly once.
  const nativeSession = { sessionId: session.sessionId, logPath: vendor.logPath };
  const agentAction = (actionId: ActionId, input: unknown) =>
    fixture!.executeSessionMcpAction(member, nativeSession, actionId, input);
  const signedPrompt = `Hosted signed send ${invocationId}`;
  const isSignedPrompt = (text: string) => text.split('\n').includes(`message=${JSON.stringify(signedPrompt)}`);
  // The requesting tool is in this Session's current turn. Admit its Send as
  // a follow-up so it can be delivered after that turn finishes.
  const send = await agentAction('session.message.send', { sessionId: session.sessionId, message: signedPrompt,
    requestedAction: { v: 1, kind: 'enqueue' } });
  expect(send).toMatchObject({ ok: true, result: { status: 'accepted', localId: expect.any(String) } });
  try {
    await waitForFakeClaudeUserText(vendor.logPath, isSignedPrompt, { invocationId });
  } catch (error) {
    const pending = await listPendingQueueV2({ baseUrl: fixture.server.baseUrl, token: member.auth.token,
      sessionId: session.sessionId, includeDiscarded: true });
    const rows = pending.data.pending?.map(({ localId, status, discardedReason, authorAccountId }) =>
      ({ localId, status, discardedReason, authoredByMember: authorAccountId === principal.accountId }));
    throw new Error(`Signed Send delivery timed out. Pending status ${pending.status}, rows ${JSON.stringify(rows)}`, { cause: error });
  }
  await fixture.assertSessionAgentOutput(member, session.sessionId, 'FAKE_CLAUDE_OK_2');
  const readInput = { sessionId: session.sessionId, skillId: skill.skillId };
  expect(await agentAction('skills.read', readInput)).toMatchObject({ ok: true,
    result: { skillId: skill.skillId, skillMd: skillText } });
  const usage = await member.execute('usage.query', { queries: [{ session: session.sessionId,
    period: { relative: 'today' }, includeTranscriptEvidence: false, includeWorkEvidence: false,
    includeSessionEvidence: false, includeQuotaHistory: false, includeComparison: false }] });
  expect(usage).toMatchObject({ ok: true });
  if (!usage.ok) throw new Error('Member usage unavailable');
  const accounting = UsageQueryBatchResultSchema.parse(usage.result).results[0]?.accounting;
  if (!accounting) throw new Error('Member usage accounting unavailable');
  // The fake vendor reports input/output parts without an aggregate total.
  expect(resolveUsageMeasuredTokens(accounting.totals.tokens).total).toBeGreaterThan(0);
  expect(await member.execute('session.archive', { sessionId: session.sessionId })).toMatchObject({ ok: true });
  expect(await owner.executeAsPerson('machines.access.grant.remove', { ...machine.target, principal }))
    .toMatchObject({ ok: true, result: { kind: 'removed', effectiveAccess: 'none' } });
  expect(await member.execute('machines.agents.signIn.status', signInTarget)).toMatchObject({ ok: false });
  expect(await owner.execute('machines.agents.signIn.status', signInTarget)).toMatchObject({ ok: true });
  const nativeSends = (await readFakeClaudeLogEvents(vendor.logPath)).filter(event => {
    const text = event.userText ?? event.userTextPreview;
    return event.invocationId === invocationId && event.type === 'sdk_stdin'
      && typeof text === 'string' && isSignedPrompt(text);
  });
  expect(nativeSends).toHaveLength(1);
  console.info(JSON.stringify({ journey: 'MACH.J5', runtimeMs: Math.round(performance.now() - startedAt), testDir }));
});

it('lets a person stop their own waiting Session after their access to its Machine ended, and gives nothing else back', async () => {
  const testDir = createRunDirs({ runLabel: 'core' }).testDir(`machine-stop-after-access-${randomUUID()}`);
  const vendor = await createIsolatedFakeClaudeControlShim({ testDir, captureEnvironmentKeys: [], logFullStdin: true,
    scenario: 'permission-prompt-write' });
  const suppliedDatabaseUrl = process.env.HAPPIER_TEST_POSTGRES_DATABASE_URL;
  database = suppliedDatabaseUrl ? undefined : await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  // The daemon and the Agent reach their Home through this address, so the test can cut their connections.
  const bed = await startTeamSetupFFixture({ testDir, dbProvider: 'postgres', observeActionRequests: true,
    daemonAuthentication: 'existing-terminal', advertiseRequestObservationEndpoint: true,
    serverEnv: { DATABASE_URL: suppliedDatabaseUrl ?? database!.homeDatabaseUrl,
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain' } });
  fixture = bed;
  const owner = await bed.createAccount('owner', { encryptionMode: 'plain' });
  // An end-to-end encrypted member can't run a Session on another person's Machine yet, so the member is unencrypted.
  const members = [await bed.createAccount('member', { encryptionMode: 'plain' })];
  await bed.claimHomeOwner(owner);
  const teamResult = await owner.executeAsPerson('teams.create', { v: 1, name: 'Stop after access',
    initialOwnerAccountId: readAccountIdFromToken(owner.credentials.token), requestKey: randomUUID() });
  if (!teamResult.ok) throw new Error(`Team creation refused: ${JSON.stringify(teamResult)}`);
  const team = TeamSummaryV1Schema.parse(teamResult.result);
  workspace = await createTempDirHandle({ prefix: 'machine-stop-after-access-' });
  await writeFile(join(workspace.path, 'note.txt'), 'kept on this Machine');
  const machine = await bed.enrollDaemon(owner, { workspaceDir: workspace.path, preserveRuntimeOnRestart: true,
    env: { HAPPIER_CLAUDE_PATH: vendor.executablePath } });
  const invocations = async () => (await readFakeClaudeLogEvents(vendor.logPath)).filter(event => event.type === 'invocation');
  // Each step names itself in the log, and one that hangs fails with its name instead of holding the run open.
  const step = (name: string) => console.info(`[stop-journey] ${name} at ${Math.round(performance.now())} ms`);
  const settles = async <T>(name: string, work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${name} did not settle within 120 s`)), 120_000);
    });
    // Cleared once the step settles, so a passing step leaves no timer behind.
    try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer); }
  };

  const people: { member: typeof owner; principal: Readonly<{ kind: 'account'; accountId: string | null }>; sessionId: string;
    isRunning: () => boolean; otherWork: Record<string, () => ReturnType<typeof owner.execute>> }[] = [];
  for (const member of members) {
    const principal = { kind: 'account' as const, accountId: readAccountIdFromToken(member.credentials.token) };
    expect(await owner.executeAsPerson('teams.members.add', { v: 1, teamId: team.id, accountId: principal.accountId,
      role: 'member', historyAccess: 'all_existing' }), member.name).toMatchObject({ ok: true });
    expect(await owner.executeAsPerson('machines.access.grant.set', { ...machine.target, principal, level: 'view', accessClass: 'full' }),
      member.name).toMatchObject({ ok: true, result: { kind: 'saved' } });
    expect(await member.execute('machines.access.grants.list', machine.target), member.name).toMatchObject({ ok: true,
      result: { access: { accessState: 'ready', resourceMode: 'plain' } } });

    // The app asks before a person's first Full use of a teammate's Machine. The member answers Continue, which
    // records the Account's told-once row; an answer on any device counts (requesterMachineNotice.ts), so the
    // app's Start below proceeds without a dialog nobody in this test can press.
    step('member answers the first-use ask');
    const notice = createCliAccountKvJsonTransport({ credentials: member.credentials, serverBaseUrl: bed.server.baseUrl,
      key: requesterMachineNoticeKey(machine.target.machineId),
      resolveAuthorizationHeaders: () => ({ Authorization: `Bearer ${member.credentials.token}` }) });
    expect(await recordRequesterMachineNotice(notice.compareAndSet), member.name).toBe(true);
    step('member Start');
    const updatedAtMs = Date.now();
    // The member uses the app, as a person: a credential without a Machine of its own has no drive reach.
    const spawned = await settles(`the member's Start`, member.executeAsPerson('session.spawn_new', {
      executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      permissionMode: 'default', approvalProfileId: null,
      configuration: { mode: { value: null, updatedAtMs }, model: { value: null, updatedAtMs, selectionSource: 'explicit' },
        permissionIntent: { value: 'default', updatedAtMs }, options: {} },
      connectedServices: { v: 2, bindingsByServiceId: {} }, terminal: { mode: 'plain' },
    }));
    if (!spawned.ok) throw new Error(`Start refused for the ${member.name}: ${JSON.stringify(spawned)}`);
    const started = SessionSpawnNewActionResultV1Schema.parse(spawned.result);
    if (started.type !== 'success') throw new Error(`Start failed for the ${member.name}: ${JSON.stringify(started)}`);
    const { sessionId } = started;
    const otherWork = {
      signIn: () => member.execute('machines.agents.signIn.status', { machineId: machine.target.machineId, agentId: 'claude' }),
      files: () => member.executeAsPerson('workspace.files.search', { machineId: machine.target.machineId,
        rootPath: machine.workspaceDir, query: 'note' }),
      text: () => member.executeAsPerson('session.message.send', { sessionId, message: 'Write the file', reply: 'none' }),
    };
    // Control: while the Machine is shared, the member's other work there succeeds. The text starts the turn that will wait.
    for (const [work, attempt] of Object.entries(otherWork)) {
      step(`control: ${work}`);
      expect(await settles(`${member.name}: ${work}`, attempt()), `${member.name}: ${work}`).toMatchObject({ ok: true });
    }
    step('waiting for the permission prompt');
    await waitFor(async () => {
      const { agentState } = await readDecryptedSessionMetadataV2({ baseUrl: bed.server.baseUrl, token: member.auth.token,
        sessionId, includeAgentState: true, ...(member.cliAuthMode === 'tokenOnly'
          ? { accountEncryptionMode: 'plain' as const } : { machineKeys: [member.auth.accountMachineKey] }) });
      const requests = agentState && typeof agentState === 'object' && 'requests' in agentState ? agentState.requests : null;
      return Object.keys(requests ?? {}).length > 0;
    }, { context: `the Agent of the ${member.name} to wait for a permission`, timeoutMs: 120_000 });
    const agent = (await invocations()).at(-1);
    const isRunning = () => { try { process.kill(Number(agent?.pid), 0); return true; } catch { return false; } };
    expect(isRunning(), member.name).toBe(true);
    people.push({ member, principal, sessionId, isRunning, otherWork });
  }

  step('removing access');
  for (const { member, principal } of people) {
    expect(await owner.executeAsPerson('machines.access.grant.remove', { ...machine.target, principal }), member.name)
      .toMatchObject({ ok: true, result: { kind: 'removed', effectiveAccess: 'none' } });
  }
  // Both Agents and the daemon lose their connection and come back; then the daemon is replaced.
  const droppedAtMs = Date.now();
  step('dropping connections');
  bed.requestProxy!.dropConnections();
  step('waiting for reconnects');
  await waitFor(() => bed.requestProxy!.count(request => request.upgraded && request.startedAtMs >= droppedAtMs) >= 3,
    { context: 'the daemon and the Agents to connect again', timeoutMs: 60_000 });
  step('restarting the daemon');
  await settles('the daemon restart', machine.restart());

  for (const { member, sessionId, isRunning, otherWork } of people) {
    // Nobody else may stop it, and nothing but Stop can end it: the turn still waits for an answer.
    step('owner Stop');
    expect(await settles(`the owner's Stop`, owner.executeAsPerson('session.stop', { sessionId })), member.name).toMatchObject({ ok: false });
    expect(isRunning(), member.name).toBe(true);
    step('member Stop');
    const stopped = await settles(`the ${member.name}'s Stop`, member.executeAsPerson('session.stop', { sessionId }));
    await waitFor(() => !isRunning(), { context: `the Agent of the ${member.name} to end after Stop: ${JSON.stringify(stopped)}`,
      timeoutMs: 60_000 });
    expect(stopped, member.name).toMatchObject({ ok: true });
    step('waiting for the Session to end');
    await waitFor(async () => !(await fetchSessionV2(bed.server.baseUrl, member.auth.token, sessionId)).active,
      { context: `the stopped Session of the ${member.name}`, timeoutMs: 60_000 });
    step('other work refused');
    for (const [work, attempt] of Object.entries(otherWork)) {
      expect(await settles(`${member.name}: ${work}`, attempt()), `${member.name}: ${work}`).toMatchObject({ ok: false });
    }
    expect(await settles(`the ${member.name}'s reopen`, member.executeAsPerson('session.open', { sessionId, intent: 'resume' })), member.name)
      .toMatchObject({ ok: false });
  }
  expect(await invocations()).toHaveLength(people.length);
});

it('refuses signed Run starts by a Machine Use guest on other people’s Sessions', async () => {
  const testDir = createRunDirs({ runLabel: 'core' }).testDir('machine-use-run-session-access');
  database = await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  const bed = await startTeamSetupFFixture({ testDir, dbProvider: 'postgres',
    serverEnv: { DATABASE_URL: database.homeDatabaseUrl } });
  fixture = bed;
  const owner = await bed.createAccount('custodian');
  const requester = await bed.createAccount('requester');
  const otherGuest = await bed.createAccount('other-guest');
  await bed.claimHomeOwner(owner);
  const teamResult = await owner.executeAsPerson('teams.create', { v: 1, name: 'Run Session access',
    initialOwnerAccountId: readAccountIdFromToken(owner.credentials.token), requestKey: randomUUID() });
  if (!teamResult.ok) throw new Error(`Team fixture creation refused (${teamResult.errorCode})`);
  const team = TeamSummaryV1Schema.parse(teamResult.result);
  for (const guest of [requester, otherGuest]) {
    expect(await owner.executeAsPerson('teams.members.add', { v: 1, teamId: team.id,
      accountId: readAccountIdFromToken(guest.credentials.token), role: 'member', historyAccess: 'all_existing' })).toMatchObject({ ok: true });
  }
  const machine = await bed.enrollDaemon(owner);
  expect(await owner.executeAsPerson('machines.access.grant.set', { ...machine.target,
    principal: { kind: 'team', teamId: team.id }, level: 'view' })).toMatchObject({ ok: true, result: { kind: 'saved' } });
  expect(await owner.executeAsPerson('machines.access.prepareKeys', machine.target)).toMatchObject({ ok: true });

  const spawn = async (person: typeof owner) => {
    const result = await person.executeAsPerson('session.spawn_new', {
      executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      permissionMode: 'read-only', approvalProfileId: null, terminal: { mode: 'plain' },
    });
    if (!result.ok) throw new Error(`Session fixture creation refused (${result.errorCode})`);
    const session = SessionSpawnNewActionResultV1Schema.parse(result.result);
    if (session.type !== 'success') throw new Error(`Session fixture did not start (${session.type})`);
    expect(await person.readSessionMetadata(session.sessionId)).toMatchObject({ machineId: machine.target.machineId });
    return session.sessionId;
  };
  const ownSessionId = await spawn(requester);
  const foreignSessions = [[owner, await spawn(owner)], [otherGuest, await spawn(otherGuest)]] as const;
  const start = (sessionId: string) => dispatchOriginalAccountAction({
    actionId: 'execution.run.start', requestId: randomUUID(), target: { kind: 'machine', machineId: machine.target.machineId },
    input: { sessionId, intent: 'agent', instructions: 'Reply ready.', permissionMode: 'read_only',
      backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      // The fixture Sessions have yet to observe an applied model.
      modelSelection: null,
      retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response' },
    credentials: requester.credentials, serverHttpBaseUrl: bed.actionServerApiUrl, serverIdentityId: bed.serverId,
  });
  const control = await start(ownSessionId);
  if (!control.ok) throw new Error(`Signed own-Session Run start refused (${control.errorCode})`);
  const { runId } = ExecutionRunStartResponseSchema.parse(control.result);
  expect(await requester.executeAsPerson('execution.run.stop', { sessionId: ownSessionId, runId })).toMatchObject({ ok: true });

  const readRuns = async (person: typeof owner, sessionId: string) => {
    const result = await person.executeAsPerson('execution.run.list', { sessionId });
    if (!result.ok) throw new Error(`Session Run observation refused (${result.errorCode})`);
    return ExecutionRunListResponseSchema.parse(result.result).runs;
  };
  for (const [person, sessionId] of foreignSessions) {
    expect(await readRuns(person, sessionId)).toEqual([]);
    expect(await start(sessionId)).toMatchObject({ ok: false, errorCode: 'target_not_local',
      details: { phase: 'target_session_locality' } });
    expect(await readRuns(person, sessionId)).toEqual([]);
  }
});

it('admits two separately confirmed saved Workflow Runs for the requester', async () => {
  const testDir = createRunDirs({ runLabel: 'core' }).testDir(`machine-use-workflow-start-${randomUUID()}`);
  const mintPath = bindExternalActionExecutionAuthorizationHttpPathV1(WORKFLOW_RUN_START_ACTION_ID_V1);
  const mintRequestSchema = externalActionExecutionAuthorizationRequestSchemaForActionV1(WORKFLOW_RUN_START_ACTION_ID_V1);
  const bed = await startTeamSetupFFixture({ testDir, dbProvider: 'sqlite',
    captureRequestBody: request => request.path === mintPath,
    serverEnv: { HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1', HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1',
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
      HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain' } });
  fixture = bed;
  const owner = await bed.createAccount('custodian', { encryptionMode: 'plain' });
  const requester = await bed.createAccount('requester', { encryptionMode: 'plain' });
  const ownerAccountId = readAccountIdFromToken(owner.credentials.token);
  const requesterAccountId = readAccountIdFromToken(requester.credentials.token);
  if (!ownerAccountId || !requesterAccountId) throw new Error('Workflow start fixture Accounts are unavailable');
  await bed.claimHomeOwner(owner);
  const teamResult = await owner.executeAsPerson('teams.create', { v: 1, name: 'Workflow start',
    initialOwnerAccountId: ownerAccountId, requestKey: randomUUID() });
  if (!teamResult.ok) throw new Error(`Team fixture creation refused (${teamResult.errorCode})`);
  const team = TeamSummaryV1Schema.parse(teamResult.result);
  expect(await owner.executeAsPerson('teams.members.add', { v: 1, teamId: team.id,
    accountId: requesterAccountId, role: 'member', historyAccess: 'all_existing' })).toMatchObject({ ok: true });
  const machine = await bed.enrollDaemon(owner);
  expect(await owner.executeAsPerson('machines.access.grant.set', { ...machine.target,
    principal: { kind: 'account', accountId: requesterAccountId }, level: 'view', accessClass: 'full' })).toMatchObject({ ok: true, result: { kind: 'saved' } });
  expect(await owner.executeAsPerson('machines.access.prepareKeys', machine.target)).toMatchObject({ ok: true });
  // The person saves the Workflow first, as the editor does. Its only block waits, so no Agent is needed.
  const created = await requester.executeAsPerson('workflow.definition.create', { definitionId: randomUUID(),
    metadata: { title: 'Start on a shared Machine' }, definition: { version: 1, blocks: [{ kind: 'wait', id: 'hold', name: 'Hold',
      document: { text: 'Continue?', references: [], attachments: [] } }] } });
  if (!created.ok) throw new Error(`Workflow save refused (${created.errorCode})`);
  const saved = WorkflowDefinitionCreateResultV1Schema.parse(created.result);

  // The app's own presenter opens the sheet. Only the person's answer to it is supplied here.
  const restoreSheet = installPersonTransientConfirmationBoundary();
  try {
    const ui = await connectUiPersonActionClient({ ...bed.personActionConnection, accountSecret: requester.auth.accountSigningSeed,
      accountEncryptionMode: 'plain' });
    try {
      const act = (actionId: ActionId, input: unknown, context: Pick<ActionExecutorContext, 'externalActionTarget'> = {}) =>
        ui.execute(actionId, input, { ...context, surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
          serverId: ui.serverId, serverIdentityId: bed.serverId, actionRequestId: randomUUID() });
      const openedDefinition = await act(WORKFLOW_DEFINITION_GET_ACTION_ID_V1, { definitionId: saved.definitionId });
      if (!openedDefinition.ok) throw new Error(`Requester UI could not open the saved Workflow (${openedDefinition.errorCode})`);
      expect(WorkflowDefinitionGetResultV1Schema.parse(openedDefinition.result)).toMatchObject({
        definitionId: saved.definitionId, revision: saved.revision,
      });
      const runIds = [randomUUID(), randomUUID()];
      for (const runId of runIds) {
        bed.requestProxy!.clear();
        const started = await act(WORKFLOW_RUN_START_ACTION_ID_V1, { runId,
          source: { kind: 'saved', definitionId: saved.definitionId, revision: saved.revision } },
        { externalActionTarget: { kind: 'machine', machineId: machine.target.machineId,
          project: { machineId: machine.target.machineId, directory: machine.workspaceDir } } });
        const mints = bed.requestProxy!.entries().filter(request => request.path === mintPath);
        // Every mint carried this press's own Run and reviewed custodian. Check that the real Home admitted it before checking the receiver.
        expect(mints.length).toBeGreaterThanOrEqual(1);
        for (const mint of mints) {
          expect(mint.statusCode).toBe(200);
          const mintedRequest = mintRequestSchema.parse(JSON.parse(mint.body?.text ?? '{}'));
          expect(mintedRequest).toMatchObject({ workflowRequesterConfirmation: {
            runId, requesterDisclosure: { custodianAccountId: ownerAccountId, effectiveAccessClass: 'full' } } });
        }
        expect(started, started.ok ? undefined : `The foreign Machine returned ${started.errorCode} after a successful mint`)
          .toMatchObject({ ok: true });
        if (!started.ok) return;
        expect(WorkflowRunStartResultV1Schema.parse(started.result)).toMatchObject({
          admission: 'created', run: { id: runId, machineId: machine.target.machineId },
        });
        const opened = await act(WORKFLOW_RUN_GET_ACTION_ID_V1, { runId });
        if (!opened.ok) throw new Error(`Started Run is unavailable (${opened.errorCode})`);
        expect(WorkflowRunGetResultV1Schema.parse(opened.result).run).toMatchObject({ id: runId, ownerAccountId: requesterAccountId });
      }
      const listed = await act('workflow.run.list', { sourceArtifactId: saved.definitionId, starter: 'current_account' });
      if (!listed.ok) throw new Error(`The requester could not list the saved Workflow's Runs (${listed.errorCode})`);
      expect(WorkflowRunListResultV1Schema.parse(listed.result).runs.map(run => run.id).sort()).toEqual([...runIds].sort());
    } finally {
      await ui.close();
    }
  } finally {
    restoreSheet();
  }
});
