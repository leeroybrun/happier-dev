import { containsStartThatChangesAccount, startChangesAccount } from './accountChangingInput.js';
import { lazyActionSpecArray } from '../lazyActionSpecValue.js';
import { isReviewRunStartActionIdV1, REVIEW_NEW_ROUND_ACTION_ID_V1, SIDE_QUESTION_PROMOTE_ACTION_ID } from '../actionIds.js';
import { selectTeamCredentialSourcesForApproval } from './teamCredentialApproval.js';
import type { ActionSpecSurfaceBindings, PreNormalizedActionSpec } from './definition.js';
import { EXECUTION_RUN_INTENT_OPTIONS, EXECUTION_RUN_INTENT_POLICY_MATRIX } from '../../execution/runs/intentPolicyMatrix.js';
import { type ActionInputFieldHint } from '../actionInputHints.js';
import { ExecutionRunListRequestSchema } from '../../execution/runs/listRequest.js';
import { ExecutionRunSendDeliverySchema } from '../../execution/runs/runPrimitives.js';
import { ExecutionRunCancelTurnRequestSchema, ExecutionRunCancelTurnResponseSchema } from '../../execution/runs/cancelTurn.js';
import { ExecutionRunListResponseSchema, ExecutionRunSendResponseSchema, ExecutionRunStartResponseSchema, ExecutionRunStopResponseSchema, ExecutionRunWaitResultSchema } from '../../execution/runs/responseSchemas.js';
import { ExecutionRunTurnStreamCancelResponseSchema, ExecutionRunTurnStreamReadResponseSchema, ExecutionRunTurnStreamStartResponseSchema } from '../../execution/runs/streaming.js';
import { EXECUTION_RUN_ACTION_PERMISSION_INPUTS, EXECUTION_RUN_ACTION_PERMISSION_MODE_DESCRIPTION } from '../executionRunActionPermissionMode.js';
import { RPC_METHODS, SESSION_RPC_METHODS } from '../../rpc/methods.js';
import { EXECUTION_RUN_GET_CLI_PROJECTION, EXECUTION_RUN_LIST_CLI_PROJECTION, EXECUTION_RUN_START_CLI_PROJECTION, EXECUTION_RUN_STOP_CLI_PROJECTION, EXECUTION_RUN_STREAM_CANCEL_CLI_PROJECTION, EXECUTION_RUN_STREAM_READ_CLI_PROJECTION, EXECUTION_RUN_STREAM_START_CLI_PROJECTION, EXECUTION_RUN_WAIT_CLI_PROJECTION } from './executionRunCli.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';
import { ExecutionRunWaitConditionSchema } from '../../execution/runs/waitForTerminal.js';
import { ExecutionRunOutputObservationSchema } from '../../reviews/reviewNarration.js';
import { BackendTargetKeySchema } from '../../backends/targets/backendTargetRef.js';
import { BackendTargetKeyV2Schema } from '../../backends/targets/backendTargetRefV2.js';
import { ConnectedServiceBindingsV2IngressSchema } from '../../connect/connectedServiceBindings.js';
import { normalizeConnectedServiceSelectionInput } from '../../connect/normalizeConnectedServiceSelectionInput.js';
import { ExecutionRunGetResponseSchema } from '../../execution/runs/responseSchemas.js';
import { ExecutionRunTurnStreamReadRequestSchema } from '../../execution/runs/runPrimitives.js';
import { EXECUTION_RUN_KIND_BY_INTENT, ExecutionRunStartRequestBaseSchema, ExecutionRunStartRequestSchema, ExecutionRunTeamCredentialSessionBindingConsentV1Schema, readExecutionRunBackgroundTaskIdV1, joinProviderToModelSelection, refineExecutionRunStartRequest, refuseUnjoinedProvider } from '../../execution/runs/startRequest.js';
import { readNonEmptyString, readRecord } from '../../inputs/inputRecords.js';
import { ExecutionRunResultContractV1Schema } from '../../execution/runs/resultContractV1.js';
import { AcpConfigOptionOverridesV1Schema } from '../../sessions/metadata/metadataOverridesV1.js';
import { SecretReferenceOverlayV1Schema } from '../../profiles/secretReferenceOverlayV1.js';
import { SpawnConfigOptionValueSchema } from '../sessionSpawnConfigOptions.js';
import { ExecutionRunActionPermissionModeSchema } from '../executionRunActionPermissionMode.js';
import { StructuredQuestionAnswerDetailsV1Schema, StructuredQuestionAnswersV1Schema } from '../../tools/structuredQuestionAnswersV1.js';
import { NativePermissionChoiceAnswerV1Schema } from '../../sessions/permissions/respondRpcParamsV1.js';
import { TeamCredentialProviderModelSelectionV1Schema } from '../../teams/credentials/resourceV1.js';
import { StrictJsonValueSchema } from '../../json/strictJsonValue.js';
import { HappierStructuredInputV1Schema } from '../../runtime/input/structuredInputV1.js';
import { resolveExecutionRunMachineRuntimeDemand } from '../executor/sessionScope.js';
import { EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID } from '../../inputs/inputTypes.js';


import { readCrewRunRowSelectorV1 } from '../agentStartActions.js';
import { CrewRowV1Schema } from '../../sessions/crews/crewArtifactV1.js';

export const BackendTargetKeyInputSchema = lazyZodSchema(() => z.union([BackendTargetKeySchema, BackendTargetKeyV2Schema]));

export const IntentStartCommonSchema = lazyZodSchema(() => z.looseObject({
  workspaceWrites: ExecutionRunStartRequestBaseSchema.shape.workspaceWrites,
  roleId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  launchProfileId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  sessionId: z.optional(z.string().check(z.minLength(1))),
  backendTargetKeys: z.array(BackendTargetKeyInputSchema).check(z.minLength(1)),
  instructions: z.string().check(z.trim(), z.minLength(1)),
  permissionMode: z.optional(ExecutionRunActionPermissionModeSchema),
  approvalProfileId: ExecutionRunStartRequestBaseSchema.shape.approvalProfileId,
  retentionPolicy: z.optional(z.enum(['ephemeral', 'resumable'])),
  runClass: z.optional(z.enum(['bounded', 'long_lived'])),
  ioMode: z.optional(z.enum(['request_response', 'streaming'])),
  notifyParentOnCompletion: z.optional(z.boolean()),
  /**
   * Optional model selection applied to EVERY started run, reusing the canonical session-spawn
   * `modelId` vocabulary. Attached omission inherits at host admission;
   * independent starts use their default model.
   */
  modelId: z.optional(z.string().check(z.minLength(1))),
  modelSelection: ExecutionRunStartRequestBaseSchema.shape.modelSelection,
  /** Exact recipient-safe Team resource/model selection for the one selected Agent target. */
  teamCredentialModel: z.optional(TeamCredentialProviderModelSelectionV1Schema),
  teamCredentialSessionBindingConsent: z.optional(ExecutionRunTeamCredentialSessionBindingConsentV1Schema),
  /** Value-free Saved Secret binding overrides for this launch only. */
  secretReferenceOverlay: z.optional(SecretReferenceOverlayV1Schema),
  /**
   * Optional canonical agent config-option overrides (e.g. reasoning effort) applied to every
   * started run — the SAME `AcpConfigOptionOverridesV1` shape session spawn uses.
   */
  sessionConfigOptionOverrides: z.optional(AcpConfigOptionOverridesV1Schema),
  /**
   * Ergonomic shorthand for `sessionConfigOptionOverrides` (id → value). Merged into the canonical
   * overrides at the action boundary; a value conflicting with `sessionConfigOptionOverrides`
   * fails with `invalid_parameters`.
   */
  configOptions: z.optional(z.record(z.string(), SpawnConfigOptionValueSchema)),
  /** Blanket connected-services selection; an exact per-target entry overrides it. */
  connectedServices: z.optional(StrictJsonValueSchema),
  /**
   * Optional per-backend-target connected-services selection, keyed by the SAME backend target
   * key strings passed in `backendTargetKeys`. Each value may be an agent-friendly simple string
   * (`"<service>:group:<id>"`, `"<service>:<profileId>"`, `"<service>:native"`), an array of those,
   * or the full current connected-service bindings object — normalized at the action boundary. Targets
   * without an entry use the blanket choice, attached host inheritance, or independent
   * Account defaults; connected selections fail closed at run start.
   */
  connectedServicesByBackendTargetKey: z.optional(z
    .record(z.string(), StrictJsonValueSchema)),
}));

export const PlanStartInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(IntentStartCommonSchema, {
  target: z.optional(z.strictObject({ kind: z.literal('detached') })),
  previousRoundContext: z.optional(StrictJsonValueSchema),
  permissionMode: z._default(ExecutionRunActionPermissionModeSchema, 'read_only'),
  retentionPolicy: z._default(z.enum(['ephemeral', 'resumable']), 'ephemeral'),
  runClass: z._default(z.enum(['bounded', 'long_lived']), 'bounded'),
  ioMode: z._default(z.enum(['request_response', 'streaming']), 'request_response'),
})).check(z.refine((input) => !input.target || input.sessionId === undefined, {
  path: ['sessionId'], message: 'A detached plan cannot target a Session',
}), z.overwrite(joinProviderToModelSelection), z.superRefine(refuseUnjoinedProvider)));

export const DelegateStartInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(IntentStartCommonSchema, {
  display: ExecutionRunStartRequestBaseSchema.shape.display,
  crewRowId: z.optional(CrewRowV1Schema.shape.rowId),
  backendTargetKeys: z.optional(IntentStartCommonSchema.shape.backendTargetKeys),
  permissionMode: z.optional(ExecutionRunActionPermissionModeSchema),
  retentionPolicy: z._default(z.enum(['ephemeral', 'resumable']), 'ephemeral'),
  runClass: z._default(z.enum(['bounded', 'long_lived']), 'bounded'),
  ioMode: z._default(z.enum(['request_response', 'streaming']), 'request_response'),
})).check(z.refine(input => Boolean(input.crewRowId || input.roleId || input.backendTargetKeys), {
  path: ['backendTargetKeys'], message: 'Select a Crew row, Role or backend target',
}), z.overwrite(joinProviderToModelSelection), z.superRefine(refuseUnjoinedProvider)));

export const VoiceAgentStartInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(IntentStartCommonSchema, {
  permissionMode: z.optional(ExecutionRunActionPermissionModeSchema),
  retentionPolicy: z._default(z.enum(['ephemeral', 'resumable']), EXECUTION_RUN_INTENT_POLICY_MATRIX.voice_agent.allowedRetentionPolicies[0]),
  runClass: z._default(z.enum(['bounded', 'long_lived']), EXECUTION_RUN_INTENT_POLICY_MATRIX.voice_agent.allowedRunClasses[0]),
  ioMode: z._default(z.enum(['request_response', 'streaming']), EXECUTION_RUN_INTENT_POLICY_MATRIX.voice_agent.allowedIoModes[0]),
})));

/**
 * Scope is intentionally tri-state: an omitted field resolves to the caller's
 * current Session when one exists; explicit `null` means detached; and a string
 * identifies one exact Session. Keep the property optional so the action owner
 * can distinguish omission from explicit `null` by property presence.
 */
export const ExecutionRunScopeSessionIdSchema = lazyZodSchema(() => z.optional(z.nullable(z.string().check(z.minLength(1), z.refine((sessionId) => sessionId.trim().length > 0, { message: 'sessionId must not be whitespace only' })))));

export const ExecutionRunIdInputSchema = lazyZodSchema(() => z.looseObject({
  sessionId: ExecutionRunScopeSessionIdSchema,
  runId: z.string().check(z.minLength(1)),
}));

export type ExecutionRunStartActionRawInput = z.input<typeof ExecutionRunStartPluginInputSchema>;

/**
 * Normalize the agent-friendly `connectedServices` simple-form (string / array) into the canonical
 * current bindings object BEFORE the strict run-request schema validates it. A malformed
 * value is left untouched so the strict schema rejects it (→ `invalid_parameters`). Non-simple
 * (already-object) values pass through unchanged. This keeps the run REQUEST schema strict while the
 * action input accepts the ergonomic forms an agent can produce from the spec alone.
 */
export function preprocessRunStartConnectedServicesInput(raw: ExecutionRunStartActionRawInput): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const record = raw as Record<string, unknown>;
  const selection = record.connectedServices;
  if (typeof selection !== 'string' && !Array.isArray(selection)) return raw;
  const normalized = normalizeConnectedServiceSelectionInput(selection);
  if (!normalized.ok) return raw;
  return { ...record, connectedServices: normalized.bindings };
}

function preprocessExecutionRunStartInput(raw: ExecutionRunStartActionRawInput): unknown {
  if (raw?.intent === 'task' && raw.kind === undefined && raw.intentInput
    && typeof raw.intentInput === 'object' && 'taskId' in raw.intentInput
    && raw.intentInput.taskId === 'scm_commit_message'
    && Object.keys(raw.intentInput).every(key => key === 'taskId' || key === 'input')) {
    const scmInput = 'input' in raw.intentInput ? raw.intentInput.input : undefined;
    return preprocessRunStartConnectedServicesInput({ ...raw, intent: 'scm_commit_message',
      kind: EXECUTION_RUN_KIND_BY_INTENT.scm_commit_message, intentInput: scmInput });
  }
  return preprocessRunStartConnectedServicesInput(raw);
}

const ExecutionRunStartActionBaseSchema = lazyZodSchema(() => z.extend(ExecutionRunStartRequestBaseSchema, {
  crewRowId: z.optional(CrewRowV1Schema.shape.rowId),
  backendTarget: z.optional(ExecutionRunStartRequestBaseSchema.shape.backendTarget),
  // Action callers use the canonical permission-intent vocabulary. The
  // execution-run RPC retains its historical wire tokens, so this shared
  // Action-boundary schema projects `safe-yolo` → `workspace_write` once,
  // before it reaches the run owner.
  permissionMode: z.optional(ExecutionRunActionPermissionModeSchema),
  sessionId: ExecutionRunScopeSessionIdSchema,
  waitForCompletion: z.optional(z.boolean()),
  waitTimeoutSeconds: z.optional(z.number().check(z.int(), z.minimum(1))),
  /**
   * Ergonomic shorthand for `sessionConfigOptionOverrides` (id → value). Merged into the canonical
   * overrides at the action boundary; conflicting values fail with `invalid_parameters`.
   */
  configOptions: z.optional(z.record(z.string(), SpawnConfigOptionValueSchema)),
  presetId: z.optional(z.string().check(z.trim(), z.minLength(1))),
}));

type ExecutionRunStartActionFields = Parameters<typeof refineExecutionRunStartRequest>[0]
  & Pick<z.output<typeof ExecutionRunStartActionBaseSchema>,
    'presetId' | 'crewRowId' | 'roleId' | 'launchProfileId' | 'permissionMode' | 'sessionId' | 'waitForCompletion' | 'waitTimeoutSeconds'>;

function refineExecutionRunStartAction(
  value: ExecutionRunStartActionFields,
  ctx: z.core.$RefinementCtx,
) {
  if (value.presetId) {
    if (value.launchProfileId !== undefined && value.launchProfileId !== value.presetId) {
      ctx.addIssue({ code: 'custom', message: 'Select one Preset', path: ['presetId'] });
    }
  } else if (value.permissionMode === undefined && value.crewRowId === undefined) {
    // A selected row may supply permission from its own setup after admission opens it.
    ctx.addIssue({ code: 'custom', message: 'Permission mode is required', path: ['permissionMode'] });
  }
  refineExecutionRunStartRequest(value, ctx, {
    presetTargetPending: Boolean(value.presetId && !value.backendTarget),
    // The attached Session's Role or Crew row supplies the target at admission.
    sessionTargetPending: value.sessionId !== null && (value.crewRowId !== undefined || value.roleId !== undefined),
  });
  if (
    value.teamCredentialSessionBindingConsent
    // An omitted Session is the current one, which the receiving host compares with this consent.
    && value.sessionId !== undefined
    && value.teamCredentialSessionBindingConsent.sessionId !== value.sessionId
  ) {
    ctx.addIssue({
      code: "custom",
      message: 'Session binding consent requires and must match an attached Session',
      path: ['teamCredentialSessionBindingConsent', 'sessionId'],
    });
  }
  if (value.waitTimeoutSeconds !== undefined && value.waitForCompletion !== true) {
    ctx.addIssue({
      code: "custom",
      message: 'waitTimeoutSeconds requires waitForCompletion=true',
      path: ['waitTimeoutSeconds'],
    });
  }
}

export const ExecutionRunStartActionRequestSchema = lazyZodSchema(() => z.extend(ExecutionRunStartActionBaseSchema, {
  permissionMode: ExecutionRunActionPermissionModeSchema,
  presetId: z.optional(z.never()),
}).check(z.superRefine(refineExecutionRunStartAction)));

const ExecutionRunStartAuthoringSchema = lazyZodSchema(() =>
  ExecutionRunStartActionBaseSchema.check(z.overwrite(joinProviderToModelSelection), z.superRefine(refineExecutionRunStartAction)));

export const ExecutionRunStartPluginInputSchema = lazyZodSchema(() => z.extend(ExecutionRunStartActionBaseSchema, {
  connectedServices: z.optional(z.union([
    ConnectedServiceBindingsV2IngressSchema,
    z.string(),
    z.array(z.string()),
  ])),
}).check(z.overwrite(joinProviderToModelSelection), z.superRefine(refineExecutionRunStartAction)));

export const ExecutionRunStartInputSchema = lazyZodSchema(() => (<I extends z.core.$ZodType, O extends z.core.$ZodType>(input: I, output: O) => new z.ZodMiniPipe({ type: 'pipe', in: input, out: output }) as z.ZodMiniPipe<I, O>)(z.transform(preprocessExecutionRunStartInput), ExecutionRunStartAuthoringSchema));

export const ExecutionRunGetInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(ExecutionRunIdInputSchema, {
  includeStructured: z.optional(z.boolean()),
  includeLatestToolResult: z.optional(z.boolean()),
  waitForInputId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  waitForOutput: z.optional(ExecutionRunOutputObservationSchema),
})));

export const DetachedExecutionRunSendInputSchema = lazyZodSchema(() => z.strictObject({
  sessionId: z.nullable(z.string().check(z.minLength(1))),
  runId: z.string().check(z.minLength(1)),
  message: z.string().check(z.minLength(1)),
  localInputId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  resultContract: z.optional(ExecutionRunResultContractV1Schema),
  structuredInput: z.optional(HappierStructuredInputV1Schema),
  resume: z.optional(z.boolean()),
  delivery: z.optional(ExecutionRunSendDeliverySchema),
}).check(z.superRefine((value, ctx) => {
  if (value.resultContract && !value.localInputId) {
    ctx.addIssue({
      code: "custom",
      path: ['localInputId'],
      message: 'resultContract requires exact localInputId correspondence',
    });
  }
})));

export const ExecutionRunStopInputSchema = lazyZodSchema(() => z.extend(ExecutionRunIdInputSchema, {
  sideQuestion: z.optional(z.literal(true)),
}));

export const ExecutionRunEnsureInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(ExecutionRunIdInputSchema, {
  resume: z.optional(z.boolean()),
})));

export const ExecutionRunEnsureOrStartInputSchema = lazyZodSchema(() => z.looseObject({
  sessionId: ExecutionRunScopeSessionIdSchema,
  runId: z.optional(z.nullable(z.string().check(z.minLength(1)))),
  start: z.optional(ExecutionRunStartRequestSchema),
  resume: z.optional(z.boolean()),
}).check(z.superRefine((value, ctx) => {
  const runId = typeof value.runId === 'string' ? value.runId.trim() : '';
  if (!runId && !value.start) {
    ctx.addIssue({ code: "custom", message: 'start is required when runId is missing' });
  }
})));

export const ExecutionRunStreamStartInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(ExecutionRunIdInputSchema, {
  message: z.string().check(z.minLength(1)),
  displayMessage: z.optional(z.string().check(z.minLength(1))),
  resume: z.optional(z.boolean()),
})));

export const ExecutionRunStreamReadInputSchema = lazyZodSchema(() => z.extend(ExecutionRunTurnStreamReadRequestSchema, {
  sessionId: ExecutionRunScopeSessionIdSchema,
}));

export const ExecutionRunStreamCancelInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(ExecutionRunIdInputSchema, {
  streamId: z.string().check(z.minLength(1)),
})));

export const ExecutionRunActionInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(ExecutionRunIdInputSchema, {
  actionId: z.string().check(z.minLength(1)),
  input: z.optional(StrictJsonValueSchema),
})));

export const ExecutionRunPermissionRespondInputSchema = lazyZodSchema(() => z.union([
  z.strictObject({ runId: z.string().check(z.trim(), z.minLength(1)), requestId: z.string().check(z.trim(), z.minLength(1)), nativeChoice: NativePermissionChoiceAnswerV1Schema }),
  z.strictObject({ runId: z.string().check(z.trim(), z.minLength(1)), requestId: z.string().check(z.trim(), z.minLength(1)), approved: z.boolean() }),
  z.strictObject({ runId: z.string().check(z.trim(), z.minLength(1)), requestId: z.string().check(z.trim(), z.minLength(1)), answers: StructuredQuestionAnswersV1Schema, answerDetails: z.optional(StructuredQuestionAnswerDetailsV1Schema) }),
]));

export type ExecutionRunPermissionRespondActionInput = z.input<typeof ExecutionRunPermissionRespondInputSchema>;

export const ExecutionRunWaitInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.unknown() }) as z.ZodMiniObject<T['shape'], z.core.$loose>)(z.extend(ExecutionRunIdInputSchema, {
  timeoutSeconds: z.optional(z.number().check(z.int(), z.minimum(1))),
  condition: z.optional(ExecutionRunWaitConditionSchema),
  after: z.optional(ExecutionRunGetResponseSchema),
})));

export const ExecutionRunWaitPublicInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(ExecutionRunWaitInputSchema));



export const EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION =
  'A nonempty sessionId selects that exact authorized Session. Omitting sessionId inherits the current Action Session, or selects detached scope when none exists. sessionId:null selects detached scope even inside a current Session.';

export const EXECUTION_RUN_SESSION_SCOPE_HINT = {
  path: 'sessionId',
  title: 'Session id',
  prompt: 'Which session?',
  description: 'Use a nonempty value for an exact authorized Session. Omit it to inherit the current Action Session, or to select detached scope when no current Session exists. Set null to select detached scope even inside a current Session.',
  widget: 'text',
} satisfies ActionInputFieldHint;

export const EXECUTION_RUN_WAIT_OBSERVATION_DESCRIPTION =
  'Timeout only ends this observation; it does not stop, retry, or start the run. Cancellation only ends this wait.';

/** Voice names one Session, or none for the Runs of all of them. It knows no backend, so none is offered. */
const ExecutionRunListVoiceInputSchema = lazyZodSchema(() => z.object({
  sessionId: ExecutionRunScopeSessionIdSchema,
  status: ExecutionRunListRequestSchema.shape.status,
  limit: ExecutionRunListRequestSchema.shape.limit,
}));

const EXECUTION_RUN_LIST_FILTER_HINTS: ActionInputFieldHint[] = [
  {
    path: 'status',
    title: 'Status',
    widget: 'select',
    options: [
      { value: 'running', label: 'Running' },
      { value: 'succeeded', label: 'Succeeded' },
      { value: 'failed', label: 'Failed' },
      { value: 'cancelled', label: 'Cancelled' },
      { value: 'timeout', label: 'Timeout' },
    ],
  },
  { path: 'limit', title: 'Max runs', widget: 'text' },
];

type ExecutionRunActionSpec<
  Id extends PreNormalizedActionSpec['id'],
  Input extends z.ZodMiniType,
  Output extends z.ZodMiniType,
> = Omit<PreNormalizedActionSpec, 'id' | 'inputSchema' | 'outputSchema' | 'surfaceBindings'> & Readonly<{
  id: Id;
  inputSchema: Input;
  outputSchema: Output;
}>;

type ExecutionRunScopedInputSchema<Schema extends z.ZodMiniObject> = ReturnType<typeof z.extend<
  Schema,
  { sessionId: typeof ExecutionRunScopeSessionIdSchema }
>>;

// Keep per-id schema correlations without serializing every schema's implementation
// into the inferred factory declaration. Surface-specific inputs remain distinct.
export type ExecutionRunActionSpecs = readonly [
  ExecutionRunActionSpec<'execution.run.start', typeof ExecutionRunStartInputSchema, typeof ExecutionRunStartResponseSchema> & Readonly<{
    surfaceBindings: { plugin: { inputSchema: typeof ExecutionRunStartPluginInputSchema } };
  }>,
  ExecutionRunActionSpec<'execution.run.list', ExecutionRunScopedInputSchema<typeof ExecutionRunListRequestSchema>, typeof ExecutionRunListResponseSchema> & Readonly<{
    surfaceBindings: { voice: { inputSchema: typeof ExecutionRunListVoiceInputSchema; inputHints: { fields: ActionInputFieldHint[] } } };
  }>,
  ExecutionRunActionSpec<'execution.run.get', typeof ExecutionRunGetInputSchema, typeof ExecutionRunGetResponseSchema>,
  ExecutionRunActionSpec<'execution.run.send', typeof DetachedExecutionRunSendInputSchema, typeof ExecutionRunSendResponseSchema>,
  ExecutionRunActionSpec<'execution.run.ensure', typeof ExecutionRunEnsureInputSchema, typeof StrictJsonValueSchema>,
  ExecutionRunActionSpec<'execution.run.ensure_or_start', typeof ExecutionRunEnsureOrStartInputSchema, typeof StrictJsonValueSchema>,
  ExecutionRunActionSpec<'execution.run.stream.start', typeof ExecutionRunStreamStartInputSchema, z.ZodMiniLazy<typeof ExecutionRunTurnStreamStartResponseSchema>>,
  ExecutionRunActionSpec<'execution.run.stream.read', typeof ExecutionRunStreamReadInputSchema, z.ZodMiniLazy<typeof ExecutionRunTurnStreamReadResponseSchema>>,
  ExecutionRunActionSpec<'execution.run.stream.cancel', typeof ExecutionRunStreamCancelInputSchema, z.ZodMiniLazy<typeof ExecutionRunTurnStreamCancelResponseSchema>>,
  ExecutionRunActionSpec<'execution.run.stop', typeof ExecutionRunStopInputSchema, typeof ExecutionRunStopResponseSchema>,
  ExecutionRunActionSpec<'execution.run.cancel_turn', ExecutionRunScopedInputSchema<typeof ExecutionRunCancelTurnRequestSchema>, typeof ExecutionRunCancelTurnResponseSchema>,
  ExecutionRunActionSpec<'execution.run.action', typeof ExecutionRunActionInputSchema, typeof StrictJsonValueSchema>,
  ExecutionRunActionSpec<'execution.run.permission.respond', typeof ExecutionRunPermissionRespondInputSchema, z.ZodMiniObject<{ ok: z.ZodMiniLiteral<true> }, z.core.$strict>>,
  ExecutionRunActionSpec<'execution.run.wait', typeof ExecutionRunWaitInputSchema, typeof ExecutionRunWaitResultSchema> & Readonly<{
    surfaceBindings: { api: { inputSchema: typeof ExecutionRunWaitPublicInputSchema; outputSchema: typeof ExecutionRunWaitResultSchema } };
  }>,
];

function executionRunStartAgentAsk(input: unknown): false | 'egress' {
  return readExecutionRunBackgroundTaskIdV1(readRecord(input)) === undefined ? false : 'egress';
}

function createExecutionRunActionSpecs(): ExecutionRunActionSpecs {
  return Object.freeze([
  {
    id: 'execution.run.start', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    approvalScope: { subjectKinds: ['machine'], machineRuntimeDemand: true },
    approvalPolicy: { agentDefaultForInput: executionRunStartAgentAsk },
    originalExecution: { machineAdmission: 'requester_own_work' },
    requesterAccountContentDemandForInput: (input, context) => {
      const request = readRecord(input);
      return typeof (request.sessionId ?? context.defaultSessionId) === 'string' && request.sessionId !== null
        && (readCrewRunRowSelectorV1('execution.run.start', request) !== undefined
          || request.intent === 'side_question' && readRecord(request.replay).kind === 'side_question.v1');
    },
    approvalPresentation: { teamCredentialSources: selectTeamCredentialSourcesForApproval },
    machineRuntimeDemandForInput: resolveExecutionRunMachineRuntimeDemand,
    title: 'Start execution run',
    description: `Start a new execution run. Resolve dependent model, config, and connected-service options with draftInput.backendTargetKey set to the selected backend option.value; then supply the schema-defined backendTarget object to start. Set waitForCompletion=true to wait for a terminal run result. waitTimeoutSeconds only bounds this observation; it never stops, retries, or starts the run. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_START,
      rpcMethodAliases: [SESSION_RPC_METHODS.SIDE_QUESTION_START_V1],
      voiceClientToolName: 'startExecutionRun',
      mcpToolName: 'execution_run_start',
    },
    sideEffectClass: 'write', changesAccount: startChangesAccount,
    examples: {
      mcp: {
        argsExample: '{"intent":"delegate","backendTarget":{"kind":"backend","backendId":"codex","sourceKind":"built_in"},"instructions":"Summarize recent changes.","permissionMode":"read_only","retentionPolicy":"ephemeral","runClass":"bounded","ioMode":"request_response","waitForCompletion":true,"waitTimeoutSeconds":60}',
      },
      voice: {
        argsExample: '{"intent":"delegate","backendTarget":{"kind":"backend","backendId":"codex","sourceKind":"built_in"},"instructions":"Summarize recent changes.","permissionMode":"read_only","retentionPolicy":"ephemeral","runClass":"bounded","ioMode":"request_response"}',
      },
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
      },
    cli: EXECUTION_RUN_START_CLI_PROJECTION,
    surfaceBindings: {
      plugin: {
        inputSchema: ExecutionRunStartPluginInputSchema,
      },
    },
    inputHints: {
      description: 'Start an execution run with the selected Agent and options.',
      title: 'Start a run',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'intent', title: 'Intent', description: 'Choose the purpose and its accepted retentionPolicy, runClass and ioMode together. Delegate covers ordinary bounded child work; Voice serves ongoing conversations. To review code use review.start instead: it keeps the findings as a Review.', widget: 'select', required: true, options: EXECUTION_RUN_INTENT_OPTIONS },
        { path: 'presetId', title: 'Preset ID', widget: 'text' },
        { path: 'backendTarget', title: 'Backend target (json)', description: 'Required unless supplied by the Preset.', widget: 'textarea' },
        { path: 'crewRowId', title: 'Crew row in the attached Session', widget: 'text' },
        { path: 'instructions', title: 'Instructions', widget: 'textarea' },
        {
          path: 'permissionMode',
          title: 'Permission intent',
          description: EXECUTION_RUN_ACTION_PERMISSION_MODE_DESCRIPTION,
          widget: 'select',
          options: EXECUTION_RUN_ACTION_PERMISSION_INPUTS.map((value) => ({ value, label: value })),
        },
        { path: 'retentionPolicy', title: 'Retention policy', widget: 'text', required: true },
        { path: 'runClass', title: 'Run class', widget: 'text', required: true },
        { path: 'ioMode', title: 'IO mode', widget: 'text', required: true },
        {
          path: 'waitForCompletion',
          title: 'Wait for completion',
          description: 'Return the terminal run disposition under wait instead of returning immediately after start.',
          widget: 'boolean',
        },
        {
          path: 'waitTimeoutSeconds',
          title: 'Wait timeout seconds',
          description: 'Optional observation deadline; requires waitForCompletion=true and never stops the run.',
          widget: 'text',
        },
        { path: 'initialContextMode', title: 'Initial context mode', widget: 'text' },
        {
          path: 'modelId',
          title: 'Model id',
          description: 'Optional explicit model for the run backend. Assign the model option.value string, not the {value,label} choice object or a stamped Session snapshot. Attached omission inherits the applied parent choice; independent starts use defaults. A model named alone stays on the Provider its caller runs on; name another Provider with providerConnectionId beside it, or both in modelSelection {agentTargetKey, providerConnectionId, modelId}.',
          widget: 'text',
          optionsSourceId: 'agents.models.available',
        },
        {
          path: 'configOptions',
          title: 'Config options (e.g. reasoning effort)',
          description: 'Optional scalar overrides keyed by config-option ids, e.g. {"reasoning_effort":"high"}. Supply draftInput.modelId for model-scoped choices. Config-option choices name ids; read agents.config_options.list with modelId for their value choices. These are not stamped Session configuration fields. Merged into sessionConfigOptionOverrides at the boundary; a conflict fails with invalid_parameters.',
          widget: 'json',
          optionsSourceId: 'agents.config_options.available',
        },
        {
          path: 'connectedServices',
          title: 'Connected services (json)',
          description: 'Optional connected-services selection for the run backend. Accepts "native", a per-service string ("<service>:group:<id>", "<service>:<profileId>", "<service>:native"), an array, or the full object. Attached omission inherits the parent choice; independent starts use Account defaults. Enumerate valid selections via the shared session-spawn options source.',
          widget: 'textarea',
          optionsSourceId: 'sessions.spawn.connected_services.available',
        },
        {
          path: 'secretReferenceOverlay',
          title: 'Saved Secret overrides (json)',
          description: 'Optional value-free Saved Secret references for this launch only. Values are resolved by the exact daemon and the selected Profile is not changed.',
          widget: 'json',
        },
      ],
    },
    outputSchema: ExecutionRunStartResponseSchema,
    inputSchema: ExecutionRunStartInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.list', returnsContent: 'none', executionPlacement: 'machine', approval: {result: 'required'},
    title: 'List execution runs',
    description: `List agent execution runs in the selected scope. Saved workflow definitions are read with workflow.definition.list; workflow Run history is read with workflow.run.list. An empty runs result says only that this execution scope has no matching runs. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION} In Voice, omitting sessionId lists the Runs of all Sessions.`,
    safety: 'safe',
    placements: ['run_list', 'command_palette', 'slash_command', 'voice_panel'],
    prompting: { voiceHotPath: true },
    slash: { tokens: ['/h.runs'] },
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_LIST, voiceClientToolName: 'listExecutionRuns', mcpToolName: 'execution_run_list' },
    sideEffectClass: 'read',
    inputHints: {
      description: 'See execution runs in the selected Session or detached scope.',
      title: 'List execution runs',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'backendTarget', title: 'Backend target', widget: 'text' },
        ...EXECUTION_RUN_LIST_FILTER_HINTS,
      ],
    },
    surfaceBindings: { voice: { inputSchema: ExecutionRunListVoiceInputSchema, inputHints: { fields: [
      { path: 'sessionId', title: 'Session id', description: 'One Session. Omit it for the Runs of all Sessions.', widget: 'text' },
      ...EXECUTION_RUN_LIST_FILTER_HINTS,
    ] } } },
    examples: {
      voice: { argsExample: '{"status":"running","limit":10}' },
    },
	    surfaces: {
	      ui: true,
	      voice: true,
	      agent: true,
	      mcp: true,
	      cli: true,
	      rpc: true,
	      },
	    cli: EXECUTION_RUN_LIST_CLI_PROJECTION,
	    outputSchema: ExecutionRunListResponseSchema,
    inputSchema: lazyZodSchema(() => z.extend(ExecutionRunListRequestSchema, {
      sessionId: ExecutionRunScopeSessionIdSchema,
    })),
	  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.get', returnsContent: 'none', executionPlacement: 'machine', approval: {result: 'required'},
    originalExecution: { machineAdmission: 'requester_own_work' },
    title: 'Get execution run',
    description: `Get one execution run from the selected scope. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: ['run_list', 'run_card'],
    prompting: { voiceHotPath: true },
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_GET, voiceClientToolName: 'getExecutionRun', mcpToolName: 'execution_run_get' },
    sideEffectClass: 'read',
    examples: {
      voice: { argsExample: '{"sessionId":null,"runId":"run_123","includeStructured":false}' },
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
      },
    cli: EXECUTION_RUN_GET_CLI_PROJECTION,
    inputHints: {
      description: 'See the current state and details of the selected execution run.',
      title: 'Get a run',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'includeStructured', title: 'Include structured output', widget: 'boolean' },
      ],
    },
    outputSchema: ExecutionRunGetResponseSchema,
    inputSchema: ExecutionRunGetInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.send', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    // Resuming or driving a Run demands its Session's Machine (else the detached Run's Machine).
    machineRuntimeDemandForInput: resolveExecutionRunMachineRuntimeDemand,
    title: 'Send to execution run',
    description: 'Send to a detached Run or continue a promoted Side Question with its Session ID and resume=true. Recover an attached Run in recoverable_with_input with its exact Session and Run IDs, resume=true, and a fresh localInputId. Use session.message.send with a Run recipient for ordinary attached input.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_SEND, mcpToolName: 'execution_run_send' },
    sideEffectClass: 'write', changesAccount: false,
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
      },
    inputHints: {
      description: 'Send input to a detached run or resume a supported Session run with input.',
      title: 'Send to execution run',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'message', title: 'Message', widget: 'textarea', required: true },
        { path: 'resume', title: 'Resume if needed', widget: 'boolean' },
      ],
    },
    outputSchema: ExecutionRunSendResponseSchema,
    inputSchema: DetachedExecutionRunSendInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.ensure', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    // Resuming or driving a Run demands its Session's Machine (else the detached Run's Machine).
    machineRuntimeDemandForInput: resolveExecutionRunMachineRuntimeDemand,
    title: 'Ensure execution run',
    description: `Ensure an existing execution run is active or resumable. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE, mcpToolName: 'execution_run_ensure' },
    sideEffectClass: 'write', changesAccount: false,
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    cli: { acceptsServerId: true, commands: [{ path: ['session', 'run', 'ensure'], visibility: 'canonical' }] },
    inputHints: {
      description: 'Make sure an existing execution run is active or ready to resume.',
      title: 'Ensure a run',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'resume', title: 'Resume if needed', widget: 'boolean' },
      ],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: ExecutionRunEnsureInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.ensure_or_start', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    approvalPolicy: { agentDefaultForInput: input => {
      const { runId, start } = readRecord(input);
      return readNonEmptyString(runId) ? false : executionRunStartAgentAsk(start);
    } },
    approvalPresentation: { teamCredentialSources: selectTeamCredentialSourcesForApproval },
    machineRuntimeDemandForInput: resolveExecutionRunMachineRuntimeDemand,
    title: 'Ensure or start execution run',
    description: `Ensure an existing execution run, or start a new one when no run id is supplied. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE_OR_START,
      rpcMethodAliases: [SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE_OR_START_PROVIDER_SAFE_V1],
    },
    sideEffectClass: 'write', changesAccount: containsStartThatChangesAccount,
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: false,
      cli: false,
      rpc: true,
    },
    inputHints: {
      description: 'Make sure an existing run is ready, or start a new one when no run is selected.',
      title: 'Ensure or start a run',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true },
        { path: 'start', title: 'Start request (json)', widget: 'textarea' },
        { path: 'resume', title: 'Resume if needed', widget: 'boolean' },
      ],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: ExecutionRunEnsureOrStartInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.stream.start', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    machineRuntimeDemandForInput: resolveExecutionRunMachineRuntimeDemand,
    title: 'Start execution run stream',
    description: `Start a bounded streaming turn for an execution run. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_START },
    sideEffectClass: 'write', changesAccount: false,
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: false,
      cli: true,
      rpc: true,
    },
    cli: EXECUTION_RUN_STREAM_START_CLI_PROJECTION,
    inputHints: {
      description: 'Start a streaming turn for the selected execution run.',
      title: 'Start a run stream',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'message', title: 'Message', widget: 'textarea', required: true },
        { path: 'displayMessage', title: 'Display message', widget: 'textarea' },
        { path: 'resume', title: 'Resume if needed', widget: 'boolean' },
      ],
    },
    outputSchema: lazyZodSchema(() => z.lazy(() => ExecutionRunTurnStreamStartResponseSchema)),
    inputSchema: ExecutionRunStreamStartInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.stream.read', returnsContent: 'none', executionPlacement: 'machine', approval: {result: 'required'},
    originalExecution: { machineAdmission: 'requester_own_work' },
    title: 'Read execution run stream',
    description: `Read bounded deltas from an execution-run stream cursor. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_READ },
    sideEffectClass: 'read',
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: false,
      cli: true,
      rpc: true,
    },
    cli: EXECUTION_RUN_STREAM_READ_CLI_PROJECTION,
    inputHints: {
      description: 'Read new output from the selected run’s stream.',
      title: 'Read a run stream',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'streamId', title: 'Stream id', widget: 'text', required: true },
        { path: 'cursor', title: 'Cursor', widget: 'text' },
        { path: 'maxEvents', title: 'Max events', widget: 'text' },
      ],
    },
    outputSchema: lazyZodSchema(() => z.lazy(() => ExecutionRunTurnStreamReadResponseSchema)),
    inputSchema: ExecutionRunStreamReadInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.stream.cancel', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    originalExecution: { machineAdmission: 'requester_own_work' },
    title: 'Cancel execution run stream',
    description: `Cancel a bounded streaming turn for an execution run. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_CANCEL },
    sideEffectClass: 'write', changesAccount: false,
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: false,
      cli: true,
      rpc: true,
    },
    cli: EXECUTION_RUN_STREAM_CANCEL_CLI_PROJECTION,
    inputHints: {
      description: 'Cancel the run’s current streaming turn.',
      title: 'Cancel a run stream',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'streamId', title: 'Stream id', widget: 'text', required: true },
      ],
    },
    outputSchema: lazyZodSchema(() => z.lazy(() => ExecutionRunTurnStreamCancelResponseSchema)),
    inputSchema: ExecutionRunStreamCancelInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.stop', executionPlacement: 'machine', agentMachineReach: 'outside', allowsUnreadSettings: true, approval: {result: 'optional',flow: 'deferred'},
    originalExecution: { machineAdmission: 'requester_own_work' },
    requesterAccountContentDemandForInput: input => {
      const stop = ExecutionRunStopInputSchema.safeParse(input);
      if (!stop.success || stop.data.sessionId === null) return false;
      return stop.data.sideQuestion === true ? true : 'own-account';
    },
    title: 'Stop execution run',
    description: `Stop one execution run in the selected scope. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: ['run_card', 'run_list'],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_STOP, rpcMethodAliases: [SESSION_RPC_METHODS.SIDE_QUESTION_STOP_V1], voiceClientToolName: 'stopExecutionRun', mcpToolName: 'execution_run_stop' },
    sideEffectClass: 'write', changesAccount: false,
    examples: {
      voice: { argsExample: '{"sessionId":"{{sessionId}}","runId":"run_123"}' },
    },
	    surfaces: {
	      ui: true,
	      voice: true,
	      agent: true,
	      mcp: true,
	      cli: true,
	      rpc: true,
	      },
	    cli: EXECUTION_RUN_STOP_CLI_PROJECTION,
	    inputHints: {
	      description: 'Stop the selected execution run.',
	      title: 'Stop a run',
	      fields: [
          EXECUTION_RUN_SESSION_SCOPE_HINT,
          { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        ],
	    },
	    outputSchema: ExecutionRunStopResponseSchema,
	    inputSchema: ExecutionRunStopInputSchema,
	  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.cancel_turn', executionPlacement: 'machine', agentMachineReach: 'outside', allowsUnreadSettings: true, approval: {result: 'optional',flow: 'deferred'},
    originalExecution: { machineAdmission: 'requester_own_work' },
    titleKey: "runPage.menu.cancelResponse",
    title: 'Cancel this response',
    description: `Cancel the addressed active response without stopping its execution run. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: ['run_card'],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_CANCEL_TURN_V1, mcpToolName: 'execution_run_cancel_turn' },
    sideEffectClass: 'write', changesAccount: false,
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    inputHints: {
      description: 'Cancel the run’s current response and leave the run available.',
      title: 'Cancel this response',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'occurrenceId', title: 'Occurrence id', widget: 'text', required: true },
        { path: 'turnId', title: 'Turn id', widget: 'text', required: true },
      ],
    },
    outputSchema: ExecutionRunCancelTurnResponseSchema,
    inputSchema: lazyZodSchema(() => z.extend(ExecutionRunCancelTurnRequestSchema, { sessionId: ExecutionRunScopeSessionIdSchema })),
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.action', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    // Resuming or driving a Run demands its Session's Machine (else the detached Run's Machine).
    machineRuntimeDemandForInput: resolveExecutionRunMachineRuntimeDemand,
    // Home still admits the attached Session effect. Generic Run controls use its owner-only route.
    originalExecution: { machineAdmission: 'requester_own_work' },
    requesterAccountContentDemandForInput: input => {
      const action = ExecutionRunActionInputSchema.safeParse(input);
      if (!action.success) return false;
      if (action.data.sessionId === null) return isReviewRunStartActionIdV1(action.data.actionId);
      if (action.data.actionId === SIDE_QUESTION_PROMOTE_ACTION_ID) return true;
      return action.data.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1 ? 'own-account' : false;
    },
    title: 'Apply execution run action',
    description: `Apply an action to one execution run in the selected scope. ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: ['run_card'],
    bindings: { rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_ACTION, rpcMethodAliases: [SESSION_RPC_METHODS.SIDE_QUESTION_PROMOTE_V1], voiceClientToolName: 'actionExecutionRun', mcpToolName: 'execution_run_action' },
    sideEffectClass: 'write', changesAccount: false,
    examples: {
      voice: { argsExample: '{"sessionId":"{{sessionId}}","runId":"run_123","actionId":"voice_agent.commit","input":{"maxChars":1200}}' },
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
      description: 'Apply the selected operation to an existing execution run.',
      title: 'Run action',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'actionId', title: 'Action id', widget: 'text', required: true },
        { path: 'input', title: 'Input (JSON)', widget: 'textarea' },
      ],
    },
    outputSchema: StrictJsonValueSchema,
    inputSchema: ExecutionRunActionInputSchema,
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.permission.respond', executionPlacement: 'machine', approval: {result: 'optional',flow: 'deferred'},
    title: 'Answer detached run request',
    description: 'Approve or deny a permission request, or answer a structured question, on an exact detached execution run. Agent and MCP requests follow the user’s Action approval policy. The Run must belong to the requester’s Account.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND },
    sideEffectClass: 'write', changesAccount: false,
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    inputHints: { title: 'Answer a detached run request', fields: [
      { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
      { path: 'requestId', title: 'Request id', widget: 'text', required: true },
      { path: 'approved', title: 'Approve permission', widget: 'boolean' },
      { path: 'answers', title: 'Question answers (JSON)', widget: 'textarea' },
      { path: 'nativeChoice', title: 'Offered native choice (JSON)', widget: 'json' },
    ] },
    inputSchema: ExecutionRunPermissionRespondInputSchema,
    outputSchema: lazyZodSchema(() => z.strictObject({ ok: z.literal(true) })),
  } satisfies PreNormalizedActionSpec,
  {
    id: 'execution.run.wait', returnsContent: 'none', executionPlacement: 'machine', approval: {result: 'required'},
    originalExecution: { machineAdmission: 'requester_own_work' },
    title: 'Wait for execution run',
    description: `Observe an execution run until terminal by default, or select approval or question attention, either condition, or a changed snapshot. Pass timeoutSeconds to bound the observation; omit it for no Happier-side deadline. ${EXECUTION_RUN_WAIT_OBSERVATION_DESCRIPTION} ${EXECUTION_RUN_SESSION_SCOPE_DESCRIPTION}`,
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: SESSION_RPC_METHODS.EXECUTION_RUN_WAIT,
      mcpToolName: 'execution_run_wait',
    },
    sideEffectClass: 'read',
    examples: {
      mcp: { argsExample: '{"sessionId":null,"runId":"run_123"}' },
    },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    cli: EXECUTION_RUN_WAIT_CLI_PROJECTION,
    inputHints: {
      description: 'Wait for an execution run to finish, need attention or change state.',
      title: 'Wait for a run',
      fields: [
        EXECUTION_RUN_SESSION_SCOPE_HINT,
        { path: 'runId', title: 'Run id', widget: 'select', optionsSourceId: EXECUTION_RUN_ID_INPUT_OPTIONS_SOURCE_ID, allowCustomValue: true, required: true },
        { path: 'timeoutSeconds', title: 'Timeout seconds (optional)', widget: 'text' },
      ],
    },
    outputSchema: ExecutionRunWaitResultSchema,
    outputFailures: [{ discriminant: 'ok', value: false, codeField: 'code' }],
    inputSchema: ExecutionRunWaitInputSchema,
    surfaceBindings: {
      api: {
        inputSchema: ExecutionRunWaitPublicInputSchema,
        outputSchema: ExecutionRunWaitResultSchema,
      },
    } satisfies ActionSpecSurfaceBindings,
  } satisfies PreNormalizedActionSpec,
] as const);
}

export const EXECUTION_RUN_ACTION_SPECS: ExecutionRunActionSpecs = lazyActionSpecArray(createExecutionRunActionSpecs);

