import { describe, expect, it } from 'vitest';
import { createActionExecutor, type ActionExecutorContext } from './actionExecutor.js';
import { ActionsSettingsV1Schema } from './actionSettings.js';
import { SessionInputAdmissionResultV1Schema } from '../sessions/messages/sessionInputAdmission.js';
import { buildBackendTargetKeyV2 } from '../backends/targets/backendTargetRefV2.js';
import { createInMemoryReviewRecordPortV1 } from '../reviews/reviewArtifactV1.testkit.js';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeV1Schema } from './externalActionApi.js';
import { computeExternalActionRequestEnvelopeDigestV1 } from './externalActionExecutionAuthorization.js';
import { readAgentMachineDriveActionV1 } from './agentStartActions.js';
import { OTHER_PERSON_MACHINE_REACH_ERROR_V1 } from './actionRequestAttributionV1.js';
import { AiLaunchProfileV1Schema } from '../profiles/read.js';
import type { MachineReachV1 } from '../account/settings/sessionAgentSpawnPolicyV1.js';
import { ApprovalRequestV2Schema, type ApprovalRequestV2 } from '../approvals/approvalRequestV1.js';
import { decideApprovalRequestTransition } from '../approvals/approvalRequestTransition.js';
import { SESSION_PRESET_BODY_VERSION } from '../profiles/v2/schema.js';
import { SessionSetupBodyV1Schema } from '../sessions/creation/sessionSetupBodyV1.js';
import { roleInstructionsFromTextV1 } from '../prompts/roles/roleInstructionsV1.js';
import { BUILT_IN_ROLES_V1 } from '../prompts/roles/builtInRolesV1.js';
import { ExecutionRunStartRequestSchema } from '../execution/runs/startRequest.js';
import type { ResolvedRoleV1 } from '../prompts/roles/rolesV1.js';

const source = 'c123456789012345678901234';
const target = 'c123456789012345678901235';
const targetKey = 'agent:happier.agent.codex/codex';
const workflowStart = { runId: '11111111-1111-4111-8111-111111111111', source: { kind: 'saved' as const, definitionId: 'definition',
  revision: { headerVersion: 1, bodyVersion: 1 } } };
const startHere = { executionTarget: { serverId: 'home', machineId: 'own' }, directory: { kind: 'path' as const, path: '/workspace' },
  agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } };
const caller = { kind: 'session' as const, sessionId: source, starterDepth: 0, turnDepth: 0 };
const agent: ActionExecutorContext = {
  surface: 'agent', authority: 'account_automation', actionCaller: caller, defaultSessionId: source,
  callerPermissionMode: 'read_only', causalPermissionAuthority: {
    kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only',
  },
  sessionInputSource: { sourceSessionId: source, sourceTurnId: 'turn', via: 'action' },
  actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
    'session.message.send': ['agent'], 'session.handoff': ['agent'], 'execution.run.start': ['agent'],
    'subagents.delegate.start': ['agent'], 'subagents.plan.start': ['agent'], 'voice_agent.start': ['agent'], 'review.start': ['agent'],
    'execution.run.ensure': ['agent'], 'execution.run.send': ['agent'], 'session.permission.respond': ['agent'],
    'session.user_action.answer': ['agent'],
  } }),
  agentStartContext: { caller, baseline: { machineId: 'own', directory: '/workspace' },
    ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'read-only' },
};
const cases = [
  { actionId: 'session.message.send' as const, input: { sessionId: target, message: 'Continue the work' } },
  { actionId: 'session.handoff' as const, input: { sessionId: source, targetMachineId: 'other', workspaceAction: { kind: 'none' } } },
  { actionId: 'execution.run.start' as const, input: { sessionId: target, intent: 'delegate',
    backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, instructions: 'Do the work', permissionMode: 'read_only',
    retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response' } },
  { actionId: 'subagents.delegate.start' as const, input: { sessionId: target, backendTargetKeys: [targetKey], instructions: 'Do the work' } },
  { actionId: 'subagents.plan.start' as const, input: { sessionId: target, backendTargetKeys: [targetKey], instructions: 'Plan the work' } },
  { actionId: 'voice_agent.start' as const, input: { sessionId: target, backendTargetKeys: [targetKey], instructions: 'Discuss the work' } },
  { actionId: 'review.start' as const, input: { sessionId: target, scope: 'repository', instructions: 'Review the work',
    reviewers: [{ kind: 'engine', engineId: targetKey }] } },
  // Existing work driven on the Session's Machine: resuming a Run or answering what it waits on.
  { actionId: 'execution.run.ensure' as const, input: { sessionId: target, runId: 'run', resume: true } },
  { actionId: 'execution.run.send' as const, input: { sessionId: target, runId: 'run', message: 'Continue', resume: true } },
  { actionId: 'session.permission.respond' as const, input: { sessionId: target, requestId: 'request', decision: 'allow' } },
  { actionId: 'session.user_action.answer' as const, input: { sessionId: target, requestId: 'request',
    answers: [{ question: 'Continue?', values: ['Yes'] }] } },
];
// Agent Session callers may drive only their own Session's Runs and requests (current-Session
// scope); an admitted Workflow Run may drive any Session in its scope, including on another Machine.
const drives = new Set<string>(['session.message.send', 'session.handoff']);
const existingWorkDrives = new Set<string>([...drives, 'execution.run.ensure', 'execution.run.send',
  'session.permission.respond', 'session.user_action.answer']);

function agentContext(actionId: typeof cases[number]['actionId']): ActionExecutorContext {
  if (drives.has(actionId)) return agent;
  // An admitted originless Workflow Run may target another accessible Session.
  // Its executing Machine remains the caller baseline for the reach decision.
  return { ...agent, defaultSessionId: target, actionCaller: { kind: 'workflowRun', runId: 'workflow', authorization: {
    principal: { kind: 'host' }, admittedPermissionCeiling: 'read-only',
  } }, agentStartContext: { ...agent.agentStartContext!, caller: {
    kind: 'originless', runId: 'workflow', runDepth: 0, runOriginSessionId: source,
  } } };
}

function refusalDetails(actionId: typeof cases[number]['actionId']) {
  const refusal = { code: 'machine_reach_denied', machineId: 'other' };
  return actionId === 'execution.run.start' ? { agentStartRefusal: refusal } : refusal;
}

function fixture(machineId: string, machinesBySessionId: Readonly<Record<string, string>> = {}) {
  const effects: string[] = [];
  const placementReads: string[] = [];
  const reviews = createInMemoryReviewRecordPortV1();
  const executor = createActionExecutor({
    // Session metadata reads and Machine execution are the real process boundaries.
    resolveSessionReference: async ({ sessionId, context }) => ({ kind: 'unique', address: { serverId: context.serverId ?? 'home', sessionId: sessionId! } }),
    sessionStatusGet: async ({ sessionId, includeAcceptedWorkspace }) => {
      // Review dispatch separately requests its accepted workspace; count admission placement reads.
      if (!includeAcceptedWorkspace) placementReads.push(sessionId);
      if (sessionId !== source && sessionId !== target) return { ok: false, errorCode: 'session_not_found', error: 'session_not_found' };
      return { session: { id: sessionId, machineId: machinesBySessionId[sessionId] ?? machineId, createdAt: 1, updatedAt: 1,
        active: true, activeAt: 1, encryption: null, path: '/workspace' } };
    },
    sessionSendMessage: async () => { effects.push('send'); return SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId: 'sent' }); },
    sessionHandoffStart: async () => { effects.push('handoff'); return { handoffId: 'moved', status: {
      handoffId: 'moved', status: 'completed', phase: 'finalizing', recoveryActions: [],
    }, workspace: { kind: 'none' } }; },
    executionRunStart: async () => { effects.push('run'); return { runId: 'run', callId: 'call', sidechainId: 'call' }; },
    executionRunCheckProtocolV2: async () => ({ ok: true, exactMachineId: machineId }),
    executionRunEnsure: async () => { effects.push('ensure'); return { ok: true, runId: 'run', status: 'running' }; },
    detachedExecutionRunSend: async () => { effects.push('run-send'); return { ok: true }; },
    sessionPermissionRespond: async () => { effects.push('permission'); return { ok: true }; },
    sessionUserActionAnswer: async () => { effects.push('answer'); return { ok: true }; },
    reviewEnginesList: async () => ({ items: [{ targetKey, label: 'Codex' }] }),
    reviewRecords: () => reviews,
  });
  return { executor, effects, placementReads };
}

describe('Machine reach through existing Session Action targets', () => {
  it('limits tool dispatch to an allowed Machine', async () => {
    const effects: string[] = [];
    const executor = createActionExecutor({
      // The tool process is outside the executor. Record whether it receives work.
      sessionToolsCall: async () => {
        effects.push('tool');
        return { ok: true, result: null };
      },
    });
    const input = { source: 'fixture', tool: 'noop' };
    const context: ActionExecutorContext = { ...agent, machineDriveReach: { kind: 'own_machine' } };

    const local = await executor.execute('tools.call', input, {
      ...context, externalActionTarget: { kind: 'machine', machineId: 'own' },
    });
    expect(local).toEqual({ ok: true, result: { ok: true, result: null } });

    const remote = await executor.execute('tools.call', input, {
      ...context, externalActionTarget: { kind: 'machine', machineId: 'other' },
    });
    expect(remote).toMatchObject({ ok: false, errorCode: 'machine_reach_denied' });
    expect(effects).toEqual(['tool']);
  });

  it('keeps another person\u2019s turn on the Session\u2019s computer while the owner\u2019s own turn may use every computer', async () => {
    const reached: string[] = [];
    const executor = createActionExecutor({
      // The terminal on the computer is outside the executor. Record which computer receives the text.
      machineTerminalAction: async ({ input }) => {
        if ('machineId' in input && input.machineId) reached.push(input.machineId);
        return { ok: false, errorCode: 'reached', error: 'reached' };
      },
    });
    const write = (accountId: string, machineId: string) => executor.execute('machines.terminal.write',
      { machineId, serverId: 'home', terminalId: 'terminal', event: { t: 'text', text: 'pwd' } }, {
        surface: 'agent', authority: 'account_automation', serverId: 'home', runtimeAccountId: 'owner', actionCaller: caller,
        defaultSessionId: source, defaultSessionMachineId: 'own', machineDriveReach: { kind: 'any' },
        actionRequestAttributionV1: { requestRef: 'message', requester: { serverId: 'home', accountId },
          persona: { serverId: 'home', sessionId: source }, origin: null },
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.terminal.write': ['agent'] } }),
      });

    expect(await write('guest', 'other')).toMatchObject({ ok: false, errorCode: 'machine_reach_denied' });
    // On the Session's own computer the usual question comes next, without any further fact about the Session.
    expect(await write('guest', 'own')).toMatchObject({ ok: false, errorCode: 'present_user_required' });
    expect(reached).toEqual([]);
    await write('owner', 'other');
    expect(reached).toEqual(['other']);
  });

  it('files no Ask for another person\u2019s request on another computer', async () => {
    const asked: string[] = [];
    const executor = createActionExecutor({
      approvalsCreate: async ({ request }) => { asked.push(request.actionId); return { artifactId: 'ask' }; },
    });
    const ask = (accountId: string, machineId: string) => executor.execute('approval.request.create', {
      actionId: 'machines.terminal.write', summary: 'Type', createdBy: { surface: 'agent' },
      actionArgs: { machineId, serverId: 'home', terminalId: 'terminal', event: { t: 'text', text: 'pwd' } } }, {
      surface: 'agent', authority: 'account_automation', serverId: 'home', runtimeAccountId: 'owner', actionCaller: caller,
      defaultSessionId: source, defaultSessionMachineId: 'own', machineDriveReach: { kind: 'any' },
      actionRequestAttributionV1: { requestRef: 'message', requester: { serverId: 'home', accountId },
        persona: { serverId: 'home', sessionId: source }, origin: null },
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }),
    });

    const refused = await ask('guest', 'other');
    expect(refused).toMatchObject({ ok: false, errorCode: 'machine_reach_denied', error: OTHER_PERSON_MACHINE_REACH_ERROR_V1 });
    // Only the person it was made for could decide such an Ask, so the text names no approval by the owner.
    expect(OTHER_PERSON_MACHINE_REACH_ERROR_V1).not.toMatch(/approve/);
    expect(asked).toEqual([]);
    for (const other of [await ask('guest', 'own'), await ask('owner', 'other')]) expect(other).not.toMatchObject({ errorCode: 'machine_reach_denied' });
  });

  it.each([
    { names: 'a managed Machine', actionId: 'machines.managed.exec', input: { homeId: 'home', managedId: 'managed', argv: ['id'] } },
    { names: 'an Environment', actionId: 'deployments.deploy', input: { serverId: 'home', environmentId: 'environment',
      targetLinkId: 'target', sha: 'a'.repeat(40), requestKey: 'deploy' } },
    { names: 'the Run\u2019s own computer', actionId: 'workflow.run.start', input: workflowStart, project: { machineId: 'other', directory: '/repo' } },
    { names: 'a preset that makes one', actionId: 'workflow.run.start', input: workflowStart,
      project: { machineId: 'own', directory: '/repo', sessionPlacement: { kind: 'preset' as const, homeId: 'home', presetId: 'preset' } } },
    { names: 'a folder there', actionId: 'projects.worktree.ports.reassign', input: {
      workspace: { serverId: 'home', machineId: 'other', workspaceId: 'workspace', rootPath: '/repo' } } },
    { names: 'a folder on a managed Machine', actionId: 'workspace.files.exec', input: { command: 'ls', rootPath: '/repo', machineId: 'own', workspace: {
      v: 2, kind: 'managed', serverId: 'home', workspaceId: 'workspace', managedId: 'managed', rootPath: '/repo',
      controller: { machineId: 'own', installationId: 'installation' } } } },
    { names: 'files to read there', actionId: 'workspace.files.search', input: { machineId: 'other', rootPath: '/repo', query: 'lantern' } },
    { names: 'files to read on a managed Machine', actionId: 'workspace.files.search', input: { machineId: 'own', rootPath: '/repo', query: 'lantern', workspace: {
      v: 2, kind: 'managed', serverId: 'home', workspaceId: 'workspace', managedId: 'managed', rootPath: '/repo',
      controller: { machineId: 'own', installationId: 'installation' } } } },
    { names: 'the services running there', actionId: 'machines.services.list', input: { serverId: 'home', machineId: 'other' } },
    { names: 'a recording to stop there', actionId: 'computer.recording.stop', input: { machineId: 'other', recordingId: 'recording', sourceId: 'source' } },
    { names: 'several Environments a plugin reads', actionId: 'action.invoke', input: {
      action: { pluginId: 'happier.telemetry', localId: 'capture/metrics/read' }, input: { serverId: 'home', environmentIds: ['environment'] } } },
    { names: 'a managed Machine to start the Agent in', actionId: 'session.spawn_new', input: { ...startHere,
      managedTargetPlacement: { managedId: 'managed', workspaceRoot: '/repo' } } },
    { names: 'the files a start takes along', actionId: 'session.spawn_new', input: { ...startHere,
      sessionPlacement: { kind: 'machine', target: startHere.executionTarget, projectFilesSource: {
        target: { serverId: 'home', machineId: 'other' }, directory: '/repo' } } } },
  ] as const)('keeps another person\u2019s turn off another computer named by $names', async ({ actionId, input, ...named }) => {
    const executor = createActionExecutor({});
    const run = async (accountId: string, decidingAccountId?: string, stepReach?: MachineReachV1) => await executor.execute(actionId, input, {
      surface: 'agent', authority: 'account_automation', serverId: 'home', runtimeAccountId: 'owner',
      actionCaller: stepReach ? { kind: 'workflowRun', runId: workflowStart.runId, authorization: {
        principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } } : caller,
      callerPermissionMode: 'default', defaultSessionId: source, defaultSessionMachineId: 'own', machineDriveReach: stepReach ?? { kind: 'any' },
      ...(stepReach ? { machineDriveReachCallerMachineId: 'own', executionRunWorkflowRunId: workflowStart.runId, agentStartWorkDepth: 1 } : {}),
      agentStartContext: agent.agentStartContext,
      actionRequestAttributionV1: { requestRef: 'message', requester: { serverId: 'home', accountId },
        persona: { serverId: 'home', sessionId: source }, origin: null },
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }),
      ...('project' in named ? { externalActionTarget: { kind: 'machine', machineId: named.project.machineId, project: named.project } } : {}),
      ...(decidingAccountId ? { presentUserApproval: { actionId, requestId: 'approval', inputDigest: 'verified', decidingAccountId } } : {}),
    }).then(result => result.ok ? 'ok' : result.errorCode, error => String(error));

    expect(await run('guest')).toBe('machine_reach_denied');
    // Their own yes doesn't open it, and the owner is never asked.
    expect(await run('guest', 'guest')).toBe('machine_reach_denied');
    expect(await run('owner')).not.toBe('machine_reach_denied');
    // A step goes as far as its Run was admitted for: the owner's saved Workflow further than another person's.
    if ('project' in named) return;
    expect(await run('guest', undefined, { kind: 'any' })).not.toBe('machine_reach_denied');
    expect(await run('guest', undefined, { kind: 'own_machine' })).toBe('machine_reach_denied');
  });

  it('lets another person\u2019s turn read where its Session works, also in a managed Machine\u2019s folder', async () => {
    const searched: string[] = [];
    // The files are outside the executor.
    const executor = createActionExecutor({ workspaceFilesSearch: async ({ query }) => {
      searched.push(query);
      return { ok: false, errorCode: 'reached', error: 'reached' };
    } });
    const search = (query: string, workspace: object, context: Partial<ActionExecutorContext> = {}) => executor.execute('workspace.files.search',
      { machineId: 'own', rootPath: '/repo', query, ...workspace }, {
        surface: 'agent', authority: 'account_automation', serverId: 'home', runtimeAccountId: 'owner', actionCaller: caller,
        callerPermissionMode: 'default', defaultSessionId: source, defaultSessionMachineId: 'own',
        actionRequestAttributionV1: { requestRef: 'message', requester: { serverId: 'home', accountId: 'guest' },
          persona: { serverId: 'home', sessionId: source }, origin: null },
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }), ...context });
    const managed = { workspace: { v: 2, kind: 'managed', serverId: 'home', workspaceId: 'workspace', managedId: 'managed', rootPath: '/repo',
      controller: { machineId: 'own', installationId: 'installation' } } };
    await search('own folder', {});
    await search('managed folder', managed, { defaultSessionManagedId: 'managed' });
    await search('another managed folder', managed, { defaultSessionManagedId: 'different' });
    expect(searched).toEqual(['own folder', 'managed folder']);
  });

  it('lets another person\u2019s turn show rows that carry a computer\u2019s id', async () => {
    const shown: unknown[] = [];
    // The Board's store is outside the executor.
    const executor = createActionExecutor({ sessionBoardAction: async ({ input }) => {
      shown.push(input);
      return { ok: false, errorCode: 'session_board_forbidden', error: 'session_board_forbidden' };
    } });
    await executor.execute('session.board.item.upsert', { sessionId: source, itemId: 'errors', expectedItemRevision: null,
      item: { v: 1, destination: 'transcript', title: 'Errors', frame: 'card', height: { mode: 'auto', fallback: 'regular' },
        source: { kind: 'declarative', document: { version: 1, root: { kind: 'table', label: 'Errors',
          data: { kind: 'value', value: [{ environmentId: 'staging', machineId: 'other', errors: 3 }] }, rows: [],
          columns: [{ label: 'Errors', field: { path: ['errors'], type: 'number' } }] } } } } }, {
      surface: 'agent', authority: 'account_automation', serverId: 'home', runtimeAccountId: 'owner', actionCaller: caller,
      callerPermissionMode: 'default', defaultSessionId: source, defaultSessionMachineId: 'own',
      actionRequestAttributionV1: { requestRef: 'message', requester: { serverId: 'home', accountId: 'guest' },
        persona: { serverId: 'home', sessionId: source }, origin: null },
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }) }).then(result => expect(result).toMatchObject({ errorCode: 'session_board_forbidden' }));
    expect(shown).toHaveLength(1);
  });

  it('refuses from the Home rule even if the encrypted setting says Any', async () => {
    const { executor, effects } = fixture('other');
    const rule = { kind: 'own_machine' as const };
    const result = await executor.execute('session.message.send', { sessionId: target, message: 'Continue' }, {
      ...agent, machineDriveReach: rule, sessionAgentSpawnPolicyV1: { machineReach: { kind: 'any' } },
    });
    expect(result).toMatchObject({ ok: false, errorCode: 'machine_reach_denied', details: { rule } });
    expect(effects).toEqual([]);
  });

  it('does not refuse from an encrypted reach setting when the Home rule says Any', async () => {
    const { executor, effects } = fixture('other');
    const result = await executor.execute('session.message.send', { sessionId: target, message: 'Continue' }, {
      ...agent, machineDriveReach: { kind: 'any' },
      sessionAgentSpawnPolicyV1: { machineReachByMachineId: { own: { kind: 'own_machine' } } },
    });
    expect(result).toMatchObject({ ok: true });
    expect(effects).toEqual(['send']);
  });

  it.each([false, true])('resolves each admitted review-round Session reviewer on its own Machine (attached witness: %s)', async attachedWitness => {
    const { executor, effects, placementReads } = fixture('own', { [target]: 'other' });
    const context = agentContext('review.start');
    const result = await executor.execute('review.start', {
      scope: 'repository', instructions: 'Review the work',
      reviewRound: { reviewId: 'review', roundOrdinal: 1 },
      reviewers: [
        { kind: 'session', session: { serverId: 'home', sessionId: source } },
        { kind: 'session', session: { serverId: 'home', sessionId: target } },
      ],
    }, { ...context, defaultSessionId: source,
      agentStartContext: { ...context.agentStartContext!, ledSubtreeSessionIds: [target] },
      machineDriveReach: { kind: 'own_machine' },
      ...(attachedWitness ? { expectedSessionMachineId: 'own' } : {}),
    });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: 'machine_reach_denied' });
    expect(placementReads).toContain(target);
    expect(effects).toEqual([]);
  });

  it('admits selector sends per resolved Session instead of coercing the selector to an id', async () => {
    const { executor, effects, placementReads } = fixture('other');
    const result = await executor.execute('session.message.send', {
      sessionId: { selector: 'sessions', addresses: [{ serverId: 'home', sessionId: target }] }, message: 'Continue',
    }, { ...agent, serverId: 'home', machineDriveReach: { kind: 'own_machine' } });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { kind: 'fanout', results: [
      { target: { sessionId: target }, result: { ok: false, errorCode: 'machine_reach_denied' } },
    ] } });
    expect(placementReads).not.toContain('[object Object]');
    expect(effects).toEqual([]);
  });

  it('admits a Run on its own Session Machine without requiring a Session status route', async () => {
    const startedOn: (string | null | undefined)[] = [];
    const executor = createActionExecutor({
      executionRunStart: async (_sessionId, _input, options) => {
        startedOn.push(options?.targetMachineId);
        return { runId: 'run', callId: 'call', sidechainId: 'call' };
      },
    });
    const item = cases.find(item => item.actionId === 'execution.run.start')!;
    const input = { ...item.input, sessionId: source };
    const context: ActionExecutorContext = {
      ...agent, machineDriveReach: { kind: 'own_machine' },
    };

    const ownSession = await executor.execute(item.actionId, input, context);
    expect(ownSession, JSON.stringify(ownSession)).toMatchObject({ ok: true });
    const movedSession = await executor.execute(item.actionId, input, { ...context, expectedSessionMachineId: 'other' });
    expect(movedSession).toMatchObject({ ok: false, errorCode: 'machine_reach_denied', details: refusalDetails(item.actionId) });
    expect(startedOn).toEqual(['own']);
  });

  it("tells an Agent why a Run can't start in a Session shared with its person", async () => {
    const effects: string[] = [];
    const start = async (share: { accessLevel: string; canApprovePermissions: boolean } | null) => await createActionExecutor({
      resolveSessionReference: async ({ sessionId, context }) => ({ kind: 'unique', address: { serverId: context.serverId ?? 'home', sessionId: sessionId! } }),
      // Home keeps a Session's Machine with its owner, so a recipient reads the share and no placement.
      sessionStatusGet: async ({ sessionId }) => ({ session: { id: sessionId, createdAt: 1, updatedAt: 1,
        active: true, activeAt: 1, encryption: null, share } }),
      executionRunStart: async () => { effects.push('run'); return { runId: 'run', callId: 'call', sidechainId: 'call' }; },
    }).execute('execution.run.start', cases.find(item => item.actionId === 'execution.run.start')!.input, agent);

    expect(await start({ accessLevel: 'edit', canApprovePermissions: false })).toMatchObject({ ok: false,
      errorCode: 'execution_run_not_allowed', details: { executionRunStart: { runCreation: 'noRunCreated' } } });
    // The person's own Session without a readable Machine is a different problem and keeps its answer.
    expect(await start(null)).toMatchObject({ ok: false, errorCode: 'unavailable' });
    expect(effects).toEqual([]);
  });

  it.each([
    ['execution.run.start', 'default'],
    ['execution.run.start', 'agent'],
    ['execution.run.start', 'full'],
    ['subagents.delegate.start', 'default'],
    ['subagents.delegate.start', 'agent'],
    ['subagents.delegate.start', 'full'],
  ] as const)(
    'starts only the selected Crew Run row through %s with %s Setup', async (actionId, setupKind) => {
      const customSetup = setupKind === 'full';
      const starts: unknown[] = [];
      const consumer = { pluginId: 'happier.agent.claude', localId: 'claude' } as const;
      const purpose = { consumer, purpose: 'auth' };
      const service = { pluginId: 'test.accounts', localId: 'auth' };
      const chosenProfile = { service, accountId: 'requester-only' };
      const executor = createActionExecutor({
        readCrewRunSetupConnectedServiceFacts: async ({ context, agentTarget }) => {
          expect(context.actionCaller).toMatchObject({ kind: 'session', sessionId: source });
          expect(agentTarget.identity).toEqual(consumer);
          return { purposes: [{ purpose, service, teamResource: null, target: null }] };
        },
        executionRunCheckProtocolV2: async () => ({ ok: true }),
        executionRunStart: async (sessionId, request, options) => {
          starts.push({ sessionId, request, options });
          return { runId: 'crew-run', callId: 'crew-call', sidechainId: 'crew-call' };
        },
      });
      const { agentStartContext } = agent;
      if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
      const crewTarget = 'agent:happier.agent.claude/claude';
      const setup = setupKind === 'agent' ? { kind: 'custom' as const,
        setup: SessionSetupBodyV1Schema.parse({ preferredAgentTargetKey: crewTarget }) } : customSetup ? { kind: 'custom' as const, setup: SessionSetupBodyV1Schema.parse({
        preferredAgentTargetKey: crewTarget,
        connectedAccounts: [{ purpose, choice: { account: 'personal', target: { kind: 'account', account: chosenProfile } } }],
        preferredModelSelection: { v: 1, updatedAt: 4, ref: { agentTargetKey: crewTarget, providerConnectionId: null, modelId: 'crew-model' } },
        configuration: {
          model: { value: null, updatedAtMs: 4 }, mode: { value: null, updatedAtMs: 4 },
          permissionIntent: { value: null, updatedAtMs: 4 }, options: { reasoning_effort: { value: 'high', updatedAtMs: 4 } },
        },
      }) } : undefined;
      const context: ActionExecutorContext = {
        ...agent,
        agentStartContext: {
          ...agentStartContext,
          availableAgentTargetKeys: [targetKey, crewTarget],
          baseline: { ...agentStartContext.baseline, configuration: {
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            connectedServices: { v: 2, bindingsByServiceId: {
              'parent/auth': { source: 'connected', profileId: 'parent-only' },
            } },
          } },
          crew: { source: { kind: 'session_edit', sessionId: source }, rows: [
            { rowId: 'review', label: 'Reviewer', as: 'subagent', job: 'Read the diff', instructions: 'Verify the changed behavior', setup },
            { rowId: 'build', label: 'Builder', as: 'session', job: 'Make the change' },
          ] },
        },
      };
      const input = {
        sessionId: source, instructions: 'Review the work', ...(actionId === 'execution.run.start' ? {
          intent: 'delegate', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
          runClass: 'bounded', ioMode: 'request_response',
        } : {}),
      };
      expect(await executor.execute(actionId, { ...input, crewRowId: 'deleted-row' }, context))
        .toMatchObject({ ok: false, errorCode: 'crew_row_unavailable' });
      expect(await executor.execute(actionId, { ...input, crewRowId: 'build' }, context))
        .toMatchObject({ ok: false, errorCode: 'crew_row_wrong_run_kind' });
      expect(starts).toEqual([]);

      const started = await executor.execute(actionId, { ...input, crewRowId: 'review' }, context);
      expect(started, JSON.stringify(started)).toMatchObject({ ok: true });
      expect(starts).toHaveLength(1);
      expect(starts[0]).toMatchObject({
        sessionId: source,
        request: { intent: 'delegate', backendTarget: { kind: 'agent',
          identity: setup ? { pluginId: 'happier.agent.claude', localId: 'claude' }
            : { pluginId: 'happier.agent.codex', localId: 'codex' } } },
        options: { startedCrewRow: { rowId: 'review', title: 'Reviewer', job: 'Read the diff',
          instructions: 'Verify the changed behavior' } },
      });
      if (customSetup) {
        expect(starts[0]).toMatchObject({ request: { modelSelection: { modelId: 'crew-model' },
          sessionConfigOptionOverrides: { overrides: { reasoning_effort: { value: 'high', updatedAt: 4 } } } } });
        expect(starts[0]).not.toHaveProperty('request.childSelection');
        expect(starts[0]).toHaveProperty('request.connectedServices', { v: 2, bindingsByServiceId: {
          'test.accounts/auth': { source: 'connected', selection: 'profile', profileId: 'requester-only' },
        } });
        const cleared = await executor.execute(actionId, { ...input, crewRowId: 'review', connectedServices: null }, context);
        expect(cleared, JSON.stringify(cleared)).toMatchObject({ ok: true });
        expect(starts[1]).toHaveProperty('request.connectedServices', null);
      } else if (setupKind === 'agent') {
        expect(starts[0]).toHaveProperty('request.childSelection', 'agentDefault');
      } else {
        // Nobody chose an Agent: the row runs as the Session does, on its model and accounts.
        expect(starts[0]).not.toHaveProperty('request.childSelection');
        expect(starts[0]).not.toHaveProperty('request.modelSelection');
      }
      expect(starts[0]).not.toHaveProperty('request.crewRowId');
      expect(starts[0]).not.toHaveProperty('request.connectedServices.bindingsByServiceId.parent/auth');
    });

  it.each(['execution.run.start', 'subagents.delegate.start'] as const)(
    'starts only a retained Crew row on the Session computer and within its permission through %s', async actionId => {
      const { agentStartContext } = agent;
      if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
      const starts: unknown[] = [];
      const executor = createActionExecutor({
        executionRunCheckProtocolV2: async () => ({ ok: true, exactMachineId: 'own' }),
        executionRunStart: async (sessionId, request, options) => {
          starts.push({ sessionId, request, options });
          return { runId: 'crew-run', callId: 'crew-call', sidechainId: 'crew-call' };
        },
      });
      const context: ActionExecutorContext = {
        ...agent, retainedSessionCrewRowsAsRuns: true, machineDriveReach: { kind: 'own_machine' },
        agentStartContext: {
          ...agentStartContext,
          rolesLeftOut: [{ roleId: 'with-provider', name: 'With Provider', reason: 'provider_connection' }],
          baseline: { ...agentStartContext.baseline, configuration: { agentTarget: startHere.agentTarget } },
          crew: { source: { kind: 'session_edit', sessionId: source }, rows: [
            { rowId: 'build', label: 'Builder', as: 'session', job: 'Read the diff', instructions: 'Verify the changed behavior',
              setup: { kind: 'custom', setup: SessionSetupBodyV1Schema.parse({
                preferredAgentTargetKey: buildBackendTargetKeyV2(startHere.agentTarget),
              }) } },
            { rowId: 'missing-role', as: 'session', roleId: 'with-provider', job: 'Read the diff' },
          ] },
        },
      };
      const input = { sessionId: source, crewRowId: 'build', instructions: 'Check the work',
        ...(actionId === 'execution.run.start' ? { intent: 'delegate', retentionPolicy: 'ephemeral',
          runClass: 'bounded', ioMode: 'request_response' } : {}) };

      expect(await executor.execute(actionId, { ...input, crewRowId: 'another-row' }, context))
        .toMatchObject({ ok: false, errorCode: 'crew_row_unavailable' });
      expect(await executor.execute(actionId, { ...input, crewRowId: 'missing-role' }, context))
        .toMatchObject({ ok: false, errorCode: 'role_target_unavailable', details: { roleLeftOut: { reason: 'provider_connection' } } });
      expect(await executor.execute(actionId, { ...input, sessionId: target }, context)).toMatchObject({ ok: false });
      expect(await executor.execute(actionId, input, { ...context, expectedSessionMachineId: 'other' }))
        .toMatchObject({ ok: false, errorCode: 'machine_reach_denied' });
      expect(await executor.execute(actionId, { ...input, permissionMode: 'workspace_write' }, context))
        .toMatchObject({ ok: false, errorCode: 'permission_exceeds_ceiling' });
      expect(starts).toEqual([]);

      const started = await executor.execute(actionId, input, context);
      expect(started, JSON.stringify(started)).toMatchObject({ ok: true });
      expect(starts).toMatchObject([{ sessionId: source, request: { backendTarget: startHere.agentTarget, permissionMode: 'read_only' },
        options: { ...(actionId === 'execution.run.start' ? { targetMachineId: 'own' } : {}),
          startedCrewRow: { rowId: 'build', title: 'Builder', job: 'Read the diff',
          instructions: 'Verify the changed behavior' } } }]);
      expect(starts[0]).not.toHaveProperty('request.childSelection');
    });

  it.each(['execution.run.start', 'subagents.delegate.start'] as const)(
    'starts a Crew row on its Preset’s permission through %s, and names the Preset once it no longer fits', async actionId => {
      const starts: unknown[] = [];
      const presetId = 'b7f7a7c2-6a0c-4f3e-9d86-2f1f3a3a1c55';
      const preset = { v: SESSION_PRESET_BODY_VERSION, id: presetId, name: 'Release checks', createdAt: 1, updatedAt: 1,
        defaultPermissionModeByTargetKey: { [targetKey]: 'read-only' },
        envVarRequirements: [{ name: 'RELEASE_TOKEN', kind: 'secret', required: true }, { name: 'MACHINE_TOKEN', kind: 'secret', required: true }],
        secretBindings: { RELEASE_TOKEN: 'release-token-secret' } };
      let saved: unknown = preset;
      const asked: unknown[] = [];
      // The person's saved Presets, their approvals and the Run host are the boundaries.
      const executor = createActionExecutor({
        profileActionExecute: async request => ({ ok: true, result: request.actionId === 'launch_profiles.read' && saved
          ? { status: 'present', location: { kind: 'builtin' }, profile: AiLaunchProfileV1Schema.parse(saved) }
          : { status: 'invalid', reason: 'profile-not-found', id: presetId } }),
        approvalsCreate: async ({ request }) => { asked.push(request.actionArgs); return { artifactId: 'ask' }; },
        executionRunCheckProtocolV2: async () => ({ ok: true }),
        executionRunStart: async (_sessionId, request) => {
          starts.push(request);
          return { runId: 'crew-run', callId: 'crew-call', sidechainId: 'crew-call' };
        },
      });
      const { agentStartContext } = agent;
      if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
      const start = async (rowId: string, explicitPermission = false, input: Readonly<Record<string, unknown>> = {}, context: Partial<ActionExecutorContext> = {}) => await executor.execute(actionId, { sessionId: source, crewRowId: rowId, instructions: 'Check the release',
        ...(explicitPermission ? { permissionMode: 'read_only' } : {}),
        ...(actionId === 'execution.run.start' ? { intent: 'delegate', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response' } : {}),
        ...input,
      }, { ...agent, ...context, agentStartContext: { ...agentStartContext, availableAgentTargetKeys: [targetKey],
        baseline: { ...agentStartContext.baseline, configuration: {
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } },
        crew: { source: { kind: 'session_edit', sessionId: source }, rows: [
          { rowId: 'check', label: 'Checker', as: 'subagent', job: 'Check the release', setup: { kind: 'preset', presetId, presetName: 'Release checks' } },
          { rowId: 'plain', label: 'Helper', as: 'subagent', job: 'Help' },
        ] } } });

      const control = await start('check', true);
      expect(control, JSON.stringify(control)).toMatchObject({ ok: true });
      expect(starts[0]).not.toHaveProperty('workspaceWrites', 'deny');
      starts.length = 0;
      const unset = { value: null, updatedAtMs: 1 };
      saved = { ...preset, configuration: { model: unset, mode: unset, permissionIntent: unset, options: {}, workspaceWrites: 'deny' } };
      const started = await start('check');
      expect(started, JSON.stringify(started)).toMatchObject({ ok: true });
      // The person's secret travels by reference; only the launch can tell whether the Machine has the other one.
      expect(starts).toEqual([expect.objectContaining({ launchProfileId: presetId, permissionMode: 'read_only', requiredMachineSecretNames: ['MACHINE_TOKEN'],
        workspaceWrites: 'deny',
        secretReferenceOverlay: { v: 1, bindings: { RELEASE_TOKEN: { ref: 'release-token-secret' } } } })]);

      // Whoever's turn it is, the row lets them do what naming its Preset does, and no more.
      for (const [turn, cause] of [['the owner', { requester: { serverId: 'home', accountId: 'owner' } }],
        ['a guest who can edit', { requester: { serverId: 'home', accountId: 'guest' } }],
        ['an outside chat', { requester: null }], ['a follow set by somebody else', { requester: null, fromAnotherPerson: true }]] as const) {
        for (const secretReferenceOverlay of [undefined, { v: 1, bindings: { RELEASE_TOKEN: { ref: 'release-token-secret' } } }]) {
          const outcome = async (choice: Readonly<Record<string, unknown>>) => {
            starts.length = 0;
            asked.length = 0;
            const result = await start('check', false, { ...choice, ...(secretReferenceOverlay ? { secretReferenceOverlay } : {}) }, { runtimeAccountId: 'owner',
              actionRequestAttributionV1: { requestRef: 'message', persona: { serverId: 'home', sessionId: source }, origin: null, ...cause } });
            const secretsOf = (requests: readonly unknown[]) => requests.map(request => (request as { secretReferenceOverlay?: unknown }).secretReferenceOverlay);
            return { ok: result.ok, errorCode: result.ok ? undefined : result.errorCode, started: secretsOf(starts), asked: secretsOf(asked) };
          };
          const named = await outcome({ crewRowId: undefined, ...(actionId === 'execution.run.start'
            ? { presetId, backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } }
            : { launchProfileId: presetId, backendTargetKeys: [targetKey] }) });
          expect(await outcome({}), turn).toEqual(named);
          if (turn === 'the owner' || !secretReferenceOverlay) expect(named.started.length + named.asked.length, turn).toBe(1);
          // Another person never adds one of the owner's secrets themselves.
          if (secretReferenceOverlay && turn !== 'the owner' && turn !== 'an outside chat') {
            expect(named, turn).toEqual({ ok: false, errorCode: 'permission_denied', started: [], asked: [] });
          }
        }
      }
      starts.splice(0, starts.length, undefined);

      for (const changed of [{ ...preset, startsAs: { kind: 'role', roleId: 'builder' } }, { ...preset, enabled: false }, null]) {
        saved = changed;
        expect(await start('check')).toMatchObject({ ok: false, errorCode: 'target_unavailable', effectAttempted: false,
          error: 'target_unavailable',
          details: { reason: 'profile_unavailable', presetId, presetName: 'Release checks' } });
      }
      // A row that names no permission still has to be told which one, as before.
      if (actionId === 'execution.run.start') expect(await start('plain')).toMatchObject({ ok: false, errorCode: 'invalid_parameters',
        effectAttempted: false, details: { issues: [expect.objectContaining({ path: ['permissionMode'] })] } });
      expect(starts).toHaveLength(1);
    });
  it.each([undefined, 'builder'])('starts a row whose Preset names no permission at a read-only Agent’s own level, at once and after an approval (Session Role: %s)', async roleId => {
    const actionId = 'subagents.delegate.start';
    const starts: unknown[] = [];
    const presetId = 'b7f7a7c2-6a0c-4f3e-9d86-2f1f3a3a1c55';
    let stored: ApprovalRequestV2 | undefined;
    let presetReads = 0;
    const builder: ResolvedRoleV1 = { roleId: 'builder', name: 'Builder', instructions: roleInstructionsFromTextV1('Build it'),
      runsAs: { kind: 'session' }, workspaceWrites: 'allow', secondOpinion: 'off', enabled: true };
    const agentStartContext = { ...agent.agentStartContext!, availableAgentTargetKeys: [targetKey], roles: { builder },
      baseline: { ...agent.agentStartContext!.baseline, configuration: {
        agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } },
      crew: { source: { kind: 'session_edit' as const, sessionId: source }, rows: [
        { rowId: 'check', label: 'Checker', as: 'subagent' as const, job: 'Check the release', roleId, setup: { kind: 'preset' as const, presetId, presetName: 'Release checks' } },
      ] } };
    // The Session's own state, the person's saved Presets and approvals, and the Run host are the boundaries.
    const executor = createActionExecutor({
      resolveAgentStartContext: async () => agentStartContext,
      profileActionExecute: async () => {
        presetReads++;
        return { ok: true, result: { status: 'present', location: { kind: 'builtin' },
          profile: AiLaunchProfileV1Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: presetId, name: 'Release checks', createdAt: 1, updatedAt: 1 }) } };
      },
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { artifactId: 'ask' }; },
      approvalsGet: async () => stored ?? null,
      approvalsUpdate: async ({ request, expectedStatus }) => {
        const transition = decideApprovalRequestTransition(stored!, request, { expectedStatus });
        if (transition.ok) stored = ApprovalRequestV2Schema.parse(request);
        return transition.ok ? { ok: true } : transition;
      },
      isApprovalExecutionOriginCurrent: async () => true,
      executionRunCheckProtocolV2: async () => ({ ok: true }),
      executionRunStart: async (_sessionId, request) => {
        starts.push(request);
        return { runId: 'crew-run', callId: 'crew-call', sidechainId: 'crew-call' };
      },
    });
    const account = { serverId: 'home', serverIdentityId: 'home', runtimeAccountId: 'owner' };
    const start = async (context: Partial<ActionExecutorContext>) => await executor.execute(actionId,
      { sessionId: source, crewRowId: 'check', instructions: 'Check the release' },
      { ...agent, ...account, actionRequestId: 'start', agentStartContext, ...context });
    const expected = [expect.objectContaining({ launchProfileId: presetId, permissionMode: 'read_only' })];
    const direct = await start({});
    expect(starts, JSON.stringify(direct)).toEqual(expected);

    starts.length = 0;
    const asked = await start({ actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
      actions: { [actionId]: { approvalRequiredSurfaces: ['agent'] } } }) });
    expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(starts).toEqual([]);
    const reads = presetReads;
    const decided = await executor.execute('approval.request.decide', { artifactId: 'ask', decision: 'approve' },
      { ...account, surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, actionRequestId: 'decide' });
    expect(starts, JSON.stringify([decided, stored?.execution])).toEqual(expected);
    expect(presetReads).toBe(reads);
  });
  it.each([
    ['execution.run.start', 'an Agent'], ['execution.run.start', 'a person'],
    ['subagents.delegate.start', 'an Agent'], ['subagents.delegate.start', 'a person'],
  ] as const)('starts a Crew row through %s for %s on the Preset the start names, not on the row’s own', async (actionId, who) => {
    const [rowPreset, named] = ['b7f7a7c2-6a0c-4f3e-9d86-2f1f3a3a1c55', 'c8a8b8d3-7b1d-4a4f-8e97-3a2a4b4b2d66'];
    const codex = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const claude = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const claudeKey = 'agent:happier.agent.claude/claude';
    const service = { pluginId: 'test.accounts', localId: 'auth' };
    const choices = (name: string, agentTarget: typeof codex | typeof claude, permission: string) => {
      const key = agentTarget === codex ? targetKey : claudeKey;
      const unset = { value: null, updatedAtMs: 4 };
      return { preferredAgentTargetKey: key, defaultPermissionModeByTargetKey: { [key]: permission },
        preferredModelSelection: { v: 1, updatedAt: 4, ref: { agentTargetKey: key, providerConnectionId: null, modelId: `${name}-model` } },
        connectedAccounts: [{ purpose: { consumer: agentTarget.identity, purpose: 'auth' },
          choice: { account: 'personal', target: { kind: 'account', account: { service, accountId: `${name}-account` } } } }],
        configuration: { model: unset, mode: unset, permissionIntent: unset, options: { reasoning_effort: { value: `${name}-effort`, updatedAtMs: 4 } } },
        envVarRequirements: [{ name: 'TOKEN', kind: 'secret', required: true }], secretBindings: { TOKEN: `${name}-secret` } };
    };
    const starts: unknown[] = [];
    const saved: Record<string, object | null> = {};
    const crew = { source: { kind: 'session_edit' as const, sessionId: source }, rows: [
      { rowId: 'check', label: 'Checker', as: 'subagent' as const, job: 'Check the release', setup: { kind: 'preset' as const, presetId: rowPreset, presetName: 'Row' } },
    ] };
    // The person's saved Presets, their Session and accounts, and the Run host are the boundaries.
    const executor = createActionExecutor({
      profileActionExecute: async request => {
        const { id } = request.input as { id: string };
        return { ok: true, result: saved[id] ? { status: 'present', location: { kind: 'builtin' }, profile: AiLaunchProfileV1Schema.parse({
          v: SESSION_PRESET_BODY_VERSION, id, name: id, createdAt: 1, updatedAt: 1, ...saved[id] }) } : { status: 'invalid', reason: 'profile-not-found', id } };
      },
      readPersonSessionCrewStart: async () => ({ roles: { v: 1, crew },
        parent: { agentTarget: codex, executionTarget: { serverId: 'home', machineId: 'own' } } }),
      readCrewRunSetupConnectedServiceFacts: async ({ agentTarget }) => ({ purposes: [
        { purpose: { consumer: agentTarget.identity, purpose: 'auth' }, service, teamResource: null, target: null }] }),
      executionRunCheckProtocolV2: async () => ({ ok: true }),
      executionRunStart: async (_sessionId, request, options) => {
        starts.push({ request, row: options?.startedCrewRow?.rowId });
        return { runId: 'crew-run', callId: 'crew-call', sidechainId: 'crew-call' };
      },
    });
    const context: ActionExecutorContext = who === 'a person'
      ? { surface: 'ui', authority: 'present_user', serverId: 'home', actionCaller: { kind: 'host' } }
      : { ...agent, callerPermissionMode: 'default', causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
        agentStartContext: { ...agent.agentStartContext!, callerPermissionCeiling: 'default', availableAgentTargetKeys: [targetKey, claudeKey], crew,
          baseline: { ...agent.agentStartContext!.baseline, configuration: { agentTarget: codex } } } };
    const start = async () => await executor.execute(actionId, { sessionId: source, crewRowId: 'check', instructions: 'Check the release',
      ...(actionId === 'execution.run.start' ? { presetId: named, intent: 'delegate', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response' }
        : { launchProfileId: named }) }, context);

    for (const agentTarget of [claude, codex]) {
      starts.length = 0;
      Object.assign(saved, { [rowPreset]: choices('row', codex, 'default'), [named]: choices('named', agentTarget, 'read-only') });
      const result = await start();
      expect(starts, JSON.stringify(result)).toEqual([{ row: 'check', request: expect.objectContaining({ launchProfileId: named, backendTarget: agentTarget,
        permissionMode: 'read_only', modelSelection: expect.objectContaining({ modelId: 'named-model' }),
        connectedServices: { v: 2, bindingsByServiceId: { 'test.accounts/auth': { source: 'connected', selection: 'profile', profileId: 'named-account' } } },
        sessionConfigOptionOverrides: expect.objectContaining({ overrides: { reasoning_effort: { value: 'named-effort', updatedAt: 4 } } }),
        secretReferenceOverlay: { v: 1, bindings: { TOKEN: { ref: 'named-secret' } } } }) }]);
      expect(JSON.stringify(starts)).not.toContain('row-');
    }

    // What the named Preset leaves open stays the row's, its limits included.
    starts.length = 0;
    Object.assign(saved, { [rowPreset]: choices('row', claude, 'read-only'), [named]: {} });
    const open = await start();
    expect(starts, JSON.stringify(open)).toEqual([{ row: 'check', request: expect.objectContaining({ launchProfileId: named, backendTarget: claude,
      permissionMode: 'read_only', modelSelection: expect.objectContaining({ modelId: 'row-model' }) }) }]);
    expect(JSON.stringify(starts)).not.toContain('row-secret');

    // A Preset the starter can't open never falls back to the row's.
    starts.length = 0;
    saved[named] = null;
    expect(await start()).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    expect(starts).toEqual([]);
  });
  it('delegates by Role alone to the Crew row that Role fills, and refuses an engine-less Role outside the Crew as unavailable', async () => {
    const starts: unknown[] = [];
    const executor = createActionExecutor({
      executionRunCheckProtocolV2: async () => ({ ok: true }),
      executionRunStart: async (sessionId, request, options) => {
        starts.push({ sessionId, request, options });
        return { runId: 'role-run', callId: 'role-call', sidechainId: 'role-call' };
      },
    });
    const { agentStartContext } = agent;
    if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
    const verifier: ResolvedRoleV1 = { roleId: 'verifier', name: 'Verifier', instructions: roleInstructionsFromTextV1('Verify'),
      runsAs: { kind: 'background_run', intent: 'delegate' }, workspaceWrites: 'deny', secondOpinion: 'off', enabled: true };
    const context: ActionExecutorContext = {
      ...agent,
      agentStartContext: {
        ...agentStartContext,
        availableAgentTargetKeys: [targetKey],
        roles: { verifier },
        baseline: { ...agentStartContext.baseline, configuration: {
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        } },
        crew: { source: { kind: 'session_edit', sessionId: source }, rows: [
          { rowId: 'verify', label: 'Verifier', as: 'subagent', job: 'Check the change', roleId: 'verifier' },
        ] },
      },
    };
    const input = { sessionId: source, instructions: 'Check the work' };

    const started = await executor.execute('subagents.delegate.start', { ...input, roleId: 'verifier' }, context);
    expect(started, JSON.stringify(started)).toMatchObject({ ok: true });
    expect(starts).toEqual([expect.objectContaining({ options: expect.objectContaining({
      startedCrewRow: expect.objectContaining({ rowId: 'verify' }) }) })]);

    const outside = await executor.execute('subagents.delegate.start', { ...input, roleId: 'not-in-crew' },
      { ...context, agentStartContext: { ...context.agentStartContext!, crew: undefined } });
    expect(outside).toMatchObject({ ok: false });
    expect(outside).not.toMatchObject({ errorCode: 'invalid_parameters' });
    expect(starts).toHaveLength(1);
  });

  it.each(['execution.run.start', 'subagents.delegate.start'] as const)(
    'runs a Session Role as a Run through %s when its Crew row says subagent', async actionId => {
      const starts: unknown[] = [];
      const { agentStartContext } = agent;
      if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
      const crewTarget = 'agent:happier.agent.claude/claude';
      const builder: ResolvedRoleV1 = { roleId: 'builder', name: 'Builder', instructions: roleInstructionsFromTextV1('Build it'),
        runsAs: { kind: 'session' }, workspaceWrites: 'deny', secondOpinion: 'off', enabled: true };
      const context: ActionExecutorContext = { ...agent, callerPermissionMode: 'yolo',
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' }, agentStartContext: { ...agentStartContext, callerPermissionCeiling: 'yolo',
        availableAgentTargetKeys: [targetKey, crewTarget], roles: { builder },
        baseline: { ...agentStartContext.baseline, configuration: {
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } },
        crew: { source: { kind: 'session_edit', sessionId: source }, rows: [{ rowId: 'ui', label: 'UI work', as: 'subagent', job: 'Build the screens',
          roleId: 'builder', setup: { kind: 'custom', setup: SessionSetupBodyV1Schema.parse({ preferredAgentTargetKey: crewTarget }) } }] },
      } };
      const executor = createActionExecutor({
        executionRunCheckProtocolV2: async () => ({ ok: true }),
        executionRunStart: async (sessionId, request, options) => {
          starts.push({ sessionId, request, options });
          return { runId: 'ui-run', callId: 'ui-call', sidechainId: 'ui-call' };
        },
      });
      const input = { sessionId: source, instructions: 'Build the settings page', ...(actionId === 'execution.run.start' ? {
        intent: 'delegate', permissionMode: 'workspace_write', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response' } : {}) };

      expect(await executor.execute(actionId, { ...input, crewRowId: 'ui' }, context)).toMatchObject({ ok: true });
      // The Role keeps its instructions and may still not change files; only the kind of start is the row's.
      expect(starts).toEqual([expect.objectContaining({
        request: expect.objectContaining({ intent: 'delegate', roleId: 'builder',
          backendTarget: expect.objectContaining({ identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }) }),
        options: expect.objectContaining({ workspaceWrites: 'deny', startedCrewRow: expect.objectContaining({ rowId: 'ui' }),
          startedCrewRole: expect.objectContaining({ roleId: 'builder', instructions: builder.instructions, workspaceWrites: 'deny' }) }),
      })]);
      if (actionId === 'subagents.delegate.start') expect(starts[0]).not.toHaveProperty('request.permissionMode', 'read_only');

      // Without a row the Role itself still decides that it runs as a Session.
      expect(await executor.execute(actionId, { ...input, roleId: 'builder',
        ...(actionId === 'execution.run.start' ? { backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } }
          : { backendTargetKeys: [targetKey] }) },
      { ...context, agentStartContext: { ...context.agentStartContext!, crew: undefined } }))
        .toMatchObject({ ok: false, errorCode: 'role_runs_as_mismatch' });
      expect(starts).toHaveLength(1);
    });

  it.each(['execution.run.start', 'subagents.delegate.start'] as const)(
    'runs work that names nothing of its own on the whole selection of its Session through %s', async actionId => {
      const starts: Array<ReturnType<typeof ExecutionRunStartRequestSchema.parse>> = [];
      const purpose = { consumer: { pluginId: 'happier.agent.codex', localId: 'codex' }, purpose: 'auth' };
      const service = { pluginId: 'test.accounts', localId: 'auth' };
      const executor = createActionExecutor({
        readCrewRunSetupConnectedServiceFacts: async () => ({ purposes: [{ purpose, service, teamResource: null, target: null }] }),
        executionRunCheckProtocolV2: async () => ({ ok: true }),
        executionRunStart: async (_sessionId, request) => {
          starts.push(ExecutionRunStartRequestSchema.parse(request));
          return { runId: 'run', callId: 'call', sidechainId: 'call' };
        },
      });
      const { agentStartContext } = agent;
      if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
      const own = { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } as const;
      // The Session's Roles snapshot names its engine for every Role that names none, without the Provider.
      const role = (roleId: string, modelId: string): ResolvedRoleV1 => ({ roleId, name: roleId, instructions: roleInstructionsFromTextV1('Check'),
        engine: { agentTargetKey: targetKey, modelId }, runsAs: { kind: 'background_run', intent: 'delegate' },
        workspaceWrites: 'deny', secondOpinion: 'off', enabled: true });
      const context: ActionExecutorContext = { ...agent, agentStartContext: { ...agentStartContext, availableAgentTargetKeys: [targetKey],
        roles: { checker: role('checker', 'session-model'), chosen: role('chosen', 'own-model') },
        baseline: { ...agentStartContext.baseline, configuration: { agentTarget: own,
          modelSelection: { v: 1, updatedAt: 1, ref: { agentTargetKey: targetKey, providerConnectionId: 'pc_session', modelId: 'session-model' } },
          connectedServices: { v: 2, bindingsByServiceId: {
            'happier.agent.codex/openai-codex': { source: 'connected', selection: 'profile', profileId: 'session-account' } } } } },
        crew: { source: { kind: 'session_edit', sessionId: source }, rows: [
          { rowId: 'plain', label: 'Helper', as: 'subagent', job: 'Help' },
          { rowId: 'check', label: 'Checker', as: 'subagent', job: 'Check', roleId: 'checker' },
          { rowId: 'chosen', label: 'Chosen', as: 'subagent', job: 'Check', roleId: 'chosen' },
          { rowId: 'accounts', label: 'Own accounts', as: 'subagent', job: 'Help', setup: { kind: 'custom', setup: SessionSetupBodyV1Schema.parse({
            connectedAccounts: [{ purpose, choice: { account: 'personal', target: { kind: 'account', account: { service, accountId: 'row-account' } } } }] }) } },
        ] } } };
      const start = async (input: Readonly<Record<string, unknown>>) => {
        starts.length = 0;
        const result = await executor.execute(actionId, { sessionId: source, instructions: 'Check the work', permissionMode: 'read_only',
          ...(actionId === 'execution.run.start' ? { intent: 'delegate', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response' } : {}),
          ...input }, context);
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
        return starts[0]!;
      };
      const sameAgent = actionId === 'execution.run.start' ? { backendTarget: own } : { backendTargetKeys: [targetKey] };
      for (const input of [{ crewRowId: 'plain' }, { crewRowId: 'check' }, { roleId: 'checker' }, { crewRowId: 'check', ...sameAgent },
        { crewRowId: 'check', modelId: 'session-model' }]) {
        const request = await start(input);
        expect(request.backendTarget).toEqual(own);
        for (const field of ['modelId', 'modelSelection', 'connectedServices', 'childSelection'])
          expect(request, JSON.stringify(input)).not.toHaveProperty(field);
      }
      // The Session's own Agent and model by name are its Provider's too; sign-ins on their own would replace it.
      expect(await start({ ...sameAgent, modelId: 'session-model' })).not.toHaveProperty('connectedServices');
      // A choice of its own stays that choice.
      expect(await start({ crewRowId: 'chosen' })).toMatchObject({ modelSelection: { modelId: 'own-model', providerConnectionId: null } });
      // Another model named alone is another model of the Session's Provider.
      expect(await start({ crewRowId: 'check', modelId: 'other-model' }))
        .toMatchObject({ modelSelection: { modelId: 'other-model', providerConnectionId: 'pc_session' } });
      // Accounts the row chose for itself are a choice of its own.
      const onOwnAccounts = await start({ crewRowId: 'accounts', modelId: 'other-model' });
      expect(onOwnAccounts).toMatchObject({ modelId: 'other-model',
        connectedServices: { bindingsByServiceId: { 'test.accounts/auth': { profileId: 'row-account' } } } });
      expect(onOwnAccounts).not.toHaveProperty('modelSelection');
      expect(await start({ ...sameAgent, modelId: 'other-model' })).toHaveProperty('connectedServices.bindingsByServiceId');
    });

  it.each(['execution.run.start', 'subagents.delegate.start'] as const)('hands work to a Role that only reads without being told a permission through %s', async actionId => {
    const starts: unknown[] = [];
    const executor = createActionExecutor({
      executionRunCheckProtocolV2: async () => ({ ok: true }),
      executionRunStart: async (_sessionId, request) => {
        starts.push(request);
        return { runId: 'scout-run', callId: 'scout-call', sidechainId: 'scout-call' };
      },
    });
    const { agentStartContext } = agent;
    if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
    const started = await executor.execute(actionId, { sessionId: source, crewRowId: 'look', instructions: 'Find the file',
      ...(actionId === 'execution.run.start' ? { intent: 'delegate', intentInput: { instructions: 'Find the file' }, retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response' } : {}) }, {
      ...agent, callerPermissionMode: 'default',
      causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' }, agentStartContext: { ...agentStartContext, callerPermissionCeiling: 'default', availableAgentTargetKeys: [targetKey],
        roles: { scout: { roleId: 'scout', ...BUILT_IN_ROLES_V1.scout } },
        baseline: { ...agentStartContext.baseline, configuration: {
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } },
        crew: { source: { kind: 'session_edit', sessionId: source }, rows: [
          { rowId: 'look', as: 'subagent', job: 'Find things', roleId: 'scout' }] } } });
    expect(started, JSON.stringify(started)).toMatchObject({ ok: true });
    expect(starts).toHaveLength(1);
    expect(ExecutionRunStartRequestSchema.safeParse(starts[0]).error?.issues).toBeUndefined();
    expect(starts).toEqual([expect.objectContaining({ intent: 'task', permissionMode: 'read_only' })]);
  });

  it.each([undefined, 'workspace_write', 'no_tools'] as const)('hands a person\'s work to a reading Role chosen without a Crew (permission %s)', async permissionMode => {
    const { agentStartContext } = agent;
    if (!agentStartContext) throw new Error('Expected the Agent caller fixture');
    const started: unknown[] = [];
    const host = createActionExecutor({
      executionRunCheckProtocolV2: async () => ({ ok: true }),
      executionRunStart: async (_sessionId, request) => {
        started.push(request);
        return { runId: 'scout-run', callId: 'scout-call', sidechainId: 'scout-call' };
      },
    });
    // The caller only knows the Role's id; the Session's host opens it, as over the Session RPC.
    const caller = createActionExecutor({
      executionRunCheckProtocolV2: async () => ({ ok: true }),
      executionRunStart: async (sessionId, request) => {
        const result = await host.execute('execution.run.start', { ...JSON.parse(JSON.stringify(request)), sessionId }, {
          surface: 'rpc', authority: 'present_user', defaultSessionId: source,
          agentStartContext: { ...agentStartContext, crew: undefined,
            roles: { scout: { roleId: 'scout', ...BUILT_IN_ROLES_V1.scout } },
            baseline: { ...agentStartContext.baseline, configuration: {
              agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } } },
        });
        if (!result.ok) throw new Error(JSON.stringify(result));
        return { runId: 'scout-run', callId: 'scout-call', sidechainId: 'scout-call' };
      },
    });

    const result = await caller.execute('subagents.delegate.start', {
      sessionId: source, roleId: 'scout', instructions: 'Find the file', ...(permissionMode ? { permissionMode } : {}),
    }, { surface: 'cli', authority: 'present_user' });

    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { results: [{ ok: true }] } });
    expect(ExecutionRunStartRequestSchema.safeParse(started[0]).error?.issues).toBeUndefined();
    expect(started).toEqual([expect.objectContaining({ intent: 'task', instructions: 'Find the file',
      permissionMode: permissionMode === 'no_tools' ? 'no_tools' : 'read_only' })]);
  });

  it('carries attached Run placement even with unrestricted reach', async () => {
    const { executor, placementReads } = fixture('other');
    const item = cases.find(item => item.actionId === 'execution.run.start')!;
    const prepared = await executor.prepare(item.actionId, item.input, { ...agentContext(item.actionId),
      machineDriveReach: { kind: 'any' } });
    expect(prepared.kind).toBe('ready');
    expect(placementReads).toEqual([target]);
  });

  it.each(cases)('refuses $actionId before its effect with the canonical Machine refusal', async ({ actionId, input }) => {
    const { executor, effects } = fixture('other');
    expect(await executor.execute(actionId, input, { ...agentContext(actionId), machineDriveReach: { kind: 'own_machine' } })).toMatchObject({ ok: false, errorCode: 'machine_reach_denied', details: refusalDetails(actionId) });
    expect(effects).toEqual([]);
  });

  it.each(cases)('allows explicitly granted Machine reach through $actionId', async ({ actionId, input }) => {
    const { executor, effects } = fixture('other');
    const result = await executor.execute(actionId, input, { ...agentContext(actionId), machineDriveReach: { kind: 'machines', machineIds: ['other'] } });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(effects).toHaveLength(1);
  });

  it.each(cases)('leaves present-user $actionId outside Agent Machine reach policy', async ({ actionId, input }) => {
    const { executor, effects } = fixture('other');
    const result = await executor.execute(actionId, input, { surface: 'ui', authority: 'present_user',
      machineDriveReach: { kind: 'own_machine' },
    });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(effects).toHaveLength(1);
  });

  it.each(cases)('keeps own-Machine work allowed through $actionId', async ({ actionId, input }) => {
    const { executor, effects } = fixture('own');
    const ownInput = actionId === 'session.handoff' ? { ...input, targetMachineId: 'own' } : input;
    expect(await executor.execute(actionId, ownInput, { ...agentContext(actionId), machineDriveReach: { kind: 'own_machine' } })).toMatchObject({ ok: true });
    expect(effects).toHaveLength(1);
  });

  it.each(cases)('retains target placement once at $actionId admission across reach policies', async ({ actionId, input }) => {
    const { executor, effects, placementReads } = fixture('other');
    const prepared = await executor.prepare(actionId, input, { ...agentContext(actionId), machineDriveReach: { kind: 'machines', machineIds: ['other'] } });
    expect(prepared.kind).toBe('ready');
    if (prepared.kind !== 'ready') throw new Error(JSON.stringify(prepared));
    expect(await prepared.invocation.run()).toMatchObject({ ok: true });
    expect(placementReads).toEqual(actionId === 'session.handoff' ? [] : [target]);
    expect(effects).toHaveLength(1);
    placementReads.length = 0;
    expect(await executor.execute(actionId, input, { ...agentContext(actionId), machineDriveReach: { kind: 'any' } })).toMatchObject({ ok: true });
    // Unrestricted reach reads no placement for a drive of existing work; a start still places its Run.
    expect(placementReads).toEqual(existingWorkDrives.has(actionId) ? [] : [target]);
  });

  it.each([
    { sourceMachineId: 'own', streamed: true },
    // A root admitted and executed on its own source Machine keeps the local decision.
    { sourceMachineId: 'other', streamed: false },
  ])('consumes the source Machine reach decision of a root forwarded from $sourceMachineId', async ({ sourceMachineId, streamed }) => {
    const input = { sessionId: null, runId: 'run', message: 'Continue' };
    const target = { kind: 'machine', machineId: 'other' } as const;
    const envelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: 'forwarded', target, input });
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-signed-root', binding: {
      serverIdentityId: 'home', accountId: 'account', authentication: { kind: 'account', tokenEpoch: 0 },
      sessionActionOrigin: { v: 1, caller, sourceTurnId: 'turn', requestId: 'forwarded', callerPermissionMode: 'read-only' },
      custodianAccountId: 'account', sessionActionSource: { machineId: sourceMachineId, installationId: 'source-installation' },
      accountEncryptionMode: 'plain', actionId: 'execution.run.stream.start', requestId: 'forwarded',
      machineId: 'other', installationId: 'receiver-installation', target,
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
    } });
    const effects: string[] = [];
    // The receiving daemon cannot rebuild the source Session caller (its Run resolver has no start input).
    const executor = createActionExecutor({ resolveAgentStartContext: async () => null,
      executionRunCheckProtocolV2: async () => ({ ok: true, exactMachineId: 'other' }),
      executionRunStreamStart: async () => { effects.push('stream'); return { ok: true, streamId: 'stream' }; } });
    // The receiver holds no resolved source caller context.
    const result = await executor.execute('execution.run.stream.start', input, { ...agent, agentStartContext: undefined, actionRequestId: 'forwarded',
      externalActionContinuation: true, externalActionExecutionAuthorization: root, externalActionTarget: target,
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'execution.run.stream.start': ['agent'] } }),
      machineDriveReach: { kind: 'own_machine' } });
    if (streamed) expect(effects, JSON.stringify(result)).toEqual(['stream']);
    else {
      expect(result).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
      expect(effects).toEqual([]);
    }
  });

  // Cross-Session drives that cause execution or mutate the target Session. Stopping work
  // (execution.run.stop / cancel_turn / stream.cancel) needs no reach and declares none.
  it.each([
    ['execution.run.send', { sessionId: target, runId: 'run', message: 'Continue' }],
    ['execution.run.ensure', { sessionId: target, runId: 'run', resume: true }],
    ['execution.run.action', { sessionId: target, runId: 'run', actionId: 'promote' }],
    ['session.permission.respond', { sessionId: target, decision: 'allow' }],
    ['session.user_action.answer', { sessionId: target, answers: [{ question: 'Continue?', values: ['Yes'] }] }],
    ['session.message.reply', { sessionId: target, requestLocalId: 'request', reply: { kind: 'text', text: 'Done' } }],
    ['session.compact', { sessionId: target }],
    ['session.pendingInput.interruptAndRun', { sessionId: target, localId: 'pending' }],
    ['session.fork', { sessionId: target, forkPoint: { type: 'latest' } }],
    ['session.rollback', { sessionId: target, targetMessageId: 'message' }],
    ['session.checkpoint_code_rollback', { sessionId: target, turnId: 'turn' }],
    // Usage-limit recovery resumes the target Session's work; refresh restarts its runner;
    // a permission mode changes what its Agent may do.
    ['session.usageLimit.waitResume.enable', { sessionId: target }],
    ['session.usageLimit.checkNow', { sessionId: target }],
    ['session.usageLimit.consumeResetCredit', { sessionId: target }],
    ['session.runtime.refresh', { sessionId: target, machineId: 'other' }],
    ['session.permission_mode.set', { sessionId: target, permissionMode: 'yolo' }],
  ] as const)('declares the target Session Machine for the %s drive', (actionId, input) => {
    expect(readAgentMachineDriveActionV1(actionId, input, agent)).toMatchObject({ target: { kind: 'session', sessionId: target } });
  });

  it('does not treat a drive of the caller own Session as new reach under a Chosen list that omits its Machine', async () => {
    const { executor, effects, placementReads } = fixture('own');
    expect(await executor.execute('session.message.send', { sessionId: source, message: 'Note to self' }, { ...agent,
      machineDriveReach: { kind: 'machines', machineIds: ['other'] } })).toMatchObject({ ok: true });
    expect(effects).toEqual(['send']);
    expect(placementReads).toEqual([]);
  });

  it.each([
    { sessionId: target, machineId: 'other', refreshed: false },
    // Refreshing the caller's own Session runner is not new reach.
    { sessionId: source, machineId: 'own', refreshed: true },
  ])('decides This machine reach before refreshing the runner of Session $sessionId', async ({ sessionId, machineId, refreshed }) => {
    const effects: string[] = [];
    const executor = createActionExecutor({
      sessionStatusGet: async ({ sessionId }) => ({ session: { id: sessionId, machineId: sessionId === source ? 'own' : 'other',
        createdAt: 1, updatedAt: 1, active: true, activeAt: 1, encryption: null, path: '/workspace' } }),
      sessionRuntimeRefresh: async ({ sessionId }) => { effects.push('refresh'); return { ok: true, status: 'restarted' as const, sessionId }; },
    });
    // An Agent Session drives only its own Session; an admitted Workflow Run may reach another one.
    const context = sessionId === source ? agent : agentContext('execution.run.ensure');
    const result = await executor.execute('session.runtime.refresh', { sessionId, machineId }, { ...context,
      machineDriveReach: { kind: 'own_machine' } });
    if (refreshed) expect(effects, JSON.stringify(result)).toEqual(['refresh']);
    else {
      expect(result).toMatchObject({ ok: false, errorCode: 'machine_reach_denied', details: { code: 'machine_reach_denied', machineId: 'other' } });
      expect(effects).toEqual([]);
    }
  });

  it.each([
    { rule: { kind: 'any' }, allowed: true },
    { rule: { kind: 'own_machine' }, allowed: false },
  ] as const)('decides unrestricted reach without the caller context with the Home rule (%#)', async ({ rule, allowed }) => {
    const { executor, effects } = fixture('other');
    const result = await executor.execute('session.message.send', { sessionId: target, message: 'Continue' }, { ...agent,
      agentStartContext: undefined, machineDriveReach: rule });
    if (allowed) expect(effects, JSON.stringify(result)).toEqual(['send']);
    else {
      expect(result).toMatchObject({ ok: false, errorCode: 'target_unavailable', details: { reason: 'agent_start_context_unavailable' } });
      expect(effects).toEqual([]);
    }
  });
});
