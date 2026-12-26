import { carryActionFailureDiagnostic, readActionOutputDiagnostic, type ActionOutputDiagnostic } from '../../actions/executor/actionFailureDiagnostic.js';
import { computeActionInputApprovalDigestV1 } from '../../actions/decisionAuthority.js';
import { ACTION_INVOKE_ACTION_ID_V1 } from '../../actions/actionIds.js';
import type { PluginSourceCustodyV1 } from '../runtime/sourceCustody.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { evaluateInputPredicate } from '../../inputs/inputPredicates.js';
import { pluginActionDeclarationIsReadOnlyForInput } from './readOnly.js';
export { pluginActionDeclarationAlwaysNeedsAccountOwner, pluginActionDeclarationChangesAccountForInput, pluginActionDeclarationIsReadOnlyForInput,
  pluginActionDeclarationReadsAccountContentForInput } from './readOnly.js';
import { AgentRuntimeJsonValueV1Schema } from '../../runtime/agentSessionV1.js';
import { createCanonicalJsonSigningInput } from '../../crypto/canonicalJson.js';
import { computeCanonicalDomainSeparatedHexDigest } from '../../crypto/canonicalDigest.js';
import { readHostReviewedChildOperationV1, isHostAdmittedReviewedChildPolicyV1 } from '../../actions/executor/deploymentRoleChild.js';
import type { ActionExecutorContext } from '../../actions/executor/types.js';
import type { ActionEnvironmentApprovalScopeAdmissionV1 } from '../../actions/actionApprovalPolicy.js';
import type { CurrentIntentMismatchV1 } from '../../actions/executor/approvalReview.js';
import type { JsonValue as StrictJsonValue } from '../../json/strictJsonValue.js';
import { z } from '../../zodRuntimePolicy.js';
import {
  isPluginError,
  isPluginErrorData,
  PLUGIN_ACTION_CURRENT_INTENT_REJECTED_CODE,
} from '../errors.js';
export { PLUGIN_ACTION_CURRENT_INTENT_REJECTED_CODE };
import { parseActionExecuteFailure, projectActionFailureCauseV1 } from '../../actions/actionExecutionResult.js';
import type {
  PluginContributionIdentityV1,
} from '../contributionIdentity.js';
import { formatQualifiedPluginActionId } from './qualifiedActionId.js';
export { formatQualifiedPluginActionId, parseQualifiedPluginActionId, type QualifiedPluginActionId } from './qualifiedActionId.js';
import {
  compilePluginJsonSchema,
  isValidPluginJsonSchemaValue,
  rehydrateCanonicalProtocolComposableSchema,
} from './jsonSchemaValidation.js';
import {
  evaluatePluginActionPolicy,
  type PluginActionPolicyInput,
} from './policy.js';
import type {
  PluginActionConfirmationV2,
  PluginActionConfirmationWhenV2,
  PluginActionDangerLevelV2,
  PluginActionContributionV2,
} from './v2.js';
import type { ActionRequiredAuthority } from '../../actions/metadata.js';
import { projectActionInputJsonSchemaIssues } from '../../actions/executor/actionInputValidation.js';

const PLUGIN_ACTION_FAILURE_FALLBACK_CODE = 'plugin_action_execution_failed';
const PLUGIN_ACTION_FAILURE_FALLBACK_MESSAGE = 'Plugin operation failed';

/**
 * Stable, non-secret Action failure projection shared by every realm that
 * reconstructs a plugin handler error. Hosts apply credential and local-path
 * redaction before calling this message projector; that privacy work remains
 * host-owned rather than becoming an SDK behavior.
 */
export function projectPluginActionFailureCode(value: unknown): string {
  return typeof value === 'string'
    && /^[a-z][a-z0-9_.:-]{0,119}$/iu.test(value)
    ? value
    : PLUGIN_ACTION_FAILURE_FALLBACK_CODE;
}

export function projectPluginActionFailureMessage(
  value: unknown,
): string {
  try {
    if (typeof value !== 'string') return PLUGIN_ACTION_FAILURE_FALLBACK_MESSAGE;
    const trimmed = value.trim();
    if (!trimmed) return PLUGIN_ACTION_FAILURE_FALLBACK_MESSAGE;
    return trimmed;
  } catch {
    return PLUGIN_ACTION_FAILURE_FALLBACK_MESSAGE;
  }
}

export type PluginActionInvocationResult = Readonly<
  | { status: 'executed'; value: StrictJsonValue }
  | {
    status: 'unavailable';
    code: string;
    message: string;
    /** Present only when canonical admission proves the handler did not begin. */
    actionHandlerInvocation?: 'notStarted';
    data?: StrictJsonValue;
  }
  | {
    status: 'invalid';
    code: string;
    message: string;
    /** Exact bounded issues from the executable Protocol parser, when present. */
    issues?: readonly PluginActionInputParserIssue[];
  }
  | {
    status: 'failed';
    code: string;
    message: string;
    /** Present only for a proven canonical PluginError. */
    retryable?: boolean;
    /**
     * The target's own published PluginError contract payload. Plugins are
     * trusted code, so an author's structured failure detail reaches the
     * caller instead of being reduced to a bare code. It is absent when the
     * payload is not JSON-safe.
     */
    data?: StrictJsonValue;
    /** Canonical host admission may refuse before entering the handler. */
    actionHandlerInvocation?: 'notStarted';
  }
>;

export type PluginActionInputParserIssue = Readonly<{
  path: readonly (string | number)[];
  code: string;
  message: string;
  expected?: string;
  acceptedValues?: readonly (string | number | boolean | null)[];
}>;

export type PluginActionInputParserResult = Readonly<
  | { success: true; data: unknown }
  | { success: false; issues: readonly PluginActionInputParserIssue[] }
>;

/** Exact-occurrenceId executable semantics captured from a composable Action declaration. */
export type PluginActionInputParser = (
  input: StrictJsonValue,
) => PluginActionInputParserResult;
export type PluginActionResultParser = PluginActionInputParser;

export { PLUGIN_ACTION_OUTCOME_UNKNOWN_CODE } from '../../actions/actionExecutionResult.js';

export type PluginActionInvocationHandlerInput = Readonly<{
  input: StrictJsonValue;
  qualifiedId: string;
  signal: AbortSignal;
  /** Host-private effect fact from the declaration and normalized invocation input. */
  isReadOnly: boolean;
}>;

/**
 * A host-side admission denial after canonical input-schema validation. This
 * is intentionally an outcome rather than an exception so pre-handler
 * currentness checks cannot be misclassified as a handler failure.
 */
type PluginActionInvocationPreDispatchResult = Readonly<{
  status: 'unavailable' | 'invalid';
  code: string;
  message: string;
  data?: StrictJsonValue;
}>;

const invalidInput = Object.freeze({
  status: 'invalid' as const,
  code: 'plugin_action_input_schema_invalid',
  message: 'Plugin action input does not match its manifest inputSchema',
});

function invalidInputFromParserIssues(
  issues: readonly PluginActionInputParserIssue[],
): Extract<PluginActionInvocationResult, { status: 'invalid' }> {
  const capturedIssues = Object.freeze(issues.map((issue) => Object.freeze({
    path: Object.freeze([...issue.path]),
    code: issue.code,
    message: issue.message,
    ...(issue.expected === undefined ? {} : { expected: issue.expected }),
    ...(issue.acceptedValues === undefined ? {} : { acceptedValues: Object.freeze([...issue.acceptedValues]) }),
  })));
  return Object.freeze({
    status: 'invalid' as const,
    code: 'plugin_action_input_schema_invalid',
    message: capturedIssues[0]?.message ?? invalidInput.message,
    issues: capturedIssues,
  });
}

const inputSchemaProjectionMismatch = Object.freeze({
  status: 'failed' as const,
  code: 'plugin_action_schema_projection_mismatch',
  message: 'Plugin action executable input semantics disagree with the manifest inputSchema',
});

const resultSchemaProjectionMismatch = Object.freeze({
  status: 'failed' as const,
  code: 'plugin_action_schema_projection_mismatch',
  message: 'Plugin action executable result semantics disagree with the manifest resultSchema',
});

function invalidResult(message: string): PluginActionInvocationResult {
  return Object.freeze({
    status: 'invalid',
    code: 'plugin_action_result_schema_invalid',
    message,
  });
}

function rehydrateActionParser(schema: object | undefined): PluginActionInputParser | undefined {
  if (!schema) return undefined;
  const rehydrated = rehydrateCanonicalProtocolComposableSchema(schema);
  if (!rehydrated) return undefined;
  return (input) => {
    const parsed = rehydrated.safeParse(input);
    return parsed.success
      ? Object.freeze({ success: true as const, data: parsed.data })
      : Object.freeze({ success: false as const, issues: parsed.error.issues });
  };
}

function unavailable(code: string, message: string): PluginActionInvocationResult {
  return Object.freeze({ status: 'unavailable', code, message });
}

function unavailableBeforeHandler(code: string, message: string, data?: StrictJsonValue): Extract<PluginActionInvocationResult, { status: 'unavailable' }> {
  return Object.freeze({
    status: 'unavailable',
    code,
    message,
    actionHandlerInvocation: 'notStarted',
    ...(data === undefined ? {} : { data }),
  });
}

function readPreDispatchResult(
  value: unknown,
): PluginActionInvocationPreDispatchResult | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Readonly<Record<string, unknown>>;
  if (
    (record.status !== 'unavailable' && record.status !== 'invalid')
    || typeof record.code !== 'string'
    || typeof record.message !== 'string'
  ) return null;
  const data = AgentRuntimeJsonValueV1Schema.safeParse(record.data);
  return Object.freeze({
    status: record.status,
    code: record.code,
    message: record.message,
    ...(data.success ? { data: data.data } : {}),
  });
}

function compileSchema(schema: object | undefined): ReturnType<typeof compilePluginJsonSchema> | null {
  if (schema === undefined) return null;
  return compilePluginJsonSchema(schema);
}

function validates(validator: ReturnType<typeof compilePluginJsonSchema> | null, value: StrictJsonValue): boolean {
  if (!validator) return true;
  return isValidPluginJsonSchemaValue(validator, value);
}

type PluginActionAbortSource = 'caller' | 'occurrenceId';

function linkAbortSignals(occurrenceSignal: AbortSignal, callerSignal?: AbortSignal): Readonly<{
  signal: AbortSignal;
  abortSource(): PluginActionAbortSource | null;
  dispose(): void;
}> {
  const controller = new AbortController();
  const sources: readonly Readonly<{ source: PluginActionAbortSource; signal: AbortSignal }>[] = [
    { source: 'occurrenceId', signal: occurrenceSignal },
    ...(callerSignal ? [{ source: 'caller' as const, signal: callerSignal }] : []),
  ];
  let firstAbortSource: PluginActionAbortSource | null = null;
  const abort = (source: Readonly<{ source: PluginActionAbortSource; signal: AbortSignal }>) => {
    if (!controller.signal.aborted) {
      firstAbortSource = source.source;
      controller.abort(source.signal.reason);
    }
  };
  const listeners = sources.map((source) => {
    const listener = () => abort(source);
    if (source.signal.aborted) abort(source);
    else source.signal.addEventListener('abort', listener, { once: true });
    return { source, listener };
  });
  return Object.freeze({
    signal: controller.signal,
    abortSource() {
      return firstAbortSource;
    },
    dispose() {
      for (const { source, listener } of listeners) {
        source.signal.removeEventListener('abort', listener);
      }
    },
  });
}

type PluginActionHandlerSettlement =
  | Readonly<{ kind: 'fulfilled'; value: unknown }>
  | Readonly<{ kind: 'rejected'; error: unknown }>
  | Readonly<{ kind: 'aborted' }>;

const abortedPluginActionHandlerSettlement = Object.freeze({ kind: 'aborted' as const });

function isThenable(value: unknown): value is PromiseLike<unknown> {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false;
  return typeof Reflect.get(value, 'then') === 'function';
}

function awaitPluginActionHandlerSettlementOrAbort(
  signal: AbortSignal,
  invoke: () => unknown | Promise<unknown>,
  retainHandlerResultAfterCancellation?: () => boolean,
): Promise<PluginActionHandlerSettlement> {
  return new Promise<PluginActionHandlerSettlement>((resolve) => {
    let settled = false;
    let enteringHandler = false;
    let abortedDuringHandlerEntry = false;
    let resolveAbort: (() => void) | undefined;
    const abortSettlement = new Promise<typeof abortedPluginActionHandlerSettlement>((resolveAbortSettlement) => {
      resolveAbort = () => resolveAbortSettlement(abortedPluginActionHandlerSettlement);
    });
    function settle(settlement: PluginActionHandlerSettlement): void {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(settlement);
    }
    function onAbort(): void {
      // Cancellation still reaches IO, but cannot retract a started mutation.
      // Its handler owns the exact native success, failure or unknown outcome.
      if (retainHandlerResultAfterCancellation?.()) return;
      if (enteringHandler) {
        abortedDuringHandlerEntry = true;
        return;
      }
      resolveAbort?.();
    }

    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) {
      settle(abortedPluginActionHandlerSettlement);
      return;
    }

    let value: unknown;
    try {
      enteringHandler = true;
      value = invoke();
    } catch (error) {
      settle(abortedDuringHandlerEntry
        ? abortedPluginActionHandlerSettlement
        : Object.freeze({ kind: 'rejected', error }));
      return;
    } finally {
      enteringHandler = false;
    }

    try {
      if (!isThenable(value)) {
        settle(abortedDuringHandlerEntry
          ? abortedPluginActionHandlerSettlement
          : Object.freeze({ kind: 'fulfilled', value }));
        return;
      }
      const handlerSettlement = Promise.resolve(value);
      if (abortedDuringHandlerEntry) {
        void handlerSettlement.then(
          () => undefined,
          () => undefined,
        );
        settle(abortedPluginActionHandlerSettlement);
        return;
      }
      // Both reactions are installed before invocation returns, so Promise
      // reaction order decides post-entry settlement without a timer.
      void Promise.race([handlerSettlement, abortSettlement]).then(
        (outcome) => settle(outcome === abortedPluginActionHandlerSettlement
          ? abortedPluginActionHandlerSettlement
          : Object.freeze({ kind: 'fulfilled', value: outcome })),
        (error) => settle(Object.freeze({ kind: 'rejected', error })),
      );
    } catch (error) {
      settle(abortedDuringHandlerEntry
        ? abortedPluginActionHandlerSettlement
        : Object.freeze({ kind: 'rejected', error }));
    }
  });
}

/**
 * Only a proven canonical PluginError may publish an author-chosen failure
 * code, `retryable` signal and contract payload. Plugins are trusted code, so
 * the author's own structured detail is the failure a caller receives rather
 * than a bare taxonomy code.
 *
 * `data` is the SDK-published contract representation, so it is the one thing
 * projected: `cause` is an Error rather than contract data and never becomes a
 * JSON payload. The payload passes the same JSON-safety admission as every
 * Action input and result; invalid JSON data is omitted without suppressing
 * the proven failure code.
 */
export function readPluginActionError(error: unknown): Readonly<{
  code: string;
  message: string;
  retryable: boolean;
  data?: StrictJsonValue;
}> | null {
  if (!isPluginError(error)) {
    const publicFailure = parseActionExecuteFailure(error);
    const diagnostic = readActionOutputDiagnostic(error);
    const failureCause = publicFailure?.failureCause ?? diagnostic?.failureCause;
    if (!failureCause) return null;
    return Object.freeze(carryActionFailureDiagnostic({ code: publicFailure?.errorCode ?? PLUGIN_ACTION_FAILURE_FALLBACK_CODE,
      message: projectPluginActionFailureMessage(publicFailure?.error ?? diagnostic?.exception?.message),
      retryable: false, data: { failureCause: { ...failureCause } } }, error));
  }
  const data = AgentRuntimeJsonValueV1Schema.safeParse(error.data);
  const failure = Object.freeze({
    code: projectPluginActionFailureCode(error.code),
    message: projectPluginActionFailureMessage(error.message),
  });
  return Object.freeze(carryActionFailureDiagnostic({
    code: failure.code,
    message: failure.message,
    retryable: error.retryable,
    ...(data.success ? { data: data.data } : {}),
  }, error));
}

/** Read the dispatch owner's proof from the matching public failure envelope. */
export function readPluginActionFailureHandlerInvocation(failure: Readonly<{
  code: string; message: string; data?: unknown;
}>): 'notStarted' | undefined {
  const data = failure.data;
  return isPluginErrorData(data) && data.code === failure.code && (data.message ?? data.code) === failure.message
    && 'actionHandlerInvocation' in data && data.actionHandlerInvocation === 'notStarted'
    ? 'notStarted' : undefined;
}

export { readPluginActionFailureAuthorPayload, type PluginActionFailureAuthorPayloadV1 } from './failureAuthorPayload.js';

const PluginActionPresentUserAuthorizationScopeSchema = lazyZodSchema(() => z.strictObject({
  accountId: z.optional(z.string()),
  projectId: z.optional(z.string()),
  workspaceId: z.optional(z.string()),
  machineId: z.optional(z.string()),
  actorId: z.optional(z.string()),
}));

const PluginActionPresentUserAuthorizationRequirementSchema = lazyZodSchema(() => z.strictObject({
  id: z.string(),
  required: z.boolean(),
  status: z.enum(['available', 'denied', 'unavailable', 'notApplicable']),
  code: z.optional(z.string()),
}));

/**
 * The one wire-safe form of the canonical final-policy facts used by Action
 * admission. It deliberately excludes availability and confirmation because
 * those remain Action-present-user gate inputs rather than authorization facts.
 */
export const PluginActionPresentUserAuthorizationFactsSchema = lazyZodSchema(() => z.strictObject({
  generation: z.strictObject({
    targetGeneration: z.string(),
    desiredGeneration: z.nullable(z.string()),
    appliedGeneration: z.nullable(z.string()),
    targetGenerationMode: z.optional(z.enum(['current', 'retained'])),
  }),
  resourceSelections: z.array(z.strictObject({
    id: z.string(),
    required: z.boolean(),
    requestedResourceId: z.optional(z.string()),
    selectedResourceId: z.optional(z.string()),
  })),
  scopedGrants: z.array(z.strictObject({
    id: z.string(),
    required: z.boolean(),
    status: z.enum(['active', 'missing', 'revoked']),
    requiredScope: PluginActionPresentUserAuthorizationScopeSchema,
    grantedScope: z.optional(PluginActionPresentUserAuthorizationScopeSchema),
  })),
  serviceAvailability: z.array(PluginActionPresentUserAuthorizationRequirementSchema),
  operatingSystemAuthorization: z.array(PluginActionPresentUserAuthorizationRequirementSchema),
}));

export type PluginActionPresentUserAuthorizationFacts = Readonly<
  Omit<PluginActionPolicyInput, 'availability' | 'confirmation' | 'generation'>
  & { generation: Readonly<z.infer<typeof PluginActionPresentUserAuthorizationFactsSchema>['generation']> }
>;

/**
 * Normalized Action facts that participate in one present-user admission.
 * The caller resolves these from its own realm, but the shared gate owns their
 * surface/scope/policy decision and the resulting current-intent fingerprint.
 */
export type PluginActionPresentUserGatePolicy = Readonly<{
  qualifiedId: string;
  occurrenceId: string;
  personOnly?: true;
  dangerLevel: PluginActionDangerLevelV2;
  scopes: readonly string[];
  surfaces: readonly string[];
  confirmation?: PluginActionConfirmationV2;
  /** Conditional default only; explicit user policy and host authority remain separate. */
  confirmationWhen?: PluginActionConfirmationWhenV2;
  /**
   * Host-stamped Action-settings policy. This is deliberately distinct from
   * plugin-declared confirmation: a plugin cannot manufacture user consent by
   * supplying it as Action input or manifest presentation.
   * False is an effective waiver; absence retains the manifest default.
   */
  approvalRequiredByActionSettings?: boolean;
  availability?: PluginActionPolicyInput['availability'];
  authorization: PluginActionPresentUserAuthorizationFacts;
  /** Scope admitted by the host before presenting consent. */
  environmentApprovalScope?: ActionEnvironmentApprovalScopeAdmissionV1['scope'];
}>;

export type PluginActionPresentUserGateResolved<TAction> = Readonly<{
  status: 'resolved';
  action: TAction;
  policy: PluginActionPresentUserGatePolicy;
  /** A realm may retire a selection while consent is on screen. */
  isCurrent?: () => boolean;
}>;

export type PluginActionPresentUserGateResolution<TAction> =
  | PluginActionPresentUserGateResolved<TAction>
  | Readonly<{ status: 'unavailable'; code: string; message?: string }>
  | Extract<PluginActionInvocationResult, { status: 'failed' }>;

export type PluginActionCurrentIntentRequest<TAction> = Readonly<{
  action: TAction;
  /** Input reviewed for this invocation; execution admission remains host-owned. */
  input: unknown;
  fingerprint: string;
  /** Declared Action capability surface. */
  surface: string;
  /** Actual invoking host surface that the approval binds. */
  invocationSurface: string;
  /** The present-user owner already admitted these exact child operands. */
  reviewedChild?: true;
  signal?: AbortSignal;
}>;

export type PluginActionCurrentIntentResult = Readonly<
  | { status: 'approved'; fingerprint: string; artifactId?: string }
  | { status: 'deferred'; artifactId: string }
  | { status: 'rejected' | 'unavailable'; code: string; mismatch?: CurrentIntentMismatchV1;
      data?: Readonly<{ details: Readonly<Record<string, StrictJsonValue>> }> }
>;

export type PluginActionPresentUserGateResult<TAction> = Readonly<
  /** reviewedChild: a host-reviewed parent admitted these exact operands; automatic checks may still run. */
  | { status: 'admitted'; action: TAction; artifactId?: string; reviewedChild?: true }
  | { status: 'deferred'; artifactId: string }
  | { status: 'unavailable'; code: string; message: string; data?: StrictJsonValue }
  | Extract<PluginActionInvocationResult, { status: 'failed' }>
>;

function presentUserUnavailable(code: string, message = code, mismatch?: CurrentIntentMismatchV1,
  details?: Readonly<Record<string, StrictJsonValue>>): PluginActionPresentUserGateResult<never> {
  return Object.freeze({ status: 'unavailable', code, message,
    ...(mismatch === undefined && details === undefined ? {} : { data: { details: {
      ...details, ...(mismatch === undefined ? {} : { currentIntentMismatch: { field: mismatch.field } }),
    } } }) });
}

function presentUserFailed(code: string, message: string, data?: StrictJsonValue): PluginActionPresentUserGateResult<never> {
  return Object.freeze({ status: 'failed', code, message, ...(data === undefined ? {} : { data }) });
}

function presentUserDeferred(artifactId: string): PluginActionPresentUserGateResult<never> {
  return Object.freeze({ status: 'deferred', artifactId });
}

/**
 * Whether one invocation needs a live present-user decision. This is the one
 * requirement rule: the gate applies it at admission, and a present-user host
 * (the UI dispatcher) applies it to decide whether to confirm locally before
 * sending a daemon Action.
 */
export function pluginActionRequiresPresentUserIntent(
  policy: Pick<PluginActionPresentUserGatePolicy, 'dangerLevel' | 'confirmation' | 'confirmationWhen' | 'approvalRequiredByActionSettings'>,
  invocationSurface: string,
  input?: unknown,
  invocationAuthority?: ActionRequiredAuthority,
): boolean {
  // A host-stamped Ask-first setting is explicit user policy and must not be
  // bypassed merely because the caller is a Plugin. If no current-intent
  // requester is available, the gate fails closed rather than executing.
  if (typeof policy.approvalRequiredByActionSettings === 'boolean') {
    return policy.approvalRequiredByActionSettings;
  }
  return invocationSurface !== 'plugin'
    && invocationSurface !== 'background'
    && pluginActionDeclarationRequiresConfirmationForInput(policy, invocationSurface, input, invocationAuthority);
}

function readPluginActionConfirmationPredicate(
  policy: Pick<PluginActionPresentUserGatePolicy, 'confirmationWhen'>,
  invocationSurface: string,
  invocationAuthority?: ActionRequiredAuthority,
) {
  const condition = policy.confirmationWhen;
  return condition && 'presentUserUi' in condition
    ? invocationSurface === 'cli' && condition.cli !== undefined ? condition.cli
      : invocationSurface === 'ui' && invocationAuthority === 'present_user' ? condition.presentUserUi : condition.default
    : condition;
}

/** Catalogs cannot collapse an input-dependent inherited policy into a saved boolean. */
export function pluginActionConfirmationDependsOnInput(
  policy: Pick<PluginActionPresentUserGatePolicy, 'confirmationWhen'>,
  invocationSurface: string,
  invocationAuthority?: ActionRequiredAuthority,
): boolean {
  return typeof readPluginActionConfirmationPredicate(policy, invocationSurface, invocationAuthority) === 'object';
}

/** Declaration/input semantics, independent of the invoking realm's prompt exemption. */
export function pluginActionDeclarationRequiresConfirmationForInput(
  policy: Pick<PluginActionPresentUserGatePolicy, 'dangerLevel' | 'confirmation' | 'confirmationWhen'>,
  invocationSurface: string,
  input?: unknown,
  invocationAuthority?: ActionRequiredAuthority,
): boolean {
  const condition = policy.confirmationWhen;
  if (condition !== undefined) {
    // CLI defaults do not confer human authority. Only the UI exemption needs
    // present-user authority; all other requesters retain the declared default.
    const predicate = readPluginActionConfirmationPredicate(policy, invocationSurface, invocationAuthority);
    // Catalog reads cannot evaluate input predicates. Scoped boolean defaults
    // need no input; execution predicates see the parsed handler input only.
    if (predicate === false || (typeof predicate === 'object' && input !== undefined
      && !evaluateInputPredicate(predicate, input))) return false;
  }

  // CLI local edits default to Direct; an applicable declaration or saved Ask
  // still requires review. Other surfaces retain their existing defaults.
  if (invocationSurface === 'cli' && policy.dangerLevel === 'writesLocal'
    && (condition === undefined || ('presentUserUi' in condition
      && condition.cli === undefined && condition.default === undefined))) {
    return false;
  }

  return policy.dangerLevel !== 'safe' || policy.confirmation !== undefined;
}

/** Scopes are supported invocation contexts; a global Action needs no Session. */
export function pluginActionRequiresSessionContext(scopes: readonly string[]): boolean {
  return scopes.includes('session') && !scopes.includes('global');
}

/** Why this caller can't run the Action at all, before anybody is asked. */
export function readPluginActionCallerRefusal(
  policy: Pick<PluginActionPresentUserGatePolicy, 'personOnly' | 'surfaces'>,
  caller: Readonly<{ surface: string; invocationAuthority?: ActionRequiredAuthority }>,
): 'present_user_required' | 'plugin_action_surface_unavailable' | null {
  // The host ingress already admitted this authority. Never reconstruct person
  // presence from the replay's transport surface or partial caller context.
  if (policy.personOnly && caller.invocationAuthority !== 'present_user') return 'present_user_required';
  return policy.surfaces.includes(caller.surface) ? null : 'plugin_action_surface_unavailable';
}

function evaluatePresentUserPolicy(
  policy: PluginActionPresentUserGatePolicy,
  args: Readonly<{ surface: string; invocationSurface: string; invocationAuthority?: ActionRequiredAuthority; sessionId?: string; input?: unknown }>,
): Readonly<{ outcome: 'visible' | 'disabled' | 'denied' | 'unavailable'; code: string; requiresCurrentIntent: boolean }> {
  const requiresCurrentIntent = pluginActionRequiresPresentUserIntent(policy, args.invocationSurface, args.input, args.invocationAuthority);
  const refusal = readPluginActionCallerRefusal(policy, args);
  if (refusal) return Object.freeze({ outcome: refusal === 'present_user_required' ? 'denied' : 'unavailable', code: refusal, requiresCurrentIntent });
  if (pluginActionRequiresSessionContext(policy.scopes) && !args.sessionId) {
    return Object.freeze({
      outcome: 'unavailable',
      code: 'plugin_action_session_required',
      requiresCurrentIntent,
    });
  }
  return evaluatePluginActionPolicy({
    ...policy.authorization,
    ...(policy.availability === undefined ? {} : { availability: policy.availability }),
    confirmation: requiresCurrentIntent ? 'currentIntentRequired' : 'notRequired',
  });
}

/** Settled consent binds one exact Action operand; plugin metadata is not consent. */
export function fingerprintPluginAccountActionConfirmation(params: Readonly<{
  input: unknown;
  pluginId: string;
  pluginVersion?: string;
  sourceCustody?: PluginSourceCustodyV1;
  /** Retained call shape; declaration metadata is not part of consent. */
  declaration?: PluginActionContributionV2;
}>): string {
  return computeActionInputApprovalDigestV1(ACTION_INVOKE_ACTION_ID_V1, params.input);
}

export function fingerprintPluginActionCurrentIntent(params: Readonly<{
  policy: PluginActionPresentUserGatePolicy;
  input: unknown;
  surface: string;
  invocationSurface: string;
  invocationAuthority?: ActionRequiredAuthority;
  sessionId?: string;
}>): string {
  return computeCanonicalDomainSeparatedHexDigest(
    'happier.plugin-action.current-intent.v1',
    [createCanonicalJsonSigningInput({
      qualifiedId: params.policy.qualifiedId,
      inputPresent: params.input !== undefined,
      ...(params.input === undefined ? {} : { input: params.input }),
      ...(params.policy.environmentApprovalScope === undefined ? {}
        : { environmentApprovalScope: params.policy.environmentApprovalScope }),
    })],
  );
}

/**
 * One realm-neutral current-intent gate for Action execution. It owns policy
 * admission, exact consent binding and cancellation; leaves own realm-specific
 * selection and execution.
 */
export function createPluginActionPresentUserGate<TAction>(deps: Readonly<{
  resolve: () => PluginActionPresentUserGateResolution<TAction> | Promise<PluginActionPresentUserGateResolution<TAction>>;
  requestCurrentIntent?: (request: PluginActionCurrentIntentRequest<TAction>) => Promise<PluginActionCurrentIntentResult>;
}>): Readonly<{
  admit(args: Readonly<{
    input: unknown;
    surface: string;
    invocationSurface: string;
    /** Host-stamped credential authority, never author input or a surface inference. */
    invocationAuthority?: ActionRequiredAuthority;
    sessionId?: string;
    signal?: AbortSignal;
    /** Host-only mandatory round, or consent that an exact reviewed child can supply. */
    requireCurrentIntent?: true | 'ifUnreviewed';
    /** Private original Action evidence; never contributed Action input or a waiver. */
    reviewedChildContext?: ActionExecutorContext;
  }>): Promise<PluginActionPresentUserGateResult<TAction>>;
}> {
  const readResolved = async (): Promise<PluginActionPresentUserGateResolved<TAction> | PluginActionPresentUserGateResult<TAction>> => {
    let resolution: PluginActionPresentUserGateResolution<TAction>;
    try {
      resolution = await deps.resolve();
    } catch (error) {
      const pluginError = readPluginActionError(error);
      if (pluginError) return Object.freeze({ status: 'failed' as const, ...pluginError });
      return presentUserUnavailable('plugin_action_selection_unavailable', undefined, undefined, {
        failureCause: { ...projectActionFailureCauseV1(error, 'action.selection') },
      });
    }
    if (resolution.status === 'failed') return resolution;
    if (resolution.status === 'unavailable') return presentUserUnavailable(resolution.code, resolution.message);
    try {
      if (resolution.isCurrent?.() === false) return presentUserUnavailable('plugin_action_generation_retired');
    } catch (error) {
      return presentUserUnavailable('plugin_action_selection_unavailable', undefined, undefined, {
        failureCause: { ...projectActionFailureCauseV1(error, 'action.currentness') },
      });
    }
    return resolution;
  };

  return Object.freeze({
    async admit(args) {
      if (args.signal?.aborted) return presentUserUnavailable('plugin_action_aborted');
      const initial = await readResolved();
      if ('status' in initial && initial.status !== 'resolved') return initial;
      const reviewedChild = readHostReviewedChildOperationV1(args.reviewedChildContext, initial.policy.qualifiedId, args.input);
      const reviewedChildAdmitted = isHostAdmittedReviewedChildPolicyV1(
        reviewedChild, initial.policy.qualifiedId, args.input,
      );
      const initialPolicy = reviewedChildAdmitted ? undefined : evaluatePresentUserPolicy(initial.policy, args);
      if (initialPolicy && initialPolicy.outcome !== 'visible') return presentUserUnavailable(initialPolicy.code);
      const requiresCurrentIntent = args.requireCurrentIntent === true
        || (args.requireCurrentIntent === 'ifUnreviewed' && !reviewedChildAdmitted)
        || initialPolicy?.requiresCurrentIntent;
      const reviewedChildAdmission = reviewedChildAdmitted ? { reviewedChild: true as const } : {};
      if (!requiresCurrentIntent) {
        return Object.freeze({ status: 'admitted' as const, action: initial.action, ...reviewedChildAdmission });
      }

      const requestCurrentIntent = deps.requestCurrentIntent;
      if (!requestCurrentIntent) return presentUserUnavailable('plugin_action_current_intent_unavailable');
      const fingerprintOperands = () => fingerprintPluginActionCurrentIntent({
        policy: initial.policy, input: args.input, surface: args.surface,
        invocationSurface: args.invocationSurface,
      });
      let fingerprint: string;
      try {
        fingerprint = fingerprintOperands();
      } catch (error) {
        return presentUserFailed('plugin_action_execution_failed', 'plugin_action_execution_failed', {
          failureCause: projectActionFailureCauseV1(error, 'action.current_intent.fingerprint'), effectAttempted: false,
        });
      }
      let intent: PluginActionCurrentIntentResult;
      try {
        intent = await requestCurrentIntent({
          action: initial.action,
          input: args.input,
          fingerprint,
          surface: args.surface,
          invocationSurface: args.invocationSurface,
          ...reviewedChildAdmission,
          ...(args.signal === undefined ? {} : { signal: args.signal }),
        });
      } catch (error) {
        const pluginError = readPluginActionError(error);
        if (pluginError && !args.signal?.aborted) return Object.freeze({ status: 'failed' as const, ...pluginError });
        if (args.signal?.aborted) return presentUserUnavailable('plugin_action_aborted');
        // A host approval/origin refusal keeps its typed public code; only an untyped throw takes the fallback.
        const publicFailure = parseActionExecuteFailure(error);
        return presentUserFailed(
          publicFailure ? projectPluginActionFailureCode(publicFailure.errorCode) : PLUGIN_ACTION_FAILURE_FALLBACK_CODE,
          publicFailure ? projectPluginActionFailureMessage(publicFailure.error) : PLUGIN_ACTION_FAILURE_FALLBACK_CODE,
          {
            failureCause: projectActionFailureCauseV1(error, 'action.current_intent'), effectAttempted: false,
          },
        );
      }
      if (args.signal?.aborted) return presentUserUnavailable('plugin_action_aborted');
      if (intent.status === 'deferred') {
        const artifactId = intent.artifactId.trim();
        return ['api', 'cli', 'agent', 'mcp'].includes(args.invocationSurface ?? args.surface) && artifactId.length > 0
          ? presentUserDeferred(artifactId)
          : presentUserUnavailable('plugin_action_current_intent_unavailable');
      }
      if (intent.status !== 'approved') {
        const message = intent.code === PLUGIN_ACTION_CURRENT_INTENT_REJECTED_CODE
          ? 'The person declined. Nothing changed.'
          : intent.code;
        return presentUserUnavailable(intent.code, message, intent.mismatch, intent.data?.details);
      }
      // Consume consent against the operands about to run, without resolving
      // policy or plugin metadata again. Mutable input cannot retarget approval.
      let consumedFingerprint: string;
      try { consumedFingerprint = fingerprintOperands(); }
      catch { return presentUserUnavailable('plugin_action_current_intent_mismatch', undefined, { field: 'fingerprint_source' }); }
      if (intent.fingerprint !== fingerprint || consumedFingerprint !== fingerprint) {
        return presentUserUnavailable('plugin_action_current_intent_mismatch', undefined, { field: 'fingerprint_source' });
      }

      return Object.freeze({ status: 'admitted' as const, action: initial.action, ...reviewedChildAdmission,
        ...(intent.artifactId === undefined ? {} : { artifactId: intent.artifactId }) });
    },
  });
}

type PluginActionInvocationOptions = Readonly<{
  recordDiagnostic?(diagnostic: ActionOutputDiagnostic): void;
  /** In-process host diagnostic for an unexpected handler throw. */
  recordUnexpectedHandlerFailure?(error: unknown): void;
  signal?: AbortSignal;
  /** Preserve an admitted external effect's terminal receipt when its caller stops. */
  retainResultAfterCallerCancellation?: true;
  /** Host-only admission that runs after input validation, before handler effects. */
  preDispatch?(input: PluginActionInvocationHandlerInput): (
    | PluginActionInvocationPreDispatchResult
    | null
    | Promise<PluginActionInvocationPreDispatchResult | null>
  );
  handler(input: PluginActionInvocationHandlerInput): unknown | Promise<unknown>;
}>;

type PluginActionInvocationInputOptions = Readonly<{
  signal?: AbortSignal;
  /** Host-only durable replay: the approval already holds this owner's normalized input. */
  inputAlreadyNormalized?: true;
  /** Durable replay of an effect classified by the original Action admission. */
  admittedEffect?: true;
}>;

type PluginActionInvocationPreparation = Readonly<
  | { kind: 'settled'; result: Exclude<PluginActionInvocationResult, { status: 'executed' }> }
  | {
    kind: 'ready';
    input: StrictJsonValue;
    isReadOnly: boolean;
    invoke(options: PluginActionInvocationOptions): Promise<PluginActionInvocationResult>;
    /** Uses the same admitted input and lifecycle, with no Action result payload. */
    observe(options: PluginActionInvocationOptions): Promise<PluginActionInvocationResult>;
  }
>;

export function createPluginActionInvocation(params: Readonly<{
  pluginId: string;
  localId: string;
  declaration: Pick<PluginActionContributionV2, 'readOnly'>;
  inputSchema?: object;
  inputParser?: PluginActionInputParser;
  resultSchema?: object;
  resultParser?: PluginActionResultParser;
  occurrenceSignal: AbortSignal;
  isCurrent(): boolean;
}>): Readonly<{
  qualifiedId: string;
  prepare(input: unknown, options?: PluginActionInvocationInputOptions): PluginActionInvocationPreparation;
  projectResult(value: unknown): PluginActionInvocationResult;
  invoke(input: unknown, options: PluginActionInvocationOptions): Promise<PluginActionInvocationResult>;
}> {
  const qualifiedId = formatQualifiedPluginActionId({
    pluginId: params.pluginId,
    localId: params.localId,
  });
  // A registry creates one invocation per registered Action, and preparing a
  // schema (AJV compile plus Zod rehydration) costs 0.1-0.7 s. Preparing every
  // Action at registration blocked the daemon event loop for minutes, so each
  // invocation prepares its own schemas on first invoke and keeps them.
  let preparedInput: Readonly<{
    inputValidator: ReturnType<typeof compileSchema>;
    inputParser: PluginActionInputParser | undefined;
  }> | null = null;
  let preparedResult: Readonly<{
    resultValidator: ReturnType<typeof compileSchema>;
    resultParser: PluginActionResultParser | undefined;
  }> | null = null;
  const prepareInputSchemas = () => {
    return preparedInput ??= Object.freeze({
      inputValidator: compileSchema(params.inputSchema),
      inputParser: params.inputParser ?? rehydrateActionParser(params.inputSchema),
    });
  };
  const prepareResultSchemas = () => {
    if (preparedResult) return preparedResult;
    const resultParser = params.resultParser ?? rehydrateActionParser(params.resultSchema);
    return preparedResult = Object.freeze({
      // The author's executable parser owns result shaping. Only raw JSON
      // Schema declarations need the ABI validator; reparsing a projected
      // result distrusts the same author and can reject an already-known effect.
      resultValidator: resultParser ? null : compileSchema(params.resultSchema),
      resultParser,
    });
  };

  const projectResult = (value: unknown, schemas = prepareResultSchemas()): PluginActionInvocationResult => {
    const { resultValidator, resultParser } = schemas;
    const parsedResult = AgentRuntimeJsonValueV1Schema.safeParse(value === undefined ? null : value);
    if (!parsedResult.success) return invalidResult('Plugin action result must be JSON-safe');
    let normalizedResult = parsedResult.data;
    if (resultParser) {
      let semanticResult: PluginActionInputParserResult;
      try { semanticResult = resultParser(parsedResult.data); }
      catch { return resultSchemaProjectionMismatch; }
      if (!semanticResult.success) return invalidResult(semanticResult.issues[0]?.message ?? 'Plugin action result does not match its executable result schema');
      const parsedNormalizedResult = AgentRuntimeJsonValueV1Schema.safeParse(semanticResult.data);
      if (!parsedNormalizedResult.success) return resultSchemaProjectionMismatch;
      normalizedResult = parsedNormalizedResult.data;
    }
    if (!validates(resultValidator, normalizedResult)) return invalidResult('Plugin action result does not match its manifest resultSchema');
    return Object.freeze(carryActionFailureDiagnostic({ status: 'executed' as const,
      value: normalizedResult !== null && typeof normalizedResult === 'object'
        ? carryActionFailureDiagnostic(normalizedResult, value) : normalizedResult }, value));
  };

  const prepare = (input: unknown, options: PluginActionInvocationInputOptions = {}): PluginActionInvocationPreparation => {
      const settled = (result: Exclude<PluginActionInvocationResult, { status: 'executed' }>): PluginActionInvocationPreparation => ({ kind: 'settled', result });
      if (!params.isCurrent() || params.occurrenceSignal.aborted) {
        return settled(unavailableBeforeHandler('plugin_action_generation_retired', 'Plugin action occurrenceId is no longer current'));
      }
      if (options.signal?.aborted) {
        return settled(unavailableBeforeHandler('plugin_action_aborted', 'Plugin action invocation was aborted'));
      }
      const { inputValidator, inputParser } = prepareInputSchemas();
      // The public Action call accepts an omitted input for Actions that declare
      // no input contract. Handlers still receive only canonical JSON, so the
      // no-input value is `null`; a declared schema/parser continues to own and
      // reject absence rather than having it reinterpreted as explicit null.
      const canonicalInput = input === undefined && inputValidator === null && inputParser === undefined
        ? null
        : input;
      const parsedInput = AgentRuntimeJsonValueV1Schema.safeParse(canonicalInput);
      if (!parsedInput.success) return settled(invalidInput);
      let normalizedInput = parsedInput.data;
      if (inputParser && !options.inputAlreadyNormalized) {
        let semanticResult: PluginActionInputParserResult;
        try {
          semanticResult = inputParser(parsedInput.data);
        } catch {
          return settled(inputSchemaProjectionMismatch);
        }
        if (!semanticResult.success) {
          return settled(invalidInputFromParserIssues(semanticResult.issues));
        }
        const parsedNormalizedInput = AgentRuntimeJsonValueV1Schema.safeParse(semanticResult.data);
        if (!parsedNormalizedInput.success) return settled(inputSchemaProjectionMismatch);
        normalizedInput = parsedNormalizedInput.data;
      }
      if (!validates(inputValidator, normalizedInput)) {
        return settled(inputParser ? inputSchemaProjectionMismatch : inputValidator
          ? invalidInputFromParserIssues(projectActionInputJsonSchemaIssues(inputValidator, normalizedInput)
            .map(issue => ({ ...issue, message: issue.message ?? invalidInput.message })))
          : invalidInput);
      }
      const isReadOnly = options.admittedEffect !== true
        && pluginActionDeclarationIsReadOnlyForInput(params.declaration, normalizedInput);
      return Object.freeze({
        kind: 'ready', input: normalizedInput, isReadOnly,
        invoke: (invokeOptions: PluginActionInvocationOptions) => invokePrepared(normalizedInput, isReadOnly, invokeOptions),
        observe: (observeOptions: PluginActionInvocationOptions) => invokePrepared(normalizedInput, isReadOnly, observeOptions, true),
      });
  };
  const invokePrepared = async (normalizedInput: StrictJsonValue, isReadOnly: boolean, options: PluginActionInvocationOptions, observation = false): Promise<PluginActionInvocationResult> => {
    const result = await invokePreparedResult(normalizedInput, isReadOnly, options, observation);
    const diagnostic = readActionOutputDiagnostic(result);
    if (diagnostic) {
      try { options.recordDiagnostic?.(diagnostic); } catch { /* Logging cannot replace settlement. */ }
    }
    return result;
  };
  const invokePreparedResult = async (normalizedInput: StrictJsonValue, isReadOnly: boolean, options: PluginActionInvocationOptions, observation = false): Promise<PluginActionInvocationResult> => {
      if (!params.isCurrent() || params.occurrenceSignal.aborted) {
        return unavailableBeforeHandler('plugin_action_generation_retired', 'Plugin action occurrenceId is no longer current');
      }
      if (options.signal?.aborted) {
        return unavailableBeforeHandler('plugin_action_aborted', 'Plugin action invocation was aborted');
      }
      // Observations return no Action result payload. Input-only preparation
      // and observations never consume the result document; real invocations
      // still prepare it before any handler effect can begin.
      const resultSchemas = observation ? null : prepareResultSchemas();
      const linked = linkAbortSignals(params.occurrenceSignal, options.signal);
      try {
        const handlerInput = Object.freeze({
          input: normalizedInput,
          qualifiedId,
          signal: linked.signal,
          isReadOnly,
        });
        const preDispatch = options.preDispatch;
        if (preDispatch) {
          const settlement = await awaitPluginActionHandlerSettlementOrAbort(
            linked.signal,
            () => preDispatch(handlerInput),
          );
          if (settlement.kind === 'aborted') {
            const abortSource = linked.abortSource();
            if (abortSource === 'caller') {
              return unavailableBeforeHandler('plugin_action_aborted', 'Plugin action invocation was aborted');
            }
            if (abortSource === 'occurrenceId' || !params.isCurrent() || params.occurrenceSignal.aborted) {
              return unavailableBeforeHandler('plugin_action_generation_retired', 'Plugin action occurrenceId retired before dispatch');
            }
            return unavailableBeforeHandler('plugin_action_aborted', 'Plugin action invocation was aborted');
          }
          if (settlement.kind === 'rejected') {
            if (!params.isCurrent() || params.occurrenceSignal.aborted) {
              return unavailableBeforeHandler('plugin_action_generation_retired', 'Plugin action occurrenceId retired before dispatch');
            }
            if (linked.signal.aborted) {
              return unavailableBeforeHandler('plugin_action_aborted', 'Plugin action invocation was aborted');
            }
            const pluginError = readPluginActionError(settlement.error);
            if (pluginError) return Object.freeze({
              status: 'failed' as const, ...pluginError, actionHandlerInvocation: 'notStarted' as const,
            });
            return unavailableBeforeHandler(
              'plugin_action_pre_dispatch_unavailable',
              'Plugin action invocation could not be admitted',
              { failureCause: { ...projectActionFailureCauseV1(settlement.error, 'action.pre_dispatch') } },
            );
          }
          if (!params.isCurrent() || params.occurrenceSignal.aborted) {
            return unavailableBeforeHandler('plugin_action_generation_retired', 'Plugin action occurrenceId retired before dispatch');
          }
          const result = readPreDispatchResult(settlement.value);
          if (result) return result.status === 'invalid' ? result : unavailableBeforeHandler(result.code, result.message, result.data);
          if (settlement.value !== null) {
            return unavailableBeforeHandler(
              'plugin_action_pre_dispatch_unavailable',
              'Plugin action invocation could not be admitted',
            );
          }
        }
        let actionHandlerStarted = false;
        const settlement = await awaitPluginActionHandlerSettlementOrAbort(
          linked.signal,
          () => {
            actionHandlerStarted = true;
            return options.handler(handlerInput);
          },
          () => !observation && (!isReadOnly
            || (options.retainResultAfterCallerCancellation === true && linked.abortSource() === 'caller')),
        );
        if (settlement.kind === 'aborted') {
          const unavailableAfterCancellation = actionHandlerStarted
            ? unavailable
            : unavailableBeforeHandler;
          const abortSource = linked.abortSource();
          if (abortSource === 'caller') {
            return unavailableAfterCancellation('plugin_action_aborted', 'Plugin action invocation was aborted');
          }
          if (abortSource === 'occurrenceId' || !params.isCurrent() || params.occurrenceSignal.aborted) {
            return unavailableAfterCancellation('plugin_action_generation_retired', 'Plugin action occurrenceId retired during execution');
          }
          return unavailableAfterCancellation('plugin_action_aborted', 'Plugin action invocation was aborted');
        }
        if (settlement.kind === 'rejected') {
          const error = settlement.error;
          // A native abort is the handler's cancellation acknowledgement. An
          // aborted signal alone cannot relabel a received failure or effect.
          if (!isPluginError(error) && (error instanceof Error && error.name === 'AbortError'
            || linked.signal.aborted && error === linked.signal.reason)) {
            return unavailable('plugin_action_aborted', 'Plugin action invocation was aborted');
          }
          // A rejected handler settlement also already won the cancellation race.
          // Retirement afterwards cannot erase a known canonical failure.
          const pluginError = readPluginActionError(error);
          if (pluginError) {
            return Object.freeze(carryActionFailureDiagnostic({
              status: 'failed' as const,
              code: pluginError.code,
              message: pluginError.message,
              retryable: pluginError.retryable,
              ...(pluginError.data === undefined ? {} : { data: pluginError.data }),
            }, pluginError));
          }
          // A host service refusal keeps its typed public code; only an untyped throw takes the fallback.
          const publicFailure = parseActionExecuteFailure(error);
          if (!publicFailure) {
            try { options.recordUnexpectedHandlerFailure?.(error); } catch { /* Diagnostics cannot replace settlement. */ }
          }
          return Object.freeze({
            status: 'failed',
            code: publicFailure ? projectPluginActionFailureCode(publicFailure.errorCode) : PLUGIN_ACTION_FAILURE_FALLBACK_CODE,
            message: publicFailure ? projectPluginActionFailureMessage(publicFailure.error) : PLUGIN_ACTION_FAILURE_FALLBACK_MESSAGE,
            data: { failureCause: { ...projectActionFailureCauseV1(error, 'action.handler') } },
          });
        }
        if (resultSchemas === null) return Object.freeze({ status: 'executed', value: null });
        // A fulfilled handler settlement already won the cancellation race.
        // Retirement afterwards cannot rewrite that known effect as unavailable,
        // or callers may blindly retry a mutation that already ran.
        return projectResult(settlement.value, resultSchemas);
      } finally {
        linked.dispose();
      }
  };
  return Object.freeze({
    qualifiedId,
    prepare,
    projectResult,
    async invoke(input, options) {
      const preparedInput = prepare(input, options);
      return preparedInput.kind === 'settled' ? preparedInput.result : await preparedInput.invoke(options);
    },
  });
}
