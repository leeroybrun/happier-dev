import { workflowStepWritesIntoExistingSessionV1 } from '../actions/approvalProfiles.js';
import { isSessionSpawnNewActionIdV1 } from '../actions/actionIds.js';
import { normalizeAuthoredExecutableParticipantSelectionV1 } from '../discussions/executableParticipants.js';
import type { JsonValue } from '../json/strictJsonValue.js';
import { SecretReferenceOverlayV1Schema } from '../profiles/secretReferenceOverlayV1.js';
import { SessionSpawnEnvironmentVariablesV2Schema } from '../sessions/creation/sessionSpawnNewSelectionV2.js';
import { readWorkflowFullReplayRequestV1, type WorkflowRunStartRequestV1 } from './actionsV1.js';
import { resolveBuiltinWorkflowDefinitionV1 } from './builtins/catalog.js';
import { bindWorkflowLeafInputsV1 } from './materializeWorkflowAcceptedSnapshotV1.js';
import { WorkflowDefinitionArtifactBodyV1ReadSchema, type WorkflowMaterializedLeafV1 } from './workflowDefinitionV1.js';
import { parseWorkflowDefinitionRefV1 } from './workflowDefinitionRefV1.js';
import { collectWorkflowLeavesV1 } from './workflowDestinationsV1.js';
import { readWorkflowValuePathV1 } from './workflowReferenceV1.js';
import type { projectRunStartEnvironmentSelectorV1 } from './workflowRunSignInsV1.js';
import type { WorkflowRunSavedSourceV1 } from './workflowRunSourcesV1.js';
import { resolveWorkflowStepSelectionV1 } from './workflowStepSelectionV1.js';
import { WorkflowDefinitionV1Schema, type WorkflowDefinitionV1 } from './workflowV1.js';

type WorkflowLaunchSelection = Parameters<typeof projectRunStartEnvironmentSelectorV1>[0];

function readParticipantLaunch(selection: ReturnType<typeof normalizeAuthoredExecutableParticipantSelectionV1>): WorkflowLaunchSelection | undefined {
  if (selection?.kind === 'agent' && selection.choice.kind === 'preset') return { profileId: selection.choice.presetId };
  if (selection?.kind === 'model') return selection.launch;
}

function readSpawnLaunchFields(launch: NonNullable<WorkflowMaterializedLeafV1['actionInput']>): WorkflowLaunchSelection {
  return { profileId: typeof launch.profileId === 'string' ? launch.profileId : undefined,
    secretReferenceOverlay: SecretReferenceOverlayV1Schema.safeParse(launch.secretReferenceOverlay).data,
    environmentVariables: SessionSpawnEnvironmentVariablesV2Schema.safeParse(launch.environmentVariables).data };
}

/** The selections of new Sessions, drawn only from the operands that start them. */
export function readWorkflowRunLaunchSelectionsV1(input: Readonly<{
  request: Pick<WorkflowRunStartRequestV1, 'source' | 'inputs'>;
  savedSources: readonly WorkflowRunSavedSourceV1[];
}>): readonly WorkflowLaunchSelection[] {
  const { source } = input.request;
  const launches: WorkflowLaunchSelection[] = [];
  if (readWorkflowFullReplayRequestV1(source)) return launches;

  const saved = new Map<string, WorkflowDefinitionV1>();
  for (const { artifactId, body } of input.savedSources) {
    try {
      const row = WorkflowDefinitionArtifactBodyV1ReadSchema.safeParse(JSON.parse(body));
      if (row.success) saved.set(artifactId, row.data.definition);
    } catch { /* The receiving materializer reports an unreadable definition. */ }
  }
  const read = (ref: string) => {
    const address = parseWorkflowDefinitionRefV1(ref);
    return address?.kind === 'artifact' ? saved.get(address.artifactId)
      : address?.kind === 'builtin' ? resolveBuiltinWorkflowDefinitionV1(address.id)?.definition : undefined;
  };
  const root = source.kind === 'inline' ? WorkflowDefinitionV1Schema.safeParse(source.definition).data
    : source.kind === 'saved' ? saved.get(source.definitionId)
    : source.kind === 'catalog' ? read(source.workflow)
    : undefined;
  if (!root) return launches;

  const add = (selection: WorkflowLaunchSelection) => {
    if (selection.profileId || selection.secretReferenceOverlay) launches.push(selection);
  };
  const visit = (definition: WorkflowDefinitionV1, supplied: Readonly<Record<string, JsonValue>>, parents: ReadonlySet<WorkflowDefinitionV1>) => {
    const inputs = { ...Object.fromEntries(definition.inputs.flatMap(field => field.default === undefined ? [] : [[field.name, field.default]])), ...supplied };
    const existing = new Set<string>();
    for (const leaf of collectWorkflowLeavesV1(definition)) {
      if (leaf.kind === 'finish') continue;
      if (leaf.kind === 'workflow') {
        const child = read(leaf.workflowRef);
        if (child && child !== definition && !parents.has(child)) {
          for (const values of bindWorkflowLeafInputsV1(definition, leaf, { inputs }, 'definition')) {
            visit(child, values, new Set([...parents, definition]));
          }
        }
      }
      const participant = leaf.execution?.participant ?? definition.defaults.participant;
      if (participant && leaf.kind === 'step') {
        const values = participant.kind === 'input' ? [inputs[participant.name]]
          : participant.roster !== undefined ? inputs[participant.roster]
          : bindWorkflowLeafInputsV1(definition, { id: leaf.id, input: { value: { kind: 'item', field: 'value' } } },
            { inputs }, 'definition').map(bound => bound.value);
        if (Array.isArray(values)) for (const value of values) {
          const selected = normalizeAuthoredExecutableParticipantSelectionV1(value === undefined
            ? undefined : readWorkflowValuePathV1(value, participant.path ?? []));
          const launch = readParticipantLaunch(selected);
          if (launch) add(launch);
          if (selected?.kind === 'session') existing.add(leaf.id);
        }
        continue;
      }
      if (leaf.kind === 'action' && isSessionSpawnNewActionIdV1(leaf.actionId)) {
        const launchFields = Object.fromEntries(Object.entries(leaf.input).filter(([field]) =>
          field === 'profileId' || field === 'secretReferenceOverlay' || field === 'environmentVariables'));
        for (const launch of bindWorkflowLeafInputsV1(definition, { id: leaf.id, input: launchFields }, { inputs }, 'definition')) {
          add(readSpawnLaunchFields(launch));
        }
        continue;
      }
      const { selection } = resolveWorkflowStepSelectionV1({ defaults: definition.defaults, step: leaf.execution, purpose: 'authoring' });
      if (leaf.kind === 'step' && workflowStepWritesIntoExistingSessionV1(selection.conversation, producer => existing.has(producer))) {
        existing.add(leaf.id);
      } else if (leaf.kind === 'step') {
        add(selection);
      }
    }
  };
  visit(root, input.request.inputs ?? {}, new Set());
  return launches;
}
