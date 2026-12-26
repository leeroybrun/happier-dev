import { isAccountNotificationSendActionIdV1, isProjectAccountRowActionIdV1, isWorkflowSessionContentReadActionIdV1 } from '../actions/actionIds.js';
import { listWorkflowActionFieldReferencesV1 } from './workflowActionTextV1.js';
import type { ArmedWorkflowFailingStepV1 } from './armedWorkflowCopyV1.js';
import { collectWorkflowLeavesV1 } from './workflowDestinationsV1.js';
import { readNamedSessionIdsV1 } from './workflowRunSourcesV1.js';
import { workflowStepPromptLabel } from './workflowStepLabel.js';
import { listSavedSecretReferenceCarrierPathsV1 } from '../account/settings/savedSecretReferenceV1.js';
import { isMachineSetupRecipeItemV1, type MachineSetupV1 } from '../machines/managed/machineSetupV1.js';
import type { WorkflowSessionContentPlacementRefusalV1 } from './workflowProgressV1.js';
import { collectWorkflowConditionValueReferences, type WorkflowResolvedInputsV1, type WorkflowValueReference } from './workflowReferenceV1.js';
import { resolveWorkflowEngineSelectionV1, resolveWorkflowStepSelectionV1, WorkflowStepSelectionErrorV1 } from './workflowStepSelectionV1.js';
import { readRequesterWorkflowRoleSelectionV1, type RequesterRolesV1 } from '../prompts/roles/requesterRolesV1.js';
import { resolveRoleSelectionV1 } from '../prompts/roles/resolveRoleSelectionV1.js';
import { walkWorkflowBlocks, workflowDefinitionInvocationBlocksV1, type WorkflowDefinitionV1 } from './workflowV1.js';

export type WorkflowSessionContentPlacementV1 = 'unavailable' | 'restricted';
type WorkflowPlacementDefinition = Pick<WorkflowDefinitionV1, 'blocks' | 'defaults' | 'onRunFailure' | 'alwaysAtEnd' | 'roles'>;

/** The first block that reads the given context. */
export function readWorkflowContextConsumerV1(definition: WorkflowPlacementDefinition, origin: 'session' | 'session_content' | 'discussion'): string | undefined {
  const isContext = (reference: WorkflowValueReference) => origin === 'discussion'
    ? reference.kind === 'discussion_context'
    : reference.kind === 'session_context' || (origin === 'session' && reference.kind === 'session_context_field');
  for (const block of walkWorkflowBlocks(workflowDefinitionInvocationBlocksV1(definition))) {
    if (origin === 'session_content' && block.kind === 'action' && isWorkflowSessionContentReadActionIdV1(block.actionId)) return block.id;
    if ('onlyWhen' in block && block.onlyWhen && collectWorkflowConditionValueReferences(block.onlyWhen).some(isContext)) return block.id;
    if ((block.kind === 'step' || block.kind === 'wait' || block.kind === 'code') && block.input?.some(isContext)) return block.id;
    if (block.kind === 'finish' && block.summary && isContext(block.summary)) return block.id;
    if (block.kind === 'action' || block.kind === 'workflow') {
      for (const binding of Object.values(block.input)) {
        if (listWorkflowActionFieldReferencesV1(binding)
          .some((reference) => reference.kind !== 'origin_session_id' && isContext(reference))) return block.id;
      }
    } else if (block.kind === 'if') {
      if (collectWorkflowConditionValueReferences(block.when).some(isContext)) return block.id;
    } else if (block.kind === 'loop') {
      if (block.repetition.kind === 'until' && collectWorkflowConditionValueReferences(block.repetition.stopWhen).some(isContext)) return block.id;
    }
  }
  return undefined;
}

/** The first step that can't run on this placement. A Restricted start and the choice of its Machine ask the same question. */
export function readWorkflowSessionContentPlacementRefusalV1(
  definitions: Iterable<WorkflowPlacementDefinition>,
  placement: WorkflowSessionContentPlacementV1,
): WorkflowSessionContentPlacementRefusalV1 | undefined {
  for (const definition of definitions) {
    const blockId = readWorkflowContextConsumerV1(definition, 'session_content');
    if (blockId !== undefined) return { code: 'placement_requires_session_machine', blockId };
    if (placement !== 'restricted') continue;
    // Restricted first runs have no Session Preset catalog reader.
    for (const leaf of collectWorkflowLeavesV1(definition)) {
      if (leaf.kind !== 'step') continue;
      const { selection } = resolveWorkflowStepSelectionV1({ defaults: definition.defaults, step: leaf.execution, purpose: 'authoring' });
      if (selection.profileId) return { code: 'placement_cannot_read_private_session_preset', blockId: leaf.id };
    }
  }
}

/**
 * The steps that will fail on another person's computer, which never has this Account's keys: they use a Session that isn't
 * there, use private Account settings or Project rows, or start with a Role the computer cannot read.
 * Definitions are in save order, with the root first. Only the root's input values are known here.
 */
export function listStepsFailingWithoutAccountKeysV1(definitions: readonly WorkflowPlacementDefinition[], inputs: WorkflowResolvedInputsV1 | undefined,
  roles: RequesterRolesV1 | undefined, sessionsElsewhere?: readonly string[]): ArmedWorkflowFailingStepV1[] {
  const roleSelection = readRequesterWorkflowRoleSelectionV1(roles);
  return definitions.flatMap((definition, index) => collectWorkflowLeavesV1(definition).flatMap((leaf): ArmedWorkflowFailingStepV1[] => {
    const uses = leaf.kind === 'step' && !leaf.execution?.conversation ? [leaf, definition.defaults?.conversation] : [leaf];
    const usesPrivateAccountData = sessionsElsewhere !== undefined && leaf.kind === 'action'
      && (isAccountNotificationSendActionIdV1(leaf.actionId) || isProjectAccountRowActionIdV1(leaf.actionId));
    let engine: ReturnType<typeof resolveWorkflowEngineSelectionV1>;
    if (leaf.kind === 'step') {
      try {
        engine = resolveWorkflowEngineSelectionV1({ defaults: definition.defaults, step: leaf.execution,
          ...(index === 0 ? { inputs } : { purpose: 'authoring' }) });
      } catch (error) {
        if (!(error instanceof WorkflowStepSelectionErrorV1) || error.code !== 'invalid_input') throw error;
      }
    }
    const missingRole = engine && 'role' in engine
      && (!roleSelection || !resolveRoleSelectionV1({ ...roleSelection, roleId: engine.role, workflowRoles: definition.roles }).ok);
    if (!missingRole && !usesPrivateAccountData && !(sessionsElsewhere?.length
      && readNamedSessionIdsV1(inputs, uses).some(id => sessionsElsewhere.includes(id)))) return [];
    const name = leaf.name?.trim() || (leaf.kind === 'step' || leaf.kind === 'wait' ? workflowStepPromptLabel(leaf) : null);
    return [{ kind: leaf.kind, ...(leaf.kind === 'action' ? { actionId: leaf.actionId } : {}), ...(name ? { name } : {}),
      ...(missingRole ? { roleUnavailable: true } : {}) }];
  }));
}

/**
 * What the preset's setup asks of a computer made for a held Workflow that it can't do. That computer has no Account key,
 * so it opens no saved secret; and an app is a deployment with records at the Home, which this setup never reaches.
 */
export function readHeldWorkflowSetupRefusalV1(setup: Pick<MachineSetupV1, 'items' | 'secretRefs'> | undefined):
  'placement_cannot_open_setup_secrets' | 'placement_cannot_install_setup_apps' | undefined {
  if (setup?.items?.some(item => item.kind === 'app')) return 'placement_cannot_install_setup_apps';
  const usesSecrets = Object.keys(setup?.secretRefs?.bindings ?? {}).length > 0 || setup?.items?.some(item =>
    isMachineSetupRecipeItemV1(item) && listSavedSecretReferenceCarrierPathsV1(item.selection.inputs, { selections: true }).length > 0);
  return usesSecrets ? 'placement_cannot_open_setup_secrets' : undefined;
}
