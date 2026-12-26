import { installationRecipientAnswerFixture } from '../machines/identity/installationRecipientV1.testkit.js';
import { describe, expect, it } from 'vitest';
import * as externalActionApi from './externalActionApi.js';
import { API_TOKEN_FULL_GRANT_V1, ApiTokenGrantV1Schema } from '../auth/apiTokenGrant.js';
import { SessionActionRpcOriginV1Schema } from '../rpc/socket.js';
import tweetnacl from 'tweetnacl';
import { signMachineInstallationProof } from '../machines/identity/installationIdentity.js';
import { computeExternalActionRequestEnvelopeDigestV1 } from './externalActionExecutionAuthorization.js';
import { isApprovalDecisionReviewerBindingV1, readExternalActionBindingAuthority } from './externalActionBindingAuthority.js';
import { projectActionExecuteFailure, projectUnexpectedActionFailureV1 } from './actionExecutionResult.js';
import { SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1 } from './actionIds.js';
import { DATABASE_STATEMENT_RUN_ACTION_ID_V1 } from './actionIdsDatabaseV1.js';
import { parseQualifiedPluginActionId } from '../plugins/actions/qualifiedActionId.js';
import { DeploymentTeardownInputV1Schema } from '../deployments/deploymentActionsV1.js';
import { DEPLOYMENT_BACKUP_ACTION_IDS_V1, DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1,
  DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 } from '../deployments/deploymentActionIdsV1.js';

it('presents an unadmitted Action without claiming a creation and preserves unknown outcomes', () => {
  const refused = projectUnexpectedActionFailureV1(false, 'managed-delete');
  expect(refused).toMatchObject({ ok: false, errorCode: 'action_not_admitted', details: { requestId: 'managed-delete' } });
  expect(refused.error).toBe('The Action was not admitted; nothing was changed.');
  const unknown = projectUnexpectedActionFailureV1(null, 'managed-delete');
  expect(unknown).toMatchObject({ ok: false, errorCode: 'action_outcome_unknown', details: { requestId: 'managed-delete' } });
  expect(unknown.error).not.toMatch(/nothing was (?:changed|created)/i);
});

it('requires an explicit closed acknowledgement for private Machine npm acquisition', () => {
  const nativePurpose = 'machine_npm_profile_acquisition';
  const request = externalActionApi.ExternalActionExecutionAuthorizationVerifyRequestV1Schema;
  expect(request.safeParse({ v: 1, nativePurpose, admittedMachineRole: 'use' }).success).toBe(true);
  expect(request.safeParse({ v: 1, nativePurpose: 'unknown' }).success).toBe(false);
  expect(request.safeParse({ v: 1, nativePurpose, extra: true }).success).toBe(false);
  const response = externalActionApi.ExternalActionMachineNpmProfileAdmissionResponseV1Schema;
  expect(response.safeParse({ ok: true }).success).toBe(false);
  expect(response.safeParse({ ok: true, nativePurpose }).success).toBe(true);
  expect(response.safeParse({ ok: false, nativePurpose, code: 'access_denied', requiredRole: 'manage' }).success).toBe(true);
  expect(response.safeParse({ ok: false, nativePurpose, code: 'access_denied', requiredRole: 'use' }).success).toBe(false);
});

it('preserves the optional Home-admitted Machine role in the closed signed-root contract', () => {
  const binding = { serverIdentityId: 'home', accountId: 'member', authentication: { kind: 'account', tokenEpoch: 0 },
    machineId: 'controller', installationId: 'installed', custodianAccountId: 'owner', actionId: 'deployments.deploy',
    requestId: 'stored-redeploy', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({
      v: 1, requestId: 'stored-redeploy', target: { kind: 'machine', machineId: 'controller' },
      input: { serverId: 'home', environmentId: 'environment', targetLinkId: 'runtime' },
    }), target: { kind: 'machine', machineId: 'controller' } };
  const schema = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema;
  expect(schema.parse(binding)).toEqual(binding);
  for (const admittedMachineRole of ['use', 'manage'] as const) {
    expect(schema.parse({ ...binding, admittedMachineRole })).toEqual({ ...binding, admittedMachineRole });
  }
  expect(schema.safeParse({ ...binding, admittedMachineRole: 'owner' }).success).toBe(false);
});

it('signs a sealed Session start for a person or for their work on that computer, and for nothing else', () => {
  const target = { kind: 'machine', machineId: 'shared' };
  const schema = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema;
  const start = (authentication: unknown) => schema.safeParse({ serverIdentityId: 'home', accountId: 'guest', authentication,
    accountEncryptionMode: 'e2ee', machineId: 'shared', installationId: 'installed', custodianAccountId: 'owner',
    actionId: 'session.spawn_new', requestId: 'step', requestEnvelopeDigest: 'a'.repeat(43), target,
    restrictedTarget: true, restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [] }).success;
  expect(start({ kind: 'account', tokenEpoch: 1 })).toBe(true);
  expect(start({ kind: 'terminal', tokenEpoch: 1 })).toBe(true);
  expect(start({ kind: 'api_token', tokenEpoch: 1 })).toBe(false);
  expect(start(undefined)).toBe(false);
});

it('binds the confirmed foreign Workflow Start to its exact Run without an independent timeout', () => {
  const target = { kind: 'machine', machineId: 'controller' };
  const runId = '11111111-1111-4111-8111-111111111111';
  const envelope = { v: 1, requestId: 'approved-start', target, input: { runId } };
  const workflowRequesterConfirmation = {
    runId, inputDigest: 'a'.repeat(43),
    requesterDisclosure: { custodianAccountId: 'owner', effectiveAccessClass: 'full' },
  };
  const binding = {
    serverIdentityId: 'home', accountId: 'requester', authentication: { kind: 'account', tokenEpoch: 0 },
    machineId: target.machineId, installationId: 'installed', custodianAccountId: 'owner',
    actionId: 'workflow.run.start', requestId: envelope.requestId, target,
    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(
      externalActionApi.ExternalActionRequestEnvelopeSchema.parse(envelope)),
    workflowRequesterConfirmation,
  };
  const mint = { v: 1, machineId: target.machineId, envelope, workflowRequesterConfirmation };
  const request = externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema;
  expect(request.parse(mint)).toEqual(mint);
  const signedRoot = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema;
  expect(signedRoot.parse(binding)).toEqual(binding);
  expect(signedRoot.safeParse({ ...binding, actionId: 'session.spawn_new' }).success).toBe(false);
  expect(request.safeParse({ ...mint, executionAuthorization: { v: 1, token: 'signed', binding } }).success).toBe(false);
  expect(signedRoot.safeParse({ ...binding,
    workflowRequesterConfirmation: { ...workflowRequesterConfirmation, expiresAtMs: Number.MAX_SAFE_INTEGER },
  }).success).toBe(false);
  for (const code of ['workflow_requester_confirmation_required', 'approval_stale'] as const) {
    const refusal = externalActionApi.projectExternalActionHttpError(code, envelope.requestId);
    expect(refusal.statusCode).toBe(409);
    expect(externalActionApi.projectExternalActionHttpFailureV1(refusal.payload))
      .toMatchObject({ errorCode: code, effectAttempted: false });
  }
});
import { WorkflowApprovedOperationV1Schema } from './approvedOperationV1.js';
import { getActionSpec } from './actionSpecs.js';
import { normalizeActionsSettingsV1 } from './actionSettings.js';
import { resolveActionApprovalRouting } from './actionApprovalPolicy.js';

const invocationGrant = ApiTokenGrantV1Schema.parse({ v: 1, actions: { families: [], ids: ['session.title.set'] },
  targets: { sessions: [], machines: ['machine-1'] }, approve: false, origins: [], models: null, permissionModes: null, create: null });

it('accepts a foreign Workflow Start confirmation whatever class the receiving installation has', () => {
  const target = { kind: 'machine', machineId: 'controller' };
  const runId = '22222222-2222-4222-8222-222222222222';
  const envelope = { v: 1, requestId: 'restricted-installation-start', target, input: { runId } };
  const confirmationFor = (effectiveAccessClass: 'full' | 'restricted') => ({
    runId, inputDigest: 'a'.repeat(43), requesterDisclosure: { custodianAccountId: 'owner', effectiveAccessClass },
  });
  const rootFor = (effectiveAccessClass: 'full' | 'restricted', restrictedTarget: boolean) => ({
    serverIdentityId: 'home', accountId: 'requester', authentication: { kind: 'account', tokenEpoch: 0 },
    machineId: target.machineId, installationId: 'installed', custodianAccountId: 'owner',
    actionId: 'workflow.run.start', requestId: envelope.requestId, target,
    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(
      externalActionApi.ExternalActionRequestEnvelopeSchema.parse(envelope)),
    workflowRequesterConfirmation: confirmationFor(effectiveAccessClass),
    ...(restrictedTarget ? { restrictedTarget: true as const } : {}),
  });
  const signedRoot = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema;
  expect(signedRoot.safeParse(rootFor('full', true)).success, 'Full requester, Restricted installation').toBe(true);
  expect(signedRoot.safeParse(rootFor('restricted', true)).success, 'Restricted requester').toBe(true);
  expect(signedRoot.safeParse(rootFor('full', false)).success, 'Full requester, Full installation').toBe(true);
});

it('admits Workflow preview and reviewed Move roots without admitting unrelated deployment roots', () => {
  for (const actionId of ['deployments.environments.create', 'deployments.prepare',
    'deployments.deploy', 'deployments.rollback', 'deployments.promote', 'deployments.teardown',
    'deployments.environments.update', 'deployments.health.read', 'deployments.targets.link',
    'projects.readiness.read']) {
    expect(externalActionApi.isExternalActionWorkflowActionIdV1(actionId), actionId).toBe(true);
  }
  expect(externalActionApi.isExternalActionMachineWorkflowActionIdV1('projects.readiness.read')).toBe(true);
  for (const actionId of ['deployments.cancel', 'deployments.targets.unlink', 'deployments.environments.delete']) {
    expect(externalActionApi.isExternalActionWorkflowActionIdV1(actionId), actionId).toBe(false);
  }
});

it('refuses Workflow-origin Artifact and Session public-link creation', () => {
  expect(externalActionApi.isExternalActionWorkflowActionIdV1('artifact.public_link.create')).toBe(false);
  expect(externalActionApi.isExternalActionWorkflowActionIdV1('session.public_link.create')).toBe(false);
});

it('admits the native backup and restore family as installed Workflow roots', () => {
  for (const actionId of [...DEPLOYMENT_BACKUP_ACTION_IDS_V1, DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1]) {
    expect(externalActionApi.isExternalActionMachineWorkflowActionIdV1(actionId), actionId).toBe(true);
  }
  expect(externalActionApi.isExternalActionWorkflowActionIdV1(DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1)).toBe(false);
});

it('admits an owned Workflow preview teardown through exact approval while retaining irreversible Ask', () => {
  const actionId = 'deployments.teardown';
  const input = DeploymentTeardownInputV1Schema.parse({ serverId: 'home', environmentId: 'owned-preview',
    expectedRevision: 3, targetLinkId: 'preview-runtime', expectedTargetLinkRevision: 2, requestKey: 'preview-cleanup',
    contentArtifactId: 'preview-content', contentHeaderVersion: 1, contentBodyVersion: 1, reason: 'previewClosed' });
  const workflowActionOrigin = { runId: 'owned-preview-workflow', requestId: input.requestKey };
  const envelope = externalActionApi.ExternalActionRequestEnvelopeSchema.parse({ v: 1, requestId: input.requestKey,
    target: { kind: 'machine', machineId: 'controller' }, input });
  const requestEnvelopeDigest = computeExternalActionRequestEnvelopeDigestV1(envelope);
  const signing = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(39));
  const installationProof = signMachineInstallationProof({ privateKey: signing.secretKey,
    payload: { version: 1, accountId: 'owner', machineId: 'controller', installationId: 'installed',
      externalActionOrigin: { homeId: input.serverId, actionId, requestId: input.requestKey,
        requestEnvelopeDigest, origin: workflowActionOrigin } } });
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.parse({ v: 1,
    machineId: 'controller', envelope, workflowActionOrigin, installationProof }).workflowActionOrigin)
    .toEqual(workflowActionOrigin);
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.parse({
    accountId: 'owner', authentication: { kind: 'account', tokenEpoch: 7 }, serverIdentityId: input.serverId,
    machineId: 'controller', custodianAccountId: 'owner', installationId: 'installed', actionId,
    requestId: input.requestKey, requestEnvelopeDigest, target: envelope.target,
    environmentId: input.environmentId, workflowActionOrigin,
  }).environmentId).toBe(input.environmentId);

  const spec = getActionSpec(actionId);
  const settings = normalizeActionsSettingsV1({ v: 1, actions: {} });
  const context = { surface: 'agent', authority: 'account_automation' } as const;
  expect(spec.irreversible).toBe(true);
  expect(resolveActionApprovalRouting({ actionId, spec, input, settings, context }).required).toBe(true);
  const nativeReview = resolveActionApprovalRouting({ actionId, spec, input, settings,
    context: { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } });
  expect(nativeReview.required).toBe(false);
  expect(nativeReview.uiConfirmationRequired).toBe(true);
  const approvedOperation = WorkflowApprovedOperationV1Schema.parse({ parent: { actionId, input },
    approvedBy: { accountId: 'owner' }, steps: [{ actionId, input }] });
  expect(resolveActionApprovalRouting({ actionId, spec, input, settings, context, approvedOperation }).required).toBe(false);
  expect(resolveActionApprovalRouting({ actionId, spec, input: { ...input, environmentId: 'unrelated-preview' },
    settings, context, approvedOperation }).required).toBe(true);
});

it('binds own-server teardown preparation to its Home-issued receipt candidate', () => {
  const binding = { accountId: 'owner', authentication: { kind: 'account', tokenEpoch: 7 }, serverIdentityId: 'home',
    machineId: 'controller', custodianAccountId: 'owner', installationId: 'installed', actionId: 'deployments.teardown',
    requestId: 'cleanup', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'controller' },
    environmentId: 'environment', deploymentCandidatePublication: { environmentId: 'environment',
      source: { id: 'source', revision: 1 }, contentArtifactId: 'receipt-candidate' } };
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse(binding).success).toBe(true);
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse({ ...binding,
    deploymentCandidatePublication: { ...binding.deploymentCandidatePublication, environmentContentArtifactId: 'other' } }).success).toBe(false);
});

it('binds current edge read authority to its authenticated controller without inventing a deployment receipt', () => {
  const admission = { actionId: 'deployments.health.current', environmentId: 'environment', targetLinkId: 'runtime', machineId: 'controller' };
  const binding = { serverIdentityId: 'home', accountId: 'reader', authentication: { kind: 'account', tokenEpoch: 0 },
    machineId: 'controller', installationId: 'installed', custodianAccountId: 'owner', actionId: admission.actionId,
    requestId: 'current-edge', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1({
      v: 1, requestId: 'current-edge', target: { kind: 'machine', machineId: 'controller' },
      input: { serverId: 'home', environmentId: 'environment', targetLinkId: 'runtime', machineId: 'controller' },
    }),
    target: { kind: 'machine', machineId: 'controller' }, deploymentReadAdmission: admission };
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse(binding).success).toBe(true);
  for (const deploymentReadAdmission of [undefined, { ...admission, machineId: 'another-controller' },
    { ...admission, actionId: 'deployments.logs.read' }]) {
    expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse({ ...binding, deploymentReadAdmission }).success).toBe(false);
  }
});

it('binds a receipt-shaped platform log read to its executing receiver without inventing a Machine selector', () => {
  // COR4-164 (#164): the app and agent read Vercel Build logs with only Environment, receipt and kind.
  const admission = { actionId: 'deployments.logs.read' as const, environmentId: 'cmwix9v2x01nkmc06m8j4yhmg',
    deploymentId: 'cmwixfeut01rvmc06a7jyn1yo', kind: 'build' as const };
  const binding = { serverIdentityId: 'home', accountId: 'owner', authentication: { kind: 'account' as const, tokenEpoch: 0 },
    machineId: 'controller', installationId: 'installed', custodianAccountId: 'owner', actionId: admission.actionId,
    requestId: 'platform-log', requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'machine' as const, machineId: 'controller' }, deploymentReadAdmission: admission };
  const schema = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema;

  expect(schema.safeParse(binding).success).toBe(true);
  expect(schema.safeParse({ ...binding, deploymentReadAdmission: { ...admission, machineId: 'controller',
    installationId: 'installed' } }).success).toBe(true);
  for (const deploymentReadAdmission of [{ ...admission, machineId: 'another-controller' },
    { ...admission, machineId: 'controller', installationId: 'another-installation' }]) {
    expect(schema.safeParse({ ...binding, deploymentReadAdmission }).success).toBe(false);
  }
  expect(schema.safeParse({ ...binding, target: { kind: 'machine', machineId: 'another-controller' } }).success).toBe(false);
});

it('binds a semantic managed database operation to its generic Action target', () => {
  const action = parseQualifiedPluginActionId(DATABASE_STATEMENT_RUN_ACTION_ID_V1);
  if (!action) throw new Error('Expected the canonical database Action identity');
  const admission = { actionId: 'action.invoke' as const, action, access: 'read' as const,
    environmentId: 'environment', targetLinkId: 'managed-data', databaseTarget: { kind: 'managed_deployment',
      environment: { serverId: 'home', projectSourceId: 'source', environmentId: 'environment' },
      targetLinkId: 'managed-data', contribution: { pluginId: 'happier.deploy.neon', contributionId: 'database' },
      platformProjectId: 'project', branchId: 'branch', database: 'neondb' } };
  const binding = { serverIdentityId: 'home', accountId: 'reader', authentication: { kind: 'account' as const, tokenEpoch: 0 },
    machineId: 'controller', installationId: 'installed', custodianAccountId: 'owner', actionId: 'action.invoke',
    requestId: 'managed-query', requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'machine' as const, machineId: 'controller' }, deploymentReadAdmission: admission };
  const schema = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema;

  expect(schema.safeParse(binding).success).toBe(true);
  expect(schema.safeParse({ ...binding, target: { kind: 'machine', machineId: 'another-controller' } }).success).toBe(false);
  expect(schema.safeParse({ ...binding, deploymentReadAdmission: { ...admission, actionId: 'deployments.data.query' } }).success).toBe(false);

  const terminal = { ...binding, authentication: { kind: 'terminal' as const, tokenEpoch: 0 } };
  expect(readExternalActionBindingAuthority(schema.parse(terminal))).toBe('account_automation');
  const signedPerson = schema.parse({ ...terminal, terminalDatabasePerson: true });
  expect(readExternalActionBindingAuthority(signedPerson)).toBe('present_user');
  expect(readExternalActionBindingAuthority(signedPerson, 'account_automation')).toBe('account_automation');
  expect(readExternalActionBindingAuthority({ ...signedPerson, sessionActionSource: {} })).toBe('account_automation');
  expect(isApprovalDecisionReviewerBindingV1(signedPerson)).toBe(false);
  expect(schema.safeParse({ ...signedPerson, deploymentReadAdmission: undefined }).success).toBe(false);
});

it("keeps the person of a terminal's Resume only where no Session or other Action caused it", () => {
  const schema = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema;
  const terminal = { serverIdentityId: 'home', accountId: 'guest', authentication: { kind: 'terminal' as const, tokenEpoch: 0 },
    machineId: 'shared', installationId: 'installed', custodianAccountId: 'owner', actionId: 'session.open',
    requestId: 'resume', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine' as const, machineId: 'shared' } };
  expect(readExternalActionBindingAuthority(schema.parse(terminal))).toBe('account_automation');
  const person = schema.parse({ ...terminal, terminalDatabasePerson: true });
  expect(readExternalActionBindingAuthority(person)).toBe('present_user');
  expect(isApprovalDecisionReviewerBindingV1(person)).toBe(false);
  expect(schema.safeParse({ ...person, actionId: 'session.stop' }).success).toBe(false);
  expect(schema.safeParse({ ...person, authentication: { kind: 'account', tokenEpoch: 0 } }).success).toBe(false);
});

it('preserves typed automation notices through the closed public success envelope', () => {
  const execution = { ok: true as const, result: { saved: true }, automationNotices: [
    { code: 'action_automation_skipped' as const, reason: 'machine_required', automationId: 'automation', triggerId: 'after', workflowId: 'workflow' },
  ] };
  const envelope = { v: 1, actionId: 'action.invoke', requestId: 'effect', execution };
  expect(externalActionApi.projectExternalActionExecutionResultV1({ ...execution, bridgePrivate: true })).toEqual(execution);
  const prepared = externalActionApi.prepareExternalActionResponseEnvelopeV1(envelope);
  expect(JSON.parse(prepared.body)).toEqual(envelope);
  expect(externalActionApi.parseExternalActionResponseEnvelopeV1(JSON.parse(prepared.body))).toEqual(envelope);
  expect(externalActionApi.ExternalActionExecutionResultV1Schema.safeParse({ ...execution,
    automationNotices: [{ code: 'action_automation_skipped', privateInput: 'secret' }] }).success).toBe(false);
});

it('preserves producer effect evidence through the closed public refusal envelope', () => {
  const failure = { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable' };
  for (const execution of [failure, { ...failure, effectAttempted: false }, { ...failure, effectAttempted: true }]) {
    const envelope = { v: 1, actionId: 'session.spawn_new', requestId: 'refused', execution };
    const prepared = externalActionApi.prepareExternalActionResponseEnvelopeV1(envelope);
    expect(JSON.parse(prepared.body)).toEqual(envelope);
    expect(externalActionApi.parseExternalActionResponseEnvelopeV1(JSON.parse(prepared.body))).toEqual(envelope);
    expect(projectActionExecuteFailure(execution)).toEqual(execution);
    expect(externalActionApi.projectExternalActionExecutionResultV1({ ...execution, bridgePrivate: true })).toEqual(execution);
  }
  for (const execution of [{ ...failure, effectAttempted: 'false' }, { ...failure, undisclosedTransitFact: true }]) {
    expect(() => externalActionApi.prepareExternalActionResponseEnvelopeV1({
      v: 1, actionId: 'session.spawn_new', execution,
    })).toThrow(TypeError);
  }
});

it('binds a signed Workflow Role invocation to its genuine Run and exact Session without a source Session', () => {
  const signing = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(38));
  const workflowActionOrigin = { runId: 'run', requestId: 'role-write', sessionAuthority: {
    authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
    runDepth: 4, runOriginSessionId: 'origin', directory: '/repo', workspaceWrites: 'deny',
  } } as const;
  const request = { v: 1, machineId: 'executor', workflowActionOrigin,
    envelope: externalActionApi.ExternalActionRequestEnvelopeSchema.parse({ v: 1, requestId: 'role-write', target: { kind: 'session', sessionId: 'origin' },
      input: { sessionId: 'origin', roleId: 'builder' } }),
  };
  // The proof's cryptography is Home's boundary; obtain its structural shape
  // from the existing signed-Machine proof owner below.
  const proof = signMachineInstallationProof({ privateKey: signing.secretKey,
    payload: { version: 1, accountId: 'account', machineId: 'executor', installationId: 'installed',
      externalActionOrigin: { homeId: 'home', actionId: 'session.role.set', requestId: 'role-write',
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope), origin: workflowActionOrigin } } });
  const parsed = externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.parse({ ...request, installationProof: proof });
  expect(parsed.workflowActionOrigin).toEqual(workflowActionOrigin);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...request, installationProof: proof,
    workflowActionOrigin: { runId: 'run', requestId: 'role-write' } }).success).toBe(false);
  expect(externalActionApi.ExternalActionWorkflowOriginV1Schema.safeParse({ ...workflowActionOrigin,
    sessionAuthority: { ...workflowActionOrigin.sessionAuthority, sourceSessionId: 'pretend-source' } }).success).toBe(false);
});

it('carries mounted plugin claims in both root envelopes while rejecting authority and unbound claims', () => {
  const mountedBinding = { pluginId: 'happier.inspector', contributionLocalId: 'inspector-app', occurrenceId: 'mounted-occurrence',
    sourceCustody: { kind: 'development', registeredRootId: 'inspector-root' },
    materializationRef: { machineId: 'machine-1', pluginId: 'happier.inspector', materializationId: 'installed-inspector' } };
  const pluginInvocation = { kind: 'mountedPluginSurface', mountedBinding };
  const base = { requestId: 'mounted-request', target: { kind: 'machine', machineId: 'machine-1' } };
  for (const envelope of [{ ...base, v: 1, input: {} }, { ...base, v: 2, payload: { t: 'encrypted', c: 'opaque-input' } }]) {
    expect(externalActionApi.ExternalActionRequestEnvelopeSchema.parse({ ...envelope, pluginInvocation }))
      .toEqual({ ...envelope, pluginInvocation });
    expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...envelope,
      pluginInvocation: { ...pluginInvocation, authority: 'host' } }).success).toBe(false);
    expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...envelope,
      pluginInvocation: { ...pluginInvocation, mountedBinding: { ...mountedBinding, signature: 'claimed-publisher' } } }).success).toBe(false);
    expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...envelope,
      pluginInvocation: { kind: 'hostPresentedComposer', currentComposerIntent: {} } }).success).toBe(false);
    expect(externalActionApi.ExternalActionRequestEnvelopeSchema.parse(envelope)).toEqual(envelope);
  }
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ v: 1, input: {}, pluginInvocation }).success).toBe(false);
});

it('carries finite controller custody beside the unchanged guest root and keeps the named currentness purpose closed', () => {
  expect(externalActionApi.ExternalActionExecutionAuthorizationVerifyRequestV1Schema.parse({ v: 1 })).toEqual({ v: 1 });
  const target = { homeId: 'srv_home', managedId: 'managed', enrolledMachineId: 'guest', expectedIntentRevision: 0,
    controller: { machineId: 'controller', installationId: 'controller-installation' },
    origin: { kind: 'finite-command', actionRequestId: 'original-request' }, reason: 'admitted-work' };
  const binding = { accountId: 'Bob', authentication: { kind: 'account', tokenEpoch: 7 }, serverIdentityId: target.homeId,
    machineId: target.enrolledMachineId, custodianAccountId: 'Alice', installationId: 'guest-installation',
    actionId: 'projects.script.run', requestId: target.origin.actionRequestId, requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'machine', machineId: target.enrolledMachineId } };
  const { installationId: _named, ...wakeKeys } = installationRecipientAnswerFixture({
    publicKey: Buffer.from('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a', 'hex') });
  const authorization = { v: 1, token: 'original-home-root', binding,
    requesterAccountContext: { kind: 'installation_sealed_v1', installationId: binding.installationId, ciphertext: 'guest-box' },
    managedFiniteWake: { target, ...wakeKeys,
      requesterAccountContext: { kind: 'installation_sealed_v1', installationId: target.controller.installationId, ciphertext: 'controller-box' } } };
  expect(externalActionApi.ExternalActionExecutionAuthorizationV1Schema.parse(authorization)).toEqual(authorization);
  const parse = (managedFiniteWake: unknown) => externalActionApi.ExternalActionExecutionAuthorizationV1Schema.safeParse({
    ...authorization, managedFiniteWake,
  }).success;
  expect(parse({ ...authorization.managedFiniteWake, target: { ...target, enrolledMachineId: 'unrelated-guest' } })).toBe(false);
  expect(parse({ ...authorization.managedFiniteWake, target: { ...target,
    origin: { ...target.origin, actionRequestId: 'another-original-root' } } })).toBe(false);
  expect(parse({ ...authorization.managedFiniteWake, requesterAccountContext: authorization.requesterAccountContext })).toBe(false);
  expect(parse({ ...authorization.managedFiniteWake, token: 'second-principal' })).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationV1Schema.safeParse({ ...authorization,
    binding: { ...binding, actionId: 'session.handoff' } }).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationVerifyRequestV1Schema.parse({
    v: 1, managedFiniteWakeTarget: target,
  })).toEqual({ v: 1, managedFiniteWakeTarget: target });
  expect(externalActionApi.ExternalActionExecutionAuthorizationVerifyRequestV1Schema.safeParse({
    v: 1, managedFiniteWakeTarget: { ...target, accountId: 'second-principal' },
  }).success).toBe(false);
});

it('carries closed handoff admission through sealed root and exact Home-root continuation without admitting caller credentials', () => {
  const admission = { sessionId: 'same-session', sourceMachineId: 'source-machine', targetMachineId: 'target-machine' };
  const rootEnvelope = { v: 2, requestId: 'root-request', target: { kind: 'machine', machineId: 'source-machine' },
    payload: { t: 'encrypted', c: 'opaque-original-input' }, handoffAdmission: admission };
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.parse(rootEnvelope)).toEqual(rootEnvelope);
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...rootEnvelope,
    handoffAdmission: { ...admission, token: 'caller-credential' } }).success).toBe(false);
  const origin = SessionActionRpcOriginV1Schema.parse({ v: 1,
    caller: { kind: 'session', sessionId: admission.sessionId, starterDepth: 1, turnDepth: 2 },
    sourceTurnId: 'original-turn', callerPermissionMode: 'read-only', workspaceWrites: 'deny', requestId: 'root-request' });
  const rootAuthorization = { v: 1, token: 'home-issued-original-handoff', binding: {
    accountId: 'requester', authentication: { kind: 'account', tokenEpoch: 7 }, serverIdentityId: 'srv_home',
    machineId: admission.sourceMachineId, custodianAccountId: 'source-custodian', installationId: 'source-installation',
    actionId: 'session.handoff', requestId: 'root-request', requestEnvelopeDigest: 'a'.repeat(43), target: rootEnvelope.target,
    sessionActionOrigin: origin, sessionActionSource: { machineId: admission.sourceMachineId, installationId: 'source-installation' },
    handoffAdmission: { ...admission, sourceInstallationId: 'source-installation', targetInstallationId: 'target-installation' },
  } };
  expect(externalActionApi.ExternalActionExecutionAuthorizationV1Schema.parse(rootAuthorization)).toEqual(rootAuthorization);
  const child = { v: 1, machineId: admission.targetMachineId,
    envelope: { v: 2, requestId: 'root-request', target: { kind: 'machine', machineId: admission.targetMachineId },
      payload: { t: 'encrypted', c: 'opaque-exact-target-prepare' }, handoffAdmission: admission },
    handoffContinuation: { authorization: rootAuthorization, handoffId: 'accepted-handoff' },
  };
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.parse(child)).toEqual(child);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...child,
    sessionActionOrigin: origin, sessionActionSource: rootAuthorization.binding.sessionActionSource,
    installationProof: { version: 1, algorithm: 'ed25519', signature: 'a'.repeat(86) } }).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...child,
    envelope: { ...child.envelope, handoffAdmission: { ...admission, sessionId: 'substituted-session' } } }).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...child,
    handoffContinuation: { ...child.handoffContinuation, managedId: 'unrelated-controller' } }).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...child,
    handoffContinuation: { ...child.handoffContinuation, authorization: {
      ...rootAuthorization, binding: { ...rootAuthorization.binding, handoffAdmission: admission },
    } } }).success).toBe(false);
});

it('retains authenticated Session origin as automation authority and requires its paired installation proof at initial mint', () => {
  const origin = SessionActionRpcOriginV1Schema.parse({ v: 1,
    caller: { kind: 'session', sessionId: 'source', starterDepth: 1, turnDepth: 2 }, sourceTurnId: 'turn',
    callerPermissionMode: 'safe-yolo', workspaceWrites: 'deny', requestId: 'original-request' });
  const authentication = { kind: 'account', tokenEpoch: 7 };
  const principal = { accountId: 'requester', authority: 'account_automation', authentication, sessionActionOrigin: origin };
  expect(externalActionApi.ExternalActionServerPrincipalV1Schema.parse(principal)).toEqual(principal);
  expect(externalActionApi.ExternalActionServerPrincipalV1Schema.safeParse({ ...principal, authority: 'present_user' }).success).toBe(false);
  // Ordinary Account automation is also valid provenance. A Session claim
  // remains bound to its installed origin/proof by the mint framing below.
  expect(externalActionApi.ExternalActionServerPrincipalV1Schema.safeParse({ ...principal, grant: invocationGrant }).success).toBe(false);
  const binding = { accountId: 'requester', authentication, sessionActionOrigin: origin, serverIdentityId: 'srv_home',
    sessionActionSource: { machineId: 'source-machine', installationId: 'source-installation' },
    machineId: 'controller', custodianAccountId: 'requester', installationId: 'installation',
    actionId: 'machines.managed.acquire', requestId: 'original-request', requestEnvelopeDigest: 'a'.repeat(43),
    target: { kind: 'machine', machineId: 'controller' } };
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.parse(binding)).toEqual(binding);
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse({ ...binding,
    requestId: 'different-origin-request' }).success).toBe(false);
  const request = { v: 1, machineId: 'controller', envelope: { v: 1, requestId: 'original-request', target: binding.target, input: {} },
    sessionActionOrigin: origin, sessionActionSource: binding.sessionActionSource,
    installationProof: { version: 1, algorithm: 'ed25519', signature: 'a'.repeat(86) } };
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.parse(request)).toEqual(request);
  const visualRequest = { ...request, machineId: binding.sessionActionSource.machineId,
    envelope: { ...request.envelope, target: { kind: 'session', sessionId: origin.caller.sessionId } } };
  const visualSchema = externalActionApi.externalActionExecutionAuthorizationRequestSchemaForActionV1('session.board.item.upsert');
  expect(visualSchema.parse(visualRequest)).toEqual(visualRequest);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(visualRequest).success).toBe(false);
  expect(externalActionApi.externalActionExecutionAuthorizationRequestSchemaForActionV1('settings.set').safeParse(visualRequest).success).toBe(false);
  expect(visualSchema.safeParse(request).success).toBe(false);
  expect(visualSchema.safeParse({ ...visualRequest, machineId: 'other-machine' }).success).toBe(false);
  expect(visualSchema.safeParse({ ...visualRequest, envelope: { ...visualRequest.envelope,
    target: { kind: 'session', sessionId: 'substituted-session' } } }).success).toBe(false);
  const { installationProof: _proof, ...withoutProof } = request;
  const { sessionActionOrigin: _requestOrigin, ...withoutOrigin } = request;
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(withoutProof).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(withoutOrigin).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...request,
    envelope: { ...request.envelope, requestId: 'other-request' } }).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...request,
    machineId: 'another-controller' }).success).toBe(false);
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...request.envelope, sessionActionOrigin: origin }).success).toBe(false);
});

it.each([
  SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.waitResumeEnable,
  SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.waitResumeCancel,
  SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.checkNow,
])('accepts a signed %s request to address the affected Session', (actionId) => {
  const requestId = 'recover-quota';
  const sessionActionOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1,
    caller: { kind: 'session', sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 },
    sourceTurnId: 'turn', callerPermissionMode: 'safe-yolo', workspaceWrites: 'deny', requestId });
  const sessionActionSource = { machineId: 'source-machine', installationId: 'source-installation' };
  const machineId = 'receiver-machine';
  const signing = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(41));
  const signedRequest = (target: externalActionApi.ExternalActionTargetV1, routedAction: string = actionId) => {
    const envelope = externalActionApi.ExternalActionRequestEnvelopeSchema.parse({
      v: 1, requestId, target, input: { sessionId: 'affected-session' },
    });
    const installationProof = signMachineInstallationProof({
      privateKey: signing.secretKey,
      payload: { version: 1, accountId: 'requester', ...sessionActionSource,
        externalActionOrigin: { homeId: 'home', actionId: routedAction, requestId,
          requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), origin: sessionActionOrigin } },
    });
    return { v: 1, machineId, envelope, sessionActionOrigin, sessionActionSource, installationProof };
  };
  const addressedSession = { kind: 'session', sessionId: 'affected-session' } as const;
  const request = signedRequest(addressedSession);
  const routed = externalActionApi.externalActionExecutionAuthorizationRequestSchemaForActionV1;
  const machineRequest = signedRequest({ kind: 'machine', machineId });
  expect(routed(actionId).parse(machineRequest)).toEqual(machineRequest);
  expect(routed('session.stop').safeParse(signedRequest(addressedSession, 'session.stop')).success).toBe(false);
  expect(routed(actionId).safeParse({ ...request, installationProof: undefined }).success).toBe(false);
  expect(routed(actionId).parse(request)).toEqual(request);
});

it.each(['present_user', 'account_automation'] as const)('keeps signed ordinary Account %s provenance distinct from PAT grants and public input', (authority) => {
  const authentication = { kind: 'account', tokenEpoch: 7,
    evidence: [{ kind: 'home_method', methodId: 'public-key' }] };
  const principal = { accountId: 'requester', authority, authentication };
  const target = { kind: 'machine', machineId: 'controller' };
  const authorization = { v: 1, token: 'home-signed-account-invocation', binding: {
    accountId: 'requester', authentication, serverIdentityId: 'home',
    machineId: 'controller', custodianAccountId: 'custodian', installationId: 'installation',
    actionId: 'machines.managed.acquire', requestId: 'acquire', requestEnvelopeDigest: 'a'.repeat(43), target,
  } };
  expect(externalActionApi.ExternalActionDaemonDispatchRequestSchema.safeParse({
    actionId: 'machines.managed.acquire', envelope: { v: 1, requestId: 'acquire', target, input: {} },
    principal, placement: { machineId: 'controller', target }, executionAuthorization: authorization,
  }).success).toBe(true);
  expect(externalActionApi.ExternalActionExecutionAuthorizationV1Schema.parse(authorization)).toEqual(authorization);
  for (const forged of [
    { ...principal, authority: 'session_runtime' },
    { ...principal, grant: invocationGrant },
    { ...principal, credentialId: 'fake-pat' },
    { ...principal, authentication: { ...authentication, tokenEpoch: -1 } },
    { ...principal, authentication: { ...authentication, evidence: [...authentication.evidence, ...authentication.evidence] } },
  ]) expect(externalActionApi.ExternalActionServerPrincipalV1Schema.safeParse(forged).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse({
    ...authorization.binding, principalId: 'requester', credentialId: 'fake-pat', grant: invocationGrant,
  }).success).toBe(false);
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({
    v: 1, input: {}, principal,
  }).success).toBe(false);
});

it('binds pre-forward managed admission without admitting prompt custody or duplicate request identity', () => {
  const compute = { enrollmentIdentity: { kind: 'existingUser', role: 'personal' },
    selection: { kind: 'one-off', homeId: 'home', controller: { machineId: 'controller', installationId: 'installation' },
    launch: { provider: { pluginId: 'machine.example', localId: 'vm' }, schemaVersion: 1, name: 'Work VM', choices: {} },
    retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false } };
  const managedAdmission = { actionId: 'machines.managed.acquire', input: compute, continuationPresent: true };
  const envelope = { v: 2, requestId: 'request', target: { kind: 'machine', machineId: 'controller' },
    payload: { t: 'encrypted', c: 'sealed-private-agent-start' }, managedAdmission };
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.parse(envelope)).toEqual(envelope);
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...envelope,
    managedAdmission: { ...managedAdmission, requestId: 'second-identity' } }).success).toBe(false);
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...envelope,
    managedAdmission: { ...managedAdmission, input: { ...compute, agentStart: { initialInput: { text: 'private' } } } } }).success).toBe(false);
});

it('keeps the Home-issued Update pin in signed recovery while projecting only requester resource operands', () => {
  const input = { homeId: 'home', managedId: 'guest', expectedIntentRevision: 1, guestCli: {
    source: 'home-payload', line: '0.3', channel: 'stable', payloads: [{ target: { os: 'linux', arch: 'x64' },
      sha256: 'a'.repeat(64), url: '/v1/runtime/guest-cli/payloads/linux/x64' }],
  } };
  const projection = externalActionApi.projectExternalActionManagedAdmissionV1('machines.managed.bootstrap.retry', input);
  expect(projection).toEqual({ actionId: 'machines.managed.bootstrap.retry', input: {
    homeId: input.homeId, managedId: input.managedId, expectedIntentRevision: input.expectedIntentRevision,
  } });
  const admitted = externalActionApi.ExternalActionManagedRecoveryAdmissionV1Schema.parse({ actionId: 'machines.managed.bootstrap.retry', input });
  expect(admitted).toEqual({ actionId: 'machines.managed.bootstrap.retry', input });
  expect(externalActionApi.projectExternalActionManagedAdmissionOperandV1(admitted))
    .toEqual(projection);
  const operationRead = { actionId: 'action.operations.get' as const,
    input: { homeId: 'home', managedId: 'guest', operationId: 'operation' } };
  expect(externalActionApi.projectExternalActionManagedAdmissionOperandV1(operationRead)).toEqual(operationRead);
  const homePin = { ...input.guestCli,
    payloads: input.guestCli.payloads.map(payload => ({ ...payload, sha256: 'b'.repeat(64) })) };
  const envelope = { v: 1 as const, requestId: 'retry', target: { kind: 'machine' as const, machineId: 'controller' }, input };
  const binding = externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.parse({
    serverIdentityId: 'home', accountId: 'owner', custodianAccountId: 'owner',
    authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
    machineId: 'controller', installationId: 'installation', actionId: 'machines.managed.bootstrap.retry',
    target: envelope.target, requestId: envelope.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
    managedAdmission: { actionId: 'machines.managed.bootstrap.retry', input: { ...input, guestCli: homePin } },
  });
  expect(externalActionApi.projectExternalActionManagedAdmissionOperandV1(binding.managedAdmission)).toEqual(projection);
  expect(externalActionApi.readExternalActionManagedRetryGuestCliV1(binding)).toEqual(homePin);
});

it('admits only closed transport causes on an uncertain Action acknowledgement', () => {
  const payload = { error: 'invalid_request', code: 'action_outcome_unknown', requestId: 'request',
    diagnostic: { reason: 'daemon_rpc_refused', errorCode: 'RPC_FORBIDDEN' } };
  expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse(payload).success).toBe(true);
  expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...payload,
    diagnostic: { reason: 'managed_wake_unconfirmed' } }).success).toBe(true);
  for (const diagnostic of [{ ...payload.diagnostic, message: 'private' },
    { ...payload.diagnostic, errorCode: 'private' }, { reason: 'private' }]) {
    expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...payload, diagnostic }).success).toBe(false);
  }
  expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...payload, code: 'target_unavailable' }).success).toBe(false);
});

it('preserves only closed Machine availability causes and matching remedies on target unavailability', () => {
  const diagnostics = [
    { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' },
    { reason: 'machine_operation_capability_unconfirmed', requiredFact: 'machine_operation_capability', remedy: 'reconnect_machine' },
    { reason: 'machine_installation_missing', requiredFact: 'machine_installation', remedy: 'register_machine' },
    { reason: 'machine_revoked', requiredFact: 'machine_registration', remedy: 'register_machine' },
    { reason: 'machine_replaced', requiredFact: 'current_machine', remedy: 'select_current_machine' },
  ] as const;
  for (const diagnostic of diagnostics) {
    const payload = { error: 'invalid_request', code: 'target_unavailable', requestId: 'request', diagnostic };
    expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse(payload).success).toBe(true);
    expect(externalActionApi.projectExternalActionHttpError('target_unavailable', 'request', undefined,
      undefined, undefined, diagnostic)).toEqual({ statusCode: 409, payload });
    expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...payload,
      managedAdmission: { managedId: 'waiting-row' } }).success).toBe(true);
    for (const invalid of [{ ...diagnostic, message: 'private' }, { ...diagnostic, machineId: 'private' },
      { ...diagnostic, requiredFact: 'arbitrary' }, { ...diagnostic, remedy: 'arbitrary' },
      { ...diagnostic, reason: 'arbitrary' }, { ...diagnostic, remedy: 'reconnect_machine', requiredFact: 'current_machine' }]) {
      expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...payload, diagnostic: invalid }).success).toBe(false);
    }
    expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...payload, code: 'invalid_envelope' }).success).toBe(false);
    expect(() => externalActionApi.projectExternalActionHttpError('invalid_envelope', 'request', undefined,
      undefined, undefined, diagnostic)).toThrow();
  }
  const diagnostic = diagnostics[0];
  const managedAdmission = { managedId: 'waiting-row' };
  expect(externalActionApi.projectExternalActionHttpError('target_unavailable', 'request', managedAdmission,
    undefined, undefined, diagnostic)).toEqual({ statusCode: 409,
    payload: { error: 'invalid_request', code: 'target_unavailable', requestId: 'request', managedAdmission, diagnostic } });
});

it('carries an offline admitted row receipt only on target unavailability, never as execution authority', () => {
  const receipt = { managedId: 'waiting-row' };
  expect(externalActionApi.projectExternalActionHttpError('target_unavailable', 'request', receipt)).toEqual({
    statusCode: 409, payload: { error: 'invalid_request', code: 'target_unavailable', requestId: 'request', managedAdmission: receipt },
  });
  for (const payload of [
    { error: 'invalid_request', code: 'invalid_encrypted_envelope', managedAdmission: receipt },
    { error: 'invalid_token', managedAdmission: receipt },
    { error: 'invalid_request', code: 'target_unavailable', managedAdmission: { managedId: '' } },
    { error: 'invalid_request', code: 'target_unavailable', managedAdmission: { ...receipt, operationId: 'fabricated' } },
  ]) expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse(payload).success).toBe(false);
  expect(() => externalActionApi.projectExternalActionHttpError('invalid_envelope', 'request', receipt)).toThrow();
});

it('frames sealed managed setup without spawn facts while keeping supplied facts closed and Plain explicit', () => {
  const envelope = { v: 2, requestId: 'child', target: { kind: 'machine', machineId: 'guest' },
    payload: { t: 'encrypted', c: 'sealed-private-startup' }, sessionSpawnAdmission: {
      executionTarget: { serverId: 'home', machineId: 'guest' }, directory: { kind: 'managed' },
      agentTarget: { kind: 'agent', identity: { pluginId: 'native.agent', localId: 'agent' } },
    } };
  const body = { v: 1, machineId: 'guest', envelope,
    managedContinuation: { managedId: 'managed', creationRequestId: 'acquire', expectedIntentRevision: 0 } };
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.parse(body)).toEqual(body);
  const { sessionSpawnAdmission: _facts, ...missingFacts } = envelope;
  // The HTTP Action owner requires spawn facts for Session spawn, not environment setup.
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...body,
    envelope: missingFacts }).success).toBe(true);
  // Persisted Account mode, not this framing parser, authorizes Plain ingress.
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...body,
    envelope: { v: 1, requestId: 'child', target: envelope.target, input: envelope.sessionSpawnAdmission } }).success).toBe(true);
  expect(externalActionApi.ExternalActionExecutionAuthorizationRequestV1Schema.safeParse({ ...body,
    envelope: { ...envelope, sessionSpawnAdmission: { ...envelope.sessionSpawnAdmission, initialInput: { text: 'private' } } } }).success).toBe(false);
});

it('keeps the signed managed continuation on the exact guest binding without expanding grants', () => {
  const managedContinuation = { managedId: 'managed', creationRequestId: 'acquire', expectedIntentRevision: 0,
    controller: { machineId: 'controller', installationId: 'controller-installation' }, acquireRequestEnvelopeDigest: 'a'.repeat(43) };
  const binding = { accountId: 'requester', authentication: { kind: 'account', tokenEpoch: 7 },
    serverIdentityId: 'home', custodianAccountId: 'custodian', machineId: 'guest', installationId: 'guest-installation',
    actionId: 'session.spawn_new', requestId: 'child', requestEnvelopeDigest: 'b'.repeat(43),
    target: { kind: 'machine', machineId: 'guest' }, managedContinuation };
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.parse(binding)).toEqual(binding);
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse({ ...binding,
    managedContinuation: { ...managedContinuation, grant: invocationGrant } }).success).toBe(false);
});

it('uses captured Account mode rather than encryption-key presence for managed request privacy', () => {
  expect(externalActionApi.isExternalActionRequestVersionAllowedForAccountModeV1({ accountEncryptionMode: 'e2ee', envelopeVersion: 1 })).toBe(false);
  expect(externalActionApi.isExternalActionRequestVersionAllowedForAccountModeV1({ accountEncryptionMode: 'e2ee', envelopeVersion: 2 })).toBe(true);
  expect(externalActionApi.isExternalActionRequestVersionAllowedForAccountModeV1({ accountEncryptionMode: 'plain', envelopeVersion: 1 })).toBe(true);
  expect(externalActionApi.isExternalActionRequestVersionAllowedForAccountModeV1({ accountEncryptionMode: 'plain', envelopeVersion: 2 })).toBe(true);
});

it('carries Home-issued invocation authority only in the trusted daemon dispatch', () => {
  const target = { kind: 'machine', machineId: 'machine-1' };
  const envelope = { v: 1, requestId: 'request-1', target, input: {} };
  const principal = { accountId: 'account-1', principalId: 'account-1', credentialId: 'pat-1', authority: 'account_automation', grant: invocationGrant };
  const executionAuthorization = { v: 1, token: 'home-signed-invocation', binding: {
    serverIdentityId: 'home-1', accountId: 'account-1', principalId: 'account-1', credentialId: 'pat-1',
    custodianAccountId: 'custodian-1', installationId: 'installation-1',
    grant: invocationGrant,
    machineId: 'machine-1', actionId: 'session.title.set', requestId: 'request-1',
    requestEnvelopeDigest: 'a'.repeat(43), target,
  } };
  expect(externalActionApi.ExternalActionDaemonDispatchRequestSchema.safeParse({
    actionId: 'session.title.set', envelope, principal,
    placement: { machineId: 'machine-1', target }, executionAuthorization,
  }).success).toBe(true);
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema.safeParse({ ...envelope, executionAuthorization }).success).toBe(false);
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.parse(executionAuthorization.binding))
    .toMatchObject({ accountId: 'account-1', custodianAccountId: 'custodian-1', installationId: 'installation-1' });
  const { custodianAccountId: _custodian, ...missingCustodian } = executionAuthorization.binding;
  expect(externalActionApi.ExternalActionExecutionAuthorizationBindingV1Schema.safeParse(missingCustodian).success).toBe(false);
  expect(externalActionApi.ExternalActionDaemonDispatchRequestSchema.safeParse({
    actionId: 'session.title.set', envelope, principal: { ...principal, grant: undefined },
    placement: { machineId: 'machine-1', target }, executionAuthorization,
  }).success).toBe(false);
  expect(externalActionApi.ExternalActionDaemonDispatchRequestSchema.safeParse({
    actionId: 'session.title.set', envelope, principal,
    placement: { machineId: 'machine-1', target },
    executionAuthorization: { ...executionAuthorization, binding: { ...executionAuthorization.binding, grant: undefined } },
  }).success).toBe(false);
});

import {
  EXTERNAL_ACTION_HTTP_BODY_LIMIT_BYTES,
  EXTERNAL_ACTION_RELAY_REQUEST_SOCKET_MIN_BUFFER_BYTES,
  EXTERNAL_ACTION_RELAY_RESPONSE_SOCKET_MIN_BUFFER_BYTES,
  EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
  ExternalActionDaemonDispatchResultV1Schema,
  ExternalActionDaemonDispatchRequestV1Schema,
  ExternalActionHttpErrorV1Schema,
  ExternalActionHttpErrorSchema,
  ExternalActionMachineBootstrapListV1Schema,
  ExternalActionResultTooLargeExecutionV1Schema,
  ExternalActionRequestEnvelopeV1Schema,
  ExternalActionRequestIdV1Schema,
  ExternalActionResponseEnvelopeV1Schema,
  ExternalActionTargetV1Schema,
  isExternalActionResolvedTargetAllowedV1,
  createExternalActionDaemonDispatchResponseV1,
  createExternalActionResultTooLargeExecutionV1,
  enforceExternalActionResponseEnvelopeLimitV1,
  measureExternalActionResponseEnvelopeUtf8BytesV1,
  parseExternalActionResponseEnvelopeV1,
  prepareExternalActionResponseEnvelopeV1,
  parseExternalActionDaemonDispatchResultV1,
  projectExternalActionResponseEnvelopeV1,
  projectExternalActionExecutionResultV1,
  projectExternalActionHttpErrorV1,
  projectExternalActionHttpError,
  serializeExternalActionResponseEnvelopeV1,
} from './externalActionApi.js';

function createDeepExternalActionResult(depth = 12_000): unknown {
  let result: unknown = 'leaf';
  for (let index = 0; index < depth; index += 1) {
    result = { value: result };
  }
  return result;
}

it('admits opaque V2 framing and the complete protected pre-open RPC vocabulary without widening V1', () => {
  const envelope = { v: 2, requestId: 'request-1', target: { kind: 'machine', machineId: 'machine-1' },
    payload: { t: 'encrypted', c: 'opaque' } };
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema?.safeParse(envelope).success).toBe(true);
  expect(ExternalActionRequestEnvelopeV1Schema.safeParse(envelope).success).toBe(false);
  expect(externalActionApi.ExternalActionRequestEnvelopeSchema?.safeParse({ ...envelope, input: 'leak' }).success).toBe(false);
  for (const errorCode of [
    'invalid_action',
    'invalid_envelope',
    'request_too_large',
    'internal_error',
    'invalid_encrypted_envelope',
    'encrypted_action_unsupported',
    'target_required',
    'target_not_local',
    'target_unavailable',
    'session_input_target_update_required',
  ] as const) {
    const failure = { kind: 'invalid_request' as const, errorCode, requestId: 'request-1' };
    expect(ExternalActionDaemonDispatchResultV1Schema.safeParse(failure).success).toBe(false);
    expect(externalActionApi.parseExternalActionDaemonDispatchResult(failure)).toEqual(failure);
  }
});

describe('External Action API envelope v1', () => {
  it('preserves a closed target refusal phase only for target_not_local on current carriers', () => {
    const relay = { kind: 'invalid_request' as const, errorCode: 'target_not_local' as const,
      requestId: 'target-refusal', phase: 'target_installation' };
    const http = { error: 'invalid_request' as const, code: 'target_not_local' as const,
      requestId: relay.requestId, phase: relay.phase };
    expect(externalActionApi.parseExternalActionDaemonDispatchResult(relay)).toEqual(relay);
    expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse(http).success).toBe(true);
    expect(externalActionApi.projectExternalActionHttpError('target_not_local', relay.requestId,
      undefined, undefined, 'target_installation').payload).toEqual(http);
    for (const phase of ['private-input', 'ciphertext_open']) {
      expect(externalActionApi.parseExternalActionDaemonDispatchResult({ ...relay, phase })).toBeNull();
      expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...http, phase }).success).toBe(false);
    }
    expect(externalActionApi.parseExternalActionDaemonDispatchResult({ ...relay, errorCode: 'invalid_encrypted_envelope' })).toBeNull();
    expect(externalActionApi.ExternalActionHttpErrorSchema.safeParse({ ...http, code: 'invalid_encrypted_envelope' }).success).toBe(false);
    expect(externalActionApi.parseExternalActionDaemonDispatchResult({ ...relay, input: 'private-input' })).toBeNull();
    expect(parseExternalActionDaemonDispatchResultV1(relay)).toBeNull();
  });

  it('owns the opaque request-id grammar used by every external Action client', () => {
    expect(ExternalActionRequestIdV1Schema.safeParse('corrélation-☃').success).toBe(true);
    expect(ExternalActionRequestIdV1Schema.safeParse('x'.repeat(129)).success).toBe(false);
    expect(ExternalActionRequestIdV1Schema.safeParse(' outer-space').success).toBe(false);
  });

  it('keeps the machine-selection bootstrap projection closed and minimal', () => {
    const row = {
      id: 'machine-1',
      active: true,
      revokedAt: null,
      replacedByMachineId: null,
    };

    expect(ExternalActionMachineBootstrapListV1Schema.parse([row])).toMatchObject([row]);
    expect(ExternalActionMachineBootstrapListV1Schema.safeParse([{
      ...row,
      metadata: '{"host":"must-not-cross-this-boundary"}',
    }]).success).toBe(false);
  });

  it('carries the Runner content-key facts a protected SDK request must seal against', () => {
    const runnerRow = {
      id: 'machine-runner-1',
      active: true,
      revokedAt: null,
      replacedByMachineId: null,
      kind: 'ephemeral_session_runner' as const,
      installationId: 'installation-1',
      dataEncryptionKey: 'c2VhbGVkLWVudmVsb3Bl',
      runnerContentKeyBinding: {
        v: 1 as const,
        purpose: 'happier.ephemeral-runner.machine-content-key' as const,
        homeServerIdentityId: 'home-1',
        activationId: '00000000-0000-4000-8000-000000000001',
        creatorAccountId: 'account-1',
        machineId: 'machine-runner-1',
        installationId: 'installation-1',
        machineContentKeyFingerprint: `runner-machine-content-key-sha256:${'a'.repeat(64)}`,
        accountSignatureBase64Url: 'A'.repeat(86),
      },
    };

    // A Runner row the Home publishes without its activation claim stays
    // parseable; the claim then simply cannot select it for a Session target.
    expect(ExternalActionMachineBootstrapListV1Schema.parse([runnerRow])).toEqual([{ ...runnerRow, runnerClaim: null, managedMachineRef: null }]);
    // A persistent Machine keeps the released minimal row; kind is projected.
    expect(ExternalActionMachineBootstrapListV1Schema.parse([{
      id: 'machine-1',
      active: true,
      revokedAt: null,
      replacedByMachineId: null,
    }])[0]).toMatchObject({
      id: 'machine-1',
      kind: 'persistent',
      dataEncryptionKey: null,
      installationId: null,
      runnerContentKeyBinding: null,
      runnerClaim: null,
    });
  });

  it('carries the shared persistent target resource mode and current recipient envelope independently from Account mode', () => {
    const row = { id: 'shared-machine', active: true, revokedAt: null, replacedByMachineId: null,
      kind: 'persistent' as const, installationId: 'installation-shared', dataEncryptionKey: 'current-recipient-envelope',
      access: { custodian: { accountId: 'alice', displayName: 'Alice' }, role: 'use' as const,
        resourceMode: 'e2ee' as const, accessState: 'ready' as const } };
    expect(ExternalActionMachineBootstrapListV1Schema.parse([row])[0]).toMatchObject(row);
    // Newer Homes may add access fields; an unknown one is dropped, never retained as authority.
    expect(ExternalActionMachineBootstrapListV1Schema.parse([{ ...row,
      access: { ...row.access, actorAccountId: 'forged-authority' } }])[0]?.access).toEqual(row.access);
  });

  it('accepts only the public target and input envelope fields', () => {
    expect(ExternalActionRequestEnvelopeV1Schema.parse({
      v: 1,
      requestId: 'request-1',
      target: { kind: 'machine', machineId: 'machine-1' },
      input: { sessionId: 'session-1', nested: ['preserved'] },
    })).toEqual({
      v: 1,
      requestId: 'request-1',
      target: { kind: 'machine', machineId: 'machine-1' },
      input: { sessionId: 'session-1', nested: ['preserved'] },
    });
  });

  it.each([
    ['NaN', Number.NaN],
    ['positive infinity', Number.POSITIVE_INFINITY],
    ['negative infinity', Number.NEGATIVE_INFINITY],
    ['undefined', undefined],
    ['bigint', 1n],
  ])('rejects non-JSON Action input at the external envelope owner: %s', (_label, input) => {
    expect(ExternalActionRequestEnvelopeV1Schema.safeParse({
      v: 1,
      input,
    }).success).toBe(false);
  });

  it('admits only an exact machine or Session transport target', () => {
    expect(ExternalActionTargetV1Schema.safeParse({ kind: 'machine', machineId: 'machine-1' }).success).toBe(true);
    expect(ExternalActionTargetV1Schema.parse({
      kind: 'machine', machineId: 'machine-1',
      project: { machineId: 'machine-1', directory: '~/projects/app', workspaceRefId: 'workspace-1' },
    })).toMatchObject({ project: { directory: '~/projects/app' } });
    expect(ExternalActionTargetV1Schema.safeParse({
      kind: 'machine', machineId: 'machine-1',
      project: { machineId: 'machine-2', directory: '/repo' },
    }).success).toBe(false);
    expect(ExternalActionTargetV1Schema.safeParse({ kind: 'session', sessionId: 'session-1' }).success).toBe(true);
    expect(ExternalActionTargetV1Schema.safeParse({ kind: 'account' }).success).toBe(false);
  });

  it('binds saved Workflow Session placement in exact external Action target equality', () => {
    const authorized = ExternalActionTargetV1Schema.parse({ kind: 'machine', machineId: 'machine-1', project: {
      machineId: 'machine-1', directory: '/repo', sessionPlacement: { kind: 'machine',
        target: { serverId: 'home', machineId: 'machine-1' }, configuredSandbox: {
          kind: 'sandbox', configuredSandboxId: 'development', lifecycle: 'fresh',
          provisioner: { pluginId: 'test.sandbox', localId: 'local' }, presetId: 'development',
        } },
    } });
    expect(externalActionApi.externalActionTargetsEqualV1(authorized, ExternalActionTargetV1Schema.parse(authorized))).toBe(true);
    const changed = ExternalActionTargetV1Schema.parse({ kind: 'machine', machineId: 'machine-1', project: {
      machineId: 'machine-1', directory: '/repo',
    } });
    expect(externalActionApi.externalActionTargetsEqualV1(authorized, changed)).toBe(false);
    expect(isExternalActionResolvedTargetAllowedV1({ authorizedTarget: authorized, resolvedTarget: changed,
      selectedMachineId: 'machine-1' })).toBe(false);
  });

  it('refuses a folder that was added to a request signed for a computer alone', () => {
    const signed = { kind: 'machine' as const, machineId: 'machine-1' };
    const withFolder = { ...signed, project: { machineId: 'machine-1', directory: '/repo' } };
    expect(externalActionApi.externalActionTargetsEqualV1(signed, withFolder)).toBe(false);
    expect(isExternalActionResolvedTargetAllowedV1({ authorizedTarget: signed, resolvedTarget: withFolder,
      selectedMachineId: 'machine-1' })).toBe(false);
  });

  it('allows only the selected relay Machine to resolve its exact invocation target', () => {
    const relayTarget = { kind: 'machine' as const, machineId: 'machine-1' };
    expect(isExternalActionResolvedTargetAllowedV1({
      authorizedTarget: relayTarget,
      resolvedTarget: { kind: 'session', sessionId: 'session-1' },
      selectedMachineId: 'machine-1',
    })).toBe(true);
    expect(isExternalActionResolvedTargetAllowedV1({
      authorizedTarget: relayTarget,
      resolvedTarget: { kind: 'machine', machineId: 'machine-2' },
      selectedMachineId: 'machine-1',
    })).toBe(false);
    expect(isExternalActionResolvedTargetAllowedV1({
      authorizedTarget: { kind: 'session', sessionId: 'session-1' },
      resolvedTarget: { kind: 'session', sessionId: 'session-2' },
      selectedMachineId: 'machine-1',
    })).toBe(false);
  });

  it.each([
    { v: 1, input: {}, authority: 'present_user' },
    { v: 1, input: {}, actionCaller: { kind: 'host' } },
    { v: 1, input: {}, bypassApprovals: true },
    { v: 1, input: {}, expectedContributorOccurrenceId: 'forged' },
    { v: 1, input: {}, target: { kind: 'machine', machineId: 'machine-1', accountId: 'forged' } },
  ])('rejects caller-controlled execution context %#', (value) => {
    expect(ExternalActionRequestEnvelopeV1Schema.safeParse(value).success).toBe(false);
  });

  it('keeps the closed server relay frame while preserving an opaque action id for daemon admission', () => {
    const request = {
      actionId: 'not-a-public-action',
      envelope: {
        v: 1,
        target: { kind: 'machine', machineId: 'machine-1' },
        input: {},
      },
      principal: {
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: 'credential-1',
        authority: 'account_automation',
        grant: invocationGrant,
      },
      placement: {
        machineId: 'machine-1',
        target: { kind: 'machine', machineId: 'machine-1' },
      },
    };

    expect(ExternalActionDaemonDispatchRequestV1Schema.parse(request)).toEqual(request);
    expect(ExternalActionDaemonDispatchRequestV1Schema.safeParse({
      ...request,
      callerSuppliedAuthority: 'present_user',
    }).success).toBe(false);
  });

  it('keeps externally relayed Action ids opaque but finite', () => {
    const opaqueActionId = 'daemon.newly-introduced-action';
    const response = {
      v: 1,
      actionId: opaqueActionId,
      execution: { ok: true, result: { accepted: true } },
    };
    const relayRequest = {
      actionId: opaqueActionId,
      envelope: { v: 1, input: {} },
      principal: {
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: 'credential-1',
        authority: 'account_automation',
        grant: API_TOKEN_FULL_GRANT_V1,
      },
      placement: {
        machineId: 'machine-1',
        target: { kind: 'machine', machineId: 'machine-1' },
      },
    };

    expect(ExternalActionResponseEnvelopeV1Schema.safeParse(response).success).toBe(true);
    expect(projectExternalActionResponseEnvelopeV1(response)).toEqual(response);
    expect(ExternalActionDaemonDispatchRequestV1Schema.safeParse({
      ...relayRequest,
      actionId: 'a'.repeat(257),
    }).success).toBe(false);
    expect(ExternalActionDaemonDispatchRequestV1Schema.safeParse({
      ...relayRequest,
      actionId: '',
    }).success).toBe(false);
  });

  it('keeps reserved relay admission failures distinct from admitted Action results', () => {
    const response = {
      v: 1,
      actionId: 'daemon.newly-introduced-action',
      execution: {
        ok: false as const,
        errorCode: 'invalid_action',
        error: 'The admitted Action rejected this input',
      },
    };
    const prepared = prepareExternalActionResponseEnvelopeV1(response);
    const admitted = createExternalActionDaemonDispatchResponseV1(prepared);

    expect(ExternalActionDaemonDispatchResultV1Schema.parse({
      kind: 'invalid_request',
      errorCode: 'invalid_action',
    })).toEqual({
      kind: 'invalid_request',
      errorCode: 'invalid_action',
    });
    expect(ExternalActionDaemonDispatchResultV1Schema.parse(admitted)).toEqual(admitted);
    expect(parseExternalActionDaemonDispatchResultV1(admitted)).toEqual({
      kind: 'response',
      prepared,
    });
    expect(parseExternalActionDaemonDispatchResultV1({
      kind: 'response',
      body: new TextEncoder().encode(JSON.stringify({
        ...response,
        execution: {
          ...response.execution,
          actionHandlerInvocation: 'notStarted',
        },
      })),
    })).toBeNull();
    expect(ExternalActionDaemonDispatchResultV1Schema.safeParse({
      kind: 'invalid_request',
      errorCode: 'request_too_large',
    }).success).toBe(false);
    expect(ExternalActionDaemonDispatchResultV1Schema.safeParse({
      ...admitted,
      transportDiagnostic: 'must-not-cross-the-reserved-relay',
    }).success).toBe(false);
  });

  it.each([
    { code: 'request_too_large', statusCode: 413 },
    { code: 'project_requester_home_unavailable', statusCode: 503 },
    { code: 'database_transaction_conflict_exhausted', statusCode: 503 },
    { code: 'database_transaction_timeout', statusCode: 503 },
    { code: 'database_connection_unavailable', statusCode: 503 },
  ] as const)('projects stable typed transport errors ($code)', ({ code, statusCode }) => {
    const projected = projectExternalActionHttpErrorV1(code);

    expect(projected.statusCode).toBe(statusCode);
    expect(ExternalActionHttpErrorV1Schema.parse(projected.payload)).toEqual({
      error: 'invalid_request',
      code,
    });
  });

  it.each(['invalid_token', 'credential_scope_denied', 'source_access_denied', 'present_user_required'] as const)(
    'keeps a daemon %s refusal separate from Home authentication and permission', (code) => {
      const failureCause = { phase: 'daemon.authorization', errorClass: 'Error' as const, errorCode: code, httpStatus: null };
      const projected = projectExternalActionHttpError(code, 'daemon-request', undefined, undefined,
        undefined, undefined, failureCause, 'daemon');
      expect(projected.statusCode).toBe(400);
      expect(externalActionApi.projectExternalActionHttpFailureV1(ExternalActionHttpErrorSchema.parse(projected.payload)))
        .toMatchObject({ ok: false, errorCode: code, requestId: 'daemon-request', failureCause });
    },
  );

  it.each([
    ['invalid_token', 401],
    ['auth_unavailable', 503],
    ['server_unavailable', 503],
  ] as const)('retains the validated Home %s authentication cause', (code, statusCode) => {
    const failureCause = { phase: 'home.authorization', errorClass: 'Error' as const, errorCode: null, httpStatus: statusCode };
    const projected = projectExternalActionHttpError(code, 'unsupported-auth-correlation', undefined, undefined,
      undefined, undefined, failureCause);
    expect(projected).toEqual({ statusCode, payload: { error: code, failureCause } });
    expect(ExternalActionHttpErrorSchema.parse(projected.payload)).toEqual(projected.payload);
  });

  it('projects one strict redacted pre-open error vocabulary with safe correlation', () => {
    const placement = projectExternalActionHttpError('target_required', 'request-placement');
    expect(placement).toEqual({
      statusCode: 400,
      payload: {
        error: 'invalid_request',
        code: 'target_required',
        requestId: 'request-placement',
      },
    });
    expect(ExternalActionHttpErrorSchema.parse(placement.payload)).toEqual(placement.payload);
    expect(ExternalActionHttpErrorV1Schema.safeParse(placement.payload).success).toBe(false);

    const authentication = projectExternalActionHttpError('invalid_token');
    expect(authentication).toEqual({ statusCode: 401, payload: { error: 'invalid_token' } });
    expect(ExternalActionHttpErrorSchema.parse(authentication.payload)).toEqual(authentication.payload);
    const authority = projectExternalActionHttpError('present_user_required', 'request-not-disclosed');
    expect(authority).toEqual({ statusCode: 403, payload: { error: 'present_user_required' } });
    expect(ExternalActionHttpErrorSchema.parse(authority.payload)).toEqual(authority.payload);
    expect(ExternalActionHttpErrorSchema.safeParse({ ...authority.payload, authority: 'present_user' }).success).toBe(false);
    const scope = projectExternalActionHttpError('credential_scope_denied', 'request-correlated');
    expect(scope).toEqual({ statusCode: 403, payload: { error: 'credential_scope_denied', requestId: 'request-correlated' } });
    expect(ExternalActionHttpErrorSchema.parse(scope.payload)).toEqual(scope.payload);
    expect(externalActionApi.readActionCredentialScopeDeniedHttpFailureV1(scope.statusCode, scope.payload))
      .toEqual({ ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied', requestId: 'request-correlated' });
    expect(externalActionApi.readActionCredentialScopeDeniedHttpFailureV1(403, { ...scope.payload, details: {} }))
      .toEqual({ ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied', requestId: 'request-correlated', details: {} });
    for (const payload of [{ ...scope.payload, unknownTransitFact: true }, { error: 'unknown_denial' }, null, []]) {
      expect(externalActionApi.readActionCredentialScopeDeniedHttpFailureV1(403, payload)).toBeNull();
    }
    for (const status of [200, 400, 401, 404, 500]) {
      expect(externalActionApi.readActionCredentialScopeDeniedHttpFailureV1(status, scope.payload)).toBeNull();
    }
    expect(ExternalActionHttpErrorSchema.parse({
      error: 'credential_scope_denied',
      diagnostic: { admissionStage: 'execution_authorization', grantReason: 'create_not_granted' },
    })).toEqual({
      error: 'credential_scope_denied',
      diagnostic: { admissionStage: 'execution_authorization', grantReason: 'create_not_granted' },
    });
    expect(ExternalActionHttpErrorSchema.safeParse({
      ...placement.payload,
      details: { target: 'must-not-cross' },
    }).success).toBe(false);
  });

  it('carries a safe Home authorization cause through the protected Action outer refusal', () => {
    const failureCause = { phase: 'execution_authorization', errorClass: 'Error' as const, errorCode: null, httpStatus: null };
    const projected = projectExternalActionHttpError('action_not_admitted', 'mint-request', undefined,
      undefined, undefined, undefined, failureCause);
    expect(projected).toEqual({ statusCode: 500, payload: {
      error: 'invalid_request', code: 'action_not_admitted', requestId: 'mint-request', failureCause,
    } });
    expect(ExternalActionHttpErrorSchema.parse(projected.payload)).toEqual(projected.payload);
    expect(ExternalActionHttpErrorSchema.safeParse({ ...projected.payload,
      failureCause: { ...failureCause, message: 'PRIVATE_MINT_CAUSE' } }).success).toBe(false);
  });

  it('owns separate request and response relay carrier byte ceilings', () => {
    expect(EXTERNAL_ACTION_HTTP_BODY_LIMIT_BYTES).toBe(33_554_432);
    expect(EXTERNAL_ACTION_RELAY_REQUEST_SOCKET_MIN_BUFFER_BYTES).toBe(34_603_008);
    expect(
      EXTERNAL_ACTION_RELAY_REQUEST_SOCKET_MIN_BUFFER_BYTES
      - EXTERNAL_ACTION_HTTP_BODY_LIMIT_BYTES,
    ).toBe(1_048_576);

    expect(EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES).toBe(24_000_000);
    expect(EXTERNAL_ACTION_RELAY_RESPONSE_SOCKET_MIN_BUFFER_BYTES).toBe(25_000_000);
    expect(EXTERNAL_ACTION_RELAY_RESPONSE_SOCKET_MIN_BUFFER_BYTES)
      .toBeGreaterThan(EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES);
  });

  it('defines a strict result_too_large execution result that records completed execution', () => {
    const execution = createExternalActionResultTooLargeExecutionV1();

    expect(ExternalActionResultTooLargeExecutionV1Schema.parse(execution)).toEqual({
      ok: false,
      errorCode: 'result_too_large',
      error: 'Action execution completed, but its response exceeded the external Action response limit and could not be represented.',
      details: {
        executionCompleted: true,
        maxSerializedBytes: 24_000_000,
      },
    });
    expect(ExternalActionResultTooLargeExecutionV1Schema.safeParse({
      ...execution,
      retryable: true,
    }).success).toBe(false);
  });

  it('measures the complete strict response envelope as serialized UTF-8', () => {
    const response = {
      v: 1,
      actionId: 'session.spawn_new',
      execution: { ok: true, result: 'é' },
    } as const;

    expect(measureExternalActionResponseEnvelopeUtf8BytesV1(response)).toBe(
      new TextEncoder().encode(JSON.stringify(response)).byteLength,
    );
  });

  it('returns one consumable strict response projection with its exact serialized bytes', () => {
    const response = {
      v: 1,
      actionId: 'session.spawn_new',
      requestId: 'request-prepared',
      execution: { ok: true, result: { sessionId: 'session-1' } },
    } as const;

    const prepared = prepareExternalActionResponseEnvelopeV1(response);
    expect(prepared.response).toEqual(response);
    expect(prepared.body).toBe(JSON.stringify(response));
    expect(prepared.byteLength).toBe(new TextEncoder().encode(prepared.body).byteLength);
  });

  it('carries one already-prepared response as binary bytes through the reserved daemon relay', () => {
    const prepared = prepareExternalActionResponseEnvelopeV1({
      v: 1,
      actionId: 'session.spawn_new',
      requestId: 'request-relay-prepared',
      execution: { ok: true, result: { sessionId: 'session-1' } },
    });
    const relay = {
      kind: 'response' as const,
      body: new TextEncoder().encode(prepared.body),
    };

    expect(ExternalActionDaemonDispatchResultV1Schema.parse(relay)).toEqual(relay);
    expect(parseExternalActionDaemonDispatchResultV1(relay)).toEqual({
      kind: 'response',
      prepared,
    });
  });

  it('projects a strict under-limit response that native JSON cannot represent to invalid_action_output', () => {
    const response = {
      v: 1,
      actionId: 'session.spawn_new',
      execution: {
        ok: true,
        result: createDeepExternalActionResult(),
      },
    };

    expect(measureExternalActionResponseEnvelopeUtf8BytesV1(response))
      .toBeLessThan(EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES);
    expect(enforceExternalActionResponseEnvelopeLimitV1(response).execution).toEqual({
      ok: false,
      errorCode: 'invalid_action_output',
      error: 'invalid_action_output',
    });
    const serialized = serializeExternalActionResponseEnvelopeV1(response);
    expect(JSON.parse(serialized.body).execution).toEqual({
      ok: false,
      errorCode: 'invalid_action_output',
      error: 'invalid_action_output',
    });
    expect(serialized.byteLength).toBe(new TextEncoder().encode(serialized.body).byteLength);
  });

  it('keeps the external Action response envelope closed while preserving an admitted domain failure', () => {
    const response = {
      v: 1,
      actionId: 'session.spawn_new',
      requestId: 'request-1',
      execution: {
        ok: false,
        errorCode: 'invalid_action',
        error: 'The admitted Action rejected this input',
      },
    };

    expect(ExternalActionResponseEnvelopeV1Schema.parse(response)).toEqual(response);
    expect(parseExternalActionResponseEnvelopeV1(response)).toEqual(response);
    expect(ExternalActionResponseEnvelopeV1Schema.safeParse({
      ...response,
      daemonOnlyDiagnostic: 'must not cross the public boundary',
    }).success).toBe(false);
    expect(ExternalActionResponseEnvelopeV1Schema.safeParse({
      ...response,
      execution: {
        ...response.execution,
        actionHandlerInvocation: 'notStarted',
      },
    }).success).toBe(false);
    expect(parseExternalActionResponseEnvelopeV1({
      ...response,
      execution: {
        ...response.execution,
        actionHandlerInvocation: 'notStarted',
      },
    })).toBeNull();
  });

  it('projects daemon-private execution metadata before a response reaches the strict public envelope', () => {
    const rawResponse = {
      v: 1,
      actionId: 'action.invoke',
      execution: {
        ok: false,
        errorCode: 'target_declined',
        error: 'Target rejected this request',
        details: { reason: 'policy' },
        actionHandlerInvocation: 'notStarted',
      },
    };

    expect(projectExternalActionResponseEnvelopeV1(rawResponse)).toEqual({
      v: 1,
      actionId: 'action.invoke',
      execution: {
        ok: false,
        errorCode: 'target_declined',
        error: 'Target rejected this request',
        details: { reason: 'policy' },
      },
    });
    expect(projectExternalActionResponseEnvelopeV1({
      ...rawResponse,
      daemonOnlyDiagnostic: 'must not cross the relay envelope',
    })).toBeNull();
  });

  it('projects internal execution metadata off both external Action result arms', () => {
    expect(projectExternalActionExecutionResultV1({
      ok: true,
      result: { saved: true },
      data: { internalTargetState: 'completed' },
      actionHandlerInvocation: 'started',
    })).toEqual({
      ok: true,
      result: { saved: true },
    });

    expect(projectExternalActionExecutionResultV1({
      ok: false,
      errorCode: 'target_declined',
      error: 'Target rejected this request',
      details: { reason: 'policy' },
      retryable: true,
      data: { internalTargetState: 'declined' },
      actionHandlerInvocation: 'notStarted',
    })).toEqual({
      ok: false,
      errorCode: 'target_declined',
      error: 'Target rejected this request',
      details: { reason: 'policy' },
    });
  });

  it.each([
    { facet: { phase: 'missing_matching_publication' }, retained: true },
    { facet: { phase: 'missing_matching_publication', nativeError: 'private native details' }, retained: false },
  ])('keeps only closed Goal diagnostics at the external Action boundary (retained: $retained)', ({ facet, retained }) => {
    const failure = { ok: false, errorCode: 'session_goal_control_work_state_unavailable',
      error: 'session_goal_control_work_state_unavailable' };
    expect(projectExternalActionExecutionResultV1({ ...failure, goalControlFailure: facet, privateTransit: true }))
      .toEqual({ ...failure, ...(retained ? { goalControlFailure: facet } : {}) });
  });
});


it('retains credential denial correlation and the validated daemon cause through the shared HTTP reader', () => {
  const failureCause = { phase: 'execution_authorization', errorClass: 'Error', errorCode: 'RPC_FORBIDDEN', httpStatus: 403 } as const;
  const diagnostic = { admissionStage: 'daemon_rpc', errorCode: 'RPC_FORBIDDEN', failureCause } as const;
  const projected = externalActionApi.projectExternalActionHttpError('credential_scope_denied', 'denied-request', undefined, diagnostic);
  expect(projected.statusCode).toBe(400);
  expect(projected.payload).toMatchObject({ requestId: 'denied-request', diagnostic });
  expect(externalActionApi.projectExternalActionHttpFailureV1(projected.payload))
    .toMatchObject({ ok: false, errorCode: 'credential_scope_denied', requestId: 'denied-request', failureCause });
});

it('projects a validated V1 outer request ID onto its failure without changing success', () => {
  const failure = { ok: false, errorCode: 'target_not_local', error: 'target_not_local' };
  const envelope = { v: 1, actionId: 'session.stop', requestId: 'outer-only', execution: failure };
  const parsed = externalActionApi.parseExternalActionResponseEnvelopeV1(envelope);
  if (!parsed) throw new Error('Expected a validated response');
  expect(externalActionApi.readExternalActionResponseExecutionV1(parsed)).toEqual({ ...failure, requestId: 'outer-only' });
  expect(externalActionApi.readExternalActionResponseExecutionV1({ ...parsed, execution: { ...failure, ok: false, requestId: 'authored-cause' } }))
    .toMatchObject({ requestId: 'authored-cause' });
  const success = { ok: true as const, result: {} };
  expect(externalActionApi.readExternalActionResponseExecutionV1({ ...parsed, execution: success })).toEqual(success);
  expect(externalActionApi.parseExternalActionResponseEnvelopeV1(envelope)).toEqual(envelope);
});
