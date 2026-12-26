import { startChangesAccount } from '../accountChangingInput.js';
import { VOICE_SPAWN_NAMED_MODEL_GUIDANCE } from '../../actionInputVoiceGuidance.js';
import { lazyActionSpecArray } from '../../lazyActionSpecValue.js';
import { SESSION_WORKSPACE_RETURN_ACTION_SPECS_V1 } from './projectFilesReturn.js';
import { sessionProjectFilesConsumeRequesterAccountContentV1 } from '../../../sessions/creation/sessionProjectFilesOpenV1.js';
import { selectTeamCredentialSourcesForApproval } from '../teamCredentialApproval.js';
import { admitSessionSpawnNewTargetedAuthoringInputV2, hasSessionSpawnFirstInputV1, projectSessionSpawnNewActionInputV2 } from '../../../sessions/creation/sessionSpawnNewInputV2.js';
import { SessionSpawnNewResultV1Schema, SessionSpawnNewActionResultV1Schema, SessionSpawnNewMachineActionResultV1Schema, readSessionSpawnNewActionResultV1 } from '../../../sessions/creation/sessionSpawnNewResultV1.js';
import type { ActionSpecProjectionMetadata, ActionSpecSurfaceBindings, ActionSurfaceBindingContext, PreNormalizedActionSpec } from '../definition.js';
import { actionInputServerId } from '../definition.js';
import { lazyZodSchema } from '../../../lazyZodSchema.js';
import { SessionTargetV1Schema } from '../../sessionTargetV1.js';
import { SessionForkRpcParamsSchema, SessionForkRpcSuccessSchema } from '../../../sessions/fork.js';
import { SessionResumeRequestV1Schema } from '../../../sessions/control/sessionResumeRequestV1.js';
import { z } from '../../../zodRuntimePolicy.js';
import { isHeadlessSessionOpenResumeInputV1, SESSION_OPEN_DESTINATION_DESCRIPTION, SessionOpenDestinationSchema } from '../../sessionOpenDestination.js';
import { type ActionInputHints } from '../../metadata.js';
import type { ExternalActionTargetV1 } from '../../externalActionApi.js';
import {
  isSessionSpawnNewHomeActionInputV2,
  SessionSpawnNewInputV2Schema,
  SessionSpawnNewActionInputV2Schema,
  SessionSpawnNewActionInputV2BaseSchema,
  SESSION_SPAWN_SPOKEN_AGENT_NAME_DESCRIPTION,
  SessionSpawnNewActionVoiceInputV2Schema,
  SessionSpawnNewHomeActionInputV2Schema,
  SessionSpawnNewHomePlacementV1Schema,
  SessionSpawnNewMachineActionInputV2Schema,
} from '../../../sessions/creation/sessionSpawnNewInputV2.js';
import { refineSessionDirectoryIntentCheckoutV1 } from '../../../sessions/creation/sessionDirectoryIntentV1.js';
import { AGENT_PERMISSION_INTENTS_V1 } from '../../../runtime/permissionIntentV1.js';
import { SessionPresetPlacementV1Schema } from '../../../sessions/creation/sessionPlacementSelectionV1.js';
import { SessionCreationKeyV1Schema } from '../../../sessions/creation/sessionCreationIdentityV1.js';
import { SessionRollbackModeSchema, SessionRollbackRpcResultSchema, SessionRollbackTargetSchema } from '../../../sessions/rollback.js';
import { CheckpointCodeRollbackActionRequestSchema, CheckpointCodeRollbackResultSchema } from '../../../sessions/control/rollback/checkpointCodeRollback.js';
import { SessionHandoffAbortRequestSchema, SessionHandoffCommitRequestSchema, SessionHandoffPrepareTargetResultGetRequestSchema, SessionHandoffPrepareTargetResultGetResponseSchema, SessionHandoffPrepareTargetRequestSchema, SessionHandoffPrepareTargetResumeRequestSchema, SessionHandoffPrepareTargetResumeResponseSchema, SessionHandoffStatusGetRequestSchema, SessionHandoffActionResultV1Schema, refineSessionHandoffStateTransferV3 } from '../../../sessions/control/handoff/handoffSchemas.js';
import { SessionHandoffStateTransferSchema } from '../../../sessions/control/handoff/handoffTypes.js';
import {
  SESSION_HANDOFF_SOURCE_EXPORT_FAILURE_CODE,
  SESSION_HANDOFF_TARGET_IDENTITY_CONFLICT_CODE,
  SessionHandoffSourceExportFailureDetailsV1Schema,
  SessionHandoffTargetImportFailureDetailsV1Schema,
} from '../../../sessions/control/handoff/handoffStatus.js';
import { SESSION_HANDOFF_ACTION_ID_V1, SESSION_ROLLBACK_ACTION_ID_V1 } from '../../actionIds.js';
import type { ActionExecuteFailure } from '../../actionExecutionResult.js';
import { HandoffTargetReplacementApprovalV1Schema } from '../../../sessions/control/handoff/handoffTargetReplacementApprovalV1.js';
import { HandoffWorkspaceActionV1Schema } from '../../../sessions/control/handoff/workspaceSyncSchemas.js';
import { SessionContinueWithReplayRpcParamsSchema } from '../../../sessions/continueWithReplay.js';
import { RPC_METHODS, SESSION_RPC_METHODS } from '../../../rpc/methods.js';
import { OpenProjectRefusalV1Schema } from '../../../projects/openProjectRefusalV1.js';
import { StrictJsonValueSchema } from '../../../json/strictJsonValue.js';
import { readRecord, readNonEmptyString } from '../../../inputs/inputRecords.js';
import { resolveSessionDriveMachineRuntimeDemandV1, resolveSessionIdFromInput } from '../../executor/sessionScope.js';
import { redactObservationInputPaths } from '../observationRedaction.js';
import { readApprovalModelReference } from '../../actionApprovalValueReferences.js';
import { SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1 } from '../../../machines/managed/actionIdsV1.js';

/** Raw launch environment and private account selections never enter shared Action history. */
export const projectSessionSpawnNewObservationInput = redactObservationInputPaths('environmentVariables', 'connectedServices', 'multiProviderPoolId');


export const SessionOpenInputSchema = lazyZodSchema(() => z.strictObject({
  presentation: z.optional(z.enum(['main', 'overlay', 'window'])),
  tabId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  sessionId: z.optional(SessionTargetV1Schema),
  sessionTitle: z.optional(z.string().check(z.trim(), z.minLength(1))).check(z.describe(
    'The Session name the person said. Include it even when you have its sessionId. If the name does not match, use listSessions to check how it is written.',
  )),
  serverId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  approvedNewDirectoryCreation: z.optional(z.boolean()),
  intent: z.optional(z.literal('resume')),
  resumeRequest: z.optional(SessionResumeRequestV1Schema),
  destination: z.optional(SessionOpenDestinationSchema).check(z.describe(SESSION_OPEN_DESTINATION_DESCRIPTION)),
}).check(z.superRefine((value, ctx) => {
  if (value.resumeRequest && (!isHeadlessSessionOpenResumeInputV1(value)
    || value.resumeRequest.sessionId !== value.sessionId)) ctx.addIssue({
      code: 'custom', path: ['resumeRequest'], message: 'Resume request requires its exact headless Session address',
    });
  if ((value.sessionId === undefined || typeof value.sessionId === 'string' && !value.sessionId.trim())
    && !(typeof value.sessionTitle === 'string' && value.sessionTitle.trim().length > 0)) {
    ctx.addIssue({
      code: "custom",
      message: 'sessionId or sessionTitle is required',
      path: ['sessionId'],
    });
  }
})));

export const SessionForkInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(z.omit(SessionForkRpcParamsSchema, {
  v: true,
  parentSessionId: true,
}), {
  sessionId: z.optional(z.string().check(z.minLength(1))),
  serverId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  forkPoint: z.optional(SessionForkRpcParamsSchema.shape.forkPoint),
})));

export const SessionRollbackInputSchema = lazyZodSchema(() => z.looseObject({
  sessionId: z.optional(z.string().check(z.minLength(1))),
  target: z.optional(SessionRollbackTargetSchema),
  mode: z.optional(SessionRollbackModeSchema),
}));

/**
 * Outcome-oriented public handoff input. Workspace endpoint identity and the
 * settings version that proves it are daemon-owned: the coordinator resolves or
 * materializes both `WorkspaceRef` values from the Account settings owner, so a
 * caller can neither name nor pin them here.
 */
export const SessionHandoffInputFieldsSchema = lazyZodSchema(() => z.strictObject({
  sessionId: z.optional(SessionTargetV1Schema),
  sourceMachineId: z.optional(z.string().check(z.minLength(1))),
  targetMachineId: z.optional(z.string().check(z.minLength(1))),
  targetPath: z.optional(z.string().check(z.minLength(1))),
  sessionStorageMode: z.optional(z.enum(['direct', 'persisted'])),
  targetSessionStorageMode: z.optional(z.enum(['direct', 'persisted'])),
  stateTransfer: z.optional(SessionHandoffStateTransferSchema),
  preferredTransportStrategies: z.optional(z.array(z.enum(['direct_peer', 'server_routed_stream'])).check(z.maxLength(2))),
  workspaceAction: z.optional(HandoffWorkspaceActionV1Schema),
  accountServerId: z.optional(z.string().check(z.minLength(1))),
  actionRequestId: z.optional(z.string().check(z.minLength(1), z.maxLength(2_000))),
  handoffTargetReplacementApproval: z.optional(HandoffTargetReplacementApprovalV1Schema),
  handoffTargetReplacementApprovalReceiptId: z.optional(z.string().check(z.minLength(1), z.maxLength(2_000))),
  handoffTargetReplacementApprovalActionInput: z.optional(z.unknown()),
}));

export function projectSessionHandoffFailureDetails(
  actionId: string,
  failure: Pick<ActionExecuteFailure, 'errorCode' | 'details' | 'failureCause' | 'effectAttempted'>,
) {
  if (actionId !== SESSION_HANDOFF_ACTION_ID_V1) return undefined;
  switch (failure.errorCode) {
    case SESSION_HANDOFF_SOURCE_EXPORT_FAILURE_CODE:
      return SessionHandoffSourceExportFailureDetailsV1Schema.safeParse(failure.details).data;
    case SESSION_HANDOFF_TARGET_IDENTITY_CONFLICT_CODE:
      return SessionHandoffTargetImportFailureDetailsV1Schema.safeParse(failure.details).data;
    case 'workspace_private_checkout_required':
    case 'workspace_private_checkout_review_required': {
      const details = readRecord(failure.details);
      if (details.kind === 'refused') {
        const projected = OpenProjectRefusalV1Schema.safeParse(details).data;
        return projected?.code === failure.errorCode ? projected : undefined;
      }
      const authored = readRecord(details.details);
      const cause = failure.failureCause;
      if (details.name !== 'PluginError' || authored.phase !== 'native_execution_admission'
        || typeof authored.reason !== 'string' || !cause || 'kind' in cause) return undefined;
      return OpenProjectRefusalV1Schema.safeParse({ kind: 'refused', code: failure.errorCode,
        destinationReview: authored.destinationReview, effectAttempted: failure.effectAttempted,
        failureCause: { ...cause, nativeErrorReason: cause.nativeErrorReason ?? authored.reason },
      }).data;
    }
  }
  return undefined;
}

export const SessionHandoffInputSchema = lazyZodSchema(() => SessionHandoffInputFieldsSchema.check(z.superRefine(refineSessionHandoffStateTransferV3)));

export const SessionHandoffPublicInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.omit(SessionHandoffInputFieldsSchema, {
  sourceMachineId: true,
  sessionStorageMode: true,
  preferredTransportStrategies: true,
  accountServerId: true,
  actionRequestId: true,
  handoffTargetReplacementApproval: true,
  handoffTargetReplacementApprovalReceiptId: true,
  handoffTargetReplacementApprovalActionInput: true,
})).check(z.superRefine(refineSessionHandoffStateTransferV3)));

export const SessionSpawnNewInputSchema = lazyZodSchema(() => SessionSpawnNewActionInputV2Schema);
/** Ordinary terminal callers do not own negotiated committed-observer lifecycle. */
export const SessionSpawnNewTerminalInputSchema = lazyZodSchema(() => z.omit(SessionSpawnNewActionInputV2BaseSchema, {
  observeSessionCommit: true,
  spokenModelName: true,
  spokenAgentName: true,
}).check(z.superRefine(refineSessionDirectoryIntentCheckoutV1)));
/** A Home-signed start's requester transport asks for the committed Session; typed argv never does. */
export const SessionSpawnNewSignedTerminalInputSchema = lazyZodSchema(() => z.omit(SessionSpawnNewActionInputV2BaseSchema, {
  spokenModelName: true,
  spokenAgentName: true,
}).check(z.superRefine(refineSessionDirectoryIntentCheckoutV1)));
const SessionSpawnNewMachineApiInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.partial(z.omit(SessionSpawnNewActionInputV2BaseSchema, {
  observeSessionCommit: true,
  spokenModelName: true,
  spokenAgentName: true,
}), { executionTarget: true })).check(z.superRefine(refineSessionDirectoryIntentCheckoutV1)));
export const SessionSpawnNewApiInputSchema = lazyZodSchema(() =>
  z.union([SessionSpawnNewHomeActionInputV2Schema, SessionSpawnNewMachineApiInputSchema]));
export const SessionSpawnNewInputHints = {
  title: 'Create a new session',
  description: 'Start a Session on a Machine, or start a Cloud Agent on the receiving Home.',
  fields: [
    { path: 'creationKey', title: 'Creation key', widget: 'text' },
    { path: 'executionTarget.serverId', title: 'Server id', widget: 'text', required: true, optionsSourceId: 'sessions.spawn.servers.available' },
    { path: 'executionTarget.machineId', title: 'Computer', widget: 'text', required: true, optionsSourceId: 'sessions.spawn.machines.available' },
    { path: 'directory', title: 'Folder path', widget: 'json', required: true, optionsSourceId: 'sessions.spawn.paths.recent' },
    { path: 'managedTargetPlacement', title: 'Managed target placement', description: 'Run the Agent inside a managed target using managedId and workspaceRoot. The directory maps onto workspaceRoot inside the target. To clone a repository, set projectFiles to kind git_clone with the repository source and branch. For authenticated Git, select either the gitAccount or gitHubApp credential reference. From an Agent this asks you first unless you allowed it in Action settings.', widget: 'json' },
    { path: 'machineSetupPlanInput', title: 'Machine software setup', description: 'Install the selected software on this Machine before starting the Agent. This spawn approval includes setup.', widget: 'json' },
    { path: 'organizationPlacement', title: 'Organization placement', widget: 'json' },
    { path: 'agentTarget', title: 'Agent target', description: 'Copy the selected catalog row\'s complete agentTarget. A configured Agent uses {kind:"agent",identity:{pluginId,localId},definitionId}; definitionId belongs beside identity.', widget: 'json', optionsSourceId: 'agents.backends.enabled' },
    { path: 'modelSelection', title: 'Model selection', description: 'Native model options carry a model id in option.value. Use {v:1,ref:{agentTargetKey,providerConnectionId:null,modelId:option.value},updatedAt:<milliseconds>}, with the selected Agent target key. Provider catalog choices retain their structured ref. A Connected Account profile is not a providerConnectionId.', widget: 'json', optionsSourceId: 'agents.models.available' },
    { path: 'title', title: 'Title', widget: 'text' },
    { path: 'permissionMode', title: 'Permission mode', description: `Canonical intent: ${AGENT_PERMISSION_INTENTS_V1.join(', ')}. Use "read-only" for reading and planning; some agents can still make edits.`, widget: 'text' },
    { path: 'allowedTools', title: 'Allowed tool rules', widget: 'json' },
    { path: 'unlistedTools', title: 'Unlisted tools', widget: 'select',
      options: [{ value: 'ask', label: 'Ask for approval' }, { value: 'deny', label: 'Deny without asking' }] },
    { path: 'agentModeId', title: 'Agent mode', widget: 'text', optionsSourceId: 'agents.session_modes.available' },
    {
      path: 'configuration', title: 'Configuration', widget: 'json', optionsSourceId: 'agents.config_options.available',
      description: 'Optional full snapshot: {mode:{value:null,updatedAtMs:0},model:{value:null,updatedAtMs:0},permissionIntent:{value:null,updatedAtMs:0},options:{}}. Set model.value to a model-id string or null, permissionIntent.value to a canonical intent or null, and options[option.value] to {value:<scalar>,updatedAtMs:<milliseconds>}. For model-scoped choices, first supply draftInput.modelSelection or draftInput.configuration.model; without a selected model the inventory contains only session-wide options. Config-option choices name option ids, not snapshots or selected values; read agents.config_options.list with modelId for their value choices. Omit configuration when no override is needed.'
        + ' For Cloud, use no Project file transfer and supply a first text message. For a fresh Session set configuration.providerEnvironment and pass the selection declared by the Agent. For Agents that accept a saved environment ID, put it in configuration.providerEnvironment.selection.savedEnvironmentId. To continue a known conversation set configuration.providerSessionResume with kind "provider_session.v1", source "cloud" and the exact providerSessionId. Use a managed directory for explicit environments and continuation. Use an empty providerEnvironment only when the Agent declares a default and follow its checkout requirements.',
    },
    { path: 'profileId', title: 'Profile id', widget: 'text', optionsSourceId: 'sessions.spawn.profiles.available' },
    { path: 'crewRowId', title: 'Crew row id', description: 'Start a row from the managed Session’s current Crew roster. A person also supplies manager.sessionId.', widget: 'text' },
    { path: 'connectedServices', title: 'Connected services', description: 'From an Agent Session, omission inherits the parent Connected selection when the child resolves to the same Agent. Root starts and other Agents use Account defaults. Pass an explicit binding object to override; {v:2,bindingsByServiceId:{}} requests native authentication. Read your Session selection through session.status.get. Pass the selected option.value through this schema; a Connected Account profile id is not a modelSelection.ref.providerConnectionId.', widget: 'json', optionsSourceId: 'sessions.spawn.connected_services.available' },
    { path: 'useOwnAccountForPurpose', title: 'Use my own account for this start', widget: 'json',
      description: 'Pass the qualified purpose from a saved Team account refusal. This start uses the requester’s personal Connected Account for that purpose without editing the saved choice.' },
    { path: 'multiProviderPoolId', title: 'Multi-provider pool', description: 'Pass a saved pool ID from settings.get with anchor connectedServices.multiProviderPools. Use null to skip the Account default for this Session.', widget: 'json' },
    { path: 'capabilitySelection', title: 'Capability selection', widget: 'json', optionsSourceId: 'sessions.spawn.capabilities.preview' },
    { path: 'transcriptStorage', title: 'Transcript storage', widget: 'text' },
    { path: 'terminal', title: 'Terminal', widget: 'json' },
    { path: 'checkoutCreationDraft', title: 'Checkout creation', widget: 'json' },
    { path: 'initialInput.text', title: 'Initial message', widget: 'textarea' },
    { path: 'initialInput.attachments', title: 'Initial attachments', widget: 'json' },
    { path: 'agentSessionStartupInstructionsV1', title: 'Startup instructions', widget: 'json' },
  ],
} satisfies ActionInputHints;
export const SessionSpawnNewApiInputHints = {
  ...SessionSpawnNewInputHints,
  fields: SessionSpawnNewInputHints.fields.filter((field) => (
    field.path !== 'executionTarget.serverId' && field.path !== 'executionTarget.machineId'
  )),
} satisfies ActionInputHints;

/**
 * The sole canonical-to-public projection for a Session creation request that
 * was already admitted on a local Action surface. Preserve its exact execution
 * target for original-caller admission; API admission still binds placement from
 * the stamped envelope target and Home.
 */
export function projectSessionSpawnNewApiRequest(
  value: unknown,
): Readonly<{
  input: Omit<z.output<typeof SessionSpawnNewMachineActionInputV2Schema>, 'observeSessionCommit'>;
  target: Extract<ExternalActionTargetV1, { kind: 'machine' }>;
}> {
  const canonicalInput = SessionSpawnNewMachineActionInputV2Schema.parse(value);
  const { executionTarget } = admitSessionSpawnNewTargetedAuthoringInputV2(canonicalInput);
  const { observeSessionCommit: _observer, ...input } = canonicalInput;
  return {
    input,
    target: {
      kind: 'machine',
      machineId: executionTarget.machineId,
    },
  };
}

// Action invocations may derive a key from their durable request identity, but
// RPC retries have no such identity. The transport therefore requires the
// caller's one logical creation key rather than synthesizing one per attempt.
export const SessionSpawnNewRpcInputSchema = lazyZodSchema(() => z.safeExtend(SessionSpawnNewInputV2Schema, {
  creationKey: SessionCreationKeyV1Schema,
}));

export function bindApiSessionSpawnNewInput(
  value: unknown,
  context: ActionSurfaceBindingContext,
): unknown {
  const input = SessionSpawnNewApiInputSchema.parse(value);
  if (isSessionSpawnNewHomeActionInputV2(input)) {
    if (context.caller.kind !== 'host' || context.externalActionTarget !== undefined) {
      throw new Error('Home Session Start requires the authenticated receiving Home');
    }
    return input;
  }
  const placement = input.sessionPlacement;
  // In-place placement addresses a retained Workspace on the verified Home.
  const usesVerifiedHome = placement?.kind === 'in_place'
    || (placement?.kind === 'machine' && placement.target.serverId === context.serverIdentityId);
  const serverId = (usesVerifiedHome ? context.serverIdentityId : undefined) ?? context.serverId;
  const target = context.externalActionTarget;
  if (
    context.caller.kind !== 'host'
    || typeof serverId !== 'string'
    || serverId.trim().length === 0
    || target?.kind !== 'machine'
  ) {
    throw new Error('API session spawn requires a host-stamped machine target and server id');
  }

  return {
    ...input,
    executionTarget: {
      serverId,
      machineId: target.machineId,
    },
  };
}

function createSessionLifecycleActionSpecs() {
  return Object.freeze([
  ...SESSION_WORKSPACE_RETURN_ACTION_SPECS_V1,
  {
    id: 'session.open', executionPlacement: 'session', originalExecution: { machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    machineRuntimeDemandForInput: (input, context) => {
      if (readRecord(input).intent !== 'resume') return null;
      const sessionId = resolveSessionIdFromInput(input, context);
      return sessionId ? { target: { kind: 'session', sessionId }, ...(context.serverId ? { serverId: context.serverId } : {}) } : null;
    },
    executionPlacements: ['session', 'client'],
    sessionTarget: { field: 'sessionId', cardinality: 'one' },
    // Navigation belongs to the answering client, including CLI requests.
    // Only a headless Resume runs on the Session; any other open is a client presentation.
    executionPlacementForInput: (input: unknown) => isHeadlessSessionOpenResumeInputV1(input) ? 'session' : 'client',
    titleKey: "runs.openSession",
    title: 'Open Session',
    description: 'Show a Session on the person\'s screen, or resume it. When the person names a Session, include their name as sessionTitle, even alongside sessionId. A destination shows one Run, one message or an SCM comparison (Files, Walkthrough or pending-only Commits). It is open only once this succeeds. If the name does not match, use listSessions to check how it is written. If several fit, ask which one they mean. Explicit fresh-folder consent lets the daemon recover a missing managed folder.',
    sideEffectClass: 'external', changesAccount: false,
    safety: 'safe',
    placements: ['command_palette', 'session_info', 'voice_panel'],
    prompting: { voiceHotPath: true },
    bindings: { voiceClientToolName: 'openSession', mcpToolName: 'session_open' },
    examples: {
      voice: { argsExample: '{"sessionTitle":"{{sessionTitle}}"}' },
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: false,
      },
    inputHints: {
      description: 'Open a session, or resume it if it has stopped.',
      title: 'Open a session',
      fields: [
        { path: 'tabId', title: 'Workspace tab id (optional)', widget: 'text' },
        { path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text' },
        { path: 'sessionTitle', title: 'Session title', widget: 'text' },
        { path: 'presentation', title: 'Presentation', widget: 'select', options: [
          { value: 'main', label: 'In Happier' }, { value: 'overlay', label: 'In the overlay' }, { value: 'window', label: 'In a window' },
        ] },
        { path: 'approvedNewDirectoryCreation', title: 'Continue in a fresh folder if the private folder is missing', widget: 'boolean' },
      ],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: SessionOpenInputSchema,
    invocationServerIdForInput: actionInputServerId(SessionOpenInputSchema, input => input.serverId),
    cli: { commands: [{ path: ['session', 'open'], positionals: ['sessionId'], visibility: 'canonical' }] },
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.fork', executionPlacement: 'session', originalExecution: { machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    // Forking drives the parent Session's Machine.
    machineRuntimeDemandForInput: resolveSessionDriveMachineRuntimeDemandV1,
    operation: {
      version: 1,
      visibility: 'activity',
      progress: 'indeterminate',
      presentation: { onStart: 'current' },
    },
    titleKey: "sessionInfo.forkSession",
    title: 'Fork Session',
    sideEffectClass: 'write', changesAccount: false,
    description: 'Create a new session from the latest state or a selected message using Native or Replay.',
    safety: 'safe',
    placements: ['session_action_menu', 'session_info', 'command_palette', 'slash_command', 'voice_panel', 'agent_input_chips'],
    slash: { tokens: ['/fork'] },
    bindings: {
      voiceClientToolName: 'forkSession',
      mcpToolName: 'session_fork',
      rpcMethod: 'session.fork',
      rpcMethodAliases: [RPC_METHODS.SESSION_FORK_PROVIDER_SAFE],
    },
    examples: {
      voice: { argsExample: '{"sessionId":"{{sessionId}}"}' },
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
      },
    inputHints: {
      title: 'Fork a session',
      description: 'Fork from the latest state or a selected message, using Native or Replay.',
      fields: [
        { path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text' },
        { path: 'strategy', title: 'Fork strategy (optional)', widget: 'select', options: [
          { value: 'native', label: 'Native' }, { value: 'replay', label: 'Replay' }, { value: 'auto', label: 'Automatic' },
        ] },
        { path: 'forkPoint', title: 'Fork point (optional)', widget: 'json' },
      ],
    },
    outputSchema: SessionForkRpcSuccessSchema,
    inputSchema: SessionForkInputSchema,
    cli: { commands: [{ path: ['session', 'fork'], positionals: ['sessionId'], visibility: 'canonical' }] },
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.continue_with_replay', executionPlacement: 'session', approval: {result: 'optional',flow: 'deferred'},
    sideEffectClass: 'write', changesAccount: false,
    title: 'Continue Session with replay',
    description: 'Create a continuation session from a replay seed while preserving the existing RPC wire contract.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'session.continueWithReplay' },
    surfaces: {
      ui: false,
      voice: false,
      agent: false,
      mcp: false,
      cli: false,
      rpc: true,
      },
    inputHints: {
      description: 'Start a new session that picks up where an earlier one left off.',
      title: 'Continue with replay',
      fields: [
        { path: 'directory', title: 'Directory', widget: 'text', required: true },
        { path: 'backendTarget', title: 'Backend target', widget: 'text', required: true },
        { path: 'replay', title: 'Replay seed', widget: 'textarea', required: true },
      ],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: SessionContinueWithReplayRpcParamsSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: SESSION_ROLLBACK_ACTION_ID_V1, executionPlacement: 'session', approval: {result: 'required',flow: 'deferred'},
    originalExecution: { accountRoot: 'allowed', daemonIngressSurfaces: ['cli', 'ui'], machineAdmission: 'requester_own_work' },
    machineRuntimeDemandForInput: resolveSessionDriveMachineRuntimeDemandV1,
    sideEffectClass: 'danger', changesAccount: false,
    title: 'Rollback conversation',
    description: 'Rewind the selected Session to an earlier turn. The Agent decides what goes back, so read rollbackModes from session.status.get first and pass one of them as mode: conversation_only leaves the files as they are, conversation_and_workspace also restores the files, and workspace_only restores the files and leaves the conversation. An empty list means that this Agent cannot rewind. Omitting mode asks for conversation_only. Take the turn from session.transcript.get with roles ["user"]: pass the seq of that message as target {"type":"before_user_message","userMessageSeq":seq}. The rewind goes back to just before that message. Omitting target rewinds the latest turn.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: SESSION_RPC_METHODS.SESSION_ROLLBACK },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    inputHints: {
      title: 'Rollback a session conversation',
      description: 'Go back to an earlier message. Depending on the Agent, this takes back the conversation, the files or both.',
      fields: [{ path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text' }],
    },
    outputSchema: SessionRollbackRpcResultSchema,
    inputSchema: SessionRollbackInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.checkpoint_code_rollback', executionPlacement: 'session', approval: {result: 'required',flow: 'deferred'},
    machineRuntimeDemandForInput: resolveSessionDriveMachineRuntimeDemandV1,
    sideEffectClass: 'danger', changesAccount: false,
    title: 'Rollback code to checkpoint',
    description: 'Apply a checkpoint-backed code rollback for the selected session turn.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: SESSION_RPC_METHODS.SESSION_CHECKPOINT_CODE_ROLLBACK },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: false,
      rpc: true,
    },
    inputHints: {
      title: 'Rollback session code to a checkpoint',
      description: 'Creates a mandatory backup checkpoint before applying a same-worktree reverse patch.',
      fields: [
        { path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text', required: true },
        { path: 'turnId', title: 'Turn id', widget: 'text', required: true },
        { path: 'cwd', title: 'Working directory', widget: 'text', required: true },
      ],
    },
    outputSchema: CheckpointCodeRollbackResultSchema,
    inputSchema: CheckpointCodeRollbackActionRequestSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: SESSION_HANDOFF_ACTION_ID_V1, executionPlacement: 'session', originalExecution: { accountRoot: 'allowed', machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    machineRuntimeDemandForInput: (input, context) => {
      const machineId = readNonEmptyString(readRecord(input).targetMachineId);
      return machineId ? { target: { kind: 'machine', machineId }, ...(context.serverId ? { serverId: context.serverId } : {}) } : null;
    },
    sessionTarget: { field: 'sessionId', cardinality: 'one' },
    sideEffectClass: 'write', changesAccount: false,
    operation: {
      version: 1,
      visibility: 'activity',
      progress: 'reported',
      presentation: { onStart: 'current' },
    },
    operationReentry: snapshot => snapshot.state === 'running' ? 'reinvoke'
      : snapshot.state === 'succeeded' || snapshot.state === 'failed' || snapshot.state === 'cancelled' ? 'replay' : 'refuse',
    title: 'Hand off Session',
    description: 'Move the current session to another machine or another directory on the same machine while keeping the same session id. Select target storage and workspace transfer behavior explicitly when needed.',
    safety: 'safe',
    placements: ['session_action_menu', 'session_info', 'command_palette'],
    bindings: {
      rpcMethod: RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3,
      rpcMethodAliases: [RPC_METHODS.DAEMON_SESSION_HANDOFF_START],
      sdkMethod: 'session.handoff.start',
      mcpToolName: 'session_handoff',
      voiceClientToolName: 'session_handoff',
    },
    examples: {
      voice: { argsExample: '{"sessionId":"{{sessionId}}","targetMachineId":"{{machineId}}"}' },
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
      },
    inputHints: {
      title: 'Hand off a session',
      description: 'Move to another machine or directory on the same machine. The daemon resolves the source and workspace endpoints.',
      fields: [
        { path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text' },
        { path: 'targetMachineId', title: 'Target machine id', widget: 'text',
          description: 'Use an enrolled Machine id. For a new Machine, run machines.managed.acquire for the chosen preset, wait for its managed operation to finish and use the enrolled Machine id from machines.managed.get.' },
        { path: 'targetPath', title: 'Target directory', widget: 'text',
          description: 'Destination path on the target machine, including a directory move on the source machine.' },
        { path: 'targetSessionStorageMode', title: 'Target session storage', widget: 'select', options: [
          { value: 'direct', label: 'Direct' }, { value: 'persisted', label: 'Persisted' },
        ] },
        { path: 'workspaceAction', title: 'Workspace transfer', widget: 'json',
          description: 'Workspace intent: none, copy_once, create_relationship, relationship or linked_workspace, with the fields required by that intent. Omit to leave workspace intent unspecified.' },
      ],
    },
    outputSchema: SessionHandoffActionResultV1Schema,
    inputSchema: SessionHandoffInputSchema,
    surfaceBindings: {
      api: { inputSchema: SessionHandoffPublicInputSchema },
      plugin: { inputSchema: SessionHandoffPublicInputSchema },
    },
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.handoff.prepare_target', executionPlacement: 'session', originalExecution: { accountRoot: 'allowed', machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    sideEffectClass: 'write', changesAccount: false,
    title: 'Prepare Session handoff target',
    description: 'Prepare a target machine to receive an in-progress session handoff.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3,
      rpcMethodAliases: [RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET],
      sdkMethod: 'session.handoff.prepareTarget.start',
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: false,
      mcp: false,
      cli: false,
      rpc: true,
      },
    inputHints: {
      description: 'Get another machine ready to take over a running session.',
      title: 'Prepare handoff target',
      fields: [
        { path: 'handoffId', title: 'Handoff id', widget: 'text', required: true },
        { path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text', required: true },
        { path: 'sourceMachineId', title: 'Source machine id', widget: 'text', required: true },
      ],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: SessionHandoffPrepareTargetRequestSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.handoff.prepare_target_result.get', returnsContent: 'environment_values', executionPlacement: 'session', sideEffectClass: 'read', originalExecution: { accountRoot: 'allowed', machineAdmission: 'requester_own_work' }, approval: {result: 'required'},
    title: 'Get Session handoff target preparation result',
    description: 'Read the prepared-target result for an in-progress session handoff.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_RESULT_GET_V3,
      rpcMethodAliases: [RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_RESULT_GET],
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: false,
      mcp: false,
      cli: false,
      rpc: true,
      },
    inputHints: {
      description: 'See whether the machine taking over a session is ready.',
      title: 'Get handoff prepare-target result',
      fields: [{ path: 'handoffId', title: 'Handoff id', widget: 'text', required: true }],
    },
    outputSchema: SessionHandoffPrepareTargetResultGetResponseSchema,
    inputSchema: SessionHandoffPrepareTargetResultGetRequestSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.handoff.prepare_target.resume', executionPlacement: 'session', originalExecution: { accountRoot: 'allowed', machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    sideEffectClass: 'write', changesAccount: false,
    title: 'Resume interrupted Session handoff target preparation',
    description: 'Explicitly continue one interrupted prepare-target job at its current durable revision.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_RESUME_V3 },
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    inputHints: {
      description: 'Continue getting a machine ready to take over a session after an interruption.',
      title: 'Resume interrupted handoff preparation',
      fields: [
        { path: 'handoffId', title: 'Handoff id', widget: 'text', required: true },
        { path: 'jobId', title: 'Job id', widget: 'text', required: true },
        { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
        { path: 'attemptId', title: 'Attempt id', widget: 'text', required: true },
      ],
    },
    outputSchema: SessionHandoffPrepareTargetResumeResponseSchema,
    inputSchema: SessionHandoffPrepareTargetResumeRequestSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.handoff.commit', executionPlacement: 'session', originalExecution: { accountRoot: 'allowed', machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    sideEffectClass: 'write', changesAccount: false,
    title: 'Commit Session handoff',
    description: 'Finalize a prepared session handoff.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT_V3,
      rpcMethodAliases: [RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT],
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: false,
      mcp: false,
      cli: false,
      rpc: true,
      },
    inputHints: {
      description: 'Finish moving a session to the machine that is ready for it.',
      title: 'Commit handoff',
      fields: [{ path: 'handoffId', title: 'Handoff id', widget: 'text', required: true }],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: SessionHandoffCommitRequestSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.handoff.abort', executionPlacement: 'session', agentMachineReach: 'outside', originalExecution: { accountRoot: 'allowed', machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    sideEffectClass: 'write', changesAccount: false,
    title: 'Abort Session handoff',
    description: 'Cancel an in-progress session handoff.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3,
      rpcMethodAliases: [RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT],
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: false,
      mcp: false,
      cli: false,
      rpc: true,
      },
    inputHints: {
      description: 'Cancel moving a session to another machine; it stays where it is.',
      title: 'Abort handoff',
      fields: [
        { path: 'handoffId', title: 'Handoff id', widget: 'text', required: true },
        { path: 'reason', title: 'Reason', widget: 'text' },
      ],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: SessionHandoffAbortRequestSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'session.handoff.status.get', returnsContent: 'none', executionPlacement: 'session', sideEffectClass: 'read', originalExecution: { accountRoot: 'allowed', machineAdmission: 'requester_own_work' }, approval: {result: 'required'},
    title: 'Get Session handoff status',
    description: 'Read scalar status for an in-progress session handoff.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: RPC_METHODS.DAEMON_SESSION_HANDOFF_STATUS_GET_V3,
      rpcMethodAliases: [RPC_METHODS.DAEMON_SESSION_HANDOFF_STATUS_GET],
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
      },
    inputHints: {
      description: 'See how a session\'s move to another machine is going.',
      title: 'Get handoff status',
      fields: [{ path: 'handoffId', title: 'Handoff id', widget: 'text', required: true }],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: SessionHandoffStatusGetRequestSchema,
  } satisfies PreNormalizedActionSpec,
] as const);
}

export const SESSION_LIFECYCLE_ACTION_SPECS: ReturnType<typeof createSessionLifecycleActionSpecs> = lazyActionSpecArray(createSessionLifecycleActionSpecs);



// Preserve concrete public schemas without serializing their full inferred trees
// again in the factory's declaration return type.
type SessionSpawnActionSpec = ActionSpecProjectionMetadata & Readonly<{
  id: 'session.spawn_new';
  approval: Readonly<{ result: 'optional'; flow: 'deferred' }>;
  inputSchema: typeof SessionSpawnNewInputSchema;
  outputSchema: typeof SessionSpawnNewActionResultV1Schema;
  surfaceBindings: ActionSpecSurfaceBindings & Readonly<{
    voice: NonNullable<ActionSpecSurfaceBindings['voice']> & Readonly<{ inputSchema: typeof SessionSpawnNewActionVoiceInputV2Schema }>;
    mcp: NonNullable<ActionSpecSurfaceBindings['mcp']> & Readonly<{ inputSchema: typeof SessionSpawnNewTerminalInputSchema }>;
    api: NonNullable<ActionSpecSurfaceBindings['api']> & Readonly<{ inputSchema: typeof SessionSpawnNewApiInputSchema }>;
    rpc: NonNullable<ActionSpecSurfaceBindings['rpc']> & Readonly<{
      inputSchema: typeof SessionSpawnNewRpcInputSchema;
      outputSchema: typeof SessionSpawnNewResultV1Schema;
    }>;
  }>;
}>;

function createSessionSpawnActionSpecs(): readonly [SessionSpawnActionSpec] {
  return Object.freeze([
  {
    id: 'session.spawn_new', executionPlacement: 'machine', executionPlacements: ['machine', 'account'],
    executionPlacementForInput: input =>
      SessionSpawnNewHomePlacementV1Schema.safeParse(readRecord(input).sessionPlacement).success ? 'account' : 'machine',
    originalExecution: { accountRoot: 'allowed', terminalRoot: 'host', machineAdmission: 'requester_own_work' }, approval: {result: 'optional',flow: 'deferred'},
    requesterAccountContentDemandForInput: input => {
      const parsed = SessionSpawnNewInputSchema.parse(input);
      if (isSessionSpawnNewHomeActionInputV2(parsed)) return false;
      // In-place placement resolves the requester's accepted Project Workspace.
      if (parsed.sessionPlacement?.kind === 'in_place'
        || Boolean(parsed.machineSetupPlanInput)
        || sessionProjectFilesConsumeRequesterAccountContentV1(parsed)) return true;
      return parsed.useOwnAccountForPurpose || hasSessionSpawnFirstInputV1(parsed) ? 'own-account' : false;
    },
    projectObservationInput: projectSessionSpawnNewObservationInput,
    approvalPresentation: { summary: () => null, teamCredentialSources: selectTeamCredentialSourcesForApproval,
      projectInput: projectSessionSpawnNewObservationInput, inputSchema: SessionSpawnNewInputSchema,
      // A Machine placement already names its exact destination in the Machine row.
      technicalInputPaths: [{ path: 'sessionPlacement', when: { path: 'sessionPlacement.kind', equals: 'machine' } },
        // A Preset makes the machine the Session runs on; the Machine that asks for it, and its folder, are routing.
        { path: 'executionTarget.machineId', when: { path: 'sessionPlacement.kind', equals: 'preset' } },
        { path: 'directory', when: { path: 'directory.kind', equals: 'managed' } }],
      referenceForField: (path, value, input) => {
        if (path === 'sessionPlacement') {
          const placement = SessionPresetPlacementV1Schema.safeParse(value);
          return placement.success ? { kind: 'machinePreset', id: placement.data.presetId, homeId: placement.data.homeId, makesMachine: true } : undefined;
        }
        if (path === 'approvalProfileId' && (value === null || typeof value === 'string')) {
          return { kind: 'approvalProfile', id: value };
        }
        if (path !== 'modelSelection') return;
        const model = readApprovalModelReference(value);
        if (model?.kind !== 'agentModel') return model;
        const args = readRecord(input);
        const destination = readRecord(args.executionTarget);
        const serverId = readNonEmptyString(destination.serverId);
        const machineId = readNonEmptyString(destination.machineId);
        if (!serverId || !machineId) return model;
        const directory = readRecord(args.directory);
        const cwd = directory.kind === 'path' ? readNonEmptyString(directory.path) : null;
        return { ...model, target: { serverId, machineId, ...(cwd ? { cwd } : {}) } };
      },
    },
    hostReviewedChildren: normalizedInput => {
      const input = SessionSpawnNewInputSchema.parse(normalizedInput);
      if (isSessionSpawnNewHomeActionInputV2(input)) return [];
      const parsed = admitSessionSpawnNewTargetedAuthoringInputV2(input);
      const setup = parsed.machineSetupPlanInput;
      if (!setup) return [];
      return [
        { ...SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1.plan, input: StrictJsonValueSchema.parse({ ...setup, mode: 'effects' }) },
        { ...SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1.apply, scopeInput: { homeId: setup.homeId, machineId: setup.machineId } },
      ];
    },
    approvalScope: { subjectKinds: ['machine'], machineRuntimeDemand: true },
    machineRuntimeDemandForInput: input => {
      const request = readRecord(input);
      const placement = readRecord(request.sessionPlacement);
      const workspace = readRecord(placement.workspace);
      // An Agent may name the Machine by its placement alone. Where both are given, admission makes them match.
      const target = request.executionTarget !== undefined ? readRecord(request.executionTarget)
        : placement.kind === 'machine' ? readRecord(placement.target)
          : placement.kind === 'in_place' ? { serverId: workspace.serverId, machineId: readRecord(workspace.controller).machineId } : {};
      const machineId = readNonEmptyString(target.machineId);
      const serverId = readNonEmptyString(target.serverId);
      return machineId ? { target: { kind: 'machine', machineId }, ...(serverId ? { serverId } : {}) } : null;
    },
    // Placing the Session inside one of the person's managed targets delivers their Agent
    // credentials there, so an Agent (or MCP) asks first by default (owner 2026-11-12, W7).
    approvalPolicy: { uiConfirmation: 'direct', agentDefaultForInput: input => {
      const request = readRecord(input);
      return typeof request.multiProviderPoolId === 'string' ? 'authority' : request.managedTargetPlacement !== undefined;
    } },
    operation: {
      version: 1,
      visibility: 'activity',
      progress: 'reported',
      presentation: { onStart: 'current' },
    },
    operationReentry: (snapshot, input) => {
      if (snapshot.state === 'running') return 'resume';
      if (snapshot.state === 'succeeded' || snapshot.state === 'failed') {
        const settlement = SessionSpawnNewActionResultV1Schema.safeParse(snapshot.result);
        if (settlement.success && settlement.data.type === 'error' && settlement.data.retryable) return 'fresh';
        // A new computer's own Start that left no Session runs again when it is asked again. If the
        // answer was only lost, its creation key finds the Session that did start.
        const leftNoSession = settlement.success
          ? settlement.data.type === 'error' && !('sessionId' in settlement.data && settlement.data.sessionId)
          : snapshot.state === 'failed';
        if (leftNoSession && readRecord(input).managedCreation !== undefined) return 'fresh';
        return 'replay';
      }
      return snapshot.state === 'cancelled' ? 'replay' : 'refuse';
    },
    titleKey: "sessionGettingStarted.steps.createSession.copyLabel",
    title: 'Create Session',
    description: 'Create a new Session on the requested Machine using the selected Agent. In Voice, use this Action for a separate coding Session and session.message.send for work in the bound Session. For a named model or a choice among returned labels, use spokenModelName. For a named coding Agent, use spokenAgentName. Creation and initialInput admission are receipts. Read session.status.get for the coding Session’s turn outcome. Pass directory {kind:"path",path} for a folder or {kind:"managed"} for a private folder. If a folder is needed, use the computer name from the available computer options in conversation and ask “Which folder should it work in?”',
    prompting: { voiceHotPath: true },
    sideEffectClass: 'write', changesAccount: startChangesAccount,
    safety: 'safe',
    placements: ['command_palette', 'session_info', 'voice_panel'],
    bindings: {
      rpcMethod: RPC_METHODS.SESSION_SPAWN_NEW,
      voiceClientToolName: 'spawnSession',
      mcpToolName: 'session_spawn_new',
    },
    surfaceBindings: {
      voice: {
        inputSchema: SessionSpawnNewActionVoiceInputV2Schema,
        inputHints: { ...SessionSpawnNewInputHints, fields: [...SessionSpawnNewInputHints.fields.map(field => field.path === 'agentTarget'
          ? { ...field, required: false, description: `${field.description} For an Agent the person named, use spokenAgentName. Omit both to use the configured default Agent; the host resolves its exact catalog target.` }
          : field.path === 'modelSelection'
            ? { ...field, description: 'Use a structured model ref only when the person asks to reuse a Session’s model and its status supplies the ref.' }
            : field),
          { path: 'spokenAgentName', title: 'Spoken agent name', widget: 'text',
            description: SESSION_SPAWN_SPOKEN_AGENT_NAME_DESCRIPTION },
          { path: 'spokenModelName', title: 'Spoken model name', widget: 'text',
            description: VOICE_SPAWN_NAMED_MODEL_GUIDANCE },
          { path: 'modelSelectionInput', title: 'Model choice by ID', widget: 'json',
            description: 'Use spokenModelName for a model named by the person or chosen from returned labels.' },
          { path: 'connectedServicesAuthIntent', title: 'Connected Account choice', widget: 'json',
            description: 'Use listSpawnConnectedServices for the selected Agent. Supply the requested profile or group, or {kind:"native"} for native authentication.' },
          { path: 'teamCredentialBindings', title: 'Team credential bindings', widget: 'json',
            description: 'Preserve the exact Team binding approved for the requested slot. Submit the chosen Team model label in spokenModelName. For a label marked needsModelPicker, use the device model picker.' },
        ] },
      },
      mcp: { inputSchema: SessionSpawnNewTerminalInputSchema },
      api: {
        inputSchema: SessionSpawnNewApiInputSchema,
        bindInput: bindApiSessionSpawnNewInput,
        inputHints: SessionSpawnNewApiInputHints,
      },
      rpc: {
        inputSchema: SessionSpawnNewRpcInputSchema,
        decodeInput: value => projectSessionSpawnNewActionInputV2(SessionSpawnNewRpcInputSchema.parse(value)),
        outputSchema: SessionSpawnNewResultV1Schema,
        encodeOutput: value => readSessionSpawnNewActionResultV1(SessionSpawnNewMachineActionResultV1Schema.parse(value)),
      },
    },
    examples: {
      voice: { argsExample: '{"executionTarget":{"serverId":"active","machineId":"machine-1"},"directory":{"kind":"path","path":"/workspace/project"},"initialInput":{"text":"Help me inspect this workspace."}}' },
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    inputHints: SessionSpawnNewInputHints,
    cli: { commands: [], inputSchema: SessionSpawnNewTerminalInputSchema, wholeInputSchema: SessionSpawnNewTerminalInputSchema,
      signedWholeInputSchema: SessionSpawnNewSignedTerminalInputSchema },
    outputSchema: SessionSpawnNewActionResultV1Schema,
    inputSchema: SessionSpawnNewInputSchema,
    invocationServerIdForInput: actionInputServerId(SessionSpawnNewMachineActionInputV2Schema, input => input.executionTarget?.serverId),
  } satisfies PreNormalizedActionSpec,
] as const);
}

export const SESSION_SPAWN_ACTION_SPECS: ReturnType<typeof createSessionSpawnActionSpecs> = lazyActionSpecArray(createSessionSpawnActionSpecs);
