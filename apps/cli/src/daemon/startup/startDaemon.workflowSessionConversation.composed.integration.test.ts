import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod/mini';
import { randomUUID } from 'node:crypto';
import axios from 'axios';
import { SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { admitDaemonForegroundAgentRuntime } from '@/daemon/controlClient';
import { createForegroundAdmissionError } from '@/cli/foregroundAdmissionFailure';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { startInstalledDaemonFixture } from '@/daemon/testkit/installedDaemon.composed.testkit';
import { createFirstConversationAgentFixture } from '@/daemon/testkit/firstConversationAgent.testkit';
import { WorkflowInvocationListResultV1Schema, WorkflowRunWaitResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { dispatchOriginalAccountAction } from '@/api/externalActionExecutionAuthorization';
import { createAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { APPROVAL_PROFILE_ARTIFACT_KIND_V1, ApprovalProfileArtifactV1Schema, buildApprovalProfileArtifactHeaderV1 } from '@happier-dev/protocol/actions/approvalProfileArtifactV1';
import { WorkflowTriggerAddRequestV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { API_TOKEN_FULL_GRANT_V1, type ApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { auth } from '../../../../server/sources/app/auth/auth';
import { plainPrivateLabel } from '../../../../server/sources/testkit/privateLabelFixture';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    // The installed daemon runs outside the worker's managed jobs slice, where it would start no Session.
    readFile: (...args: Parameters<typeof actual.readFile>) => args[0] === '/proc/self/cgroup'
      ? Promise.resolve('0::/\n')
      : actual.readFile(...args),
  };
});

// Both targets use the same installed daemon lifetime. Its process-wide
// plugin registry is terminal after shutdown, just as in the shipped process.
let f: Awaited<ReturnType<typeof startInstalledDaemonFixture>>;
let stopDaemon: (() => Promise<void>) | undefined;
beforeAll(async () => {
  f = await startInstalledDaemonFixture({ plugins: [createFirstConversationAgentFixture('WORKFLOW_FIRST_INPUT', { requesterNativeHome: true })],
    registerCleanup: cleanup => { stopDaemon = cleanup; } });
}, 120_000);
afterAll(async () => { await stopDaemon?.(); }, 120_000);

function machineWorkflowContext() {
  const project = { machineId: f.machineId, directory: f.directory };
  const target = { kind: 'machine' as const, machineId: f.machineId, project };
  return { surface: 'cli' as const, authority: 'present_user' as const, externalActionTarget: target };
}

async function workflowToken(accountId: string, ids: NonNullable<ApiTokenGrantV1['actions']>['ids'], actionPolicy?: ApiTokenGrantV1['actionPolicy']) {
  const tokenId = randomUUID();
  const issued = await auth.createApiToken({ accountId, tokenId, label: plainPrivateLabel('Workflow Machine Actions'),
    grant: { ...API_TOKEN_FULL_GRANT_V1, actions: { families: [], ids },
      targets: { sessions: [], machines: [f.machineId] }, ...(actionPolicy ? { actionPolicy } : {}) },
  });
  const executor = createCliActionExecutorFromCredentials({
    credentials: { token: issued.token, encryption: null, credentialProvenance: 'api_token' },
    externalActionClient: true, serverId: f.serverId, serverIdentityId: f.home.homeId, serverApiUrl: f.home.baseUrl,
  });
  return { executor, tokenId, token: issued.token };
}

it('runs the named Machine Actions of a scoped API token on its admitted Workflow', async () => {
  const tokenActions = (accountId: string) => workflowToken(accountId, [
    'workflow.run.start', 'workspace.files.search', 'machines.command.run', 'machines.list',
    'machines.presence.read', 'machines.detail',
  ]);
  const context = machineWorkflowContext();
  const search = { machineId: f.machineId, rootPath: f.directory, query: 'workflow-fixture' };
  await writeFile(join(f.directory, 'workflow-fixture.txt'), 'workflow-fixture');
  const command = { command: { kind: 'literal' as const, value: 'printf workflow-fixture > workflow-result.txt && printf workflow-fixture' } };
  const machineInput = { machineId: f.machineId, serverId: f.home.homeId };
  const machineStepInput = Object.fromEntries(Object.entries(machineInput).map(([field, value]) => [field, { kind: 'literal', value }]));
  const searchBlock = { kind: 'action', id: 'search', actionId: 'workspace.files.search', input: {
    machineId: { kind: 'literal', value: search.machineId }, rootPath: { kind: 'literal', value: search.rootPath },
    query: { kind: 'literal', value: search.query },
  } };
  const owner = f.createActionExecutor();
  const childId = randomUUID();
  const saved = await owner.execute('workflow.definition.create', { definitionId: childId,
    metadata: { title: 'Search child' }, definition: { version: 1, blocks: [{ ...searchBlock, id: 'child-search' }] },
  }, context);
  expect(saved, JSON.stringify(saved)).toMatchObject({ ok: true, result: { definitionId: childId } });
  const request = (runId: string) => ({ runId, executionTarget: { kind: 'detached_run' }, source: { kind: 'inline',
    definition: { version: 1, blocks: [
      searchBlock,
      { kind: 'workflow', id: 'child', workflowRef: childId, input: {} },
      { kind: 'action', id: 'command', actionId: 'machines.command.run', input: command },
      { kind: 'action', id: 'list', actionId: 'machines.list', input: {} },
      { kind: 'action', id: 'presence', actionId: 'machines.presence.read', input: machineStepInput },
      { kind: 'action', id: 'detail', actionId: 'machines.detail', input: machineStepInput },
    ] },
  } });
  const stranger = await f.home.createForeignAccount();
  const strangerRunId = randomUUID();
  const { executor: foreignToken } = await tokenActions(stranger.accountId);
  const refused = await foreignToken.execute('workflow.run.start', request(strangerRunId), context);
  expect(refused).toMatchObject({ ok: false });
  expect(await foreignToken.execute('machines.presence.read', machineInput, context)).toMatchObject({ ok: false });
  expect((await f.home.readWorkflowSessionEffects()).runs.some(run => run.id === strangerRunId)).toBe(false);

  const { executor: token } = await tokenActions(f.home.accountId);
  const runId = randomUUID();
  const started = await token.execute('workflow.run.start', request(runId), context);
  expect(started, JSON.stringify(started)).toMatchObject({ ok: true, result: { run: { id: runId, ownerAccountId: f.home.accountId } } });
  const details = await vi.waitFor(async () => {
    const listed = await owner.execute('workflow.run.invocations.list', { runId, includeContent: true }, { ...context, surface: 'rpc' });
    if (!listed.ok) throw new Error('Workflow invocation read refused');
    const entries = WorkflowInvocationListResultV1Schema.parse(listed.result).invocationDetails;
    const detail = entries?.find(entry => entry.progress.invocationPath.blockId === 'detail');
    expect(detail).toMatchObject({ index: { lifecycle: 'failed' }, progress: { reason: { code: 'machine_content_key_unavailable' } } });
    return entries;
  }, { timeout: 30_000 });
  expect(details?.filter(detail => detail.progress.execution?.kind === 'action').map(detail => detail.index.lifecycle))
    .toEqual(['completed', 'completed', 'completed', 'completed', 'completed', 'failed']);
  expect(JSON.stringify(details?.find(detail => detail.progress.invocationPath.blockId === 'child-search')?.progress.result)).toContain('workflow-fixture.txt');
  expect(JSON.stringify(details?.find(detail => detail.progress.invocationPath.blockId === 'search')?.progress.result)).toContain('workflow-fixture.txt');
  expect(JSON.stringify(details?.find(detail => detail.progress.invocationPath.blockId === 'command')?.progress.result)).toContain('workflow-fixture');
  for (const id of ['list', 'presence']) {
    expect(JSON.stringify(details?.find(detail => detail.progress.invocationPath.blockId === id)?.progress.result)).toContain(f.machineId);
  }
  for (const [actionId, input] of [['machines.list', {}], ['machines.presence.read', machineInput]] as const) {
    const direct = await token.execute(actionId, input, context);
    expect(direct, JSON.stringify({ actionId, direct })).toMatchObject({ ok: true });
  }
  // Compare the direct path without substituting a private Account projection.
  const directDetail = await token.execute('machines.detail', machineInput, context);
  expect(directDetail, JSON.stringify(directDetail)).toMatchObject({ ok: false });
  expect(await readFile(join(f.directory, 'workflow-result.txt'), 'utf8')).toBe('workflow-fixture');
}, 120_000);

it('explains an omitted token Action in the terminal and on the Workflow step', async () => {
  const context = machineWorkflowContext();
  const { executor } = await workflowToken(f.home.accountId, ['workflow.run.start']);
  const actionId = 'workspace.files.search';
  const input = { machineId: f.machineId, rootPath: f.directory, query: 'workflow-fixture' };
  const direct = await executor.execute(actionId, input, context);
  const runId = randomUUID();
  const start = await executor.execute('workflow.run.start', {
    runId, executionTarget: { kind: 'detached_run' }, source: { kind: 'inline', definition: { version: 1, blocks: [
      { kind: 'action', id: 'search', actionId,
        input: Object.fromEntries(Object.entries(input).map(([key, value]) => [key, { kind: 'literal', value }])) },
    ] } },
  }, context);
  expect(start, JSON.stringify(start)).toMatchObject({ ok: true });
  const owner = f.createActionExecutor();
  const settled = await owner.execute('workflow.run.wait', { runId, timeoutSeconds: 30 }, context);
  expect(settled).toMatchObject({ ok: true, result: { run: { state: 'failed' } } });
  const listed = await owner.execute('workflow.run.invocations.list', { runId, includeContent: true }, context);
  if (!listed.ok) throw new Error('Workflow invocation read refused');
  const step = WorkflowInvocationListResultV1Schema.parse(listed.result).invocationDetails
    ?.find(detail => detail.progress.invocationPath.blockId === 'search');
  const message = expect.stringMatching(/workspace\.files\.search.*create a token.*start as yourself/i);
  expect({ direct, step: step?.progress.reason }, JSON.stringify(direct)).toMatchObject({
    direct: { ok: false, errorCode: 'credential_scope_denied', error: message },
    step: { code: 'credential_scope_denied', message },
  });
}, 120_000);

it('reports a withdrawn API token when its owner answers a pending terminal Ask', async () => {
  const context = machineWorkflowContext();
  const { executor, tokenId } = await workflowToken(f.home.accountId, ['machines.command.run'], {
    'machines.command.run': { approvalRequiredSurfaces: ['api'] },
  });
  const reply = await executor.execute('machines.command.run', { command: 'printf workflow-fixture' }, context);
  expect(reply, JSON.stringify(reply)).toMatchObject({
    ok: true, result: { kind: 'approval_request_created', actionId: 'machines.command.run' },
  });
  if (!reply.ok) throw new Error('Token did not create an Ask');
  const { artifactId } = z.object({ artifactId: z.string() }).parse(reply.result);
  const terminal = createCliActionExecutorFromCredentials({
    credentials: f.installedCredentials, readCredentials: async () => f.installedCredentials, machineId: f.machineId,
    serverId: f.serverId, serverIdentityId: f.home.homeId, serverApiUrl: f.home.baseUrl,
  });
  const terminalContext = { surface: 'cli' as const, actionRequestId: randomUUID(), serverIdentityId: f.home.homeId };
  const pending = await terminal.execute('approval.request.get', { artifactId }, terminalContext);
  expect(pending, JSON.stringify(pending)).toMatchObject({ ok: true, result: { request: { status: 'open' } } });
  await auth.revokeApiToken({ accountId: f.home.accountId, tokenId });
  const allowed = await terminal.execute('approval.request.decide', { artifactId, decision: 'approve' }, terminalContext);
  expect(allowed, JSON.stringify(allowed)).toMatchObject({
    ok: false, errorCode: expect.stringMatching(/^(approval_stale|run_access_denied)$/),
    error: expect.stringMatching(/token.*no longer valid/i),
  });
}, 120_000);

it('reports the Home content-root refusal at the foreground CLI boundary', async () => {
  const post = axios.post;
  let birthRequests = 0;
  // Only the Home's Session-create response is substituted. Foreground transport,
  // Account admission, birth and the CLI's public error use their real owners.
  const homeBirth = vi.spyOn(axios, 'post').mockImplementation((url, body, config) => {
    if (url !== `${f.home.baseUrl}/v1/sessions`) return post(url, body, config);
    birthRequests += 1;
    return Promise.resolve({ status: 409, data: { error: SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } });
  });
  try {
    const result = await admitDaemonForegroundAgentRuntime({
      v: 1, attemptId: randomUUID(), sessionId: randomUUID(), sessionBirth: {}, foregroundPid: process.pid,
      directory: f.directory, agentId: 'acme.project-launch/agent',
      backendTarget: { kind: 'backend', backendId: 'acme.project-launch/agent' },
    });
    // The daemon confirms its own key to Home and asks once more; a Home that still refuses is reported.
    expect(birthRequests).toBe(2);
    expect(result).toMatchObject({ ok: false, error: { kind: 'launch_error', code: SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } });
    if (result.ok) throw new Error('Home refused Session creation');
    expect(createForegroundAdmissionError(result.error)).toMatchObject({ code: SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE });
    expect((await f.home.readWorkflowSessionEffects()).sessions).toEqual([]);
  } finally {
    homeBirth.mockRestore();
  }
}, 120_000);

it('merges daemon-applied native factory readiness with requester physical inventory', async () => {
  const inventory = await f.invoke(RPC_METHODS.CAPABILITIES_DETECT, { requests: [
    { id: 'cli.acme.project-launch/agent', params: { includeLoginStatus: true } },
    { id: 'cli.codex' },
  ] });
  expect(inventory, JSON.stringify(inventory)).toMatchObject({ results: {
    'cli.acme.project-launch/agent': { ok: true, data: { available: true, installed: true,
      // The fixture's Agent starts with a connected account, so it needs a sign-in.
      signIn: { required: true } } },
    'cli.codex': { ok: true, data: { available: expect.any(Boolean) } },
  } });
}, 120_000);

it.each(['session', 'detached_run'] as const)('completes an owner Workflow %s through the installed coordinator and first conversation, and lets only people with a share start their own', async target => {
  const before = await f.home.readWorkflowSessionEffects();
  const context = { surface: 'rpc' as const, authority: 'present_user' as const, serverId: f.serverId,
    externalActionTarget: { kind: 'machine' as const, machineId: f.machineId,
      project: { machineId: f.machineId, directory: f.directory } } };
  const request = (runId: string) => ({ runId, executionTarget: { kind: target }, source: { kind: 'inline' as const,
    definition: { version: 1 as const, inputs: [], defaults: {
      agentTarget: { kind: 'agent' as const, identity: { pluginId: 'acme.project-launch', localId: 'agent' } }, connectedServices: null,
      conversation: { kind: 'fresh' as const },
    }, blocks: [{ kind: 'step' as const, id: 'conversation',
      document: { text: 'WORKFLOW_FIRST_INPUT', references: [], attachments: [] }, input: [], result: { kind: 'text' as const } }] },
  } });
  const runId = randomUUID();
  const owner = f.createActionExecutor();
  const started = await owner.execute('workflow.run.start', request(runId), context);
  expect(started, JSON.stringify(started)).toMatchObject({ ok: true });
  // This is the public Workflow wait, not an injected coordinator or a
  // test-created child. Home pushes wake its installed automation worker.
  const settled = await owner.execute('workflow.run.wait', { runId, timeoutSeconds: 60 }, context);
  expect(settled).toMatchObject({ ok: true });
  if (!settled.ok) throw new Error('Workflow observation refused');
  expect(WorkflowRunWaitResultV1Schema.parse(settled.result)).toMatchObject({
    observation: 'terminal', run: { id: runId, state: 'succeeded' },
  });
  const listed = await owner.execute('workflow.run.invocations.list', { runId, includeContent: true }, context);
  expect(listed).toMatchObject({ ok: true });
  if (!listed.ok) throw new Error('Workflow persisted invocation read refused');
  const invocation = WorkflowInvocationListResultV1Schema.parse(listed.result).invocationDetails
    ?.find(detail => detail.progress.invocationPath.blockId === 'conversation');
  expect(invocation?.index.lifecycle).toBe('completed');
  expect(invocation?.progress).toMatchObject({
    input: { document: { text: 'WORKFLOW_FIRST_INPUT' } }, execution: { kind: target } });
  expect(JSON.stringify(invocation?.progress.result)).toContain('git version ');
  expect(JSON.stringify(invocation?.progress.result)).not.toContain('WORKFLOW_FIRST_INPUT');
  const effects = await f.home.readWorkflowSessionEffects();
  expect(effects.runs.filter(run => !before.runs.some(previous => previous.id === run.id)))
    .toEqual([expect.objectContaining({ id: runId, accountId: f.home.accountId, state: 'succeeded' })]);
  const sessions = effects.sessions.filter(session => !before.sessions.some(previous => previous.id === session.id));
  expect(sessions).toHaveLength(target === 'session' ? 1 : 0);
  expect(effects.pending).toEqual([]);
  const user = effects.messages.filter(message => sessions.some(session => session.id === message.sessionId) && message.messageRole === 'user');
  const assistant = effects.messages.filter(message => sessions.some(session => session.id === message.sessionId) && message.messageRole === 'agent');
  if (target === 'session') {
    expect(sessions[0]).toMatchObject({ pendingCount: 0, pendingBlockedCount: 0 });
    expect(user).toHaveLength(1);
    expect(user[0]?.content).toMatchObject({ t: 'plain', v: { content: { text: 'WORKFLOW_FIRST_INPUT' } } });
    expect(JSON.stringify(assistant)).toContain('git version ');
    expect(JSON.stringify(assistant)).not.toContain('WORKFLOW_FIRST_INPUT');
    const turns = effects.turns.filter(turn => turn.sessionId === sessions[0]?.id);
    expect(turns).toEqual([expect.objectContaining({ sessionId: sessions[0]?.id, status: 'completed' })]);
    expect(JSON.parse(turns[0]!.transcriptAnchorsJson!)).toMatchObject({
      startUserMessageSeq: user[0]?.seq, userMessageSeqs: [user[0]?.seq],
      finalAssistantMessageSeq: assistant.at(-1)?.seq,
    });
  }
  // On a computer `view` is the stored level of "Can use": both levels start their own work there, under their own Account.
  const ownerEffects = () => f.home.readWorkflowSessionEffects().then(({ runs, ...rest }) => ({ ...rest,
    runs: runs.filter(run => run.accountId === f.home.accountId) }));
  // The owner's Sessions, the previous case's included, finish their turns and write that they did after the answer.
  await vi.waitFor(async () => {
    const { pending, turns, messages } = await ownerEffects();
    expect(pending).toEqual([]);
    expect(turns.every(turn => turn.status === 'completed')).toBe(true);
    expect(messages.filter(message => message.messageRole === 'event' && JSON.stringify(message.content).includes('"type":"ready"')))
      .toHaveLength(turns.length);
  }, { timeout: 30_000, interval: 250 });
  const ownerBefore = await ownerEffects();
  for (const accessLevel of ['view', 'admin'] as const) {
    const member = await f.home.createMachineMember(accessLevel);
    const memberRunId = randomUUID();
    const memberActions = f.createActionExecutor(member);
    const memberStarted = await memberActions.execute('workflow.run.start', request(memberRunId), context);
    expect(memberStarted, `${accessLevel}: ${JSON.stringify(memberStarted)}`)
      .toMatchObject({ ok: true, result: { run: { id: memberRunId, ownerAccountId: member.accountId } } });
    const memberSettled = await memberActions.execute('workflow.run.wait', { runId: memberRunId, timeoutSeconds: 60 }, context);
    expect(memberSettled, `${accessLevel}: ${JSON.stringify(memberSettled)}`)
      .toMatchObject({ ok: true, result: { observation: 'terminal', run: { id: memberRunId, state: 'succeeded' } } });
    expect(await ownerEffects()).toEqual(ownerBefore);
  }
  const stranger = await f.home.createForeignAccount();
  const strangerRunId = randomUUID();
  const refused = await f.createActionExecutor(stranger).execute('workflow.run.start', request(strangerRunId), context);
  const missing = await f.createActionExecutor(stranger).execute('workflow.run.start', request(randomUUID()),
    { ...context, externalActionTarget: { kind: 'machine', machineId: 'no-such-machine', project: { machineId: 'no-such-machine', directory: f.directory } } });
  // The same answer as for a computer that doesn't exist, so nobody learns that it does.
  expect(refused).toEqual(missing);
  expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, errorCode: 'access_denied', effectAttempted: false });
  expect((await f.home.readWorkflowSessionEffects()).runs.some(run => run.id === strangerRunId)).toBe(false);
  if (target === 'session') {
    // Observe only the HTTP boundary in the actual daemon process. The real
    // Action ingress, feature owner, capability publication and input path run.
    const originalFetch = globalThis.fetch;
    let featureRequests = 0;
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const pathname = new URL(url).pathname;
      if (pathname === '/v1/features' || pathname === '/v1/features/authenticated') featureRequests += 1;
      return originalFetch(input, init);
    });
    try {
      const sessionId = sessions[0]!.id;
      const sent = await dispatchOriginalAccountAction({
        actionId: 'session.message.send',
        input: { sessionId, message: 'WORKFLOW_FIRST_INPUT', localId: randomUUID() },
        requestId: randomUUID(), target: { kind: 'session', sessionId },
        credentials: f.ownerCredentials, serverHttpBaseUrl: f.home.baseUrl,
        serverIdentityId: f.home.homeId, authority: 'present_user',
        invocation: { caller: { kind: 'host' }, surface: 'cli', authority: 'present_user' },
      });
      expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true, result: { status: 'accepted' } });
      // A warm send consumes the daemon's existing snapshot; it must not
      // refetch features and wait for Machine advertisement reconciliation.
      expect(featureRequests).toBe(0);
    } finally {
      fetch.mockRestore();
    }
  }
}, 120_000);

it.each([true, false])('applies the saved Trigger policy at installed Session birth (enabled: %s)', async enabled => {
  const requester = await f.home.createMachineMember('admin', 'terminal');
  expect(requester.accountId).not.toBe(f.home.accountId);
  const credentials = { token: requester.token, encryption: null };
  const profile = ApprovalProfileArtifactV1Schema.parse({ kind: APPROVAL_PROFILE_ARTIFACT_KIND_V1, profile: {
    name: `Installed Trigger birth ${enabled ? 'allowed' : 'denied'}`,
    actions: { [SESSION_SPAWN_NEW_ACTION_ID_V1]: { enabled } },
    ...(enabled ? { approvalWaivedSurfaces: { [SESSION_SPAWN_NEW_ACTION_ID_V1]: ['agent'] } } : {}),
  } });
  const artifact = await runWithServerHttpBaseUrl(f.home.baseUrl, () => createAccountArtifactStore({
    credentials, getAccountEncryptionMode: async () => 'plain',
  }).create({ header: buildApprovalProfileArtifactHeaderV1(profile), body: JSON.stringify(profile) }));

  const enrollment = WorkflowTriggerAddRequestV1Schema.parse({
    target: { kind: 'inline', definition: { version: 1, inputs: [], defaults: {
      agentTarget: { kind: 'agent', identity: { pluginId: 'acme.project-launch', localId: 'agent' } },
      conversation: { kind: 'fresh' }, connectedServices: null,
    }, blocks: [{ kind: 'step', id: 'classification', result: { kind: 'text' }, input: [],
      document: { text: 'WORKFLOW_FIRST_INPUT', references: [], attachments: [] } }] } },
    project: { machineId: f.machineId, directory: f.directory },
    executionTarget: { kind: 'session' },
    trigger: { kind: 'schedule', enabled: true,
      schedule: { kind: 'cron', scheduleExpr: '0 0 1 1 *', everyMs: null, timezone: 'UTC' } },
  });
  const before = await f.home.readWorkflowSessionEffects(requester.accountId);
  const homeDirectory = await mkdtemp(join(f.homeDirectory, 'trigger-requester-'));
  const child = fork(fileURLToPath(new URL('../testkit/installedWorkflowTriggerRequester.child.ts', import.meta.url)), {
    execArgv: ['--conditions=happier-source', '--import',
      new URL('../../../../../packages/cli-common/registerSourceRuntime.mjs', import.meta.url).href],
    env: { ...process.env, HAPPIER_HOME_DIR: homeDirectory },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  onTestFinished(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const completed = once(child, 'exit');
      child.kill();
      await completed;
    }
  });
  const exited = once(child, 'exit');
  const resultPromise = Promise.race([
    once(child, 'message').then(([result]) => result as unknown),
    exited.then(([code]) => { throw new Error(`Requester CLI ended without a result (${code})`); }),
  ]);
  child.send({ token: credentials.token, serverId: f.serverId, homeId: f.home.homeId, baseUrl: f.home.baseUrl,
    artifactId: artifact.artifactId, enrollment });
  const result = await resultPromise;
  const failure = z.object({ stage: z.string(), errorCode: z.string(), phase: z.optional(z.string()) }).safeParse(result);
  expect(failure.success, failure.success ? JSON.stringify(failure.data) : undefined).toBe(false);
  const { runId, savedContext, settled, listed } = z.object({
    runId: z.string(), savedContext: z.unknown(), settled: WorkflowRunWaitResultV1Schema,
    listed: WorkflowInvocationListResultV1Schema,
  }).parse(result);
  expect(savedContext).toMatchObject({ approvalProfileId: artifact.artifactId, approvalProfileChosen: true });
  const invocation = listed.invocationDetails?.find(detail => detail.progress.invocationPath.blockId === 'classification');
  const effects = await f.home.readWorkflowSessionEffects(requester.accountId);
  expect(effects.runs.find(run => run.id === runId)).toMatchObject({ accountId: requester.accountId });
  const newSessions = effects.sessions.filter(session => !before.sessions.some(previous => previous.id === session.id));
  if (enabled) {
    expect(newSessions).toHaveLength(1);
    const turns = effects.turns.filter(turn => newSessions.some(session => session.id === turn.sessionId));
    const issueFacts = z.object({ code: z.string(), source: z.string(), failureCause: z.optional(z.object({
      phase: z.string(), failureReason: z.string(),
      actionCause: z.optional(z.object({ phase: z.string(), errorCode: z.nullable(z.string()) })),
    })) });
    const diagnostic = turns.map(turn => {
      const issue = issueFacts.safeParse(turn.lastRuntimeIssueJson ? JSON.parse(turn.lastRuntimeIssueJson) : null);
      return { status: turn.status, issue: issue.success ? issue.data : undefined };
    });
    expect(settled, JSON.stringify({
      reason: invocation?.progress.reason?.code, phase: invocation?.progress.reason?.failureCause?.phase, turns: diagnostic,
    })).toMatchObject({ observation: 'terminal', run: { id: runId, state: 'succeeded' } });
    expect(invocation?.index.lifecycle).toBe('completed');
    expect(turns).toEqual([expect.objectContaining({ status: 'completed' })]);
  } else {
    expect(settled).toMatchObject({ observation: 'needs_attention', run: { id: runId, state: 'failed' } });
    expect(invocation?.progress.reason).toMatchObject({ code: 'action_disabled', failureCause: {
      phase: 'action.policy', errorCode: 'action_disabled', nativeErrorReason: 'disabled_by_settings',
    } });
    expect(newSessions).toEqual([]);
  }
}, 120_000);
