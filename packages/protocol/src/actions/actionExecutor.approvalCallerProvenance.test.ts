import { NO_TEAM_MEMBERSHIP_CAPABILITIES_V1, TeamMembershipV1Schema } from '../teams/membership.js';
import { ActionIdSchema } from './actionIds.js';
import { describe, expect, it, vi } from 'vitest';
import tweetnacl from 'tweetnacl';

import {
  ApprovalRequestV1Schema,
  ApprovalRequestV2Schema,
  StoredApprovalRequestSchema,
  ApprovalExecutionOriginV1Schema,
  type ApprovalRequest,
  type ApprovalRequestV1,
} from '../approvals/approvalRequestV1.js';
import { buildApprovalExecutionOriginV1 } from './actionExecutor.js';
import { createActionExecutorWithEmptyAutomationPort as createActionExecutor } from './executor/actionAutomationAdmission.testkit.js';
import { getActionSpec } from './actionSpecs.js';
import { createWorkflowAccountRunActionOwner, type WorkflowAccountRunActionDeps } from './executor/workflowRunActions.js';
import { createWorkflowActionExecutor } from './executor/workflowAccountActions.js';
import { createWorkflowDefinitionActions } from './executor/workflowDefinitions.js';
import { WorkflowRunSummaryV1Schema } from '../workflows/workflowProgressV1.js';
import { openWorkflowAcceptedSnapshotStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } from '../workflows/workflowStoredContentV1.js';
import type { ActionExecutorContext, ActionExecutorDeps } from './executor/types.js';
import type { ExternalActionExecutionAuthorizationV1, ExternalActionTargetV1 } from './externalActionApi.js';
import { ApiTokenGrantV1Schema } from '../auth/apiTokenGrant.js';
import { SessionAgentSpawnPolicyV1Schema } from '../account/settings/accountSettings.js';
import { ActionsSettingsV1Schema } from './actionSettings.js';
import { materializeActionRequestAttributionV1 } from './actionRequestAttributionV1.js';
import type { AgentStartContextV1 } from '../account/settings/admitAgentStartV1.js';
import {
  signExternalActionApprovalInputV1,
  verifyExternalActionApprovalInputV1,
} from './externalActionExecutionAuthorization.js';

const sessionSpawnInput = {
  creationKey: 'plugin-approval-1',
  executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
  directory: { kind: 'path', path: '/workspace/project' },
  organizationPlacement: { sectionId: null, tagIds: [] },
  agentTarget: {
    kind: 'agent',
    identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
  },
  initialInput: { text: 'Inspect this repository.' },
} as const;

// The Workflow host binds an admitted starter to the actual origin Session.
// Run identity and accepted execution authorization alone do not identify a person.
const workflowRequesterAttribution = materializeActionRequestAttributionV1({
  requestRef: 'workflow-person-request',
  requester: { serverId: 'server-1', accountId: 'account-1' },
  persona: { serverId: 'server-1', sessionId: 'session-1' },
  origin: null,
});

describe('createActionExecutor (durable plugin approval caller provenance)', () => {
  it('uses the admitted controller when resuming a person’s prepared repository Start', async () => {
    const runId = '742b74f6-d187-4a43-96bf-32b270e9f99f';
    const machineId = 'machine';
    const accountId = 'account';
    const project = { machineId, directory: '/repo', workspaceRefId: 'checkout' };
    const path = '.happier/workflows/review.yaml';
    const workflow = `repo:${path}`;
    const unavailable = async (): Promise<never> => { throw new Error('unexpected_boundary'); };
    const definitions = createWorkflowDefinitionActions({
      artifactStore: { read: unavailable, list: unavailable, create: unavailable, update: unavailable, delete: unavailable },
      encodeListCursor: row => row.artifactId, assertDefinitionWriteAllowed: unavailable,
    });
    const run = WorkflowRunSummaryV1Schema.parse({ id: runId, sourceArtifactId: null,
      attentionRequired: false, failureUnseen: false, invocationAttentionRequired: false, attentionSeenFailureAt: null, finishedAt: null,
      ownerAccountId: accountId, visibleTeamId: null, origin: { kind: 'direct' }, state: 'queued', revision: 0,
      machineId, workflowCustodyState: 'pending', originDeliveryAckRevision: null,
      availability: { pause: true, resumeBoundary: false, restoreWorkspace: false, cancel: true, inspectExecution: false, disabledReasons: [] },
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
    let acceptedEnvelope: string | undefined;
    let storedRequest: ApprovalRequest | null = null;
    let available = true;
    const owner = createWorkflowAccountRunActionOwner({
      definitions, resolveAccountId: async () => accountId,
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: () => { throw new Error('plain_account_does_not_need_keys'); },
      normalizeAbsolutePath: directory => directory.startsWith('/') ? directory : null,
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      admitProjectWorkspace: async () => {
        if (!available) return { ok: false, code: 'workspace_unavailable' };
        return { ok: true, prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { ...project, checkoutRootPath: '/repo' } } }),
          openRepository: async () => ({ get: async () => ({
            workflow, path, digest: 'c'.repeat(64), consent: 'review_required', yaml: 'reviewed',
            document: { kind: 'happier.workflow', version: 1, definition: { version: 1, inputs: [], defaults: {},
              blocks: [{ kind: 'wait', id: 'wait', document: { text: 'Review', references: [], attachments: [] } }] } },
          }) }) };
      },
      storage: { execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        acceptedEnvelope = String(operation.acceptedEnvelope);
        return { kind: 'created', run };
      } },
    });
    const workflowAction = createWorkflowActionExecutor({ definitions, runs: owner, isWorkflowFeatureEnabled: () => true });
    const deps = {
      approvalsCreate: async ({ request }) => { storedRequest = ApprovalRequestV2Schema.parse(request); return { artifactId: 'repo-review' }; },
      approvalsGet: async () => storedRequest,
      approvalsUpdate: async ({ request }) => { storedRequest = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
      workflowAction,
      prepareHostReviewedChildren: async ({ actionId, input, context }) => actionId === 'workflow.run.start'
        ? workflowAction.prepareStartApproval({ actionId, input: getActionSpec('workflow.run.start').inputSchema.parse(input), context }, {}) : null,
    } satisfies Pick<ActionExecutorDeps, 'approvalsCreate' | 'approvalsGet' | 'approvalsUpdate' | 'isApprovalExecutionOriginCurrent'
      | 'workflowAction' | 'prepareHostReviewedChildren'>;
    const executor = createActionExecutor(deps as unknown as ActionExecutorDeps);
    const person: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: accountId, serverId: 'home', serverIdentityId: 'identity', callerPermissionMode: null,
      externalActionTarget: { kind: 'machine', machineId, project } };
    expect(await executor.execute('workflow.run.start', { runId, source: { kind: 'repo', workflow } },
      { ...person, actionRequestId: 'start' })).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(storedRequest).toMatchObject({ preview: { hostReviewedChildren: { children: [] } } });
    available = false;
    const approved = await executor.execute('approval.request.decide', { artifactId: 'repo-review', decision: 'approve' },
      { ...person, actionRequestId: 'decision' });
    expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
    expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId, runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
    })).toMatchObject({ kind: 'available', content: { source: { kind: 'repo', workflow, digest: 'c'.repeat(64) } } });
  });

  it('replays a fixed-client Find proposal as the deciding person while retaining its Session provenance', async () => {
    let stored: ApprovalRequest | null = null;
    const originalRequester = materializeActionRequestAttributionV1({
      requestRef: 'original-person-input', requester: { serverId: 'identity', accountId: 'account' },
      persona: { serverId: 'identity', sessionId: 'origin-session' }, origin: null,
    });
    const mountedClientInvocations: ActionExecutorContext[] = [];
    const executor = createActionExecutor({
      // Artifact persistence, mounted client delivery and Session delivery are
      // boundaries; approval admission, origin validation and replay stay real.
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { artifactId: 'find-proposal' }; },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
      uiFindAction: async ({ context }) => {
        mountedClientInvocations.push(context);
        return { ok: true, result: { status: 'idle' } };
      },
      sessionSendMessage: async input => ({ status: 'accepted', localId: input.localId }),
    });
    const proposed = await executor.execute('ui.find', { op: 'close' }, {
      surface: 'agent', authority: 'account_automation', serverId: 'home', serverIdentityId: 'identity',
      runtimeAccountId: 'account', defaultSessionId: 'origin-session', actionRequestId: 'find-request',
      actionCaller: { kind: 'session', sessionId: 'origin-session', starterDepth: 0, turnDepth: 0 },
      actionRequestAttributionV1: originalRequester,
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: {
        'ui.find': { approvalRequiredSurfaces: ['agent'] },
      } }),
    });
    expect(proposed, JSON.stringify(proposed)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(mountedClientInvocations).toEqual([]);
    expect(await executor.execute('approval.request.decide', { artifactId: 'find-proposal', decision: 'approve' }, {
      surface: 'ui', authority: 'present_user', serverId: 'home', serverIdentityId: 'identity',
      runtimeAccountId: 'account', actionCaller: { kind: 'host' },
    })).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true, result: { status: 'idle' } } } });
    expect(mountedClientInvocations).toMatchObject([{
      surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'account', actionRequestAttributionV1: originalRequester,
    }]);
    expect(stored).toMatchObject({ executionOriginV1: {
      caller: { kind: 'session', sessionId: 'origin-session' }, actionRequestAttributionV1: originalRequester,
    } });
  });
  it('retains client placement when a person approves a Session public-link proposal from the CLI', async () => {
    let stored: ApprovalRequest | null = null;
    const executor = createActionExecutor({
      // Artifact persistence, origin currentness and the answering-client transport
      // are boundaries; proposal parsing, placement and approval replay stay real.
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { artifactId: 'private-link-proposal' }; },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
      clientActionExecute: async () => ({ ok: false, errorCode: 'unavailable', error: 'unavailable' }),
      sessionSendMessage: async input => ({ status: 'accepted', localId: input.localId }),
    });
    expect(await executor.execute('artifact.public_link.create', { artifactId: 'document', audience: 'anonymous' }, {
      surface: 'agent', authority: 'account_automation', serverId: 'home', serverIdentityId: 'identity',
      runtimeAccountId: 'account', defaultSessionId: 'origin-session', actionRequestId: 'private-link-request',
      actionCaller: { kind: 'session', sessionId: 'origin-session', starterDepth: 0, turnDepth: 0 },
    })).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(await executor.execute('approval.request.decide', { artifactId: 'private-link-proposal', decision: 'approve' }, {
      surface: 'cli', authority: 'present_user', serverId: 'home', serverIdentityId: 'identity',
      runtimeAccountId: 'account', actionCaller: { kind: 'host' },
    })).toMatchObject({ ok: true, result: { status: 'failed', execution: { ok: false, errorCode: 'unavailable' } } });
  });
  it.each(['reject', 'cancel'] as const)('withdraws an own pending approval with terminal automation using %s and refuses another Account', async decision => {
    let stored: ApprovalRequest | null = null;
    let effects = 0;
    const executor = createActionExecutor({
      // Artifact persistence and the Session writer are the only substituted boundaries.
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { artifactId: 'pending-withdrawal' }; },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
      sessionStateFieldSet: async () => { effects++; return { ok: true }; },
    });
    const context: ActionExecutorContext = { surface: 'cli', authority: 'account_automation', serverId: 'profile',
      serverIdentityId: 'home', runtimeAccountId: 'owner', actionCaller: { kind: 'host' },
      actionRequestId: 'pending-change', actionRequestAttributionV1: materializeActionRequestAttributionV1({
        requestRef: 'pending-change', requester: { serverId: 'home', accountId: 'owner' },
        persona: { serverId: 'home', sessionId: 'session' }, origin: null,
      }),
      defaultSessionId: 'session', defaultSessionMachineId: 'machine',
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.title.set': { approvalRequiredSurfaces: ['cli'] } } }),
    };
    const proposed = await executor.execute('session.title.set', { title: 'Pending change' }, context);
    expect(proposed, JSON.stringify(proposed)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(stored).toMatchObject({ status: 'open' });
    expect(await executor.execute('approval.request.decide', { artifactId: 'pending-withdrawal', decision },
      { ...context, runtimeAccountId: 'another-account' })).toMatchObject({ ok: false });
    expect(stored).toMatchObject({ status: 'open' });
    expect(await executor.execute('approval.request.decide', { artifactId: 'pending-withdrawal', decision }, context))
      .toMatchObject({ ok: true, result: { status: decision === 'reject' ? 'rejected' : 'canceled' } });
    expect(effects).toBe(0);
  });
  it('replays an omitted Session operand against the approval origin on another focused device', async () => {
    let stored: ApprovalRequest | null = null;
    const renamedSessions: string[] = [];
    const deliveries: Parameters<NonNullable<ActionExecutorDeps['sessionSendMessage']>>[0][] = [];
    const cause = materializeActionRequestAttributionV1({ requestRef: 'original-person-input',
      requester: { serverId: 'creator-profile', accountId: 'account' },
      persona: { serverId: 'creator-profile', sessionId: 'origin-session' }, origin: null });
    // Artifact persistence, current-origin authorization and the Session write
    // adapter are boundaries; proposal admission and replay remain real.
    const executor = createActionExecutor({
      approvalsCreate: async ({ request }) => {
        stored = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { artifactId: 'origin-session-proposal' };
      },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
      sessionStateFieldSet: async ({ sessionId }) => { renamedSessions.push(sessionId); return { ok: true }; },
      sessionSendMessage: async input => { deliveries.push(input); return { status: 'accepted', localId: input.localId }; },
    });
    expect(await executor.execute('session.title.set', { title: 'Review the API' }, {
      surface: 'agent', authority: 'account_automation', serverId: 'creator-profile',
      serverIdentityId: 'same-home', runtimeAccountId: 'account', actionRequestId: 'title-proposal',
      actionRequestAttributionV1: cause,
      defaultSessionId: 'origin-session', defaultSessionMachineId: 'machine',
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: {
        'session.title.set': { approvalRequiredSurfaces: ['agent'] },
      } }),
      actionCaller: { kind: 'session', sessionId: 'origin-session', starterDepth: 0, turnDepth: 0 },
    })).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(stored).toMatchObject({ actionArgs: { title: 'Review the API' } });
    expect(ApprovalRequestV2Schema.parse(stored).actionArgs).not.toHaveProperty('sessionId');
    expect(renamedSessions).toEqual([]);
    expect(await executor.execute('approval.request.decide', {
      artifactId: 'origin-session-proposal', decision: 'approve',
    }, { surface: 'ui', authority: 'present_user', serverId: 'approver-profile',
      serverIdentityId: 'same-home', runtimeAccountId: 'account', defaultSessionId: 'other-focused-session',
      actionRequestAttributionV1: { ...cause, requestRef: 'reviewer-input',
        persona: { serverId: 'approver-profile', sessionId: 'other-focused-session' } },
      callerPermissionMode: 'yolo' }))
      .toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(renamedSessions).toEqual(['origin-session']);
    // Persisted terminal delivery receipts deduplicate subsequent replays.
    expect(await executor.replayApprovedApprovalRequest({ artifactId: 'origin-session-proposal', callerAuthority: 'present_user',
      currentAccount: { accountId: 'account', serverId: 'approver-profile', serverIdentityId: 'same-home' } }))
      .toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(deliveries).toHaveLength(1);
    // When the receipt was not persisted yet, replay retries delivery with the
    // same originating Session attribution and none of the reviewer's context.
    stored = stored && stored.v === 2 ? { ...stored, delivery: undefined } : stored;
    expect(await executor.replayApprovedApprovalRequest({ artifactId: 'origin-session-proposal', callerAuthority: 'present_user',
      currentAccount: { accountId: 'account', serverId: 'approver-profile', serverIdentityId: 'same-home' } }))
      .toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(deliveries).toMatchObject(Array.from({ length: 2 }, () => ({ sessionId: 'origin-session', localId: 'approval-result:origin-session-proposal',
      callerSurface: 'mcp', actionCaller: { kind: 'host' }, reply: 'none',
      context: { authority: 'account_automation', actionRequestAttributionV1: cause } })));
    for (const delivery of deliveries) {
      expect(delivery.context).not.toHaveProperty('callerPermissionMode');
      expect(delivery.context).not.toHaveProperty('defaultSessionId');
    }
    for (const current of [
      { runtimeAccountId: 'another-account', serverIdentityId: 'same-home' },
      { runtimeAccountId: 'account', serverIdentityId: 'another-home' },
    ]) {
      expect(await executor.execute('approval.request.decide', { artifactId: 'origin-session-proposal', decision: 'approve' }, {
        surface: 'ui', authority: 'present_user', serverId: 'approver-profile', ...current,
      })).toMatchObject({ ok: false, errorCode: 'approval_context_unavailable' });
    }
    expect(deliveries).toHaveLength(2);
    expect(renamedSessions).toEqual(['origin-session']);
  });

  it.each(['ui', 'cli'] as const)('retains an unsigned %s Settings invocation target independently of Account storage', surface => {
    const actionId = 'plugins.settings.set' as const;
    const input = { pluginId: 'happier.agent.claude', localId: 'claudeRemoteDebugEnabled',
      scope: { kind: 'account' }, target: { kind: 'account' }, value: false, expectedRevision: '45' };
    const origin = buildApprovalExecutionOriginV1({ actionId, input, targetSessionId: null,
      context: { surface, authority: surface === 'ui' ? 'present_user' : 'account_automation',
        serverId: 'profile-1', runtimeAccountId: 'account-1', actionRequestId: 'settings-request',
        externalActionTarget: { kind: 'machine', machineId: 'machine-1' } },
    });
    expect(origin).toMatchObject({ actionId, machineId: 'machine-1', target: { kind: 'machine', machineId: 'machine-1' } });
    expect(ApprovalExecutionOriginV1Schema.safeParse(origin).success).toBe(true);
  });
  it.each(['agent', 'mcp'] as const)('admits %s discussion read-state as a present-user request and replays the exact private cursor', async surface => {
    let stored: ApprovalRequest | null = null;
    const executed: Array<{ authority: ActionExecutorContext['authority']; input: unknown }> = [];
    const executor = createActionExecutor({
      // Artifact persistence and the Discussion HTTP adapter are the boundaries;
      // catalog admission, approval routing and replay remain real.
      approvalsCreate: async ({ request }) => {
        stored = ApprovalRequestV2Schema.parse(request);
        return { artifactId: 'discussion-read-approval' };
      },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => {
        stored = ApprovalRequestV2Schema.parse(request);
        return { ok: true };
      },
      isApprovalExecutionOriginCurrent: async () => true,
      discussionAction: async ({ input, context }) => {
        executed.push({ authority: context.authority, input });
        return { v: 1, serverId: 'home-1',
          cursor: { discussionId: 'discussion-1', lastReadSeq: 7, didChange: true } };
      },
    });
    const input = { discussionId: 'discussion-1', lastReadSeq: 7 };
    expect(await executor.execute('discussion.read_state.set', input, {
      surface, authority: 'account_automation', serverId: 'home-1', runtimeAccountId: 'account-1',
      defaultSessionId: 'session-1', defaultSessionMachineId: 'machine-1', actionRequestId: 'discussion-read-request',
    })).toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'discussion-read-approval' } });
    expect(executed).toEqual([]);
    expect(stored).toMatchObject({ actionId: 'discussion.read_state.set', actionArgs: input });
    const decision = await executor.execute('approval.request.decide', {
      artifactId: 'discussion-read-approval', decision: 'approve',
    }, { surface: 'ui', authority: 'present_user', serverId: 'home-1', runtimeAccountId: 'account-1' });
    expect(decision, JSON.stringify(decision))
      .toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true,
        result: { cursor: { discussionId: 'discussion-1', lastReadSeq: 7, didChange: true } } } } });
    expect(executed).toEqual([{ authority: 'present_user', input }]);
  });

  it.each(['api', 'cli', 'agent', 'mcp'] as const)('retains %s invocation custody for Account Plugin Settings without changing the storage target', surface => {
    const actionId = 'plugins.settings.set' as const;
    const input = { pluginId: 'happier.agent.claude', localId: 'claudeUnifiedTerminalEnabled',
      scope: { kind: 'account' }, target: { kind: 'account' }, value: true, expectedRevision: '7' };
    const grant = ApiTokenGrantV1Schema.parse({ v: 1, actions: { families: [], ids: [actionId] },
      targets: { sessions: [], machines: ['machine-1'] }, approve: false, origins: [], models: null, permissionModes: null, create: null });
    const authorization: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'signed-invocation', binding: {
      serverIdentityId: 'home-1', accountId: 'account-1', principalId: 'account-1',
      credentialId: '00000000-0000-4000-8000-000000000001', machineId: 'machine-1',
      custodianAccountId: 'account-1', installationId: 'installation-1', actionId, requestId: 'settings-request',
      requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine-1' }, grant,
    } };
    const { principalId: _principalId, credentialId: _credentialId, grant: _grant, ...accountBinding } = authorization.binding;
    const context: ActionExecutorContext = surface !== 'agent' ? {
      surface, authority: 'account_automation', serverId: 'profile-1', actionRequestId: 'settings-request',
      ...(surface === 'api' ? { externalActionCredential: { accountId: 'account-1', principalId: 'account-1',
        credentialId: authorization.binding.credentialId, grant } } : { runtimeAccountId: 'account-1' }),
      externalActionExecutionAuthorization: surface === 'api' ? authorization : {
        ...authorization, binding: { ...accountBinding, authentication: { kind: 'terminal', tokenEpoch: 1 } },
      },
      externalActionTarget: authorization.binding.target,
      signExternalActionApprovalInput: () => 'a'.repeat(86),
    } : {
      surface: 'agent', authority: 'account_automation', serverId: 'profile-1', actionRequestId: 'settings-request',
      defaultSessionId: 'session-1', defaultSessionMachineId: 'machine-1',
      actionCaller: { kind: 'session', sessionId: 'session-1', starterDepth: 0, turnDepth: 0 },
    };
    const origin = buildApprovalExecutionOriginV1({ actionId, input, context,
      targetSessionId: surface === 'agent' ? 'session-1' : null });
    expect(origin).toMatchObject({ machineId: 'machine-1', actionId });
    expect(ApprovalExecutionOriginV1Schema.safeParse(origin).success).toBe(true);
    if (surface === 'mcp') {
      const request = { v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
        createdBy: { surface }, requestedSurface: surface, approval: { flow: 'blocking', result: 'required' },
        actionId, actionArgs: input, summary: 'Review the Settings change', executionOriginV1: origin };
      const stored = StoredApprovalRequestSchema.parse(JSON.parse(JSON.stringify(request)));
      expect(stored).toMatchObject({ requestedSurface: 'mcp', createdBy: { surface: 'mcp' },
        executionOriginV1: { authority: 'account_automation', surface: 'ui', caller: { kind: 'host' },
          externalActionExecutionAuthorization: context.externalActionExecutionAuthorization } });
      // A descriptive nested caller is not a way to relabel an unsigned or
      // present-user invocation, or to substitute the Home-admitted target.
      expect(StoredApprovalRequestSchema.safeParse({ ...request,
        executionOriginV1: { ...origin, externalActionExecutionAuthorization: undefined, externalActionInputSignature: undefined } }).success).toBe(false);
      expect(StoredApprovalRequestSchema.safeParse({ ...request,
        executionOriginV1: { ...origin, authority: 'present_user' } }).success).toBe(false);
      expect(StoredApprovalRequestSchema.safeParse({ ...request,
        executionOriginV1: { ...origin, target: { kind: 'machine', machineId: 'another-machine' } } }).success).toBe(false);
    }
    const accountOnly = buildApprovalExecutionOriginV1({ actionId, input, targetSessionId: null,
      context: { surface: 'ui', authority: 'present_user', serverId: 'profile-1', actionRequestId: 'account-only' },
    });
    expect(accountOnly).toMatchObject({ actionId, serverId: 'profile-1' });
    expect(accountOnly?.machineId).toBeUndefined();
  });
  it.each([false, true])('captures input-dependent Provider machine placement without turning Account configuration into machine work (reviewed=%s)', reviewed => {
    const input = {
      action: 'createContribution' as const, connectionId: 'pc_reviewed', contributionKey: 'example.provider/source',
      displayName: null, savedSecretId: null, enable: false,
      // A machine hint alone does not make Account configuration machine-bound.
      machineId: 'machine-reviewed',
      ...(reviewed ? { authoringReview: { candidateId: 'discovery-candidate:v1:test', fingerprint: 'authoring-review:v1:test',
        revision: 1, endpointOverrides: [] } } : {}),
    };
    const actionId = 'providers.connections.create_contribution';
    const admittedInput = getActionSpec(actionId).inputSchema.parse(input);
    // Real placement/spec/input parsing produce the origin, then its exact
    // strict consumer accepts it. The UI seam suite covers durable execution.
    const origin = ApprovalExecutionOriginV1Schema.parse(buildApprovalExecutionOriginV1({
      actionId, input: admittedInput, targetSessionId: null,
      context: { surface: 'ui', authority: 'present_user', serverId: 'home-provider', runtimeAccountId: 'account-provider',
        actionRequestId: 'provider-create-request' },
    }));
    expect(origin.machineId).toBe(reviewed ? input.machineId : undefined);
  });
  it.each([
    { homeCurrent: true, surface: 'ui' }, { homeCurrent: false, surface: 'ui' },
    { homeCurrent: true, surface: 'cli' }, { homeCurrent: false, surface: 'cli' },
  ] as const)('routes unsigned Account replay through the deciding profile only after Home verification ($surface/$homeCurrent)', async ({ homeCurrent, surface }) => {
    let stored: ApprovalRequest | null = null;
    const updates: ApprovalRequest[] = [];
    const contexts: ActionExecutorContext[] = [];
    const deps = {
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { artifactId: 'relation-approval' }; },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); updates.push(stored); return { ok: true }; },
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['session.manager.set']: { approvalRequiredSurfaces: [context.surface ?? 'ui'] } } }),
      // Home/Account authentication and the relation HTTP writer are system boundaries.
      isApprovalExecutionOriginCurrent: async ({ reportStale }) => {
        if (!homeCurrent) reportStale?.('home_changed');
        return homeCurrent;
      },
      sessionManagerSet: async ({ context, sessionId, managerSessionId }) => {
        contexts.push(context);
        return context.serverId === 'app-profile'
          ? { ok: true, sessionId, managerSessionId, attachedAt: 1 }
          : { ok: false, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
      },
    } satisfies Pick<ActionExecutorDeps, 'approvalsCreate' | 'approvalsGet' | 'approvalsUpdate'
      | 'readActionsSettings' | 'isApprovalExecutionOriginCurrent' | 'sessionManagerSet'>;
    const executor = createActionExecutor(deps as unknown as ActionExecutorDeps);
    expect(await executor.execute('session.manager.set', {
      sessionId: 'worker', managerSessionId: 'lead', expectedManagerSessionId: null,
    }, { surface: 'cli', authority: 'account_automation', serverId: 'cli-profile',
      serverIdentityId: 'srv_same_home', runtimeAccountId: 'account', actionCaller: { kind: 'host' },
      actionRequestId: 'attach-request' })).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    const result = await executor.execute('approval.request.decide', { artifactId: 'relation-approval', decision: 'approve' }, {
      surface, authority: 'present_user', serverId: 'app-profile',
      serverIdentityId: 'srv_same_home', runtimeAccountId: 'account',
    });
    expect(result).toMatchObject(homeCurrent
      ? { ok: true, result: { status: 'executed', execution: { ok: true } } }
      : { ok: false, errorCode: 'approval_stale', effectAttempted: false, details: { reason: 'home_changed' } });
    expect(contexts).toMatchObject(homeCurrent ? [{ serverId: 'app-profile', surface, authority: 'present_user', actionCaller: { kind: 'host' } }] : []);
    expect(stored).toMatchObject({ status: homeCurrent ? 'executed' : 'approved',
      executionOriginV1: { serverId: 'cli-profile', requestId: 'attach-request' } });
    if (!homeCurrent) {
      // A pre-claim refusal cannot settle consent owned by another executor.
      expect(updates.map(request => request.status)).toEqual(['approved']);
      expect(stored).toEqual(updates[0]);
    }
  });

  it('persists the complete authenticated Session caller for an approved Account mutation', async () => {
    let stored: ApprovalRequest | null = null;
    const caller = { kind: 'session', sessionId: 'parent-1', starterDepth: 2, turnDepth: 3 } as const;
    const deps = {
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request))); return { artifactId: 'session-mutation' }; },
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }),
    } satisfies Pick<ActionExecutorDeps, 'approvalsCreate' | 'readActionsSettings'>;
    const executor = createActionExecutor(deps as unknown as ActionExecutorDeps);
    expect(await executor.execute('teams.update', { v: 1, teamId: 'team-1', name: 'Session proposal' }, {
      surface: 'agent', authority: 'account_automation', serverId: 'server-1', runtimeAccountId: 'account-1',
      actionRequestId: 'session-mutation', actionCaller: caller, defaultSessionId: caller.sessionId,
      callerPermissionMode: 'default',
    })).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(stored).toMatchObject({ executionOriginV1: { caller } });
  });

  it.each([false, true])('replays original Session depths while rechecking current depth policy (tightened=%s)', async (tightened) => {
    let stored: ApprovalRequest | null = null;
    const caller = { kind: 'session', sessionId: 'parent-1', starterDepth: 2, turnDepth: 3 } as const;
    let current: AgentStartContextV1 = { caller, baseline: { machineId: 'machine-1', directory: '/workspace/project' },
      ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'default' };
    const createdSessions: Parameters<NonNullable<ActionExecutorDeps['sessionSpawnNew']>>[0][] = [];
    const deps = {
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request))); return { artifactId: 'session-start' }; },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request))); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['session.spawn_new']: { approvalRequiredSurfaces: [context.surface ?? 'ui'] } } }),
      resolveAgentStartContext: async () => current,
      sessionSpawnNew: async (args) => { createdSessions.push(args); return { type: 'success', disposition: 'created', sessionId: 'child-1',
        executionTarget: sessionSpawnInput.executionTarget, organizationPlacement: sessionSpawnInput.organizationPlacement,
        initialInput: { status: 'accepted', localId: 'initial-1' } }; },
      sessionSendMessage: async ({ localId }) => ({ status: 'accepted', localId }),
    } satisfies Pick<ActionExecutorDeps, 'approvalsCreate' | 'approvalsGet' | 'approvalsUpdate'
      | 'isApprovalExecutionOriginCurrent' | 'readActionsSettings' | 'resolveAgentStartContext' | 'sessionSpawnNew' | 'sessionSendMessage'>;
    const executor = createActionExecutor(deps as unknown as ActionExecutorDeps);
    expect(await executor.execute('session.spawn_new', sessionSpawnInput, {
      surface: 'agent', authority: 'account_automation', serverId: 'server-1', runtimeAccountId: 'account-1',
      defaultSessionId: caller.sessionId, actionRequestId: 'session-start', actionCaller: caller, callerPermissionMode: 'default',
    })).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(stored).toMatchObject({ executionOriginV1: { caller } });
    expect(createdSessions).toEqual([]);
    current = { ...current, caller: { ...caller, starterDepth: 0, turnDepth: 0 }, workDepthLimit: tightened ? 3 : 4 };
    expect(await executor.execute('approval.request.decide', { artifactId: 'session-start', decision: 'approve' }, {
      surface: 'ui', authority: 'present_user', serverId: 'server-1', runtimeAccountId: 'account-1',
      agentStartContext: { ...current, caller: { ...caller, sessionId: 'approver-session' } }, callerPermissionMode: 'yolo',
    })).toMatchObject({ ok: true, result: tightened
      ? { status: 'failed', execution: { ok: false, errorCode: 'work_depth_exceeded' } }
      : { status: 'executed', execution: { ok: true } } });
    expect(createdSessions).toMatchObject(tightened ? [] : [{ actionCaller: caller, workDepth: 4, originSessionId: caller.sessionId }]);
  });

  it.each([
    { kind: 'session', sessionId: 'parent-1' },
    { kind: 'session', sessionId: 'parent-1', starterDepth: 0, turnDepth: -1 },
    { kind: 'session', sessionId: 'parent-1', starterDepth: 0, turnDepth: 0, workDepth: 0 },
  ])('refuses malformed Session provenance before durable capture: %j', async (caller) => {
    const requests: ApprovalRequest[] = [];
    const deps = { approvalsCreate: async ({ request }) => { requests.push(request); return { artifactId: 'invalid' }; },
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }) } satisfies Pick<ActionExecutorDeps, 'approvalsCreate' | 'readActionsSettings'>;
    const executor = createActionExecutor(deps as unknown as ActionExecutorDeps);
    expect(await executor.execute('teams.update', { v: 1, teamId: 'team-1', name: 'Forged' }, {
      surface: 'agent', authority: 'account_automation', serverId: 'server-1', runtimeAccountId: 'account-1',
      actionRequestId: 'invalid', actionCaller: caller as unknown as NonNullable<ActionExecutorContext['actionCaller']>, callerPermissionMode: 'default',
    })).toMatchObject({ ok: false, errorCode: 'approval_origin_unavailable' });
    expect(requests).toEqual([]);
  });

  it.each([
    { initiatingCaller: { kind: 'host' }, startedBy: 'user' },
    { initiatingCaller: { kind: 'session', sessionId: 'agent-origin', starterDepth: 1, turnDepth: 2 }, startedBy: 'agent' },
  ] as const)('freezes $startedBy starter through durable plugin Workflow approval and replay', async ({ initiatingCaller, startedBy }) => {
    const runId = '99999999-9999-4999-8999-999999999999';
    let acceptedEnvelope: string | undefined;
    const callingRuns: (string | undefined)[] = [];
    let storedRequest: ApprovalRequest | null = null;
    const run = WorkflowRunSummaryV1Schema.parse({ id: runId, sourceArtifactId: null,
      attentionRequired: false, failureUnseen: false, invocationAttentionRequired: false, attentionSeenFailureAt: null, finishedAt: null,
      ownerAccountId: 'account-1', visibleTeamId: null, origin: { kind: 'direct' }, state: 'queued', revision: 0,
      machineId: 'machine-1', workflowCustodyState: 'pending', originDeliveryAckRevision: null,
      availability: { pause: true, resumeBoundary: false, restoreWorkspace: false, cancel: true, inspectExecution: false, disabledReasons: [] },
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
    const workflowDeps: WorkflowAccountRunActionDeps = {
      resolveAccountId: async () => 'account-1',
      storage: { execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        acceptedEnvelope = String(operation.acceptedEnvelope);
        return { kind: 'created', run };
      } },
      definitions: { get: async () => { throw new Error('inline_definition_only'); } },
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      normalizeAbsolutePath: directory => directory.startsWith('/') ? directory : null,
      randomBytes: () => { throw new Error('plain_account_does_not_need_keys'); },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    };
    const owner = createWorkflowAccountRunActionOwner(workflowDeps);
    const approvalDeps = {
      approvalsCreate: async ({ request }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { artifactId: 'workflow-starter-approval' };
      },
      approvalsGet: async () => storedRequest,
      approvalsUpdate: async ({ request }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { ok: true };
      },
      isApprovalExecutionOriginCurrent: async () => true,
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['workflow.run.start']: { approvalRequiredSurfaces: [context.surface ?? 'ui'] } } }),
      workflowAction: args => {
        if (args.actionId !== 'workflow.run.start') throw new Error('unexpected_workflow_action');
        callingRuns.push(args.context.runtimeRunId);
        return owner.execute(args);
      },
    } satisfies Pick<ActionExecutorDeps, 'approvalsCreate' | 'approvalsGet' | 'approvalsUpdate'
      | 'isApprovalExecutionOriginCurrent' | 'readActionsSettings' | 'workflowAction'>;
    // Only Artifact persistence/currentness and the Account storage are process boundaries; real capture, parsing, replay and admission run.
    const executor = createActionExecutor(approvalDeps as unknown as ActionExecutorDeps);
    const created = await executor.execute('workflow.run.start', { runId, source: { kind: 'inline', definition: {
      version: 1, blocks: [{ kind: 'wait', id: 'wait', document: { text: 'Review', references: [], attachments: [] } }],
    } } }, {
      surface: 'cli', serverId: 'home-1', runtimeAccountId: 'account-1', callerPermissionMode: 'default',
      actionRequestId: 'workflow-starter-request',
      externalActionTarget: { kind: 'machine', machineId: 'machine-1', project: { machineId: 'machine-1', directory: '/repo' } },
      actionCaller: { kind: 'plugin', pluginId: 'acme.background', contributionLocalId: 'job',
        sourceCustody: { kind: 'development', registeredRootId: 'background-root' }, initiatingCaller },
    });
    expect(created, JSON.stringify(created)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(acceptedEnvelope).toBeUndefined();
    const approved = await executor.execute('approval.request.decide', { artifactId: 'workflow-starter-approval', decision: 'approve' }, {
      surface: 'ui', authority: 'present_user', serverId: 'home-1', runtimeAccountId: 'account-1',
    });
    expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
    // No Run asked: the id in the input names the Run this start creates.
    expect(callingRuns).toEqual([undefined]);
    expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
    })).toMatchObject({ kind: 'available', content: { startedBy,
      authorization: { principal: { kind: 'plugin', pluginId: 'acme.background', contributionLocalId: 'job',
        sourceCustody: { kind: 'development', registeredRootId: 'background-root' } } } } });
  });

  it('executes the person’s own UI teams.update without a self-approval', async () => {
    let approvalCount = 0;
    const updatedTeam = {
      id: 'team-1',
      name: 'Approval rename',
      description: null,
      logo: null,
      archivedAt: null,
      recovery: null,
      policy: {
        v: 1,
        sessionCreationPolicy: 'team_default',
        externalSharingPolicy: 'allowed',
        defaultSessionHistoryAccess: 'from_membership',
        admissionMode: 'invite_only',
        authenticationPolicy: null,
      },
      viewerRole: 'owner',
      capabilities: {
        viewTeam: true,
        viewRoster: true,
        manageSettings: true,
        managePolicy: false,
        manageMembers: false,
        manageGroups: false,
        manageInvitations: false,
        manageOwners: false,
        manageAuthentication: false,
        archiveTeam: false,
        restoreTeam: false,
      },
      admission: {
        historyChoice: { admin: 'choice', member: 'choice', guest: 'hidden' },
      },
      counts: null,
    } as const;
    const homeDomainAction = vi.fn(async () => updatedTeam);
    const executor = createActionExecutor({
      approvalsCreate: async () => {
        approvalCount += 1;
        return { artifactId: 'team-update-approval' };
      },
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['teams.update']: { approvalRequiredSurfaces: [context.surface ?? 'ui'] } } }),
      presentUserActionConfirmation: async () => true,
      homeDomainAction,
    } as unknown as ActionExecutorDeps);
    const input = { v: 1 as const, teamId: 'team-1', name: 'Approval rename' };

    const executed = await executor.execute('teams.update', input, {
      surface: 'ui',
      authority: 'present_user',
      serverId: 'home-1',
      runtimeAccountId: 'account-1',
      actionRequestId: 'team-update-request-1',
    });
    expect(executed).toMatchObject({ ok: true, result: updatedTeam });
    expect(approvalCount).toBe(0);
    expect(homeDomainAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      actionId: 'teams.update',
      input,
      context: expect.objectContaining({
        surface: 'ui', authority: 'present_user', serverId: 'home-1', runtimeAccountId: 'account-1',
      }),
    }));
  });

  it('rejects broadened or unbound Session list scope in persisted approval origin', () => {
    const origin = {
      v: 1, authority: 'account_automation', surface: 'mcp', caller: { kind: 'host' },
      serverId: 'home-1', sessionId: 'session-1', actionId: 'session.list', requestId: 'request-1',
    };
    expect(ApprovalExecutionOriginV1Schema.safeParse({ ...origin, sessionListAccess: 'account' }).success).toBe(false);
    expect(ApprovalExecutionOriginV1Schema.safeParse({ ...origin, sessionId: undefined, sessionListAccess: 'current_session' }).success).toBe(false);
    expect(ApprovalExecutionOriginV1Schema.safeParse(origin).success).toBe(false);
    // An Agent's own Session lists what its requester may see, so only that caller may leave the scope out.
    expect(ApprovalExecutionOriginV1Schema.safeParse({ ...origin, surface: 'agent' }).success).toBe(false);
    expect(ApprovalExecutionOriginV1Schema.safeParse({ ...origin, surface: 'agent', sessionId: undefined,
      caller: { kind: 'session', sessionId: 'session-1', starterDepth: 0, turnDepth: 0 } }).success).toBe(true);
    expect(ApprovalExecutionOriginV1Schema.safeParse({ ...origin, surface: 'agent', sessionListAccess: 'unavailable',
      caller: { kind: 'session', sessionId: 'session-1', starterDepth: 0, turnDepth: 0 } }).success).toBe(false);
    expect(ApprovalExecutionOriginV1Schema.safeParse({
      ...origin,
      surface: 'ui',
    }).success).toBe(true);
    const mounted = { ...origin, surface: 'plugin', sessionListAccess: 'mounted_ui',
      caller: { kind: 'plugin', pluginId: 'acme.board', contributionLocalId: 'sessions-panel',
        sourceCustody: { kind: 'development', registeredRootId: 'board-root' } } };
    expect(ApprovalExecutionOriginV1Schema.safeParse(mounted).success).toBe(true);
    expect(ApprovalExecutionOriginV1Schema.safeParse({ ...mounted, surface: 'mcp' }).success).toBe(false);
    expect(ApprovalExecutionOriginV1Schema.safeParse({ ...mounted, caller: { kind: 'host' } }).success).toBe(false);
  });

  it('rejects contradictory repeated V2 surface and plugin-caller facts', () => {
    const request = {
      v: 2 as const,
      status: 'open' as const,
      createdAtMs: 1,
      updatedAtMs: 1,
      createdBy: {
        surface: 'system' as const,
        pluginId: 'example.plugin',
        contributionLocalId: 'review',
      },
      requestedSurface: 'plugin',
      executionOriginV1: {
        v: 1 as const,
        authority: 'account_automation' as const,
        surface: 'plugin' as const,
        caller: {
          kind: 'plugin' as const,
          pluginId: 'example.plugin',
          contributionLocalId: 'review',
          sourceCustody: { kind: 'development', registeredRootId: 'root-1' },
        },
        serverId: 'home-1',
        actionId: 'review.start' as const,
        requestId: 'request-1',
      },
      actionId: 'review.start' as const,
      actionArgs: { sessionId: 'session-target' },
      summary: 'Start review',
    };
    expect(ApprovalRequestV2Schema.safeParse(request).success).toBe(true);
    expect(ApprovalRequestV2Schema.safeParse({ ...request, requestedSurface: 'mcp' }).success).toBe(false);
    expect(ApprovalRequestV2Schema.safeParse({
      ...request,
      createdBy: { ...request.createdBy, pluginId: 'other.plugin' },
    }).success).toBe(false);
    expect(ApprovalRequestV2Schema.safeParse({
      ...request,
      createdBy: { surface: 'system' },
    }).success).toBe(true);
  });

  it.each([['mcp', 'current_session'], ['agent', 'current_session'], ['agent', undefined]] as const)(
    'retains the admitted Session list scope through %s approval replay (%s)', async (surface, sessionListAccess) => {
    let storedRequest: ApprovalRequest | null = null;
    const sessionList = vi.fn(async () => ({ sessions: [], nextCursor: null, hasNext: false }));
    const executor = createActionExecutor({
      approvalsCreate: async ({ request }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { artifactId: 'list-approval' };
      },
      approvalsGet: async () => storedRequest,
      approvalsUpdate: async ({ request }) => {
        storedRequest = request;
        return { ok: true as const };
      },
      isApprovalExecutionOriginCurrent: async () => true,
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }),
      sessionList,
    } as unknown as ActionExecutorDeps);
    const admitted = await executor.execute('session.list', {}, {
      surface, authority: 'account_automation', serverId: 'home-original',
      serverIdentityId: 'stable-home-identity',
      defaultSessionId: 'session-original', sessionListAccess,
      ...(sessionListAccess ? {} : { actionCaller: { kind: 'session' as const, sessionId: 'session-original', starterDepth: 0, turnDepth: 0 } }),
      defaultSessionMachineId: 'machine-1',
      actionRequestId: 'list-request',
    });
    // Durable Agent/MCP approvals return custody instead of retaining a waiter
    // (651bc122d9); the effect runs only after the separate human decision.
    expect(admitted).toEqual({ ok: true, result: {
      kind: 'approval_request_created', artifactId: 'list-approval', actionId: 'session.list',
    } });
    expect(sessionList).not.toHaveBeenCalled();
    expect(storedRequest).toMatchObject({ executionOriginV1: {
      serverId: 'home-original', serverIdentityId: 'stable-home-identity',
      ...(sessionListAccess ? { sessionId: 'session-original', sessionListAccess } : { caller: { kind: 'session', sessionId: 'session-original' } }),
    } });
    const result = await executor.execute('approval.request.decide', {
      artifactId: 'list-approval', decision: 'approve',
    }, { surface: 'ui', authority: 'present_user', serverId: 'home-original',
      serverIdentityId: 'stable-home-identity', defaultSessionId: 'different-session' });
    // Returning the result to the asking Session is another owner; this host has none.
    if (sessionListAccess) expect(result).toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(storedRequest).toMatchObject({ status: 'executed', execution: { ok: true } });
    expect(sessionList).toHaveBeenCalledWith(expect.objectContaining({ context: expect.objectContaining({
      defaultSessionId: 'session-original', ...(sessionListAccess ? { sessionListAccess } : {}),
      serverIdentityId: 'stable-home-identity',
      // A list without a narrower scope is the deciding person's own read in their app.
      surface: sessionListAccess ? surface : 'ui',
    }) }));
  });

  it.each([
    'original',
    'resolved Session target',
    'explicit approval',
    'changed stored input',
    'changed resolved target',
    'different machine key',
    'wrong observed Home identity',
  ] as const)(
    'binds deferred PAT replay to the original exact target and stored input: %s', async (scenario) => {
    const machineKey = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(8));
    const currentMachineKey = scenario === 'different machine key'
      ? tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(9))
      : machineKey;
    const admittedTarget: ExternalActionTargetV1 = scenario === 'resolved Session target'
      ? { kind: 'session', sessionId: 'session-1' }
      : { kind: 'machine', machineId: 'machine-1' };
    const grant = ApiTokenGrantV1Schema.parse({
      v: 1,
      actions: { families: [], ids: ['teams.members.remove', ...(scenario === 'explicit approval' ? ['approval.request.create'] : [])] },
      // Naming the Action answers the Account's Ask; the token's own Ask first still requests approval.
      actionPolicy: { 'teams.members.remove': { approvalRequiredSurfaces: ['api'] } },
      // An explicit request is an Account-wide write, which a token limited to a target can't make.
      targets: scenario === 'explicit approval' ? null : admittedTarget.kind === 'session'
        ? { sessions: [admittedTarget.sessionId], machines: [] }
        : { sessions: [], machines: [admittedTarget.machineId] },
      approve: false, origins: [], models: null, permissionModes: null, create: null,
    });
    const authorization = {
      v: 1 as const,
      token: 'home-signed-exact-invocation',
      binding: {
        serverIdentityId: 'server-1',
        accountId: 'account-1',
        principalId: 'account-1',
        credentialId: '00000000-0000-4000-8000-000000000001',
        machineId: 'machine-1',
        custodianAccountId: 'account-1',
        installationId: 'installation-1',
        actionId: scenario === 'explicit approval' ? 'approval.request.create' : 'teams.members.remove',
        requestId: 'pat-request-1',
        requestEnvelopeDigest: 'a'.repeat(43),
        target: admittedTarget,
        grant,
      },
    } satisfies ExternalActionExecutionAuthorizationV1;
    let storedRequest: ApprovalRequest | null = null;
    const verifiedTargets: ExternalActionTargetV1[] = [];
    // Artifact persistence and the Home request are process boundaries. The
    // real executor owns capture, strict parsing, decision and replay context.
    const homeDomainAction = vi.fn(async ({ actionId }: Parameters<NonNullable<ActionExecutorDeps['homeDomainAction']>>[0]) =>
      actionId === 'teams.members.get' ? TeamMembershipV1Schema.parse({ v: 1, id: 'membership-1', teamId: 'team-1',
        accountId: 'leaving', role: 'member', status: 'active', joinedAt: 1,
        account: { firstName: 'Ada', lastName: null, username: null, avatarUrl: null }, historyAccess: 'all_existing',
        management: { kind: 'native' }, capabilities: NO_TEAM_MEMBERSHIP_CAPABILITIES_V1 })
        : { status: 'removed', membershipId: 'membership-1' });
    // The review reads what the removal would lock; only the removal itself is an effect.
    const effects = () => homeDomainAction.mock.calls.filter(([request]) => request.actionId !== 'teams.members.get');
    const executor = createActionExecutor({
      approvalsCreate: async ({ request }: { request: ApprovalRequest }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { artifactId: 'pat-membership-approval' };
      },
      approvalsGet: async () => {
        if (!storedRequest) return null;
        if (scenario === 'changed stored input') {
          return { ...storedRequest, actionArgs: { v: 1, teamId: 'team-1', membershipId: 'membership-other' } };
        }
        if (scenario === 'changed resolved target' && storedRequest.v === 2) {
          // A persisted approval may not substitute a different routing target
          // beneath the original external authorization.
          return {
            ...storedRequest,
            executionOriginV1: {
              ...storedRequest.executionOriginV1,
              sessionId: 'session-substituted',
              target: { kind: 'session', sessionId: 'session-substituted' },
            },
          } as unknown as ApprovalRequest;
        }
        return storedRequest;
      },
      approvalsUpdate: async ({ request }: { request: ApprovalRequest }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { ok: true as const };
      },
      isApprovalExecutionOriginCurrent: async ({ origin, request, reportStale }: Parameters<NonNullable<ActionExecutorDeps['isApprovalExecutionOriginCurrent']>>[0]) => {
        if (!origin.target) return false;
        verifiedTargets.push(origin.target);
        const current = verifyExternalActionApprovalInputV1({
          authorizationToken: origin.externalActionExecutionAuthorization?.token ?? '',
          actionId: request.actionId,
          target: origin.target,
          input: request.actionArgs,
          publicKey: currentMachineKey.publicKey,
          signature: origin.externalActionInputSignature ?? '',
        });
        if (!current) reportStale?.('credential_changed');
        return current;
      },
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }),
      homeDomainAction,
    } as unknown as ActionExecutorDeps);

    const admittedAuthorization = authorization;
    const admittedContext = {
      surface: 'api' as const,
      authority: 'account_automation' as const,
      actionCaller: { kind: 'host' as const },
      serverId: 'server-1',
      ...(scenario === 'wrong observed Home identity'
        ? { serverIdentityId: 'different-home-identity' }
        : {}),
      actionRequestId: authorization.binding.requestId,
      externalActionCredential: {
        accountId: authorization.binding.accountId,
        principalId: authorization.binding.principalId,
        credentialId: authorization.binding.credentialId,
        grant,
      },
      externalActionTarget: admittedTarget,
      externalActionExecutionAuthorization: admittedAuthorization,
      signExternalActionApprovalInput: ({ actionId, input, target, authorization: admittedAuthorization }:
        Parameters<NonNullable<ActionExecutorContext['signExternalActionApprovalInput']>>[0]) => signExternalActionApprovalInputV1({
        authorizationToken: admittedAuthorization.token, actionId, target, input, privateKey: machineKey.secretKey,
      }),
    };
    const targetInput = { v: 1, teamId: 'team-1', membershipId: 'membership-1' };
    const created = scenario === 'explicit approval'
      ? await executor.execute('approval.request.create', {
          actionId: 'teams.members.remove', actionArgs: targetInput,
          summary: 'Remove member', createdBy: { surface: 'cli' },
        }, admittedContext)
      : await executor.execute('teams.members.remove', targetInput, admittedContext);
    if (scenario === 'wrong observed Home identity') {
      expect(created).toMatchObject({
        ok: false,
        errorCode: 'approval_origin_unavailable',
      });
      expect(storedRequest).toBeNull();
      expect(effects()).toEqual([]);
      return;
    }
    expect(created).toMatchObject({
      ok: true,
      result: scenario === 'explicit approval'
        ? { artifactId: 'pat-membership-approval' }
        : { kind: 'approval_request_created' },
    });
    expect(effects()).toEqual([]);
    expect(storedRequest).toMatchObject({
      actionId: 'teams.members.remove',
      actionArgs: targetInput,
      executionOriginV1: {
        actionId: 'teams.members.remove',
        target: admittedTarget,
        externalActionExecutionAuthorization: admittedAuthorization,
      },
    });

    const approverContext = {
      surface: 'ui' as const,
      authority: 'present_user' as const,
      serverId: 'server-1',
      externalActionExecutionAuthorization: {
        ...authorization,
        token: 'different-approver-invocation',
        binding: { ...authorization.binding, credentialId: '00000000-0000-4000-8000-000000000002' },
      },
    };
    const replay = await executor.execute('approval.request.decide', {
      artifactId: 'pat-membership-approval', decision: 'approve',
    }, approverContext);
    if (scenario === 'changed resolved target' || scenario === 'changed stored input' || scenario === 'different machine key') {
      const execution = {
        ok: false, errorCode: 'approval_stale', effectAttempted: false,
        details: { reason: 'credential_changed' },
      };
      expect(replay).toMatchObject({ ok: true, result: { status: 'failed', execution } });
      expect(storedRequest).toMatchObject({ status: 'failed', execution });
      expect(effects()).toEqual([]);
      if (scenario === 'changed resolved target') {
        expect(verifiedTargets).toEqual([{ kind: 'session', sessionId: 'session-substituted' }]);
      }
      return;
    }
    expect(replay).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
    expect(homeDomainAction).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'teams.members.remove',
      input: { v: 1, teamId: 'team-1', membershipId: 'membership-1' },
      context: expect.objectContaining({
        surface: 'api', authority: 'account_automation',
        externalActionExecutionAuthorization: admittedAuthorization,
      }),
    }));
  });

  it('persists nested contributed PAT approvals as API authority with exact plugin provenance', async () => {
    const machineKey = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(12));
    const target = { kind: 'machine' as const, machineId: 'machine-1' };
    const grant = ApiTokenGrantV1Schema.parse({
      v: 1,
      actions: { families: [], ids: ['acme.external/actions/archive-member', 'teams.members.remove'] },
      targets: { sessions: [], machines: [target.machineId] },
      approve: false, origins: [], models: null, permissionModes: null, create: null,
    });
    const authorization = {
      v: 1 as const,
      token: 'home-signed-contributed-invocation',
      binding: {
        serverIdentityId: 'server-1',
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: '00000000-0000-4000-8000-000000000001',
        machineId: 'machine-1',
        custodianAccountId: 'account-1',
        installationId: 'installation-1',
        actionId: 'action.invoke' as const,
        requestId: 'outer-request-1',
        requestEnvelopeDigest: 'a'.repeat(43),
        target,
        grant,
      },
    } satisfies ExternalActionExecutionAuthorizationV1;
    let storedRequest: ApprovalRequest | null = null;
    const executor = createActionExecutor({
      approvalsCreate: async ({ request }: { request: ApprovalRequest }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { artifactId: 'nested-pat-approval' };
      },
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }),
      homeDomainAction: async () => ({ status: 'removed', membershipId: 'membership-1' }),
    } as unknown as ActionExecutorDeps);
    const input = { v: 1, teamId: 'team-1', membershipId: 'membership-1' };

    await expect(executor.execute('teams.members.remove', input, {
      surface: 'plugin',
      authority: 'account_automation',
      actionCaller: {
        kind: 'plugin',
        pluginId: 'acme.external',
        contributionLocalId: 'archive-member',
        sourceCustody: { kind: 'development', registeredRootId: 'root-1' },
      },
      serverId: 'server-1',
      serverIdentityId: 'server-1',
      actionRequestId: authorization.binding.requestId,
      externalActionCredential: {
        accountId: authorization.binding.accountId,
        principalId: authorization.binding.principalId,
        credentialId: authorization.binding.credentialId,
        grant,
      },
      externalActionTarget: target,
      externalActionExecutionAuthorization: authorization,
      signExternalActionApprovalInput: ({ actionId, input: effectInput, target: effectTarget, authorization: admitted }) => (
        signExternalActionApprovalInputV1({
          authorizationToken: admitted.token,
          actionId,
          target: effectTarget,
          input: effectInput,
          privateKey: machineKey.secretKey,
        })
      ),
    })).resolves.toMatchObject({
      ok: true,
      result: { kind: 'approval_request_created', artifactId: 'nested-pat-approval' },
    });
    expect(storedRequest).toMatchObject({
      requestedSurface: 'plugin',
      createdBy: {
        pluginId: 'acme.external',
        contributionLocalId: 'archive-member',
      },
      executionOriginV1: {
        surface: 'api',
        caller: {
          kind: 'plugin',
          pluginId: 'acme.external',
          contributionLocalId: 'archive-member',
          sourceCustody: { kind: 'development', registeredRootId: 'root-1' },
        },
        externalActionExecutionAuthorization: authorization,
      },
    });
  });

  it('replays Agent Session creation with its original strict spawn policy, not the approver policy', async () => {
    let storedRequest: ApprovalRequest | null = null;
    const policy = SessionAgentSpawnPolicyV1Schema.parse({ permissionCeiling: 'read-only' });
    const caller = { kind: 'session', sessionId: 'parent-1', starterDepth: 0, turnDepth: 0 } as const;
    const sessionSpawnNew = vi.fn(async (_input: Parameters<NonNullable<ActionExecutorDeps['sessionSpawnNew']>>[0]) => ({
      type: 'success', disposition: 'created', sessionId: 'child-1',
      executionTarget: sessionSpawnInput.executionTarget,
      organizationPlacement: sessionSpawnInput.organizationPlacement,
      initialInput: { status: 'accepted', localId: 'initial-1' },
    }));
    const executor = createActionExecutor({
      approvalsCreate: async ({ request }: { request: ApprovalRequest }) => { storedRequest = request; return { artifactId: 'spawn-approval' }; },
      approvalsGet: async () => storedRequest,
      approvalsUpdate: async ({ request }: { request: ApprovalRequest }) => { storedRequest = request; return { ok: true as const }; },
      isApprovalExecutionOriginCurrent: async () => true,
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['session.spawn_new']: { approvalRequiredSurfaces: [context.surface ?? 'ui'] } } }),
      resolveAgentStartContext: async () => ({
        caller,
        baseline: { machineId: 'machine-1', directory: sessionSpawnInput.directory.path, configuration: { agentTarget: sessionSpawnInput.agentTarget, permissionMode: 'safe-yolo' } },
        ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'safe-yolo',
      }),
      sessionSpawnNew,
      sessionSendMessage: async ({ localId }) => ({ status: 'accepted', localId }),
    } as unknown as ActionExecutorDeps);
    await expect(executor.execute('session.spawn_new', { ...sessionSpawnInput, permissionMode: 'read-only' }, {
      surface: 'agent', authority: 'account_automation', serverId: 'server-1',
      runtimeAccountId: 'account-1',
      actionCaller: caller,
      defaultSessionId: 'parent-1', actionRequestId: 'spawn-request-1',
      callerPermissionMode: 'safe-yolo', sessionAgentSpawnPolicyV1: policy,
      causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'safe-yolo' },
    })).resolves.toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    const approvedSpawn = await executor.execute('approval.request.decide', {
      artifactId: 'spawn-approval', decision: 'approve',
    }, {
      surface: 'ui', authority: 'present_user', serverId: 'server-1', runtimeAccountId: 'account-1',
      sessionAgentSpawnPolicyV1: { permissionCeiling: 'yolo' },
    });
    expect(approvedSpawn, JSON.stringify(approvedSpawn)).toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(sessionSpawnNew).toHaveBeenCalledWith(expect.objectContaining({
      sessionAgentSpawnPolicyV1: policy, permissionMode: 'read-only',
    }));
    const deferredSpawnArgs = sessionSpawnNew.mock.calls[0]?.[0];
    if (!deferredSpawnArgs?.context) throw new Error('Expected the captured spawn context');
    const { actionCaller, defaultSessionMachineId, executionRunTargetMachineId, placement } = deferredSpawnArgs.context;
    // Durable replay restores routing defaults that the direct invocation omits.
    expect({ actionCaller, defaultSessionMachineId, executionRunTargetMachineId, placement }).toEqual({
      actionCaller: caller,
      defaultSessionMachineId: sessionSpawnInput.executionTarget.machineId,
      executionRunTargetMachineId: sessionSpawnInput.executionTarget.machineId,
      placement: null,
    });
    await expect(executor.execute('session.spawn_new', { ...sessionSpawnInput, permissionMode: 'read-only' }, {
      surface: 'agent', authority: 'account_automation', serverId: 'server-1',
      runtimeAccountId: 'account-1', defaultSessionId: 'parent-1',
      actionCaller: caller,
      actionRequestId: 'spawn-request-1', bypassApprovals: true,
      callerPermissionMode: 'safe-yolo', sessionAgentSpawnPolicyV1: policy,
      causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'safe-yolo' },
    })).resolves.toMatchObject({ ok: true });
    expect(sessionSpawnNew.mock.calls.map(([args]) => ({
      actionCaller: args.actionCaller, permissionMode: args.permissionMode,
      sessionAgentSpawnPolicyV1: args.sessionAgentSpawnPolicyV1,
      workDepth: args.workDepth, originSessionId: args.originSessionId,
    }))).toEqual([0, 1].map(() => ({ actionCaller: caller, permissionMode: 'read-only',
      sessionAgentSpawnPolicyV1: policy, workDepth: 1, originSessionId: caller.sessionId })));
    for (const [args] of sessionSpawnNew.mock.calls) {
      expect(args.context).toMatchObject({
        actionCaller: caller, defaultSessionId: caller.sessionId,
        sessionAgentSpawnPolicyV1: policy,
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'safe-yolo' },
      });
    }
  });

  it('retains an Agent permission ceiling through durable Run approval replay', async () => {
    let storedRequest: ApprovalRequest | null = null;
    const causalPermissionAuthority = { kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: 'read-only' as const };
    const executionRunAction = vi.fn(async () => ({ ok: true, result: {} }));
    const executor = createActionExecutor({
      approvalsCreate: async ({ request }: { request: ApprovalRequest }) => { storedRequest = request; return { artifactId: 'agent-stop-approval' }; },
      approvalsGet: async () => storedRequest,
      approvalsUpdate: async ({ request }: { request: ApprovalRequest }) => { storedRequest = request; return { ok: true as const }; },
      isApprovalExecutionOriginCurrent: async () => true,
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['execution.run.action']: { approvalRequiredSurfaces: [context.surface ?? 'ui'] } } }),
      executionRunAction,
    } as unknown as ActionExecutorDeps);
    await expect(executor.execute('execution.run.action', { sessionId: 'session-1', runId: 'run-1', actionId: 'review.triage', input: {} }, {
      surface: 'agent', authority: 'account_automation', serverId: 'server-1',
      defaultSessionId: 'session-1', actionRequestId: 'stop-request-1',
      defaultSessionMachineId: 'machine-1',
      callerPermissionMode: 'safe-yolo', causalPermissionAuthority,
    })).resolves.toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    await expect(executor.execute('approval.request.decide', {
      artifactId: 'agent-stop-approval', decision: 'approve',
    }, {
      surface: 'ui', authority: 'present_user', serverId: 'server-1',
      callerPermissionMode: 'yolo',
      causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' },
    })).resolves.toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(executionRunAction).toHaveBeenCalledWith('session-1', { runId: 'run-1', actionId: 'review.triage', input: {} }, expect.objectContaining({
      causalPermissionAuthority, effectiveCallerPermissionMode: 'read-only',
    }));
  });

  it('requires a host-stamped present-user authority to decide an approval', async () => {
    const openRequest = ApprovalRequestV1Schema.parse({
      v: 1,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: { surface: 'system' },
      actionId: 'session.title.set',
      actionArgs: { sessionId: 'session-1', title: 'Approved title' },
      summary: 'Set title',
    });
    const approvalsUpdate = vi.fn(async () => ({ ok: true }));
    const executor = createActionExecutor({
      approvalsGet: async () => openRequest,
      approvalsUpdate,
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.decide', {
      artifactId: 'approval-present-user-1',
      decision: 'reject',
    }, {
      surface: 'api',
      authority: 'account_automation',
    })).resolves.toMatchObject({
      ok: false,
      errorCode: 'present_user_required',
    });
    expect(approvalsUpdate).not.toHaveBeenCalled();

    await expect(executor.execute('approval.request.decide', {
      artifactId: 'approval-present-user-1',
      decision: 'reject',
    }, {
      surface: 'ui',
      authority: 'present_user',
    })).resolves.toMatchObject({
      ok: true,
      result: { status: 'rejected' },
    });
    expect(approvalsUpdate).toHaveBeenCalledTimes(1);
  });

  it('reaches the injected canonical contributed-Action invoker through action.invoke', async () => {
    const invokeContributedAction = vi.fn(async () => ({
      ok: true as const,
      result: { status: 'executed', value: { opened: true } },
    }));
    const executor = createActionExecutor({
      invokeContributedAction,

    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('action.invoke', {
      action: { pluginId: 'acme.notes', localId: 'save-note' },
      input: { title: 'Quarterly notes' },
    }, {
      surface: 'api',
      authority: 'account_automation',
    })).resolves.toEqual({
      ok: true,
      result: { status: 'executed', value: { opened: true } },
    });

    expect(invokeContributedAction).toHaveBeenCalledWith(expect.objectContaining({
      action: { pluginId: 'acme.notes', localId: 'save-note' },
      input: { title: 'Quarterly notes' },
    }));
  });

  it('projects contributed failures onto the public Action failure envelope', async () => {
    const invokeContributedAction = vi.fn(async () => ({
      ok: false as const,
      errorCode: 'target_declined',
      error: 'Target rejected this request',
      details: { reason: 'policy' },
      retryable: true,
      data: { internalTargetState: 'declined' },
      actionHandlerInvocation: 'notStarted' as const,
    }));
    const executor = createActionExecutor({
      invokeContributedAction,

    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('action.invoke', {
      action: { pluginId: 'acme.notes', localId: 'save-note' },
      input: { title: 'Quarterly notes' },
    }, {
      surface: 'api',
      authority: 'account_automation',
    })).resolves.toEqual({
      ok: false,
      errorCode: 'target_declined',
      error: 'Target rejected this request',
      details: { reason: 'policy' },
    });
  });

  it('replays a plugin-approved Session spawn with the exact contribution and nested initial-input settlement', async () => {
    let storedRequest: ApprovalRequest | null = null;
    const approvalsCreate = vi.fn(async ({ request }: { request: ApprovalRequest }) => {
      storedRequest = request;
      return { artifactId: 'approval-plugin-spawn-1' };
    });
    const approvalsGet = vi.fn(async () => storedRequest);
    const approvalsUpdate = vi.fn(async ({ request }: { request: ApprovalRequest }) => {
      storedRequest = request;
      return { ok: true as const };
    });
    const sessionSpawnNew = vi.fn(async () => ({
      type: 'success' as const,
      disposition: 'created' as const,
      sessionId: 'session-1',
      executionTarget: sessionSpawnInput.executionTarget,
      organizationPlacement: sessionSpawnInput.organizationPlacement,
      initialInput: { status: 'accepted' as const, localId: 'initial-input-1' },
    }));
    const executor = createActionExecutor({
      approvalsCreate,
      approvalsGet,
      approvalsUpdate,
      sessionSpawnNew,
      isApprovalExecutionOriginCurrent: async () => true,
      readActionsSettings: () => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['session.spawn_new']: { approvalRequiredSurfaces: ['plugin'] } } }),
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('session.spawn_new', sessionSpawnInput, {
      surface: 'plugin',
      authority: 'account_automation',
      serverId: 'server-1',
      defaultSessionMachineId: 'machine-1',
      actionRequestId: 'request-plugin-spawn-1',
      actionCaller: {
        kind: 'plugin',
        pluginId: 'plugin.example',
        contributionLocalId: 'session-spawn',
        sourceCustody: { kind: 'development', registeredRootId: 'plugin-root-1' },
      },
    })).resolves.toMatchObject({
      ok: true,
      result: { kind: 'approval_request_created', artifactId: 'approval-plugin-spawn-1' },
    });

    expect(storedRequest).toMatchObject({
      v: 2,
      requestedSurface: 'plugin',
      executionOriginV1: {
        authority: 'account_automation',
        surface: 'plugin',
        serverId: 'server-1',
        machineId: 'machine-1',
        caller: {
          kind: 'plugin',
          pluginId: 'plugin.example',
          contributionLocalId: 'session-spawn',
          sourceCustody: { kind: 'development', registeredRootId: 'plugin-root-1' },
        },
      },
      createdBy: {
        surface: 'system',
        pluginId: 'plugin.example',
        contributionLocalId: 'session-spawn',
      },
      actionArgs: sessionSpawnInput,
    });

    await expect(executor.execute('approval.request.decide', {
      artifactId: 'approval-plugin-spawn-1',
      decision: 'approve',
    }, { surface: 'ui', authority: 'present_user' })).resolves.toMatchObject({
      ok: true,
      result: {
        status: 'executed',
        execution: {
          ok: true,
          result: {
            type: 'success',
            sessionId: 'session-1',
            initialInput: { status: 'accepted', localId: 'initial-input-1' },
          },
        },
      },
    });
    expect(sessionSpawnNew).toHaveBeenCalledWith(expect.objectContaining({
      initialInput: { text: 'Inspect this repository.' },
      actionCaller: {
        kind: 'plugin',
        pluginId: 'plugin.example',
        contributionLocalId: 'session-spawn',
        sourceCustody: { kind: 'development', registeredRootId: 'plugin-root-1' },
        startedBy: 'trigger',
      },
    }));
  });

  it('refuses to create a durable plugin approval without source custody', async () => {
    const approvalsCreate = vi.fn();
    const executor = createActionExecutor({
      approvalsCreate,
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }),
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('session.spawn_new', sessionSpawnInput, {
      surface: 'plugin',
      authority: 'account_automation',
      serverId: 'server-1',
      defaultSessionMachineId: 'machine-1',
      actionRequestId: 'request-plugin-generationless',
      actionCaller: {
        kind: 'plugin',
        pluginId: 'plugin.example',
        contributionLocalId: 'session-spawn',
      },
    })).resolves.toMatchObject({
      ok: false,
      errorCode: 'approval_origin_unavailable',
    });
    expect(approvalsCreate).not.toHaveBeenCalled();
  });

  it('fails an incomplete legacy plugin approval before it can start a Session', async () => {
    let storedRequest: ApprovalRequestV1 = {
      v: 1,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: { surface: 'system', pluginId: 'plugin.example' },
      requestedSurface: 'plugin',
      actionId: 'session.spawn_new',
      actionArgs: sessionSpawnInput,
      summary: 'Create session',
    };
    const approvalsGet = vi.fn(async () => storedRequest);
    const approvalsUpdate = vi.fn(async ({ request }: { request: ApprovalRequestV1 }) => {
      storedRequest = request;
      return { ok: true as const };
    });
    const sessionSpawnNew = vi.fn(async () => ({
      type: 'success' as const,
      disposition: 'created' as const,
      sessionId: 'session-1',
      executionTarget: sessionSpawnInput.executionTarget,
      organizationPlacement: sessionSpawnInput.organizationPlacement,
      initialInput: { status: 'accepted' as const, localId: 'initial-input-1' },
    }));
    const executor = createActionExecutor({
      approvalsGet,
      approvalsUpdate,
      sessionSpawnNew,
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.decide', {
      artifactId: 'approval-plugin-spawn-legacy-1',
      decision: 'approve',
    }, { surface: 'ui', authority: 'present_user' })).resolves.toMatchObject({
      ok: false,
      errorCode: 'approval_stale',
      effectAttempted: false,
      details: { reason: 'origin_version' },
    });
    expect(approvalsUpdate.mock.calls.map(([{ request }]) => request.status)).toEqual(['approved']);
    expect(storedRequest.execution).toBeUndefined();
    expect(storedRequest).toEqual(approvalsUpdate.mock.calls[0]?.[0].request);
    expect(sessionSpawnNew).not.toHaveBeenCalled();
  });

  it('does not create a durable automatic approval when a plugin caller lacks contribution provenance', async () => {
    const approvalsCreate = vi.fn(async () => ({ artifactId: 'approval-plugin-missing-caller-1' }));
    const executor = createActionExecutor({
      approvalsCreate,
      readActionsSettings: () => ActionsSettingsV1Schema.parse({ v: 1, actions: { ['session.spawn_new']: { approvalRequiredSurfaces: ['plugin'] } } }),
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('session.spawn_new', sessionSpawnInput, {
      surface: 'plugin',
      actionCaller: { kind: 'plugin', pluginId: 'plugin.example' },
    })).resolves.toMatchObject({
      ok: false,
      errorCode: 'plugin_action_caller_required',
    });
    expect(approvalsCreate).not.toHaveBeenCalled();
  });

  it('does not create an explicit approval-queue row when a plugin caller lacks contribution provenance', async () => {
    const approvalsCreate = vi.fn(async () => ({ artifactId: 'approval-plugin-missing-caller-2' }));
    const executor = createActionExecutor({ approvalsCreate } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.create', {
      actionId: 'session.list',
      actionArgs: {},
      summary: 'List sessions',
      createdBy: { surface: 'system' },
    }, {
      surface: 'plugin',
      actionCaller: { kind: 'plugin', pluginId: 'plugin.example' },
    })).resolves.toMatchObject({
      ok: false,
      errorCode: 'plugin_action_caller_required',
    });
    expect(approvalsCreate).not.toHaveBeenCalled();
  });

  it('refuses a plugin request to have the user approve a host-internal Action', async () => {
    const approvalsCreate = vi.fn(async () => ({ artifactId: 'approval-plugin-internal-target-1' }));
    const executor = createActionExecutor({ approvalsCreate } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.create', {
      actionId: 'sessions.subagents.upsert',
      actionArgs: {
        id: 'subagent-1',
        parentSessionId: 'session-1',
        origin: 'agent',
        kind: 'native',
        status: 'running',
      },
      summary: 'Record a child agent',
      createdBy: { surface: 'system' },
    }, {
      surface: 'plugin',
      authority: 'account_automation',
      serverId: 'server-1',
      actionCaller: {
        kind: 'plugin',
        pluginId: 'plugin.example',
        contributionLocalId: 'approval-requester',
      },
    })).resolves.toMatchObject({
      ok: false,
      errorCode: 'invalid_parameters',
    });
    expect(approvalsCreate).not.toHaveBeenCalled();
  });

  it('still creates an approval row for a plugin-invocable Action target', async () => {
    const approvalsCreate = vi.fn(async () => ({ artifactId: 'approval-plugin-invocable-target-1' }));
    const executor = createActionExecutor({ approvalsCreate } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.create', {
      actionId: 'session.list',
      actionArgs: {},
      summary: 'List sessions',
      createdBy: { surface: 'system' },
    }, {
      surface: 'plugin',
      authority: 'account_automation',
      serverId: 'server-1',
      defaultSessionId: 'session-1',
      sessionListAccess: 'current_session',
      actionRequestId: 'request-plugin-approval-1',
      actionCaller: {
        kind: 'plugin',
        pluginId: 'plugin.example',
        contributionLocalId: 'approval-requester',
        sourceCustody: { kind: 'development', registeredRootId: 'plugin-root-1' },
      },
    })).resolves.toMatchObject({ ok: true });
    expect(approvalsCreate).toHaveBeenCalledTimes(1);
  });

  it('rejects a noncanonical plugin identity in a durable approval row', () => {
    expect(ApprovalRequestV1Schema.safeParse({
      v: 1,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: {
        surface: 'system',
        pluginId: ' plugin.example ',
        contributionLocalId: 'session-spawn',
      },
      requestedSurface: 'plugin',
      actionId: 'session.list',
      actionArgs: {},
      summary: 'List sessions',
    }).success).toBe(false);
  });

  it('keeps predecessor V1 approvals readable but never replays them', async () => {
    let storedRequest = ApprovalRequestV1Schema.parse({
      v: 1,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: { surface: 'session_agent', sessionId: 'requesting-session' },
      actionId: 'session.title.set',
      actionArgs: { sessionId: 'session-1', title: 'From predecessor' },
      summary: 'Set title',
    });
    const approvalsGet = vi.fn(async () => storedRequest);
    const approvalsUpdate = vi.fn(async ({ request }: { request: ApprovalRequestV1 }) => {
      storedRequest = request;
      return { ok: true as const };
    });
    const sessionStateFieldSet = vi.fn(async () => ({ updated: true }));
    const observeActionExecution = vi.fn<NonNullable<ActionExecutorDeps['observeActionExecution']>>(async () => undefined);
    const executor = createActionExecutor({
      approvalsGet,
      approvalsUpdate,
      sessionStateFieldSet,
      observeActionExecution,
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.decide', {
      artifactId: 'approval-session-agent-predecessor-1',
      decision: 'approve',
    }, { surface: 'ui', authority: 'present_user' })).resolves.toMatchObject({
      ok: false,
      errorCode: 'approval_stale',
      effectAttempted: false,
      details: { reason: 'origin_version' },
    });
    expect(approvalsUpdate.mock.calls.map(([{ request }]) => request.status)).toEqual(['approved']);
    expect(storedRequest.execution).toBeUndefined();
    expect(storedRequest).toEqual(approvalsUpdate.mock.calls[0]?.[0].request);
    expect(sessionStateFieldSet).not.toHaveBeenCalled();
    expect(observeActionExecution.mock.calls.map(([observation]) => observation.actionId)).toEqual(['approval.request.decide']);
    expect(observeActionExecution).not.toHaveBeenCalledWith(expect.objectContaining({ actionId: 'session.title.set' }));
  });

  it.each([
    ['revoked PAT', false, 'server-1', 'server-1', true],
    ['wrong current Home', true, 'server-2', 'server-2', false],
  ] as const)('fails a V2 API approval when %s invalidates its execution origin', async (
    _case,
    isCurrent,
    decidingServerId,
    observedServerIdentityId,
    checksCurrentness,
  ) => {
    const grant = ApiTokenGrantV1Schema.parse({
      v: 1,
      actions: { families: [], ids: ['session.title.set'] },
      targets: { sessions: ['session-1'], machines: [] },
      approve: false, origins: [], models: null, permissionModes: null, create: null,
    });
    let storedRequest: ApprovalRequest = ApprovalRequestV2Schema.parse({
      v: 2,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: { surface: 'mcp' },
      executionOriginV1: {
        v: 1,
        authority: 'account_automation',
        surface: 'api',
        caller: { kind: 'host' },
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: 'credential-1',
        serverId: 'server-1',
        serverIdentityId: 'server-1',
        sessionId: 'session-1',
        target: { kind: 'session', sessionId: 'session-1' },
        actionId: 'session.title.set',
        requestId: 'request-1',
        machineId: 'machine-1',
        externalActionInputSignature: 'a'.repeat(86),
        externalActionExecutionAuthorization: {
          v: 1,
          token: 'home-signed-original-session-invocation',
          binding: {
            serverIdentityId: 'server-1', accountId: 'account-1', principalId: 'principal-1',
            credentialId: 'credential-1', machineId: 'machine-1',
            custodianAccountId: 'account-1', installationId: 'installation-1',
            actionId: 'session.title.set', requestId: 'request-1',
            requestEnvelopeDigest: 'a'.repeat(43),
            target: { kind: 'session', sessionId: 'session-1' },
            grant,
          },
        },
      },
      actionId: 'session.title.set',
      actionArgs: { sessionId: 'session-1', title: 'From PAT' },
      summary: 'Set title',
    });
    const approvalsUpdate = vi.fn(async ({ request }: { request: ApprovalRequest }) => {
      storedRequest = request;
      return { ok: true as const };
    });
    const sessionStateFieldSet = vi.fn(async () => ({ updated: true }));
    const isApprovalExecutionOriginCurrent = vi.fn<NonNullable<ActionExecutorDeps['isApprovalExecutionOriginCurrent']>>(async ({ reportStale }) => {
      if (!isCurrent) reportStale?.('credential_changed');
      return isCurrent;
    });
    const executor = createActionExecutor({
      approvalsGet: async () => storedRequest,
      approvalsUpdate,
      sessionStateFieldSet,
      isApprovalExecutionOriginCurrent,
    } as unknown as ActionExecutorDeps);

    const result = await executor.execute('approval.request.decide', {
      artifactId: 'approval-api-1',
      decision: 'approve',
    }, {
      surface: 'ui',
      authority: 'present_user',
      serverId: decidingServerId,
      serverIdentityId: observedServerIdentityId,
    });
    if (checksCurrentness) {
      const execution = { ok: false, errorCode: 'approval_stale', effectAttempted: false,
        details: { reason: 'credential_changed' } };
      expect(result).toMatchObject({ ok: true, result: { status: 'failed', execution } });
      expect(isApprovalExecutionOriginCurrent).toHaveBeenCalledWith(expect.objectContaining({
        origin: expect.objectContaining({
          accountId: 'account-1',
          principalId: 'principal-1',
          credentialId: 'credential-1',
          target: { kind: 'session', sessionId: 'session-1' },
        }),
      }));
      expect(approvalsUpdate.mock.calls.map(([{ request }]) => request.status)).toEqual(['approved', 'failed']);
      expect(storedRequest).toMatchObject({ status: 'failed', execution });
    } else {
      expect(result).toMatchObject({ ok: false, errorCode: 'approval_stale', effectAttempted: false,
        details: { reason: 'home_changed' } });
      expect(isApprovalExecutionOriginCurrent).not.toHaveBeenCalled();
      expect(approvalsUpdate.mock.calls.map(([{ request }]) => request.status)).toEqual(['approved']);
      expect(storedRequest).toEqual(approvalsUpdate.mock.calls[0]?.[0].request);
      expect(storedRequest.execution).toBeUndefined();
    }
    expect(sessionStateFieldSet).not.toHaveBeenCalled();
  });

  it('routes an approval artifact through a current-device profile while validating the immutable creator profile and Home identity', async () => {
    let storedRequest: ApprovalRequest = ApprovalRequestV2Schema.parse({
      v: 2,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: { surface: 'mcp', sessionId: 'session-1' },
      executionOriginV1: {
        v: 1,
        authority: 'account_automation',
        surface: 'mcp',
        caller: { kind: 'host' },
        serverId: 'creator-device-profile',
        serverIdentityId: 'srv_shared_home',
        accountId: 'account-1',
        machineId: 'machine-1',
        sessionId: 'session-1',
        target: { kind: 'session', sessionId: 'session-1' },
        actionId: 'session.title.set',
        requestId: 'request-1',
      },
      actionId: 'session.title.set',
      actionArgs: { sessionId: 'session-1', title: 'Cross-device approval' },
      summary: 'Set title',
    });
    const approvalsGet = vi.fn(async () => storedRequest);
    const approvalsUpdate = vi.fn(async ({ request, serverId }: { request: ApprovalRequest; serverId?: string | null }) => {
      expect(serverId).toBe('creator-device-profile');
      storedRequest = request;
      return { ok: true as const };
    });
    const sessionStateFieldSet = vi.fn(async () => ({ updated: true }));
    const executor = createActionExecutor({
      approvalsGet,
      approvalsUpdate,
      sessionStateFieldSet,
      isApprovalExecutionOriginCurrent: async ({ origin }) => origin.serverIdentityId === 'srv_shared_home',
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.decide', {
      artifactId: 'approval-cross-device-1',
      decision: 'approve',
      originServerId: 'creator-device-profile',
      serverIdentityId: 'srv_shared_home',
    }, {
      surface: 'ui',
      authority: 'present_user',
      serverId: 'current-device-profile',
      serverIdentityId: 'srv_shared_home',
    })).resolves.toMatchObject({
      ok: true,
      result: { status: 'executed' },
    });
    expect(approvalsGet.mock.calls[0]?.[0]).toEqual({
      artifactId: 'approval-cross-device-1',
      serverId: null,
    });
    expect(sessionStateFieldSet).toHaveBeenCalledOnce();
  });

  it.each([
    { requesterCurrent: true },
    { requesterCurrent: false },
  ] as const)('executes a deferred Run approval after a later Run input only while its requester is current ($requesterCurrent)', async ({
    requesterCurrent,
  }) => {
    let storedRequest: ApprovalRequest = ApprovalRequestV2Schema.parse({
      v: 2,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: { surface: 'mcp', sessionId: 'session-1' },
      executionOriginV1: {
        v: 1,
        authority: 'account_automation',
        surface: 'mcp',
        caller: { kind: 'host' },
        serverId: 'server-1',
        sessionId: 'session-1',
        runId: 'run-1',
        runOccurrenceId: 'occurrence-original',
        machineId: 'machine-1',
        actionId: 'execution.run.stop',
        requestId: 'request-run-stop-1',
      },
      actionId: 'execution.run.stop',
      actionArgs: { sessionId: 'session-1', runId: 'run-1' },
      summary: 'Stop run',
    });
    const approvalsUpdate = vi.fn(async ({ request }: { request: ApprovalRequest }) => {
      storedRequest = request;
      return { ok: true as const };
    });
    // The Run has since accepted another input; its occurrence is not a revocation fact.
    const executionRunGet = vi.fn(async () => ({ run: { runId: 'run-1', inputTurns: { occurrenceId: 'occurrence-later' } } }));
    const executionRunStop = vi.fn(async () => ({ ok: true }));
    const executor = createActionExecutor({
      approvalsGet: async () => storedRequest,
      approvalsUpdate,
      isApprovalExecutionOriginCurrent: async () => requesterCurrent,
      executionRunGet,
      executionRunStop,
    } as unknown as ActionExecutorDeps);
    const decide = () => executor.execute('approval.request.decide', {
      artifactId: 'approval-run-stop-1',
      decision: 'approve',
    }, { surface: 'ui' as const, authority: 'present_user' as const, serverId: 'server-1' });
    const decision = await decide();
    if (requesterCurrent) {
      expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true, result: { status: 'executed' } });
      expect(executionRunStop).toHaveBeenCalledOnce();
    } else {
      expect(decision, JSON.stringify(decision)).toMatchObject({ ok: false, errorCode: 'approval_context_unavailable',
        effectAttempted: false });
      expect(executionRunStop).not.toHaveBeenCalled();
    }
    expect(executionRunGet).not.toHaveBeenCalled();
    await decide();
    expect(executionRunStop).toHaveBeenCalledTimes(requesterCurrent ? 1 : 0);
  });

  it('keeps legacy PAT approvals readable but refuses replay from descriptive credential IDs alone', async () => {
    let storedRequest: ApprovalRequest = ApprovalRequestV2Schema.parse({
      v: 2,
      status: 'open',
      createdAtMs: 100,
      updatedAtMs: 100,
      createdBy: { surface: 'mcp' },
      executionOriginV1: {
        v: 1,
        authority: 'account_automation',
        surface: 'api',
        caller: { kind: 'host' },
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: 'credential-1',
        serverId: 'server-1',
        sessionId: 'session-1',
        machineId: 'machine-1',
        target: { kind: 'session', sessionId: 'session-1' },
        actionId: 'session.title.set',
        requestId: 'request-1',
      },
      actionId: 'session.title.set',
      actionArgs: { sessionId: 'session-1', title: 'From PAT' },
      summary: 'Set title',
    });
    const sessionStateFieldSet = vi.fn(async () => ({ updated: true }));
    const approvalsUpdate = vi.fn(async ({ request }: { request: ApprovalRequest }) => {
      storedRequest = request;
      return { ok: true as const };
    });
    const executor = createActionExecutor({
      approvalsGet: async () => storedRequest,
      approvalsUpdate,
      sessionStateFieldSet,
      isApprovalExecutionOriginCurrent: async ({ origin }) => (
        origin.authority === 'account_automation'
        && origin.credentialId === 'credential-1'
        && origin.target?.kind === 'session'
        && origin.target.sessionId === 'session-1'
      ),
    } as unknown as ActionExecutorDeps);

    await expect(executor.execute('approval.request.decide', {
      artifactId: 'approval-api-current-1',
      decision: 'approve',
    }, { surface: 'ui', authority: 'present_user', serverId: 'server-1' })).resolves.toMatchObject({
      ok: false,
      errorCode: 'approval_stale',
      effectAttempted: false,
      details: { reason: 'origin_invalid' },
    });
    expect(approvalsUpdate.mock.calls.map(([{ request }]) => request.status)).toEqual(['approved']);
    expect(storedRequest.execution).toBeUndefined();
    expect(storedRequest).toEqual(approvalsUpdate.mock.calls[0]?.[0].request);
    expect(sessionStateFieldSet).not.toHaveBeenCalled();
  });
  it('persists the exact Workflow Run caller in a durable approval origin', async () => {
    const approvalsCreate = vi.fn(async ({ request }: { request: ApprovalRequest }) => {
      ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
      return { artifactId: 'workflow-approval-1' };
    });
    const executor = createActionExecutor({
      approvalsCreate,
      readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }),
    } as unknown as ActionExecutorDeps);
    const authorization = {
      admittedPermissionCeiling: 'default' as const,
      principal: {
        kind: 'api' as const,
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: 'credential-1',
      },
    };

    await expect(executor.execute('agents.backends.list', {}, {
      surface: 'cli',
      authority: 'account_automation',
      serverId: 'server-1',
      actionRequestId: 'request-workflow-1',
      runtimeAccountId: 'account-1',
      actionRequestAttributionV1: workflowRequesterAttribution,
      actionCaller: { kind: 'workflowRun', runId: 'run-1', authorization },
    })).resolves.toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'workflow-approval-1' } });

    expect(approvalsCreate).toHaveBeenCalledWith(expect.objectContaining({
      request: expect.objectContaining({
        executionOriginV1: expect.objectContaining({
          caller: { kind: 'workflowRun', runId: 'run-1', authorization },
          authority: 'account_automation',
          actionRequestAttributionV1: workflowRequesterAttribution,
        }),
      }),
    }));
  });

  it('refuses a Workflow approval with accepted authorization but no identified requester', async () => {
    const approvalsCreate = vi.fn();
    const executor = createActionExecutor({ approvalsCreate, readActionsSettings: context => ActionsSettingsV1Schema.parse({ v: 1, actions: Object.fromEntries(ActionIdSchema.options.map(actionId => [actionId, { approvalRequiredSurfaces: [context.surface ?? 'ui'] }])) }) });

    await expect(executor.execute('agents.backends.list', {}, {
      surface: 'cli',
      authority: 'account_automation',
      serverId: 'server-1',
      actionRequestId: 'request-workflow-unknown',
      runtimeAccountId: 'account-1',
      actionCaller: { kind: 'workflowRun', runId: 'run-unknown', authorization: {
        admittedPermissionCeiling: 'default',
        principal: { kind: 'api', accountId: 'account-1', principalId: 'principal-1', credentialId: 'credential-1' },
      } },
    })).resolves.toMatchObject({ ok: false, errorCode: 'approval_requester_unavailable' });
    expect(approvalsCreate).not.toHaveBeenCalled();
  });
});
