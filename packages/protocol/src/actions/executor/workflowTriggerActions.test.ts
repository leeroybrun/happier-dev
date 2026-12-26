import type { KeptWorkflowStartV1 } from '../../automations/automationArmedWorkflowMaterialV1.js';
import tweetnacl from 'tweetnacl';
import { signExternalActionApprovalInputV1, verifyExternalActionApprovalInputV1 } from '../externalActionExecutionAuthorization.js';
import { createEmptyActionAutomationPortV1 } from './actionAutomationAdmission.testkit.js';
import { decideApprovalRequestTransition } from '../../approvals/approvalRequestTransition.js';
import { resolveApprovalExecutor } from '../../approvals/resolveApprovalExecutor.js';
import { deriveAccountMlDsa65PublicKey, ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES } from '../../crypto/accountMlDsa65.js';
import { RpcError } from '../../rpc/errors.js';
import { admitAccountWritePolicy } from '../../crypto/accountScopedCipher.js';
import { bundledUsageModelPriceCatalog } from '../../usage/usageModelPriceCatalog.js';
import { describe, expect, it, vi } from 'vitest';
import { SessionInputAdmissionResultV1Schema } from '../../sessions/messages/sessionInputAdmission.js';
import { createSessionMembershipReadFixture } from '../../sessions/read/sessionReadBatchV1.testkit.js';
import { AutomationTriggerIdSchema } from '../../automations/automationTriggerIdentity.js';
import { HAPPIER_CLOUD_TERMS_VERSION } from '../../auth/hostedTermsAcceptance.js';
import { AutomationDefinitionDetailsRequestSchema, AutomationDefinitionDetailsResponseSchema, HomeMonitorStoredAutomationDefinitionV1Schema } from '../../automations/automationApiV3.js';
import type { AutomationDefinitionDetail, AutomationDefinitionReconcileRequest, AutomationTriggerDetail, AutomationV3RunMutationResponse } from '../../automations/automationApiV3.js';
import { WorkflowDefinitionV1Schema } from '../../workflows/workflowV1.js';
import { WorkflowDefinitionCreateRequestV1Schema } from '../../workflows/actionsV1.js';
import { DEPLOYMENT_RECEIPT_EVENT_REFS_V1 } from '../../deployments/deploymentReceiptEventsV1.js';
import { getWorkflowStarterExamplesV1 } from '../../workflows/builtins/examples.js';
import { resolveWorkflowDefinitionRefV1 } from '../../workflows/workflowDefinitionResolverV1.js';
import { invokeHostReviewedChildV1 } from './deploymentRoleChild.js';
import { createWorkflowTriggerActions, type WorkflowTriggerActionsDependencies } from './workflowTriggerActions.js';
import { WorkflowSubjectsListResultV1Schema } from '../../workflows/triggers/workflowTriggerActionsV1.js';
import { WorkflowTriggerListRequestV1Schema, WorkflowTriggerListResultV1Schema, WorkflowTriggerAddRequestV1Schema, WorkflowTriggerUpdateRequestV1Schema, WorkflowTriggerWriteResultV1Schema, WorkflowTriggerRemoveResultV1Schema } from '../../workflows/triggers/workflowTriggerActionsV1.js';
import { normalizeUsageQuery } from '../../inputs/usageQuery.js';
import { resolveUsagePageAggregation } from '../../usage/resolveUsagePageAggregation.js';
import { ActionsSettingsV1Schema } from '../actionSettings.js';
import { createWorkflowDefinitionActions, type WorkflowDefinitionArtifactOperations } from './workflowDefinitions.js';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } from '../../account/settings/sessionAgentSpawnPolicyV1.js';
import { createWorkflowActionExecutor } from './workflowAccountActions.js';
import { createActionExecutor } from '../actionExecutor.js';
import { computeActionInputApprovalDigestV1 } from '../decisionAuthority.js';
import type { ActionExecutorContext, ActionExecutorDeps } from './types.js';
import { WORKFLOW_TRIGGER_REMOVE_ACTION_ID } from '../workflowTriggerActionIds.js';
import { ApprovalRequestV2Schema, type ApprovalRequest } from '../../approvals/approvalRequestV1.js';
import { AutomationTriggerDetailSchema } from '../../automations/automationTriggerProjectionV1.js';
import { AutomationPullRequestTriggerSchema, AutomationSessionLifecycleTriggerSchema, projectAutomationSessionLifecycleStructuralTrigger, type AutomationSessionLifecycleTriggerInput, type AutomationTriggerDefinitionInput } from '../../automations/automationTriggerDefinition.js';
import { initialAutomationSessionLifecycleRemainingOccurrences } from '../../automations/automationSessionLifecycle.js';
import { AutomationActionTriggerSchema, projectAutomationActionTriggerStructuralV1 } from '../../automations/automationActionTriggerV1.js';
import { AutomationEncryptedTriggerDefinitionEnvelopeV1Schema } from '../../automations/automationTriggerDefinition.js';
import { createAutomationPluginEventTriggerDefinitionV1, openAutomationTriggerDefinitionStoredEnvelopeV1, sealAutomationTriggerDefinitionStoredEnvelopeV1 } from '../../automations/automationTriggerDefinitionStoredContent.js';
import { AutomationEventTriggerDefinitionStoredPayloadV1Schema, MAX_AUTOMATION_EVENT_FILTER_CLAUSES } from '../../automations/automationEventV1.js';
import { markSessionListQueryResultV1 } from '../../sessions/awareness/action.js';
import { ActionIdSchema } from '../actionIds.js';
import { getActionSpec } from '../actionSpecs.js';
import { resolveActionApprovalRouting } from '../actionApprovalPolicy.js';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1, readWorkflowActionOutputSchemaV1 } from '../actionCatalog.js';
import { resolveActionCurrentSessionScopeFailure } from './sessionListAccess.js';
import { AutomationStoredWorkflowDefinitionRecipeV2Schema, type AutomationStoredWorkflowDefinitionRecipeV2, openAutomationStoredWorkflowDefinitionV2 } from '../../automations/automationWorkflowRecipeV2.js';
import { AutomationStoredWorkflowDefinitionV2ReadSchema } from '../../automations/automationWorkflowRecipeSchemaV2.js';
import { readAutomationDefinitionDisplayV1 } from '../../automations/automationDefinitionDisplayReaderV1.js';
import { AUTOMATION_PRIVATE_DISPLAY_PLACEHOLDER_V1, AutomationDefinitionCreateRequestSchema, AutomationDefinitionDetailSchema } from '../../automations/automationApiV3.js';
import { SessionInitialTriggerAdmissionV1Schema } from '../../sessions/creation/sessionInitialTriggerAdmissionV1.js';
import { normalizeWorkflowActionThrownError } from './workflowAccountActions.js';
import { projectMachineActionRpcFailure, readActionFailureEnvelope } from './actionFailureEnvelope.js';
import { createAccountHealthCheckSourceReaderV1, createAccountWorkflowTriggerActions, readAccountStoredPluginEventTriggerV1 } from './workflowTriggerAccountHost.js';
import { createAccountScopedCryptoMaterialSnapshotV1, sealAccountScopedBlobCiphertext } from '../../crypto/accountScopedCipher.js';
import { isAvailableE2eeAutomationAccountEncryptionV1, type AdmittedAutomationAccountEncryptionV1 } from '../../automations/automationAccountCurrentnessV1.js';
import { AutomationSourceSelectorIdV1Schema } from '../../automations/automationOccurrenceV1.js';
import { DeploymentEnvironmentHeaderV1Schema, DeploymentBackupRunInputV1Schema } from '../../deployments/deploymentActionsV1.js';
import { HEALTH_CHECK_EVENT_REFS_V1, HOME_MONITOR_EVENT_REFS_V1 } from '../../deployments/healthCheckV1.js';
import { createHealthCheckSourceInstanceIdV1 } from '../../deployments/healthCheckSubjectV1.js';
import { createSavedHealthTransitionSourceInstanceIdV1 } from '../../deployments/healthCheckSourceV1.js';

import type { ArtifactRevisionProvenanceV1, ArtifactSavedByV1 } from '../../artifacts/artifactBinaryV1.js';
import { createNightlyBackupsWorkflowV1 } from '../../workflows/builtins/backupExamples.js';
import { readTriggerPresetV1, readTriggerTargetV1 } from '../../workflows/triggers/triggerTargetV1.js';
import type { ManagedMachinePresetV1 } from '../../machines/managed/managedMachinePresetV1.js';
import { prepareActionCompletionV1 } from '../actionCompletion.js';
import { StrictJsonValueSchema } from '../../json/strictJsonValue.js';
import { normalizePluginJsonSchema } from '../../plugins/actions/protocolComposableSchema.js';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, type ProviderConnectionsCatalogV1 } from '../../providers/connections/connectionRowsV1.js';
import { ProviderConnectionV1Schema } from '../../providers/connections/v1.js';
import { ProviderMachineGrantV1Schema } from '../../providers/grants/v1.js';
import { readRunProvidersV1 } from '../../workflows/workflowRunProvidersV1.js';
import { readArmedWorkflowSignInNeedsV1 } from '../../workflows/workflowRunSignInsV1.js';
import { validateExecutionRunProfileResult } from '../../execution/runs/resultContract.js';
import { digestScopedSessionKey } from '../../crypto/scopedSessionKeyDigestV1.js';

function expectDeclaredActionOutput(actionId: Parameters<typeof getActionSpec>[0], result: unknown) {
  const spec = getActionSpec(actionId);
  const strict = StrictJsonValueSchema.safeParse(result);
  expect(strict.success, strict.success ? '' : JSON.stringify(strict.error.issues)).toBe(true);
  if (!strict.success) throw new Error('Expected a strict JSON Action result');
  expect(spec.outputSchema?.safeParse(result).success).toBe(true);
  expect(prepareActionCompletionV1(spec.completion, { ok: true, result })).toMatchObject({ kind: 'completed' });
  const contract = freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(spec));
  if (!contract) throw new Error('Expected the declared Workflow Action contract');
  expect(validateExecutionRunProfileResult(strict.data, { kind: 'json',
    schema: normalizePluginJsonSchema(readWorkflowActionOutputSchemaV1(contract)),
  })).toMatchObject({ ok: true });
}

const definition = WorkflowDefinitionV1Schema.parse({ version: 1,
  defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
  blocks: [{ kind: 'step', id: 'prompt', document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' } }],
});
const trigger = { kind: 'schedule' as const, enabled: true,
  schedule: { kind: 'interval' as const, scheduleExpr: null, everyMs: 60_000, timezone: null } };
const project = { machineId: 'machine-one', directory: '/workspace' };

it('arms a Project schedule on definition creation, preserving Home refusal and retry identity', async () => {
  const definitionId = 'c0cc39e1-a511-4168-a533-ff1f4f28a473';
  const triggerId = '7dc5735c-2924-4a63-ae9a-bd025ab40fdd';
  const input = WorkflowDefinitionCreateRequestV1Schema.parse({
    definitionId, definition, metadata: { title: 'Review' },
    schedule: { project, triggers: [{ triggerId, trigger }] },
  });
  const { deps, rows } = fixture();
  const caller = { surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner', actionCaller: { kind: 'host' } } as const;
  const refusal = Object.assign(new Error('Home schedule conflicts with an existing create'), { code: 'automation_create_conflict', status: 409 });
  let homeFailure = true;
  let incumbent: AutomationDefinitionDetail | undefined;
  const homeCreate = deps.automations.create;
  let artifact: Awaited<ReturnType<WorkflowDefinitionArtifactOperations['read']>> = null;
  const triggers = createWorkflowTriggerActions({ ...deps, automations: { ...deps.automations, create: async (request) => {
    expect(artifact?.artifactId).toBe(definitionId);
    if (homeFailure) {
      incumbent ??= await homeCreate({ ...request, enabled: false, triggers: [] });
      throw refusal;
    }
    return homeCreate(request);
  } } });
  const definitions = createWorkflowDefinitionActions({
    artifactStore: {
      list: async () => ({ items: [] }),
      read: async (id) => artifact?.artifactId === id ? artifact : null,
      create: async (request) => {
        if (artifact) throw Object.assign(new Error('Artifact exists'), { code: 'conflict' });
        artifact = { ...request, ownerAccountId: 'owner', access: 'owner', updatedAt: 1, revision: { headerVersion: 1, bodyVersion: 1 } };
      },
      update: async () => { throw new Error('Unexpected Artifact update'); },
      delete: async () => { throw new Error('Unexpected Artifact deletion'); },
    },
    encodeListCursor: (row) => row.artifactId,
    saveWorkflowSchedule: (schedule, caller) => triggers.saveWorkflowSchedule(schedule, caller),
  });

  const createFailure = await definitions.create(input, undefined, caller).catch((error: unknown) => error);
  const actionFailure = normalizeWorkflowActionThrownError(createFailure, undefined, false, 'workflow.definition.create');
  const publicFailure = readActionFailureEnvelope(projectMachineActionRpcFailure(actionFailure));
  expect(publicFailure).toMatchObject({
    errorCode: 'currentness_conflict',
    workflowScheduleRecovery: { definitionId },
  });
  expect(publicFailure?.failureCause).toEqual({
    phase: 'workflow.definition.create', errorClass: 'Error', errorCode: 'automation_create_conflict', httpStatus: 409,
  });
  expect(createFailure).toMatchObject({ cause: refusal });
  expect(artifact).toMatchObject({ artifactId: definitionId });
  const corrected = { ...input, metadata: { title: 'Edited title' } };
  await expect(definitions.create(corrected, undefined, caller)).rejects.toMatchObject({ code: 'currentness_conflict' });
  expect(normalizeWorkflowActionThrownError(refusal, undefined, false, 'workflow.definition.create')).toMatchObject({
    errorCode: 'currentness_conflict', failureCause: { errorCode: 'automation_create_conflict' },
  });
  expect(incumbent).toMatchObject({ id: definitionId, enabled: false, triggers: [] });
  expect([...rows.values()]).toEqual([incumbent]);
  rows.delete(definitionId);
  homeFailure = false;
  await expect(definitions.create(input, undefined, caller)).resolves.toMatchObject({ definitionId });
  expect([...rows.values()]).toMatchObject([{
    id: definitionId, workflowDefinitionId: definitionId, enabled: true, lastRunAt: null,
    assignments: [{ machineId: project.machineId, enabled: true }],
    triggers: [{ id: triggerId, enabled: true, schedule: trigger.schedule }],
  }]);
});

it('schedules a Workflow whose title is longer than an Automation name', async () => {
  const { deps, rows } = fixture();
  const actions = createWorkflowTriggerActions(deps);
  const title = 'Read every new note in the project folder and write a short list of what changed since yesterday '.repeat(3).trim();
  const definitionId = 'c0cc39e1-a511-4168-a533-ff1f4f28a473';
  await actions.saveWorkflowSchedule({ definitionId, definition, metadata: { title, description: 'Long '.repeat(500) },
    project, triggers: [{ triggerId: '7dc5735c-2924-4a63-ae9a-bd025ab40fdd', trigger }] },
  { surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner' });
  const [row] = [...rows.values()];
  expect(row).toMatchObject({ workflowDefinitionId: definitionId, enabled: true });
  expect(row!.name.length).toBeLessThanOrEqual(128);
  expect(title.startsWith(`${row!.name} `)).toBe(true);
  // Our own check of what was asked isn't a Home that failed to answer.
  const refused = await actions.saveWorkflowSchedule({ definitionId, definition, metadata: { title: ' ' }, project, triggers: [] },
    { surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner' }).catch((error: unknown) => error);
  expect(normalizeWorkflowActionThrownError(refused, undefined, false, 'workflow.definition.create'))
    .toMatchObject({ errorCode: 'invalid_input' });
});

it('refuses a saved Session for a step with its own worktree, and still lets an old one be turned off', async () => {
  const { resolveBuiltinWorkflowDefinitionV1 } = await import('../../workflows/builtins/catalog.js');
  const { deps, rows } = fixture(resolveBuiltinWorkflowDefinitionV1('parallel-implementations')!.definition);
  const actions = createWorkflowTriggerActions(deps);
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const session = { kind: 'session', session: { serverId: 'home', sessionId: 'session-one' } };
  const agent = { kind: 'agent', choice: { kind: 'preset', presetId: 'builder' },
    placement: { executionTarget: { serverId: 'home', machineId: project.machineId }, directory: { kind: 'path', path: project.directory } } };
  const inputs = { request: 'Build it', first: agent, second: agent, third: agent };
  const target = { kind: 'workflow' as const, ref: workflow };
  const refusal = { ok: false, errorCode: 'invalid_input', error: expect.stringMatching(/own folder.*Agent or a model/u),
    details: { issues: [{ path: '/inputs/second', blockId: 'implement-second' }] } };
  const refused = (action: Promise<unknown>, id: string) => action.then(() => 'saved', error => normalizeWorkflowActionThrownError(error, undefined, true, id));

  expect(await refused(actions.add({ target, project, trigger, inputs: { ...inputs, second: session } }, caller), 'workflow.trigger.add')).toMatchObject(refusal);
  expect(rows.size).toBe(0);

  const { set } = await actions.add({ target, project, trigger, inputs }, caller);
  const change = async (patch: Parameters<typeof actions.update>[0]['patch']) => {
    const current = (await actions.list({ automationId: set.automationId })).sets[0]!;
    return actions.update({ automationId: set.automationId, expectedRevision: current.revision, patch }, caller);
  };
  expect(await refused(change({ inputs: { ...inputs, second: session } }), 'workflow.trigger.update')).toMatchObject(refusal);
  expect((await actions.list({ automationId: set.automationId })).sets[0]?.context?.inputs).toEqual(inputs);

  // Saved before this was refused: it can still be turned off.
  const row = structuredClone(rows.get(set.automationId)!);
  const stored = row.executionRecipe?.v === 2 && row.executionRecipe.workflow.t === 'plain' ? row.executionRecipe.workflow.v as { inputs?: unknown } : null;
  if (!stored) throw new Error('Expected a plain stored Workflow');
  stored.inputs = { ...inputs, second: session };
  rows.set(row.id, row);
  expect((await change({ enabled: false })).set).toMatchObject({ enabled: false });
  expect(await refused(change({ enabled: true }), 'workflow.trigger.update')).toMatchObject(refusal);
});

it('saves where a Workflow runs before its first trigger exists', async () => {
  const { deps, rows } = fixture();
  const actions = createWorkflowTriggerActions(deps);
  const { schedule, ...input } = WorkflowDefinitionCreateRequestV1Schema.parse({
    definitionId: 'c0cc39e1-a511-4168-a533-ff1f4f28a473', definition, metadata: { title: 'Investigate' },
    schedule: { project, triggers: [] },
  });
  if (!schedule) throw new Error('Expected the authored place');
  await actions.saveWorkflowSchedule({ ...input, ...schedule, definition },
    { surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner' });
  expect([...rows.values()]).toMatchObject([{ id: input.definitionId, workflowDefinitionId: input.definitionId, enabled: false,
    assignments: [{ machineId: project.machineId, enabled: true }], triggers: [] }]);
});

it('schedules a Role step only when the Role or this Machine names an Agent for it', async () => {
  const { deps, rows } = fixture();
  const scout = WorkflowDefinitionV1Schema.parse({ ...definition, defaults: { roleId: 'scout' } });
  const conditional = WorkflowDefinitionV1Schema.parse({ ...definition, blocks: [definition.blocks[0], { kind: 'if', id: 'gate',
    when: { kind: 'exists', value: { kind: 'literal', value: true } },
    then: [{ ...definition.blocks[0], id: 'maybe', execution: { roleId: 'scout' } }], otherwise: [] }] });
  const caller = { surface: 'ui' as const, authority: 'present_user' as const };
  let installedAgent: typeof definition.defaults.agentTarget;
  let reads = 0;
  const actions = createWorkflowTriggerActions({ ...deps, resolveMaterializer: async () => {
    reads += 1;
    return { effects: { resolveTargetAvailability: async () => true,
      readScheduledRoleAgentInventory: async () => installedAgent ? [{ target: installedAgent, title: 'Claude' }] : [] } };
  } });
  const add = (source: typeof scout, extra: object = {}) => actions.add({ target: { kind: 'inline', definition: source }, project, trigger, ...extra }, caller);
  await expect(add(scout)).rejects.toMatchObject({ code: 'target_unavailable',
    details: { reason: 'engine_unavailable', roleId: 'scout', blockId: 'prompt', installedAgents: [] } });
  await expect(actions.saveWorkflowSchedule({ definitionId: 'c0cc39e1-a511-4168-a533-ff1f4f28a473', definition: scout,
    metadata: { title: 'Digest' }, project, triggers: [{ triggerId: '7dc5735c-2924-4a63-ae9a-bd025ab40fdd', trigger }] }, caller))
    .rejects.toMatchObject({ code: 'target_unavailable', details: { reason: 'engine_unavailable' } });
  expect(rows.size).toBe(0);
  // A person can keep it switched off, and a step an If may skip is the Run's to refuse.
  const disabled = await add(scout, { trigger: { ...trigger, enabled: false } });
  const enable = { automationId: disabled.set.automationId, triggerId: disabled.triggerId,
    expectedRevision: disabled.set.revision, patch: { enabled: true } };
  await expect(actions.update(enable, caller)).rejects.toMatchObject({ code: 'target_unavailable',
    details: { reason: 'engine_unavailable', roleId: 'scout', installedAgents: [] } });
  await add(conditional);
  await add(scout, { roleOverrides: [{ roleId: 'scout', engine: { agentTargetKey: 'agent:happier.agent.codex/codex' } }] });
  installedAgent = definition.defaults.agentTarget;
  await add(scout);
  expect(rows.size).toBe(4);
  reads = 0;
  await add(definition);
  expect(reads).toBe(0);
});

it.each([
  { kind: 'pool' as const, homeId: 'home-one', poolId: '8f1c2d34-5a6b-4c7d-8e9f-0a1b2c3d4e5f', projectFiles: { kind: 'none' as const } },
  { kind: 'preset' as const, homeId: 'home-one', presetId: 'preset-one', projectFiles: { kind: 'none' as const } },
])('leaves the Agent of a scheduled Role step to the Run where no computer exists yet ($kind)', async (sessionPlacement) => {
  const { deps } = fixture();
  const scout = WorkflowDefinitionV1Schema.parse({ ...definition, defaults: { roleId: 'scout' } });
  // Only a computer can say which Agents it has; the id of a Pool or a setup is none.
  const actions = createWorkflowTriggerActions({ ...deps, resolveMaterializer: async () => ({ effects: {
    resolveTargetAvailability: async () => true,
    readScheduledRoleAgentInventory: async () => { throw new Error('Forbidden'); } } }) });
  const saved = await actions.add({ target: { kind: 'inline', definition: scout }, trigger, project: { directory: '~', sessionPlacement } },
    { surface: 'ui', authority: 'present_user' });
  expect(saved.set).toMatchObject({ enabled: true, project: { sessionPlacement } });
});

it.each([
  { place: 'pool', steps: 'role' }, { place: 'pool', steps: 'agent' }, { place: 'pool', steps: 'action' },
  { place: 'preset', steps: 'role' }, { place: 'preset', steps: 'agent' }, { place: 'preset', steps: 'action' },
] as const)('lets an Agent schedule a $steps step where no computer exists yet ($place)', async ({ place, steps }) => {
  const { createWorkflowMaterializationHostV1 } = await import('./workflowMaterializationHost.js');
  const { deps, rows } = fixture();
  const files = { projectFiles: { kind: 'none' as const } };
  const sessionPlacement = place === 'pool'
    ? { kind: 'pool' as const, homeId: 'home-one', poolId: '8f1c2d34-5a6b-4c7d-8e9f-0a1b2c3d4e5f', ...files }
    : { kind: 'preset' as const, homeId: 'home-one', presetId: 'preset-one', ...files };
  const source = steps === 'agent' ? definition : steps === 'role' ? WorkflowDefinitionV1Schema.parse({ ...definition, defaults: { roleId: 'scout' } })
    : WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'policy', actionId: 'actions.policy.get',
      input: { profiles: { kind: 'literal', value: true } } }] });
  // The Home answers for real computers only.
  const resolveMaterializer = createWorkflowMaterializationHostV1({ serverId: 'home', isHomeEquivalent: () => true,
    readAuthorizedSession: async () => null, readRoleSelection: async () => ({}), readLaunchProfile: async () => null,
    readWorkflowDefinition: async () => null, readDefaultSessionAgentTarget: async () => definition.defaults!.agentTarget!,
    readHostActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
    callMachineAction: async () => { throw new Error('Forbidden'); } });
  const caller = { ...ownCaller, agentStartContext: { ...ownCaller.agentStartContext, roles: {} } };
  const add = (context: ActionExecutorContext) => createWorkflowTriggerActions({ ...deps, resolveMaterializer })
    .add({ target: { kind: 'inline', definition: source }, trigger, project: { directory: '~', sessionPlacement } }, context);
  expect((await add(caller)).set).toMatchObject({ enabled: true, project: { sessionPlacement } });
  // An Agent held to its own computer gets no other one through a Pool or a setup.
  if (steps !== 'action') await expect(add({ ...caller, agentStartContext: { ...caller.agentStartContext, machineDriveReach: { kind: 'own_machine' } } }))
    .rejects.toMatchObject({ code: 'definition_exceeds_authority' });
  expect(rows.size).toBe(1);
});

it('retains the saved trigger identity when the Home refuses a webhook subscription', async () => {
  const { deps } = fixture();
  const pluginId = 'happier.mcp.events';
  const event = {
    kind: 'pluginEvent' as const, enabled: true, sourceContractVersion: 1,
    eventRef: { pluginId, localId: 'mcp/fixture/ready' },
    displayLabel: 'Fixture ready', sourceInstanceId: 'fixture-ready',
    sourceConfig: { serverId: 'fixture', eventName: 'ready', delivery: 'webhook' }, filter: null, maximumObservationAgeMs: null,
    observationTransport: { kind: 'checkpointedPull' as const, watcherMaterializationRef: {
      pluginId, machineId: project.machineId, materializationId: 'events',
    } },
  };
  const actions = createWorkflowTriggerActions({ ...deps, automations: {
    ...deps.automations,
    async create(...args) {
      const saved = await deps.automations.create(...args);
      return { ...saved, managedSep3415Webhooks: [{ triggerId: saved.triggers[0]!.id,
        result: { kind: 'unavailable', code: 'mcp_webhook_subscription_forbidden' } }] };
    },
  } });
  const saved = WorkflowTriggerWriteResultV1Schema.parse(await actions.add({
    observationOnly: { kind: 'observationOnly' }, trigger: event,
  }));
  expect(saved).toMatchObject({
    triggerId: saved.set.triggers[0]?.id,
    postWriteFailure: { ok: false, errorCode: 'mcp_webhook_subscription_forbidden' },
  });
});

it('accepts authored dispatch settings on trigger creation and clears the cap on update', () => {
  expect(WorkflowTriggerAddRequestV1Schema.parse({
    workflow, project, trigger, priority: 'high', maxActiveRuns: 1,
  })).toMatchObject({ priority: 'high', maxActiveRuns: 1 });
  expect(WorkflowTriggerUpdateRequestV1Schema.parse({
    automationId: 'automation-one', expectedRevision: 1, patch: { priority: 'normal', maxActiveRuns: null },
  }).patch).toEqual({ priority: 'normal', maxActiveRuns: null });
});

it('sends an E2EE scheduled digest destination only in the signed hosted arm', async () => {
  const { deps } = fixture();
  const cloudDataView = { dataViewId: 'published-view', revision: 4 };
  const deliveryBinding = { connectionId: 'connection', connectionRevision: 7, destinationDigest: 'a'.repeat(64),
    credentialResourceId: 'credential', credentialRevision: 3 };
  const destination = { connectionId: deliveryBinding.connectionId, endpoint: { id: 'chat' } };
  const hostedDeliverySelection = {
    binding: deliveryBinding,
    connectionContract: { pluginId: 'test.channels', collectionId: 'channel-state', schemaVersion: 1, contractDigest: 'A'.repeat(43) },
    providerPluginId: 'test.channel-provider',
  };
  const create = vi.fn(deps.automations.create);
  const actions = createWorkflowTriggerActions({ ...deps,
    automations: { ...deps.automations, create },
    prepareArm: async input => {
      if (input.presetTarget || !input.context.hostedDeliverySelection || !input.context.observationOnly.hostedDataViewDigest) return null;
      const { connectionId, connectionRevision, destinationDigest, credentialResourceId, credentialRevision }
        = input.context.hostedDeliverySelection.binding;
      return {
        v: 1, issuerMode: 'hosted_escrow', homeId: 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z',
        automationId: input.automationId, templateVersion: input.templateVersion,
        armingGrantId: '39a83d13-855f-48ae-be88-d67404f2f47d',
        resources: [{ kind: 'savedSecret', ownerAccountId: 'requester', resourceId: credentialResourceId,
          resourceRevision: credentialRevision }],
        accountSignature: 'account-proof',
        hostedDelivery: { dataViewId: input.context.cloudDataView.dataViewId, dataViewRevision: input.context.cloudDataView.revision,
          connectionId, connectionRevision, destinationDigest },
        hostedMaterial: { destination: input.context.observationOnly.hostedDataViewDigest.destination },
      };
    },
  });
  const draft = { observationOnly: { kind: 'observationOnly' as const, hostedDataViewDigest: { destination } },
    trigger, cloudDataView, armingCustody: 'hosted' as const, hostedDeliverySelection };
  await expect(actions.add(draft, { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } })).resolves.toMatchObject({
    set: { observationOnly: { kind: 'observationOnly' } },
  });
  const written = create.mock.calls[0]?.[0];
  expect(written?.observationOnly).toEqual({ kind: 'observationOnly', templateVersion: 1 });
  expect(written?.restrictedArmingGrant).toMatchObject({ accountSignature: 'account-proof', hostedMaterial: { destination } });
});

it('prepares an arm from the final preset context only after present-user admission', async () => {
  const f = fixture();
  const create = vi.fn(f.deps.automations.create);
  const reconcile = vi.fn(f.deps.automations.reconcile);
  const sealContext = vi.fn(f.deps.sealContext);
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const unattended = { surface: 'mcp', authority: 'account_automation', actionCaller: { kind: 'host' } } as const;
  const presetTarget = { homeId: 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z', presetId: 'hosted-preset' };
  const makeArm = ({ automationId, templateVersion }: { automationId: string; templateVersion: number }) => ({
    v: 1 as const, homeId: presetTarget.homeId, automationId, templateVersion,
    armingGrantId: '39a83d13-855f-48ae-be88-d67404f2f47d', recipientBindingDigest: 'A'.repeat(43),
    sealedContent: 'installation-sealed-content', resources: [],
  });
  const prepareArm = vi.fn<NonNullable<WorkflowTriggerActionsDependencies['prepareArm']>>(async input => makeArm(input));
  const actions = createWorkflowTriggerActions({ ...f.deps, prepareArm, sealContext,
    automations: { ...f.deps.automations, create, reconcile } });
  const arming = { armingCustody: 'device' as const };
  const add = { workflow, project: { ...project, sessionPlacement: { kind: 'preset' as const, ...presetTarget } },
    trigger, ...arming };
  expect(WorkflowTriggerAddRequestV1Schema.safeParse({ ...add, restrictedArmingGrant: makeArm({
    automationId: 'untrusted', templateVersion: 1,
  }) }).success).toBe(false);
  await expect(actions.add(add, unattended)).rejects.toMatchObject({ code: 'present_user_required' });
  expect(prepareArm).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  const saved = await actions.add(add, caller);
  const identity = { automationId: saved.set.automationId, templateVersion: 1 };
  expect(prepareArm).toHaveBeenNthCalledWith(1, expect.objectContaining({
    ...identity, presetTarget, resources: [], context: sealContext.mock.calls[0]?.[0].context,
  }), undefined);
  expect(prepareArm.mock.invocationCallOrder[0]).toBeLessThan(sealContext.mock.invocationCallOrder[0]);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ automationId: identity.automationId, restrictedArmingGrant: makeArm(identity) }), undefined, undefined);

  const update = { automationId: saved.set.automationId, expectedRevision: saved.set.revision,
    patch: { display: { name: 'New name', description: null } }, ...arming };
  await expect(actions.update(update, unattended)).rejects.toMatchObject({ code: 'present_user_required' });
  await expect(actions.update({ ...update, expectedRevision: saved.set.revision + 1 }, caller))
    .rejects.toMatchObject({ code: 'currentness_conflict' });
  expect(prepareArm).toHaveBeenCalledTimes(1);
  expect(reconcile).not.toHaveBeenCalled();
  await actions.update(update, caller);
  const refreshed = { ...identity, templateVersion: 2 };
  expect(prepareArm).toHaveBeenNthCalledWith(2, expect.objectContaining({
    ...refreshed, presetTarget, resources: [], context: sealContext.mock.calls[1]?.[0].context,
  }), undefined);
  expect(sealContext.mock.calls[1]?.[0].context.display?.name).toBe('New name');
  expect(prepareArm.mock.invocationCallOrder[1]).toBeLessThan(sealContext.mock.invocationCallOrder[1]);
  expect(reconcile).toHaveBeenCalledWith(saved.set.automationId, expect.objectContaining({
    expectedTemplateVersion: saved.set.revision, restrictedArmingGrant: makeArm(refreshed),
  }), expect.anything(), undefined, undefined);

  const rearm = { ...update, expectedRevision: refreshed.templateVersion, patch: {} };
  prepareArm.mockResolvedValueOnce(null);
  await expect(actions.update(rearm, caller)).rejects.toMatchObject({ code: 'automation_rearm_required' });
  expect(sealContext).toHaveBeenCalledTimes(2);
  expect(f.rows.get(saved.set.automationId)?.templateVersion).toBe(refreshed.templateVersion);
  await actions.update(rearm, caller);
  expect(reconcile).toHaveBeenLastCalledWith(saved.set.automationId, expect.objectContaining({
    restrictedArmingGrant: makeArm({ ...identity, templateVersion: 3 }),
  }), expect.anything(), undefined, undefined);

  const merged = await actions.add({ ...add, display: { name: 'Merged name', description: null } }, caller);
  expect(merged.set.automationId).toBe(saved.set.automationId);
  expect(prepareArm).toHaveBeenCalledTimes(5);
  expect(prepareArm).toHaveBeenLastCalledWith(expect.objectContaining({
    automationId: saved.set.automationId, templateVersion: 4, presetTarget,
    context: expect.objectContaining({ display: { name: 'Merged name', description: null } }),
  }), undefined);
});

it('keeps Cloud Social placement on the Automation while authoring from a Machine project', async () => {
  const f = fixture();
  const create = vi.fn(f.deps.automations.create);
  const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations, create } });
  const cloudGrowth = { siteId: 'site-one', jobKind: 'social_publish', scheduledPostId: 'post-one', teamId: null } as const;
  await actions.add({ target: { kind: 'inline', definition }, project, cloudGrowth,
    trigger: { kind: 'schedule', enabled: true, schedule: { kind: 'once', scheduledAt: Date.now() + 60_000 } } });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ cloudGrowth, assignments: [] }), undefined, undefined);
});

it('keeps Cloud Learning schedules separate from Machine Workflows, rejects conflicting Sites and reopens the admitted Site for legacy inputs', async () => {
  const f = fixture();
  const automation = f.deps.automations;
  const reconcile = vi.fn(automation.reconcile);
  const workflow = 'plugin:happier.seo/seo-deploy-impact-learning';
  let machineOffline = false;
  const actions = createWorkflowTriggerActions({
    ...f.deps,
    async resolveWorkflow(ref) {
      if (machineOffline) throw Object.assign(new Error('Selected Machine is offline'), { code: 'source_unavailable' });
      const resolved = await resolveWorkflowDefinitionRefV1(ref, {
        readPluginWorkflows: async () => [{ workflow, pluginId: 'happier.seo', version: '1',
          title: 'Deploy impact', definition }],
      });
      if (resolved) return resolved;
      throw new Error('Unexpected Workflow source');
    },
    automations: { ...automation, reconcile, async create(input, ...args) {
      const saved = await automation.create(input, ...args);
      if (input.cloudGrowth?.jobKind !== 'workflow_template') return saved;
      const siteId = input.cloudGrowth.siteId;
      const hosted = { ...saved, hostedWorkflow: true as const, ...(siteId == null ? {} : { hostedWorkflowSiteId: siteId }) };
      f.rows.set(saved.id, hosted);
      return hosted;
    } },
  });
  const add = (siteId: string, authoringProject?: typeof project) => actions.add({ workflow,
    ...(authoringProject ? { project: authoringProject } : {}), trigger, inputs: { siteId },
    cloudGrowth: { jobKind: 'workflow_template', workflow, siteId } });
  const first = await add('first-site', project);
  const second = await add('second-site');
  const conflict = { siteId: 'second-site' };
  const expectedTarget = { jobKind: 'workflow_template' as const, workflow, siteId: 'first-site' };
  await expect(actions.add({ workflow, project, trigger, inputs: conflict, cloudGrowth: expectedTarget }))
    .rejects.toMatchObject({ code: 'invalid_input' });
  await expect(actions.update({ automationId: first.set.automationId, expectedRevision: first.set.revision,
    patch: { inputs: conflict } })).rejects.toMatchObject({ code: 'invalid_input' });
  const machine = await actions.add({ workflow, project, trigger, inputs: { siteId: 'machine-site' } });
  expect(new Set([first.set.automationId, second.set.automationId, machine.set.automationId]).size).toBe(3);
  expect([...f.rows.values()].map(row => ({ assignments: row.assignments.map(a => a.machineId),
    triggers: row.triggers.length }))).toEqual([
    { assignments: [], triggers: 1 }, { assignments: [], triggers: 1 },
    { assignments: [project.machineId], triggers: 1 },
  ]);
  const retained = f.rows.get(first.set.automationId)!;
  const legacyMismatch = { ...retained, hostedWorkflowSiteId: 'second-site' };
  f.rows.set(retained.id, legacyMismatch);
  machineOffline = true;
  const { sets } = await actions.list({ workflow });
  expect(sets).toEqual(expect.arrayContaining([
    expect.objectContaining({ automationId: first.set.automationId, hostedWorkflow: true, health: 'available',
      context: expect.objectContaining({ inputs: conflict }), placements: [] }),
    expect.objectContaining({ automationId: second.set.automationId, hostedWorkflow: true, health: 'available',
      context: expect.objectContaining({ inputs: { siteId: 'second-site' } }), placements: [] }),
    expect.objectContaining({ automationId: machine.set.automationId, health: 'source_unavailable' }),
  ]));
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const paused = await actions.update({ automationId: first.set.automationId, expectedRevision: first.set.revision,
    patch: { enabled: false } }, caller);
  expect(paused.set).toMatchObject({ automationId: first.set.automationId, enabled: false, placements: [],
    triggers: [expect.objectContaining({ id: first.triggerId })] });
  const resumed = await actions.update({ automationId: first.set.automationId, expectedRevision: paused.set.revision,
    patch: { enabled: true } }, caller);
  expect(resumed.set).toMatchObject({ automationId: first.set.automationId, enabled: true, placements: [],
    triggers: [expect.objectContaining({ id: first.triggerId })] });

  machineOffline = false;
  const third = await add('third-site', project);
  reconcile.mockClear();
  const cloudGrowth = { jobKind: 'workflow_template' as const, workflow, siteId: 'third-site',
    conversionGoal: { environmentId: 'site-environment', event: 'signup' } };
  const retargeted = await actions.update({ automationId: third.set.automationId, expectedRevision: third.set.revision,
    patch: { enabled: true, cloudGrowth } }, caller);
  expect(retargeted.set).toMatchObject({ enabled: true, placements: [], context: { inputs: { siteId: 'third-site' } } });
  expect(reconcile.mock.calls[0]?.[1]).toMatchObject({ enabled: true, cloudGrowth, assignments: [] });
});

it('preserves the typed placement refusal before saving a hosted trigger with a content-reading child', async () => {
  const child = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, blocks: [
    { kind: 'action', id: 'private-status', actionId: 'session.status.get',
      input: { sessionId: { kind: 'literal', value: 'session-one' } } },
  ] });
  const f = fixture(child);
  const target = { kind: 'inline' as const, definition: WorkflowDefinitionV1Schema.parse({
    version: 1, defaults: {}, blocks: [{ kind: 'workflow', id: 'child', workflowRef: workflow, input: {} }],
  }) };
  const cloudGrowth = { siteId: 'site-one', jobKind: 'social_publish', scheduledPostId: 'post-one', teamId: null } as const;
  const result = await f.actions.add({ target, project, cloudGrowth,
    trigger: { kind: 'schedule', enabled: true, schedule: { kind: 'once', scheduledAt: Date.now() + 60_000 } },
  }).catch(error => normalizeWorkflowActionThrownError(error, undefined, true, 'workflow.trigger.add'));
  expect(result).toMatchObject({ ok: false, errorCode: 'placement_requires_session_machine',
    details: { blockId: 'private-status' } });
  expect(f.rows.size).toBe(0);
});

it.each([
  ['create', 'a private Session Preset', 'placement_cannot_read_private_session_preset', { kind: 'step',
    document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' },
    execution: { executionTarget: { kind: 'session' }, profileId: 'private-session-preset' } }],
  ['rearm', 'a private Session Preset', 'placement_cannot_read_private_session_preset', { kind: 'step',
    document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' },
    execution: { executionTarget: { kind: 'session' }, profileId: 'private-session-preset' } }],
] as const)('refuses to %s a Restricted Automation with a step that needs %s', async (operation, _needs, code, step) => {
  const f = fixture();
  const target = { kind: 'inline' as const, definition: WorkflowDefinitionV1Schema.parse({
    version: 1, defaults: definition.defaults, blocks: [{ ...step, id: 'cannot-run' }],
  }) };
  const draft = { target, project: { ...project, sessionPlacement: {
    kind: 'preset' as const, homeId: 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z', presetId: 'hosted-machine-preset',
  } }, trigger };
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const prepareArm = vi.fn<NonNullable<WorkflowTriggerActionsDependencies['prepareArm']>>(async () => null);
  const actions = createWorkflowTriggerActions({ ...f.deps, prepareArm });
  const saved = operation === 'rearm' ? await actions.add(draft, caller) : undefined;
  const before = [...f.rows.entries()];
  const request = saved
    ? actions.update({ automationId: saved.set.automationId, expectedRevision: saved.set.revision,
      patch: {}, armingCustody: 'hosted' }, caller)
    : actions.add({ ...draft, armingCustody: 'hosted' }, caller);

  const refusal = await request.catch(error => normalizeWorkflowActionThrownError(error, undefined, true,
    saved ? 'workflow.trigger.update' : 'workflow.trigger.add'));
  expect(refusal).toMatchObject({ ok: false, errorCode: code, details: { blockId: 'cannot-run' } });
  expect(prepareArm).not.toHaveBeenCalled();
  expect([...f.rows.entries()]).toEqual(before);
});

it('seals the Workflows a trigger runs as this save opened them, and says when one has a newer version', async () => {
  const f = fixture();
  const savedBy = { kind: 'person', accountId: 'owner' } as const;
  f.saveSourceAs(savedBy, 100);
  const prepareArm = vi.fn<NonNullable<WorkflowTriggerActionsDependencies['prepareArm']>>();
  let choices = ActionsSettingsV1Schema.parse({ v: 1 });
  const actions = createWorkflowTriggerActions({ ...f.deps, prepareArm, readActionsSettings: async () => choices });
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const hosted = { homeId: 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z', presetId: 'preset' };
  // The arm's own checks belong to its signer; here it answers for the exact trigger it was asked to seal.
  prepareArm.mockImplementation(async input => ({ issuerMode: 'hosted_escrow', automationId: input.automationId,
    templateVersion: input.templateVersion, homeId: hosted.homeId } as unknown as Awaited<ReturnType<typeof prepareArm>>));
  const { set } = await actions.add({ target: { kind: 'inline', definition: WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {},
    blocks: [{ kind: 'workflow', id: 'child', workflowRef: workflow, input: {} }] }) }, trigger, armingCustody: 'hosted',
  project: { directory: '~', sessionPlacement: { kind: 'preset', ...hosted } } }, caller);
  expect(prepareArm.mock.calls[0]![0]).toMatchObject({ workflowCopy: {
    children: { [workflow]: { definition, revision: { bodyVersion: 2 }, savedBy } } } });

  // The Home reads a sealed start back beside the trigger that has one.
  const read = async () => {
    f.rows.set(set.automationId, { ...f.rows.get(set.automationId)!, arming: { kind: 'hosted', scope: 'own' } });
    return (await actions.list({ automationId: set.automationId })).sets[0]!;
  };
  expect(await read()).not.toHaveProperty('armedWorkflowOutdated');
  f.saveSourceAs(savedBy, 200);
  const outdated = await read();
  expect(outdated).toMatchObject({ armedWorkflowOutdated: true });
  expect(outdated).not.toHaveProperty('armedActionChoicesOutdated');
  await actions.update({ automationId: set.automationId, expectedRevision: outdated.revision, patch: {}, armingCustody: 'hosted' }, caller);
  expect(prepareArm.mock.calls[1]![0]).toMatchObject({ workflowCopy: { children: { [workflow]: { revision: { bodyVersion: 3 } } } } });
  expect(await read()).not.toHaveProperty('armedWorkflowOutdated');
  // An Agent step starts a Session, so the person's earlier choice for that is what the sealed start would still use.
  choices = ActionsSettingsV1Schema.parse({ v: 1, actions: { 'session.spawn_new': { enabled: false } } });
  expect(await read()).toMatchObject({ armedWorkflowOutdated: true, armedActionChoicesOutdated: true });
});

it('renews a sealed start by itself only for whoever held it when the person saved it', async () => {
  const f = fixture(WorkflowDefinitionV1Schema.parse({ ...definition, blocks: definition.blocks.map(block =>
    ({ ...block, execution: { roleId: 'reviewer' } })) }));
  const savedBy = { kind: 'person', accountId: 'owner' } as const;
  f.saveSourceAs(savedBy, 100);
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const preset = { homeId: 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z', presetId: 'preset' };
  const computer = (machineId: string, installationId = `${machineId}-installation`, accountId = 'owner') => ({
    armingDelegation: { delegate: { kind: 'teamController', accountId, machineId, installationId } } });
  let holder: object = computer('first');
  // Signing is the boundary: the preset, as the Home shows it now, decides whom a start would be sealed for.
  const prepareArm: NonNullable<WorkflowTriggerActionsDependencies['prepareArm']> = async input => ({ automationId: input.automationId,
    templateVersion: input.templateVersion, homeId: preset.homeId, ...holder } as unknown as Awaited<ReturnType<typeof prepareArm>>);
  let reviewText = 'Saved review instructions';
  const readRequesterRoles: WorkflowTriggerActionsDependencies['readRequesterRoles'] = async () => ({
    changes: { status: 'ready', overrides: { reviewer: { roleId: 'reviewer', instructionsOverride: [
      { kind: 'inline', id: 'review', scope: 'session', text: reviewText },
    ] } } }, own: { status: 'ready', entries: [] }, leftOut: [],
  });
  const actions = createWorkflowTriggerActions({ ...f.deps, prepareArm, readRequesterRoles });
  const renewal = createWorkflowTriggerActions({ ...f.deps, prepareArm, readRequesterRoles, automaticRenewal: { accountId: 'owner' } });
  const { set } = await actions.add({ target: { kind: 'workflow', ref: workflow }, trigger, armingCustody: 'device',
    project: { directory: '~', sessionPlacement: { kind: 'preset', ...preset } } }, caller);
  const read = () => f.rows.get(set.automationId)!;
  const save = (by: typeof actions, armingCustody: 'device' | 'hosted') =>
    by.update({ automationId: set.automationId, expectedRevision: read().templateVersion, patch: {}, armingCustody }, caller);

  f.saveSourceAs(savedBy, 200);
  await save(renewal, 'device');
  const beforeRoleEdit = read();
  reviewText = 'New review instructions';
  await expect(save(renewal, 'device')).rejects.toMatchObject({ code: 'automation_rearm_required' });
  expect(read()).toBe(beforeRoleEdit);
  reviewText = 'Saved review instructions';
  for (const [other, custody] of [[computer('second'), 'device'], [computer('first', 'reinstalled'), 'device'],
    [computer('first', undefined, 'stranger'), 'device'],
    [{ issuerMode: 'hosted_escrow' }, 'hosted']] as const) {
    holder = other;
    const before = read();
    await expect(save(renewal, custody)).rejects.toMatchObject({ code: 'automation_rearm_required' });
    expect(read()).toBe(before);
  }
  // The person themselves may move it, and from then on it is renewed there.
  holder = computer('second');
  await save(actions, 'device');
  await save(renewal, 'device');
  holder = computer('first');
  await expect(save(renewal, 'device')).rejects.toMatchObject({ code: 'automation_rearm_required' });
  // Only the Home says whose keys belong to another Account's computer, so there the person's own save is needed each time.
  holder = computer('shared', undefined, 'teammate');
  await save(actions, 'device');
  await expect(save(renewal, 'device')).rejects.toMatchObject({ code: 'automation_rearm_required' });
  holder = computer('second');
  await save(actions, 'device');
  const beforeAnotherAuthor = read();
  for (const author of [undefined, { kind: 'person', accountId: 'teammate' }] as const) {
    f.saveSourceAs(author, 250);
    await expect(save(renewal, 'device')).rejects.toMatchObject({ code: 'automation_rearm_required' });
    expect(read()).toBe(beforeAnotherAuthor);
  }
  await save(actions, 'device');
});

describe('a Workflow a Broker may start while every device is off', () => {
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  // Agent steps only: a computer that starts without the Account's keys can't run a built-in Action.
  const listed = definition;
  const draft = { project: { directory: '~' as const, sessionPlacement: { kind: 'preset' as const, homeId: 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z', presetId: 'preset' } },
  trigger, armingCustody: 'hosted' as const, armingIssuer: 'private_provision_broker' as const };

  /** Signing and the Broker are the boundary; the Broker answers only while `reachable`. */
  async function signed(source: Pick<Parameters<ReturnType<typeof fixture>['actions']['add']>[0], 'workflow' | 'target' | 'inputs'> = { target: { kind: 'inline', definition: listed } },
    readRequesterRoles?: WorkflowTriggerActionsDependencies['readRequesterRoles']) {
    const f = fixture(listed);
    const broker = { reachable: true, refuses: false, armed: [] as string[], taken: [] as string[], off: [] as string[], asked: [] as string[] };
    const key = { held: true };
    const prepareArm = vi.fn<NonNullable<WorkflowTriggerActionsDependencies['prepareArm']>>(async input => {
      if (!input.scheduled || !input.presetTarget) return null;
      const armId = `arm-${broker.armed.length + 1}`;
      broker.armed.push(armId);
      broker.asked.push(JSON.stringify(input));
      const { triggerId, trigger: schedule, withdrawalPublicKey } = input.scheduled;
      // The fields the owner holds against its own request; the sealed rest is the material builder's.
      return { issuerMode: 'private_provision_broker', automationId: input.automationId, templateVersion: input.templateVersion,
        homeId: input.presetTarget.homeId, brokerArm: { v: 1, brokerId: 'broker', homeId: input.presetTarget.homeId, accountId: 'owner', armId,
          automationId: input.automationId, templateVersion: input.templateVersion, presetId: input.presetTarget.presetId,
          triggerId, trigger: schedule, withdrawalPublicKey, armingDelegation: { delegate: { mlDsa65Pk: withdrawalPublicKey } } },
      } as unknown as Awaited<ReturnType<NonNullable<WorkflowTriggerActionsDependencies['prepareArm']>>>;
    });
    const actions = createWorkflowTriggerActions({ ...f.deps, prepareArm, readRequesterRoles, holdsEveryAccountKey: async () => key.held,
      openContext: row => f.deps.openContext(row),
      sealContext: async ({ templateVersion, context }) => AutomationStoredWorkflowDefinitionRecipeV2Schema.parse({ v: 2, templateVersion,
        workflow: { t: 'plain', v: context }, triggerEvidence: null, presetTarget: { homeId: draft.project.sessionPlacement.homeId, presetId: 'preset' },
        ...(context.privateProvisionArm ? { privateProvisionArm: true } : {}) }),
      registerPrivateProvisionArm: async arm => {
        if (!broker.reachable) throw new Error('broker_unavailable');
        if (broker.refuses) throw Object.assign(new Error('refused'), { code: 'broker_operation_unavailable' });
        broker.taken.push(arm.armId);
      },
      withdrawPrivateProvisionArm: async arm => {
      if (!broker.reachable) throw new Error('broker_unavailable');
      broker.off.push(arm.armId);
    } });
    const saved = await actions.add({ ...draft, ...source }, caller);
    const read = () => f.rows.get(saved.set.automationId);
    const reference = () => {
      const recipe = read()?.executionRecipe;
      return recipe?.v === 2 && recipe.workflow.t === 'plain'
        ? AutomationStoredWorkflowDefinitionV2ReadSchema.parse(recipe.workflow.v).privateProvisionArm : undefined;
    };
    const update = (patch: Parameters<typeof actions.update>[0]['patch']) => actions.update({ automationId: saved.set.automationId,
      triggerId: saved.triggerId, expectedRevision: read()!.templateVersion, patch }, caller);
    return { f, actions, broker, key, prepareArm, read, reference, update, saved };
  }

  it('refuses to save a Broker schedule that would need a private Session Preset', async () => {
    const target = { kind: 'inline' as const, definition: WorkflowDefinitionV1Schema.parse({
      version: 1, defaults: listed.defaults, blocks: [{ ...listed.blocks[0], id: 'private-preset', name: 'Review with my Preset',
        execution: { executionTarget: { kind: 'session' }, profileId: 'private-session-preset' } }],
    }) };
    const refusal = { code: 'placement_cannot_read_private_session_preset', details: { blockId: 'private-preset' } };
    await expect(signed({ target })).rejects.toMatchObject(refusal);

    const { update, read } = await signed();
    const before = read();
    await expect(update({ target, enabled: true })).rejects.toMatchObject(refusal);
    expect(read()).toBe(before);
  });

  it('names missing Roles, including an engine chosen by a saved input, when a Broker schedule is saved', async () => {
    const step = (id: string, name: string, execution: unknown) => ({ kind: 'step', id, name, execution,
      document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' } });
    const { projectRequesterRolesV1 } = await import('../../prompts/roles/requesterRolesV1.js');
    let instructions: string | undefined;
    const inline = (text: string) => [{ kind: 'inline' as const, id: 'inline', scope: 'session' as const, text }];
    const { saved, update, prepareArm } = await signed({ inputs: { chosen: { role: 'missing-role' } },
      target: { kind: 'inline', definition: WorkflowDefinitionV1Schema.parse({
      version: 1, defaults: listed.defaults, inputs: [{ name: 'chosen', valueType: 'json', required: true }], blocks: [
        step('role', 'Review with the built-in Role', { roleId: 'reviewer' }),
        step('bound', 'Review with the selected Role', { engine: { kind: 'input', name: 'chosen' } }),
        step('ordinary', 'Ordinary step', { executionTarget: { kind: 'session' } }),
      ],
    }) } }, async roleIds => instructions ? projectRequesterRolesV1({ roleIds,
      overrides: { status: 'ready', overrides: { reviewer: { roleId: 'reviewer', instructionsOverride: inline(instructions) },
        second_opinion: { roleId: 'second_opinion', instructionsOverride: inline('An unrelated Role') } } },
    }) : { changes: { status: 'unavailable' }, own: { status: 'unavailable' }, leftOut: [] });
    expect(saved.set.context?.armedWorkflow?.failingSteps).toEqual([
      { kind: 'step', name: 'Review with the built-in Role', roleUnavailable: true }, { kind: 'step', name: 'Review with the selected Role', roleUnavailable: true },
    ]);
    instructions = 'Use the saved review instructions';
    const savedAgain = await update({ trigger: { kind: 'schedule', schedule: { ...trigger.schedule, everyMs: 120_000 } } });
    expect(savedAgain.set.context?.armedWorkflow?.failingSteps).toEqual([{ kind: 'step', name: 'Review with the selected Role', roleUnavailable: true }]);
    expect(prepareArm.mock.lastCall?.[0].roles?.changes).toEqual({ status: 'ready', overrides: {
      reviewer: { roleId: 'reviewer', instructionsOverride: inline(instructions) },
    } });
  });

  it('keeps the only key that turns it off with the Workflow, and turns it off with a receipt', async () => {
    const { broker, prepareArm, read, reference, update } = await signed();
    expect(reference()).toMatchObject({ armId: 'arm-1' });
    const seed = Buffer.from(reference()!.withdrawalSigningSeed, 'base64url');
    expect(prepareArm.mock.calls[0]![0].scheduled!.withdrawalPublicKey)
      .toBe(Buffer.from(await deriveAccountMlDsa65PublicKey(seed)).toString('base64url'));
    expect(broker.asked[0]).not.toContain(reference()!.withdrawalSigningSeed);

    await update({ enabled: false });
    expect(broker.off).toEqual(['arm-1']);
    expect(reference()).toBeUndefined();
    expect(read()!.triggers[0]!.enabled).toBe(false);
    expect(prepareArm).toHaveBeenCalledTimes(1);
  });

  it('signs a changed Workflow again without another question, and ends the version it replaces', async () => {
    const { broker, reference, update } = await signed();
    await update({ trigger: { kind: 'schedule', schedule: { kind: 'interval', scheduleExpr: null, everyMs: 7_200_000, timezone: null } } });
    expect(broker.off).toEqual(['arm-1']);
    expect(reference()).toMatchObject({ armId: 'arm-2' });
  });

  it.each([['never arrived', false], ['arrived but its answer was lost', true]] as const)(
    'leaves a Workflow on and unchanged when it renews by itself and the withdrawal %s, and renews it at the next try', async (_case, arrived) => {
      const { f, actions: _actions, broker, prepareArm, read, reference, saved } = await signed({ workflow });
      f.saveSourceAs({ kind: 'person', accountId: 'owner' }, 100);
      let answered = false;
      const renewal = createWorkflowTriggerActions({ ...f.deps, prepareArm, automaticRenewal: { accountId: 'owner' }, registerPrivateProvisionArm: async () => undefined, withdrawPrivateProvisionArm: async arm => {
        if (answered || arrived) broker.off.push(arm.armId);
        if (!answered) throw new Error('broker_unavailable');
      } });
      const before = read();
      const renew = () => renewal.update({ automationId: saved.set.automationId, expectedRevision: read()!.templateVersion, patch: {}, armingCustody: 'hosted' }, caller);
      await expect(renew()).rejects.toMatchObject({ code: 'automation_not_turned_off' });
      expect(read()).toBe(before);
      expect(read()!.enabled).toBe(true);

      answered = true;
      await renew();
      expect(new Set(broker.off)).toEqual(new Set(['arm-1']));
      expect(reference()).toMatchObject({ armId: 'arm-3' });
      expect(prepareArm.mock.lastCall![0]).toMatchObject({ armingIssuer: 'private_provision_broker', workflowCopy: { target: { ref: workflow } } });
      expect(read()!.enabled).toBe(true);
    });

  it.each(['switched off', 'deleted', 'deleted with its saved Workflow', 'no longer allowed'] as const)(
    'stays marked as not turned off while the Broker cannot answer after it was %s, and ends at the next try', async change => {
      const { actions, broker, read, reference, update, saved } = await signed(change === 'deleted with its saved Workflow' ? { workflow } : undefined);
      const { automationId } = saved.set;
      const attempt = () => change === 'switched off' ? update({ enabled: false })
        : change === 'deleted' ? actions.remove({ automationId }, caller)
          : change === 'no longer allowed' ? actions.turnOffPrivateProvisionWorkflows() : actions.removeForWorkflow(workflow, caller);
      broker.reachable = false;
      const refused = attempt();
      if (change === 'no longer allowed') await refused;
      else await expect(refused).rejects.toMatchObject({ code: 'automation_not_turned_off' });
      expect(read()).toMatchObject({ enabled: false });
      expect(reference()).toMatchObject({ armId: 'arm-1', withdrawalPending: true });
      const [listed] = (await actions.list({ automationId })).sets;
      expect(listed).toMatchObject({ enabled: false, turnOffPending: true });
      expect(JSON.stringify(listed)).not.toContain(reference()!.withdrawalSigningSeed);
      const { templateVersion } = read()!;
      await Promise.resolve(attempt()).catch(() => undefined);
      expect(read()!.templateVersion).toBe(templateVersion);

      broker.reachable = true;
      await attempt();
      expect(broker.off).toEqual(['arm-1']);
      expect(reference()).toBeUndefined();
    });

  it.each(['refuses', 'cannot answer'] as const)('leaves a Workflow on and unchanged when the Broker %s for its changed version', async outcome => {
    const { broker, read, reference, update } = await signed();
    const change = () => update({ trigger: { kind: 'schedule', schedule: { kind: 'interval', scheduleExpr: null, everyMs: 7_200_000, timezone: null } } });
    const before = read();
    if (outcome === 'refuses') broker.refuses = true;
    else broker.reachable = false;
    await expect(change()).rejects.toMatchObject(outcome === 'refuses' ? { code: 'broker_operation_unavailable' } : { message: 'broker_unavailable' });
    expect(broker.off).toEqual([]);
    expect(read()).toBe(before);

    Object.assign(broker, { refuses: false, reachable: true });
    await change();
    expect(broker.off).toEqual(['arm-1']);
    expect(broker.taken).toEqual(['arm-3']);
    expect(reference()).toMatchObject({ armId: 'arm-3' });
  });

  it.each(['switched off', 'its set switched off', 'changed and switched off', 'no longer allowed'] as const)(
    'signs a Workflow for its Broker again when the person turns it on after it was %s', async off => {
      const { actions, broker, prepareArm, read, reference, update, saved } = await signed();
      const { automationId } = saved.set;
      if (off === 'no longer allowed') await actions.turnOffPrivateProvisionWorkflows();
      else if (off === 'its set switched off') await actions.update({ automationId, expectedRevision: read()!.templateVersion, patch: { enabled: false } }, caller);
      else await update({ enabled: false, ...(off === 'switched off' ? {} : {
        trigger: { kind: 'schedule', schedule: { kind: 'interval', scheduleExpr: null, everyMs: 7_200_000, timezone: null } } }) });
      expect(broker.off).toEqual(['arm-1']);
      expect(reference()).toBeUndefined();
      // A change while it is off signs nothing and doesn't forget who starts it.
      await actions.update({ automationId, expectedRevision: read()!.templateVersion, patch: { inputs: {} } }, caller);
      expect(prepareArm).toHaveBeenCalledTimes(1);

      // The App names the custody its preset supports with every write that leaves a trigger on.
      const ofSet = off === 'its set switched off' || off === 'no longer allowed';
      const on = await actions.update({ automationId, ...(ofSet ? {} : { triggerId: saved.triggerId }), expectedRevision: read()!.templateVersion,
        patch: { enabled: true }, armingCustody: 'hosted' }, caller);
      expect(prepareArm.mock.lastCall![0]).toMatchObject({ armingIssuer: 'private_provision_broker', scheduled: { triggerId: saved.triggerId,
        trigger: { enabled: true } } });
      expect(reference()).toMatchObject({ armId: 'arm-2' });
      expect(broker.off).toEqual(['arm-1']);
      expect(JSON.stringify(on.set)).not.toContain('startedByBroker');
    });

  it('leaves the Broker when the person turns a Workflow on for a computer of their own', async () => {
    const { actions, prepareArm, read, reference, update, saved } = await signed();
    const turnOn = async (armingCustody: 'device' | 'hosted') => {
      prepareArm.mockClear();
      prepareArm.mockResolvedValueOnce(null);
      await actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId, expectedRevision: read()!.templateVersion,
        patch: { enabled: true }, armingCustody }, caller).catch(() => undefined);
      return prepareArm.mock.calls[0]![0];
    };
    await update({ enabled: false });
    expect(await turnOn('device')).not.toHaveProperty('armingIssuer');
    expect(await turnOn('hosted')).toMatchObject({ armingIssuer: 'private_provision_broker' });
    expect(reference()).toBeUndefined();
  });

  it('does not sign a Workflow for its Broker again without the person', async () => {
    const { f, actions, prepareArm, read, update, saved } = await signed();
    await update({ enabled: false });
    const before = read();
    await expect(actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId, expectedRevision: before!.templateVersion,
      patch: { enabled: true } }, { surface: 'agent', authority: 'agent', actionCaller: { kind: 'session', sessionId: 's' } } as never))
      .rejects.toMatchObject({ code: 'automation_rearm_required' });
    expect(f.rows.get(saved.set.automationId)).toBe(before);
    expect(prepareArm).toHaveBeenCalledTimes(1);
  });

  it('signs a schedule only where it is the set\u2019s one trigger, so no other trigger can end or outlive its form', async () => {
    const { f, actions, broker, read, saved } = await signed({ workflow });
    const other = await actions.add({ workflow, project: draft.project, trigger }, caller);
    expect(other.set.automationId).not.toBe(saved.set.automationId);
    expect(read()!.triggers).toHaveLength(1);

    const shared = await actions.add({ workflow, project: draft.project, trigger }, caller);
    expect(shared.set.automationId).toBe(other.set.automationId);
    const before = f.rows.get(other.set.automationId);
    expect(before!.triggers).toHaveLength(2);
    await expect(actions.update({ automationId: other.set.automationId, triggerId: other.triggerId, expectedRevision: shared.set.revision,
      patch: { enabled: true }, armingCustody: 'hosted', armingIssuer: 'private_provision_broker' }, caller))
      .rejects.toMatchObject({ code: 'automation_rearm_required' });
    expect(f.rows.get(other.set.automationId)).toBe(before);
    expect(broker.armed).toEqual(['arm-1']);
  });

  it('turns off a Workflow it can no longer open at the Home alone, keeps it marked, and turns the others off as usual', async () => {
    const { f, actions, broker, read, saved } = await signed();
    const second = await actions.add({ ...draft, target: { kind: 'inline', definition: listed } }, caller);
    const open = f.deps.openContext;
    vi.spyOn(f.deps, 'openContext').mockImplementation(async row => {
      if (row.id === saved.set.automationId) throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
      return open(row);
    });
    await actions.turnOffPrivateProvisionWorkflows();
    expect(broker.off).toEqual(['arm-2']);
    expect(read()!.enabled).toBe(false);
    const { sets } = await actions.list({ scope: 'account_all' });
    expect(sets.find(set => set.automationId === saved.set.automationId))
      .toMatchObject({ enabled: false, turnOffPending: true, contentLost: true, health: 'source_unavailable' });
    const other = sets.find(set => set.automationId === second.set.automationId);
    expect(other).toMatchObject({ enabled: false, health: 'available' });
    expect(other).not.toHaveProperty('turnOffPending');
  });

  it('deletes one it can no longer open only when the person was told it may still start, and only on a device that has the key', async () => {
    const { f, actions, broker, key, read, saved } = await signed();
    const { automationId } = saved.set;
    vi.spyOn(f.deps, 'openContext').mockRejectedValue(Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' }));
    await expect(actions.remove({ automationId }, caller)).rejects.toMatchObject({ code: 'content_unavailable' });
    key.held = false;
    await expect(actions.remove({ automationId, mayStillStart: true }, caller)).rejects.toMatchObject({ code: 'content_unavailable' });
    expect((await actions.list({ automationId })).sets[0]).not.toHaveProperty('contentLost');
    expect(read()).toBeDefined();
    key.held = true;
    expect(await actions.remove({ automationId, mayStillStart: true }, caller)).toMatchObject({ deleted: true });
    expect(read()).toBeUndefined();
    expect(broker.off).toEqual([]);
  });

  it('still asks the Broker first when the content opens, whatever the person was told', async () => {
    const { actions, broker, read, saved } = await signed();
    const { automationId } = saved.set;
    broker.reachable = false;
    await expect(actions.remove({ automationId, mayStillStart: true }, caller)).rejects.toMatchObject({ code: 'automation_not_turned_off' });
    expect(read()).toBeDefined();
  });

  it.each(['deleted', 'trigger removed', 'deleted with its saved Workflow', 'no longer allowed'] as const)(
    'asks the Broker when it is %s although the Home left the readable mark out', async change => {
      const { f, actions, broker, saved } = await signed(change === 'deleted with its saved Workflow' ? { workflow } : undefined);
      const { automationId } = saved.set;
      const row = f.rows.get(automationId)!;
      const { privateProvisionArm: _mark, ...recipe } = row.executionRecipe as AutomationStoredWorkflowDefinitionRecipeV2;
      f.rows.set(automationId, { ...row, executionRecipe: recipe });
      if (change === 'deleted') await actions.remove({ automationId }, caller);
      else if (change === 'trigger removed') await actions.remove({ automationId, triggerId: saved.triggerId }, caller);
      else if (change === 'no longer allowed') await actions.turnOffPrivateProvisionWorkflows();
      else await actions.removeForWorkflow(workflow, caller);
      expect(broker.off).toEqual(['arm-1']);
    });

  it('treats a Workflow with the mark but without a form inside as an ordinary one', async () => {
    const { f, actions, broker, update, saved } = await signed();
    const { automationId } = saved.set;
    await update({ enabled: false });
    expect(broker.off).toEqual(['arm-1']);
    const row = f.rows.get(automationId)!;
    f.rows.set(automationId, { ...row, executionRecipe: { ...row.executionRecipe as AutomationStoredWorkflowDefinitionRecipeV2, privateProvisionArm: true } });
    expect((await actions.list({ automationId })).sets[0]).not.toHaveProperty('turnOffPending');
    await actions.turnOffPrivateProvisionWorkflows();
    await actions.remove({ automationId }, caller);
    expect(f.rows.has(automationId)).toBe(false);
    expect(broker.off).toEqual(['arm-1']);
  });

  it.each([['once', 1], ['again after a fresh read', 2]] as const)(
    'turns off a Workflow another device changed meanwhile, and says so when the save is refused %s', async (_name, refusals) => {
      const { f, actions, broker, read, saved } = await signed();
      const second = await actions.add({ ...draft, target: { kind: 'inline', definition: listed } }, caller);
      const reconcile = f.deps.automations.reconcile;
      let left = refusals as number;
      vi.spyOn(f.deps.automations, 'reconcile').mockImplementation(async (id, ...rest) => {
        if (id === saved.set.automationId && left-- > 0) throw Object.assign(new Error('currentness_conflict'), { code: 'currentness_conflict' });
        return reconcile(id, ...rest);
      });
      const off = actions.turnOffPrivateProvisionWorkflows();
      if (refusals === 1) await off;
      else await expect(off).rejects.toMatchObject({ code: 'currentness_conflict' });
      expect(read()!.enabled).toBe(refusals === 2);
      // One that stays on never keeps the others on.
      expect(f.rows.get(second.set.automationId)!.enabled).toBe(false);
      expect(broker.off).toContain('arm-2');
    });
});

it('lets an Agent request a detached Cloud Social Run through server admission without a Machine assignment', async () => {
  const f = fixture();
  const runNow = vi.fn(async (automationId: string) => manualReceipt(automationId));
  const actions = createWorkflowTriggerActions({ ...f.deps,
    automations: { ...f.deps.automations, runNow } });
  const added = await actions.add({ target: { kind: 'inline', definition }, project,
    cloudGrowth: { siteId: 'site-one', jobKind: 'social_publish', scheduledPostId: 'post-one', teamId: null },
    trigger: { kind: 'schedule', enabled: true, schedule: { kind: 'once', scheduledAt: Date.now() + 60_000 } },
  });
  await expect(actions.runNow({ automationId: added.set.automationId, idempotencyKey: 'post-now-1' }, ownCaller))
    .resolves.toEqual(manualReceipt(added.set.automationId));
  expect(runNow).toHaveBeenCalledWith(added.set.automationId, { idempotencyKey: 'post-now-1' }, ownCaller);
});

it('admits a Cloud Search Console interval without a Machine assignment', async () => {
  const f = fixture();
  const create = vi.fn(f.deps.automations.create);
  const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations, create } });
  const cloudGrowth = { siteId: 'site-one', jobKind: 'gsc_sync', gscProperty: 'sc-domain:example.com', connectedAccountId: 'gsc-one',
    secret: { resourceId: 'saved-gsc', revision: 1 } } as const;
  await actions.add({ target: { kind: 'inline', definition }, project, cloudGrowth, trigger });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ cloudGrowth, assignments: [] }), undefined, undefined);
});

it.each(['move', 'pause and renew'] as const)('can %s an existing Search Console trigger without replacing its identity', async lifecycle => {
  const f = fixture();
  const legacyGrowth = { siteId: 'site-one', jobKind: 'gsc_sync', gscProperty: 'sc-domain:example.com',
    connectedAccountId: 'gsc-one', secret: { resourceId: 'saved-gsc', revision: 1 } } as const;
  const initial = await f.actions.add({ target: { kind: 'inline', definition }, project, cloudGrowth: legacyGrowth, trigger });
  const triggerId = initial.set.triggers[0]!.id;
  const cloudGrowth = { ...legacyGrowth, secret: { issuer: 'private_broker', resourceId: 'broker:test-gsc', revision: 2 } } as const;
  const enrollment = { binding: { homeId: 'home', brokerId: 'broker', accountId: 'account-a', tenantId: 'tenant',
    projectId: cloudGrowth.siteId, resourceId: cloudGrowth.secret.resourceId, resourceRevision: 2 }, property: cloudGrowth.gscProperty,
    connectedAccountId: cloudGrowth.connectedAccountId, accountSigningPublicKey: 'A'.repeat(2603), proofLifetimeMs: 60_000 };
  const startsAt = Date.now() + trigger.schedule.everyMs;
  const preparePrivateGscSchedule = vi.fn(async () => ({ startsAt, enrollment }));
  const withdrawPrivateGscSchedule = vi.fn(async () => {});
  const reconcile = vi.fn<WorkflowTriggerActionsDependencies['automations']['reconcile']>(async (id, request) => {
    const saved = await f.deps.automations.reconcile(id, request);
    if (request.cloudGrowth?.jobKind !== 'gsc_sync') return saved;
    const projected = { ...saved, cloudGscSchedule: { siteId: request.cloudGrowth.siteId,
      property: request.cloudGrowth.gscProperty, issuer: request.cloudGrowth.secret.issuer ?? 'home' as const } };
    f.rows.set(id, projected);
    return projected;
  });
  const withdrawPrivateGscAccess = vi.fn(async (): Promise<void> => { throw new Error('broker away'); });
  const actions = createWorkflowTriggerActions({ ...f.deps, preparePrivateGscSchedule, withdrawPrivateGscSchedule, withdrawPrivateGscAccess,
    automations: { ...f.deps.automations, reconcile } });
  const input = { automationId: initial.set.automationId, triggerId, expectedRevision: initial.set.revision, patch: { cloudGrowth } };
  const installed = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  await expect(actions.update(input, ownCaller)).rejects.toMatchObject({ code: 'present_user_required' });
  expect(reconcile).not.toHaveBeenCalled();
  const written = await actions.update(input, installed);
  expect(written.triggerId).toBe(triggerId);
  expect(written.set.automationId).toBe(initial.set.automationId);
  expect(preparePrivateGscSchedule).toHaveBeenCalledWith({ cloudGrowth, automationId: initial.set.automationId, triggerId,
    triggerRevision: 1, schedule: trigger.schedule }, undefined);
  expect(reconcile).toHaveBeenCalledWith(initial.set.automationId, expect.objectContaining({
    cloudGrowth, assignments: [], triggers: [expect.objectContaining({ triggerId, enabled: true,
      trigger: { kind: 'schedule', schedule: trigger.schedule, advanceRevision: true }, intervalStartsAt: startsAt })],
  }), expect.anything(), undefined, undefined);
  if (lifecycle === 'move') return;

  const paused = await actions.update({ automationId: written.set.automationId, triggerId,
    expectedRevision: written.set.revision, patch: { enabled: false } }, installed);
  expect(paused.set.triggers[0]).toMatchObject({ id: triggerId, enabled: false });
  expect(withdrawPrivateGscSchedule).toHaveBeenCalledOnce();
  const renew = { ...input, expectedRevision: paused.set.revision };
  await expect(actions.update(renew, ownCaller)).rejects.toMatchObject({ code: 'present_user_required' });
  await expect(actions.update(renew, installed)).resolves.toMatchObject({
    set: { automationId: initial.set.automationId, enabled: true, triggers: [{ id: triggerId, enabled: true }] },
  });
  // Pausing keeps the access; removing the schedule ends it, and says so when that could not be confirmed.
  expect(withdrawPrivateGscAccess).not.toHaveBeenCalled();
  // A second schedule on the same access keeps it until the last one goes.
  const second = await f.actions.add({ target: { kind: 'inline', definition }, project, cloudGrowth: legacyGrowth, trigger });
  await actions.update({ automationId: second.set.automationId, triggerId: second.set.triggers[0]!.id,
    expectedRevision: second.set.revision, patch: { cloudGrowth } }, installed);
  expect(await actions.remove({ automationId: second.set.automationId }, installed)).not.toHaveProperty('postWriteFailure');
  expect(withdrawPrivateGscAccess).not.toHaveBeenCalled();
  // Renewing with other access ends the access it replaces.
  const renewed = { ...enrollment, binding: { ...enrollment.binding, resourceId: 'broker:other-gsc' } };
  preparePrivateGscSchedule.mockResolvedValueOnce({ startsAt, enrollment: renewed });
  const current = (await actions.list({ automationId: initial.set.automationId })).sets[0]!;
  const again = await actions.update({ automationId: current.automationId, triggerId, expectedRevision: current.revision,
    patch: { enabled: false } }, installed);
  await expect(actions.update({ ...input, expectedRevision: again.set.revision,
    patch: { cloudGrowth: { ...cloudGrowth, secret: { ...cloudGrowth.secret, resourceId: 'broker:other-gsc' } } } }, installed))
    .resolves.toMatchObject({ postWriteFailure: { errorCode: 'gsc_access_withdrawal_unconfirmed' } });
  expect(withdrawPrivateGscAccess).toHaveBeenLastCalledWith(enrollment, undefined);
  await expect(actions.remove({ automationId: initial.set.automationId }, installed)).resolves.toMatchObject({
    deleted: true, postWriteFailure: { errorCode: 'gsc_access_withdrawal_unconfirmed' },
  });
  expect(withdrawPrivateGscAccess).toHaveBeenLastCalledWith(renewed, undefined);
  expect(f.rows.has(initial.set.automationId)).toBe(false);
});

it('requires installed consent and preserves the exact first Search Console occurrence', async () => {
  const f = fixture();
  const firstOccurrence = Date.now() + trigger.schedule.everyMs;
  const create = vi.fn(f.deps.automations.create);
  const cloudGrowth = { siteId: 'site-one', jobKind: 'gsc_sync', gscProperty: 'sc-domain:example.com', connectedAccountId: 'gsc-one',
    secret: { issuer: 'private_broker', resourceId: 'broker:test-gsc', revision: 1 } } as const;
  const input = { target: { kind: 'inline' as const, definition }, project, cloudGrowth, trigger };
  const installed = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const withoutProof = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations, create } });
  await expect(withoutProof.add(input, installed)).rejects.toMatchObject({ code: 'broker_signer_unavailable' });
  const enrollment = { binding: { homeId: 'home', brokerId: 'broker', accountId: 'account-a', tenantId: 'tenant',
    projectId: cloudGrowth.siteId, resourceId: cloudGrowth.secret.resourceId, resourceRevision: 1 }, property: cloudGrowth.gscProperty,
    connectedAccountId: cloudGrowth.connectedAccountId, accountSigningPublicKey: 'A'.repeat(2603), proofLifetimeMs: 60_000 };
  const preparePrivateGscSchedule = vi.fn(async () => ({ startsAt: firstOccurrence, enrollment }));
  const actions = createWorkflowTriggerActions({ ...f.deps, preparePrivateGscSchedule, automations: { ...f.deps.automations, create } });
  await expect(actions.add(input, ownCaller)).rejects.toMatchObject({ code: 'present_user_required' });
  expect(create).not.toHaveBeenCalled();
  expect(preparePrivateGscSchedule).not.toHaveBeenCalled();
  const written = await actions.add(input, installed);
  const triggerId = written.set.triggers[0]?.id;
  expect(preparePrivateGscSchedule).toHaveBeenCalledWith({ cloudGrowth, automationId: written.set.automationId,
    triggerId, triggerRevision: 0, schedule: trigger.schedule }, undefined);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ cloudGrowth, assignments: [],
    triggers: [{ triggerId, trigger, intervalStartsAt: firstOccurrence }] }), undefined, undefined);
});

it('accepts a Cloud SEO trigger for the same Environment that supplies the succeeded receipt', () => {
  const { succeeded, failed } = DEPLOYMENT_RECEIPT_EVENT_REFS_V1;
  const deploymentEnvironment = { serverId: `srv_${'e'.repeat(32)}`, projectSourceId: 'source', environmentId: 'production' };
  const event = { ...deploymentEventTrigger, eventRef: succeeded,
    sourceConfig: { v: 1, serverId: deploymentEnvironment.serverId, environmentId: deploymentEnvironment.environmentId, observingSince: 1 },
    observationTransport: { ...deploymentEventTrigger.observationTransport,
      watcherMaterializationRef: { ...deploymentEventTrigger.observationTransport.watcherMaterializationRef, pluginId: succeeded.pluginId } } };
  const request = { target: { kind: 'inline', definition }, project, deploymentEnvironment,
    cloudGrowth: { jobKind: 'seo_crawl', siteId: 'site-one', baseUrl: 'https://site.example', maxPages: 2 },
    inputs: { serverId: deploymentEnvironment.serverId, environmentId: deploymentEnvironment.environmentId }, trigger: event };
  expect(WorkflowTriggerAddRequestV1Schema.safeParse(request).success).toBe(true);
  expect(WorkflowTriggerAddRequestV1Schema.safeParse({ ...request, trigger: { ...event, eventRef: failed } }).success).toBe(false);
  expect(WorkflowTriggerAddRequestV1Schema.safeParse({ ...request, deploymentEnvironment: {
    ...deploymentEnvironment, environmentId: 'staging',
  } }).success).toBe(false);
});

const capturedBackup = () => WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {},
  inputs: [{ name: 'backupTarget', valueType: 'json', required: true }],
  blocks: [{ kind: 'action', id: 'backup', actionId: 'deployments.backups.run', input: Object.fromEntries(
    Object.keys(DeploymentBackupRunInputV1Schema.shape).map(name => [name, { kind: 'input', name: 'backupTarget', path: [name] }])) }],
});
const workflow = '11111111-1111-4111-8111-111111111111';
const ownCaller = { surface: 'agent' as const, sessionAgentSpawnPolicyV1: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
  agentStartContext: { caller: { kind: 'session' as const, sessionId: 'session-one', starterDepth: 0, turnDepth: 0 },
    baseline: { ...project, configuration: { agentTarget: definition.defaults!.agentTarget! } }, ledSubtreeSessionIds: [],
    workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'default' as const } };
const scopedRemovalWaiver = ActionsSettingsV1Schema.parse({ v: 1,
  approvalWaivedSurfaces: { 'workflow.trigger.remove': ['agent', 'mcp', 'cli'] } });
const triggerAdmissionWaiver = ActionsSettingsV1Schema.parse({ v: 1,
  approvalWaivedSurfaces: { 'workflow.trigger.add': ['agent', 'mcp', 'cli'], 'workflow.trigger.update': ['agent', 'mcp', 'cli'] } });

function manualReceipt(automationId: string): AutomationV3RunMutationResponse {
  return { run: { id: 'run-manual', automationId, revision: 1, triggerId: null,
    triggerRetired: false, state: 'queued', cause: { kind: 'manual', invokedAt: 1 },
    dueAt: 1, claimedAt: null, startedAt: null, finishedAt: null, claimedByMachineId: null, leaseExpiresAt: null,
    attempt: 0, errorCode: null, producedSessionId: null, executionDispatchState: null, executionAttempt: 0,
    replyHandoffState: 'none', replyHandoffAttempt: 0, replyHandoffDueAt: null, createdAt: 1, updatedAt: 1 } };
}

it('hands an encrypted person’s schedule on another person’s computer the Workflow it runs, and says when that copy is old', async () => {
  const f = fixture();
  const savedBy = { kind: 'person', accountId: 'owner' } as const;
  f.saveSourceAs(savedBy, 100);
  const kept: KeptWorkflowStartV1[] = [];
  const offered: boolean[] = [];
  // The computer as the Home names it now, and the AI accounts as the person's device reads them now.
  let computer = { accountId: 'friend', installationId: 'friend-install', installationXWingPublicKey: 'friend-key' };
  const account = { service: { pluginId: 'happier.agent.claude', localId: 'anthropic' }, accountId: 'work' };
  let credentialRevision: string | null = 'first';
  let reviewText = 'My first review instructions';
  let unread: 'changes' | 'own' | undefined;
  const { projectRequesterRolesV1 } = await import('../../prompts/roles/requesterRolesV1.js');
  const createHost = (automaticRenewal?: { accountId: string }, withRoles = false) => createAccountWorkflowTriggerActions({
    ...(automaticRenewal ? { automaticRenewal } : {}),
    ...(withRoles ? { readRequesterRoles: async (roleIds: ReadonlySet<string>) => projectRequesterRolesV1({
      roleIds, overrides: unread === 'changes' ? undefined : { status: 'ready', overrides: { reviewer: { roleId: 'reviewer', instructionsOverride: [
        { kind: 'inline', id: 'guest-review', scope: 'session', text: reviewText },
      ] } } }, inventory: unread === 'own' ? undefined : { status: 'ready', diagnostics: [], entries: [] },
    }) } : {}),
    automations: f.deps.automations, resolveWorkflow: f.deps.resolveWorkflow, resolveWorkflowTeamIds: async () => [],
    resolveSession: async () => ({ project, nativeGoalOwner: false }),
    newId: () => crypto.randomUUID(), randomBytes: length => new Uint8Array(length).fill(3),
    resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
      material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
        material: { type: 'legacy', secret: new Uint8Array(32).fill(7), contentRoot: new Uint8Array(32).fill(9) } }),
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 2 }) }),
    // Stands for a computer that can't open this Account's Library.
    workflowRequesterCustody: { retire: async () => {}, retain: async (_scope, options) => {
      offered.push(options?.readKeptWorkflow !== undefined);
      if (options?.readKeptWorkflow) kept.push(await options.readKeptWorkflow(computer,
        async () => ({ accounts: [{ account, credentialRevision }] }),
        // This person has only these two Sessions there.
        async id => id === 'session-one' || id === 'session-two' ? new Uint8Array(32).fill(id.length) : null));
    } },
  });
  const host = createHost();
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const { set } = await host.add({ target: { kind: 'workflow', ref: workflow }, project, trigger }, caller);
  const row = () => f.rows.get(set.automationId)!;
  expect(kept).toEqual([expect.objectContaining({ automationId: set.automationId, triggerId: row().triggers[0]!.id, templateVersion: 1,
    workflowCopy: { children: {}, target: { ref: workflow, definition, metadata: { title: 'Review' },
      revision: expect.objectContaining({ bodyVersion: 2 }), savedBy } } })]);
  expect(kept[0]!.content).toMatchObject({ workspace: { directory: project.directory } });
  expect(row().executionRecipe).toMatchObject({ workflow: { t: 'encrypted' } });
  const read = async () => (await host.list({ automationId: set.automationId })).sets[0]!;
  expect(await read()).not.toHaveProperty('armedWorkflowOutdated');

  f.saveSourceAs(savedBy, 200);
  const outdated = await read();
  expect(outdated).toMatchObject({ armedWorkflowOutdated: true });
  await host.update({ automationId: set.automationId, expectedRevision: outdated.revision,
    patch: { target: { kind: 'workflow', ref: workflow } } }, caller);
  expect(kept[1]).toMatchObject({ templateVersion: row().templateVersion, workflowCopy: { target: { revision: { bodyVersion: 3 } } } });
  expect(await read()).not.toHaveProperty('armedWorkflowOutdated');

  // Without the person, a new token goes only to the very computer they saved for, with a Workflow only they saved.
  const left = async () => (await read()).context?.armedWorkflow;
  const saved = await left();
  expect(saved).toMatchObject({ holder: { kind: 'computer', machineId: project.machineId, ...computer },
    accounts: [{ account, credentialRevision: 'first' }] });
  const renew = async () => createHost({ accountId: 'owner' }).update({ automationId: set.automationId, expectedRevision: (await read()).revision, patch: { enabled: true } }, caller);
  credentialRevision = 'second';
  await renew();
  expect(kept).toHaveLength(3);
  expect(await left()).toEqual({ ...saved, accounts: [{ account, credentialRevision: 'second' }] });
  credentialRevision = null;
  await renew();
  expect((await left())?.accounts).toEqual([{ account, credentialRevision: null }]);
  const chosen = computer;
  for (const other of [{ installationXWingPublicKey: 'key-the-home-chose' }, { installationId: 'reinstalled' }, { accountId: 'somebody' }]) {
    computer = { ...chosen, ...other };
    await expect(renew(), JSON.stringify(other)).rejects.toMatchObject({ code: 'automation_rearm_required' });
  }
  computer = chosen;
  f.saveSourceAs({ kind: 'person', accountId: 'teammate' }, 250);
  await expect(renew()).rejects.toMatchObject({ code: 'automation_rearm_required' });
  expect(kept).toHaveLength(4);
  // The person saves it themselves: then it holds that version, and the computer as it is now.
  computer = { ...chosen, installationXWingPublicKey: 'new-key' };
  await host.update({ automationId: set.automationId, expectedRevision: (await read()).revision, patch: { enabled: true } }, caller);
  expect(await left()).toMatchObject({ holder: computer });
  // The same schedule on the person's own computer again: nothing is kept elsewhere, so nothing is old.
  f.saveSourceAs(savedBy, 300);
  f.rows.set(row().id, { ...row(), assignments: row().assignments.map(assignment => ({ ...assignment, machineId: 'own' })) });
  expect(await read()).not.toHaveProperty('armedWorkflowOutdated');

  // A step that computer refuses for this person is named at the save, not at every due start.
  const step = (id: string, name: string, execution: unknown) => ({ kind: 'step', id, name,
    document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' }, execution });
  const roleWarning = await host.add({ target: { kind: 'inline', definition: WorkflowDefinitionV1Schema.parse({ version: 1, defaults: definition.defaults, blocks: [
    step('built-in', 'Review with the built-in Role', { roleId: 'reviewer' }),
    step('custom-role', 'Review with my Role', { roleId: 'my-reviewer' }),
    step('ordinary', 'Ordinary step', { executionTarget: { kind: 'session' } }),
  ] }) }, project, trigger }, caller);
  expect(roleWarning.set.context?.armedWorkflow?.failingSteps).toEqual([
    { kind: 'step', name: 'Review with the built-in Role', roleUnavailable: true }, { kind: 'step', name: 'Review with my Role', roleUnavailable: true },
  ]);
  const readingRoles = createHost(undefined, true);
  const readRoleSchedule = async () => (await readingRoles.list({ automationId: roleWarning.set.automationId })).sets[0]!;
  const saveRoles = async (by = readingRoles) => by.update({
    automationId: roleWarning.set.automationId, expectedRevision: (await readRoleSchedule()).revision, patch: { enabled: true },
  }, caller);
  const automaticRoles = createHost({ accountId: 'owner' }, true);
  const roleRow = () => f.rows.get(roleWarning.set.automationId)!;
  const beforeFirstSave = roleRow();
  expect(roleWarning.set.context?.armedWorkflow?.rolesDigest).toBeUndefined();
  await expect(saveRoles(automaticRoles)).rejects.toMatchObject({ code: 'automation_rearm_required' });
  expect(roleRow()).toBe(beforeFirstSave);
  await saveRoles();
  expect(kept.at(-1)?.roles).toMatchObject({ changes: { overrides: { reviewer: { instructionsOverride: [{ text: reviewText }] } } } });
  expect((await readRoleSchedule()).context?.armedWorkflow?.failingSteps).toEqual([{ kind: 'step', name: 'Review with my Role', roleUnavailable: true }]);
  expect(await readRoleSchedule()).not.toHaveProperty('armedWorkflowOutdated');
  const beforeRoleEdit = roleRow();
  const approvedStart = kept.at(-1);
  reviewText = 'My revised review instructions';
  expect(await readRoleSchedule()).toMatchObject({ armedWorkflowOutdated: true, armedRolesOutdated: true });
  await expect(saveRoles(automaticRoles)).rejects.toMatchObject({ code: 'automation_rearm_required' });
  expect(roleRow()).toBe(beforeRoleEdit);
  expect(kept.at(-1)).toBe(approvedStart);
  await saveRoles();
  expect(kept.at(-1)?.roles).toMatchObject({ changes: { overrides: { reviewer: { instructionsOverride: [{ text: reviewText }] } } } });
  expect(await readRoleSchedule()).not.toHaveProperty('armedWorkflowOutdated');
  credentialRevision = 'third';
  for (const layer of ['changes', 'own'] as const) {
    unread = layer;
    const beforeUnread = roleRow();
    const beforeUnreadStart = kept.at(-1);
    expect(await readRoleSchedule()).not.toHaveProperty('armedWorkflowOutdated');
    await expect(saveRoles(automaticRoles)).rejects.toMatchObject({ code: 'automation_rearm_required' });
    expect(roleRow()).toBe(beforeUnread);
    expect(kept.at(-1)).toBe(beforeUnreadStart);
    unread = undefined;
  }
  const digest = (await readRoleSchedule()).context?.armedWorkflow?.rolesDigest;
  credentialRevision = 'fourth';
  await saveRoles(automaticRoles);
  expect((await readRoleSchedule()).context?.armedWorkflow).toMatchObject({
    rolesDigest: digest, accounts: [{ account, credentialRevision: 'fourth' }],
  });
  expect(await readRoleSchedule()).not.toHaveProperty('armedWorkflowOutdated');
  const keptBeforePreset = kept.length;
  await expect(host.add({ target: { kind: 'inline', definition: WorkflowDefinitionV1Schema.parse({
    version: 1, defaults: definition.defaults, blocks: [
      step('private-preset', 'Review with my Preset', { executionTarget: { kind: 'session' }, profileId: 'private-session-preset' }),
    ],
  }) }, project, trigger }, caller)).rejects.toMatchObject({
    code: 'placement_cannot_read_private_session_preset', details: { blockId: 'private-preset' },
  });
  expect(kept).toHaveLength(keptBeforePreset);

  // A schedule of the person's own Session names that Session, so their device can say which key it has.
  const ofSession = await host.add({ target: { kind: 'workflow', ref: workflow }, project, trigger, lifetimeSession: { sessionId: 'session-one' } }, caller);
  const named = (id: string) => ({ id, keyDigest: digestScopedSessionKey(id, new Uint8Array(32).fill(id.length)) });
  expect(kept.at(-1)).toMatchObject({ automationId: ofSession.set.automationId, session: named('session-one') });
  expect(kept[0]).not.toHaveProperty('session');
  // So does one whose step writes into a Session. Steps that can't work there are saved too, and the schedule names them.
  const send = (id: string, sessionId: unknown) => ({ kind: 'action', id, actionId: 'session.message.send', input: { sessionId, message: { kind: 'literal', value: 'Hi' } } });
  const writes = await host.add({ target: { kind: 'inline', definition: WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {},
    inputs: [{ name: 'chat', valueType: 'string', required: true }, { name: 'other', valueType: 'string', required: true }], blocks: [send('one', { kind: 'literal', value: 'session-one' }),
      send('two', { kind: 'input', name: 'chat' }), send('laptop', { kind: 'literal', value: 'on-my-laptop' }),
      { ...send('chosen', { kind: 'input', name: 'other' }), name: 'Tell my laptop' },
      { kind: 'step', id: 'continue', document: { text: 'Go on\nwith it' }, input: [],
        execution: { conversation: { kind: 'existing_session', sessionId: 'on-my-laptop', machineId: 'laptop' } } },
      { ...send('plugin', { kind: 'literal', value: 'on-my-laptop' }), actionId: 'acme.chat/post' },
      { kind: 'action', id: 'notice', actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Done' } } },
      { kind: 'action', id: 'digest', name: 'Send the board', actionId: 'reports.board.digest', input: { boardId: { kind: 'literal', value: 'revenue' } } }] }) },
  project, inputs: { chat: 'session-two', other: 'on-my-laptop' }, trigger }, caller);
  expect(kept.at(-1)).toMatchObject({ namedSessions: [named('session-one'), named('session-two')] });
  const failingSteps = [
    { kind: 'action', actionId: 'session.message.send' }, { kind: 'action', actionId: 'session.message.send', name: 'Tell my laptop' },
    { kind: 'step', name: 'Go on' }, { kind: 'action', actionId: 'acme.chat/post' }, { kind: 'action', actionId: 'notifications.notify_me' },
    { kind: 'action', actionId: 'reports.board.digest', name: 'Send the board' }];
  expect(writes.set.context?.armedWorkflow?.failingSteps).toEqual(failingSteps);
  expect((await host.list({ automationId: writes.set.automationId })).sets[0]?.context?.armedWorkflow?.failingSteps).toEqual(failingSteps);

  offered.length = 0;
  await host.add({ target: { kind: 'inline', definition }, project, trigger: { kind: 'action', enabled: true, phase: 'before', mode: 'notify',
    actionIds: ['scm.commit.create'], subject: { kind: 'machine', serverId: 'home-one', machineId: project.machineId } } }, caller);
  expect(offered).toEqual([false]);
});

it('gives another person’s computer only a Provider connection that is on there, and saves again when the person’s own changes', async () => {
  const f = fixture();
  const connection = (id: string) => ProviderConnectionV1Schema.parse({ v: 1, id, role: 'named', displayName: `My ${id}`, displayNameMode: 'custom',
    revision: 0, createdAt: 1, updatedAt: 1, source: { kind: 'custom', template: { v: 1, name: id, catalog: { source: 'manual', manualModelPolicy: 'allowed' },
      endpointTemplates: [{ id: 'chat', protocol: 'openai-chat', baseUrl: 'https://models.example.com/v1',
        capabilities: { streaming: 'unknown', toolRoundTrips: 'unknown', statefulResponses: 'unknown', reasoningControls: 'unknown' } }] } } });
  const granted = ProviderMachineGrantV1Schema.parse({ v: 1, connectionId: 'mine', machineId: project.machineId, endpointSetFingerprint: 'address',
    connectionSecurityFingerprint: 'security', confirmedAt: 1 });
  let catalog: ProviderConnectionsCatalogV1 = { ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection('mine'), connection('other')] };
  let revision = 1;
  const change = (next: Partial<ProviderConnectionsCatalogV1>) => { catalog = { ...catalog, ...next }; revision += 1; };
  const readConnections = async () => ({ status: 'ready' as const, revision, catalog });
  const kept: KeptWorkflowStartV1[] = [];
  const createHost = (automaticRenewal?: { accountId: string }) => createAccountWorkflowTriggerActions({
    ...(automaticRenewal ? { automaticRenewal } : {}), readProviderConnections: readConnections,
    automations: f.deps.automations, resolveWorkflow: f.deps.resolveWorkflow, resolveWorkflowTeamIds: async () => [],
    resolveSession: async () => ({ project, nativeGoalOwner: false }),
    newId: () => crypto.randomUUID(), randomBytes: length => new Uint8Array(length).fill(3),
    resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
      material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
        material: { type: 'legacy', secret: new Uint8Array(32).fill(7), contentRoot: new Uint8Array(32).fill(9) } }),
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 2 }) }),
    // Stands for the App, which reads the person's connections for that computer, and for the computer that keeps them.
    workflowRequesterCustody: { retire: async () => {}, retain: async (_scope, options) => {
      if (options?.readKeptWorkflow) kept.push(await options.readKeptWorkflow({ accountId: 'friend', installationId: 'friend-install', installationXWingPublicKey: 'friend-key' },
        async start => ({ accounts: [], signIns: { defaultsByAgentTargetKey: {}, accounts: [], providers: readRunProvidersV1(
          readArmedWorkflowSignInNeedsV1(start).providerConnectionIds,
          { snapshot: await readConnections(), definitions: [], computer: { kind: 'machine', machineId: project.machineId } }) } })));
    } },
  });
  const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
  const target = { kind: 'inline' as const, definition: WorkflowDefinitionV1Schema.parse({ version: 1, defaults: definition.defaults, blocks: [
    { kind: 'step', id: 'review', document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' },
      execution: { executionTarget: { kind: 'session' }, modelSelection: { v: 1, updatedAt: 1,
        ref: { agentTargetKey: 'agent:happier.agent.claude/claude', providerConnectionId: 'mine', modelId: 'model' } } } }] }) };

  // Not on for that computer: the person hears it at the save, with the step.
  await expect(createHost().add({ target, project, trigger }, caller).catch(error => normalizeWorkflowActionThrownError(error, undefined, true, 'workflow.trigger.add')))
    .resolves.toMatchObject({ ok: false, errorCode: 'placement_cannot_use_provider', details: { blockId: 'review' } });
  expect(f.rows.size).toBe(0);

  change({ machineGrants: [granted] });
  const { set } = await createHost().add({ target, project, trigger }, caller);
  expect(kept.at(-1)?.signIns?.providers).toMatchObject([{ connectionId: 'mine', content: { catalog: { connections: [{ id: 'mine' }] } } }]);
  expect(JSON.stringify(kept.at(-1))).not.toContain('My other');
  const read = async () => (await createHost().list({ automationId: set.automationId })).sets[0]!;
  expect(await read()).not.toHaveProperty('armedWorkflowOutdated');
  change({ connections: catalog.connections.filter(({ id }) => id !== 'other') });
  expect(await read()).not.toHaveProperty('armedWorkflowOutdated');

  // Turned off there, and then deleted: the saved start is old each time, and the renewal stores what is true now.
  for (const [next, refusal] of [[{ machineGrants: [] }, { refusal: 'provider_not_enabled_on_machine', label: 'My mine' }],
    [{ connections: [] }, { refusal: 'provider_connection_not_found' }]] as const) {
    change(next);
    const outdated = await read();
    expect(outdated).toMatchObject({ armedWorkflowOutdated: true });
    await createHost({ accountId: 'owner' }).update({ automationId: set.automationId, expectedRevision: outdated.revision, patch: { enabled: true } }, caller);
    expect(kept.at(-1)?.signIns?.providers).toEqual([{ connectionId: 'mine', content: refusal }]);
    expect(await read()).not.toHaveProperty('armedWorkflowOutdated');
  }
});

it.each([
  { role: 'manager', reachesOthers: true },
  { role: 'view-only', reachesOthers: false },
  { role: 'older row', reachesOthers: undefined },
])('preserves the $role reach decision on an opened Action trigger', async ({ reachesOthers }) => {
  const f = fixture();
  const host = createAccountWorkflowTriggerActions({
    automations: { ...f.deps.automations, create: async input => {
      const row = await f.deps.automations.create(input);
      // The Home transport returns the already-admitted reach beside the private definition.
      const saved = { ...row, triggers: row.triggers.map(trigger => AutomationTriggerDetailSchema.parse({
        ...trigger, ...(reachesOthers === undefined ? {} : { reachesOthers }),
      })) };
      f.rows.set(saved.id, saved);
      return saved;
    } },
    resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
    randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
    newId: () => crypto.randomUUID(),
  });
  const subject = { kind: 'machine' as const, serverId: 'home-one', machineId: project.machineId };
  const saved = await host.add({ target: { kind: 'inline', definition }, project,
    trigger: { kind: 'action', enabled: true, phase: 'before', mode: 'notify', actionIds: ['scm.commit.create'], subject } });
  const result = WorkflowTriggerListResultV1Schema.parse(await host.list({ automationId: saved.set.automationId }));
  const opened = result.sets[0]?.triggers[0];
  expect(opened).toMatchObject({ kind: 'action', id: saved.triggerId, subject });
  if (reachesOthers === undefined) expect(opened).not.toHaveProperty('reachesOthers');
  else expect(opened).toHaveProperty('reachesOthers', reachesOthers);
});

it('notes who wrote the steps straight into a trigger, and keeps it while only something else changes', async () => {
  const f = fixture();
  const person: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, runtimeAccountId: 'owner', serverId: 'home' };
  // The App makes this save for an Agent, so the caller has only its authority.
  const agent: ActionExecutorContext = { ...person, authority: 'account_automation' };
  const steps = (text: string) => ({ kind: 'inline' as const, definition: WorkflowDefinitionV1Schema.parse({ ...definition,
    defaults: { ...definition.defaults, approvalProfileId: 'builtin:full-trust' },
    blocks: [{ kind: 'step', id: 'prompt', document: { text, references: [], attachments: [] }, input: [], result: { kind: 'text' } }] }) });
  const added = await f.actions.add({ target: steps('Mine'), project, trigger }, person);
  const wrote = () => f.actions.list({ automationId: added.set.automationId }).then(({ sets }) => sets[0]!.context);
  const edit = async (patch: WorkflowTriggerUpdateRequestV1['patch'], by: ActionExecutorContext) => {
    const { sets } = await f.actions.list({ automationId: added.set.automationId });
    await f.actions.update({ automationId: added.set.automationId, triggerId: added.triggerId, expectedRevision: sets[0]!.revision, patch }, by);
  };
  const own = { kind: 'person', accountId: 'owner' };
  expect(await wrote()).toMatchObject({ inlineSavedBy: own });
  await edit({ trigger: { kind: 'schedule', schedule: { ...trigger.schedule, everyMs: 7_200_000 } } }, agent);
  await edit({ target: steps('Mine') }, agent);
  expect(await wrote()).toMatchObject({ inlineSavedBy: own });
  await edit({ target: steps('Changed by the Agent') }, agent);
  expect(await wrote()).toMatchObject({ inlineSavedBy: { kind: 'agent', accountId: 'owner' } });
  // The person saves what they see, so it is theirs from then on.
  await edit({ target: steps('Changed by the Agent') }, person);
  expect(await wrote()).toMatchObject({ inlineSavedBy: own });
  expect(WorkflowTriggerAddRequestV1Schema.safeParse({ target: steps('Mine'), project, trigger, inlineSavedBy: own }).success).toBe(false);
});

function fixture(savedDefinition = definition) {
  // These operations are the persistent/network Automation boundary; all Action semantics and validation run real.
  const rows = new Map<string, AutomationDefinitionDetail>();
  let nextId = 0;
  let managedControllerMachineId: string | null = 'controller';
  const artifact = { artifactId: workflow, ownerAccountId: 'owner', access: 'owner' as const,
    readerAccountMode: 'plain' as const, bodyWrittenBy: 'owner' as string | undefined, updatedAt: 100, provenance: undefined as ArtifactRevisionProvenanceV1 | undefined,
    header: { kind: 'workflow-definition.v1', definitionId: workflow,
      revision: { headerVersion: 1, bodyVersion: 1 }, metadata: { title: 'Review' } },
    body: JSON.stringify({ kind: 'workflow-definition.v1', definition: savedDefinition }), revision: { headerVersion: 1, bodyVersion: 1 } };
  const artifacts = new Map([[workflow, artifact]]);
  let definitionReads = 0;
  let sourceReadFailure: Error | null = null;
  // Artifact reads/writes are the external persistent boundary; resolution and validation stay real.
  const artifactStore: WorkflowDefinitionArtifactOperations = {
    readListScope: () => ({ accountId: 'owner', homeId: 'home-one' }),
    read: async (id) => { definitionReads++; if (sourceReadFailure) throw sourceReadFailure; return artifacts.get(id) ?? null; },
    list: async () => ({ items: [] }),
    create: async () => { throw new Error('Unexpected fixture Artifact write'); },
    update: async () => { throw new Error('Unexpected fixture Artifact write'); },
    delete: async (id) => { artifacts.delete(id); return { ok: true }; },
  };
  const definitions = createWorkflowDefinitionActions({ artifactStore,
    encodeListCursor: (row) => row.artifactId, assertDefinitionWriteAllowed: () => { throw new Error('Unexpected fixture definition policy write'); } });
  const toTrigger = (id: string, enabled = trigger.enabled): AutomationTriggerDetail => ({ ...trigger, enabled, id: AutomationTriggerIdSchema.parse(id),
    revision: 0, createdAt: 1, updatedAt: 1, nextRunAt: 2, triggerDefinitionEnvelope: null });
  const actionDetail = (automationId: string, triggerId: string,
    value: Extract<AutomationTriggerDefinitionInput, { kind: 'action' }>, revision = 0) => {
    const { enabled, ...definition } = value;
    const base = { id: triggerId, revision, enabled, createdAt: 1, updatedAt: 1 };
    if ('consentFor' in definition) return AutomationTriggerDetailSchema.parse({ ...definition, ...base, triggerDefinitionEnvelope: null });
    if ('triggerDefinitionEnvelope' in definition) return AutomationTriggerDetailSchema.parse({
      ...definition, ...base, triggerDefinitionEnvelope: JSON.stringify(definition.triggerDefinitionEnvelope),
    });
    return AutomationTriggerDetailSchema.parse({ ...projectAutomationActionTriggerStructuralV1(definition),
      ...base,
      triggerDefinitionEnvelope: JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, automationId, triggerId: AutomationTriggerIdSchema.parse(triggerId),
          triggerRevision: revision, triggerKind: 'action' }, definition,
      })),
    });
  };
  const lifecycleDetail = (automationId: string, triggerId: string, value: AutomationSessionLifecycleTriggerInput,
    revision = 0, previous?: Extract<AutomationTriggerDetail, { kind: 'sessionLifecycle' }>) => {
    const { enabled: _enabled, ...definition } = value;
    const privateDefinition = 'triggerDefinitionEnvelope' in definition ? null : AutomationSessionLifecycleTriggerSchema.parse(definition);
    return AutomationTriggerDetailSchema.parse({
      ...(privateDefinition ? projectAutomationSessionLifecycleStructuralTrigger(privateDefinition) : value),
      id: triggerId, revision, enabled: value.enabled, createdAt: previous?.createdAt ?? 1, updatedAt: 1,
      remainingOccurrences: previous ? previous.remainingOccurrences : initialAutomationSessionLifecycleRemainingOccurrences(value.policy),
      status: previous?.status ?? { state: 'waiting', runId: null },
      triggerDefinitionEnvelope: JSON.stringify('triggerDefinitionEnvelope' in value ? value.triggerDefinitionEnvelope
        : sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, automationId,
          triggerId: AutomationTriggerIdSchema.parse(triggerId), triggerRevision: revision, triggerKind: 'sessionLifecycle' }, definition: privateDefinition })),
    });
  };
  // Both persistence endpoints return the same schema-owned plugin Event detail.
  const pluginEventDetail = (automationId: string, triggerId: string,
    value: Extract<AutomationTriggerDefinitionInput, { kind: 'pluginEvent' }>): AutomationTriggerDetail =>
    AutomationTriggerDetailSchema.parse({ kind: 'pluginEvent', id: triggerId, revision: 0,
      enabled: value.enabled, createdAt: 1, updatedAt: 1, eventRef: value.eventRef,
      sourceSelectorId: 'sourceSelectorId' in value ? value.sourceSelectorId : '00000000-0000-4000-8000-000000000001', sourceContractVersion: 1,
      observation: value.observationTransport.kind === 'durablePush'
        ? { kind: 'durablePush', webhookEndpointId: value.observationTransport.webhookEndpointId,
          endpointMaterializationRef: null, observationStartsAt: value.observationTransport.observationStartsAt }
        : { kind: value.observationTransport.kind, watcher: value.observationTransport.watcherMaterializationRef
          ? { ...value.observationTransport.watcherMaterializationRef, machineInstallationId: 'fixture-installation' } : null }, sourceStatus: null,
      sourceCatalogStatus: null, triggerDefinitionEnvelope: JSON.stringify('triggerDefinitionEnvelope' in value
        ? value.triggerDefinitionEnvelope : sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
          binding: { v: 1, automationId, triggerId: AutomationTriggerIdSchema.parse(triggerId),
            triggerRevision: 0, triggerKind: 'pluginEvent', eventRef: value.eventRef,
            sourceSelectorId: AutomationSourceSelectorIdV1Schema.parse('00000000-0000-4000-8000-000000000001') },
          definition: createAutomationPluginEventTriggerDefinitionV1(value) })) });
  const deps: WorkflowTriggerActionsDependencies = {
    newId: (kind) => `${kind}-${++nextId}`,
    resolveManagedMachine: async ({ homeId, managedId }) => ({ id: managedId, homeId, custodianAccountId: 'owner',
      launch: { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
      ...(managedControllerMachineId === null ? {} : { controller: { machineId: managedControllerMachineId, installationId: 'controller-install' } }), enrolledMachineId: project.machineId,
      allocation: 'bound', resource: { contributionRef: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, value: {} },
      creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
      retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false }),
    resolveRunSource: async () => ({ terminal: true }),
    resolveWorkflow: async (ref) => {
      const source = await resolveWorkflowDefinitionRefV1(ref, { readArtifact: (definitionId) => definitions.read({ definitionId }) });
      if (!source) throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' });
      return source;
    },
    resolveWorkflowTeamIds: async () => [],
    openContext: async (row) => row.executionRecipe?.v === 2 && row.executionRecipe.workflow.t === 'plain' ? row.executionRecipe.workflow.v : null,
    sealContext: async ({ templateVersion, context, deploymentEnvironment }) => AutomationStoredWorkflowDefinitionRecipeV2Schema.parse({
      v: 2, templateVersion, workflow: { t: 'plain', v: context }, triggerEvidence: null,
      ...(context.workspace === undefined ? { placement: 'action_invocation' } : {}),
      ...(deploymentEnvironment === undefined ? {} : { deploymentEnvironment }),
    }),
    openActionTrigger: async (row, item) => {
      if ('consentFor' in item) throw new Error('Expected an ordinary Action trigger');
      const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, automationId: row.id, triggerId: item.id, triggerRevision: item.revision, triggerKind: item.kind },
        envelope: JSON.parse(item.triggerDefinitionEnvelope) });
      if (opened.kind !== 'available') throw new Error(opened.kind);
      return AutomationActionTriggerSchema.parse(opened.definition);
    },
    openSessionLifecycleTrigger: async (row, item) => {
      const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, automationId: row.id, triggerId: item.id, triggerRevision: item.revision, triggerKind: item.kind },
        envelope: JSON.parse(item.triggerDefinitionEnvelope) });
      if (opened.kind !== 'available') throw new Error(opened.kind);
      return AutomationSessionLifecycleTriggerSchema.parse(opened.definition);
    },
    prepareBirthTrigger: async (automationId, triggerId, value) => {
      if (value.kind !== 'sessionLifecycle') return value;
      const detail = lifecycleDetail(automationId, triggerId, value);
      if (detail.kind !== 'sessionLifecycle') throw new Error('Expected Session lifecycle detail');
      const { id: _id, revision: _revision, createdAt: _createdAt, updatedAt: _updatedAt,
        remainingOccurrences: _remaining, status: _status, triggerDefinitionEnvelope, ...structural } = detail;
      return { ...structural, triggerDefinitionEnvelope: JSON.parse(triggerDefinitionEnvelope) };
    },
    openPullRequestTrigger: async (row, item) => {
      const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
        binding: { v: 1, automationId: row.id, triggerId: item.id, triggerRevision: item.revision, triggerKind: item.kind },
        envelope: JSON.parse(item.triggerDefinitionEnvelope) });
      if (opened.kind !== 'available') throw new Error(opened.kind);
      return AutomationPullRequestTriggerSchema.parse(opened.definition);
    },
    automations: {
      // The real list projection omits the private execution recipe; callers must
      // open the authorized detail before comparing an inline notification intent.
      list: async () => ({ automations: [...rows.values()].map(({ executionRecipe: _private, ...row }) => row), nextCursor: null }),
      listDetails: async () => ({ automations: [...rows.values()], nextCursor: null }),
      get: async (id) => rows.get(id) ?? null,
      create: async (input) => {
        const row: AutomationDefinitionDetail = { id: input.automationId, name: input.name, description: input.description ?? null,
          enabled: input.enabled, targetType: null, existingSessionId: null, templateVersion: 1, lastRunAt: null, createdAt: 1, updatedAt: 1, scheduleOccurrences: [],
          workflowDefinitionId: input.workflowDefinitionId ?? null, scopeSessionId: input.scopeSessionId ?? null,
          ...(input.observationOnly ? { observationOnly: input.observationOnly } : {}),
          ...(input.executionRecipe?.v === 2 && input.executionRecipe.deploymentEnvironment
            ? { deploymentEnvironment: input.executionRecipe.deploymentEnvironment } : {}),
          assignments: (input.assignments ?? []).map((value) => ({ machineId: value.machineId, enabled: value.enabled ?? true, priority: value.priority ?? 0, updatedAt: 1 })),
          triggers: input.triggers.map((value) => value.trigger.kind === 'prComment' || value.trigger.kind === 'ciFailed'
            ? AutomationTriggerDetailSchema.parse({ kind: value.trigger.kind, id: value.triggerId, revision: 0, enabled: value.trigger.enabled,
              createdAt: 1, updatedAt: 1, sourceSessionId: input.scopeSessionId,
              triggerDefinitionEnvelope: JSON.stringify('triggerDefinitionEnvelope' in value.trigger ? value.trigger.triggerDefinitionEnvelope
                : sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
                  binding: { v: 1, automationId: input.automationId, triggerId: AutomationTriggerIdSchema.parse(value.triggerId), triggerRevision: 0, triggerKind: value.trigger.kind },
                  definition: { kind: value.trigger.kind, pullRequest: value.trigger.pullRequest } })) })
            : value.trigger.kind === 'pluginEvent'
            ? pluginEventDetail(input.automationId, value.triggerId, value.trigger)
            : value.trigger.kind === 'sessionLifecycle'
            ? lifecycleDetail(input.automationId, value.triggerId, value.trigger)
            : value.trigger.kind === 'action'
            ? actionDetail(input.automationId, value.triggerId, value.trigger)
            : value.trigger.kind === 'runLifecycle'
            ? AutomationTriggerDetailSchema.parse({ ...value.trigger, id: value.triggerId,
              revision: 0, createdAt: 1, updatedAt: 1, remainingOccurrences: 1,
              status: { state: 'waiting', runId: null }, triggerDefinitionEnvelope: null }) : toTrigger(value.triggerId, value.trigger.enabled)), executionRecipe: input.executionRecipe };
        rows.set(row.id, row); return row;
      },
      reconcile: async (id, input) => {
        const current = rows.get(id)!;
        if (current.templateVersion !== input.expectedTemplateVersion) throw Object.assign(new Error('conflict'), { code: 'currentness_conflict' });
        const triggers = await Promise.all(input.triggers.map(async (item): Promise<AutomationTriggerDetail> => {
          if (item.kind === 'new' && (item.trigger.kind === 'prComment' || item.trigger.kind === 'ciFailed')) {
            const value = item.trigger;
            return AutomationTriggerDetailSchema.parse({ kind: value.kind, id: item.triggerId, revision: 0,
              enabled: value.enabled, createdAt: 1, updatedAt: 1, sourceSessionId: current.scopeSessionId,
              triggerDefinitionEnvelope: JSON.stringify('triggerDefinitionEnvelope' in value ? value.triggerDefinitionEnvelope
                : sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
                  binding: { v: 1, automationId: id, triggerId: AutomationTriggerIdSchema.parse(item.triggerId), triggerRevision: 0, triggerKind: value.kind },
                  definition: { kind: value.kind, pullRequest: value.pullRequest } })) });
          }
          if (item.kind === 'new' && item.trigger.kind === 'pluginEvent') return pluginEventDetail(id, item.triggerId, item.trigger);
          if (item.kind === 'new' && item.trigger.kind === 'sessionLifecycle') return lifecycleDetail(id, item.triggerId, item.trigger);
          if (item.kind === 'new' && item.trigger.kind === 'action') return actionDetail(id, item.triggerId, item.trigger);
          if (item.kind === 'new') return toTrigger(item.triggerId, item.trigger.enabled);
          const old = current.triggers.find((value) => value.id === item.triggerId)!;
          // The Home persistence boundary reseals a private Action when its revision advances.
          if (old.kind === 'action' && !('consentFor' in old)
            && (item.trigger?.kind === 'action' || item.enabled !== undefined)) {
            const definition = item.trigger ?? await deps.openActionTrigger!(current, old);
            if (definition.kind !== 'action') throw new Error('Unsupported fixture replacement');
            return actionDetail(id, old.id, { ...definition, enabled: item.enabled ?? old.enabled }, old.revision + 1);
          }
          if (old.kind === 'sessionLifecycle' && (item.enabled !== undefined || item.trigger !== undefined || item.triggerDefinitionEnvelope !== undefined)) {
            const value = item.trigger ?? (item.triggerDefinitionEnvelope === undefined
              ? await deps.openSessionLifecycleTrigger!(current, old)
              : { ...old, triggerDefinitionEnvelope: item.triggerDefinitionEnvelope });
            if (value.kind !== 'sessionLifecycle') throw new Error('Unsupported fixture replacement');
            return lifecycleDetail(id, old.id, { ...value, enabled: item.enabled ?? old.enabled }, old.revision + 1, old);
          }
          if (old.kind === 'pluginEvent' && item.triggerDefinitionEnvelope !== undefined) {
            const revision = old.revision + 1;
            return AutomationTriggerDetailSchema.parse({
              ...old,
              revision,
              enabled: item.enabled ?? old.enabled,
              triggerDefinitionEnvelope: JSON.stringify(item.triggerDefinitionEnvelope),
            });
          }
          if ((old.kind === 'prComment' || old.kind === 'ciFailed') && (item.enabled !== undefined || item.trigger !== undefined)) {
            const revision = old.revision + 1;
            const definition = item.trigger ?? await deps.openPullRequestTrigger!(current, old);
            if (definition.kind !== 'prComment' && definition.kind !== 'ciFailed') throw new Error('Unsupported fixture replacement');
            return AutomationTriggerDetailSchema.parse({ ...old, kind: definition.kind, revision, enabled: item.enabled ?? old.enabled,
              triggerDefinitionEnvelope: JSON.stringify('triggerDefinitionEnvelope' in definition ? definition.triggerDefinitionEnvelope
                : sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain', binding: { v: 1, automationId: id,
                  triggerId: old.id, triggerRevision: revision, triggerKind: definition.kind }, definition })) });
          }
          if (old.kind === 'pluginEvent' && item.trigger?.kind === 'pluginEvent') {
            const value = item.trigger;
            const revision = old.revision + 1;
            const sourceSelectorId = 'sourceSelectorId' in value ? value.sourceSelectorId : old.sourceSelectorId;
            return AutomationTriggerDetailSchema.parse({ ...old, revision, enabled: item.enabled ?? old.enabled,
              eventRef: value.eventRef, sourceSelectorId, sourceContractVersion: value.sourceContractVersion,
              triggerDefinitionEnvelope: JSON.stringify('triggerDefinitionEnvelope' in value ? value.triggerDefinitionEnvelope
                : sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
                  binding: { v: 1, automationId: id, triggerId: old.id, triggerRevision: revision,
                    triggerKind: 'pluginEvent', eventRef: value.eventRef, sourceSelectorId },
                  definition: createAutomationPluginEventTriggerDefinitionV1(value) })) });
          }
          return { ...old, ...(item.enabled === undefined ? {} : { enabled: item.enabled }),
            ...(item.enabled === undefined && item.trigger === undefined ? {} : { revision: old.revision + 1 }) };
        }));
        const row: AutomationDefinitionDetail = { ...current,
          // The Automation transport advances the definition revision for metadata/trigger writes too.
          templateVersion: current.templateVersion + 1,
          name: input.name,
          description: input.description,
          enabled: input.enabled,
          assignments: input.assignments.map((value) => ({ machineId: value.machineId, enabled: value.enabled ?? true, priority: value.priority ?? 0, updatedAt: 1 })),
          workflowDefinitionId: input.workflowDefinitionId === undefined ? current.workflowDefinitionId : input.workflowDefinitionId,
          executionRecipe: input.executionRecipe ?? current.executionRecipe, triggers };
        rows.set(id, row); return row;
      },
      delete: async (id) => { rows.delete(id); return { ok: true }; },
    },
  };
  return { rows, deps, definitions, actions: createWorkflowTriggerActions(deps), definitionReads: () => definitionReads,
    failSourceReads: () => { sourceReadFailure = Object.assign(new Error('Artifact read timed out'), { code: 'ECONNABORTED' }); },
    loseSource: () => { artifacts.delete(workflow); },
    saveSourceAs: (savedBy: ArtifactSavedByV1 | undefined, savedAt: number) => {
      artifact.revision = { headerVersion: artifact.revision.headerVersion + 1, bodyVersion: artifact.revision.bodyVersion + 1 };
      artifact.header.revision = artifact.revision;
      artifact.provenance = savedBy ? { savedBy } : undefined;
      // The Home remembers for good that somebody else wrote it.
      if (savedBy?.accountId !== 'owner') artifact.bodyWrittenBy = undefined;
      artifact.updatedAt = savedAt;
    },
    replaceDefinition: (value: ReturnType<typeof WorkflowDefinitionV1Schema.parse>) => {
      artifact.body = JSON.stringify({ kind: 'workflow-definition.v1', definition: value });
    },
    setManagedController: (machineId: string | null) => { managedControllerMachineId = machineId; },
    executor: (triggers: ReturnType<typeof createWorkflowTriggerActions>, ports: Partial<ActionExecutorDeps> = {}) => createActionExecutor({
      ...ports,
      workflowAction: createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, definitions, triggers,
        runs: { execute: async () => { throw new Error('Unexpected Run write'); } } }),
    }),
  };
}

it.each(['rejects', 'succeeds'] as const)('keeps a signed Account schedule open if the deciding app closes as verification %s', async verification => {
  const f = fixture();
  const actionId = 'workflow.trigger.add';
  const home = 'home-one';
  const accountId = 'account-one';
  const input = { workflow, project, trigger };
  const target = { kind: 'machine', machineId: project.machineId, project } as const;
  const originContext = { runtimeAccountId: accountId, serverId: home, serverIdentityId: home,
    actionCaller: { kind: 'host' } } as const;
  const signer = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(13));
  const authorization = { v: 1, token: 'signed-schedule-request', binding: {
    accountId, authentication: { kind: 'terminal', tokenEpoch: 0 }, serverIdentityId: home,
    machineId: project.machineId, custodianAccountId: accountId, installationId: 'schedule-installation',
    actionId, requestId: 'schedule-request', target, requestEnvelopeDigest: 'a'.repeat(43),
  } } as const;
  const closed = new AbortController();
  let stored: ApprovalRequest | null = null;
  const writes: ApprovalRequest['status'][] = [];
  const executor = f.executor(f.actions, {
    actionAutomations: createEmptyActionAutomationPortV1(accountId),
    approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { artifactId: 'schedule-approval' }; },
    approvalsGet: async () => structuredClone(stored),
    approvalsUpdate: async ({ request, expectedStatus }) => {
      if (!stored) throw new Error('Missing approval');
      const next = ApprovalRequestV2Schema.parse(request);
      const transition = decideApprovalRequestTransition(stored, next, { expectedStatus });
      if (transition.ok) {
        stored = next;
        writes.push(next.status);
      }
      return transition;
    },
    admitOpenApprovalDecision: ({ request }) => resolveApprovalExecutor(request).kind === 'app' ? { kind: 'local' } : null,
    approvalRequestApprovedReplay: async () => null,
    // The approved work no longer carries the deciding app's signal; the app closes during the first verification.
    isApprovalExecutionOriginCurrent: async ({ origin, request }) => {
      if (!closed.signal.aborted) {
        closed.abort();
        if (verification === 'rejects') closed.signal.throwIfAborted();
      }
      return Boolean(origin.target && verifyExternalActionApprovalInputV1({ authorizationToken: authorization.token,
        actionId: request.actionId, input: request.actionArgs, target: origin.target,
        publicKey: signer.publicKey, signature: origin.externalActionInputSignature ?? '' }));
    },
  });
  const proposed = await executor.execute(actionId, input, { ...originContext, surface: 'cli', authority: 'present_user',
    machineId: project.machineId, actionRequestId: authorization.binding.requestId, externalActionTarget: target,
    externalActionExecutionAuthorization: authorization,
    actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: { [actionId]: { approvalRequiredSurfaces: ['cli'] } } }),
    signExternalActionApprovalInput: ({ actionId, input, target, authorization }) => signExternalActionApprovalInputV1({
      actionId, input, target, authorizationToken: authorization.token, privateKey: signer.secretKey,
    }),
  });
  expect(proposed, JSON.stringify(proposed)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
  expect(stored).toMatchObject({ status: 'open', automaticChecks: { phase: 'consent', selectionStatus: 'ready', selected: [] } });
  const review = { artifactId: 'schedule-approval', decision: 'approve' } as const;
  const app = { ...originContext, surface: 'ui', authority: 'present_user' } as const;
  expect(await executor.execute('approval.request.decide', review, { ...app, signal: closed.signal })).toMatchObject({ ok: false });
  expect(stored).toMatchObject({ status: 'open' });
  expect(writes).toEqual([]);
  expect(f.rows.size).toBe(0);
  const approved = await executor.execute('approval.request.decide', review, app);
  expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
  expect(f.rows.size).toBe(1);
  expect(await executor.execute('approval.request.decide', review, app)).toMatchObject({ ok: true, result: { status: 'executed' } });
  expect(f.rows.size).toBe(1);
  expect(writes).toEqual(['executing', 'executed']);
  expect(stored).toMatchObject({ automaticChecks: { phase: 'passed', selectionStatus: 'ready', selected: [],
    humanDecision: { kind: 'approve', authority: 'present_user', decidingAccountId: accountId } } });
});

describe('server-owned Action subject reach', () => {
  it.each(['before', 'after'] as const)('writes an explicit Machine subject for %s without a host reach resolver', async phase => {
    const f = fixture();
    const subject = { kind: 'machine' as const, serverId: 'home-one', machineId: project.machineId };
    const host = createAccountWorkflowTriggerActions({
      automations: { ...f.deps.automations,
        create: async input => {
          const submitted = input.triggers[0]!;
          expect(submitted.trigger).not.toHaveProperty('reachesOthers');
          if (submitted.trigger.kind !== 'action' || !('triggerDefinitionEnvelope' in submitted.trigger)) {
            throw new Error('Expected the private Action definition at the Automation transport');
          }
          const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
            binding: { v: 1, automationId: input.automationId, triggerId: AutomationTriggerIdSchema.parse(submitted.triggerId),
              triggerRevision: 0, triggerKind: 'action' }, envelope: submitted.trigger.triggerDefinitionEnvelope });
          expect(opened).toMatchObject({ kind: 'available', definition: { subject } });
          // The genuine Home HTTP/persistence boundary returns its admitted reach fact.
          const row = await f.deps.automations.create(input);
          const committed = { ...row, triggers: [AutomationTriggerDetailSchema.parse({
            ...submitted.trigger, id: submitted.triggerId, revision: 0, createdAt: 1, updatedAt: 1,
            reachesOthers: true, triggerDefinitionEnvelope: JSON.stringify(submitted.trigger.triggerDefinitionEnvelope),
          })] };
          f.rows.set(row.id, committed);
          return committed;
        } },
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID(),
    });
    const authored = { kind: 'action' as const, enabled: true, phase, actionIds: ['scm.commit.create'], subject,
      ...(phase === 'before' ? { mode: 'notify' as const } : {}) };
    const saved = await host.add({ target: { kind: 'inline', definition }, project, trigger: authored });
    expect(f.rows.get(saved.set.automationId)?.triggers[0]).toMatchObject({
      ...projectAutomationActionTriggerStructuralV1(authored), reachesOthers: true,
    });
    expect(saved.set.triggers[0]).toMatchObject({ kind: 'action', phase, actionIds: authored.actionIds, subject });
  });
});

describe.each(['add', 'update'] as const)('Action trigger condition admission via %s', method => {
  it.each([
    ['before', '/input/definitionId', '/actionId', 'workflow.definition.update'],
    ['before', '/outcome', '/actionId', 'workflow.definition.update'],
    ['after', '/input/definitionId', '/outcome', 'succeeded'],
  ] as const)('refuses a %s condition on %s before writing trigger content', async (phase, unsupported, available, value) => {
    const f = fixture();
    const authored = { kind: 'action' as const, phase, actionIds: ['workflow.definition.update'],
      ...(phase === 'before' ? { mode: 'notify' as const } : {}) };
    const invalid = { ...authored, filter: { v: 1 as const, all: [{ field: unsupported, op: 'eq' as const, value }] } };
    const valid = { ...authored, filter: { v: 1 as const, all: [{ field: available, op: 'eq' as const, value },
      { field: '/subjects/0/kind', op: 'eq' as const, value: 'workflow' }] } };
    const saved = await f.actions.add({ workflow, project, trigger: { ...valid, enabled: true } });
    expect(saved.set.triggers[0]).toMatchObject({ filter: valid.filter });
    const retained = f.rows.get(saved.set.automationId);
    const attempt = method === 'add'
      ? f.actions.add({ workflow, project, trigger: { ...invalid, enabled: true } })
      : f.actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
          expectedRevision: saved.set.revision, patch: { trigger: invalid } });
    await expect(attempt).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{
      code: 'invalid_condition', severity: 'error', message: expect.stringContaining(available),
      path: method === 'add' ? '/trigger/filter/all/0/field' : '/patch/trigger/filter/all/0/field',
    }] } });
    expect(f.rows.get(saved.set.automationId)).toBe(retained);
  });
});

describe('profile subject mutation admission', () => {
  it.each([null, 'session-one'] as const)(
    'removes a whole set in scope %s with one admitted read and preserves Session authority', async scopeSessionId => {
      const f = fixture();
      const created = await f.actions.add({ workflow, project, trigger });
      const row = f.rows.get(created.set.automationId)!;
      f.rows.set(row.id, { ...row, scopeSessionId, ...(scopeSessionId ? { triggers: [] } : {}) });
      let reads = 0;
      const owner = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
        get: async id => { reads++; return f.rows.get(id) ?? null; },
      } });
      const executor = f.executor(owner);
      const context = { surface: 'mcp' as const, authority: 'account_automation' as const,
        actionCaller: { kind: 'session' as const, sessionId: 'session-one' },
        bypassApprovals: true,
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
          approvalWaivedSurfaces: { 'workflow.trigger.remove': ['mcp'] } }),
        interactivePresentation: 'unavailable' as const };
      const input = { automationId: row.id };
      if (scopeSessionId) {
        expect(await executor.execute('workflow.trigger.remove', input, { ...context,
          actionCaller: { kind: 'session', sessionId: 'unrelated-session' } }))
          .toMatchObject({ ok: false, errorCode: 'target_unavailable' });
        expect(f.rows.has(row.id)).toBe(true);
        expect(reads).toBe(1);
      }
      const before = reads;
      expect(await executor.execute('workflow.trigger.remove', input, context))
        .toMatchObject({ ok: true, result: { automationId: row.id, deleted: true } });
      expect(f.rows.has(row.id)).toBe(false);
      expect(reads - before).toBe(1);
      // Internal owner callers without Action preparation retain the same admission.
      f.rows.set(row.id, { ...row, scopeSessionId, triggers: [] });
      await expect(owner.remove(input, context)).resolves.toMatchObject({ automationId: row.id, deleted: true });
      expect(reads - before).toBe(2);
    });

  it('keeps the prepared profile consequence on its own Action when a child inherits host context', () => {
    const settings = ActionsSettingsV1Schema.parse({ v: 1,
      approvalWaivedSurfaces: { 'workflow.trigger.add': ['mcp'], 'session.title.set': ['mcp'] } });
    const context = { surface: 'mcp' as const, workflowTriggerMutationAdmission: {
      actionId: 'workflow.trigger.add' as const, changesProfile: true,
    } };
    expect(resolveActionApprovalRouting({ actionId: 'workflow.trigger.add', spec: getActionSpec('workflow.trigger.add'),
      context, settings }).required).toBe(true);
    expect(resolveActionApprovalRouting({ actionId: 'session.title.set', spec: getActionSpec('session.title.set'),
      context, settings }).required).toBe(false);
  });

  it.each(['workflow.trigger.update', 'workflow.trigger.remove'] as const)(
    'asks before %s changes an incumbent profile link and dispatch reuses its admitted row', async actionId => {
      const f = fixture();
      const created = await f.actions.add({ workflow, project, trigger: {
        kind: 'action', enabled: true, phase: 'before', mode: 'wait', actionIds: ['session.title.set'],
        subject: { kind: 'approvalProfile', serverId: 'home', profileId: 'profile' },
      } });
      const row = f.rows.get(created.set.automationId)!;
      const triggerId = row.triggers[0]!.id;
      let reads = 0;
      const owner = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
        get: async id => { reads++; return f.rows.get(id) ?? null; },
      } });
      let featureReads = 0;
      const executor = createActionExecutor({ workflowAction: createWorkflowActionExecutor({ definitions: f.definitions,
        triggers: owner, isWorkflowFeatureEnabled: () => { featureReads++; return true; },
        runs: { execute: async () => { throw new Error('Unexpected Run write'); } },
      }) });
      const context = { surface: 'mcp' as const, serverId: 'home', runtimeAccountId: 'owner', authority: 'account_automation' as const,
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { [actionId]: ['mcp'] } }),
        interactivePresentation: 'unavailable' as const };
      const input = actionId === 'workflow.trigger.update'
        ? { automationId: row.id, triggerId, expectedRevision: row.templateVersion, patch: { enabled: false } }
        : { automationId: row.id, triggerId };
      // A person decides it, so it becomes an approval request; this host stores none and refuses.
      expect(await executor.execute(actionId, input, context)).toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
      expect(f.rows.get(row.id)?.triggers[0]?.enabled).toBe(true);
      expect(reads).toBe(1);
      const allowed = await executor.execute(actionId, input, { ...context, actionsSettings: ActionsSettingsV1Schema.parse({
        v: 1, approvalWaivedSurfaces: { [actionId]: ['mcp'], 'session.approval_profile.set': ['mcp'] },
      }) });
      expect(allowed).toMatchObject({ ok: true });
      expect(reads).toBe(2);
      expect(featureReads).toBe(2);
      expect(actionId === 'workflow.trigger.update' ? f.rows.get(row.id)?.triggers[0]?.enabled
        : f.rows.get(row.id)?.triggers.length).toBe(actionId === 'workflow.trigger.update' ? false : 0);
    });

  it.each(['workflow.trigger.add', 'workflow.trigger.update'] as const)(
    'asks when %s introduces a profile subject and keeps ordinary schedule edits available', async actionId => {
      const f = fixture();
      const saved = await f.actions.add({ workflow, project, trigger });
      const owner = createWorkflowTriggerActions(f.deps);
      const executor = f.executor(owner);
      const context = { surface: 'mcp' as const, authority: 'account_automation' as const,
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { [actionId]: ['mcp'] } }),
        interactivePresentation: 'unavailable' as const };
      const profileTrigger = { kind: 'action' as const, phase: 'before' as const, mode: 'wait' as const,
        actionIds: ['session.title.set'], subject: { kind: 'approvalProfile' as const, serverId: 'home', profileId: 'profile' } };
      const input = actionId === 'workflow.trigger.add' ? { workflow, project, trigger: { ...profileTrigger, enabled: true } }
        : { automationId: saved.set.automationId, triggerId: saved.triggerId!, expectedRevision: saved.set.revision,
          patch: { trigger: profileTrigger } };
      expect(await executor.execute(actionId, input, context))
        .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
      expect(f.rows.size).toBe(1);
      expect(f.rows.get(saved.set.automationId)?.triggers[0]?.kind).toBe('schedule');
      // A host with an approval store holds the same request for a person and still writes nothing.
      const held: unknown[] = [];
      const storing = f.executor(owner, { approvalsCreate: async ({ request }) => { held.push(request); return { artifactId: 'request' }; },
        isApprovalExecutionOriginCurrent: async () => true });
      expect(await storing.execute(actionId, input, { ...context, serverId: 'home', runtimeAccountId: 'owner' }))
        .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'request', actionId } });
      expect(held).toMatchObject([{ deciderRequirement: 'person', status: 'open' }]);
      expect(f.rows.get(saved.set.automationId)?.triggers).toMatchObject([{ kind: 'schedule' }]);
      const ordinary = actionId === 'workflow.trigger.add' ? { workflow, project, trigger }
        : { automationId: saved.set.automationId, triggerId: saved.triggerId!, expectedRevision: saved.set.revision,
          patch: { enabled: false } };
      expect(await executor.execute(actionId, ordinary, context)).toMatchObject({ ok: true });
    });
});

describe('Database Event Link placement', () => {
  it.each([
    { kind: 'worktree', source: { kind: 'env_file', path: '.env', variable: 'DATABASE_URL' } },
    { kind: 'manual', savedSecretId: 'saved-database-secret' },
  ] as const)('places a $kind Database Event Link on the subject workspace', async target => {
    const f = fixture();
    const workspace = { serverId: 'home-one', machineId: 'database-machine', workspaceId: 'database-workspace',
      rootPath: '/database-worktree' };
    const subject = { kind: 'database' as const, serverId: workspace.serverId, target: {
      ...target, accountId: 'account-one', workspace, installationId: 'database-installation', projectKey: 'database-project',
    } };
    const eventRef = { pluginId: 'happier.database', localId: 'finding-observed' };
    const prior = await f.actions.add({ workflow, project: { machineId: workspace.machineId,
      directory: workspace.rootPath, workspaceRefId: workspace.workspaceId }, trigger });
    const request = { workflow, trigger: {
      kind: 'pluginEvent', enabled: true, subject, eventRef,
      sourceInstanceId: 'database-findings', sourceContractVersion: 1, sourceConfig: {}, displayLabel: 'Database findings',
      filter: null, maximumObservationAgeMs: null, observationTransport: { kind: 'checkpointedPull',
        watcherMaterializationRef: { machineId: workspace.machineId, pluginId: eventRef.pluginId, materializationId: 'findings' } },
    } } satisfies Parameters<typeof f.actions.add>[0];
    const saved = await f.actions.add(request);
    expect(saved.set.automationId).toBe(prior.set.automationId);
    expect(f.rows.get(prior.set.automationId)?.assignments).toMatchObject([{ machineId: workspace.machineId, enabled: true }]);
    expect(saved.set.project).toEqual({ machineId: workspace.machineId, directory: workspace.rootPath, workspaceRefId: workspace.workspaceId });
    expect(f.rows.get(saved.set.automationId)).toMatchObject({
      scopeSessionId: null, assignments: [{ machineId: workspace.machineId, enabled: true }],
      triggers: [{ id: prior.triggerId }, { id: saved.triggerId, eventRef }],
    });
    const incompatible = { ...request, trigger: { ...request.trigger, subject: { ...subject, target: {
      ...subject.target, workspace: { ...workspace, machineId: 'other-database-machine' },
    } } } };
    expect(await f.executor(f.actions).execute('workflow.trigger.add', incompatible,
      { surface: 'ui', authority: 'present_user' })).toMatchObject({ ok: false, errorCode: 'invalid_input',
        details: { code: 'workflow_trigger_placement_mismatch' } });
    expect(f.rows.size).toBe(1);
    expect(f.rows.get(prior.set.automationId)?.triggers).toHaveLength(2);
  });
});

it('lets a trigger run elsewhere once the triggers that held the other place are gone', async () => {
  const f = fixture();
  const prior = await f.actions.add({ workflow, project, trigger: { kind: 'action', phase: 'before', mode: 'wait',
    actionIds: ['session.title.set'], enabled: true } });
  const beforeProfile = { kind: 'action' as const, phase: 'before' as const, mode: 'wait' as const, enabled: true,
    actionIds: ['session.title.set'], subject: { kind: 'approvalProfile' as const, serverId: 'home', profileId: 'profile' } };
  await expect(f.actions.add({ workflow, trigger: beforeProfile }))
    .rejects.toMatchObject({ details: { code: 'workflow_trigger_placement_mismatch' } });
  await f.actions.remove({ automationId: prior.set.automationId, triggerId: prior.triggerId! });
  const linked = await f.actions.add({ workflow, trigger: beforeProfile });
  // The emptied set takes the new place; a second, hidden set would not show in the Workflow.
  expect(f.rows.size).toBe(1);
  expect(f.rows.get(linked.set.automationId)).toMatchObject({ assignments: [], triggers: [{ id: linked.triggerId }] });
  expect(linked.set.project).toBeUndefined();
  expect(linked.set.context?.workspace).toBeUndefined();
});

describe('inline Event reference authoring', () => {
  const event = { pluginId: 'com.acme.events', localId: 'pull-request' };
  const eventTrigger = { kind: 'pluginEvent' as const, enabled: true, eventRef: event,
    sourceInstanceId: 'pull-requests', sourceContractVersion: 1, sourceConfig: {}, displayLabel: 'Pull requests',
    filter: null, maximumObservationAgeMs: null, observationTransport: { kind: 'checkpointedPull' as const,
      watcherMaterializationRef: { machineId: project.machineId, pluginId: event.pluginId, materializationId: 'events' } } };
  const payloadSchema = { type: 'object', properties: { number: { type: 'number' },
    repository: { type: 'object' }, labels: { type: 'array', items: { type: 'string' } } } } as const;
  const target = (path: string[], referencedEvent = event) => ({ kind: 'inline' as const,
    definition: WorkflowDefinitionV1Schema.parse({ ...definition, blocks: [{ ...definition.blocks[0],
      input: [{ kind: 'trigger_event', event: referencedEvent, path }] }] }) });
  function inlineFixture(unavailable = false) {
    const f = fixture();
    let declarationReads = 0;
    const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
      readTriggerEventDeclarations: async () => { declarationReads += 1;
        return { triggerEvents: [{ event, payloadSchema: unavailable ? null : payloadSchema }] }; },
    } });
    return { ...f, actions, declarationReads: () => declarationReads };
  }

  it.each(['repository', 'labels'])('refuses an inline %s path before add or update persistence', async path => {
    const f = inlineFixture();
    await expect(f.actions.add({ project, target: target([path]), trigger: eventTrigger }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    expect(f.rows.size).toBe(0);
    expect(f.declarationReads()).toBe(1);
    const saved = await f.actions.add({ project, target: target(['number']), trigger: eventTrigger });
    expect(f.declarationReads()).toBe(2);
    const before = f.rows.get(saved.set.automationId)!;
    // The authenticated detail boundary carries the current declaration for a retained Event.
    f.rows.set(before.id, { ...before, triggers: before.triggers.map(trigger => ({ ...trigger, payloadSchema })) });
    await expect(f.actions.update({ automationId: before.id, expectedRevision: before.templateVersion,
      patch: { target: target([path]) } })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(f.rows.get(before.id)?.templateVersion).toBe(before.templateVersion);
    expect(f.declarationReads()).toBe(2);
    await f.actions.update({ automationId: before.id, expectedRevision: before.templateVersion,
      patch: { target: target(['number']) } });
    expect(f.rows.get(before.id)?.templateVersion).toBe(before.templateVersion + 1);
    expect(f.declarationReads()).toBe(2);
  });

  it('validates retained inline inputs on trigger-only update against the declaration already read', async () => {
    const f = inlineFixture(true);
    const saved = await f.actions.add({ project, target: target(['repository']), trigger: eventTrigger });
    const before = f.rows.get(saved.set.automationId)!;
    f.rows.set(before.id, { ...before, triggers: before.triggers.map(trigger => ({ ...trigger, payloadSchema })) });
    await expect(f.actions.update({ automationId: before.id, expectedRevision: before.templateVersion,
      patch: { enabled: false } }, { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    expect(f.rows.get(before.id)?.templateVersion).toBe(before.templateVersion);
    expect(f.declarationReads()).toBe(1);
  });

  it.each(['different', 'unavailable'] as const)('keeps an inline reference to a %s Event nonblocking', async state => {
    const f = inlineFixture(state === 'unavailable');
    const authored = target(['repository'], state === 'different' ? { ...event, localId: 'another-event' } : event);
    const saved = await f.actions.add({ project, target: authored, trigger: eventTrigger });
    expect(f.rows.get(saved.set.automationId)?.executionRecipe).toMatchObject({ workflow: { t: 'plain', v: {
      inlineDefinition: authored.definition,
    } } });
    await f.actions.update({ automationId: saved.set.automationId, expectedRevision: saved.set.revision,
      patch: { target: authored } });
    expect(f.rows.get(saved.set.automationId)?.templateVersion).toBe(saved.set.revision + 1);
  });
});

describe('a trigger strangers can write to', () => {
  const event = { pluginId: 'com.acme.events', localId: 'visitor-error' };
  const visitors = { kind: 'pluginEvent' as const, enabled: true, eventRef: event,
    sourceInstanceId: 'visitor-errors', sourceContractVersion: 1, sourceConfig: {}, displayLabel: 'Visitor errors',
    filter: null, maximumObservationAgeMs: null, observationTransport: { kind: 'checkpointedPull' as const,
      watcherMaterializationRef: { machineId: project.machineId, pluginId: event.pluginId, materializationId: 'events' } } };
  const choiceMissing = { code: 'invalid_input', details: { code: 'trigger_stranger_choice_required' } };
  function strangerFixture(strangersCanWrite: boolean) {
    const f = fixture();
    const reads: unknown[] = [];
    const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
      readTriggerEventDeclarations: async input => { reads.push(input);
        return { triggerEvents: [{ event, payloadSchema: null, ...(strangersCanWrite ? { strangersCanWrite: true as const } : {}) }] }; },
    } });
    return { ...f, actions, reads };
  }

  it('saves only once somebody chose how its Runs act, and asks nothing again', async () => {
    const f = strangerFixture(true);
    await expect(f.actions.add({ workflow, project, trigger: visitors })).rejects.toMatchObject(choiceMissing);
    expect(f.rows.size).toBe(0);
    for (const defaultApprovalProfileId of [null, 'builtin:external_restricted'] as const) {
      const saved = await f.actions.add({ workflow, project, trigger: { ...visitors, defaultApprovalProfileId } });
      const row = f.rows.get(saved.set.automationId)!;
      const triggerId = row.triggers.at(-1)!.id;
      await f.actions.update({ automationId: row.id, expectedRevision: row.templateVersion, triggerId, patch: { enabled: false } });
      const current = f.rows.get(row.id)!;
      const { enabled: _enabled, ...unanswered } = visitors;
      await expect(f.actions.update({ automationId: row.id, expectedRevision: current.templateVersion, triggerId,
        patch: { trigger: unanswered } })).rejects.toMatchObject(choiceMissing);
    }
    expect(f.reads).toHaveLength(3);
  });

  it.each(['workflow.trigger.add', 'workflow.trigger.update'] as const)(
    'lets an Agent choose with %s that its Runs ask, and holds "runs by itself" for the person', async actionId => {
      const f = strangerFixture(true);
      const asks = { ...visitors, defaultApprovalProfileId: 'builtin:external_restricted' as const };
      const byItself = { ...visitors, defaultApprovalProfileId: null };
      const saved = await f.actions.add({ workflow, project, trigger: asks });
      const owner = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
        readTriggerEventDeclarations: async () => ({ triggerEvents: [{ event, payloadSchema: null, strangersCanWrite: true as const }] }) } });
      const held: unknown[] = [];
      const executor = f.executor(owner, { approvalsCreate: async ({ request }) => { held.push(request); return { artifactId: 'request' }; },
        isApprovalExecutionOriginCurrent: async () => true });
      const context = { surface: 'mcp' as const, authority: 'account_automation' as const, serverId: 'home', runtimeAccountId: 'owner',
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { [actionId]: ['mcp'] } }),
        interactivePresentation: 'unavailable' as const };
      const input = ({ enabled, ...chosen }: typeof asks | typeof byItself) => actionId === 'workflow.trigger.add'
        ? { workflow, project, trigger: { enabled, ...chosen } }
        : { automationId: saved.set.automationId, triggerId: saved.triggerId!, expectedRevision: f.rows.get(saved.set.automationId)!.templateVersion,
          patch: { trigger: chosen } };
      const before = JSON.stringify([...f.rows]);
      expect(await executor.execute(actionId, input(byItself), context))
        .toMatchObject({ ok: true, result: { kind: 'approval_request_created', actionId } });
      expect(held).toMatchObject([{ deciderRequirement: 'person', status: 'open' }]);
      expect(getActionSpec(actionId).approvalPresentation?.summary?.(input(byItself))).toContain('runs by itself');
      expect(JSON.stringify([...f.rows])).toBe(before);
      expect(await executor.execute(actionId, input(asks), context)).toMatchObject({ ok: true, result: { set: expect.anything() } });
      expect(held).toHaveLength(1);
    });

  it('asks nothing for a source only the own people and tools write to', async () => {
    const f = strangerFixture(false);
    await f.actions.add({ workflow, project, trigger: visitors });
    expect(f.rows.size).toBe(1);
  });
});

describe('trigger source display provenance', () => {
  it.each(['before', 'after'] as const)('declares the safe %s Action payload for intended trigger membership', async phase => {
    const f = fixture();
    const declarations = await f.actions.readWorkflowTriggerEvents({ workflow,
      intendedTriggers: [{ kind: 'action', phase, actionIds: ['scm.commit.create'] }] });
    expect(declarations).toEqual([{ event: { kind: 'action', phase }, payloadSchema: expect.objectContaining({
      properties: expect.objectContaining({ actionId: expect.any(Object), requestId: expect.any(Object) }),
    }) }]);
    expect(declarations[0]?.payloadSchema?.properties).not.toHaveProperty('input');
  });
  it('reads declared Event schemas from stored identity or intended current source without trusting authored schemas', async () => {
    const f = fixture();
    const saved = await f.actions.add({ workflow, project, trigger: deploymentEventTrigger });
    const payloadSchema = { type: 'object', properties: { title: { type: 'string' } } } as const;
    const row = f.rows.get(saved.set.automationId)!;
    f.rows.set(row.id, { ...row, triggers: row.triggers.map(trigger => ({ ...trigger, payloadSchema })) });
    const pending = { kind: 'pluginEvent' as const,
      eventRef: { ...deploymentEventTrigger.eventRef, localId: 'pending-event' },
      observationTransport: deploymentEventTrigger.observationTransport };
    const pendingReads: unknown[] = [];
    let savedReadAvailable = true;
    const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
      listDetails: async input => {
        if (!savedReadAvailable) throw new Error('The first save has no stored workflow trigger set');
        return f.deps.automations.listDetails(input);
      },
      readTriggerEventDeclarations: async input => { pendingReads.push(input);
        return { triggerEvents: [{ event: pending.eventRef, payloadSchema }] }; } } });
    expect(await actions.readWorkflowTriggerEvents({ workflow })).toEqual([{ event: deploymentEventTrigger.eventRef, payloadSchema }]);
    expect(await actions.readWorkflowTriggerEvents({ workflow, intendedTriggers: [] })).toEqual([]);
    expect(await actions.readWorkflowTriggerEvents({ workflow, intendedTriggers: [{ kind: 'pluginEvent',
      automationId: row.id, triggerId: row.triggers[0]!.id, eventRef: pending.eventRef }, pending] }))
      .toEqual([{ event: deploymentEventTrigger.eventRef, payloadSchema }, { event: pending.eventRef, payloadSchema }]);
    expect(pendingReads).toEqual([{ triggerEventDeclarations: [pending] }]);
    savedReadAvailable = false;
    expect(await actions.readWorkflowTriggerEvents({ workflow, intendedTriggers: [pending] }))
      .toEqual([{ event: pending.eventRef, payloadSchema }]);
  });

  it('reads saved Environment probe sources while skipping transition listeners in one definition census', async () => {
    const f = fixture();
    let censusReads = 0;
    const host = createAccountWorkflowTriggerActions({ automations: { ...f.deps.automations,
      listDetails: async request => { censusReads++; return f.deps.automations.listDetails(request); } },
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID() });
    for (const environmentId of ['production', 'preview']) await host.add({ target: { kind: 'inline', definition }, project,
      trigger: { kind: 'pluginEvent', enabled: true,
        eventRef: { pluginId: 'happier.machine.services', localId: 'health-check-failed' },
        sourceInstanceId: `health:${environmentId}`, sourceContractVersion: 1,
        sourceConfig: { v: 1, subject: { kind: 'environment', environmentId }, checks: [{ checkId: 'http',
          kind: { pluginId: 'happier.machine.services', localId: 'http' }, binding: { kind: 'healthCheck' },
          config: { endpoint: 'https://app.test', expectStatus: 200 }, periodMs: 60000, consecutiveFailuresBeforeAlerting: 1 }] },
        displayLabel: environmentId, filter: null, maximumObservationAgeMs: null,
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
          machineId: 'observer', pluginId: 'happier.machine.services', materializationId: 'services' } } } });
    await host.add({ target: { kind: 'inline', definition }, project,
      trigger: { kind: 'pluginEvent', enabled: true,
        eventRef: { pluginId: 'happier.machine.services', localId: 'health-check-failed' },
        sourceInstanceId: 'health-saved:account', sourceContractVersion: 1,
        sourceConfig: { v: 1, serverId: 'home', observingSince: 0 }, displayLabel: 'Saved transitions',
        filter: null, maximumObservationAgeMs: null,
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
          machineId: 'observer', pluginId: 'happier.machine.services', materializationId: 'services' } } } });
    expect([...f.rows.values()].flatMap(row => row.triggers).map(item => item.kind === 'pluginEvent' ? item.eventRef.localId : null))
      .toEqual(['health-check-failed', 'health-check-failed', 'health-check-failed']);
    censusReads = 0;
    const result = await host.list(WorkflowTriggerListRequestV1Schema.parse({
      healthSource: { sourceInstanceIds: ['health:production', 'health:preview', 'health-saved:account'] } }));
    expect(result).toMatchObject({ healthSources: [
      { sourceInstanceId: 'health:production', source: { subject: { environmentId: 'production' } } },
      { sourceInstanceId: 'health:preview', source: { subject: { environmentId: 'preview' } } },
    ] });
    expect(censusReads).toBe(1);
  });
  it.each(['ui', 'mcp'] as const)('clears the Goal and detaches only Keep going through the %s Action', async surface => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const caller = { surface, authority: 'present_user' } as const;
    const keepGoing = await actions.add({ lifetimeSession: { sessionId: 'session-one' },
      target: { kind: 'workflow', ref: 'builtin:keep-going' },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, caller);
    const other = await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: workflow },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, caller);
    let goalPresent = true;
    const boundary = f.executor(actions, {
      sessionGoalClear: async () => { goalPresent = false; return { ok: true }; } });
    const cleared = await boundary.execute('session.goal.clear', { sessionId: 'session-one' }, caller);
    expect(cleared, JSON.stringify(cleared)).toMatchObject({ ok: true });
    expect(goalPresent).toBe(false);
    expect((await actions.list({ lifetimeSession: { sessionId: 'session-one' } }, caller)).sets
      .flatMap(set => set.triggers).some(trigger => trigger.id === keepGoing.triggerId)).toBe(false);
    expect((await actions.list({ lifetimeSession: { sessionId: 'session-one' } }, caller)).sets
      .flatMap(set => set.triggers).some(trigger => trigger.id === other.triggerId)).toBe(true);
  });
  it('retires only the selected Session Keep going through its trigger owner and preserves a refused detach', async () => {
    const f = fixture();
    let refuseDetach = false;
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      automations: { ...f.deps.automations, reconcile: async (...args) => {
        if (refuseDetach) throw Object.assign(new Error('write_conflict'), { code: 'currentness_conflict' });
        return f.deps.automations.reconcile(...args);
      } } });
    const caller = { surface: 'cli', authority: 'account_automation', actionCaller: { kind: 'host' } } as const;
    const attach = (sessionId: string, ref: string) => actions.add({ lifetimeSession: { sessionId: sessionId },
      target: { kind: 'workflow', ref },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: sessionId },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, caller);
    const opening = await attach('session-one', 'builtin:keep-going');
    const sibling = await attach('session-two', 'builtin:keep-going');
    const otherHabit = await attach('session-one', workflow);
    refuseDetach = true;
    await expect(actions.removeSessionKeepGoingTriggers({ sessionId: 'session-one' }, caller))
      .rejects.toMatchObject({ code: 'currentness_conflict' });
    expect(f.rows.get(opening.set.automationId)?.triggers).toHaveLength(1);
    refuseDetach = false;
    await actions.removeSessionKeepGoingTriggers({ sessionId: 'session-one' }, caller);
    await actions.removeSessionKeepGoingTriggers({ sessionId: 'session-one' }, caller);
    expect(f.rows.get(opening.set.automationId)?.triggers).toHaveLength(0);
    expect(f.rows.get(sibling.set.automationId)?.triggers).toHaveLength(1);
    expect(f.rows.get(otherHabit.set.automationId)?.triggers).toHaveLength(1);
  });

  it('refuses Cloud terms asserted by an unattended Workflow caller', async () => {
    const f = fixture();
    const saved = await f.actions.add({ target: { kind: 'workflow', ref: workflow }, project,
      trigger: { ...trigger, enabled: false } });
    const before = f.rows.get(saved.set.automationId)!;
    const update = { automationId: before.id, expectedRevision: before.templateVersion,
      patch: { enabled: true }, termsAcceptance: { version: HAPPIER_CLOUD_TERMS_VERSION },
    };
    await expect(f.actions.update(update, { surface: 'mcp', authority: 'account_automation', actionCaller: { kind: 'host' } }))
      .rejects.toMatchObject({ code: 'present_user_required' });
    expect(f.rows.get(before.id)?.templateVersion).toBe(before.templateVersion);
    await expect(f.actions.update(update, { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } }))
      .resolves.toMatchObject({ set: { automationId: before.id } });
  });
  it('clears the Goal and its Keep going while pull request links never answer, and leaves another Session alone', async () => {
    const f = fixture();
    const resolveSession = async () => ({ project, nativeGoalOwner: false });
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveSession });
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const attach = (sessionId: string) => actions.add({ lifetimeSession: { sessionId },
      target: { kind: 'workflow', ref: 'builtin:keep-going' },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, caller);
    const sibling = await attach('session-two');
    const own = await attach('session-one');
    const pending = new Promise<never>(() => {});
    const events: string[] = [];
    const waiting = createWorkflowTriggerActions({ ...f.deps, resolveSession,
      pullRequests: { listLinks: () => pending, attach: async () => undefined, removeTrigger: async () => undefined },
      // Each stored set is its own page: this Session's set is on the last one.
      automations: { ...f.deps.automations, listDetails: async request => {
        const rows = [...f.rows.values()]; const index = Number(request.cursor ?? 0);
        return { automations: rows.slice(index, index + 1), nextCursor: index + 1 < rows.length ? String(index + 1) : null };
      }, reconcile: async (...args) => { events.push('detach'); return await f.deps.automations.reconcile(...args); } } });
    const boundary = f.executor(waiting, { sessionGoalClear: async () => { events.push('goal'); return { ok: true }; } });
    const cleared = await Promise.race([boundary.execute('session.goal.clear', { sessionId: 'session-one' }, caller),
      new Promise(resolve => setTimeout(() => resolve('still waiting for links'), 2_000))]);
    expect(cleared, JSON.stringify(cleared)).toMatchObject({ ok: true });
    expect(events).toEqual(['goal', 'detach']);
    expect(f.rows.get(own.set.automationId)?.triggers).toHaveLength(0);
    expect(f.rows.get(sibling.set.automationId)?.triggers).toHaveLength(1);
  });
  it.each([true, false])('keeps an unreadable set apart from a Clear of its neighbour (own set unreadable: %s)', async ownUnreadable => {
    const f = fixture();
    const resolveSession = async () => ({ project, nativeGoalOwner: false });
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveSession });
    const attach = async (sessionId: string) => (await actions.add({ lifetimeSession: { sessionId },
      target: { kind: 'workflow', ref: 'builtin:keep-going' },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, caller)).set.automationId;
    const sibling = await attach('session-two');
    const own = await attach('session-one');
    const unreadable = createWorkflowTriggerActions({ ...f.deps, resolveSession, openSessionLifecycleTrigger: async (row, trigger) => {
      if (row.id === (ownUnreadable ? own : sibling)) throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
      return await f.deps.openSessionLifecycleTrigger!(row, trigger);
    } });
    let goalPresent = true;
    const boundary = f.executor(unreadable, { sessionGoalClear: async () => { goalPresent = false; return { ok: true }; } });
    const result = await boundary.execute('session.goal.clear', { sessionId: 'session-one' }, caller);
    expect(result, JSON.stringify(result)).toMatchObject({ ok: !ownUnreadable });
    expect(goalPresent).toBe(ownUnreadable);
    expect(f.rows.get(own)?.triggers).toHaveLength(ownUnreadable ? 1 : 0);
    expect(f.rows.get(sibling)?.triggers).toHaveLength(1);
  });
  it.each([
    ['an Agent that leads neither Session', { ...ownCaller.agentStartContext.caller }],
    ['an Automation Run', { kind: 'automationRun', automationId: 'automation', runId: 'run' }],
    ['a Workflow Run', { kind: 'workflowRun', runId: 'run',
      authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } }],
  ] as const satisfies readonly (readonly [string, NonNullable<ActionExecutorContext['actionCaller']>])[],
  )('clears the Goal of another Session and its Keep going for %s', async (_label, actionCaller) => {
    const f = fixture();
    const sessionRead: NonNullable<ActionExecutorDeps['sessionRead']> = async ({ sessionIds }) => createSessionMembershipReadFixture(sessionIds, []);
    const actions = createWorkflowTriggerActions({ ...f.deps, sessionRead, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const attach = async (ref: string) => (await actions.add({ lifetimeSession: { sessionId: 'other' }, target: { kind: 'workflow', ref },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'other' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, { surface: 'ui', authority: 'present_user' })).set.automationId;
    const keepGoing = await attach('builtin:keep-going');
    const own = await attach(workflow);
    let goalPresent = true;
    const boundary = f.executor(actions, { sessionRead, sessionGoalClear: async () => { goalPresent = false; return { ok: true }; } });
    const caller: ActionExecutorContext = { ...ownCaller, authority: 'account_automation', callerPermissionMode: 'default',
      ...(actionCaller.kind === 'session' ? { defaultSessionId: 'session-one' } : { surface: 'mcp', agentStartContext: undefined }),
      actionCaller, bypassApprovals: true };
    const result = await boundary.execute('session.goal.clear', { sessionId: 'other' }, caller);
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(goalPresent).toBe(false);
    expect(f.rows.get(keepGoing)?.triggers).toHaveLength(0);
    // The Session's other triggers stay out of the Agent's reach.
    expect(f.rows.get(own)?.triggers).toHaveLength(1);
    const direct = await boundary.execute(WORKFLOW_TRIGGER_REMOVE_ACTION_ID,
      { automationId: own, triggerId: f.rows.get(own)!.triggers[0]!.id }, caller);
    expect(direct, JSON.stringify(direct)).toMatchObject({ ok: false });
    expect(f.rows.get(own)?.triggers).toHaveLength(1);
  });
  it('reports a refused Keep going detach after clearing the Goal and permits an explicit retry', async () => {
    const f = fixture();
    let refuseDetach = false;
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      automations: { ...f.deps.automations, reconcile: async (...args) => {
        if (refuseDetach) throw Object.assign(new Error('write_conflict'), { code: 'currentness_conflict' });
        return f.deps.automations.reconcile(...args);
      } } });
    const caller = { surface: 'mcp', authority: 'present_user' } as const;
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' },
      target: { kind: 'workflow', ref: 'builtin:keep-going' },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, caller);
    let goalPresent = true;
    const boundary = f.executor(actions, {
      sessionGoalClear: async () => { goalPresent = false; return { ok: true }; } });
    refuseDetach = true;
    const refused = await boundary.execute('session.goal.clear', { sessionId: 'session-one' }, caller);
    expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, errorCode: 'currentness_conflict' });
    expect(goalPresent).toBe(false);
    expect(f.rows.get(added.set.automationId)?.triggers).toHaveLength(1);
    refuseDetach = false;
    expect(await boundary.execute('session.goal.clear', { sessionId: 'session-one' }, caller)).toMatchObject({ ok: true });
    expect(f.rows.get(added.set.automationId)?.triggers).toHaveLength(0);
  });
  it('retains Keep going when the native Goal clear refuses the mutation', async () => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' },
      target: { kind: 'workflow', ref: 'builtin:keep-going' },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, caller);
    const boundary = f.executor(actions, {
      sessionGoalClear: async () => ({ ok: false, errorCode: 'session_goal_control_unsupported', error: 'session_goal_control_unsupported' }) });
    expect(await boundary.execute('session.goal.clear', { sessionId: 'session-one' }, caller))
      .toMatchObject({ ok: false, errorCode: 'session_goal_control_unsupported' });
    expect(f.rows.get(added.set.automationId)?.triggers).toHaveLength(1);
  });
  it('keeps the Goal when the Workflow owner refuses the prerequisite trigger read', async () => {
    const f = fixture();
    let goalPresent = true;
    const boundary = createActionExecutor({
      workflowAction: createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => false,
        definitions: f.definitions, triggers: f.actions,
        runs: { execute: async () => { throw new Error('Unexpected Run write'); } } }),
      sessionGoalClear: async () => { goalPresent = false; return { ok: true }; } });
    expect(await boundary.execute('session.goal.clear', { sessionId: 'session-one' }, { surface: 'ui', authority: 'present_user' }))
      .toMatchObject({ ok: false, errorCode: 'content_unavailable' });
    expect(goalPresent).toBe(true);
  });
  it('refuses compound Goal clear without a trigger owner before mutating the Goal', async () => {
    let goalPresent = true;
    const boundary = createActionExecutor({
      sessionGoalClear: async () => { goalPresent = false; return { ok: true }; } });
    expect(await boundary.execute('session.goal.clear', { sessionId: 'session-one' }, { surface: 'ui', authority: 'present_user' }))
      .toMatchObject({ ok: false, errorCode: 'unsupported_action' });
    expect(goalPresent).toBe(true);
  });
  it.each(['plain', 'e2ee'] as const)('reads a retained %s health source with its remote observer and saved configuration', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations, resolveEncryption: async () => encryption,
      randomBytes: (length: number) => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });
    const observer = { machineId: 'remote-observer', pluginId: 'happier.machine.services', materializationId: 'services' };
    const source = { v: 1, subject: { kind: 'environment', environmentId: 'production' }, checks: [{
      checkId: 'http', kind: { pluginId: 'happier.machine.services', localId: 'http' }, binding: { kind: 'healthCheck' },
      config: { endpoint: 'https://app.test', expectStatus: 200 }, periodMs: 60000, consecutiveFailuresBeforeAlerting: 1,
    }] };
    const saved = await host.add({ target: { kind: 'inline', definition }, project, trigger: {
      kind: 'pluginEvent', enabled: true, eventRef: { pluginId: 'happier.machine.services', localId: 'health-check-failed' },
      sourceInstanceId: 'production-health', sourceContractVersion: 1, sourceConfig: source,
      displayLabel: 'Production health', filter: null, maximumObservationAgeMs: null,
      observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: observer },
    } });
    const result = WorkflowTriggerListResultV1Schema.parse(await host.list({ healthSource: { sourceInstanceIds: ['production-health'] } }));
    expect(result).toMatchObject({ healthSources: [{ sourceInstanceId: 'production-health', source, observer,
      enabled: true, automationId: saved.set.automationId, triggerId: saved.triggerId, templateVersion: 1 }] });
    expect((await host.list({ healthSource: { sourceInstanceIds: ['missing'] } }))).toMatchObject({ healthSources: [] });
    const read = createAccountHealthCheckSourceReaderV1({ automations: f.deps.automations,
      resolveEncryption: async () => encryption });
    expect(await read('production-health')).toEqual(result.healthSources![0]);
    let witnessReads = 0;
    const changed: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'e2ee', version: 2, contentKeyFingerprint: 'changed' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(8) } }) }
      : { kind: 'available', witness: { mode: 'plain', version: 2, contentKeyFingerprint: null } };
    const changing = createAccountHealthCheckSourceReaderV1({ automations: f.deps.automations,
      resolveEncryption: async () => ++witnessReads === 1 ? encryption : changed });
    await expect(changing('production-health')).rejects.toMatchObject({ code: 'content_unavailable' });
  });

  it('lists every exact Environment check owner even when retained sources share a source instance', async () => {
    const f = fixture();
    const host = createAccountWorkflowTriggerActions({
      automations: { ...f.deps.automations, listDetails: async input => ({
        automations: [...f.rows.values()].filter(row => {
          const selection = input.healthCheckSources;
          const environmentId = selection && 'environmentId' in selection ? selection.environmentId : undefined;
          return environmentId === undefined || row.observationOnly?.deploymentEnvironment?.environmentId === environmentId;
        }), nextCursor: null,
      }) },
      resolveEncryption: async () => ({ kind: 'available',
        witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: f.deps.newId,
    });
    const environment = { serverId: 'home', projectSourceId: 'source', environmentId: 'production' };
    const eventRef = { pluginId: 'happier.machine.services', localId: 'health-status' };
    const observer = { machineId: 'alternate', pluginId: eventRef.pluginId, materializationId: 'services' };
    for (const [i, environmentId] of ['production', 'production', 'staging'].entries()) {
      const checkId = `http-${i}`;
      await f.deps.automations.create({ automationId: `health-${i}`, name: checkId, enabled: true, assignments: [],
        observationOnly: { kind: 'observationOnly', templateVersion: 1, deploymentEnvironment: { ...environment, environmentId } },
        triggers: [{ triggerId: AutomationTriggerIdSchema.parse(`trigger-${i}`), trigger: {
          kind: 'pluginEvent', enabled: true, eventRef, sourceInstanceId: 'shared-source', sourceContractVersion: 1,
          sourceConfig: { v: 1, subject: { kind: 'environment', environmentId }, checks: [{
            checkId, kind: { pluginId: eventRef.pluginId, localId: 'http' }, binding: { kind: 'healthCheck' },
            config: { endpoint: 'https://production.example.test/health', expectStatus: 200 },
            periodMs: 60_000, consecutiveFailuresBeforeAlerting: 1,
          }] },
          displayLabel: checkId, filter: null, maximumObservationAgeMs: null,
          observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: observer },
        } }],
      });
    }
    const result = await f.executor(host).execute('workflow.trigger.list', { healthSource: { environmentId: 'production' } }, ownCaller);
    expect(result).toMatchObject({ ok: true, result: { sets: [], healthSources: [
      { sourceInstanceId: 'shared-source', automationId: 'health-0', triggerId: 'trigger-0', enabled: true,
        observer, source: { checks: [{ checkId: 'http-0' }] } },
      { sourceInstanceId: 'shared-source', automationId: 'health-1', triggerId: 'trigger-1', enabled: true,
        observer, source: { checks: [{ checkId: 'http-1' }] } },
    ] } });

    // The removal Action pauses a one-check set using this exact update.
    await expect(host.update({ automationId: 'health-0', expectedRevision: 1, patch: { enabled: false } }))
      .resolves.toMatchObject({ set: { automationId: 'health-0', enabled: false } });
    const listed = await host.list({ healthSource: { environmentId: 'production' } });
    expect(listed.healthSources).toEqual([
      expect.objectContaining({ automationId: 'health-0', enabled: false, templateVersion: 2 }),
      expect.objectContaining({ automationId: 'health-1', enabled: true }),
    ]);
    const exactSource = await host.list({ healthSource: { sourceInstanceIds: ['shared-source'] } });
    expect(exactSource.healthSources).toEqual([expect.objectContaining({ automationId: 'health-1', enabled: true, templateVersion: 1 })]);
  });

  it('answers an Environment with the checks its Home runs, beside the sources a computer runs', async () => {
    const f = fixture();
    const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations,
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow, newId: () => crypto.randomUUID() });
    const { set } = await host.add({ target: { kind: 'inline', definition }, project, trigger });
    const row = f.rows.get(set.automationId)!;
    const production = { kind: 'environment', environmentId: 'production' } as const;
    const homeCheck = (id: string, subject: object | undefined, state: object = {}) => ({
      kind: 'pluginEvent', id, revision: 0, enabled: true, createdAt: 1, updatedAt: 9,
      eventRef: HOME_MONITOR_EVENT_REFS_V1.monitor, sourceSelectorId: crypto.randomUUID(),
      sourceContractVersion: 1, observation: { kind: 'checkpointedPull', watcher: null }, sourceStatus: null, sourceCatalogStatus: null,
      triggerDefinitionEnvelope: JSON.stringify({ v: 1, ...(subject && { subject }), consecutiveFailures: 0, ...state, definition: { kind: 'http',
        target: { endpoint: 'https://production.example/health', expectStatus: 200 }, intervalSeconds: 300,
        timeoutMs: 1000, consecutiveFailuresBeforeAlerting: 1 } }),
    });
    f.rows.set(row.id, AutomationDefinitionDetailSchema.parse({ ...row, triggers: [
      homeCheck('up', production, { previousStatus: 'up' }), homeCheck('new', production),
      homeCheck('waiting', production, { previousStatus: 'up', pending: { dueMs: 5, status: 'down' } }),
      homeCheck('other', { kind: 'environment', environmentId: 'staging' }), homeCheck('alone', undefined),
    ] }));
    const saved = (triggerId: string, result?: object) => ({ automationId: row.id, triggerId, enabled: true, ...(result && { result }),
      source: { v: 1, subject: production, checks: [expect.objectContaining({ checkId: triggerId, periodMs: 300_000,
        config: { endpoint: 'https://production.example/health', expectStatus: 200 } })] } });
    const expected = [saved('up', { status: 'up', observedAt: 9 }), saved('new'), saved('waiting', { status: 'down', observedAt: 9 })];
    for (const healthSource of [{ environmentId: 'production' }, { sourceInstanceIds: [createHealthCheckSourceInstanceIdV1(production)] }]) {
      const result = WorkflowTriggerListResultV1Schema.parse(await host.list({ healthSource }));
      // Consumers that need a computer's source never meet a check without one.
      expect(result.healthSources).toEqual([]);
      expect(result.homeHealthChecks).toEqual(expected);
    }
  });

  it.each(['plain', 'e2ee'] as const)('projects each retained %s receipt Event subject without creating an Environment lifecycle binding', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations, resolveEncryption: async () => encryption,
      randomBytes: (length: number) => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });
    for (const environmentId of ['production', 'staging']) {
      await host.add({ target: { kind: 'inline', definition }, project, trigger: {
        kind: 'pluginEvent', enabled: true, eventRef: { pluginId: 'happier.machine.services', localId: 'deployment-failed' },
        sourceInstanceId: `receipt-${environmentId}`, sourceContractVersion: 1,
        sourceConfig: { v: 1, serverId: 'home', environmentId, observingSince: 1 },
        displayLabel: environmentId, filter: null, maximumObservationAgeMs: null,
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
          machineId: 'observer', pluginId: 'happier.machine.services', materializationId: 'services' } },
      } });
    }
    await host.add({ target: { kind: 'inline', definition }, project, trigger: {
      kind: 'pluginEvent', enabled: true, eventRef: { pluginId: 'happier.machine.services', localId: 'health-check-failed' },
      sourceInstanceId: 'production-health', sourceContractVersion: 1,
      sourceConfig: { v: 1, subject: { kind: 'environment', environmentId: 'production' }, checks: [{
        checkId: 'http', kind: { pluginId: 'happier.machine.services', localId: 'http' }, binding: { kind: 'healthCheck' },
        config: { url: 'https://app.test' }, periodMs: 60000, consecutiveFailuresBeforeAlerting: 1,
      }] }, displayLabel: 'Production health', filter: null, maximumObservationAgeMs: null,
      observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
        machineId: 'observer', pluginId: 'happier.machine.services', materializationId: 'services' } },
    } });
    const result = WorkflowTriggerListResultV1Schema.parse(await host.list({ scope: 'account_inline' }));
    expect(result.sets.map(set => set.triggers[0])).toEqual([
      expect.objectContaining({ subject: { kind: 'environment', environmentId: 'production' } }),
      expect.objectContaining({ subject: { kind: 'environment', environmentId: 'staging' } }),
      expect.objectContaining({ subject: { kind: 'environment', environmentId: 'production' } }),
    ]);
    for (const row of f.rows.values()) {
      expect(row.executionRecipe).not.toHaveProperty('deploymentEnvironment');
      expect(row.triggers[0]).not.toHaveProperty('subject');
    }
    const first = [...f.rows.values()][0]!;
    f.rows.set(first.id, { ...first, triggers: first.triggers.map(item => item.kind === 'pluginEvent'
      ? { ...item, triggerDefinitionEnvelope: 'unreadable' } : item) });
    const unreadable = await host.list({ scope: 'account_inline' });
    expect(unreadable.sets).toHaveLength(3);
    expect(unreadable.sets[0]!.triggers[0]).not.toHaveProperty('subject');
    await host.remove({ automationId: first.id });
    expect(f.rows.has(first.id)).toBe(false);
  });

  it.each(['input', 'literal'] as const)('reads missed schedules for backup targets bound from saved %s loop items', async kind => {
    const target = { serverId: 'home', environmentId: 'env', machineId: project.machineId,
      installationId: 'installation', targetLinkId: 'runtime', deploymentId: 'deployment', configRevision: 1 };
    const targets = [{ ...target, expectedRevision: 4 }, { ...target, deploymentId: 'second', expectedRevision: 4 }];
    const loop = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {},
      inputs: [{ name: 'targets', valueType: 'json', required: true }], blocks: [{ kind: 'loop', id: 'eachBackup',
        repetition: { kind: 'items', items: kind === 'input' ? { kind: 'input', name: 'targets' }
          : { kind: 'literal', value: targets }, execution: 'sequential', failurePolicy: 'fail_stop' },
        body: [{ kind: 'action', id: 'backup', actionId: 'deployments.backups.run',
          input: Object.fromEntries(Object.keys(targets[0]!).map(key => [key, { kind: 'item', field: 'value', path: [key] }])) }] }] });
    const f = fixture(loop);
    const saved = await f.actions.add({ workflow, project, inputs: { targets }, trigger });
    const executor = f.executor(f.actions);
    expect(await executor.execute('workflow.trigger.list', { backupFreshness: { automationId: saved.set.automationId } }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: saved.set.automationId }],
        backupEnvironments: [{ serverId: 'home', environmentId: 'env' }] } });
    for (const deploymentId of ['deployment', 'second']) {
      expect(await executor.execute('workflow.trigger.list', { deploymentBackup: { ...target, deploymentId } }, ownCaller))
        .toMatchObject({ ok: true, result: { sets: [{ automationId: saved.set.automationId }] } });
    }
  });
  it('reads missed schedules for saved and inline backups by the actual bound backup Action target', async () => {
    const nightly = capturedBackup();
    const f = fixture(nightly);
    const target = { serverId: 'home', environmentId: 'env', machineId: project.machineId,
      installationId: 'installation', targetLinkId: 'runtime', deploymentId: 'deployment', configRevision: 1 };
    const inputs = { backupTarget: { ...target, expectedRevision: 4 } };
    const saved = await f.actions.add({ workflow, project, inputs, trigger });
    const inline = await f.actions.add({ target: { kind: 'inline', definition: nightly }, project,
      inputs: { ...inputs, backupTarget: { ...inputs.backupTarget, deploymentId: 'other' } }, trigger });
    await f.actions.add({ target: { kind: 'inline', definition: { ...definition,
      inputs: nightly.inputs } }, project, inputs, trigger });
    const executor = f.executor(f.actions);
    expect(await executor.execute('workflow.trigger.list', { deploymentBackup: target }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: saved.set.automationId }] } });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackup: { ...target, deploymentId: 'other' } }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: inline.set.automationId }] } });
    for (const key of ['environmentId', 'machineId', 'installationId', 'targetLinkId', 'deploymentId', 'configRevision'] as const) {
      expect(await executor.execute('workflow.trigger.list', { deploymentBackup: { ...target,
        [key]: key === 'configRevision' ? 2 : 'unrelated' } }, ownCaller))
        .toMatchObject({ ok: true, result: { sets: [] } });
    }
    const nested = await f.actions.add({ target: { kind: 'inline', definition: { version: 1,
      defaults: {}, inputs: nightly.inputs, blocks: [{ kind: 'workflow', id: 'savedBackup', workflowRef: workflow,
        input: Object.fromEntries(nightly.inputs.map(field => [field.name, { kind: 'input' as const, name: field.name }])) }] } },
      project, inputs: { ...inputs, backupTarget: { ...inputs.backupTarget, deploymentId: 'nested' } }, trigger });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackup: { ...target, deploymentId: 'nested' } }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: nested.set.automationId }] } });
    const row = f.rows.get(saved.set.automationId)!;
    f.rows.set(row.id, { ...row, scheduleOccurrences: undefined });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackup: target }, ownCaller))
      .toMatchObject({ ok: false, errorCode: 'source_unavailable' });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackup: { ...target, deploymentId: 'other' } }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: inline.set.automationId }] } });
  });

  it('finds a Nightly Automation before a Target exists, also while its trigger is off', async () => {
    const nightly = createNightlyBackupsWorkflowV1();
    const f = fixture(nightly);
    const backupEnvironment = { serverId: 'home', environmentId: 'environment' };
    const saved = await f.actions.add({ workflow, project, trigger,
      inputs: { backupEnvironment, verificationLevel: 'manifestReadBack' } });
    const executor = f.executor(f.actions);
    const listed = await executor.execute('workflow.trigger.list', { deploymentBackupEnvironment: backupEnvironment }, ownCaller);
    expect(listed, JSON.stringify(listed)).toMatchObject({ ok: true, result: { sets: [{ automationId: saved.set.automationId }] } });
    const row = f.rows.get(saved.set.automationId)!;
    expect(row.scheduleOccurrences).toEqual([]);
    f.rows.set(row.id, { ...row, scheduleOccurrences: undefined,
      triggers: row.triggers.map(item => ({ ...item, enabled: false })) });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackupEnvironment: backupEnvironment }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: row.id, triggers: [{ enabled: false }] }] } });
    // One that is off and can't be read hides nothing else.
    const { executionRecipe: _recipe, ...unreadable } = row;
    f.rows.set('unreadable', { ...unreadable, id: 'unreadable', enabled: false });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackupEnvironment: backupEnvironment }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: row.id }] } });
    f.rows.delete('unreadable');
    f.rows.set(row.id, { ...row, scheduleOccurrences: undefined });
    expect(await executor.execute('workflow.trigger.list', { scope: 'account_all' }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: row.id }] } });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackupEnvironment: {
      ...backupEnvironment, environmentId: 'unrelated' } }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [] } });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackupEnvironment: backupEnvironment }, ownCaller))
      .toMatchObject({ ok: false, errorCode: 'source_unavailable' });
  });

  it('finds backup Automations for an Environment across captures, and one that is off and unreadable hides nothing', async () => {
    const nightly = capturedBackup();
    const f = fixture(nightly);
    const target = { serverId: 'home', environmentId: 'env', machineId: project.machineId,
      installationId: 'installation', targetLinkId: 'runtime', deploymentId: 'previous-capture', configRevision: 1, expectedRevision: 4 };
    const inputs = { backupTarget: target };
    const active = await f.actions.add({ workflow, project, inputs, trigger });
    const pausedDefinition = await f.actions.add({ target: { kind: 'inline', definition: nightly }, project, inputs, trigger });
    const pausedTrigger = await f.actions.add({ target: { kind: 'inline', definition: nightly }, project, inputs, trigger });
    const pausedRow = f.rows.get(pausedDefinition.set.automationId)!;
    const { executionRecipe: _pausedRecipe, ...pausedWithoutSource } = pausedRow;
    f.rows.set(pausedRow.id, { ...pausedWithoutSource, enabled: false });
    const triggerRow = f.rows.get(pausedTrigger.set.automationId)!;
    f.rows.set(triggerRow.id, { ...triggerRow, triggers: triggerRow.triggers.map(item => ({ ...item, enabled: false })) });
    const executor = f.executor(f.actions);
    const listed = await executor.execute('workflow.trigger.list', { deploymentBackupEnvironment: {
      serverId: target.serverId, environmentId: target.environmentId } }, ownCaller);
    expect(listed, JSON.stringify(listed)).toMatchObject({ ok: true, result: { sets: [{ automationId: active.set.automationId },
      { automationId: pausedTrigger.set.automationId, triggers: [{ enabled: false }] }] } });
    expect(await executor.execute('workflow.trigger.list', { deploymentBackupEnvironment: {
      serverId: 'other-home', environmentId: target.environmentId } }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [] } });
  });

  it('opens Workflow definitions only for actual backup freshness misses', async () => {
    const backup = capturedBackup();
    const f = fixture(backup);
    const encryption = {
      kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
        material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }),
    } satisfies AdmittedAutomationAccountEncryptionV1;
    const actions = createAccountWorkflowTriggerActions({
      automations: f.deps.automations, resolveWorkflow: f.deps.resolveWorkflow,
      resolveEncryption: async () => encryption, randomBytes: length => new Uint8Array(length).fill(3),
      newId: () => crypto.randomUUID(),
    });
    const inline = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, inputs: backup.inputs,
      blocks: [{ kind: 'workflow', id: 'nestedBackup', workflowRef: workflow,
        input: { backupTarget: { kind: 'input', name: 'backupTarget' } } }] });
    const now = Date.now();
    const target = { serverId: 'home', environmentId: 'env', machineId: project.machineId,
      installationId: 'installation', targetLinkId: 'runtime', deploymentId: 'deployment', configRevision: 1 };
    const saved = [];
    for (let index = 0; index < 13; index++) {
      const { set } = await actions.add({ target: { kind: 'inline', definition: inline }, project,
        inputs: { backupTarget: { ...target, expectedRevision: 4 } }, trigger });
      const row = f.rows.get(set.automationId)!;
      const schedule = row.triggers.find(item => item.kind === 'schedule')!;
      if (schedule.kind !== 'schedule') throw new Error('Expected a saved schedule');
      const dueAt = now - 60_000;
      const past = index === 0 || index === 12;
      f.rows.set(row.id, { ...row, triggers: [{ ...schedule, nextRunAt: past ? null : now + 60_000 }],
        scheduleOccurrences: past ? [{ triggerId: schedule.id, triggerRevision: schedule.revision, scheduledFor: dueAt,
          startedAt: null, held: index === 0 }] : [] });
      saved.push({ row, schedule, dueAt });
    }
    expect(new Set(saved.map(({ row }) => row.id)).size).toBe(13);
    const executor = f.executor(actions);
    const read = (automationId: string) => executor.execute('workflow.trigger.list', { backupFreshness: { automationId } }, ownCaller);
    const before = f.definitionReads();
    const results = await Promise.all(saved.map(({ row }) => read(row.id)));
    expect(f.definitionReads() - before).toBe(1);
    for (const quiet of results.slice(0, 12)) {
      expect(quiet).toMatchObject({ ok: true, result: { sets: [], backupEnvironments: [] } });
    }
    const { row, schedule, dueAt } = saved[12]!;
    expect(results[12]).toMatchObject({ ok: true, result: {
      sets: [{ automationId: row.id, missedSchedules: [{ triggerId: schedule.id, dueAt }] }],
      backupEnvironments: [{ serverId: target.serverId, environmentId: target.environmentId }],
    } });
    const missed = f.rows.get(row.id)!;
    f.rows.set(row.id, { ...missed, scheduleOccurrences: missed.scheduleOccurrences!.map(occurrence => ({
      ...occurrence, startedAt: now,
    })) });
    expect(await read(row.id)).toMatchObject({ ok: true, result: { sets: [], backupEnvironments: [] } });
    expect(f.definitionReads() - before).toBe(1);
  });

  it('uses exact trigger occurrences for missed backups, keeping other starts and approval holds separate', async () => {
    const f = fixture();
    const added = await f.actions.add({ target: { kind: 'inline', definition }, project, trigger });
    const row = f.rows.get(added.set.automationId)!;
    const schedule = row.triggers.find(item => item.kind === 'schedule')!;
    if (schedule.kind !== 'schedule') throw new Error('Expected a saved schedule');
    const dueAt = Date.now() - 60_000;
    const executor = f.executor(f.actions);
    const read = () => executor.execute('workflow.trigger.list', { scope: 'account_inline' }, ownCaller);
    const set = (occurrences: readonly object[], changes = {}) => f.rows.set(row.id, Object.assign({}, row,
      { lastRunAt: dueAt + 1, triggers: [{ ...schedule, nextRunAt: dueAt }], scheduleOccurrences: occurrences }, changes));
    // Another trigger's newer start cannot hide this due occurrence.
    set([]);
    expect(await read()).toMatchObject({ ok: true, result: { sets: [{ missedSchedules: [{
      triggerId: schedule.id, dueAt, lastRunAt: null,
    }] }] } });
    const exactReader = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
      listDetails: async () => { throw new Error('Exact freshness must not read the Account census'); } } });
    expect(await f.executor(exactReader).execute('workflow.trigger.list', { backupFreshness: { automationId: row.id } }, ownCaller))
      .toMatchObject({ ok: true, result: { sets: [{ automationId: row.id }], backupEnvironments: [] } });
    const occurrence = { triggerId: schedule.id, triggerRevision: schedule.revision, scheduledFor: dueAt, startedAt: null, held: false };
    set([{ ...occurrence, held: true }]);
    expect(await read()).toMatchObject({ ok: true, result: { sets: [{ missedSchedules: [] }] } });
    set([{ ...occurrence, startedAt: dueAt + 2 }]);
    expect(await read()).toMatchObject({ ok: true, result: { sets: [{ missedSchedules: [] }] } });
    // A one-shot/scoped cursor may already be advanced by admission, before actual start.
    set([occurrence], { triggers: [{ ...schedule, nextRunAt: null }] });
    expect(await read()).toMatchObject({ ok: true, result: { sets: [{ missedSchedules: [{ triggerId: schedule.id, dueAt }] }] } });
    set([occurrence], { enabled: false });
    expect(await read()).toMatchObject({ ok: true, result: { sets: [{ missedSchedules: [] }] } });
    set([occurrence], { triggers: [{ ...schedule, enabled: false, nextRunAt: dueAt }] });
    expect(await read()).toMatchObject({ ok: true, result: { sets: [{ missedSchedules: [] }] } });
    // An older server has no exact fact; absence cannot become a never-started assertion.
    f.rows.set(row.id, { ...row, scheduleOccurrences: undefined, lastRunAt: null, triggers: [{ ...schedule, nextRunAt: dueAt }] });
    const incomplete = await read();
    expect(incomplete).toMatchObject({ ok: true });
    if (!incomplete.ok) throw new Error('Expected the readable incomplete Workflow');
    expect(WorkflowTriggerListResultV1Schema.parse(incomplete.result).sets[0]).not.toHaveProperty('missedSchedules');
    expect(await f.executor(exactReader).execute('workflow.trigger.list', { backupFreshness: { automationId: row.id } }, ownCaller))
      .toMatchObject({ ok: false, errorCode: 'source_unavailable' });
  });
  it('carries the Account Workflow name and ordering fact from the admitted record', async () => {
    const f = fixture();
    const added = await f.actions.add({ target: { kind: 'inline', definition }, project, trigger });
    const row = f.rows.get(added.set.automationId)!;
    f.rows.set(row.id, { ...row, name: 'Renamed review', updatedAt: 42 });
    const current = await f.actions.list({ scope: 'account_inline' });
    expect(current.sets).toMatchObject([{ automationId: row.id, name: 'Renamed review', updatedAt: 42 }]);
  });
  it('carries no name for an Account Workflow nobody named, so readers name it by what it runs', async () => {
    const f = fixture();
    const added = await f.actions.add({ target: { kind: 'inline', definition }, project, trigger });
    const current = await f.actions.list({ scope: 'account_inline' });
    expect(current.sets.map(set => set.automationId)).toEqual([added.set.automationId]);
    expect(current.sets[0]).not.toHaveProperty('name');
  });
  it('projects the current saved definition rather than the trigger author or a frozen occurrence', async () => {
    const f = fixture();
    f.saveSourceAs({ kind: 'person', accountId: 'owner' }, 100);
    const added = await f.actions.add({ workflow, project, trigger });
    expect(added.set).toMatchObject({ sourceSavedBy: { kind: 'person', accountId: 'owner' }, sourceSavedAt: 100 });
    f.saveSourceAs({ kind: 'person', accountId: 'later-editor' }, 200);
    const current = await f.actions.list({ workflow });
    expect(current.sets[0]).toMatchObject({
      sourceSavedBy: { kind: 'person', accountId: 'later-editor' }, sourceSavedAt: 200,
    });
    expect(current.sets[0]?.automationId).toBe(added.set.automationId);
    f.saveSourceAs(undefined, 300);
    const unknown = await f.actions.list({ workflow });
    expect(unknown.sets[0]).not.toHaveProperty('sourceSavedBy');
  });
});

describe('person-saved exact-input trigger consent', () => {
  it('binds a retained named target on an explicit Trigger save', async () => {
    const f = fixture();
    const saved = await f.actions.add({ workflow, project, trigger });
    const row = f.rows.get(saved.set.automationId)!;
    const recipe = row.executionRecipe;
    if (recipe?.v !== 2 || recipe.workflow.t !== 'plain') throw new Error('Expected the plain Trigger fixture');
    const { workflowTarget: _binding, ...context } = recipe.workflow.v;
    f.rows.set(row.id, { ...row, executionRecipe: { ...recipe, workflow: { t: 'plain', v: context } } });

    expect(readTriggerTargetV1(row, context)).toMatchObject({ code: 'workflow_trigger_target_save_required' });
    await f.actions.update({ automationId: row.id, triggerId: saved.triggerId, expectedRevision: row.templateVersion,
      patch: { enabled: true } });

    const updated = f.rows.get(row.id)!;
    const stored = updated.executionRecipe;
    if (stored?.v !== 2 || stored.workflow.t !== 'plain') throw new Error('Expected the saved Trigger');
    expect(readTriggerTargetV1(updated, stored.workflow.v)).toMatchObject({
      kind: 'available', target: { kind: 'workflow', ref: workflow },
      expectedOwner: { kind: 'account', accountId: 'owner' },
    });
  });

  it('keeps whose Preset was chosen, and rebinds it when a person opens and saves the Trigger', async () => {
    const f = fixture();
    const preset = { homeId: 'home-one', presetId: 'preset-one' };
    let owner: ManagedMachinePresetV1['owner'] = { kind: 'account', accountId: 'owner' };
    const actions = createWorkflowTriggerActions({ ...f.deps, readPresetOwner: async input => {
      expect(input).toEqual({ homeId: preset.homeId, presetId: expect.stringMatching(/^preset-(one|two)$/) });
      return owner;
    } });
    const person = { surface: 'ui' as const, authority: 'present_user' as const, actionCaller: { kind: 'host' as const } };
    const savedContext = (automationId: string) => {
      const recipe = f.rows.get(automationId)?.executionRecipe;
      if (recipe?.v !== 2 || recipe.workflow.t !== 'plain') throw new Error('Expected the plain Trigger fixture');
      return { recipe, context: recipe.workflow.v };
    };
    const saved = await actions.add({ workflow, project: { ...project, sessionPlacement: { kind: 'preset', ...preset } }, trigger }, person);
    const id = saved.set.automationId;
    expect(readTriggerPresetV1(savedContext(id).context, preset)).toEqual({ kind: 'available', expectedOwner: owner });
    expect(readTriggerPresetV1(savedContext(id).context, { ...preset, presetId: 'preset-other' }))
      .toEqual({ kind: 'unavailable', code: 'source_unavailable' });

    // A Trigger saved before owners were kept: the start asks for a save, and any save by a person answers it.
    const row = f.rows.get(id)!;
    const { recipe, context: { presetTarget: _presetTarget, ...unbound } } = savedContext(id);
    f.rows.set(id, { ...row, executionRecipe: { ...recipe, workflow: { t: 'plain', v: unbound } } });
    expect(readTriggerPresetV1(savedContext(id).context, preset))
      .toEqual({ kind: 'unavailable', code: 'workflow_trigger_target_save_required' });
    await actions.update({ automationId: id, triggerId: saved.triggerId, expectedRevision: row.templateVersion, patch: { enabled: true } }, person);
    expect(readTriggerPresetV1(savedContext(id).context, preset)).toEqual({ kind: 'available', expectedOwner: owner });

    // Choosing another Preset never keeps the previous one's owner, and leaving Presets drops the binding.
    owner = { kind: 'team', teamId: 'team-one' };
    await actions.update({ automationId: id, expectedRevision: f.rows.get(id)!.templateVersion,
      patch: { project: { ...project, sessionPlacement: { kind: 'preset', homeId: preset.homeId, presetId: 'preset-two' } } } }, person);
    expect(readTriggerPresetV1(savedContext(id).context, { ...preset, presetId: 'preset-two' }))
      .toEqual({ kind: 'available', expectedOwner: owner });
    await actions.update({ automationId: id, expectedRevision: f.rows.get(id)!.templateVersion, patch: { project } }, person);
    expect(savedContext(id).context).not.toHaveProperty('presetTarget');
  });

  it('saves, reopens and moves a set that runs on a cloud computer when the person has no computer of their own', async () => {
    const f = fixture();
    const preset = { kind: 'preset' as const, homeId: 'home-one', presetId: 'preset-one', projectFiles: { kind: 'none' as const } };
    const cloud = { directory: '~' as const, sessionPlacement: preset };
    const saved = await f.actions.add({ workflow, project: cloud, trigger });
    const id = saved.set.automationId;
    expect(f.rows.get(id)).toMatchObject({ enabled: true, assignments: [] });
    expect(saved.set.project).toEqual(cloud);

    // Every later save reads the place back, and keeps it when it does not name one.
    const [reopened] = (await f.actions.list({ workflow })).sets;
    expect(reopened).toMatchObject({ health: 'available', project: cloud, placements: [] });
    const renamed = await f.actions.update({ automationId: id, expectedRevision: reopened!.revision,
      patch: { display: { name: 'Nightly', description: null } } });
    expect(renamed.set.project).toEqual(cloud);
    expect(f.rows.get(id)!.assignments).toEqual([]);

    const moved = await f.actions.update({ automationId: id, expectedRevision: renamed.set.revision, patch: { project } });
    expect(moved.set.project).toEqual(project);
    expect(f.rows.get(id)!.assignments).toMatchObject([{ machineId: project.machineId, enabled: true }]);
    const back = await f.actions.update({ automationId: id, expectedRevision: moved.set.revision, patch: { project: cloud } });
    expect(back.set.project).toEqual(cloud);
    expect(f.rows.get(id)!.assignments).toEqual([]);
  });

  it('saves, reopens and moves a set that runs on a Machine Pool, which names no computer before a Run starts', async () => {
    const f = fixture();
    const pool = { directory: '~' as const, sessionPlacement: { kind: 'pool' as const, homeId: 'home-one', poolId: '8f1c2d34-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
      projectFiles: { kind: 'none' as const } } };
    const saved = await f.actions.add({ workflow, project: pool, trigger });
    const id = saved.set.automationId;
    expect(f.rows.get(id)).toMatchObject({ enabled: true, assignments: [] });
    expect(saved.set.project).toEqual(pool);
    const [reopened] = (await f.actions.list({ workflow })).sets;
    expect(reopened).toMatchObject({ health: 'available', project: pool, placements: [] });
    const moved = await f.actions.update({ automationId: id, expectedRevision: reopened!.revision, patch: { project } });
    expect(f.rows.get(id)!.assignments).toMatchObject([{ machineId: project.machineId, enabled: true }]);
    const back = await f.actions.update({ automationId: id, expectedRevision: moved.set.revision, patch: { project: pool } });
    expect(back.set.project).toEqual(pool);
    expect(f.rows.get(id)!.assignments).toEqual([]);
  });

  it('refuses a place that names neither a computer nor a cloud computer', async () => {
    const f = fixture();
    await expect(f.actions.add({ workflow, project: { directory: '~' } as never, trigger })).rejects.toThrow();
    expect(f.rows.size).toBe(0);
  });

  it('retains an inherited trigger profile through deferred review by a person with another profile', async () => {
    const f = fixture();
    let approval: ApprovalRequest | null = null;
    const settings = ActionsSettingsV1Schema.parse({ v: 1,
      actions: { 'workflow.trigger.add': { approvalRequiredSurfaces: ['cli'] } } });
    const executor = f.executor(f.actions, {
      readActionsSettings: () => settings,
      readApprovalProfile: async id => ({ profile: { v: 1, id, name: id, actions: {} }, resolution: { status: 'available', requestedId: id } }),
      approvalsCreate: async ({ request }) => { approval = request; return { artifactId: 'profile-review' }; },
      approvalsGet: async () => approval,
      approvalsUpdate: async ({ request }) => { approval = request; return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
    });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId: 'home',
      runtimeAccountId: 'owner', actionRequestId: 'trigger-profile-review', actionCaller: { kind: 'host' as const },
      approvalProfileId: 'profile:review' };
    expect(await executor.execute('workflow.trigger.add', { workflow, project, trigger }, { ...context, surface: 'cli' }))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.size).toBe(0);
    expect(await executor.execute('approval.request.decide', { artifactId: 'profile-review', decision: 'approve' },
      { ...context, actionRequestId: 'decision', approvalProfileId: 'profile:other' })).toMatchObject({ ok: true });
    const terminal = ApprovalRequestV2Schema.parse(approval);
    expect(terminal).toMatchObject({ status: 'executed', execution: { ok: true } });
    if (!terminal.execution?.ok) throw new Error('Expected the approved trigger receipt');
    const receipt = WorkflowTriggerWriteResultV1Schema.parse(terminal.execution.result);
    expect((await f.actions.list({ workflow })).sets.find(set => set.automationId === receipt.set.automationId)?.context)
      .toHaveProperty('approvalProfileId', 'profile:review');
  });
  it.each(['profile:review', null, undefined] as const)('inherits an omitted trigger profile only when creating its saved context (%s)', async approvalProfileId => {
    const f = fixture();
    const input = WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger });
    const saved = await f.actions.add(input, { surface: 'cli', authority: 'present_user', approvalProfileId });
    if (approvalProfileId === undefined) expect(saved.set.context).not.toHaveProperty('approvalProfileId');
    else expect(saved.set.context).toHaveProperty('approvalProfileId', approvalProfileId);
    expect(saved.set.context).not.toHaveProperty('approvalProfileChosen');
    const extended = await f.actions.add(input, { surface: 'cli', authority: 'present_user', approvalProfileId: 'profile:other' });
    if (approvalProfileId === undefined) expect(extended.set.context).not.toHaveProperty('approvalProfileId');
    else expect(extended.set.context).toHaveProperty('approvalProfileId', approvalProfileId);
    expect(extended.set.triggers).toHaveLength(2);
  });
  it.each(['profile:other', null] as const)('applies an explicit profile when adding to an existing Workflow trigger set (%s)', async approvalProfileId => {
    const f = fixture();
    await f.actions.add(WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger }), {
      surface: 'cli', authority: 'present_user', approvalProfileId: 'profile:review',
    });
    const extended = await f.actions.add(WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger, approvalProfileId }));
    expect(extended.set.context).toHaveProperty('approvalProfileId', approvalProfileId);
    expect((await f.actions.list({ workflow })).sets[0]?.context).toMatchObject({ approvalProfileId, approvalProfileChosen: true });
  });
  it('stores only the selected approval profile reference and preserves explicit detach on update', async () => {
    const f = fixture();
    const input = WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger, approvalProfileId: 'profile:review' });
    const saved = await f.actions.add(input);
    expect(saved.set.context).toMatchObject({ approvalProfileId: 'profile:review' });
    const reloaded = await f.actions.list({ workflow });
    expect(reloaded.sets[0]?.context).toMatchObject({ approvalProfileId: 'profile:review', approvalProfileChosen: true });
    const detached = await f.actions.update(WorkflowTriggerUpdateRequestV1Schema.parse({
      automationId: saved.set.automationId, expectedRevision: saved.set.revision, patch: { approvalProfileChoice: null },
    }));
    expect(detached.set.context).toMatchObject({ approvalProfileId: null, approvalProfileChosen: true });
    expect(WorkflowTriggerAddRequestV1Schema.safeParse({ workflow, project, trigger,
      approvalProfileId: { id: 'profile:review', defaultMode: 'allow' } }).success).toBe(false);
  });
  it('discards echoed approval provenance on ordinary edits to an inherited trigger profile', async () => {
    const f = fixture();
    const saved = await f.actions.add(WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger }), {
      surface: 'cli', authority: 'present_user', approvalProfileId: null,
    });
    const schedule = { kind: trigger.kind, schedule: { ...trigger.schedule, everyMs: 120_000 } };
    const scheduled = await f.actions.update(WorkflowTriggerUpdateRequestV1Schema.parse({
      automationId: saved.set.automationId, triggerId: saved.triggerId, expectedRevision: saved.set.revision,
      patch: { trigger: schedule, approvalProfileId: null },
    }));
    expect(scheduled.set.revision).toBe(saved.set.revision + 1);
    expect(scheduled.set.context?.approvalProfileChosen).toBeUndefined();
    const renamed = await f.actions.update(WorkflowTriggerUpdateRequestV1Schema.parse({
      automationId: saved.set.automationId, expectedRevision: scheduled.set.revision,
      patch: { display: { name: 'Renamed schedule', description: null }, approvalProfileId: null, approvalProfileChosen: true },
    }));
    expect(renamed.set.context).toMatchObject({ approvalProfileId: null, display: { name: 'Renamed schedule' } });
    expect(renamed.set.context).not.toHaveProperty('approvalProfileChosen');
  });
  it('refuses a changed legacy profile value before saving a trigger edit', async () => {
    const f = fixture();
    const saved = await f.actions.add(WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger }), {
      surface: 'cli', authority: 'present_user', approvalProfileId: null,
    });
    await expect(f.actions.update(WorkflowTriggerUpdateRequestV1Schema.parse({
      automationId: saved.set.automationId, expectedRevision: saved.set.revision,
      patch: { approvalProfileId: 'builtin:full-trust' },
    }))).rejects.toMatchObject({ code: 'invalid_input', details: { code: 'trigger_approval_profile_choice_required' } });
    expect((await f.actions.list({ workflow })).sets[0]).toMatchObject({
      revision: saved.set.revision, context: { approvalProfileId: null },
    });
  });
  it.each(['plain', 'e2ee'] as const)('reapproves a saved trigger through the exact child of a reviewed Move for %s', async mode => {
    const f = fixture(deploymentWorkflowDefinition());
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const host = { automations: f.deps.automations, resolveWorkflow: f.deps.resolveWorkflow,
      resolveEncryption: async () => encryption, randomBytes: (length: number) => new Uint8Array(length).fill(3),
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } };
    const actions = createAccountWorkflowTriggerActions(host);
    const saved = await actions.add({ target: { kind: 'inline', definition: deploymentWorkflowDefinition() }, project, trigger: deploymentEventTrigger,
      deployment: {}, actionApproval: 'ask' });
    const child = { action: 'workflow.trigger.update' as const, role: 'trigger-reapproval', input: {
      automationId: saved.set.automationId, triggerId: saved.triggerId!, expectedRevision: saved.set.revision,
      patch: { actionApproval: 'automatic' as const },
    } };
    const input = { serverId: 'home', sourceId: 'source', expectedRevision: 1, teamId: 'team', requestKey: 'move' };
    const executor = f.executor(actions, {
      prepareHostReviewedChildren: async request => request.actionId === 'projects.sources.moveToTeam'
        ? { children: [child] } : null,
      projectSourcesMoveToTeam: async (_input, context) => {
        const port = context.hostReviewedChild!;
        expect(await port.invoke({ ...child, role: 'another-trigger' }))
          .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
        expect(await port.invoke({ ...child, input: { ...child.input, triggerId: 'another-trigger' } }))
          .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
        // Root review facts survive JSON; the issuer's child evidence does not.
        await expect(actions.update(child.input, JSON.parse(JSON.stringify(context))))
          .rejects.toMatchObject({ code: 'approval_required' });
        const result = await port.invoke(child);
        if (!result.ok) return result;
        const written = WorkflowTriggerWriteResultV1Schema.parse(result.result);
        expect(written.set.context?.actionApprovals).toMatchObject([{ triggerId: saved.triggerId,
          operation: { approvedBy: { accountId: 'owner' }, parent: { actionId: child.action, input: child.input } } }]);
        return { kind: 'partial', childOperations: [] };
      },
    });
    const context: ActionExecutorContext = {
      surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, runtimeAccountId: 'owner',
      serverId: 'home', actionRequestId: 'move', actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: {} }),
      presentUserConfirmation: { actionId: 'projects.sources.moveToTeam', accountId: 'owner', serverId: 'home',
        requestId: 'move', inputDigest: computeActionInputApprovalDigestV1('projects.sources.moveToTeam', input) },
    };
    expect(await executor.execute('projects.sources.moveToTeam', input, context))
      .toEqual({ ok: true, result: { kind: 'partial', childOperations: [] } });
    const reloaded = createAccountWorkflowTriggerActions(host);
    expect((await reloaded.list({ scope: 'account_all' })).sets[0]?.context?.actionApprovals)
      .toMatchObject([{ triggerId: saved.triggerId, operation: { approvedBy: { accountId: 'owner' } } }]);
    const abort = new AbortController();
    abort.abort();
    expect(await executor.execute('projects.sources.moveToTeam', input, { ...context, signal: abort.signal }))
      .toMatchObject({ ok: false, errorCode: 'cancelled' });
  });

  it('forgets the Ask of a removed trigger, keeps the Ask of the others, and removes it also where the Workflow cannot be saved or opened', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    const host: WorkflowTriggerActionsDependencies = { ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } };
    const actions = createWorkflowTriggerActions(host);
    const twoOnAsk = async () => {
      const first = await actions.add({ workflow, project, trigger: deploymentEventTrigger, deployment: {}, actionApproval: 'ask' });
      const second = await actions.add({ workflow, project, trigger: deploymentEventTrigger, deployment: {}, actionApproval: 'ask' });
      expect(second.set.context?.actionAsks).toEqual([first.triggerId, second.triggerId]);
      return { automationId: first.set.automationId, first: first.triggerId!, second: second.triggerId! };
    };
    const saved = async (automationId: string) => (await actions.list({ scope: 'account_all' }))
      .sets.find(set => set.automationId === automationId);

    const one = await twoOnAsk();
    const removed = await actions.remove({ automationId: one.automationId, triggerId: one.first });
    expect(removed.set.context?.actionAsks).toEqual([one.second]);
    expect((await saved(one.automationId))?.context?.actionAsks).toEqual([one.second]);
    const last = await actions.remove({ automationId: one.automationId, triggerId: one.second });
    expect(last.set.context).not.toHaveProperty('actionAsks');
    expect((await saved(one.automationId))?.context).not.toHaveProperty('actionAsks');

    // The Home refuses a changed Workflow whose Environment is gone, yet takes a bare removal.
    const two = await twoOnAsk();
    const refusing = createWorkflowTriggerActions({ ...host, automations: { ...host.automations,
      reconcile: async (id, input, ...rest) => {
        if (input.executionRecipe) throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
        return host.automations.reconcile(id, input, ...rest);
      } } });
    const kept = await refusing.remove({ automationId: two.automationId, triggerId: two.first });
    expect(kept.set.triggers.map(item => item.id)).toEqual([two.second]);
    expect(kept.set.context?.actionAsks).toEqual([two.first, two.second]);

    const closed = createWorkflowTriggerActions({ ...host,
      openContext: async () => { throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' }); } });
    expect((await closed.remove({ automationId: two.automationId, triggerId: two.second })).set.triggers).toEqual([]);
  });

  it('does not lend a reviewed Move from another Account to the captured trigger owner', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const saved = await actions.add({ workflow, project, trigger: deploymentEventTrigger,
      deployment: {}, actionApproval: 'ask' });
    const child = { action: 'workflow.trigger.update' as const, role: 'trigger-reapproval', input: {
      automationId: saved.set.automationId, triggerId: saved.triggerId!, expectedRevision: saved.set.revision,
      patch: { actionApproval: 'automatic' as const },
    } };
    const input = { serverId: 'home', sourceId: 'source', expectedRevision: 1, teamId: 'team', requestKey: 'foreign-move' };
    const executor = f.executor(actions, {
      prepareHostReviewedChildren: async request => request.actionId === 'projects.sources.moveToTeam' ? { children: [child] } : null,
      projectSourcesMoveToTeam: async (_input, context) => {
        const result = await context.hostReviewedChild!.invoke(child);
        return result.ok ? { kind: 'partial', childOperations: [] } : result;
      },
    });
    expect(await executor.execute('projects.sources.moveToTeam', input, {
      surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, runtimeAccountId: 'foreign',
      serverId: 'home', actionRequestId: 'foreign-move', actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: {} }),
      presentUserConfirmation: { actionId: 'projects.sources.moveToTeam', accountId: 'foreign', serverId: 'home',
        requestId: 'foreign-move', inputDigest: computeActionInputApprovalDigestV1('projects.sources.moveToTeam', input) },
    })).toMatchObject({ ok: false, errorCode: 'approval_required' });
    expect((await actions.list({ scope: 'account_all' })).sets[0]?.context).not.toHaveProperty('actionApprovals');
  });

  it('stores exact materialised service commands through the person Save, keeps them through their edits and withdraws them through Ask or the edit of an Agent', async () => {
    const command = { serverId: 'home', machineId: project.machineId,
      target: { kind: 'current', serviceId: 'app', expectedGeneration: 'generation-one' },
      mode: 'exec', argv: ['app', 'scheduled-task'] };
    const source = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, inputs: [], blocks: [
      { kind: 'action', id: 'command', actionId: 'machines.services.exec',
        input: Object.fromEntries(Object.entries(command).map(([key, value]) => [key, { kind: 'literal', value }])) },
    ] });
    const f = fixture(source);
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-exact-command' };
    let saves = source;
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveWorkflow: async (...args) => ({ ...await f.deps.resolveWorkflow(...args), definition: saves }),
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true },
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
    });
    const request = Object.assign({ workflow, project, trigger }, { actionApproval: 'automatic' as const });
    const saved = await actions.add(request, caller);
    expect(saved.set.context).toMatchObject({ actionApprovals: [{ triggerId: saved.triggerId,
      operation: { approvedBy: { accountId: 'owner' }, parent: { actionId: 'workflow.trigger.add', input: request },
        steps: [{ actionId: 'machines.services.exec', input: command }] } }] });
    const approval = saved.set.context?.actionApprovals?.[0];
    if (!approval) throw new Error('Exact saved operation required');
    expect(WorkflowTriggerAddRequestV1Schema.safeParse({ ...request, actionApprovals: [approval] }).success).toBe(false);
    expect(f.rows.size).toBe(1);
    await expect(actions.add(request, { ...caller, authority: 'account_automation' }))
      .rejects.toMatchObject({ code: 'approval_required' });
    expect(f.rows.size).toBe(1);
    const ask = await actions.update(Object.assign({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: saved.set.revision }, { patch: { actionApproval: 'ask' } }), caller);
    expect(ask.set.context).not.toHaveProperty('actionApprovals');
    // Ask is the person's choice: the Run must read it, and an unrelated edit must keep it.
    expect(ask.set.context).toMatchObject({ actionAsks: [saved.triggerId] });
    const again = await actions.update(Object.assign({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: ask.set.revision }, { patch: { actionApproval: 'automatic' } }), caller);
    expect(again.set.context).toHaveProperty('actionApprovals');
    expect(again.set.context).not.toHaveProperty('actionAsks');
    const agent: ActionExecutorContext = { ...caller, ...ownCaller, authority: 'account_automation' };
    const edit = (current: typeof saved, patch: WorkflowTriggerUpdateRequestV1['patch'], by = caller) => actions.update({
      automationId: saved.set.automationId, triggerId: saved.triggerId, expectedRevision: current.set.revision, patch }, by);
    const approved = [{ triggerId: saved.triggerId, operation: { approvedBy: { accountId: 'owner' },
      steps: [{ actionId: 'machines.services.exec', input: command }] } }];
    // The person's own edit keeps their yes, a Project change and off and on again included.
    const moved = await edit(again, { project: { ...project, directory: '/elsewhere' } });
    expect(moved.set.context).toMatchObject({ actionApprovals: approved });
    const disabled = await edit(moved, { enabled: false });
    const enabled = await edit(disabled, { enabled: true });
    expect(enabled.set.context).toMatchObject({ actionApprovals: approved });
    // A sibling's edit changes the shared inputs, not what the person decided for this trigger.
    const sibling = await actions.add({ workflow, project, trigger, display: { name: 'Nightly', description: null } }, caller);
    expect(sibling.set.context).toMatchObject({ actionApprovals: approved });
    // What somebody changed in the Workflow since the person's yes isn't covered by an unrelated edit.
    saves = WorkflowDefinitionV1Schema.parse({ ...source, blocks: [{ ...source.blocks[0],
      input: Object.fromEntries(Object.entries({ ...command, argv: ['app', 'something-else'] }).map(([key, value]) => [key, { kind: 'literal', value }])) }] });
    const renamed = await edit(sibling, { display: { name: 'Renamed', description: null } });
    expect(renamed.set.context).not.toHaveProperty('actionApprovals');
    saves = source;
    const restored = await edit(renamed, { actionApproval: 'automatic' });
    // An Agent's edit without the person doesn't carry it on, neither a change of the Project nor switching on what the person switched off.
    const byAgent = await edit(restored, { project: { ...project, directory: '/by-agent' } }, agent);
    expect(byAgent.set.context).not.toHaveProperty('actionApprovals');
    const paused = await edit(await edit(byAgent, { actionApproval: 'automatic' }), { enabled: false });
    const resumedByAgent = await edit(paused, { enabled: true }, agent);
    expect(resumedByAgent.set.context).not.toHaveProperty('actionApprovals');
    // The same edit is the person's own once they approve it.
    const automatic = await edit(resumedByAgent, { actionApproval: 'automatic' });
    let proposal: ApprovalRequest | null = null;
    const settings = ActionsSettingsV1Schema.parse({ v: 1,
      actions: { 'workflow.trigger.update': { approvalRequiredSurfaces: ['agent'] } } });
    const executor = f.executor(actions, {
      readActionsSettings: () => settings,
      approvalsCreate: async ({ request }) => { proposal = request; return { artifactId: 'agent-edit' }; },
      approvalsGet: async () => proposal,
      approvalsUpdate: async ({ request }) => { proposal = request; return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
    });
    expect(await executor.execute('workflow.trigger.update', { automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: automatic.set.revision, patch: { project: { ...project, directory: '/approved' } } },
    { ...agent, actionRequestId: 'agent-edit' })).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    const decided = await executor.execute('approval.request.decide', { artifactId: 'agent-edit', decision: 'approve' },
      { ...caller, actionRequestId: 'decide-agent-edit' });
    expect(ApprovalRequestV2Schema.parse(proposal), JSON.stringify(decided)).toMatchObject({ status: 'executed', execution: { ok: true } });
    expect((await actions.list({ scope: 'account_all' })).sets[0]?.context).toMatchObject({
      workspace: { directory: '/approved' }, actionApprovals: approved });
  });
});

function deploymentWorkflowDefinition() {
  const effect = { serverId: 'home', environmentId: 'staging', targetLinkId: 'runtime', whenBusy: 'supersede' };
  return WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, inputs: [
    { name: 'sha', valueType: 'string', required: true }, { name: 'requestKey', valueType: 'string', required: true },
  ], blocks: [{ kind: 'action', id: 'deploy', actionId: 'deployments.deploy', input: {
    ...Object.fromEntries(Object.entries(effect).map(([key, value]) => [key, { kind: 'literal', value }])),
    sha: { kind: 'input', name: 'sha' }, requestKey: { kind: 'input', name: 'requestKey' },
  } }] });
}

const deploymentEventTrigger = { kind: 'pluginEvent' as const, enabled: true,
  eventRef: { pluginId: 'happier.scm.forge.github', localId: 'automation/repository-pushed-v1' },
  sourceInstanceId: 'repo-source', sourceContractVersion: 1, sourceConfig: {}, displayLabel: 'Repository',
  observationTransport: { kind: 'checkpointedPull' as const, watcherMaterializationRef: {
    machineId: project.machineId, materializationId: 'github-install', pluginId: 'happier.scm.forge.github' } },
  filter: null, maximumObservationAgeMs: null };

it('keeps a paused Folder observation off when an MCP caller adds a disabled draft of the same source', async () => {
  const f = fixture();
  const creates = vi.fn(f.deps.automations.create);
  const reconciles = vi.fn(f.deps.automations.reconcile);
  const host = createAccountWorkflowTriggerActions({
    automations: { ...f.deps.automations, create: creates, reconcile: reconciles,
      listDetails: async input => {
        const query = AutomationDefinitionDetailsRequestSchema.parse({ ...input, details: true });
        return AutomationDefinitionDetailsResponseSchema.parse({
          automations: [...f.rows.values()].filter(row => query.automationIds?.includes(row.id)), nextCursor: null,
        });
      },
    },
    resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
    randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
    newId: () => crypto.randomUUID(),
  });
  const eventRef = { pluginId: 'happier.machine.services', localId: 'folder-file-arrived' };
  const input = {
    observationOnly: { kind: 'observationOnly' as const,
      deploymentEnvironment: { serverId: 'home', projectSourceId: 'project', environmentId: 'staging' } },
    trigger: { ...deploymentEventTrigger, eventRef, sourceInstanceId: 'selected-inbox',
      sourceConfig: { v: 1, machineId: project.machineId, directoryPath: '/files/inbox' },
      observationTransport: { kind: 'checkpointedPull' as const,
        watcherMaterializationRef: { pluginId: eventRef.pluginId, machineId: project.machineId, materializationId: 'services' } } },
  };
  const added = await host.add(input);
  await host.update({ automationId: added.set.automationId, expectedRevision: added.set.revision, patch: { enabled: false } });
  const paused = structuredClone(f.rows.get(added.set.automationId));
  expect(paused?.enabled).toBe(false);
  expect(paused?.triggers[0]?.enabled).toBe(true);
  creates.mockClear();
  reconciles.mockClear();
  const result = await f.executor(host).execute('workflow.trigger.add', {
    ...input, trigger: { ...input.trigger, enabled: false },
  }, { surface: 'mcp', authority: 'account_automation', interactivePresentation: 'unavailable',
    actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'workflow.trigger.add': ['mcp'] } }) });
  expect(result).toMatchObject({ ok: true });
  expect(f.rows.get(added.set.automationId)?.enabled).toBe(false);
  expect(f.rows.get(added.set.automationId)).toEqual(paused);
  expect(creates).not.toHaveBeenCalled();
  expect(reconciles).not.toHaveBeenCalled();
});

it.each(['exact', 'folder', 'watcher', 'child-off'] as const)(
  'applies an approved Folder Add to the exact paused source or refuses unchanged (%s)', async (variant) => {
    const f = fixture();
    const creates = vi.fn(f.deps.automations.create);
    const reconciles = vi.fn(f.deps.automations.reconcile);
    const host = createAccountWorkflowTriggerActions({
      automations: { ...f.deps.automations, create: creates, reconcile: reconciles,
        listDetails: async input => {
          const query = AutomationDefinitionDetailsRequestSchema.parse({ ...input, details: true });
          return AutomationDefinitionDetailsResponseSchema.parse({
            automations: [...f.rows.values()].filter(row => query.automationIds?.includes(row.id)), nextCursor: null,
          });
        },
      },
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID(),
    });
    const eventRef = { pluginId: 'happier.machine.services', localId: 'folder-file-arrived' };
    const input = {
      observationOnly: { kind: 'observationOnly' as const,
        deploymentEnvironment: { serverId: 'home', projectSourceId: 'project', environmentId: 'staging' } },
      trigger: { ...deploymentEventTrigger, eventRef, sourceInstanceId: 'selected-inbox',
        sourceConfig: { v: 1, machineId: project.machineId, directoryPath: '/files/inbox' },
        observationTransport: { kind: 'checkpointedPull' as const,
          watcherMaterializationRef: { pluginId: eventRef.pluginId, machineId: project.machineId, materializationId: 'services' } } },
    };
    const added = await host.add(input);
    if (variant === 'child-off') {
      await host.update({ automationId: added.set.automationId, triggerId: added.triggerId,
        expectedRevision: added.set.revision, patch: { enabled: false } });
    }
    const beforePause = f.rows.get(added.set.automationId)!;
    await host.update({ automationId: added.set.automationId,
      expectedRevision: beforePause.templateVersion, patch: { enabled: false } });
    const paused = structuredClone(f.rows.get(added.set.automationId));
    expect(paused?.enabled).toBe(false);
    expect(paused?.triggers).toMatchObject([{ id: added.triggerId, enabled: variant !== 'child-off' }]);
    creates.mockClear();
    reconciles.mockClear();
    let approval: ApprovalRequest | null = null;
    const executor = f.executor(host, {
      readActionsSettings: () => ActionsSettingsV1Schema.parse({ v: 1,
        actions: { 'workflow.trigger.add': { approvalRequiredSurfaces: ['cli'] } } }),
      approvalsCreate: async ({ request }) => { approval = request; return { artifactId: 'folder-review' }; },
      approvalsGet: async () => approval,
      approvalsUpdate: async ({ request }) => { approval = request; return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
    });
    const request = { ...input, trigger: { ...input.trigger,
      sourceConfig: { ...input.trigger.sourceConfig, directoryPath: variant === 'folder' ? '/files/other' : '/files/inbox' },
      observationTransport: { ...input.trigger.observationTransport,
        watcherMaterializationRef: { ...input.trigger.observationTransport.watcherMaterializationRef,
          machineId: variant === 'watcher' ? 'other-machine' : project.machineId } },
    } };
    const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId: 'home',
      runtimeAccountId: 'owner', actionRequestId: 'folder-add-review', actionCaller: { kind: 'host' as const } };
    expect(await executor.execute('workflow.trigger.add', request, { ...context, surface: 'cli' }))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.get(added.set.automationId)).toEqual(paused);
    await executor.execute('approval.request.decide', { artifactId: 'folder-review', decision: 'approve' },
      { ...context, actionRequestId: 'folder-add-decision' });
    const terminal = ApprovalRequestV2Schema.parse(approval);
    expect(terminal.execution?.ok).toBe(variant === 'exact');
    if (variant === 'exact') {
      if (!terminal.execution?.ok) throw new Error('Expected the exact Folder Add receipt');
      const receipt = WorkflowTriggerWriteResultV1Schema.parse(terminal.execution.result);
      expect(receipt).toMatchObject({ triggerId: added.triggerId, set: { automationId: added.set.automationId, enabled: true } });
      expect(f.rows.get(added.set.automationId)?.triggers).toEqual(paused?.triggers);
      expect(f.rows.get(added.set.automationId)?.triggers).toMatchObject([{ id: added.triggerId, enabled: true }]);
      expect(reconciles).toHaveBeenCalledOnce();
    } else {
      expect(terminal.execution).toMatchObject({ ok: false, errorCode: 'invalid_input', details: { issues: [{
        path: variant === 'folder' ? '/trigger/sourceConfig'
          : variant === 'watcher' ? '/trigger/observationTransport' : '/trigger/enabled',
      }] } });
      expect(f.rows.get(added.set.automationId)).toEqual(paused);
      expect(reconciles).not.toHaveBeenCalled();
    }
    expect(f.rows.size).toBe(1);
    expect(creates).not.toHaveBeenCalled();
  },
);

describe('Account source watcher assignment', () => {
  it.each(['plain', 'e2ee'] as const)('adds a Machine Check beside a server-placed monitor in a %s Account', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations,
      resolveEncryption: async () => encryption, randomBytes: length => new Uint8Array(length).fill(3),
      resolveWorkflow: f.deps.resolveWorkflow, newId: () => crypto.randomUUID() });
    const standalone = await host.add({ target: { kind: 'inline', definition }, project, trigger });
    const row = f.rows.get(standalone.set.automationId)!;
    // The Home placement route owns this persisted trigger shape, and retains the Account Workflow.
    const monitor = AutomationDefinitionDetailSchema.parse({ ...row, enabled: false, triggers: [{
      kind: 'pluginEvent', id: standalone.triggerId, revision: 1, enabled: true, createdAt: 1, updatedAt: 2,
      eventRef: HOME_MONITOR_EVENT_REFS_V1.monitor, sourceSelectorId: '00000000-0000-4000-8000-000000000001',
      sourceContractVersion: 1, observation: { kind: 'checkpointedPull', watcher: null },
      sourceStatus: null, sourceCatalogStatus: null,
      triggerDefinitionEnvelope: JSON.stringify({
        ...HomeMonitorStoredAutomationDefinitionV1Schema.parse({ v: 1, definition: { kind: 'http',
          target: { endpoint: 'https://release.example/health', expectStatus: 200 }, intervalSeconds: 300,
          timeoutMs: 1000, consecutiveFailuresBeforeAlerting: 1 } }),
        consecutiveFailures: 0,
      }),
    }] });
    f.rows.set(monitor.id, monitor);
    const eventRef = HEALTH_CHECK_EVENT_REFS_V1.status;
    const sourceConfig = { v: 1 as const, subject: { kind: 'environment' as const, environmentId: 'release' },
      checks: [{ checkId: 'release-tcp', kind: { pluginId: eventRef.pluginId, localId: 'tcp' },
        binding: { kind: 'healthCheck' }, config: { host: '127.0.0.1', port: 4050 },
        periodMs: 60_000, consecutiveFailuresBeforeAlerting: 1 }] };
    const savedCheck = host.add({
      name: 'Release TCP', includeEventDefinition: true,
      observationOnly: { kind: 'observationOnly',
        deploymentEnvironment: { serverId: 'home', projectSourceId: 'project', environmentId: 'release' } },
      trigger: { ...deploymentEventTrigger, eventRef, sourceInstanceId: 'release-check', sourceConfig, displayLabel: 'Release TCP',
        observationTransport: { kind: 'checkpointedPull',
          watcherMaterializationRef: { pluginId: eventRef.pluginId, machineId: project.machineId, materializationId: 'services' } } },
    });
    await expect(savedCheck).resolves.toMatchObject({
      set: { enabled: true, triggers: [expect.objectContaining({ kind: 'pluginEvent', enabled: true, eventRef })] },
      triggerDefinition: { definition: { sourceConfig } },
    });
    expect(f.rows.get(monitor.id)).toEqual(monitor);
  });

  it.each(['profile:event', null] as const)('reopens a saved Event profile choice %s and marks an unavailable definition', async defaultApprovalProfileId => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = {
      kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null },
      writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }),
    };
    let nextId = 0;
    const params = { automations: f.deps.automations, resolveEncryption: async () => encryption,
      randomBytes: (length: number) => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` };
    const eventRef = { pluginId: 'com.acme.events', localId: 'ticket-created' };
    const { set, triggerId } = await createAccountWorkflowTriggerActions(params).add({
      target: { kind: 'inline', definition }, project, trigger: { ...deploymentEventTrigger, eventRef, defaultApprovalProfileId,
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
          ...deploymentEventTrigger.observationTransport.watcherMaterializationRef, pluginId: eventRef.pluginId,
        } },
      },
    });
    const { automationId } = set;
    const reopened = createAccountWorkflowTriggerActions(params);
    const read = async () => WorkflowTriggerListResultV1Schema.parse(await reopened.list({ automationId })).sets[0]?.triggers[0];
    expect.soft(await read()).toMatchObject({ id: triggerId, defaultApprovalProfileId });

    const healthy = await createAccountWorkflowTriggerActions(params).add({
      target: { kind: 'inline', definition }, project, trigger: { ...deploymentEventTrigger, eventRef,
        sourceInstanceId: 'other-repo-source', defaultApprovalProfileId: 'profile:healthy',
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
          ...deploymentEventTrigger.observationTransport.watcherMaterializationRef, pluginId: eventRef.pluginId,
        } },
      },
    });
    // The trigger envelope can fail to open independently of the readable Workflow recipe.
    const row = f.rows.get(automationId);
    if (!row) throw new Error('Expected the trigger writer to retain a definition');
    f.rows.set(automationId, { ...row, triggers: row.triggers.map(item => item.kind === 'pluginEvent'
      ? { ...item, triggerDefinitionEnvelope: 'unreadable event envelope' } : item) });
    const unavailable = await read();
    expect(unavailable).toMatchObject({ id: triggerId, approvalProfileUnavailable: true });
    expect(unavailable).not.toHaveProperty('defaultApprovalProfileId');
    const { AutomationStoredContentEnvelopeV1Schema } = await import('../../automations/automationStoredContentEnvelopeV1.js');
    const { AutomationTriggerDefinitionStoredPayloadV1Schema } = await import('../../automations/automationTriggerDefinitionStoredContent.js');
    f.rows.set(automationId, { ...row, triggers: row.triggers.map(item => {
      if (item.kind !== 'pluginEvent') return item;
      const envelope = AutomationStoredContentEnvelopeV1Schema.parse(JSON.parse(item.triggerDefinitionEnvelope));
      if (envelope.t !== 'plain') throw new Error('Expected the Account writer to seal plain Event content');
      const payload = AutomationTriggerDefinitionStoredPayloadV1Schema.parse(envelope.v);
      // The persisted binding stays valid. Only the private Event schema is obsolete.
      return { ...item, triggerDefinitionEnvelope: JSON.stringify({ ...envelope, v: { ...payload, definition: { v: 1 } } }) };
    }) });
    const sets = WorkflowTriggerListResultV1Schema.parse(await reopened.list({ scope: 'account_inline' })).sets;
    expect(sets.find(item => item.automationId === automationId)?.triggers).toContainEqual(expect.objectContaining({
      id: triggerId, approvalProfileUnavailable: true,
    }));
    expect(sets.find(item => item.automationId === healthy.set.automationId)?.triggers).toContainEqual(expect.objectContaining({
      id: healthy.triggerId, defaultApprovalProfileId: 'profile:healthy',
    }));
  });

  it.each(['plain', 'e2ee'] as const)('preserves the subject Home, saved probe and full filter when saving and editing %s Health Links', async mode => {
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    const subject = { kind: 'healthCheck' as const, serverId: 'portable-home', sourceInstanceId: 'health:api', checkId: 'ready' };
    const filter = { v: 1 as const, all: Array.from({ length: MAX_AUTOMATION_EVENT_FILTER_CLAUSES },
      () => ({ op: 'eq' as const, field: '/checkId', value: subject.checkId })) };
    for (const eventRef of [HEALTH_CHECK_EVENT_REFS_V1.failed, HEALTH_CHECK_EVENT_REFS_V1.recovered]) {
      const f = fixture();
      const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations, resolveEncryption: async () => encryption,
        randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
        resolveWorkflowTeamIds: f.deps.resolveWorkflowTeamIds, newId: () => crypto.randomUUID() });
      const draft = (observingSince: number) => {
        const sourceConfig = { v: 1 as const, serverId: 'env_local', nativeSourceInstanceId: subject.sourceInstanceId, observingSince };
        return { ...deploymentEventTrigger, eventRef, subject, sourceConfig, filter,
          sourceInstanceId: createSavedHealthTransitionSourceInstanceIdV1(eventRef.localId, sourceConfig),
          observationTransport: { kind: 'checkpointedPull' as const, watcherMaterializationRef: {
            pluginId: eventRef.pluginId, machineId: project.machineId, materializationId: 'services' } } };
      };
      const saved = await host.add({ workflow, project, trigger: draft(100) });
      const assertStoredSource = (observingSince: number) => {
        const canonical = { ...draft(observingSince).sourceConfig, serverId: subject.serverId };
        const row = AutomationDefinitionDetailSchema.parse(f.rows.get(saved.set.automationId));
        const stored = readAccountStoredPluginEventTriggerV1(row, saved.triggerId!, encryption);
        expect.soft(stored.trigger.eventRef).toEqual(eventRef);
        expect.soft(stored.definition).toMatchObject({ subject,
          sourceInstanceId: createSavedHealthTransitionSourceInstanceIdV1(eventRef.localId, canonical) });
        expect.soft(stored.definition.sourceConfig).toEqual(canonical);
        expect.soft(stored.definition.filter).toEqual(filter);
      };
      assertStoredSource(100);
      const { enabled, ...replacement } = draft(200);
      await host.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
        expectedRevision: saved.set.revision, patch: { enabled, trigger: replacement } });
      assertStoredSource(200);
    }
  });

  it.each(['plain', 'e2ee'] as const)('enrolls %s health observations for failure and recovery and rebinds encrypted updates', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    const params = { automations: f.deps.automations, resolveEncryption: async () => encryption,
      randomBytes: (length: number) => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID() };
    const host = createAccountWorkflowTriggerActions(params);
    const pluginId = 'happier.machine.services';
    const event = { ...deploymentEventTrigger, eventRef: { pluginId, localId: 'health-check-failed' },
      sourceInstanceId: 'health:service', displayLabel: 'Saved health checks',
      sourceConfig: { v: 1, subject: { kind: 'machineService', machineId: 'subject', serviceId: 'service' },
        checks: [{ checkId: 'http', kind: { pluginId, localId: 'http' }, binding: { kind: 'healthCheck' },
          config: { endpoint: 'http://127.0.0.1:59454/', expectStatus: 200 }, periodMs: 60000, consecutiveFailuresBeforeAlerting: 1 }] },
      observationTransport: { kind: 'checkpointedPull' as const,
        watcherMaterializationRef: { pluginId, machineId: project.machineId, materializationId: 'services' } } };
    const saved = await host.add({ observationOnly: { kind: 'observationOnly' }, trigger: event });
    const stored = f.rows.get(saved.set.automationId)!;
    const trigger = stored.triggers[0]!;
    if (trigger.kind !== 'pluginEvent') throw new Error('Expected health observation');
    expect(trigger.eventRef).toEqual({ pluginId, localId: 'health-status' });
    const open = (row: AutomationDefinitionDetail) => {
      const retained = row.triggers[0]!;
      if (retained.kind !== 'pluginEvent') throw new Error('Expected retained health observation');
      return openAutomationTriggerDefinitionStoredEnvelopeV1({
        ...(isAvailableE2eeAutomationAccountEncryptionV1(encryption)
          ? { mode: 'e2ee' as const, material: encryption.material.material } : { mode: 'plain' as const }),
        binding: { v: 1, automationId: row.id, triggerId: retained.id, triggerRevision: retained.revision,
          triggerKind: 'pluginEvent', eventRef: retained.eventRef, sourceSelectorId: retained.sourceSelectorId },
        envelope: JSON.parse(retained.triggerDefinitionEnvelope),
      });
    };
    const opened = open(stored);
    expect(opened).toMatchObject({ kind: 'available', definition: { sourceConfig: event.sourceConfig } });
    if (opened.kind !== 'available') throw new Error('Expected readable health definition');
    const { enabled: _enabled, ...replacementDefinition } = event;
    const replacement = mode === 'e2ee' && isAvailableE2eeAutomationAccountEncryptionV1(encryption)
      ? { kind: 'pluginEvent' as const, eventRef: event.eventRef, sourceSelectorId: trigger.sourceSelectorId,
          sourceContractVersion: trigger.sourceContractVersion, observationTransport: event.observationTransport,
          triggerDefinitionEnvelope: AutomationEncryptedTriggerDefinitionEnvelopeV1Schema.parse(sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'e2ee',
            writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: encryption.material.material, randomBytes: params.randomBytes,
            binding: { v: 1, automationId: stored.id, triggerId: trigger.id, triggerRevision: trigger.revision + 1,
              triggerKind: 'pluginEvent', eventRef: event.eventRef, sourceSelectorId: trigger.sourceSelectorId },
            definition: opened.definition })) }
      : replacementDefinition;
    await host.update({ automationId: stored.id, triggerId: trigger.id, expectedRevision: saved.set.revision,
      patch: { trigger: replacement } });
    const updated = f.rows.get(stored.id)!;
    expect(updated.triggers[0]).toMatchObject({ eventRef: { pluginId, localId: 'health-status' } });
    expect(open(updated)).toMatchObject({ kind: 'available', definition: { sourceConfig: event.sourceConfig } });
  });

  it('saves a Canary check with retained checks on the Home and reports an invalid retained definition', async () => {
    const f = fixture();
    let invalidRetainedDefinition = false;
    const host = createAccountWorkflowTriggerActions({
      automations: {
        ...f.deps.automations,
        listDetails: async input => {
          const query = AutomationDefinitionDetailsRequestSchema.parse({ ...input, details: true });
          const automations = [...f.rows.values()].filter(row => query.automationIds?.includes(row.id));
          return AutomationDefinitionDetailsResponseSchema.parse({
            automations: invalidRetainedDefinition ? automations.map(row => ({ ...row, name: null })) : automations,
            nextCursor: null,
          });
        },
      },
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID(),
    });
    const eventRef = HEALTH_CHECK_EVENT_REFS_V1.status;
    const request = (environmentId: string) => ({
      observationOnly: { kind: 'observationOnly' as const, deploymentEnvironment: { serverId: 'home', projectSourceId: 'project', environmentId } },
      trigger: { ...deploymentEventTrigger, eventRef, sourceInstanceId: `health:${environmentId}`,
        sourceConfig: { v: 1, subject: { kind: 'environment', environmentId },
          checks: [{ checkId: 'checkout', kind: { pluginId: eventRef.pluginId, localId: 'http' }, binding: { kind: 'healthCheck' },
            config: { endpoint: 'https://billing.example/checkout', expectStatus: 200 }, periodMs: 60000, consecutiveFailuresBeforeAlerting: 1 }] },
        observationTransport: { kind: 'checkpointedPull' as const,
          watcherMaterializationRef: { pluginId: eventRef.pluginId, machineId: project.machineId, materializationId: 'services' } } },
    });
    await host.add(request('production'));
    await expect(host.add(request('canary'))).resolves.toMatchObject({
      set: { observationOnly: { deploymentEnvironment: { environmentId: 'canary' } } },
    });
    invalidRetainedDefinition = true;
    await expect(host.add(request('another-environment')).catch(error => normalizeWorkflowActionThrownError(error, undefined, false, 'workflow.trigger.add')))
      .resolves.toMatchObject({ ok: false, errorCode: 'content_unavailable', error: expect.any(String) });
    expect(f.rows.size).toBe(2);
  });

  it('keeps an existing Environment check and identifies a conflicting Add check in the Action refusal', async () => {
    const f = fixture();
    const host = createAccountWorkflowTriggerActions({
      automations: f.deps.automations,
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID(),
    });
    const deploymentEnvironment = { serverId: 'home', projectSourceId: 'project', environmentId: 'staging' };
    const pluginId = HEALTH_CHECK_EVENT_REFS_V1.status.pluginId;
    const request = (endpoint: string) => ({
      observationOnly: { kind: 'observationOnly' as const, deploymentEnvironment },
      trigger: { ...deploymentEventTrigger, eventRef: HEALTH_CHECK_EVENT_REFS_V1.status,
        sourceInstanceId: 'health:staging',
        sourceConfig: { v: 1, subject: { kind: 'environment', environmentId: deploymentEnvironment.environmentId },
          checks: [{ checkId: 'http', kind: { pluginId, localId: 'http' }, binding: { kind: 'healthCheck' },
            config: { endpoint, expectStatus: 200 }, periodMs: 60000, consecutiveFailuresBeforeAlerting: 1 }] },
        observationTransport: { kind: 'checkpointedPull' as const,
          watcherMaterializationRef: { pluginId, machineId: project.machineId, materializationId: 'services' } } },
    });
    const first = await host.add(request('http://127.0.0.1:5001/health'));
    await expect(host.add(request('http://127.0.0.1:5001/health'))).resolves.toMatchObject({
      set: { automationId: first.set.automationId }, triggerId: first.triggerId,
    });
    const refusal = host.add(request('http://127.0.0.1:5002/health'))
      .catch(error => normalizeWorkflowActionThrownError(error));
    await expect(refusal).resolves.toMatchObject({
      ok: false, errorCode: 'invalid_input',
      details: { issues: [{ code: 'invalid_input', path: '/trigger/sourceConfig', severity: 'error',
        message: expect.any(String) }] },
    });
    expect(f.rows.size).toBe(1);
  });

  it.each(['plain', 'e2ee'] as const)('retains the %s preview Environment identity through trigger add, cold readback and update', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    const params = { automations: f.deps.automations, resolveEncryption: async () => encryption,
      randomBytes: (length: number) => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID() };
    params.automations = { ...f.deps.automations,
      create: async input => f.deps.automations.create(AutomationDefinitionCreateRequestSchema.parse(input)),
    };
    const deploymentPreview = { serverId: 'home', environmentId: 'preview-template' };
    const environment = DeploymentEnvironmentHeaderV1Schema.parse({ v: 1, id: deploymentPreview.environmentId,
      serverId: deploymentPreview.serverId, projectSourceId: 'preview-source', revision: 9,
      owner: { kind: 'account', accountId: 'owner' }, protection: 'nonProduction', purpose: 'standard', deployerMode: 'managers',
      dataEditorMode: 'managers', dataAgentAccess: 'none', controllerMachineId: project.machineId,
      runtimeTargetLinkId: 'runtime', contentArtifactId: 'environment-content', contentHeaderVersion: 1,
      contentBodyVersion: 1, createdByAccountId: 'owner', createdAtMs: 1, updatedAtMs: 1,
      capabilities: { editData: false, role: 'manager', read: true, deploy: true, manage: true,
        manageBindings: true, manageTargets: true, delete: true } });
    // The authenticated Environment read is a transport boundary; trigger sealing stays real.
    let environmentReads = 0;
    const previewParams = { ...params, deploymentAction: async () => {
      environmentReads++;
      return { ok: true as const, environment, targetLinks: [] };
    } };
    const previewDefinition = WorkflowDefinitionV1Schema.parse({ version: 1, inputs: [], defaults: {}, blocks: [{
      kind: 'action', id: 'preview-source', actionId: 'deployments.environments.get', input: {
        serverId: { kind: 'literal', value: 'home' }, environmentId: { kind: 'literal', value: 'preview-template' },
      },
    }] });
    const actions = createAccountWorkflowTriggerActions(previewParams);
    const saved = await actions.add({ target: { kind: 'inline', definition: previewDefinition }, project,
      executionTarget: { kind: 'detached_run' }, deploymentPreview, trigger: deploymentEventTrigger }, { surface: 'ui' });
    expect(f.rows.get(saved.set.automationId)?.executionRecipe).toMatchObject({ deploymentEnvironment: {
      ...deploymentPreview, projectSourceId: 'preview-source', previewRole: 'preview_admission',
    } });
    expect(environmentReads).toBe(1);
    const reloaded = createAccountWorkflowTriggerActions(previewParams);
    const selector = { deploymentPreviewEnrollment: deploymentPreview };
    const listed = WorkflowTriggerListResultV1Schema.parse(await reloaded.list(selector));
    const incumbent = listed.sets[0];
    const reference = { ...deploymentPreview, projectSourceId: 'preview-source', previewRole: 'preview_admission' };
    expect(incumbent).toMatchObject({ automationId: saved.set.automationId, deploymentEnvironment: reference });
    // The person's choice, including whose Environment it is, stays in the private context.
    expect(incumbent?.context?.deploymentPreview).toEqual({ ...deploymentPreview, owner: environment.owner });
    if (!incumbent) throw new Error('Preview enrollment must find its saved Environment');
    const sealedPreview = () => {
      const row = f.rows.get(incumbent.automationId)!;
      const trigger = row.triggers[0]!;
      if (trigger.kind !== 'pluginEvent') throw new Error('Expected the saved Event');
      return readAccountStoredPluginEventTriggerV1(row, trigger.id, encryption).definition.deploymentPreview;
    };
    if (mode === 'e2ee') expect(sealedPreview()).toEqual(deploymentPreview);
    await reloaded.update({ automationId: incumbent.automationId, expectedRevision: incumbent.revision,
      triggerId: saved.triggerId, patch: { project: { ...project, directory: '/changed' } } });
    expect(f.rows.get(saved.set.automationId)?.executionRecipe).toMatchObject({ deploymentEnvironment: {
      ...deploymentPreview, projectSourceId: 'preview-source', previewRole: 'preview_admission',
    } });
    expect(await createAccountWorkflowTriggerActions(previewParams).list(selector))
      .toMatchObject({ sets: [{ automationId: incumbent.automationId, deploymentEnvironment: reference }] });
    expect(environmentReads).toBe(1);
    // Saving previews again reads the owner again, for example after a move to a Team.
    environment.owner = { kind: 'team', teamId: 'team' };
    const latest = WorkflowTriggerListResultV1Schema.parse(await reloaded.list(selector)).sets[0]!;
    const { enabled: _enabled, ...observedEvent } = deploymentEventTrigger;
    await reloaded.update({ automationId: latest.automationId, expectedRevision: latest.revision,
      triggerId: saved.triggerId, patch: { deploymentPreview, trigger: observedEvent } }, { surface: 'ui' });
    expect(WorkflowTriggerListResultV1Schema.parse(await reloaded.list(selector)).sets[0]?.context?.deploymentPreview).toEqual({ ...deploymentPreview, owner: environment.owner });
    if (mode === 'e2ee') expect(sealedPreview()).toEqual(deploymentPreview);
    expect(environmentReads).toBe(2);
    expect(f.rows.size).toBe(1);
  });

  it.each(['plain', 'e2ee'] as const)('updates a person-chosen %s platform observation period without replacing its enrollment or checkpoint identity', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const params = { automations: f.deps.automations, resolveEncryption: async () => encryption,
      randomBytes: (length: number) => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` };
    const host = createAccountWorkflowTriggerActions(params);
    const pluginId = 'happier.deploy.cloudflare';
    const credentialPrincipal = { kind: 'account', accountId: 'owner',
      purpose: { consumer: { pluginId, localId: 'selection' }, purpose: 'action-account' },
      target: { kind: 'account', account: { service: { pluginId, localId: 'account' }, accountId: 'provider-owner' } } };
    const sourceConfig = { v: 1, serverId: 'home', environmentId: 'production', targetLinkId: 'runtime', credentialPrincipal,
      observingSince: 100 };
    const event = { ...deploymentEventTrigger, eventRef: { pluginId, localId: 'deployment-failure-transition-v1' },
      sourceInstanceId: 'platform:home:production:runtime', sourceConfig, displayLabel: 'Production platform',
      observationTransport: { kind: 'checkpointedPull' as const,
        watcherMaterializationRef: { pluginId, machineId: 'controller', materializationId: 'cloudflare-installed' } } };
    const enrollment = { observationOnly: { kind: 'observationOnly' as const,
      deploymentEnvironment: { serverId: 'home', projectSourceId: 'project', environmentId: 'production' } }, trigger: event };
    const first = await host.add(enrollment);
    const before = f.rows.get(first.set.automationId)!.triggers[0]!;
    if (before.kind !== 'pluginEvent') throw new Error('Expected platform Event enrollment');
    const { enabled: _enabled, ...replacement } = event;
    const periodMs = 600_000;
    const updated = await host.update({ automationId: first.set.automationId, triggerId: first.triggerId,
      expectedRevision: first.set.revision, patch: { trigger: { ...replacement, sourceConfig: { ...sourceConfig, periodMs } } } });
    const after = f.rows.get(first.set.automationId)!.triggers[0]!;
    if (after.kind !== 'pluginEvent') throw new Error('Expected retained platform Event enrollment');
    const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({
      ...(isAvailableE2eeAutomationAccountEncryptionV1(encryption)
        ? { mode: 'e2ee' as const, material: encryption.material.material } : { mode: 'plain' as const }),
      binding: { v: 1, automationId: first.set.automationId, triggerId: after.id, triggerRevision: after.revision,
        triggerKind: 'pluginEvent', eventRef: after.eventRef, sourceSelectorId: after.sourceSelectorId },
      envelope: JSON.parse(after.triggerDefinitionEnvelope),
    });
    expect(opened).toMatchObject({ kind: 'available', definition: { sourceInstanceId: event.sourceInstanceId,
      sourceConfig: { ...sourceConfig, periodMs } } });
    expect(after).toMatchObject({ id: before.id, sourceSelectorId: before.sourceSelectorId,
      sourceContractVersion: before.sourceContractVersion, observation: before.observation });
    expect(updated.set.automationId).toBe(first.set.automationId);
    const retained = structuredClone(f.rows.get(first.set.automationId));
    expect(updated).not.toHaveProperty('triggerDefinition');
    const replay = await createAccountWorkflowTriggerActions(params).add({ ...enrollment, includeEventDefinition: true });
    expect(replay).toMatchObject({ triggerId: first.triggerId, set: { automationId: first.set.automationId, revision: updated.set.revision } });
    expect(f.rows.size).toBe(1);
    expect(f.rows.get(first.set.automationId)).toEqual(retained);
    const expectedDefinition = { v: 1, sourceInstanceId: event.sourceInstanceId, sourceConfig: { ...sourceConfig, periodMs },
      displayLabel: event.displayLabel, filter: null, maximumObservationAgeMs: null };
    expect(replay).toMatchObject({ triggerDefinition: { triggerId: first.triggerId, definition: expectedDefinition } });
    const detail = await host.list({ automationId: first.set.automationId, triggerId: first.triggerId! });
    expect(detail).toMatchObject({ sets: [{ automationId: first.set.automationId }],
      triggerDefinition: { triggerId: first.triggerId, definition: expectedDefinition } });
    expect(await host.list({ scope: 'account_all' })).not.toHaveProperty('triggerDefinition');
    await expect(host.list({ automationId: 'missing', triggerId: first.triggerId! })).rejects.toBeDefined();
    await expect(host.list({ automationId: first.set.automationId, triggerId: 'missing' })).rejects.toBeDefined();
    if (mode === 'e2ee') expect(after.triggerDefinitionEnvelope).not.toContain('provider-owner');
  });

  it.each(['plain', 'e2ee'] as const)('seals a current %s observation label in its incumbent Event definition and restores it for reads', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations,
      resolveEncryption: async () => encryption, randomBytes: length => new Uint8Array(length).fill(3),
      resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });

    const saved = await host.add({ observationOnly: { kind: 'observationOnly' }, name: 'Production alerts',
      trigger: deploymentEventTrigger });
    const stored = f.rows.get(saved.set.automationId)!;
    const trigger = stored.triggers[0]!;
    if (trigger.kind !== 'pluginEvent') throw new Error('Expected Event observation');
    expect(stored).toMatchObject({ name: 'Automation', description: null });
    const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({
      ...(isAvailableE2eeAutomationAccountEncryptionV1(encryption)
        ? { mode: 'e2ee' as const, material: encryption.material.material } : { mode: 'plain' as const }),
      binding: { v: 1, automationId: stored.id, triggerId: trigger.id, triggerRevision: trigger.revision,
        triggerKind: 'pluginEvent', eventRef: trigger.eventRef, sourceSelectorId: trigger.sourceSelectorId },
      envelope: JSON.parse(trigger.triggerDefinitionEnvelope),
    });
    expect(opened).toMatchObject({ kind: 'available', definition: {
      automationDisplay: { name: 'Production alerts', description: null },
    } });
    expect(saved.set.name).toBe('Production alerts');
    expect((await host.list({ scope: 'account_all' })).sets).toMatchObject([
      { automationId: stored.id, name: 'Production alerts' },
    ]);

    // A status-only Event revision must rebind the same private display payload.
    // Otherwise its authenticated trigger revision makes the current label unreadable.
    const updated = await host.update({ automationId: stored.id, triggerId: trigger.id,
      expectedRevision: saved.set.revision, patch: { enabled: false } });
    const updatedTrigger = f.rows.get(stored.id)!.triggers[0]!;
    if (updatedTrigger.kind !== 'pluginEvent') throw new Error('Expected retained Event observation');
    const updatedOpened = openAutomationTriggerDefinitionStoredEnvelopeV1({
      ...(isAvailableE2eeAutomationAccountEncryptionV1(encryption)
        ? { mode: 'e2ee' as const, material: encryption.material.material } : { mode: 'plain' as const }),
      binding: { v: 1, automationId: stored.id, triggerId: updatedTrigger.id, triggerRevision: updatedTrigger.revision,
        triggerKind: 'pluginEvent', eventRef: updatedTrigger.eventRef, sourceSelectorId: updatedTrigger.sourceSelectorId },
      envelope: JSON.parse(updatedTrigger.triggerDefinitionEnvelope),
    });
    expect(updatedOpened).toMatchObject({ kind: 'available', definition: {
      automationDisplay: { name: 'Production alerts', description: null },
    } });
    expect(updated.set.name).toBe('Production alerts');
  });

  it.each(['plain', 'e2ee'] as const)(
    'keeps a retained %s Event label readable, then seals it through the first ordinary save',
    async mode => {
      const f = fixture();
      const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
        ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
        : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
            material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
      let nextId = 0;
      const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations,
        resolveEncryption: async () => encryption, randomBytes: length => new Uint8Array(length).fill(3),
        resolveWorkflow: f.deps.resolveWorkflow,
        newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });

      const saved = await host.add({ observationOnly: { kind: 'observationOnly' }, name: 'Release monitor',
        trigger: deploymentEventTrigger });
      const stored = f.rows.get(saved.set.automationId)!;
      const trigger = stored.triggers[0]!;
      if (trigger.kind !== 'pluginEvent') throw new Error('Expected Event observation');
      const binding = { v: 1 as const, automationId: stored.id, triggerId: trigger.id, triggerRevision: trigger.revision,
        triggerKind: 'pluginEvent' as const, eventRef: trigger.eventRef, sourceSelectorId: trigger.sourceSelectorId };
      const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({
        ...(isAvailableE2eeAutomationAccountEncryptionV1(encryption)
          ? { mode: 'e2ee' as const, material: encryption.material.material } : { mode: 'plain' as const }),
        binding,
        envelope: JSON.parse(trigger.triggerDefinitionEnvelope),
      });
      if (opened.kind !== 'available') throw new Error(`Expected readable Event envelope, got ${opened.kind}`);
      const { automationDisplay: _display, ...legacyDefinition } = AutomationEventTriggerDefinitionStoredPayloadV1Schema.parse(opened.definition);
      trigger.triggerDefinitionEnvelope = JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({
        ...(isAvailableE2eeAutomationAccountEncryptionV1(encryption)
          ? { mode: 'e2ee' as const, writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: encryption.material.material, randomBytes: length => new Uint8Array(length).fill(5) }
          : { mode: 'plain' as const }),
        binding,
        definition: legacyDefinition,
      }));
      stored.name = 'Release monitor';
      stored.description = 'Legacy private label';

      expect((await host.list({ scope: 'account_all' })).sets).toMatchObject([
        { automationId: stored.id, name: 'Release monitor' },
      ]);
      expect(stored).toMatchObject({ name: 'Release monitor', description: 'Legacy private label' });

      const updated = await host.update({ automationId: stored.id, triggerId: trigger.id,
        expectedRevision: stored.templateVersion, patch: { enabled: false } });
      const rewritten = f.rows.get(stored.id)!;
      const rewrittenTrigger = rewritten.triggers[0]!;
      if (rewrittenTrigger.kind !== 'pluginEvent') throw new Error('Expected retained Event observation');
      const rewrittenOpened = openAutomationTriggerDefinitionStoredEnvelopeV1({
        ...(isAvailableE2eeAutomationAccountEncryptionV1(encryption)
          ? { mode: 'e2ee' as const, material: encryption.material.material } : { mode: 'plain' as const }),
        binding: { ...binding, triggerRevision: rewrittenTrigger.revision },
        envelope: JSON.parse(rewrittenTrigger.triggerDefinitionEnvelope),
      });
      expect(rewritten).toMatchObject({ name: 'Automation', description: null });
      expect(rewrittenOpened).toMatchObject({ kind: 'available', definition: {
        automationDisplay: { name: 'Release monitor', description: 'Legacy private label' },
      } });
      expect(updated.set.name).toBe('Release monitor');
    },
  );

  it.each(['plain', 'e2ee'] as const)('shares one %s source watcher across Event declarations and refuses competing assignments before persistence', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const params = { automations: f.deps.automations, resolveEncryption: async () => encryption,
      randomBytes: (length: number) => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` };
    const host = createAccountWorkflowTriggerActions(params);
    const first = await host.add({ observationOnly: { kind: 'observationOnly' }, name: 'Primary observer', trigger: deploymentEventTrigger });
    // Different declarations/consumers of one native source share its watcher.
    const siblingTrigger = { ...deploymentEventTrigger, eventRef: { ...deploymentEventTrigger.eventRef, localId: 'issues/resolved' } };
    const sibling = await createAccountWorkflowTriggerActions(params).add({ observationOnly: { kind: 'observationOnly' },
      name: 'Recovery observer', trigger: siblingTrigger });
    expect(f.rows.size).toBe(2);
    for (const replacement of [
      { ...deploymentEventTrigger.observationTransport.watcherMaterializationRef, machineId: 'another-machine' },
      { ...deploymentEventTrigger.observationTransport.watcherMaterializationRef, materializationId: 'another-installation' },
    ]) {
      const competing = { ...deploymentEventTrigger, observationTransport: { kind: 'checkpointedPull' as const,
        watcherMaterializationRef: replacement } };
      const { enabled, ...replacementTrigger } = competing;
      await expect(host.add({ observationOnly: { kind: 'observationOnly' }, name: 'Competing observer', trigger: competing }))
        .rejects.toMatchObject({ code: 'invalid_input' });
      await expect(host.update({ automationId: sibling.set.automationId, triggerId: sibling.triggerId,
        expectedRevision: sibling.set.revision, patch: { enabled, trigger: replacementTrigger } }))
        .rejects.toMatchObject({ code: 'invalid_input' });
      expect(f.rows.size).toBe(2);
    }
    // The assignment rule does not replace the pre-existing private config rule.
    await expect(host.add({ observationOnly: { kind: 'observationOnly' }, trigger: { ...deploymentEventTrigger,
      sourceConfig: { repositoryId: 'different' } } })).rejects.toMatchObject({ code: 'invalid_input' });
    await host.update({ automationId: first.set.automationId, triggerId: first.triggerId,
      expectedRevision: first.set.revision, patch: { enabled: false } });
    expect(f.rows.get(first.set.automationId)?.triggers[0]?.enabled).toBe(false);
    expect(f.rows.get(sibling.set.automationId)?.triggers[0]?.enabled).toBe(true);
  });
});

describe('person-saved deployment trigger consent', () => {
  it('freezes a contributed Event Action using its admitted contract', async () => {
    const actionId = 'example.fixture/actions/check';
    const event = deploymentEventTrigger.eventRef;
    const source = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{
      kind: 'action', id: 'check', actionId, input: {
        deploymentId: { kind: 'trigger_event', event, path: ['deploymentId'] },
      },
    }] });
    const f = fixture(source);
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true },
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => id === actionId ? {
          inputSchema: { type: 'object', properties: { deploymentId: { type: 'string' } }, required: ['deploymentId'] },
          outputSchema: {}, secretInputPaths: [],
        } : null,
      } }),
    });
    const saved = await actions.add({ workflow, project, trigger: deploymentEventTrigger, actionApproval: 'automatic' },
      { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, runtimeAccountId: 'owner',
        serverId: 'home', actionRequestId: 'save-contributed-action' });
    expect(saved.set.context?.actionApprovals?.[0]?.operation.steps).toEqual([{ actionId, input: {},
      binding: { kind: 'trigger_event', references: { deploymentId: { kind: 'trigger_event', event, path: ['deploymentId'] } } },
    }]);
  });

  it('saves the exact compact SHA consent when the authored deployment omits a target link', async () => {
    const base = deploymentWorkflowDefinition();
    const source = WorkflowDefinitionV1Schema.parse({ ...base, blocks: base.blocks.map(block => {
      if (block.kind !== 'action') return block;
      const { targetLinkId: _selectedAtAdmission, ...input } = block.input;
      return { ...block, input };
    }) });
    const f = fixture(source);
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const saved = await actions.add({ workflow, project, trigger: deploymentEventTrigger, deployment: {}, actionApproval: 'automatic' },
      { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' }, runtimeAccountId: 'owner',
        serverId: 'home', actionRequestId: 'save-compact-trigger' });
    expect(saved.set.context?.actionApprovals?.[0]?.operation.steps).toEqual([{ actionId: 'deployments.deploy',
      input: { serverId: 'home', environmentId: 'staging', whenBusy: 'supersede' }, binding: { kind: 'deployment_sha' } }]);
  });

  it('saves a deploy trigger set up by a person as Automatic without a choice and keeps it when another one asks', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-initial-default' };
    const request = { workflow, project, trigger: deploymentEventTrigger, deployment: {} };
    const automatic = await actions.add(request, caller);
    const approval = automatic.set.context?.actionApprovals?.find(row => row.triggerId === automatic.triggerId);
    if (!approval || !automatic.triggerId) throw new Error('A person setting up the deploy must save Automatic');
    const ask = await actions.add({ ...request, actionApproval: 'ask' }, caller);
    expect(ask.set.context?.actionApprovals?.some(row => row.triggerId === ask.triggerId)).not.toBe(true);
    expect(ask.set.context?.actionApprovals?.find(row => row.triggerId === automatic.triggerId)).toEqual(approval);
    const explicit = await actions.add({ ...request, actionApproval: 'automatic' }, caller);
    expect(explicit.set.context?.actionApprovals?.some(row => row.triggerId === explicit.triggerId)).toBe(true);
  });

  /** An Agent's request through the real question and the person's real yes; returns what the question said. */
  const agentDeployTriggers = (definition = deploymentWorkflowDefinition()) => {
    const f = fixture(definition);
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    let proposal: ApprovalRequest | null = null;
    const executor = f.executor(actions, {
      approvalsCreate: async ({ request }) => { proposal = ApprovalRequestV2Schema.parse(request); return { artifactId: 'asked-once' }; },
      approvalsGet: async () => proposal,
      approvalsUpdate: async ({ request }) => { proposal = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
    });
    const person: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'person' };
    const mcp: ActionExecutorContext = { surface: 'mcp', authority: 'account_automation',
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'agent-trigger' };
    const approved = async (actionId: 'workflow.trigger.add' | 'workflow.trigger.update', input: object, agent: ActionExecutorContext = mcp) => {
      const asked = await executor.execute(actionId, input, agent);
      expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
      const question = ApprovalRequestV2Schema.parse(proposal).summary;
      await executor.execute('approval.request.decide', { artifactId: 'asked-once', decision: 'approve' }, person);
      const { execution } = ApprovalRequestV2Schema.parse(proposal);
      if (!execution?.ok) throw new Error(JSON.stringify(execution));
      return { question, saved: WorkflowTriggerWriteResultV1Schema.parse(execution.result) };
    };
    return { actions, person, mcp, approved };
  };
  const inlineDeploy = { kind: 'inline' as const, definition: deploymentWorkflowDefinition() };

  it.each(['mcp', 'session'] as const)('takes the yes to a deploy trigger an Agent creates (%s) as the yes to its deploys', async kind => {
    const f = agentDeployTriggers();
    const agent: ActionExecutorContext = kind === 'mcp' ? f.mcp : { ...f.mcp, ...ownCaller };
    // Only the Workflow's id is in this request, so the question names the condition.
    const add = { workflow, project, trigger: deploymentEventTrigger, deployment: {} };
    const { question, saved } = await f.approved('workflow.trigger.add', add, agent);
    expect(question).toContain('deploys to the Environment in this Workflow without asking again, if deploying is the Workflow\'s only Action');
    expect(saved.set.context?.actionApprovals).toMatchObject([{ triggerId: saved.triggerId, operation: {
      approvedBy: { accountId: 'owner' }, steps: [{ actionId: 'deployments.deploy', input: { environmentId: 'staging' } }] } }]);
    const { question: askQuestion, saved: ask } = await f.approved('workflow.trigger.add', { ...add, actionApproval: 'ask' }, agent);
    expect(askQuestion).not.toContain('without asking');
    expect(ask.set.context?.actionApprovals?.some(row => row.triggerId === ask.triggerId)).not.toBe(true);
  });

  it('never makes an Agent\'s deploy trigger Automatic without the person\'s yes', async () => {
    const f = agentDeployTriggers();
    const add = { workflow, project, trigger: deploymentEventTrigger, deployment: {} };
    // Creating triggers can be allowed without a question. That is no yes to deploying.
    expect((await f.actions.add(add, f.mcp)).set.context).not.toHaveProperty('actionApprovals');
    expect((await f.actions.add({ ...add, trigger: { ...deploymentEventTrigger, enabled: false } }, f.mcp)).set.context)
      .not.toHaveProperty('actionApprovals');
    await expect(f.actions.add({ ...add, actionApproval: 'automatic' }, f.mcp)).rejects.toMatchObject({ code: 'approval_required' });
  });

  it('names the Environment when the request has it, and promises nothing for a Workflow whose deploys still ask', async () => {
    const f = agentDeployTriggers();
    const add = { target: inlineDeploy, project, trigger: deploymentEventTrigger, deployment: {} };
    const only = await f.approved('workflow.trigger.add', add);
    expect(only.question).toContain('deploys to Environment staging without asking again');
    expect(only.saved.set.context?.actionApprovals).toHaveLength(1);
    const [deploy] = inlineDeploy.definition.blocks;
    const several = WorkflowDefinitionV1Schema.parse({ ...inlineDeploy.definition, blocks: [deploy, { ...deploy, id: 'deploy-again' }] });
    const more = await f.approved('workflow.trigger.add', { ...add, target: { kind: 'inline', definition: several } });
    expect(more.question).not.toContain('without asking');
    expect(more.saved.set.context).not.toHaveProperty('actionApprovals');
    // "Ask me before it changes something" on the trigger can still ask at the deploy, whatever the yes says.
    for (const choice of [{}, { actionApproval: 'automatic' as const }]) {
      const asksMe = await f.approved('workflow.trigger.add', { ...add, ...choice,
        trigger: { ...deploymentEventTrigger, defaultApprovalProfileId: 'builtin:external_restricted' } });
      expect(asksMe.question).not.toContain('without asking');
    }
  });

  it('leaves an Agent\'s update on Ask unless it names Automatic, and the question says which', async () => {
    const f = agentDeployTriggers();
    // The first deploy settings of a trigger that had none.
    const plain = await f.approved('workflow.trigger.add', { workflow, project, trigger: deploymentEventTrigger });
    const update = (saved: typeof plain.saved, patch: object) => f.approved('workflow.trigger.update', { automationId: saved.set.automationId,
      triggerId: saved.triggerId, expectedRevision: saved.set.revision, patch });
    const first = await update(plain.saved, { deployment: {} });
    expect(first.question).not.toContain('without asking');
    expect(first.saved.set.context).not.toHaveProperty('actionApprovals');
    // The person's own Ask, edited by the Agent.
    const own = await f.actions.update({ automationId: first.saved.set.automationId, triggerId: plain.saved.triggerId,
      expectedRevision: first.saved.set.revision, patch: { actionApproval: 'ask' } }, f.person);
    const { enabled: _enabled, ...sameTrigger } = deploymentEventTrigger;
    const edited = await update({ ...plain.saved, set: own.set }, { trigger: sameTrigger, deployment: { branch: 'main' } });
    expect(edited.question).not.toContain('without asking');
    expect(edited.saved.set.context).not.toHaveProperty('actionApprovals');
    const named = await update(edited.saved, { actionApproval: 'automatic' });
    expect(named.question).toContain('without asking again');
    expect(named.saved.set.context?.actionApprovals).toMatchObject([{ triggerId: plain.saved.triggerId }]);
  });

  it.each([{}, { actionApproval: 'automatic' as const }])('keeps the yes to a draft an Agent creates switched off until the person switches it on (%o)', async choice => {
    const f = agentDeployTriggers();
    const { question, saved } = await f.approved('workflow.trigger.add', { target: inlineDeploy, project,
      trigger: { ...deploymentEventTrigger, enabled: false }, deployment: {}, ...choice });
    expect(question).toContain('deploys to Environment staging without asking again once you switch it on');
    expect(saved.set.triggers).toMatchObject([{ enabled: false }]);
    expect(saved.set.context?.actionApprovals).toMatchObject([{ triggerId: saved.triggerId }]);
    const switchOn = { automationId: saved.set.automationId, triggerId: saved.triggerId, expectedRevision: saved.set.revision, patch: { enabled: true } };
    const on = await f.actions.update(switchOn, f.person);
    expect(on.set.triggers).toMatchObject([{ enabled: true }]);
    expect(on.set.context?.actionApprovals).toMatchObject([{ triggerId: saved.triggerId, operation: { approvedBy: { accountId: 'owner' } } }]);
    // An Agent that switches it on without the person doesn't carry the yes along.
    const off = await f.actions.update({ ...switchOn, expectedRevision: on.set.revision, patch: { enabled: false } }, f.person);
    const byAgent = await f.actions.update({ ...switchOn, expectedRevision: off.set.revision }, f.mcp);
    expect(byAgent.set.context).not.toHaveProperty('actionApprovals');
  });

  it('reconciles an Automatic-to-Ask deployment edit with the full editor patch', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    const nativeAccount = { accountId: 'owner', serverId: 'home', isCurrent: async () => true };
    const actions = createAccountWorkflowTriggerActions({ automations: f.deps.automations,
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID(), nativeAccount });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-deployment' };
    const starter = getWorkflowStarterExamplesV1().find(example => example.key === 'deploy-on-push');
    if (!starter) throw new Error('Missing deploy-on-push starter');
    const target = { kind: 'inline' as const, definition: starter.definition };
    const inputs = { serverId: 'home', environmentId: 'staging', targetLinkId: 'runtime' };
    const { enabled, ...trigger } = { ...deploymentEventTrigger, sourceInstanceId: 'github:repository:123' };
    const managedGithubRepositoryId = '123';
    const executionTarget = { kind: 'detached_run' as const };
    const saved = await actions.add({ target, project, executionTarget, inputs, trigger: { ...trigger, enabled },
      deployment: { branch: 'main' }, managedGithubRepositoryId, actionApproval: 'automatic' }, caller);
    expect(saved.set.context?.actionApprovals).toHaveLength(1);
    const triggerId = saved.triggerId!;
    const request = { automationId: saved.set.automationId, expectedRevision: saved.set.revision, triggerId,
      patch: { target, project, trigger, enabled, executionTarget, inputs, managedGithubRepositoryId, actionApproval: 'ask' as const } };
    const execute = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, triggers: actions,
      definitions: f.definitions, runs: { execute: async () => { throw new Error('Unexpected Run write'); } } });
    const edited = await actions.update(request, caller);
    expect(edited.set.revision).toBe(saved.set.revision + 1);
    expect(edited.set.context).not.toHaveProperty('actionApprovals');
    expect(edited.set.context?.deploymentTriggers).toEqual([{ triggerId, branch: 'main' }]);
    const { triggerId: _missing, ...invalid } = request;
    const refusal = await execute({ actionId: 'workflow.trigger.update', input: invalid, context: caller });
    expect(refusal).toMatchObject({ ok: false, errorCode: 'invalid_input',
      details: { issues: expect.arrayContaining([{ code: 'invalid_input', severity: 'error', path: '/triggerId', message: expect.any(String) }]) } });
    expect(f.rows.get(saved.set.automationId)?.templateVersion).toBe(edited.set.revision);
  });

  it('asks the Home to register the managed hook when re-enabling an unchanged event trigger', async () => {
    // Previews off then on rewrites the same polling trigger; only the hook request differs.
    const f = fixture(deploymentWorkflowDefinition());
    const writes: AutomationDefinitionReconcileRequest[] = [];
    const actions = createAccountWorkflowTriggerActions({ automations: { ...f.deps.automations,
      reconcile: async (id, input, ...rest) => { writes.push(input); return f.deps.automations.reconcile(id, input, ...rest); } },
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID(), nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'previews-on' };
    const starter = getWorkflowStarterExamplesV1().find(example => example.key === 'deploy-on-push');
    if (!starter) throw new Error('Missing deploy-on-push starter');
    const { enabled, ...trigger } = { ...deploymentEventTrigger, sourceInstanceId: 'github:repository:123' };
    const saved = await actions.add({ target: { kind: 'inline', definition: starter.definition }, project,
      executionTarget: { kind: 'detached_run' }, inputs: { serverId: 'home', environmentId: 'staging', targetLinkId: 'runtime' },
      trigger: { ...trigger, enabled } }, caller);
    const triggerId = saved.triggerId!;
    await actions.update({ automationId: saved.set.automationId, expectedRevision: saved.set.revision, triggerId,
      patch: { enabled: true, trigger, managedGithubRepositoryId: '123' } }, caller);
    expect(writes.at(-1)?.triggers.find(item => item.triggerId === triggerId))
      .toMatchObject({ kind: 'existing', managedGithubRepositoryId: '123' });
  });

  it('saves only the selected deployment template and binds its SHA to the trigger occurrence', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    let accountCurrent = true;
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => accountCurrent } });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-automatic-deployment' };
    const request = { workflow, project, trigger: deploymentEventTrigger, deployment: { branch: 'main' },
      actionApproval: 'automatic' as const };
    const saved = await actions.add(request, caller);
    const approval = saved.set.context?.actionApprovals?.[0];
    const triggerId = saved.triggerId;
    if (!approval || !triggerId) throw new Error('Saved Automatic operation required');
    const exactInput = { serverId: 'home', environmentId: 'staging', targetLinkId: 'runtime', whenBusy: 'supersede' };
    expect(saved.set.context).toMatchObject({
      deploymentTriggers: [{ triggerId, branch: 'main' }],
      actionApprovals: [{ triggerId, operation: { parent: { actionId: 'workflow.trigger.add', input: request },
        approvedBy: { accountId: 'owner' },
        steps: [{ actionId: 'deployments.deploy', input: exactInput, binding: { kind: 'deployment_sha' } }] } }],
    });
    expect(saved.set.context?.deploymentTriggers?.[0]).not.toHaveProperty('approval');
    expect(WorkflowTriggerAddRequestV1Schema.safeParse({ ...request, actionApprovals: [approval] }).success).toBe(false);
    expect(WorkflowTriggerAddRequestV1Schema.safeParse({ ...request, deployApproval: 'automatic' }).success).toBe(false);
    for (const untrusted of [
      { ...caller, authority: 'account_automation' as const },
      { ...caller, runtimeAccountId: 'another-person' },
      { ...caller, approvedActionReplay: { artifactId: 'foreign-replay', origin: {
        surface: 'ui' as const, accountId: 'another-person', caller: { kind: 'host' as const } } } },
    ]) {
      await expect(actions.add(request, untrusted)).rejects.toMatchObject({ code: 'approval_required' });
      expect(f.rows.size).toBe(1);
    }
    accountCurrent = false;
    await expect(actions.add(request, caller)).rejects.toMatchObject({ code: 'approval_required' });
    accountCurrent = true;
    const ask = await actions.update({ automationId: saved.set.automationId, triggerId,
      expectedRevision: saved.set.revision, patch: { actionApproval: 'ask' } }, caller);
    expect(ask.set.context).not.toHaveProperty('actionApprovals');
    expect(ask.set.context?.deploymentTriggers).toEqual([{ triggerId, branch: 'main' }]);
    const again = await actions.update({ automationId: saved.set.automationId, triggerId,
      expectedRevision: ask.set.revision, patch: { actionApproval: 'automatic' } }, caller);
    const disabled = await actions.update({ automationId: saved.set.automationId, triggerId,
      expectedRevision: again.set.revision, patch: { enabled: false } }, caller);
    expect(disabled.set.context?.actionApprovals).toHaveLength(1);
    const { actionApproval: _choice, ...ordinarySave } = request;
    const ordinary = await actions.add({ ...ordinarySave, actionApproval: 'ask' }, caller);
    expect(ordinary.set.context?.actionApprovals?.map(row => row.triggerId)).toEqual([triggerId]);
    const automated = await actions.add(ordinarySave, { ...caller, authority: 'account_automation' });
    expect(automated.set.context?.actionApprovals?.map(row => row.triggerId)).toEqual([triggerId]);
  });

  it('keeps Automatic when the person changes a backup schedule', async () => {
    const f = fixture(capturedBackup());
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-backup-schedule' };
    const backupTarget = { serverId: 'home', environmentId: 'environment', expectedRevision: 4, configRevision: 1,
      machineId: project.machineId, installationId: 'installation', targetLinkId: 'target', deploymentId: 'deployment' };
    const saved = await actions.add({ workflow, project, trigger, inputs: { backupTarget }, actionApproval: 'automatic' }, caller);
    const scheduleTrigger = { kind: trigger.kind, schedule: trigger.schedule };
    const unchanged = await actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: saved.set.revision, patch: { trigger: scheduleTrigger } }, caller);
    expect(unchanged.set.context?.actionApprovals).toEqual(saved.set.context?.actionApprovals);
    const changed = await actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: unchanged.set.revision,
      patch: { trigger: { ...scheduleTrigger, schedule: { ...trigger.schedule, everyMs: 120_000 } } } }, caller);
    expect(changed.set.context?.actionApprovals).toHaveLength(1);
  });

  it('keeps Automatic, bound to the new values, when the person changes the inputs or the branch', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-context-proof' };
    const saved = await actions.add({ workflow, project, trigger: deploymentEventTrigger, deployment: {},
      actionApproval: 'automatic' }, caller);
    const changed = await actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: saved.set.revision, patch: { inputs: { sha: 'a'.repeat(40), requestKey: 'changed-context' } } }, caller);
    expect(changed.set.context?.actionApprovals).toMatchObject([{ operation: { parent: { actionId: 'workflow.trigger.update',
      input: { patch: { inputs: { requestKey: 'changed-context' } } } } } }]);
    const rerouted = await actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: changed.set.revision, patch: { deployment: { branch: 'release' } } }, caller);
    expect(rerouted.set.context?.actionApprovals).toHaveLength(1);
  });

  it('keeps the saved proof when the sent project is the saved one, and renews it when the person changes the project', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-same-project' };
    const saved = await actions.add({ workflow, project, trigger: deploymentEventTrigger, deployment: {},
      actionApproval: 'automatic' }, caller);
    const proof = saved.set.context?.actionApprovals;
    expect(proof).toHaveLength(1);
    const same = await actions.update({ automationId: saved.set.automationId, expectedRevision: saved.set.revision,
      patch: { enabled: true, project: saved.set.project } }, caller);
    expect(same.set.context?.actionApprovals).toEqual(proof);
    const moved = await actions.update({ automationId: saved.set.automationId, expectedRevision: same.set.revision,
      patch: { enabled: true, project: { ...project, directory: '/another/project' } } }, caller);
    expect(moved.set.context?.actionApprovals).toHaveLength(1);
    expect(moved.set.context?.actionApprovals).not.toEqual(proof);
  });

  it('switches siblings off, still on Automatic, when another trigger resumes a paused container', async () => {
    const f = fixture(deploymentWorkflowDefinition());
    const actions = createWorkflowTriggerActions({ ...f.deps,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => true } });
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'save-sibling' };
    const request = { workflow, project, trigger: deploymentEventTrigger, deployment: {} };
    const automatic = await actions.add({ ...request, actionApproval: 'automatic' }, caller);
    const ask = await actions.add({ ...request, actionApproval: 'ask' }, caller);
    const row = f.rows.get(ask.set.automationId);
    if (!row) throw new Error('Saved Automation required');
    // A native container pause does not itself edit the saved trigger choice.
    f.rows.set(row.id, { ...row, enabled: false });
    const resumed = await actions.update({ automationId: row.id, triggerId: ask.triggerId,
      expectedRevision: row.templateVersion, patch: { enabled: true } }, caller);
    expect(resumed.set.triggers.find(item => item.id === automatic.triggerId)?.enabled).toBe(false);
    expect(resumed.set.context?.actionApprovals).toMatchObject([{ triggerId: automatic.triggerId }]);
    expect(resumed.set.context?.deploymentTriggers).toEqual([
      { triggerId: automatic.triggerId }, { triggerId: ask.triggerId },
    ]);
  });

  it.each(['plain', 'e2ee'] as const)('saves and reloads one private proof through the real %s Account codec', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let current = true;
    let failSave = false;
    let nextId = 0;
    const params = { automations: { ...f.deps.automations, create: async (...args: Parameters<typeof f.deps.automations.create>) => {
      if (failSave) throw Object.assign(new Error('write_conflict'), { code: 'currentness_conflict' });
      return f.deps.automations.create(...args);
    } }, resolveEncryption: async () => encryption, randomBytes: (length: number) => new Uint8Array(length).fill(3),
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`, resolveWorkflow: f.deps.resolveWorkflow,
      nativeAccount: { accountId: 'owner', serverId: 'home', isCurrent: async () => current } };
    const caller: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      runtimeAccountId: 'owner', serverId: 'home', actionRequestId: 'private-trigger-save' };
    const request = { target: { kind: 'inline' as const, definition: deploymentWorkflowDefinition() }, project,
      trigger: deploymentEventTrigger, deployment: {}, actionApproval: 'automatic' as const };
    const saved = await createAccountWorkflowTriggerActions(params).add(request, caller);
    expect(f.rows.get(saved.set.automationId)?.executionRecipe).toMatchObject({ workflow: { t: mode === 'plain' ? 'plain' : 'encrypted' } });
    const reloaded = createAccountWorkflowTriggerActions(params);
    const context = (await reloaded.list({ scope: 'account_inline' }, caller)).sets[0]?.context;
    const approval = context?.actionApprovals?.[0];
    if (!approval) throw new Error('Saved private proof required');
    expect(approval).toMatchObject({ triggerId: saved.triggerId, operation: { approvedBy: { accountId: 'owner' } } });
    current = false;
    await expect(reloaded.add(request, caller)).rejects.toMatchObject({ code: 'approval_required' });
    expect(f.rows.size).toBe(1);
    current = true;
    failSave = true;
    await expect(reloaded.add(request, caller)).rejects.toMatchObject({ code: 'currentness_conflict' });
    expect(f.rows.size).toBe(1);
    failSave = false;
    const ask = await reloaded.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: saved.set.revision, patch: { actionApproval: 'ask' } }, caller);
    expect(ask.set.context).not.toHaveProperty('actionApprovals');
    expect(ask.set.context?.deploymentTriggers).toEqual([{ triggerId: saved.triggerId }]);
  });
});

describe('workflow trigger Automation composition', () => {
  it('keeps broker-owned Workflow trigger sets isolated before comparing ordinary add placement', async () => {
    const f = fixture();
    const original = await f.actions.add({ workflow, project, trigger });
    const row = f.rows.get(original.set.automationId)!;
    if (row.executionRecipe?.v !== 2 || row.executionRecipe.workflow.t !== 'plain') {
      throw new Error('Expected the persisted plaintext Workflow recipe');
    }
    const executionRecipe = AutomationStoredWorkflowDefinitionRecipeV2Schema.parse({ ...row.executionRecipe,
      workflow: { t: 'plain', v: { ...row.executionRecipe.workflow.v, privateProvisionArm: {
        v: 1, brokerId: 'private-broker', homeId: 'home-one', accountId: 'owner', armId: 'private-arm',
        automationId: row.id, templateVersion: row.templateVersion, triggerId: original.triggerId,
        delegatePublicKey: Buffer.alloc(ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES).toString('base64url'),
        withdrawalSigningSeed: Buffer.alloc(32).toString('base64url'),
      } } },
    });
    f.rows.set(row.id, { ...row, executionRecipe });
    const result = await f.executor(f.actions).execute('workflow.trigger.add', { workflow,
      trigger: { kind: 'action', enabled: true, phase: 'after', actionIds: ['deployments.deploy'] },
    }, { surface: 'ui', authority: 'present_user' });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error('Expected an ordinary Workflow trigger outside the broker-owned set');
    expectDeclaredActionOutput('workflow.trigger.add', result.result);
    expect(WorkflowTriggerWriteResultV1Schema.parse(result.result).set.automationId).not.toBe(row.id);
    expect(f.rows.get(row.id)).toEqual({ ...row, executionRecipe });
  });
  it('keeps personal schedules separate from invocation-placed Workflow triggers', async () => {
    const f = fixture();
    const boundary = f.executor(f.actions);
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const first = await f.actions.add({ workflow, trigger: { kind: 'action', enabled: true, phase: 'after',
      actionIds: ['deployments.deploy'] } });
    expect(await boundary.execute('workflow.trigger.add', { workflow, project, trigger,
      deploymentEnvironment: { serverId: `srv_${'e'.repeat(32)}`, projectSourceId: 'source', environmentId: 'production' } }, caller))
      .toMatchObject({ ok: false, errorCode: 'invalid_input', details: {
        code: 'workflow_schedule_sharing_conflict', scheduleSharing: 'incompatible_placement',
      } });
    expect(f.rows.size).toBe(1);
    const scheduled = await f.actions.add({ workflow, project, trigger });
    expect(scheduled.set.automationId).not.toBe(first.set.automationId);
    expect(scheduled.set.deploymentEnvironment).toBeUndefined();
    expect(await f.actions.list({ workflow })).toMatchObject({ sets: expect.arrayContaining([
      expect.objectContaining({ automationId: first.set.automationId, triggers: [expect.objectContaining({ id: first.triggerId })] }),
      expect.objectContaining({ automationId: scheduled.set.automationId, triggers: [expect.objectContaining({ id: scheduled.triggerId })] }),
    ]) });
    expect(f.rows.size).toBe(2);
  });
  it('refuses a hidden second Workflow trigger set for project-first and retains compatible additions', async () => {
    const f = fixture();
    const boundary = f.executor(f.actions);
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const invocation = { workflow, trigger: { kind: 'action' as const, enabled: true, phase: 'after' as const,
      actionIds: ['deployments.deploy'] } };
    const placed = { workflow, project, trigger };
    const original = placed;
    const incompatible = invocation;
    const first = await boundary.execute('workflow.trigger.add', original, caller);
    expect(first).toMatchObject({ ok: true });
    if (!first.ok) throw new Error('Expected the original Workflow trigger');
    expectDeclaredActionOutput('workflow.trigger.add', first.result);
    const saved = WorkflowTriggerWriteResultV1Schema.parse(first.result);
    expect(await boundary.execute('workflow.trigger.add', incompatible, caller))
      .toMatchObject({ ok: false, errorCode: 'invalid_input', details: { code: 'workflow_trigger_placement_mismatch' } });
    const unchanged = await boundary.execute('workflow.trigger.list', { workflow }, caller);
    expect(unchanged).toEqual({ ok: true, result: { sets: [saved.set] } });
    if (!unchanged.ok) throw new Error('Expected the retained Workflow trigger set');
    expectDeclaredActionOutput('workflow.trigger.list', unchanged.result);
    const appended = await boundary.execute('workflow.trigger.add', original, caller);
    expect(appended).toMatchObject({ ok: true, result: { set: { automationId: saved.set.automationId } } });
    if (!appended.ok) throw new Error('Expected a compatible trigger addition');
    expectDeclaredActionOutput('workflow.trigger.add', appended.result);
    const listed = await boundary.execute('workflow.trigger.list', { workflow }, caller);
    expect(listed).toMatchObject({ ok: true, result: { sets: [{ automationId: saved.set.automationId,
      triggers: [expect.objectContaining({ id: saved.triggerId }), expect.anything()] }] } });
    expect(f.rows.size).toBe(1);
    expect([...f.rows.values()][0]?.triggers).toHaveLength(2);
  });
  it('links a saved Workflow to an Account Action without an authored placement or resource audience', async () => {
    const { actions, rows } = fixture();
    const result = await actions.add({
      workflow,
      trigger: { kind: 'action', enabled: true, phase: 'after', actionIds: ['deployments.deploy'] },
    });

    expect(rows.get(result.set.automationId)).toMatchObject({
      workflowDefinitionId: workflow,
      scopeSessionId: null,
      assignments: [],
      triggers: [{ id: result.triggerId, kind: 'action', phase: 'after', actionIds: ['deployments.deploy'] }],
    });
    expect(result.set.project).toBeUndefined();
    expect(result.set.placements).toEqual([]);
    expect(rows.get(result.set.automationId)?.triggers[0]).not.toHaveProperty('subjectKey');
    const updated = await actions.update({ automationId: result.set.automationId, triggerId: result.triggerId,
      expectedRevision: result.set.revision, patch: { enabled: false } });
    expect(updated.set.triggers).toMatchObject([{ id: result.triggerId, enabled: false }]);
    if (!result.triggerId) throw new Error('Expected the linked Action trigger identity');
    const removed = await actions.remove({ automationId: result.set.automationId, triggerId: result.triggerId });
    expect(removed.set.triggers).toEqual([]);
  });
  it('assigns saved Session placement before sealing Automation workspace intent', async () => {
    const f = fixture();
    const sessionPlacement = { kind: 'machine' as const,
      target: { serverId: 'home-one', machineId: 'selected-machine' } };
    const saved = await f.actions.add({ workflow, trigger,
      project: { ...project, workspaceRefId: 'old-machine-workspace', sessionPlacement } });
    const row = f.rows.get(saved.set.automationId)!;
    expect(row.assignments).toMatchObject([{ machineId: 'selected-machine' }]);
    expect(await f.deps.openContext(row)).toMatchObject({ workspace: { directory: project.directory, sessionPlacement } });
    expect(await f.deps.openContext(row)).not.toHaveProperty('workspace.workspaceRefId');

    const nextPlacement = { ...sessionPlacement, target: { ...sessionPlacement.target, machineId: 'next-machine' } };
    await f.actions.update({ automationId: row.id, expectedRevision: row.templateVersion,
      patch: { project: { ...project, workspaceRefId: 'another-old-workspace', sessionPlacement: nextPlacement } } });
    const updated = f.rows.get(row.id)!;
    expect(updated.assignments).toMatchObject([{ machineId: 'next-machine' }]);
    expect(await f.deps.openContext(updated)).toMatchObject({ workspace: { sessionPlacement: nextPlacement } });
    expect(await f.deps.openContext(updated)).not.toHaveProperty('workspace.workspaceRefId');
  });

  it('re-saves an unchanged encrypted Team audience once without changing the execution context or trigger', async () => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = { kind: 'available',
      witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
        material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const writes: Parameters<typeof f.deps.automations.reconcile>[1][] = [];
    const actions = createAccountWorkflowTriggerActions({ automations: { ...f.deps.automations,
      reconcile: async (id, input, ...rest) => { writes.push(input); return f.deps.automations.reconcile(id, input, ...rest); } },
      resolveEncryption: async () => encryption, randomBytes: length => new Uint8Array(length).fill(3),
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
      resolveWorkflow: f.deps.resolveWorkflow, resolveWorkflowTeamIds: async () => ['team-one'] });
    const saved = await actions.add({ workflow, project, trigger, visibleTeamId: 'team-one', executionTarget: { kind: 'session' } });
    const retained = f.rows.get(saved.set.automationId)!;
    if (retained.executionRecipe?.v !== 2) throw new Error('Current recipe required');
    const { visibleTeamId: _oldAudience, ...oldRecipe } = retained.executionRecipe;
    f.rows.set(retained.id, { ...retained, executionRecipe: oldRecipe });
    const updated = await actions.update({ automationId: retained.id, expectedRevision: retained.templateVersion,
      patch: { visibleTeamId: 'team-one' } });
    expect(writes[0]?.executionRecipe).toMatchObject({ v: 2, visibleTeamId: 'team-one', workflow: { t: 'encrypted' } });
    expect(updated.set.context).toEqual(saved.set.context);
    expect(updated.set.triggers).toEqual(saved.set.triggers);
    expect(updated.set.revision).toBe(retained.templateVersion + 1);
    await actions.update({ automationId: retained.id, expectedRevision: updated.set.revision,
      patch: { visibleTeamId: 'team-one' } });
    expect(writes[1]).not.toHaveProperty('executionRecipe');
  });

  it.each(['context', 'private-trigger'] as const)('suppresses equal E2EE %s operands before sealing', async kind => {
    const f = fixture(WorkflowDefinitionV1Schema.parse({ ...definition,
      inputs: [{ name: 'unchanged', valueType: 'string', required: true }] }));
    const encryption: AdmittedAutomationAccountEncryptionV1 = { kind: 'available',
      witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
        material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    let randomCalls = 0;
    const writes: Parameters<typeof f.deps.automations.reconcile>[1][] = [];
    const actions = createAccountWorkflowTriggerActions({ automations: { ...f.deps.automations,
      reconcile: async (id, input, ...rest) => { writes.push(input); return f.deps.automations.reconcile(id, input, ...rest); } },
      resolveEncryption: async () => encryption, randomBytes: length => { randomCalls++; return new Uint8Array(length).fill(randomCalls); },
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
      resolveWorkflow: f.deps.resolveWorkflow, resolveWorkflowTeamIds: f.deps.resolveWorkflowTeamIds });
    const request = { workflow, project, trigger: deploymentEventTrigger, inputs: { unchanged: 'value' } };
    const saved = await actions.add(request);
    const before = randomCalls;
    const { enabled: _enabled, ...privateDefinition } = deploymentEventTrigger;
    await actions.update({ automationId: saved.set.automationId, triggerId: saved.triggerId,
      expectedRevision: saved.set.revision, patch: kind === 'context'
        ? { inputs: request.inputs } : { trigger: privateDefinition } });
    expect(randomCalls - before).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]).not.toHaveProperty('executionRecipe');
    expect(writes[0]?.triggers).toEqual([{ kind: 'existing', triggerId: saved.triggerId, expectedRevision: saved.triggerRevision }]);
    const current = f.rows.get(saved.set.automationId)!;
    await actions.update({ automationId: current.id, triggerId: saved.triggerId, expectedRevision: current.templateVersion,
      patch: { enabled: false } });
    expect(randomCalls - before).toBe(1);
    expect(writes[1]?.triggers[0]).toMatchObject({ enabled: false, triggerDefinitionEnvelope: { t: 'encrypted' } });
  });

  it('saves and replaces deployment routing for only the selected trigger', async () => {
    const f = fixture();
    expect(WorkflowTriggerAddRequestV1Schema.safeParse({ workflow, project, trigger,
      deploymentTriggers: [{ triggerId: 'another-trigger', branch: 'refs/heads/main' }] }).success).toBe(false);
    expect(WorkflowTriggerUpdateRequestV1Schema.safeParse({ automationId: 'automation-one',
      expectedRevision: 1, patch: { deployment: {} } }).success).toBe(false);
    const first = await f.actions.add(WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger,
      deployment: { branch: 'refs/heads/main', paths: ['services/**'] } }));
    const second = await f.actions.add(WorkflowTriggerAddRequestV1Schema.parse({ workflow, project, trigger,
      deployment: { branch: 'refs/heads/release' } }));
    expect(second.set.context?.deploymentTriggers).toEqual([
      { triggerId: first.triggerId, branch: 'refs/heads/main', paths: ['services/**'] },
      { triggerId: second.triggerId, branch: 'refs/heads/release' },
    ]);
    const updated = await f.actions.update(WorkflowTriggerUpdateRequestV1Schema.parse({
      automationId: first.set.automationId, triggerId: first.triggerId, expectedRevision: second.set.revision,
      patch: { deployment: { paths: ['packages/**', '!packages/docs/**'] } },
    }));
    expect(updated.set.context?.deploymentTriggers).toEqual([
      { triggerId: second.triggerId, branch: 'refs/heads/release' },
      { triggerId: first.triggerId, paths: ['packages/**', '!packages/docs/**'] },
    ]);
    const cleared = await f.actions.update(WorkflowTriggerUpdateRequestV1Schema.parse({
      automationId: first.set.automationId, triggerId: first.triggerId, expectedRevision: updated.set.revision,
      patch: { deployment: null },
    }));
    expect(cleared.set.context?.deploymentTriggers).toEqual([
      { triggerId: second.triggerId, branch: 'refs/heads/release' },
    ]);
  });

  it('replaces a deleted Account destination through durable approval without reading the retired Session', async () => {
    const f = fixture();
    const destinationDefinition = (sessionId: string, machineId: string) => WorkflowDefinitionV1Schema.parse({ ...definition,
      defaults: { ...definition.defaults, conversation: { kind: 'existing_session', sessionId, machineId } },
      blocks: [{ ...definition.blocks[0], execution: { conversation: { kind: 'existing_session', sessionId, machineId } } }],
    });
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveSession: async () => {
      // The exact-Home HTTP reader's deleted-Session failure carries errorCode/httpStatus, not code.
      throw Object.assign(new Error('Session snapshot unavailable'), { name: 'SessionSnapshotReadError', errorCode: 'not_found', httpStatus: 404 });
    } });
    const added = await actions.add({ project, trigger: { ...trigger, enabled: false },
      target: { kind: 'inline', definition: destinationDefinition('session-a', project.machineId) } });
    const destination = { machineId: 'machine-c', directory: '/destination-c' };
    const request = { automationId: added.set.automationId, triggerId: added.triggerId, expectedRevision: added.set.revision,
      patch: { project: destination, target: { kind: 'inline' as const, definition: destinationDefinition('session-c', destination.machineId) } } };
    const context = { surface: 'cli' as const, authority: 'present_user' as const, serverId: 'home',
      runtimeAccountId: 'owner', actionRequestId: 'destination-request', actionCaller: { kind: 'host' as const },
      // The person wants to be asked after typing this command.
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
        actions: { 'workflow.trigger.update': { approvalRequiredSurfaces: ['cli'] } } }) };
    // A missing family registration must not produce a receipt or mutate storage.
    expect(await createActionExecutor({}).execute('workflow.trigger.update', request, {
      ...context, surface: 'ui', presentUserConfirmation: { actionId: 'workflow.trigger.update' },
    })).toMatchObject({ ok: false });
    expect(f.rows.get(added.set.automationId)?.templateVersion).toBe(1);
    let approval: ApprovalRequest | null = null;
    const executor = f.executor(actions, {
      approvalsCreate: async ({ request }) => { approval = ApprovalRequestV2Schema.parse(request); return { artifactId: 'destination-approval' }; },
      approvalsGet: async () => approval,
      approvalsUpdate: async ({ request }) => { approval = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      isApprovalExecutionOriginCurrent: async ({ origin }) => origin.serverId === 'home' && origin.accountId === 'owner',
    });
    expect(await executor.execute('workflow.trigger.update', request, context))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.get(added.set.automationId)?.templateVersion).toBe(1);
    expect(await executor.execute('approval.request.decide', { artifactId: 'destination-approval', decision: 'approve' },
      { ...context, surface: 'ui' })).toMatchObject({ ok: true });
    const terminal = ApprovalRequestV2Schema.parse(approval);
    expect(terminal).toMatchObject({ status: 'executed', execution: { ok: true } });
    if (!terminal.execution?.ok) throw new Error('Expected approved destination receipt');
    const receipt = WorkflowTriggerWriteResultV1Schema.parse(terminal.execution.result);
    expect(receipt.set).toMatchObject({ revision: 2, scopeSessionId: null, project: destination,
      destinations: { targetSessionIds: ['session-c'] }, triggers: [{ enabled: false }] });
    expect((await actions.list({ scope: 'account_inline' })).sets).toEqual([receipt.set]);
    expect(f.rows.get(added.set.automationId)).toMatchObject({ assignments: [{ machineId: destination.machineId }],
      executionRecipe: { workflow: { v: { inlineDefinition: {
        defaults: { conversation: { sessionId: 'session-c' } }, blocks: [{ execution: { conversation: { sessionId: 'session-c' } } }],
      } } } } });
  });
  it.each(['happier.agent.opencode', 'acme.external-agent'])('keeps Session-B Habit scope independent of its authored A destination and project (%s)', async (pluginId) => {
    const f = fixture();
    const scopeProject = project;
    const destination = { kind: 'existing_session', sessionId: 'session-a', machineId: project.machineId } as const;
    // R94 habit-b-add-input.json: explicit project, both A conversation locations,
    // omitted block input (canonicalized to []), model/binding, disabled UTC clock.
    const request = WorkflowTriggerAddRequestV1Schema.parse({ lifetimeSession: { sessionId: 'session-b' }, project,
      target: { kind: 'inline', definition: { version: 1, inputs: [], defaults: { conversation: destination },
        blocks: [{ kind: 'step', id: 'first', name: 'Habit B',
          document: { text: 'Reply exactly HABIT B.', references: [], attachments: [] },
          execution: { agentTarget: { kind: 'agent', identity: { pluginId, localId: 'agent' } },
            modelSelection: { v: 1, ref: { agentTargetKey: `agent:${pluginId}/agent`, providerConnectionId: null, modelId: 'model' }, updatedAt: 1 }, sessionConfigOptionOverrides: { v: 1 as const, updatedAt: 0, overrides: { reasoning_effort: { value: 'low', updatedAt: 0 } } },
            connectedServices: { v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
              source: 'connected', selection: 'profile', profileId: 'profile-one' } } },
            conversation: destination, permissionMode: 'default' }, result: { kind: 'text' } }],
        finalOutput: { kind: 'result', producer: { blockId: 'first', scope: { kind: 'current' } }, path: [] } } },
      trigger: { kind: 'schedule', enabled: false, schedule: { kind: 'cron', scheduleExpr: '0 9 * * *', everyMs: null, timezone: 'UTC' } },
    });
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project: scopeProject, nativeGoalOwner: false }) });
    const boundary = f.executor(actions);
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const added = await boundary.execute('workflow.trigger.add', request, { ...caller, actionsSettings: triggerAdmissionWaiver });
    expect(added).toMatchObject({ ok: true });
    if (!added.ok) throw new Error(added.errorCode);
    const receipt = WorkflowTriggerWriteResultV1Schema.parse(added.result);
    expect(f.rows.get(receipt.set.automationId)).toMatchObject({ scopeSessionId: 'session-b',
      assignments: [{ machineId: project.machineId }], executionRecipe: { workflow: { t: 'plain', v: {
        workspace: { directory: project.directory }, inlineDefinition: request.target.kind === 'inline' ? request.target.definition : null,
      } } } });
    const listed = await boundary.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'session-b' } }, caller);
    expect(listed).toMatchObject({ ok: true });
    if (!listed.ok) throw new Error(listed.errorCode);
    const read = WorkflowTriggerListResultV1Schema.parse(listed.result);
    expect(read.sets).toEqual([receipt.set]);
    expect(read.sets[0]).toMatchObject({ scopeSessionId: 'session-b', project,
      destinations: { targetSessionIds: ['session-a'] },
      context: { inlineDefinition: { defaults: { conversation: destination }, blocks: [{ execution: { conversation: destination } }] } } });
    // A later edit must not silently move execution onto B.
    const updated = await boundary.execute('workflow.trigger.update', { automationId: receipt.set.automationId, triggerId: receipt.triggerId,
      expectedRevision: receipt.set.revision, patch: { enabled: false } }, { ...caller, actionsSettings: triggerAdmissionWaiver });
    expect(updated).toMatchObject({ ok: true, result: { set: { project, destinations: { targetSessionIds: ['session-a'] },
      triggers: [{ kind: 'schedule', enabled: false }] } } });
    // Mis-bound scope authorization is not rescued by the valid destination/project.
    const misbound = f.executor(createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => { throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' }); } }));
    expect(await misbound.execute('workflow.trigger.add', request, { ...caller, actionsSettings: triggerAdmissionWaiver })).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    expect(f.rows.size).toBe(1);
  });

  it.each(['workflow', 'target'] as const)('links a Workflow with Session lifetime through the public %s input', async form => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const result = await f.executor(actions).execute('workflow.trigger.add', {
      lifetimeSession: { sessionId: 'session-link' },
      ...(form === 'workflow' ? { workflow } : { target: { kind: 'workflow', ref: workflow } }),
      trigger,
    }, { surface: 'ui', authority: 'present_user', actionsSettings: triggerAdmissionWaiver });
    expect(result).toMatchObject({ ok: true, result: { set: {
      scopeSessionId: 'session-link', project, target: { kind: 'workflow', ref: workflow },
    } } });
    expect([...f.rows.values()]).toMatchObject([{ scopeSessionId: 'session-link',
      assignments: [{ machineId: project.machineId }] }]);
  });

  it('authors one Session PR watch with an existing once deadline through workflow.trigger.add', async () => {
    const request = { lifetimeSession: { sessionId: 'session-link' }, target: { kind: 'inline', definition },
      trigger: { kind: 'ciFailed' as const, enabled: true, pullRequest: { repository: 'happier-dev/happier', number: 42 } } };
    expect(WorkflowTriggerAddRequestV1Schema.safeParse(request).success).toBe(true);
    const deadline = { kind: 'once' as const, scheduledAt: 1_800_000_000_000 };
    expect(WorkflowTriggerAddRequestV1Schema.parse({ ...request, trigger: { ...request.trigger, deadline } }))
      .toMatchObject({ lifetimeSession: request.lifetimeSession, trigger: { ...request.trigger, deadline } });
  });

  it('keeps the watched Session independent from habit lifetime and refuses mismatched execution placement', async () => {
    const f = fixture();
    const boundary = f.executor(createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) }));
    expect(await boundary.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-b' }, target: { kind: 'inline', definition },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-a' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } } }, { ...{ surface: 'ui', authority: 'present_user' }, actionsSettings: triggerAdmissionWaiver }))
      .toMatchObject({ ok: true, result: { set: { scopeSessionId: 'session-b', triggers: [{
        kind: 'sessionLifecycle', subject: { kind: 'session', serverId: 'portable-home', sessionId: 'session-a' },
      }] } } });
    expect(await boundary.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-b' }, project: { ...project, directory: '/elsewhere' },
      target: { kind: 'inline', definition }, trigger }, { ...{ surface: 'ui', authority: 'present_user' }, actionsSettings: triggerAdmissionWaiver }))
      .toMatchObject({ ok: false, errorCode: 'invalid_input', details: { code: 'session_trigger_project_mismatch' } });
    expect(f.rows.size).toBe(1);
  });

  it.each([
    { name: 'any Session', subject: undefined },
    { name: 'Project', subject: { kind: 'project' as const, serverId: 'portable-home', projectKey: 'project-one' } },
    { name: 'Machine', subject: { kind: 'machine' as const, serverId: 'portable-home', machineId: 'machine-one' } },
  ])('authors $name watches independently of lifetime and preserves consumed next-match allowance', async ({ subject }) => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const boundary = f.executor(actions);
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const request = { lifetimeSession: { sessionId: 'lifetime-session' }, target: { kind: 'inline' as const, definition },
      trigger: { kind: 'sessionLifecycle' as const, enabled: true, ...(subject ? { subject } : {}),
        events: ['parentTurnCompleted' as const], policy: { kind: 'nextMatches' as const, count: 3 } } };
    const added = await actions.add(request, caller);
    const row = f.rows.get(added.set.automationId)!;
    f.rows.set(row.id, { ...row, triggers: row.triggers.map(item => item.kind === 'sessionLifecycle'
      ? { ...item, remainingOccurrences: 1 } : item) });
    const { enabled: _enabled, ...unchangedTrigger } = request.trigger;
    const updated = await actions.update({ automationId: row.id, triggerId: added.triggerId!, expectedRevision: added.set.revision,
      patch: { enabled: false, trigger: unchangedTrigger, onComplete: { kind: 'originating_session' } } }, caller);
    expect(updated.set).toMatchObject({ scopeSessionId: 'lifetime-session', context: { onComplete: { kind: 'originating_session' } },
      triggers: [{ enabled: false, remainingOccurrences: 1, policy: { kind: 'nextMatches', count: 3 }, ...(subject ? { subject } : {}) }] });
    if (!subject) expect(updated.set.triggers[0]).not.toHaveProperty('subject');
    const rejected = await boundary.execute('workflow.trigger.add', { ...request, trigger: { ...request.trigger,
      policy: { kind: 'currentTurn', sourceTurnId: 'turn-one' } } }, caller);
    expect(rejected, JSON.stringify(rejected)).toMatchObject({
      ok: false, errorCode: 'invalid_input', details: { code: 'session_trigger_current_turn_requires_session' },
    });
    expect(f.rows.size).toBe(1);
  });

  const manualPolicy = ActionsSettingsV1Schema.parse({ v: 1, actions: {},
    approvalWaivedSurfaces: { 'workflow.trigger.run_now': ['ui'] } });
  it('admits a retained manual occurrence through the Automation transport without converting or rewriting its trigger set', async () => {
    const f = fixture();
    const receipt = manualReceipt('retained-manual');
    const unexpected = (): never => { throw new Error('manual_admission_must_not_convert_or_save'); };
    const actions = createWorkflowTriggerActions({ ...f.deps,
      automations: { ...f.deps.automations, create: unexpected, reconcile: unexpected,
        runNow: async (id, options) => { expect(id).toBe('retained-manual'); expect(options).toEqual({ idempotencyKey: 'manual-retry' }); return receipt; } } });
    await expect(f.executor(actions).execute('workflow.trigger.run_now', { automationId: 'retained-manual', idempotencyKey: 'manual-retry' },
      { surface: 'ui', authority: 'present_user', actionsSettings: manualPolicy })).resolves.toEqual({ ok: true, result: receipt });
    expect(f.rows.size).toBe(0);
  });
  it('keeps a lost manual admission reply uncertain without issuing another occurrence', async () => {
    const f = fixture();
    let submitted = 0;
    const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
      runNow: async () => { submitted += 1; throw Object.assign(new Error('Reply lost'), { code: 'workflow_outcome_unresolved' }); },
    } });
    expect(await f.executor(actions).execute('workflow.trigger.run_now', { automationId: 'retained-manual' },
      { surface: 'ui', authority: 'present_user', actionsSettings: manualPolicy })).toMatchObject({ ok: false, errorCode: 'workflow_outcome_unresolved' });
    expect(submitted).toBe(1);
  });
  it.each(['new', 'existing', 'update'] as const)('acknowledges a committed trigger write without reading its Workflow again: %s', async operation => {
    const f = fixture();
    const existing = operation === 'new' ? null : await f.actions.add({ workflow, project, trigger });
    let sourceReadsAtCommit = -1;
    const accepted = (row: AutomationDefinitionDetail) => {
      sourceReadsAtCommit = f.definitionReads();
      f.failSourceReads();
      return row;
    };
    const triggers = createWorkflowTriggerActions({ ...f.deps,
      automations: { ...f.deps.automations,
        create: async (...args) => accepted(await f.deps.automations.create(...args)),
        reconcile: async (...args) => accepted(await f.deps.automations.reconcile(...args)),
      },
    });
    const executor = f.executor(triggers);
    const caller = { surface: 'ui', authority: 'present_user' } as const;
    const result = operation === 'update' && existing
      ? await executor.execute('workflow.trigger.update', { automationId: existing.set.automationId, triggerId: existing.triggerId,
          expectedRevision: existing.set.revision, patch: { enabled: false } }, caller)
      : await executor.execute('workflow.trigger.add', { workflow, project, trigger }, caller);
    expect(result).toMatchObject({ ok: true, result: { set: { health: 'available', target: { kind: 'workflow', ref: workflow }, project } } });
    expect(f.rows.size).toBe(1);
    expect([...f.rows.values()][0]?.triggers).toHaveLength(operation === 'existing' ? 2 : 1);
    expect(f.definitionReads()).toBe(sourceReadsAtCommit);
  });
  it('acknowledges approved removal from the committed row without replaying it when later source reads fail', async () => {
    const f = fixture();
    const added = await f.actions.add({ project, trigger, workflow });
    let removals = 0;
    const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
      reconcile: async (...args) => {
        removals++;
        const row = await f.deps.automations.reconcile(...args);
        f.failSourceReads();
        return row;
      },
    } });
    let approval: ApprovalRequest | null = null;
    const executor = f.executor(actions, {
      approvalsCreate: async ({ request }) => { approval = request; return { artifactId: 'lost-removal-receipt' }; },
      approvalsGet: async () => approval,
      approvalsUpdate: async ({ request }) => { approval = request; return { ok: true }; },
      isApprovalExecutionOriginCurrent: async ({ origin }) => origin.serverId === 'home' && origin.accountId === 'owner',
    });
    const context = { surface: 'cli' as const, authority: 'present_user' as const, serverId: 'home', runtimeAccountId: 'owner',
      actionRequestId: 'lost-removal-request', actionCaller: { kind: 'host' as const } };
    expect(await executor.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId }, context))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(await executor.execute('approval.request.decide', { artifactId: 'lost-removal-receipt', decision: 'approve' },
      { ...context, surface: 'ui' })).toMatchObject({ ok: true, result: { status: 'executed',
        execution: { ok: true, result: { set: { triggers: [] } } } } });
    expect(ApprovalRequestV2Schema.parse(approval)).toMatchObject({ status: 'executed', execution: { ok: true } });
    expect(f.rows.get(added.set.automationId)?.triggers).toEqual([]);
    expect(removals).toBe(1);
  });
  it('preserves the manual occurrence owner authentication refusal through the Action front door', async () => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations,
      runNow: async () => { throw Object.assign(new Error('Not authenticated'), { code: 'not_authenticated' }); },
    } });
    expect(await f.executor(actions).execute('workflow.trigger.run_now', { automationId: 'retained-manual' },
      { surface: 'ui', authority: 'present_user', actionsSettings: manualPolicy })).toMatchObject({ ok: false, errorCode: 'not_authenticated' });
  });
  it('creates a Coach digest only through opted-in Automation Actions, retains approval rejection and removes through the same owner', async () => {
    const f = fixture();
    const query = normalizeUsageQuery({ period: { startMs: 100, endMs: 200 }, sources: ['runtime'] });
    const suggestion = resolveUsagePageAggregation({ queries: [query] }, bundledUsageModelPriceCatalog).results[0]!.coach!.digestSuggestion!;
    expect(suggestion).toBeDefined();
    expect(f.rows.size).toBe(0);
    const request = { target: suggestion.target, project, trigger };
    let approval: ApprovalRequest | null = null;
    const settings = ActionsSettingsV1Schema.parse({ v: 1,
      actions: { 'workflow.trigger.add': { approvalRequiredSurfaces: ['cli'] } } });
    const gated = f.executor(f.actions, {
      readActionsSettings: () => settings,
      approvalsCreate: async ({ request }) => { approval = request; return { artifactId: 'digest-approval' }; },
      approvalsGet: async () => approval,
      approvalsUpdate: async ({ request }) => { approval = request; return { ok: true }; },
      isApprovalExecutionOriginCurrent: async ({ origin }) => origin.serverId === 'home'
        && origin.accountId === 'owner' && origin.caller.kind === 'host',
    });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId: 'home',
      runtimeAccountId: 'owner', actionRequestId: 'digest-request', actionCaller: { kind: 'host' as const } };
    const approvalResult = await gated.execute(suggestion.actionId, request, { ...context, surface: 'cli' });
    expect(approvalResult, JSON.stringify(approvalResult))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.size).toBe(0);
    expect(await gated.execute('approval.request.decide', { artifactId: 'digest-approval', decision: 'reject' }, context))
      .toMatchObject({ ok: true });
    expect(ApprovalRequestV2Schema.parse(approval).status).toBe('rejected');
    expect(f.rows.size).toBe(0);
    const optedIn = f.executor(f.actions);
    expect(await optedIn.execute(suggestion.actionId, { ...request, project: { ...project, directory: '' } }, context))
      .toMatchObject({ ok: false });
    expect(f.rows.size).toBe(0);
    expect(await gated.execute(suggestion.actionId, request, { ...context, surface: 'cli', actionRequestId: 'digest-approved-request' }))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.size).toBe(0);
    const decided = await gated.execute('approval.request.decide', { artifactId: 'digest-approval', decision: 'approve' }, context);
    expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true });
    const terminal = ApprovalRequestV2Schema.parse(approval);
    expect(terminal.status).toBe('executed');
    const created = terminal.execution;
    expect(created, JSON.stringify(created)).toMatchObject({ ok: true });
    if (!created?.ok) throw new Error('Expected the Automation owner receipt');
    const receipt = WorkflowTriggerWriteResultV1Schema.parse(created.result);
    expect(f.rows.get(receipt.set.automationId)).toMatchObject({
      enabled: true, assignments: [{ machineId: project.machineId, enabled: true }],
      triggers: [{ kind: 'schedule', enabled: true }],
      executionRecipe: { workflow: { t: 'plain', v: { inlineDefinition: suggestion.target.definition } } },
    });
    expect(await optedIn.execute('workflow.trigger.remove', {
      automationId: receipt.set.automationId, triggerId: receipt.triggerId,
    }, { ...context, presentUserConfirmation: { actionId: 'workflow.trigger.remove' } })).toMatchObject({ ok: true });
    expect(f.rows.get(receipt.set.automationId)?.triggers).toEqual([]);
  });
  it('refuses authoring a managed trigger onto a stale controller', async () => {
    const f = fixture();
    f.setManagedController(null);
    const effect = f.actions.add({ project: { machineId: 'controller', directory: '~' }, trigger,
        target: { kind: 'inline', definition: WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'stop',
          actionId: 'machines.managed.power.set', input: {
            homeId: { kind: 'literal', value: 'home' }, managedId: { kind: 'literal', value: 'managed' },
            when: { kind: 'literal', value: 'after-idle' }, intent: { kind: 'literal', value: 'stop' },
          } }] }) } });
    await expect(effect).rejects.toMatchObject({ code: 'target_unavailable' });
    expect(f.rows.size).toBe(0);
  });
  it('keeps an admitted Session trigger on its controller instead of moving it onto the source guest', async () => {
    const f = fixture();
    const controllerProject = { machineId: 'controller', directory: '~' };
    const inline = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'stop',
      actionId: 'machines.managed.power.set', input: {
        homeId: { kind: 'literal', value: 'home' }, managedId: { kind: 'literal', value: 'managed' },
        when: { kind: 'literal', value: 'after-idle' }, intent: { kind: 'literal', value: 'stop' },
      } }] });
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const result = await actions.add(WorkflowTriggerAddRequestV1Schema.parse({ lifetimeSession: { sessionId: 'session-one' },
      project: controllerProject, target: { kind: 'inline', definition: inline }, executionTarget: { kind: 'detached_run' },
      trigger: { kind: 'sessionLifecycle', subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' }, events: ['sessionArchived'],
        policy: { kind: 'everyMatch' }, enabled: true } }));
    expect(result.set.project).toEqual(controllerProject);
    expect(f.rows.get(result.set.automationId)?.assignments.map(value => value.machineId)).toEqual(['controller']);
    const updated = await actions.update({ automationId: result.set.automationId, triggerId: result.triggerId!,
      expectedRevision: result.set.revision, patch: { enabled: false } });
    expect(updated.set.project).toEqual(controllerProject);
  });

  it('lists scheduled inline, saved-workflow and Session-owned sets through one Account query', async () => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    await f.actions.add({ project, trigger, target: { kind: 'inline', definition } });
    await f.actions.add({ project, trigger, workflow });
    await actions.add({ lifetimeSession: { sessionId: 'session-one' }, trigger, target: { kind: 'inline', definition } });
    // Exercise strict ingress as well as the real projection and Automation traversal.
    const result = await f.actions.list({ scope: 'account_all' });
    expect(result.sets).toHaveLength(3);
    expect(result.sets.some(set => 'scopeSessionId' in set && set.scopeSessionId === 'session-one')).toBe(true);
    expect((await f.actions.list({ scope: 'account_inline' })).sets).toHaveLength(1);
  });
  it.each([
    { ref: workflow, event: 'sessionStarted' },
    { ref: 'builtin:review-and-converge', event: 'parentTurnCompleted' },
  ] as const)('binds inherited $ref birth triggers to the prepared final Session before persistence', async ({ ref, event }) => {
    const { rows, deps } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveMaterializer: async () => ({
        roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.claude/claude' } },
        effects: { resolveTargetAvailability: async () => true,
          readActionContract: async (actionId) => {
            const spec = getActionSpec(ActionIdSchema.parse(actionId));
            return freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(spec));
          },
        },
      }) });
    const prepared = await actions.prepareSessionInitialTriggers({ preparedFinalSessionId: 'prepared-session', project, initialTriggers: [{
      target: { kind: 'workflow', ref },
      ...(ref === 'builtin:review-and-converge'
        ? { inputs: { reviewers: [{ kind: 'engine', engineId: 'agent:happier.agent.claude/claude' }] } } : {}),
      trigger: { kind: 'sessionLifecycle', enabled: true, events: [event], policy: { kind: 'everyMatch' } },
    }], caller: { ...ownCaller, serverIdentityId: 'portable-home', approvalProfileId: 'profile:inherited-birth' } }).catch((error: unknown) => {
      if (error instanceof Error && 'details' in error) {
        throw new Error(`${error.message}: ${JSON.stringify(error.details)}`, { cause: error });
      }
      throw error;
    });
    expect(rows.size).toBe(0);
    expect(prepared).toMatchObject([{ workflowDefinitionId: ref, assignments: [{ machineId: project.machineId }],
      executionRecipe: { v: 2, workflow: { t: 'plain', v: {
        workspace: { directory: project.directory }, approvalProfileId: 'profile:inherited-birth' } } },
      triggers: [{ trigger: { events: [event], policy: { kind: 'everyMatch' }, triggerDefinitionEnvelope: { t: 'plain', v: {
        definition: { subject: { kind: 'session', serverId: 'portable-home', sessionId: 'prepared-session' } },
      } } } }] }]);
    expect(prepared[0]).not.toHaveProperty('scopeSessionId');
    expect(prepared[0]?.triggers[0]?.trigger).not.toHaveProperty('sourceSessionId');
    await expect(actions.prepareSessionInitialTriggers({ preparedFinalSessionId: 'prepared-session', project, initialTriggers: [{
      target: { kind: 'workflow', ref: workflow }, trigger,
    }], caller: { ...ownCaller, agentStartContext: { ...ownCaller.agentStartContext, workDepthLimit: 0 } } }))
      .rejects.toMatchObject({ code: 'work_depth_exceeded' });
    expect(rows.size).toBe(0);
  });
  it('refuses initial plugin Events before sealing Session birth', async () => {
    const { deps, rows } = fixture();
    // Forward the real fixture's sealing boundary so the refusal proves no birth effect is prepared.
    const sealContext = vi.fn(deps.sealContext);
    const actions = createWorkflowTriggerActions({ ...deps, sealContext });
    await expect(actions.prepareSessionInitialTriggers({ preparedFinalSessionId: 'prepared-session', project,
      initialTriggers: [{ target: { kind: 'inline', definition }, trigger: deploymentEventTrigger }],
    })).rejects.toMatchObject({ code: 'target_unavailable' });
    expect(sealContext).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });
  it('enables only the selected trigger of a disabled plural set in one revision transition', async () => {
    const { rows, actions } = fixture();
    const first = await actions.add({ workflow, project, trigger });
    const second = await actions.add({ workflow, project, trigger });
    const disabled = await actions.update({ automationId: first.set.automationId,
      expectedRevision: second.set.revision, patch: { enabled: false } });
    const enabled = await actions.update({ automationId: first.set.automationId, triggerId: second.triggerId,
      expectedRevision: disabled.set.revision, patch: { enabled: true } });
    expect(enabled.set).toMatchObject({ enabled: true, revision: disabled.set.revision + 1,
      triggers: [{ id: first.triggerId, enabled: false }, { id: second.triggerId, enabled: true }] });
    expect(rows.get(first.set.automationId)?.enabled).toBe(true);
  });
  it('summarizes attached disabled triggers from the public list without opening private context or session-scoped sets', async () => {
    const { deps, rows, actions } = fixture();
    const saved = await actions.add({ workflow, project, trigger: { ...trigger, enabled: false } });
    const row = rows.get(saved.set.automationId)!;
    rows.set('session-only', { ...row, id: 'session-only', scopeSessionId: 'session-one' });
    const read = createWorkflowTriggerActions({ ...deps, automations: { ...deps.automations,
      get: async () => { throw new Error('summary_must_not_open_private_detail'); } },
      openContext: async () => { throw new Error('summary_must_not_open_private_context'); } });
    expect(await read.readWorkflowSummaries([workflow])).toEqual(new Map([[workflow, {
      triggers: [{ kind: 'schedule', schedule: trigger.schedule, automationId: saved.set.automationId,
        triggerId: saved.triggerId, enabled: false, nextRunAt: null }], nextRunAt: null,
    }]]));
  });
  it.each([
    { subject: { kind: 'machine' as const, serverId: 'home-one', machineId: 'machine-one' },
      contextSubjects: [{ kind: 'session' as const, serverId: 'home-one', sessionId: 'session-one' }], limit: 2 },
    { actionId: 'session.archive', phase: 'after', limit: 2 },
  ])('lists selected attached facts through the Action boundary without requesting private definitions (%j)', async selection => {
    const { deps, executor } = fixture();
    const attached = [{ automationId: 'inline-set', triggerId: 'inline-trigger', workflowDefinitionId: null,
      relation: 'direct' as const, enabled: false, revision: 3,
      summary: { kind: 'schedule' as const, schedule: trigger.schedule, enabled: false, nextRunAt: null },
      setUpBy: { accountId: 'owner', displayName: null } },
    { automationId: 'shared-set', triggerId: 'shared-trigger', workflowDefinitionId: workflow,
      relation: 'context' as const, enabled: true, revision: 5,
      summary: { kind: 'schedule' as const, schedule: trigger.schedule, enabled: true, nextRunAt: 100 },
      setUpBy: { accountId: 'another-account', displayName: 'Workflow author' } }];
    const page = { attached, nextCursor: 'next-selected-page', skippedNotSharedCount: 2 };
    // Only the network/persistent Automation operations are replaced; Action dispatch,
    // schemas and trigger-list semantics run unchanged, with no context-reader override.
    const read = createWorkflowTriggerActions({ ...deps, automations: { ...deps.automations,
      list: async () => ({ automations: [], ...page }),
      listDetails: async () => { throw new Error('selected_read_must_not_open_private_details'); },
      get: async () => { throw new Error('selected_read_must_not_open_private_definition'); } } });
    const result = await executor(read).execute('workflow.trigger.list', selection, ownCaller);
    expect(result).toEqual({ ok: true, result: { sets: [], ...page } });
    if (!result.ok) throw new Error('Expected selected attached facts');
    expectDeclaredActionOutput('workflow.trigger.list', result.result);
  });
  it('hydrates one exact owned trigger set with its current revision and complete controls', async () => {
    const { deps, rows, actions, executor } = fixture();
    const first = await actions.add({ workflow, project, trigger });
    const second = await actions.add({ workflow, project, trigger: { ...trigger, enabled: false } });
    const row = rows.get(first.set.automationId)!;
    rows.set('session-only', { ...row, id: 'session-only', scopeSessionId: 'session-one' });
    const read = createWorkflowTriggerActions({ ...deps, automations: { ...deps.automations,
      list: async () => { throw new Error('exact_set_must_not_list_definitions'); },
      listDetails: async () => { throw new Error('exact_set_must_not_list_private_details'); } } });
    const result = await executor(read).execute('workflow.trigger.list', { automationId: first.set.automationId }, ownCaller);
    expect(result).toEqual({ ok: true, result: { sets: [second.set] } });
    if (!result.ok) throw new Error('Expected the exact owned set');
    expectDeclaredActionOutput('workflow.trigger.list', result.result);
    expect(second.set.triggers.map(item => item.id)).toEqual([first.triggerId, second.triggerId]);
    for (const automationId of ['another-account-set', 'session-only']) {
      expect(await executor(read).execute('workflow.trigger.list', { automationId }, ownCaller))
        .toMatchObject({ ok: false, errorCode: 'content_unavailable' });
    }
  });
  it('lists saved check choices through the Action boundary without enrolling new probes', async () => {
    const f = fixture();
    const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations,
      nativeAccount: { accountId: 'owner', serverId: 'home-one', isCurrent: async () => true },
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      randomBytes: length => new Uint8Array(length).fill(3), resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => crypto.randomUUID() });
    for (const environmentId of ['production', 'preview']) await host.add({ target: { kind: 'inline', definition }, project,
      trigger: { kind: 'pluginEvent', enabled: true,
        eventRef: { pluginId: 'happier.machine.services', localId: 'health-check-failed' },
        sourceInstanceId: `health:${environmentId}`, sourceContractVersion: 1,
        sourceConfig: { v: 1, subject: { kind: 'environment', environmentId }, checks: [{ checkId: 'http',
          kind: { pluginId: 'happier.machine.services', localId: 'http' }, binding: { kind: 'healthCheck' },
          config: { endpoint: 'https://private-probe.test', expectStatus: 200 }, periodMs: 60000, consecutiveFailuresBeforeAlerting: 1 }] },
        displayLabel: environmentId, filter: null, maximumObservationAgeMs: null,
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
          machineId: 'observer', pluginId: 'happier.machine.services', materializationId: 'services' } } } });
    const executor = f.executor(host);
    const read = async (cursor?: string) => {
      const response = await executor.execute('workflow.subjects.list', { kind: 'healthCheck', limit: 1,
        ...(cursor ? { cursor } : {}) }, ownCaller);
      expect(response.ok).toBe(true);
      if (!response.ok) throw new Error('Expected saved check choices');
      expectDeclaredActionOutput('workflow.subjects.list', response.result);
      return WorkflowSubjectsListResultV1Schema.parse(response.result);
    };
    const first = await read();
    expect(first.subjects.map(row => row.subject)).toEqual([{ kind: 'healthCheck', serverId: 'home-one',
      sourceInstanceId: 'health:production', checkId: 'http' }]);
    expect(first.nextCursor).not.toBeNull();
    const second = await read(first.nextCursor!);
    expect(second.subjects.map(row => row.subject)).toEqual([{ kind: 'healthCheck', serverId: 'home-one',
      sourceInstanceId: 'health:preview', checkId: 'http' }]);
    expect(second.nextCursor).toBeNull();
    expect(JSON.stringify([first, second])).not.toContain('private-probe.test');
    expect(f.rows.size).toBe(2);
  });
  it('merges the authorized Team summary into the same library facts without opening another Account context', async () => {
    const { deps, actions } = fixture();
    const saved = await actions.add({ workflow, project, trigger });
    const read = createWorkflowTriggerActions({ ...deps, automations: { ...deps.automations,
      list: async input => ({ ...await deps.automations.list(input), sharedWorkflowSummaries: [{
        workflowDefinitionId: workflow, triggers: [{ kind: 'schedule' as const, schedule: trigger.schedule }], nextRunAt: 1,
      }] }),
      get: async () => { throw new Error('Team_summary_must_not_read_private_details'); },
    } });
    expect((await read.readWorkflowSummaries([workflow])).get(workflow)).toEqual({
      triggers: [{ kind: 'schedule', schedule: trigger.schedule, automationId: saved.set.automationId,
        triggerId: saved.triggerId, enabled: true, nextRunAt: 2 }, { kind: 'schedule', schedule: trigger.schedule }], nextRunAt: 1,
    });
  });
  it('uses the earliest enabled scheduler occurrence across attached sets without recomputing schedules', async () => {
    const { rows, actions } = fixture();
    const saved = await actions.add({ workflow, project, trigger });
    const row = rows.get(saved.set.automationId)!;
    const scheduled = row.triggers[0]!;
    if (scheduled.kind !== 'schedule') throw new Error('Expected schedule');
    rows.set(row.id, { ...row, triggers: [
      { ...scheduled, nextRunAt: 900 }, { ...scheduled, id: AutomationTriggerIdSchema.parse('earlier'), nextRunAt: 400 },
      { ...scheduled, id: AutomationTriggerIdSchema.parse('disabled'), enabled: false, nextRunAt: 100 },
    ] });
    rows.set('disabled-set', { ...row, id: 'disabled-set', enabled: false, triggers: [{ ...scheduled, nextRunAt: 50 }] });
    rows.set('session-set', { ...row, id: 'session-set', scopeSessionId: 'session', triggers: [{ ...scheduled, nextRunAt: 10 }] });
    expect((await actions.readWorkflowSummaries([workflow])).get(workflow)).toMatchObject({ nextRunAt: 400 });
    rows.set(row.id, { ...row, triggers: [{ ...scheduled, nextRunAt: null }] });
    expect((await actions.readWorkflowSummaries([workflow])).get(workflow)).toMatchObject({ nextRunAt: null });
  });
  it('requests compact workflowSummaries in 1 round-trip when supported and matches multi-page fallback summaries', async () => {
    const { deps, actions } = fixture();
    const saved = await actions.add({ workflow, project, trigger });
    const requests: unknown[] = [];
    const compact = createWorkflowTriggerActions({ ...deps, automations: { ...deps.automations,
      list: async input => {
        requests.push(input);
        return {
          automations: [],
          workflowSummaries: [{
            workflowDefinitionId: workflow,
            triggers: [{ kind: 'schedule' as const, schedule: trigger.schedule, automationId: saved.set.automationId,
              triggerId: saved.triggerId, enabled: true, nextRunAt: 2 }],
            nextRunAt: 2,
          }],
          nextCursor: null,
        };
      },
    } });
    const result = await compact.readWorkflowSummaries([workflow]);
    expect(requests).toEqual([{ workflowDefinitionIds: [workflow], workflowSummaries: true }]);
    expect(result).toEqual(await actions.readWorkflowSummaries([workflow]));
  });
  it('preserves cancellation instead of turning it into link unavailability', async () => {
    const { deps } = fixture();
    const controller = new AbortController();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      pullRequests: { listLinks: async () => { controller.abort(new Error('cancelled')); controller.signal.throwIfAborted(); return []; },
        attach: async () => undefined, removeTrigger: async () => undefined },
    });
    await expect(actions.list({ lifetimeSession: { sessionId: 'session-one' } }, { signal: controller.signal })).rejects.toThrow('cancelled');
  });
  it('reads one Session trigger set while the full Session list is waiting for pull request links', async () => {
    const { deps } = fixture();
    const linkRead = Promise.withResolvers<[]>();
    const linkReadStarted = Promise.withResolvers<void>();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      pullRequests: {
        listLinks: () => { linkReadStarted.resolve(); return linkRead.promise; },
        attach: async () => undefined, removeTrigger: async () => undefined,
      },
    });
    const lifetimeSession = { sessionId: 'session-one' };
    const saved = await actions.add({ lifetimeSession, target: { kind: 'workflow', ref: workflow }, trigger });
    const accountSaved = await actions.add({ workflow, project, trigger });
    const fullList = actions.list({ lifetimeSession });
    try {
      await linkReadStarted.promise;
      const readExact = (sessionId: string, automationId: string) => actions.list(
        WorkflowTriggerListRequestV1Schema.parse({ lifetimeSession: { sessionId }, automationId }),
      );
      expect(await readExact(lifetimeSession.sessionId, saved.set.automationId)).toEqual({ lifetimeSession, sets: [saved.set] });
      expect(await readExact('session-two', saved.set.automationId)).toEqual({ lifetimeSession: { sessionId: 'session-two' }, sets: [] });
      expect(await readExact(lifetimeSession.sessionId, accountSaved.set.automationId)).toEqual({ lifetimeSession, sets: [] });
    } finally {
      linkRead.resolve([]);
      await fullList;
    }
  });
  it.each(['rejected', 'unavailable', 'not-configured'] as const)('lists ordinary Session triggers when PR links are %s', async (failure) => {
    const { deps } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      ...(failure === 'not-configured' ? {} : { pullRequests: {
        listLinks: async () => { throw Object.assign(new Error(failure), { code: failure === 'rejected' ? 'denied' : 'target_unavailable',
          ...(failure === 'unavailable' ? { details: { code: 'target_unavailable', diagnostic: { reason: 'channels_session_mismatch' } } } : {}),
        }); },
        attach: async () => undefined, removeTrigger: async () => undefined,
      } }),
    });
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: workflow }, trigger });
    expect(WorkflowTriggerListResultV1Schema.parse(await actions.list({ lifetimeSession: { sessionId: 'session-one' } }))).toMatchObject({
      lifetimeSession: { sessionId: 'session-one' }, sets: [added.set], pullRequestLinks: { status: 'unavailable', code: 'target_unavailable',
        ...(failure === 'unavailable' ? { diagnostic: { reason: 'channels_session_mismatch' } } : {}),
      },
    });
  });

  it.each(['prComment', 'ciFailed'] as const)('attaches %s through the PR binding owner and returns its link', async (triggerKind) => {
    const { deps } = fixture();
    const bindings = new Map<string, { provider: 'github'; repository: string; number: number; url: string }>();
    const selected = { repository: 'happier-dev/happier', number: 42 };
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      pullRequests: {
        listLinks: async () => [...bindings.values()],
        attach: async ({ triggerId, pullRequest }) => { bindings.set(triggerId, { provider: 'github', ...pullRequest,
          url: `https://github.com/${pullRequest.repository}/pull/${pullRequest.number}` }); },
        removeTrigger: async () => undefined,
      },
    });
    const result = await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: workflow },
      trigger: { kind: triggerKind, enabled: true, pullRequest: selected } });
    expect(result.set.triggers).toMatchObject([{ kind: triggerKind, pullRequest: selected }]);
    expect(await actions.list({ lifetimeSession: { sessionId: 'session-one' } })).toMatchObject({
      lifetimeSession: { sessionId: 'session-one' }, pullRequestLinks: [{ provider: 'github', ...selected }],
    });
    await actions.remove({ automationId: result.set.automationId, triggerId: result.triggerId! });
    const afterRemoval = await actions.list({ lifetimeSession: { sessionId: 'session-one' } });
    expect(afterRemoval.sets.flatMap((set) => set.triggers)).toEqual([]);
    expect(afterRemoval.pullRequestLinks).toEqual([{ provider: 'github', ...selected, url: 'https://github.com/happier-dev/happier/pull/42' }]);
  });

  it('preserves the webhook removal warning when detaching the same set from a PR fails', async () => {
    const { deps, rows, definitions } = fixture();
    const detachFailure = Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
    const removeBinding = vi.fn(async () => { throw detachFailure; });
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      automations: { ...deps.automations,
        delete: async (id) => ({ ...await deps.automations.delete(id),
          removedRevision: 3, managedGithubRepositoryHookRemovalError: 'mcp_webhook_removal_unconfirmed' }),
      },
      pullRequests: { listLinks: async () => [], attach: async () => undefined, removeTrigger: removeBinding },
    });
    const setup = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow' as const, ref: workflow } };
    const pluginId = 'happier.mcp.events';
    const event = await actions.add({ ...setup, trigger: { ...deploymentEventTrigger,
      eventRef: { pluginId, localId: 'mcp/fixture/ready' }, sourceInstanceId: 'fixture-ready',
      sourceConfig: { serverId: 'fixture', eventName: 'ready', delivery: 'webhook' },
      observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
        machineId: project.machineId, materializationId: 'events', pluginId,
      } },
    } });
    const automationId = event.set.automationId;
    const withPr = await actions.add({ ...setup, trigger: { kind: 'prComment', enabled: true,
      pullRequest: { repository: 'happier-dev/happier', number: 42 },
    } });
    expect(withPr.set.automationId).toBe(automationId);
    expect(rows.get(automationId)?.triggers.map(trigger => trigger.kind)).toEqual(['pluginEvent', 'prComment']);

    const action = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, triggers: actions, definitions,
      runs: { execute: async () => { throw new Error('Unexpected Run write'); } } });
    const result = await action({ actionId: 'workflow.trigger.remove', input: { automationId }, context: {
      surface: 'agent', actionCaller: { kind: 'session', sessionId: 'session-one' },
    } });
    expect(result).toMatchObject({ automationId, deleted: true, removedRevision: 3 });
    expect(rows.has(automationId)).toBe(false);
    expect(removeBinding).toHaveBeenCalledWith({ sessionId: 'session-one', automationId }, expect.anything());
    expect(result).toMatchObject({ postWriteFailure: { ok: false, errorCode: 'mcp_webhook_removal_unconfirmed' } });
  });

  it.each(['binding', 'wrapped binding', 'uncoded binding', 'projection'] as const)('returns each committed PR revision when %s fails', async phase => {
    const { deps, rows, executor } = fixture();
    const pullRequest = { repository: 'happier-dev/happier', number: 42 };
    const errorCode = phase === 'wrapped binding' ? 'github_credential_unavailable'
      : phase === 'uncoded binding' ? 'action_failed'
      : phase === 'binding' ? 'target_unavailable' : 'content_unavailable';
    const details = { code: errorCode };
    const refusal = Object.assign(new Error(errorCode), { ok: false as const, code: errorCode, errorCode, error: errorCode, details });
    const bindingFailure = phase === 'wrapped binding' ? new Error('dispatch threw', { cause: refusal })
      : phase === 'uncoded binding' ? new Error('private dispatch information')
      : Object.assign(new Error(errorCode), { code: errorCode, details });
    let writes = 0;
    const bindingOperations: string[] = [];
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      automations: { ...deps.automations,
        create: async (...args) => { writes++; return deps.automations.create(...args); },
        reconcile: async (...args) => { writes++; return deps.automations.reconcile(...args); },
      },
      openPullRequestTrigger: async (...args) => {
        if (phase === 'projection') throw refusal;
        return deps.openPullRequestTrigger!(...args);
      },
      pullRequests: { listLinks: async () => [],
        attach: async ({ triggerRevision }) => { bindingOperations.push(`attach:${triggerRevision}`); throw bindingFailure; },
        removeTrigger: async () => { bindingOperations.push('remove'); throw refusal; },
      },
    });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, actionsSettings: triggerAdmissionWaiver };
    const inline = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notice',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'PR changed' } } }] });
    const execute = executor(actions).execute;
    const added = await execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-one' },
      target: { kind: 'inline', definition: inline }, trigger: { kind: 'prComment', enabled: true, pullRequest } }, context);
    const [row] = rows.values();
    expect(writes, JSON.stringify(added)).toBe(1);
    expect(row?.triggers[0]).toMatchObject({ revision: 0, enabled: true });
    const { id: automationId, triggers: [selected] } = row!;
    const triggerId = selected!.id;
    const expectReceipt = (result: unknown, revision: number, triggerRevision: number) => {
      expect(result).toMatchObject({ ok: true, result: {
        set: { automationId, revision }, triggerId, triggerRevision,
        postWriteFailure: { ok: false, errorCode, ...(phase !== 'uncoded binding' ? { details } : {}) },
      } });
    };
    expectReceipt(added, 1, 0);
    if (phase === 'uncoded binding') {
      expect(JSON.stringify(added)).not.toContain('private dispatch information');
      return;
    }
    if (phase === 'projection') return;
    for (const enabled of [false, true]) {
      const expectedRevision = enabled ? 2 : 1;
      const updated = await execute('workflow.trigger.update', { automationId, triggerId, expectedRevision, patch: { enabled } }, context);
      expect(writes).toBe(expectedRevision + 1);
      expect(rows.get(automationId)?.triggers[0]).toMatchObject({ revision: expectedRevision, enabled });
      expectReceipt(updated, expectedRevision + 1, expectedRevision);
    }
    expect(bindingOperations).toEqual(['attach:0', 'remove', 'attach:2']);
  });

  it('requires a selected or single linked PR before writing a scoped PR trigger', async () => {
    const { deps, rows, executor } = fixture();
    let links: { provider: 'github'; repository: string; number: number; url: string }[] = [];
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      pullRequests: { listLinks: async () => links, attach: async () => undefined, removeTrigger: async () => undefined },
    });
    const request = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow' as const, ref: workflow },
      trigger: { kind: 'prComment' as const, enabled: true } };
    const actionExecutor = executor(actions);
    for (const kind of ['prComment', 'ciFailed'] as const) {
      expect(await actionExecutor.execute('workflow.trigger.add', {
        ...request, trigger: { kind, enabled: true },
      }, { ...ownCaller, actionsSettings: triggerAdmissionWaiver })).toMatchObject({ ok: false, errorCode: 'pull_request_link_required' });
    }
    await expect(actions.add(request)).rejects.toMatchObject({ code: 'pull_request_link_required' });
    expect(rows.size).toBe(0);
    links = [{ provider: 'github', repository: 'happier-dev/happier', number: 42, url: 'https://github.com/happier-dev/happier/pull/42' }];
    expect((await actions.add(request)).set.triggers).toMatchObject([{ kind: 'prComment', pullRequest: { repository: links[0]!.repository, number: 42 } }]);
    links.push({ provider: 'github', repository: 'happier-dev/happier', number: 43, url: 'https://github.com/happier-dev/happier/pull/43' });
    await expect(actions.add(request)).rejects.toMatchObject({ code: 'pull_request_link_required' });
  });

  it('keeps authored Run notification registrations independent through cancellation', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions(deps);
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run finished' } } }] });
    const request = { project, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'runLifecycle' as const, enabled: true,
        source: { kind: 'workflow_run' as const, runId: 'run-one' }, condition: 'terminal' as const } };
    const first = await actions.add(request);
    const replay = await actions.add(request);
    expect(replay.triggerId).not.toBe(first.triggerId);
    expect(rows.size).toBe(2);
    expect(first.set.triggers).toMatchObject([{ kind: 'runLifecycle', remainingOccurrences: 1,
      source: request.trigger.source, condition: 'terminal' }]);
    await actions.remove({ automationId: first.set.automationId, triggerId: first.triggerId! });
    expect([...rows.values()].flatMap((row) => row.triggers).map(trigger => trigger.id)).toEqual([replay.triggerId]);
  });

  it('rearms an exhausted Run attention observation instead of acknowledging it as waiting', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions(deps);
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run needs you' } } }] });
    const request = { project, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'runLifecycle' as const, enabled: true,
        source: { kind: 'workflow_run' as const, runId: 'run-one' }, condition: 'needs_attention' as const } };
    const first = await actions.add(request);
    const retained = rows.get(first.set.automationId)!;
    rows.set(retained.id, { ...retained, triggers: retained.triggers.map(item => item.kind === 'runLifecycle'
      ? { ...item, remainingOccurrences: 0, status: { state: 'finished', runId: null } } : item) });
    const rearmed = await actions.add(request);
    expect(rearmed.triggerId).not.toBe(first.triggerId);
    expect(rearmed.set.triggers).toMatchObject([{ remainingOccurrences: 1, status: { state: 'waiting' } }]);
  });

  it('keeps authored terminal triggers independent after an execution Run resumes', async () => {
    const { deps, rows } = fixture();
    let terminal = true;
    const actions = createWorkflowTriggerActions({ ...deps, resolveRunSource: async () => ({ terminal }) });
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run finished' } } }] });
    const request = { project, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'runLifecycle' as const, enabled: true,
        source: { kind: 'execution_run' as const, machineId: 'machine-one', runId: 'run-one' }, condition: 'terminal' as const } };
    const first = await actions.add(request);
    const retained = rows.get(first.set.automationId)!;
    rows.set(retained.id, { ...retained, triggers: retained.triggers.map(item => item.kind === 'runLifecycle'
      ? { ...item, remainingOccurrences: 0, status: { state: 'finished', runId: null } } : item) });
    expect((await actions.add(request)).triggerId).not.toBe(first.triggerId);
    // The genuine source-read boundary now reports the same Run's resumed state.
    terminal = false;
    const rearmed = await actions.add(request);
    expect(rearmed.triggerId).not.toBe(first.triggerId);
    expect(rearmed.set.triggers).toMatchObject([{ remainingOccurrences: 1, status: { state: 'waiting' } }]);
  });

  it('keeps authored one-shot Session notification registrations independent through cancellation', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'This turn finished' } } }] });
    const request = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'sessionLifecycle' as const, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' }, enabled: true,
        events: ['parentTurnCompleted' as const, 'parentTurnFailed' as const, 'parentTurnCancelled' as const],
        policy: { kind: 'currentTurn' as const, sourceTurnId: 'turn-one' } } };
    const first = await actions.add(request);
    const replay = await actions.add(request);
    expect(replay.triggerId).not.toBe(first.triggerId);
    expect(rows.size).toBe(2);
    await actions.remove({ automationId: first.set.automationId, triggerId: first.triggerId! });
    expect([...rows.values()].flatMap((row) => row.triggers).map(trigger => trigger.id)).toEqual([replay.triggerId]);
  });

  it('keeps distinct lifecycle filters as explicit notification rules', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Turn finished' } } }] });
    const request = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'sessionLifecycle' as const, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' },
        enabled: true, events: ['parentTurnCompleted' as const], policy: { kind: 'firstMatch' as const },
        filter: { v: 1 as const, all: [{ field: '/changedFiles', op: 'eq' as const, value: true }] } } };
    const first = await actions.add(request);
    const other = await actions.add({ ...request, trigger: { ...request.trigger,
      filter: { v: 1, all: [{ field: '/changedFiles', op: 'eq', value: false }] } } });
    expect(other.triggerId).not.toBe(first.triggerId);
    expect([...rows.values()].flatMap(row => row.triggers)).toHaveLength(2);
  });

  it('keeps a needs-me one-shot distinct from exact-turn completion and from repeating notifications', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Needs you' } } }] });
    const request = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'sessionLifecycle' as const, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' }, enabled: true,
        events: ['userActionRequired' as const], policy: { kind: 'firstMatch' as const } } };
    const first = await actions.add(request);
    expect((await actions.add(request)).triggerId).not.toBe(first.triggerId);
    await actions.add({ ...request, trigger: { ...request.trigger, policy: { kind: 'everyMatch' } } });
    await actions.add({ ...request, trigger: { ...request.trigger, policy: { kind: 'everyMatch' } } });
    expect([...rows.values()].flatMap((row) => row.triggers)).toHaveLength(4);
  });

  it('does not acknowledge an exhausted needs-me trigger as a newly armed observation', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Needs you' } } }] });
    const request = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'sessionLifecycle' as const, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' }, enabled: true,
        events: ['userActionRequired' as const], policy: { kind: 'firstMatch' as const } } };
    const first = await actions.add(request);
    const row = [...rows.values()][0]!;
    rows.set(row.id, { ...row, triggers: row.triggers.map((item) => item.kind === 'sessionLifecycle'
      ? { ...item, remainingOccurrences: 0, status: { state: 'finished', runId: null } } : item) });
    expect((await actions.add(request)).triggerId).not.toBe(first.triggerId);
  });

  it('places a new authored notification on the currently authorized Machine', async () => {
    const { deps } = fixture();
    let machineId = 'machine-one';
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async () => ({ project: { ...project, machineId }, nativeGoalOwner: false }) });
    const notice = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [{ kind: 'action', id: 'notify',
      actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Needs you' } } }] });
    const request = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline' as const, definition: notice },
      trigger: { kind: 'sessionLifecycle' as const, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' }, enabled: true,
        events: ['userActionRequired' as const], policy: { kind: 'firstMatch' as const } } };
    const first = await actions.add(request);
    machineId = 'machine-two';
    const moved = await actions.add(request);
    expect(moved.triggerId).not.toBe(first.triggerId);
    expect(first.set.project?.machineId).toBe('machine-one');
    expect(moved.set.project?.machineId).toBe('machine-two');
  });

  it('retains Session proposal provenance when a person authorizes Account trigger replay', async () => {
    const { deps, rows } = fixture();
    const observations: ActionExecutorContext[] = [];
    const triggers = createWorkflowTriggerActions({ ...deps,
      resolveSession: async (_sessionId, caller) => {
        if (caller) observations.push(caller);
        return { project, nativeGoalOwner: false };
      },
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true } }) });
    const definitions = createWorkflowDefinitionActions({ artifactStore: {
      list: async () => ({ items: [] }), read: async () => null,
      create: async () => { throw new Error('Unexpected Artifact write'); },
      update: async () => { throw new Error('Unexpected Artifact write'); }, delete: async () => ({ ok: true }),
    }, encodeListCursor: (row) => row.artifactId, assertDefinitionWriteAllowed: async () => undefined });
    let storedRequest: ApprovalRequest | null = null;
    const publishedResults: Array<{ sessionId: string; accountId: string | undefined }> = [];
    let policyFactsAvailable = true;
    let currentTurnDepth = 0;
    const createExecutor = (
      approvalPorts: Partial<Pick<ActionExecutorDeps, 'approvalsGet' | 'approvalsUpdate'>> = {},
    ): ReturnType<typeof createActionExecutor> => createActionExecutor({ workflowAction: createWorkflowActionExecutor({
      isWorkflowFeatureEnabled: () => true, definitions, triggers,
      runs: { execute: async () => { throw new Error('Unexpected Run write'); } },
    }),
      approvalsCreate: async ({ request }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { artifactId: 'session-agent-approval' };
      },
      // Session input transport is the external publication boundary.
      sessionSendMessage: async ({ sessionId, localId, context }) => {
        publishedResults.push({ sessionId, accountId: context?.runtimeAccountId });
        return SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId });
      },
      approvalsGet: async () => storedRequest,
      approvalsUpdate: async ({ request }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { ok: true };
      },
      isApprovalExecutionOriginCurrent: async ({ origin }) => origin.caller.kind === 'session'
        && origin.caller.sessionId === 'session-one' && origin.machineId === project.machineId,
      resolveAgentStartContext: async () => policyFactsAvailable ? { ...ownCaller.agentStartContext,
        caller: { ...ownCaller.agentStartContext.caller, turnDepth: currentTurnDepth } } : null,
      observeActionExecution: async ({ context }) => { observations.push(context); },
      ...approvalPorts,
    });
    const executor = createExecutor();
    const context: ActionExecutorContext = { ...ownCaller, surface: 'cli', authority: 'account_automation',
      runtimeAccountId: 'owner', serverId: 'home-one', actionRequestId: 'session-action-request', defaultSessionId: 'untrusted-default', callerPermissionMode: 'default',
      defaultSessionMachineId: project.machineId,
      approvalOrigin: { kind: 'transcript_tool_call', sessionId: 'session-one', toolCallId: 'tool-one' },
      actionCaller: { kind: 'session', sessionId: 'session-one', starterDepth: 0, turnDepth: 0 } };
    expect(await executor.execute('workflow.trigger.list', { scope: 'account_inline' }, context)).toMatchObject({ ok: true, result: { sets: [] } });
    expect(await executor.execute('workflow.trigger.add', {
      lifetimeSession: { sessionId: 'foreign-session' }, target: { kind: 'inline', definition }, trigger,
    }, { ...context, actionsSettings: triggerAdmissionWaiver })).toMatchObject({ ok: false });
    expect(rows.size).toBe(0);
    expect(await executor.execute('workflow.trigger.add', {
      lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger,
    }, { ...context, actionsSettings: triggerAdmissionWaiver })).toMatchObject({ ok: true, result: { set: { health: 'available' } } });
    expect(rows.size).toBe(1);
    expect(observations.at(-1)).toMatchObject({ surface: 'agent', defaultSessionId: 'session-one',
      actionCaller: { kind: 'session', sessionId: 'session-one', starterDepth: 0, turnDepth: 0 } });
    policyFactsAvailable = false;
    const { agentStartContext: _agentStartContext, ...withoutDepth } = context;
    expect(await executor.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'session-one' } }, withoutDepth))
      .toMatchObject({ ok: true, result: { sets: [expect.objectContaining({ health: 'available' })] } });
    expect(await executor.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'foreign-session' } }, withoutDepth))
      .toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    policyFactsAvailable = true;
    const accountTrigger = await executor.execute('workflow.trigger.add', {
      target: { kind: 'inline', definition }, project, trigger,
    }, context);
    expect(accountTrigger.ok, JSON.stringify(accountTrigger)).toBe(true);
    expect(accountTrigger).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(rows.size).toBe(1);
    expect(storedRequest).toMatchObject({ executionOriginV1: { surface: 'agent',
      caller: { kind: 'session', sessionId: 'session-one', starterDepth: 0, turnDepth: 0 } } });
    const captured = ApprovalRequestV2Schema.parse(storedRequest);
    expect(ApprovalRequestV2Schema.safeParse({ ...captured, executionOriginV1: { ...captured.executionOriginV1,
      caller: { kind: 'session', sessionId: 'session-one' } } }).success).toBe(false);
    expect(rows.size).toBe(1);
    currentTurnDepth = 50;
    // A fresh executor retains the Session proposal's provenance. The person's
    // Account-owned replay is a new human invocation despite the exhausted Session.
    const replay = await createExecutor().execute('approval.request.decide', {
      artifactId: 'session-agent-approval', decision: 'approve',
    }, { surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner', serverId: 'home-one' });
    expect(replay, JSON.stringify(replay)).toMatchObject({ ok: true });
    expect(publishedResults).toEqual([{ sessionId: 'session-one', accountId: 'owner' }]);
    expect(rows.size).toBe(2);
    expect(storedRequest).toMatchObject({ status: 'executed', execution: { ok: true }, executionOriginV1: {
      surface: 'agent', caller: { kind: 'session', sessionId: 'session-one', starterDepth: 0, turnDepth: 0 },
    } });
    const replayContext = observations.filter((entry) => entry.bypassApprovals).at(-1);
    expect(replayContext).toMatchObject({ surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } });
    // The reviewed Session remains contextual default; the human host invocation
    // carries no restored Session start policy or caller authority.
    expect(replayContext?.defaultSessionId).toBe('session-one');
    expect(replayContext?.agentStartContext).toBeUndefined();
    expect(replayContext?.sessionAgentSpawnPolicyV1).toBeUndefined();
    policyFactsAvailable = false;
    expect(await executor.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'session-one' } }, withoutDepth))
      .toMatchObject({ ok: true, result: { sets: [expect.objectContaining({ health: 'available' })] } });
    expect(await executor.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'foreign-session' } }, withoutDepth))
      .toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    const sessionRow = [...rows.values()].find((row) => row.scopeSessionId === 'session-one')!;
    expect(await executor.execute('workflow.trigger.remove', { automationId: sessionRow.id, triggerId: sessionRow.triggers[0]!.id },
      { ...withoutDepth, actionsSettings: scopedRemovalWaiver }))
      .toMatchObject({ ok: true, result: { set: { triggers: [] } } });
  });
  it('validates and retains the selected Team before add or update', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, resolveWorkflowTeamIds: async () => ['team-one', 'team-two'] });
    for (const visibleTeamId of [undefined, null, 'ungranted']) {
      await expect(actions.add({ workflow, project, trigger, ...(visibleTeamId === undefined ? {} : { visibleTeamId }) }))
        .rejects.toMatchObject({ code: 'visible_team_not_granted' });
    }
    expect(rows.size).toBe(0);
    const added = await actions.add({ workflow, project, trigger, visibleTeamId: 'team-two' });
    expect(added.set.context?.visibleTeamId).toBe('team-two');
    await expect(actions.update({ automationId: added.set.automationId, expectedRevision: added.set.revision,
      patch: { visibleTeamId: 'ungranted' } })).rejects.toMatchObject({ code: 'visible_team_not_granted' });
    expect(rows.get(added.set.automationId)?.templateVersion).toBe(1);
    const updated = await actions.update({ automationId: added.set.automationId, expectedRevision: added.set.revision, patch: { enabled: false } });
    expect(updated.set.context?.visibleTeamId).toBe('team-two');
  });
  it('keeps a saved audience and lets its triggers be switched off after the Workflow gains or loses a Team', async () => {
    const { deps } = fixture();
    let teamIds: string[] = [];
    const actions = createWorkflowTriggerActions({ ...deps, resolveWorkflowTeamIds: async () => teamIds });
    const added = await actions.add({ workflow, project, trigger });
    const automationId = added.set.automationId;
    const triggerId = added.set.triggers[0]!.id;
    teamIds = ['team-one'];
    const off = await actions.update({ automationId, triggerId, expectedRevision: added.set.revision, patch: { enabled: false } });
    expect(off.set.context?.visibleTeamId).toBeNull();
    const second = await actions.add({ workflow, project, trigger: { ...trigger, schedule: { ...trigger.schedule, everyMs: 120_000 } } });
    expect(second.set.context?.visibleTeamId).toBeNull();
    const shared = await actions.update({ automationId, expectedRevision: second.set.revision, patch: { visibleTeamId: 'team-one' } });
    expect(shared.set.context?.visibleTeamId).toBe('team-one');
    await expect(actions.update({ automationId, expectedRevision: shared.set.revision, patch: { visibleTeamId: null } }))
      .rejects.toMatchObject({ code: 'visible_team_not_granted' });
    teamIds = [];
    const lost = await actions.update({ automationId, triggerId, expectedRevision: shared.set.revision, patch: { enabled: false } });
    expect(lost.set.context?.visibleTeamId).toBe('team-one');
  });
  it('does not project current one-shot recipes as predecessor Workflow triggers', async () => {
    const { rows, actions } = fixture();
    const added = await actions.add({ target: { kind: 'inline', definition }, project, trigger });
    const row = rows.get(added.set.automationId)!;
    rows.set(row.id, { ...row, targetType: 'newSession', executionRecipe: {
      v: 1, templateVersion: 1, template: { t: 'plain', v: { v: 1, prompt: 'Review retained prompt' } }, triggerEvidence: null,
      target: { kind: 'newSession', spawn: { executionTarget: { serverId: 'source-server', machineId: project.machineId },
        directory: { kind: 'path', path: project.directory }, agentTarget: definition.defaults!.agentTarget! } },
    } });
    const listed = await actions.list({ scope: 'account_inline' });
    expect(listed.sets).toEqual([]);
    expect(rows.get(row.id)?.executionRecipe?.v).toBe(1);
  });
  it('excludes Session-scoped rows from the Account-inline census', async () => {
    const { actions, rows } = fixture();
    const scoped = await actions.add({ target: { kind: 'inline', definition }, project, trigger });
    const row = rows.get(scoped.set.automationId)!;
    rows.set(row.id, { ...row, scopeSessionId: 'session-owned' });
    const account = await actions.add({ target: { kind: 'inline', definition }, project, trigger });
    expect((await actions.list({ scope: 'account_inline' })).sets.map((set) => set.automationId)).toEqual([account.set.automationId]);
  });
  it('reuses the workflow set without resetting its frozen run context when another trigger is added', async () => {
    const { actions, rows } = fixture();
    const first = await actions.add({ workflow, project, trigger, executionTarget: { kind: 'detached_run' }, inputs: { repository: 'repo' } });
    const second = await actions.add({ workflow, project, trigger });
    expect(rows.size).toBe(1);
    expect(second.set.automationId).toBe(first.set.automationId);
    expect(second.set.triggers).toHaveLength(2);
    expect(second.set.context).toMatchObject({ executionTarget: { kind: 'detached_run' }, inputs: { repository: 'repo' } });
  });
  it.each(['automatic', 'ask'] as const)('keeps the one-time follow-up of a shared after-deployment check in its own set with %s', async mode => {
    const environment = { serverId: `srv_${'e'.repeat(32)}`, projectSourceId: 'source', environmentId: 'production' };
    const eventRef = { ...DEPLOYMENT_RECEIPT_EVENT_REFS_V1.succeeded };
    const deployed = { kind: 'pluginEvent' as const, enabled: true, eventRef, sourceContractVersion: 1, displayLabel: 'Production',
      sourceInstanceId: 'deployments:production', filter: null, maximumObservationAgeMs: null,
      sourceConfig: { v: 1, serverId: 'home', environmentId: 'production', observingSince: 1 },
      observationTransport: { kind: 'checkpointedPull' as const, watcherMaterializationRef: { machineId: project.machineId,
        pluginId: eventRef.pluginId, materializationId: 'daemon-selected:happier.machine.services' } } };
    const f = fixture();
    const check = await f.actions.add({ workflow, project, trigger: deployed, deploymentEnvironment: environment });
    const once = { workflow, project, trigger: { kind: 'schedule' as const, enabled: true,
      schedule: { kind: 'once' as const, scheduledAt: 2_000_000_000_000 } } };
    await expect(f.actions.add({ ...once, trigger: { kind: 'schedule', enabled: true, schedule: { kind: 'interval', scheduleExpr: null, everyMs: 60_000, timezone: null } } }))
      .rejects.toMatchObject({ details: { scheduleSharing: 'already_shared' } });
    const operation = { approvedBy: { accountId: 'owner' }, parent: { actionId: 'workflow.trigger.add', input: {} }, steps: [] };
    // An approved Ask is replayed by the App, which no longer knows the Run that asked.
    const followUp = mode === 'ask' ? await f.actions.add(once) : await invokeHostReviewedChildV1({ parent: operation.parent, approvedBy: operation.approvedBy,
      context: { surface: 'workflow', authority: 'present_user', runtimeAccountId: 'owner' } as never,
      child: { action: 'workflow.trigger.add', role: 'schedule', input: once },
      workflowOnceScheduleConsent: { automationId: check.set.automationId, operation: operation as never },
      execute: (_input, context) => f.actions.add(once, context) });
    expect(followUp).toMatchObject({ set: { automationId: check.set.automationId, deploymentEnvironment: environment } });
    expect(f.rows.get(check.set.automationId)?.triggers.map(row => row.kind)).toEqual(['pluginEvent', 'schedule']);

    const g = fixture();
    await g.actions.add({ workflow, project, trigger });
    await expect(g.actions.add({ workflow, project, trigger: deployed, deploymentEnvironment: environment }))
      .rejects.toMatchObject({ details: { scheduleSharing: 'personal' } });
  });
  it.each(['production', 'staging'])('refuses an after-deployment trigger for %s that would silently join a set shared with an Environment', async watched => {
    const environment = { serverId: `srv_${'e'.repeat(32)}`, projectSourceId: 'source', environmentId: 'production' };
    const eventRef = { ...DEPLOYMENT_RECEIPT_EVENT_REFS_V1.succeeded };
    const deployed = { kind: 'pluginEvent' as const, enabled: true, eventRef, sourceContractVersion: 1, displayLabel: watched,
      sourceInstanceId: `deployments:${watched}`, filter: null, maximumObservationAgeMs: null,
      sourceConfig: { v: 1, serverId: 'home', environmentId: watched, observingSince: 1 },
      observationTransport: { kind: 'checkpointedPull' as const, watcherMaterializationRef: { machineId: project.machineId,
        pluginId: eventRef.pluginId, materializationId: 'daemon-selected:happier.machine.services' } } };
    const { enabled: _enabled, ...changed } = deployed;
    const f = fixture();
    const shared = await f.actions.add({ workflow, project, deploymentEnvironment: environment, trigger });
    await expect(f.actions.add({ workflow, project, trigger: deployed })).rejects.toMatchObject({
      code: 'invalid_input', details: { code: 'workflow_schedule_sharing_conflict', scheduleSharing: 'already_shared' } });
    await expect(f.actions.update({ automationId: shared.set.automationId, triggerId: shared.triggerId!,
      expectedRevision: f.rows.get(shared.set.automationId)!.templateVersion, patch: { trigger: changed } })).rejects.toMatchObject({
      code: 'invalid_input', details: { code: 'workflow_schedule_sharing_conflict', scheduleSharing: 'already_shared' } });
    expect(f.rows.get(shared.set.automationId)?.triggers.map(row => row.kind)).toEqual(['schedule']);

    const check = await f.actions.add({ workflow, project, deploymentEnvironment: environment, trigger: { ...deployed,
      sourceConfig: { ...deployed.sourceConfig, environmentId: 'production' } } });
    const edit = f.actions.update({ automationId: check.set.automationId, triggerId: check.triggerId!,
      expectedRevision: f.rows.get(check.set.automationId)!.templateVersion, patch: { trigger: changed } });
    // The check itself stays editable while it watches the Environment it belongs to.
    await (watched === 'production' ? expect(edit).resolves.toMatchObject({ set: { deploymentEnvironment: environment } })
      : expect(edit).rejects.toMatchObject({ details: { scheduleSharing: 'already_shared' } }));
  });
  it('checks requested schedule sharing before joining the Workflow’s existing set', async () => {
    const environment = { serverId: `srv_${'e'.repeat(32)}`, projectSourceId: 'source', environmentId: 'production' };
    const f = fixture();
    const base = { workflow, project, trigger };
    const saved = await f.actions.add({ ...base, deploymentEnvironment: environment });
    const conflict = (scheduleSharing: string) => ({
      code: 'invalid_input', details: { code: 'workflow_schedule_sharing_conflict', scheduleSharing },
    });
    await expect(f.actions.add(base)).rejects.toMatchObject(conflict('already_shared'));
    await expect(f.actions.add({ ...base, deploymentEnvironment: { ...environment, environmentId: 'other' } }))
      .rejects.toMatchObject(conflict('another_environment'));
    expect(f.rows.size).toBe(1);
    expect(f.rows.get(saved.set.automationId)?.triggers).toHaveLength(1);
    const shared = await f.actions.add({ ...base, deploymentEnvironment: environment });
    expect(shared.set.automationId).toBe(saved.set.automationId);
    expect(WorkflowTriggerWriteResultV1Schema.parse(shared).set.deploymentEnvironment).toEqual(environment);
    expect(WorkflowTriggerListResultV1Schema.parse(await f.actions.list({ automationId: shared.set.automationId })).sets)
      .toMatchObject([{ automationId: shared.set.automationId, deploymentEnvironment: environment }]);

    const g = fixture();
    const personal = await g.actions.add(base);
    await expect(g.actions.add({ ...base, deploymentEnvironment: environment })).rejects.toMatchObject(conflict('personal'));
    expect(g.rows.get(personal.set.automationId)?.triggers).toHaveLength(1);
    const joined = await g.actions.add(base);
    expect(joined.set.automationId).toBe(personal.set.automationId);
    expect(joined.set.deploymentEnvironment).toBeUndefined();
    expect(joined.set.triggers).toHaveLength(2);

    const invocation = fixture();
    const action = await invocation.actions.add({ workflow, trigger: {
      kind: 'action', enabled: true, phase: 'after', actionIds: ['session.title.set'],
    } });
    await expect(invocation.actions.add({ ...base, deploymentEnvironment: environment }))
      .rejects.toMatchObject(conflict('incompatible_placement'));
    expect(invocation.rows.size).toBe(1);
    const ordinary = await invocation.actions.add(base);
    expect(ordinary.set.automationId).not.toBe(action.set.automationId);
    expect(ordinary.set.deploymentEnvironment).toBeUndefined();
    expect(ordinary.set.triggers).toMatchObject([{ kind: 'schedule' }]);
    expect(invocation.rows.get(action.set.automationId)?.triggers).toMatchObject([{ kind: 'action' }]);

    const preview = fixture();
    const previewLink = { ...environment, previewRole: 'preview_cleanup' } as const;
    const previewSchedule = await preview.actions.add(base);
    // Preview rows come from the Environment coordinator, outside the ordinary add request.
    const previewRow = preview.rows.get(previewSchedule.set.automationId)!;
    preview.rows.set(previewRow.id, { ...previewRow, deploymentEnvironment: previewLink });
    await expect(preview.actions.add({ ...base, deploymentEnvironment: environment }))
      .rejects.toMatchObject(conflict('another_environment'));
    await expect(preview.actions.add(base)).rejects.toMatchObject(conflict('another_environment'));
    expect(preview.rows.size).toBe(1);
    expect(preview.rows.get(previewRow.id)?.triggers).toHaveLength(1);
  });
  it('keeps inline definitions only in their payload and changes machine and workspace in one set write', async () => {
    const { actions, rows } = fixture();
    const added = await actions.add({ target: { kind: 'inline', definition }, project, trigger });
    expect(rows.get(added.set.automationId)?.workflowDefinitionId).toBeNull();
    expect((await actions.list({ scope: 'account_inline' })).sets[0]?.target).toEqual({ kind: 'inline', definition });
    const updated = await actions.update({ automationId: added.set.automationId, expectedRevision: added.set.revision,
      patch: { project: { machineId: 'machine-two', directory: '/other' } } });
    expect(updated.set.project).toEqual({ machineId: 'machine-two', directory: '/other' });
    expect(rows.get(added.set.automationId)?.assignments.map((assignment) => assignment.machineId)).toEqual(['machine-two']);
    await expect(actions.update({ automationId: added.set.automationId, expectedRevision: added.set.revision, patch: { enabled: false } }))
      .rejects.toMatchObject({ code: 'currentness_conflict', details: { revision: updated.set.revision } });
    expect(rows.get(added.set.automationId)?.enabled).toBe(true);
  });
  it('shows missing sources and still removes their final trigger without deleting the Manual set', async () => {
    const { actions, rows, loseSource } = fixture();
    const added = await actions.add({ workflow, project, trigger });
    loseSource();
    expect((await actions.list({ workflow })).sets[0]?.health).toBe('source_unavailable');
    const removed = await actions.remove({ automationId: added.set.automationId, triggerId: added.triggerId! });
    expect(removed.set.triggers).toEqual([]);
    expectDeclaredActionOutput('workflow.trigger.remove', removed);
    expect(rows.size).toBe(1);
    await actions.removeForWorkflow(workflow);
    expect(rows.size).toBe(0);
  });
  it('deletes every Account and Session trigger set referencing a deleted Artifact', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    await actions.add({ workflow, project, trigger });
    await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: workflow }, trigger });
    await actions.add({ lifetimeSession: { sessionId: 'session-two' }, target: { kind: 'inline', definition }, trigger });
    await actions.removeForWorkflow(workflow);
    expect([...rows.values()]).toMatchObject([{ scopeSessionId: 'session-two', workflowDefinitionId: null }]);
  });
  it('saves an Action-only Workflow trigger with the Session scope and still enforces its work depth', async () => {
    const source = WorkflowDefinitionV1Schema.parse({ version: 1, inputs: [], blocks: [
      { kind: 'action', id: 'read-policy', actionId: 'actions.policy.get', input: {
        profiles: { kind: 'literal', value: true },
      } },
    ] });
    const { deps, rows, executor } = fixture(source);
    const { agentStartContext, ...agent } = ownCaller;
    const caller: ActionExecutorContext = { ...agent, actionCaller: agentStartContext.caller, callerPermissionMode: 'default',
      authority: 'account_automation', defaultSessionId: agentStartContext.caller.sessionId, actionsSettings: triggerAdmissionWaiver };
    let workDepthLimit = 0;
    // The remote Session can resolve its work policy without returning a launch baseline.
    const resolveAgentStartContext: NonNullable<ActionExecutorDeps['resolveAgentStartContext']> = async (_context, options) =>
      options?.purpose === 'workflow_scope' ? { ...agentStartContext, baseline: project, workDepthLimit }
        : { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
          details: { code: 'target_unavailable', reason: 'caller_agent_unavailable' } };
    const actions = createWorkflowTriggerActions({ ...deps, resolveAgentStartContext,
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
    });
    const request = { workflow, project, trigger };
    const boundary = executor(actions, { resolveAgentStartContext });
    await expect(boundary.execute('workflow.trigger.add', request, caller))
      .resolves.toMatchObject({ ok: false, errorCode: 'work_depth_exceeded' });
    expect(rows.size).toBe(0);
    workDepthLimit = 4;
    await expect(boundary.execute('workflow.trigger.add', request, caller))
      .resolves.toMatchObject({ ok: true, result: { set: { triggers: [{ enabled: true }] } } });
    expect(rows.size).toBe(1);
  });

  it('admits a manual deferred panel without preapproving its trigger authoring or exceeding Run depth', async () => {
    const { deps } = fixture();
    const source = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, blocks: [
      { kind: 'wait', id: 'choose', document: { text: 'Choose planners', references: [], attachments: [] },
        result: { kind: 'json', schema: { type: 'array', items: { type: 'string' } } } },
      { kind: 'action', id: 'panel', actionId: 'subagents.plan.start', input: {
        target: { kind: 'literal', value: { kind: 'detached' } },
        instructions: { kind: 'literal', value: 'Plan the change' },
        backendTargetKeys: { kind: 'result', producer: { blockId: 'choose', scope: { kind: 'current' } }, path: [] },
      } },
    ] });
    const admitted: string[] = [];
    const actions = createWorkflowTriggerActions({ ...deps,
      automations: { ...deps.automations, runNow: async (automationId) => {
        admitted.push(automationId); return manualReceipt(automationId);
      } },
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true,
        readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }) } }),
    });
    const caller = { ...ownCaller, agentStartContext: { ...ownCaller.agentStartContext, workDepthLimit: 1 } };
    await expect(actions.add({ target: { kind: 'inline', definition: source }, project, trigger }, caller))
      .rejects.toMatchObject({ code: 'definition_exceeds_authority' });
    const added = await actions.add({ target: { kind: 'inline', definition: source }, project, trigger });
    await expect(actions.runNow({ automationId: added.set.automationId }, caller))
      .resolves.toEqual(manualReceipt(added.set.automationId));
    await expect(actions.runNow({ automationId: added.set.automationId }, { ...caller,
      agentStartContext: { ...caller.agentStartContext, caller: { ...caller.agentStartContext.caller, turnDepth: 1 } },
    })).rejects.toMatchObject({ code: 'work_depth_exceeded' });
    expect(admitted).toEqual([added.set.automationId]);
  });

  it.each(['agent', 'host', 'birth'] as const)('checks typed Action-only trigger Session authority for its %s authorizer', async authorizer => {
    const { deps, rows } = fixture();
    const address = { serverId: 'home', sessionId: 'unrelated-session' };
    const authored = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, inputs: [{ name: 'reviewSession',
      valueType: 'json', required: true, inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments',
      actionId: 'reviews.comments.list', input: { sessionId: { kind: 'input', name: 'reviewSession', path: ['sessionId'] } } }] });
    const actions = createWorkflowTriggerActions({ ...deps, resolveMaterializer: async () => ({ effects: {
      resolveTargetAvailability: async () => true, resolveSessionTarget: async () => ({ address, machineId: project.machineId }),
      readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }),
    } }) });
    const caller = authorizer === 'host' ? { surface: 'ui' as const, authority: 'present_user' as const } : { ...ownCaller,
      defaultSessionId: 'session-one', actionCaller: { ...ownCaller.agentStartContext.caller } };
    const request = { target: { kind: 'inline' as const, definition: authored }, trigger, inputs: { reviewSession: address } };
    const pending = authorizer === 'birth'
      ? actions.prepareSessionInitialTriggers({ preparedFinalSessionId: 'prepared-session', project, initialTriggers: [request], caller })
      : actions.add({ ...request, project }, caller);
    if (authorizer !== 'host') {
      await expect(pending).rejects.toMatchObject({ code: 'subtree_denied' });
      expect(rows.size).toBe(0);
    } else {
      await expect(pending).resolves.toMatchObject({ set: { health: 'available' } });
      expect(rows.size).toBe(1);
    }
  });

  it('reuses the Run Now lifetime Session verdict for a typed leaf on the same Home', async () => {
    const { deps } = fixture();
    const sessionId = 'led-session';
    const address = { serverId: 'home', sessionId };
    const authored = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, inputs: [{ name: 'reviewSession',
      valueType: 'json', required: true, inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments',
      actionId: 'reviews.comments.list', input: { sessionId: { kind: 'input', name: 'reviewSession', path: ['sessionId'] } } }] });
    let membershipReads = 0;
    let policyReads = 0;
    let readable = true;
    let resolvedServerId = address.serverId;
    const admitted: string[] = [];
    const actions = createWorkflowTriggerActions({ ...deps,
      sessionRead: async ({ sessionIds }) => {
        membershipReads++;
        return createSessionMembershipReadFixture(sessionIds, readable ? [sessionId] : []);
      },
      automations: { ...deps.automations, runNow: async automationId => {
        admitted.push(automationId);
        return manualReceipt(automationId);
      } },
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      resolveMaterializer: async () => ({ effects: {
        resolveTargetAvailability: async () => true,
        resolveSessionTarget: async () => ({ address: { ...address, serverId: resolvedServerId }, machineId: project.machineId }),
        readActionContract: async actionId => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(actionId)))),
      } }),
    });
    const caller: ActionExecutorContext = { ...ownCaller, serverId: address.serverId, defaultSessionId: 'session-one',
      sessionListAccess: 'led_subtree', actionCaller: ownCaller.agentStartContext.caller,
      get sessionAgentSpawnPolicyV1() { policyReads++; return DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1; } };
    const { set: { automationId } } = await actions.add({ lifetimeSession: { sessionId },
      target: { kind: 'inline', definition: authored }, trigger, inputs: { reviewSession: address } });
    await expect(actions.runNow({ automationId }, caller)).resolves.toEqual(manualReceipt(automationId));
    expect(membershipReads).toBe(1);
    // One read each for membership context, lifetime admission, and Workflow leaf policy.
    expect(policyReads).toBe(3);
    resolvedServerId = 'other-home';
    const { set: foreign } = await actions.add({ lifetimeSession: { sessionId },
      target: { kind: 'inline', definition: authored }, trigger: { ...trigger, schedule: { ...trigger.schedule, everyMs: 120_000 } },
      inputs: { reviewSession: { ...address, serverId: resolvedServerId } } });
    await expect(actions.runNow({ automationId: foreign.automationId }, caller)).rejects.toMatchObject({ code: 'subtree_denied' });
    resolvedServerId = address.serverId;
    readable = false;
    await expect(actions.runNow({ automationId }, caller)).rejects.toMatchObject({ code: 'subtree_denied' });
    expect(admitted).toEqual([automationId]);
  });

  it.each(['current_only', 'birth', 'nested', 'plugin', 'mcp', 'own', 'led', 'birth_own', 'birth_led', 'human', 'wrong_caller', 'foreign_home', 'cross_machine', 'cross_machine_lifetime'] as const)(
    'admits typed trigger targets with starter authority rather than readable-child authority: %s', async scenario => {
      const f = fixture();
      const birth = scenario === 'birth' || scenario === 'birth_own' || scenario === 'birth_led';
      const crossMachine = scenario === 'cross_machine' || scenario === 'cross_machine_lifetime';
      const address = { serverId: scenario === 'foreign_home' ? 'other-home' : 'home',
        sessionId: scenario === 'own' || scenario === 'birth_own' || scenario === 'foreign_home' ? 'session-one' : 'readable-child' };
      const child = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, inputs: [{ name: 'reviewSession',
        valueType: 'json', required: true, inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments',
        actionId: 'reviews.comments.list', input: { sessionId: { kind: 'input', name: 'reviewSession', path: ['sessionId'] } } }] });
      const pluginRef = 'plugin:external.workflow/review';
      const authored = scenario === 'nested' ? WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, blocks: [{
        kind: 'workflow', id: 'child', workflowRef: pluginRef, input: { reviewSession: { kind: 'literal', value: address } },
      }] }) : child;
      const sessionList: NonNullable<ActionExecutorDeps['sessionList']> = async () => markSessionListQueryResultV1({
        sessions: [{ id: address.sessionId, active: false, presence: 'offline', updatedAt: 1 }],
        nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false,
      });
      const sessionRead: NonNullable<ActionExecutorDeps['sessionRead']> = async ({ sessionIds }) => createSessionMembershipReadFixture(sessionIds, [address.sessionId]);
      const caller: ActionExecutorContext = scenario === 'human'
        ? { surface: 'ui', authority: 'present_user', serverId: 'home', actionCaller: { kind: 'host' } }
        : { ...ownCaller, serverId: 'home', defaultSessionId: 'session-one', defaultSessionMachineId: project.machineId,
          authority: 'account_automation', callerPermissionMode: 'default', surface: scenario === 'mcp' ? 'mcp' : 'agent',
          actionCaller: { ...ownCaller.agentStartContext.caller },
          sessionListAccess: scenario === 'led' || scenario === 'birth_led' || crossMachine ? 'led_subtree' : 'current_session',
          ...(crossMachine ? { machineDriveReach: { kind: 'own_machine' as const } } : {}),
          // Captured readable/led facts cannot broaden the host's current-only start grant.
          agentStartContext: { ...ownCaller.agentStartContext, ledSubtreeSessionIds: [address.sessionId],
            ...(scenario === 'wrong_caller' ? { caller: { ...ownCaller.agentStartContext.caller, sessionId: 'another-caller' } } : {}) },
        };
      const pluginSources = () => [{ workflow: pluginRef, pluginId: 'external.workflow', version: '1', title: 'Review', definition: child }];
      const actions = createWorkflowTriggerActions({ ...f.deps, sessionList, sessionRead,
        resolveSession: async () => ({ project: scenario === 'cross_machine_lifetime' ? { ...project, machineId: 'other-machine' } : project, nativeGoalOwner: false }),
        resolveWorkflow: async ref => {
          const resolved = await resolveWorkflowDefinitionRefV1(ref, { readPluginWorkflows: pluginSources });
          if (!resolved) throw new Error('source_unavailable');
          return resolved;
        },
        resolveMaterializer: async () => ({ effects: {
          readWorkflowDefinition: async () => ({ definition: child, sourceKey: pluginRef, version: '1' }),
          resolveTargetAvailability: async () => true,
          resolveSessionTarget: async () => ({ address, machineId: crossMachine ? 'other-machine' : project.machineId }),
          readActionContract: async actionId => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(actionId)))),
        } }),
      });
      if (scenario === 'current_only' || scenario === 'birth') {
        // Deliberately keep the real read owner permissive: borrowing its Action
        // identity to populate starter witnesses must fail this composed test.
        await expect(resolveActionCurrentSessionScopeFailure('reviews.comments.list', address, caller,
          { sessionId: 'current_session' }, { sessionList, sessionRead })).resolves.toBeNull();
      }
      const target = scenario === 'plugin' ? { kind: 'workflow' as const, ref: pluginRef }
        : { kind: 'inline' as const, definition: authored };
      const request = { target, trigger, ...(scenario === 'nested' ? {} : { inputs: { reviewSession: address } }) };
      const positive = ['own', 'led', 'birth_own', 'birth_led', 'human'].includes(scenario);
      if (birth) {
        const pending = actions.prepareSessionInitialTriggers({ preparedFinalSessionId: 'prepared-session', project, initialTriggers: [request], caller });
        if (positive) {
          const prepared = await pending;
          expect(SessionInitialTriggerAdmissionV1Schema.parse(prepared[0])).toMatchObject({ executionRecipe: { v: 2 } });
          expect(AutomationStoredWorkflowDefinitionRecipeV2Schema.parse(prepared[0]?.executionRecipe))
            .toMatchObject({ workflow: { t: 'plain', v: { inputs: { reviewSession: address } } } });
        } else await expect(pending).rejects.toMatchObject({ code: 'subtree_denied' });
        expect(f.rows.size).toBe(0);
        return;
      }
      const result = await f.executor(actions, { resolveAgentStartContext: async () => ownCaller.agentStartContext })
        .execute('workflow.trigger.add', { ...request, lifetimeSession: { sessionId: scenario === 'cross_machine_lifetime' ? address.sessionId : 'session-one' } }, { ...caller, actionsSettings: triggerAdmissionWaiver });
      if (!positive) {
        expect(result).toMatchObject({ ok: false, errorCode: scenario === 'wrong_caller' ? 'target_unavailable'
          : crossMachine ? 'machine_reach_denied' : 'subtree_denied' });
        expect(f.rows.size).toBe(0);
        return;
      }
      expect(result).toMatchObject({ ok: true, result: { set: { health: 'available' } } });
      expect(f.rows.size).toBe(1);
      const recipe = AutomationStoredWorkflowDefinitionRecipeV2Schema.parse([...f.rows.values()][0]?.executionRecipe);
      expect(recipe).toMatchObject({ workflow: { t: 'plain', v: { inputs: { reviewSession: address }, inlineDefinition: child } } });
      expect(WorkflowTriggerListResultV1Schema.parse(await actions.list({ lifetimeSession: { sessionId: 'session-one' } }, caller)).sets)
        .toMatchObject([{ context: { inputs: { reviewSession: address } } }]);
    });

  it('admits the exact human-approved review target without widening the proposing Session authority', async () => {
    const f = fixture();
    const address = { serverId: 'home', sessionId: 'unrelated-session' };
    const authored = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {}, inputs: [{ name: 'reviewSession',
      valueType: 'json', required: true, inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments',
      actionId: 'reviews.comments.list', input: { sessionId: { kind: 'input', name: 'reviewSession', path: ['sessionId'] } } }] });
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveMaterializer: async () => ({ effects: {
      resolveTargetAvailability: async () => true, resolveSessionTarget: async () => ({ address, machineId: project.machineId }),
      readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }),
    } }) });
    let storedRequest: ApprovalRequest | null = null;
    const publishedResults: Array<{ sessionId: string; accountId: string | undefined }> = [];
    const executor = f.executor(actions, {
      approvalsCreate: async ({ request }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { artifactId: 'review-target-approval' };
      },
      // Session input transport is the external publication boundary.
      sessionSendMessage: async ({ sessionId, localId, context }) => {
        publishedResults.push({ sessionId, accountId: context?.runtimeAccountId });
        return SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId });
      },
      approvalsGet: async () => storedRequest,
      approvalsUpdate: async ({ request }) => {
        storedRequest = ApprovalRequestV2Schema.parse(JSON.parse(JSON.stringify(request)));
        return { ok: true };
      },
      isApprovalExecutionOriginCurrent: async ({ origin }) => origin.serverId === 'home'
        && origin.caller.kind === 'session' && origin.caller.sessionId === 'session-one',
    });
    const caller: ActionExecutorContext = { ...ownCaller, runtimeAccountId: 'owner', serverId: 'home', defaultSessionId: 'session-one',
      defaultSessionMachineId: project.machineId, authority: 'account_automation', callerPermissionMode: 'default',
      actionRequestId: 'review-target-request', actionCaller: { ...ownCaller.agentStartContext.caller } };
    const request = { target: { kind: 'inline' as const, definition: authored }, project, trigger, inputs: { reviewSession: address } };
    await expect(actions.add(request, caller)).rejects.toMatchObject({ code: 'subtree_denied' });
    expect(await executor.execute('workflow.trigger.add', request, caller))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.size).toBe(0);
    expect(storedRequest).toMatchObject({ actionArgs: { inputs: { reviewSession: address } }, executionOriginV1: {
      caller: { kind: 'session', sessionId: 'session-one' },
    } });
    expect(await executor.execute('approval.request.decide', { artifactId: 'review-target-approval', decision: 'reject' }, {
      surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner', serverId: 'home', actionCaller: { kind: 'host' },
    })).toMatchObject({ ok: true });
    expect(storedRequest).toMatchObject({ status: 'rejected' });
    expect(f.rows.size).toBe(0);
    expect(publishedResults).toEqual([{ sessionId: 'session-one', accountId: 'owner' }]);
    publishedResults.length = 0;
    expect(await executor.execute('workflow.trigger.add', request, { ...caller, actionRequestId: 'review-target-reproposal' }))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.size).toBe(0);
    expect(await executor.execute('approval.request.decide', { artifactId: 'review-target-approval', decision: 'approve' }, caller))
      .toMatchObject({ ok: false });
    expect(f.rows.size).toBe(0);
    const replay = await executor.execute('approval.request.decide', { artifactId: 'review-target-approval', decision: 'approve' }, {
      surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner', serverId: 'home', actionCaller: { kind: 'host' },
    });
    expect(replay, JSON.stringify(replay)).toMatchObject({ ok: true });
    expect(publishedResults).toEqual([{ sessionId: 'session-one', accountId: 'owner' }]);
    expect([...f.rows.values()]).toMatchObject([{ executionRecipe: { v: 2,
      workflow: { t: 'plain', v: { inputs: { reviewSession: address } } },
    } }]);
    expect(storedRequest).toMatchObject({ status: 'executed', execution: { ok: true }, executionOriginV1: {
      caller: { kind: 'session', sessionId: 'session-one' },
    } });
    await expect(actions.add(request, caller)).rejects.toMatchObject({ code: 'subtree_denied' });
  });

  it('admits Account agent add/update through the same materialized ORC trigger policy', async () => {
    const { deps, rows } = fixture();
    const admitted: string[] = [];
    const actions = createWorkflowTriggerActions({ ...deps,
      automations: { ...deps.automations, runNow: async (automationId) => {
        admitted.push(automationId); return manualReceipt(automationId);
      } },
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true } }) });
    const added = await actions.add({ target: { kind: 'inline', definition }, project, trigger }, ownCaller);
    expect(added.set.health).toBe('available');
    const retained = rows.get(added.set.automationId);
    await expect(actions.runNow({ automationId: added.set.automationId }, ownCaller))
      .resolves.toEqual(manualReceipt(added.set.automationId));
    await expect(actions.runNow({ automationId: added.set.automationId }, { ...ownCaller,
      agentStartContext: { ...ownCaller.agentStartContext, caller: { ...ownCaller.agentStartContext.caller, turnDepth: 4 } },
    })).rejects.toMatchObject({ code: 'work_depth_exceeded' });
    expect(admitted).toEqual([added.set.automationId]);
    expect(rows.get(added.set.automationId)).toBe(retained);
    const updated = await actions.update({ automationId: added.set.automationId, expectedRevision: added.set.revision,
      patch: { enabled: false } }, ownCaller);
    expect(updated.set.enabled).toBe(false);
    await expect(actions.add({ workflow, project, trigger }, { ...ownCaller,
      agentStartContext: { ...ownCaller.agentStartContext, caller: { ...ownCaller.agentStartContext.caller, turnDepth: 4 } },
    })).rejects.toMatchObject({ code: 'work_depth_exceeded' });
    expect(rows.size).toBe(1);
  });
  it('keeps transient source reads retryable in the trigger list', async () => {
    const { deps } = fixture();
    const actions = createWorkflowTriggerActions(deps);
    await actions.add({ workflow, project, trigger });
    const failure = Object.assign(new Error('Home unavailable'), { code: 'ECONNRESET' });
    const reader = createWorkflowTriggerActions({ ...deps, resolveWorkflow: async () => { throw failure; } });
    await expect(reader.list({ workflow })).rejects.toBe(failure);
    await expect(reader.list(WorkflowTriggerListRequestV1Schema.parse({ scope: 'account_source_unavailable' }))).rejects.toBe(failure);
  });
  it('keeps other Automations readable when the assigned plugin Workflow Machine is offline', async () => {
    const { deps } = fixture();
    const pluginRef = 'plugin:external.workflow/weekly-review';
    let reachable = true;
    const readPluginWorkflows = vi.fn(async () => {
      if (!reachable) throw new RpcError('Machine offline', 'machine_offline');
      return [{ workflow: pluginRef, pluginId: 'external.workflow', version: '1', title: 'Weekly review', definition }];
    });
    const actions = createWorkflowTriggerActions({ ...deps, resolveWorkflow: async (ref, selection) => {
      if (ref !== pluginRef) return deps.resolveWorkflow(ref);
      expect(selection?.project?.machineId).toBe(project.machineId);
      const source = await resolveWorkflowDefinitionRefV1(ref, { readPluginWorkflows });
      if (!source) throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' });
      return source;
    } });
    const saved = await actions.add({ workflow: pluginRef, project, trigger });
    const independent = await actions.add({ target: { kind: 'inline', definition }, project, trigger });
    reachable = false;
    readPluginWorkflows.mockClear();

    const list = WorkflowTriggerListResultV1Schema.parse(await actions.list({ scope: 'account_all' }));
    expect(list.sets).toEqual(expect.arrayContaining([
      expect.objectContaining({ automationId: saved.set.automationId, sourceUnavailableCode: 'machine_offline' }),
      expect.objectContaining({ automationId: independent.set.automationId, health: 'available' }),
    ]));
    expect(readPluginWorkflows).toHaveBeenCalledOnce();
    expect(await actions.list({ scope: 'account_source_unavailable' })).toEqual({ sets: [] });

    reachable = true;
    const reopened = await actions.list({ automationId: saved.set.automationId });
    expect(reopened.sets).toMatchObject([{ automationId: saved.set.automationId, health: 'available' }]);
    expect(reopened.sets[0]).not.toHaveProperty('sourceUnavailableCode');
  });
  it('uses the Automation owner filters for workflow, inline and scoped reads and deletion', async () => {
    const { deps } = fixture();
    const inputs: unknown[] = [];
    const actions = createWorkflowTriggerActions({ ...deps, automations: { ...deps.automations,
      list: async (input) => { inputs.push(input); return { automations: [], nextCursor: null }; },
      listDetails: async (input) => { inputs.push(input); return { automations: [], nextCursor: null }; } },
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    await actions.list({ workflow });
    await actions.list({ scope: 'account_inline' });
    await actions.list({ lifetimeSession: { sessionId: 'session-one' } });
    await actions.removeForWorkflow(workflow);
    expect(inputs).toEqual([{ workflowDefinitionId: workflow }, { scope: 'account_inline' },
      { scopeSessionId: 'session-one' }, { workflowDefinitionId: workflow }]);
  });
  it('reads only selected Automation IDs for an inline list and retains inline eligibility', async () => {
    const f = fixture();
    const selected = await f.actions.add({ target: { kind: 'inline', definition }, project, trigger });
    const saved = await f.actions.add({ workflow, project, trigger });
    const unrelated = { ...f.rows.get(selected.set.automationId)!, id: 'unrelated-inline' };
    f.rows.set(unrelated.id, unrelated);
    const listDetails = vi.fn(async (input) => {
      const query = AutomationDefinitionDetailsRequestSchema.parse({ ...input, details: true });
      return AutomationDefinitionDetailsResponseSchema.parse({
        automations: [...f.rows.values()].filter(row => query.automationIds?.includes(row.id)), nextCursor: null,
      });
    });
    const actions = createWorkflowTriggerActions({ ...f.deps, automations: { ...f.deps.automations, listDetails } });
    const automationIds = [selected.set.automationId, saved.set.automationId];
    const exact = WorkflowTriggerListRequestV1Schema.safeParse({ scope: 'account_inline', automationIds });
    expect(exact.success).toBe(true);
    if (!exact.success) return;
    expect((await actions.list(exact.data)).sets.map(set => set.automationId)).toEqual([selected.set.automationId]);
    expect(listDetails.mock.calls).toEqual([[{ automationIds }]]);

    listDetails.mockClear();
    const empty = WorkflowTriggerListRequestV1Schema.parse({ scope: 'account_inline', automationIds: [] });
    expect(await actions.list(empty)).toEqual({ sets: [] });
    expect(listDetails).not.toHaveBeenCalled();
  });
  it.each(['plain', 'e2ee'] as const)('loads only unavailable saved Account trigger bodies for Library cleanup (%s)', async mode => {
    const f = fixture();
    const encryption: AdmittedAutomationAccountEncryptionV1 = mode === 'plain'
      ? { kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }
      : { kind: 'available', witness: { mode: 'e2ee', version: 1, contentKeyFingerprint: 'current' },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
          material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    const queries: unknown[] = [];
    const bodies: string[] = [];
    let sourceReads = 0;
    let nextId = 0;
    const host = createAccountWorkflowTriggerActions({ automations: { ...f.deps.automations,
      list: async input => {
        queries.push(input);
        const page = await f.deps.automations.list(input);
        return { ...page, automations: page.automations.filter(row => !row.scopeSessionId && row.workflowDefinitionId != null) };
      },
      listDetails: async input => {
        queries.push(input);
        const page = await f.deps.automations.listDetails(input);
        const selected = input.scope === 'account_saved' ? page.automations.filter(row => !row.scopeSessionId
          && input.workflowDefinitionIds?.includes(row.workflowDefinitionId ?? '')) : page.automations;
        bodies.push(...selected.map(row => row.id));
        return { ...page, automations: selected };
      } }, resolveEncryption: async () => encryption, randomBytes: length => new Uint8Array(length).fill(3),
      resolveWorkflow: async ref => { sourceReads++; return f.deps.resolveWorkflow(ref); },
      resolveWorkflowTeamIds: f.deps.resolveWorkflowTeamIds,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });
    const healthy = await host.add({ workflow, project, trigger });
    const gone = { set: { automationId: '00000000-0000-4000-8000-999999999999' } };
    const inline = await host.add({ target: { kind: 'inline', definition }, project, trigger });
    const goneRef = '22222222-2222-4222-8222-222222222222';
    const goneRow = { ...f.rows.get(healthy.set.automationId)!, id: gone.set.automationId, workflowDefinitionId: goneRef };
    f.rows.set(goneRow.id, goneRow);
    f.rows.set('session-copy', { ...goneRow, id: 'session-copy', scopeSessionId: 'session-one' });
    expect((await host.list({ scope: 'account_all' })).sets.map(set => set.automationId).sort())
      .toEqual([healthy.set.automationId, gone.set.automationId, inline.set.automationId, 'session-copy'].sort());
    expect(bodies).toHaveLength(4);
    bodies.length = 0;
    queries.length = 0;
    sourceReads = 0;
    const result = await host.list(WorkflowTriggerListRequestV1Schema.parse({ scope: 'account_source_unavailable' }));
    expect(result.sets).toMatchObject([{ automationId: gone.set.automationId, health: 'source_unavailable' }]);
    expect(result.sets).toHaveLength(1);
    expect(result.sets[0]).not.toHaveProperty('context');
    expect(bodies).toEqual([gone.set.automationId]);
    expect(queries).toEqual([{ scope: 'account_saved' }, { scope: 'account_saved', workflowDefinitionIds: [goneRef] }]);
    expect(sourceReads).toBe(2);
    if (mode === 'e2ee') {
      const recipe = goneRow.executionRecipe;
      if (recipe?.v !== 2) throw new Error('Expected a current retained recipe');
      f.rows.set(goneRow.id, { ...goneRow, executionRecipe: { ...recipe, workflow: { t: 'plain', v: {
        workspace: { directory: project.directory }, executionTarget: { kind: 'session' },
      } } } });
      await expect(host.list(WorkflowTriggerListRequestV1Schema.parse({ scope: 'account_source_unavailable' })))
        .rejects.toMatchObject({ code: 'content_unavailable' });
      f.rows.set(goneRow.id, goneRow);
    }
    await host.remove({ automationId: gone.set.automationId });
    expect(f.rows.has(gone.set.automationId)).toBe(false);
    bodies.length = 0;
    sourceReads = 0;
    expect((await host.list({ scope: 'account_source_unavailable' })).sets).toEqual([]);
    expect(bodies).toEqual([]);
    expect(sourceReads).toBe(1);
  });
  it('refuses agent writes when materialized trigger policy is absent', async () => {
    const { actions, rows } = fixture();
    await expect(actions.add({ target: { kind: 'inline', definition }, project, trigger }, { surface: 'agent' }))
      .rejects.toMatchObject({ code: 'target_unavailable' });
    expect(rows.size).toBe(0);
  });
  it('attaches, lists, updates and removes scoped triggers using the authorized Session placement', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const scopedDefinition = WorkflowDefinitionV1Schema.parse({ ...definition,
      defaults: { ...definition.defaults, conversation: { kind: 'origin_session' } } });
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one', onComplete: { kind: 'originating_session' } }, target: { kind: 'inline', definition: scopedDefinition }, trigger,
       });
    expectDeclaredActionOutput('workflow.trigger.add', added);
    expect(rows.get(added.set.automationId)).toMatchObject({ scopeSessionId: 'session-one', assignments: [{ machineId: project.machineId }] });
    expect(added.set.context).toMatchObject({ workspace: { directory: project.directory }, onComplete: { kind: 'originating_session' } });
    expect(added.set.destinations).toMatchObject({ targetSessionIds: ['session-one'] });
    expectDeclaredActionOutput('workflow.trigger.list', await actions.list({ lifetimeSession: { sessionId: 'session-one' } }));
    const empty = await actions.list({ lifetimeSession: { sessionId: 'session-other' } });
    expect(empty.sets).toEqual([]);
    expectDeclaredActionOutput('workflow.trigger.list', empty);
    expect((await actions.list({ scope: 'account_inline' })).sets).toEqual([]);
    const updated = await actions.update({ automationId: added.set.automationId, triggerId: added.triggerId!, expectedRevision: added.set.revision,
      patch: { enabled: false } });
    expect(updated.set.triggers[0]?.enabled).toBe(false);
    expectDeclaredActionOutput('workflow.trigger.update', updated);
    expectDeclaredActionOutput('workflow.trigger.remove', await actions.remove({ automationId: added.set.automationId, triggerId: added.triggerId! }));
    expect((await actions.list({ lifetimeSession: { sessionId: 'session-one' } })).sets[0]?.triggers).toEqual([]);
  });
  it('deletes an empty Session trigger set through the Account Action and strict receipt reader', async () => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger });
    await actions.remove({ automationId: added.set.automationId, triggerId: added.triggerId! });
    const result = await f.executor(actions).execute('workflow.trigger.remove', { automationId: added.set.automationId }, {
      surface: 'ui', authority: 'present_user', actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: {},
        approvalWaivedSurfaces: { 'workflow.trigger.remove': ['ui'] } }),
    });
    expect(result).toMatchObject({ ok: true, result: { automationId: added.set.automationId, deleted: true } });
    if (!result.ok) throw new Error(result.errorCode);
    expect(WorkflowTriggerRemoveResultV1Schema.parse(result.result)).toEqual({ automationId: added.set.automationId, deleted: true });
    expect(f.rows.has(added.set.automationId)).toBe(false);
  });
  it('executes approved CLI deletion of an empty Session trigger set through the same owner', async () => {
    const f = fixture();
    const actions = createWorkflowTriggerActions({ ...f.deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger });
    await actions.remove({ automationId: added.set.automationId, triggerId: added.triggerId! });
    let approval: ApprovalRequest | null = null;
    const settings = ActionsSettingsV1Schema.parse({ v: 1,
      actions: { 'workflow.trigger.remove': { approvalRequiredSurfaces: ['cli'] } } });
    const executor = f.executor(actions, {
      readActionsSettings: () => settings,
      approvalsCreate: async ({ request }) => { approval = request; return { artifactId: 'remove-approval' }; },
      approvalsGet: async () => approval,
      approvalsUpdate: async ({ request }) => { approval = request; return { ok: true }; },
      isApprovalExecutionOriginCurrent: async ({ origin }) => origin.serverId === 'home'
        && origin.accountId === 'owner' && origin.caller.kind === 'host',
    });
    const context = { surface: 'cli' as const, authority: 'present_user' as const, serverId: 'home',
      runtimeAccountId: 'owner', actionRequestId: 'remove-request', actionCaller: { kind: 'host' as const } };
    expect(await executor.execute('workflow.trigger.remove', { automationId: added.set.automationId }, context))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.has(added.set.automationId)).toBe(true);
    expect(await executor.execute('approval.request.decide', { artifactId: 'remove-approval', decision: 'approve' }, context))
      .toMatchObject({ ok: true });
    const terminal = ApprovalRequestV2Schema.parse(approval);
    expect(terminal).toMatchObject({ status: 'executed', execution: { ok: true,
      result: { automationId: added.set.automationId, deleted: true } } });
    expect(f.rows.has(added.set.automationId)).toBe(false);
  });
  it('keeps Session scope authority when whole-set removal crosses the workflow Action adapter', async () => {
    const f = fixture();
    const triggers = createWorkflowTriggerActions({ ...f.deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const added = await triggers.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger });
    const action = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, triggers, definitions: f.definitions,
      runs: { execute: async () => { throw new Error('Unexpected Run write'); } } });
    const input = { automationId: added.set.automationId };
    expect(await action({ actionId: 'workflow.trigger.remove', input, context: {
      surface: 'agent', actionCaller: { kind: 'session', sessionId: 'unrelated-session' },
    } })).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
    expect(f.rows.has(added.set.automationId)).toBe(true);
    expect(await action({ actionId: 'workflow.trigger.remove', input, context: {
      surface: 'agent', actionCaller: { kind: 'session', sessionId: 'session-one' },
    } })).toMatchObject({ automationId: added.set.automationId, deleted: true });
    expect(f.rows.has(added.set.automationId)).toBe(false);
  });
  it('refuses native Keep going for humans and agents and never accepts caller placement', async () => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, resolveSession: async () => ({ project, nativeGoalOwner: true }) });
    for (const caller of [undefined, ownCaller]) {
      await expect(actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: 'builtin:keep-going' }, trigger }, caller))
        .rejects.toMatchObject({ code: 'native_goal_owner' });
    }
    const unauthorizedPlacement = { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline' as const, definition }, trigger,
      project: { machineId: 'elsewhere', directory: '/elsewhere' } };
    await expect(actions.add(unauthorizedPlacement)).rejects.toMatchObject({ code: 'invalid_input',
      details: { code: 'session_trigger_project_mismatch' } });
    const cloudPlacement = { ...unauthorizedPlacement, project: { directory: '~' as const,
      sessionPlacement: { kind: 'preset' as const, homeId: 'home', presetId: 'preset-one' } } };
    await expect(actions.add(cloudPlacement)).rejects.toMatchObject({ code: 'invalid_input',
      details: { code: 'session_trigger_project_mismatch' } });
    expect(rows.size).toBe(0);
  });
  it.each([
    ['refused', { status: 'refused', code: 'role_policy_unenforceable', surface: 'native_execution_run' }],
    ['enforceable', { status: 'enforceable', surface: 'retained_agent_session' }],
    ['undecidable', { status: 'undecidable' }],
    ['older host omitted the decision', undefined],
  ] as const)('settles Keep going admission when Role policy is %s', async (label, rolePolicy) => {
    const { deps, rows, executor } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      resolveSession: async (_sessionId, _caller, options) => ({
        project, nativeGoalOwner: false,
        ...(options?.rolePolicy && rolePolicy ? { rolePolicy } : {}),
      }),
    });
    const result = await executor(actions).execute('workflow.trigger.add', {
      lifetimeSession: { sessionId: 'session-one' },
      target: { kind: 'workflow', ref: 'builtin:keep-going' },
      inputs: { secondOpinion: label === 'enforceable' },
      trigger: { kind: 'sessionLifecycle', enabled: true,
        subject: { kind: 'session', serverId: 'portable-home', sessionId: 'session-one' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } },
    }, { surface: 'ui', authority: 'present_user', actionsSettings: triggerAdmissionWaiver });
    if (rolePolicy?.status === 'refused') {
      expect(result).toMatchObject({ ok: false, errorCode: rolePolicy.code });
      expect(rows.size).toBe(0);
    } else {
      expect(result).toMatchObject({ ok: true, result: { set: { scopeSessionId: 'session-one' } } });
      expect(rows.size).toBe(1);
      expect([...rows.values()][0]?.triggers).toMatchObject([{ enabled: true }]);
    }
  });
  it('reads and removes scoped triggers without requiring a reachable native goal control', async () => {
    const { deps } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, resolveSession: async (_sessionId, _caller, options) => {
      // The Session transport is reachable, but its opened-runtime RPC is not.
      if (options?.checkNativeGoalOwner !== false) throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
      return { project, nativeGoalOwner: null };
    } });
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger });
    expect((await actions.list({ lifetimeSession: { sessionId: 'session-one' } })).sets).toHaveLength(1);
    expect((await actions.remove({ automationId: added.set.automationId, triggerId: added.triggerId! })).set.triggers).toEqual([]);
    await expect(actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: 'builtin:keep-going' }, trigger }))
      .rejects.toMatchObject({ code: 'target_unavailable' });
  });
  it.each(['prComment', 'ciFailed'] as const)('refuses native scoped %s without the Channel binding owner', async kind => {
    const { deps, rows } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, pullRequests: undefined,
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const selected = AutomationPullRequestTriggerSchema.parse({ kind,
      pullRequest: { repository: 'happier-dev/happier', number: 42 } });
    await expect(actions.add({ lifetimeSession: { sessionId: 'session-one' },
      target: { kind: 'inline', definition }, trigger: { ...selected, enabled: true } }))
      .rejects.toMatchObject({ code: 'target_unavailable' });
    expect(rows.size).toBe(0);
  });
  it('admits direct own-session agent writes through ORC and denies unrelated Session writes', async () => {
    const { deps, rows, executor } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, resolveSession: async () => ({ project, nativeGoalOwner: false }),
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true } }) });
    const caller = ownCaller;
    const boundary = executor(actions);
    expect(await boundary.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'unrelated' }, target: { kind: 'inline', definition }, trigger }, { ...caller, actionsSettings: triggerAdmissionWaiver }))
      .toMatchObject({ ok: false, errorCode: 'subtree_denied' });
    expect(await boundary.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger }, { ...{
      ...caller, agentStartContext: { ...caller.agentStartContext, caller: { ...caller.agentStartContext.caller, turnDepth: 4 } },
    }, actionsSettings: triggerAdmissionWaiver })).toMatchObject({ ok: false, errorCode: 'work_depth_exceeded' });
    expect(rows.size).toBe(0);
    expect(await boundary.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger }, { ...caller, actionsSettings: triggerAdmissionWaiver }))
      .toMatchObject({ ok: true, result: { set: { health: 'available' } } });
  });
  it.each(['read', 'read_after_await', 'read_after_projection', 'account_read', 'write', 'sealed_write', 'update', 'sealed_update'] as const)('admits a led Session once per trigger Action and applies withdrawal at the next admission: %s', async (operation) => {
    const { deps, rows, executor } = fixture();
    let accessible = true;
    let revokeDuringRead = false;
    let corpusReads = 0;
    const currentCorpus = {
      sessionRead: async ({ sessionIds }: Parameters<NonNullable<ActionExecutorDeps['sessionRead']>>[0]) => {
        corpusReads += 1;
        return createSessionMembershipReadFixture(sessionIds, accessible ? ['report'] : []);
      },
    };
    const actions = createWorkflowTriggerActions({ ...deps, ...currentCorpus,
      automations: { ...deps.automations, listDetails: async input => {
        const page = await deps.automations.listDetails(input);
        if (revokeDuringRead) accessible = false;
        return page;
      } },
      resolveSession: async () => {
        if (revokeDuringRead) accessible = false;
        return { project, nativeGoalOwner: false };
      },
      resolveMaterializer: async () => {
        if (operation === 'write' || operation === 'update') accessible = false;
        return { effects: { resolveTargetAvailability: async () => true } };
      },
      sealContext: async (input) => {
        if (operation === 'sealed_write' || operation === 'sealed_update') accessible = false;
        return deps.sealContext(input);
      },
      openContext: async (row) => {
        if (operation === 'read_after_projection') accessible = false;
        return deps.openContext(row);
      },
    });
    const boundary = executor(actions);
    const caller = { ...ownCaller, defaultSessionId: 'session-one',
      agentStartContext: { ...ownCaller.agentStartContext, ledSubtreeSessionIds: ['report'] } };
    expect(await boundary.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'report' } }, caller))
      .toMatchObject({ ok: true, result: { lifetimeSession: { sessionId: 'report' }, sets: [] } });
    // Exact membership is independent of active/archived list partitions.
    expect(corpusReads).toBe(1);
    corpusReads = 0;
    if (operation === 'read' || operation === 'read_after_await' || operation === 'read_after_projection' || operation === 'account_read') {
      if (operation === 'read_after_projection' || operation === 'account_read') {
        await actions.add({ lifetimeSession: { sessionId: 'report' }, target: { kind: 'inline', definition }, trigger });
      }
      accessible = operation !== 'read';
      revokeDuringRead = operation === 'read_after_await';
      if (operation === 'account_read') accessible = false;
      const result = operation === 'account_read'
        ? await boundary.execute('workflow.trigger.list', { scope: 'account_all' }, caller)
        : await boundary.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'report' } }, caller);
      expect(result).toMatchObject(operation === 'read' ? { ok: false, errorCode: 'subtree_denied' } : { ok: true });
      expect(corpusReads).toBe(operation === 'account_read' ? 0 : 1);
    } else if (operation === 'update' || operation === 'sealed_update') {
      const added = await actions.add({ lifetimeSession: { sessionId: 'report' }, target: { kind: 'inline', definition }, trigger });
      accessible = true;
      const result = await boundary.execute('workflow.trigger.update', { automationId: added.set.automationId, triggerId: added.triggerId!,
        expectedRevision: added.set.revision, patch: { enabled: false } }, { ...caller, actionsSettings: triggerAdmissionWaiver });
      expect(result).toMatchObject({ ok: true });
      expect(rows.get(added.set.automationId)?.triggers[0]?.enabled).toBe(false);
      expect(corpusReads).toBe(1);
    } else {
      expect(await boundary.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'report' }, target: { kind: 'inline', definition }, trigger }, { ...caller, actionsSettings: triggerAdmissionWaiver }))
        .toMatchObject({ ok: true });
      expect(corpusReads).toBe(1);
    }
    if (operation === 'read' || operation === 'read_after_await') expect(rows.size).toBe(0);
    accessible = false;
    corpusReads = 0;
    expect(await boundary.execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'report' } }, caller))
      .toMatchObject({ ok: false, errorCode: 'subtree_denied' });
    expect(corpusReads).toBe(1);
  });
  it('fails captured led Session access closed when the current corpus transport is unavailable', async () => {
    const { deps, executor } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps, resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    expect(await executor(actions).execute('workflow.trigger.list', { lifetimeSession: { sessionId: 'report' } }, { ...ownCaller,
      agentStartContext: { ...ownCaller.agentStartContext, ledSubtreeSessionIds: ['report'] } }))
      .toMatchObject({ ok: false, errorCode: 'subtree_denied' });
  });
  it('admits own and currently led Sessions while leaving Account triggers independent of Session access', async () => {
    const { deps, executor } = fixture();
    const actions = createWorkflowTriggerActions({ ...deps,
      sessionRead: async ({ sessionIds }) => createSessionMembershipReadFixture(sessionIds, ['report']),
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const boundary = executor(actions);
    for (const sessionId of ['session-one', 'report']) {
      expect(await boundary.execute('workflow.trigger.add', { lifetimeSession: { sessionId: sessionId }, target: { kind: 'inline', definition }, trigger }, { ...ownCaller, actionsSettings: triggerAdmissionWaiver }))
        .toMatchObject({ ok: true, result: { set: { scopeSessionId: sessionId, health: 'available' } } });
      expect(await boundary.execute('workflow.trigger.list', { lifetimeSession: { sessionId: sessionId } }, ownCaller))
        .toMatchObject({ ok: true, result: { sets: [expect.objectContaining({ scopeSessionId: sessionId })] } });
      const listed = await actions.list({ lifetimeSession: { sessionId: sessionId } }, ownCaller);
      for (const surface of ['agent', 'mcp'] as const) {
        expect(await boundary.execute('workflow.trigger.remove', { automationId: listed.sets[0]!.automationId, triggerId: listed.sets[0]!.triggers[0]!.id },
          { ...ownCaller, surface }))
          .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
      }
      expect(await boundary.execute('workflow.trigger.remove', { automationId: listed.sets[0]!.automationId, triggerId: listed.sets[0]!.triggers[0]!.id },
        { ...ownCaller, actionsSettings: scopedRemovalWaiver }))
        .toMatchObject({ ok: true, result: { set: { scopeSessionId: sessionId, triggers: [] } } });
    }
    const presentUser = { surface: 'cli' as const, authority: 'present_user' as const, actionCaller: { kind: 'host' as const },
      presentUserConfirmation: { actionId: 'workflow.trigger.add' as const } };
    expect(await boundary.execute('workflow.trigger.add', { project, target: { kind: 'inline', definition }, trigger }, presentUser))
      .toMatchObject({ ok: true, result: { set: { scopeSessionId: null } } });
    expect(await boundary.execute('workflow.trigger.list', { scope: 'account_inline' }, presentUser))
      .toMatchObject({ ok: true, result: { sets: [expect.objectContaining({ scopeSessionId: null })] } });
  });
  it('rejects a led Session removal when access is withdrawn before scope admission', async () => {
    const { deps, rows, executor } = fixture();
    let accessible = true;
    let revokeDuringRead = false;
    const actions = createWorkflowTriggerActions({ ...deps,
      sessionRead: async ({ sessionIds }) => createSessionMembershipReadFixture(sessionIds, accessible ? ['report'] : []),
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      automations: { ...deps.automations, get: async (id) => {
        const row = await deps.automations.get(id);
        if (revokeDuringRead) accessible = false;
        return row;
      } },
    });
    const added = await actions.add({ lifetimeSession: { sessionId: 'report' }, target: { kind: 'inline', definition }, trigger });
    revokeDuringRead = true;
    expect(await executor(actions).execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId! }, { ...ownCaller,
      actionsSettings: scopedRemovalWaiver,
      agentStartContext: { ...ownCaller.agentStartContext, ledSubtreeSessionIds: ['report'] } }))
      .toMatchObject({ ok: false, errorCode: 'subtree_denied' });
    expect(rows.get(added.set.automationId)?.triggers).toHaveLength(1);
  });
  it('permits an originless run to remove exactly its own firing trigger without opening a missing source', async () => {
    const { deps, rows, loseSource, executor } = fixture();
    let firing: { sessionId: string; triggerId: string; automationId: string } | null = null;
    let revokeDuringRead = false;
    let claimReads = 0;
    const actions = createWorkflowTriggerActions({ ...deps, resolveSession: async () => ({ project, nativeGoalOwner: false }),
      resolveRunTrigger: async () => {
        claimReads += 1;
        const admitted = firing;
        if (revokeDuringRead) firing = null;
        return admitted;
      },
    });
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: workflow }, trigger });
    firing = { sessionId: 'session-one', triggerId: added.triggerId!, automationId: added.set.automationId };
    const caller = { surface: 'agent' as const, actionCaller: { kind: 'workflowRun' as const, runId: 'run-one',
      authorization: { principal: { kind: 'host' as const }, admittedPermissionCeiling: 'read-only' as const } } };
    const boundary = executor(actions);
    expect(await boundary.execute('workflow.trigger.remove', { automationId: 'other-automation', triggerId: added.triggerId! }, caller))
      .toMatchObject({ ok: false, errorCode: 'content_unavailable' });
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: 'other-trigger' }, caller))
      .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
    loseSource();
    revokeDuringRead = true;
    claimReads = 0;
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId! }, caller))
      .toMatchObject({ ok: true, result: { set: { triggers: [] } } });
    expect(rows.get(added.set.automationId)?.triggers).toHaveLength(0);
    expect(claimReads).toBe(1);
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId! }, caller))
      .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
    revokeDuringRead = false;
    firing = { sessionId: 'session-one', triggerId: added.triggerId!, automationId: added.set.automationId };
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId! }, caller))
      .toMatchObject({ ok: true, result: { set: { triggers: [] } } });
    // The permitted coalesced occurrence still carries this exact claim after
    // the first occurrence removed the trigger. An unrelated id never does.
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId! }, caller))
      .toMatchObject({ ok: true, result: { set: { automationId: added.set.automationId, triggers: [] } } });
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: 'unrelated-trigger' }, caller))
      .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId! },
      { surface: 'cli', authority: 'present_user', actionsSettings: scopedRemovalWaiver }))
      .toMatchObject({ ok: true, result: { set: { triggers: [] } } });
    rows.set(added.set.automationId, { ...rows.get(added.set.automationId)!, scopeSessionId: 'foreign-session' });
    expect(await boundary.execute('workflow.trigger.remove', { automationId: added.set.automationId, triggerId: added.triggerId! }, caller))
      .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
  });
  it.each(['builtin', 'artifact', 'unavailable source'] as const)('completes a real firing-trigger detach receipt, including an already detached occurrence: %s', async (source) => {
    const f = fixture();
    let firing: { sessionId: string; triggerId: string; automationId: string } | null = null;
    const actions = createWorkflowTriggerActions({ ...f.deps,
      resolveSession: async () => ({ project, nativeGoalOwner: false }),
      resolveRunTrigger: async () => firing,
    });
    const added = await actions.add({ lifetimeSession: { sessionId: 'session-one' },
      target: { kind: 'workflow', ref: source === 'builtin' ? 'builtin:keep-going' : workflow },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'session-one' },
        events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } },
    });
    if (!added.triggerId) throw new Error('Expected a firing trigger');
    if (source === 'unavailable source') f.loseSource();
    firing = { sessionId: 'session-one', triggerId: added.triggerId, automationId: added.set.automationId };
    const caller = { surface: 'agent' as const, actionCaller: { kind: 'workflowRun' as const, runId: 'run-detach',
      authorization: { principal: { kind: 'host' as const }, admittedPermissionCeiling: 'read-only' as const } } };
    const boundary = f.executor(actions);
    const spec = getActionSpec('workflow.trigger.remove');
    for (const _occurrence of ['first', 'coalesced']) {
      const executed = await boundary.execute(spec.id, { automationId: firing.automationId, triggerId: firing.triggerId }, caller);
      expect(executed).toMatchObject({ ok: true, result: { set: { triggers: [] } } });
      if (!executed.ok) throw new Error('Expected an accepted detach');
      expectDeclaredActionOutput(spec.id, executed.result);
      const receipt = WorkflowTriggerWriteResultV1Schema.parse(executed.result);
      expect(receipt.set.revision).toBeGreaterThan(added.set.revision);
      if (source === 'unavailable source') expect(receipt.set.health).toBe('source_unavailable');
      else {
        expect(receipt.set).toMatchObject({ health: 'available', target: added.set.target,
          context: added.set.context, destinations: added.set.destinations });
        expect(receipt.set.sourceSavedAt).toBe(added.set.sourceSavedAt);
        expect(receipt.set.sourceSavedBy).toEqual(added.set.sourceSavedBy);
      }
    }
  });
  it.each(['agent', 'mcp'] as const)('requires approval for scoped %s removal and honors a saved waiver through the real Action executor', async surface => {
    const { deps, rows } = fixture();
    let nativeGoalOwner = false;
    const triggers = createWorkflowTriggerActions({ ...deps, resolveSession: async () => ({ project, nativeGoalOwner }),
      resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true } }) });
    const definitions = createWorkflowDefinitionActions({ artifactStore: {
      list: async () => ({ items: [] }), read: async () => null,
      create: async () => { throw new Error('Unexpected Artifact write'); },
      update: async () => { throw new Error('Unexpected Artifact write'); }, delete: async () => ({ ok: true }),
    }, encodeListCursor: (row) => row.artifactId, assertDefinitionWriteAllowed: async () => undefined });
    const executor = createActionExecutor({ workflowAction: createWorkflowActionExecutor({
      isWorkflowFeatureEnabled: () => true, definitions, triggers,
      runs: { execute: async () => { throw new Error('Unexpected Run write'); } },
    }) });
    expect(await executor.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger }, { ...ownCaller, actionsSettings: triggerAdmissionWaiver }))
      .toMatchObject({ ok: true, result: { set: { health: 'available' } } });
    expect(rows.size).toBe(1);
    nativeGoalOwner = true;
    expect(await executor.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'workflow', ref: 'builtin:keep-going' }, trigger }, { ...ownCaller, actionsSettings: triggerAdmissionWaiver }))
      .toMatchObject({ ok: false, errorCode: 'native_goal_owner' });
    expect(await executor.execute('workflow.trigger.add', { lifetimeSession: { sessionId: 'session-one' }, target: { kind: 'inline', definition }, trigger: {
      kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session' as const, serverId: 'portable-home', sessionId: 'foreign-session' }, events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' },
    } }, { ...ownCaller, actionsSettings: triggerAdmissionWaiver })).toMatchObject({ ok: true, result: { set: { scopeSessionId: 'session-one', triggers: [{
      subject: { kind: 'session', serverId: 'portable-home', sessionId: 'foreign-session' },
    }] } } });
    expect(rows.size).toBe(2);
    const [row] = rows.values();
    const remove = { automationId: row!.id, triggerId: row!.triggers[0]!.id };
    const caller = { ...ownCaller, surface };
    expect(await executor.execute('workflow.trigger.remove', remove, caller))
      .toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
    expect(rows.get(row!.id)?.triggers).toHaveLength(1);
    expect(await executor.execute('workflow.trigger.remove', remove, { ...caller, actionsSettings: scopedRemovalWaiver }))
      .toMatchObject({ ok: true, result: { set: { triggers: [] } } });
    expect(rows.get(row!.id)?.triggers).toEqual([]);
  });
});


describe('Workflow trigger Action entry contracts', () => {
  it.each(['ui', 'voice', 'cli', 'mcp', 'agent', 'plugin'] as const)(
    'saves a paused draft and changes its state through the %s Action boundary', async surface => {
      const f = fixture();
      const placements: string[] = [];
      const actions = createWorkflowTriggerActions({ ...f.deps,
        automations: { ...f.deps.automations, runNow: async automationId => {
          placements.push(...(f.rows.get(automationId)?.assignments.map(row => row.machineId) ?? []));
          return manualReceipt(automationId);
        } },
        resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true } }) });
      const boundary = f.executor(actions);
      const context: ActionExecutorContext = {
        ...(surface === 'agent' ? ownCaller : surface === 'plugin'
          ? { authority: 'account_automation', actionCaller: { kind: 'plugin', pluginId: 'acme.automation' } }
          : { authority: 'present_user', actionCaller: { kind: 'host' } }),
        surface,
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
          'workflow.trigger.add': [surface], 'workflow.trigger.update': [surface], 'workflow.trigger.remove': [surface],
          'workflow.trigger.run_now': [surface],
        } }),
      };
      const created = await boundary.execute('workflow.trigger.add', { workflow, project, trigger: { ...trigger, enabled: false } }, context);
      expect(created, JSON.stringify(created)).toMatchObject({ ok: true, result: { set: { triggers: [{ enabled: false }] } } });
      if (!created.ok) throw new Error(created.errorCode);
      const { set, triggerId } = WorkflowTriggerWriteResultV1Schema.parse(created.result);
      expect(f.rows.get(set.automationId)?.assignments).toMatchObject([{ machineId: project.machineId }]);
      const target = { automationId: set.automationId, triggerId: triggerId! };
      const enabled = await boundary.execute('workflow.trigger.update', {
        ...target, expectedRevision: set.revision, patch: { enabled: true },
      }, context);
      expect(enabled).toMatchObject({ ok: true, result: { set: { triggers: [{ id: triggerId, enabled: true }] } } });
      if (!enabled.ok) throw new Error(enabled.errorCode);
      const enabledRevision = WorkflowTriggerWriteResultV1Schema.parse(enabled.result).set.revision;
      expect(await boundary.execute('workflow.trigger.run_now', { automationId: set.automationId }, context)).toMatchObject({
        ok: true, result: manualReceipt(set.automationId),
      });
      expect(placements).toEqual([project.machineId]);
      const changed = await boundary.execute('workflow.trigger.update', {
        ...target, expectedRevision: enabledRevision, patch: { enabled: false },
      }, context);
      expect(changed).toMatchObject({ ok: true, result: { set: { triggers: [{ id: triggerId, enabled: false }] } } });
      expect(await boundary.execute('workflow.trigger.list', { automationId: set.automationId }, context)).toMatchObject({
        ok: true, result: { sets: [{ automationId: set.automationId, triggers: [{ id: triggerId, enabled: false }] }] },
      });
      expect(await boundary.execute('workflow.trigger.remove', target, context)).toMatchObject({
        ok: true, result: { set: { automationId: set.automationId, triggers: [] } },
      });
      expect(f.rows.get(set.automationId)?.triggers).toEqual([]);
    });
});

describe('Round 12 Workflow trigger admission', () => {
  it('reopens Current Turn and distinct lifetimes from one exact Workflow list', async () => {
    const f = fixture();
    const listDetails = vi.fn(f.deps.automations.listDetails);
    const owner = createWorkflowTriggerActions({ ...f.deps,
      automations: { ...f.deps.automations, listDetails },
      resolveSession: async () => ({ project, nativeGoalOwner: false }) });
    const saveTurn = (sessionId: string, sourceTurnId: string) => owner.add({
      workflow, lifetimeSession: { sessionId }, trigger: { kind: 'sessionLifecycle', enabled: true,
        subject: { kind: 'session', serverId: 'portable-home', sessionId }, events: ['parentTurnCompleted'],
        policy: { kind: 'currentTurn', sourceTurnId } },
    });
    const first = await saveTurn('session-one', 'turn-one');
    const second = await saveTurn('session-two', 'turn-two');
    const account = await owner.add({ workflow, project, trigger });

    listDetails.mockClear();
    expect((await owner.list({ workflow })).sets).toEqual(expect.arrayContaining([
      expect.objectContaining({ automationId: first.set.automationId, scopeSessionId: 'session-one',
        triggers: [expect.objectContaining({ policy: { kind: 'currentTurn', sourceTurnId: 'turn-one' } })] }),
      expect.objectContaining({ automationId: second.set.automationId, scopeSessionId: 'session-two' }),
      expect.objectContaining({ automationId: account.set.automationId, scopeSessionId: null }),
    ]));
    expect(listDetails.mock.calls).toEqual([[{ workflowDefinitionId: workflow }]]);

    const agent = { ...ownCaller, actionCaller: ownCaller.agentStartContext.caller };
    expect((await owner.list({ workflow }, agent)).sets.map(set => set.automationId))
      .toEqual([first.set.automationId, account.set.automationId]);
    expect((await owner.list({ lifetimeSession: { sessionId: 'session-one' } })).sets.map(set => set.automationId))
      .toEqual([first.set.automationId]);
  });

  it('admits an Any Ticket Action only from the Run placement catalog on Save and update', async () => {
    const f = fixture();
    const actionId = 'fixture.qa-c-r15-tickets/actions/review-ticket';
    const descriptor = { ...actionSpecToActionDefinitionV1(getActionSpec('scm.commit.create')), id: actionId };
    const owner = createWorkflowTriggerActions({ ...f.deps,
      listContributedActionDefinitions: (_selection, _caller, placement?: typeof project) =>
        placement?.machineId === project.machineId ? [descriptor] : [] });
    const caller = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
    const ticket = { kind: 'action' as const, phase: 'after' as const, actionIds: [actionId] };
    await expect(owner.add(WorkflowTriggerAddRequestV1Schema.parse({
      workflow, project: { ...project, machineId: 'ambient-machine' }, trigger: { ...ticket, enabled: true },
    }), caller)).rejects.toMatchObject({ code: 'target_unavailable' });
    const saved = await owner.add(WorkflowTriggerAddRequestV1Schema.parse({
      workflow, project, trigger: { ...ticket, enabled: true },
    }), caller);
    expect(saved.set.triggers).toMatchObject([{ ...ticket, enabled: true }]);
    expect(saved.set.triggers[0]).not.toHaveProperty('subject');
    const updated = await owner.update({ automationId: saved.set.automationId, triggerId: saved.triggerId!,
      expectedRevision: saved.set.revision, patch: { trigger: ticket } }, caller);
    expect(updated.set.triggers).toMatchObject([{ ...ticket, enabled: true }]);
    expect(f.rows.size).toBe(1);
  });
});

describe('reviewed qualified Action trigger withdrawal', () => {
  it.each(['exact', 'any'] as const)('disables a saved %s trigger after its contributed Action becomes unavailable', async scope => {
    const f = fixture();
    const pluginId = 'example.tickets';
    const actionId = `${pluginId}/actions/close-ticket`;
    const subject = { kind: 'plugin' as const, serverId: 'home', pluginId, subjectKindId: 'ticket',
      identity: { ticketId: 'ticket-1' } };
    const descriptor = { ...actionSpecToActionDefinitionV1(getActionSpec('scm.commit.create')), id: actionId,
      approvalScope: { kind: 'plugin' as const, subjectKindId: 'ticket', identityField: 'ticket' },
      subjectKindDefinition: { id: 'ticket', label: 'Ticket', listAction: 'list-tickets', identitySchema: {
        type: 'object', properties: { ticketId: { type: 'string' } }, required: ['ticketId'], additionalProperties: false,
      } } };
    let catalogAvailable = true;
    const owner = createWorkflowTriggerActions({ ...f.deps,
      listContributedActionDefinitions: () => catalogAvailable ? [descriptor] : [] });
    const context = { surface: 'ui' as const, authority: 'present_user' as const, serverId: 'home',
      runtimeAccountId: 'owner', actionCaller: { kind: 'host' as const } };
    const saved = await owner.add(WorkflowTriggerAddRequestV1Schema.parse({
      target: { kind: 'inline', definition }, project,
      trigger: { kind: 'action', enabled: true, phase: 'before', mode: 'wait', actionIds: [actionId],
        ...(scope === 'exact' ? { subject } : {}) },
    }), context);
    const { automationId, revision } = saved.set;
    const triggerId = saved.triggerId!;
    let approval: ApprovalRequest | null = null;
    const executor = f.executor(owner, {
      readActionsSettings: () => ActionsSettingsV1Schema.parse({ v: 1,
        actions: { 'workflow.trigger.update': { approvalRequiredSurfaces: ['cli'] } } }),
      approvalsCreate: async ({ request }) => { approval = request; return { artifactId: 'disable-review' }; },
      approvalsGet: async () => approval,
      approvalsUpdate: async ({ request }) => { approval = request; return { ok: true }; },
      isApprovalExecutionOriginCurrent: async () => true,
    });

    const input = { automationId, triggerId, expectedRevision: revision, patch: { enabled: false } };
    expect(await executor.execute('workflow.trigger.update', input,
      { ...context, surface: 'cli', actionRequestId: 'review-disable' }))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(f.rows.get(automationId)?.triggers).toMatchObject([{ id: triggerId, enabled: true }]);
    catalogAvailable = false;

    const decision = await executor.execute('approval.request.decide', { artifactId: 'disable-review', decision: 'approve' },
      { ...context, actionRequestId: 'approve-disable' });
    expect(decision).toMatchObject({ ok: true });
    const terminal = ApprovalRequestV2Schema.parse(approval);
    expect(terminal, terminal.execution?.errorCode).toMatchObject({ status: 'executed', execution: { ok: true } });
    expect(f.rows.get(automationId)?.triggers).toMatchObject([{ id: triggerId, enabled: false }]);
  });
});

describe('declared plugin Action subject authoring', () => {
  it('accepts the declared identity and refuses schema-invalid or missing kind metadata', async () => {
    const f = fixture();
    const kind = { id: 'ticket', label: 'Ticket', listAction: 'list-tickets',
      identitySchema: { type: 'object', properties: { ticketId: { type: 'string' } }, required: ['ticketId'], additionalProperties: false } };
    const actionId = 'example.tickets/actions/close-ticket';
    const descriptor = { ...actionSpecToActionDefinitionV1(getActionSpec('scm.commit.create')), id: actionId,
      approvalScope: { kind: 'plugin' as const, subjectKindId: 'ticket', identityField: 'ticket' }, subjectKindDefinition: kind };
    let available = true;
    const owner = createWorkflowTriggerActions({ ...f.deps,
      listContributedActionDefinitions: () => [available ? descriptor : { ...descriptor, subjectKindDefinition: undefined }] });
    const authored = (identity: unknown) => ({ workflow, project, trigger: { kind: 'action' as const, enabled: true,
      phase: 'after' as const, actionIds: [actionId], subject: { kind: 'plugin' as const,
        serverId: 'home', pluginId: 'example.tickets', subjectKindId: 'ticket', identity } } });
    const valid = await owner.add(WorkflowTriggerAddRequestV1Schema.parse(authored({ ticketId: 'one' })));
    expect(f.rows.has(valid.set.automationId)).toBe(true);
    await expect(owner.add(WorkflowTriggerAddRequestV1Schema.parse(authored({ ticketId: 1 }))))
      .rejects.toMatchObject({ code: 'invalid_input' });
    available = false;
    await expect(owner.add(WorkflowTriggerAddRequestV1Schema.parse(authored({ ticketId: 'one' }))))
      .rejects.toMatchObject({ code: 'target_unavailable' });
  });
});

describe('inline workflow trigger display persistence', () => {
  it('retains authored display metadata across E2EE creation, update, and subsequent toggle', async () => {
    const f = fixture();
    const encryption = { kind: 'available' as const,
      witness: { mode: 'e2ee' as const, version: 1, contentKeyFingerprint: 'fp-display' },
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
        material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } }) };
    let nextId = 0;
    const host = createAccountWorkflowTriggerActions({ automations: f.deps.automations,
      resolveEncryption: async () => encryption, randomBytes: length => new Uint8Array(length).fill(3),
      resolveWorkflow: f.deps.resolveWorkflow,
      newId: () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });
    const caller = { surface: 'ui' as const, authority: 'present_user' as const, actionCaller: { kind: 'host' as const } };
    const added = await host.add(WorkflowTriggerAddRequestV1Schema.parse({
      display: { name: 'Any health check fails → message #ops', description: null },
      target: { kind: 'inline', definition }, project, trigger,
    }), caller);
    expect(added.set.name).toBe('Any health check fails → message #ops');
    const stored = f.rows.get(added.set.automationId);
    expect(stored?.name).toBe(AUTOMATION_PRIVATE_DISPLAY_PLACEHOLDER_V1);
    expect(stored?.description).toBeNull();
    expect(readAutomationDefinitionDisplayV1({ definition: stored!, encryption })).toMatchObject({
      kind: 'available', source: 'workflowDefinition',
      display: { name: 'Any health check fails → message #ops', description: null },
    });
    if (stored?.executionRecipe?.v !== 2) throw new Error('Expected v2 workflow recipe');
    const opened = openAutomationStoredWorkflowDefinitionV2({ workflow: stored.executionRecipe.workflow, encryption });
    expect(opened).toMatchObject({ kind: 'available',
      definition: { display: { name: 'Any health check fails → message #ops', description: null } } });

    const renamed = await host.update({
      automationId: added.set.automationId, triggerId: added.triggerId, expectedRevision: added.set.revision,
      patch: { display: { name: 'Renamed inline check', description: 'Updated note' } },
    }, caller);
    expect(renamed.set.name).toBe('Renamed inline check');
    const renamedStored = f.rows.get(added.set.automationId)!;
    expect(readAutomationDefinitionDisplayV1({ definition: renamedStored, encryption })).toMatchObject({
      kind: 'available', source: 'workflowDefinition',
      display: { name: 'Renamed inline check', description: 'Updated note' },
    });

    const toggled = await host.update({
      automationId: added.set.automationId, triggerId: added.triggerId, expectedRevision: renamed.set.revision,
      patch: { enabled: false },
    }, caller);
    expect(toggled.set.name).toBe('Renamed inline check');
  });
});
