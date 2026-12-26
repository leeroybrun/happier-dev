import { roleInstructionsFromTextV1 } from '../../prompts/roles/roleInstructionsV1.js';
import { describe, expect, it, vi } from 'vitest';
import { sealAutomationRunFailureDetailStoredEnvelopeV1 } from '../../automations/automationRunFailureDetailStoredContent.js';
import { invokeHostAdmittedSignedReviewedChildV1 } from './deploymentRoleChild.js';
import { deriveBackupReceiverSetupRunIdV1 } from '../../workflows/workflowInvocationIdentityV1.js';
import { BACKUP_RECEIVER_SETUP_CHILDREN_V1 } from '../../machines/managed/actionIdsV1.js';
import { projectDeploymentNativeAdmissionV1 } from '../../deployments/deploymentCandidatePublicationV1.js';
import { z } from '../../zodRuntimePolicy.js';
import { normalizeWorkflowActionTextBindingV1 } from '../../workflows/workflowActionTextV1.js';
import { createSessionMembershipReadFixture } from '../../sessions/read/sessionReadBatchV1.testkit.js';
import { randomBytes } from 'node:crypto';
import { x25519 } from '@noble/curves/ed25519';
import { createFirstAccountPqEnrollmentFromRecoverySecretV1 } from '../../crypto/accountPqEnrollment.js';
import { deriveAccountContentRootV2 } from '../../crypto/keyDerivation.js';
import { projectVerifiedOtherResourceRecipientV1, sealAccountRecipientDataKey } from '../../teams/resourceRecipientKeyPreparationV1.js';
import * as base64 from '../../crypto/base64.js';
import { createAccountScopedCryptoMaterialSnapshotV1, resolveAccountContentSecretKey, type AccountScopedCryptoMaterial } from '../../crypto/accountScopedCipher.js';
import { sealEncryptedDataKeyEnvelopeV1, sealOwnResourceDataKeyEnvelopeV1 } from '../../crypto/encryptedDataKeyEnvelopeV1.js';
import { convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1 } from '../../account/encryptionKeyFingerprintV1.js';
import type { AvailableAutomationAccountEncryptionV1 } from '../../automations/automationAccountCurrentnessV1.js';
import {
  admitHeldWorkflowRunEncryptionV1, prepareWorkflowRunDataKeyV1, resolveWorkflowRunDataKeyV1, type WorkflowRunAccountEncryptionV1,
} from '../../workflows/workflowRunDataKeyV1.js';

import { validateWorkflowDefinition } from '../../workflows/workflowValidationV1.js';
import { parseWorkflowDocumentYamlIngressV1 } from '../../workflows/workflowDocumentV1.js';
import { readActionErrorCodeV1 } from '../actionErrorClassV1.js';
import { materializeWorkflowAcceptedSnapshotV1 } from '../../workflows/materializeWorkflowAcceptedSnapshotV1.js';
import { WorkflowRunGetRequestV1Schema, WorkflowRunGetResultV1Schema, WorkflowRunStartRequestV1Schema, WorkflowRunWaitRequestV1Schema, WorkflowRunListRequestV1Schema, WorkflowRunSummariesRequestV1Schema } from '../../workflows/actionsV1.js';
import { sealWorkflowRunAcceptedEnvelopesV1, projectWorkflowRunDisplaySummaryV1, sealWorkflowRunDisplaySummaryStoredEnvelopeV1, sealWorkflowAcceptedSnapshotStoredEnvelopeV1, sealWorkflowCheckpointStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1, sealWorkflowFinalResultStoredEnvelopeV1, openWorkflowProgressStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } from '../../workflows/workflowStoredContentV1.js';
import { WorkflowRunSummaryV1Schema, WorkflowRunInvocationIndexV1Schema, WorkflowProgressEnvelopeV1Schema, type WorkflowRunInvocationIndexV1 } from '../../workflows/workflowProgressV1.js';
import { openWorkflowAcceptedSnapshotStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } from '../../workflows/workflowStoredContentV1.js';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, SessionAgentSpawnPolicyV1StrictSchema } from '../../account/settings/sessionAgentSpawnPolicyV1.js';
import { DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } from '../../account/settings/sessionAgentStartAllowListsV1.js';
import { createWorkflowAccountRunActionOwner, prepareWorkflowApprovedOperation, prepareWorkflowApprovedOperationSnapshot, type WorkflowAccountRunActionDeps, type WorkflowCombinedRunStartV1 } from './workflowRunActions.js';
import { createWorkflowActionExecutor, normalizeWorkflowActionThrownError } from './workflowAccountActions.js';
import { createWorkflowDefinitionActions } from './workflowDefinitions.js';
import { createActionExecuteFailureError } from '../actionExecutionResult.js';
import { WorkflowRunRecipientCensusResponseV1Schema, WorkflowRunRecipientKeyEnvelopesV1Schema } from '../../workflows/workflowRunKeyV1.js';
import { WorkflowAcceptedDirectSourceV1Schema, WorkflowAcceptedSnapshotV1Schema, type WorkflowAcceptedSnapshotV1 } from '../../workflows/workflowDefinitionV1.js';
import { measureExternalActionResultResponseEnvelopeUtf8BytesV1 } from '../externalActionLimits.js';
import { ActionRequestAttributionV1Schema } from '../actionRequestAttributionV1.js';
import { REVIEW_AND_CONVERGE_WORKFLOW_V1 } from '../../workflows/builtins/reviewAndConverge.js';
import { PLAN_WITH_A_PANEL_WORKFLOW_V1 } from '../../workflows/builtins/planWithAPanel.js';
import { FRESH_OPINIONS_WORKFLOW_V1 } from '../../workflows/builtins/freshOpinions.js';
import { API_TOKEN_FULL_GRANT_V1 } from '../../auth/apiTokenGrant.js';
import { ApiTokenGrantV1Schema } from '../../auth/apiTokenGrantSchemaV1.js';
import { getActionSpec } from '../actionSpecs.js';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } from '../actionCatalog.js';
import { ActionIdSchema, type ActionId } from '../actionIds.js';
import { resolveActionCurrentSessionScopeFailure } from './sessionListAccess.js';
import { ActionSessionAddressV1Schema } from '../sessionTargetV1.js';
import type { ActionExecutorContext, ActionExecutorDeps } from './types.js';
import { readActionFailureEnvelope } from './actionFailureEnvelope.js';
import { markSessionListQueryResultV1 } from '../../sessions/awareness/action.js';
import { createActionExecutor } from '../actionExecutor.js';
import { resolveWorkflowAcceptedStepSelectionV1 } from '../../workflows/workflowStepSelectionV1.js';
import { ActionsSettingsV1Schema } from '../actionSettings.js';
import { createProjectAccountRowCipherV1 } from '../../projects/projectAccountRowCipherV1.js';
import { ExternalActionExecutionAuthorizationV1Schema, type ExternalActionExecutionAuthorizationV1 } from '../externalActionApi.js';
import { computeActionInputApprovalDigestV1, computeActionReviewDigestV1 } from '../decisionAuthority.js';
import { prepareApprovalRequest, readDeploymentPreparation } from './approvalPreparation.js';
import { ApprovalRequestV2Schema, type ApprovalRequest } from '../../approvals/approvalRequestV1.js';
import { decideApprovalRequestTransition } from '../../approvals/approvalRequestTransition.js';
import { readWorkflowRunDisplayMetadataV1, readWorkflowRunSourceSavedByV1 } from '../../workflows/workflowRunDisplayMetadataV1.js';
import { captureWorkflowDefinitionV1 } from './workflowDefinitionCapture.js';
import { WorkflowDefinitionCaptureResultV1Schema } from '../../workflows/workflowDiscussionCaptureV1.js';
import { DiscussionOpenedMessageV1Schema } from '../../discussions/actions.js';
import { createInMemoryReviewRecordPortV1 } from '../../reviews/reviewArtifactV1.testkit.js';
import type { ReviewRoundBindingV1 } from '../../reviews/reviewArtifactV1.js';
import type { ScmComparisonCaptureOutput } from '../../scm/diffSummary.js';
import { readReviewStartActionResultV1 } from '../specs/executionRunCompletion.js';

import { createActionAutomationPortV1 } from './actionAutomationAdmission.js';
import { resolveApprovalRequesterConfirmationV1 } from '../../approvals/approvalRequestV1.js';

const runId = '11111111-1111-4111-8111-111111111111';
it('admits a private Project files default only with the exact host-issued Workflow continuation', async () => {
  let acceptedEnvelope = '';
  const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
    if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
    if (operation.operation === 'admit') {
      acceptedEnvelope = String(operation.acceptedEnvelope);
      return { ...runSnapshot(), kind: 'created' };
    }
    throw new Error('unexpected_storage_operation');
  } }),
    resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    prepareWorkspace: async ({ projectTarget }) => {
      const { sessionPlacement, ...project } = projectTarget;
      return { ok: true, workspaceTarget: { project: { ...project, checkoutRootPath: project.directory }, sessionPlacement } };
    },
  });
  const original = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition } });
  const input = { ...original,
    managedCreation: { homeId: 'home', managedId: 'managed', controller: { machineId: 'controller', installationId: 'installation' } },
    managedProjectFiles: { kind: 'copy_once' as const } };
  const context: ActionExecutorContext = { surface: 'cli', authority: 'present_user', callerPermissionMode: 'default',
    actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'workflow.run.start': ['cli'] } }),
    externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo',
      sessionPlacement: { kind: 'preset', homeId: 'home', presetId: 'private-preset' } } },
  };
  const executor = createActionExecutor({ workflowAction: createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner }) });
  await expect(executor.execute('workflow.run.start', input, context)).resolves.toMatchObject({ ok: false, errorCode: 'run_access_denied' });
  expect(acceptedEnvelope).toBe('');
  const { invokeHostReviewedChildV1 } = await import('./deploymentRoleChild.js');
  const admitted = await invokeHostReviewedChildV1({ parent: { actionId: 'workflow.run.start', input: original }, context,
    child: { action: 'workflow.run.start', role: 'workflow.run.start', input }, reviewAdmitted: true,
    execute: (value, issued) => executor.execute('workflow.run.start', value, issued) });
  expect(admitted).toMatchObject({ ok: true, result: { admission: 'created' } });
  const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
    binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
    envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope) });
  expect(opened).toMatchObject({ kind: 'available', content: { workspaceTarget: {
    sessionPlacement: context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.project?.sessionPlacement : undefined,
    projectFiles: input.managedProjectFiles,
  } } });
});

it('retains validation field paths when admission storage throws a schema error', async () => {
  const validation = z.object({ actionContract: z.object({ inputSchema: z.string() }) }).safeParse({ actionContract: { inputSchema: 7 } });
  if (validation.success) throw new Error('invalid_fixture');
  const deps = ownerDeps({ execute: async (operation) => {
    if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
    throw validation.error;
  } });
  const owner = createWorkflowAccountRunActionOwner({ ...deps,
    resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
  });
  const executor = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner });
  await expect(executor({ actionId: 'workflow.run.start', input: { runId, source: { kind: 'inline', definition } },
    context: { surface: 'cli', authority: 'present_user', serverId: 'home', externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } },
  })).resolves.toMatchObject({ ok: false, errorCode: 'invalid_input', details: { issues: [{ path: '/actionContract/inputSchema' }] } });
});
it.each([false, true])('keeps what the parent Workflow asks for in the admitted child (replay: %s)', async (replay) => {
  const childRunId = replay ? '22222222-2222-4222-8222-222222222222' : runId;
  let acceptedEnvelope = '';
  const caller = { kind: 'workflowRun' as const, runId: 'parent-run', authorization: {
    principal: { kind: 'host' as const }, admittedPermissionCeiling: 'default' as const,
  } };
  const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
    if (replay && operation.operation === 'get' && operation.runId === runId) return runSnapshot();
    if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
    if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
    acceptedEnvelope = String(operation.acceptedEnvelope);
    return { kind: 'created', run: { ...runSnapshot().run, id: childRunId } };
  } }),
    resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
  });
  const context = {
    surface: 'agent' as const, authority: 'account_automation' as const, actionCaller: caller,
    callerPermissionMode: 'default', executionRunWorkflowRunId: caller.runId, agentStartWorkDepth: 0,
    externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
    agentStartContext: { caller: { kind: 'originless' as const, runId: caller.runId, runDepth: 0 },
      baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, ledSubtreeSessionIds: [],
      workDepthLimit: 4, callerPermissionCeiling: 'default' as const },
    approvalProfileId: 'builtin:external_restricted',
  };
  const input = WorkflowRunStartRequestV1Schema.parse({ runId: childRunId,
    source: { kind: 'inline', definition, ...(replay ? { replay: { runId } } : {}) },
  });
  await expect(owner.execute({ actionId: 'workflow.run.start', input, context }))
    .resolves.toMatchObject({ admission: 'created' });
  const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
    binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: childRunId },
    envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope) });
  expect(opened).toMatchObject({ kind: 'available', content: { origin: { actionPolicy: {
    approvalProfileId: 'builtin:external_restricted',
  } } } });
});

it.each(['literal', 'text'] as const)('admits a real machines.command.run leaf through the current Action contract (%s)', async (bindingKind) => {
  const deps = ownerDeps({ execute: async (op) => {
    if (op.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
    if (op.operation === 'admit') return { ...runSnapshot(), kind: 'created' };
    throw new Error('unexpected_storage_operation');
  } });
  const owner = createWorkflowAccountRunActionOwner({ ...deps,
    resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
      readActionContract: async (id) => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
    } }),
    prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
  });
  const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: { version: 1,
    blocks: [{ kind: 'action', id: 'command', actionId: 'machines.command.run', input: { command: bindingKind === 'literal'
      ? { kind: 'literal', value: 'echo release' }
      // The text owner produces literal command bindings when no values are inserted.
      : normalizeWorkflowActionTextBindingV1({ kind: 'text', document: { text: 'echo release', references: [] }, input: [] }) } }],
  } } });
  await expect(owner.execute({ actionId: 'workflow.run.start', input, context: { surface: 'cli', authority: 'present_user',
    callerPermissionMode: 'default', serverId: 'home', externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
  } })).resolves.toMatchObject({ admission: 'created' });
});
it('classifies a readable stored snapshot rejected by the current schema as unreadable history', async () => {
  const snapshot = runSnapshot();
  const envelope = JSON.parse(snapshot.acceptedEnvelope);
  envelope.v.content.workDepth = 'obsolete-development-shape';
  snapshot.acceptedEnvelope = JSON.stringify(envelope);
  const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => snapshot }));
  await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: { surface: 'cli' } }))
    .rejects.toMatchObject({ code: 'history_not_readable' });
});
it.each([true, false])('reads a pre-execution invocation refusal only for the matching Run (%s)', async (matchingRun) => {
  const automationId = 'automation-1';
  const invocationId = '22222222-2222-4222-8222-222222222222';
  const failureCause = { phase: 'workflow.trigger_admission', errorClass: 'Error',
    errorCode: 'target_unavailable', httpStatus: null, diagnostic: { reason: 'detached_execution_unavailable' } } as const;
  const raw = sealAutomationRunFailureDetailStoredEnvelopeV1({ mode: 'plain',
    correspondence: { automationId, runId: matchingRun ? runId : invocationId }, detail: 'Private detail', failureCause });
  const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => {
    throw Object.assign(new Error('HTTP 422'), { response: { status: 422, data: { error: 'target_unavailable',
      preExecutionFailure: { automationId, envelope: JSON.stringify(raw) } } } });
  } }));
  const action = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner });
  const context = { surface: 'cli' as const };
  for (const call of [
    action({ actionId: 'workflow.run.invocations.get', input: { runId, invocationId }, context }),
    action({ actionId: 'workflow.run.invocations.list', input: { runId, includeContent: true }, context }),
  ]) {
    const outcome = await call;
    expect(outcome).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    if (matchingRun) expect(outcome).toMatchObject({ failureCause, details: { reason: 'detached_execution_unavailable' } });
    else expect(outcome).not.toMatchObject({ failureCause: { diagnostic: expect.anything() } });
  }
});

it.each([true, false])('opens the typed input refusal only for the matching Run (%s)', async (matchingRun) => {
  const automationId = 'automation-1';
  const failureCause = { phase: 'workflow.trigger_admission', errorClass: 'Error',
    errorCode: 'invalid_input', httpStatus: null, workflowInputReason: 'unknown_field' } as const;
  const envelope = sealAutomationRunFailureDetailStoredEnvelopeV1({ mode: 'plain', detail: 'Private detail',
    correspondence: { automationId, runId: matchingRun ? runId : `${runId}-other` }, failureCause });
  const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => {
    throw Object.assign(new Error('HTTP 422'), { response: { status: 422, data: { error: 'invalid_input',
      preExecutionFailure: { automationId, envelope: JSON.stringify(envelope) } } } });
  } }));
  const outcome = await createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner })({
    actionId: 'workflow.run.get', input: { runId }, context: { surface: 'cli' },
  });
  expect(outcome).toMatchObject({ ok: false, errorCode: 'invalid_input' });
  if (matchingRun) expect(outcome).toMatchObject({ failureCause });
  else expect(outcome).not.toMatchObject({ failureCause: { workflowInputReason: expect.anything() } });
});

it.each([
  { run: { state: 'failed', errorCode: 'provider_unavailable' }, details: { reason: 'ended_before_start', state: 'failed', errorCode: 'provider_unavailable' }, says: 'provider_unavailable' },
  { run: { state: 'cancelled' }, details: { reason: 'ended_before_start', state: 'cancelled' }, says: 'cancelled' },
  { run: { state: 'failed', errorCode: 'provider_unavailable' }, sealed: true, details: undefined, says: 'unavailable' },
  { run: { state: 'queued' }, details: undefined, says: 'unavailable' },
  { run: null, details: undefined, says: 'unavailable' },
] as const)('says why a Run ended before its start, from the row its reader may list (%j)', async ({ run, details, says, ...row }) => {
  const { run: base, keyCensus, acceptedEnvelope } = runSnapshot();
  const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
    if (operation.operation === 'list') return { runs: run ? [{ ...base, workflowCustodyState: 'settled', ...run }] : [],
      acceptedEnvelopesByRunId: 'sealed' in row ? { [runId]: acceptedEnvelope } : {}, keyCensusByRunId: { [runId]: keyCensus } };
    throw Object.assign(new Error('HTTP 422'), { response: { status: 422, data: { error: 'content_unavailable' } } });
  } }));
  const outcome = await createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner })({
    actionId: 'workflow.run.get', input: { runId }, context: { surface: 'agent' },
  });
  expect(outcome).toMatchObject({ ok: false, errorCode: 'content_unavailable', error: expect.stringContaining(says) });
  if (details) expect(outcome).toMatchObject({ details });
  else expect(outcome).not.toHaveProperty('details');
});

const definition = validateWorkflowDefinition({
  version: 1,
  defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } },
  blocks: ['work'],
}).normalizedDefinition!;

const acceptedSnapshotResult = await materializeWorkflowAcceptedSnapshotV1({
  definition,
  context: {
    source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, savedBy: null },
    inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
    workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
    origin: { kind: 'direct', originSessionId: 'origin-1' },
    authorization: { principal: { kind: 'host' } },
  },
  admission: { kind: 'user' },
  effects: { resolveTargetAvailability: async () => true },
});

function runSnapshot() {
  if (!acceptedSnapshotResult.ok) throw new Error(`snapshot_fixture_failed: ${acceptedSnapshotResult.error.code}`);
  const run = WorkflowRunSummaryV1Schema.parse({ sourceArtifactId: null, ownerAccountId: 'account-1', visibleTeamId: null,
    id: runId, origin: { kind: 'direct' }, state: 'queued', revision: 0,
    machineId: 'machine-a', workflowCustodyState: 'pending', originDeliveryAckRevision: null,
    finishedAt: null, attentionSeenFailureAt: null, failureUnseen: false, invocationAttentionRequired: false, attentionRequired: false,
    availability: { pause: true, resumeBoundary: false,
       restoreWorkspace: false, cancel: true, inspectExecution: false, disabledReasons: [] },
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  });
  return {
    run,
    managedCreationId: null as string | null,
    acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: acceptedSnapshotResult.snapshot,
    })),
    checkpointEnvelope: null, resultEnvelope: null,
    keyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse({
      runId, ownerAccountId: 'account-1', visibleTeamId: null, encryptionMode: 'plain', access: 'owner',
      ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null },
      dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [],
    }),
  };
}

const runFixtureHomeId = 'srv_00000000-0000-4000-8000-000000000001';

function runFixtureEncryption(material: AccountScopedCryptoMaterial) {
  const snapshot = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material });
  return { kind: 'available', material: snapshot, witness: { mode: 'e2ee', version: 1,
    contentKeyFingerprint: convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(snapshot.contentPublicKeyFingerprint) } } satisfies AvailableAutomationAccountEncryptionV1;
}

async function currentE2eeRunAccountFixture() {
  const census = runSnapshot().keyCensus;
  const recoverySecret = randomBytes(32);
  const encryption = runFixtureEncryption({
    type: 'legacy', secret: recoverySecret, contentRoot: deriveAccountContentRootV2(recoverySecret),
  });
  const { binding } = await createFirstAccountPqEnrollmentFromRecoverySecretV1({
    homeId: runFixtureHomeId, accountId: census.ownerAccountId, recoverySecret, randomBytes,
  });
  const recipient = projectVerifiedOtherResourceRecipientV1(binding);
  return { encryption, census: WorkflowRunRecipientCensusResponseV1Schema.parse({
    ...census, encryptionMode: 'e2ee', ownerAccountCurrentness: encryption.witness,
    ownerWriteRecipient: { kind: 'other', publicKey: base64.encodeBase64(recipient.publicKey),
      bindingFingerprint: recipient.bindingFingerprint },
  }) };
}

async function currentRunAccountFixture(mode: 'plain' | 'e2ee') {
  if (mode === 'e2ee') return currentE2eeRunAccountFixture();
  return { encryption: { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } } satisfies AvailableAutomationAccountEncryptionV1, census: runSnapshot().keyCensus };
}

function retainedRunKeyFixture(encryption: ReturnType<typeof runFixtureEncryption>, dataKey = randomBytes(32)) {
  return { runCrypto: { mode: 'e2ee' as const, runDataKey: dataKey },
    encryptedDataKey: base64.encodeBase64(sealEncryptedDataKeyEnvelopeV1({
      purpose: 'workflow-run', suite: 'legacy', dataKey, randomBytes,
      recipientPublicKey: x25519.getPublicKey(resolveAccountContentSecretKey(encryption.material.material)),
    })) };
}

function ownerDeps(storage: WorkflowAccountRunActionDeps['storage']): WorkflowAccountRunActionDeps {
  return {
    resolveAccountId: async () => 'account-1', storage: { ...storage, execute: async (operation, options) => {
      try { return await storage.execute(operation, options); }
      catch (error) {
        // The storage boundary's prepared get returns a typed missing Run;
        // ordinary get retains the fixture's original not-found behavior.
        if (operation.operation === 'get' && operation.prepareAdmission && error instanceof Error
          && 'code' in error && error.code === 'run_not_found') {
          return { run: null, keyCensus: { ...runSnapshot().keyCensus, runId: operation.runId } };
        }
        throw error;
      }
    } },
    definitions: { get: async () => ({ definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, definition, metadata: { title: 'Work' } }) },
    resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
    resolveRunReportPolicy: async () => ({ preset: 'important' }),
    normalizeAbsolutePath: (directory) => directory.startsWith('/') ? directory : null,
    randomBytes: () => { throw new Error('plain_account_does_not_need_keys'); },
  };
}

it.each(['unavailable', 'unresolved', 'foreign-ref', 'placement-unavailable', 'available'] as const)('admits a manual Run subject only for an exact Triage result (%s)', async (result) => {
  const entryRef = { source: { pluginId: 'happier.scm.github', localId: 'github-forge' }, kindId: 'pull-request', collisionScope: 'github:42', entryId: '17' };
  const sourceInstanceId = 'c0bf104e-a7f3-490e-ab44-e92f352e9531';
  const start = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition }, subject: { entryRef, sourceInstanceId } });
  let admitted: Readonly<Record<string, unknown>> | undefined;
  const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
    if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
    if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
    admitted = operation;
    return { kind: 'created', run: runSnapshot().run };
  } }),
    resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    prepareWorkspace: async ({ projectTarget }) => {
      const { sessionPlacement, ...project } = projectTarget;
      return { ok: true, workspaceTarget: { project: { ...project, checkoutRootPath: project.directory },
        ...(sessionPlacement === undefined ? {} : { sessionPlacement }) } };
    },
  });
  // The retargeted Account Action is the cross-process Triage read boundary;
  // the Run owner, strict DTO and accepted snapshot encryption remain real.
  const observe: NonNullable<ActionExecutorContext['executeOrdinaryChildAction']> = async (_actionId, request) => {
    expect(request).toMatchObject({ input: { v: 1, entryRef, sourceInstanceId } });
    if (result === 'placement-unavailable') {
      return { ok: false, errorCode: 'plugin_action_execution_placement_unavailable',
        error: 'plugin_action_execution_placement_unavailable', effectAttempted: false };
    }
    const failure = { class: 'authentication', code: 'source-disconnected' };
    return { ok: true, result: result === 'unavailable'
      ? { kind: 'unavailable', failure } : {
      kind: 'observed', entryRef: result === 'foreign-ref' ? { ...entryRef, collisionScope: 'github:99' } : entryRef,
      observation: { outcome: result === 'unresolved' ? { kind: 'unresolved', failure } : { kind: 'present' } },
    } };
  };
  const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
    serverIdentityId: 'home', executeOrdinaryChildAction: observe,
    externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
  const args = { actionId: 'workflow.run.start' as const, input: start, context };
  const execute = () => owner.execute(args);
  if (result === 'placement-unavailable') {
    const unexpected = (): never => { throw new Error('unexpected_definition_operation'); };
    const definitions = createWorkflowDefinitionActions({
      artifactStore: { read: unexpected, list: unexpected, create: unexpected, update: unexpected, delete: unexpected },
      encodeListCursor: unexpected,
    });
    const dispatch = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, definitions, runs: owner });
    await expect(dispatch(args)).resolves.toMatchObject({
      ok: false, errorCode: 'target_unavailable', effectAttempted: false,
      details: { code: 'target_unavailable', reason: 'action_unavailable', errorCode: 'plugin_action_execution_placement_unavailable' },
    });
    expect(admitted).toBeUndefined();
    return;
  }
  if (result !== 'available') {
    await expect(execute()).rejects.toMatchObject({ code: 'source_unavailable', ...(result === 'unavailable' || result === 'unresolved'
      ? { failureCause: { nativeErrorCode: 'source-disconnected', nativeErrorReason: 'authentication' } } : {}) });
    expect(admitted).toBeUndefined();
    return;
  }
  await expect(execute()).resolves.toMatchObject({ admission: 'created' });
  expect(admitted).toMatchObject({ subjectIndex: { subjectKind: 'plugin', subjectKey: expect.any(String) } });
  expect(admitted).not.toHaveProperty('subject');
  const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
    binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
    envelope: parseWorkflowStoredContentEnvelopeV1(String(admitted?.acceptedEnvelope)) });
  expect(opened).toMatchObject({ kind: 'available', content: { subject: entryRef } });
});

function storedRootInvocation(snapshot: ReturnType<typeof runSnapshot>, workspace?: ReturnType<typeof WorkflowProgressEnvelopeV1Schema.parse>['workspace']) {
  const id = '66666666-6666-4666-8666-666666666666';
  const index = WorkflowRunInvocationIndexV1Schema.parse({ id, runId, sequence: '0', parentRecordId: null,
    memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'completed',
    createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt });
  const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
    blockKind: 'root', invocationPath: { blockId: '$root', scope: [] }, attempt: '0', logicalInvocationRecordId: id,
    ...(workspace ? { workspace } : {}) });
  return { index, progress, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
    mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
      recordId: id, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' }, progress })) };
}

describe('shared Account workflow run owner', () => {
  it.each([
    { mode: 'plain', computer: 'own' },
    { mode: 'e2ee', computer: 'own' },
    { mode: 'e2ee', computer: 'shared', lendsSource: false },
    { mode: 'e2ee', computer: 'shared', lendsSource: true },
  ] as const)('Run again anyway after a CI event on a $computer computer with a $mode Account (source key: $lendsSource)', async (variant) => {
    const { mode, computer } = variant;
    const lendsSource = 'lendsSource' in variant && variant.lendsSource;
    const { prepareWorkflowRunStartV1 } = await import('../../workflows/workflowStartPreparationV1.js');
    const { encryption, census } = await currentRunAccountFixture(mode);
    const originalKey = await prepareWorkflowRunDataKeyV1({ accountId: census.ownerAccountId, encryption, census, randomBytes });
    const originalKeyEnvelope = originalKey.recipientKeyEnvelopes[0]?.encryptedDataKey ?? null;
    const event = { pluginId: 'happier.scm.forge.github', localId: 'automation/pull-request-checks-completed-v1' };
    const accepted = await materializeWorkflowAcceptedSnapshotV1({
      definition: { version: 1, defaults: {}, blocks: [
        { kind: 'code', id: 'check-ci', code: 'return input;', input: [
          { kind: 'trigger_event', event, path: ['checks', 'pullRequestNumber'] },
          { kind: 'trigger_event', event, path: ['checks', 'headSha'] },
        ] },
      ] },
      effects: { resolveTargetAvailability: async () => true },
      context: { source: { kind: 'inline' }, inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'trigger', workDepth: 0, admitLeaf: async () => { throw new Error('unexpected_leaf_admission'); },
        eventOccurrence: { event, payload: { checks: { pullRequestNumber: 42, headSha: 'a'.repeat(40), state: 'failed' } } } },
    });
    if (!accepted.ok) throw new Error(`trigger_fixture_failed:${accepted.error.code}`);
    const original = runSnapshot();
    original.run.state = 'skipped';
    original.keyCensus = { ...census, dataEncryptionKey: originalKeyEnvelope, callerDataEncryptionKey: originalKeyEnvelope };
    original.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      ...originalKey.runCrypto, randomBytes, binding: { v: 1, purpose: 'accepted_snapshot', accountId: census.ownerAccountId, runId },
      acceptedSnapshot: accepted.snapshot,
    }));

    const replayRunId = '22222222-2222-4222-8222-222222222222';
    let runEncryption: WorkflowRunAccountEncryptionV1 = encryption;
    if (computer === 'shared') {
      const contentRoot = 'material' in encryption ? encryption.material.material.contentRoot : undefined;
      if (!contentRoot || encryption.witness.mode !== 'e2ee') throw new Error('shared_run_fixture_has_no_encrypted_key');
      const runDataKey = randomBytes(32);
      const dataEncryptionKey = base64.encodeBase64(sealOwnResourceDataKeyEnvelopeV1({
        purpose: 'workflow-run', contentRoot, dataKey: runDataKey, randomBytes,
      }));
      if (originalKey.runCrypto.mode !== 'e2ee') throw new Error('shared_run_source_key_unavailable');
      const replaySourceKey = { runId, runDataKey: base64.encodeBase64(originalKey.runCrypto.runDataKey) };
      const held = admitHeldWorkflowRunEncryptionV1({ kind: 'retry', witness: encryption.witness }, {
        ...(lendsSource ? { replaySourceKey } : {}),
        runId: replayRunId, birth: { runDataKey: base64.encodeBase64(runDataKey), dataEncryptionKey,
          launchFacts: { policy: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, workDepthLimit: 3,
            allowLists: DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } },
      });
      if (held.kind !== 'available') throw new Error('shared_run_fixture_key_unavailable');
      runEncryption = held;
    }
    let replay: ReturnType<typeof runSnapshot> | undefined;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          if (operation.runId === runId) return original;
          if (replay && operation.runId === replayRunId) return replay;
          if (operation.prepareAdmission) return { run: null, keyCensus: { ...census, runId: operation.runId } };
        }
        if (operation.operation === 'run-key.census') return { ...census, runId: operation.runId };
        if (operation.operation === 'admit') {
          const keyEnvelope = operation.recipientKeyEnvelopes?.[0]?.encryptedDataKey ?? null;
          replay = { ...runSnapshot(), run: { ...runSnapshot().run, id: operation.runId },
            acceptedEnvelope: String(operation.acceptedEnvelope), keyCensus: { ...census, runId: operation.runId,
              dataEncryptionKey: keyEnvelope, callerDataEncryptionKey: keyEnvelope } };
          return { kind: 'created', run: replay.run };
        }
        throw new Error(`unexpected_storage_operation:${operation.operation}`);
      } }),
      resolveEncryption: async () => runEncryption, randomBytes,
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const prepared = prepareWorkflowRunStartV1({ definition: accepted.snapshot.authoredDefinition,
      acceptedContext: accepted.snapshot, replay: { runId } });
    const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    const input = WorkflowRunStartRequestV1Schema.parse({ runId: replayRunId, source: prepared.source,
      inputs: prepared.inputs, executionTarget: prepared.executionTarget });
    const start = owner.execute({ actionId: 'workflow.run.start', input, context });
    if (computer === 'shared' && !lendsSource) {
      await expect(start).rejects.toMatchObject({ code: 'waiting_for_keys' });
      expect(replay).toBeUndefined();
      return;
    }
    await expect(start).resolves.toMatchObject({ admission: 'created' });
    const detail = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get',
      input: { runId: replayRunId, includeUsage: false, includeTriggerEventValues: true }, context }));
    expect(detail.triggerEventValues).toEqual([
      { event, path: ['checks', 'pullRequestNumber'], value: 42 },
      { event, path: ['checks', 'headSha'], value: 'a'.repeat(40) },
    ]);
  });

  it.each(['plain', 'e2ee'] as const)('opens only the demanded trigger values on an opted-in %s Run detail read', async mode => {
    const snapshot = runSnapshot();
    const { encryption, census } = await currentRunAccountFixture(mode);
    const key = await prepareWorkflowRunDataKeyV1({ accountId: census.ownerAccountId, encryption, census, randomBytes });
    const encryptedDataKey = key.recipientKeyEnvelopes[0]?.encryptedDataKey ?? null;
    snapshot.keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({
      ...census, dataEncryptionKey: encryptedDataKey, callerDataEncryptionKey: encryptedDataKey,
    });
    const event = { pluginId: 'example.events', localId: 'check' };
    const authored = { version: 1, defaults: {}, blocks: [
      { kind: 'wait', id: 'release', document: { text: 'Wait', references: [], attachments: [] },
        onlyWhen: { kind: 'exists', value: { kind: 'trigger_event', event, path: ['status'] } } },
    ] };
    const accepted = await materializeWorkflowAcceptedSnapshotV1({
      definition: authored, effects: { resolveTargetAvailability: async () => true },
      context: { source: { kind: 'inline' }, inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'trigger', workDepth: 0, admitLeaf: async () => { throw new Error('unexpected_leaf_admission'); },
        eventOccurrence: { event, payload: { status: 'passed-on-selected-run', unreferenced: 'do-not-project' } } },
    });
    if (!accepted.ok) throw new Error(`trigger_fixture_failed:${accepted.error.code}`);
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      ...key.runCrypto, randomBytes, binding: { v: 1, purpose: 'accepted_snapshot', accountId: census.ownerAccountId, runId },
      acceptedSnapshot: accepted.snapshot,
    }));
    const storage = vi.fn<WorkflowAccountRunActionDeps['storage']['execute']>(async operation => {
      if (operation.operation !== 'get') throw new Error(`unexpected_storage_operation:${operation.operation}`);
      return snapshot;
    });
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: storage }), resolveEncryption: async () => encryption, randomBytes,
    });
    const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user' };
    const input = { runId, includeUsage: false };
    const ordinary = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input, context }));
    expect(ordinary).not.toHaveProperty('triggerEventValues');
    const inspection = WorkflowRunGetRequestV1Schema.parse({ ...input, includeTriggerEventValues: true });
    const opened = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: inspection, context }));
    expect(opened.triggerEventValues).toEqual([{ event, path: ['status'], value: 'passed-on-selected-run' }]);
    expect(JSON.stringify(opened)).not.toContain('do-not-project');
    expect(storage).toHaveBeenCalledTimes(2);
  });

  it.each([
    { workflow: 'builtin:review-and-converge', inputs: {}, missing: 'reviewers' },
    { workflow: 'builtin:review-pull-request', inputs: { quickReview: { reviewers: [{ kind: 'engine', engineId: 'engine-a' }], instructions: 'Review this PR' } }, missing: 'pullRequest' },
  ])('names the missing $missing input before creating a catalog Run', async ({ workflow, inputs, missing }) => {
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        throw new Error('Missing required catalog input must not write a Run');
      } }),
      resolveMaterializationContext: async () => ({ effects: {
        resolveTargetAvailability: async () => true,
        resolveSessionTarget: async value => value === 'origin-1'
          ? { address: { serverId: 'home', sessionId: value }, machineId: 'machine-a' } : null,
      } }),
    });
    const execute = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner });
    const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const result = await execute({
      actionId: 'workflow.run.start',
      input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'catalog', workflow }, inputs }),
      context: { callerPermissionMode: 'default', defaultSessionId: 'origin-1', externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } },
    }, { agentTarget, machineId: 'machine-a', directory: '/repo' });
    expect(result).toMatchObject({
      ok: false,
      errorCode: 'invalid_input',
      error: expect.stringContaining(missing),
      details: { issues: [{ code: 'missing_reference', path: `/inputs/${missing}` }] },
    });
  });

  it.each(['typed', 'typed_wrong_session', 'builtin', 'converge', 'converge_explicit_steps', 'literal', 'builtin_wrong_session', 'root_wrong_session',
    'literal_transcript', 'literal_transcript_source_only', 'literal_transcript_foreign_session', 'literal_transcript_foreign_home',
    'literal_source_without_transcript'] as const)(
    'retains the accepted Review Session scope in its child Workflow: %s', async scenario => {
      // Q10's actual catalog definition has plain JSON reviewers, with no extra
      // typed Session input. Its root admission must freeze the selected corpus.
      const address = { serverId: 'home', sessionId: 'review-target' };
      const transcript = scenario.startsWith('literal_transcript');
      const sourceSession = { ...address, sessionId: scenario === 'literal_transcript_source_only' ? 'transcript-source' : address.sessionId };
      const reviewer = { kind: 'session' as const, session: address, ...(transcript ? { includeSessionTranscript: true } : {}) };
      const selection = { target: { kind: 'detached' as const }, cwd: '/repo', scope: 'repository' as const,
        reviewers: [reviewer], instructions: 'Inspect the complete isolated repository. Preserve files.',
        ...(transcript || scenario === 'literal_source_without_transcript' ? { sourceSession: {
          ...sourceSession, ...(scenario === 'literal_source_without_transcript' ? { sessionId: 'unread-source' } : {}),
        } } : {}) };
      const typed = scenario.startsWith('typed');
      const converge = scenario.startsWith('converge');
      const reviewed = { ...address, sessionId: 'reviewed-source' };
      const steps = [{ kind: 'review' as const, reviewers: [reviewer], instructions: selection.instructions }];
      const builtin = !typed && !scenario.startsWith('literal');
      const authored = { version: 1, defaults: {}, inputs: typed ? [{ name: 'reviewSession', valueType: 'json', required: true,
        inputType: { hostType: 'session' } }] : [], blocks: [{ kind: 'action', id: 'review', actionId: 'review.start',
        input: Object.fromEntries(Object.entries(selection).map(([key, value]) => [key, { kind: 'literal', value }])) }] };
      const rootId = '22222222-2222-4222-8222-222222222222';
      const invocationId = '33333333-3333-4333-8333-333333333333';
      const conditionId = '44444444-4444-4444-8444-444444444444';
      const rows: Array<{ index: WorkflowRunInvocationIndexV1; contentEnvelope: string }> = [];
      const snapshots = new Map<string, ReturnType<typeof runSnapshot>>();
      const resolveAgentStartContext: NonNullable<ActionExecutorDeps['resolveAgentStartContext']> = async () => ({
        caller: scenario === 'root_wrong_session' ? { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 }
          : { kind: 'originless', runId, runDepth: 0, runOriginSessionId: 'origin-1' },
        baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'yolo',
        ledSubtreeSessionIds: [], workDepthLimit: 4,
      });
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          const stored = snapshots.get(operation.runId);
          if (stored) return stored;
          throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        }
        if (operation.operation === 'invocations.list') {
          const selected = rows.filter(row => (operation.invocationId === undefined || operation.invocationId === row.index.id)
            && (operation.parentRecordId === undefined || operation.parentRecordId === row.index.parentRecordId)
            && (operation.memberOrdinal === undefined || operation.memberOrdinal === row.index.memberOrdinal));
          return { invocations: selected.map(row => row.index), parentRevision: 0, keyCensus: snapshots.get(runId)!.keyCensus,
            progressEnvelopesByInvocationId: Object.fromEntries(selected.map(row => [row.index.id, row.contentEnvelope])) };
        }
        if (operation.operation === 'admit') {
          const snapshot = runSnapshot();
          snapshot.run.id = operation.runId;
          snapshot.keyCensus.runId = operation.runId;
          snapshot.acceptedEnvelope = String(operation.acceptedEnvelope);
          snapshots.set(operation.runId, snapshot);
          return { kind: 'created', run: snapshot.run };
        }
        throw new Error('unexpected_storage_operation');
      } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
        resolveAgentStartContext,
        resolveDiscussionOrigin: async () => ({ discussion: { serverId: 'home', discussionId: 'discussion-1' },
          messageId: 'question-1', throughSeq: 1 }),
        sessionList: async () => { throw new Error('accepted_scope_must_not_recheck_session_list'); },
        resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
          resolveSessionTarget: async value => ({ address: ActionSessionAddressV1Schema.parse(value), machineId: 'machine-a' }),
          readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
      });
      const rootInput = WorkflowRunStartRequestV1Schema.parse({ runId,
        source: builtin ? { kind: 'catalog', workflow: converge ? 'builtin:review-and-converge' : 'builtin:repository-review' }
          : { kind: 'inline', definition: authored },
        inputs: converge ? { reviewSession: reviewed, reviewers: [reviewer], focus: selection.instructions,
          ...(scenario === 'converge_explicit_steps' ? { steps } : {}) }
          : builtin ? { cwd: selection.cwd, reviewers: selection.reviewers, instructions: selection.instructions }
            : typed ? { reviewSession: address } : {},
        ...(converge ? { origin: { kind: 'discussion', discussion: { serverId: 'home', discussionId: 'discussion-1' },
          addressingMessageId: 'question-1' } } : {}),
        executionTarget: { kind: converge ? 'session' : 'detached_run' } });
      const machineTarget = { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } };
      const rootContext: ActionExecutorContext = scenario === 'root_wrong_session'
        ? { surface: 'agent', authority: 'account_automation', serverId: 'home', defaultSessionId: 'origin-1',
          callerPermissionMode: 'yolo', sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
          actionCaller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 }, externalActionTarget: machineTarget }
        : { surface: 'cli', authority: 'present_user', serverId: 'home', callerPermissionMode: 'yolo', externalActionTarget: machineTarget };
      const rootResult = await owner.execute({ actionId: 'workflow.run.start', input: rootInput, context: rootContext })
        .catch(normalizeWorkflowActionThrownError);
      if (scenario === 'root_wrong_session') {
        expect(rootResult).toMatchObject({ ok: false, errorCode: 'subtree_denied' });
        expect(snapshots.has(runId)).toBe(false);
        return;
      }
      expect(rootResult).toMatchObject({ admission: 'created' });
      const snapshot = snapshots.get(runId)!;
      const open = (id: string, stored: ReturnType<typeof runSnapshot>) => {
        const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
          envelope: parseWorkflowStoredContentEnvelopeV1(stored.acceptedEnvelope)!,
          binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: id } });
        if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
        return opened.content;
      };
      const accepted = open(runId, snapshot);
      const explicitSteps = scenario === 'converge_explicit_steps';
      if (converge) {
        expect(accepted.materializedLeaves.find(leaf => leaf.blockId === (explicitSteps ? 'review-steps' : 'review')))
          .toMatchObject({ sessionAuthorityBindings: expect.arrayContaining([
            { targets: [{ address, machineId: 'machine-a' }] },
          ]) });
      }
      const path = [rootId, ...(builtin ? [conditionId] : []), invocationId];
      for (const [position, id] of path.entries()) {
        const action = id === invocationId;
        const index = WorkflowRunInvocationIndexV1Schema.parse({ id, runId, parentRecordId: path[position - 1] ?? null,
          sequence: String(position), memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'running',
          createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
          blockKind: action ? 'action' : position ? 'if' : 'root',
          invocationPath: { blockId: action ? (explicitSteps ? 'review-steps' : 'review') : position ? 'review-composition' : '$root', scope: [] },
          attempt: '0', logicalInvocationRecordId: id,
          ...(id === conditionId ? { container: { kind: 'if', selected: explicitSteps ? 'then' : 'otherwise', nextBlockOrdinal: '0' } } : {}) });
        rows.push({ index, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
          mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
            recordId: id, sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: '0', attempt: '0' }, progress,
        })) });
      }
      const records = createInMemoryReviewRecordPortV1();
      const scopeReads: string[] = [];
      const transcriptReads: string[] = [];
      const executor = createActionExecutor({ resolveAgentStartContext, reviewRecords: () => records,
        sessionStatusGet: async ({ sessionId }) => ({ session: { id: sessionId, title: 'Reviewer', createdAt: 1, updatedAt: 1,
          active: true, activeAt: 1, encryption: null, path: '/repo', machineId: 'machine-a' } }),
        workflowAction: createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner }),
        sessionTranscriptGet: async ({ sessionId }) => {
          transcriptReads.push(sessionId);
          return { ok: true, sessionId, items: [{ id: 'source-message', createdAt: 1, semanticRole: 'assistant',
            role: 'assistant', kind: 'text', text: 'Expected total([2,3]) is 5.' }],
            nextCursor: null, hasMore: false, diagnostics: { rawRowsScanned: 1, pagesFetched: 1, scanLimitReached: false, payloadTruncations: 0 } };
        },
        resolveSessionReference: async ({ sessionId }) => {
          scopeReads.push(sessionId ?? '');
          return { kind: 'unique', address: { ...address, sessionId: sessionId! } };
        },
      });
      const wrongSelection = scenario.endsWith('wrong_session');
      const result = await executor.execute('review.start', wrongSelection ? { ...selection,
        reviewers: [{ ...reviewer, session: { ...address, sessionId: 'unrelated-session' } }] } : {
          ...(converge ? { sessionId: reviewed.sessionId, cwd: selection.cwd, scope: selection.scope, instructions: selection.instructions,
            reviewers: selection.reviewers, steps, then: 'report' } : selection),
          ...(scenario === 'literal_transcript_foreign_session' ? { sourceSession: { ...sourceSession, sessionId: 'foreign-session' } } : {}),
          ...(scenario === 'literal_transcript_foreign_home' ? { sourceSession: { ...sourceSession, serverId: 'foreign-home' } } : {}) },
      { surface: 'agent', serverId: 'home', defaultSessionId: 'origin-1', callerPermissionMode: 'yolo',
        actionRequestId: `${runId}/${invocationId}/0`,
        actionCaller: { kind: 'workflowRun', runId, authorization: accepted.authorization }, externalActionTarget: machineTarget });
      if (scenario === 'literal_transcript_foreign_session' || scenario === 'literal_transcript_foreign_home') {
        expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_action' });
        expect(transcriptReads).toEqual([]);
        expect(snapshots.size).toBe(1);
      } else if (wrongSelection) {
        expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_action', details: { cause: 'action_scope_restricted' } });
        expect(snapshots.size).toBe(1);
      } else {
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
        const child = [...snapshots.entries()].find(([id]) => id !== runId)!;
        expect(open(...child).materializedLeaves.find(leaf => leaf.blockId === 'step-1-reviewer-1'))
          .toMatchObject({ participantBindings: { selections: [{ participant: { kind: 'session', session: address } }] } });
      }
      expect(scopeReads).toEqual(converge ? [reviewed.sessionId, address.sessionId] : scenario === 'literal_transcript_source_only' ? [address.sessionId, sourceSession.sessionId] : [address.sessionId]);
      if (!transcript) expect(transcriptReads).toEqual([]);
      if (transcript && !scenario.includes('foreign')) {
        expect(transcriptReads).toEqual([sourceSession.sessionId]);
        const child = [...snapshots.entries()].find(([id]) => id !== runId)!;
        expect(JSON.stringify(open(...child))).toContain('Expected total([2,3]) is 5.');
      }
    });

  it.each([
    { outcome: 'refused', scope: 'repository', title: 'repo' },
    { outcome: 'unresolved', scope: 'repository', title: 'repo' },
    { outcome: 'accepted', scope: 'repository', title: 'repo' },
    { outcome: 'accepted', scope: 'changes', title: 'repo · Working tree changes' },
    { outcome: 'accepted', scope: 'changes', title: '#1 · acme/reviews', pullRequest: true },
  ] as const)('keeps a composed Review running only when its Workflow admission was accepted: $outcome ($title)', async scenario => {
    const { outcome, scope, title } = scenario;
    const pullRequestSource = 'pullRequest' in scenario
      ? { kind: 'pullRequest' as const, locator: { providerId: 'github', repository: 'acme/reviews', number: 1 } }
      : undefined;
    const records = createInMemoryReviewRecordPortV1();
    let workflowWrites = 0;
    let nativeStarts = 0;
    let binding: ReviewRoundBindingV1 | undefined;
    let admitted: ReturnType<typeof runSnapshot> | undefined;
    let displayEnvelope: string | undefined;
    const storageOperations: string[] = [];
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        storageOperations.push(operation.operation);
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation === 'admit') {
          workflowWrites += 1;
          if (outcome === 'unresolved') throw new Error('lost_admission_reply');
          admitted = runSnapshot();
          admitted.run.id = operation.runId;
          admitted.keyCensus.runId = operation.runId;
          admitted.acceptedEnvelope = operation.acceptedEnvelope;
          displayEnvelope = operation.displayEnvelope;
          return { kind: 'created', run: admitted.run };
        }
        if (operation.operation === 'list' && admitted) return { runs: [admitted.run], acceptedEnvelopesByRunId: {},
          displayEnvelopesByRunId: { [admitted.run.id]: displayEnvelope },
          keyCensusByRunId: { [admitted.run.id]: admitted.keyCensus } };
        throw new Error('unexpected_storage_operation');
      } }),
      prepareWorkspace: async () => outcome === 'refused' ? { ok: false, code: 'workspace_unavailable' }
        : { ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } },
      resolveMaterializationContext: async () => ({
        roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.codex/codex' },
          availableAgentTargetKeys: ['agent:happier.agent.codex/codex'] },
        effects: { resolveTargetAvailability: async () => true,
          readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }) },
      }),
    });
    const executor = createActionExecutor({
      sessionStatusGet: async ({ sessionId }) => ({ session: { id: sessionId, createdAt: 1, updatedAt: 1,
        active: true, activeAt: 1, encryption: null, path: '/repo', machineId: 'machine-a' } }),
      reviewRecords: () => ({ ...records, start: async input => {
        const started = await records.start(input);
        binding = started.reviewRound;
        return started;
      } }),
      workflowAction: createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner }),
      // SCM capture is an external Machine boundary; Review composition and sealed admission stay real.
      scmActionExecute: async ({ actionId }) => {
        expect(actionId).toBe('scm.diffSummary.capture');
        const source = pullRequestSource ?? { kind: 'workingTree', area: 'pending' } as const;
        return { success: true, comparison: { id: 'c'.repeat(64), source,
          repository: { rootPath: '/repo' }, endpoints: pullRequestSource ? { before: 'base-oid', after: 'head-oid' } : {},
          inventory: { state: 'complete', files: [], reasons: [] } },
          metadata: { sourceKey: 'c'.repeat(64), source } } satisfies ScmComparisonCaptureOutput;
      },
      executionRunStart: async () => {
        nativeStarts += 1;
        throw new Error('Composed Review must launch through its admitted Workflow');
      },
    });
    const selection = { sessionId: 'origin-1', reviewers: [{ kind: 'engine' as const, engineId: 'agent:happier.agent.codex/codex' },
      { kind: 'engine' as const, engineId: 'agent:happier.agent.codex/codex' }], instructions: 'Review independently.', scope, cwd: '/repo',
      ...(pullRequestSource ? { source: pullRequestSource } : {}) };
    const result = await executor.execute('review.start', selection, { surface: 'ui', defaultSessionMachineId: 'machine-a',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } });
    expect(result, JSON.stringify(result)).toMatchObject(outcome === 'accepted' ? { ok: true }
      : { ok: false, errorCode: outcome === 'refused' ? 'target_unavailable' : 'workflow_outcome_unresolved' });
    expect(nativeStarts).toBe(0);
    if (outcome === 'refused') expect(workflowWrites).toBe(0);
    expect(binding).toBeDefined();
    const record = await records.read(binding!.reviewId);
    expect(record?.rounds[0]?.state).toBe(outcome === 'accepted' ? 'running' : 'failed');
    if (outcome === 'accepted') {
      expect(storageOperations).toEqual(['admit']);
      if (pullRequestSource) {
        expect(result).toMatchObject({ ok: true, result: { reviewTarget: {
          locator: pullRequestSource.locator, headOid: 'head-oid',
        } } });
      }
      if (!admitted) throw new Error('review_workflow_not_admitted');
      expect(readReviewStartActionResultV1(result, selection)).toMatchObject({
        kind: 'workflow', workflow: { runId: admitted.run.id }, reviewRound: binding,
      });
      const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: admitted.run.id },
        envelope: parseWorkflowStoredContentEnvelopeV1(admitted.acceptedEnvelope) });
      expect(opened).toMatchObject({ kind: 'available', content: { metadata: { title }, origin: { originSessionId: 'origin-1' } } });
      storageOperations.length = 0;
      expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
        .toMatchObject({ metadataByRunId: { [admitted.run.id]: { kind: 'available', value: { title } } } });
      expect(storageOperations).toEqual(['list']);
      expect(record?.title).toBe(title);
    }
  });

  it.each(['saved', 'catalog'] as const)('reviews %s cloud Workflow effects without preparing or admitting a controller workspace', async sourceKind => {
    const cloudDefinition = validateWorkflowDefinition({ version: 1, defaults: definition.defaults,
      blocks: [{ kind: 'action', id: 'command', actionId: 'machines.command.run',
        input: { command: { kind: 'literal', value: 'echo reviewed' } } }, 'work'],
    }).normalizedDefinition!;
    const workspaceEffects: string[] = [];
    const storageEffects: string[] = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      storageEffects.push(operation.operation);
      throw Object.assign(new Error('missing'), { code: 'run_not_found' });
    } }), definitions: { get: async () => ({ definitionId: 'def-1',
      revision: { headerVersion: 1, bodyVersion: 1 }, definition: cloudDefinition, metadata: { title: 'Cloud review' } }) },
      readPluginWorkflows: () => [{ workflow: 'plugin:example.workflows/cloud', pluginId: 'example.workflows',
        version: '1', title: 'Cloud review', definition: cloudDefinition }],
      prepareWorkspace: async ({ projectTarget }) => {
        workspaceEffects.push(projectTarget.machineId);
        throw new Error('controller_workspace_must_not_be_prepared');
      },
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId,
      source: sourceKind === 'saved'
        ? { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 } }
        : { kind: 'catalog', workflow: 'plugin:example.workflows/cloud', pluginVersion: '1' } });
    const context: ActionExecutorContext = { surface: 'cli', authority: 'present_user', serverId: 'home',
      externalActionTarget: { kind: 'machine', machineId: 'controller', project: { machineId: 'controller',
        directory: '/repo', sessionPlacement: { kind: 'preset', homeId: 'home', presetId: 'preset' } } } };
    const prepared = await owner.prepareStartApproval({ actionId: 'workflow.run.start', input, context }, {});
    expect(prepared.children).toEqual([{ action: 'machines.command.run', role: 'command', input: { command: 'echo reviewed' } }]);
    expect(prepared.newComputerRole).toBe('acquire-workflow-placement');
    expect(workspaceEffects).toEqual([]);
    expect(storageEffects).toEqual([]);
    await expect(prepared.executeAdmittedAction!({ actionId: 'workflow.run.start', input, context,
      execute: async () => { throw new Error('cloud_placement_must_not_launch_on_controller'); },
    })).rejects.toMatchObject({ code: 'target_unavailable' });
    expect(workspaceEffects).toEqual([]);
    expect(storageEffects).toEqual([]);
  });

  it.each(['session', 'detached_run'] as const)('reviews a Team model for preset placement with the requested %s target', async kind => {
    const acquireWorkflowPlacement = vi.fn<NonNullable<WorkflowAccountRunActionDeps['acquireWorkflowPlacement']>>()
      .mockResolvedValue({ ok: true, result: { admission: 'created', run: runSnapshot().run } });
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async () => {
      throw new Error('preset_review_must_not_write_run_storage');
    } }), acquireWorkflowPlacement });
    const project = { machineId: 'controller', directory: '/repo',
      sessionPlacement: { kind: 'preset' as const, homeId: 'home', presetId: 'preset' } };
    const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user', serverId: 'home',
      externalActionTarget: { kind: 'machine', machineId: project.machineId, project } };
    const agentTarget = { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, executionTarget: { kind }, source: { kind: 'inline',
      definition: { version: 1, blocks: [{ kind: 'step', id: 'ask',
        document: { text: 'Check the guest', references: [], attachments: [] }, execution: { agentTarget,
          teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' }, resourceId: 'team-credential',
            expectedResourceRevision: 0, deliveryMode: 'brokered', teamId: 'team',
            providerModelSelection: { agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'team-model' } }],
        },
      }] },
    } });
    const request = { actionId: 'workflow.run.start' as const, input, context };
    if (kind === 'detached_run') {
      await expect(owner.prepareStartApproval(request, {})).rejects.toMatchObject({
        code: 'target_unavailable', details: { reason: 'selection_unavailable', blockId: 'ask' },
      });
      expect(acquireWorkflowPlacement).not.toHaveBeenCalled();
      return;
    }
    const prepared = await owner.prepareStartApproval(request, {});
    expect(acquireWorkflowPlacement).not.toHaveBeenCalled();
    await expect(prepared.executeAdmittedAction!({ ...request,
      execute: async () => { throw new Error('preset_run_must_not_launch_on_controller'); },
    })).resolves.toMatchObject({ ok: true, result: { admission: 'created' } });
    expect(acquireWorkflowPlacement).toHaveBeenCalledOnce();
    expect(acquireWorkflowPlacement).toHaveBeenCalledWith({ start: input, project, context });
  });

  it('refuses lost-start rejoin with a different saved Session placement', async () => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => runSnapshot() }));
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: {
      kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 },
    } });
    const context = { surface: 'cli' as const, externalActionTarget: { kind: 'machine' as const,
      machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'existing' });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context: { ...context,
      externalActionTarget: { ...context.externalActionTarget, project: { ...context.externalActionTarget.project,
        sessionPlacement: { kind: 'machine', target: { serverId: 'home', machineId: 'machine-a' }, configuredSandbox: {
          kind: 'sandbox', configuredSandboxId: 'development', lifecycle: 'fresh',
          provisioner: { pluginId: 'test.sandbox', localId: 'local' }, presetId: 'development',
        } },
      } },
    } })).rejects.toMatchObject({ code: 'currentness_conflict' });
  });

  it.each(['placement', 'checkout-id'] as const)('freezes the admitted guest repository with %s even at the same controller path', async targetKind => {
    const directory = '/repo';
    const workspace = { v: 2, kind: 'managed', serverId: 'home', workspaceId: 'guest-workspace', managedId: 'guest',
      controller: { machineId: 'machine-a', installationId: 'installation' }, rootPath: directory } as const;
    const sessionPlacement = { kind: 'in_place' as const, workspace };
    const projectTarget = { machineId: 'machine-a', directory, ...(targetKind === 'placement'
      ? { sessionPlacement } : { workspaceRefId: workspace.workspaceId }) };
    const workflow = 'repo:.happier/workflows/guest.yaml';
    const digest = 'b'.repeat(64);
    const depot = new Map<string, ReturnType<typeof runSnapshot>>();
    let guestReads = 0;
    const admission = {
      admitProjectWorkspace: async (input: Parameters<NonNullable<WorkflowAccountRunActionDeps['admitProjectWorkspace']>>[0]) => {
        expect(input.projectTarget).toEqual(projectTarget);
        expect(input.accountId).toBe('account-1');
        return {
          ok: true as const,
          openRepository: async () => ({
            get: async (requestedWorkflow: string) => {
              guestReads += 1;
              expect(requestedWorkflow).toBe(workflow);
              return {
                workflow, path: '.happier/workflows/guest.yaml', digest, consent: 'trusted' as const, yaml: 'guest',
                document: { kind: 'happier.workflow' as const, version: 1 as const,
                  ...(targetKind === 'placement' ? { title: 'Guest release', description: 'Ships the guest.' } : {}),
                  definition: { version: 1 as const, inputs: [], defaults: definition.defaults,
                    blocks: [{ kind: 'wait' as const, id: 'guest', document: { text: 'guest definition', references: [], attachments: [] } }] } },
              };
            },
          }),
          prepareWorkspace: async () => ({ ok: true as const, workspaceTarget: {
            project: { machineId: projectTarget.machineId, directory, checkoutRootPath: directory, workspaceRefId: workspace.workspaceId },
            sessionPlacement,
          } }),
        };
      },
    };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          const previous = depot.get(String(operation.runId));
          if (previous) return previous;
          throw Object.assign(new Error('missing'), { code: 'run_not_found' });
        }
        if (operation.operation === 'invocations.list') return { invocations: [] };
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        const base = runSnapshot();
        const snapshot = { ...base, run: { ...base.run, id: String(operation.runId) },
          keyCensus: { ...base.keyCensus, runId: String(operation.runId) }, acceptedEnvelope: String(operation.acceptedEnvelope) };
        depot.set(snapshot.run.id, snapshot);
        return { run: snapshot.run, kind: 'created' };
      } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      ...admission,
    });
    const context: ActionExecutorContext = { surface: 'cli', authority: 'present_user', callerPermissionMode: 'default', serverId: 'home',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: projectTarget } };
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'repo', workflow } });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'created' });
    const detail = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context }));
    expect(detail.acceptedContext.source).toEqual({ kind: 'repo', workflow, digest });
    // The Run is called what the file calls itself, or else like the file.
    expect(detail.acceptedContext.metadata).toEqual(targetKind === 'placement'
      ? { title: 'Guest release', description: 'Ships the guest.' } : { title: 'guest.yaml' });
    expect(detail.definition.blocks[0]).toMatchObject({ document: { text: 'guest definition' } });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'existing' });
    expect(guestReads).toBe(1);
  });

  it.each([undefined, { kind: 'git_clone' as const }])('finds its own Run when a start without a folder is repeated (files: $kind)', async projectFiles => {
    const target = { serverId: 'home', machineId: 'machine-a' };
    const sessionPlacement = projectFiles ? { kind: 'machine' as const, target, projectFiles } : undefined;
    const acceptedPlacement = projectFiles ? { kind: 'machine' as const, target, projectFiles: { kind: 'none' as const } } : undefined;
    let admitted: ReturnType<typeof runSnapshot> | undefined;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          if (admitted) return admitted;
          throw Object.assign(new Error('missing'), { code: 'run_not_found' });
        }
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        admitted = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { run: admitted.run, kind: 'created' };
      } }),
      normalizeAbsolutePath: path => path === '~' ? '/home/daemon' : path,
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      // The computer gave this Run the work folder of the requester's own user.
      admitProjectWorkspace: async () => ({ ok: true, prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
        project: { machineId: 'machine-a', directory: '/srv/requester', checkoutRootPath: '/srv/requester' },
        ...(acceptedPlacement ? { sessionPlacement: acceptedPlacement, projectFiles: acceptedPlacement.projectFiles } : {}),
      } }) }),
    });
    const start = (directory: string) => owner.execute({ actionId: 'workflow.run.start',
      input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: { version: 1, blocks: [
        { kind: 'wait', id: 'wait', document: { text: 'Continue', references: [], attachments: [] } }] } } }),
      context: { surface: 'cli', authority: 'present_user', callerPermissionMode: 'default', serverId: 'home',
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory,
          ...(sessionPlacement ? { sessionPlacement } : {}) } } } });
    await expect(start('~')).resolves.toMatchObject({ admission: 'created' });
    await expect(start('~')).resolves.toMatchObject({ admission: 'existing' });
    await expect(start('/home/daemon/other')).rejects.toMatchObject({ code: 'currentness_conflict' });
  });

  it('keeps the carried review valid for a saved Wait with no host consequences', async () => {
    const saved = { definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 },
      metadata: { title: 'Saved Wait' }, definition: validateWorkflowDefinition({ version: 1,
        blocks: [{ kind: 'wait', id: 'hold', name: 'Hold',
          document: { text: 'Continue?', references: [], attachments: [] } }],
      }).normalizedDefinition! };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('missing'), { code: 'run_not_found' });
        throw new Error('Review must not write Run storage');
      } }),
      definitions: { get: async () => saved },
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      prepareWorkspace: async ({ projectTarget }) => ({ ok: true, workspaceTarget: {
        project: { ...projectTarget, checkoutRootPath: projectTarget.directory },
      } }),
    });
    const actionId = 'workflow.run.start' as const;
    const input = WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'saved', definitionId: saved.definitionId, revision: saved.revision } });
    const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user', serverId: 'home', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } };
    const prepareReview = (hostReviewedContent?: Awaited<ReturnType<typeof owner.prepareStartApproval>>['approvalPreview']) =>
      prepareApprovalRequest({ actionId, input, actionArgs: input, context, deps: {},
        ...(hostReviewedContent === undefined ? {} : { hostReviewedContent }) });
    const carried = await prepareReview();
    const host = await owner.prepareStartApproval({ actionId, input, context }, {});
    const rebuilt = await prepareReview(host.approvalPreview);
    if (!carried || 'ok' in carried || !rebuilt || 'ok' in rebuilt) throw new Error('Expected both Workflow reviews');
    expect(computeActionReviewDigestV1(actionId, rebuilt)).toBe(computeActionReviewDigestV1(actionId, carried));
  });

  it.each(['ui', 'agent', 'api'] as const)('checks saved Workflow authorship at start from %s', async surface => {
    const authorshipRequired = 'saved_content_authorship_required';
    const saved = { definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 },
      metadata: { title: 'Saved Wait' }, definition: validateWorkflowDefinition({ version: 1,
        blocks: [{ kind: 'wait', id: 'hold', document: { text: 'Continue?', references: [], attachments: [] } }],
      }).normalizedDefinition! };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('missing'), { code: 'run_not_found' });
        throw new Error('Review must not write Run storage');
      } }),
      definitions: { get: async (request: { requireAccountAuthorship?: true; definitionId: string }) => {
        if (request.requireAccountAuthorship) throw createActionExecuteFailureError({
          ok: false, errorCode: authorshipRequired, error: 'Authorship required', effectAttempted: false,
        });
        return saved;
      } },
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      prepareWorkspace: async ({ projectTarget }) => ({ ok: true, workspaceTarget: {
        project: { ...projectTarget, checkoutRootPath: projectTarget.directory },
      } }),
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'saved', definitionId: saved.definitionId, revision: saved.revision } });
    const context: ActionExecutorContext = { surface, authority: surface === 'ui' ? 'present_user' : 'account_automation',
      serverId: 'home', callerPermissionMode: 'default', externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } };
    const review = owner.prepareStartApproval({ actionId: 'workflow.run.start', input, context }, {});
    if (surface === 'ui') await expect(review).resolves.toHaveProperty('executeAdmittedAction');
    else await expect(review).rejects.toMatchObject({ code: authorshipRequired });
  });

  it('holds a new checkout digest for person review before creating a Run', async () => {
    let repositoryReads = 0;
    let runWrites = 0;
    let checkoutAvailable = true;
    let stored: ReturnType<typeof runSnapshot> | undefined;
    const project = { machineId: 'machine-a', directory: '/repo', workspaceRefId: 'checkout' };
    const workflow = 'repo:.happier/workflows/review.yaml';
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          if (stored) return stored;
          throw Object.assign(new Error('missing'), { code: 'run_not_found' });
        }
        if (operation.operation === 'admit') {
          runWrites++;
          const base = runSnapshot();
          stored = { ...base, acceptedEnvelope: String(operation.acceptedEnvelope) };
          return { run: stored.run, kind: 'created' };
        }
        throw new Error('unexpected_storage_operation');
      } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      admitProjectWorkspace: async () => checkoutAvailable ? ({
        ok: true, prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { ...project, checkoutRootPath: '/repo' } } }),
        openRepository: async () => ({
          get: async () => {
            repositoryReads++;
            return { workflow, path: '.happier/workflows/review.yaml', digest: 'c'.repeat(64),
              consent: 'review_required', yaml: 'reviewed', document: { kind: 'happier.workflow', version: 1, definition } };
          },
        }),
      }) : ({ ok: false, code: 'workspace_unavailable' }),
    });
    const context: ActionExecutorContext = { surface: 'cli', authority: 'present_user', callerPermissionMode: 'default', serverId: 'home',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project } };
    const request = { actionId: 'workflow.run.start' as const, input: WorkflowRunStartRequestV1Schema.parse({
      runId, source: { kind: 'repo', workflow },
    }), context };
    const prepared = await owner.prepareStartApproval(request, {});
    expect(prepared).toMatchObject({ requiredByPolicy: true, deciderRequirement: 'person' });
    expect(repositoryReads).toBe(1);
    expect(runWrites).toBe(0);
    checkoutAvailable = false;
    const preview = prepared.approvalPreview;
    const review = preview && typeof preview === 'object' && !Array.isArray(preview) ? preview.repositoryWorkflowReview : undefined;
    const replayContext = { ...context, approvedActionReplay: { repositoryWorkflowReview: review },
      presentUserApproval: { actionId: request.actionId, requestId: 'original', inputDigest: 'verified', decidingAccountId: 'account-a' },
    };
    const replay = await owner.prepareStartApproval({ ...request, context: replayContext }, {});
    expect(await replay.executeAdmittedAction!({ ...request, context: replayContext,
      execute: async () => { throw new Error('unexpected_generic_execution'); },
    })).toMatchObject({ ok: true, result: { admission: 'created' } });
    expect(repositoryReads).toBe(1);
    expect(runWrites).toBe(1);
  });

  describe('a Project file whose steps use something of the owner\'s Account', () => {
    const workflow = 'repo:.happier/workflows/shared.yaml';
    const step = (fields: string) => `kind: happier.workflow
version: 1
definition:
  version: 1
  defaults: { agentTarget: { kind: agent, identity: { pluginId: happier.agent.test, localId: test } } }
  blocks:
    - ${fields}`;
    const work = (execution: string) => step(`{ kind: step, id: work, document: { text: Work, references: [], attachments: [] }, input: [], result: { kind: text }${execution} }`);
    const secret = work(', execution: { secretReferenceOverlay: { v: 1, bindings: { API_KEY: { ref: saved } } } }');
    const team = work(', execution: { primaryTeamId: team }');
    const request = step("{ kind: action, id: send, actionId: 'happier.machine.services/actions/http/request', input: { headers: { kind: literal, value: [{ name: Authorization, secret: { ref: 'happier:shared-secret:v1:key', resourceRevision: 1 } }] } } }");
    const plain = work('');
    const direct = { kind: 'repo', workflow };
    const nested = { kind: 'inline', definition: { version: 1, blocks: [{ kind: 'workflow', id: 'child', workflowRef: workflow, input: {} }] } };

    async function start(yaml: string, consent: 'trusted' | 'review_required' | 'changed_since_approved', requester: 'guest' | 'account-1', source: object) {
      const parsed = await parseWorkflowDocumentYamlIngressV1(yaml);
      if (!parsed.ok) throw new Error(JSON.stringify(parsed));
      let admitted: ReturnType<typeof runSnapshot> | undefined;
      const project = { machineId: 'machine-a', directory: '/repo' };
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          if (admitted) return admitted;
          throw Object.assign(new Error('missing'), { code: 'run_not_found' });
        }
        if (operation.operation === 'invocations.list') return { invocations: [] };
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        const created = runSnapshot();
        admitted = { ...created, run: { ...created.run, origin: { kind: 'direct', originSessionId: 'shared' } }, acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { run: admitted.run, kind: 'created' };
      } }),
        resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
          readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }) } }),
        // What an installed plugin's own Actions declare.
        listContributedActionDefinitions: async ({ id }) => id.startsWith('acme.desk/') ? [{ ...actionSpecToActionDefinitionV1(getActionSpec('session.list')), id,
          ...({ 'acme.desk/actions/publish': { changesAccount: true }, 'acme.desk/actions/drafts': { readsAccountContent: true },
            'acme.desk/actions/find': { readsAccountContent: { op: 'truthy', path: 'all' } } } as Record<string, object>)[id] }] : [],
        admitProjectWorkspace: async () => ({ ok: true,
          prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { ...project, checkoutRootPath: '/repo' } } }),
          openRepository: async () => ({ get: async () => ({ workflow, path: '.happier/workflows/shared.yaml', digest: 'd'.repeat(64),
            consent, yaml, document: parsed.document }) }) }),
      });
      const context: ActionExecutorContext = { surface: 'cli', authority: 'account_automation', callerPermissionMode: 'default', serverId: 'home',
        runtimeAccountId: 'account-1', defaultSessionId: 'shared', actionCaller: { kind: 'session', sessionId: 'shared', starterDepth: 0, turnDepth: 0 },
        actionRequestAttributionV1: { requestRef: 'turn', requester: { serverId: 'home', accountId: requester },
          persona: { serverId: 'home', sessionId: 'shared' }, origin: null },
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project } };
      const input = WorkflowRunStartRequestV1Schema.parse({ runId, source });
      const outcome = await owner.execute({ actionId: 'workflow.run.start', input, context })
        .then(() => 'started', (error: unknown) => readActionErrorCodeV1(error));
      const accepted = admitted ? WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context })) : null;
      return { outcome, accepted: JSON.stringify(accepted) };
    }

    it.each([['the file', direct], ['an inline Workflow that points to it', nested]])('refuses another person who starts %s before the owner approved it', async (_name, source) => {
      for (const yaml of [secret, team, request]) for (const consent of ['review_required', 'changed_since_approved'] as const) {
        expect(await start(yaml, consent, 'guest', source), yaml).toEqual({ outcome: 'permission_denied', accepted: 'null' });
      }
      // Ordinary files, and the owner's own turn, still get the usual file review.
      expect(await start(plain, 'review_required', 'guest', source)).toMatchObject({ outcome: 'approval_required' });
      expect(await start(secret, 'review_required', 'account-1', source)).toMatchObject({ outcome: 'approval_required' });
    });

    it.each([['the file', direct], ['an inline Workflow that points to it', nested]])('starts %s for another person once the owner approved it, with what the file chose', async (_name, source) => {
      const withSecret = await start(secret, 'trusted', 'guest', source);
      expect(withSecret.outcome).toBe('started');
      expect(withSecret.accepted).toContain('"secretReferenceOverlay":{"v":1,"bindings":{"API_KEY":{"ref":"saved"');
      expect(await start(team, 'trusted', 'guest', source)).toMatchObject({ outcome: 'started', accepted: expect.stringContaining('"primaryTeamId":"team"') });
    });

    it.each([['the file', direct], ['an inline Workflow that points to it', nested]])('refuses another person who starts %s when one of its own steps would be refused', async (_name, source) => {
      const action = (actionId: string, input: string) => step(`{ kind: action, id: change, actionId: ${actionId}, input: ${input} }`);
      const claim = action('tasks.internal.transition', "{ taskId: { kind: literal, value: task }, expectedVersion: { kind: literal, value: 1 }, state: { kind: literal, value: started } }");
      const later = step(`{ kind: if, id: maybe, when: { kind: exists, value: { kind: result, producer: { blockId: work, scope: { kind: current } }, path: [] } }, then: [{ kind: action, id: change, actionId: tasks.internal.delete, input: { taskId: { kind: literal, value: task } } }], otherwise: [] }`)
        .replace('blocks:', `blocks:
    - ${work('').split('    - ')[1]}`);
      const deletion = action('session.delete', "{ sessionId: { kind: literal, value: old } }");
      for (const yaml of [claim, later, deletion]) {
        expect(await start(yaml, 'trusted', 'guest', source), yaml).toEqual({ outcome: 'permission_denied', accepted: 'null' });
        expect(await start(yaml, 'trusted', 'account-1', source), yaml).toMatchObject({ outcome: 'started' });
      }
      // An installed plugin's Action answers the same way; one whose answer depends on its input is left to the step.
      const plugin = (id: string) => action(`acme.desk/actions/${id}`, '{ all: { kind: literal, value: true } }');
      for (const id of ['publish', 'drafts']) {
        expect(await start(plugin(id), 'trusted', 'guest', source), id).toEqual({ outcome: 'permission_denied', accepted: 'null' });
        expect(await start(plugin(id), 'trusted', 'account-1', source), id).toMatchObject({ outcome: 'started' });
      }
      for (const id of ['find', 'other']) expect(await start(plugin(id), 'trusted', 'guest', source), id).toMatchObject({ outcome: 'started' });
      // The secret and its address are the author's; an answer that depends on the input is given only where the input is known.
      for (const yaml of [request, action('session.delete', "{ sessionId: { kind: result, producer: { blockId: work, scope: { kind: current } }, path: [] } }")
        .replace('blocks:', `blocks:
    - ${work('').split('    - ')[1]}`)]) {
        expect(await start(yaml, 'trusted', 'guest', source), yaml).toMatchObject({ outcome: 'started' });
      }
    });
  });

  describe('new text for a failed step of a Run the shared Session started', () => {
    const recordId = '33333333-3333-4333-8333-333333333333';
    const text = { document: { text: 'Other work', references: [], attachments: [] }, input: [] };
    const requestedBy = (accountId: string) => ({ requestRef: 'turn', requester: { serverId: 'home', accountId },
      persona: { serverId: 'home', sessionId: 'shared' }, origin: null });

    /** One Agent step failed; `startedBy` is the person whose turn started the Run, or null when nobody was recorded. */
    async function recover(startedBy: string | null, caller: string, args: object, approvedBy?: string) {
      if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
      const accepted = acceptedSnapshotResult.snapshot;
      const snapshot = runSnapshot();
      snapshot.run = { ...snapshot.run, origin: { kind: 'direct', originSessionId: 'shared' }, state: 'interrupted', revision: 2 };
      snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
        acceptedSnapshot: WorkflowAcceptedSnapshotV1Schema.parse({ ...accepted,
          authorization: { ...accepted.authorization, principal: { kind: 'session', sessionId: 'shared' } },
          origin: { ...accepted.origin, ...(startedBy ? { actionRequestAttributionV1: requestedBy(startedBy) } : {}) } }),
      }));
      const root = storedRootInvocation(snapshot);
      const index = WorkflowRunInvocationIndexV1Schema.parse({ id: recordId, runId, sequence: '1', parentRecordId: root.index.id,
        memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'failed', createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt });
      const failed = { index, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId, sequence: '1',
          parentRecordId: root.index.id, memberOrdinal: '0', attempt: '0' },
        progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0',
          logicalInvocationRecordId: recordId, execution: { kind: 'session', sessionId: 'stopped', localInputId: 'original-input' },
          input: { document: { text: 'Work', references: [], attachments: [] }, input: [], renderedText: 'Work' } },
      })) };
      const rows = [root, failed];
      const stored = { ...snapshot, checkpointEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'checkpoint', accountId: 'account-1', runId },
        checkpoint: { kind: 'happier.workflow-checkpoint.v1', rootRecordId: root.index.id, nextSequence: '2', frontier: { nextBlockOrdinal: 0, paused: false } },
      })) };
      const recovered: string[] = [];
      // Only storage and the live observation are substituted; authority, recovery and sealing are the real owners.
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') return stored;
        if (operation.operation === 'invocations.get') return { invocation: { ...rows.find(row => row.index.id === operation.invocationId), parentRevision: 2 } };
        if (operation.operation === 'invocations.list') return { invocations: rows.map(row => row.index), parentRevision: 2, keyCensus: snapshot.keyCensus,
          progressEnvelopesByInvocationId: Object.fromEntries(rows.map(row => [row.index.id, row.contentEnvelope])) };
        if (operation.operation !== 'invocations.recover') throw new Error('unexpected_storage_operation');
        const [recovery] = operation.recoveries as { newInvocationId: string; contentEnvelope: string }[];
        recovered.push(recovery!.contentEnvelope);
        return { disposition: 'accepted', run: { ...snapshot.run, state: 'queued', revision: 3 },
          invocations: [{ ...index, id: recovery!.newInvocationId, attempt: '1', sequence: '2', lifecycle: 'pending' }] };
      } }), observeRecovery: async () => ({ activity: 'not_active', canReattach: false, canContinueConversation: false }) });
      const context: ActionExecutorContext = { surface: 'cli', authority: 'account_automation', callerPermissionMode: 'yolo', serverId: 'home',
        runtimeAccountId: 'account-1', defaultSessionId: 'shared', actionCaller: { kind: 'session', sessionId: 'shared', starterDepth: 0, turnDepth: 0 },
        actionRequestAttributionV1: ActionRequestAttributionV1Schema.parse(requestedBy(caller)),
        ...(approvedBy ? { presentUserApproval: { decidingAccountId: approvedBy } as ActionExecutorContext['presentUserApproval'] } : {}) };
      const outcome = await owner.execute({ ...args, context } as Parameters<typeof owner.execute>[0])
        .then(() => 'accepted', (error: unknown) => readActionErrorCodeV1(error));
      return { outcome, changed: recovered.map(envelope => envelope.includes('Other work')) };
    }
    const target = { runId, invocation: { recordId } };
    const retry = (input: object) => ({ actionId: 'workflow.run.invocations.retry', input: { ...target, expectedRevision: 2,
      causalInvocationIds: [recordId], conversation: 'fresh_agent', input } });
    const replaced = retry({ kind: 'replacement', value: text });
    const continued = { actionId: 'workflow.run.resume', input: { mode: 'recover', runId, expectedRevision: 2,
      invocations: [{ kind: 'continue', invocation: { recordId }, conversation: 'fresh_agent', input: text }] } };
    const refused = { outcome: 'permission_denied', changed: [] };

    it.each([['a retry', replaced], ['a resume', continued]])('takes it in %s only for the person the Run was started for', async (_name, args) => {
      const accepted = { outcome: 'accepted', changed: [true] };
      for (const startedBy of ['account-1', 'other-guest', null]) expect(await recover(startedBy, 'guest', args), String(startedBy)).toEqual(refused);
      expect(await recover('guest', 'guest', args)).toEqual(accepted);
      for (const startedBy of ['account-1', 'guest', null]) expect(await recover(startedBy, 'account-1', args), String(startedBy)).toEqual(accepted);
      expect(await recover('account-1', 'guest', args, 'account-1')).toEqual(accepted);
    });

    it('lets another person retry with the original text', async () => {
      expect(await recover('account-1', 'guest', retry({ kind: 'original' }))).toEqual({ outcome: 'accepted', changed: [false] });
    });

    it('takes no result or note of another person for a step either', async () => {
      const step = { ...target, expectedContentRevision: '0' };
      for (const args of [{ actionId: 'workflow.run.invocations.publish_draft', input: { ...step, value: 'Other result' } },
        { actionId: 'workflow.run.invocations.complete_review', input: { ...step, mode: 'use_result', value: 'Other result' } },
        // Confirming a waiting step or a held draft without words lets the next steps run too.
        { actionId: 'workflow.run.invocations.complete_review', input: { ...step, mode: 'use_result' } },
        { actionId: 'workflow.run.invocations.complete_review', input: { ...step, mode: 'use_result', note: 'Other note' } }]) {
        expect(await recover('account-1', 'guest', args)).toEqual(refused);
        expect((await recover('guest', 'guest', args)).outcome).not.toBe('permission_denied');
      }
    });
  });

  it('rejects retired repo_file start requests and accepted sources in favor of digest-reviewed repo sources', () => {
    expect(WorkflowRunStartRequestV1Schema.safeParse({
      runId, source: { kind: 'repo_file', path: 'workflow.json' },
    }).success).toBe(false);
    expect(WorkflowAcceptedDirectSourceV1Schema.safeParse({
      kind: 'repo_file', path: 'workflow.json', commit: 'a'.repeat(40),
    }).success).toBe(false);
  });

  it.each([false, true])('starts a trusted repository workflow document and rejoins its frozen source without rereading the file (Discussion=%s)', async fromDiscussion => {
    const stored = new Map<string, ReturnType<typeof runSnapshot>>();
    let fileReads = 0;
    let fileAvailable = true;
    const workflow = 'repo:.happier/workflows/check.yaml';
    const digest = 'a'.repeat(64);
    const discussion = { serverId: 'home', discussionId: 'discussion' };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          const snapshot = stored.get(String(operation.runId));
          if (!snapshot) throw Object.assign(new Error('missing'), { code: 'run_not_found' });
          return snapshot;
        }
        if (operation.operation === 'invocations.list') return { invocations: [] };
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        const base = runSnapshot();
        const snapshot = { ...base, run: { ...base.run, id: String(operation.runId) },
          keyCensus: { ...base.keyCensus, runId: String(operation.runId) }, acceptedEnvelope: String(operation.acceptedEnvelope) };
        stored.set(snapshot.run.id, snapshot);
        return { run: snapshot.run, kind: 'created' };
      } }),
      // Repository bytes and Run storage are external host/persistence boundaries.
      admitProjectWorkspace: async ({ projectTarget, signal }) => {
        expect(projectTarget).toEqual({ machineId: 'machine-a', directory: '/repo' });
        expect(signal).toBe(controller.signal);
        return {
          ok: true as const,
          prepareWorkspace: async () => ({ ok: true as const, workspaceTarget: {
            project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
          openRepository: async () => ({
            get: async (requestedWorkflow: string) => {
              fileReads += 1;
              if (!fileAvailable) throw Object.assign(new Error('file_deleted'), { code: 'source_unavailable' });
              expect(requestedWorkflow).toBe(workflow);
              return {
                workflow, path: '.happier/workflows/check.yaml', digest, consent: 'trusted' as const, yaml: 'check',
                document: { kind: 'happier.workflow' as const, version: 1 as const,
                  definition: { version: 1 as const, inputs: [], defaults: definition.defaults,
                    blocks: [{ kind: 'wait' as const, id: 'from-repo', document: { text: 'from repository', references: [], attachments: [] } }] } },
              };
            },
          }),
        };
      },
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveDiscussionOrigin: async () => ({ discussion, messageId: 'question', throughSeq: 1 }),
    });
    const controller = new AbortController();
    const context: ActionExecutorContext = { surface: 'cli', authority: 'present_user', callerPermissionMode: 'default', signal: controller.signal, serverId: 'home',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'repo', workflow },
      ...(fromDiscussion ? { origin: { kind: 'discussion', discussion, addressingMessageId: 'question' } } : {}) });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'created' });
    const detail = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context }));
    expect(detail.acceptedContext.source).toEqual({ kind: 'repo', workflow, digest });
    expect(detail.definition.blocks[0]).toMatchObject({ document: { text: 'from repository' } });
    expect(readWorkflowRunDisplayMetadataV1(detail.acceptedContext, () => detail.definition)?.title).toBe('check.yaml');
    expect(readWorkflowRunSourceSavedByV1(detail.acceptedContext)).toBeNull();
    fileAvailable = false;
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'existing' });
    const replayId = '22222222-2222-4222-8222-222222222222';
    await expect(owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
      runId: replayId, source: { kind: 'inline', definition: detail.authoredDefinition, replay: { runId } },
    }), context })).resolves.toMatchObject({ admission: 'created', run: { id: replayId } });
    const replay = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: { runId: replayId }, context }));
    expect(replay.acceptedContext.source).toEqual(detail.acceptedContext.source);
    expect(fileReads).toBe(1);
    if (fromDiscussion) {
      const message = DiscussionOpenedMessageV1Schema.parse({ id: 'answer', seq: 2, discussionId: discussion.discussionId,
        localId: null, authorAccountId: null, accountActor: null, producerV1: { v: 1, kind: 'workflow', runId,
          invocationRecordId: 'invocation', invocationAttempt: '0', execution: { kind: 'action', actionId: 'plugin:external/check' }, outcome: 'answer' },
        content: { v: 1, parts: [{ t: 'text', text: 'Result from the repository workflow' }] }, mentionedAccountIds: [], createdAt: 2,
        messageRef: { kind: 'discussion', discussion, messageId: 'answer' } });
      const captured = WorkflowDefinitionCaptureResultV1Schema.parse(await captureWorkflowDefinitionV1({ discussion, messageIds: ['answer'] }, context, {
        discussionAction: async () => ({ v: 1, serverId: 'home', discussionId: discussion.discussionId,
          messages: [message], hasMoreOlder: false, messageSeq: 2, incomplete: false }),
        workflowAction: async () => await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context }),
      }));
      expect(captured.status).toBe('ready');
      expect(captured.provenance.workflow?.source).toEqual({ kind: 'repo', ref: workflow });
    }
  });

  it.each([false, true])('defers existing Run recipient-key writes until admitted continuation (cancel=%s)', async cancel => {
    const snapshot = runSnapshot();
    const { encryption, census } = await currentE2eeRunAccountFixture();
    const key = await prepareWorkflowRunDataKeyV1({ accountId: census.ownerAccountId, encryption, census, randomBytes });
    const peer = await createFirstAccountPqEnrollmentFromRecoverySecretV1({
      homeId: runFixtureHomeId, accountId: 'peer', recoverySecret: randomBytes(32), randomBytes,
    });
    snapshot.keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ ...census, visibleTeamId: 'team-a',
      dataEncryptionKey: key.recipientKeyEnvelopes[0]!.encryptedDataKey,
      callerDataEncryptionKey: key.recipientKeyEnvelopes[0]!.encryptedDataKey,
      recipients: [{ recipientAccountId: 'peer', contentKey: { status: 'unavailable', reason: 'encryption_setup_required' },
        signedXWingRecipient: peer, recipientEd25519Pk: peer.binding.ed25519Pk,
        contentPublicKeyFingerprint: projectVerifiedOtherResourceRecipientV1(peer.binding).bindingFingerprint,
        encryptedDataKey: null, recipientContentPublicKeyFingerprint: null }],
    });
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      ...key.runCrypto, randomBytes, binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, visibleTeamId: 'team-a' },
    }));
    const writes: string[] = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'run-key.census') return snapshot.keyCensus;
      if (operation.operation === 'run-key.commit') { writes.push(operation.operation);
        return { appliedRecipientAccountIds: ['peer'], skippedRecipientAccountIds: [] }; }
      throw new Error(`unexpected_storage_operation:${operation.operation}`);
    } }), resolveEncryption: async () => encryption, resolveSubjectServerId: async () => runFixtureHomeId, randomBytes });
    const controller = new AbortController();
    const context: ActionExecutorContext = { surface: 'cli', authority: 'present_user', defaultSessionId: 'origin-1',
      signal: controller.signal, externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } };
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'saved', definitionId: 'def-1',
      revision: { headerVersion: 1, bodyVersion: 1 } } });
    const prepared = await owner.prepareStartApproval({ actionId: 'workflow.run.start', input, context }, {});
    expect(writes).toEqual([]);
    if (cancel) controller.abort();
    const execution = prepared.executeAdmittedAction!({ actionId: 'workflow.run.start', input, context,
      execute: async () => { throw new Error('prepared_rejoin_must_not_restart'); } });
    if (cancel) { await expect(execution).rejects.toMatchObject({ name: 'AbortError' }); expect(writes).toEqual([]); }
    else { await expect(execution).resolves.toMatchObject({ ok: true, result: { admission: 'existing' } });
      expect(writes).toEqual(['run-key.commit']); }
  });

  it.each([true, false])("refreshes a member's own Run copy only to the key this device holds (named by the Home=%s)", async held => {
    const snapshot = runSnapshot(), recoverySecret = randomBytes(32);
    const { census } = await currentE2eeRunAccountFixture();
    const encryption = runFixtureEncryption({ type: 'legacy', secret: recoverySecret, contentRoot: deriveAccountContentRootV2(recoverySecret) });
    const enroll = (secret: Uint8Array) => createFirstAccountPqEnrollmentFromRecoverySecretV1({ homeId: runFixtureHomeId, accountId: 'member',
      recoverySecret: secret, randomBytes });
    const own = await enroll(recoverySecret), named = held ? own : await enroll(randomBytes(32));
    const runDataKey = randomBytes(32);
    const copy = await sealAccountRecipientDataKey({ purpose: 'workflow-run', dataKey: runDataKey, randomBytes,
      recipient: { kind: 'other', recipient: projectVerifiedOtherResourceRecipientV1(own.binding) } });
    snapshot.keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ ...census, access: 'view', visibleTeamId: 'team-a',
      dataEncryptionKey: retainedRunKeyFixture(encryption).encryptedDataKey, callerDataEncryptionKey: copy.encryptedDataKey,
      recipients: [{ recipientAccountId: 'member', contentKey: { status: 'unavailable', reason: 'encryption_setup_required' },
        signedXWingRecipient: named, recipientEd25519Pk: named.binding.ed25519Pk,
        contentPublicKeyFingerprint: projectVerifiedOtherResourceRecipientV1(named.binding).bindingFingerprint,
        encryptedDataKey: null, recipientContentPublicKeyFingerprint: null }],
    });
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'e2ee', runDataKey, randomBytes, binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, visibleTeamId: 'team-a' },
    }));
    const sent: string[] = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation === 'run-key.commit') {
        sent.push(...operation.recipientKeyEnvelopes.map(envelope => envelope.recipientAccountId));
        return { appliedRecipientAccountIds: ['member'], skippedRecipientAccountIds: [] };
      }
      throw new Error(`unexpected_storage_operation:${operation.operation}`);
    } }), resolveAccountId: async () => 'member', resolveEncryption: async () => encryption,
      resolveSubjectServerId: async () => runFixtureHomeId, randomBytes });
    const read = owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} });
    if (held) await expect(read).resolves.toMatchObject({ run: { id: runId } });
    else await expect(read).rejects.toMatchObject({ code: 'recipient_key_unavailable' });
    expect(sent).toEqual(held ? ['member'] : []);
  });

  it('reads and cancels a retained combined Publish Run without executing its retired parent', async () => {
    const snapshot = runSnapshot();
    if (!acceptedSnapshotResult.ok) throw new Error('accepted_snapshot_fixture_required');
    // Historical parent shape from publishProject.testkit.ts (2026-11-06),
    // retained as opaque approval data rather than parsed against the live registry.
    const parent = { actionId: 'deployments.publish', input: { serverId: 'home', requestKey: 'publish-reviewed',
      hostMachineId: 'machine-a', project: { kind: 'existing', projectSourceId: 'source', sourceRevision: 1 },
      definition: { kind: 'stored', contentRevision: 1, composeDigest: 'sha256:' + 'a'.repeat(64) },
      destination: { kind: 'ownServer', machines: [{ machineId: 'machine-a', installationId: 'installed' }],
        controllerMachineId: 'machine-a', buildMachineId: 'machine-a' },
      environment: { kind: 'existing', environmentId: 'environment', expectedRevision: 1 },
      preparedChildren: { deploy: { serverId: 'home', environmentId: 'environment', expectedRevision: 1,
        targetLinkId: 'target', expectedTargetLinkRevision: 1, requestKey: 'deploy-reviewed',
        contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 } } } };
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot,
        approvedOperation: { parent, approvedBy: { accountId: 'account-1' }, steps: [] } },
    }));
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation === 'cancel') return { run: { ...snapshot.run, state: 'cancelled' }, intent: 'cancel_requested' };
      throw new Error(`unexpected_legacy_run_effect:${operation.operation}`);
    } }));
    const detail = WorkflowRunGetResultV1Schema.parse(await owner.execute({
      actionId: 'workflow.run.get', input: { runId }, context: {} }));
    expect(detail.run).toMatchObject({ id: runId, state: 'queued' });
    expect(detail.definition).toEqual(acceptedSnapshotResult.snapshot.definition);
    await expect(owner.execute({ actionId: 'workflow.run.cancel', input: { runId, expectedRevision: 0 }, context: {} }))
      .resolves.toMatchObject({ run: { state: 'cancelled' }, intent: 'cancel_requested' });
  });

  it.each(['accepted', 'refused', 'unconfirmed'] as const)('retains direct Run requester custody before admission and handles %s admission', async outcome => {
    // Custody and Run storage are persistent host/network boundaries; admission stays real.
    const retained = new Set<string>();
    const snapshot = runSnapshot();
    const deps = ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') throw Object.assign(new Error('missing'), { code: 'run_not_found' });
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      expect(retained.has(runId)).toBe(true);
      if (outcome === 'refused') throw Object.assign(new Error('denied'), { response: { status: 403 } });
      if (outcome === 'unconfirmed') throw new Error('connection_lost');
      return { run: snapshot.run, kind: 'created' };
    } });
    const owner = createWorkflowAccountRunActionOwner({ ...deps,
      workflowRequesterCustody: {
        retain: async ({ scopeId, machineId }) => { expect(machineId).toBe('machine-a'); retained.add(scopeId); },
        retire: async ({ scopeId }) => { retained.delete(scopeId); },
      },
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
    });
    const start = owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
      runId, source: { kind: 'inline', definition },
    }), context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } });
    if (outcome === 'accepted') await expect(start).resolves.toMatchObject({ run: { id: runId } });
    else if (outcome === 'refused') await expect(start).rejects.toMatchObject({ code: 'run_access_denied' });
    else await expect(start).rejects.toBeDefined();
    expect(retained.has(runId)).toBe(outcome !== 'refused');
  });

  it.each((['running', 'succeeded'] as const).flatMap(state => [false, true].map(replay => ({ state, replay }))))(
    'settles requester custody when a competing admission already reached $state (replay: $replay)', async ({ state, replay }) => {
    const retained = new Set<string>();
    const requestedRunId = replay ? '22222222-2222-4222-8222-222222222222' : runId;
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (replay && operation.runId === runId) return runSnapshot();
        if (committed) return committed;
        throw Object.assign(new Error('missing'), { code: 'run_not_found' });
      }
      if (operation.operation === 'run-key.commit') return { kind: 'unchanged' };
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      expect(retained.has(requestedRunId)).toBe(true);
      committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope),
        keyCensus: { ...runSnapshot().keyCensus, runId: requestedRunId },
        run: { ...runSnapshot().run, id: requestedRunId, state, workflowCustodyState: 'settled',
          finishedAt: state === 'succeeded' ? '2026-01-01T00:01:00.000Z' : null } };
      throw Object.assign(new Error('competing_admission'), { code: 'currentness_conflict', status: 409 });
    } }), workflowRequesterCustody: {
      retain: async ({ scopeId }) => { retained.add(scopeId); },
      retire: async ({ scopeId }) => { retained.delete(scopeId); },
    }, resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
      project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
      runId: requestedRunId, source: { kind: 'inline', definition, ...(replay ? { replay: { runId } } : {}) },
    }), context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } })).resolves.toMatchObject({ admission: 'existing', run: { state } });
    expect(retained.has(requestedRunId)).toBe(state === 'running');
  });

  it.each(['owner', 'action', 'action-retired-field', 'action-e2ee-retired-field', 'approve-interrupted', 'stop-before-approval'] as const)(
    'retries stored original input with frozen renderedText through %s', async entry => {
      const stopped = entry === 'stop-before-approval';
      const usesApproval = stopped || entry === 'approve-interrupted';
      const expectedRevision = usesApproval ? 6 : 2;
      const base = runSnapshot();
      base.run = { ...base.run, state: stopped ? 'running' : 'interrupted', revision: stopped ? 5 : expectedRevision };
      const { encryption, census: accountCensus } = await currentRunAccountFixture(entry === 'action-e2ee-retired-field' ? 'e2ee' : 'plain');
      const prepared = await prepareWorkflowRunDataKeyV1({ accountId: 'account-1', encryption, census: accountCensus, randomBytes });
      const crypto = { ...prepared.runCrypto, randomBytes };
      if (prepared.runCrypto.mode === 'e2ee') {
        if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
        base.keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ ...base.keyCensus,
          encryptionMode: 'e2ee', ownerAccountCurrentness: encryption.witness,
          dataEncryptionKey: prepared.recipientKeyEnvelopes[0]!.encryptedDataKey,
          callerDataEncryptionKey: prepared.recipientKeyEnvelopes[0]!.encryptedDataKey });
        base.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
          ...crypto, binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
          acceptedSnapshot: acceptedSnapshotResult.snapshot,
        }));
      }
      const root = storedRootInvocation(base);
      root.contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        ...crypto, binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
          recordId: root.index.id, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' }, progress: root.progress,
      }));
      const snapshot = { ...base, checkpointEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({
        ...crypto, binding: { v: 1, purpose: 'checkpoint', accountId: 'account-1', runId },
        checkpoint: { kind: 'happier.workflow-checkpoint.v1', rootRecordId: root.index.id, nextSequence: '2',
          frontier: { nextBlockOrdinal: 0, paused: false } },
      })) };
      const recordId = '33333333-3333-4333-8333-333333333333';
      const index = WorkflowRunInvocationIndexV1Schema.parse({ id: recordId, runId, sequence: '1',
        parentRecordId: root.index.id, memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'failed',
        createdAt: base.run.createdAt, updatedAt: base.run.updatedAt });
      const original = { document: { text: 'Authored work', references: [], attachments: [] },
        input: [{ body: 'Admitted origin' }], renderedText: 'Frozen admitted input' };
      const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
        blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: recordId,
        execution: { kind: 'session', sessionId: 'stopped-session', localInputId: 'original-input' },
        input: { ...original, ...(entry.includes('retired-field') ? { retiredProjection: true } : {}) } });
      const rows = new Map([[root.index.id, { index: root.index, contentEnvelope: root.contentEnvelope }],
        [recordId, { index, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
          ...crypto, binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
            recordId, sequence: '1', parentRecordId: root.index.id, memberOrdinal: '0', attempt: '0' }, progress,
        })) }]]);
      let approvalStateReads = 0;
      const owner = createWorkflowAccountRunActionOwner({
        ...ownerDeps({ execute: async operation => {
          if (operation.operation === 'get') {
            if (operation.projection === 'revision') {
              approvalStateReads++;
              return { run: { state: snapshot.run.state, revision: snapshot.run.revision } };
            }
            return snapshot;
          }
          if (operation.operation === 'cancel' && stopped) {
            snapshot.run = { ...snapshot.run, state: 'cancelled', revision: 6, workflowCustodyState: 'settled' };
            rows.set(root.index.id, { ...rows.get(root.index.id)!, index: { ...root.index, lifecycle: 'cancelled' } });
            return { run: snapshot.run, intent: 'cancel_requested' };
          }
          if (operation.operation === 'invocations.list') return {
            invocations: [...rows.values()].map(row => row.index),
            parentRevision: snapshot.run.revision,
            keyCensus: snapshot.keyCensus,
            progressEnvelopesByInvocationId: Object.fromEntries([...rows].map(([id, row]) => [id, row.contentEnvelope])),
          };
          if (operation.operation === 'invocations.get') {
            return { invocation: { ...rows.get(String(operation.invocationId)), parentRevision: snapshot.run.revision } };
          }
          if (operation.operation !== 'invocations.recover') throw new Error('unexpected_storage_operation');
          // Only the persistent storage transport is substituted. Opening,
          // causal recovery, normalization and sealing use production owners.
          expect(operation.recoveries).toHaveLength(1);
          const recovery = (operation.recoveries as { invocationId: string; newInvocationId: string; contentEnvelope: string }[])[0]!;
          expect(recovery.invocationId).toBe(recordId);
          const replacement = { ...index, id: recovery.newInvocationId, attempt: '1', sequence: '2', lifecycle: 'pending' as const };
          rows.set(recordId, { ...rows.get(recordId)!, index: { ...index, lifecycle: 'superseded' } });
          rows.set(replacement.id, { index: replacement, contentEnvelope: recovery.contentEnvelope });
          snapshot.run = { ...snapshot.run, state: 'queued', revision: expectedRevision + 1 };
          return { disposition: 'accepted', run: snapshot.run, invocations: [replacement] };
        } }),
        resolveEncryption: async () => encryption,
        randomBytes,
        observeRecovery: async () => ({ activity: 'not_active', canReattach: false, canContinueConversation: false }),
      });
      const input = { runId, invocation: { recordId }, expectedRevision, causalInvocationIds: [recordId],
        conversation: 'fresh_agent' as const, input: { kind: 'original' as const } };
      const context = { surface: 'ui', authority: 'present_user', callerPermissionMode: 'safe-yolo', actionRequestId: 'retry-original' } as const;
      const accepted = { disposition: 'accepted', run: { state: 'queued', revision: expectedRevision + 1 }, invocation: { attempt: '1', lifecycle: 'pending' } };
      if (entry === 'owner') {
        await expect(owner.execute({ actionId: 'workflow.run.invocations.retry', input, context })).resolves.toMatchObject(accepted);
      } else {
        const unexpected = (): never => { throw new Error('retry_must_not_access_definitions'); };
        const definitions = createWorkflowDefinitionActions({ encodeListCursor: unexpected, assertDefinitionWriteAllowed: unexpected,
          artifactStore: { read: unexpected, list: unexpected, create: unexpected, update: unexpected, delete: unexpected } });
        const workflowAction = createWorkflowActionExecutor({ definitions, runs: owner, isWorkflowFeatureEnabled: () => true });
        if (usesApproval) {
          const cliContext = { ...context, surface: 'cli' as const, callerPermissionMode: 'default' as const,
            serverId: 'home', serverIdentityId: 'home-identity', actionCaller: { kind: 'host' as const },
            runtimeAccountId: 'account-1', actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: {
              'workflow.run.invocations.retry': { approvalRequiredSurfaces: ['cli'] },
            } }) };
          const artifactId = 'retry-approval';
          let approval: ApprovalRequest | null = null;
          const actions = createActionExecutor({ workflowAction,
            approvalsCreate: async ({ request }) => { approval = ApprovalRequestV2Schema.parse(request); return { artifactId }; },
            approvalsGet: async () => approval,
            approvalsUpdate: async ({ request, expectedStatus }) => {
              if (!approval) throw new Error('missing_approval');
              const next = ApprovalRequestV2Schema.parse(request);
              const transition = decideApprovalRequestTransition(approval, next, { expectedStatus });
              if (!transition.ok) return transition;
              approval = next;
              return { ok: true };
            },
            isApprovalExecutionOriginCurrent: async () => true,
          });
          if (stopped) {
            await expect(actions.execute('workflow.run.cancel', { runId, expectedRevision: 0 }, cliContext))
              .resolves.toMatchObject({ ok: true });
            expect(snapshot.run).toMatchObject({ state: 'cancelled', revision: 6, workflowCustodyState: 'settled' });
          }
          const retry = await actions.execute('workflow.run.invocations.retry', input, cliContext);
          if (stopped) {
            // On regression, exercise the erroneous approval so RED captures
            // the failure at the original approval decision boundary.
            const decision = approval && await actions.execute('approval.request.decide', { artifactId, decision: 'approve' }, cliContext);
            expect(retry, JSON.stringify({ retry, decision })).toMatchObject({ ok: false, errorCode: 'ineligible_state' });
            expect(approval).toBeNull();
            expect(rows.get(recordId)?.index.lifecycle).toBe('failed');
            expect(snapshot.run.revision).toBe(6);
            expect(approvalStateReads).toBe(1);
            return;
          }
          expect(retry).toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId } });
          await expect(actions.execute('approval.request.decide', { artifactId, decision: 'approve' }, cliContext))
            .resolves.toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true, result: accepted } } });
          expect(approvalStateReads).toBe(1);
        } else {
          await expect(createActionExecutor({ workflowAction }).execute('workflow.run.invocations.retry', input, context))
            .resolves.toMatchObject({ ok: true, result: accepted });
        }
      }
      const replacement = [...rows.values()].find(row => row.index.attempt === '1')!;
      const envelope = parseWorkflowStoredContentEnvelopeV1(replacement.contentEnvelope)!;
      const opened = openWorkflowProgressStoredEnvelopeV1({ ...crypto, envelope,
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: replacement.index.id,
          sequence: '2', parentRecordId: root.index.id, memberOrdinal: '0', attempt: '1' } });
      expect(opened).toMatchObject({ kind: 'available', content: { attempt: '1', previousAttemptRecordId: recordId,
        input: original, recovery: { conversation: 'fresh_agent', input: { kind: 'replacement', value: original } } } });
      if (opened.kind !== 'available') throw new Error('replacement_not_readable');
      expect(opened.content.input).toEqual(original);
      expect(opened.content.recovery?.input).toEqual({ kind: 'replacement', value: original });
      expect(opened.content.execution).toBeUndefined();
      expect(rows.size).toBe(3);
      expect(rows.get(recordId)?.index.lifecycle).toBe('superseded');
    });

  it.each(['receiver', 'root', 'no child', 'wrong action', 'wrong role', 'wrong receiver', 'wrong installation',
    'wrong Environment', 'missing Environment', 'wrong input', 'third Machine', 'other Project', 'different Run'] as const)(
    'binds combined Backup Setup placement and observation to the admitted receiver (%s)', async scenario => {
      const receiver = { machineId: 'receiver', installationId: 'receiver-installation', orchestrationDirectory: '/receiver-home' };
      const sourceMachine = scenario === 'root' ? receiver.machineId : 'source';
      const backupAction = 'deployments.backups.configure';
      const backupInput = { serverId: 'home', environmentId: 'production', expectedRevision: 1, intent: 'test',
        destinationSetup: { kind: 'anotherMachine', machineId: receiver.machineId, expectedInstallationId: receiver.installationId,
          receiverInputs: {}, senderIdentity: { publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJXmQhNPw7NtvqN7BA5pjk3OmlG6GgD2uXfMWLNa7z5h',
            sshPrivateKey: { kind: 'secret', ref: 'happier:shared-secret:v1:sender-key', resourceRevision: 1 } } },
        configuration: { configRevision: 1, destinationRef: { pluginId: 'example.storage', localId: 'sftp' },
          occurrenceId: 'reviewed', config: {}, credentialBindings: [],
          ownership: { environmentId: 'production', prefix: 'owned' },
          sources: [{ kind: 'dump', sourceId: 'data', service: 'database', consistency: 'logical' }] } };
      const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'backup-root-fixture',
        binding: { serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'account-1',
        authentication: { kind: 'account' as const, tokenEpoch: 0 }, machineId: sourceMachine, installationId: 'source-installation',
        requestId: 'backup-request', requestEnvelopeDigest: 'd'.repeat(43), accountEncryptionMode: 'plain',
        target: { kind: 'machine', machineId: sourceMachine }, admittedMachineRole: 'manage',
        ...(scenario === 'root' ? { actionId: BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply.action } : {
          actionId: backupAction, environmentId: backupInput.environmentId,
          deploymentNativeAdmission: projectDeploymentNativeAdmissionV1(backupAction, backupInput),
        }),
      } });
      const { binding } = authorization;
      const setup = BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply;
      const machineId = scenario === 'third Machine' ? 'third-machine' : receiver.machineId;
      const directory = scenario === 'other Project' ? '/another-project' : receiver.orchestrationDirectory;
      const parent = { actionId: setup.action, input: { homeId: 'home', machineId, targets: [
        { homeId: 'home', machineId, desiredRevision: 0, recipePlans: [], sources: [{ kind: 'direct' as const, setup: {} }] },
      ] } };
      const child = { actionId: scenario === 'wrong action' ? BACKUP_RECEIVER_SETUP_CHILDREN_V1.plan.action : setup.action,
        role: scenario === 'wrong role' ? BACKUP_RECEIVER_SETUP_CHILDREN_V1.plan.role : setup.role,
        input: scenario === 'wrong input' ? { ...parent.input, homeId: 'another-home' } : parent.input,
        ...(scenario === 'missing Environment' ? {} : { environmentId: scenario === 'wrong Environment' ? 'preview' : 'production' }),
        inputDigest: computeActionInputApprovalDigestV1(setup.action, parent.input) };
      const startRunId = scenario === 'different Run' || scenario === 'root' ? runId
        : deriveBackupReceiverSetupRunIdV1(binding, { ...child, actionId: setup.action, role: setup.role, environmentId: 'production' });
      if (!startRunId) throw new Error('Missing Backup Setup Run identity in the fixture');
      const start = WorkflowRunStartRequestV1Schema.parse({ runId: startRunId, source: { kind: 'inline', definition: {
        version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'action', id: 'setup', actionId: parent.actionId,
          input: Object.fromEntries(Object.entries(parent.input).map(([key, value]) => [key, { kind: 'literal', value }])) }],
      } } });
      const rootContext: ActionExecutorContext = { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' },
        actionRequestId: binding.requestId, callerPermissionMode: 'default', approvedActionReplay: { artifactId: 'setup-approval' },
        presentUserApproval: { artifactId: 'setup-approval', actionId: parent.actionId, requestId: binding.requestId,
          inputDigest: computeActionInputApprovalDigestV1(parent.actionId, parent.input), decidingAccountId: binding.accountId },
        externalActionTarget: binding.target, externalActionExecutionAuthorization: authorization };
      const snapshot = runSnapshot();
      const run = { ...snapshot.run, id: startRunId, machineId, state: 'succeeded', workflowCustodyState: 'settled' };
      const admissions: unknown[] = [];
      let acceptedEnvelope: unknown;
      const storage = vi.fn<WorkflowAccountRunActionDeps['storage']['execute']>(async operation => {
        if (operation.operation === 'get' && acceptedEnvelope && operation.runId === startRunId) {
          return { ...snapshot, run, acceptedEnvelope, keyCensus: { ...snapshot.keyCensus, runId: startRunId } };
        }
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation === 'wait') return { observation: 'terminal', matchedCondition: 'terminal', run };
        if (operation.operation === 'invocations.list') return { invocations: [], parentRevision: run.revision };
        if (operation.operation !== 'admit') throw new Error(`unexpected_storage_operation:${operation.operation}`);
        admissions.push(operation);
        acceptedEnvelope = operation.acceptedEnvelope;
        return { kind: 'created', run };
      });
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: storage }), readCombinedRunHost: async () => receiver,
        prepareWorkspace: async ({ projectTarget }) => ({ ok: true, workspaceTarget: { project: {
          machineId: projectTarget.machineId, directory: projectTarget.directory, checkoutRootPath: projectTarget.directory } } }),
        resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
          readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
      });
      const execute = async (context: ActionExecutorContext) => {
        const request: WorkflowCombinedRunStartV1 = { parent, start, context, orchestrationTarget: { machineId, directory } };
        const read = { actionId: 'workflow.run.invocations.list' as const, input: { runId: startRunId, includeContent: true }, context };
        const mismatch = { code: 'target_unavailable', details: { reason: 'target_binding_mismatch' } };
        if (scenario !== 'receiver' && scenario !== 'root') {
          await expect(owner.startCombined(request)).rejects.toMatchObject(mismatch);
          if (scenario !== 'no child') {
            await expect(owner.waitCombined(request)).rejects.toMatchObject(mismatch);
            await expect(owner.readCombinedInvocations(request, read)).rejects.toMatchObject(mismatch);
          }
          expect(admissions).toEqual([]);
          return;
        }
        expect(await owner.startCombined(request)).toMatchObject({ admission: 'created', run: { id: startRunId, machineId } });
        expect(admissions).toEqual([expect.objectContaining({ runId: startRunId, machineId })]);
        const accepted = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
          binding: { v: 1, purpose: 'accepted_snapshot', accountId: binding.accountId, runId: startRunId },
          envelope: parseWorkflowStoredContentEnvelopeV1(String(acceptedEnvelope)) });
        expect(accepted).toMatchObject({ kind: 'available', content: { workspaceTarget: { project: { machineId, directory } } } });
        expect(await owner.waitCombined(request)).toMatchObject({ run: { id: startRunId, state: 'succeeded' } });
        expect(await owner.readCombinedInvocations(request, read)).toMatchObject({ invocationDetails: [] });
        if (scenario === 'receiver') {
          storage.mockClear();
          await expect(owner.readCombinedInvocations(request, { ...read, input: { ...read.input, runId } })).rejects.toMatchObject(mismatch);
          await expect(owner.waitCombined({ ...request, start: { ...start, runId } })).rejects.toMatchObject(mismatch);
          expect(storage).not.toHaveBeenCalled();
          await expect(owner.execute(read)).rejects.toMatchObject(mismatch);
          await expect(owner.waitCombined({ ...request, context: rootContext })).rejects.toMatchObject(mismatch);
          await expect(owner.readCombinedInvocations({ ...request, context: rootContext }, { ...read, context: rootContext }))
            .rejects.toMatchObject(mismatch);
        }
      };
      if (scenario === 'root' || scenario === 'no child') await execute(rootContext);
      else await invokeHostAdmittedSignedReviewedChildV1({ context: rootContext, child,
        receivingAdmission: { actorAccountId: binding.accountId, custodianAccountId: 'receiver-owner',
          machineId: scenario === 'wrong receiver' ? 'another-receiver' : receiver.machineId,
          installationId: scenario === 'wrong installation' ? 'other-installation' : receiver.installationId,
          role: 'manage', encryptionMode: 'plain' }, execute: (_input, context) => execute(context) });
    });

  it.each([
    { label: 'RPC host context without actionCaller', surface: 'ui' as const, actionCaller: undefined },
    { label: 'CLI host context with actionCaller', surface: 'cli' as const, actionCaller: { kind: 'host' as const } },
  ])('admits and rejoins combined Backup receiver Setup Apply without local approval replay ($label)', async ({ surface, actionCaller }) => {
    const receiver = { machineId: 'receiver', installationId: 'receiver-installation', orchestrationDirectory: '/receiver-home' };
    const backupAction = 'deployments.backups.configure';
    const backupInput = { serverId: 'home', environmentId: 'production', expectedRevision: 1, intent: 'test',
      destinationSetup: { kind: 'anotherMachine', machineId: receiver.machineId, expectedInstallationId: receiver.installationId,
        receiverInputs: {}, senderIdentity: { publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJXmQhNPw7NtvqN7BA5pjk3OmlG6GgD2uXfMWLNa7z5h',
          sshPrivateKey: { kind: 'secret', ref: 'happier:shared-secret:v1:sender-key', resourceRevision: 1 } } },
      configuration: { configRevision: 1, destinationRef: { pluginId: 'example.storage', localId: 'sftp' },
        occurrenceId: 'reviewed', config: {}, credentialBindings: [],
        ownership: { environmentId: 'production', prefix: 'owned' },
        sources: [{ kind: 'dump', sourceId: 'data', service: 'database', consistency: 'logical' }] } };
    const parsedAuthorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'backup-root-fixture',
      binding: { serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'account-1',
        authentication: { kind: 'account' as const, tokenEpoch: 0 }, machineId: 'source', installationId: 'source-installation',
        requestId: 'backup-request', requestEnvelopeDigest: 'd'.repeat(43), accountEncryptionMode: 'plain',
        target: { kind: 'machine', machineId: 'source' }, admittedMachineRole: 'manage',
        actionId: backupAction, environmentId: backupInput.environmentId,
        deploymentNativeAdmission: projectDeploymentNativeAdmissionV1(backupAction, backupInput) } });
    const authorization: ExternalActionExecutionAuthorizationV1 = {
      ...parsedAuthorization,
      requesterAccountProjection: {
        accountId: 'account-1', serverId: 'home', accountEncryptionMode: 'plain',
        projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }),
        isCurrent: async () => true, readArtifact: async () => null,
      },
    };
    const { binding } = authorization;
    const setup = BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply;
    const parent = { actionId: setup.action, input: { homeId: 'home', machineId: receiver.machineId, targets: [
      { homeId: 'home', machineId: receiver.machineId, desiredRevision: 0, recipePlans: [], sources: [{ kind: 'direct' as const, setup: {} }] },
    ] } };
    const child = { actionId: setup.action, role: setup.role, input: parent.input, environmentId: 'production',
      inputDigest: computeActionInputApprovalDigestV1(setup.action, parent.input) };
    const startRunId = deriveBackupReceiverSetupRunIdV1(binding, child);
    if (!startRunId) throw new Error('Missing Backup Setup Run identity in the fixture');
    const start = WorkflowRunStartRequestV1Schema.parse({ runId: startRunId, source: { kind: 'inline', definition: {
      version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'action', id: 'setup-0', actionId: parent.actionId,
        input: Object.fromEntries(Object.entries(parent.input).map(([key, value]) => [key, { kind: 'literal', value }])) }],
    } } });
    const snapshot = runSnapshot();
    const run = { ...snapshot.run, id: startRunId, machineId: receiver.machineId, state: 'succeeded' as const, workflowCustodyState: 'settled' as const };
    let acceptedEnvelope: string | undefined;
    const admissions: unknown[] = [];
    const storage = vi.fn<WorkflowAccountRunActionDeps['storage']['execute']>(async operation => {
      if (operation.operation === 'get' && acceptedEnvelope && operation.runId === startRunId) {
        return { ...snapshot, run, acceptedEnvelope, keyCensus: { ...snapshot.keyCensus, runId: startRunId } };
      }
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation !== 'admit') throw new Error(`unexpected_storage_operation:${operation.operation}`);
      admissions.push(operation);
      acceptedEnvelope = String(operation.acceptedEnvelope);
      return { kind: 'created', run };
    });
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: storage }), readCombinedRunHost: async () => receiver,
      prepareWorkspace: async ({ projectTarget }) => ({ ok: true, workspaceTarget: { project: {
        machineId: projectTarget.machineId, directory: projectTarget.directory, checkoutRootPath: projectTarget.directory } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
    });
    const receiverContext: ActionExecutorContext = { surface, authority: 'present_user',
      ...(actionCaller ? { actionCaller } : {}),
      actionRequestId: binding.requestId, runtimeAccountId: binding.accountId, serverId: 'home', serverIdentityId: 'home',
      callerPermissionMode: 'default', externalActionTarget: binding.target, externalActionExecutionAuthorization: authorization };
    await invokeHostAdmittedSignedReviewedChildV1({
      context: receiverContext, child,
      receivingAdmission: { actorAccountId: binding.accountId, custodianAccountId: 'receiver-owner',
        machineId: receiver.machineId, installationId: receiver.installationId, role: 'manage', encryptionMode: 'plain' },
      execute: async (_input, admittedContext) => {
        const request: WorkflowCombinedRunStartV1 = { parent, start, context: admittedContext,
          orchestrationTarget: { machineId: receiver.machineId, directory: receiver.orchestrationDirectory } };
        expect(await owner.startCombined(request)).toMatchObject({ admission: 'created', run: { id: startRunId, machineId: receiver.machineId } });
        expect(admissions).toHaveLength(1);
        const accepted = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
          binding: { v: 1, purpose: 'accepted_snapshot', accountId: binding.accountId, runId: startRunId },
          envelope: parseWorkflowStoredContentEnvelopeV1(String(acceptedEnvelope)) });
        expect(accepted).toMatchObject({ kind: 'available', content: { approvedOperation: {
          parent, approvedBy: { accountId: 'account-1' }, steps: [{ actionId: setup.action, input: parent.input }],
        } } });
        // Idempotent rejoin through projectExisting must also verify the same admitted Backup receiver proof.
        expect(await owner.startCombined(request)).toMatchObject({ admission: 'existing', run: { id: startRunId, machineId: receiver.machineId } });
        expect(admissions).toHaveLength(1);
        // Standalone workflow.run.start under the same context must still fail closed.
        await expect(prepareWorkflowApprovedOperation({
          parent: { actionId: 'workflow.run.start', input: start },
          steps: [{ actionId: setup.action, input: parent.input }],
          context: admittedContext,
        })).rejects.toMatchObject({ code: 'approval_required' });
      },
    });
  });

  it('fails closed in prepareWorkflowApprovedOperation on any forged, downgraded, revoked, or mismatched Backup receiver Setup proof', async () => {
    const receiver = { machineId: 'receiver', installationId: 'receiver-installation' };
    const backupAction = 'deployments.backups.configure';
    const backupInput = { serverId: 'home', environmentId: 'production', expectedRevision: 1, intent: 'test',
      destinationSetup: { kind: 'anotherMachine', machineId: receiver.machineId, expectedInstallationId: receiver.installationId,
        receiverInputs: {}, senderIdentity: { publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJXmQhNPw7NtvqN7BA5pjk3OmlG6GgD2uXfMWLNa7z5h',
          sshPrivateKey: { kind: 'secret', ref: 'happier:shared-secret:v1:sender-key', resourceRevision: 1 } } },
      configuration: { configRevision: 1, destinationRef: { pluginId: 'example.storage', localId: 'sftp' },
        occurrenceId: 'reviewed', config: {}, credentialBindings: [],
        ownership: { environmentId: 'production', prefix: 'owned' },
        sources: [{ kind: 'dump', sourceId: 'data', service: 'database', consistency: 'logical' }] } };
    const setup = BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply;
    const parentInput = { homeId: 'home', machineId: receiver.machineId, targets: [
      { homeId: 'home', machineId: receiver.machineId, desiredRevision: 0, recipePlans: [], sources: [{ kind: 'direct' as const, setup: {} }] },
    ] };
    const baseBinding = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'backup-root-fixture',
      binding: { serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'account-1',
        authentication: { kind: 'account' as const, tokenEpoch: 0 }, machineId: 'source', installationId: 'source-installation',
        requestId: 'backup-request', requestEnvelopeDigest: 'd'.repeat(43), accountEncryptionMode: 'plain',
        target: { kind: 'machine', machineId: 'source' }, admittedMachineRole: 'manage',
        actionId: backupAction, environmentId: backupInput.environmentId,
        deploymentNativeAdmission: projectDeploymentNativeAdmissionV1(backupAction, backupInput) } }).binding;
    const makeProjection = (accountId = 'account-1', current = true) => ({
      accountId, serverId: 'home', accountEncryptionMode: 'plain' as const,
      projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }),
      isCurrent: async () => current, readArtifact: async () => null,
    });
    const baseAuthorization = (overrides?: Partial<ExternalActionExecutionAuthorizationV1>,
      bindingOverrides?: Record<string, unknown>): ExternalActionExecutionAuthorizationV1 => ({
      v: 1, token: 'backup-root-fixture',
      binding: { ...baseBinding, ...bindingOverrides } as ExternalActionExecutionAuthorizationV1['binding'],
      requesterAccountProjection: makeProjection(),
      ...overrides,
    });
    const baseChild = { actionId: setup.action, role: setup.role, input: parentInput, environmentId: 'production',
      inputDigest: computeActionInputApprovalDigestV1(setup.action, parentInput) };
    const baseReceiving = { actorAccountId: 'account-1', custodianAccountId: 'receiver-owner',
      machineId: receiver.machineId, installationId: receiver.installationId, role: 'manage' as const, encryptionMode: 'plain' as const };
    const baseContext = (overrides?: Partial<ActionExecutorContext>): ActionExecutorContext => ({
      surface: 'ui', authority: 'present_user', actionRequestId: 'backup-request', runtimeAccountId: 'account-1',
      serverId: 'home', serverIdentityId: 'home', externalActionTarget: baseBinding.target,
      externalActionExecutionAuthorization: baseAuthorization(),
      ...overrides,
    });
    const runCase = async (options?: {
      wrapChild?: boolean;
      withReceiving?: boolean;
      child?: typeof baseChild;
      receiving?: typeof baseReceiving;
      context?: ActionExecutorContext;
      parent?: { actionId: ActionId; input: Record<string, unknown> };
      steps?: readonly { actionId: ActionId; input: Record<string, unknown>; binding?: unknown }[];
    }) => {
      const targetParent = options?.parent ?? { actionId: setup.action, input: parentInput };
      const targetSteps = (options?.steps ?? [{ actionId: setup.action, input: parentInput }]) as Parameters<typeof prepareWorkflowApprovedOperation>[0]['steps'];
      const ctx = options?.context ?? baseContext();
      if (options?.wrapChild === false) {
        return await prepareWorkflowApprovedOperation({ parent: targetParent, steps: targetSteps, context: ctx });
      }
      return await invokeHostAdmittedSignedReviewedChildV1({
        context: ctx,
        child: options?.child ?? baseChild,
        ...(options?.withReceiving === false ? {} : { receivingAdmission: options?.receiving ?? baseReceiving }),
        execute: (_input, admitted) => prepareWorkflowApprovedOperation({ parent: targetParent, steps: targetSteps, context: admitted }),
      });
    };

    // Baseline passes for both host and omitted actionCaller.
    expect(await runCase()).toEqual({ parent: { actionId: setup.action, input: parentInput },
      approvedBy: { accountId: 'account-1' }, steps: [{ actionId: setup.action, input: parentInput }] });
    expect(await runCase({ context: baseContext({ surface: 'cli', actionCaller: { kind: 'host' } }) })).toEqual({
      parent: { actionId: setup.action, input: parentInput }, approvedBy: { accountId: 'account-1' },
      steps: [{ actionId: setup.action, input: parentInput }] });

    const grantBinding = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'grant-fixture',
      binding: { serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'account-1',
        principalId: 'principal-1', credentialId: 'cred-1', grant: { v: 1 as const, actions: { families: [], ids: [backupAction] }, targets: null, approve: false, origins: [], models: null, permissionModes: null, create: null },
        machineId: 'source', installationId: 'source-installation', requestId: 'backup-request',
        requestEnvelopeDigest: 'd'.repeat(43), accountEncryptionMode: 'plain', target: { kind: 'machine', machineId: 'source' },
        admittedMachineRole: 'manage', actionId: backupAction, environmentId: backupInput.environmentId,
        deploymentNativeAdmission: projectDeploymentNativeAdmissionV1(backupAction, backupInput) } }).binding;

    const tamperedInput = { ...parentInput, homeId: 'other-home' };
    const tamperedTargetsInput = { ...parentInput, targets: [{ ...parentInput.targets[0], desiredRevision: 99 }] };
    const negativeCases: ReadonlyArray<readonly [string, Parameters<typeof runCase>[0]]> = [
      ['no host-admitted reviewed child proof', { wrapChild: false }],
      ['missing receivingAdmission proof', { withReceiving: false }],
      ['standalone workflow.run.start parent', { parent: { actionId: 'workflow.run.start', input: { runId, source: { kind: 'inline', definition: { version: 1, inputs: [], defaults: {}, blocks: [] } } } } }],
      ['wrong child role (plan)', { child: { ...baseChild, role: BACKUP_RECEIVER_SETUP_CHILDREN_V1.plan.role } }],
      ['wrong child actionId', { child: { ...baseChild, actionId: BACKUP_RECEIVER_SETUP_CHILDREN_V1.plan.action } }],
      ['wrong child environmentId', { child: { ...baseChild, environmentId: 'staging' } }],
      ['missing child environmentId', { child: { actionId: setup.action, role: setup.role, input: parentInput, inputDigest: baseChild.inputDigest } as typeof baseChild }],
      ['tampered child input', { child: { ...baseChild, input: tamperedTargetsInput } }],
      ['tampered parent input', { parent: { actionId: setup.action, input: tamperedInput }, steps: [{ actionId: setup.action, input: tamperedInput }] }],
      ['receivingAdmission role is use instead of manage', { receiving: { ...baseReceiving, role: 'use' as unknown as 'manage' } }],
      ['receivingAdmission actorAccountId mismatch', { receiving: { ...baseReceiving, actorAccountId: 'foreign-account' } }],
      ['receivingAdmission installationId mismatch', { receiving: { ...baseReceiving, installationId: 'other-installation' } }],
      ['receivingAdmission machineId mismatch', { receiving: { ...baseReceiving, machineId: 'other-machine' } }],
      ['wrong binding.actionId', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({}, { actionId: 'deployments.deploy' }) }) }],
      ['missing binding.deploymentNativeAdmission', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({}, { deploymentNativeAdmission: undefined }) }) }],
      ['wrong binding.environmentId', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({}, { environmentId: 'staging' }) }) }],
      ['binding.requestId mismatch', { context: baseContext({ actionRequestId: 'other-request' }) }],
      ['binding.sessionActionOrigin present', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({}, { sessionActionOrigin: { caller: { kind: 'session', sessionId: 'sess-1' }, permissionMode: 'default', surface: 'agent' } }) }) }],
      ['binding.workflowActionOrigin present', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({}, { workflowActionOrigin: { runId, requestId: 'backup-request' } }) }) }],
      ['API-token grant binding without account authentication', { context: baseContext({ externalActionExecutionAuthorization: { v: 1, token: 'grant-fixture', binding: grantBinding, requesterAccountProjection: makeProjection() } }) }],
      ['missing requesterAccountProjection', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({ requesterAccountProjection: undefined }) }) }],
      ['forged requesterAccountProjection accountId', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({ requesterAccountProjection: makeProjection('foreign-account', true) }) }) }],
      ['revoked requesterAccountProjection (isCurrent=false)', { context: baseContext({ externalActionExecutionAuthorization: baseAuthorization({ requesterAccountProjection: makeProjection('account-1', false) }) }) }],
      ['downgraded authority (account_automation)', { context: baseContext({ authority: 'account_automation' }) }],
      ['disallowed surface (agent)', { context: baseContext({ surface: 'agent' }) }],
      ['disallowed surface (api)', { context: baseContext({ surface: 'api' }) }],
      ['non-host actionCaller (session)', { context: baseContext({ actionCaller: { kind: 'session', sessionId: 'sess-1' } }) }],
      ['non-host actionCaller (plugin)', { context: baseContext({ actionCaller: { kind: 'plugin', pluginId: 'ext.plugin' } }) }],
      ['mismatched runtimeAccountId', { context: baseContext({ runtimeAccountId: 'foreign-account' }) }],
      ['sessionInputSource present', { context: baseContext({ sessionInputSource: { kind: 'session', sessionId: 'sess-1' } as never }) }],
      ['causalPermissionAuthority present', { context: baseContext({ causalPermissionAuthority: 'session' as never }) }],
      ['rpcSessionAuthorization present', { context: baseContext({ rpcSessionAuthorization: { sessionId: 'sess-1' } as never }) }],
      ['empty steps', { steps: [] }],
      ['extra step appended', { steps: [{ actionId: setup.action, input: parentInput }, { actionId: setup.action, input: parentInput }] }],
      ['unrelated step actionId', { steps: [{ actionId: 'machines.setup.plan', input: { homeId: 'home', machineId: receiver.machineId } }] }],
      ['step input differs from parent input', { steps: [{ actionId: setup.action, input: tamperedTargetsInput }] }],
    ];
    for (const [label, opts] of negativeCases) {
      await expect(runCase(opts), label).rejects.toMatchObject({ code: 'approval_required' });
    }
  });

  it('takes a token that names the setup of a computer as its person\'s yes for that setup alone, and records the token', async () => {
    const actionId = 'machines.setup.apply' as const;
    const input = { homeId: 'home', machineId: 'machine-a', targets: [
      { homeId: 'home', machineId: 'machine-a', desiredRevision: 0, recipePlans: [], sources: [{ kind: 'direct' as const, setup: {} }] },
    ] };
    const withApp = { ...input, targets: [{ ...input.targets[0]!, appChildren: [{ actionId: 'deployments.deploy', input: {} }] }] };
    type Call = Parameters<typeof prepareWorkflowApprovedOperation>[0];
    const prepare = async (options: { grant?: object; projectedAccountId?: string; current?: boolean; parent?: Call['parent']; steps?: Call['steps'] } = {}) => {
      const grant = ApiTokenGrantV1Schema.parse({ ...API_TOKEN_FULL_GRANT_V1, approve: false,
        actions: { families: [], ids: [actionId] }, targets: { sessions: [], machines: ['machine-a'] }, ...options.grant });
      const principal = { accountId: 'account-1', principalId: 'account-1', credentialId: 'token-1', grant };
      const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'token-root', binding: {
        serverIdentityId: 'home', custodianAccountId: 'account-1', ...principal, machineId: 'machine-a', installationId: 'installation-a',
        requestId: 'token-request', requestEnvelopeDigest: 'd'.repeat(43), accountEncryptionMode: 'plain',
        target: { kind: 'machine', machineId: 'machine-a' }, admittedMachineRole: 'manage', actionId } });
      return await prepareWorkflowApprovedOperation({ parent: options.parent ?? { actionId, input }, steps: options.steps ?? [{ actionId, input }],
        context: { surface: 'api', authority: 'account_automation', actionCaller: { kind: 'host' }, actionRequestId: 'token-request',
          runtimeAccountId: 'account-1', serverId: 'home', externalActionCredential: { ...principal, authority: 'account_automation' },
          externalActionExecutionAuthorization: { ...authorization, requesterAccountProjection: {
            accountId: options.projectedAccountId ?? 'account-1', serverId: 'home', accountEncryptionMode: 'plain',
            projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }),
            isCurrent: async () => options.current ?? true, readArtifact: async () => null } } } });
    };
    expect(await prepare()).toEqual({ parent: { actionId, input }, approvedBy: { accountId: 'account-1', tokenId: 'token-1' }, steps: [{ actionId, input }] });
    const both = { grant: { actions: { families: [], ids: [actionId, 'workflow.trigger.add', 'workflow.run.start', 'deployments.deploy'] } } };
    for (const [name, options] of [
      ['a full token', { grant: { actions: null, targets: null } }],
      ['a token that asks first', { grant: { actionPolicy: { [actionId]: { approvalRequiredSurfaces: ['api'] } } } }],
      ['a token without this Action', { grant: { actions: { families: [], ids: ['machines.setup.plan'] } } }],
      ['another person\'s Account', { projectedAccountId: 'another-person' }],
      ['a token that ended', { current: false }],
      ['a saved trigger', { ...both, parent: { actionId: 'workflow.trigger.add', input: {} } }],
      ['a started Workflow', { ...both, parent: { actionId: 'workflow.run.start', input: {} } }],
      ['a setup with an app', { ...both, parent: { actionId, input: withApp } }],
      ['another Action among the steps', { ...both, steps: [{ actionId, input }, { actionId: 'deployments.deploy', input: {} }] }],
    ] satisfies readonly (readonly [string, NonNullable<Parameters<typeof prepare>[0]>])[]) {
      await expect(prepare(options), name).rejects.toMatchObject({ code: 'approval_required' });
    }
  });

  it.each(['the host', 'a Run another person\'s turn started'])('retains the original Account grant only through the reviewed combined Run entry, called by %s', async calledBy => {
    const parent = { actionId: 'machines.setup.apply' as const, input: { homeId: 'home', machineId: 'machine-a', targets: [
      { homeId: 'home', machineId: 'machine-a', desiredRevision: 0, recipePlans: [], sources: [{ kind: 'direct' as const, setup: {} }] },
    ] } };
    const authored = { version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'action', id: 'setup',
      actionId: parent.actionId, input: Object.fromEntries(Object.entries(parent.input)
        .map(([key, value]) => [key, { kind: 'literal', value }])) }] };
    let acceptedEnvelope = '';
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation !== 'admit') throw new Error(`unexpected_storage_operation:${operation.operation}`);
      acceptedEnvelope = String(operation.acceptedEnvelope);
      return { kind: 'created', run: runSnapshot().run };
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
      machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
    });
    const artifactId = 'setup-approval';
    const requestId = 'setup-request';
    const original: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'original-captured-setup', binding: {
      serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'custodian',
      authentication: { kind: 'account', tokenEpoch: 0 }, machineId: 'machine-a', installationId: 'installed-machine',
      actionId: 'machines.setup.apply', requestId, requestEnvelopeDigest: 'd'.repeat(43),
      target: { kind: 'machine', machineId: 'machine-a' }, admittedMachineRole: 'manage',
    } };
    const turnStart: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'turn', binding: { ...original.binding,
      actionId: 'workflow.run.start', requestId: 'start', sessionActionSource: { machineId: 'machine-a', installationId: 'installed-machine' },
      sessionActionOrigin: { v: 1, caller: { kind: 'session', sessionId: 'shared', starterDepth: 0, turnDepth: 0 },
        sourceTurnId: 'turn', callerPermissionMode: 'default', requestId: 'start' } } };
    const actionCaller = calledBy === 'the host' ? { kind: 'host' as const } : { kind: 'workflowRun' as const, runId: 'calling-run',
      authorization: { principal: { kind: 'host' as const }, admittedPermissionCeiling: 'default' as const,
        externalActionExecutionAuthorization: turnStart } };
    const combined = { parent,
      start: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: authored } }),
      orchestrationTarget: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' },
      context: { surface: 'ui', authority: 'present_user', actionCaller, actionRequestId: requestId,
        externalActionExecutionAuthorization: original, externalActionTarget: original.binding.target,
        callerPermissionMode: 'default', approvedActionReplay: { artifactId }, presentUserApproval: {
          artifactId, actionId: parent.actionId, requestId, decidingAccountId: 'account-1',
          inputDigest: computeActionInputApprovalDigestV1(parent.actionId, parent.input) } },
    } satisfies WorkflowCombinedRunStartV1;
    expect(await owner.startCombined(combined)).toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope) });
    expect(opened.kind).toBe('available');
    if (opened.kind !== 'available') return;
    expect(opened.content.authorization.externalActionExecutionAuthorization).toEqual(original);
  });

  it.each(['succeeded', 'interrupted', 'cancelled'] as const)('retains authored producer-result operands in a reviewed Setup Run through the real combined start and %s settlement', async settlement => {
    const parent = { actionId: 'machines.setup.apply' as const, input: { homeId: 'home', machineId: 'machine-a', targets: [
      { homeId: 'home', machineId: 'machine-a', desiredRevision: 0, recipePlans: [], sources: [{ kind: 'direct' as const, setup: {} }] },
    ] } };
    const instantiate = getActionSpec('deployments.templates.instantiate').inputSchema.parse({
      mode: 'apply', serverId: 'home', machineId: 'machine-a', projectSourceId: 'source',
      templateRef: { sourceId: 'apps', itemId: 'database', version: '1', ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } },
      environment: { kind: 'create', name: 'Database', requestKey: 'create-database', protection: 'nonProduction',
        purpose: 'standard', deployerMode: 'managers', controllerMachineId: 'machine-a' },
      target: { kind: 'new', installationId: 'installed' }, destination: { kind: 'stored' }, bindings: [],
    });
    const fixed = { serverId: 'home', expectedTargetLinkRevision: 1, requestKey: 'deploy-created',
      contentArtifactId: 'stored-compose', contentHeaderVersion: 1, contentBodyVersion: 1 };
    const references = Object.fromEntries(['environmentId', 'targetLinkId', 'expectedRevision'].map(field => [field, {
      kind: 'result', producer: { blockId: 'instantiate', scope: { kind: 'current' } },
      path: [field === 'expectedRevision' ? 'revision' : field],
    }]));
    const literalInput = (value: unknown) => Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .map(([field, value]) => [field, { kind: 'literal', value }]));
    const authored = { version: 1, inputs: [], defaults: {}, blocks: [
      { kind: 'action', id: 'instantiate', actionId: 'deployments.templates.instantiate', input: literalInput(instantiate) },
      { kind: 'action', id: 'deploy', actionId: 'deployments.deploy', input: { ...literalInput(fixed), ...references } },
    ] };
    let acceptedEnvelope = '';
    let terminal = false;
    let cancelledSettled = false;
    let observedCancellation: (() => void) | undefined;
    let observedPending: (() => void) | undefined;
    let wake: (() => void) | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (!acceptedEnvelope || operation.runId !== runId) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        return { ...runSnapshot(), acceptedEnvelope };
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation === 'wait') {
        if (!terminal) observedPending?.();
        const attention = operation.conditions?.includes('attention') && !terminal;
        const completed = terminal && settlement !== 'interrupted';
        if (terminal && settlement === 'cancelled' && !cancelledSettled) observedCancellation?.();
        return { observation: attention ? 'needs_attention' : completed ? 'terminal' : 'waiting',
          ...(attention ? { matchedCondition: 'attention' } : completed ? { matchedCondition: 'terminal' } : {}),
          run: { ...runSnapshot().run, state: terminal ? settlement : 'running', attentionRequired: Boolean(attention),
            workflowCustodyState: terminal && (settlement === 'succeeded' || cancelledSettled) ? 'settled' : 'pending' } };
      }
      if (operation.operation !== 'admit') throw new Error(`unexpected_storage_operation:${operation.operation}`);
      acceptedEnvelope = String(operation.acceptedEnvelope);
      return { kind: 'created', run: runSnapshot().run };
    }, observeChanges: (_runId, onChange) => {
      wake = onChange;
      return { dispose: () => { wake = undefined; } };
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
      machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
    });
    const artifactId = 'setup-approval';
    const requestId = 'setup-request';
    const original: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'original-captured-setup', binding: {
      serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'custodian',
      authentication: { kind: 'account', tokenEpoch: 0 }, machineId: 'machine-a', installationId: 'installed-machine',
      actionId: 'machines.setup.apply', requestId, requestEnvelopeDigest: 'd'.repeat(43),
      target: { kind: 'machine', machineId: 'machine-a' }, admittedMachineRole: 'manage',
    } };
    const combined = { parent,
      start: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: authored } }),
      orchestrationTarget: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' },
      context: { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, actionRequestId: requestId,
        externalActionExecutionAuthorization: original, externalActionTarget: original.binding.target,
        callerPermissionMode: 'default', approvedActionReplay: { artifactId }, presentUserApproval: {
          artifactId, actionId: parent.actionId, requestId, decidingAccountId: 'account-1',
          inputDigest: computeActionInputApprovalDigestV1(parent.actionId, parent.input) } },
    } satisfies WorkflowCombinedRunStartV1;
    expect(await owner.startCombined(combined)).toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope) });
    expect(opened.kind).toBe('available');
    if (opened.kind !== 'available') return;
    expect(opened.content.authorization.externalActionExecutionAuthorization).toEqual(original);
    expect(opened.content.approvedOperation).toEqual({ parent, approvedBy: { accountId: 'account-1' }, steps: [
      { actionId: 'deployments.templates.instantiate', input: instantiate },
      { actionId: 'deployments.deploy', input: fixed, binding: { kind: 'producer_result', references } },
    ] });
    const waiting = { ...combined, context: { ...combined.context, surface: 'agent' as const, defaultSessionId: 'origin-1' } };
    await expect(owner.execute({ actionId: 'workflow.run.wait', input: { runId, conditions: ['terminal'] }, context: waiting.context }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    const pendingObserved = new Promise<void>(resolve => { observedPending = resolve; });
    const cancellationObserved = new Promise<void>(resolve => { observedCancellation = resolve; });
    const controller = new AbortController();
    let settled: unknown;
    const unexpected = (): never => { throw new Error('combined_wait_must_not_access_definitions'); };
    const definitions = createWorkflowDefinitionActions({ encodeListCursor: unexpected, assertDefinitionWriteAllowed: unexpected,
      artifactStore: { read: unexpected, list: unexpected, create: unexpected, update: unexpected, delete: unexpected } });
    let enabled = false;
    const gateway = createWorkflowActionExecutor({ definitions, isWorkflowFeatureEnabled: () => enabled,
      runs: { ...owner, waitCombinedAction: (args, ingress) => owner.waitCombined({ ...waiting,
        start: { ...waiting.start, runId: args.input.runId }, context: args.context }, ingress) } });
    const waitArgs = { actionId: 'workflow.run.wait' as const, input: { runId },
      context: { ...waiting.context, signal: controller.signal } };
    await expect(gateway.waitCombined(waitArgs)).resolves.toMatchObject({ ok: false, errorCode: 'content_unavailable' });
    enabled = true;
    const pending = gateway.waitCombined(waitArgs).then(value => { settled = value; });
    try {
      await pendingObserved;
      terminal = true;
      wake?.();
      if (settlement === 'cancelled') {
        await cancellationObserved;
        cancelledSettled = true;
        wake?.();
      }
      await vi.waitFor(() => expect(settled).toMatchObject({
        run: { state: settlement, attentionRequired: false,
          workflowCustodyState: settlement === 'interrupted' ? 'pending' : 'settled' } }));
    } finally {
      controller.abort();
      await pending.catch(() => undefined);
    }
    await expect(owner.waitCombined({ ...waiting, parent: { ...parent, input: { ...parent.input, machineId: 'different-machine' } } }))
      .rejects.toMatchObject({ code: 'run_access_denied' });
    await expect(owner.waitCombined({ ...waiting, start: { ...waiting.start, runId: '22222222-2222-4222-8222-222222222222' } }))
      .rejects.toMatchObject({ code: 'run_not_found' });
  });

  it('admits only the listed facts of each accepted program on a Run list page', async () => {
    // Every list page and background Run refresh re-reads every listed Run's
    // accepted snapshot. The page shows names, origin, place and starter, so
    // the work must not scale with the frozen program's size.
    const objectsAdmittedForListing = async (steps: number) => {
      const sized = validateWorkflowDefinition({ ...definition, blocks: Array.from({ length: steps }, (_, index) => `work ${index}`) })
        .normalizedDefinition!;
      const materialized = await materializeWorkflowAcceptedSnapshotV1({ definition: sized, context: {
        source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, savedBy: null },
        inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct', originSessionId: 'origin-1' }, authorization: { principal: { kind: 'host' } },
      }, admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
      if (!materialized.ok) throw new Error('snapshot_fixture_failed');
      // E2EE is the product read: the stored envelope is one opaque string.
      const { encryption, census: accountCensus } = await currentE2eeRunAccountFixture();
      const prepared = await prepareWorkflowRunDataKeyV1({ accountId: 'account-1', encryption, census: accountCensus, randomBytes });
      if (prepared.runCrypto.mode !== 'e2ee') throw new Error('run_key_fixture_failed');
      const snapshot = runSnapshot();
      snapshot.keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ ...snapshot.keyCensus,
        encryptionMode: 'e2ee', ownerAccountCurrentness: encryption.witness,
        dataEncryptionKey: prepared.recipientKeyEnvelopes[0]!.encryptedDataKey,
        callerDataEncryptionKey: prepared.recipientKeyEnvelopes[0]!.encryptedDataKey });
      snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'e2ee', runDataKey: prepared.runCrypto.runDataKey, randomBytes,
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: materialized.snapshot,
      }));
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async () => ({ runs: [snapshot.run],
        acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope }, keyCensusByRunId: { [runId]: snapshot.keyCensus } }) }),
      resolveEncryption: async () => encryption });
      await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
      // Every structural JSON walk and strict copy registers each object it
      // visits in a WeakSet, so this counts the objects a page admits.
      const add = vi.spyOn(WeakSet.prototype, 'add');
      try {
        const page = await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
        expect(page.runs[0]).toMatchObject({ id: runId, startedBy: 'user', where: { machineId: 'machine-a', directory: '/repo' },
          origin: { kind: 'direct', originSessionId: 'origin-1' } });
        return add.mock.calls.length;
      } finally {
        add.mockRestore();
      }
    };
    expect(await objectsAdmittedForListing(40)).toBe(await objectsAdmittedForListing(1));
  });

  it('projects frozen source authorship without reading the current definition or Run detail', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    for (const savedBy of [
      { kind: 'person', accountId: 'account-1' },
      { kind: 'person', accountId: 'earlier-editor' },
      { kind: 'agent', accountId: 'account-1', sessionId: 'author-session' },
      null,
    ] as const) {
      const snapshot = runSnapshot();
      const accepted = WorkflowAcceptedSnapshotV1Schema.parse({ ...acceptedSnapshotResult.snapshot,
        source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, savedBy } });
      snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: accepted,
      }));
      const reads: string[] = [];
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
        reads.push(operation.operation);
        if (operation.operation !== 'list') throw new Error('unexpected_detail_read');
        return { runs: [snapshot.run], acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
          keyCensusByRunId: { [runId]: snapshot.keyCensus } };
      } }), definitions: { get: async () => { throw new Error('mutable_source_read'); } } });
      const page = await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
      expect(page.runs[0]).toMatchObject(savedBy === null ? { id: runId }
        : { sourceSavedBy: { kind: savedBy.kind, accountId: savedBy.accountId } });
      if (savedBy === null) expect(page.runs[0]).not.toHaveProperty('sourceSavedBy');
      expect(reads).toEqual(['list']);
    }
  });

  it('uses the same approved-operation producer for a captured native person token save', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const parent = { actionId: 'account.apiTokens.create' as const, input: {
      tokenId: '11111111-1111-4111-8111-111111111111', label: { content: { t: 'plain', v: 'CI' }, recipients: [] },
      deployment: { serverId: 'home', environmentId: 'staging', deployApproval: 'automatic' },
    } };
    const context: ActionExecutorContext = { authority: 'present_user', surface: 'cli',
      actionCaller: { kind: 'host' }, runtimeAccountId: 'account-1', serverId: 'home', actionRequestId: 'save-token' };
    const prepare = (caller = context, current = true) => prepareWorkflowApprovedOperationSnapshot(Object.assign({
      snapshot: acceptedSnapshotResult.snapshot, parent, steps: [], context: caller,
    }, { nativeAccount: { accountId: 'account-1', serverId: 'home', isCurrent: async () => current } }));
    expect((await prepare()).approvedOperation).toEqual({ parent, approvedBy: { accountId: 'account-1' }, steps: [] });
    for (const caller of [
      { ...context, runtimeAccountId: 'foreign' }, { ...context, serverId: 'other-home' },
      { ...context, authority: 'account_automation' as const },
      { ...context, actionCaller: { kind: 'session' as const, sessionId: 'agent' } },
    ]) await expect(prepare(caller)).rejects.toMatchObject({ code: 'approval_required' });
    await expect(prepare(context, false)).rejects.toMatchObject({ code: 'approval_required' });
  });
  it.each(['person', 'absent', 'forged-projection', 'expired', 'agent'] as const)(
    'retains only the authenticated person through a composed Review for contained approvals (%s)', async caller => {
    let acceptedEnvelope = '';
    let childRunId = '';
    const storageReads: string[] = [];
    const snapshots = new Map<string, ReturnType<typeof runSnapshot>>();
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        storageReads.push(operation.runId);
        const snapshot = snapshots.get(operation.runId);
        if (snapshot) return snapshot;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'invocations.list') { storageReads.push('invocations.list'); return { invocations: [] }; }
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      acceptedEnvelope = String(operation.acceptedEnvelope);
      childRunId = operation.runId;
      const snapshot = runSnapshot();
      snapshot.run.id = childRunId;
      snapshot.run.state = 'succeeded';
      snapshot.keyCensus.runId = childRunId;
      snapshot.acceptedEnvelope = acceptedEnvelope;
      snapshots.set(childRunId, snapshot);
      return { kind: 'created', run: snapshot.run };
    } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        resolveSessionTarget: async value => ({ address: ActionSessionAddressV1Schema.parse(value), machineId: 'machine-a' }),
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
      } }),
    });
    const records = createInMemoryReviewRecordPortV1();
    // Home's signed admission, Account projection and storage are boundaries;
    // the public Review, its child Workflow and immutable origin stay real.
    const authorization: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'admitted-review', binding: {
      serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'account-1',
      authentication: { kind: 'account', tokenEpoch: 0 }, machineId: 'machine-a', installationId: 'installed-machine',
      actionId: 'review.start', requestId: 'person-review', requestEnvelopeDigest: 'd'.repeat(43),
      target: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    }, requesterAccountProjection: {
      accountId: caller === 'forged-projection' ? 'foreign-account' : 'account-1', serverId: 'home', accountEncryptionMode: 'plain',
      projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }),
      isCurrent: async () => caller !== 'expired', readArtifact: async () => null,
    } };
    const automation = createActionAutomationPortV1({ accountId: 'account-1',
      seed: async () => ({ v: 1, rows: [] }), settle: async () => [] });
    const executor = createActionExecutor({ reviewRecords: () => records, actionAutomations: automation,
      sessionStatusGet: async ({ sessionId }) => ({ session: { id: sessionId, createdAt: 1, updatedAt: 1,
        active: true, activeAt: 1, encryption: null, path: '/repo', machineId: 'machine-a' } }),
      workflowAction: createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: owner }),
    });
    const result = await executor.execute('review.start', { sessionId: 'origin-1', cwd: '/repo', scope: 'repository',
      instructions: 'Review without modifying files.', reviewers: [
        { kind: 'engine', engineId: 'codex', modelId: 'first-model' },
        { kind: 'session', session: { sessionId: 'origin-1', serverId: 'home' } },
      ],
    }, { surface: caller === 'agent' ? 'agent' : 'cli',
      authority: caller === 'agent' ? 'account_automation' : 'present_user', actionCaller: { kind: 'host' }, callerPermissionMode: 'default',
      serverId: 'home', serverIdentityId: 'home', runtimeAccountId: 'account-1', defaultSessionMachineId: 'machine-a',
      defaultSessionId: 'origin-1',
      ...(caller === 'agent' ? { sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
        agentStartContext: { caller: { kind: 'session' as const, sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
          baseline: { machineId: 'machine-a', directory: '/repo', configuration: { permissionMode: 'read-only' as const } },
          roles: {}, callerPermissionCeiling: 'read-only' as const, ledSubtreeSessionIds: [], workDepthLimit: 4 },
      } : {}),
      ...(caller === 'absent' ? {} : { externalActionExecutionAuthorization: authorization }), externalActionTarget: authorization.binding.target,
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'review.start': ['cli', 'agent'], 'workflow.run.start': ['cli', 'agent'] } }),
    });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: childRunId } });
    if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
    const origin = opened.content.origin;
    const confirmation = resolveApprovalRequesterConfirmationV1({ actionId: 'reviews.comments.setDisposition', input: {}, required: false,
      context: { surface: 'agent', serverId: 'home', serverIdentityId: 'home', runtimeAccountId: 'account-1',
        defaultSessionId: 'origin-1', actionCaller: { kind: 'workflowRun', runId: childRunId,
          authorization: opened.content.authorization,
          ...(origin?.authenticatedStarterV1 ? { authenticatedStarterV1: origin.authenticatedStarterV1 } : {}),
        } } });
    if (caller === 'person') {
      expect({ origin, confirmation }).toMatchObject({ origin: { authenticatedStarterV1: {
        requestRef: 'person-review', requester: { serverId: 'home', accountId: 'account-1' },
      } }, confirmation: { ok: true, requesterConfirmation: null } });
      const priorRunId = childRunId;
      const roundContext: ActionExecutorContext = {
        surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' }, callerPermissionMode: 'default',
        serverId: 'home', serverIdentityId: 'home', runtimeAccountId: 'account-1', defaultSessionId: 'origin-1',
        externalActionTarget: authorization.binding.target, externalActionExecutionAuthorization: {
          ...authorization, binding: { ...authorization.binding, actionId: 'review.new_round', requestId: 'person-new-round' },
        }, actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
          'review.new_round': ['cli'], 'workflow.run.start': ['cli'],
        } }),
      };
      await expect(executor.execute('review.new_round', { runId: priorRunId, reviewerIds: ['step-1-reviewer-99'] }, roundContext))
        .resolves.toMatchObject({ ok: false, errorCode: 'review_reviewer_retry_unavailable' });
      storageReads.length = 0;
      const replay = await executor.execute('review.new_round', { runId: priorRunId, reviewerIds: ['step-1-reviewer-1'] }, roundContext);
      expect(replay, JSON.stringify(replay)).toMatchObject({ ok: true });
      expect(storageReads).toEqual([priorRunId]);
      expect(childRunId).not.toBe(priorRunId);
      const next = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: childRunId } });
      expect(next).toMatchObject({ kind: 'available', content: { origin: { authenticatedStarterV1: {
        requestRef: 'person-new-round', requester: { serverId: 'home', accountId: 'account-1' },
      } }, inputs: { previousRoundContext: { reviewerIds: ['step-1-reviewer-1'] } } } });
      await expect(executor.execute('review.new_round', {
        runId: priorRunId, scope: 'new_commits', reviewerIds: ['step-1-reviewer-1'],
      }, roundContext)).resolves.toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      const delta = await executor.execute('review.new_round', { runId: priorRunId, scope: 'new_commits' }, roundContext);
      expect(delta, JSON.stringify(delta)).toMatchObject({ ok: true });
      const deltaContext = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: childRunId } });
      expect(deltaContext).toMatchObject({ kind: 'available', content: { inputs: {
        previousRoundContext: { scope: 'new_commits', runId: priorRunId },
      } } });
      const writesBefore = childRunId;
      await expect(executor.execute('review.new_round', { runId: priorRunId,
        reviewers: { 'step-1-reviewer-99': { kind: 'engine', engineId: 'opencode' } } }, roundContext))
        .resolves.toMatchObject({ ok: false, errorCode: 'invalid_input' });
      expect(childRunId).toBe(writesBefore);
      const changed = await executor.execute('review.new_round', { runId: priorRunId, reviewerIds: ['step-1-reviewer-1'],
        reviewers: { 'step-1-reviewer-1': { kind: 'engine', engineId: 'opencode', modelId: 'second-model' } } }, roundContext);
      expect(changed, JSON.stringify(changed)).toMatchObject({ ok: true });
      const changedRound = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: childRunId } });
      if (changedRound.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
      expect(changedRound.content).toMatchObject({ workspaceTarget: opened.content.workspaceTarget,
        metadata: opened.content.metadata, origin: { originSessionId: 'origin-1' }, inputs: {
          reviewRound: opened.content.inputs.reviewRound,
          reviewInput: { instructions: 'Review without modifying files.', reviewers: [
            { kind: 'engine', engineId: 'opencode', modelId: 'second-model' }, { kind: 'session' }] },
          previousRoundContext: { runId: priorRunId, reviewerIds: ['step-1-reviewer-1'] },
        } });
      // The program itself runs the new reviewer; the engine it replaces is in no block.
      expect(JSON.stringify(changedRound.content.definition)).not.toContain('"engineId":"codex"');
      // The App prepares the round itself; the computer is asked for the start alone, under that Action's own name.
      const startRound = async (replayInput: Record<string, unknown>) => {
        const result = await executor.execute('workflow.run.start', { runId: globalThis.crypto.randomUUID(),
          source: { kind: 'inline', definition: { blocks: ['replay'] }, replay: { runId: priorRunId, intent: 'another_round', ...replayInput } },
        }, { ...roundContext, surface: 'ui', externalActionExecutionAuthorization: { ...authorization,
          binding: { ...authorization.binding, actionId: 'workflow.run.start', requestId: 'app-new-round' } },
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'workflow.run.start': ['ui'] } }) });
        const accepted = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
          envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
          binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: childRunId } });
        return { result, inputs: accepted.kind === 'available' ? accepted.content.inputs : null };
      };
      const appChange = await startRound({ reviewers: { 'step-1-reviewer-1': { kind: 'engine', engineId: 'opencode', modelId: 'app-model' } } });
      expect.soft(appChange, JSON.stringify(appChange.result)).toMatchObject({ result: { ok: true },
        inputs: { reviewInput: { reviewers: [{ engineId: 'opencode', modelId: 'app-model' }, { kind: 'session' }] } } });
      const appDelta = await startRound({ scope: 'new_commits' });
      expect.soft(appDelta, JSON.stringify(appDelta.result)).toMatchObject({ result: { ok: true },
        inputs: { previousRoundContext: { scope: 'new_commits' } } });
      expect.soft((await startRound({ reviewerIds: ['step-1-reviewer-99'] })).result)
        .toMatchObject({ ok: false, errorCode: 'review_reviewer_retry_unavailable' });
    } else {
      expect(origin).not.toHaveProperty('authenticatedStarterV1');
      expect(confirmation).toMatchObject({ ok: false, errorCode: 'approval_requester_unavailable' });
    }
  });

  it.each([
    { name: 'the owner', decidingAccountId: 'account-1', repeats: false, recorded: true },
    { name: 'another person in a shared Session', decidingAccountId: 'guest', repeats: false, recorded: false },
    { name: 'nobody for a repeated Run', decidingAccountId: undefined, repeats: true, recorded: false },
  ])('records who approved a start an Agent asked for: $name', async ({ decidingAccountId, repeats, recorded }) => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const binding = { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1' } as const;
    const prior = runSnapshot();
    prior.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { ...binding, runId }, acceptedSnapshot: { ...acceptedSnapshotResult.snapshot,
        origin: { kind: 'direct', originSessionId: 'origin-1', startApprovedBy: { accountId: 'account-1' }, invokedByOwner: true } } }));
    const admittedRunId = repeats ? '22222222-2222-4222-8222-222222222222' : runId;
    let acceptedEnvelope = '';
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (repeats && operation.operation === 'get' && operation.runId === runId) return prior;
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        acceptedEnvelope = String(operation.acceptedEnvelope);
        return { kind: 'created', run: { ...runSnapshot().run, id: admittedRunId } };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId: admittedRunId, source: { kind: 'inline', definition, ...(repeats ? { replay: { runId } } : {}) } });
    expect(await owner.execute({ actionId: 'workflow.run.start', input, context: { surface: 'agent', authority: 'account_automation',
      actionCaller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 }, defaultSessionId: 'origin-1',
      runtimeAccountId: 'account-1', callerPermissionMode: 'default', actionRequestId: 'request',
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({ permissionCeiling: 'default' }),
      agentStartContext: { caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: { permissionMode: 'default',
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } } },
        roles: {}, callerPermissionCeiling: 'default', ledSubtreeSessionIds: [], workDepthLimit: 4 },
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
      ...(decidingAccountId ? { approvedActionReplay: { artifactId: 'question' }, presentUserApproval: { artifactId: 'question',
        actionId: 'workflow.run.start', requestId: 'request', decidingAccountId,
        inputDigest: computeActionInputApprovalDigestV1('workflow.run.start', input) } } : {}) } })).toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope), binding: { ...binding, runId: admittedRunId } });
    if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
    expect(opened.content.origin?.startApprovedBy).toEqual(recorded ? { accountId: 'account-1' } : undefined);
    expect(opened.content.origin).not.toHaveProperty('invokedByOwner');
  });

  it.each(['person', 'replay-person', 'replay-autonomous', 'replay-attributed', 'autonomous', 'wire-only', 'revoked'] as const)('records only the authenticated direct person starter (%s)', async caller => {
    let acceptedEnvelope = '';
    const replay = caller === 'replay-person' || caller === 'replay-autonomous' || caller === 'replay-attributed';
    const admittedRunId = replay ? '22222222-2222-4222-8222-222222222222' : runId;
    const prior = runSnapshot();
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const priorCause = { requestRef: 'prior-person', requester: { serverId: 'home', accountId: 'prior-requester' },
      persona: { serverId: 'home', sessionId: 'origin-1' }, origin: null };
    const currentCause = { ...priorCause, requestRef: 'current-input', requester: { serverId: 'home', accountId: 'account-1' } };
    const priorSettings = ActionsSettingsV1Schema.parse({ v: 1 });
    const currentSettings = ActionsSettingsV1Schema.parse({ v: 1, actions: { 'discussion.invite': { approvalRequiredSurfaces: ['ui'] } } });
    prior.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, origin: { kind: 'direct', originSessionId: 'origin-1',
        authenticatedStarterV1: { requestRef: 'prior-person', requester: priorCause.requester },
        actionPolicy: { surface: 'cli', authority: 'present_user', actionsSettings: priorSettings },
        actionRequestAttributionV1: priorCause } },
    }));
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (replay && operation.operation === 'get' && operation.runId === runId) return prior;
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        acceptedEnvelope = String(operation.acceptedEnvelope);
        return { kind: 'created', run: { ...runSnapshot().run, id: admittedRunId } };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    // Home authentication and private Account I/O are system boundaries. The
    // actual admission, immutable snapshot producer and strict reader stay real.
    const proof: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'home-admitted-root', binding: {
      serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'account-1',
      authentication: { kind: 'account', tokenEpoch: 0 }, machineId: 'machine-a', installationId: 'installed-machine',
      actionId: 'workflow.run.start', requestId: 'person-start', requestEnvelopeDigest: 'd'.repeat(43),
      target: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    }, ...(caller === 'wire-only' ? {} : { requesterAccountProjection: {
      accountId: 'account-1', serverId: 'local-home-profile', accountEncryptionMode: 'plain',
      projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }),
      isCurrent: async () => caller !== 'revoked', readArtifact: async () => null,
    } }) };
    const result = await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
      runId: admittedRunId, source: { kind: 'inline', definition, ...(replay ? { replay: { runId } } : {}) },
    }), context: { surface: 'ui', authority: caller === 'autonomous' || caller === 'replay-autonomous' ? 'account_automation' : 'present_user',
      actionCaller: { kind: 'host' }, callerPermissionMode: 'default', externalActionExecutionAuthorization: proof,
      externalActionTarget: proof.binding.target, ...(replay ? { defaultSessionId: 'origin-1', actionsSettings: currentSettings } : {}),
      ...(caller === 'replay-attributed' ? { actionRequestAttributionV1: currentCause } : {}) } });
    expect(result).toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope),
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: admittedRunId } });
    if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
    expect(opened.content.origin).toEqual(caller === 'person' || caller === 'replay-person'
      ? expect.objectContaining({ authenticatedStarterV1: { requestRef: 'person-start',
        requester: { serverId: 'home', accountId: 'account-1' } } })
      : expect.not.objectContaining({ authenticatedStarterV1: expect.anything() }));
    if (replay) {
      if (caller === 'replay-attributed') expect(opened.content.origin).toMatchObject({ actionRequestAttributionV1: currentCause });
      else expect(opened.content.origin).not.toHaveProperty('actionRequestAttributionV1');
      expect(opened.content.origin).toMatchObject({ kind: 'direct', originSessionId: 'origin-1' });
      // A person who presses "Run again" gets the approvals they chose for where they press.
      expect(opened.content.origin?.actionPolicy).toMatchObject(caller === 'replay-person'
        ? { surface: 'ui', actionsSettings: currentSettings } : { surface: 'cli', actionsSettings: priorSettings });
      expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        envelope: parseWorkflowStoredContentEnvelopeV1(prior.acceptedEnvelope),
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } }))
        .toMatchObject({ kind: 'available', content: { origin: { actionRequestAttributionV1: priorCause } } });
    }
    expect(WorkflowRunStartRequestV1Schema.safeParse({ runId, source: { kind: 'inline', definition },
      authenticatedStarterV1: { requestRef: 'forged', requester: { serverId: 'home', accountId: 'victim' } } }).success).toBe(false);
  });

  it.each([
    { name: 'a limited token and a step it sends that starts a Session', limited: true, step: true, own: true, accepted: false },
    { name: 'a limited token and a Workflow its person saved', limited: true, step: true, own: true, accepted: true, saved: {} },
    { name: 'a limited token and a saved Workflow that runs without a Session', limited: true, step: true, own: true, accepted: true, saved: {}, background: true },
    { name: 'a limited token that fills in a field of a saved Workflow', limited: true, step: true, own: true, accepted: true, saved: { inputs: { topic: 'Mine' } } },
    { name: 'a limited token that changes a role of a saved Workflow', limited: true, step: true, own: true, accepted: false,
      saved: { roleOverrides: [{ roleId: 'writer', engine: { agentTargetKey: 'happier.agent.test/test', modelId: 'other' } }] } },
    { name: 'a limited token and a background step', limited: true, step: true, own: true, accepted: false, background: true },
    { name: 'a limited token and no Agent step', limited: true, step: false, own: true, accepted: true },
    { name: 'a limited token and steps that continue the Session it came from', limited: true, step: true, own: true, accepted: true, continues: true },
    { name: 'a full token and a step that starts a Session', limited: false, step: true, own: true, accepted: true },
    { name: 'a limited token on another person’s computer', limited: true, step: true, own: false, accepted: true },
  ])('decides at the start for $name', async ({ limited, step, own, accepted, background, continues, saved }) => {
    const grant = limited ? { ...API_TOKEN_FULL_GRANT_V1, actions: { families: [], ids: ['workflow.run.start' as const] }, approve: false }
      : API_TOKEN_FULL_GRANT_V1;
    const token = { accountId: 'account-1', principalId: 'account-1', credentialId: 'token-1' };
    const root: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'token-root', binding: { serverIdentityId: 'home', ...token, grant,
      custodianAccountId: own ? 'account-1' : 'machine-owner', machineId: 'machine-a', installationId: 'installed-machine',
      actionId: 'workflow.run.start', requestId: 'token-start', requestEnvelopeDigest: 'd'.repeat(43),
      target: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    const admitted: unknown[] = [];
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        admitted.push(operation.runId);
        return { kind: 'created', run: runSnapshot().run };
      } }),
      definitions: { get: async () => ({ definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, metadata: { title: 'Work' },
        definition: { ...definition, inputs: [{ name: 'topic', valueType: 'json', required: false }],
          ...(saved && 'roleOverrides' in saved ? { defaults: { roleId: 'writer' }, roles: [{ roleId: 'writer', name: 'Writer', instructions: roleInstructionsFromTextV1('Write carefully'),
            engine: { agentTargetKey: 'happier.agent.test/test', modelId: 'pinned' }, runsAs: { kind: 'session' }, workspaceWrites: 'allow', secondOpinion: 'off' }] } : {}) } }) },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const outcome = await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId, ...saved,
      source: saved ? { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 } } : { kind: 'inline', definition: continues ? { ...definition, blocks: [
        { ...definition.blocks[0], id: 'ask', execution: { conversation: { kind: 'origin_session' } } },
        { ...definition.blocks[0], id: 'again', execution: { conversation: { kind: 'from_step', producer: { blockId: 'ask', scope: { kind: 'current' } } } } },
      ] } : step ? definition
        : { version: 1, blocks: [{ kind: 'wait', id: 'wait', document: { text: 'Continue' } }] } },
      ...(background ? { executionTarget: { kind: 'detached_run' } } : {}),
    }), context: { surface: 'api', authority: 'account_automation', actionCaller: { kind: 'host' }, callerPermissionMode: 'default', ...(continues ? { defaultSessionId: 'origin-1' } : {}),
      externalActionCredential: { ...token, grant }, externalActionExecutionAuthorization: root, externalActionTarget: root.binding.target },
    }).catch((error: unknown) => normalizeWorkflowActionThrownError(error));
    if (accepted) expect(outcome).toMatchObject({ admission: 'created' });
    else expect(outcome).toMatchObject({ ok: false, errorCode: 'run_access_denied', effectAttempted: false,
      details: { reason: 'run_agent_start_not_granted' } });
    expect(admitted).toHaveLength(accepted ? 1 : 0);
  });

  it.each(['agent', 'ui', 'signed nested agent'] as const)('admits an unprivileged Wait-only run for a read-only %s caller without widening its stamped ceiling', async scenario => {
    const surface = scenario === 'ui' ? 'ui' : 'agent';
    const signed = scenario === 'signed nested agent';
    const sessionCaller = { kind: 'session' as const, sessionId: 'origin-1', starterDepth: signed ? 1 : 0, turnDepth: signed ? 2 : 0 };
    const causalPermissionAuthority = { kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: 'read-only' as const };
    const externalActionTarget = { kind: 'machine' as const, machineId: 'machine-a',
      project: { machineId: 'machine-a', directory: '/repo' } };
    // The Home transport has already authenticated this exact Session turn and source installation.
    const homeReceipt: ExternalActionExecutionAuthorizationV1 = { v: 1, token: 'home-admitted-agent-start', binding: {
      serverIdentityId: 'home', accountId: 'account-1', custodianAccountId: 'account-1',
      authentication: { kind: 'account', tokenEpoch: 0 }, machineId: 'machine-a', installationId: 'installed-machine',
      actionId: 'workflow.run.start', requestId: 'nested-agent-start', requestEnvelopeDigest: 'd'.repeat(43),
      target: externalActionTarget, sessionActionSource: { machineId: 'machine-a', installationId: 'installed-machine' },
      sessionActionOrigin: { v: 1, caller: sessionCaller, sourceTurnId: 'origin-turn-2', sourceInputId: 'origin-input-2',
        callerPermissionMode: 'default', causalPermissionAuthority, requestId: 'nested-agent-start' },
    } };
    let acceptedEnvelope: string | undefined;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        acceptedEnvelope = String(operation.acceptedEnvelope);
        return { kind: 'created', run: runSnapshot().run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const result = await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
      runId, source: { kind: 'inline', definition: { version: 1,
        blocks: [{ kind: 'wait', id: 'wait', document: { text: 'Continue' } }] } },
    }), context: {
      surface, authority: surface === 'ui' ? 'present_user' : 'account_automation', callerPermissionMode: signed ? 'default' : 'read-only',
      ...(signed ? { actionCaller: sessionCaller, defaultSessionId: sessionCaller.sessionId, causalPermissionAuthority,
        externalActionExecutionAuthorization: homeReceipt } : {}),
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
      agentStartContext: { caller: sessionCaller,
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: { permissionMode: 'read-only' } },
        roles: {}, callerPermissionCeiling: 'read-only', ledSubtreeSessionIds: [], workDepthLimit: 4 },
      externalActionTarget,
    } });
    expect(result).toMatchObject({ admission: 'created', run: { id: runId } });
    const envelope = acceptedEnvelope && parseWorkflowStoredContentEnvelopeV1(acceptedEnvelope);
    expect(envelope).toBeTruthy();
    if (!envelope) throw new Error('accepted_envelope_missing');
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain', envelope,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    expect(opened).toMatchObject({ kind: 'available', content: {
      authorization: { admittedPermissionCeiling: 'read-only',
        ...(signed ? { principal: { kind: 'session', sessionId: sessionCaller.sessionId } } : {}) },
      workDepth: signed ? 3 : surface === 'agent' ? 1 : 0,
      ...(signed ? { origin: { kind: 'direct', originSessionId: sessionCaller.sessionId } } : {}),
    } });
  });

  it.each(['catalog', 'inline'] as const)('binds Discussion list outcomes only to an accepted builtin catalog source (%s)', async kind => {
    let admitted: Readonly<Record<string, unknown>> | undefined;
    const discussion = { serverId: 'home', discussionId: 'discussion-1' };
    const participants = ['first', 'second'].map(sessionId => ({ kind: 'session' as const, session: { serverId: 'home', sessionId } }));
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        admitted = operation;
        return { kind: 'created', run: runSnapshot().run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveDiscussionOrigin: async () => ({ discussion, messageId: 'question', throughSeq: 1 }),
      resolveMaterializationContext: async () => ({ effects: {
        resolveTargetAvailability: async () => true,
        resolveSessionTarget: async address => ({ address, machineId: 'machine-a' }),
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
      } }),
    });
    await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId,
      source: kind === 'catalog' ? { kind, workflow: 'builtin:fresh-opinions' } : { kind, definition: FRESH_OPINIONS_WORKFLOW_V1 },
      inputs: { question: 'Private question', participants }, origin: { kind: 'discussion', discussion, addressingMessageId: 'question' },
      onComplete: { kind: 'originating_discussion' },
    }), context: { surface: 'ui', authority: 'present_user', serverId: 'home', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } });
    expect(admitted).toBeDefined();
    expect(admitted?.discussionRoundPattern).toEqual(kind === 'catalog' ? 'fresh_opinions' : undefined);
    expect(admitted?.discussionRound).toBeUndefined();
  });
  it.each(['mixed', 'mixed_ceiling', 'allowed', 'inaccessible'] as const)(
    'admits an agent Panel through the real Action path with %s authority', async scenario => {
      const target = { kind: 'agent' as const, identity: { pluginId: 'external.agent', localId: 'planner' } };
      const operations: string[] = [];
      let committed: ReturnType<typeof runSnapshot> | undefined;
      const owner = createWorkflowAccountRunActionOwner({
        ...ownerDeps({ execute: async operation => {
          operations.push(String(operation.operation));
          if (operation.operation === 'get') {
            if (scenario === 'inaccessible') throw Object.assign(new Error('forbidden'), {
              response: { status: 403, data: { error: 'run_access_denied' } },
            });
            if (committed) return committed;
            throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
          }
          if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
          committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
          return { kind: 'created', run: committed.run };
        } }),
        prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
          machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
        resolveMaterializationContext: async () => ({
          roleSelection: { defaultEngine: { agentTargetKey: 'agent:external.agent/planner' },
            availableAgentTargetKeys: ['agent:external.agent/planner'] },
          effects: { resolveTargetAvailability: async () => true,
            readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) },
        }),
      });
      const unused = (): never => { throw new Error('inline_start_must_not_write_a_definition'); };
      const definitions = createWorkflowDefinitionActions({ encodeListCursor: unused, assertDefinitionWriteAllowed: unused,
        artifactStore: { read: unused, list: unused, create: unused, update: unused, delete: unused } });
      const executor = createActionExecutor({ workflowAction: createWorkflowActionExecutor({ definitions, runs: owner,
        isWorkflowFeatureEnabled: () => true }) });
      const authored = { version: 1 as const, defaults: {},
        inputs: [{ name: 'engines', valueType: 'json' as const, required: false }],
        blocks: [
          { kind: 'loop' as const, id: 'planners', onlyWhen: { kind: 'exists' as const, value: { kind: 'input' as const, name: 'engines' } },
            repetition: { kind: 'items' as const, items: { kind: 'input' as const, name: 'engines' },
              execution: 'parallel' as const, failurePolicy: 'collect_outcomes' as const },
            body: [{ kind: 'action' as const, id: 'plan', actionId: 'subagents.plan.start', input: {
              target: { kind: 'literal' as const, value: { kind: 'detached' } },
              backendTargetKeys: { kind: 'list' as const, items: [{ kind: 'item' as const, field: 'value' as const }] },
              instructions: { kind: 'literal' as const, value: 'Plan only' },
              permissionMode: { kind: 'literal' as const, value: 'read_only' },
            } }] },
          { kind: 'step' as const, id: 'synthesis', document: { text: 'Synthesize', references: [], attachments: [] },
            execution: { roleId: 'planner', executionTarget: { kind: 'detached_run' as const },
              permissionMode: scenario.startsWith('mixed') ? 'yolo' : 'read-only' } },
        ] };
      const context: ActionExecutorContext = {
        surface: 'agent', authority: 'account_automation', callerPermissionMode: 'default', defaultSessionId: 'origin-1',
        actionCaller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({
          permissionCeiling: scenario === 'mixed_ceiling' ? null : 'default' }),
        agentStartContext: { caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
          baseline: { machineId: 'machine-a', directory: '/repo', configuration: { agentTarget: target, permissionMode: 'default' } },
          roles: {}, callerPermissionCeiling: 'default', ledSubtreeSessionIds: [], workDepthLimit: 4 },
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
      };
      const result = await executor.execute('workflow.run.start', { runId,
        source: { kind: 'inline', definition: authored }, onComplete: { kind: 'originating_session' } }, context);
      if (scenario === 'allowed') {
        expect(result).toMatchObject({ ok: true, result: { admission: 'created' } });
        expect(committed).toBeDefined();
      } else {
        expect(result).toMatchObject({ ok: false,
          errorCode: scenario.startsWith('mixed') ? 'definition_exceeds_authority' : 'run_access_denied' });
        if (scenario.startsWith('mixed')) expect(result).toMatchObject({ details: {
          code: 'definition_exceeds_authority', blockId: 'synthesis',
          cause: { code: scenario === 'mixed' ? 'policy_denied_field' : 'permission_exceeds_ceiling' },
        } });
        expect(committed).toBeUndefined();
        expect(operations).toEqual(['get']);
      }
    });

  it.each([
    ['fix', 'read-only', false], ['report', 'read-only', true], ['fix', 'default', true],
  ] as const)('lets an Agent start a Review with then "%s" from a %s turn: %s', async (then, permission, allowed) => {
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          if (committed) return committed;
          throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        }
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        resolveSessionTarget: async value => ({ address: typeof value === 'string' ? { serverId: 'home', sessionId: value } : value, machineId: 'machine-a' }),
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
    });
    const unused = (): never => { throw new Error('inline_start_must_not_write_a_definition'); };
    const definitions = createWorkflowDefinitionActions({ encodeListCursor: unused, assertDefinitionWriteAllowed: unused,
      artifactStore: { read: unused, list: unused, create: unused, update: unused, delete: unused } });
    const executor = createActionExecutor({ workflowAction: createWorkflowActionExecutor({ definitions, runs: owner,
      isWorkflowFeatureEnabled: () => true }) });
    const result = await executor.execute('workflow.run.start', { runId, source: { kind: 'inline', definition: { version: 1, defaults: {}, blocks: [
      { kind: 'action', id: 'review', actionId: 'review.start', input: { then: { kind: 'literal', value: then },
        sessionId: { kind: 'literal', value: 'origin-1' }, instructions: { kind: 'literal', value: 'Review once' },
        reviewers: { kind: 'literal', value: ['one', 'two'].map(name => ({ kind: 'engine', engineId: `agent:external.agent/${name}` })) } } },
    ] } } }, {
      surface: 'agent', authority: 'account_automation', serverId: 'home', callerPermissionMode: permission, defaultSessionId: 'origin-1',
      actionCaller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
      agentStartContext: { caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: { permissionMode: permission } },
        roles: {}, callerPermissionCeiling: permission, ledSubtreeSessionIds: [], workDepthLimit: 4 },
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    });
    expect(result, JSON.stringify(result)).toMatchObject(allowed ? { ok: true, result: { admission: 'created' } }
      : { ok: false, errorCode: 'permission_exceeds_ceiling' });
    expect(committed !== undefined).toBe(allowed);
  });

  it('names an untitled accepted built-in without definition reads or rewriting accepted metadata', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    let metadata: { title: string } | null = null;
    const operations: string[] = [];
    const stored = () => ({ ...runSnapshot(), acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(
      sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
        acceptedSnapshot: { ...acceptedSnapshotResult.snapshot,
          source: { kind: 'catalog', ref: 'builtin:fresh-opinions', version: 1 }, metadata },
      })) });
    const deps = ownerDeps({ execute: async operation => {
      operations.push(operation.operation);
      const snapshot = stored();
      if (operation.operation === 'list') return { runs: [snapshot.run],
        acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus } };
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } });
    const owner = createWorkflowAccountRunActionOwner({ ...deps,
      definitions: { get: async () => { throw new Error('a_run_name_must_not_read_a_definition'); } } });
    expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .toMatchObject({ metadataByRunId: { [runId]: { kind: 'available', value: { title: 'Fresh opinions' } } } });
    expect(operations).toEqual(['list']);
    const detail = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} });
    expect(detail.acceptedContext.metadata).toBeUndefined();
    expect(detail.acceptedContext.source).toMatchObject({ kind: 'catalog', ref: 'builtin:fresh-opinions', version: 1 });
    metadata = { title: 'Reviewed name' };
    expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .toMatchObject({ metadataByRunId: { [runId]: { kind: 'available', value: metadata } } });
  });

  it('lists a started Run from the display summary sealed at admission and a pre-summary Run from its snapshot', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const admitted: Record<string, unknown> = {};
    const operations: string[] = [];
    const started = runSnapshot();
    const legacyId = '33333333-3333-4333-8333-333333333333';
    const legacyEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: legacyId },
      acceptedSnapshot: acceptedSnapshotResult.snapshot }));
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      operations.push(String(operation.operation));
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation === 'admit') { Object.assign(admitted, operation); return { kind: 'created', run: started.run }; }
      if (operation.operation === 'list') return {
        runs: [started.run, { ...started.run, id: legacyId }],
        // The storage owner ships a summarized row's summary in place of its snapshot.
        acceptedEnvelopesByRunId: { [legacyId]: legacyEnvelope },
        displayEnvelopesByRunId: { [runId]: admitted.displayEnvelope },
        keyCensusByRunId: { [runId]: started.keyCensus, [legacyId]: { ...started.keyCensus, runId: legacyId } },
      };
      throw new Error('unexpected_storage_operation');
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
      project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'inline', definition } }), context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } });
    expect(typeof admitted.displayEnvelope).toBe('string');
    expect(String(admitted.displayEnvelope).length).toBeLessThan(String(admitted.acceptedEnvelope).length);
    operations.length = 0;
    const page = await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
    expect(page.metadataByRunId).toEqual({
      [runId]: { kind: 'available', value: { title: 'work' } },
      [legacyId]: { kind: 'available', value: { title: 'work' } },
    });
    expect(page.runs.map(run => [run.id, run.where, run.startedBy])).toEqual([
      [runId, { machineId: 'machine-a', directory: '/repo' }, 'user'],
      [legacyId, { machineId: 'machine-a', directory: '/repo' }, 'user'],
    ]);
    expect(page.supportsAnotherRoundByRunId).toEqual({ [runId]: false, [legacyId]: false });
    expect(operations).toEqual(['list']);
  });

  it('names an unnamed Run from its frozen step without extra storage or mutable definition reads (FIN M3)', async () => {
    const operations: string[] = [];
    const snapshot = runSnapshot();
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      operations.push(operation.operation);
      if (operation.operation === 'list') return { runs: [snapshot.run],
        acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus } };
      throw new Error('run_name_must_use_the_listed_snapshot');
    } }), definitions: { get: async () => { throw new Error('run_name_must_not_read_a_mutable_definition'); } } });
    expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .toMatchObject({ metadataByRunId: { [runId]: { kind: 'available', value: { title: 'work' } } } });
    expect(operations).toEqual(['list']);
  });

  it('keeps listed facts readable when the first authored block cannot supply a title (FIN M3)', async () => {
    const snapshot = runSnapshot();
    const envelope = JSON.parse(snapshot.acceptedEnvelope);
    envelope.v.content.authoredDefinition.blocks = [{ kind: 'unknown_future_step' }];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => ({ runs: [snapshot.run],
      acceptedEnvelopesByRunId: { [runId]: JSON.stringify(envelope) }, keyCensusByRunId: { [runId]: snapshot.keyCensus } }) }));
    expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} })).toMatchObject({
      runs: [{ id: runId, startedBy: 'user', where: { machineId: 'machine-a', directory: '/repo' } }], metadataByRunId: {},
    });
  });

  it('names a multi-step unnamed Run from its frozen program in the lean list (FIN F9)', async () => {
    const snapshot = runSnapshot();
    const envelope = JSON.parse(snapshot.acceptedEnvelope);
    const first = envelope.v.content.authoredDefinition.blocks[0];
    envelope.v.content.authoredDefinition.blocks = [
      { ...first, id: 'inspect', name: 'Inspect the release' },
      { ...first, id: 'publish', name: 'Publish the summary' },
    ];
    const operations: string[] = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      operations.push(operation.operation);
      if (operation.operation !== 'list') throw new Error('run_title_must_stay_lean');
      return { runs: [snapshot.run], acceptedEnvelopesByRunId: { [runId]: JSON.stringify(envelope) },
        keyCensusByRunId: { [runId]: snapshot.keyCensus } };
    } }));
    expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .toMatchObject({ metadataByRunId: { [runId]: { kind: 'available', value: { title: 'Inspect the release and 1 more' } } } });
    expect(operations).toEqual(['list']);
  });

  it('names the first unnamed Action before a later named step in the lean list (FIN F9)', async () => {
    const snapshot = runSnapshot();
    const envelope = JSON.parse(snapshot.acceptedEnvelope);
    const step = envelope.v.content.authoredDefinition.blocks[0];
    envelope.v.content.authoredDefinition.blocks = [
      { kind: 'action', id: 'unnamed', actionId: 'notifications.notify_me',
        input: { message: { kind: 'literal', value: 'Ready' } } },
      { ...step, id: 'named', name: 'Inspect the parser' },
    ];
    snapshot.acceptedEnvelope = JSON.stringify(envelope);
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'list') return { runs: [snapshot.run],
        acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope }, keyCensusByRunId: { [runId]: snapshot.keyCensus } };
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } }));
    expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .toMatchObject({ metadataByRunId: { [runId]: { kind: 'available', value: { title: 'Do an action and 1 more' } } } });
    expect(await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} }))
      .toMatchObject({ authoredDefinition: { blocks: [{ id: 'unnamed' }, { id: 'named', name: 'Inspect the parser' }] } });
  });

  it('acknowledges the exact rendered failure through both front-door dispatchers without opening content', async () => {
    const input = { runId, revision: 2, failedAt: '2026-10-23T10:00:00.000Z' };
    const operations: unknown[] = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      operations.push(operation);
      return { runId, attentionSeenFailureAt: input.failedAt };
    } }));
    const unexpected = (): never => { throw new Error('acknowledgement_must_not_open_artifacts'); };
    const definitions = createWorkflowDefinitionActions({ encodeListCursor: unexpected, assertDefinitionWriteAllowed: unexpected,
      artifactStore: { read: unexpected, list: unexpected, create: unexpected, update: unexpected, delete: unexpected } });
    const executor = createActionExecutor({ workflowAction: createWorkflowActionExecutor({ definitions, runs: owner,
      isWorkflowFeatureEnabled: () => true }) } as unknown as ActionExecutorDeps);
    expect(await executor.execute('workflow.run.read_state.set', input, { surface: 'ui', authority: 'present_user' }))
      .toEqual({ ok: true, result: { runId, attentionSeenFailureAt: input.failedAt } });
    expect(operations).toEqual([{ operation: 'read_state.set', ...input }]);
  });
  it('keeps membership private facts unrequested and rejects mismatched storage projection modes', async () => {
    const snapshot = runSnapshot();
    let projection: unknown = 'membership';
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async () => ({
      runs: [snapshot.run], acceptedEnvelopesByRunId: {}, keyCensusByRunId: {}, rootProgressByRunId: {},
      heldProgressByRunId: {}, ...(projection === undefined ? {} : { projection }), nextCursor: 'next',
    }) }), resolveEncryption: async () => { throw new Error('membership_must_not_resolve_private_encryption'); } });
    const input = WorkflowRunListRequestV1Schema.parse({ attention: 'required', projection: 'membership' });
    expect(await owner.execute({ actionId: 'workflow.run.list', input, context: {} })).toEqual({
      projection: 'membership', runs: [snapshot.run], metadataByRunId: {}, nextCursor: 'next',
    });
    for (const invalid of [undefined, 'full', null]) {
      projection = invalid;
      await expect(owner.execute({ actionId: 'workflow.run.list', input, context: {} }))
        .rejects.toMatchObject({ code: 'content_unavailable' });
    }
    projection = 'membership';
    await expect(owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .rejects.toMatchObject({ code: 'content_unavailable' });
    await expect(owner.execute({ actionId: 'workflow.run.list', input, context: {
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } })).rejects.toMatchObject({ code: 'target_unavailable' });
  });

  it('keeps Stop authority on an unclaimed occurrence whose Machine has not published content', async () => {
    const snapshot = runSnapshot();
    const run = WorkflowRunSummaryV1Schema.parse({ ...snapshot.run, origin: { kind: 'automation', automationId: 'automation-1',
      cause: { kind: 'manual', invokedAt: Date.parse(snapshot.run.createdAt) } } });
    let access: 'owner' | 'view' = 'owner';
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('unexpected_storage_operation');
      return { runs: [run], acceptedEnvelopesByRunId: { [run.id]: null },
        keyCensusByRunId: { [run.id]: { ...snapshot.keyCensus, access } }, rootProgressByRunId: {} };
    } }));
    const list = () => owner.execute({ actionId: 'workflow.run.list', input: { runIds: [run.id] }, context: {} });
    await expect(list()).resolves.toMatchObject({ runs: [{ id: run.id, state: 'queued', availability: { cancel: true } }],
      callerAccessByRunId: { [run.id]: { canEdit: true } } });
    access = 'view';
    await expect(list()).resolves.toMatchObject({ callerAccessByRunId: { [run.id]: { canEdit: false } } });
  });

  it('does not call a Run unreadable while it waits for its commit to be approved', async () => {
    const snapshot = runSnapshot();
    const run = WorkflowRunSummaryV1Schema.parse({ ...snapshot.run, state: 'waiting_for_review', workflowCustodyState: 'pending' });
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => ({ runs: [run],
      acceptedEnvelopesByRunId: { [run.id]: null }, keyCensusByRunId: { [run.id]: snapshot.keyCensus }, rootProgressByRunId: {} }) }));
    const page = await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
    expect(page).toMatchObject({ runs: [{ id: run.id, state: 'waiting_for_review' }] });
    expect(page).toHaveProperty('metadataByRunId', {});
  });

  it.each([401, 403])('preserves an untyped HTTP %s history refusal as access denied during Another round', async status => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const rounds = { ...definition, inputs: [{ name: 'previousRoundContext', valueType: 'json' as const, required: false }],
      blocks: definition.blocks.map(block => block.kind === 'step'
        ? { ...block, input: [{ kind: 'input' as const, name: 'previousRoundContext' }] } : block) };
    const original = runSnapshot();
    original.run.state = 'cancelled';
    original.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, definition: rounds, authoredDefinition: rounds },
    }));
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return original;
      if (operation.operation === 'invocations.list') throw Object.assign(new Error('HTTP refusal'), {
        code: 'ERR_BAD_REQUEST', response: { status, data: null },
      });
      throw new Error('refused_history_must_not_admit');
    } }));
    try {
      await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
        runId: '22222222-2222-4222-8222-222222222222', source: { kind: 'inline', definition: rounds,
          replay: { runId, intent: 'another_round' } },
      }), context: { surface: 'ui', authority: 'present_user' } });
      expect.fail('The refused source history must prevent admission');
    } catch (error) {
      expect(normalizeWorkflowActionThrownError(error)).toMatchObject({ ok: false, errorCode: 'run_access_denied' });
    }
  });
  it('discovers Discussion runs through one exact storage page with an indexed origin selector', async () => {
    const first = runSnapshot();
    const targetId = '22222222-2222-4222-8222-222222222222';
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const continuationDefinition = validateWorkflowDefinition({ ...definition, inputs: [
      { name: 'previousRoundContext', valueType: 'json', required: false },
    ] }).normalizedDefinition!;
    const accepted = WorkflowAcceptedSnapshotV1Schema.parse({ ...acceptedSnapshotResult.snapshot,
      definition: continuationDefinition, authoredDefinition: continuationDefinition,
      origin: { kind: 'direct', discussion: { discussion: { serverId: 'home', discussionId: 'discussion-1' },
        messageId: 'question-1', throughSeq: 7 } } });
    const targetEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: targetId }, acceptedSnapshot: accepted }));
    const requests: unknown[] = [];
    let contentAvailable = true;
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('unexpected_storage_operation');
      requests.push(operation.request);
      const next = (operation.request as { originDiscussionId?: string; cursor?: string }).originDiscussionId === 'discussion-1'
        || (operation.request as { cursor?: string }).cursor === 'next-page';
      const run = next ? { ...first.run, id: targetId } : first.run;
      return { runs: [run], acceptedEnvelopesByRunId: contentAvailable ? { [run.id]: next ? targetEnvelope : first.acceptedEnvelope } : {},
        keyCensusByRunId: { [run.id]: { ...first.keyCensus, runId: run.id } }, ...(next ? {} : { nextCursor: 'next-page' }) };
    } }));
    const page = await owner.execute({ actionId: 'workflow.run.list', input: { originDiscussionId: 'discussion-1' },
      context: { surface: 'ui', serverId: 'home' } });
    expect(page).toMatchObject({ runs: [{ id: targetId, origin: accepted.origin }], supportsAnotherRoundByRunId: { [targetId]: true },
      callerAccessByRunId: { [targetId]: { canEdit: true } } });
    expect(requests).toEqual([{ originDiscussionId: 'discussion-1' }]);
    contentAvailable = false;
    requests.length = 0;
    expect(await owner.execute({ actionId: 'workflow.run.list', input: { originDiscussionId: 'discussion-1' },
      context: { surface: 'ui', serverId: 'home' } })).toMatchObject({ runs: [{ id: targetId }] });
    expect(requests).toEqual([{ originDiscussionId: 'discussion-1' }]);
  });
  it.each([
    { name: 'a lost admission reply', failure: Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' }), code: 'workflow_outcome_unresolved' },
    { name: 'a received storage refusal', failure: Object.assign(new Error('HTTP 503'), { response: { status: 503, data: { error: 'storage_unavailable' } } }), code: 'storage_unavailable' },
    { name: 'a received Team selection refusal',
      failure: Object.assign(new Error('HTTP 422'), { response: { status: 422, data: { error: 'visible_team_not_granted' } } }),
      code: 'visible_team_not_granted' },
  ])('reports $name as $code, so only an unconfirmed admission is rejoined instead of claiming failure', async ({ failure, code }) => {
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      throw failure;
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
      machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start',
      input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition } }),
      context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } },
    })).rejects.toMatchObject({ code });
  });
  it.each([
    { delivers: true, home: 'home', bound: false, contextBinding: false },
    { delivers: false, home: 'home', bound: false, contextBinding: false },
    { delivers: true, home: 'stack_qa', bound: true, contextBinding: false },
    { delivers: false, home: 'stack_qa', bound: true, contextBinding: true },
  ])('freezes an authorized Discussion question across lost-start rejoin and accepted projection ($home, delivery: $delivers)', async ({ delivers, home, bound, contextBinding }) => {
    const discussion = { serverId: bound ? 'srv_qa' : 'home', discussionId: 'discussion-1' };
    const origin = { kind: 'discussion' as const, discussion, addressingMessageId: 'question-1' };
    let mayRead = true;
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const invocationId = '33333333-3333-4333-8333-333333333333';
    const admitted: Array<Readonly<Record<string, unknown>>> = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (committed) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'list' && committed) return { runs: [committed.run],
        acceptedEnvelopesByRunId: { [runId]: committed.acceptedEnvelope },
        keyCensusByRunId: { [runId]: committed.keyCensus } };
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation === 'invocations.get') {
        const index = { id: invocationId, runId, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0',
          contentRevision: '0', lifecycle: 'completed', createdAt: runSnapshot().run.createdAt, updatedAt: runSnapshot().run.updatedAt };
        return { invocation: { index, parentRevision: 0, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(
          sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, purpose: 'invocation_progress',
            accountId: 'account-1', runId, recordId: invocationId, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' },
          progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'work', scope: [] },
            blockKind: 'step', attempt: '0', logicalInvocationRecordId: invocationId } })) } };
      }
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      admitted.push(operation);
      committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
      return { kind: 'created', run: committed.run };
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
      machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async actionId => {
          const spec = getActionSpec(ActionIdSchema.parse(actionId));
          return freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(spec));
        } } }),
      // The host's established local-profile/portable-Home binding.
      resolveServerProfileScopeId: identifier => !contextBinding && ['stack_qa', 'srv_qa'].includes(identifier) ? 'srv_qa' : null,
      // Authorized Discussion transport is the genuine resource boundary.
      resolveDiscussionOrigin: async () => {
        if (!mayRead) throw Object.assign(new Error('run_access_denied'), { code: 'run_access_denied' });
        return { discussion, messageId: 'question-1', throughSeq: 7 };
      },
    });
    const authored = { ...definition, blocks: [...definition.blocks, { kind: 'action', id: 'read-source',
      actionId: 'reviews.comments.list', input: { sessionId: { kind: 'literal', value: 'source-session' } },
      execution: { conversation: { kind: 'existing_session', sessionId: 'source-session', machineId: 'machine-a' } } }] };
    const request = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: authored },
      origin, ...(delivers ? { onComplete: { kind: 'originating_discussion' } } : {}) });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId: home, callerPermissionMode: 'default',
      ...(contextBinding ? { serverIdentityId: 'srv_qa' } : {}),
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    const projectedOrigin = { kind: 'direct', discussion: { discussion, messageId: 'question-1', throughSeq: 7 } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input: request, context }))
      .resolves.toMatchObject({ admission: 'created', run: { origin: projectedOrigin } });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    expect(opened).toMatchObject({ kind: 'available', content: {
      origin: { kind: 'direct', discussion: { discussion, messageId: 'question-1', throughSeq: 7 } },
      ...(delivers ? { resultDelivery: { kind: 'originating_discussion', discussion, messageId: 'question-1', throughSeq: 7 } } : {}),
    } });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: request, context }))
      .resolves.toMatchObject({ admission: 'existing', run: { origin: projectedOrigin } });
    expect(admitted).toHaveLength(1);
    expect(admitted[0]).toMatchObject({ discussionTargetSessionIds: [] });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { ...request,
      origin: { ...origin, addressingMessageId: 'different-question' } }, context })).rejects.toMatchObject({ code: 'currentness_conflict' });
    const get = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context });
    expect(get).toMatchObject({ run: { origin: projectedOrigin }, acceptedContext: { origin: { kind: 'direct', discussion: {
      discussion, messageId: 'question-1', throughSeq: 7,
    } } } });
    const discussionList = { actionId: 'workflow.run.list' as const,
      input: WorkflowRunListRequestV1Schema.parse({ originDiscussionId: discussion.discussionId }) };
    await expect(owner.execute({ ...discussionList, context }))
      .resolves.toMatchObject({ runs: [{ id: runId, origin: projectedOrigin }] });
    const unused = (): never => { throw new Error('capture_must_not_save_or_start'); };
    const definitions = createWorkflowDefinitionActions({ artifactStore: { read: unused, list: unused, create: unused, update: unused, delete: unused },
      encodeListCursor: unused, assertDefinitionWriteAllowed: unused });
    let captureAttachment = false;
    const capture = createActionExecutor({ workflowAction: createWorkflowActionExecutor({ definitions, runs: owner, isWorkflowFeatureEnabled: () => true }),
      discussionAction: async () => ({ v: 1, serverId: discussion.serverId, discussionId: discussion.discussionId,
        messageSeq: 8, incomplete: false, hasMoreOlder: false, messages: [{ id: 'published-answer', discussionId: discussion.discussionId,
          seq: 8, localId: null, authorAccountId: null, accountActor: null, mentionedAccountIds: [], createdAt: 8,
          messageRef: { kind: 'discussion', discussion, messageId: 'published-answer' },
          producerV1: delivers ? { v: 1, kind: 'agent', sessionId: 'participant', replyReturn: { serverId: discussion.serverId, requestLocalId: 'original-input',
            workflow: { runId, invocationRecordId: invocationId, invocationAttempt: '0' }, outcome: 'answer' } }
            : { v: 1, kind: 'workflow', runId, invocationRecordId: invocationId, invocationAttempt: '0',
              execution: { kind: 'action', actionId: 'reviews.comments.list' }, outcome: 'answer' },
          content: { v: 1, parts: [{ t: 'text', text: 'NATIVE_RESULT_MUST_NOT_BECOME_A_PROMPT' },
            ...(captureAttachment ? [{ t: 'attachment', attachment: { kind: 'folder', id: '7578de54-3f59-4d6d-8293-ff6e4682fd11', name: 'project', entries: [], directories: [] } }] : []),
          ] },
        }] }),
    } as unknown as ActionExecutorDeps);
    expect(await capture.execute('workflow.definition.capture', { discussion, messageIds: ['published-answer'], choices: [] },
      { ...context, serverId: discussion.serverId }))
      .toMatchObject({ ok: true, result: { status: 'ready', definition: authored, provenance: { workflow: { runId, source: { kind: 'inline' } } } } });
    captureAttachment = true;
    expect(await capture.execute('workflow.definition.capture', { discussion, messageIds: ['published-answer'], choices: [] },
      { ...context, serverId: discussion.serverId })).toMatchObject({ ok: true, result: { status: 'needs_review', definition: null,
        unresolved: expect.arrayContaining([{ messageId: 'published-answer', reason: 'unsupported_content' }]) } });
    const invocation = await owner.execute({ actionId: 'workflow.run.invocations.get', input: { runId, invocationId }, context });
    if (delivers) expect(invocation).toMatchObject({ discussionResultDelivery: { kind: 'originating_discussion', discussion,
      messageId: 'question-1', throughSeq: 7 } });
    else expect(invocation).not.toHaveProperty('discussionResultDelivery');
    mayRead = false;
    await expect(owner.execute({ actionId: 'workflow.run.start', input: request, context })).rejects.toMatchObject({ code: 'run_access_denied' });
  });
  it.each(['srv_foreign', 'stack_unknown'])('refuses an unbound Discussion Home %s before disclosure or admission', async serverId => {
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      throw new Error('foreign_home_must_not_admit');
    } }), resolveMaterializationContext: async () => { throw new Error('foreign_home_must_not_materialize'); },
      resolveServerProfileScopeId: identifier => ['stack_qa', 'srv_qa'].includes(identifier) ? 'srv_qa' : null,
      resolveDiscussionOrigin: async () => { throw new Error('foreign_home_must_not_read'); },
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
      runId, source: { kind: 'inline', definition }, origin: { kind: 'discussion',
        discussion: { serverId, discussionId: 'discussion-1' }, addressingMessageId: 'question-1' },
    }), context: { surface: 'ui', authority: 'present_user', serverId: 'stack_qa', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } })).rejects.toMatchObject({ code: 'run_access_denied' });
  });
  it.each(['self', 'other'] as const)('bounds native active waits and immediately observes settled terminal Runs (%s target)', async scenario => {
    const address = { serverId: 'home', sessionId: 'self' };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'chosen', valueType: 'json', required: true,
      inputType: { hostType: 'agentParticipant' } }], blocks: [{ kind: 'step', id: 'work',
      document: { text: 'Work', references: [], attachments: [] },
      execution: { participant: { kind: 'input', name: 'chosen' } } }] };
    const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition: authored,
      context: { source: { kind: 'inline' }, inputs: { chosen: { kind: 'session', session: address } },
        machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true,
        resolveSessionTarget: async () => ({ address, machineId: 'machine-a' }) } });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const base = runSnapshot();
    const snapshot = { ...base, acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: accepted.snapshot,
    })) };
    let terminal = false;
    let custody: 'pending' | 'settled' = 'pending';
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation === 'wait' && terminal) return { observation: 'terminal', matchedCondition: 'terminal',
        run: { ...snapshot.run, state: 'failed', workflowCustodyState: custody } };
      if (operation.operation === 'wait') return { observation: 'paused', matchedCondition: 'paused',
        run: { ...snapshot.run, state: 'paused' } };
      throw new Error('unexpected_storage_operation');
    } }), doesImmediateEligibleStepTargetSession: ({ materializedLeaves, inputs, sessionId }) => {
      const conversation = resolveWorkflowAcceptedStepSelectionV1(materializedLeaves[0]!, undefined, inputs).selection.conversation;
      return conversation?.kind === 'existing_session' && conversation.sessionId === sessionId;
    } });
    const unexpected = (): never => { throw new Error('unexpected_artifact_operation'); };
    const definitions = createWorkflowDefinitionActions({
      encodeListCursor: unexpected, assertDefinitionWriteAllowed: unexpected,
      artifactStore: { read: unexpected, list: unexpected, create: unexpected, update: unexpected, delete: unexpected },
    });
    // Only persistence is a boundary: exercise the shared Action adapter and
    // Run owner together, enforcing caller lifetime before target safety.
    const actions = createActionExecutor({ workflowAction: createWorkflowActionExecutor({
      isWorkflowFeatureEnabled: () => true, definitions, runs: owner,
    }) } as unknown as ActionExecutorDeps);
    for (const surface of ['ui', 'agent', 'mcp'] as const) {
      for (const timeoutSeconds of [undefined, 120]) {
        const pending = actions.execute('workflow.run.wait', {
          runId, ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }),
        }, { surface, defaultSessionId: scenario, callerPermissionMode: 'yolo' });
        // API-WF §4/§9: the immediate-target check cannot prove that a
        // future branch never needs this occupied calling Session.
        if (surface !== 'ui' && timeoutSeconds === undefined) {
          await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'invalid_input' });
        } else if (surface !== 'ui' && scenario === 'self') {
          await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'workflow_wait_self_dependency' });
        } else await expect(pending).resolves.toMatchObject({ ok: true, result: { observation: 'paused' } });
      }
    }
    for (const surface of ['agent', 'mcp'] as const) {
      await expect(actions.execute('workflow.run.wait', { runId }, { surface, callerPermissionMode: 'yolo' }))
        .resolves.toMatchObject({ ok: true, result: { observation: 'paused' } });
    }
    // A terminal observation returns immediately, even if a retained accepted
    // input names the occupied caller: it cannot wait on a future branch.
    terminal = true;
    for (const surface of ['agent', 'mcp'] as const) {
      await expect(actions.execute('workflow.run.wait', { runId, conditions: ['terminal'] }, {
        surface, defaultSessionId: scenario, callerPermissionMode: 'yolo',
      })).resolves.toMatchObject({ ok: false, errorCode: 'invalid_input' });
    }
    custody = 'settled';
    for (const surface of ['ui', 'agent', 'mcp'] as const) {
      await expect(actions.execute('workflow.run.wait', { runId, conditions: ['terminal'] }, {
        surface, defaultSessionId: scenario, callerPermissionMode: 'yolo',
      })).resolves.toMatchObject({ ok: true, result: { observation: 'terminal', run: { state: 'failed' } } });
    }
    for (const surface of ['agent', 'mcp'] as const) {
      await expect(actions.execute('workflow.run.wait', { runId }, {
        surface, defaultSessionId: scenario, callerPermissionMode: 'yolo',
        onWaitSnapshot: () => { throw new Error('unbounded_native_sink_must_not_run'); },
      })).resolves.toMatchObject({ ok: false, errorCode: 'invalid_input' });
    }
  });
  it.each(['own', 'led', 'host', 'current_only', 'read_identity', 'revoked', 'cross_machine'] as const)('retains current Session authority for an Action-only %s start and rejoin', async scenario => {
    const address = { serverId: 'home', sessionId: scenario === 'own' ? 'origin-1' : 'review-target' };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'reviewSession', valueType: 'json', required: true,
      inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments', actionId: 'reviews.comments.list',
      input: { sessionId: { kind: 'input', name: 'reviewSession', path: ['sessionId'] } } }] };
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (committed) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
      return { kind: 'created', run: committed.run };
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
      machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      sessionRead: async ({ sessionIds }) => createSessionMembershipReadFixture(sessionIds, [address.sessionId]),
      sessionList: async () => markSessionListQueryResultV1({ sessions: [{ id: address.sessionId, active: false, presence: 'offline', updatedAt: 1 }],
        nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        resolveSessionTarget: async () => scenario === 'revoked' ? null : { address, machineId: scenario === 'cross_machine' ? 'machine-b' : 'machine-a' },
        readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }) } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'default',
        ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    const args = { actionId: 'workflow.run.start' as const,
      input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: authored }, inputs: { reviewSession: address } }),
      context: { surface: scenario === 'host' ? 'ui' as const : 'agent' as const,
        authority: scenario === 'host' ? 'present_user' as const : 'account_automation' as const,
        serverId: 'home', callerPermissionMode: 'default',
        sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
        ...(scenario === 'cross_machine' ? { machineDriveReach: { kind: 'own_machine' as const } } : {}),
        ...(scenario === 'current_only' || scenario === 'read_identity' ? { sessionListAccess: 'current_session' as const } : {}),
        ...(scenario === 'host' ? {} : { actionCaller: { kind: 'session' as const, sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 } }),
        defaultSessionId: 'origin-1', externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    if (scenario === 'read_identity') {
      // A real read grant must not become the producer of a starter's frozen
      // Session authority. Keep both policies real to catch read-identity wiring.
      await expect(resolveActionCurrentSessionScopeFailure('reviews.comments.list', address, args.context,
        { sessionId: 'current_session' }, {
          resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
            baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'default',
            ledSubtreeSessionIds: [], workDepthLimit: 4 }),
          sessionRead: async ({ sessionIds }) => createSessionMembershipReadFixture(sessionIds, [address.sessionId]),
          sessionList: async () => markSessionListQueryResultV1({ sessions: [{ id: address.sessionId, active: false, presence: 'offline', updatedAt: 1 }],
            nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false }),
        })).resolves.toBeNull();
      const unexpected = (): never => { throw new Error('unexpected_artifact_operation'); };
      const definitions = createWorkflowDefinitionActions({ encodeListCursor: unexpected, assertDefinitionWriteAllowed: unexpected,
        artifactStore: { read: unexpected, list: unexpected, create: unexpected, update: unexpected, delete: unexpected } });
      const actions = createActionExecutor({ workflowAction: createWorkflowActionExecutor({
        isWorkflowFeatureEnabled: () => true, definitions, runs: owner,
      }), resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'default',
        ledSubtreeSessionIds: [], workDepthLimit: 4 }) });
      await expect(actions.execute('workflow.run.start', args.input, args.context)).resolves.toMatchObject({
        ok: false, errorCode: 'subtree_denied',
      });
      expect(committed).toBeUndefined();
    } else if (scenario === 'current_only' || scenario === 'revoked' || scenario === 'cross_machine') {
      await expect(owner.execute(args).catch(normalizeWorkflowActionThrownError)).resolves.toMatchObject({ ok: false,
        errorCode: scenario === 'revoked' ? 'invalid_input' : scenario === 'cross_machine' ? 'machine_reach_denied' : 'subtree_denied' });
      expect(committed).toBeUndefined();
    } else {
      await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'created' });
      const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
      expect(opened).toMatchObject({ kind: 'available', content: { materializedLeaves: [{ sessionAuthorityBindings: [
        { inputName: 'reviewSession', targets: [{ address, machineId: 'machine-a' }] },
      ] }] } });
      await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'existing' });
    }
  });
  it.each(['root', 'nested', 'plugin', 'mcp', 'foreign_home'] as const)('refuses a Session starter laundering an unrelated typed Session in an Action-only %s Workflow', async scenario => {
    const address = { serverId: scenario === 'foreign_home' ? 'other-home' : 'home',
      sessionId: scenario === 'foreign_home' ? 'origin-1' : 'unrelated-session' };
    const child = { version: 1, defaults: {}, inputs: [{ name: 'reviewSession', valueType: 'json', required: true,
      inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments', actionId: 'reviews.comments.list',
      input: { sessionId: { kind: 'input', name: 'reviewSession', path: ['sessionId'] } } }] };
    const authored = scenario === 'nested' ? { version: 1, defaults: {}, blocks: [{ kind: 'workflow', id: 'child',
      workflowRef: 'plugin:external.workflow/review', input: { reviewSession: { kind: 'literal', value: address } } }] } : child;
    let admitted = false;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      admitted = true;
      return { kind: 'created', run: runSnapshot().run };
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
      machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      readPluginWorkflows: () => [{ workflow: 'plugin:external.workflow/review', pluginId: 'external.workflow', version: '1', title: 'Review', definition: child }],
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        resolveSessionTarget: async () => ({ address, machineId: 'machine-a' }),
        readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: { type: 'object' } }) } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'default',
        ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    const source = scenario === 'plugin' ? { kind: 'catalog' as const, workflow: 'plugin:external.workflow/review' }
      : { kind: 'inline' as const, definition: authored };
    const executor = createActionExecutor({ workflowAction: async args => {
      if (args.actionId !== 'workflow.run.start') throw new Error('unexpected_workflow_action');
      try { return { ok: true, result: await owner.execute(args) }; }
      catch (error) { return normalizeWorkflowActionThrownError(error); }
    }, resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
      baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'default',
      ledSubtreeSessionIds: [], workDepthLimit: 4 }) });
    await expect(executor.execute('workflow.run.start', WorkflowRunStartRequestV1Schema.parse({ runId, source,
      ...(scenario === 'nested' ? {} : { inputs: { reviewSession: address } }) }), {
      surface: scenario === 'mcp' ? 'mcp' : 'agent', authority: 'account_automation', serverId: 'home', callerPermissionMode: 'default',
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
      actionCaller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 }, defaultSessionId: 'origin-1',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    })).resolves.toMatchObject({ ok: false, errorCode: 'subtree_denied' });
    expect(admitted).toBe(false);
  });
  it.each(['admitted', 'scale', 'originless', 'retry', 'recovered_parent', 'revoked_recovered_parent', 'wrong_attempt', 'other_slot', 'different', 'revoked', 'miswired', 'foreign_home', 'session_caller', 'untyped', 'unreadable', 'no_witness'] as const)(
    'restricts Workflow Action scope to the current accepted typed reviewSession: %s', async scenario => {
      const address = { serverId: 'home', sessionId: 'review-target' };
      const scopedActionId = 'reviews.comments.list';
      const action = {
        kind: 'action' as const, id: 'read', actionId: scopedActionId, input: {
          sessionId: { kind: 'input' as const, name: 'reviewSession', path: ['sessionId'] },
        },
      };
      const unrelated = scenario === 'scale' ? Array.from({ length: 500 }, (_, index) => ({ ...action, id: `unrelated-${index}` })) : [];
      const recoveredParent = scenario === 'recovered_parent' || scenario === 'revoked_recovered_parent';
      const scopedDefinition = { ...definition, inputs: [{ name: 'reviewSession', valueType: 'json' as const, required: true,
        ...(scenario === 'untyped' ? {} : { inputType: { hostType: 'session' as const } }) }], blocks: recoveredParent ? [{
          kind: 'if' as const, id: 'selected', when: { kind: 'compare' as const, operator: 'eq' as const,
            left: { kind: 'literal' as const, value: true }, right: { kind: 'literal' as const, value: true } },
          then: [action], otherwise: [],
        }] : [action, ...unrelated] };
      const materialized = await materializeWorkflowAcceptedSnapshotV1({ definition: scopedDefinition,
        context: { source: { kind: 'inline' }, inputs: { reviewSession: address }, machineId: 'machine-a',
          executionTarget: { kind: 'session' }, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
          origin: { kind: 'direct', originSessionId: 'origin-1' }, authorization: { principal: { kind: 'host' } } },
        admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true,
          resolveSessionTarget: async () => ({ address, machineId: 'machine-a' }),
          readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: { type: 'object' } }) } });
      if (!materialized.ok) throw new Error(JSON.stringify(materialized.error));
      if (scenario === 'no_witness') {
        for (const leaf of materialized.snapshot.materializedLeaves) delete leaf.sessionAuthorityBindings;
      }
      const snapshot = { ...runSnapshot(), acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: materialized.snapshot,
      })) };
      const reads: string[] = [];
      const rootId = '22222222-2222-4222-8222-222222222222';
      const actionId = '33333333-3333-4333-8333-333333333333';
      const physicalId = '44444444-4444-4444-8444-444444444444';
      const retry = recoveredParent || scenario === 'retry' || scenario === 'wrong_attempt' || scenario === 'other_slot';
      const invocations = [rootId, actionId, ...(retry ? [physicalId] : [])].map((id, position) => {
        const index = WorkflowRunInvocationIndexV1Schema.parse({ id, runId, parentRecordId: position ? rootId : null,
          sequence: String(position), memberOrdinal: position === 2 && scenario === 'other_slot' ? '1' : '0',
          attempt: position === 2 ? '1' : '0', contentRevision: '0', lifecycle: position === 1 && retry ? 'superseded' : 'running',
          createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
          blockKind: position ? 'action' : 'root', invocationPath: { blockId: position ? 'read' : '$root', scope: [] },
          attempt: index.attempt, logicalInvocationRecordId: position === 2 && scenario !== 'wrong_attempt' ? actionId : id,
          ...(position === 2 ? { previousAttemptRecordId: actionId } : {}) });
        return { index, parentRevision: 0, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
          mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
            recordId: id, sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt }, progress,
        })) };
      });
      if (recoveredParent) {
        const parentIds = ['66666666-6666-4666-8666-666666666666', '77777777-7777-4777-8777-777777777777', '88888888-8888-4888-8888-888888888888'];
        for (const [attempt, id] of parentIds.entries()) {
          const index = WorkflowRunInvocationIndexV1Schema.parse({ ...invocations[0]!.index, id, parentRecordId: rootId,
            sequence: String(invocations.length), attempt: String(attempt), lifecycle: attempt === 2 ? 'running' : 'superseded' });
          const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
            blockKind: 'if', invocationPath: { blockId: 'selected', scope: [] }, attempt: index.attempt,
            logicalInvocationRecordId: parentIds[0], ...(attempt ? { previousAttemptRecordId: parentIds[attempt - 1] } : {}),
            container: { kind: 'if', selected: 'then', nextBlockOrdinal: '0' } });
          invocations.push({ index, parentRevision: 0, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
            mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
              recordId: id, sequence: index.sequence, parentRecordId: rootId, memberOrdinal: index.memberOrdinal, attempt: index.attempt }, progress })) });
        }
        for (const position of [1, 2]) {
          const item = invocations[position]!;
          item.index.parentRecordId = position === 1 ? parentIds[0]! : parentIds[2]!;
          item.contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
            binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: item.index.id,
              sequence: item.index.sequence, parentRecordId: item.index.parentRecordId, memberOrdinal: item.index.memberOrdinal, attempt: item.index.attempt },
            progress: { kind: 'happier.workflow-progress.v1', blockKind: 'action', invocationPath: { blockId: 'read', scope: [] },
              attempt: item.index.attempt, logicalInvocationRecordId: actionId, ...(position === 2 ? { previousAttemptRecordId: actionId } : {}) } }));
        }
      }
      for (let ordinal = 0; ordinal < unrelated.length; ordinal += 1) {
        const id = `55555555-5555-4555-8555-${String(ordinal).padStart(12, '0')}`;
        const index = WorkflowRunInvocationIndexV1Schema.parse({ ...invocations[1]!.index,
          id, sequence: String(ordinal + 2), memberOrdinal: String(ordinal + 1), lifecycle: 'completed' });
        const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
          blockKind: 'action', invocationPath: { blockId: unrelated[ordinal]!.id, scope: [] },
          attempt: '0', logicalInvocationRecordId: id });
        invocations.push({ index, parentRevision: 0, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
          mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
            recordId: id, sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt }, progress,
        })) });
      }
      const cost = { pages: 0, historyPages: 0, envelopes: 0, bytes: 0 };
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
        if (scenario === 'unreadable') throw new Error('storage_unavailable');
        if (operation.operation === 'get') return snapshot;
        // The public history-content transport supplies the complete ancestry
        // across pages; scope admission must not reopen the Run per ancestor.
        if (operation.operation === 'invocations.get') throw new Error('individual_scope_detail_read');
        if (operation.operation === 'invocations.list') {
          const selected = invocations.filter(row =>
            (operation.invocationId === undefined || row.index.id === operation.invocationId)
            && (operation.parentRecordId === undefined || row.index.parentRecordId === operation.parentRecordId)
            && (operation.memberOrdinal === undefined || row.index.memberOrdinal === operation.memberOrdinal));
          const exact = operation.invocationId !== undefined || operation.parentRecordId !== undefined;
          const rows = exact ? selected : operation.cursor === 'action-page' ? selected.slice(1) : selected.slice(0, 1);
          cost.pages += 1;
          if (!exact) cost.historyPages += 1;
          if (operation.progressEnvelopes === true) {
            cost.envelopes += rows.length;
            cost.bytes += rows.reduce((sum, row) => sum + Buffer.byteLength(row.contentEnvelope), 0);
          }
          return { invocations: rows.map(row => row.index), parentRevision: 0,
            ...(!exact && operation.cursor === undefined ? { nextCursor: 'action-page' } : {}),
            ...(operation.progressEnvelopes === true ? { keyCensus: snapshot.keyCensus,
              progressEnvelopesByInvocationId: Object.fromEntries(rows.map(row => [row.index.id, row.contentEnvelope])) } : {}) };
        }
        throw new Error('unexpected_storage_operation');
      } }));
      const context: ActionExecutorContext = { surface: 'agent', serverId: 'home',
        actionRequestId: `${runId}/${actionId}/${retry ? '1' : '0'}`,
        ...(scenario === 'originless' ? {} : { defaultSessionId: 'origin-1' }),
        ...(scenario === 'session_caller' ? { sessionListAccess: 'current_session' as const } : {}),
        actionCaller: scenario === 'session_caller' ? { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 }
          : { kind: 'workflowRun', runId, authorization: materialized.snapshot.authorization } };
      const deps = { sessionList: async () => ({ sessions: [] }),
        workflowAction: async args => {
          return owner.execute(args);
        },
        resolveSessionReference: async ({ sessionId }) => {
          reads.push(sessionId ?? '');
          return scenario === 'revoked' || scenario === 'revoked_recovered_parent' ? { kind: 'none' as const } : { kind: 'unique' as const,
            address: scenario === 'miswired' ? { ...address, sessionId: 'other' } : address };
        },
      } satisfies Pick<ActionExecutorDeps, 'sessionList' | 'workflowAction' | 'resolveSessionReference'>;
      const result = resolveActionCurrentSessionScopeFailure(scopedActionId, {
        sessionId: scenario === 'different' ? 'other' : address.sessionId,
        ...(scenario === 'foreign_home' ? { serverId: 'other-home' } : {}),
      }, context, { sessionId: 'current_session' }, deps);
      if (scenario === 'unreadable') {
        await expect(result).rejects.toMatchObject({ code: 'storage_unavailable' });
        expect(reads).toEqual([]);
        return;
      }
      const failure = await result;
      if (scenario === 'admitted' || scenario === 'scale' || scenario === 'originless' || scenario === 'retry' || scenario === 'recovered_parent') {
        expect(failure).toBeNull();
        expect(reads).toEqual([address.sessionId]);
      } else expect(failure).toMatchObject({ ok: false, errorCode: 'unsupported_action' });
      if (scenario === 'revoked_recovered_parent') expect(reads).toEqual([address.sessionId]);
      if (recoveredParent) expect(cost.historyPages).toBe(0);
      if (scenario === 'scale') {
        console.info('PERF-FIN-RT scope cost', JSON.stringify(cost));
        expect(cost.historyPages).toBe(0);
        expect(cost.envelopes).toBe(2);
      }
    });

  it.each(['source', 'explicit', 'originless'] as const)('admits the exact %s reviewSession through the public start owner and rejoins it', async scenario => {
    const source = { serverId: 'home', sessionId: 'origin-1' };
    const target = scenario === 'source' ? source : { serverId: 'home', sessionId: 'review-target' };
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (committed) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
      return { kind: 'created', run: committed.run };
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
      project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.codex/codex' },
        availableAgentTargetKeys: ['agent:happier.agent.codex/codex'] }, effects: {
        resolveTargetAvailability: async () => true, // Machine/native availability boundary
        resolveSessionTarget: async value => value === source.sessionId || JSON.stringify(value) === JSON.stringify(source)
          ? { address: source, machineId: 'machine-a' }
          : JSON.stringify(value) === JSON.stringify(target) ? { address: target, machineId: 'review-machine' } : null,
        readActionContract: async id => {
          const parsed = ActionIdSchema.safeParse(id);
          if (!parsed.success) return null;
          const spec = getActionSpec(parsed.data);
          return freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(spec));
        },
      } }),
    });
    const args = { actionId: 'workflow.run.start' as const,
      input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: REVIEW_AND_CONVERGE_WORKFLOW_V1 },
        inputs: { reviewers: [{ kind: 'engine', engineId: 'agent:happier.agent.codex/codex' }], ...(scenario === 'source' ? {} : { reviewSession: target }) } }),
      context: { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default',
        ...(scenario === 'originless' ? {} : { defaultSessionId: source.sessionId }),
        externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'created' });
    const accepted = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    expect(accepted).toMatchObject({ kind: 'available', content: { inputs: { reviewSession: target },
      materializedLeaves: expect.arrayContaining([
        expect.objectContaining({ blockId: 'review', actionInput: expect.objectContaining({ sessionId: target.sessionId }) }),
      ]) } });
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'existing' });
  });
  it('starts an input-bound engine roster through the ordinary Action and rejoins its accepted snapshot', async () => {
    const engines = [
      { agentTarget: { kind: 'agent', identity: { pluginId: 'external.agent', localId: 'answerer' } } },
      { agentTarget: { kind: 'agent', identity: { pluginId: 'external.agent', localId: 'reviewer' } } },
    ];
    const authored = { version: 1, inputs: [{ name: 'engines', valueType: 'json', required: true }], defaults: {}, blocks: [{
      kind: 'loop', id: 'panel', repetition: { kind: 'items', items: { kind: 'input', name: 'engines' },
        execution: 'parallel', failurePolicy: 'collect_outcomes' }, body: [{
        kind: 'step', id: 'answer', document: { text: 'Answer independently.', references: [], attachments: [] },
        execution: { engine: { kind: 'item', field: 'value' }, conversation: { kind: 'fresh' } },
      }],
    }] };
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (committed) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
      return { kind: 'created', run: committed.run };
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
      project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: authored }, inputs: { engines } });
    const actionRequestAttributionV1 = { requestRef: 'accepted-input', requester: { serverId: 'home', accountId: 'bob' },
      persona: { serverId: 'home', sessionId: 'release-bot' }, origin: null };
    const actionsSettings = ActionsSettingsV1Schema.parse({ v: 1, actions: {
      'discussion.invite': { approvalRequiredSurfaces: ['ui'] },
    } });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default', defaultSessionId: 'origin-1',
      actionRequestAttributionV1, actionsSettings, approvalProfileId: 'profile:review', approvalProfileTeamOrGroupDerived: true,
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'created' });
    const accepted = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    expect(accepted).toMatchObject({ kind: 'available', content: { origin: { kind: 'direct', originSessionId: 'origin-1', actionRequestAttributionV1,
      actionPolicy: { surface: 'ui', authority: 'present_user', actionsSettings: { v: 1, actions: actionsSettings.actions },
        approvalProfileId: 'profile:review', approvalProfileTeamOrGroupDerived: true } },
      materializedLeaves: [{ engineBindings: { selections: engines.map(value => ({ value, selection: { agentTarget: value.agentTarget, approvalProfileId: 'profile:review' } })) } }] } });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'existing' });
  });
  it.each(['plain', 'e2ee'] as const)('decodes each large accepted snapshot once per Run list open (%s)', async mode => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const { encryption, census: accountCensus } = await currentRunAccountFixture(mode);
    const largeDefinition = { ...definition, blocks: Array.from({ length: 100 }, (_, i) => ({
      kind: 'wait' as const, id: `review-${i}`, document: { text: 'Review the proposed implementation. '.repeat(30), references: [], attachments: [] },
      result: { kind: 'text' as const },
    })) };
    const acceptedResult = await materializeWorkflowAcceptedSnapshotV1({ definition: largeDefinition,
      context: { source: { kind: 'inline' }, inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct', originSessionId: 'origin-1' }, authorization: { principal: { kind: 'host' } },
        metadata: { title: 'Large accepted Run' } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
    if (!acceptedResult.ok) throw new Error(`large_snapshot_fixture_failed: ${acceptedResult.error.code}`);
    // Keep the regression small; the opt-in benchmark exercises the captured
    // representative page size without making every suite run a CPU benchmark.
    const snapshots = await Promise.all(Array.from({ length: process.env.HAPPIER_PERF_C24_MEASURE === '1' ? 43 : 2 }, async (_, i) => {
      const snapshot = runSnapshot();
      const id = `perf-c24-run-${i}`;
      const prepared = await prepareWorkflowRunDataKeyV1({ accountId: 'account-1', encryption, census: accountCensus, randomBytes });
      const key = prepared.recipientKeyEnvelopes[0]?.encryptedDataKey ?? null;
      return { ...snapshot, run: { ...snapshot.run, id },
        keyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse({ ...snapshot.keyCensus, runId: id,
          encryptionMode: mode, ownerAccountCurrentness: encryption.witness, dataEncryptionKey: key, callerDataEncryptionKey: key }),
        acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
          ...prepared.runCrypto, randomBytes, binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: id },
          acceptedSnapshot: acceptedResult.snapshot,
        })),
      };
    }));
    const page = { runs: snapshots.map(snapshot => snapshot.run),
      acceptedEnvelopesByRunId: Object.fromEntries(snapshots.map(snapshot => [snapshot.run.id, snapshot.acceptedEnvelope])),
      keyCensusByRunId: Object.fromEntries(snapshots.map(snapshot => [snapshot.run.id, snapshot.keyCensus])) };
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('list_must_use_batched_page');
      return page;
    } }), resolveEncryption: async () => encryption, randomBytes });
    const ciphertexts = new Set(snapshots.flatMap(snapshot => {
      const envelope = parseWorkflowStoredContentEnvelopeV1(snapshot.acceptedEnvelope);
      return envelope?.t === 'encrypted' ? [envelope.c.slice('wfr1:'.length)] : [];
    }));
    // Instrumentation only: both spies call the real codec. Filter out the
    // independent recipient-key codec so this measures accepted-snapshot work.
    const decode = vi.spyOn(base64, 'decodeBase64');
    const encode = vi.spyOn(base64, 'encodeBase64');
    const measurements: { ms: number; decodes: number; encodes: number }[] = [];
    try {
      for (let demand = 0; demand < 3; demand++) {
        decode.mockClear(); encode.mockClear();
        const started = performance.now();
        const result = await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
        const ms = performance.now() - started;
        expect(result).toMatchObject({ runs: snapshots.map(snapshot => ({ id: snapshot.run.id,
          startedBy: 'user', where: { machineId: 'machine-a', directory: '/repo' } })),
          metadataByRunId: Object.fromEntries(snapshots.map(snapshot => [snapshot.run.id,
            { kind: 'available', value: { title: 'Large accepted Run' } }])) });
        measurements.push({ ms,
          decodes: decode.mock.calls.filter(([value]) => ciphertexts.has(value)).length,
          encodes: encode.mock.results.filter(result => result.type === 'return' && ciphertexts.has(result.value)).length });
      }
      if (process.env.HAPPIER_PERF_C24_MEASURE === '1') console.info('PERF-C24', JSON.stringify({
        mode, runs: snapshots.length, steps: largeDefinition.blocks.length,
        envelopeUtf8Bytes: new TextEncoder().encode(snapshots[0]!.acceptedEnvelope).byteLength, measurements,
      }));
      expect(measurements.map(({ decodes, encodes }) => ({ decodes, encodes })))
        .toEqual(Array.from({ length: 3 }, () => ({ decodes: mode === 'e2ee' ? snapshots.length : 0,
          encodes: mode === 'e2ee' ? snapshots.length : 0 })));
    } finally { decode.mockRestore(); encode.mockRestore(); }
  });

  it('returns only admitted-Machine trigger History when the caller omits machineId', async () => {
    const triggerId = crypto.randomUUID();
    const history = ['machine-a', 'machine-b'].map(machineId => ({
      machineId,
      entry: { v: 1, id: `outcome-${machineId}`, triggerId, automationId: 'automation-1',
        disposition: 'filter_rejected', observedAt: 1, contentLocked: true },
    }));
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('expected_workflow_run_list');
      const { machineId } = WorkflowRunListRequestV1Schema.parse(operation.request);
      return {
        runs: [], acceptedEnvelopesByRunId: {}, keyCensusByRunId: {},
        triggerDispositions: history.filter(row => machineId === undefined || row.machineId === machineId).map(row => row.entry),
      };
    } }));
    const input = { triggerId, includeTriggerDispositions: true };
    const externalActionTarget = { kind: 'machine', machineId: 'machine-a' } as const;
    await expect(owner.execute({ actionId: 'workflow.run.list', input, context: { externalActionTarget } }))
      .resolves.toMatchObject({ triggerDispositions: [history[0]!.entry] });
    await expect(owner.execute({ actionId: 'workflow.run.list', input, context: {} }))
      .resolves.toMatchObject({ triggerDispositions: history.map(row => row.entry) });
    await expect(owner.execute({
      actionId: 'workflow.run.list', input, context: {
        externalActionTarget: { ...externalActionTarget, project: { machineId: externalActionTarget.machineId, directory: '/repo' } },
      },
    })).rejects.toMatchObject({ code: 'target_unavailable' });
    await expect(owner.execute({
      actionId: 'workflow.run.list', input, context: { externalActionTarget: { kind: 'session', sessionId: 'session-a' } },
    })).rejects.toMatchObject({ code: 'target_unavailable' });
  });

  it('lets automatic work act on Run content only under a key the Account made', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const acceptedSnapshot = acceptedSnapshotResult.snapshot;
    const { encryption, census } = await currentE2eeRunAccountFixture();
    const ownerPublicKey = census.ownerWriteRecipient;
    if (ownerPublicKey?.kind !== 'other') throw new Error('expected the Account public key');
    const read = async (madeBy: 'account' | 'home') => {
      // Home knows only the Account's public key.
      const key = await prepareWorkflowRunDataKeyV1({ accountId: census.ownerAccountId, randomBytes, ...(madeBy === 'account'
        ? { encryption, census } : { targetAccountRecipient: { recipientAccountId: census.ownerAccountId,
          publicKey: base64.decodeBase64(ownerPublicKey.publicKey), bindingFingerprint: ownerPublicKey.bindingFingerprint } }) });
      const encryptedDataKey = key.recipientKeyEnvelopes[0]!.encryptedDataKey;
      const snapshot = runSnapshot();
      snapshot.keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ ...census,
        dataEncryptionKey: encryptedDataKey, callerDataEncryptionKey: encryptedDataKey });
      snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        ...key.runCrypto, randomBytes, binding: { v: 1, purpose: 'accepted_snapshot', accountId: census.ownerAccountId, runId }, acceptedSnapshot }));
      const index = WorkflowRunInvocationIndexV1Schema.parse({ id: 'root', runId, sequence: '0', parentRecordId: null, memberOrdinal: '0',
        attempt: '0', contentRevision: '1', lifecycle: 'completed', createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt });
      const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        ...key.runCrypto, randomBytes, binding: { v: 1, purpose: 'invocation_progress', accountId: census.ownerAccountId, runId,
          recordId: index.id, sequence: index.sequence, parentRecordId: null, memberOrdinal: '0', attempt: '0' },
        progress: { kind: 'happier.workflow-progress.v1', blockKind: 'root', attempt: '0', logicalInvocationRecordId: index.id,
          invocationPath: { blockId: '$root', scope: [] } } }));
      const resultEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowFinalResultStoredEnvelopeV1({
        ...key.runCrypto, randomBytes, binding: { v: 1, purpose: 'final_result', accountId: census.ownerAccountId, runId },
        finalResult: { kind: 'happier.workflow-final-result.v1', result: { kind: 'text', value: 'Fix this' }, producerInvocation: { recordId: index.id } } }));
      // Storage is the system boundary; every key and content codec stays real.
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') return snapshot;
        if (operation.operation === 'wait') return { observation: 'terminal', matchedCondition: 'terminal',
          run: { ...snapshot.run, state: 'succeeded' }, resultEnvelope, keyCensus: snapshot.keyCensus };
        if (operation.operation === 'invocations.get') return { invocation: { index, contentEnvelope, parentRevision: 1 } };
        if (operation.operation === 'invocations.list') return { invocations: [index], parentRevision: 1,
          keyCensus: snapshot.keyCensus, progressEnvelopesByInvocationId: { [index.id]: contentEnvelope } };
        throw new Error(`unexpected_storage_operation:${operation.operation}`);
      } }), resolveEncryption: async () => encryption, resolveSubjectServerId: async () => runFixtureHomeId, randomBytes });
      const outcome = async (work: Promise<unknown>) => await work.then(() => 'read', error => readActionErrorCodeV1(error));
      const direct = async (context: ActionExecutorContext) => [
        await outcome(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context })),
        await outcome(owner.execute({ actionId: 'workflow.run.invocations.list', input: { runId, includeContent: true }, context })),
        await outcome(owner.execute({ actionId: 'workflow.run.invocations.get', input: { runId, invocationId: index.id }, context })),
        await outcome(owner.execute({ actionId: 'workflow.run.wait', input: { runId, conditions: ['terminal'] }, context })),
      ];
      // Closing a preview reads its creating Run a second time while the teardown is prepared.
      const teardown = async (authority: 'present_user' | 'account_automation') => {
        let settled = 'not_read';
        await readDeploymentPreparation({
          workflowAction: args => owner.execute({ actionId: 'workflow.run.invocations.get',
            input: { runId, invocationId: index.id }, context: args.context }),
          prepareDeploymentTeardown: async request => {
            settled = await outcome(request.readWorkflowInvocation({ runId, invocationId: index.id }));
            return { ok: false, errorCode: 'deployment_unavailable', error: 'deployment_unavailable' };
          },
        }, 'deployments.teardown', { serverId: 'home', environmentId: 'environment', targetLinkId: 'data', expectedRevision: 1,
          expectedTargetLinkRevision: 1, requestKey: 'close', reason: 'previewClosed', dataCreation: { runId, invocationId: index.id } },
        { surface: 'cli', authority, actionCaller: { kind: 'host' } });
        return settled;
      };
      return { person: await direct({}), automatic: await direct({ accountMadeRunContentOnly: true }),
        teardown: [await teardown('present_user'), await teardown('account_automation')] };
    };
    await expect(read('account')).resolves.toEqual({ person: ['read', 'read', 'read', 'read'], automatic: ['read', 'read', 'read', 'read'], teardown: ['read', 'read'] });
    await expect(read('home')).resolves.toEqual({ person: ['read', 'read', 'read', 'read'],
      automatic: ['waiting_for_keys', 'waiting_for_keys', 'waiting_for_keys', 'waiting_for_keys'], teardown: ['read', 'waiting_for_keys'] });
  });

  it('opens an E2EE Run page from its batched census without depending on per-Run census reads', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const { encryption, census: accountCensus } = await currentE2eeRunAccountFixture();
    const snapshots = await Promise.all([runId, '22222222-2222-4222-8222-222222222222'].map(async id => {
      const snapshot = runSnapshot();
      const prepared = await prepareWorkflowRunDataKeyV1({ accountId: 'account-1', encryption, census: accountCensus, randomBytes });
      const key = prepared.recipientKeyEnvelopes[0]!.encryptedDataKey;
      return { ...snapshot, run: { ...snapshot.run, id },
        keyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse({ ...snapshot.keyCensus, runId: id,
          encryptionMode: 'e2ee', ownerAccountCurrentness: encryption.witness, dataEncryptionKey: key, callerDataEncryptionKey: key }),
        acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
          ...prepared.runCrypto, randomBytes,
          binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: id },
          acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, metadata: { title: 'Readable from the page' } },
        })),
      };
    }));
    // Storage is the system boundary. The authorized page already carries each
    // census; an unavailable redundant endpoint must not lock readable content.
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('redundant_census_unavailable');
      return { runs: snapshots.map(snapshot => snapshot.run),
        acceptedEnvelopesByRunId: Object.fromEntries(snapshots.map(snapshot => [snapshot.run.id, snapshot.acceptedEnvelope])),
        keyCensusByRunId: Object.fromEntries(snapshots.map(snapshot => [snapshot.run.id, snapshot.keyCensus])) };
    } }), resolveEncryption: async () => encryption, randomBytes });
    await expect(owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} })).resolves.toMatchObject({
      runs: snapshots.map(snapshot => ({ id: snapshot.run.id, where: { machineId: 'machine-a', directory: '/repo' }, startedBy: 'user' })),
      metadataByRunId: Object.fromEntries(snapshots.map(snapshot => [snapshot.run.id,
        { kind: 'available', value: { title: 'Readable from the page' } }])),
    });
  });

  it.each([
    { nested: false, waitOnly: false, carrier: 'snapshot' },
    { nested: true, waitOnly: false, carrier: 'snapshot' },
    { nested: false, waitOnly: true, carrier: 'snapshot' },
    // An attention page ships row-sized display summaries; the held step's authored name travels in the summary.
    { nested: false, waitOnly: false, carrier: 'summary' },
    { nested: true, waitOnly: false, carrier: 'summary' },
    { nested: false, waitOnly: true, carrier: 'summary' },
  ] as const)('projects held step identity independently of its authored label ($nested, $waitOnly, $carrier)', async ({ nested, waitOnly, carrier }) => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const childResult = validateWorkflowDefinition({ version: 1, defaults: {}, blocks: waitOnly ? [{ kind: 'wait', id: 'review',
      document: { text: 'Review it', references: [], attachments: [] }, result: { kind: 'text' } }] : [{ kind: 'parallel', id: 'lanes', failurePolicy: 'collect_outcomes',
      branches: [{ id: 'changelog', name: 'Changelog', blocks: [{ kind: 'wait', id: 'review', name: 'Review the changelog',
        document: { text: 'Review it', references: [], attachments: [] }, result: { kind: 'text' } }] }] }] });
    if (!childResult.normalizedDefinition) throw new Error(JSON.stringify(childResult.issues));
    const child = childResult.normalizedDefinition;
    const accepted = WorkflowAcceptedSnapshotV1Schema.parse({ ...acceptedSnapshotResult.snapshot,
      definition: nested ? { version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'workflow', id: 'child', workflowRef: 'builtin:child', input: {} }] } : child,
      frozenChildren: nested ? { 'builtin:child': child } : {},
    });
    const snapshot = runSnapshot();
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: accepted,
    }));
    const heldCount = waitOnly ? 1 : 5;
    const index = { id: 'held-review', runId, sequence: '4', parentRecordId: waitOnly ? 'root-frame' : 'branch-frame', memberOrdinal: '0', attempt: '0',
      contentRevision: '7', lifecycle: 'waiting_for_review' as const, createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt };
    const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt },
      progress: { kind: 'happier.workflow-progress.v1', blockKind: 'wait', attempt: '0', logicalInvocationRecordId: index.id,
        invocationPath: { blockId: 'review', scope: [...(nested ? [{ kind: 'workflow' as const, blockId: 'child' }] : []),
          ...(waitOnly ? [] : [{ kind: 'branch' as const, blockId: 'lanes', branchId: 'changelog' }])] } },
    }));
    let heldFact: unknown = { index, contentEnvelope };
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'get' && carrier === 'snapshot') {
        return { ...snapshot, run: { ...snapshot.run, state: 'waiting_for_review', heldCount }, heldProgress: heldFact };
      }
      if (operation.operation !== 'list') throw new Error('attention_must_not_read_per_run_detail');
      const request = WorkflowRunListRequestV1Schema.parse(operation.request);
      const carriesHold = request.attention === 'required' || request.runIds?.includes(runId);
      return { runs: [{ ...snapshot.run, state: 'waiting_for_review', attentionRequired: true, invocationAttentionRequired: true, heldCount }],
        acceptedEnvelopesByRunId: carrier === 'snapshot' ? { [runId]: snapshot.acceptedEnvelope } : {},
        ...(carrier === 'summary' ? { displayEnvelopesByRunId: { [runId]: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowRunDisplaySummaryStoredEnvelopeV1({
          mode: 'plain', binding: { v: 1, purpose: 'display_summary', accountId: 'account-1', runId },
          displaySummary: projectWorkflowRunDisplaySummaryV1(accepted) })) } } : {}),
        keyCensusByRunId: { [runId]: snapshot.keyCensus },
        ...(carriesHold ? { heldProgressByRunId: { [runId]: heldFact } } : {}) };
    } }));
    const expectedHeldStep = waitOnly ? { invocationId: index.id, label: 'wait' }
      : { invocationId: index.id, label: 'Review the changelog', laneLabel: 'Changelog' };
    const result = await owner.execute({ actionId: 'workflow.run.list', input: { attention: 'required' }, context: {} });
    expect(result).toMatchObject({ runs: [{ heldCount, heldStep: expectedHeldStep }] });
    expect(await owner.execute({ actionId: 'workflow.run.list', input: { runIds: [runId] }, context: {} }))
      .toMatchObject({ runs: [{ heldCount, heldStep: expectedHeldStep }] });
    const get = () => owner.execute({ actionId: 'workflow.run.get', input: { runId, includeUsage: false }, context: {} });
    if (carrier === 'snapshot') expect(WorkflowRunGetResultV1Schema.parse(await get()).run.heldStep).toEqual(expectedHeldStep);
    for (const unavailable of [null, { index: { ...index, lifecycle: 'completed' }, contentEnvelope },
      { index: { ...index, runId: 'other-run' }, contentEnvelope }, { index: { ...index, id: 'other-record' }, contentEnvelope }]) {
      heldFact = unavailable;
      expect(await owner.execute({ actionId: 'workflow.run.list', input: { attention: 'required' }, context: {} }))
        .toMatchObject({ runs: [{ heldCount, heldStep: null, startedBy: 'user', where: { directory: '/repo' } }] });
      if (carrier === 'snapshot') expect(WorkflowRunGetResultV1Schema.parse(await get()).run.heldStep).toBeNull();
    }
    expect(await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .toMatchObject({ runs: [{ heldStep: undefined }] });
  });
  it('opens only the bound child permission hold on exact reads and attention pages', async () => {
    const snapshot = runSnapshot();
    const sessionId = 'child-session';
    const index = { id: 'held-child', runId, sequence: '4', parentRecordId: 'root-frame', memberOrdinal: '0', attempt: '0',
      contentRevision: '7', lifecycle: 'waiting_for_approval' as const, createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt };
    const contentEnvelope = (pending: boolean) => serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt },
      progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step', attempt: '0', logicalInvocationRecordId: index.id,
        invocationPath: { blockId: 'work', scope: [] }, execution: { kind: 'session', sessionId, localInputId: 'local-input' },
        ...pending ? { sessionPermissionPending: true } : {} },
    }));
    let first: unknown = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return { ...snapshot, heldProgress: first };
      if (operation.operation !== 'list') throw new Error('attention_must_not_read_per_run_detail_or_session');
      return { runs: [snapshot.run], acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus }, heldProgressByRunId: { [runId]: first } };
    } }));
    const expected = { kind: 'child_session_permission', sessionId, invocationId: index.id, label: 'step' };
    const get = async () => WorkflowRunGetResultV1Schema.parse(await owner.execute({
      actionId: 'workflow.run.get', input: { runId, includeUsage: false }, context: {},
    })).run.heldStep;
    const list = async () => owner.execute({ actionId: 'workflow.run.list', input: { attention: 'required' }, context: {} });
    first = [{ index, contentEnvelope: contentEnvelope(false) }, { index, contentEnvelope: contentEnvelope(true) }];
    expect(await get()).toEqual(expected);
    expect(await list()).toMatchObject({ runs: [{ heldStep: expected }] });
    for (const unavailable of [{ ...index, lifecycle: 'running' }, { ...index, id: 'unbound-invocation' }, { ...index, runId: 'other-run' }]) {
      first = [{ index: unavailable, contentEnvelope: contentEnvelope(true) }];
      expect(await get()).toBeNull();
      expect(await list()).toMatchObject({ runs: [{ heldStep: null }] });
    }
  });

  it('says that no folder was named, and how to name one', async () => {
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async () => { throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' }); } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId, source: { kind: 'inline', definition } },
      context: { surface: 'cli', externalActionTarget: { kind: 'machine', machineId: 'machine-a' } },
    }).catch(normalizeWorkflowActionThrownError)).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable',
      error: expect.stringMatching(/folder.*--project-directory <path>.*--machine-id <id>/),
      details: { code: 'target_unavailable', reason: 'workspace_unavailable' } });
  });

  it.each(['workspace_unavailable', 'workspace_conflict', 'committed_revision_unavailable'] as const)(
    'preserves the workspace preparation refusal %s before admission', async (code) => {
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async () => { throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' }); } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      prepareWorkspace: async () => ({ ok: false, code }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId, source: { kind: 'inline', definition } },
      context: { surface: 'ui', externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } },
    }).catch(normalizeWorkflowActionThrownError)).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable',
      details: { code: 'target_unavailable', reason: 'workspace_unavailable', errorCode: code } });
  });
  it.each([
    ['Review & converge', REVIEW_AND_CONVERGE_WORKFLOW_V1, { reviewers: [{ kind: 'engine', engineId: 'agent:happier.agent.codex/codex' }] }, 4, undefined],
    ['Plan with a panel', PLAN_WITH_A_PANEL_WORKFLOW_V1, { request: 'Plan the change', engines: ['agent:happier.agent.codex/codex'] }, 4, undefined],
    ...(['review.start', 'subagents.plan.start'] as const).map(actionId => [actionId, {
      version: 1, defaults: {}, blocks: [
        { kind: 'wait', id: 'choose', document: { text: 'Choose engines', references: [], attachments: [] },
          result: { kind: 'json', schema: { type: 'array', items: actionId === 'review.start'
            ? { type: 'object', properties: { kind: { const: 'engine' }, engineId: { type: 'string' } }, required: ['kind', 'engineId'] }
            : { type: 'string' } } } },
        { kind: 'action', id: 'panel', actionId, input: {
          [actionId === 'review.start' ? 'reviewers' : 'backendTargetKeys']: {
            kind: 'result', producer: { blockId: 'choose', scope: { kind: 'current' } }, path: [],
          },
          ...(actionId === 'review.start' ? { sessionId: { kind: 'origin_session_id' } }
            : { target: { kind: 'literal', value: { kind: 'detached' } } }),
          instructions: { kind: 'literal', value: 'Plan or review the change' },
        } },
      ],
    }, {}, 2, actionId === 'review.start' ? 'reviewers' : 'backendTargetKeys'] as const),
  ] as const)('preserves proved authority for agent-started %s with invoke-time choices', async (name, authored, inputs, workDepthLimit, deferredInputField) => {
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const target = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          if (!committed) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
          return committed;
        }
        if (operation.operation === 'invocations.list') return { invocations: [] };
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({
        roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.codex/codex' },
          availableAgentTargetKeys: ['agent:happier.agent.codex/codex'] },
        effects: { resolveTargetAvailability: async () => true,
          resolveSessionTarget: async value => typeof value === 'string'
            ? { address: { serverId: 'home', sessionId: value }, machineId: 'machine-a' }
            : value && typeof value === 'object' && !Array.isArray(value) && value.serverId === 'home' && typeof value.sessionId === 'string'
              ? { address: { serverId: value.serverId, sessionId: value.sessionId }, machineId: 'machine-a' } : null,
          readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) },
      }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 1, turnDepth: 1 },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: { agentTarget: target, permissionMode: 'default' } },
        roles: {}, callerPermissionCeiling: 'default', ledSubtreeSessionIds: [], workDepthLimit }),
    });
    const args = { actionId: 'workflow.run.start' as const, input: { runId, source: { kind: 'inline' as const, definition: authored }, inputs },
      context: { surface: 'agent' as const, authority: 'account_automation' as const, callerPermissionMode: 'default',
        sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
        actionCaller: { kind: 'session' as const, sessionId: 'origin-1', starterDepth: 1, turnDepth: 1 }, defaultSessionId: 'origin-1',
        externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    // R2-02 admits the Run at its own depth; future Wait-picked engines remain
    // unresolved until each concrete child passes invoke-time admission.
    expect(validateWorkflowDefinition(authored).valid).toBe(true);
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    expect(opened).toMatchObject({ kind: 'available', content: { workDepth: 2 } });
    if (deferredInputField) {
      expect(opened).toMatchObject({ kind: 'available', content: { materializedLeaves: expect.arrayContaining([
        expect.objectContaining({ blockId: 'panel', kind: 'action', actionId: name,
          actionInput: expect.objectContaining({ [deferredInputField]: { kind: 'unresolved' } }) }),
      ]) } });
    }
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'existing' });
  });

  it.each([false, true])('starts a catalog Panel with real Action contracts and Session ingress (panel engines: %s)', async withEngines => {
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') {
          if (committed) return committed;
          throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        }
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({
        roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.codex/codex' },
          availableAgentTargetKeys: ['agent:happier.agent.codex/codex'] },
        effects: { resolveTargetAvailability: async () => true,
          readActionContract: async id => {
            const parsed = ActionIdSchema.safeParse(id);
            if (!parsed.success) return null;
            const spec = getActionSpec(parsed.data);
            return freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(spec));
          } },
      }),
    });
    const executor = createActionExecutor({ workflowAction: async args => {
      if (args.actionId !== 'workflow.run.start') throw new Error('unexpected_workflow_action');
      try { return await owner.execute(args, { agentTarget, machineId: 'machine-a', directory: '/repo' }); }
      catch (error) { return normalizeWorkflowActionThrownError(error); }
    } });
    const context = { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default', defaultSessionId: 'origin-1',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } as const;
    await expect(executor.execute('workflow.run.start', { runId,
      source: { kind: 'catalog', workflow: 'builtin:plan-with-a-panel' },
      inputs: { request: 'Plan the change', machineId: 'Machine-other', directory: '/other' },
    }, context)).resolves.toMatchObject({ ok: false, errorCode: 'invalid_input' });
    expect(committed).toBeUndefined();
    const result = await executor.execute('workflow.run.start', { runId,
      source: { kind: 'catalog', workflow: 'builtin:plan-with-a-panel' },
      inputs: { request: 'Plan the change', ...(withEngines ? { engines: ['agent:happier.agent.codex/codex'] } : {}) },
      roleOverrides: [{ roleId: 'planner', engine: { agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'gpt-6.1-sol', effort: 'low' } }],
      onComplete: { kind: 'originating_session' },
    }, context);
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { admission: 'created' } });
    expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope),
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } }))
      .toMatchObject({ kind: 'available', content: {
        machineId: 'machine-a',
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct', originSessionId: 'origin-1' },
        inputs: { request: 'Plan the change' },
        materializedLeaves: expect.arrayContaining([
        expect.objectContaining({ blockId: 'synthesis', selection: expect.objectContaining({ agentTarget,
          modelSelection: expect.objectContaining({ ref: expect.objectContaining({ modelId: 'gpt-6.1-sol' }) }) }) }),
      ]) } });
  });

  it('admits a Wait run after the slower independent Account read, without serial round trips', async () => {
    vi.useFakeTimers();
    try {
      const encryptionDelayMs = 120;
      const accountIdDelayMs = 80;
      const owner = createWorkflowAccountRunActionOwner({
        ...ownerDeps({ execute: async operation => {
          if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
          if (operation.operation === 'admit') return { kind: 'created', run: runSnapshot().run };
          throw new Error('unexpected_storage_operation');
        } }),
        // Account HTTP reads and the clock are genuine boundaries. Validation,
        // materialization, key preparation and sealing remain real.
        resolveEncryption: () => new Promise(resolve => setTimeout(() => resolve({ kind: 'available',
          witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }), encryptionDelayMs)),
        resolveAccountId: () => new Promise(resolve => setTimeout(() => resolve('account-1'), accountIdDelayMs)),
        prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
          machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
        resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      });
      const startedAt = Date.now();
      let elapsedMs: number | undefined;
      const result = owner.execute({ actionId: 'workflow.run.start', input: { runId,
        source: { kind: 'inline', definition: { version: 1, blocks: [{ kind: 'wait', id: 'wait',
          document: { text: 'Choose', references: [], attachments: [] } }] } },
      }, context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
        externalActionTarget: { kind: 'machine', machineId: 'machine-a',
          project: { machineId: 'machine-a', directory: '/repo' } } },
      }).then(value => { elapsedMs = Date.now() - startedAt; return value; });
      await vi.advanceTimersByTimeAsync(encryptionDelayMs + accountIdDelayMs);
      await expect(result).resolves.toMatchObject({ admission: 'created', run: { id: runId } });
      expect(elapsedMs).toBe(Math.max(encryptionDelayMs, accountIdDelayMs));
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['encryption', 'account-id'] as const)('does not admit after the independent %s read fails', async failingRead => {
    const failure = new Error('account_read_unavailable');
    let admitted = false;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        admitted = true;
        throw new Error('must_not_write_after_failed_account_read');
      } }),
      resolveEncryption: async () => {
        if (failingRead === 'encryption') throw failure;
        return { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } };
      },
      resolveAccountId: async () => {
        if (failingRead === 'account-id') throw failure;
        return 'account-1';
      },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId,
      source: { kind: 'inline', definition: { version: 1, blocks: [{ kind: 'wait', id: 'wait',
        document: { text: 'Choose', references: [], attachments: [] } }] } },
    }, context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } },
    })).rejects.toBe(failure);
    expect(admitted).toBe(false);
  });

  it.each(['plain', 'e2ee'] as const)('lists admitted %s Runs and empty invocation content before the daemon seals their snapshot', async mode => {
    const snapshot = runSnapshot();
    const material = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
      material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } });
    const encryption: AvailableAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', material, witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: material.contentPublicKeyFingerprint } };
    const census = { ...snapshot.keyCensus, encryptionMode: mode, ownerAccountCurrentness: encryption.witness };
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'list') return {
        runs: [snapshot.run], acceptedEnvelopesByRunId: {}, keyCensusByRunId: { [runId]: census },
      };
      if (operation.operation === 'invocations.list') return { invocations: [], parentRevision: 0,
        keyCensus: census, progressEnvelopesByInvocationId: {} };
      throw new Error(`unexpected_storage_operation:${String(operation.operation)}`);
    } }), resolveEncryption: async () => encryption });
    const result = await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
    expect(result).toMatchObject({ runs: [{ id: runId, state: 'queued' }] });
    expect(result).not.toHaveProperty(`metadataByRunId.${runId}`);
    await expect(owner.execute({ actionId: 'workflow.run.invocations.list',
      input: { runId, includeContent: true }, context: {} }))
      .resolves.toEqual({ invocations: [], parentRevision: 0, invocationDetails: [] });
  });

  it.each(['history_not_readable', 'encryption_setup_required', 'waiting_for_keys'] as const)(
    'preserves %s through accepted detail, exact invocation, content list and result reads', async reason => {
      const snapshot = runSnapshot();
      const encryption = runFixtureEncryption({ type: 'legacy', secret: randomBytes(32) });
      snapshot.keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ ...snapshot.keyCensus,
        encryptionMode: 'e2ee', ownerAccountCurrentness: encryption.witness,
        dataEncryptionKey: reason === 'history_not_readable' ? null : retainedRunKeyFixture(encryption).encryptedDataKey,
        callerDataEncryptionKey: null,
      });
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') return snapshot;
        if (operation.operation === 'list') return { runs: [snapshot.run],
          acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
          keyCensusByRunId: { [runId]: snapshot.keyCensus } };
        if (operation.operation === 'invocations.list') return { invocations: [{ id: 'held', runId,
          sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0', contentRevision: '1',
          lifecycle: 'running', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }], parentRevision: 0,
          keyCensus: snapshot.keyCensus, progressEnvelopesByInvocationId: {} };
        if (operation.operation === 'wait') return { observation: 'terminal', run: { ...snapshot.run, state: 'succeeded' },
          resultEnvelope: 'unopened-result', keyCensus: snapshot.keyCensus };
        throw new Error(`unexpected_storage_operation:${String(operation.operation)}`);
      } }), resolveEncryption: async () => reason === 'encryption_setup_required'
        ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
        : encryption,
      });
      const reads = [
        owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} }),
        owner.execute({ actionId: 'workflow.run.invocations.get', input: { runId, invocationId: 'held' }, context: {} }),
        owner.execute({ actionId: 'workflow.run.invocations.list', input: { runId, includeContent: true }, context: {} }),
        owner.execute({ actionId: 'workflow.run.wait', input: { runId }, context: {} }),
      ];
      const failures = await Promise.all(reads.map(read => read.catch(normalizeWorkflowActionThrownError)));
      for (const failure of failures) {
        expect(failure).toMatchObject({ ok: false, errorCode: reason });
      }
      await expect(owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
        .resolves.toMatchObject({ runs: [{ id: runId }], metadataByRunId: { [runId]: { kind: 'unavailable', reason } } });
    },
  );

  it.each([
    { error: Object.assign(new Error('HTTP 500'), { response: { status: 500, data: { error: 'internal_server_error' } } }), code: 'storage_unavailable' },
    { error: Object.assign(new Error('HTTP 500'), { response: { status: 500, data: '<html>failure</html>' } }), code: 'storage_unavailable' },
    { error: Object.assign(new Error('connection reset'), { code: 'ECONNRESET' }), code: 'storage_unavailable' },
    { error: new Error('transport failed'), code: 'storage_unavailable' },
    { error: Object.assign(new Error('stale'), { code: 'currentness_conflict' }), code: 'currentness_conflict' },
    { error: Object.assign(new Error('forbidden'), { response: { status: 403, data: { error: 'run_access_denied' } } }), code: 'run_access_denied' },
  ])('distinguishes storage failure from typed currentness/access failure ($code)', async ({ error, code }) => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => { throw error; } }));
    const failures = await Promise.all([
      owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} }),
      owner.execute({ actionId: 'workflow.run.cancel', input: { runId, expectedRevision: 0 }, context: {} }),
    ].map(result => result.catch(normalizeWorkflowActionThrownError)));
    for (const failure of failures) {
      expect(failure).toMatchObject({ ok: false, errorCode: code });
    }
  });

  it('keeps malformed storage projections distinct from transport failures', async () => {
    const snapshot = runSnapshot();
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => ({ ...snapshot, run: { id: runId } }) }));
    await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} })
      .catch(normalizeWorkflowActionThrownError)).resolves.toMatchObject({ ok: false, errorCode: 'content_unavailable' });
  });

  it.each([
    Object.assign(new Error('cancelled'), { code: 'ERR_CANCELED' }),
    new DOMException('cancelled', 'AbortError'),
  ])('preserves native storage cancellation', async error => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => { throw error; } }));
    await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} })).rejects.toBe(error);
  });

  it.each(['root', 'nested'] as const)('hydrates exact transcript references in the lean batch using authored %s step numbering', async placement => {
    const snapshot = runSnapshot();
    if (placement === 'nested') {
      if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
      const parentDefinition = { ...definition, blocks: [
        { ...definition.blocks[0]!, id: 'prelude' },
        { kind: 'workflow' as const, id: 'nested', workflowRef: 'builtin:child', input: {} },
      ] };
      const nested = await materializeWorkflowAcceptedSnapshotV1({ definition: parentDefinition,
        context: acceptedSnapshotResult.snapshot,
        admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true,
          readWorkflowDefinition: async () => ({ sourceKey: 'builtin:child', definition }) } });
      if (!nested.ok) throw new Error(`snapshot_fixture_failed: ${nested.error.code}`);
      snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
        acceptedSnapshot: nested.snapshot,
      }));
    }
    const id = 'transcript-step';
    const index = { id, runId, sequence: '87', parentRecordId: null, memberOrdinal: '8', attempt: '0',
      contentRevision: '1', lifecycle: 'completed' as const,
      createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt };
    const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: id, sequence: index.sequence, parentRecordId: null, memberOrdinal: index.memberOrdinal, attempt: '0' },
      progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step',
        invocationPath: { blockId: definition.blocks[0]!.id,
          scope: placement === 'nested' ? [{ kind: 'workflow', blockId: 'nested' }] : [] }, attempt: '0', logicalInvocationRecordId: id },
    }));
    const rootIndex = { ...index, id: 'root', sequence: '0', memberOrdinal: '0', lifecycle: 'running' as const };
    const rootEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: rootIndex.id, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' },
      progress: { kind: 'happier.workflow-progress.v1', blockKind: 'root', invocationPath: { blockId: '$root', scope: [] },
        attempt: '0', logicalInvocationRecordId: 'root', resultProvenance: { [id]: { notificationCondition: 'suppressed' } } },
    }));
    const requests: unknown[] = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('transcript_must_not_read_detail_or_history');
      requests.push(operation.request);
      return { runs: [snapshot.run], acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus },
        rootProgressByRunId: { [runId]: { index: rootIndex, contentEnvelope: rootEnvelope } },
        invocationProgressByRunId: { [runId]: [{ index, contentEnvelope },
          { index: { ...index, id: 'unrequested' }, contentEnvelope },
          { index: { ...index, runId: 'foreign-run' }, contentEnvelope }] } };
    } }));
    const input = { runIds: [runId], invocationProvenance: [{ runId, invocationRecordIds: [id] }] };
    const result = await owner.execute({ actionId: 'workflow.run.list', input, context: {} });
    expect(result).toMatchObject({ invocationProvenance: [{ index, stepOrdinal: '1', notificationCondition: 'suppressed' }] });
    expect(result).toHaveProperty('invocationProvenance.length', 1);
    expect(requests).toEqual([input]);
  });

  it('gives another person\u2019s work only the Runs of its own Session, before anything is stopped or opened', async () => {
    const attempt = async (requester: 'owner' | 'guest', originSessionId: string | undefined, actionId: 'workflow.run.get' | 'workflow.run.cancel' | 'workflow.run.invocations.list',
      actionCaller: ActionExecutorContext['actionCaller'] = { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 }) => {
      const snapshot = runSnapshot();
      const operations: string[] = [];
      const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
        operations.push(operation.operation);
        if (operation.operation === 'get') return { ...snapshot, run: { ...snapshot.run, origin: { kind: 'direct', ...(originSessionId ? { originSessionId } : {}) } } };
        throw new Error('unexpected_storage_operation');
      } }), sessionRead: async ({ sessionIds, underSessionId }) => createSessionMembershipReadFixture(sessionIds, underSessionId === 'origin-1' ? ['origin-1', 'led'] : []) });
      const outcome = await owner.execute({ actionId, input: { runId }, context: { surface: 'agent', authority: 'account_automation', serverId: 'home', runtimeAccountId: 'account-1',
        defaultSessionId: 'origin-1', actionCaller, actionRequestAttributionV1: { requestRef: 'turn', requester: { serverId: 'home', accountId: requester === 'owner' ? 'account-1' : 'guest' },
          persona: { serverId: 'home', sessionId: 'origin-1' }, origin: null } } } as Parameters<typeof owner.execute>[0])
        .then(() => 'done', error => String(readActionFailureEnvelope(error)?.errorCode ?? error));
      return { refused: outcome === 'permission_denied', operations };
    };
    for (const actionId of ['workflow.run.get', 'workflow.run.cancel', 'workflow.run.invocations.list'] as const) {
      for (const own of ['origin-1', 'led']) expect((await attempt('guest', own, actionId)).refused, `${actionId} ${own}`).toBe(false);
      for (const foreign of ['private', undefined]) {
        expect(await attempt('guest', foreign, actionId), actionId).toEqual({ refused: true, operations: ['get'] });
        expect((await attempt('owner', foreign, actionId)).refused, actionId).toBe(false);
      }
    }
    // A Workflow the guest started reads its own Run, wherever that Run came from.
    expect((await attempt('guest', undefined, 'workflow.run.get', { kind: 'workflowRun', runId,
      authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'safe-yolo' } })).refused).toBe(false);
  });

  it('opens only parked waits in the existing Session Run page', async () => {
    const snapshot = runSnapshot();
    const originSessionId = 'origin-1';
    const sessionRun = { ...snapshot.run, state: 'running', origin: { kind: 'direct', originSessionId } };
    const activeId = 'active-wait';
    const index = { id: activeId, runId, sequence: '1', parentRecordId: null, memberOrdinal: '1',
      attempt: '0', contentRevision: '1', lifecycle: 'waiting_for_review' as const,
      createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt };
    const progress = { kind: 'happier.workflow-progress.v1' as const, blockKind: 'wait' as const,
      invocationPath: { blockId: 'approval', scope: [] }, attempt: '0', logicalInvocationRecordId: activeId,
      input: { document: { text: 'Can we merge this change?', references: [], attachments: [] }, input: [] },
      wait: { waitKind: 'Merge approval' } };
    const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: activeId, sequence: index.sequence, parentRecordId: null, memberOrdinal: index.memberOrdinal, attempt: '0' }, progress,
    }));
    const requests: unknown[] = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('Wait projection must stay in the Session Run page');
      requests.push(operation.request);
      return { runs: [sessionRun], acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus },
        invocationProgressByRunId: { [runId]: [
          { index, contentEnvelope },
          { index: { ...index, id: 'terminal', lifecycle: 'cancelled' }, contentEnvelope },
          { index: { ...index, runId: 'another-run' }, contentEnvelope },
        ] } };
    } }));
    const input = { originSessionId, includeActiveWaits: true } as const;
    await expect(owner.execute({ actionId: 'workflow.run.list', input, context: {} }))
      .resolves.toMatchObject({ activeWaits: [{ index, progress, parentRevision: snapshot.run.revision }] });
    expect(requests).toEqual([input]);
    await expect(owner.execute({ actionId: 'workflow.run.list', input: { originSessionId }, context: {} }))
      .resolves.not.toHaveProperty('activeWaits');
  });

  it('opens requested invocation content from the same paged storage response', async () => {
    const ids = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
    const rows = ids.map((id, ordinal) => {
      const index = { id, runId, sequence: String(ordinal), parentRecordId: null, memberOrdinal: String(ordinal),
        attempt: '0', contentRevision: '1', lifecycle: 'completed' as const,
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:01.000Z' };
      const progress = { kind: 'happier.workflow-progress.v1' as const, blockKind: 'step' as const,
        invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: id,
        result: { kind: 'value' as const, value: { output: `page-${ordinal}` } } };
      const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
          recordId: id, sequence: index.sequence, parentRecordId: null, memberOrdinal: index.memberOrdinal, attempt: '0' }, progress,
      }));
      return { index, progress, contentEnvelope };
    });
    const operations: string[] = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      operations.push(String(operation.operation));
      if (operation.operation !== 'invocations.list') throw new Error('Content list must not read individual details or accepted snapshots');
      const row = operation.cursor ? rows[1]! : rows[0]!;
      const known = operation.knownProgressRevisions as Record<string, string> | undefined;
      return { invocations: [row.index], parentRevision: 4, keyCensus: runSnapshot().keyCensus,
        ...(operation.cursor ? {} : { nextCursor: 'page-2' }),
        ...(operation.progressEnvelopes ? { progressEnvelopesByInvocationId:
          known?.[row.index.id] === row.index.contentRevision ? {} : { [row.index.id]: row.contentEnvelope } } : {}) };
    } }));
    for (const ordinal of [0, 1]) {
      const row = rows[ordinal]!;
      await expect(owner.execute({ actionId: 'workflow.run.invocations.list',
        input: { runId, includeContent: true, ...(ordinal === 1 ? { cursor: 'page-2' } : {}) }, context: {} }))
        .resolves.toEqual({ invocations: [row.index], parentRevision: 4,
          invocationDetails: [{ index: row.index, progress: row.progress, parentRevision: 4 }],
          ...(ordinal === 0 ? { nextCursor: 'page-2' } : {}) });
    }
    const retained = rows[0]!.index;
    await expect(owner.execute({ actionId: 'workflow.run.invocations.list',
      input: { runId, includeContent: true, knownProgressRevisions: { [retained.id]: retained.contentRevision } }, context: {} }))
      .resolves.toEqual({ invocations: [retained], parentRevision: 4, invocationDetails: [], nextCursor: 'page-2' });
    expect(operations).toEqual(['invocations.list', 'invocations.list', 'invocations.list']);
    await expect(owner.execute({ actionId: 'workflow.run.invocations.list', input: { runId }, context: {} }))
      .resolves.toEqual({ invocations: [rows[0]!.index], parentRevision: 4, nextCursor: 'page-2' });
  });

  it.each(['missing', 'malformed', 'rebound', 'mode_mismatch', 'foreign_run'] as const)('fails requested invocation content closed for %s envelopes', async failure => {
    const id = '22222222-2222-4222-8222-222222222222';
    const index = { id, runId, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0',
      contentRevision: '1', lifecycle: 'completed' as const,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:01.000Z' };
    const envelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: failure === 'rebound' ? '33333333-3333-4333-8333-333333333333' : id,
        sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' },
      progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step',
        invocationPath: { blockId: 'work', scope: [] }, attempt: '0',
        logicalInvocationRecordId: failure === 'rebound' ? '33333333-3333-4333-8333-333333333333' : id },
    }));
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'invocations.list') throw new Error('No per-row fallback');
      return { invocations: [{ ...index, ...(failure === 'foreign_run' ? { runId: '33333333-3333-4333-8333-333333333333' } : {}) }], parentRevision: 4, keyCensus: runSnapshot().keyCensus,
        progressEnvelopesByInvocationId: failure === 'missing' ? {} : {
          [id]: failure === 'malformed' ? 'invalid' : failure === 'mode_mismatch' ? JSON.stringify({ t: 'encrypted', c: 'invalid' }) : envelope,
        } };
    } }));
    await expect(owner.execute({ actionId: 'workflow.run.invocations.list', input: { runId, includeContent: true }, context: {} }))
      .rejects.toMatchObject({ code: 'content_unavailable' });
  });

  it('keeps opened invocation details within the stored page byte boundary', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    // The index duplicates in the opened projection. Maximal database decimal
    // fields and revision, short private content and the smallest owner binding
    // exercise the margin supplied by the existing serialized-envelope budget.
    const decimal = '9223372036854775807';
    const index = { id, runId, sequence: decimal, parentRecordId: null, memberOrdinal: decimal,
      attempt: decimal, contentRevision: decimal, lifecycle: 'waiting_for_capacity' as const,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:01.000Z' };
    const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'a', runId,
        recordId: id, sequence: decimal, parentRecordId: null, memberOrdinal: decimal, attempt: decimal },
      progress: { kind: 'happier.workflow-progress.v1', blockKind: 'root',
        invocationPath: { blockId: '$root', scope: [] }, attempt: decimal,
        logicalInvocationRecordId: id, previousAttemptRecordId: '33333333-3333-4333-8333-333333333333' },
    }));
    const page = { invocations: [index], parentRevision: Number.MAX_SAFE_INTEGER,
      keyCensus: { ...runSnapshot().keyCensus, ownerAccountId: 'a' },
      progressEnvelopesByInvocationId: { [id]: contentEnvelope } };
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'invocations.list') throw new Error('No per-row reads');
      return page;
    } }));
    const opened = await owner.execute({ actionId: 'workflow.run.invocations.list', input: { runId, includeContent: true }, context: {} });
    expect(opened).toMatchObject({ invocationDetails: [{ index }] });
    expect(measureExternalActionResultResponseEnvelopeUtf8BytesV1(opened))
      .toBeLessThanOrEqual(measureExternalActionResultResponseEnvelopeUtf8BytesV1(page));
  });

  it('admits the reviewed inline draft with authorized Artifact lineage and rejoins its frozen Team choice', async () => {
    const reviewed = validateWorkflowDefinition({ ...definition, blocks: ['Reviewed unsaved work'] }).normalizedDefinition!;
    const metadata = { title: 'Reviewed title' };
    let committed: ReturnType<typeof runSnapshot> | undefined;
    let admitted: Readonly<Record<string, unknown>> | undefined;
    let sourceAvailable = true;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (committed) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'admit') {
        admitted = operation;
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope),
          managedCreationId: 'managed-birth',
          run: { ...runSnapshot().run, sourceArtifactId: 'def-1', visibleTeamId: 'team-a' },
          keyCensus: { ...runSnapshot().keyCensus, visibleTeamId: 'team-a' } };
        return { kind: 'created', run: committed.run };
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } }), definitions: { get: async ({ definitionId }) => {
      expect(definitionId).toBe('def-1');
      if (!sourceAvailable) throw new Error('must_not_read_mutable_source_on_rejoin');
      return { definitionId, revision: { headerVersion: 2, bodyVersion: 2 }, definition, metadata: { title: 'Old saved content' },
        savedBy: { kind: 'person', accountId: 'colleague' } };
    } }, prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
      project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
    resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const managedCreation = { homeId: 'home-1', managedId: 'managed-birth', controller: { machineId: 'controller-1', installationId: 'installation-1' } };
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, metadata, managedCreation,
      source: { kind: 'inline', definition: reviewed, sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'created' });
    expect(admitted).toMatchObject({ sourceArtifactId: 'def-1', visibleTeamId: 'team-a', recipientKeyEnvelopes: [], managedCreation });
    const opened = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context });
    expect(opened).toMatchObject({ definition: reviewed, authoredDefinition: reviewed,
      acceptedContext: { metadata, source: { kind: 'inline', sourceArtifactId: 'def-1',
        sourceSavedBy: { kind: 'person', accountId: 'colleague' } } } });
    sourceAvailable = false;
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'existing' });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { ...input,
      managedCreation: { ...managedCreation, managedId: 'different-birth' } }, context }))
      .rejects.toMatchObject({ code: 'currentness_conflict' });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { ...input,
      source: { kind: 'inline', definition: reviewed, sourceArtifactId: 'different-source', visibleTeamId: 'team-a' } }, context }))
      .rejects.toMatchObject({ code: 'currentness_conflict' });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { ...input,
      source: { kind: 'inline', definition: reviewed, sourceArtifactId: 'def-1', visibleTeamId: 'team-b' } }, context }))
      .rejects.toMatchObject({ code: 'currentness_conflict' });
  });

  it('refuses an inaccessible inline Artifact binding before preparing a workspace or admitting a Run', async () => {
    const operations: unknown[] = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      operations.push(operation.operation);
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      throw new Error('must_not_admit_inaccessible_binding');
    } }), definitions: { get: async () => { throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' }); } },
      prepareWorkspace: async () => { throw new Error('must_not_prepare_inaccessible_binding'); },
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'inline', definition, sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context: { callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } }))
      .rejects.toMatchObject({ code: 'source_unavailable' });
    expect(operations).not.toContain('admit');
  });

  it('uses the same bound inline grant audience for E2EE census, keys and accepted content', async () => {
    const { encryption, census: accountCensus } = await currentE2eeRunAccountFixture();
    const census = { ...accountCensus, visibleTeamId: 'team-a' };
    const reviewed = validateWorkflowDefinition({ ...definition, blocks: ['Encrypted reviewed draft'] }).normalizedDefinition!;
    let admitted: Readonly<Record<string, unknown>> | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        expect(operation).toMatchObject({ prepareAdmission: { sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } });
        return { run: null, keyCensus: census };
      }
      if (operation.operation === 'admit') {
        admitted = operation;
        return { kind: 'created', run: { ...runSnapshot().run, sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } };
      }
      throw new Error('unexpected_storage_operation');
    } }), resolveEncryption: async () => encryption, randomBytes,
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
        project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'inline', definition: reviewed, sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } }),
      context: { callerPermissionMode: 'default', externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } } });
    expect(admitted).toMatchObject({ sourceArtifactId: 'def-1', visibleTeamId: 'team-a' });
    const envelopes = WorkflowRunRecipientKeyEnvelopesV1Schema.parse(admitted?.recipientKeyEnvelopes);
    const ownerEnvelope = envelopes.find(row => row.recipientAccountId === 'account-1')!.encryptedDataKey;
    const key = await resolveWorkflowRunDataKeyV1({ encryption,
      census: { ...census, dataEncryptionKey: ownerEnvelope, callerDataEncryptionKey: ownerEnvelope } });
    if (key.kind !== 'available' || key.encryption.runCrypto.mode !== 'e2ee') throw new Error('run_key_fixture_failed');
    expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'e2ee', runDataKey: key.encryption.runCrypto.runDataKey,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(String(admitted?.acceptedEnvelope)) })).toMatchObject({ kind: 'available', content: {
        source: { kind: 'inline', sourceArtifactId: 'def-1' }, authoredDefinition: reviewed,
      } });
  });
  /** Somebody the Home lists for a Run, without a key yet. */
  async function waitingMember() {
    const { binding, ...proof } = await createFirstAccountPqEnrollmentFromRecoverySecretV1({
      homeId: runFixtureHomeId, accountId: 'member', recoverySecret: randomBytes(32), randomBytes });
    return { recipientAccountId: 'member', contentKey: { status: 'unavailable' as const, reason: 'encryption_setup_required' as const },
      signedXWingRecipient: { ...proof, binding }, recipientEd25519Pk: binding.ed25519Pk, encryptedDataKey: null, recipientContentPublicKeyFingerprint: null,
      contentPublicKeyFingerprint: projectVerifiedOtherResourceRecipientV1(binding).bindingFingerprint };
  }

  it.each([
    ['named by the start', 'team-a', async () => false, true],
    ["known from the Workflow's own share", undefined, async (workflowId: string, teamId: string) => workflowId === 'def-1' && teamId === 'team-a', true],
    ['that nobody on this device chose', undefined, async () => false, false],
    ['whose share could not be read', undefined, async () => { throw new Error('home_unreachable'); }, false],
    ['on a device that cannot read shares', undefined, undefined, false],
    ['other than the one the start names', 'team-b', async () => true, false],
  ] as const)('starts an encrypted Run the Home shows to a Team %s', async (_name, named, isWorkflowSharedWithTeam, shared) => {
    const { encryption, census: accountCensus } = await currentE2eeRunAccountFixture();
    const census = { ...accountCensus, visibleTeamId: 'team-a', recipients: [await waitingMember()] };
    let admitted: Readonly<Record<string, unknown>> | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return { run: null, keyCensus: census };
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      admitted = operation;
      return { kind: 'created', run: { ...runSnapshot().run, sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } };
    } }), resolveEncryption: async () => encryption, resolveSubjectServerId: async () => runFixtureHomeId, randomBytes,
      ...(isWorkflowSharedWithTeam ? { isWorkflowSharedWithTeam } : {}),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
        project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, ...(named === undefined ? {} : { visibleTeamId: named }) } }),
      context: { callerPermissionMode: 'default', externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } } })).resolves.toMatchObject({ admission: 'created' });
    const envelopes = WorkflowRunRecipientKeyEnvelopesV1Schema.parse(admitted?.recipientKeyEnvelopes);
    expect(envelopes.map(row => row.recipientAccountId)).toEqual(shared ? ['account-1', 'member'] : ['account-1']);
    const key = await resolveWorkflowRunDataKeyV1({ encryption, census: { ...census,
      dataEncryptionKey: envelopes[0]!.encryptedDataKey, callerDataEncryptionKey: envelopes[0]!.encryptedDataKey } });
    if (key.kind !== 'available') throw new Error('run_key_fixture_failed');
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ ...key.encryption.runCrypto,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(String(admitted?.acceptedEnvelope)) });
    expect(opened.kind === 'available' && opened.content.visibleTeamId).toBe(shared ? 'team-a' : undefined);
  });

  it("keeps the source Run's Team when somebody runs again from a step with the saved version", async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const { snapshot } = acceptedSnapshotResult;
    const { encryption, census: accountCensus } = await currentE2eeRunAccountFixture();
    const source = await prepareWorkflowRunDataKeyV1({ accountId: 'account-1', encryption, census: accountCensus, randomBytes });
    const sourceKey = source.recipientKeyEnvelopes[0]!.encryptedDataKey;
    const sourceCensus = { ...accountCensus, visibleTeamId: 'team-a', ownerWriteRecipient: undefined,
      dataEncryptionKey: sourceKey, callerDataEncryptionKey: sourceKey };
    const { acceptedEnvelope } = sealWorkflowRunAcceptedEnvelopesV1({ ...source.runCrypto, randomBytes, accountId: 'account-1', runId,
      acceptedSnapshot: { ...snapshot, visibleTeamId: 'team-a' } });
    const root = storedRootInvocation(runSnapshot());
    const fromOccurrencePath = { scope: [], blockId: snapshot.authoredDefinition.blocks[0]!.id };
    const attempt = WorkflowRunInvocationIndexV1Schema.parse({ ...root.index, id: 'work-attempt', parentRecordId: root.index.id,
      sequence: '1', lifecycle: 'failed' });
    const rows = [root, { index: attempt, progress: WorkflowProgressEnvelopeV1Schema.parse({ ...root.progress, blockKind: 'step',
      invocationPath: fromOccurrencePath, logicalInvocationRecordId: attempt.id }) }].map(({ index, progress }) => ({ index,
      contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ ...source.runCrypto, randomBytes, progress,
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: index.id, sequence: index.sequence,
          parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt } })) }));
    const nextRunId = '99999999-9999-4999-8999-999999999999';
    const targetRevision = { headerVersion: 2, bodyVersion: 2 };
    let admitted: Readonly<Record<string, unknown>> | undefined;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (operation.runId === runId) return { ...runSnapshot(), acceptedEnvelope, keyCensus: sourceCensus,
          run: { ...runSnapshot().run, state: 'failed', sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } };
        return { run: null, keyCensus: { ...accountCensus, runId: nextRunId, visibleTeamId: 'team-a', recipients: [await waitingMember()] } };
      }
      if (operation.operation === 'invocations.list') return { invocations: rows.map(row => row.index), parentRevision: 0, keyCensus: sourceCensus,
        progressEnvelopesByInvocationId: Object.fromEntries(rows.map(row => [row.index.id, row.contentEnvelope])) };
      if (operation.operation === 'invocations.get') return { keyCensus: sourceCensus,
        invocation: { ...rows.find(row => row.index.id === operation.invocationId)!, parentRevision: 0 } };
      if (operation.operation !== 'admit') throw new Error(`unexpected_storage_operation:${operation.operation}`);
      admitted = operation;
      return { kind: 'created', run: { ...runSnapshot().run, id: nextRunId, sourceArtifactId: 'def-1', visibleTeamId: 'team-a' } };
    } }), resolveEncryption: async () => encryption, resolveSubjectServerId: async () => runFixtureHomeId, randomBytes,
      definitions: { get: async () => ({ definitionId: 'def-1', revision: targetRevision, definition, metadata: { title: 'Work' } }) },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: snapshot.workspaceTarget }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId: nextRunId,
      source: { kind: 'inline', sourceArtifactId: 'def-1', definition, replay: { runId, intent: 'from_occurrence', fromOccurrencePath,
        sourceAttemptId: attempt.id, targetRevision } } }),
      context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default', externalActionTarget: { kind: 'machine',
        machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } })).resolves.toMatchObject({ admission: 'created' });
    expect(WorkflowRunRecipientKeyEnvelopesV1Schema.parse(admitted?.recipientKeyEnvelopes).map(row => row.recipientAccountId))
      .toEqual(['account-1', 'member']);
  });

  it.each([
    ['the Team its start chose', 'team-a', 'team-a', true],
    ['another Team', 'team-a', 'team-b', false],
    ['a Team, while an earlier Run names none', undefined, 'team-a', false],
  ] as const)("gives a Run's key to a later member when the Home names %s", async (_name, sealedTeamId, visibleTeamId, delivered) => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const { encryption, census: accountCensus } = await currentE2eeRunAccountFixture();
    const prepared = await prepareWorkflowRunDataKeyV1({ accountId: 'account-1', encryption, census: accountCensus, randomBytes });
    const ownKey = prepared.recipientKeyEnvelopes[0]!.encryptedDataKey;
    const member = await waitingMember();
    const { acceptedEnvelope, displayEnvelope } = sealWorkflowRunAcceptedEnvelopesV1({ ...prepared.runCrypto, randomBytes, accountId: 'account-1', runId,
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, ...(sealedTeamId ? { visibleTeamId: sealedTeamId } : {}) } });
    const { index, progress } = storedRootInvocation(runSnapshot());
    const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ ...prepared.runCrypto, randomBytes,
      binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: index.id, sequence: '0', parentRecordId: null,
        memberOrdinal: '0', attempt: '0' }, progress }));
    const operations: string[] = [], sent: string[] = [];
    let waiting = true;
    const census = () => WorkflowRunRecipientCensusResponseV1Schema.parse({ ...accountCensus, visibleTeamId, ownerWriteRecipient: undefined,
      dataEncryptionKey: ownKey, callerDataEncryptionKey: ownKey, recipients: waiting ? [member] : [] });
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      operations.push(operation.operation);
      const run = { ...runSnapshot().run, visibleTeamId };
      if (operation.operation === 'get') return { ...runSnapshot(), run, acceptedEnvelope, keyCensus: census() };
      if (operation.operation === 'list') return { runs: [run], keyCensusByRunId: { [runId]: census() },
        acceptedEnvelopesByRunId: {}, displayEnvelopesByRunId: { [runId]: displayEnvelope } };
      if (operation.operation === 'invocations.list') return { invocations: [index], parentRevision: 0, keyCensus: census(),
        progressEnvelopesByInvocationId: { [index.id]: contentEnvelope } };
      if (operation.operation === 'run-key.census') return census();
      if (operation.operation === 'run-key.commit') {
        sent.push(...operation.recipientKeyEnvelopes.map(row => row.recipientAccountId));
        return { appliedRecipientAccountIds: ['member'], skippedRecipientAccountIds: [] };
      }
      throw new Error(`unexpected_storage_operation:${operation.operation}`);
    } }), resolveEncryption: async () => encryption, resolveSubjectServerId: async () => runFixtureHomeId, randomBytes });
    for (const [actionId, input, reads] of [['workflow.run.get', { runId }, 1], ['workflow.run.list', {}, 0], ['workflow.run.invocations.list', { runId, includeContent: true }, 1]] as const) {
      operations.length = 0; sent.length = 0; waiting = true;
      await owner.execute({ actionId, input, context: {} });
      expect.soft(sent, actionId).toEqual(delivered ? ['member'] : []);
      expect.soft(operations.filter(operation => operation === 'get').length, actionId).toBe(reads);
      if (actionId !== 'workflow.run.invocations.list') continue;
      // The Run is only read for its Team when somebody waits.
      operations.length = 0; waiting = false;
      await owner.execute({ actionId, input, context: {} });
      expect.soft(operations).toEqual(['invocations.list']);
    }
  });

  it('refuses invalid typed Workflow input before workspace preparation or Run admission', async () => {
    const inputType = { pluginId: 'com.acme.inputs', localId: 'repository' };
    const prepareWorkspace = vi.fn(async () => ({ ok: true as const, workspaceTarget: {
      project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }));
    const operations: string[] = [];
    const deps = { ...ownerDeps({ execute: async operation => {
      operations.push(String(operation.operation));
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation === 'admit') return { kind: 'created', run: runSnapshot().run };
      return { invocations: [] };
    } }), prepareWorkspace,
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      inputTypeDeps: { resolveInputType: async () => ({ identity: inputType, occurrenceId: 'current', definition: {
        id: inputType.localId, title: 'Repository', semantic: 'repository', valueSchema: { type: 'object' as const,
          properties: { repositoryId: { type: 'string' as const } }, required: ['repositoryId'], additionalProperties: false },
      } }) },
    };
    const owner = createWorkflowAccountRunActionOwner(deps);
    await expect(owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'inline', definition: { ...definition, inputs: [{ name: 'repository', valueType: 'json', required: true, inputType }] } },
      inputs: { repository: { repositoryId: 42 } },
    }), context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default', externalActionTarget: { kind: 'machine', machineId: 'machine-a',
      project: { machineId: 'machine-a', directory: '/repo' } } } })).rejects.toMatchObject({ code: 'input_type_value_invalid' });
    expect(prepareWorkspace).not.toHaveBeenCalled();
    expect(operations).not.toContain('admit');
  });
  it('admits host Session input without plugin discovery and rejects malformed values before Run admission', async () => {
    const operations: string[] = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      operations.push(String(operation.operation));
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation === 'admit') return { kind: 'created', run: runSnapshot().run };
      throw new Error('unexpected_storage_operation');
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: {
      project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        resolveSessionTarget: async () => ({ address: { serverId: 'home', sessionId: 'B' }, machineId: 'machine-a' }) } }),
      inputTypeDeps: { resolveInputType: async () => { throw new Error('Host input must not acquire a plugin identity'); } },
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'inline', definition: { ...definition, inputs: [{ name: 'session', valueType: 'json',
        required: true, inputType: { hostType: 'session' } }] } }, inputs: { session: { serverId: 'home', sessionId: 'B' } },
    });
    const checkedDefinition = validateWorkflowDefinition(input.source.kind === 'inline' ? input.source.definition : {});
    expect(checkedDefinition.valid, JSON.stringify(checkedDefinition.issues)).toBe(true);
    const context = { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'created' });
    operations.length = 0;
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { ...input, inputs: { session: { sessionId: 'B' } } }, context }))
      .rejects.toMatchObject({ code: 'input_type_value_invalid' });
    expect(operations).not.toContain('admit');
  });
  it('returns the frozen child definitions with authorized Run detail rather than resolving current library content', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const frozenChildren = { 'builtin:review': definition };
    const nestedDefinition = { ...definition, blocks: [{ kind: 'workflow' as const, id: 'nested', workflowRef: 'builtin:review', input: {} }] };
    const snapshot = { ...runSnapshot(), acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, definition: nestedDefinition, authoredDefinition: nestedDefinition, frozenChildren },
    })) };
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => snapshot }));
    const opened = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} });
    expect(opened).toMatchObject({ definition: nestedDefinition, acceptedContext: { frozenChildren } });
  });

  it.each([
    { conditions: ['terminal'] as const, observation: 'terminal', matchedCondition: 'terminal' },
    { conditions: ['attention'] as const, observation: 'needs_attention', matchedCondition: 'attention' },
  ])('waits through a pause for $matchedCondition on the existing feed', async ({ conditions, observation, matchedCondition }) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    try {
      let change: (() => void) | undefined;
      let paused = true;
      const reads: Readonly<Record<string, unknown>>[] = [];
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({
        execute: async operation => {
          reads.push(operation);
          const selected = operation.conditions as readonly string[] | undefined;
          return { observation: paused ? (!selected || selected.includes('paused') ? 'paused' : 'waiting') : observation,
            ...(!paused ? { matchedCondition } : {}),
            run: { ...runSnapshot().run, state: paused ? 'paused' : matchedCondition === 'terminal' ? 'succeeded' : 'waiting_for_review',
              attentionRequired: !paused && matchedCondition === 'attention' } };
        },
        observeChanges: (_runId, onChange) => { change = onChange; return { dispose() {} }; },
      }));
      const input = WorkflowRunWaitRequestV1Schema.parse({ runId, conditions });
      let settled = false;
      const pending = owner.execute({ actionId: 'workflow.run.wait', input, context: { signal: controller.signal } });
      const result = expect(pending).resolves.toMatchObject({ observation, matchedCondition });
      void pending.then(() => { settled = true; }, () => { settled = true; });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(settled).toBe(false);
      expect(reads).toHaveLength(1);
      expect(reads[0]).toMatchObject({ conditions });
      paused = false;
      change?.();
      await result;
      expect(reads).toHaveLength(2);
    } finally { controller.abort(); vi.useRealTimers(); }
  });

  it('requests suppressProgressOnly on workflow.run.wait when not streaming passive snapshots or checking target-conversation self-dependency', async () => {
    const observeOptions: Array<unknown> = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({
      execute: async () => ({
        observation: 'terminal',
        matchedCondition: 'terminal',
        run: { ...runSnapshot().run, state: 'succeeded', workflowCustodyState: 'settled' },
      }),
      observeChanges: (_runId, _onChange, _onError, options) => {
        observeOptions.push(options);
        return { dispose() {} };
      },
    }));
    await owner.execute({
      actionId: 'workflow.run.wait',
      input: WorkflowRunWaitRequestV1Schema.parse({ runId }),
      context: {},
    });
    expect(observeOptions).toEqual([{ suppressProgressOnly: true }]);

    observeOptions.length = 0;
    const passiveAbort = new AbortController();
    await expect(owner.execute({
      actionId: 'workflow.run.wait',
      input: WorkflowRunWaitRequestV1Schema.parse({ runId, timeoutSeconds: 1 }),
      context: { signal: passiveAbort.signal, onWaitSnapshot: async () => { passiveAbort.abort(new Error('done')); } },
    })).rejects.toThrow('done');
    expect(observeOptions).toEqual([undefined]);
  });

  it('returns typed unmatched terminal evidence for an attention-only wait', async () => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => ({
      observation: 'not_matched_terminal', run: { ...runSnapshot().run, state: 'cancelled', attentionRequired: false },
    }) }));
    await expect(owner.execute({ actionId: 'workflow.run.wait',
      input: WorkflowRunWaitRequestV1Schema.parse({ runId, conditions: ['attention'] }), context: {} }))
      .resolves.toMatchObject({ observation: 'not_matched_terminal', run: { state: 'cancelled' } });
  });

  it.each(['failed', 'interrupted'] as const)('uses the authoritative %s automatic check state without reopening failed-child progress', async state => {
    const snapshot = runSnapshot();
    const observedRun = { ...snapshot.run, state };
    const root = storedRootInvocation(snapshot);
    const progress = WorkflowProgressEnvelopeV1Schema.parse({
      ...root.progress,
      stepProgress: {
        completed: 0, total: 1,
        destinations: [{ sourceKey: '$root', blockId: 'check', sessionIds: [],
          observation: { recordId: '77777777-7777-4777-8777-777777777777', sequence: '1', attempt: '0',
            contentRevision: '0', lifecycle: 'failed' as const, blockKind: 'action' as const } }],
      },
    });
    const rootProgress = { index: root.index, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(
      sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain', binding: {
        v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: root.index.id, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0',
      }, progress })) };
    let privateProgressReads = 0;
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'wait') return { observation: state === 'failed' ? 'terminal' : 'waiting', run: observedRun };
      if (operation.operation === 'get') {
        privateProgressReads += 1;
        return { ...snapshot, run: observedRun, rootProgress };
      }
      throw new Error(`unexpected_storage_operation:${operation.operation}`);
    } }));
    await expect(owner.waitAutomaticCheck({
      run: { automationId: 'automation', triggerId: 'check', triggerRevision: 3, ownerAccountId: 'account-1',
        workflowId: 'workflow', workflowRevision: 7, actionIds: ['session.title.set'], phase: 'before', mode: 'wait',
        onFailure: 'ask', runId },
      context: { surface: 'agent', authority: 'present_user' },
    })).resolves.toMatchObject({ state });
    expect(privateProgressReads).toBe(0);
  });

  it('cancels an admitted queued automatic check before its content custody is available', async () => {
    let run = { ...runSnapshot().run, state: 'queued', revision: 4 };
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') throw Object.assign(new Error('custody_pending'), { code: 'custody_pending' });
      if (operation.operation === 'cancel' && typeof operation.expectedRevision === 'number'
        && operation.expectedRevision <= run.revision) {
        run = { ...run, state: 'cancelled', revision: run.revision + 1 };
        return { run, intent: 'cancelled' };
      }
      throw new Error(`unexpected_storage_operation:${operation.operation}`);
    } }));
    await owner.cancelAutomaticCheck({
      run: { automationId: 'automation', triggerId: 'check', triggerRevision: 3, ownerAccountId: 'account-1',
        workflowId: 'workflow', workflowRevision: 7, actionIds: ['session.title.set'], phase: 'before', mode: 'wait',
        onFailure: 'ask', runId },
      context: { surface: 'agent', authority: 'present_user',
        externalActionTarget: { kind: 'machine', machineId: 'parent-action-machine' } },
    });
    expect(run).toMatchObject({ state: 'cancelled', revision: 5 });
  });

  it('keeps an interrupted automatic check unavailable without failed-child evidence', async () => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      const snapshot = runSnapshot();
      const run = { ...snapshot.run, state: 'interrupted' as const };
      if (operation.operation === 'wait') return { observation: 'terminal', run };
      if (operation.operation === 'get') return { ...snapshot, run };
      throw new Error(`unexpected_storage_operation:${operation.operation}`);
    } }));
    await expect(owner.waitAutomaticCheck({
      run: { automationId: 'automation', triggerId: 'check', triggerRevision: 3, ownerAccountId: 'account-1',
        workflowId: 'workflow', workflowRevision: 7, actionIds: ['session.title.set'], phase: 'before', mode: 'wait',
        onFailure: 'ask', runId },
      context: { surface: 'agent', authority: 'present_user' },
    })).resolves.toMatchObject({ state: 'interrupted' });
  });

  it('streams ordered summary snapshots, catches up reconnects, and cancels only the observer without idle reads', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    try {
      let change: (() => void) | undefined;
      let current = { ...runSnapshot().run, attentionRequired: false };
      let reads = 0;
      let disposed = false;
      const snapshots: unknown[] = [];
      let release: (() => void) | undefined;
      const firstDelivery = new Promise<void>(resolve => { release = resolve; });
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({
        execute: async () => { reads += 1; return { observation: current.state === 'succeeded' ? 'terminal' : 'waiting', run: current }; },
        observeChanges: (_runId, onChange) => { change = onChange; return { dispose: () => { disposed = true; } }; },
      }));
      const pending = owner.execute({ actionId: 'workflow.run.wait', input: { runId }, context: {
        signal: controller.signal,
        onWaitSnapshot: async snapshot => { snapshots.push(snapshot); if (snapshots.length === 1) await firstDelivery; },
      } });
      const cancelled = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(snapshots).toEqual([{ run: current }]);
      expect(reads).toBe(1);
      // A change during output backpressure must be delivered after the first snapshot.
      current = { ...current, state: 'running', revision: 1 };
      change?.();
      release?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(snapshots).toHaveLength(2);
      expect(snapshots[1]).toMatchObject({ run: { state: 'running', revision: 1 } });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reads).toBe(2);
      // Invocation-only attention must publish even at the same parent revision.
      current = { ...current, attentionRequired: true, invocationAttentionRequired: true };
      change?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(snapshots[2]).toMatchObject({ run: { state: 'running', revision: 1, attentionRequired: true } });
      // Reconnect invalidates once and catches up the current terminal projection.
      current = { ...current, state: 'succeeded', revision: 2, attentionRequired: false, invocationAttentionRequired: false };
      change?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(snapshots[3]).toMatchObject({ run: { state: 'succeeded', revision: 2 } });
      expect(disposed).toBe(false);
      // An unchanged invalidation may read, but must not duplicate output.
      change?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(snapshots).toHaveLength(4);
      controller.abort();
      await cancelled;
      expect(disposed).toBe(true);
      const finalReads = reads;
      change?.();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reads).toBe(finalReads);
      expect(current.state).toBe('succeeded');
    } finally { controller.abort(); vi.useRealTimers(); }
  });
  it.each(['cancel', 'timeout', 'feed_error'] as const)('releases a passive observer on %s even while its snapshot sink is backpressured', async (stop) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let release: (() => void) | undefined;
    try {
      let disposed = false;
      let delivered = false;
      let onError: ((error: unknown) => void) | undefined;
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({
        execute: async () => ({ observation: 'waiting', run: runSnapshot().run }),
        observeChanges: (_runId, _onChange, fail) => { onError = fail; return { dispose: () => { disposed = true; } }; },
      }));
      const pending = owner.execute({ actionId: 'workflow.run.wait', input: { runId, ...(stop === 'timeout' ? { timeoutSeconds: 1 } : {}) }, context: {
        signal: controller.signal,
        onWaitSnapshot: () => { delivered = true; return new Promise<void>(resolve => { release = resolve; }); },
      } });
      void pending.catch(() => {});
      await vi.advanceTimersByTimeAsync(0);
      expect(delivered).toBe(true);
      if (stop === 'cancel') controller.abort();
      if (stop === 'feed_error') onError?.(Object.assign(new Error('observer_disconnected'), { code: 'observer_disconnected' }));
      await vi.advanceTimersByTimeAsync(stop === 'timeout' ? 1000 : 0);
      expect(disposed).toBe(true);
      if (stop === 'cancel') await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      else if (stop === 'timeout') await expect(pending).resolves.toMatchObject({ observation: 'timeout', run: { state: 'queued' } });
      else await expect(pending).rejects.toMatchObject({ code: 'observer_disconnected' });
    } finally { controller.abort(); release?.(); vi.useRealTimers(); }
  });
  it.each(['ui', 'agent'] as const)('freezes a version-pinned plugin workflow for %s and rejoins it after the plugin changes or disappears', async (surface) => {
    const workflow = 'plugin:com.acme.workflows/review';
    let plugin = { workflow, pluginId: 'com.acme.workflows', version: '1.2.3', title: 'Plugin review', definition };
    let available = true;
    let committed: ReturnType<typeof runSnapshot> | undefined;
    let writes = 0;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (committed) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'admit') {
        writes += 1;
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } }), readPluginWorkflows: () => available ? [plugin] : [],
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveAgentStartContext: async () => ({ caller: {
        kind: 'session', sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: {
          agentTarget: definition.defaults!.agentTarget!, permissionMode: 'default' } },
        roles: {}, callerPermissionCeiling: 'default', ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'catalog', workflow, pluginVersion: '1.2.3' } });
    const context = { surface, authority: surface === 'ui' ? 'present_user' as const : 'account_automation' as const, callerPermissionMode: 'default',
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
      ...(surface === 'agent' ? { actionCaller: { kind: 'session' as const, sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 }, defaultSessionId: 'caller-session' } : {}),
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start',
      input: { ...input, source: { kind: 'catalog', workflow, pluginVersion: '0.9.0' } }, context }))
      .rejects.toMatchObject({ code: 'currentness_conflict' });
    expect(writes).toBe(0);
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'created' });
    plugin = { ...plugin, version: '2.0.0', definition: validateWorkflowDefinition({ blocks: ['Different instructions'] }).normalizedDefinition! };
    available = false;
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'existing' });
    const opened = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context });
    expect(opened).toMatchObject({ definition, acceptedContext: { source: { kind: 'catalog', ref: workflow, version: '1.2.3' } } });
    expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope),
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
    })).toMatchObject({ kind: 'available', content: { definition, source: { kind: 'catalog', ref: workflow, version: '1.2.3' } } });
    expect(writes).toBe(1);
  });
  it('waits on Account changes without periodic reads and catches up a missed change on reconnect', async () => {
    vi.useFakeTimers();
    try {
      let invalidate: (() => void) | undefined;
      let observation = 'waiting';
      let reads = 0;
      let disposed = false;
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({
        execute: async () => { reads += 1; return { observation, ...(observation === 'paused' ? { matchedCondition: 'paused' } : {}), run: runSnapshot().run }; },
        observeChanges: (_runId: string, onChange: () => void) => {
          invalidate = onChange;
          return { dispose: () => { disposed = true; } };
        },
      }));
      const pending = owner.execute({ actionId: 'workflow.run.wait', input: { runId }, context: {} });
      // Attach immediately: the incumbent owner fails on the new nonterminal storage observation.
      const result = expect(pending).resolves.toMatchObject({ observation: 'paused' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reads).toBe(1);
      // A reconnect invalidation rereads current facts, including a change missed offline.
      observation = 'paused';
      invalidate?.();
      await result;
      expect(reads).toBe(2);
      expect(disposed).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it.each([2, 2_147_484])('expires observationally at the caller deadline (%s seconds) without changing or polling the Run', async (timeoutSeconds) => {
    vi.useFakeTimers();
    try {
      const operations: unknown[] = [];
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({
        execute: async (operation) => { operations.push(operation.operation); return { observation: 'waiting', run: runSnapshot().run }; },
        observeChanges: () => ({ dispose() {} }),
      }));
      const pending = owner.execute({ actionId: 'workflow.run.wait', input: { runId, timeoutSeconds }, context: {} });
      const result = expect(pending).resolves.toMatchObject({ observation: 'timeout', run: { state: 'queued' } });
      await vi.advanceTimersByTimeAsync(timeoutSeconds * 1_000 - 1);
      expect(operations).toEqual(['wait']);
      await vi.advanceTimersByTimeAsync(1);
      await result;
      // One final current observation at the deadline; no cancel/pause/transition write.
      expect(operations).toEqual(['wait', 'wait']);
    } finally { vi.useRealTimers(); }
  });

  it('refuses a Test step container or failure handler before admitting a Run', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const { workspaceTarget } = acceptedSnapshotResult.snapshot;
    const leaf = (id: string) => ({ kind: 'step', id, document: { text: id, references: [], attachments: [] },
      input: [], result: { kind: 'text' } });
    const draft = { ...definition, blocks: [{ kind: 'group', id: 'group', body: [leaf('work')] }],
      onRunFailure: [{ kind: 'group', id: 'failure', body: [leaf('notify')] }] };
    const admitted: string[] = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation === 'admit') {
        admitted.push(operation.runId);
        return { kind: 'created', run: { ...runSnapshot().run, id: operation.runId } };
      }
      throw new Error('unexpected_storage_operation');
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    const testStep = (blockId: string) => owner.execute({ actionId: 'workflow.run.start', context,
      input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: draft,
        testStep: { fromOccurrencePath: { blockId, scope: [] } } } }),
    });
    await expect(testStep('work')).resolves.toMatchObject({ admission: 'created' });
    await expect(testStep('group')).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(testStep('notify')).rejects.toMatchObject({ code: 'invalid_input' });
    expect(admitted).toEqual([runId]);
  });

  it.each(['inline', 'saved', 'catalog', 'plugin', 'automation'] as const)('repeats through inline start from the authenticated snapshot and retains %s lineage', async kind => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const discussion = { discussion: { serverId: 'home', discussionId: 'discussion-1' }, messageId: 'question-1', throughSeq: 7 };
    const savedBy = { kind: 'person' as const, accountId: 'editor' };
    const source = kind === 'inline' ? { kind, sourceArtifactId: 'def-1' } : kind === 'catalog' || kind === 'plugin'
      ? { kind: 'catalog', ref: kind === 'plugin' ? 'plugin:com.acme.workflows/review' : 'builtin:child', version: kind === 'plugin' ? '1.2.3' : 7 }
      : { kind, ...(kind === 'automation' ? { automationId: 'automation-1' } : {}),
        definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, savedBy };
    const originalAccepted = WorkflowAcceptedSnapshotV1Schema.parse({ ...acceptedSnapshotResult.snapshot,
      source, origin: { ...acceptedSnapshotResult.snapshot.origin, discussion },
    });
    const original = { ...runSnapshot(), acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(
      sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: originalAccepted }),
    ) };
    if (kind === 'inline') original.keyCensus.visibleTeamId = 'team-a';
    const newRunId = '22222222-2222-4222-8222-222222222222';
    let committed: ReturnType<typeof runSnapshot> | undefined;
    let admittedSourceArtifactId: unknown;
    let admittedVisibleTeamId: unknown;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (operation.runId === runId) return original;
        if (committed) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'admit') {
        if (committed) throw Object.assign(new Error('already_admitted'), { code: 'currentness_conflict', status: 409 });
        admittedSourceArtifactId = operation.sourceArtifactId;
        admittedVisibleTeamId = operation.visibleTeamId;
        const visibleTeamId = typeof operation.visibleTeamId === 'string' ? operation.visibleTeamId : null;
        const sourceArtifactId = typeof operation.sourceArtifactId === 'string' ? operation.sourceArtifactId : null;
        committed = { ...runSnapshot(), run: { ...runSnapshot().run, id: newRunId, sourceArtifactId, visibleTeamId },
          keyCensus: { ...runSnapshot().keyCensus, runId: newRunId, visibleTeamId }, acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } }), definitions: { get: async () => { throw new Error('saved_definition_was_deleted'); } },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: originalAccepted.workspaceTarget }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveDiscussionOrigin: async () => discussion,
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId: newRunId, source: { kind: 'inline',
      definition: { blocks: ['This carrier must not replace the accepted graph'] },
      replay: { runId } } });
    const actionContext = { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default', serverId: 'home',
      approvalProfileId: 'profile:current-review',
      defaultSessionId: 'origin-1', externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context: actionContext }))
      .resolves.toMatchObject({ admission: 'created' });
    const opened = await owner.execute({ actionId: 'workflow.run.get', input: { runId: newRunId }, context: actionContext });
    expect(opened).toMatchObject({ definition: originalAccepted.definition,
      acceptedContext: { source: originalAccepted.source, materializedLeaves: originalAccepted.materializedLeaves } });
    if (!committed) throw new Error('replay_not_committed');
    const replayed = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: newRunId },
      envelope: parseWorkflowStoredContentEnvelopeV1(committed.acceptedEnvelope) });
    expect(replayed).toMatchObject({ kind: 'available', content: { origin: { discussion,
      actionPolicy: { approvalProfileId: 'profile:current-review' } } } });
    expect(admittedSourceArtifactId).toBe(kind === 'catalog' || kind === 'plugin' ? null : 'def-1');
    if (kind === 'inline') expect(admittedVisibleTeamId).toBe('team-a');
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context: actionContext }))
      .resolves.toMatchObject({ admission: 'existing' });
    if (replayed.kind !== 'available') throw new Error('replay_snapshot_unavailable');
    committed.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: newRunId },
      acceptedSnapshot: { ...replayed.content, workspaceTarget: { ...replayed.content.workspaceTarget,
        project: { ...replayed.content.workspaceTarget.project, directory: '/different-repository' } } },
    }));
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context: actionContext }))
      .rejects.toMatchObject({ code: 'currentness_conflict' });
  });
  it.each(([undefined, false, true] as const).flatMap(consent => (['plain', 'e2ee'] as const).map(mode => ({ consent, mode }))))(
    'carries fresh paid consent separately from retained options for direct Another round ($consent, $mode)', async ({ consent, mode }) => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const { encryption, census } = await currentRunAccountFixture(mode);
    const priorKey = await prepareWorkflowRunDataKeyV1({ accountId: 'account-1', encryption, census, randomBytes });
    const priorOwnerEnvelope = priorKey.recipientKeyEnvelopes.find(row => row.recipientAccountId === 'account-1')?.encryptedDataKey ?? null;
    const rounds = { ...definition, inputs: [
      { name: 'reviewInput', valueType: 'json' as const, required: false },
      { name: 'runPointer', valueType: 'json' as const, required: false },
      { name: 'previousRoundContext', valueType: 'json' as const, required: false },
    ] };
    const reviewInput = { scope: 'repository', instructions: 'Review.', profileId: 'paid-profile',
      profileSourceCustody: { kind: 'development', registeredRootId: 'paid-root' },
      acceptCharge: true, engines: { paid: { acceptCharge: true, effort: 'high' } }, reviewers: [
      { kind: 'engine', engineId: 'paid', options: { acceptCharge: true, effort: 'high' } },
      { kind: 'engine', engineId: 'free', profileId: 'free-profile',
        profileSourceCustody: { kind: 'development', registeredRootId: 'free-root' }, options: { effort: 'low' } },
    ] };
    const accepted = WorkflowAcceptedSnapshotV1Schema.parse({ ...acceptedSnapshotResult.snapshot,
      definition: rounds, authoredDefinition: rounds, inputs: { reviewInput, runPointer: { references: [runId, 'stable'] } }, metadata: { title: 'Code review · Repository' } });
    const original = { ...runSnapshot(), run: { ...runSnapshot().run, state: 'succeeded' },
      keyCensus: { ...census, dataEncryptionKey: priorOwnerEnvelope, callerDataEncryptionKey: priorOwnerEnvelope },
      acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        ...priorKey.runCrypto, randomBytes,
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: accepted,
      })) };
    let writes = 0;
    let admitted = '';
    let admittedKeys: unknown;
    const reads: string[] = [];
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        reads.push(operation.runId);
        if (operation.runId === runId) return original;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'invocations.list') { reads.push('invocations.list'); return { invocations: [] }; }
      if (operation.operation === 'run-key.census') return { ...census, runId: operation.runId };
      if (operation.operation === 'admit') {
        writes++; admitted = String(operation.acceptedEnvelope); admittedKeys = operation.recipientKeyEnvelopes;
        return { ...runSnapshot(), kind: 'created' };
      }
      throw new Error('unexpected_storage_operation');
    } }),
      resolveEncryption: async () => encryption, randomBytes,
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const request = { actionId: 'workflow.run.start' as const, input: WorkflowRunStartRequestV1Schema.parse({
      runId: '22222222-2222-4222-8222-222222222222', source: { kind: 'inline', definition: rounds,
        replay: { runId, intent: 'another_round', ...(consent === undefined ? {} : { costConsent: consent }) } },
    }), context: { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default', serverId: 'home',
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    await expect(owner.execute(request)).resolves.toMatchObject({ admission: 'created' });
    expect(writes).toBe(1);
    expect(reads).toEqual([runId]);
    const admittedOwnerEnvelope = WorkflowRunRecipientKeyEnvelopesV1Schema.parse(admittedKeys)
      .find(row => row.recipientAccountId === 'account-1')?.encryptedDataKey ?? null;
    const admittedKey = await resolveWorkflowRunDataKeyV1({ encryption,
      census: { ...census, dataEncryptionKey: admittedOwnerEnvelope, callerDataEncryptionKey: admittedOwnerEnvelope } });
    if (admittedKey.kind !== 'available') throw new Error('admitted_key_unavailable');
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ ...admittedKey.encryption.runCrypto,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: request.input.runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(admitted) });
    expect(opened).toMatchObject({ kind: 'available', content: { metadata: { title: 'Code review · Repository' }, inputs: { reviewInput,
      runPointer: { references: [request.input.runId, 'stable'] },
      previousRoundContext: { runId, costConsent: consent === true },
    } } });
  });
  it('reuses accepted placement for a Machine-only reviewer retry and carries the selected reviewers', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const rounds = { ...definition, inputs: [
      { name: 'reviewInput', valueType: 'json' as const, required: false },
      { name: 'previousRoundContext', valueType: 'json' as const, required: false },
    ], blocks: [{ kind: 'parallel' as const, id: 'step-1', name: 'Review the code', failurePolicy: 'collect_outcomes' as const,
      // A reviewer that can be asked again alone.
      branches: [{ id: 'branch-work', blocks: [{ ...definition.blocks[0]!, onlyWhen: { kind: 'exists' as const,
        value: { kind: 'input' as const, name: 'reviewInput' } } }] }] }] };
    const reviewInput = { scope: 'repository', instructions: 'Review.', profileId: 'paid-profile',
      profileSourceCustody: { kind: 'development', registeredRootId: 'paid-root' },
      acceptCharge: true, engines: { paid: { acceptCharge: true, effort: 'high' } }, reviewers: [
      { kind: 'engine', engineId: 'paid', options: { acceptCharge: true, effort: 'high' } },
      { kind: 'engine', engineId: 'free', profileId: 'free-profile',
        profileSourceCustody: { kind: 'development', registeredRootId: 'free-root' }, options: { effort: 'low' } },
    ] };
    const accepted = WorkflowAcceptedSnapshotV1Schema.parse({ ...acceptedSnapshotResult.snapshot,
      definition: rounds, authoredDefinition: rounds, inputs: { reviewInput } });
    const original = { ...runSnapshot(), run: { ...runSnapshot().run, state: 'succeeded' },
      acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: accepted,
      })) };
    let writes = 0;
    let admitted = '';
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (operation.runId === runId) return original;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation === 'admit') { writes++; admitted = String(operation.acceptedEnvelope); return { ...runSnapshot(), kind: 'created' }; }
      throw new Error('unexpected_storage_operation');
    } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const request = { actionId: 'workflow.run.start' as const, input: WorkflowRunStartRequestV1Schema.parse({
      runId: '22222222-2222-4222-8222-222222222222', source: { kind: 'inline', definition: rounds,
        replay: { runId, intent: 'another_round', reviewerIds: [definition.blocks[0]!.id] } },
    }), context: { surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default', serverId: 'home',
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a' } } };
    await expect(owner.execute({ ...request, context: { ...request.context,
      externalActionTarget: { kind: 'machine', machineId: 'other-machine' },
    } })).rejects.toMatchObject({ code: 'target_unavailable', details: { reason: 'target_binding_mismatch' } });
    expect(writes).toBe(0);
    await expect(owner.execute(request)).resolves.toMatchObject({ admission: 'created' });
    expect(writes).toBe(1);
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: request.input.runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(admitted) });
    expect(opened).toMatchObject({ kind: 'available', content: { workspaceTarget: accepted.workspaceTarget, inputs: { reviewInput,
      previousRoundContext: { costConsent: false, reviewerIds: [definition.blocks[0]!.id] },
    } } });
  });
  it.each(['succeeded', 'cancelled', 'interrupted'] as const)('starts Another round from a %s source with accepted inputs and durable outcomes, and rejoins the same new Run', async state => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const discussion = { discussion: { serverId: 'home', discussionId: 'discussion-1' }, messageId: 'question-1', throughSeq: 7 };
    const roundDefinition = { ...definition, inputs: [
      { name: 'question', valueType: 'string' as const, required: true },
      { name: 'participants', valueType: 'json' as const, required: true },
      { name: 'previousRoundContext', valueType: 'json' as const, required: false },
    ], blocks: definition.blocks.map(block => block.kind === 'step'
      ? { ...block, input: [{ kind: 'input' as const, name: 'previousRoundContext' }] } : block) };
    const originalAccepted = WorkflowAcceptedSnapshotV1Schema.parse({ ...acceptedSnapshotResult.snapshot,
      authoredDefinition: roundDefinition, definition: roundDefinition,
      origin: { ...acceptedSnapshotResult.snapshot.origin, discussion },
      inputs: { question: 'What should we do?', participants: ['original-session', 'original-model'] },
      authorization: { ...acceptedSnapshotResult.snapshot.authorization,
        principal: { kind: 'session', sessionId: 'retired-starter' } },
    });
    const original = { ...runSnapshot(), run: { ...runSnapshot().run, state },
      acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
        acceptedSnapshot: originalAccepted,
      })) };
    const nextId = '22222222-2222-4222-8222-222222222222';
    const root = storedRootInvocation(original);
    const rows = ['completed', 'failed'].map((lifecycle, ordinal) => {
      const id = ordinal === 0 ? '33333333-3333-4333-8333-333333333333' : '44444444-4444-4444-8444-444444444444';
      const index = { id, runId, sequence: String(ordinal + 1), parentRecordId: root.index.id, memberOrdinal: String(ordinal),
        attempt: '0', contentRevision: '1', lifecycle, createdAt: original.run.createdAt, updatedAt: original.run.updatedAt };
      const progress = { kind: 'happier.workflow-progress.v1' as const, blockKind: 'step' as const,
        invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: id,
        ...(ordinal === 0 ? { result: { answer: 'Previous answer', pass: false } } : { reason: { code: 'target_unavailable' } }) };
      return { index, progress, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: id,
          sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: '0' }, progress,
      })) };
    });
    let committed: ReturnType<typeof runSnapshot> | undefined;
    let writes = 0;
    let priorContext: 'available' | 'revoked' | 'misbound' = 'available';
    let targetAvailable = true;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (operation.runId === runId) return original;
        if (committed && operation.runId === nextId) return committed;
        throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      }
      if (operation.operation === 'invocations.list') {
        if (operation.runId !== runId) return { invocations: [] };
        if (priorContext === 'revoked') throw Object.assign(new Error('run_access_denied'), { code: 'run_access_denied' });
        const page = operation.cursor ? [rows[1]!] : [root, rows[0]!];
        return { invocations: page.map(row => row.index), parentRevision: 1, keyCensus: original.keyCensus,
          ...(operation.cursor ? {} : { nextCursor: 'second-page' }),
          progressEnvelopesByInvocationId: Object.fromEntries(page.map(row => [row.index.id, priorContext === 'misbound'
            ? rows.find(candidate => candidate !== row)!.contentEnvelope : row.contentEnvelope])) };
      }
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      if (committed) throw Object.assign(new Error('already_admitted'), { code: 'currentness_conflict', status: 409 });
      writes++;
      committed = { ...runSnapshot(), run: { ...runSnapshot().run, id: nextId },
        keyCensus: { ...runSnapshot().keyCensus, runId: nextId }, acceptedEnvelope: String(operation.acceptedEnvelope) };
      return { kind: 'created', run: committed.run };
    } }), resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => targetAvailable } }),
      resolveDiscussionOrigin: async () => discussion,
      // The current person can still read this historical Run. A new start is
      // admitted as that person, not under its retired original starter.
      isAcceptedAuthorizationCurrent: async ({ authorization }) => authorization.principal.kind === 'host',
    });
    const input = WorkflowRunStartRequestV1Schema.parse({ runId: nextId, source: { kind: 'inline',
      definition: { blocks: ['This carrier is not execution authority'] }, replay: { runId, intent: 'another_round' } } });
    const context = { surface: 'voice' as const, authority: 'present_user' as const, callerPermissionMode: 'default', serverId: 'home',
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'created' });
    const opened = await owner.execute({ actionId: 'workflow.run.get', input: { runId: nextId }, context });
    expect(opened).toMatchObject({ acceptedContext: { origin: { discussion }, inputs: {
      ...originalAccepted.inputs, previousRoundContext: { runId, state, outcomes: rows.map(({ index, progress }) => ({
        invocationRecordId: index.id, attempt: '0', blockId: 'work', lifecycle: index.lifecycle,
        ...(progress.result ? { result: progress.result } : { reason: progress.reason }),
      })) },
    }, materializedLeaves: originalAccepted.materializedLeaves } });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context })).resolves.toMatchObject({ admission: 'existing' });
    expect(writes).toBe(1);
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { ...input,
      inputs: { ...originalAccepted.inputs, participants: ['silently-substituted'] } }, context }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    const another = { ...input, runId: '55555555-5555-4555-8555-555555555555' };
    priorContext = 'revoked';
    await expect(owner.execute({ actionId: 'workflow.run.start', input: another, context }))
      .rejects.toMatchObject({ code: 'run_access_denied' });
    priorContext = 'misbound';
    await expect(owner.execute({ actionId: 'workflow.run.start', input: another, context }))
      .rejects.toMatchObject({ code: 'content_unavailable' });
    priorContext = 'available';
    targetAvailable = false;
    await expect(owner.execute({ actionId: 'workflow.run.start', input: another, context }))
      .rejects.toMatchObject({ code: 'target_unavailable' });
    expect(writes).toBe(1);
  });

  it.each([false, true])('refuses a replay under current Agent-start policy before admitting another Run (parent stamped: %s)', async stamped => {
    let writes = 0;
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get' && operation.runId === runId) return runSnapshot();
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      writes += 1;
      throw new Error('denied_replay_must_not_write');
    } }), resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: {
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.other', localId: 'other' } }, permissionMode: 'default' } },
        roles: {}, callerPermissionCeiling: 'default', ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({
      runId: '22222222-2222-4222-8222-222222222222', source: { kind: 'inline', definition, replay: { runId } },
    }), context: { surface: 'agent', authority: 'account_automation', callerPermissionMode: 'default',
      defaultSessionId: 'origin-1', actionCaller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
      ...(stamped ? { executionRunWorkflowRunId: 'parent-run', agentStartWorkDepth: 0,
        actionCaller: { kind: 'workflowRun' as const, runId: 'parent-run', authorization: {
          principal: { kind: 'host' as const }, admittedPermissionCeiling: 'default' as const } } } : {}),
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({ allowBackendTargetOverride: false }),
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } })).rejects.toMatchObject({ code: 'definition_exceeds_authority', details: { cause: {
      code: 'policy_denied_field', field: 'agentTarget' } } });
    expect(writes).toBe(0);
  });
  it('admits a portable workflow role through the same inline start producer', async () => {
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const portableDefinition = { version: 1 as const, inputs: [], defaults: { roleId: 'portable_builder' },
      blocks: definition.blocks,
      roles: [{ roleId: 'portable_builder', name: 'Portable Builder', instructions: roleInstructionsFromTextV1('Build carefully'),
        runsAs: { kind: 'session' as const }, engine: { agentTargetKey: 'happier.agent.test/test' } }],
    };
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (!committed) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        return committed;
      }
      if (operation.operation === 'admit') {
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } }), prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: portableDefinition } }),
      context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default', externalActionTarget: { kind: 'machine', machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } } } });
    const opened = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: { surface: 'ui', authority: 'present_user' } });
    expect(opened).toMatchObject({ acceptedContext: { materializedLeaves: [{ role: { name: 'Portable Builder' } }] } });
  });
  it('opens the accepted role overrides and per-step targets without re-resolving them', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const roleOverrides = [{ roleId: 'builder', runsAs: { kind: 'background_run' as const, intent: 'delegate' as const } }];
    const accepted = { ...acceptedSnapshotResult.snapshot, roleOverrides };
    const snapshot = { ...runSnapshot(), acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(
      sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: accepted }),
    ) };
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } }));
    const opened = await owner.execute({ actionId: 'workflow.run.get', input: { runId },
      context: { surface: 'ui', authority: 'present_user' } });
    expect(opened).toMatchObject({ acceptedContext: {
      roleOverrides, materializedLeaves: accepted.materializedLeaves,
    } });
  });
  it.each([
    { saved: 'the owner', savedBy: 'account-1', steps: undefined },
    { saved: 'another person', savedBy: 'guest', steps: { kind: 'own_machine' } },
    { saved: 'nobody we know', savedBy: null, steps: { kind: 'own_machine' } },
    { saved: 'the owner, as was the one inside it', savedBy: 'account-1', inside: 'account-1', steps: undefined },
    { saved: 'the owner, with one inside it by another person', savedBy: 'account-1', inside: 'guest', steps: { kind: 'own_machine' } },
    { saved: 'the owner, with a Project file inside it', savedBy: 'account-1', inside: null, steps: { kind: 'own_machine' } },
  ])('lets a guest start a Workflow whose steps go where its owner sent them, when it was saved by $saved', async ({ savedBy, inside, steps }) => {
    const author = (accountId: string | null) => accountId === null ? null : { kind: 'person' as const, accountId };
    let committed: ReturnType<typeof runSnapshot> | undefined;
    const base = ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (!committed) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        return committed;
      }
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
      committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
      return { kind: 'created', run: committed.run };
    } });
    const owner = createWorkflowAccountRunActionOwner({ ...base,
      definitions: { get: async input => ({ ...await base.definitions.get(input), savedBy: author(savedBy),
        ...(inside === undefined ? {} : { definition: { version: 1, inputs: [], defaults: {}, blocks: [
          { kind: 'workflow' as const, id: 'child', workflowRef: '22222222-2222-4222-8222-222222222222', input: {} }] } }) }) },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readWorkflowDefinition: async () => ({ definition, savedBy: author(inside ?? null) }) } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'default',
        ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    await owner.execute({ actionId: 'workflow.run.start', input: WorkflowRunStartRequestV1Schema.parse({ runId,
      source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 } } }),
      context: { surface: 'agent', authority: 'account_automation', callerPermissionMode: 'default', serverId: 'home',
        runtimeAccountId: 'account-1', defaultSessionId: 'origin-1', defaultSessionMachineId: 'machine-a',
        actionCaller: { kind: 'session', sessionId: 'origin-1', starterDepth: 0, turnDepth: 0 },
        actionRequestAttributionV1: { requestRef: 'message', requester: { serverId: 'home', accountId: 'guest' },
          persona: { serverId: 'home', sessionId: 'origin-1' }, origin: null },
        sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
    expect(opened.content.authorization.machineDriveReach).toEqual(steps);
  });
  it('retains an accepted Session principal without tying the Run to origin liveness', async () => {
    let committed: ReturnType<typeof runSnapshot> | undefined;
    let originExists = true;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') {
          if (!committed) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
          return committed;
        }
        if (operation.operation === 'invocations.list') return { invocations: [] };
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: {
        machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveAgentStartContext: async () => originExists ? { caller: {
        kind: 'session', sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: {
          agentTarget: definition.defaults!.agentTarget!, permissionMode: 'default' } },
        roles: {}, callerPermissionCeiling: 'default', ledSubtreeSessionIds: [], workDepthLimit: 4 } : null,
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId, source: { kind: 'inline',
      definition } },
      context: { surface: 'agent', authority: 'account_automation', callerPermissionMode: 'default',
        sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
        actionCaller: { kind: 'session', sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 }, defaultSessionId: 'caller-session',
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } },
    })).resolves.toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
    expect(opened.content.authorization).toMatchObject({ principal: { kind: 'session', sessionId: 'caller-session' } });
    originExists = false;
    await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId },
      context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'default' } }))
      .resolves.toMatchObject({ run: { id: runId } });
  });
  it.each(['agent', 'ui'] as const)('admits a Wait-only %s run without an Agent leaf and stamps its actual Run depth', async (surface) => {
    let writes = 0;
    let runDepth = 1;
    let envelope: unknown;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        envelope = operation.acceptedEnvelope;
        writes += 1;
        return { kind: 'created', run: runSnapshot().run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'originless', runId: 'calling-run', runDepth },
        baseline: { machineId: 'machine-a', directory: '/repo' },
        roles: {}, callerPermissionCeiling: 'safe-yolo', ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    const args = { actionId: 'workflow.run.start' as const, input: { runId, source: { kind: 'inline' as const, definition: {
      version: 1, blocks: [{ kind: 'wait', id: 'wait', document: { text: 'Choose', references: [], attachments: [] } }],
    } } }, context: { surface, ...(surface === 'ui' ? { authority: 'present_user' as const } : {}), callerPermissionMode: 'safe-yolo' as const,
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'created' });
    expect(writes).toBe(1);
    expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(envelope),
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } }))
      .toMatchObject({ kind: 'available', content: { workDepth: surface === 'agent' ? 2 : 0,
        materializedLeaves: [{ kind: 'wait' }] } });
    runDepth = 4;
    if (surface === 'agent') {
      await expect(owner.execute(args)).rejects.toMatchObject({ code: 'work_depth_exceeded' });
      expect(writes).toBe(1);
    } else await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'created' });
  });

  it('records boundary Resume without opening encrypted content or checking private authority', async () => {
    const calls: string[] = [];
    const resumed = { ...runSnapshot().run, state: 'queued' as const, revision: 4 };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        calls.push(String(operation.operation));
        if (operation.operation !== 'resume') throw new Error('key_free_resume_cannot_read_private_content');
        return { run: resumed, intent: 'resumed' };
      } }),
      resolveEncryption: async () => { throw new Error('encrypted_run_key_not_available'); },
      isAcceptedAuthorizationCurrent: async () => { throw new Error('worker_checks_private_authority'); },
    });
    await expect(owner.execute({ actionId: 'workflow.run.resume',
      input: { mode: 'boundary', runId, expectedRevision: 3 },
      context: { surface: 'ui', authority: 'present_user' } })).resolves.toEqual({ run: resumed, intent: 'resumed' });
    expect(calls).toEqual(['resume']);
  });

  it('preserves the typed Can-edit refusal from key-free boundary Resume', async () => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      if (operation.operation !== 'resume') throw new Error('key_free_resume_cannot_read_private_content');
      throw Object.assign(new Error('run_access_denied'), { response: { status: 403, data: { error: 'run_access_denied' } } });
    } }));
    await expect(owner.execute({ actionId: 'workflow.run.resume',
      input: { mode: 'boundary', runId, expectedRevision: 3 },
      context: { surface: 'ui', authority: 'present_user' } })).rejects.toMatchObject({ code: 'run_access_denied' });
  });

  it.each([
    { target: { kind: 'machine' as const, machineId: 'machine-a' }, allowed: true },
    { target: { kind: 'machine' as const, machineId: 'machine-b' }, allowed: false },
    { target: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } }, allowed: true },
    { target: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/other' } }, allowed: false },
  ])('enforces resource restrictions when resuming an approval-paused Run ($target)', async ({ target, allowed }) => {
    let resumed = false;
    const snapshot = runSnapshot();
    snapshot.run = { ...snapshot.run, state: 'paused', revision: 6,
      availability: { ...snapshot.run.availability, pause: false, resumeBoundary: true } };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get') return 'project' in target ? snapshot : { ...snapshot, acceptedEnvelope: 'unreadable' };
        if (operation.operation === 'resume') { resumed = true; return { run: { ...snapshot.run, state: 'queued' }, intent: 'resumed' }; }
        throw new Error('unexpected_storage_operation');
      } }),
      ...(!('project' in target) ? { resolveEncryption: async (): Promise<never> => { throw new Error('key_free_resume_must_not_resolve_keys'); } } : {}),
    });
    const result = owner.execute({ actionId: 'workflow.run.resume', input: { mode: 'boundary', runId, expectedRevision: 6 },
      context: { surface: 'ui', authority: 'present_user', externalActionTarget: target } });
    if (allowed) await expect(result).resolves.toMatchObject({ intent: 'resumed' });
    else await expect(result).rejects.toMatchObject({ code: 'target_unavailable' });
    expect(resumed).toBe(allowed);
  });

  it.each([
    Object.assign(new Error('run_access_denied'), { code: 'run_access_denied' }),
    Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' }),
    new Error('preferences_unavailable'),
  ])('preserves the originating report-policy read failure: %s', async (failure) => {
    const execute = vi.fn<WorkflowAccountRunActionDeps['storage']['execute']>(async () => {
      throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
    });
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveRunReportPolicy: async () => { throw failure; },
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId,
      source: { kind: 'inline', definition }, onComplete: { kind: 'originating_session' } },
      context: { surface: 'ui', authority: 'present_user', callerPermissionMode: 'safe-yolo', defaultSessionId: 'origin-1',
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } },
    })).rejects.toBe(failure);
    expect(execute.mock.calls.every(([operation]) => operation.operation === 'get')).toBe(true);
  });

  it.each([
    { surface: 'agent', authority: 'account_automation', originSessionId: 'origin-1', explicit: false, delivery: true },
    { surface: 'agent', authority: 'present_user', originSessionId: 'origin-1', explicit: false, delivery: false },
    { surface: 'ui', authority: 'present_user', originSessionId: 'origin-1', explicit: false, delivery: false },
    { surface: 'ui', authority: 'present_user', originSessionId: 'origin-1', explicit: true, delivery: true },
    { surface: 'agent', authority: 'account_automation', originSessionId: undefined, explicit: false, delivery: false },
    // A Workflow's step starts as an Agent too, but the Session's own Agent didn't ask for it.
    { surface: 'agent', authority: 'account_automation', originSessionId: 'origin-1', explicit: false, delivery: false, step: true },
    { surface: 'agent', authority: 'account_automation', originSessionId: 'origin-1', explicit: true, delivery: true, step: true },
  ] as const)('normalizes direct origin delivery once for $surface/$authority/$explicit/$originSessionId/step $step and rejoin', async (scenario) => {
    let committed: ReturnType<typeof runSnapshot> | undefined;
    let writes = 0;
    let deliveryRequest: unknown;
    const readReportPolicy = vi.fn(async () => ({ preset: 'quiet' as const }));
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') {
          if (!committed) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
          return committed;
        }
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        writes += 1;
        deliveryRequest = operation.resultDelivery;
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      } }),
      resolveRunReportPolicy: readReportPolicy,
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'originless', runId, runDepth: 0,
        ...(scenario.originSessionId ? { runOriginSessionId: scenario.originSessionId } : {}) },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } }, permissionMode: 'default' } },
        roles: {}, callerPermissionCeiling: 'safe-yolo', ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    const args = { actionId: 'workflow.run.start' as const,
      input: { runId, source: { kind: 'inline' as const, definition },
        ...(scenario.explicit ? { onComplete: { kind: 'originating_session' as const } } : {}) },
      context: { surface: scenario.surface, authority: scenario.authority, callerPermissionMode: 'safe-yolo',
        ...('step' in scenario ? { actionCaller: { kind: 'workflowRun' as const, runId: 'parent-run', authorization: {
          principal: { kind: 'host' as const }, admittedPermissionCeiling: 'safe-yolo' as const } } } : {}),
        ...(scenario.originSessionId ? { defaultSessionId: scenario.originSessionId } : {}),
        externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      envelope: parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
    // These requests have the canonical host caller even on the agent transport.
    expect(opened.content).toMatchObject({ startedBy: 'step' in scenario ? 'agent' : 'user' });
    const acceptedDelivery = 'resultDelivery' in opened.content ? opened.content.resultDelivery : undefined;
    expect(acceptedDelivery).toEqual(scenario.delivery
      ? { kind: 'originating_session', originSessionId: scenario.originSessionId, reportPolicy: { preset: 'quiet' } } : undefined);
    expect(deliveryRequest).toEqual(scenario.delivery ? { kind: 'originating_session' } : undefined);
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'existing' });
    expect(writes).toBe(1);
    expect(readReportPolicy).toHaveBeenCalledTimes(scenario.delivery ? 1 : 0);
  });

  it.each(['restore_action', 'retry_action', 'restore_parallel', 'restore_parallel_inherited', 'restore_denied', 'restore_cancelled', 'restore_unknown',
    'retry_rejoin_unavailable', 'restore_rejoin_unavailable', 'retry_rejoin_cancelled', 'restore_rejoin_cancelled'] as const)(
    'preserves non-Agent recovery outcomes and response-loss causes (%s)', async testCase => {
    const rejoinFailure = testCase.includes('_rejoin_');
    const restoreFailure = testCase === 'restore_denied' || testCase === 'restore_cancelled' || testCase === 'restore_unknown';
    const scenario = testCase.startsWith('retry_') ? 'retry_action' : testCase.startsWith('restore_parallel') ? 'restore_parallel' : 'restore_action';
    const inherited = testCase === 'restore_parallel_inherited';
    const failure = testCase.endsWith('_cancelled') ? Object.assign(new Error('cancelled'), { name: 'AbortError' })
      : testCase === 'restore_denied' ? Object.assign(new Error('run_access_denied'), { code: 'run_access_denied' })
      : testCase === 'restore_unknown' ? new Error('restore_observation_failed')
      : Object.assign(new Error('storage_unavailable'), { code: 'storage_unavailable' });
    const snapshot = runSnapshot();
    const accepted = await materializeWorkflowAcceptedSnapshotV1({
      definition: validateWorkflowDefinition({ version: 1, inputs: [], defaults: scenario === 'restore_parallel'
        ? { workspace: { kind: 'new_worktree', source: { kind: 'original' } } } : {},
        blocks: scenario === 'restore_parallel'
          ? [{ kind: 'action', id: 'boundary', actionId: 'machines.command.run', input: { command: { kind: 'literal', value: 'pwd' } } },
            { kind: 'parallel', id: 'work', maxConcurrent: 1, failurePolicy: 'collect_outcomes', branches: [{ id: 'branch', blocks: [
            ...(inherited ? [{ kind: 'action' as const, id: 'done', actionId: 'machines.command.run', input: { command: { kind: 'literal' as const, value: 'pwd' } } }] : []),
            { kind: 'action', id: 'command', actionId: 'machines.command.run', input: { command: { kind: 'literal', value: 'pwd' } } },
          ] }] }]
          : [{ kind: 'action', id: 'work', actionId: 'machines.command.run', input: { command: { kind: 'literal', value: 'pwd' } } }] }).normalizedDefinition!,
      context: {
        source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 }, savedBy: null },
        inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct', originSessionId: 'origin-1' }, authorization: { principal: { kind: 'host' } },
      }, admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) },
    });
    if (!accepted.ok) throw new Error(`snapshot_fixture_failed:${accepted.error.code}`);
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: accepted.snapshot,
    }));
    snapshot.run = { ...snapshot.run, state: 'interrupted', revision: 2 };
    const workspace = {
      creationIntent: { kind: 'git_worktree', sourceDirectory: '/repo', baseRef: 'a'.repeat(40), displayName: 'work', branchMode: 'new' },
      descriptor: { machineId: 'machine-a', directory: '/repo/work', checkoutRootPath: '/repo/work',
        checkout: { kind: 'git_worktree', branchName: 'work' } },
    } as const;
    const root = storedRootInvocation(snapshot, scenario === 'restore_parallel' ? workspace : undefined);
    const recordId = '33333333-3333-4333-8333-333333333333';
    const parallel = scenario === 'restore_parallel';
    const predecessorId = '88888888-8888-4888-8888-888888888888';
    const index = WorkflowRunInvocationIndexV1Schema.parse({ id: recordId, runId, sequence: parallel ? inherited ? '3' : '2' : '1',
      parentRecordId: root.index.id, memberOrdinal: parallel ? '1' : '0', attempt: inherited ? '1' : '0', contentRevision: '1', lifecycle: scenario === 'retry_action' ? 'failed' : 'needs_attention',
      createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt });
    const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
      blockKind: scenario === 'restore_parallel' ? 'parallel' : 'action',
      ...(scenario === 'restore_parallel' ? { container: { kind: 'parallel', nextBranchOrdinal: '1' } } : {}), invocationPath: { blockId: 'work', scope: [] }, attempt: index.attempt, logicalInvocationRecordId: inherited ? predecessorId : recordId,
      ...(inherited ? { previousAttemptRecordId: predecessorId } : {}),
      ...(scenario === 'retry_action' ? { execution: { kind: 'action', actionId: 'machines.command.run',
        localInputId: 'failed-command-input', actionRequestId: 'failed-command', input: { command: 'pwd' } } } : {}),
      ...(scenario === 'retry_action' ? {} : { reason: { code: 'workspace_unavailable' } }),
      ...(scenario === 'restore_parallel' ? {} : { workspace }) });
    const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId,
        sequence: index.sequence, parentRecordId: root.index.id, memberOrdinal: index.memberOrdinal, attempt: index.attempt }, progress,
    }));
    const heldRows = [{ index, contentEnvelope, parentRevision: 2 }];
    const { previousAttemptRecordId: _previousAttemptRecordId, ...predecessorProgress } = progress;
    const predecessor = { index: { ...index, id: predecessorId, sequence: '2', attempt: '0', lifecycle: 'superseded' as const }, parentRevision: 2,
      contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: predecessorId,
          sequence: '2', parentRecordId: root.index.id, memberOrdinal: '1', attempt: '0' },
        progress: { ...predecessorProgress, attempt: '0', logicalInvocationRecordId: predecessorId },
      })) };
    const boundaryId = '44444444-4444-4444-8444-444444444444';
    const boundaryIndex = { ...index, id: boundaryId, sequence: '1', memberOrdinal: '0', attempt: '0', lifecycle: 'completed' as const };
    const boundaryProgress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'action',
      invocationPath: { blockId: 'boundary', scope: [] }, attempt: '0', logicalInvocationRecordId: boundaryId,
      execution: { kind: 'action', actionId: 'machines.command.run', localInputId: 'boundary-input',
        actionRequestId: 'boundary-request', input: { command: 'pwd' } }, result: { ok: true } });
    const boundary = { index: boundaryIndex, parentRevision: 2, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(
      sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: boundaryId, sequence: '1', parentRecordId: root.index.id, memberOrdinal: '0', attempt: '0' }, progress: boundaryProgress })) };
    if (parallel) {
      let parentRecordId = inherited ? predecessorId : recordId;
      for (const [offset, blockKind] of ['parallel', 'action'].entries()) {
        const id = offset === 0 ? '55555555-5555-4555-8555-555555555555' : '77777777-7777-4777-8777-777777777777';
        const childIndex = { ...index, id, parentRecordId, memberOrdinal: inherited && offset === 1 ? '1' : '0', attempt: '0',
          sequence: String(offset + (inherited ? offset === 1 ? 6 : 4 : 3)) };
        const childProgress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind,
          invocationPath: { blockId: offset === 0 ? 'work' : 'command', scope: [{ kind: 'branch', blockId: 'work', branchId: 'branch' }] },
          attempt: '0', logicalInvocationRecordId: id, reason: { code: 'workspace_unavailable' },
          ...(offset === 0 ? { frame: { ownerBlockId: 'work', source: { kind: 'branch', branchId: 'branch' } },
            container: { kind: 'body', nextBlockOrdinal: inherited ? '1' : '0' } } : {}) });
        heldRows.push({ index: childIndex, parentRevision: 2, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(
          sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
            recordId: id, sequence: childIndex.sequence, parentRecordId, memberOrdinal: childIndex.memberOrdinal, attempt: '0' }, progress: childProgress })) });
        parentRecordId = id;
      }
    }
    // An earlier recovered child is already complete. Rejoining this Restore
    // must retain it rather than following its historical predecessor again.
    const retainedRows = inherited ? ['superseded', 'completed'].map((lifecycle, attempt) => {
      const id = attempt === 0 ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : '99999999-9999-4999-8999-999999999999';
      const parentRecordId = heldRows[1]!.index.id;
      const index = WorkflowRunInvocationIndexV1Schema.parse({ ...boundaryIndex, id, sequence: String(5 + attempt), parentRecordId,
        memberOrdinal: '0', attempt: String(attempt), lifecycle });
      const progress = WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1', blockKind: 'action',
        invocationPath: { blockId: 'done', scope: [{ kind: 'branch', blockId: 'work', branchId: 'branch' }] },
        attempt: String(attempt), logicalInvocationRecordId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        ...(attempt === 0 ? { reason: { code: 'workspace_unavailable' } }
          : { previousAttemptRecordId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', execution: boundaryProgress.execution, result: { ok: true } }) });
      return { index, parentRevision: 2, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: id,
          sequence: index.sequence, parentRecordId, memberOrdinal: '0', attempt: index.attempt }, progress })) };
    }) : [];
    const firstReplacementSequence = parallel ? inherited ? 8 : 5 : 2;
    let checkpointEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'checkpoint', accountId: 'account-1', runId },
      checkpoint: { kind: 'happier.workflow-checkpoint.v1', rootRecordId: root.index.id, nextSequence: String(firstReplacementSequence),
        frontier: { nextBlockOrdinal: 0, paused: false } },
    }));
    let replacementProgress: unknown;
    let restorations = 0;
    let admissions = 0;
    let recoveryIssued = false;
    let recoveredIds: string[] = [];
    let recoveredRows: WorkflowRunInvocationIndexV1[] = [];
    const recoveryReadSelections: string[][] = [];
    let rootReadsBeforeRestore = 0;
    const rows = new Map([[root.index.id, { index: root.index, contentEnvelope: root.contentEnvelope, parentRevision: 2 }],
      ...heldRows.map(row => [row.index.id, row] as const), ...(parallel ? [[boundaryId, boundary] as const] : []),
      ...(inherited ? [[predecessorId, predecessor] as const] : []), ...retainedRows.map(row => [row.index.id, row] as const)]);
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: async operation => {
      if (operation.operation === 'get') {
        if (recoveryIssued && rejoinFailure) throw failure;
        return { ...snapshot, checkpointEnvelope };
      }
      if (operation.operation === 'invocations.get') {
        const id = String(operation.invocationId);
        if (recoveryIssued) recoveryReadSelections.push([id]);
        else if (id === root.index.id) rootReadsBeforeRestore++;
        return { invocation: rows.get(id) };
      }
      if (operation.operation === 'invocations.list' && Array.isArray(operation.invocationIds)) {
        const selected = operation.invocationIds.map(String);
        recoveryReadSelections.push(selected);
        const ordered = selected.flatMap(id => rows.get(id) ?? []).reverse();
        const page = inherited ? ordered.slice(operation.cursor ? 2 : 0, operation.cursor ? undefined : 2) : ordered;
        return { invocations: page.map(row => row.index), parentRevision: snapshot.run.revision, keyCensus: snapshot.keyCensus,
          progressEnvelopesByInvocationId: Object.fromEntries(page.map(row => [row.index.id, row.contentEnvelope])),
          ...(inherited && !operation.cursor && ordered.length > 2 ? { nextCursor: 'exact-selection-page-2' } : {}) };
      }
      if (operation.operation === 'invocations.list') return { invocations: [...rows.values()].map(row => row.index),
        parentRevision: 2, keyCensus: snapshot.keyCensus,
        progressEnvelopesByInvocationId: Object.fromEntries([...rows.values()].map(row => [row.index.id, row.contentEnvelope])) };
      if (operation.operation !== 'invocations.recover') throw new Error('unexpected_storage_operation');
      recoveryIssued = true;
      if (rejoinFailure) throw Object.assign(new Error('connection_lost'), { code: 'ECONNRESET' });
      // Substitute only persistent storage; recovery opens and seals the real envelopes.
      const recoveries = operation.recoveries as { invocationId: string; newInvocationId: string; contentEnvelope: string }[];
      recoveredIds = recoveries.map(recovery => recovery.invocationId);
      const replacements = new Map<string, WorkflowRunInvocationIndexV1>();
      for (const [ordinal, recovery] of recoveries.entries()) {
        const prior = rows.get(recovery.invocationId)!;
        const parentRecordId = replacements.get(prior.index.parentRecordId!)?.id ?? prior.index.parentRecordId;
        const sequence = String(firstReplacementSequence + ordinal);
        const attempt = (BigInt(prior.index.attempt) + 1n).toString();
        const opened = openWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
          envelope: parseWorkflowStoredContentEnvelopeV1(recovery.contentEnvelope)!,
          binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
            recordId: recovery.newInvocationId, sequence, parentRecordId, memberOrdinal: prior.index.memberOrdinal, attempt } });
        expect(opened.kind).toBe('available');
        if (opened.kind === 'available') {
          expect(opened.content.previousAttemptRecordId).toBe(prior.index.id);
          expect(opened.content).not.toHaveProperty('execution');
          expect(opened.content).not.toHaveProperty('reason');
          if (ordinal === 0) replacementProgress = opened.content;
        }
        const replacement = { ...prior.index, id: recovery.newInvocationId, sequence, parentRecordId, attempt, lifecycle: 'pending' as const };
        rows.set(prior.index.id, { ...prior, index: { ...prior.index, lifecycle: 'superseded' } });
        rows.set(replacement.id, { index: replacement, contentEnvelope: recovery.contentEnvelope, parentRevision: 3 });
        replacements.set(prior.index.id, replacement);
      }
      recoveredRows = [...replacements.values()];
      if (parallel) expect(rows.get(boundaryId)).toEqual(boundary);
      snapshot.run = { ...snapshot.run, state: 'queued', revision: 3 };
      checkpointEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'checkpoint', accountId: 'account-1', runId },
        checkpoint: { kind: 'happier.workflow-checkpoint.v1', rootRecordId: root.index.id, nextSequence: String(firstReplacementSequence + recoveries.length),
          frontier: { nextBlockOrdinal: 0, paused: false } },
      }));
      admissions++;
      if (parallel) throw Object.assign(new Error('connection_lost_after_commit'), { code: 'ECONNRESET' });
      return { disposition: 'accepted', run: snapshot.run, invocations: [...replacements.values()] };
    } }), observeRecovery: async () => ({ activity: 'not_active', canReattach: false, canContinueConversation: false }),
      restoreWorkspace: async request => {
        expect(request).toEqual(workspace);
        restorations++; if (restoreFailure) throw failure; return { ok: true };
      } });
    const context = { authority: 'present_user', callerPermissionMode: 'safe-yolo', actionRequestId: 'recover-non-agent',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a' } } as const;
    const args = scenario === 'retry_action'
      ? { actionId: 'workflow.run.invocations.retry' as const, input: { runId, expectedRevision: 2,
        invocation: { recordId }, causalInvocationIds: [recordId], conversation: 'fresh_agent' as const, input: { kind: 'original' as const } }, context }
      : { actionId: 'workflow.run.resume' as const, input: { mode: 'recover' as const, runId, expectedRevision: 2,
        invocations: [{ kind: 'restore_workspace' as const, invocation: { recordId }, conversation: 'fresh_agent' as const, input: { kind: 'original' as const } }] }, context };
    const expected = { run: { state: 'queued', revision: 3 },
      ...(scenario === 'retry_action' ? { disposition: 'accepted' } : { intent: 'resumed' }) };
    if (restoreFailure || rejoinFailure) {
      const result = owner.execute(args);
      if (rejoinFailure && !testCase.endsWith('_cancelled')) {
        await expect(result).rejects.toMatchObject({ code: 'storage_unavailable' });
      } else await expect(result).rejects.toBe(failure);
      expect(admissions).toBe(0);
      expect(replacementProgress).toBeUndefined();
      return;
    }
    await expect(owner.execute(args)).resolves.toMatchObject(expected);
    expect(recoveredIds).toEqual(heldRows.map(row => row.index.id));
    if (parallel) {
      expect(rootReadsBeforeRestore).toBe(1);
      const selected = [...recoveredIds, ...recoveredRows.map(row => row.id)].sort();
      expect(recoveryReadSelections.map(ids => [...ids].sort())).toEqual(inherited ? [selected, selected] : [selected]);
      recoveryReadSelections.length = 0;
    }
    await expect(owner.execute(args)).resolves.toMatchObject(expected);
    expect(admissions).toBe(1);
    expect(restorations).toBe(scenario === 'retry_action' ? 0 : 1);
    expect(replacementProgress).toMatchObject({ blockKind: progress.blockKind, attempt: inherited ? '2' : '1', previousAttemptRecordId: recordId,
      logicalInvocationRecordId: inherited ? predecessorId : recordId, ...(progress.workspace ? { workspace: progress.workspace } : {}) });
    if (scenario === 'restore_parallel') {
      expect(replacementProgress).toMatchObject({ container: { kind: 'parallel', nextBranchOrdinal: '0' } });
      expect(replacementProgress).not.toHaveProperty('workspace');
    }
    expect(replacementProgress).not.toHaveProperty('recovery');
    expect(replacementProgress).not.toHaveProperty('input');
    expect(replacementProgress).not.toHaveProperty('reason');
    if (parallel) {
      const replacementIds = recoveredRows.map(row => row.id).sort();
      // Replaying the admitted restore still reads the original selection to join the correct attempt.
      expect(recoveryReadSelections.filter(ids => ids.some(id => replacementIds.includes(id))).map(ids => [...ids].sort()))
        .toEqual(inherited ? [replacementIds, replacementIds] : [replacementIds]);
      // A reply-loss rejoin must verify every replacement, including a child
      // that has since started. It cannot accept only the still-pending parent.
      const started = recoveredRows.at(-1)!;
      rows.set(started.id, { ...rows.get(started.id)!, index: { ...started, lifecycle: 'running' } });
      await expect(owner.execute(args)).rejects.toMatchObject({ code: 'currentness_conflict' });
      expect(admissions).toBe(1);
      expect(restorations).toBe(1);
      expect(rows.get(boundaryId)).toEqual(boundary);
      if (inherited) expect(rows.get(predecessorId)).toEqual(predecessor);
      for (const row of retainedRows) expect(rows.get(row.index.id)).toEqual(row);
    }
  });

  it.each([
    { activity: 'active', lifecycle: 'failed', same: false, fresh: false, reattach: false, continuation: true },
    { activity: 'not_active', lifecycle: 'failed', same: true, fresh: true, reattach: false, continuation: true },
    { activity: 'not_active', lifecycle: 'failed', same: false, fresh: true, reattach: false, continuation: false },
    { activity: 'not_active', lifecycle: 'failed', same: false, fresh: true, reattach: false, continuation: true, noExecution: true, largeHistory: true },
    { activity: 'unknown', lifecycle: 'needs_attention', same: false, fresh: false, reattach: true, continuation: true },
    { activity: 'active', lifecycle: 'cancel_requested', same: false, fresh: false, reattach: true, continuation: true },
    { activity: 'unknown', lifecycle: 'failed', same: false, fresh: false, reattach: false, continuation: false },
    { activity: 'unobserved', lifecycle: 'failed', same: false, fresh: false, reattach: false, continuation: false, noExecution: true },
    { activity: 'unobserved', lifecycle: 'cancelled', same: false, fresh: false, reattach: false, continuation: false, noExecution: true },
    { activity: 'unobserved', lifecycle: 'failed', same: false, fresh: true, reattach: false, continuation: false, noExecution: true, stopped: true },
    { activity: 'not_active', lifecycle: 'needs_attention', same: true, fresh: true, reattach: false, continuation: true },
    { activity: 'not_active', lifecycle: 'needs_attention', same: true, fresh: true, reattach: false, continuation: true, usageLimit: true },
    { activity: 'active', lifecycle: 'needs_attention', same: false, fresh: false, reattach: true, continuation: true, usageLimit: true },
    { activity: 'not_active', lifecycle: 'failed', same: false, fresh: false, reattach: false, continuation: true, stale: true },
    { activity: 'not_active', lifecycle: 'failed', same: false, fresh: false, reattach: false, continuation: false, workspace: true, restore: true },
    { activity: 'unknown', lifecycle: 'needs_attention', same: false, fresh: false, reattach: false, continuation: false, workspace: true, restore: false },
    { activity: 'unknown', lifecycle: 'needs_attention', same: false, fresh: false, reattach: false, continuation: false, workspace: true, restore: true, noExecution: true },
  ] as const)('uses exact observation for offered and enforced recovery: $activity/$lifecycle', async (scenario) => {
    const recordId = '33333333-3333-4333-8333-333333333333';
    const snapshot = runSnapshot();
    snapshot.run.state = 'interrupted';
    snapshot.run.revision = 2;
    // These are initially stored envelope snapshots, matching the persisted
    // WorkflowRunInvocation default and canonical storage testkit admission.
    const root = storedRootInvocation(snapshot);
    const index = { id: recordId, runId, sequence: '1', parentRecordId: root.index.id, memberOrdinal: '0', attempt: '0', contentRevision: '0',
      lifecycle: scenario.lifecycle, createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt };
    const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId,
        sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: '0', attempt: '0' },
      progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'work', scope: [] },
        blockKind: 'step', attempt: '0', logicalInvocationRecordId: recordId,
        ...('noExecution' in scenario ? {} : { execution: { kind: 'session' as const, sessionId: 'session-1', localInputId: 'input-1' } }),
        ...('workspace' in scenario ? { reason: { code: 'workspace_unavailable' }, workspace: {
          creationIntent: { kind: 'git_worktree' as const, sourceDirectory: '/repo', baseRef: 'a'.repeat(40), displayName: 'work', branchMode: 'new' as const },
          descriptor: { machineId: 'machine-a', directory: '/repo/work', checkoutRootPath: '/repo/work', checkout: { kind: 'git_worktree' as const, branchName: 'work' } },
        } } : {}),
        ...('usageLimit' in scenario ? { reason: { code: 'usage_limit', runtimeIssueV1: { v: 1 as const, scope: 'primary_session' as const,
          status: 'failed' as const, code: 'usage_limit', source: 'usage_limit' as const, occurredAt: 100 } } } : {}),
        ...(('stopped' in scenario || (scenario.activity === 'not_active' && scenario.lifecycle === 'needs_attention' && !('usageLimit' in scenario)))
          ? { uncertainPriorEffects: { activity: 'stopped' as const } } : {}),
        recovery: { conversation: 'same_conversation', input: { kind: 'replacement', value: { document: { text: 'prepared', references: [], attachments: [] }, input: [] } } } },
    }));
    const latestId = '44444444-4444-4444-8444-444444444444';
    const latestIndex = { ...index, id: latestId, attempt: '1', sequence: '2', lifecycle: 'pending' };
    const latestEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: latestId,
        sequence: latestIndex.sequence, parentRecordId: latestIndex.parentRecordId, memberOrdinal: '0', attempt: '1' },
      progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'work', scope: [] },
        blockKind: 'step', attempt: '1', logicalInvocationRecordId: recordId, previousAttemptRecordId: recordId },
    }));
    const history = Array.from({ length: 'largeHistory' in scenario ? 128 : 0 }, (_, offset) => {
      const id = `55555555-5555-4555-8555-${String(offset).padStart(12, '0')}`;
      const historical = { ...index, id, lifecycle: 'completed', sequence: String(offset + 2), memberOrdinal: String(offset + 1) };
      const { sequence, parentRecordId, memberOrdinal, attempt } = historical;
      return { index: historical, contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
          recordId: id, sequence, parentRecordId, memberOrdinal, attempt },
        progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'work', scope: [] },
          blockKind: 'step', attempt, logicalInvocationRecordId: id },
      })) };
    });
    const rows = [root, { index, contentEnvelope }, ...('stale' in scenario ? [{ index: latestIndex, contentEnvelope: latestEnvelope }] : []), ...history];
    const reads = { exact: 0, indexPages: 0, contentPages: 0 };
    let reattachments = 0;
    let replacements = 0;
    let observations = 0;
    let restorations = 0;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') return snapshot;
        if (operation.operation === 'invocations.get') {
          reads.exact++;
          return { invocation: { ...rows.find(row => row.index.id === operation.invocationId), parentRevision: 2 } };
        }
        if (operation.operation === 'invocations.list') {
          reads[operation.progressEnvelopes ? 'contentPages' : 'indexPages']++;
          const hasParentFilter = Object.hasOwn(operation, 'parentRecordId');
          const lifecycles = Array.isArray(operation.lifecycles) ? new Set(operation.lifecycles) : undefined;
          const matching = rows.filter(row => {
            if (hasParentFilter && row.index.parentRecordId !== operation.parentRecordId) return false;
            if (operation.memberOrdinal !== undefined && row.index.memberOrdinal !== operation.memberOrdinal) return false;
            if (lifecycles && !lifecycles.has(row.index.lifecycle)) return false;
            return true;
          });
          const start = Number(operation.cursor ?? 0);
          const page = matching.slice(start, start + 64);
          return { invocations: page.map(row => row.index), parentRevision: 2, keyCensus: snapshot.keyCensus,
            ...(start + page.length < matching.length ? { nextCursor: String(start + page.length) } : {}),
            ...(operation.progressEnvelopes ? { progressEnvelopesByInvocationId:
              Object.fromEntries(page.map(row => [row.index.id, row.contentEnvelope])) } : {}) };
        }
        replacements += 1;
        throw new Error('unexpected_replacement');
      } }),
      ...(scenario.activity === 'unobserved' ? {} : {
        observeRecovery: async () => { observations++; return { activity: scenario.activity, canReattach: scenario.reattach, canContinueConversation: scenario.continuation }; },
      }),
      reattachInvocation: async () => { reattachments += 1; },
      restoreWorkspace: async () => { restorations++; return { ok: false, code: 'workflow_workspace_restore_failed' }; },
    });
    const detail = await owner.execute({ actionId: 'workflow.run.invocations.get', input: { runId, invocationId: recordId }, context: {} });
    expect(detail).toMatchObject({ invocation: { recoveryAvailability: {
      reattach: { kind: scenario.reattach ? 'available' : 'unavailable' },
      continueSameConversation: { kind: scenario.same ? 'available' : 'unavailable' },
      continueFreshAgent: { kind: scenario.fresh ? 'available' : 'unavailable' },
      retry: { kind: scenario.fresh ? 'available' : 'unavailable' },
      ...('restore' in scenario ? { restoreWorkspace: { kind: scenario.restore ? 'available' : 'unavailable' } } : {}),
    } } });
    if ('largeHistory' in scenario) {
      expect(reads).toEqual({ exact: 1, indexPages: 0, contentPages: 2 });
      const ineligible = await owner.execute({ actionId: 'workflow.run.invocations.get',
        input: { runId, invocationId: history.at(-1)!.index.id }, context: {} });
      expect(ineligible).toMatchObject({ invocation: { recoveryAvailability: { retry: { kind: 'unavailable' } } } });
      expect(reads).toEqual({ exact: 2, indexPages: 0, contentPages: 2 });
    }
    if ('workspace' in scenario && scenario.restore) {
      // The SCM boundary remains unavailable; reaching it proves admission
      // agrees with the offer without manufacturing an unavailable choice.
      await expect(owner.execute({ actionId: 'workflow.run.resume', input: { mode: 'recover', runId, expectedRevision: 2,
        invocations: [{ kind: 'restore_workspace', invocation: { recordId }, conversation: 'fresh_agent', input: { kind: 'original' } }] },
        context: { authority: 'present_user', callerPermissionMode: 'safe-yolo',
          externalActionTarget: { kind: 'machine', machineId: 'machine-a' } } })).rejects.toMatchObject({
        code: 'noExecution' in scenario ? 'workflow_workspace_restore_failed' : 'workflow_outcome_unresolved',
      });
      expect(restorations).toBe('noExecution' in scenario ? 1 : 0);
      if ('noExecution' in scenario) expect(observations).toBe(0);
    }
    if (!scenario.same) {
      await expect(owner.execute({ actionId: 'workflow.run.resume', input: { mode: 'recover', runId, expectedRevision: 2,
        invocations: [{ kind: 'continue', invocation: { recordId }, conversation: 'same_conversation', input: { document: { text: 'new', references: [], attachments: [] }, input: [] } }] },
        context: { authority: 'present_user', callerPermissionMode: 'safe-yolo' } })).rejects.toMatchObject({ code: 'ineligible_state' });
    }
    if (!scenario.fresh) {
      await expect(owner.execute({ actionId: 'workflow.run.resume', input: { mode: 'recover', runId, expectedRevision: 2,
        invocations: [{ kind: 'continue', invocation: { recordId }, conversation: 'fresh_agent', document: { text: 'new', references: [], attachments: [] }, input: [] }] },
        context: { authority: 'present_user', callerPermissionMode: 'safe-yolo' } })).rejects.toMatchObject({ code: 'ineligible_state' });
    }
    if (scenario.activity === 'not_active' && scenario.lifecycle === 'needs_attention' && !('usageLimit' in scenario)) {
      await expect(owner.execute({ actionId: 'workflow.run.resume', input: { mode: 'recover', runId, expectedRevision: 2,
        invocations: [{ kind: 'continue', invocation: { recordId }, conversation: 'fresh_agent', input: { document: { text: 'new', references: [], attachments: [] }, input: [] } }] },
        context: { authority: 'present_user', callerPermissionMode: 'safe-yolo' } })).rejects.toMatchObject({ code: 'workflow_outcome_unresolved' });
    }
    if (scenario.reattach) {
      await owner.execute({ actionId: 'workflow.run.resume', input: { mode: 'recover', runId, expectedRevision: 2,
        invocations: [{ kind: 'reattach', invocation: { recordId } }] }, context: {} });
      expect(reattachments).toBe(1);
    }
    expect(replacements).toBe(0);
  });

  it.each(['inline', 'saved'] as const)('materializes run overrides before authority and freezes them across %s admission rejoin', async (sourceKind) => {
    const authored = {
      version: 1,
      defaults: { roleId: 'writer' },
      roles: [{ roleId: 'writer', name: 'Writer', instructions: roleInstructionsFromTextV1('Write carefully'),
        engine: { agentTargetKey: 'happier.agent.test/test', modelId: 'pinned' },
        runsAs: { kind: 'session' }, workspaceWrites: 'allow', secondOpinion: 'off' }],
      blocks: ['work'],
    };
    const roleOverrides = [{ roleId: 'writer', engine: { agentTargetKey: 'happier.agent.test/test', modelId: 'override' } }];
    let committed: ReturnType<typeof runSnapshot> | undefined;
    let writes = 0;
    let resolutions = 0;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') {
          if (!committed) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
          return committed;
        }
        if (operation.operation !== 'admit') throw new Error('unexpected_storage_operation');
        writes += 1;
        committed = { ...runSnapshot(), acceptedEnvelope: String(operation.acceptedEnvelope) };
        return { kind: 'created', run: committed.run };
      } }),
      definitions: { get: async () => ({ definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 },
        definition: validateWorkflowDefinition(authored).normalizedDefinition!, metadata: { title: 'Saved roles' },
        savedBy: { kind: 'agent', accountId: 'editor-account', sessionId: 'editor-session' } }) },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => {
        resolutions += 1;
        return { effects: { resolveTargetAvailability: async () => true } };
      },
    });
    const source = sourceKind === 'inline' ? { kind: 'inline' as const, definition: authored }
      : { kind: 'saved' as const, definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 } };
    const args = { actionId: 'workflow.run.start' as const, input: { runId, source, roleOverrides },
      context: { authority: 'present_user' as const, callerPermissionMode: 'safe-yolo', defaultSessionId: 'origin-1',
        externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } };
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'created' });
    const envelope = parseWorkflowStoredContentEnvelopeV1(committed!.acceptedEnvelope)!;
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain', envelope,
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    expect(opened).toMatchObject({ kind: 'available', content: { roleOverrides, workDepth: 0,
      definition: { blocks: [{ execution: { modelSelection: { ref: { modelId: 'override' } } } }] } } });
    if (sourceKind === 'saved') expect(opened).toMatchObject({ content: { source: {
      savedBy: { kind: 'agent', accountId: 'editor-account', sessionId: 'editor-session' },
    } } });
    if (opened.kind === 'available') expect(opened.content.authoredDefinition)
      .toEqual(validateWorkflowDefinition(authored).normalizedDefinition);
    await expect(owner.execute(args)).resolves.toMatchObject({ admission: 'existing' });
    expect(writes).toBe(1);
    expect(resolutions).toBe(1);
    await expect(owner.execute({ ...args, input: { ...args.input, roleOverrides: [] } })).rejects.toMatchObject({ code: 'currentness_conflict' });
  });

  it('keeps the calling Run write and tool limits on the Workflow it starts', async () => {
    let envelope: unknown;
    const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.test', localId: 'test' } };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        envelope = operation.acceptedEnvelope;
        return { kind: 'created', run: runSnapshot().run };
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'originless', runId: 'calling-run', runDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo' }, roles: {}, callerPermissionCeiling: 'default',
        callerLimits: { workspaceWrites: 'deny', onlyTools: ['Read'] }, ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    await owner.execute({ actionId: 'workflow.run.start', input: { runId, source: { kind: 'inline', definition: {
      version: 1, defaults: { agentTarget }, blocks: [
        { kind: 'step', id: 'plain', document: { text: 'Work', references: [], attachments: [] } },
      ],
    } } }, context: { surface: 'agent', callerPermissionMode: 'default',
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({}),
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain', envelope: parseWorkflowStoredContentEnvelopeV1(envelope),
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId } });
    if (opened.kind !== 'available') throw new Error('accepted_snapshot_unavailable');
    expect(opened.content.authorization).toMatchObject({ callerLimits: { workspaceWrites: 'deny', onlyTools: ['Read'] } });
  });
  it.each(['availability', 'depth', 'model_policy'] as const)('refuses %s before writing a direct Run', async (scenario) => {
    let writes = 0;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        writes += 1;
        throw new Error('must_not_write_refused_run');
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } } }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => scenario !== 'availability' } }),
      resolveAgentStartContext: async () => ({ caller: { kind: 'session', sessionId: 'origin-1', starterDepth: scenario === 'depth' ? 4 : 1, turnDepth: 0 },
        baseline: { machineId: 'machine-a', directory: '/repo', configuration: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } }, permissionMode: 'default' } },
        roles: {}, callerPermissionCeiling: 'safe-yolo', ledSubtreeSessionIds: [], workDepthLimit: 4 }),
    });
    const result = owner.execute({ actionId: 'workflow.run.start', input: { runId, source: { kind: 'inline', definition: {
      version: 1, defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } },
        modelSelection: { v: 1, updatedAt: 0, ref: { agentTargetKey: 'happier.agent.test/test', providerConnectionId: null, modelId: 'override' } } }, blocks: ['work'],
    } } }, context: { surface: scenario === 'availability' ? 'cli' : 'agent', authority: scenario === 'availability' ? 'present_user' : undefined,
      callerPermissionMode: 'safe-yolo', defaultSessionId: 'origin-1',
      sessionAgentSpawnPolicyV1: SessionAgentSpawnPolicyV1StrictSchema.parse({ allowModelOverride: scenario !== 'model_policy' }),
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } });
    await expect(result).rejects.toMatchObject({ code: scenario === 'availability' ? 'target_unavailable' : scenario === 'depth' ? 'work_depth_exceeded' : 'definition_exceeds_authority' });
    expect(writes).toBe(0);
  });
  it('reads one lean summary batch without resolving definitions or Account keys', async () => {
    const result = { summaries: [{ sourceArtifactId: 'def-1', lastRun: null, recent: [], needsYouCount: 0, needsYouRunId: null }], remainingSourceArtifactIds: ['def-2'] };
    const deps = ownerDeps({ execute: async (operation, options) => {
      if (operation.operation !== 'summaries' || options?.publisherMachineId) throw new Error('unexpected_storage_boundary');
      return result;
    } });
    const owner = createWorkflowAccountRunActionOwner({
      ...deps,
      definitions: { get: async () => { throw new Error('must_not_read_definition'); } },
      resolveEncryption: async () => { throw new Error('must_not_resolve_private_keys'); },
    });
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: { sourceArtifactIds: ['def-1', 'def-2'], recent: 3 }, context: {} })).resolves.toEqual(result);
  });
  it('reads public Automation statuses without opening accepted private content and refuses the wrong summary family', async () => {
    const result = { automationSummaries: [{ automationId: 'habit-a', lastRun: {
      id: runId, state: 'succeeded', workflowCustodyState: 'settled', attentionRequired: false,
      failureUnseen: false, invocationAttentionRequired: false,
      createdAt: '2026-10-21T00:00:00.000Z',
      startedAt: '2026-10-21T00:00:00.000Z',
    } }], remainingAutomationIds: [] };
    let response: unknown = result;
    const deps = ownerDeps({ execute: async (operation, options) => {
      if (operation.operation !== 'summaries' || options?.publisherMachineId) throw new Error('unexpected_storage_boundary');
      return response;
    } });
    const owner = createWorkflowAccountRunActionOwner(deps);
    const input = WorkflowRunSummariesRequestV1Schema.parse({ automationIds: ['habit-a'] });
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input, context: {} })).resolves.toEqual(result);
    response = { summaries: [], remainingSourceArtifactIds: [] };
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input, context: {} }))
      .rejects.toMatchObject({ code: 'content_unavailable' });
    response = result;
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: { sourceArtifactIds: ['def-a'], recent: 1 }, context: {} }))
      .rejects.toMatchObject({ code: 'content_unavailable' });
  });
  it('reads combined source and Automation summaries in one call and refuses partial summary replies', async () => {
    const combinedResult = {
      summaries: [{ sourceArtifactId: 'def-1', lastRun: null, recent: [], needsYouCount: 0, needsYouRunId: null }],
      remainingSourceArtifactIds: [],
      automationSummaries: [{ automationId: 'habit-a', lastRun: null }],
      remainingAutomationIds: [],
    };
    let response: unknown = combinedResult;
    const execute = vi.fn(async (operation: Readonly<Record<string, unknown>>) => {
      if (operation.operation !== 'summaries') throw new Error('unexpected_storage_boundary');
      return response;
    });
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute }));
    const combinedInput = { sourceArtifactIds: ['def-1'], recent: 3, automationIds: ['habit-a'] };
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: combinedInput, context: {} })).resolves.toEqual(combinedResult);
    expect(execute).toHaveBeenCalledTimes(1);
    response = { summaries: combinedResult.summaries, remainingSourceArtifactIds: [] };
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: combinedInput, context: {} })).rejects.toMatchObject({ code: 'content_unavailable' });
    response = { automationSummaries: combinedResult.automationSummaries, remainingAutomationIds: [] };
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: combinedInput, context: {} })).rejects.toMatchObject({ code: 'content_unavailable' });
  });
  it('refuses unaccepted plugin catalog sources before any run effect', async () => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => { throw new Error('must_not_access_run'); } }));
    await expect(owner.execute({ actionId: 'workflow.run.start', input: {
      runId, source: { kind: 'catalog', workflow: 'plugin:happier.test/workflow' },
    }, context: {} })).rejects.toMatchObject({ code: 'source_unavailable' });
  });

  it('fails role admission closed when the materialization host is unavailable', async () => {
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      throw new Error('must_not_write_unavailable_run');
    } }));
    await expect(owner.execute({ actionId: 'workflow.run.start', input: {
      runId, source: { kind: 'inline', definition }, roleOverrides: [{ roleId: 'reviewer', workspaceWrites: 'deny' }],
    }, context: { externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } } })).rejects.toMatchObject({ code: 'target_unavailable' });
  });
  it.each(['revision_changed', 'source_deleted', 'run_absent', 'different_origin'] as const)(
    'rechecks the exact immutable admission after mutable source failure: %s', async (scenario) => {
      const snapshot = runSnapshot();
      let reads = 0;
      const deps = ownerDeps({ execute: async (operation) => {
        if (operation.operation !== 'get') throw new Error('must_not_repeat_effect');
        reads += 1;
        if (reads === 1 || scenario === 'run_absent') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        return snapshot;
      } });
      const prepareWorkspace = vi.fn();
      const owner = createWorkflowAccountRunActionOwner({
        ...deps, prepareWorkspace,
        definitions: { get: async () => {
          if (scenario === 'source_deleted') throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' });
          return { definitionId: 'def-1', revision: { headerVersion: 2, bodyVersion: 2 }, definition, metadata: { title: 'Changed' } };
        } },
      });
      const result = owner.execute({ actionId: 'workflow.run.start', input: {
        runId, source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 } },
      }, context: {
        callerPermissionMode: 'safe-yolo',
        defaultSessionId: scenario === 'different_origin' ? 'origin-2' : 'origin-1',
        externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
      } });
      if (scenario === 'run_absent' || scenario === 'different_origin') {
        await expect(result).rejects.toMatchObject({ code: 'currentness_conflict' });
      } else {
        await expect(result).resolves.toMatchObject({ admission: 'existing', run: { id: runId } });
      }
      expect(reads).toBe(2);
      expect(prepareWorkspace).not.toHaveBeenCalled();
    },
  );

  it.each([null, { kind: 'person' as const, accountId: 'editor' }])('retains saved authorship in authenticated detail while wait and cancellation remain boundary-only (%j)', async (savedBy) => {
    const snapshot = runSnapshot();
    if (!acceptedSnapshotResult.ok || acceptedSnapshotResult.snapshot.source.kind !== 'saved') throw new Error('saved_snapshot_fixture_required');
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot, source: { ...acceptedSnapshotResult.snapshot.source, savedBy } },
    }));
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation, options) => {
      expect(options?.publisherMachineId).toBeUndefined();
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation === 'wait') return { run: snapshot.run, observation: 'timeout' };
      if (operation.operation === 'cancel') return { run: { ...snapshot.run, state: 'cancelled' }, intent: 'cancel_requested' };
      throw new Error(`unexpected:${String(operation.operation)}`);
    } }));
    const detail = WorkflowRunGetResultV1Schema.parse(await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} }));
    expect(detail).toMatchObject({ definition });
    expect(detail.acceptedContext.source).toEqual({ kind: 'saved', definitionId: 'def-1',
      revision: { headerVersion: 1, bodyVersion: 1 }, savedBy });
    await expect(owner.execute({ actionId: 'workflow.run.wait', input: { runId, timeoutSeconds: 1 }, context: {} })).resolves.toMatchObject({ observation: 'timeout' });
    await expect(owner.execute({ actionId: 'workflow.run.cancel', input: { runId, expectedRevision: 0 }, context: {} })).resolves.toMatchObject({ run: { state: 'cancelled' }, intent: 'cancel_requested' });
  });

  it.each(['workflow.run.get', 'workflow.run.cancel', 'workflow.run.invocations.list'] as const)(
    'rejects an explicit resource restriction that disagrees with the retained Run for %s', async (actionId) => {
      const snapshot = runSnapshot();
      const operations: string[] = [];
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
        operations.push(String(operation.operation));
        if (operation.operation === 'get') return snapshot;
        if (operation.operation === 'invocations.list') return { invocations: [] };
        if (operation.operation === 'cancel') return { run: snapshot.run, intent: 'cancel_requested' };
        throw new Error('unexpected_storage_operation');
      } }));
      const context = { authority: 'present_user' as const,
        externalActionTarget: { kind: 'machine' as const, machineId: 'another-machine' } };
      const pending = actionId === 'workflow.run.cancel'
        ? owner.execute({ actionId, input: { runId, expectedRevision: 0 }, context })
        : owner.execute({ actionId, input: { runId }, context });
      await expect(pending).rejects.toMatchObject({ code: 'target_unavailable' });
      expect(operations).not.toContain('cancel');
      expect(operations).not.toContain('invocations.list');
    },
  );

  it('uses the accepted project restriction for reads and never substitutes the relay project', async () => {
    const snapshot = runSnapshot();
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      if (operation.operation === 'get') return snapshot;
      if (operation.operation === 'invocations.list') return { invocations: [] };
      throw new Error('unexpected_storage_operation');
    } }));
    await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/other-project' } },
    } })).rejects.toMatchObject({ code: 'target_unavailable' });
    await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } })).resolves.toMatchObject({ definition });
  });

  it('projects the required frozen admitting starter in the lean list', async () => {
    const snapshot = runSnapshot();
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      if (operation.operation !== 'list') throw new Error('lean_list_must_not_read_detail');
      return { runs: [snapshot.run], acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus } };
    } }));
    // The snapshot fixture is admitted by the real user materializer, not an origin/depth guess.
    await expect(owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .resolves.toMatchObject({ runs: [{ startedBy: 'user' }] });
  });

  it.each([{}, { machineId: 'machine-a' }, { runId }, { runIds: [runId] }])(
    'lists only Runs proven to match the accepted Project restriction (%j)', async input => {
      const snapshot = runSnapshot();
      const requests: unknown[] = [];
      let listing = false;
      const target = { kind: 'machine' as const, machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } };
      const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
        if (operation.operation === 'get' && !listing) return snapshot;
        if (operation.operation === 'invocations.list') return { invocations: [] };
        if (operation.operation !== 'list') throw new Error('project_list_must_stay_lean');
        requests.push(operation.request);
        // The first page contains another Project and an unreadable snapshot.
        // Neither public row may escape a private Project restriction.
        if (requests.length === 1) {
          if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
          const otherId = 'other-project-run';
          const otherEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
            mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: otherId },
            acceptedSnapshot: { ...acceptedSnapshotResult.snapshot,
              workspaceTarget: { project: { machineId: 'machine-a', directory: '/other-project', checkoutRootPath: '/other-project' } } },
          }));
          return { runs: [{ ...snapshot.run, id: otherId }, { ...snapshot.run, id: 'unreadable-run' }],
            acceptedEnvelopesByRunId: { [otherId]: otherEnvelope, 'unreadable-run': 'not-an-envelope' },
            keyCensusByRunId: Object.fromEntries([otherId, 'unreadable-run'].map(id => [id, { ...snapshot.keyCensus, runId: id }])),
            nextCursor: 'matching-project-page' };
        }
        return { runs: [snapshot.run], acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
          keyCensusByRunId: { [runId]: snapshot.keyCensus } };
      } }));
      await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: { externalActionTarget: target } }))
        .resolves.toMatchObject({ run: { id: runId } });
      listing = true;
      await expect(owner.execute({ actionId: 'workflow.run.list', input, context: { externalActionTarget: target } }))
        .resolves.toMatchObject({ runs: [{ id: runId, where: target.project }] });
      expect(requests).toEqual([{ ...input, machineId: 'machine-a' },
        { ...input, machineId: 'machine-a', cursor: 'matching-project-page' }]);
    },
  );

  it('opens a Run whose steps the person wrote straight into its trigger', async () => {
    const snapshot = runSnapshot();
    const source = { kind: 'automation' as const, automationId: 'nightly', inlineSavedBy: { kind: 'person' as const, accountId: 'account-1' } };
    const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition, context: { source, inputs: {}, machineId: 'machine-a',
      executionTarget: { kind: 'session' }, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
      authorization: { principal: { kind: 'host' } } },
    admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
    if (!accepted.ok) throw new Error('inline_trigger_fixture_failed');
    const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId }, acceptedSnapshot: accepted.snapshot }));
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async () => ({ ...snapshot, acceptedEnvelope }) }));
    await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} }))
      .resolves.toMatchObject({ acceptedContext: { source } });
  });

  it('finds destination writes after nonmatching pages for both Account and Session triggers', async () => {
    const snapshot = runSnapshot();
    const scoped = await materializeWorkflowAcceptedSnapshotV1({ definition: { ...definition,
      defaults: { ...definition.defaults, conversation: { kind: 'origin_session' } } },
      context: {
        source: { kind: 'automation', automationId: 'habit' }, inputs: {}, machineId: 'machine-a',
        executionTarget: { kind: 'session' }, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct', originSessionId: 'destination' }, authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
    const account = await materializeWorkflowAcceptedSnapshotV1({ definition: { ...definition,
      defaults: { ...definition.defaults, conversation: { kind: 'existing_session', sessionId: 'destination', machineId: 'machine-a' } } },
      context: { source: { kind: 'automation', automationId: 'account-trigger' }, inputs: {}, machineId: 'machine-a',
        executionTarget: { kind: 'session' }, workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
    if (!scoped.ok || !account.ok) throw new Error('destination_fixture_failed');
    // Accepted 0.3 snapshots before HB did not carry the stored projection.
    const beforeHb = { ...account.snapshot };
    delete beforeHb.targetSessionIds;
    const envelope = (acceptedSnapshot: typeof scoped.snapshot, id: string) => serializeWorkflowStoredContentEnvelopeV1(
      sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: id }, acceptedSnapshot }));
    const requested: unknown[] = [];
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async operation => {
      if (operation.operation !== 'list') throw new Error('destination_filter_must_stay_lean');
      requested.push(operation.request);
      if (requested.length === 1) return { runs: [snapshot.run],
        acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus }, nextCursor: 'next-page' };
      return { runs: ['habit-run', 'account-run'].map(id => ({ ...snapshot.run, id })),
        acceptedEnvelopesByRunId: { 'habit-run': envelope(scoped.snapshot, 'habit-run'), 'account-run': envelope(beforeHb, 'account-run') },
        keyCensusByRunId: Object.fromEntries(['habit-run', 'account-run'].map(id => [id, { ...snapshot.keyCensus, runId: id }])) };
    } }));
    const result = await owner.execute({ actionId: 'workflow.run.list', input: { targetSessionId: 'destination' }, context: {} });
    expect(result).toMatchObject({ runs: [{ id: 'habit-run' }, { id: 'account-run' }] });
    expect(requested).toEqual([{ targetSessionId: 'destination' }, { targetSessionId: 'destination', cursor: 'next-page' }]);
  });

  it('lists Under Runs from complete server subtree membership across Session and Run pages', async () => {
    const base = runSnapshot();
    if (!acceptedSnapshotResult.ok) throw new Error('base_fixture_failed');
    const target = await materializeWorkflowAcceptedSnapshotV1({ definition: { ...definition,
      defaults: { ...definition.defaults, conversation: { kind: 'existing_session', sessionId: 'leaf', machineId: 'machine-a' } } },
      context: { source: { kind: 'inline' }, inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
    if (!target.ok) throw new Error('target_fixture_failed');
    const envelope = (id: string, acceptedSnapshot: WorkflowAcceptedSnapshotV1) => serializeWorkflowStoredContentEnvelopeV1(
      sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: id }, acceptedSnapshot }));
    const originId = '22222222-2222-4222-8222-222222222222';
    const targetId = '33333333-3333-4333-8333-333333333333';
    const listSessions = vi.fn(async ({ query }: Parameters<NonNullable<WorkflowAccountRunActionDeps['sessionList']>>[0]) =>
      markSessionListQueryResultV1({ sessions: query?.cursor ? [{ id: 'leaf', active: false, presence: 'offline', updatedAt: 1 }]
        : [{ id: 'lead', active: false, presence: 'offline', updatedAt: 1 }],
      nextCursor: query?.cursor ? null : 'next-session-page', hasNext: !query?.cursor,
      attentionNextCursor: null, attentionHasNext: false }));
    const storage = vi.fn(async (operation: Parameters<WorkflowAccountRunActionDeps['storage']['execute']>[0]) => {
      if (operation.operation !== 'list') throw new Error('unexpected_storage_operation');
      if (!operation.request?.cursor) return { runs: [base.run], acceptedEnvelopesByRunId: { [runId]: base.acceptedEnvelope },
        keyCensusByRunId: { [runId]: base.keyCensus }, nextCursor: 'next-run-page' };
      return { runs: [{ ...base.run, id: originId, origin: { kind: 'direct', originSessionId: 'leaf' } },
          { ...base.run, id: targetId }],
        acceptedEnvelopesByRunId: { [originId]: envelope(originId, { ...acceptedSnapshotResult.snapshot, origin: { kind: 'direct', originSessionId: 'leaf' } }),
          [targetId]: envelope(targetId, target.snapshot) },
        keyCensusByRunId: { [originId]: { ...base.keyCensus, runId: originId }, [targetId]: { ...base.keyCensus, runId: targetId } } };
    });
    const owner = createWorkflowAccountRunActionOwner({ ...ownerDeps({ execute: storage }), sessionList: listSessions });
    const page = await owner.execute({ actionId: 'workflow.run.list', input: { underSessionId: 'lead' }, context: { serverId: 'home' } });
    expect(page).toMatchObject({ runs: [{ id: originId }, { id: targetId }] });
    expect(listSessions).toHaveBeenCalledTimes(4); // active and archived, each through its continuation
    expect(listSessions.mock.calls.every(([input]) => input.query?.underSessionId === 'lead')).toBe(true);
    expect(storage.mock.calls.map(([operation]) => operation.request)).toEqual([
      { underSessionId: 'lead' }, { underSessionId: 'lead', cursor: 'next-run-page' },
    ]);
  });

  it.each([
    undefined,
    { kind: 'preset', homeId: 'home', presetId: 'sandbox' },
    { kind: 'machine', target: { serverId: 'home', machineId: 'machine-a' } },
  ] as const)('opens the same authored progress and accepted placement in direct Run detail and the lean list (%j)', async sessionPlacement => {
    const snapshot = runSnapshot();
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    snapshot.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: { ...acceptedSnapshotResult.snapshot,
        workspaceTarget: { ...acceptedSnapshotResult.snapshot.workspaceTarget,
          ...(sessionPlacement === undefined ? {} : { sessionPlacement }) } },
    }));
    const unreadableId = '22222222-2222-4222-8222-222222222222';
    const rootId = 'root-list-progress';
    const index = { id: rootId, runId, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0',
      contentRevision: '4', lifecycle: 'running', createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt };
    // Storage returns opaque bytes; the real opener and exact binding run in the list owner.
    const contentEnvelope = JSON.stringify({ t: 'plain', v: {
      v: 2, binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
        recordId: rootId, sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' },
      content: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: '$root', scope: [] },
        blockKind: 'root', attempt: '0', logicalInvocationRecordId: rootId,
        stepProgress: { completed: 1, total: 3, currentLoop: { completed: 1, total: 4 } } },
    } });
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      if (operation.operation === 'get') return { ...snapshot, rootProgress: { index, contentEnvelope } };
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation !== 'list') throw new Error('lean_list_must_not_read_detail_or_invocations');
      return {
        runs: [snapshot.run, { ...snapshot.run, id: unreadableId }],
        acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope, [unreadableId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus, [unreadableId]: { ...snapshot.keyCensus, runId: unreadableId } },
        rootProgressByRunId: { [runId]: { index, contentEnvelope }, [unreadableId]: { index, contentEnvelope } },
      };
    } }));
    const result = await owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} });
    expect(result).toMatchObject({ runs: [{ id: runId,
      where: { machineId: 'machine-a', directory: '/repo',
        ...(sessionPlacement === undefined ? {} : { sessionPlacement }) }, startedBy: 'user',
      stepProgressCurrentness: { recordId: rootId, attempt: '0', contentRevision: '4' },
      stepProgress: { completed: 1, total: 3, currentLoop: { completed: 1, total: 4 } } },
      { id: unreadableId, where: null, startedBy: null, stepProgress: null, stepProgressCurrentness: null }],
      metadataByRunId: { [unreadableId]: { kind: 'unavailable', reason: 'content_unavailable' } } });
    // FIN M3: a readable unnamed snapshot uses its frozen step, while Where remains available.
    expect(result.metadataByRunId[runId]).toMatchObject({ kind: 'available', value: { title: 'work' } });
    const detail = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} });
    expect(detail.run.stepProgress).toEqual(result.runs[0]?.stepProgress);
    expect(detail.run.stepProgressCurrentness).toEqual(result.runs[0]?.stepProgressCurrentness);
  });

  it.each(['unreadable', 'child', 'foreign-envelope', 'missing'] as const)
  ('binds root count currentness independently of private readability (%s)', async (scenario) => {
    const snapshot = runSnapshot();
    const rootId = 'root-list-token';
    const index = { id: rootId, runId, sequence: scenario === 'child' ? '1' : '0',
      parentRecordId: scenario === 'child' ? 'another-root' : null, memberOrdinal: '0', attempt: '0',
      contentRevision: '9', lifecycle: 'running', createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt };
    const contentEnvelope = JSON.stringify({ t: 'plain', v: { v: 2,
      binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1',
        runId: scenario === 'foreign-envelope' ? 'other-run' : runId, recordId: rootId,
        sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' }, content: scenario === 'foreign-envelope'
          ? { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: '$root', scope: [] },
            blockKind: 'root', attempt: '0', logicalInvocationRecordId: rootId }
          : { malformed: true } } });
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      if (operation.operation === 'get') return { ...snapshot,
        ...(scenario === 'missing' ? {} : { rootProgress: { index, contentEnvelope } }) };
      if (operation.operation === 'invocations.list') return { invocations: [] };
      if (operation.operation !== 'list') throw new Error('lean_list_must_not_read_detail');
      return { runs: [snapshot.run], acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus },
        rootProgressByRunId: scenario === 'missing' ? {} : { [runId]: { index, contentEnvelope } } };
    } }));
    await expect(owner.execute({ actionId: 'workflow.run.list', input: {}, context: {} }))
      .resolves.toMatchObject({ runs: [{ startedBy: 'user', where: { machineId: 'machine-a', directory: '/repo' },
        stepProgress: scenario === 'missing' ? undefined : null, stepProgressCurrentness: scenario === 'unreadable'
          ? { recordId: rootId, attempt: '0', contentRevision: '9' } : scenario === 'missing' ? undefined : null }] });
    const direct = await owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} });
    expect(direct.run).toMatchObject({ stepProgress: scenario === 'missing' ? undefined : null, stepProgressCurrentness: scenario === 'unreadable'
      ? { recordId: rootId, attempt: '0', contentRevision: '9' } : scenario === 'missing' ? undefined : null });
  });

  it('narrows a listed resource to the explicit Machine and refuses restrictions the batch cannot represent', async () => {
    const snapshot = runSnapshot();
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      if (operation.operation !== 'list') throw new Error('must_not_read_unrestricted_summary_batch');
      const request = operation.request as Readonly<{ machineId?: string }>;
      return {
        runs: request.machineId === 'machine-a' ? [snapshot.run] : [],
        acceptedEnvelopesByRunId: { [runId]: snapshot.acceptedEnvelope },
        keyCensusByRunId: { [runId]: snapshot.keyCensus },
      };
    } }));
    const target = { kind: 'machine' as const, machineId: 'machine-a' };
    await expect(owner.execute({ actionId: 'workflow.run.list', input: {}, context: { externalActionTarget: target } }))
      .resolves.toMatchObject({ runs: [{ id: runId }] });
    await expect(owner.execute({ actionId: 'workflow.run.list', input: { machineId: 'machine-b' }, context: { externalActionTarget: target } }))
      .rejects.toMatchObject({ code: 'target_unavailable' });
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: { sourceArtifactIds: ['def-1'] }, context: { externalActionTarget: target } }))
      .rejects.toMatchObject({ code: 'target_unavailable' });
  });

  it('allows host-owned Workflow Runs to read automation summaries while keeping API-restricted targets refused', async () => {
    const emptyResult = { automationSummaries: [], remainingAutomationIds: [] };
    const nonEmptyResult = { automationSummaries: [{ automationId: 'auto-1', lastRun: null }], remainingAutomationIds: [] };
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({ execute: async (operation) => {
      expect(operation.operation).toBe('summaries');
      const request = operation.request as Readonly<{ automationIds?: readonly string[] }>;
      return request.automationIds?.length ? nonEmptyResult : emptyResult;
    } }));
    const workspaceTarget = { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } };
    const hostWorkflowContext = {
      externalActionTarget: workspaceTarget,
      actionCaller: {
        kind: 'workflowRun' as const,
        runId,
        authorization: { principal: { kind: 'host' as const }, admittedPermissionCeiling: 'default' as const },
      },
    };
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: { automationIds: [] }, context: hostWorkflowContext }))
      .resolves.toEqual(emptyResult);
    await expect(owner.execute({ actionId: 'workflow.run.summaries', input: { automationIds: ['auto-1'] }, context: hostWorkflowContext }))
      .resolves.toEqual(nonEmptyResult);
    await expect(owner.execute({
      actionId: 'workflow.run.summaries',
      input: { automationIds: ['auto-1'] },
      context: {
        externalActionTarget: workspaceTarget,
        actionCaller: {
          kind: 'workflowRun' as const,
          runId,
          authorization: {
            principal: { kind: 'api' as const, principalId: 'principal-1', credentialId: 'cred-1' },
            admittedPermissionCeiling: 'default' as const,
          },
        },
      },
    })).rejects.toMatchObject({ code: 'target_unavailable' });
  });

  it('rejoins the frozen Team choice but rejects a different explicit admission audience', async () => {
    const snapshot = runSnapshot();
    snapshot.keyCensus.visibleTeamId = 'team-a';
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation !== 'get') throw new Error('must_not_repeat_admission');
        return snapshot;
      } }),
      definitions: { get: async () => { throw new Error('must_not_read_mutable_grants_on_rejoin'); } },
    });
    const source = { kind: 'saved' as const, definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 } };
    const context = { callerPermissionMode: 'safe-yolo', defaultSessionId: 'origin-1',
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } } };
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId, source }, context }))
      .resolves.toMatchObject({ admission: 'existing' });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId, source: { ...source, visibleTeamId: 'team-a' } }, context }))
      .resolves.toMatchObject({ admission: 'existing' });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: { runId, source: { ...source, visibleTeamId: 'team-b' } }, context }))
      .rejects.toMatchObject({ code: 'currentness_conflict' });
  });

  it('does not rejoin an exact accepted admission after its authorization is revoked', async () => {
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async () => runSnapshot() }),
      isAcceptedAuthorizationCurrent: async () => false,
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input: {
      runId, source: { kind: 'saved', definitionId: 'def-1', revision: { headerVersion: 1, bodyVersion: 1 } },
    }, context: {
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } })).rejects.toMatchObject({ code: 'run_access_denied' });
  });

  it('discloses nothing from an asynchronous read after Account retirement and performs no later mutation', async () => {
    const snapshot = runSnapshot();
    let retired = false;
    let writes = 0;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        if (operation.operation === 'get') { retired = true; return snapshot; }
        if (operation.operation === 'invocations.list') return { invocations: [] };
        writes += 1;
        return { run: snapshot.run, intent: 'cancel_requested' };
      } }),
      assertCurrent: () => { if (retired) throw Object.assign(new Error('account_retired'), { code: 'account_retired' }); },
    });
    await expect(owner.execute({ actionId: 'workflow.run.get', input: { runId }, context: {} })).rejects.toMatchObject({ code: 'account_retired' });
    await expect(owner.execute({ actionId: 'workflow.run.cancel', input: { runId, expectedRevision: 0 }, context: {} })).rejects.toMatchObject({ code: 'account_retired' });
    expect(writes).toBe(0);
  });

  it('NDP-04: memoizes observeRecovery once per causal step and runs invocations.get alongside openAccepted', async () => {
    const parallelId = '22222222-2222-4222-8222-222222222222';
    const causalSteps = [
      { id: '33333333-3333-4333-8333-333333333333', ordinal: '0', seq: '2', lifecycle: 'failed' as const, blockId: 'a' },
      { id: '44444444-4444-4444-8444-444444444444', ordinal: '1', seq: '3', lifecycle: 'cancelled' as const, blockId: 'b' },
      { id: '55555555-5555-4555-8555-555555555555', ordinal: '2', seq: '4', lifecycle: 'needs_attention' as const, blockId: 'c' },
    ];
    const snapshot = runSnapshot();
    snapshot.run.state = 'interrupted';
    snapshot.run.revision = 4;
    const root = storedRootInvocation(snapshot);
    const parallelIndex = {
      id: parallelId, runId, sequence: '1', parentRecordId: root.index.id, memberOrdinal: '0', attempt: '0', contentRevision: '0',
      lifecycle: 'failed' as const, createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt,
    };
    const parallelEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: parallelId,
        sequence: parallelIndex.sequence, parentRecordId: parallelIndex.parentRecordId, memberOrdinal: '0', attempt: '0' },
      progress: { kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'group', scope: [] },
        blockKind: 'parallel', container: { kind: 'parallel', nextBranchOrdinal: '3' }, attempt: '0', logicalInvocationRecordId: parallelId,
        reason: { code: `container_fail_stop:${parallelId}` } },
    }));
    const leafRows = causalSteps.map((step) => {
      const index = {
        id: step.id, runId, sequence: step.seq, parentRecordId: parallelId, memberOrdinal: step.ordinal, attempt: '0', contentRevision: '0',
        lifecycle: step.lifecycle, createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt,
      };
      const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: step.id,
          sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: '0' },
        progress: {
          kind: 'happier.workflow-progress.v1', invocationPath: { blockId: step.blockId, scope: [{ kind: 'branch', blockId: 'group', branchId: `br-${step.blockId}` }] },
          blockKind: 'step', attempt: '0', logicalInvocationRecordId: step.id,
          execution: { kind: 'session', sessionId: `sess-${step.blockId}`, localInputId: `input-${step.blockId}` },
          recovery: { conversation: 'same_conversation', input: { kind: 'replacement', value: { document: { text: 'retry', references: [], attachments: [] }, input: [] } } },
          ...(step.lifecycle === 'needs_attention' ? { uncertainPriorEffects: { activity: 'stopped' as const } } : {}),
          ...(step.lifecycle === 'cancelled' ? { reason: { code: `container_fail_stop:${parallelId}` } } : {}),
        },
      }));
      return { index, contentEnvelope };
    });
    const rows = [root, { index: parallelIndex, contentEnvelope: parallelEnvelope }, ...leafRows];
    const startedOps: string[] = [];
    const settledOps: string[] = [];
    let getCalls = 0;
    const observeCalls = new Map<string, number>();
    let releaseGet!: () => void;
    const getGate = new Promise<void>(resolve => { releaseGet = resolve; });
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async (operation) => {
        startedOps.push(operation.operation);
        if (operation.operation === 'get') {
          getCalls += 1;
          await getGate;
          settledOps.push('get');
          return snapshot;
        }
        if (operation.operation === 'invocations.get') {
          settledOps.push('invocations.get');
          return { invocation: { ...rows.find(row => row.index.id === operation.invocationId)!, parentRevision: 4 } };
        }
        if (operation.operation === 'invocations.list') {
          settledOps.push('invocations.list');
          return {
            invocations: rows.map(row => row.index), parentRevision: 4, keyCensus: snapshot.keyCensus,
            ...(operation.progressEnvelopes ? { progressEnvelopesByInvocationId: Object.fromEntries(rows.map(row => [row.index.id, row.contentEnvelope])) } : {}),
          };
        }
        throw new Error(`unexpected_storage_operation:${operation.operation}`);
      } }),
      observeRecovery: async ({ index }) => {
        observeCalls.set(index.id, (observeCalls.get(index.id) ?? 0) + 1);
        return { activity: 'not_active', canReattach: false, canContinueConversation: true };
      },
    });
    const pending = owner.execute({
      actionId: 'workflow.run.invocations.get',
      input: { runId, invocationId: leafRows[0]!.index.id },
      context: { externalActionTarget: { kind: 'machine', machineId: 'machine-a' } },
    });
    await vi.waitFor(() => expect(startedOps).toContain('get'));
    await Promise.resolve();
    const concurrentBeforeGet = startedOps.includes('invocations.get');
    releaseGet();
    const result = await pending;
    expect(result).toMatchObject({
      invocation: {
        recoveryAvailability: {
          retry: { kind: 'available', causalInvocationIds: expect.arrayContaining(causalSteps.map(s => s.id)) },
          continueSameConversation: { kind: 'available' },
        },
      },
    });
    expect(getCalls).toBe(1);
    expect(concurrentBeforeGet).toBe(true);
    for (const step of causalSteps) {
      expect(observeCalls.get(step.id)).toBe(1);
    }
    expect([...observeCalls.values()].reduce((sum, n) => sum + n, 0)).toBe(causalSteps.length);
  });

  it('NDP-05: workflow.run.wait uses progressEnvelopes list, one openAccepted, and skips terminal/unchanged post-wait re-scan', async () => {
    const stepCount = 10;
    const childDefinition = validateWorkflowDefinition({
      version: 1,
      defaults: {
        conversation: { kind: 'existing_session', sessionId: 'other-session', machineId: 'machine-a' },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } },
      },
      blocks: ['work'],
    }).normalizedDefinition!;
    const accepted = await materializeWorkflowAcceptedSnapshotV1({
      definition: childDefinition,
      context: {
        source: { kind: 'inline' }, inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct', originSessionId: 'origin-1' }, authorization: { principal: { kind: 'host' } },
      },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true },
    });
    if (!accepted.ok) throw new Error('expected_accepted');
    const base = runSnapshot();
    const snapshot = {
      ...base,
      run: { ...base.run, state: 'running' as const, revision: 3 },
      acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
        acceptedSnapshot: accepted.snapshot,
      })),
    };
    const invocations = Array.from({ length: stepCount }, (_, i) => {
      const id = `99999999-9999-4999-8999-${String(i + 1).padStart(12, '0')}`;
      const index = {
        id, runId, sequence: String(i + 1), parentRecordId: '00000000-0000-4000-8000-000000000001',
        memberOrdinal: String(i), attempt: '0', contentRevision: '0', lifecycle: 'running' as const,
        createdAt: snapshot.run.createdAt, updatedAt: snapshot.run.updatedAt,
      };
      const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
          recordId: id, sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: '0' },
        progress: {
          kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'work', scope: [] },
          blockKind: 'step', attempt: '0', logicalInvocationRecordId: id,
          execution: { kind: 'session', sessionId: 'other-session', localInputId: `in-${i}` },
        },
      }));
      return { index, contentEnvelope };
    });
    const counts = { get: 0, list: 0, listWithEnvelopes: 0, invGet: 0, wait: 0 };
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({
        execute: async (operation) => {
          if (operation.operation === 'get') {
            counts.get += 1;
            return snapshot;
          }
          if (operation.operation === 'invocations.list') {
            counts.list += 1;
            if (operation.progressEnvelopes) counts.listWithEnvelopes += 1;
            return {
              invocations: invocations.map(r => r.index), parentRevision: 3, keyCensus: snapshot.keyCensus,
              ...(operation.progressEnvelopes ? {
                progressEnvelopesByInvocationId: Object.fromEntries(invocations.map(r => [r.index.id, r.contentEnvelope])),
              } : {}),
            };
          }
          if (operation.operation === 'invocations.get') {
            counts.invGet += 1;
            const found = invocations.find(r => r.index.id === operation.invocationId)!;
            return { invocation: { ...found, parentRevision: 3 } };
          }
          if (operation.operation === 'wait') {
            counts.wait += 1;
            return { observation: 'terminal', matchedCondition: 'terminal', run: { ...snapshot.run, state: 'succeeded', revision: 4, workflowCustodyState: 'settled' } };
          }
          throw new Error(`unexpected_storage_operation:${operation.operation}`);
        },
      }),
      doesImmediateEligibleStepTargetSession: ({ materializedLeaves, inputs, sessionId }) => {
        const conversation = resolveWorkflowAcceptedStepSelectionV1(materializedLeaves[0]!, undefined, inputs).selection.conversation;
        return conversation?.kind === 'existing_session' && conversation.sessionId === sessionId;
      },
    });
    await expect(owner.execute({
      actionId: 'workflow.run.wait',
      input: { runId, conditions: ['terminal'], timeoutSeconds: 120 },
      context: { surface: 'agent', defaultSessionId: 'caller-session', callerPermissionMode: 'yolo' },
    })).resolves.toMatchObject({ observation: 'terminal' });
    expect(counts).toEqual({ get: 1, list: 1, listWithEnvelopes: 1, invGet: 0, wait: 1 });
  });

  it('W3U-02: consumes server usageSummary with 0 invocation-page reads, honors summary_only, and preserves client fallback when omitted', async () => {
    const baseSnapshot = runSnapshot();
    const page1Id = '77777777-7777-4777-8777-000000000001';
    const page2Id = '77777777-7777-4777-8777-000000000002';
    const progressRow = (id: string, sequence: string, ordinal: string, inputTokens: number) => {
      const index = {
        id, runId, sequence, parentRecordId: '00000000-0000-4000-8000-000000000001',
        memberOrdinal: ordinal, attempt: '0', contentRevision: '1', lifecycle: 'completed' as const,
        createdAt: baseSnapshot.run.createdAt, updatedAt: baseSnapshot.run.updatedAt,
      };
      const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain',
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
          recordId: id, sequence, parentRecordId: index.parentRecordId, memberOrdinal: ordinal, attempt: '0' },
        progress: {
          kind: 'happier.workflow-progress.v1', invocationPath: { blockId: 'work', scope: [] },
          blockKind: 'step', attempt: '0', logicalInvocationRecordId: id,
          execution: { kind: 'detached_run', runId: 'exec-usage', localInputId: `in-${id}`, runtimeSelection: {} },
          usage: { inputTokens, outputTokens: 10 },
        },
      }));
      return { index, contentEnvelope };
    };
    const first = progressRow(page1Id, '1', '0', 100);
    const second = progressRow(page2Id, '2', '1', 50);

    const observedGetOps: Array<Record<string, unknown>> = [];
    let invocationListCalls = 0;
    let serveSummary = true;
    const owner = createWorkflowAccountRunActionOwner(ownerDeps({
      execute: async (operation) => {
        if (operation.operation === 'get') {
          observedGetOps.push({ ...operation });
          return serveSummary
            ? { ...baseSnapshot, run: { ...baseSnapshot.run, usageSummary: { inputTokens: 150, outputTokens: 20, costUsd: 0.25 } } }
            : baseSnapshot;
        }
        if (operation.operation === 'invocations.list') {
          invocationListCalls += 1;
          const row = operation.cursor === 'page-2' ? second : first;
          return {
            invocations: [row.index],
            parentRevision: baseSnapshot.run.revision,
            keyCensus: baseSnapshot.keyCensus,
            progressEnvelopesByInvocationId: { [row.index.id]: row.contentEnvelope },
            ...(operation.cursor === 'page-2' ? {} : { nextCursor: 'page-2' }),
          };
        }
        throw new Error(`unexpected_storage_operation:${operation.operation}`);
      },
    }));

    // 1) Server-provided usageSummary avoids invocations.list completely.
    const fromServer = WorkflowRunGetResultV1Schema.parse(await owner.execute({
      actionId: 'workflow.run.get', input: { runId }, context: { surface: 'ui' },
    }));
    expect(observedGetOps.at(-1)).toEqual({ operation: 'get', runId, includeUsage: true });
    expect(invocationListCalls).toBe(0);
    expect(fromServer.usage).toEqual({ inputTokens: 150, outputTokens: 20, costUsd: 0.25 });
    expect(fromServer.run.usageSummary).toEqual({ inputTokens: 150, outputTokens: 20, costUsd: 0.25 });

    // 2) Omitted usageSummary with summary_only (E2EE or older Home UI open) skips client multi-page drain.
    serveSummary = false;
    invocationListCalls = 0;
    const summaryOnly = WorkflowRunGetResultV1Schema.parse(await owner.execute({
      actionId: 'workflow.run.get', input: { runId }, context: { surface: 'ui', workflowRunUsageMode: 'summary_only' },
    }));
    expect(observedGetOps.at(-1)).toEqual({ operation: 'get', runId, includeUsage: true });
    expect(invocationListCalls).toBe(0);
    expect(summaryOnly.usage).toBeUndefined();

    // 3) Omitted usageSummary without summary_only preserves complete client pagination fallback.
    const fallback = WorkflowRunGetResultV1Schema.parse(await owner.execute({
      actionId: 'workflow.run.get', input: { runId }, context: { surface: 'cli' },
    }));
    expect(observedGetOps.at(-1)).toEqual({ operation: 'get', runId, includeUsage: true });
    expect(invocationListCalls).toBe(2);
    expect(fallback.usage).toEqual({ inputTokens: 150, outputTokens: 20 });

    // 4) Explicit includeUsage: false omits storage includeUsage and reads 0 invocation pages.
    serveSummary = true;
    invocationListCalls = 0;
    const excluded = WorkflowRunGetResultV1Schema.parse(await owner.execute({
      actionId: 'workflow.run.get', input: { runId, includeUsage: false }, context: { surface: 'cli' },
    }));
    expect(observedGetOps.at(-1)).toEqual({ operation: 'get', runId });
    expect(invocationListCalls).toBe(0);
    expect(excluded.usage).toBeUndefined();
  });

  it('admits a completed parallel sibling as a replay prerequisite and omits downstream work', async () => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const snapshot = acceptedSnapshotResult.snapshot;
    const leaf = (id: string, text = id) => ({
      kind: 'step', id, document: { text, references: [], attachments: [] }, input: [], result: { kind: 'text' },
    });
    const parallel = {
      kind: 'parallel', id: 'release', failurePolicy: 'collect_outcomes',
      branches: [
        { id: 'notes', blocks: [leaf('write-notes')] },
        { id: 'ci', blocks: [leaf('check-ci')] },
      ],
    };
    const normalize = (blocks: readonly unknown[]) => {
      const { normalizedDefinition } = validateWorkflowDefinition({ ...definition, blocks });
      if (!normalizedDefinition) throw new Error('parallel_definition_fixture_invalid');
      return normalizedDefinition;
    };
    const draft = normalize([parallel, leaf('publish')]);
    const revised = normalize([{ ...parallel, branches: [
      { id: 'notes', blocks: [leaf('write-notes', 'Release notes with exclusions')] }, parallel.branches[1],
    ] }, leaf('publish')]);
    const source = runSnapshot();
    source.run = { ...source.run, state: 'failed', sourceArtifactId: 'def-1' };
    source.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      acceptedSnapshot: WorkflowAcceptedSnapshotV1Schema.parse({
        ...snapshot, source: { kind: 'inline', sourceArtifactId: 'def-1' }, definition: draft, authoredDefinition: draft,
      }),
    }));
    const root = storedRootInvocation(source);
    type Progress = ReturnType<typeof WorkflowProgressEnvelopeV1Schema.parse>;
    const rows = new Map([[root.index.id, root]]);
    const add = (
      id: string, parentRecordId: string, memberOrdinal: string, lifecycle: WorkflowRunInvocationIndexV1['lifecycle'],
      progress: Pick<Progress, 'invocationPath' | 'blockKind' | 'frame' | 'container' | 'result'>,
    ) => {
      const index = WorkflowRunInvocationIndexV1Schema.parse({
        ...root.index, id, parentRecordId, memberOrdinal, lifecycle, sequence: String(rows.size),
      });
      const fact = WorkflowProgressEnvelopeV1Schema.parse({
        ...progress, kind: 'happier.workflow-progress.v1', logicalInvocationRecordId: id, attempt: index.attempt,
      });
      const contentEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId,
          recordId: id, parentRecordId, memberOrdinal, sequence: index.sequence, attempt: index.attempt },
        progress: fact,
      }));
      rows.set(id, { index, progress: fact, contentEnvelope });
    };
    add('parallel', root.index.id, '0', 'failed', {
      invocationPath: { blockId: 'release', scope: [] }, blockKind: 'parallel',
      container: { kind: 'parallel', nextBranchOrdinal: '2' },
    });
    const branch = (branchId: string) => [{ kind: 'branch' as const, blockId: 'release', branchId }];
    const fromOccurrencePath = { blockId: 'write-notes', scope: branch('notes') };
    for (const [ordinal, branchId, lifecycle] of [['0', 'notes', 'failed'], ['1', 'ci', 'completed']] as const) {
      add(branchId, 'parallel', ordinal, lifecycle, {
        invocationPath: { blockId: 'release', scope: branch(branchId) }, blockKind: 'parallel',
        frame: { ownerBlockId: 'release', source: { kind: 'branch', branchId } },
        container: { kind: 'body', nextBlockOrdinal: lifecycle === 'completed' ? '1' : '0' },
      });
    }
    add('notes-attempt', 'notes', '0', 'failed', { invocationPath: fromOccurrencePath, blockKind: 'step' });
    add('ci-attempt', 'ci', '0', 'completed', {
      invocationPath: { blockId: 'check-ci', scope: branch('ci') }, blockKind: 'step', result: 'CI passed',
    });
    add('publish-attempt', root.index.id, '1', 'completed', {
      invocationPath: { blockId: 'publish', scope: [] }, blockKind: 'step', result: 'published',
    });
    const destinationRunId = '77777777-7777-4777-8777-777777777777';
    const openedIds: string[] = [];
    let indexPages = 0;
    let progressPages = 0;
    let pointReads = 0;
    let written: Readonly<Record<string, unknown>> | undefined;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({ execute: async operation => {
        if (operation.operation === 'get' && operation.runId === runId) return source;
        if (operation.operation === 'get') throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
        if (operation.operation === 'invocations.list') {
          if (!operation.progressEnvelopes) {
            indexPages += 1;
            return { invocations: [...rows.values()].map(row => row.index), parentRevision: 0 };
          }
          progressPages += 1;
          const ids = new Set(Array.isArray(operation.invocationIds) ? operation.invocationIds : []);
          const selected = [...rows.values()].filter(row => ids.has(row.index.id));
          openedIds.push(...selected.map(row => row.index.id));
          return { invocations: selected.map(row => row.index), parentRevision: 0,
            progressEnvelopesByInvocationId: Object.fromEntries(selected.map(row => [row.index.id, row.contentEnvelope])) };
        }
        if (operation.operation === 'invocations.get') {
          pointReads += 1;
          openedIds.push(operation.invocationId);
          const row = rows.get(operation.invocationId);
          if (!row) throw new Error('unknown_fixture_invocation');
          return { invocation: { index: row.index, contentEnvelope: row.contentEnvelope, parentRevision: 0 } };
        }
        if (operation.operation === 'admit') {
          written = operation;
          return { kind: 'created', run: { ...source.run, id: destinationRunId } };
        }
        throw new Error('unexpected_storage_operation');
      } }),
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: snapshot.workspaceTarget }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const input = WorkflowRunStartRequestV1Schema.parse({
      runId: destinationRunId,
      source: { kind: 'inline', sourceArtifactId: 'def-1', definition: revised,
        replay: { intent: 'from_occurrence', runId, sourceAttemptId: 'notes-attempt', fromOccurrencePath } },
    });
    await expect(owner.execute({ actionId: 'workflow.run.start', input, context: {
      surface: 'ui', authority: 'present_user', callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine', machineId: 'machine-a', project: { machineId: 'machine-a', directory: '/repo' } },
    } })).resolves.toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: destinationRunId },
      envelope: parseWorkflowStoredContentEnvelopeV1(String(written?.acceptedEnvelope)),
    });
    if (opened.kind !== 'available' || !('executionSeed' in opened.content) || !opened.content.executionSeed?.source) {
      throw new Error('destination_seed_unavailable');
    }
    const facts = opened.content.executionSeed.source.facts;
    expect(facts.find(fact => fact.index.id === 'ci')).toMatchObject({ index: { lifecycle: 'completed' } });
    expect(facts.find(fact => fact.index.id === 'ci-attempt')).toMatchObject({ progress: { result: 'CI passed' } });
    expect(openedIds).not.toContain('publish-attempt');
    expect({ indexPages, progressPages, pointReads }).toEqual({ indexPages: 1, progressPages: 1, pointReads: 0 });
  });

  it.each(['inline', 'saved_changed', 'saved_unchanged', 'saved_stale_revision'] as const)(
    'carries forward inherited prefix outputs when replaying a Run that was itself a replay (R11; target: %s)', async target => {
    if (!acceptedSnapshotResult.ok) throw new Error('snapshot_fixture_failed');
    const snapshot = acceptedSnapshotResult.snapshot;
    const draft = validateWorkflowDefinition({ ...definition, blocks: ['Prepare', 'Evaluate', 'Report'] }).normalizedDefinition!;
    const [prepare, evaluate, report] = draft.blocks;
    const revisedDraft = validateWorkflowDefinition({
      ...draft,
      blocks: [prepare!, evaluate!, { ...report!, document: { text: 'Report revised', references: [], attachments: [] } }],
    }).normalizedDefinition!;

    const replayBId = '88888888-8888-4888-8888-888888888888';
    const replayCId = '99999999-9999-4999-8999-999999999999';

    // Run A's facts embedded in Replay B's accepted executionSeed (B started at `evaluate`, skipping `prepare`).
    const rootAIndex = WorkflowRunInvocationIndexV1Schema.parse({
      id: 'a-root', runId, parentRecordId: null, memberOrdinal: '0', attempt: '0',
      contentRevision: '1', sequence: '0', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', lifecycle: 'completed',
    });
    const prepareAIndex = WorkflowRunInvocationIndexV1Schema.parse({
      ...rootAIndex, id: 'a-prepare', parentRecordId: rootAIndex.id, memberOrdinal: '0', sequence: '1',
    });
    const evaluateAIndex = WorkflowRunInvocationIndexV1Schema.parse({
      ...rootAIndex, id: 'a-evaluate', parentRecordId: rootAIndex.id, memberOrdinal: '1', sequence: '2',
    });

    const replayBSource = runSnapshot();
    const savedRevision = { headerVersion: 2, bodyVersion: 2 };
    let selectedSavedRevision = savedRevision;
    let selectedSavedDefinition = draft;
    replayBSource.run = { ...replayBSource.run, id: replayBId, state: 'failed', sourceArtifactId: 'def-1' };
    replayBSource.keyCensus = { ...replayBSource.keyCensus, runId: replayBId };
    replayBSource.acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: replayBId },
      acceptedSnapshot: WorkflowAcceptedSnapshotV1Schema.parse({
        ...snapshot,
        // B was a draft replay: its accepted source has no comparable saved revision.
        source: { kind: 'inline', sourceArtifactId: 'def-1' },
        definition: draft,
        authoredDefinition: draft,
        executionSeed: {
          kind: 'replay',
          fromOccurrencePath: { scope: [], blockId: evaluate!.id },
          source: {
            seededFromRunId: runId,
            sourceAttemptId: evaluateAIndex.id,
            definition: draft,
            frozenChildren: {},
            inputs: snapshot.inputs,
            facts: [
              { index: rootAIndex, progress: { invocationPath: { scope: [], blockId: '$root' }, attempt: '0', blockKind: 'root' } },
              { index: prepareAIndex, progress: { invocationPath: { scope: [], blockId: prepare!.id }, attempt: '0', blockKind: 'step', result: 'prepare-from-A' } },
              { index: evaluateAIndex, progress: { invocationPath: { scope: [], blockId: evaluate!.id }, attempt: '0', blockKind: 'step' } },
            ],
          },
        },
      }),
    }));

    // Replay B physically executed only $root, evaluate (ordinal 1), and report (ordinal 2).
    const rootB = storedRootInvocation(replayBSource);
    const rootBIndex = WorkflowRunInvocationIndexV1Schema.parse({ ...rootB.index, id: 'b-root', runId: replayBId });
    const evaluateBIndex = WorkflowRunInvocationIndexV1Schema.parse({
      ...rootBIndex, id: 'b-evaluate', parentRecordId: rootBIndex.id, memberOrdinal: '1', sequence: '1', lifecycle: 'completed',
    });
    const reportBIndex = WorkflowRunInvocationIndexV1Schema.parse({
      ...rootBIndex, id: 'b-report', parentRecordId: rootBIndex.id, memberOrdinal: '2', sequence: '2', lifecycle: 'failed',
    });
    const replayBRows = [
      { index: rootBIndex, progress: { ...rootB.progress, logicalInvocationRecordId: rootBIndex.id } },
      {
        index: evaluateBIndex,
        progress: WorkflowProgressEnvelopeV1Schema.parse({
          kind: 'happier.workflow-progress.v1', invocationPath: { scope: [], blockId: evaluate!.id }, attempt: '0',
          blockKind: 'step', logicalInvocationRecordId: evaluateBIndex.id, result: 'evaluate-from-B',
        }),
      },
      {
        index: reportBIndex,
        progress: WorkflowProgressEnvelopeV1Schema.parse({
          kind: 'happier.workflow-progress.v1', invocationPath: { scope: [], blockId: report!.id }, attempt: '0',
          blockKind: 'step', logicalInvocationRecordId: reportBIndex.id,
        }),
      },
    ];
    const progressEnvelopesByInvocationId = Object.fromEntries(replayBRows.map(({ index, progress }) => [
      index.id,
      serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain',
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId: replayBId,
          recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId,
          memberOrdinal: index.memberOrdinal, attempt: index.attempt },
        progress,
      })),
    ]));

    let written: Readonly<Record<string, unknown>> | undefined;
    const owner = createWorkflowAccountRunActionOwner({
      ...ownerDeps({
        execute: async operation => {
          if (operation.operation === 'get') {
            if (operation.runId === replayBId) return replayBSource;
            throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
          }
          if (operation.operation === 'invocations.list') {
            const ids = Array.isArray(operation.invocationIds) ? new Set(operation.invocationIds) : null;
            const selected = replayBRows.filter(row => ids === null || ids.has(row.index.id));
            return {
              invocations: selected.map(row => row.index),
              ...(operation.progressEnvelopes ? { progressEnvelopesByInvocationId: Object.fromEntries(
                selected.map(row => [row.index.id, progressEnvelopesByInvocationId[row.index.id]]),
              ) } : {}),
              parentRevision: 0,
            };
          }
          if (operation.operation === 'invocations.get') {
            const index = replayBRows.find(row => row.index.id === operation.invocationId)?.index;
            if (!index) throw new Error('unknown_fixture_invocation');
            return { invocation: { index, contentEnvelope: progressEnvelopesByInvocationId[index.id], parentRevision: 0 } };
          }
          if (operation.operation === 'admit') {
            written = operation;
            return { kind: 'created', run: { ...runSnapshot().run, id: replayCId, sourceArtifactId: 'def-1' } };
          }
          throw new Error('unexpected_storage_operation');
        },
      }),
      definitions: { get: async () => ({ definitionId: 'def-1', revision: selectedSavedRevision,
        definition: selectedSavedDefinition, metadata: { title: 'Release notes' } }) },
      prepareWorkspace: async () => ({ ok: true, workspaceTarget: snapshot.workspaceTarget }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });

    const input = WorkflowRunStartRequestV1Schema.parse({
      runId: replayCId,
      source: {
        kind: 'inline',
        sourceArtifactId: 'def-1',
        definition: revisedDraft,
        replay: {
          runId: replayBId,
          intent: 'from_occurrence',
          fromOccurrencePath: { scope: [], blockId: report!.id },
          sourceAttemptId: reportBIndex.id,
        },
      },
    });
    const context = {
      surface: 'ui' as const, authority: 'present_user' as const, callerPermissionMode: 'default',
      externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a',
        project: { machineId: 'machine-a', directory: '/repo' } },
    };

    let selectedInput = input;
    if (target !== 'inline') {
      selectedSavedDefinition = target === 'saved_unchanged' ? draft : revisedDraft;
      if (target === 'saved_stale_revision') selectedSavedRevision = { headerVersion: 3, bodyVersion: 3 };
      selectedInput = WorkflowRunStartRequestV1Schema.parse({ ...input, source: {
        ...input.source,
        // Target revision selects the authorized saved definition, not these inline bytes.
        definition: draft,
        replay: { runId: replayBId, intent: 'from_occurrence', fromOccurrencePath: { scope: [], blockId: report!.id },
          sourceAttemptId: reportBIndex.id, targetRevision: savedRevision },
      } });
    }
    if (target === 'saved_unchanged' || target === 'saved_stale_revision') {
      await expect(owner.execute({ actionId: 'workflow.run.start', input: selectedInput, context }))
        .rejects.toMatchObject({ code: 'currentness_conflict' });
      expect(written).toBeUndefined();
      return;
    }
    await expect(owner.execute({ actionId: 'workflow.run.start', input: selectedInput, context }))
      .resolves.toMatchObject({ admission: 'created' });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: replayCId },
      envelope: parseWorkflowStoredContentEnvelopeV1(String(written?.acceptedEnvelope)),
    });
    if (opened.kind !== 'available' || !('executionSeed' in opened.content) || !opened.content.executionSeed?.source) {
      throw new Error('destination_seed_unavailable');
    }
    const seedFacts = opened.content.executionSeed.source.facts;
    expect(seedFacts.map(({ index, progress }) => ({
      runId: index.runId,
      parentRecordId: index.parentRecordId,
      blockId: progress.invocationPath.blockId,
      result: progress.result,
    }))).toEqual(expect.arrayContaining([
      { runId: replayBId, parentRecordId: null, blockId: '$root', result: undefined },
      { runId: replayBId, parentRecordId: rootBIndex.id, blockId: prepare!.id, result: 'prepare-from-A' },
      { runId: replayBId, parentRecordId: rootBIndex.id, blockId: evaluate!.id, result: 'evaluate-from-B' },
      { runId: replayBId, parentRecordId: rootBIndex.id, blockId: report!.id, result: undefined },
    ]));
  });
});
