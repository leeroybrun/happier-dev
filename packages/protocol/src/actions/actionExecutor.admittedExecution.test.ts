import { expect, it } from 'vitest';
import { createActionExecutor, type ActionExecutorDeps } from './actionExecutor.js';
import { ActionsSettingsV1Schema } from './actionSettings.js';
import type { ActionExecutorContext } from './executor/types.js';
import { SessionSpawnNewActionResultV1Schema } from '../sessions/creation/sessionSpawnNewResultV1.js';
import { createHostReviewedChildPortV1 } from './executor/deploymentRoleChild.js';
import { DeploymentReceiptAcceptedResultV1Schema } from '../deployments/deploymentReceiptResultV1.js';
import { buildBackendTargetKeyV2 } from '../backends/targets/backendTargetRefV2.js';
import { ExecutionRunStartRequestSchema } from '../execution/runs/startRequest.js';
import { ApprovalRequestV2Schema, type ApprovalRequest } from '../approvals/approvalRequestV1.js';
import { decideApprovalRequestTransition } from '../approvals/approvalRequestTransition.js';
import { SessionInputAdmissionResultV1Schema } from '../sessions/messages/sessionInputAdmission.js';
import { ApprovalProfileV1Schema, EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID } from './approvalProfiles.js';
import { bindApprovalProfileV1 } from './approvalProfileArtifactV1.js';

const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
  serverId: 'home', runtimeAccountId: 'owner', actionRequestId: 'original',
  externalActionTarget: { kind: 'machine', machineId: 'guest' }, actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }) };
const wake = { action: 'machines.managed.power.set' as const, role: 'managed-wake',
  input: { homeId: 'home', managedId: 'managed', when: 'now', expectedRevision: 1, intent: 'start' } };

/** Shared profiles live in Artifacts; their storage is the boundary these fixtures replace. */
function profileReader(name: string, actions: Record<string, unknown>): NonNullable<ActionExecutorDeps['readApprovalProfile']> {
  const id = 'danger-requires-review';
  const row = { id, profile: ApprovalProfileV1Schema.parse({ id, name, actions }), access: 'owner' as const,
    revision: { headerVersion: 1, bodyVersion: 1 } };
  return requestedId => bindApprovalProfileV1([row], requestedId);
}
const readDangerProfile = profileReader('Review dangerous work', { 'deployments.deploy': { approvalRequiredSurfaces: ['agent', 'mcp'] } });

const profileStartCases = [
  { actionId: 'execution.run.start', surface: 'agent' },
  { actionId: 'subagents.delegate.start', surface: 'mcp' },
] as const;

function createProfiledRunStartFixture(surface: 'agent' | 'mcp', overrides: Partial<ActionExecutorDeps> = {}) {
  const profileId = 'danger-requires-review';
  const requests: ReturnType<typeof ExecutionRunStartRequestSchema.parse>[] = [];
  let deploymentEffects = 0;
  const deployment = { serverId: 'home', environmentId: 'environment', expectedRevision: 3, requestKey: 'deploy-request',
    targetLinkId: 'link', expectedTargetLinkRevision: 4, contentArtifactId: 'definition', contentHeaderVersion: 1, contentBodyVersion: 1 };
  const executor = createActionExecutor({
    // Owning Session metadata, Run persistence and the deployment provider are process boundaries.
    readActionApprovalProfileId: async admission => ({
      approvalProfileId: admission.defaultSessionId === 'parent-session' ? profileId : null, approvalProfileTeamOrGroupDerived: false }),
    readApprovalProfile: readDangerProfile,
    executionRunStart: async (_sessionId, input) => {
      requests.push(ExecutionRunStartRequestSchema.parse(input));
      return { runId: 'child-run', callId: 'call', sidechainId: 'call' };
    },
    resolveEnvironmentApprovalScope: async () => ({ scope: { kind: 'environment', environmentId: 'environment' } }),
    prepareDeploymentAction: async () => ({ input: deployment, preview: { sourceMethod: 'gitIntegration' } }),
    deploymentAction: async () => {
      deploymentEffects++;
      return DeploymentReceiptAcceptedResultV1Schema.parse({ ok: true, environmentId: 'environment',
        revision: 4, kind: 'pending', actionOperationId: 'operation' });
    },
    ...overrides,
  });
  const parent: ActionExecutorContext = { ...context, surface, authority: 'account_automation',
    actionCaller: { kind: 'session', sessionId: 'parent-session', starterDepth: 0, turnDepth: 0 },
    defaultSessionId: 'parent-session', externalActionTarget: { kind: 'session', sessionId: 'parent-session' },
    interactivePresentation: 'unavailable', callerPermissionMode: 'read_only',
    causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
    actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
      'execution.run.start': ['agent', 'mcp'], 'subagents.delegate.start': ['agent', 'mcp'],
      'deployments.deploy': ['agent', 'mcp'],
    } }),
    agentStartContext: {
      caller: { kind: 'session', sessionId: 'parent-session', starterDepth: 0, turnDepth: 0 },
      baseline: { machineId: 'guest', directory: '/workspace' }, ledSubtreeSessionIds: [],
      workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'read-only',
    },
  };
  const inputFor = (actionId: typeof profileStartCases[number]['actionId']) => actionId === 'execution.run.start'
    ? { sessionId: 'parent-session', intent: 'delegate', backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
      instructions: 'Do the work', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
      runClass: 'bounded', ioMode: 'request_response' }
    : { sessionId: 'parent-session', instructions: 'Do the work', backendTargetKeys: [buildBackendTargetKeyV2({
      kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
    })] };
  return { executor, parent, profileId, requests, deployment, inputFor, deploymentEffects: () => deploymentEffects };
}

it('preserves the submitted title on the Run launched by the delegation Action', async () => {
  const actionId = 'subagents.delegate.start';
  const fixture = createProfiledRunStartFixture('mcp');
  expect(await fixture.executor.execute(actionId, {
    ...fixture.inputFor(actionId), display: { title: 'Birch Helper' },
  }, fixture.parent)).toMatchObject({ ok: true });
  expect(fixture.requests).toMatchObject([{ display: { title: 'Birch Helper' } }]);
});

it.each(profileStartCases.flatMap(start => ['builtin:full-trust', null].map(approvalProfileId => ({ ...start, approvalProfileId }))))(
  'requires review when $surface changes a child profile to $approvalProfileId through $actionId despite its start waiver',
  async ({ actionId, surface, approvalProfileId }) => {
    const fixture = createProfiledRunStartFixture(surface, { readActionApprovalProfileId: async () =>
      ({ approvalProfileId: 'danger-requires-review', approvalProfileTeamOrGroupDerived: false }) });
    // A person decides it; this host stores no approval request, so the start is refused.
    expect(await fixture.executor.execute(actionId, { ...fixture.inputFor(actionId), approvalProfileId }, fixture.parent))
      .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
    expect(fixture.requests).toEqual([]);
  });

it.each(profileStartCases.flatMap(start => (['approve', 'reject'] as const).map(decision => ({ ...start, decision }))))(
  'stores one person-decided request when $surface changes a child profile through $actionId, then follows $decision',
  async ({ actionId, surface, decision }) => {
    const stored: ApprovalRequest[] = [];
    const fixture = createProfiledRunStartFixture(surface, {
      // Only authenticated Artifact storage and host Session reads are replaced.
      isApprovalExecutionOriginCurrent: async () => true,
      resolveAgentStartContext: async () => fixture.parent.agentStartContext ?? null,
      readActionApprovalProfileId: async () => ({ approvalProfileId: null, approvalProfileTeamOrGroupDerived: false }),
      sessionSendMessage: async args => SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId: args.localId }),
      approvalsCreate: async ({ request }) => {
        stored.push(ApprovalRequestV2Schema.parse(request));
        return { artifactId: 'child-profile-approval' };
      },
      approvalsGet: async () => structuredClone(stored[0] ?? null),
      approvalsUpdate: async ({ request }) => {
        const next = ApprovalRequestV2Schema.parse(request);
        const transition = decideApprovalRequestTransition(stored[0]!, next);
        if (!transition.ok) return transition;
        stored[0] = structuredClone(next);
        return { ok: true };
      },
    });
    const input = { ...fixture.inputFor(actionId), approvalProfileId: 'builtin:full-trust' };
    const parent: ActionExecutorContext = { ...fixture.parent, serverIdentityId: 'home-identity', defaultSessionMachineId: 'guest' };
    expect(await fixture.executor.execute(actionId, input, parent)).toMatchObject({
      ok: true, result: { kind: 'approval_request_created', artifactId: 'child-profile-approval' },
    });
    expect(stored).toMatchObject([{ deciderRequirement: 'person' }]);
    expect(fixture.requests).toEqual([]);
    const decided = await fixture.executor.execute('approval.request.decide', {
      artifactId: 'child-profile-approval', decision,
    }, { ...context, serverIdentityId: 'home-identity', actionRequestId: `${decision}-child` });
    expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true });
    expect(stored).toHaveLength(1);
    expect(fixture.requests.map(request => request.approvalProfileId))
      .toEqual(decision === 'approve' ? ['builtin:full-trust'] : []);
  });

it.each(profileStartCases)('retains the parent danger requirement after omitted or same-profile $actionId on $surface',
  async ({ actionId, surface }) => {
    const fixture = createProfiledRunStartFixture(surface);
    for (const approvalProfileId of [undefined, fixture.profileId]) {
      expect(await fixture.executor.execute(actionId, { ...fixture.inputFor(actionId),
        ...(approvalProfileId === undefined ? {} : { approvalProfileId }) }, fixture.parent)).toMatchObject({ ok: true });
      const storedRun = fixture.requests.at(-1);
      expect(storedRun?.approvalProfileId).toBe(fixture.profileId);
      expect(await fixture.executor.execute('deployments.deploy', fixture.deployment, {
        ...fixture.parent, agentStartContext: undefined, approvalProfileId: storedRun?.approvalProfileId,
        defaultSessionId: 'child-session', actionRequestId: 'child-danger',
      })).toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
    }
    expect(fixture.deploymentEffects()).toBe(0);
  });

it.each(profileStartCases)('retains the admitted profile through deferred approval and replay of $actionId',
  async ({ actionId, surface }) => {
    let stored: ApprovalRequest | null = null;
    let currentProfileId: string | null = 'danger-requires-review';
    let replayStartContext: ActionExecutorContext['agentStartContext'];
    const fixture = createProfiledRunStartFixture(surface, {
      // Only authenticated Artifact storage and host Session reads are replaced.
      readActionApprovalProfileId: async () => ({ approvalProfileId: currentProfileId, approvalProfileTeamOrGroupDerived: false }),
      readApprovalProfile: profileReader('Review all work', {
        'execution.run.start': { approvalRequiredSurfaces: ['agent', 'mcp'] },
        'subagents.delegate.start': { approvalRequiredSurfaces: ['agent', 'mcp'] },
        'deployments.deploy': { approvalRequiredSurfaces: ['agent', 'mcp'] } }),
      isApprovalExecutionOriginCurrent: async () => true,
      resolveAgentStartContext: async () => replayStartContext ?? null,
      sessionSendMessage: async args => SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId: args.localId }),
      approvalsCreate: async ({ request }) => {
        stored = ApprovalRequestV2Schema.parse(request);
        return { artifactId: 'run-start-approval' };
      },
      approvalsGet: async () => stored && structuredClone(stored),
      approvalsUpdate: async ({ request }) => {
        if (!stored) throw new Error('Missing Run start approval');
        const next = ApprovalRequestV2Schema.parse(request);
        const transition = decideApprovalRequestTransition(stored, next);
        if (!transition.ok) return transition;
        stored = structuredClone(next);
        return { ok: true };
      },
    });
    replayStartContext = fixture.parent.agentStartContext;
    const parent: ActionExecutorContext = { ...fixture.parent, serverIdentityId: 'home-identity',
      defaultSessionMachineId: 'guest', interactivePresentation: undefined,
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }),
    };
    expect(await fixture.executor.execute(actionId, fixture.inputFor(actionId), parent)).toMatchObject({
      ok: true, result: { kind: 'approval_request_created', artifactId: 'run-start-approval' },
    });
    expect(fixture.requests).toEqual([]);
    // Later Session preferences do not rewrite the child selection that was reviewed.
    currentProfileId = null;
    const decided = await fixture.executor.execute('approval.request.decide', {
      artifactId: 'run-start-approval', decision: 'approve',
    }, { ...context, serverIdentityId: 'home-identity', actionRequestId: 'approve-run' });
    expect(decided, JSON.stringify(decided)).toMatchObject({
      ok: true, result: { execution: { ok: true } },
    });
    expect(fixture.requests).toMatchObject([{ approvalProfileId: fixture.profileId }]);
    expect(await fixture.executor.execute('deployments.deploy', fixture.deployment, {
      ...fixture.parent, defaultSessionId: 'child-session', agentStartContext: undefined,
      approvalProfileId: fixture.requests[0]?.approvalProfileId,
    })).toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
    expect(fixture.deploymentEffects()).toBe(0);
  });

it('runs the admitted host continuation with the original child port before an operation dispatches its effect', async () => {
  const order: string[] = [];
  const operationAcceptance = { operationId: 'spawn-operation', actionId: 'session.spawn_new' as const, accept() {} };
  const child = { action: 'daemon.filesystem.readFile' as const, role: 'inspect', input: { rootPath: '/workspace', path: 'README.md' } };
  let childAcceptance: ActionExecutorContext['operationAcceptance'];
  let preparations = 0;
  let originalPort: ActionExecutorContext['hostReviewedChild'];
  const ports: ActionExecutorContext['hostReviewedChild'][] = [];
  let demanded: unknown;
  const executor = createActionExecutor({
    prepareHostReviewedChildren: async request => {
      if (!request.machineRuntimeDemand) return null;
      preparations++;
      demanded = request.machineRuntimeDemand;
      // The private producer closure captures its exact selection; only children enter review storage.
      return { children: [wake, child], executeAdmittedAction: async execution => {
        originalPort = execution.context.hostReviewedChild;
        order.push('continuation');
        return execution.execute(execution.context);
      } };
    },
    runActionOperation: async request => {
      ports.push(request.context.hostReviewedChild);
      order.push('operation'); return request.execute({ ...request.context, operationAcceptance });
    },
    filesystemActionExecute: async args => {
      childAcceptance = args.context.operationAcceptance;
      return { success: true, content: '' };
    },
    sessionSpawnNew: async args => {
      ports.push(args.context?.hostReviewedChild);
      expect(await args.context?.hostReviewedChild?.invoke(child)).toMatchObject({ ok: true });
      order.push('effect'); return SessionSpawnNewActionResultV1Schema.parse({
      type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown',
    }); },
  });
  const prepared = await executor.prepare('session.spawn_new', {
    executionTarget: { serverId: 'home', machineId: 'guest' }, directory: { kind: 'path', path: '/workspace' },
    organizationPlacement: { sectionId: null, tagIds: [] },
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
  }, context);
  expect(prepared.kind).toBe('ready');
  expect(order).toEqual([]);
  if (prepared.kind !== 'ready') throw new Error('The legitimate original must prepare');
  expect(await prepared.invocation.run()).toEqual({ ok: true, result: { type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' } });
  expect(order).toEqual(['continuation', 'operation', 'effect']);
  expect(demanded).toEqual({ target: { kind: 'machine', machineId: 'guest' }, serverId: 'home' });
  expect(originalPort).toBeDefined();
  expect(ports[0]?.preparedChildren).toEqual(originalPort?.preparedChildren);
  expect(ports[1]?.preparedChildren).toEqual(originalPort?.preparedChildren);
  expect(childAcceptance).toBe(operationAcceptance);
  expect(preparations).toBe(1);
});

it('does not discover fresh runtime demand when the existing private port dispatches an already-admitted child', async () => {
  const effects: string[] = [];
  const child = { action: 'daemon.filesystem.readFile' as const, role: 'inspect', input: { rootPath: '/workspace', path: 'README.md' } };
  const executor = createActionExecutor({
    prepareHostReviewedChildren: async request => {
      if (!request.machineRuntimeDemand) return null;
      effects.push('fresh-demand');
      return { children: [], executeAdmittedAction: async execution => { effects.push('continuation'); return execution.execute(execution.context); } };
    },
    filesystemActionExecute: async () => { effects.push('read'); return { success: true, content: '' }; },
  });
  const port = createHostReviewedChildPortV1({ actionId: 'machines.reboot',
    input: { serverId: 'home', machineId: 'guest', expectedInstallationId: 'installation' }, context,
    plan: { children: [child] }, policies: [{ action: child.action, role: child.role, surface: 'ui', requiredActionIds: [] }],
    reviewAdmitted: true, execute: (input, childContext, actionId) => executor.execute(actionId, input, childContext) });
  expect(await port.invoke(child)).toMatchObject({ ok: true });
  expect(effects).toEqual(['read']);
});

it('does not enter the effect continuation before agent approval or for passive reads', async () => {
  const effects: string[] = [];
  const executor = createActionExecutor({
    prepareHostReviewedChildren: async request => request.machineRuntimeDemand ? { children: [wake],
      executeAdmittedAction: async execution => { effects.push('continuation'); return execution.execute(execution.context); } } : null,
    approvalsCreate: async () => ({ artifactId: 'review' }),
    filesystemActionExecute: async () => { effects.push('file'); return { success: true, entries: [] }; },
  });
  expect(await executor.prepare('daemon.filesystem.readFile', { rootPath: '/workspace', path: 'README.md' }, {
    ...context, surface: 'agent', authority: 'account_automation',
  })).toMatchObject({ kind: 'settled', result: { ok: true, result: { kind: 'approval_request_created' } } });
  const passive = await executor.prepare('daemon.filesystem.listDirectory', { rootPath: '/workspace', path: '.' }, context);
  expect(passive.kind).toBe('ready');
  if (passive.kind !== 'ready') throw new Error('Passive discovery must remain available');
  expect(await passive.invocation.run()).toMatchObject({ ok: true });
  expect(effects).toEqual(['file']);
});

it('retains the prepared original Machine across a Session placement change without rewriting its signed Session target', async () => {
  let machineId = 'machine-a';
  const effects: string[] = [];
  let preparations = 0;
  const sessionTarget = { kind: 'session' as const, sessionId: 'selected' };
  const executor = createActionExecutor({
    prepareHostReviewedChildren: async request => {
      if (!request.machineRuntimeDemand) return null;
      preparations++;
      const target = { machineId, serverId: 'home' };
      return { children: [], executeAdmittedAction: execution => execution.execute(execution.context, target) };
    },
    // The host effect boundary would otherwise resolve the Session's newly selected Machine.
    sessionOpen: async (_input, effectContext) => {
      expect(effectContext?.externalActionTarget).toEqual(sessionTarget);
      expect(effectContext?.defaultSessionMachineId).toBe('caller-machine');
      effects.push(effectContext?.admittedMachineTarget?.machineId ?? machineId);
      return { ok: true, status: 'opened' };
    },
  });
  const prepared = await executor.prepare('session.open', { sessionId: 'selected', intent: 'resume' }, {
    ...context, externalActionTarget: sessionTarget, defaultSessionMachineId: 'caller-machine',
  });
  expect(prepared.kind).toBe('ready');
  if (prepared.kind !== 'ready') throw new Error('The exact Session original must prepare');
  machineId = 'machine-b';
  expect(await prepared.invocation.run()).toMatchObject({ ok: true });
  expect(effects).toEqual(['machine-a']);
  expect(preparations).toBe(1);
});

it('passes the prepared Session Run Machine to its existing exact-target transport owner', async () => {
  let machineId = 'machine-a';
  const effects: string[] = [];
  const sessionTarget = { kind: 'session' as const, sessionId: 'selected' };
  const executor = createActionExecutor({
    prepareHostReviewedChildren: async request => {
      if (!request.machineRuntimeDemand) return null;
      const target = { machineId, serverId: 'home' };
      return { children: [], executeAdmittedAction: execution => execution.execute(execution.context, target) };
    },
    executionRunStart: async (_sessionId, _input, options) => {
      expect(options?.externalActionTarget).toEqual(sessionTarget);
      effects.push(options?.targetMachineId ?? machineId);
      return { runId: 'run', callId: 'call', sidechainId: 'call' };
    },
  });
  const prepared = await executor.prepare('execution.run.start', {
    sessionId: 'selected', intent: 'delegate', backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
    instructions: 'Do the work', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
    runClass: 'bounded', ioMode: 'request_response',
  }, { ...context, externalActionTarget: sessionTarget, agentStartContext: {
    caller: { kind: 'session', sessionId: 'selected', starterDepth: 0, turnDepth: 0 },
    baseline: { machineId: 'machine-a', directory: '/workspace' }, ledSubtreeSessionIds: [],
    workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'read-only',
  } });
  expect(prepared, JSON.stringify(prepared)).toMatchObject({ kind: 'ready' });
  if (prepared.kind !== 'ready') throw new Error('The original Run must prepare');
  machineId = 'machine-b';
  expect(await prepared.invocation.run()).toMatchObject({ ok: true });
  expect(effects).toEqual(['machine-a']);
});

it.each([
  { profileId: 'builtin:apply-safe', waiveDanger: false },
  { profileId: 'danger-requires-review', waiveDanger: true },
])('inherits $profileId at Session birth so the child still asks before a danger Action', async ({ profileId, waiveDanger }) => {
  const actionsSettings = ActionsSettingsV1Schema.parse({ v: 1,
    approvalWaivedSurfaces: waiveDanger ? { 'deployments.deploy': ['agent'] } : {},
  });
  const profiles = new Map<string, string | null>([['parent-session', profileId]]);
  let effects = 0;
  const deployment = { serverId: 'home', environmentId: 'environment', expectedRevision: 3, requestKey: 'deploy-request',
    targetLinkId: 'link', expectedTargetLinkRevision: 4, contentArtifactId: 'definition', contentHeaderVersion: 1, contentBodyVersion: 1 };
  const receipt = DeploymentReceiptAcceptedResultV1Schema.parse({ ok: true, environmentId: 'environment',
    revision: 4, kind: 'pending', actionOperationId: 'operation' });
  const executor = createActionExecutor({
    // Session persistence and the deployment provider are process boundaries.
    readActionApprovalProfileId: async admission => ({
      approvalProfileId: profiles.get(admission.defaultSessionId ?? '') ?? null, approvalProfileTeamOrGroupDerived: false }),
    readApprovalProfile: readDangerProfile,
    sessionSpawnNew: async args => {
      profiles.set('child-session', args.approvalProfileId ?? null);
      return { type: 'success', disposition: 'created', sessionId: 'child-session',
        executionTarget: { serverId: 'home', machineId: 'guest' },
        organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } };
    },
    resolveEnvironmentApprovalScope: async () => ({ scope: { kind: 'environment', environmentId: 'environment' } }),
    prepareDeploymentAction: async () => ({ input: deployment, preview: { sourceMethod: 'gitIntegration' } }),
    deploymentAction: async () => { effects++; return receipt; },
  });
  const parent: ActionExecutorContext = { ...context, surface: 'agent', authority: 'account_automation',
    actionCaller: { kind: 'session', sessionId: 'parent-session', starterDepth: 0, turnDepth: 0 },
    defaultSessionId: 'parent-session', actionsSettings, interactivePresentation: 'unavailable',
    agentStartContext: {
      caller: { kind: 'session', sessionId: 'parent-session', starterDepth: 0, turnDepth: 0 },
      baseline: { machineId: 'guest', directory: '/workspace', configuration: {
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        permissionMode: 'read-only',
      } },
      ledSubtreeSessionIds: [], roles: {}, workDepthLimit: 4, callerPermissionCeiling: 'read-only',
    },
  };
  const spawnInput = {
    executionTarget: { serverId: 'home', machineId: 'guest' }, directory: { kind: 'path', path: '/workspace' },
    organizationPlacement: { sectionId: null, tagIds: [] },
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
  };
  expect(await executor.execute('session.spawn_new', spawnInput, parent)).toMatchObject({
    ok: true, result: { type: 'success', sessionId: 'child-session' },
  });
  const child: ActionExecutorContext = { ...parent, defaultSessionId: 'child-session', agentStartContext: undefined,
    actionCaller: { kind: 'session', sessionId: 'child-session', starterDepth: 1, turnDepth: 1 },
  };
  expect(await executor.execute('deployments.deploy', deployment, child)).toMatchObject({
    ok: false, errorCode: 'action_interactive_review_required',
  });
  expect(effects).toBe(0);
  expect(profiles.get('child-session')).toBe(profileId);
  // An explicitly detached Session follows the person's saved base policy.
  expect(await executor.execute('session.spawn_new', { ...spawnInput, approvalProfileId: null }, {
    ...parent, surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, actionRequestId: 'detach',
  })).toMatchObject({ ok: true, result: { type: 'success', sessionId: 'child-session' } });
  expect(profiles.get('child-session')).toBeNull();
  expect(await executor.execute('deployments.deploy', deployment, child)).toMatchObject(waiveDanger
    ? { ok: true, result: receipt }
    : { ok: false, errorCode: 'action_interactive_review_required' });
  expect(effects).toBe(waiveDanger ? 1 : 0);
});

it.each([
  { actionId: 'session.fork', surface: 'agent', input: { sessionId: 'caller-session', forkPoint: { type: 'latest' } } },
  { actionId: 'session.continue_with_replay', surface: 'rpc', input: { directory: '/workspace',
    backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' }, replay: { previousSessionId: 'source-session' } } },
] as const)('leaves the profile of the copied Session to its host when $actionId names none', async ({ actionId, surface, input }) => {
  const profileId = 'danger-requires-review';
  let childProfileId: string | null = null;
  const requestedProfileIds: (string | null | undefined)[] = [];
  let effects = 0;
  const deployment = { serverId: 'home', environmentId: 'environment', expectedRevision: 3, requestKey: 'deploy-request',
    targetLinkId: 'link', expectedTargetLinkRevision: 4, contentArtifactId: 'definition', contentHeaderVersion: 1, contentBodyVersion: 1 };
  const persistChild = async (args: Readonly<{ approvalProfileId?: string | null }>) => {
    // The host copies the source Session's own profile, with where it came from, when none was named.
    requestedProfileIds.push(args.approvalProfileId);
    childProfileId = args.approvalProfileId === undefined ? profileId : args.approvalProfileId;
    return { ok: true, childSessionId: 'child-session' };
  };
  const executor = createActionExecutor({
    readActionApprovalProfileId: async admission => ({
      approvalProfileId: admission.defaultSessionId === 'child-session' ? childProfileId : profileId, approvalProfileTeamOrGroupDerived: false }),
    readApprovalProfile: readDangerProfile,
    sessionFork: persistChild,
    sessionContinueWithReplay: async args => { await persistChild(args); return { type: 'success', sessionId: 'child-session' }; },
    resolveEnvironmentApprovalScope: async () => ({ scope: { kind: 'environment', environmentId: 'environment' } }),
    prepareDeploymentAction: async () => ({ input: deployment, preview: { sourceMethod: 'gitIntegration' } }),
    deploymentAction: async () => { effects++; return DeploymentReceiptAcceptedResultV1Schema.parse({
      ok: true, environmentId: 'environment', revision: 4, kind: 'pending', actionOperationId: 'operation' }); },
  });
  const parent: ActionExecutorContext = { ...context, surface, authority: 'account_automation',
    defaultSessionId: 'caller-session', externalActionTarget: undefined,
    actionCaller: surface === 'rpc' ? { kind: 'host' } : { kind: 'session', sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 },
    ...(surface === 'rpc' ? { approvalProfileId: profileId } : {}),
    interactivePresentation: 'unavailable', actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
      approvalWaivedSurfaces: { [actionId]: [surface], 'deployments.deploy': ['agent'] },
    }),
  };
  expect(await executor.execute(actionId, input, parent)).toEqual({ ok: true, result: actionId === 'session.fork'
    ? { ok: true, childSessionId: 'child-session' } : { type: 'success', sessionId: 'child-session' } });
  expect(requestedProfileIds).toEqual([undefined]);
  expect(await executor.execute('deployments.deploy', deployment, { ...parent, surface: 'agent',
    defaultSessionId: 'child-session', approvalProfileId: undefined,
    actionCaller: { kind: 'session', sessionId: 'child-session', starterDepth: 1, turnDepth: 1 },
  })).toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
  expect(effects).toBe(0);
  if (surface === 'agent') {
    for (const approvalProfileId of [null, 'builtin:full-trust']) {
      expect(await executor.execute(actionId, { ...input, approvalProfileId }, parent))
        .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
    }
  }
});


it.each([
  { label: 'ordinary plugin', approvalProfileId: undefined, expectedProfileId: null, allowed: true },
  { label: 'admitted external channel', approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID,
    expectedProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID, allowed: false },
] as const)('persists $label birth policy before the child executes its next Action', async ({ approvalProfileId, expectedProfileId, allowed }) => {
  const profiles = new Map<string, string | null>();
  let effects = 0;
  const deployment = { serverId: 'home', environmentId: 'environment', expectedRevision: 3, requestKey: 'deploy-request',
    targetLinkId: 'link', expectedTargetLinkRevision: 4, contentArtifactId: 'definition', contentHeaderVersion: 1, contentBodyVersion: 1 };
  const receipt = DeploymentReceiptAcceptedResultV1Schema.parse({ ok: true, environmentId: 'environment',
    revision: 4, kind: 'pending', actionOperationId: 'operation' });
  const executor = createActionExecutor({
    // Session persistence and the deployment provider are genuine process boundaries.
    // No Session exists at birth; returning null there would override the source default and hide the bug.
    readActionApprovalProfileId: async admission => typeof admission.defaultSessionId !== 'string' ? undefined
      : { approvalProfileId: profiles.get(admission.defaultSessionId) ?? null, approvalProfileTeamOrGroupDerived: false },
    readApprovalProfile: id => bindApprovalProfileV1([], id),
    sessionSpawnNew: async args => {
      profiles.set('plugin-child', args.approvalProfileId ?? null);
      return { type: 'success', disposition: 'created', sessionId: 'plugin-child',
        executionTarget: { serverId: 'home', machineId: 'guest' },
        organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } };
    },
    resolveEnvironmentApprovalScope: async () => ({ scope: { kind: 'environment', environmentId: 'environment' } }),
    prepareDeploymentAction: async () => ({ input: deployment, preview: { sourceMethod: 'gitIntegration' } }),
    deploymentAction: async () => { effects++; return receipt; },
  });
  const actionsSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
    'session.spawn_new': ['plugin'], 'deployments.deploy': ['agent'],
  } });
  const plugin: ActionExecutorContext = { ...context, actionsSettings, surface: 'plugin', authority: 'account_automation',
    actionCaller: { kind: 'plugin', pluginId: 'com.acme.tools', contributionLocalId: 'create-session' },
    interactivePresentation: 'unavailable' };
  expect(await executor.execute('session.spawn_new', {
    executionTarget: { serverId: 'home', machineId: 'guest' }, directory: { kind: 'path', path: '/workspace' },
    organizationPlacement: { sectionId: null, tagIds: [] },
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
    ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
  }, plugin)).toMatchObject({ ok: true, result: { type: 'success', sessionId: 'plugin-child' } });
  // Re-enter through the public Action executor: the child supplies no profile, so its persisted birth choice owns admission.
  const child: ActionExecutorContext = { ...plugin, surface: 'agent', defaultSessionId: 'plugin-child',
    actionCaller: { kind: 'session', sessionId: 'plugin-child', starterDepth: 0, turnDepth: 0 } };
  const result = await executor.execute('deployments.deploy', deployment, child);
  expect(profiles.get('plugin-child')).toBe(expectedProfileId);
  expect(result).toMatchObject(allowed ? { ok: true, result: receipt }
    : { ok: false, errorCode: 'action_interactive_review_required' });
  expect(effects).toBe(allowed ? 1 : 0);
});
