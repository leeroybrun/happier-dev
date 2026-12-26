import { buildSessionSpawnNewArgs } from '../actions/executor/sessionSpawn.js';
import { roleInstructionsFromTextV1 } from '../prompts/roles/roleInstructionsV1.js';
import { describe, expect, it } from 'vitest';
import { ActionSessionAddressV1Schema } from '../actions/sessionAddressV1.js';
import { materializeWorkflowAcceptedSnapshotV1, type MaterializeWorkflowAcceptedSnapshotV1Input } from './materializeWorkflowAcceptedSnapshotV1.js';
import { WorkflowAcceptedSnapshotV1Schema } from './workflowDefinitionV1.js';
import { resolveWorkflowAcceptedStepSelectionV1 } from './workflowStepSelectionV1.js';
import { ReviewStartInputSchema } from '../reviews/reviewStart.js';
import { buildReviewStepsWorkflowV1, REVIEW_AND_CONVERGE_WORKFLOW_V1 } from './builtins/reviewAndConverge.js';
import { getWorkflowStarterExamplesV1 } from './builtins/examples.js';
import { walkWorkflowBlocks } from './workflowDefinitionEditV1.js';
import { admitAgentStartV1 } from '../account/settings/admitAgentStartV1.js';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } from '../account/settings/sessionAgentSpawnPolicyV1.js';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '../profiles/v2/schema.js';
import { DEFAULT_SESSION_PRESET_ID, readBuiltInSessionPreset } from '../profiles/visibilityV1.js';
import { buildBackendTargetKeyV2 } from '../backends/targets/backendTargetRefV2.js';
import { RoleArtifactV1Schema } from '../prompts/roles/roleArtifactV1.js';
import { SessionInitialTriggerV1Schema } from './triggers/workflowTriggerActionsV1.js';
import { getActionSpec } from '../actions/actionSpecs.js';
import { ActionIdSchema } from '../actions/actionIds.js';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } from '../actions/actionCatalog.js';
import { projectDiscussionModelParticipantLaunchV1 } from '../discussions/modelParticipantLaunch.js';
import { TeamCredentialResourceCatalogEntryV1Schema } from '../teams/credentials/resourceV1.js';
import { StoredContentEnvelopeV1Schema } from '../automations/automationStoredContentEnvelopeV1.js';
import type { JsonValue } from '../json/strictJsonValue.js';
import { sessionModelSelectionV2TeamBindingIntent } from '../providers/selection/v2.js';

const afterTurn = SessionInitialTriggerV1Schema.parse({
  target: { kind: 'workflow', ref: 'builtin:review-and-converge' },
  trigger: { kind: 'sessionLifecycle', enabled: true, events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } },
});

const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
const context = {
  source: { kind: 'inline' as const }, inputs: {}, machineId: 'machine', executionTarget: { kind: 'session' as const },
  workspaceTarget: { project: { machineId: 'machine', directory: '/project', checkoutRootPath: '/project' } },
  origin: { kind: 'direct' as const }, authorization: { principal: { kind: 'host' as const } },
};
const definition = { version: 1, defaults: { agentTarget }, blocks: [{ kind: 'step', id: 'work', document: { text: 'Work', references: [], attachments: [] } }] };
const available = async () => true;
const emptyProfile = (id: string) => LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id, name: id,
  extraEnvironmentVariables: [], defaultPermissionModeByTargetKey: {}, defaultPersistenceModeByTargetKey: {},
  compatibilityByTargetKey: {}, createdAt: 1, updatedAt: 1 });
function materialize(overrides: Partial<MaterializeWorkflowAcceptedSnapshotV1Input> = {}) {
  return materializeWorkflowAcceptedSnapshotV1({ definition, context, admission: { kind: 'user' }, effects: { resolveTargetAvailability: available }, ...overrides });
}

describe('accepted Workflow selection bindings', () => {
  it('leaves a composed Review starter to its concrete child materialization', async () => {
    const address = { serverId: 'home', sessionId: 'origin' };
    const result = await materialize({ definition: REVIEW_AND_CONVERGE_WORKFLOW_V1,
      context: { ...context, inputs: { reviewSession: address, reviewers: [
        { kind: 'engine', engineId: buildBackendTargetKeyV2(agentTarget) },
        { kind: 'engine', engineId: buildBackendTargetKeyV2(agentTarget) },
      ] } }, roleSelection: { defaultEngine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget) } },
      effects: { resolveTargetAvailability: available,
        resolveSessionTarget: async () => ({ address, machineId: 'machine' }),
        readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
      },
    });
    expect(result).toMatchObject({ ok: true, agentStartLeaves: [] });
  });

  it.each(getWorkflowStarterExamplesV1().flatMap(({ definition: starter }) => walkWorkflowBlocks(starter.blocks).flatMap(block =>
    block.kind === 'step' && block.execution?.roleId ? [block.execution.roleId] : [])).filter((id, index, ids) => ids.indexOf(id) === index),
  )('starts a built-in %s step nobody gave an Agent with the default Agent', async roleId => {
    const authored = { ...definition, defaults: { roleId } };
    const effects = { resolveTargetAvailability: available, readRoleSelection: async () => ({}),
      readDefaultSessionAgentTarget: async () => agentTarget };
    const accepted = await materialize({ definition: authored, context: { ...context, executionTarget: { kind: 'detached_run' } }, effects });
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ role: { roleId }, selection: { agentTarget } }] } });
    expect(await materialize({ definition: authored, context: { ...context, executionTarget: { kind: 'detached_run' } },
      effects: { ...effects, readDefaultSessionAgentTarget: async () => undefined },
    })).toMatchObject({ ok: false, error: { code: 'target_unavailable', reason: 'engine_unavailable', roleId, blockId: 'work' } });
  });

  it('starts a Workflow step with Builder and a saved Preset on a shared computer with only the Preset Agent', async () => {
    const target = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' } };
    const key = buildBackendTargetKeyV2(target);
    const preset = LaunchProfileV2Schema.parse({ ...emptyProfile('saved-opencode'),
      preferredAgentTargetKey: key, compatibilityByTargetKey: { [key]: true },
    });
    const result = await materialize({
      definition: { ...definition, defaults: {}, blocks: [{ ...definition.blocks[0],
        execution: { roleId: 'builder', profileId: preset.id },
      }] },
      effects: {
        readRoleSelection: async () => ({ availableAgentTargetKeys: [key] }),
        readLaunchProfile: async id => id === preset.id ? preset : null,
        resolveTargetAvailability: async leaf => leaf.selection.agentTarget !== undefined
          && buildBackendTargetKeyV2(leaf.selection.agentTarget) === key,
      },
    });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
      role: { roleId: 'builder' }, selection: { agentTarget: target, profileId: preset.id },
    }] } });
  });

  it('keeps the Agent a Role names and never asks for the default', async () => {
    const chosen = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    expect(await materialize({ definition: { ...definition, defaults: { roleId: 'scout' } }, effects: { resolveTargetAvailability: available,
      readRoleSelection: async () => ({ settingsOverrides: { scout: { roleId: 'scout', engine: { agentTargetKey: buildBackendTargetKeyV2(chosen) } } } }),
      readDefaultSessionAgentTarget: async () => { throw new Error('The Role already names its Agent'); },
    } })).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ selection: { agentTarget: chosen } }] } });
  });

  it.each(['Preset', 'Role', 'default Preset'] as const)('keeps the authored Review %s and freezes a read-only reviewer launch', async kind => {
    const preset = kind === 'default Preset' ? readBuiltInSessionPreset(DEFAULT_SESSION_PRESET_ID)! :
      LaunchProfileV2Schema.parse({ ...emptyProfile('review-preset'),
      preferredAgentTargetKey: buildBackendTargetKeyV2(agentTarget),
      defaultPermissionModeByTargetKey: { [buildBackendTargetKeyV2(agentTarget)]: 'yolo' },
    });
    const roleId = 'docs-reviewer';
    const role = RoleArtifactV1Schema.parse({ name: 'Docs reviewer', instructions: roleInstructionsFromTextV1('Check the docs.'),
      engine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget) }, runsAs: { kind: 'session' },
      workspaceWrites: 'allow', secondOpinion: 'off', automations: [afterTurn], enabled: true });
    const placement = { executionTarget: { serverId: 'home', machineId: 'machine' },
      directory: { kind: 'path', path: '/project' } };
    const review = { instructions: 'Check the changes.', scope: 'repository' };
    const control = ReviewStartInputSchema.safeParse({ ...review,
      reviewers: [{ kind: 'model', launch: { ...placement, agentTarget } }],
    });
    expect(control.success).toBe(true);
    const choice = kind === 'Role' ? { kind: 'role', roleId } : { kind: 'preset', presetId: preset.id, presetName: preset.name };
    const reviewer = { kind: 'agent', choice, placement };
    const parsed = ReviewStartInputSchema.safeParse({ ...review, reviewers: [reviewer] });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const authored = buildReviewStepsWorkflowV1(parsed.data, { reviewId: 'review', roundOrdinal: 1 });
    const effects = { resolveTargetAvailability: available,
      readLaunchProfile: async (id: string) => id === preset.id ? preset : null,
      readDefaultSessionAgentTarget: async () => agentTarget,
      readRoleSelection: async (id?: string) => id === roleId ? { settingsRoles: { [roleId]: role } } : {},
      readActionContract: async (id: string) => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
    };
    const request = { definition: authored.definition, context: { ...context, inputs: authored.inputs }, effects };
    const admitted = await materialize(request);
    if (!admitted.ok) throw new Error(JSON.stringify(admitted.error));
    expect(admitted.snapshot.inputs.reviewInput).toMatchObject({ reviewers: [reviewer] });
    // A plaintext Account stores the snapshot as it is, so an unset choice can't stay in it as undefined.
    expect(StoredContentEnvelopeV1Schema.safeParse({ t: 'plain', v: admitted.snapshot }).error?.issues.map(issue => issue.path.join('/'))).toBeUndefined();
    const leaf = admitted.snapshot.materializedLeaves.find(candidate => candidate.blockId === 'step-1-reviewer-1');
    expect(leaf).toMatchObject({ selection: { permissionMode: 'read-only' }, participantBindings: { selections: [{
      value: reviewer,
      participant: { kind: 'model', launch: { agentTarget, permissionMode: 'read-only', configuration: { workspaceWrites: 'deny' } } },
    }] } });
    expect(leaf?.participantBindings?.selections[0]?.initialTriggers ?? []).toEqual([]);
    if (kind === 'Role') expect(leaf?.participantBindings?.selections[0]?.role).toMatchObject({ roleId, instructions: role.instructions });
    if (kind === 'Preset') {
      const crewPreset = Object.assign({}, preset, { startsAs: { kind: 'crew', crewId: 'engineering' } as const });
      expect(await materialize({ ...request, effects: { ...effects, readLaunchProfile: async () => crewPreset } }))
        .toMatchObject({ ok: false, error: {
          code: 'target_unavailable', reason: 'profile_unavailable', blockId: 'step-1-reviewer-1',
        } });
    }
    expect(await materialize({ ...request, effects: { ...effects, readLaunchProfile: async () => null,
      readRoleSelection: async () => ({}), readDefaultSessionAgentTarget: async () => undefined },
      replay: { snapshot: admitted.snapshot },
    })).toMatchObject({ ok: true, snapshot: { materializedLeaves: admitted.snapshot.materializedLeaves } });
  });

  it('freezes a Session Preset Role and merged capabilities before a Workflow starts the leaf', async () => {
    const roleId = 'docs-reviewer';
    const role = RoleArtifactV1Schema.parse({ name: 'Docs reviewer', instructions: roleInstructionsFromTextV1('Review the docs'),
      engine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget), modelId: 'review-model' }, automations: [afterTurn],
      runsAs: { kind: 'session' }, workspaceWrites: 'deny', secondOpinion: 'off', enabled: true });
    const profile = { ...LaunchProfileV2Schema.parse({ ...emptyProfile('docs'), startsAs: { kind: 'role', roleId },
      capabilitySelection: { skills: { forceIncludeSkillIds: ['writing', 'omit'] } }, automations: [afterTurn],
      envVarRequirements: [{ name: 'TOKEN', kind: 'secret', required: true }],
      extraEnvironmentVariables: [{ name: 'KEY', value: 'environment-value-excluded-from-workflow', isSecret: true }],
    }), secretBindings: { TOKEN: 'admitted-secret-reference' } };
    const authored = { ...definition, defaults: { profileId: profile.id }, blocks: [{ ...definition.blocks[0],
      execution: { capabilitySelection: { skills: { forceExcludeSkillIds: ['omit'] } } },
    }] };
    const reads: string[] = [];
    const effects = { resolveTargetAvailability: available, readLaunchProfile: async (id: string) => {
      reads.push(id);
      return profile;
    }, readRoleSelection: async (id?: string) => id === roleId ? { settingsRoles: { [roleId]: role } } : {} };
    const accepted = await materialize({ definition: authored, effects });
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
      role: { roleId, workspaceWrites: 'deny' }, initialTriggers: [afterTurn],
      admittedPresetSecretBindingsV1: { requirements: [{ name: 'TOKEN', required: true }],
        bindings: { TOKEN: { ref: 'admitted-secret-reference' } } },
      selection: { profileId: profile.id, agentTarget,
        modelSelection: { ref: { modelId: 'review-model' } },
        capabilitySelection: { skills: { forceIncludeSkillIds: ['writing'], forceExcludeSkillIds: ['omit'] } },
      },
    }] } });
    expect(reads).toEqual([profile.id]);
    if (!accepted.ok) throw new Error(accepted.error.code);
    expect(JSON.stringify(accepted.snapshot)).not.toContain('environment-value-excluded-from-workflow');
    reads.length = 0;
    const replay = await materialize({ definition: authored, effects: { ...effects, readLaunchProfile: async () => {
      reads.push(profile.id);
      return { ...profile, secretBindings: { TOKEN: 'changed-secret-reference' } };
    } }, replay: { snapshot: accepted.snapshot } });
    expect(replay).toMatchObject({ ok: true, snapshot: { materializedLeaves: accepted.snapshot.materializedLeaves } });
    expect(reads).toEqual([]);
  });

  it.each(['its Preset', 'its own input'] as const)('starts a Session from an Action whose Agent %s names, with what its Preset holds', async source => {
    const purpose = { consumer: agentTarget.identity, purpose: 'auth' };
    const service = { pluginId: 'test.accounts', localId: 'auth' };
    const connectedChoice = { source: 'team_resource', resourceId: 'team-auth', deliveryMode: 'brokered' } as const;
    const resource = TeamCredentialResourceCatalogEntryV1Schema.parse({
      id: 'team-auth', teamId: 'team-a', displayName: null, sourceOwnerDisplayName: null, resourceRevision: 7,
      readiness: { kind: 'available' }, recoveryAction: null, mayBroker: true, mayReceiveDirect: false,
      directMaterialState: 'never_delivered', sessionUsePolicy: 'personal_allowed', providerModels: [],
      connectedServiceSelections: [connectedChoice], sourcePresentation: { kind: 'connected_service', service },
    });
    const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
    const chosen = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const modelSelection = { v: 1 as const, updatedAt: 1, ref: { agentTargetKey, providerConnectionId: null, modelId: 'preset-model' } };
    const roleId = 'docs-reviewer';
    const role = RoleArtifactV1Schema.parse({ name: 'Docs reviewer', instructions: roleInstructionsFromTextV1('Check the docs.'),
      engine: { agentTargetKey }, runsAs: { kind: 'session' },
      workspaceWrites: 'deny', secondOpinion: 'off', automations: [afterTurn], enabled: true });
    const preset = { ...LaunchProfileV2Schema.parse({ ...emptyProfile('team-start'), preferredAgentTargetKey: agentTargetKey,
      preferredModelSelection: modelSelection,
      defaultPermissionModeByTargetKey: { [agentTargetKey]: 'yolo' }, startsAs: { kind: 'role', roleId },
      connectedAccounts: [{ purpose, choice: { account: 'team', resourceId: resource.id } }], toolCalls: 'hidden',
      envVarRequirements: [{ name: 'TOKEN', kind: 'secret', required: true }], approvalProfileId: 'profile:loose',
    }), secretBindings: { TOKEN: 'admitted-secret-reference' } };
    const reads: string[] = [];
    const effects = { resolveTargetAvailability: available,
      readLaunchProfile: async (id: string) => { reads.push(id); return id === preset.id ? preset : null; },
      readRoleSelection: async (id?: string) => id === roleId ? { settingsRoles: { [roleId]: role } } : {},
      readActionContract: async (id: string) => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
      readSetupConnectedServiceFacts: async () => ({ purposes: [{ purpose, service, target: null, teamResource: null }], resources: [resource] }),
    };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'preset', valueType: 'string', required: true }, { name: 'folder', valueType: 'json', required: true }], blocks: [
      { ...definition.blocks[0], id: 'before', execution: { agentTarget: chosen, permissionMode: 'read-only' } },
      { kind: 'action', id: 'start', actionId: 'session.spawn_new', input: {
        executionTarget: { kind: 'literal', value: { serverId: 'home', machineId: 'machine' } },
        directory: { kind: 'input', name: 'folder' },
        title: { kind: 'result', producer: { blockId: 'before', scope: { kind: 'current' } }, path: [] },
        profileId: { kind: 'input', name: 'preset' },
        teamCredentialBindings: { kind: 'literal', value: [] },
        ...(source === 'its own input' ? { agentTarget: { kind: 'literal', value: agentTarget } } : {}),
      } },
    ] };
    const inputs = { preset: preset.id, folder: { kind: 'path', path: '/project' } };
    const chosenContext = { ...context, inputs };
    const accepted = await materialize({ definition: authored, context: chosenContext, effects });
    if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
    const leaf = accepted.snapshot.materializedLeaves.find(({ blockId }) => blockId === 'start');
    expect(leaf).toMatchObject({
      actionInput: { profileId: preset.id, agentTarget, modelSelection, permissionMode: 'yolo', roleId, initialToolCalls: 'hidden', approvalProfileId: 'profile:loose',
        initialTriggers: [afterTurn], title: { kind: 'unresolved' }, connectedServices: { v: 2 },
        teamCredentialBindings: [{ resourceId: resource.id, expectedResourceRevision: 7 }] },
      admittedPresetSecretBindingsV1: { requirements: [{ name: 'TOKEN', required: true }],
        bindings: { TOKEN: { ref: 'admitted-secret-reference' } } },
      inputRoles: { [roleId]: { roleId, workspaceWrites: 'deny' } },
    });
    expect(StoredContentEnvelopeV1Schema.safeParse({ t: 'plain', v: accepted.snapshot }).error?.issues).toBeUndefined();
    expect(reads).toEqual([preset.id]);

    // Admission measures the start with the Preset's own choices, before anything runs.
    expect(await materialize({ definition: authored, context: chosenContext, effects, admission: { kind: 'agent', admitLeaf: async start => admitAgentStartV1(
      DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, { kind: 'workflow_run_leaf', leaf: start }, {
        caller: { kind: 'session', sessionId: 'origin', starterDepth: 1, turnDepth: 1 },
        baseline: { machineId: 'machine', directory: '/project', configuration: { agentTarget: chosen, permissionMode: 'read-only' } },
        ledSubtreeSessionIds: [], workDepthLimit: 4, roles: { [roleId]: { ...role, roleId } }, callerPermissionCeiling: 'read-only' }) } }))
      .toMatchObject({ ok: false, error: { code: 'definition_exceeds_authority', blockId: 'start',
        cause: { code: 'permission_exceeds_ceiling' } } });

    // The step's own Agent keeps the model its Preset gives that Agent, also when dispatch decides the start again.
    const pinned = await materialize({ definition: { ...authored, blocks: [authored.blocks[0], { ...authored.blocks[1], execution: { agentTarget } }] }, context: chosenContext, effects });
    expect(pinned).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{}, { actionInput: { agentTarget, modelSelection } }] },
      agentStartLeaves: [{}, { engine: { agentTargetKey, modelId: 'preset-model' } }] });
    // A Workflow's own default comes before its step's Preset, as for an Agent step.
    expect(await materialize({ definition: { ...authored, defaults: { permissionMode: 'read-only' } }, context: chosenContext, effects }))
      .toMatchObject({ ok: true, snapshot: { materializedLeaves: [{}, { actionInput: { permissionMode: 'read-only', roleId } }] } });
    const strict = await materialize({ definition: { ...authored, defaults: { approvalProfileId: 'profile:strict' } }, context: chosenContext, effects });
    expect(strict).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{}, { selection: { approvalProfileId: 'profile:strict' },
      actionInput: { approvalProfileId: 'profile:strict' } }] } });
    // A start that opens a Project takes no profile from its Run, so the chosen one must be in its input.
    const inProject = await materialize({ definition: { ...authored, defaults: { approvalProfileId: 'profile:strict' }, blocks: [authored.blocks[0],
      { ...authored.blocks[1], input: { ...authored.blocks[1]!.input, projectContext: { kind: 'literal', value: { projectRef: { serverId: 'home', projectKey: 'docs' } } } } }] },
      context: chosenContext, effects });
    if (!inProject.ok) throw new Error(JSON.stringify(inProject.error));
    const projectStart = inProject.snapshot.materializedLeaves[1]!.actionInput!;
    expect(buildSessionSpawnNewArgs(projectStart, { surface: 'agent', serverId: 'home', runtimeAccountId: 'account', actionRequestId: 'start', approvalProfileId: 'profile:strict',
      actionCaller: { kind: 'workflowRun', runId: 'run', starterDepth: 1, turnDepth: 1 } })).toMatchObject({ ok: true, args: {
      projectContext: { projectRef: { projectKey: 'docs' } }, approvalProfileId: 'profile:strict' } });
    // A replay keeps what the accepted Preset filled in, binds an edited input, and takes no other Preset.
    const replay = { definition: authored, replay: { snapshot: accepted.snapshot }, effects: { ...effects,
      readLaunchProfile: async () => { throw new Error('Replay opened the Preset again'); } } };
    expect(await materialize({ ...replay, context: chosenContext }))
      .toMatchObject({ ok: true, snapshot: { materializedLeaves: accepted.snapshot.materializedLeaves } });
    const folder = { kind: 'path', path: '/other' };
    expect(await materialize({ ...replay, context: { ...context, inputs: { ...inputs, folder } } })).toMatchObject({ ok: true,
      snapshot: { materializedLeaves: [{}, { actionInput: { directory: folder, permissionMode: 'yolo' } }] }, agentStartLeaves: [{}, { facts: { directory: '/other' } }] });
    expect(await materialize({ ...replay, context: { ...context, inputs: { ...inputs, preset: 'another' } } }))
      .toMatchObject({ ok: false, error: { code: 'invalid_input', blockId: 'start' } });
    // An authored model name and account list are part of that accepted input: an unrelated edit brings neither back.
    const named = { ...authored, inputs: [...authored.inputs, { name: 'model', valueType: 'json', required: true }],
      blocks: [authored.blocks[0], { ...authored.blocks[1], input: { ...authored.blocks[1]!.input, modelSelectionInput: { kind: 'input', name: 'model' } } }] };
    const namedInputs = { ...inputs, model: { modelId: 'named-model', updatedAt: 2 } };
    const namedStart = await materialize({ definition: named, context: { ...context, inputs: namedInputs }, effects });
    if (!namedStart.ok) throw new Error(JSON.stringify(namedStart.error));
    const replayed = async (edited: Record<string, unknown>) => {
      const result = await materialize({ ...replay, definition: named, replay: { snapshot: namedStart.snapshot }, context: { ...context, inputs: { ...namedInputs, ...edited } } });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.snapshot.materializedLeaves[1]?.actionInput;
    };
    const moved = await replayed({ folder });
    expect(moved).toMatchObject({ directory: folder, modelSelection: { ref: { modelId: 'named-model' } },
      teamCredentialBindings: [{ resourceId: resource.id, expectedResourceRevision: 7 }] });
    expect(moved).not.toHaveProperty('modelSelectionInput');
    // An edited model replaces the accepted one instead of standing beside it.
    const remodelled = await replayed({ model: { modelId: 'edited-model', updatedAt: 3 } });
    expect(remodelled).toMatchObject({ modelSelectionInput: { modelId: 'edited-model' }, teamCredentialBindings: [{ resourceId: resource.id }] });
    expect(remodelled).not.toHaveProperty('modelSelection');
    expect(await materialize({ definition: authored, context: chosenContext, effects: { ...effects, readLaunchProfile: async () => null } }))
      .toMatchObject({ ok: false, error: { code: 'target_unavailable', reason: 'profile_unavailable', blockId: 'start' } });
  });

  it('freezes the same Preset policy and Team choice for a fixed leaf and a model participant', async () => {
    const purpose = { consumer: agentTarget.identity, purpose: 'auth' };
    const service = { pluginId: 'test.accounts', localId: 'auth' };
    const connectedChoice = { source: 'team_resource', resourceId: 'team-auth', deliveryMode: 'brokered' } as const;
    const resource = TeamCredentialResourceCatalogEntryV1Schema.parse({
      id: 'team-auth', teamId: 'team-a', displayName: null, sourceOwnerDisplayName: null, resourceRevision: 7,
      readiness: { kind: 'available' }, recoveryAction: null, mayBroker: true, mayReceiveDirect: false,
      directMaterialState: 'never_delivered', sessionUsePolicy: 'personal_allowed', providerModels: [],
      connectedServiceSelections: [connectedChoice], sourcePresentation: { kind: 'connected_service', service },
    });
    let preset = LaunchProfileV2Schema.parse({ ...emptyProfile('team-review'), approvalProfileId: 'profile:review',
      connectedAccounts: [{ purpose, choice: { account: 'team', resourceId: resource.id } }],
      toolCalls: 'hidden', codingPromptBehaviorOverrides: { responseOptions: 'disabled' },
    });
    const launch = projectDiscussionModelParticipantLaunchV1({ agentTarget, profileId: preset.id,
      executionTarget: { serverId: 'home', machineId: 'machine' }, directory: { kind: 'path', path: '/project' },
    });
    const authored = { ...definition, defaults: { agentTarget, profileId: preset.id }, inputs: [
      { name: 'chosen', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } },
    ], blocks: [...definition.blocks, { ...definition.blocks[0], id: 'participant',
      execution: { participant: { kind: 'input', name: 'chosen' } },
    }] };
    const request = { definition: authored, context: { ...context, inputs: { chosen: { kind: 'model', launch } } },
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => preset,
        readSetupConnectedServiceFacts: async () => ({ purposes: [{ purpose, service, target: null, teamResource: null }],
          resources: [resource] }) },
    };
    const accepted = await materialize(request);
    if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
    // The same fixed leaf has no Session to hold the Team credential grant in a detached Run.
    expect(await materialize({ ...request, definition: { ...definition, defaults: authored.defaults },
      context: { ...context, executionTarget: { kind: 'detached_run' } },
    })).toMatchObject({ ok: false, error: { code: 'target_unavailable', reason: 'selection_unavailable', blockId: 'work' } });
    const [fixed, participant] = accepted.snapshot.materializedLeaves;
    expect(fixed.selection).toMatchObject({
      approvalProfileId: 'profile:review', connectedServices: { v: 2 },
      teamCredentialBindings: [{ resourceId: resource.id, expectedResourceRevision: 7 }],
      initialToolCalls: 'hidden', codingPromptBehaviorOverrides: { responseOptions: 'disabled' },
    });
    expect(participant.participant).toMatchObject({ kind: 'model', launch: {
      approvalProfileId: fixed.selection.approvalProfileId, connectedServices: fixed.selection.connectedServices,
      teamCredentialBindings: fixed.selection.teamCredentialBindings,
      initialToolCalls: fixed.selection.initialToolCalls,
      codingPromptBehaviorOverrides: fixed.selection.codingPromptBehaviorOverrides,
    } });
    preset = LaunchProfileV2Schema.parse({ ...preset, approvalProfileId: null, connectedAccounts: null,
      toolCalls: undefined, codingPromptBehaviorOverrides: {} });
    expect(await materialize({ ...request, replay: { snapshot: accepted.snapshot }, effects: {
      ...request.effects, readLaunchProfile: async () => { throw new Error('Replay opened the changed Preset'); },
    } })).toMatchObject({ ok: true, snapshot: { materializedLeaves: accepted.snapshot.materializedLeaves } });
    expect(await materialize(request)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [
      { selection: { approvalProfileId: null, codingPromptBehaviorOverrides: {} } },
      { participant: { launch: { approvalProfileId: null, codingPromptBehaviorOverrides: {} } } },
    ] } });
  });

  it.each(['session', 'detached_run', 'participant'] as const)(
    'keeps a read-only Preset when the Agent defaults to allowing writes (%s)', async road => {
      const base = emptyProfile('read-only-workspace');
      const config = { model: { value: null, updatedAtMs: 1 }, mode: { value: null, updatedAtMs: 1 },
        permissionIntent: { value: null, updatedAtMs: 1 }, options: {}, workspaceWrites: 'allow' as const };
      const launch = projectDiscussionModelParticipantLaunchV1({ agentTarget, profileId: base.id,
        executionTarget: { serverId: 'home', machineId: 'machine' }, directory: { kind: 'path', path: '/project' },
        configuration: config });
      const participant = road === 'participant';
      const request = {
        definition: participant ? { ...definition, inputs: [
          { name: 'chosen', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } },
        ], blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] }
          : { ...definition, defaults: { agentTarget, profileId: base.id } },
        context: { ...context, inputs: participant ? { chosen: { kind: 'model', launch } } : {},
          executionTarget: { kind: road === 'detached_run' ? 'detached_run' as const : 'session' as const } },
      };
      const admit = (workspaceWrites: 'allow' | 'deny') => materialize({ ...request, effects: {
        resolveTargetAvailability: available,
        readLaunchProfile: async () => LaunchProfileV2Schema.parse({ ...base, configuration: { ...config, workspaceWrites } }),
      } });
      expect(await admit('allow')).toMatchObject({ ok: true, agentStartLeaves: [{ workspaceWrites: 'allow' }] });
      const admitted = await admit('deny');
      expect(admitted).toMatchObject({ ok: true, agentStartLeaves: [{ workspaceWrites: 'deny' }] });
      if (!admitted.ok) throw new Error(JSON.stringify(admitted.error));
      const snapshot = WorkflowAcceptedSnapshotV1Schema.parse(JSON.parse(JSON.stringify(admitted.snapshot)));
      expect(snapshot.materializedLeaves[0]).toMatchObject(participant
        ? { participant: { launch: { configuration: { workspaceWrites: 'deny' } } } }
        : { selection: { workspaceWrites: 'deny' } });
      expect(await materialize({ ...request, replay: { snapshot }, effects: {
        resolveTargetAvailability: available,
        readLaunchProfile: async () => { throw new Error('Replay opened the changed Preset'); },
      } })).toMatchObject({ ok: true, agentStartLeaves: [{ workspaceWrites: 'deny' }] });
    });

  it('admits a launch Profile on a background step, which its Run start carries, without a Session transcript choice', async () => {
    const agentKey = 'agent:happier.agent.codex/codex';
    const profile = LaunchProfileV2Schema.parse({ ...emptyProfile('run-profile'), codingPromptBehaviorOverrides: {},
      defaultPersistenceModeByTargetKey: { [agentKey]: 'direct' } });
    const detached = { ...context, executionTarget: { kind: 'detached_run' as const } };
    const withProfile = { ...definition, defaults: { ...definition.defaults, profileId: 'run-profile' } };
    const result = await materialize({ definition: withProfile, context: detached,
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => profile } });
    expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ executionTarget: { kind: 'detached_run' },
      selection: { profileId: 'run-profile' } }] } });
    if (result.ok) expect(result.snapshot.materializedLeaves[0]?.selection).not.toHaveProperty('transcriptStorage');
    const withEnvironment = LaunchProfileV2Schema.parse({ ...profile, extraEnvironmentVariables: [{ name: 'TOKEN', value: 'x' }] });
    expect(await materialize({ definition: withProfile, context: detached,
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => withEnvironment } }))
      .toMatchObject({ ok: false, error: { code: 'target_unavailable', blockId: 'work' } });
  });

  it.each(['project_checkout', 'new_worktree'] as const)('admits a fresh model participant with an explicit %s workspace', async kind => {
    const launch = projectDiscussionModelParticipantLaunchV1({ executionTarget: { serverId: 'home', machineId: 'machine' },
      directory: { kind: 'path', path: '/project' }, agentTarget });
    const workspace = kind === 'new_worktree' ? { kind, source: { kind: 'original' as const } } : { kind };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'chosen', valueType: 'json', required: true,
      inputType: { hostType: 'agentParticipant' } }], blocks: [{ ...definition.blocks[0],
      execution: { participant: { kind: 'input', name: 'chosen' }, workspace } }] };
    const result = await materialize({ definition: authored, context: { ...context,
      inputs: { chosen: { kind: 'model', launch } }, workspaceTarget: { ...context.workspaceTarget, originalCommittedRevision: 'a'.repeat(40) } } });
    expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
      participant: { kind: 'model', launch }, authoredWorkspace: workspace,
    }] } });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(await materialize({ definition: authored, context: { ...context, inputs: result.snapshot.inputs,
      workspaceTarget: result.snapshot.workspaceTarget }, replay: { snapshot: result.snapshot } })).toMatchObject({ ok: true });
    const session = { serverId: 'home', sessionId: 'existing' };
    expect(await materialize({ definition: authored, context: { ...context, inputs: { chosen: { kind: 'session', session } } },
      effects: { resolveTargetAvailability: available, resolveSessionTarget: async () => ({ address: session, machineId: 'machine' }) } }))
      .toMatchObject({ ok: false, error: { code: 'invalid_input', blockId: 'work' } });
  });
  it.each([
    { defaults: {}, execution: undefined, expected: 'profile:origin' },
    { defaults: { approvalProfileId: 'profile:default' }, execution: undefined, expected: 'profile:default' },
    { defaults: { approvalProfileId: 'profile:default' }, execution: { approvalProfileId: 'profile:step' }, expected: 'profile:step' },
    { defaults: { approvalProfileId: 'profile:default' }, execution: { approvalProfileId: null }, expected: null },
    { defaults: { approvalProfileId: null }, execution: undefined, expected: null },
  ])('freezes one reference for Agent and Action leaves with step/default/origin precedence ($expected)', async ({ defaults, execution, expected }) => {
    const accepted = await materialize({ definition: { ...definition, defaults: { agentTarget, ...defaults }, blocks: [
      { ...definition.blocks[0], execution },
      { kind: 'action', id: 'list', actionId: 'workflow.trigger.list', execution,
        input: { scope: { kind: 'literal', value: 'account_all' } } },
    ] }, context: { ...context, origin: { kind: 'direct', actionPolicy: {
      authority: 'account_automation', approvalProfileId: 'profile:origin',
    } } }, effects: { resolveTargetAvailability: available, readActionContract: async () =>
      freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec('workflow.trigger.list'))) },
    });
    expect(accepted).toMatchObject({ ok: true });
    if (!accepted.ok) throw new Error(accepted.error.code);
    expect(accepted.snapshot.materializedLeaves.map(leaf => leaf.selection.approvalProfileId)).toEqual([expected, expected]);
  });
  // DESIGN-V2 12-14: a trigger's profile belongs to the new work its Run starts. A Session that already
  // exists keeps its own, so delivering into it must not ask for a different one.
  it.each([
    { name: "the trigger's own choice", source: 'trigger' as const, delivered: undefined },
    { name: 'a profile with no recorded trigger choice', source: undefined, delivered: 'profile:trigger' },
  ])('keeps $name off the steps that write into an existing Session', async ({ source, delivered }) => {
    const existing = { kind: 'existing_session', sessionId: 'watched', machineId: 'machine' };
    const fromStep = (blockId: string) => ({ kind: 'from_step', producer: { blockId, scope: { kind: 'current' } } });
    const step = (id: string, conversation?: object, extra?: object) => ({ ...definition.blocks[0], id,
      ...(conversation || extra ? { execution: { ...(conversation ? { conversation } : {}), ...extra } } : {}) });
    const accepted = await materialize({ definition: { ...definition, defaults: { agentTarget }, blocks: [
      step('deliver', { kind: 'origin_session' }), step('named', existing), step('reply', fromStep('deliver')),
      step('chosen', existing, { approvalProfileId: 'profile:step' }),
      step('fresh'), step('continue', fromStep('fresh')),
      { kind: 'action', id: 'list', actionId: 'workflow.trigger.list', input: { scope: { kind: 'literal', value: 'account_all' } } },
    ] }, context: { ...context, origin: { kind: 'direct', originSessionId: 'watched', actionPolicy: {
      authority: 'account_automation', approvalProfileId: 'profile:trigger',
      ...(source ? { approvalProfileSource: source } : {}),
    } } }, effects: { resolveTargetAvailability: available, readActionContract: async () =>
      freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec('workflow.trigger.list'))) },
    });
    if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
    expect(Object.fromEntries(accepted.snapshot.materializedLeaves.map(leaf =>
      [leaf.blockId, [leaf.selection.approvalProfileId, leaf.approvalProfileSource]]))).toEqual({
      deliver: [delivered, undefined], named: [delivered, undefined], reply: [delivered, undefined],
      chosen: ['profile:step', 'step'],
      fresh: ['profile:trigger', source], continue: ['profile:trigger', source], list: ['profile:trigger', source],
    });
  });
  it('asks in the work a trigger that asks first starts, and keeps the Workflow profile for an existing Session', async () => {
    const existing = { kind: 'existing_session', sessionId: 'watched', machineId: 'machine' };
    const accepted = await materialize({ definition: { ...definition, defaults: { agentTarget, approvalProfileId: 'custom:own' }, blocks: [
      { ...definition.blocks[0], id: 'fresh' }, { ...definition.blocks[0], id: 'looser', execution: { approvalProfileId: null } },
      { ...definition.blocks[0], id: 'deliver', execution: { conversation: existing } },
    ] }, context: { ...context, origin: { kind: 'direct', actionPolicy: { authority: 'account_automation',
      approvalProfileId: 'builtin:external_restricted', approvalProfileSource: 'trigger' } } }, effects: { resolveTargetAvailability: available } });
    if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
    expect(Object.fromEntries(accepted.snapshot.materializedLeaves.map(leaf =>
      [leaf.blockId, [leaf.selection.approvalProfileId, leaf.approvalProfileSource]]))).toEqual({
      fresh: ['builtin:external_restricted', 'trigger'], looser: ['builtin:external_restricted', 'trigger'], deliver: ['custom:own', 'workflow'],
    });
  });
  describe('for a nested Workflow', () => {
    const childId = '22222222-2222-4222-8222-222222222222';
    const child = { ...definition, defaults: { agentTarget, approvalProfileId: 'custom:own' } };
    const nesting = { ...definition, blocks: [{ kind: 'workflow', id: 'call', workflowRef: childId, input: {} }] };
    it('runs a nested Workflow under the profile saved in it and keeps who saved it', async () => {
      const savedBy = { kind: 'agent', accountId: 'account' };
      const accepted = await materialize({ definition: nesting, effects: { resolveTargetAvailability: available,
        readWorkflowDefinition: async () => ({ definition: child, sourceKey: childId, savedBy }) } });
      if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
      expect(accepted.snapshot.materializedLeaves.find(leaf => leaf.blockId === 'work')?.selection.approvalProfileId).toBe('custom:own');
      // A replay reads no Workflow again, so it keeps who saved this one from the Run it repeats.
      const again = await materialize({ replay: { snapshot: accepted.snapshot } });
      if (!again.ok) throw new Error(JSON.stringify(again.error));
      for (const { snapshot } of [accepted, again]) expect(snapshot.frozenChildrenSavedBy).toEqual({ [childId]: savedBy });
    });
  });
  it.each(['literal', 'input', 'item', 'model', 'child'] as const)('demands the selected Role at the canonical %s resolution and freezes its layered facts', async (kind) => {
    const roleId = 'selected-role';
    const reads: string[] = [];
    const source = RoleArtifactV1Schema.parse({ name: 'Selected', instructions: roleInstructionsFromTextV1('Source instructions'),
      engine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget) }, runsAs: { kind: 'session' },
      workspaceWrites: 'allow', secondOpinion: 'off', enabled: true });
    const withRole = { ...definition, roles: [{ roleId, workspaceWrites: 'deny' }],
      defaults: { roleId: roleId } };
    const launch = { executionTarget: { serverId: 'home', machineId: 'machine' },
      directory: { kind: 'path', path: '/project' }, agentTarget, roleId };
    const authored = kind === 'literal' ? withRole : kind === 'child' ? { ...definition,
      blocks: [{ kind: 'workflow', id: 'nested', workflowRef: 'builtin:selected-child', input: {} }] }
      : kind === 'input' ? { ...withRole, defaults: {}, inputs: [{ name: 'chosen', valueType: 'json', required: true }],
        blocks: [{ ...definition.blocks[0], execution: { engine: { kind: 'input', name: 'chosen' } } }] }
      : kind === 'item' ? { ...withRole, defaults: {}, inputs: [{ name: 'choices', valueType: 'json', required: true }],
        blocks: [{ kind: 'loop', id: 'each', repetition: { kind: 'items', items: { kind: 'input', name: 'choices' },
          execution: 'parallel', failurePolicy: 'collect_outcomes' },
        body: [{ ...definition.blocks[0], execution: { engine: { kind: 'item', field: 'value' } } }] }] }
      : { ...withRole, defaults: {}, inputs: [{ name: 'chosen', valueType: 'json', required: true,
        inputType: { hostType: 'agentParticipant' } }],
        blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] };
    const inputs = kind === 'input' ? { chosen: { role: roleId } } : kind === 'item' ? { choices: [{ role: roleId }, { role: roleId }] }
      : kind === 'model' ? { chosen: { kind: 'model', launch } } : {};
    const effects = { resolveTargetAvailability: available,
      readWorkflowDefinition: async () => ({ definition: withRole, sourceKey: 'builtin:selected-child' }),
      readRoleSelection: async (selectedId?: string) => {
        if (selectedId === undefined) return {};
        reads.push(selectedId);
        return { settingsRoles: { [selectedId]: source },
          settingsOverrides: { [selectedId]: { roleId: selectedId, instructionsOverride: roleInstructionsFromTextV1('Fresh settings instructions') } } };
      },
    };
    const accepted = await materialize({ definition: authored, context: { ...context, inputs },
      roleOverrides: [{ roleId, secondOpinion: 'encouraged' }], effects });
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, snapshot: { materializedLeaves: expect.arrayContaining([
      expect.objectContaining({ role: expect.objectContaining({ roleId, instructions: roleInstructionsFromTextV1('Fresh settings instructions'),
        workspaceWrites: 'deny', secondOpinion: 'encouraged' }) }),
    ]) } });
    expect(reads).toEqual([roleId]);
    if (!accepted.ok) throw new Error(accepted.error.code);
    reads.length = 0;
    const replay = await materialize({ definition: authored, context: { ...context, inputs },
      replay: { snapshot: accepted.snapshot }, effects: { ...effects,
        readRoleSelection: async (selectedId?: string) => {
          if (selectedId === undefined) return {};
          reads.push(selectedId); throw new Error('Live Role source is unavailable');
        } } });
    expect(replay).toMatchObject({ ok: true });
    expect(reads).toEqual([]);
  });

  describe('what a Preset sets up for an Agent step', () => {
    const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
    const limited = LaunchProfileV2Schema.parse({ ...emptyProfile('only-read'), preferredAgentTargetKey: agentTargetKey, configuration: {
      allowedTools: ['Read'], unlistedTools: 'deny', mode: { value: 'plan', updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1 },
      permissionIntent: { value: null, updatedAtMs: 1 }, options: { reasoning_effort: { value: 'low', updatedAtMs: 1 } },
    } });
    const effects = { resolveTargetAvailability: available, readLaunchProfile: async () => limited };
    const setUp = { allowedTools: ['Read'], unlistedTools: 'deny',
      sessionConfigOptionOverrides: { overrides: { reasoning_effort: { value: 'low' } } } };

    it('keeps its tool list, mode and options in a Session step', async () => {
      const result = await materialize({ definition: { ...definition, defaults: { agentTarget, profileId: limited.id } }, effects });
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
        selection: { ...setUp, acpSessionModeId: 'plan' } }] } });
    });

    it('keeps its tool list and options in a background step', async () => {
      const result = await materialize({ definition: { ...definition, blocks: [{ ...definition.blocks[0],
        execution: { profileId: limited.id, executionTarget: { kind: 'detached_run' } } }] }, effects });
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ selection: setUp }] } });
    });

    it('lets the step choose its own tools, mode and options', async () => {
      const own = { allowedTools: ['Grep'], acpSessionModeId: 'build',
        sessionConfigOptionOverrides: { v: 1, updatedAt: 2, overrides: { reasoning_effort: { value: 'high', updatedAt: 2 } } } };
      const result = await materialize({ definition: { ...definition, blocks: [{ ...definition.blocks[0],
        execution: { profileId: limited.id, ...own } }] }, effects });
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ selection: own }] } });
      if (result.ok) expect(result.snapshot.materializedLeaves[0]!.selection.unlistedTools).toBeUndefined();
    });

    it('keeps its tool list, not its permission, mode and options, when the step names another Agent', async () => {
      const other = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
      const result = await materialize({ definition: { ...definition, defaults: {}, blocks: [{ ...definition.blocks[0],
        execution: { profileId: limited.id, agentTarget: other } }] }, effects: { ...effects, readLaunchProfile: async () => LaunchProfileV2Schema.parse({
        ...limited, configuration: { ...limited.configuration, permissionIntent: { value: 'yolo', updatedAtMs: 1 } } }) } });
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
        selection: { agentTarget: other, allowedTools: ['Read'], unlistedTools: 'deny' } }] } });
      if (!result.ok) return;
      const { selection } = result.snapshot.materializedLeaves[0]!;
      expect([selection.permissionMode, selection.acpSessionModeId, selection.sessionConfigOptionOverrides]).toEqual([undefined, undefined, undefined]);
    });

    it('approves nothing in advance for another Agent', async () => {
      const other = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
      const { unlistedTools: _deny, ...configuration } = limited.configuration!;
      const result = await materialize({ definition: { ...definition, defaults: { agentTarget: other, profileId: limited.id } },
        effects: { ...effects, readLaunchProfile: async () => LaunchProfileV2Schema.parse({ ...limited, configuration }) } });
      expect(result).toMatchObject({ ok: true });
      if (result.ok) expect(result.snapshot.materializedLeaves[0]!.selection.allowedTools).toBeUndefined();
    });

    it('holds the permission it saved to the ceiling of an Agent that starts the Workflow', async () => {
      const wide = LaunchProfileV2Schema.parse({ ...limited, configuration: { ...limited.configuration,
        mode: { value: null, updatedAtMs: 1 }, options: {}, permissionIntent: { value: 'yolo', updatedAtMs: 1 } } });
      const start = { definition: { ...definition, defaults: { agentTarget, profileId: wide.id } },
        effects: { ...effects, readLaunchProfile: async () => wide } };
      expect(await materialize(start)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ selection: { permissionMode: 'yolo' } }] } });
      expect(await materialize({ ...start, admission: { kind: 'agent', admitLeaf: async leaf => admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
        { kind: 'workflow_run_leaf', leaf }, { caller: { kind: 'session', sessionId: 'origin', starterDepth: 1, turnDepth: 1 },
          baseline: { machineId: 'machine', directory: '/project', configuration: { agentTarget, permissionMode: 'default' } },
          ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'read-only' }) } }))
        .toMatchObject({ ok: false, error: { code: 'definition_exceeds_authority', cause: { code: 'permission_exceeds_ceiling' } } });
    });

    it.each([false, true])('keeps its tool list for a chosen participant (with a Role that sets the effort: %s)', async withRole => {
      const roleId = 'careful';
      const role = RoleArtifactV1Schema.parse({ name: 'Careful', instructions: roleInstructionsFromTextV1('Role'),
        engine: { agentTargetKey, modelId: 'model-a', effort: 'high' }, runsAs: { kind: 'session' }, workspaceWrites: 'allow',
        secondOpinion: 'off', enabled: true });
      const authored = { version: 1, defaults: {}, inputs: [{ name: 'chosen', valueType: 'json', required: true,
        inputType: { hostType: 'agentParticipant' } }],
        blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] };
      const launch = { executionTarget: { serverId: 'home', machineId: 'machine' }, directory: { kind: 'path', path: '/project' },
        agentTarget, profileId: limited.id, ...(withRole ? { roleId } : {}) };
      const result = await materialize({ definition: authored, context: { ...context, inputs: { chosen: { kind: 'model', launch } } },
        effects: { ...effects, readRoleSelection: async (id?: string) => id === roleId ? { settingsRoles: { [roleId]: role } } : {} } });
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ participant: { launch: {
        configuration: { allowedTools: ['Read'], unlistedTools: 'deny', mode: { value: 'plan' }, options: { reasoning_effort: { value: 'low' } } },
      } } }] } });
    });
  });

  it('inherits the ambient launch Profile when a named Role consumes origin defaults', async () => {
    const authored = { ...definition, defaults: { roleId: 'scout' } };
    const result = await materialize({ definition: authored, effects: {
      resolveTargetAvailability: available,
      readRoleSelection: async roleId => roleId === undefined
        ? { defaultEngine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget) }, defaultProfileId: 'origin-profile' }
        : {},
      readLaunchProfile: async () => emptyProfile('origin-profile'),
    } });
    expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
      role: { roleId: 'scout' }, selection: { profileId: 'origin-profile' },
    }] } });
  });

  it.each(['explicit Role', 'Preset supplies Role'])('freezes and replays a model participant with %s', async roleSource => {
    const roleId = 'selected-role';
    const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
    const modelSelection = { v: 2 as const, updatedAt: 1, ref: { source: 'native' as const, agentTargetKey, modelId: 'model-a' } };
    const role = RoleArtifactV1Schema.parse({ name: 'Selected', instructions: roleInstructionsFromTextV1('Role'), engine: { agentTargetKey, modelId: 'model-a' },
      runsAs: { kind: 'session' }, workspaceWrites: 'deny', secondOpinion: 'off', enabled: true });
    const preset = roleSource === 'Preset supplies Role' ? LaunchProfileV2Schema.parse({
      ...emptyProfile('review-preset'), startsAs: { kind: 'role', roleId },
    }) : undefined;
    const launch = projectDiscussionModelParticipantLaunchV1({
      executionTarget: { serverId: 'home', machineId: 'machine' }, directory: { kind: 'path', path: '/project' },
      agentTarget, ...(preset ? { profileId: preset.id } : { roleId }), modelSelection,
    });
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'chosen', valueType: 'json', required: true,
      inputType: { hostType: 'agentParticipant' } }],
      blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] };
    const chosenContext = { ...context, inputs: { chosen: { kind: 'model', launch } } };
    const accepted = await materialize({ definition: authored, context: chosenContext,
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => preset ?? null,
        readRoleSelection: async (id?: string) => id === roleId ? { settingsRoles: { [roleId]: role } } : {} } });
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
      role: { roleId, workspaceWrites: 'deny' }, participant: { kind: 'model', launch: { modelSelection, roleId } },
    }] } });
    if (!accepted.ok) throw new Error(accepted.error.code);
    const readAgain = async () => { throw new Error('Replay cannot reopen a Preset or Role'); };
    const replay = await materialize({ definition: authored, context: chosenContext,
      replay: { snapshot: accepted.snapshot }, effects: { resolveTargetAvailability: available,
        readLaunchProfile: readAgain, readRoleSelection: readAgain } });
    expect(replay).toMatchObject({ ok: true, snapshot: { materializedLeaves: accepted.snapshot.materializedLeaves } });
  });

  it('preserves a configured Agent identity from an engine option key through admission', async () => {
    const configured = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId: 'configured' };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'engines', valueType: 'json', required: true }], blocks: [{
      kind: 'loop', id: 'planners', repetition: { kind: 'items', items: { kind: 'input', name: 'engines' }, execution: 'parallel', failurePolicy: 'collect_outcomes' },
      body: [{ ...definition.blocks[0], execution: { engine: { kind: 'item', field: 'value' } } }],
    }] };
    expect(await materialize({ definition: authored, context: { ...context, inputs: { engines: [buildBackendTargetKeyV2(configured)] } } }))
      .toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ selection: { agentTarget: configured } }] } });
  });
  it('freezes an input roster for result-selected participants without admitting a new identity', async () => {
    const participants = [{ kind: 'session', session: { serverId: 'home', sessionId: 'one' } },
      { kind: 'session', session: { serverId: 'home', sessionId: 'two' } }];
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'participants', valueType: 'json', required: true,
      multiple: true, inputType: { hostType: 'agentParticipant' } }], blocks: [
      { kind: 'step', id: 'select', document: { text: 'Select', references: [], attachments: [] }, execution: { agentTarget } },
      { kind: 'loop', id: 'speakers', repetition: { kind: 'items', items: { kind: 'result', producer: { blockId: 'select', scope: { kind: 'current' } }, path: [] },
        execution: 'parallel', failurePolicy: 'collect_outcomes' }, body: [{ ...definition.blocks[0],
        execution: { participant: { kind: 'item', field: 'value', roster: 'participants' } } }] },
    ] };
    const result = await materialize({ definition: authored, context: { ...context, inputs: { participants } }, effects: {
      resolveTargetAvailability: available, resolveSessionTarget: async value => ({ address: value as { serverId: string; sessionId: string }, machineId: 'machine' }),
    } });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const leaf = result.snapshot.materializedLeaves.find(leaf => leaf.blockId === 'work')!;
    expect(resolveWorkflowAcceptedStepSelectionV1(leaf, participants[1]).participant).toMatchObject({ kind: 'session', session: participants[1]!.session });
    expect(() => resolveWorkflowAcceptedStepSelectionV1(leaf, { kind: 'session', session: { serverId: 'home', sessionId: 'unadmitted' } }))
      .toThrow(expect.objectContaining({ code: 'invalid_input' }));
  });
  it.each(['direct', 'engine_binding', 'child'] as const)('admits Discussion delivery to an attributed detached %s Agent through the existing result obligation', async topology => {
    const detached = { ...definition, blocks: [{ ...definition.blocks[0], execution: {
      executionTarget: { kind: 'detached_run' }, conversation: { kind: 'fresh' } } }] };
    const authored = topology === 'child' ? { ...definition, blocks: [{ kind: 'workflow', id: 'nested',
      workflowRef: 'plugin:external.workflow/detached', input: {} }] }
      : topology === 'engine_binding' ? { ...definition, inputs: [{ name: 'engine', valueType: 'json', required: true }],
        roles: [{ roleId: 'detached', name: 'Detached', instructions: roleInstructionsFromTextV1('Work'), runsAs: { kind: 'background_run', intent: 'task' },
          engine: { agentTargetKey: 'agent:happier.agent.codex/codex' } }], blocks: [{ ...definition.blocks[0],
          execution: { engine: { kind: 'input', name: 'engine' }, conversation: { kind: 'fresh' } } }] } : detached;
    let observedTargets = 0;
    const effects = { resolveTargetAvailability: async () => { observedTargets += 1; return true; },
      readWorkflowDefinition: async () => ({ definition: detached, sourceKey: 'plugin:external.workflow/detached' }) };
    const inputs = topology === 'engine_binding' ? { engine: { role: 'detached' } } : {};
    expect(await materialize({ definition: authored, context: { ...context, inputs }, effects })).toMatchObject({ ok: true });
    observedTargets = 0;
    const discussion = { discussion: { serverId: 'home', discussionId: 'discussion-1' }, messageId: 'question-1', throughSeq: 1 };
    expect(await materialize({ definition: authored, context: { ...context, inputs,
      origin: { kind: 'direct', discussion }, resultDelivery: { kind: 'originating_discussion', ...discussion } }, effects }))
      .toMatchObject({ ok: true, snapshot: { resultDelivery: { kind: 'originating_discussion', ...discussion } } });
    expect(observedTargets).toBeGreaterThan(0);
  });
  it('freezes an input-selected existing participant on its own Home and Machine', async () => {
    const session = { serverId: 'home-b', sessionId: 'reviewer' };
    const participant = { kind: 'session', session };
    const authored = { version: 1, defaults: { agentTarget, permissionMode: 'read-only' }, inputs: [{ name: 'reviewer', valueType: 'json', required: true,
      inputType: { hostType: 'agentParticipant' } }], blocks: [{ ...definition.blocks[0],
      execution: { participant: { kind: 'input', name: 'reviewer' } } }] };
    const result = await materialize({ definition: authored, context: { ...context, inputs: { reviewer: participant } },
      effects: { resolveTargetAvailability: available, resolveSessionTarget: async value =>
        JSON.stringify(value) === JSON.stringify(session) ? { address: session, machineId: 'machine-b' } : null } });
    expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{
      participant: { kind: 'session', session, machineId: 'machine-b' }, executionTarget: { kind: 'session' },
      selection: { conversation: { kind: 'existing_session', sessionId: 'reviewer', machineId: 'machine-b' } },
    }] } });
    if (!result.ok) return;
    const accepted = WorkflowAcceptedSnapshotV1Schema.parse(result.snapshot);
    expect(accepted.materializedLeaves[0]!.selection).toEqual({ conversation: {
      kind: 'existing_session', sessionId: 'reviewer', machineId: 'machine-b',
    } });
    expect(resolveWorkflowAcceptedStepSelectionV1(accepted.materializedLeaves[0]!, undefined, { reviewer: participant }).participant)
      .toEqual({ kind: 'session', session, machineId: 'machine-b' });
    expect(await materialize({ definition: authored, context: { ...context, inputs: { reviewer: participant } },
      effects: { resolveTargetAvailability: available, resolveSessionTarget: async () => ({
        address: session, machineId: 'replaced-machine',
      }) }, replay: { snapshot: accepted } })).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
    expect(await materialize({ definition: authored, context: { ...context, inputs: { reviewer: participant },
      actionCaller: { kind: 'session', sessionId: 'starter', starterDepth: 0, turnDepth: 0 } },
      effects: { resolveTargetAvailability: available, resolveSessionTarget: async () => ({ address: session, machineId: 'machine-b' }) } }))
      .toMatchObject({ ok: false, error: { code: 'target_unavailable', reason: 'run_admission_unavailable' } });
  });

  it.each(['profile:step', null] as const)('freezes the complete model launch and approval reference for each admitted item choice (%s)', async approvalProfileId => {
    const launch = { executionTarget: { serverId: 'home-b', machineId: 'machine' },
      directory: { kind: 'path', path: '/review' }, agentTarget, permissionMode: 'read-only',
      profileId: 'review-profile', title: 'Reviewer', primaryTeamId: 'team-a' };
    const participant = { kind: 'model', launch };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'reviewers', valueType: 'json', multiple: true, required: true,
      inputType: { hostType: 'agentParticipant' } }], blocks: [{ kind: 'loop', id: 'opinions',
      repetition: { kind: 'items', items: { kind: 'input', name: 'reviewers' }, execution: 'parallel', failurePolicy: 'collect_outcomes' },
      body: [{ ...definition.blocks[0], execution: { participant: { kind: 'item', field: 'value' }, approvalProfileId } }] }] };
    const result = await materialize({ definition: authored, context: { ...context, inputs: { reviewers: [participant] } },
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => emptyProfile('review-profile') } });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    const accepted = WorkflowAcceptedSnapshotV1Schema.parse(result.snapshot);
    expect(resolveWorkflowAcceptedStepSelectionV1(accepted.materializedLeaves[0]!, participant, accepted.inputs).selection.approvalProfileId)
      .toEqual(approvalProfileId);
    expect(resolveWorkflowAcceptedStepSelectionV1(accepted.materializedLeaves[0]!, participant, accepted.inputs).participant)
      .toEqual({ ...participant, launch: { ...launch, codingPromptBehaviorOverrides: {} } });
    expect(() => resolveWorkflowAcceptedStepSelectionV1(accepted.materializedLeaves[0]!, {
      kind: 'model', launch: { ...launch, directory: { kind: 'path', path: '/different' } },
    }, accepted.inputs)).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    expect(await materialize({ definition: authored, context: { ...context, inputs: { reviewers: [{
      kind: 'model', launch: { ...launch, executionTarget: { ...launch.executionTarget, machineId: 'other-machine' } },
    }] } } })).toMatchObject({ ok: false, error: { code: 'target_unavailable' } });
    const empty = await materialize({ definition: authored, context: { ...context, inputs: { reviewers: [] } } });
    expect(empty).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ participantBindings: { selections: [] } }] },
      agentStartLeaves: [] });
  });

  it('uses the model launch permission for caller authority despite ambient defaults', async () => {
    const participant = { kind: 'model', launch: { executionTarget: { serverId: 'home-b', machineId: 'machine' },
      directory: { kind: 'path', path: '/review' }, agentTarget, permissionMode: 'yolo' } };
    const authored = { version: 1, defaults: { permissionMode: 'read-only' },
      inputs: [{ name: 'chosen', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } }],
      blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] };
    const contextWithChoice = { ...context, inputs: { chosen: participant } };
    expect(await materialize({ definition: authored, context: contextWithChoice }))
      .toMatchObject({ ok: true, agentStartLeaves: [{ facts: { permissionMode: 'yolo' } }] });
    expect(await materialize({ definition: authored, context: contextWithChoice,
      admission: { kind: 'agent', admitLeaf: async leaf => admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
        { kind: 'workflow_run_leaf', leaf }, { caller: { kind: 'session', sessionId: 'origin', starterDepth: 1, turnDepth: 1 },
          baseline: { machineId: 'machine', directory: '/project', configuration: { agentTarget, permissionMode: 'default' } },
          ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'read-only' }) } }))
      .toMatchObject({ ok: false });
    expect(await materialize({ definition: { ...authored, blocks: [{ ...definition.blocks[0],
      execution: { participant: { kind: 'input', name: 'chosen' }, permissionMode: 'read-only' } }] },
      context: contextWithChoice })).toMatchObject({ ok: true,
        snapshot: { materializedLeaves: [{ selection: { permissionMode: 'read-only' } }] },
        agentStartLeaves: [{ facts: { permissionMode: 'yolo' } }] });
  });

  it.each(['profile', 'role'] as const)('keeps a binding-only participant Team model through %s admission and replay', async scenario => {
    const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
    const teamCredentialBindings = [{ v: 1, slot: { kind: 'provider_model' }, resourceId: 'credential',
      expectedResourceRevision: 3, deliveryMode: 'brokered', teamId: 'team',
      providerModelSelection: { agentTargetKey, modelId: 'team-model' } }];
    const roleId = 'participant-role';
    const launch = { executionTarget: { serverId: 'home-b', machineId: 'machine' },
      directory: { kind: 'path', path: '/project' }, agentTarget, profileId: 'profile', teamCredentialBindings,
      ...(scenario === 'role' ? { roleId } : {}) };
    const profile = LaunchProfileV2Schema.parse({ ...emptyProfile('profile'),
      preferredModelSelection: { v: 1, updatedAt: 1, ref: { providerConnectionId: 'profile-connection', agentTargetKey, modelId: 'profile-model' } } });
    const authored = { version: 1, defaults: {},
      roles: [{ roleId, name: 'Participant', instructions: roleInstructionsFromTextV1('Review'), runsAs: { kind: 'session' } }],
      inputs: [{ name: 'chosen', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } }],
      blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] };
    const chosenContext = { ...context, inputs: { chosen: { kind: 'model', launch } } };
    const accepted = await materialize({ definition: authored, context: chosenContext,
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => profile } });
    const expected = { ok: true, agentStartLeaves: [{ facts: {
      modelSelection: { ref: { source: 'team_resource', modelId: 'team-model', resourceId: 'credential' } },
    } }], snapshot: { materializedLeaves: [{
      participant: { kind: 'model', launch: { teamCredentialBindings } },
      selection: { teamCredentialBindings },
      ...(scenario === 'role' ? { role: { roleId, engine: { modelId: 'team-model' } } } : {}),
    }] } };
    expect(accepted, accepted.ok ? undefined : JSON.stringify(accepted.error)).toMatchObject(expected);
    if (!accepted.ok) throw new Error(accepted.error.code);
    expect(resolveWorkflowAcceptedStepSelectionV1(accepted.snapshot.materializedLeaves[0]!, undefined, accepted.snapshot.inputs)
      .selection.teamCredentialBindings).toEqual(teamCredentialBindings);
    expect(await materialize({ definition: authored, context: chosenContext, replay: { snapshot: accepted.snapshot },
      roleSelection: { settingsOverrides: { [roleId]: { roleId, engine: { agentTargetKey, modelId: 'changed-model' } } } },
    })).toMatchObject(expected);
  });

  it.each(['session', 'detached_run'] as const)('refuses a Team key the cloud provider sets in before a %s step starts, and names why', async kind => {
    const team = { resourceId: 'credential', expectedResourceRevision: 3, teamId: 'team' };
    const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
    const chosen = (deliveryMode: 'brokered' | 'vendor-native') => kind === 'session'
      ? { teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' }, ...team, deliveryMode,
        providerModelSelection: { agentTargetKey, modelId: 'team-model' } }] }
      : { modelSelection: { v: 2, updatedAt: 1, ref: { source: 'team_resource', ...team, deliveryMode, agentTargetKey, modelId: 'team-model' } } };
    const start = (deliveryMode: 'brokered' | 'vendor-native') => materialize({ context: { ...context, executionTarget: { kind } },
      definition: { ...definition, blocks: [{ ...definition.blocks[0], execution: { agentTarget, ...chosen(deliveryMode) } }] } });
    expect(await start('vendor-native')).toEqual({ ok: false, error: { code: 'target_unavailable', reason: 'team_key_own_start_only', blockId: 'work' } });
    expect(await start('brokered')).toMatchObject({ ok: true });
  });

  it('lets a step continue its Session whatever key its unused model names', async () => {
    const teamCredentialBindings = [{ v: 1, slot: { kind: 'provider_model' }, resourceId: 'credential', expectedResourceRevision: 3,
      deliveryMode: 'vendor-native', teamId: 'team', providerModelSelection: { agentTargetKey: buildBackendTargetKeyV2(agentTarget), modelId: 'team-model' } }];
    const start = (conversation: object) => materialize({ context: { ...context, origin: { kind: 'direct', originSessionId: 'parent' } },
      definition: { ...definition, defaults: { agentTarget, teamCredentialBindings }, blocks: [{ ...definition.blocks[0], execution: { conversation } }] } });
    expect(await start({ kind: 'origin_session' })).toMatchObject({ ok: true });
    expect(await start({ kind: 'existing_session', sessionId: 'existing', machineId: 'machine' })).toMatchObject({ ok: true });
    expect(await start({ kind: 'fresh' })).toMatchObject({ ok: false, error: { reason: 'team_key_own_start_only' } });
  });

  it('refuses such a Team key of a participant', async () => {
    const teamCredentialBindings = [{ v: 1, slot: { kind: 'provider_model' }, resourceId: 'credential', expectedResourceRevision: 3,
      deliveryMode: 'vendor-native', teamId: 'team', providerModelSelection: { agentTargetKey: buildBackendTargetKeyV2(agentTarget), modelId: 'team-model' } }];
    const launch = { executionTarget: { serverId: 'home', machineId: 'machine' }, directory: { kind: 'path', path: '/project' }, agentTarget, teamCredentialBindings };
    expect(await materialize({ context: { ...context, inputs: { chosen: { kind: 'model', launch } } }, definition: { version: 1, defaults: {},
      inputs: [{ name: 'chosen', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } }],
      blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] } }))
      .toMatchObject({ ok: false, error: { reason: 'team_key_own_start_only', blockId: 'work' } });
  });

  it('freezes a Role model and effort with a separately authored Preset and Team binding intent', async () => {
    const teamCredentialBindings = [{ v: 1, slot: { kind: 'provider_model' }, resourceId: 'credential',
      expectedResourceRevision: 3, deliveryMode: 'brokered' }];
    const launch = { executionTarget: { serverId: 'home-b', machineId: 'machine' },
      directory: { kind: 'path', path: '/review' }, agentTarget, roleId: 'custom', profileId: 'role-profile', teamCredentialBindings };
    const definitionWithRole = { version: 1, defaults: {}, roles: [{ roleId: 'custom', name: 'Custom', instructions: roleInstructionsFromTextV1('Review'),
      runsAs: { kind: 'session' }, engine: { agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'role-model', effort: 'high' } }],
      inputs: [{ name: 'chosen', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } }],
      blocks: [{ ...definition.blocks[0], execution: { participant: { kind: 'input', name: 'chosen' } } }] };
    const result = await materialize({ definition: definitionWithRole,
      context: { ...context, inputs: { chosen: { kind: 'model', launch } } },
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => emptyProfile('role-profile') } });
    expect(result).toMatchObject({ ok: true, agentStartLeaves: [{ facts: {
      modelSelection: { ref: { modelId: 'role-model' } }, profileId: 'role-profile',
      configOptions: { reasoning_effort: { value: 'high' } },
    } }], snapshot: { materializedLeaves: [{ participant: { kind: 'model', launch: {
      modelSelection: { ref: { modelId: 'role-model' } }, profileId: 'role-profile',
      configuration: { options: { reasoning_effort: { value: 'high' } } }, teamCredentialBindings,
    } } }] } });
    if (!result.ok) return;
    expect(resolveWorkflowAcceptedStepSelectionV1(result.snapshot.materializedLeaves[0]!, undefined, result.snapshot.inputs)
      .participant).toEqual(result.snapshot.materializedLeaves[0]!.participant);
    expect(await materialize({ definition: definitionWithRole, context: { ...context, inputs: { chosen: { kind: 'model', launch } } },
      roleSelection: { settingsOverrides: { custom: { roleId: 'custom', engine: {
        agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'changed', effort: 'low',
      } } } }, replay: { snapshot: result.snapshot } }))
      .toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ participant: result.snapshot.materializedLeaves[0]!.participant }] } });
  });

  it('admits sparse Profile permission before caller policy and freezes its fallback across replay', async () => {
    const profile = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'profile', name: 'Profile', extraEnvironmentVariables: [],
      defaultPermissionModeByTargetKey: { 'agent:happier.agent.codex/codex': 'yolo' },
      defaultPersistenceModeByTargetKey: { 'agent:happier.agent.codex/codex': 'direct' },
      preferredModelSelection: { v: 1, updatedAt: 1,
        ref: { agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'profile-model' } },
      compatibilityByTargetKey: { 'agent:happier.agent.codex/codex': true },
      createdAt: 1, updatedAt: 1 });
    const participant = { kind: 'model', launch: { executionTarget: { serverId: 'home-b', machineId: 'machine' },
      directory: { kind: 'path', path: '/review' }, agentTarget, profileId: profile.id } };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'chosen', valueType: 'json', required: true,
      inputType: { hostType: 'agentParticipant' } }], blocks: [{ ...definition.blocks[0],
      execution: { participant: { kind: 'input', name: 'chosen' } } }] };
    const chosenContext = { ...context, inputs: { chosen: participant } };
    const effects = { resolveTargetAvailability: available, readLaunchProfile: async () => profile };
    const accepted = await materialize({ definition: authored, context: chosenContext, effects });
    expect(accepted).toMatchObject({ ok: true, agentStartLeaves: [{ facts: { permissionMode: 'yolo' } }],
      snapshot: { materializedLeaves: [{ participant: { kind: 'model', launch: { permissionMode: 'yolo',
        modelSelection: { ref: { modelId: 'profile-model' } },
      } }, admittedPresetSecretBindingsV1: { directTargets: ['agent:happier.agent.codex/codex'] } }] } });
    expect(await materialize({ definition: authored, context: chosenContext, effects,
      admission: { kind: 'agent', admitLeaf: async leaf => admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
        { kind: 'workflow_run_leaf', leaf }, { caller: { kind: 'session', sessionId: 'origin', starterDepth: 1, turnDepth: 1 },
          baseline: { machineId: 'machine', directory: '/project', configuration: { agentTarget, permissionMode: 'default' } },
          ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'read-only' }) } }))
      .toMatchObject({ ok: false, error: { code: 'definition_exceeds_authority',
        cause: { code: 'permission_exceeds_ceiling' } } });
    if (!accepted.ok) return;
    const changedProfile = { ...profile, defaultPermissionModeByTargetKey: { 'agent:happier.agent.codex/codex': 'read-only' as const } };
    expect(await materialize({ definition: authored, context: chosenContext, replay: { snapshot: accepted.snapshot },
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => changedProfile } }))
      .toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ participant: { kind: 'model', launch: {
        permissionMode: 'yolo',
      } } }] } });
    const configuration = { mode: { value: null, updatedAtMs: 1 }, model: { value: 'local-model', updatedAtMs: 1 },
      permissionIntent: { value: 'read-only', updatedAtMs: 1 }, options: {} };
    const configured = await materialize({ definition: authored, context: { ...context, inputs: { chosen: {
      kind: 'model', launch: { ...participant.launch, configuration },
    } } }, effects });
    expect(configured).toMatchObject({ ok: true, agentStartLeaves: [{ facts: {
      permissionMode: 'read-only', modelSelection: { modelId: 'local-model' },
    } }],
      snapshot: { materializedLeaves: [{ participant: { kind: 'model', launch: { permissionMode: 'read-only' } } }] } });
    if (configured.ok) expect(configured.snapshot.materializedLeaves[0]!.participant?.kind === 'model'
      ? configured.snapshot.materializedLeaves[0].participant.launch.modelSelection : undefined).toBeUndefined();
    const noDefault = await materialize({ definition: authored, context: chosenContext,
      effects: { resolveTargetAvailability: available, readLaunchProfile: async () => emptyProfile(profile.id) } });
    expect(noDefault).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ participant: { kind: 'model', launch: {
      permissionMode: 'default',
    } } }] } });
    if (noDefault.ok) expect(await materialize({ definition: authored, context: chosenContext,
      replay: { snapshot: noDefault.snapshot }, effects }))
      .toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ participant: { kind: 'model', launch: {
        permissionMode: 'default',
      } } }] } });
  });

  it.each(['roster', 'named'] as const)('retains an admitted Review roster on replay and refuses an unsupported or enlarged roster: %s', async witness => {
    const address = { serverId: 'home', sessionId: 'review-target' };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'reviewers', valueType: 'json', required: true },
      ...(witness === 'named' ? [{ name: 'reviewSession', valueType: 'json', required: true, inputType: { hostType: 'session' } }] : [])],
      blocks: [{ kind: 'action', id: 'review', actionId: 'review.start', input: {
        reviewers: { kind: 'input', name: 'reviewers' }, instructions: { kind: 'literal', value: 'Inspect the repository.' },
        target: { kind: 'literal', value: { kind: 'detached' } }, cwd: { kind: 'literal', value: '/project' },
      } }] };
    const acceptedContext = { ...context, inputs: { reviewers: [{ kind: 'session', session: address }], ...(witness === 'named' ? { reviewSession: address } : {}) } };
    const effects: MaterializeWorkflowAcceptedSnapshotV1Input['effects'] = { resolveTargetAvailability: available,
      resolveSessionTarget: async value => {
        const parsed = ActionSessionAddressV1Schema.safeParse(value);
        return parsed.success ? { address: parsed.data, machineId: 'machine' } : null;
      },
      admitSessionAuthority: async () => true,
      readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
    };
    const result = await materialize({ definition: authored, context: acceptedContext, effects });
    expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ sessionAuthorityBindings: expect.arrayContaining([
      { targets: [{ address, machineId: 'machine' }] },
    ]) }] } });
    if (!result.ok) throw new Error(result.error.code);
    const replay = (snapshot = result.snapshot, inputs = acceptedContext.inputs) => materialize({
      definition: snapshot.authoredDefinition, context: { ...acceptedContext, inputs }, replay: { snapshot }, effects });
    expect(await replay()).toMatchObject({ ok: true });
    if (witness === 'named') {
      const predecessor = structuredClone(result.snapshot);
      predecessor.materializedLeaves[0]!.sessionAuthorityBindings = predecessor.materializedLeaves[0]!.sessionAuthorityBindings!
        .filter(binding => binding.inputName !== undefined);
      expect(await replay(predecessor)).toMatchObject({ ok: true });
    }
    const withoutWitness = structuredClone(result.snapshot);
    delete withoutWitness.materializedLeaves[0]!.sessionAuthorityBindings;
    expect(await replay(withoutWitness)).toMatchObject({ ok: false, error: { code: 'invalid_input', blockId: 'review' } });
    expect(await replay(result.snapshot, { ...acceptedContext.inputs, reviewers: [{ kind: 'session', session: { ...address, sessionId: 'other' } }] }))
      .toMatchObject({ ok: false, error: { code: 'invalid_input', blockId: 'review' } });
  });

  it.each(['constrained', 'automation', 'revoked'] as const)('checks current typed Session targets for %s authority without inventing a host grant', async scenario => {
    const address = { serverId: 'home', sessionId: 'review-target' };
    const result = await materialize({ definition: { version: 1, defaults: {}, inputs: [{ name: 'target', valueType: 'json',
      required: true, inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments', actionId: 'reviews.comments.list',
      input: { sessionId: { kind: 'input', name: 'target', path: ['sessionId'] } } }] },
      context: { ...context, inputs: { target: address }, actionCaller: scenario === 'constrained'
        ? { kind: 'session', sessionId: 'origin', starterDepth: 0, turnDepth: 0 }
        : { kind: 'automationRun', runId: 'run', automationId: 'automation', cause: { kind: 'manual', invokedAt: 1 } } },
      admission: scenario === 'constrained' ? { kind: 'user' } : { kind: 'trigger', workDepth: 0,
        admitLeaf: async () => ({ ok: true, stamped: { workDepth: 0 } }) },
      effects: { resolveTargetAvailability: available, resolveSessionTarget: async () => scenario === 'revoked' ? null : { address, machineId: 'machine' },
        readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }) },
    });
    if (scenario === 'automation') expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ sessionAuthorityBindings: [
      { inputName: 'target', targets: [{ address, machineId: 'machine' }] },
    ] }] } });
    else expect(result).toMatchObject({ ok: false, error: { code: scenario === 'revoked' ? 'invalid_input' : 'target_unavailable' } });
  });

  it('freezes typed Session authority for Action-only nested frames without changing their conversation', async () => {
    const first = { serverId: 'home', sessionId: 'first' };
    const second = { serverId: 'home', sessionId: 'second' };
    const child = { version: 1, defaults: {}, inputs: [{ name: 'renamedTarget', valueType: 'json', required: true,
      inputType: { hostType: 'session' } }], blocks: [{ kind: 'action', id: 'comments', actionId: 'reviews.comments.list',
      input: { sessionId: { kind: 'input', name: 'renamedTarget', path: ['sessionId'] } } }] };
    const result = await materialize({ definition: { version: 1, defaults: {}, blocks: [first, second].map((value, index) => ({
      kind: 'workflow', id: `child-${index}`, workflowRef: 'builtin:child', input: { renamedTarget: { kind: 'literal', value } },
    })) }, effects: { resolveTargetAvailability: available,
      readWorkflowDefinition: async () => ({ definition: child, sourceKey: 'builtin:child' }),
      resolveSessionTarget: async value => value && typeof value === 'object' && !Array.isArray(value) && typeof value.sessionId === 'string'
        ? { address: { serverId: 'home', sessionId: value.sessionId }, machineId: `${value.sessionId}-machine` } : null,
      readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: {} }),
    } });
    expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: expect.arrayContaining([expect.objectContaining({
      sourceKey: 'builtin:child', blockId: 'comments', sessionAuthorityBindings: [{ inputName: 'renamedTarget', targets: [
        { address: first, machineId: 'first-machine' }, { address: second, machineId: 'second-machine' },
      ] }],
    })]) } });
    if (!result.ok) throw new Error(result.error.code);
    const replay = await materialize({ definition: result.snapshot.authoredDefinition, context: { ...context, inputs: result.snapshot.inputs },
      replay: { snapshot: result.snapshot }, effects: { resolveTargetAvailability: available,
        resolveSessionTarget: async value => value && typeof value === 'object' && !Array.isArray(value) && value.sessionId === 'first'
          ? { address: first, machineId: 'first-machine' } : null,
      } });
    expect(replay).toMatchObject({ ok: false, error: { code: 'invalid_input', issues: [{ path: '/inputs/renamedTarget' }] } });
  });
  it('refuses Review & converge without an explicit or context-bound reviewSession at its input path', async () => {
    const result = await materialize({ definition: REVIEW_AND_CONVERGE_WORKFLOW_V1,
      context: { ...context, inputs: { reviewers: [{ kind: 'engine', engineId: 'external.review/engine' }] } } });
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_input', issues: [
      { code: 'missing_reference', path: '/inputs/reviewSession' },
    ] } });
  });

  it('binds a typed Session input to its own Machine and keeps an explicit target distinct from origin', async () => {
    const origin = { serverId: 'home', sessionId: 'origin' };
    const target = { serverId: 'home', sessionId: 'reviewed' };
    const authored = { version: 1, defaults: {}, inputs: [{ name: 'reviewSession', valueType: 'json', required: true,
      inputType: { hostType: 'session' }, defaultFrom: 'origin_session' }], blocks: [{ ...definition.blocks[0],
      execution: { conversation: { kind: 'input', name: 'reviewSession' } } }] };
    const effects = { resolveTargetAvailability: available,
      resolveSessionTarget: async (value: unknown) => value === 'origin' || JSON.stringify(value) === JSON.stringify(origin) ? { address: origin, machineId: 'origin-machine' }
        : JSON.stringify(value) === JSON.stringify(target) ? { address: target, machineId: 'review-machine' } : null };
    const fromSession = await materialize({ definition: authored, context: { ...context, origin: { kind: 'direct', originSessionId: 'origin' } }, effects });
    expect(fromSession).toMatchObject({ ok: true, snapshot: { inputs: { reviewSession: origin }, materializedLeaves: [{
      executionTarget: { kind: 'session' }, selection: { conversation: { kind: 'existing_session', sessionId: 'origin', machineId: 'origin-machine' } },
    }] } });
    const explicit = await materialize({ definition: authored,
      context: { ...context, inputs: { reviewSession: target }, origin: { kind: 'direct', originSessionId: 'origin' } }, effects });
    expect(explicit).toMatchObject({ ok: true, snapshot: { inputs: { reviewSession: target }, materializedLeaves: [{
      selection: { conversation: { kind: 'existing_session', sessionId: 'reviewed', machineId: 'review-machine' } },
    }] } });
    const unavailableTarget = await materialize({ definition: authored,
      context: { ...context, inputs: { reviewSession: { serverId: 'other-home', sessionId: 'reviewed' } } }, effects });
    expect(unavailableTarget).toMatchObject({ ok: false, error: { code: 'invalid_input', issues: [{ path: '/inputs/reviewSession' }] } });
    const miswiredTarget = await materialize({ definition: authored, context: { ...context, inputs: { reviewSession: target } },
      effects: { ...effects, resolveSessionTarget: async () => ({ address: origin, machineId: 'origin-machine' }) } });
    expect(miswiredTarget).toMatchObject({ ok: false, error: { code: 'invalid_input', issues: [{ path: '/inputs/reviewSession' }] } });
  });

  it('freezes separate Session input witnesses for each use of a nested workflow', async () => {
    const first = { serverId: 'home', sessionId: 'first' };
    const second = { serverId: 'home', sessionId: 'second' };
    const child = { version: 1, defaults: {}, inputs: [{ name: 'target', valueType: 'json', required: true, inputType: { hostType: 'session' } }],
      blocks: [{ ...definition.blocks[0], execution: { conversation: { kind: 'input', name: 'target' } } }] };
    const result = await materialize({ definition: { version: 1, defaults: {}, blocks: [
      { kind: 'workflow', id: 'first', workflowRef: 'builtin:child', input: { target: { kind: 'literal', value: first } } },
      { kind: 'workflow', id: 'second', workflowRef: 'builtin:child', input: { target: { kind: 'literal', value: second } } },
    ] }, effects: { resolveTargetAvailability: available, readWorkflowDefinition: async () => ({ definition: child, sourceKey: 'builtin:child' }),
      resolveSessionTarget: async value => value && typeof value === 'object' && !Array.isArray(value) && typeof value.sessionId === 'string'
        ? { address: { serverId: 'home', sessionId: value.sessionId }, machineId: `${value.sessionId}-machine` } : null } });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const leaf = WorkflowAcceptedSnapshotV1Schema.parse(result.snapshot).materializedLeaves.find(leaf => leaf.sourceKey === 'builtin:child')!;
    expect(resolveWorkflowAcceptedStepSelectionV1(leaf, undefined, { target: first }).selection.conversation)
      .toEqual({ kind: 'existing_session', sessionId: 'first', machineId: 'first-machine' });
    expect(resolveWorkflowAcceptedStepSelectionV1(leaf, undefined, { target: second }).selection.conversation)
      .toEqual({ kind: 'existing_session', sessionId: 'second', machineId: 'second-machine' });
    expect(() => resolveWorkflowAcceptedStepSelectionV1(leaf, undefined, { target: { serverId: 'home', sessionId: 'third' } }))
      .toThrow(expect.objectContaining({ code: 'invalid_input' }));
  });

  it('keeps non-executable nested data inputs deferred while admitting Session context defaults', async () => {
    const child = { version: 1, defaults: { agentTarget }, inputs: [{ name: 'message', valueType: 'string', required: true }],
      blocks: [{ ...definition.blocks[0], input: [{ kind: 'input', name: 'message' }] }] };
    const result = await materialize({ definition: { version: 1, defaults: { agentTarget }, blocks: [
      { ...definition.blocks[0], id: 'prepare' },
      { kind: 'workflow', id: 'child', workflowRef: 'builtin:child', input: {
        message: { kind: 'result', producer: { blockId: 'prepare', scope: { kind: 'current' } }, path: [] },
      } },
    ] }, effects: { resolveTargetAvailability: available, readWorkflowDefinition: async () => ({ definition: child, sourceKey: 'builtin:child' }) } });
    expect(result).toMatchObject({ ok: true });
  });

  it('freezes input-bound engines through the canonical selection and accepted snapshot reader', async () => {
    const reviewer = { kind: 'agent' as const, identity: { pluginId: 'external.agent', localId: 'reviewer' } };
    const inputs = { answerer: { agentTarget }, settings: { reviewer: { agentTarget: reviewer } } };
    const authored = { version: 1, inputs: [{ name: 'answerer', valueType: 'json', required: true }, { name: 'settings', valueType: 'json', required: true }],
      defaults: {}, blocks: [
        { ...definition.blocks[0], execution: { engine: { kind: 'input', name: 'answerer' } } },
        { ...definition.blocks[0], id: 'review', execution: { engine: { kind: 'input', name: 'settings', path: ['reviewer'] } } },
      ] };
    const result = await materialize({ definition: authored, context: { ...context, inputs } });
    expect(result).toMatchObject({ ok: true, snapshot: { materializedLeaves: [
      { blockId: 'work', selection: { agentTarget } }, { blockId: 'review', selection: { agentTarget: reviewer } },
    ] } });
    if (!result.ok) throw new Error(result.error.code);
    const accepted = WorkflowAcceptedSnapshotV1Schema.parse(result.snapshot);
    inputs.answerer.agentTarget = reviewer;
    const replay = await materialize({ definition: authored, context: { ...context, inputs }, replay: { snapshot: accepted } });
    expect(replay).toMatchObject({ ok: true, snapshot: { materializedLeaves: [
      { selection: { agentTarget } }, { selection: { agentTarget: reviewer } },
    ] } });
    expect(await materialize({ definition: authored, context: { ...context, inputs: { ...inputs, answerer: { agentTarget: reviewer, unexpected: true } } } }))
      .toMatchObject({ ok: false, error: { code: 'invalid_input', blockId: 'work' } });
  });

  it.each(['ordinary step', 'bound engine'] as const)('keeps the Team model ahead of the Profile default for the %s', async scenario => {
    const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
    const modelSelection = { v: 2 as const, updatedAt: 0, ref: {
      source: 'team_resource' as const, teamId: 'team', resourceId: 'credential', expectedResourceRevision: 3,
      deliveryMode: 'brokered' as const, agentTargetKey, modelId: 'team-model',
    } };
    const teamCredentialBindings = [sessionModelSelectionV2TeamBindingIntent(modelSelection)];
    const profile = LaunchProfileV2Schema.parse({ ...emptyProfile('profile'),
      preferredModelSelection: { v: 1, updatedAt: 1, ref: { providerConnectionId: 'profile-connection', agentTargetKey, modelId: 'profile-model' } } });
    const effects = { resolveTargetAvailability: available, readLaunchProfile: async () => profile };
    const expected = { ok: true, agentStartLeaves: [{ facts: { modelSelection } }] };

    if (scenario === 'ordinary step') {
      const authored = { ...definition, defaults: { agentTarget, profileId: profile.id, teamCredentialBindings } };
      const result = await materialize({ definition: authored, effects });
      expect(result).toMatchObject({ ...expected, snapshot: { materializedLeaves: [{ selection: { teamCredentialBindings } }] } });
      return;
    }

    const authored = { version: 1, inputs: [{ name: 'engines', valueType: 'json', required: true }],
      defaults: { profileId: profile.id }, blocks: [{
        kind: 'loop', id: 'panel', repetition: { kind: 'items', items: { kind: 'input', name: 'engines' },
          execution: 'parallel', failurePolicy: 'collect_outcomes' },
        body: [{ ...definition.blocks[0], execution: { engine: { kind: 'item', field: 'value' } } }],
      }] };
    const admit = (engines: JsonValue[]) => materialize({ definition: authored, context: { ...context, inputs: { engines } }, effects });
    expect(await admit([{ agentTarget, teamCredentialBindings }])).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
    expect(await admit([{ agentTarget, modelSelection }])).toMatchObject({ ...expected, snapshot: { materializedLeaves: [
      { engineBindings: { selections: [{ selection: { modelSelection } }] } },
    ] } });
  });

  it('admits every finite item-bound engine and rejects items outside the accepted choices', async () => {
    const second = { kind: 'agent' as const, identity: { pluginId: 'external.agent', localId: 'second' } };
    const engines = [{ agentTarget }, { agentTarget: second }];
    const authored = { version: 1, inputs: [{ name: 'engines', valueType: 'json', required: true }], defaults: {}, blocks: [{
      kind: 'loop', id: 'panel', repetition: { kind: 'items', items: { kind: 'input', name: 'engines' },
        execution: 'parallel', failurePolicy: 'collect_outcomes' },
      body: [{ ...definition.blocks[0], execution: { engine: { kind: 'item', field: 'value' }, conversation: { kind: 'fresh' } } }],
    }] };
    const checked: unknown[] = [];
    const result = await materialize({ definition: authored, context: { ...context, inputs: { engines } },
      effects: { resolveTargetAvailability: async leaf => { checked.push(leaf.selection.agentTarget); return true; } } });
    expect(result).toMatchObject({ ok: true });
    expect(checked).toEqual([agentTarget, second]);
    if (!result.ok) throw new Error(result.error.code);
    const acceptedLeaf = WorkflowAcceptedSnapshotV1Schema.parse(result.snapshot).materializedLeaves[0]!;
    expect(acceptedLeaf).toMatchObject({
      engineBindings: { reference: { kind: 'item', field: 'value' }, selections: [
        { value: engines[0], selection: { agentTarget } }, { value: engines[1], selection: { agentTarget: second } },
      ] },
    });
    expect(resolveWorkflowAcceptedStepSelectionV1(acceptedLeaf, engines[1]).selection.agentTarget).toEqual(second);
    expect(() => resolveWorkflowAcceptedStepSelectionV1(acceptedLeaf, { role: 'unadmitted' }))
      .toThrow(expect.objectContaining({ code: 'invalid_input' }));
    const empty = await materialize({ definition: authored, context: { ...context, inputs: { engines: [] } } });
    expect(empty).toMatchObject({ ok: true, snapshot: { materializedLeaves: [{ engineBindings: { selections: [] } }] } });
    expect(await materialize({ definition: authored, context: { ...context, inputs: { engines } },
      effects: { resolveTargetAvailability: async leaf => leaf.selection.agentTarget?.identity.localId !== 'second' } }))
      .toMatchObject({ ok: false, error: { code: 'target_unavailable', blockId: 'work' } });
  });

  it('freezes distinct input-bound engines for repeated uses of one child definition', async () => {
    const second = { kind: 'agent' as const, identity: { pluginId: 'external.agent', localId: 'second' } };
    const child = { version: 1, inputs: [{ name: 'engine', valueType: 'json', required: true }], defaults: {},
      blocks: [{ ...definition.blocks[0], execution: { engine: { kind: 'input', name: 'engine' }, conversation: { kind: 'fresh' } } }] };
    const result = await materialize({ definition: { version: 1, defaults: {}, blocks: [
      { kind: 'workflow', id: 'one', workflowRef: 'builtin:child', input: { engine: { kind: 'literal', value: { agentTarget } } } },
      { kind: 'workflow', id: 'two', workflowRef: 'builtin:child', input: { engine: { kind: 'literal', value: { agentTarget: second } } } },
    ] }, effects: { resolveTargetAvailability: available, readWorkflowDefinition: async () => ({ definition: child, sourceKey: 'builtin:child' }) } });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const selected = result.snapshot.materializedLeaves.find(leaf => leaf.sourceKey === 'builtin:child')!;
    expect(resolveWorkflowAcceptedStepSelectionV1(selected, undefined, { engine: { agentTarget } }).selection.agentTarget).toEqual(agentTarget);
    expect(resolveWorkflowAcceptedStepSelectionV1(selected, undefined, { engine: { agentTarget: second } }).selection.agentTarget).toEqual(second);
  });

  it('refuses an Action engine binding rather than freezing one item as every Action target', async () => {
    const result = await materialize({ definition: { version: 1, defaults: {}, blocks: [{
      kind: 'loop', id: 'items', repetition: { kind: 'items', items: { kind: 'literal', value: [{ agentTarget }] },
        execution: 'parallel', failurePolicy: 'collect_outcomes' },
      body: [{ kind: 'action', id: 'list', actionId: 'workflow.starters.list', input: {},
        execution: { engine: { kind: 'item', field: 'value' } } }],
    }] }, effects: { resolveTargetAvailability: available,
      readActionContract: async () => ({ inputSchema: { type: 'object' }, outputSchema: { type: 'object' } }) } });
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_input', blockId: 'list' } });
  });

});
