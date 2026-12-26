import { describe, expect, it, vi } from 'vitest';
import { createActionExecutorWithEmptyAutomationPort as createActionExecutor } from './executor/actionAutomationAdmission.testkit.js';

import { normalizeActionsSettingsV1 } from './actionSettings.js';
import type { ActionExecutorContext, ActionExecutorDeps } from './executor/types.js';
import { buildBackendTargetKeyV2 } from '../backends/targets/backendTargetRefV2.js';
import { buildSessionPermissionRespondRpcParamsV1, SessionUserActionAnswerRpcParamsV1Schema, type SessionPermissionRespondRpcParamsV1 } from '../sessions/permissions/respondRpcParamsV1.js';
import { projectSessionBoardGetResultV1, SessionBoardGetInputV1Schema } from '../sessions/board/actions.js';
import { SessionSurfaceItemV1Schema } from '../sessions/board/item.js';
import { AutomationV3RunMutationResponseSchema } from '../automations/automationApiV3.js';
import { createDeploymentApprovalScopeResolverV1 } from '../deployments/deploymentApprovalScopeV1.js';
import { DeploymentEnvironmentGetResultV1Schema } from '../deployments/deploymentActionsV1.js';
import { createDeploymentEnvironmentHeaderV1 } from '../testing/deploymentHeaderFixturesV1.js';
import { executeActionOperationActionV1 } from './executor/actionOperationActions.js';
import { ActionOperationGetV2RequestSchema } from './operations/v1.js';
import { API_TOKEN_FULL_GRANT_V1, ApiTokenGrantV1Schema, evaluateApiTokenGrantV1 } from '../auth/apiTokenGrant.js';
import { ExternalActionExecutionAuthorizationV1Schema } from './externalActionApi.js';

function context(ids: string[], sessions = ['s1']): ActionExecutorContext {
  return {
    surface: 'api', authority: 'account_automation', defaultSessionId: sessions[0],
    externalActionCredential: { accountId: 'a1', principalId: 't1', credentialId: 't1', grant: {
      v: 1, actions: { families: [], ids }, targets: { sessions, machines: [] }, approve: false,
      origins: [], models: null, permissionModes: null, create: null,
    } },
  };
}

describe('ActionExecutor API token grant admission', () => {
  it('keeps safe metadata in a Read-only token and refuses Actions returning sensitive content', () => {
    const grant = { ...API_TOKEN_FULL_GRANT_V1, approvalProfile: { profileId: 'builtin:read_only' as const } };
    const refused = [
      'daemon.filesystem.listRoots',
      'computer.clipboard.read',
      'browser.automation.download',
      'computer.capture',
      'session.workspace.return.prepare',
    ];

    expect(evaluateApiTokenGrantV1({ grant, actionId: 'session.list' })).toEqual({ ok: true });
    expect(evaluateApiTokenGrantV1({ grant, actionId: 'registries.items.read' })).toEqual({ ok: true });
    for (const actionId of refused) {
      expect(evaluateApiTokenGrantV1({ grant, actionId }), actionId)
        .toEqual({ ok: false, reason: 'action_not_granted' });
    }
  });

  it.each([
    { credentialRestricted: false, hostRestricted: false },
    { credentialRestricted: true, hostRestricted: false },
    { credentialRestricted: false, hostRestricted: true },
    { credentialRestricted: true, hostRestricted: true },
  ])('admits a full Team message selection only when both authenticated constraints allow it: %j', async ({ credentialRestricted, hostRestricted }) => {
    const delivered: Parameters<NonNullable<ActionExecutorDeps['sessionSendMessage']>>[0][] = [];
    const executor = createActionExecutor({ sessionSendMessage: async args => {
      delivered.push(args);
      return { status: 'accepted', localId: 'team-context' };
    } });
    const base = context(['session.message.send']);
    const credential = base.externalActionCredential;
    if (!credential) throw new Error('Expected credential fixture');
    const selection = { v: 2, updatedAt: 1234, ref: { source: 'team_resource',
      resourceId: 'team-model', teamId: 'team-1', expectedResourceRevision: 7,
      deliveryMode: 'vendor-native', agentTargetKey: 'agent:happier.agent.claude/claude', modelId: 'desired-model' } };
    const restrictedModels = [{ agentTargetKey: 'agent:happier.agent.claude/claude',
      providerConnectionId: null, modelId: 'desired-model' }];
    const ctx = { ...base, callerInputConstraints: { models: hostRestricted ? restrictedModels : null, permissionModes: null },
      externalActionCredential: { ...credential, grant: { ...credential.grant,
        models: credentialRestricted ? restrictedModels : null } } };
    const result = await executor.execute('session.message.send', { sessionId: 's1', message: 'Team prompt',
      localId: 'team-context', reply: 'none', modelSelection: selection }, ctx);
    if (credentialRestricted || hostRestricted) {
      expect(result).toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
      expect(delivered).toHaveLength(0);
      return;
    }
    expect(result).toMatchObject({ ok: true, result: { status: 'accepted', localId: 'team-context' } });
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({ modelSelection: selection, authoredInput: { modelSelection: selection } });
  });

  it('spends full Team model admission once across prepared dispatch', async () => {
    const delivered: unknown[] = [];
    const executor = createActionExecutor({ sessionSendMessage: async args => {
      delivered.push(args);
      return { status: 'accepted', localId: 'prepared-team' };
    } });
    const ctx = context(['session.message.send']);
    const input = { sessionId: 's1', message: 'Team prompt', localId: 'prepared-team', reply: 'none',
      modelSelection: { v: 2, updatedAt: 1234, ref: { source: 'team_resource', resourceId: 'team-model', teamId: 'team-1',
        expectedResourceRevision: 7, deliveryMode: 'vendor-native',
        agentTargetKey: 'agent:happier.agent.claude/claude', modelId: 'desired-model' } } };
    const prepared = await executor.prepare('session.message.send', input, ctx);
    expect(prepared.kind, JSON.stringify(prepared)).toBe('ready');
    if (prepared.kind !== 'ready' || !ctx.externalActionCredential) throw new Error('Expected prepared message');
    ctx.externalActionCredential.grant.models = [];
    expect(await prepared.invocation.run()).toMatchObject({ ok: true, result: { status: 'accepted' } });
    expect(delivered).toHaveLength(1);
    expect(await executor.prepare('session.message.send', input, ctx))
      .toMatchObject({ kind: 'settled', result: { ok: false, errorCode: 'credential_scope_denied' } });
    expect(delivered).toHaveLength(1);
  });

  it.each([false, true, 'invalid'] as const)('keeps authored metadata outside admitted configuration with explicit=%s', async explicit => {
    const delivered: Parameters<NonNullable<ActionExecutorDeps['sessionSendMessage']>>[0][] = [];
    // The host delivery port is the authenticated transport boundary; admission and metadata parsing stay real.
    const executor = createActionExecutor({ sessionSendMessage: async args => {
      delivered.push(args);
      return { status: 'accepted', localId: 'authored-context' };
    } });
    const base = context(['session.message.send']);
    const credential = base.externalActionCredential;
    if (!credential) throw new Error('Expected credential fixture');
    const ctx = { ...base, externalActionCredential: { ...credential, grant: { ...credential.grant,
      permissionModes: ['read-only' as const], models: [{ agentTargetKey: 'agent:happier.agent.claude/claude',
        providerConnectionId: null, modelId: 'allowed-model' }] } } };
    const result = await executor.execute('session.message.send', { sessionId: 's1', message: 'Authored prompt',
      localId: 'authored-context', reply: 'none',
      ...(explicit === true ? { permissionModeOverride: 'read-only', modelOverride: 'allowed-model', providerConnectionId: null } : {}),
      messageMeta: { permissionMode: 'yolo', model: explicit === 'invalid' ? 42 : 'desired-model', modelSelectionV1: { v: 1, updatedAt: 1234,
        ref: { agentTargetKey: 'agent:happier.agent.claude/claude', providerConnectionId: 'pc_ungranted', modelId: 'desired-model' } },
        displayText: 'Displayed prompt', providerExtra: { choice: 'preserved' } },
    }, ctx);
    if (explicit === 'invalid') {
      expect(result).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      expect(delivered).toHaveLength(0);
      return;
    }
    expect(result).toMatchObject({ ok: true, result: { status: 'accepted', localId: 'authored-context' } });
    expect(delivered).toHaveLength(1);
    const input = delivered[0]!;
    expect(input.messageMeta).toMatchObject({ displayText: 'Displayed prompt', providerExtra: { choice: 'preserved' } });
    expect(input.messageMeta).not.toHaveProperty('permissionMode');
    expect(input.messageMeta).not.toHaveProperty('model');
    expect(input.messageMeta).not.toHaveProperty('modelSelectionV1');
    expect(input.permissionModeOverride).toBe(explicit ? 'read-only' : undefined);
    expect(input.modelOverride).toBe(explicit ? 'allowed-model' : undefined);
    expect(input.providerConnectionId).toBe(explicit ? null : undefined);
    expect(input.authoredInput).toMatchObject({ messageMeta: { modelSelectionV1: { updatedAt: 1234 } } });
  });

  it.each([
    ['machines.setup.plan', { mode: 'effects' }],
    ['machines.setup.apply', { desiredRevision: 0, recipePlans: [] }],
  ] as const)('%s reaches only the computers the token names, however many the call lists', async (actionId, fields) => {
    const calls: unknown[] = [];
    const executor = createActionExecutor({
      machineSetupPlan: async ({ input }) => { calls.push(input); return { ok: true, result: { targets: [] } }; },
      machineSetupApply: async ({ input }) => { calls.push(input); return { operationId: 'setup', runId: 'run' }; },
    });
    const target = (machineId: string) => ({ homeId: 'home', machineId, sources: [{ kind: 'direct' as const, setup: {} }], ...fields });
    const ctx = context([actionId], []);
    ctx.externalActionCredential!.grant.targets = { sessions: [], machines: ['own', 'second'] };
    const run = async (...machineIds: string[]) => await executor.execute(actionId,
      { homeId: 'home', machineId: 'own', targets: machineIds.map(target) }, { ...ctx, externalActionTarget: { kind: 'machine', machineId: 'own' } });
    await run('own', 'second');
    expect(calls).toHaveLength(1);
    expect(await run('own', 'other')).toMatchObject({ ok: false, errorCode: 'credential_scope_denied',
      details: { reason: 'target_not_granted', actionId } });
    expect(calls).toHaveLength(1);
  });

  it('binds an operation Environment to its signed root before the original-host transport', async () => {
    const reads: unknown[] = [];
    const executor = createActionExecutor({
      actionOperationAction: (args: Parameters<NonNullable<ActionExecutorDeps['actionOperationAction']>>[0]) => executeActionOperationActionV1({ ...args, transport: async request => {
        reads.push(ActionOperationGetV2RequestSchema.parse(request.payload));
        return { kind: 'not_found' };
      } }),
    } as unknown as ActionExecutorDeps);
    const ctx = context(['action.operations.get'], []);
    const credential = ctx.externalActionCredential!;
    credential.grant.targets = { sessions: [], machines: [], environments: ['staging', 'production'] };
    const target = { kind: 'machine' as const, machineId: 'original-host' };
    ctx.externalActionTarget = target;
    ctx.bypassApprovals = true;
    ctx.externalActionExecutionAuthorization = { v: 1, token: 'signed-home-root', binding: {
      ...credential, serverIdentityId: 'home', custodianAccountId: 'a1', installationId: 'installation',
      actionId: 'action.operations.get', machineId: target.machineId, target,
      requestId: 'read-staging', requestEnvelopeDigest: 'A'.repeat(43), environmentId: 'staging',
    } };
    const input = { serverId: 'home', machineId: target.machineId, operationId: 'original', environmentId: 'staging' };
    expect(await executor.execute('action.operations.get', input, ctx)).toMatchObject({ ok: true, result: { kind: 'not_found' } });
    expect(await executor.execute('action.operations.get', { ...input, environmentId: 'production' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    const { environmentId: _environmentId, ...unscoped } = input;
    expect(await executor.execute('action.operations.get', unscoped, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await executor.execute('action.operations.get', input, { ...ctx, externalActionExecutionAuthorization: undefined }))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(reads).toEqual([{ operationId: input.operationId }]);
    credential.grant.targets = { sessions: [], machines: [target.machineId] };
    expect(await executor.execute('action.operations.get', unscoped, { ...ctx, externalActionExecutionAuthorization: undefined }))
      .toMatchObject({ ok: true, result: { kind: 'not_found' } });
  });
  it.each([
    { actionId: 'deployments.deploy' as const, operands: { expectedRevision: 1, targetLinkId: 'runtime', expectedTargetLinkRevision: 1,
      contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 } },
    { actionId: 'deployments.rollback' as const, operands: { deploymentId: 'earlier' } },
  ])('rechecks a decoded $actionId against the granted and signed Environment before the transport', async ({ actionId, operands }) => {
    const effects: string[] = [];
    const deploymentAction: NonNullable<ActionExecutorDeps['deploymentAction']> = async (calledId, input) => {
      if (!('environmentId' in input) || typeof input.environmentId !== 'string') throw new Error('Expected Environment');
      if (calledId === 'deployments.environments.get') return DeploymentEnvironmentGetResultV1Schema.parse({ ok: true,
        environment: createDeploymentEnvironmentHeaderV1({ v: 1, id: input.environmentId, serverId: 'home', projectSourceId: 'source', revision: 1,
          owner: { kind: 'account', accountId: 'a1' }, protection: 'nonProduction', purpose: 'standard',
          deployerMode: 'managers', controllerMachineId: 'controller', createdByAccountId: 'a1',
          contentArtifactId: 'environment-content', contentHeaderVersion: 1, contentBodyVersion: 1,
          capabilities: { editData: false, role: 'manager', read: true, deploy: true, manage: true,
            manageBindings: true, manageTargets: true, delete: true }, createdAtMs: 1, updatedAtMs: 1 }), targetLinks: [] });
      effects.push(input.environmentId);
      return { ok: false, error: 'deployment_conflict' };
    };
    // Only the HTTP storage boundary is substituted; scope and token policy stay real.
    const executor = createActionExecutor({ deploymentAction,
      resolveEnvironmentApprovalScope: createDeploymentApprovalScopeResolverV1(deploymentAction) } as unknown as ActionExecutorDeps);
    const ctx = { ...context([actionId], []), serverId: 'home' };
    const credential = ctx.externalActionCredential!;
    credential.grant.targets = { sessions: [], machines: [], environments: ['staging', 'production'] };
    const target = { kind: 'machine' as const, machineId: 'controller' };
    ctx.externalActionTarget = target;
    // Confirmation was admitted by the host's current policy; it is not PAT decision authority.
    ctx.bypassApprovals = true;
    ctx.externalActionExecutionAuthorization = { v: 1, token: 'signed-home-root', binding: {
      ...credential, serverIdentityId: 'home', custodianAccountId: 'a1', installationId: 'installation',
      actionId, machineId: target.machineId, target,
      requestId: 'deploy-staging', requestEnvelopeDigest: 'A'.repeat(43), environmentId: 'staging',
    } };
    const input = { serverId: 'home', environmentId: 'staging', requestKey: 'deploy-a', ...operands };
    expect(await executor.execute(actionId, input, ctx))
      .toMatchObject({ ok: false, errorCode: 'deployment_conflict' });
    // Both Environments share a controller and are individually granted. The signed root still binds one.
    expect(await executor.execute(actionId, { ...input, environmentId: 'production' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await executor.execute(actionId, input, { ...ctx,
      externalActionTarget: { kind: 'machine', machineId: 'another-host' } }))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await executor.execute(actionId, input, { ...ctx, externalActionExecutionAuthorization: undefined }))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(effects).toEqual(['staging']);
  });

  it.each(['action.invoke', 'wait', 'account.security.get', 'approval.request.create'] as const)('refuses %s effects when Home-origin preparation is cancelled', async actionId => {
    const controller = new AbortController();
    let effects = 0;
    const settings = normalizeActionsSettingsV1({ v: 1,
      actions: { 'account.security.get': { approvalRequiredSurfaces: ['cli'] } } });
    const executor = createActionExecutor({
      // Authenticated Home lookup and contributed execution are host transport
      // boundaries; canonical origin construction and cancellation stay real.
      prepareApprovalExecutionOriginContext: async () => {
        await Promise.resolve();
        controller.abort();
        return { serverIdentityId: 'home' };
      },
      invokeContributedAction: async () => {
        effects += 1;
        return { ok: true, result: { disposition: 'matched' } };
      },
      readActionsSettings: () => settings,
      approvalsCreate: async () => { effects += 1; return { artifactId: 'unexpected' }; },
    } as unknown as ActionExecutorDeps);
    const input = actionId === 'action.invoke'
      ? { action: { pluginId: 'acme.checks', localId: 'wait/checks' }, input: {} }
      : actionId === 'wait'
        ? { target: { kind: 'plugin_source', serverId: 'home', pluginId: 'acme.checks', sourceId: 'source' },
            condition: { kind: 'plugin', actionLocalId: 'wait/checks', condition: 'checks_passed' } }
        : actionId === 'approval.request.create'
          ? { actionId: 'account.profile.get', actionArgs: {}, summary: 'Read Account profile', createdBy: { surface: 'cli' } } : {};
    const result = await executor.execute(actionId, input, { surface: 'cli', authority: 'present_user',
      serverId: 'home', actionRequestId: 'cancelled-origin', signal: controller.signal });
    expect(effects).toBe(0);
    expect(result).toMatchObject(actionId === 'wait'
      ? { ok: true, result: { disposition: 'cancelled' } }
      : { ok: false, errorCode: 'cancelled' });
  });

  it('checks the actual run-now Automation operand before reaching the workflow HTTP port', async () => {
    const admitted: string[] = [];
    const workflowAction: NonNullable<ActionExecutorDeps['workflowAction']> = async ({ actionId, input }) => {
      if (actionId !== 'workflow.trigger.run_now') throw new Error('Unexpected Action');
      admitted.push(input.automationId);
      return AutomationV3RunMutationResponseSchema.parse({ run: {
        id: 'run-brief', automationId: input.automationId, revision: 1, triggerId: null, triggerRetired: false,
        state: 'queued', cause: { kind: 'manual', invokedAt: 1 }, dueAt: 1,
        claimedAt: null, startedAt: null, finishedAt: null, claimedByMachineId: null, leaseExpiresAt: null,
        attempt: 0, errorCode: null, producedSessionId: null, executionDispatchState: null, executionAttempt: 0,
        replyHandoffState: 'none', replyHandoffAttempt: 0, replyHandoffDueAt: null, createdAt: 1, updatedAt: 1,
      } });
    };
    const executor = createActionExecutor({ workflowAction } as unknown as ActionExecutorDeps);
    const ctx = context(['workflow.trigger.run_now'], []);
    // This keeper isolates the grant ceiling at the real executor; the host's
    // already-admitted approval waiver is independent of that ceiling.
    ctx.bypassApprovals = true;
    ctx.externalActionTarget = { kind: 'machine', machineId: 'm1' };
    if (!ctx.externalActionCredential?.grant) throw new Error('Expected grant');
    ctx.externalActionCredential.grant.targets = { sessions: [], machines: ['m1'] };
    ctx.externalActionCredential.grant.automationIds = ['brief'];
    const allowed = await executor.execute('workflow.trigger.run_now', { automationId: 'brief' }, ctx);
    expect(allowed, JSON.stringify(allowed))
      .toMatchObject({ ok: true, result: { run: { automationId: 'brief', state: 'queued' } } });
    expect(await executor.execute('workflow.trigger.run_now', { automationId: 'other' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(admitted).toEqual(['brief']);
  });
  it('refuses cross-Session copy source reads outside the credential target grant', async () => {
    const sourceReads: string[] = [];
    // This port models authenticated Board HTTP failure, not the source grant evaluator.
    const sessionBoardAction: NonNullable<ActionExecutorDeps['sessionBoardAction']> = async ({ input }) => {
      sourceReads.push(String((input as Readonly<{ sessionId?: string }>).sessionId));
      return { ok: false, errorCode: 'session_board_forbidden', error: 'session_board_forbidden' };
    };
    const executor = createActionExecutor({ sessionBoardAction } as unknown as ActionExecutorDeps);
    const ctx = { ...context(['session.board.item.upsert']), serverId: 'home' };
    const result = await executor.execute('session.board.item.upsert', {
      sessionId: 's1', itemId: 'copied', expectedItemRevision: null,
      copySource: { serverId: 'home', sessionId: 's2', itemId: 'original', expectedItemRevision: 'ssr1.AAAACHN5c3JlY18xAAAAAQ' },
    }, ctx);
    expect(sourceReads).toEqual([]);
    expect(result).toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
  });
  it('attributes the copy source through the same machine grant owner and rechecks frozen source scope at invocation', async () => {
    const revision = 'ssr1.AAAACHN5c3JlY18xAAAAAQ';
    const sourceItem = SessionSurfaceItemV1Schema.parse({ v: 1, destination: 'transcript', title: 'Source', frame: 'card',
      height: { mode: 'auto', fallback: 'regular' }, source: { kind: 'declarative',
        document: { version: 1, root: { kind: 'markdown', text: 'Independent copy' } } } });
    const sourceReads: string[] = [];
    let writes = 0;
    let sourceMachine = 'm-source';
    const sessionBoardAction: NonNullable<ActionExecutorDeps['sessionBoardAction']> = async ({ actionId, input }) => {
      if (actionId === 'session.board.get') {
        const request = SessionBoardGetInputV1Schema.parse(input);
        if ('projection' in request) throw new Error('This boundary fixture serves item reads');
        sourceReads.push(request.sessionId!);
        return projectSessionBoardGetResultV1({ serverId: 'home', sessionId: request.sessionId!, layout: null, ownsSession: true,
          entries: [{ status: 'ready', itemId: 'original', revision, item: sourceItem }], incomplete: false,
          ...(request.itemIds ? { requestedItemIds: request.itemIds } : {}),
          capabilities: { readTranscript: true, editSessionRecords: false }, page: { cursor: null, hasNext: false } });
      }
      writes++;
      return { v: 1, serverId: 'home', sessionId: 's1', destination: null, itemDestination: 'transcript',
        result: { operation: 'upsert_item', itemId: 'copied', outcome: 'created', itemRevision: revision } };
    };
    const executor = createActionExecutor({ sessionBoardAction,
      // Authenticated host attribution, not copy-specific local permission.
      resolveApiTokenGrantSessionMachineId: async () => sourceMachine,
    } as unknown as ActionExecutorDeps);
    const ctx: ActionExecutorContext = { ...context(['session.board.item.upsert']), serverId: 'home', surface: 'cli', authority: 'present_user',
      actionsSettings: normalizeActionsSettingsV1({ v: 1, approvalWaivedSurfaces: { 'session.board.item.upsert': ['cli'] } }) };
    if (!ctx.externalActionCredential?.grant) throw new Error('Expected grant');
    ctx.externalActionCredential.grant.targets = { sessions: ['s1'], machines: ['m-source'] };
    const input = { sessionId: 's1', itemId: 'copied', expectedItemRevision: null, destination: 'transcript',
      copySource: { serverId: 'home', sessionId: 's2', itemId: 'original', expectedItemRevision: revision } };
    sourceMachine = 'm-other';
    expect(await executor.prepare('session.board.item.upsert', input, ctx))
      .toMatchObject({ kind: 'settled', result: { ok: false, errorCode: 'credential_scope_denied' } });
    expect(sourceReads).toEqual([]);
    sourceMachine = 'm-source';
    const prepared = await executor.prepare('session.board.item.upsert', input, ctx);
    expect(prepared.kind, JSON.stringify(prepared)).toBe('ready');
    if (prepared.kind !== 'ready') throw new Error('Expected frozen copy admission');
    expect(sourceReads).toEqual(['s2']);
    // A narrowed grant applies to the next admission; this admitted invocation finishes.
    ctx.externalActionCredential.grant.targets = { sessions: ['s1'], machines: [] };
    expect(await prepared.invocation.run()).toMatchObject({ ok: true });
    expect(sourceReads).toEqual(['s2']);
    expect(writes).toBe(1);
    expect(await executor.prepare('session.board.item.upsert', input, ctx))
      .toMatchObject({ kind: 'settled', result: { ok: false, errorCode: 'credential_scope_denied' } });
    expect(writes).toBe(1);
  });
  it('admits machine-granted persisted Session reads only through authenticated source attribution', async () => {
    const sessionTranscriptGet = async () => ({ ok: true as const, sessionId: 's1', items: [], nextCursor: null, hasMore: false,
      diagnostics: { rawRowsScanned: 0, pagesFetched: 0, scanLimitReached: false, payloadTruncations: 0 } });
    const ctx = context(['session.transcript.get'], []);
    ctx.externalActionTarget = { kind: 'machine', machineId: 'm1' };
    if (!ctx.externalActionCredential?.grant) throw new Error('Expected grant');
    ctx.externalActionCredential.grant.targets = { sessions: [], machines: ['m1'] };
    // The host attribution port models authenticated HTTP, not the grant evaluator.
    let sourceMachineId = 'm1';
    const attributedSessions: string[] = [];
    const executor = createActionExecutor({ sessionTranscriptGet,
      resolveApiTokenGrantSessionMachineId: async ({ sessionId }: { sessionId: string }) => { attributedSessions.push(sessionId); return sourceMachineId; },
    } as unknown as ActionExecutorDeps);
    const read = await executor.execute('session.transcript.get', { sessionId: 's1' }, ctx);
    expect(read.ok ? null : read, JSON.stringify(attributedSessions)).toBeNull();
    const prepared = await executor.prepare('session.transcript.get', { sessionId: 's1' }, ctx);
    expect(prepared.kind).toBe('ready');
    if (prepared.kind !== 'ready') throw new Error('Expected admitted read');
    // Dispatch spends the prepared target admission: zero attribution reads.
    const attributionsAtAdmission = attributedSessions.length;
    expect(await prepared.invocation.run()).toMatchObject({ ok: true });
    expect(attributedSessions).toHaveLength(attributionsAtAdmission);
    const moved = await executor.prepare('session.transcript.get', { sessionId: 's1' }, ctx);
    if (moved.kind !== 'ready') throw new Error('Expected prepared read');
    sourceMachineId = 'm2';
    expect(await moved.invocation.run()).toMatchObject({ ok: true });
    expect(await executor.prepare('session.transcript.get', { sessionId: 's1' }, ctx))
      .toMatchObject({ kind: 'settled', result: { ok: false, errorCode: 'credential_scope_denied' } });
    for (const machineId of ['m2', null]) {
      const denied = createActionExecutor({ sessionTranscriptGet,
        resolveApiTokenGrantSessionMachineId: async () => machineId,
      } as unknown as ActionExecutorDeps);
      expect(await denied.execute('session.transcript.get', { sessionId: 's1' }, ctx))
        .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
      expect(await denied.prepare('session.transcript.get', { sessionId: 's1' }, ctx))
        .toMatchObject({ kind: 'settled', result: { ok: false, errorCode: 'credential_scope_denied' } });
    }
    expect(await createActionExecutor({ sessionTranscriptGet } as unknown as ActionExecutorDeps)
      .execute('session.transcript.get', { sessionId: 's1' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await createActionExecutor({ sessionTranscriptGet,
      resolveApiTokenGrantSessionMachineId: async () => { throw new Error('Network unavailable'); },
    } as unknown as ActionExecutorDeps).execute('session.transcript.get', { sessionId: 's1' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
  });

  it('validates unknown execution policy amendments before producing a Session RPC carrier', () => {
    const amendment: unknown = { command: ['git', 'status'] };
    expect(buildSessionPermissionRespondRpcParamsV1({
      id: 'permission-one', decision: 'allow', execPolicyAmendment: amendment,
    })).toEqual({
      id: 'permission-one', approved: true, decision: 'approved_execpolicy_amendment',
      execPolicyAmendment: { command: ['git', 'status'] },
    });
    for (const invalid of [{ command: 'git status' }, { command: ['git'], unexpected: true }]) {
      expect(() => buildSessionPermissionRespondRpcParamsV1({
        id: 'permission-one', decision: 'allow', execPolicyAmendment: invalid,
      })).toThrow();
    }
  });

  it('admits pass-up without creating an approval or partial answer', () => {
    expect(SessionUserActionAnswerRpcParamsV1Schema.parse({ id: 'q1', disposition: 'pass_up' }))
      .toEqual({ id: 'q1', disposition: 'pass_up' });
    for (const forbidden of [{ approved: true }, { decision: 'approved' }, { answers: { branch: ['dev'] } },
      { updatedPermissions: {} }, { allowedTools: ['Bash'] }, { actor: { sessionId: 'fake' } }]) {
      expect(SessionUserActionAnswerRpcParamsV1Schema.safeParse({ id: 'q1', disposition: 'pass_up', ...forbidden }).success).toBe(false);
    }
  });

  it.each(['approved_for_session', 'abort'] as const)('preserves %s and response metadata at the Session RPC boundary', async (decision) => {
    const requests: SessionPermissionRespondRpcParamsV1[] = [];
    const sessionPermissionRespond: NonNullable<ActionExecutorDeps['sessionPermissionRespond']> = async (args) => {
      requests.push(buildSessionPermissionRespondRpcParamsV1({
        id: args.requestId, turnId: args.turnId,
        decision: args.decision,
        ...('mode' in args ? { mode: args.mode } : {}),
        ...('reason' in args ? { reason: args.reason } : {}),
      }));
      return { ok: true };
    };
    const executor = createActionExecutor({ sessionPermissionRespond } as unknown as ActionExecutorDeps);
    const ctx = context(['session.title.set']);
    // Token approval authority does not waive the Account's separate Action policy.
    ctx.actionsSettings = normalizeActionsSettingsV1({ v: 1,
      approvalWaivedSurfaces: { 'session.permission.respond': ['api'] } });
    if (!ctx.externalActionCredential?.grant) throw new Error('Expected grant');
    ctx.externalActionCredential.grant.approve = true;
    expect(await executor.execute('session.permission.respond', {
      sessionId: 's1', requestId: 'permission-one', turnId: 'turn-one', decision, mode: 'plan', reason: 'human choice',
    }, ctx)).toMatchObject({ ok: true });
    expect(requests).toEqual([{ id: 'permission-one', turnId: 'turn-one', approved: decision !== 'abort',
      decision, mode: 'plan', reason: 'human choice' }]);
  });

  it('checks the parsed spawn binding before dispatch and carries verified launch authorization', async () => {
    const sessionSpawnNew = vi.fn(async () => ({ type: 'success' as const, disposition: 'created' as const,
      sessionId: 'new-session', executionTarget: { serverId: 'home', machineId: 'm1' },
      organizationPlacement: { folderId: 'leads', tagIds: ['inbound'] }, initialInput: { status: 'notRequested' as const } }));
    const executor = createActionExecutor({ sessionSpawnNew } as unknown as ActionExecutorDeps);
    const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const spawnInput = {
      creationKey: 'create-one',
      directory: { kind: 'managed' as const }, agentTarget,
      organizationPlacement: { sectionId: 'leads', tagIds: ['inbound'] },
    };
    const ctx = context(['session.spawn_new']);
    ctx.serverId = 'home';
    if (!ctx.externalActionCredential?.grant) throw new Error('expected grant');
    ctx.externalActionTarget = { kind: 'machine', machineId: 'm1' };
    // The token may start work only on a Machine that its targets name too.
    ctx.externalActionCredential.grant.targets = { sessions: ['s1'], machines: ['m1'] };
    ctx.externalActionCredential.grant.create = {
      machineId: 'm1', agentTargetKey: buildBackendTargetKeyV2(agentTarget), directory: 'managed',
      placement: { folderId: spawnInput.organizationPlacement.sectionId, tagIds: spawnInput.organizationPlacement.tagIds },
    };
    ctx.externalActionExecutionAuthorization = {
      v: 1, token: 'verified-creation-token', binding: {
        ...ctx.externalActionCredential, serverIdentityId: 'home', machineId: 'm1',
        actionId: 'session.spawn_new', requestId: 'request-one', requestEnvelopeDigest: 'a'.repeat(43),
        target: ctx.externalActionTarget,
      },
    };
    expect(await executor.execute('session.spawn_new', { ...spawnInput, directory: { kind: 'path', path: '/workspace/elsewhere' } }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied', details: { reason: 'create_not_granted' } });
    expect(sessionSpawnNew).not.toHaveBeenCalled();
    expect(await executor.execute('session.spawn_new', spawnInput, ctx)).toMatchObject({ ok: true });
    expect(sessionSpawnNew).toHaveBeenCalledWith(expect.objectContaining({
      creationAuthorization: { token: 'verified-creation-token' },
      admittedInput: expect.objectContaining({
        organizationPlacement: { folderId: 'leads', tagIds: ['inbound'] },
      }),
    }));
  });

  it('requires the exact qualified contributed Action id rather than a family grant', async () => {
    const invokeContributedAction = vi.fn(async () => ({ ok: true as const, result: { done: true } }));
    const executor = createActionExecutor({ invokeContributedAction } as unknown as ActionExecutorDeps);
    const input = { action: { pluginId: 'acme.leads', localId: 'update' }, input: {} };
    const ctx = context(['action.invoke']);
    expect(await executor.execute('action.invoke', input, ctx)).toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(invokeContributedAction).not.toHaveBeenCalled();
    if (!ctx.externalActionCredential?.grant) throw new Error('expected grant');
    ctx.externalActionCredential.grant.actions = { families: [], ids: ['acme.leads/actions/update'] };
    expect(await executor.execute('action.invoke', input, ctx)).toMatchObject({ ok: true });
    expect(invokeContributedAction).toHaveBeenCalledOnce();
  });

  it('refuses a Session-restricted grant an omitted declared Session operand instead of substituting its routing target', async () => {
    // An omitted declared operand means an Account-wide read (for example every
    // Session↔PR relation). The routed Session target must not stand in for it.
    const invokeContributedAction = vi.fn(async () => ({ ok: true as const, result: { kind: 'relations', links: [] } }));
    const definition = {
      kindVersion: 1 as const, id: 'acme.links/actions/relations', title: 'Relations', description: 'Read relations',
      safety: 'safe' as const, placements: [], slash: null, bindings: null, examples: null,
      surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false, api: true, plugin: true },
      sessionTarget: { field: 'sessionId', cardinality: 'one' as const },
      inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, additionalProperties: false },
    };
    // The authenticated Home Session lookup is the host boundary that qualifies an exact operand.
    const resolveSessionReference: NonNullable<ActionExecutorDeps['resolveSessionReference']> = async ({ sessionId }) =>
      ({ kind: 'unique', address: { serverId: 'home', sessionId: sessionId ?? '' } });
    const executor = createActionExecutor({ invokeContributedAction, resolveSessionReference,
      listContributedActionDefinitions: () => [definition] } as unknown as ActionExecutorDeps);
    const ctx: ActionExecutorContext = { ...context([definition.id]), serverId: 'home',
      externalActionTarget: { kind: 'session', sessionId: 's1' } };
    const accountWide = { action: { pluginId: 'acme.links', localId: 'relations' }, input: {} };
    expect(await executor.execute('action.invoke', accountWide, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied', details: { reason: 'target_required' } });
    expect(invokeContributedAction).not.toHaveBeenCalled();
    // The same grant still reads its own granted Session; an unrestricted grant keeps the Account-wide read.
    expect(await executor.execute('action.invoke', { ...accountWide, input: { sessionId: 's1' } }, ctx)).toMatchObject({ ok: true });
    if (!ctx.externalActionCredential?.grant) throw new Error('expected grant');
    ctx.externalActionCredential.grant.targets = null;
    expect(await executor.execute('action.invoke', accountWide, ctx)).toMatchObject({ ok: true });
    expect(invokeContributedAction).toHaveBeenCalledTimes(2);
  });

  it('does not let generic plugin wait bypass the exact contributed Action grant', async () => {
    let admitted = false;
    const executor = createActionExecutor({ invokeContributedAction: async () => {
      if (!admitted) throw new Error('Unadmitted plugin handler reached');
      return { ok: true, result: { disposition: 'matched' } };
    } } as unknown as ActionExecutorDeps);
    const ctx = { ...context(['wait']), serverId: 'home' };
    const input = {
      target: { kind: 'plugin_source', serverId: 'home', pluginId: 'acme.checks', sourceId: 'source' },
      condition: { kind: 'plugin', actionLocalId: 'wait/checks', condition: 'checks_passed' },
    };
    expect(await executor.execute('wait', input, ctx)).toMatchObject({ ok: true, result: { disposition: 'permission_denied' } });
    if (!ctx.externalActionCredential?.grant) throw new Error('expected grant');
    ctx.externalActionCredential.grant.actions.ids.push('acme.checks/actions/wait/checks');
    admitted = true;
    expect(await executor.execute('wait', input, ctx)).toMatchObject({ ok: true, result: { disposition: 'matched' } });
  });

  it('refuses an ungranted action at prepare and execute before any host dependency', async () => {
    const sessionStateFieldSet = vi.fn(async () => ({}));
    // Dependencies model host transports. Unused required ports are unreachable in these slices.
    const executor = createActionExecutor({ sessionStateFieldSet } as unknown as ActionExecutorDeps);
    const ctx = context(['session.message.send']);
    expect(await executor.execute('session.title.set', { sessionId: 's1', title: 'hello' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await executor.prepare('session.title.set', { sessionId: 's1', title: 'hello' }, ctx))
      .toMatchObject({ kind: 'settled', result: { ok: false, errorCode: 'credential_scope_denied' } });
    expect(sessionStateFieldSet).not.toHaveBeenCalled();
  });

  it('retains the admitted Action ceiling when a prepared invocation starts', async () => {
    const sessionStateFieldSet = vi.fn(async () => ({ ok: true }));
    const executor = createActionExecutor({ sessionStateFieldSet } as unknown as ActionExecutorDeps);
    const ctx = context(['session.title.set']);
    const prepared = await executor.prepare('session.title.set', { sessionId: 's1', title: 'hello' }, ctx);
    expect(prepared.kind).toBe('ready');
    if (prepared.kind !== 'ready' || !ctx.externalActionCredential?.grant) throw new Error('Expected prepared grant');
    ctx.externalActionCredential.grant.actions = { families: [], ids: ['session.message.send'] };
    // ACTIONS-INTENT-CHALLENGE step 5: captured admission survives preparation;
    // the receiving server authorizes the call with the captured credential.
    expect(await prepared.invocation.run()).toMatchObject({ ok: true });
    expect(sessionStateFieldSet).toHaveBeenCalledOnce();
  });

  it.each([
    { patSurface: 'api', disabledSurface: 'api', allowed: false },
    { patSurface: 'api', disabledSurface: 'agent', allowed: true },
    { patSurface: 'mcp', disabledSurface: 'api', allowed: true },
  ] as const)('uses the signed $patSurface grant for Workflow discovery and execution when $disabledSurface is disabled',
    async ({ patSurface, disabledSurface, allowed }) => {
      const sessionStateFieldSet = vi.fn(async () => ({ ok: true }));
      const executor = createActionExecutor({ sessionStateFieldSet } as unknown as ActionExecutorDeps);
      const actionId = 'session.title.set';
      const target = { kind: 'session' as const, sessionId: 's1' };
      const principal = { accountId: 'a1', principalId: 't1', credentialId: 't1' };
      const grant = ApiTokenGrantV1Schema.parse({
        ...context(['workflow.run.start', actionId]).externalActionCredential!.grant,
        actionPolicy: { [actionId]: { disabledSurfaces: [disabledSurface] } },
      });
      const ctx: ActionExecutorContext = {
        surface: 'agent', authority: 'account_automation', defaultSessionId: target.sessionId,
        externalActionTarget: target,
        externalActionCredential: { ...principal, grant },
        externalActionExecutionAuthorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-root', binding: {
          ...principal, grant, patSurface, target,
          serverIdentityId: 'home', custodianAccountId: 'a1', machineId: 'worker', installationId: 'install',
          actionId: 'workflow.run.start', requestId: 'start', requestEnvelopeDigest: 'a'.repeat(43),
        } }),
        actionCaller: { kind: 'workflowRun', runId: 'run', authorization: {
          principal: { kind: 'api', ...principal }, admittedPermissionCeiling: 'default',
        } },
      };
      const refused = { ok: false, errorCode: 'credential_scope_denied' };
      const spec = await executor.execute('action.spec.get', { id: actionId, includeOutputSchema: false }, ctx);
      expect.soft(spec).toMatchObject(allowed ? { ok: true, result: { actionSpec: { id: actionId } } } : refused);
      const result = await executor.execute(actionId, { sessionId: target.sessionId, title: 'Workflow title' }, ctx);
      expect.soft(result).toMatchObject(allowed ? { ok: true } : refused);
      expect(sessionStateFieldSet).toHaveBeenCalledTimes(allowed ? 1 : 0);
    });

  it('filters discovery and refuses schemas and options for an ungranted action', async () => {
    const executor = createActionExecutor({} as ActionExecutorDeps);
    const ctx = context(['session.message.send']);
    const result = await executor.execute('action.spec.search', { query: 'session', limit: 100 }, ctx);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error('expected discovery');
    expect(result.result).toMatchObject({ actionSpecs: expect.arrayContaining([expect.objectContaining({ id: 'session.message.send' })]) });
    expect(result.result).not.toMatchObject({ actionSpecs: expect.arrayContaining([expect.objectContaining({ id: 'session.title.set' })]) });
    expect(await executor.execute('action.spec.get', { id: 'session.message.send', includeOutputSchema: false }, ctx))
      .toMatchObject({ ok: true, result: { actionSpec: { id: 'session.message.send' } } });
    expect(await executor.execute('action.spec.get', { id: 'session.title.set' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await executor.execute('action.options.resolve', { actionId: 'session.spawn_new', fieldPath: 'permissionMode' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
  });

  it('refuses a permission mode outside the per-input grant before the setter', async () => {
    const sessionPermissionModeSet = vi.fn(async () => ({}));
    const executor = createActionExecutor({ sessionPermissionModeSet } as unknown as ActionExecutorDeps);
    const ctx = context(['session.permission_mode.set']);
    if (!ctx.externalActionCredential?.grant) throw new Error('expected grant');
    ctx.externalActionCredential.grant.permissionModes = ['default'];
    expect(await executor.execute('session.permission_mode.set', { sessionId: 's1', permissionMode: 'bypassPermissions' }, ctx))
      .toMatchObject({ ok: false, errorCode: 'permission_mode_not_granted' });
    expect(sessionPermissionModeSet).not.toHaveBeenCalled();
  });

  it('does not disclose dynamic options through an unbound source id', async () => {
    const agentsBackendsList = vi.fn(async () => ({ items: [] }));
    const executor = createActionExecutor({ agentsBackendsList } as unknown as ActionExecutorDeps);
    expect(await executor.execute('action.options.resolve', { optionsSourceId: 'agents.backends.enabled' }, context(['session.title.set'])))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await executor.execute('action.options.resolve', {
      optionsSourceId: 'agents.backends.enabled', fieldPath: 'agentTarget',
    }, context(['session.title.set'])))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(await executor.execute('action.options.resolve', {
      actionId: 'session.title.set', fieldPath: 'title', optionsSourceId: 'agents.backends.enabled',
    }, context(['session.title.set'])))
      .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    expect(agentsBackendsList).not.toHaveBeenCalled();
  });
});
