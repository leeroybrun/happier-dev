import { isDeepStrictEqual } from 'node:util';
import type { QualifiedConnectedAccountPurposeBindingV1 } from '@happier-dev/protocol/connect/connectedAccountPurposeBindings';
import { isModelRefGrantedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import type { CallerInputConstraintsV1, ModelSelectionApplyPolicy, ProviderBoundModelRef, ProviderRuntimeBindingBasisV1, SessionModelTransitionResultV1, SessionProviderBindingMetadataV1, SessionRuntimeIssueV1 } from '@happier-dev/protocol';
import { areConnectedAccountSessionModelRefsEqual, SessionModelRefSchema, type ConnectedAccountSessionModelRefV2, type SessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { createProviderErrorV1, ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { formatSessionModelTransitionFailureCode, projectSessionModelTransitionRequestedSelectionV1, type SessionModelMutationExpectedV1, type SessionModelMutationScopeV1 } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import type { AgentRuntimeDiagnosticDataV1 } from '@happier-dev/protocol/runtime/agentRuntimeDiagnosticV1';
import type { AgentSessionProviderBinding } from '@happier-dev/plugin-sdk/agents/runtime';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';
import { resolveRetainedTeamProviderBindingRevisionV1 } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import type { SessionModelSelection, SessionModelSelectionV2 } from '@happier-dev/protocol/providers/selection/v2';
import type { SessionRouteModelTransitionDividerV2 } from '@happier-dev/protocol/sessions/agentTransitionDivider';
import { projectPluginFailureMessage } from '@/plugins/runtime/lifecycle/utils';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { projectSessionRuntimeFailureCause, readSessionRuntimeFailureCause } from '@/agent/runtime/session/errors/readSessionRuntimeFailureCause';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { isRuntimeConfigUpdateOutcomeApplied, isRuntimeConfigUpdateOutcomeDeferred } from '@happier-dev/agents/runtime/session/runtimeConfigUpdateOutcome';
import type { AgentId, RuntimeConfigUpdateOutcomeV1 } from '@happier-dev/agents';
import { leavesConversationWithProvider } from '@happier-dev/agents/models';
import { AGENT_CONVERSATION_STAYS_WITH_PROVIDER_REFUSAL } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';

export type AuthorizedSessionModelTransitionTarget = Readonly<{
  selection: ProviderBoundModelRef;
  policy: ModelSelectionApplyPolicy;
  providerBinding: AgentSessionProviderBinding | null;
  sessionBindingMetadata: SessionProviderBindingMetadataV1 | null;
  runtimeBindingBasis: ProviderRuntimeBindingBasisV1 | null;
  /** Exact model route from the runtime's admitted Provider binding handoff. */
  connectedAccountSelection?: ConnectedAccountSessionModelRefV2;
  connectedAccountBinding?: QualifiedConnectedAccountPurposeBindingV1;
  /** Custody actually opened by the native runtime, distinct from native auth. */
  readAppliedTeamCredentialModel?: () => TeamCredentialProviderModelSelectionV1 | null | undefined;
  revalidateBeforeEffect: () => Promise<boolean>;
}>;

export type SessionAppliedModelTransitionTarget = Readonly<
  {
    status: 'unavailable';
    reason: SessionAppliedModelTransitionUnavailableReason;
    /** The Provider's typed refusal that keeps the active target unconfirmed. */
    failureCause?: ActionFailureCauseV1;
  }
  | { status: 'applied'; target: AuthorizedSessionModelTransitionTarget }
>;

export type SessionAppliedModelTransitionUnavailableReason =
  | 'not_accepting'
  | 'disposed'
  | 'publisher_authority_unavailable'
  | 'run_not_current'
  | 'reconciliation_required'
  | 'runtime_model_drift'
  | 'prompt_admission_fenced'
  | 'runtime_effect_in_progress'
  | 'runtime_model_unconfirmed'
  | 'active_target_changed';

export type SessionModelTransitionApplyResult =
  | Readonly<{ status: 'applied' }>
  | Readonly<{ status: 'deferred'; reason?: string }>
  | Readonly<{
      status: 'failed' | 'unsupported' | 'unproven' | 'requires_restart';
      reason?: string;
      failureCause?: SessionRuntimeIssueV1['failureCause'];
      readbackAfterCompletion?: boolean;
    }>;

/** The prompt loop owns reset bookkeeping; the coordinator owns its custody. */
export type SessionModelTransitionRestart = Readonly<{
  required: boolean;
  run: () => Promise<void>;
}>;

/**
 * Plugin- and runtime-authored transition prose crosses the daemon boundary
 * into the Session transition result, Action details, and `--json` stdout, so
 * it enters through the canonical plugin-failure projector. Host-owned closed
 * reason codes are supplied as the fallback and are never rewritten.
 */
function projectSessionModelTransitionReason(
  value: unknown,
  fallback: string,
): string {
  if (typeof value !== 'string' || value.trim().length === 0) return fallback;
  return projectPluginFailureMessage(value);
}

function projectSessionModelTransitionException(error: unknown, fallback: string): Readonly<{
  reason: string;
  failureCause: SessionRuntimeIssueV1['failureCause'];
  offersRestart: boolean;
}> {
  const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error, startupPhase: 'turn_start' });
  const providerCode = ProviderErrorCodeV1Schema.safeParse(issue.code);
  return {
    reason: providerCode.success
      ? providerCode.data
      : projectSessionModelTransitionReason(error instanceof Error ? error.message : null, fallback),
    failureCause: issue.failureCause,
    offersRestart: providerCode.success && createProviderErrorV1(providerCode.data).action === 'review_and_restart',
  };
}

function projectActiveModelPublicationFailureCause(error: unknown): SessionRuntimeIssueV1['failureCause'] {
  const typedCause = readSessionRuntimeFailureCause(error, 'turn_start');
  if (typedCause) return typedCause;
  const cause = projectSessionRuntimeFailureCause(error, 'turn_start');
  if (!cause || cause.httpStatus === undefined) return cause;
  return { ...cause, retryable: classifyServerEndpointError(error).retryable };
}

export function mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult(
  outcome: RuntimeConfigUpdateOutcomeV1 | void | null,
): SessionModelTransitionApplyResult {
  if (outcome === undefined || outcome === null) {
    return {
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
      readbackAfterCompletion: true,
      failureCause: classifyPrimarySessionRuntimeIssue({
        cause: 'session_error', startupPhase: 'turn_start',
      }).failureCause,
    };
  }
  if (isRuntimeConfigUpdateOutcomeDeferred(outcome)) {
    return { status: 'deferred' };
  }
  if (isRuntimeConfigUpdateOutcomeApplied(outcome)) {
    return { status: 'applied' };
  }
  return {
    status: outcome.status === 'requires_restart' ? 'requires_restart' : outcome.status === 'unsupported' ? 'unsupported' : 'failed',
    reason: projectSessionModelTransitionReason(
      outcome.reason,
      'runtime_model_transition_not_applied',
    ),
    failureCause: classifyPrimarySessionRuntimeIssue({
      cause: 'session_error', error: outcome.diagnostic, startupPhase: 'turn_start',
    }).failureCause,
  };
}

export type HostedSessionModelTransitionResult = SessionModelTransitionResultV1 & Readonly<{
  /** A completed native refusal can retire this exact prompt from Pending. */
  promptInputRejectedBeforeDispatch?: true;
}>;

type Proposal = {
  modelRef: SessionModelRef;
  connectedAccountBinding?: QualifiedConnectedAccountPurposeBindingV1;
  restartRuntime?: SessionModelTransitionRestart;
  callerInputConstraints?: CallerInputConstraintsV1;
  captureBefore?: boolean;
  expected?: SessionModelMutationExpectedV1;
  capturedBefore?: ProviderBoundModelRef;
  committedIntentUpdatedAt?: number;
  /** Nobody on this computer could save the committed intent; the caller's device does. */
  intentUnsaved?: true;
  selection: ProviderBoundModelRef;
  source: 'command' | 'metadata' | 'prompt';
  reuseInitialAdmission?: boolean;
  applyTiming?: 'immediate' | 'next_prompt';
  runWithActiveSelection: RunPromptWithActiveModelSelection | null;
  effectStarted: boolean;
  superseded: boolean;
  resolve: (result: HostedSessionModelTransitionResult) => void;
  reject: (error: unknown) => void;
  promise: Promise<HostedSessionModelTransitionResult>;
};

export type RunPromptWithActiveModelSelection = (
    transferPromptAdmission: (opts: Readonly<{
      abortSignal: AbortSignal;
      dispatch: () => Promise<void>;
    }>) => Promise<
      | Readonly<{ status: 'dispatched'; value: void }>
      | Readonly<{ status: 'cancelled' }>
    >,
    routeModelChange?: Readonly<Pick<SessionRouteModelTransitionDividerV2, 'from' | 'to'>>,
) => Promise<void>;

function sameSelection(
  left: ProviderBoundModelRef,
  right: ProviderBoundModelRef,
): boolean {
  return left.agentTargetKey === right.agentTargetKey
    && left.providerConnectionId === right.providerConnectionId
    && left.modelId === right.modelId;
}

function readTeamRoute(target: AuthorizedSessionModelTransitionTarget) {
  return target.readAppliedTeamCredentialModel ? target.readAppliedTeamCredentialModel() : null;
}

function readTransitionModelRef(target: AuthorizedSessionModelTransitionTarget, openedTeam?: ReturnType<typeof readTeamRoute>): SessionModelRef {
  // A pool, or a gateway that spends one, stays the choice while a shared account of it pays.
  if (target.connectedAccountSelection) return target.connectedAccountSelection;
  if (target.selection.providerConnectionId !== null) return target.selection;
  const team = openedTeam === undefined ? readTeamRoute(target) : openedTeam;
  if (!team) return target.selection;
  const { kind: _kind, ...route } = team;
  return { source: 'team_resource', ...route };
}

function sameTeamResourceBinding(
  desired: Extract<SessionModelSelectionV2['ref'], { source: 'team_resource' }>,
  applied: TeamCredentialProviderModelSelectionV1 | null | undefined,
): boolean {
  return applied != null
    && desired.agentTargetKey === applied.agentTargetKey
    && resolveRetainedTeamProviderBindingRevisionV1(desired, applied) !== null;
}

function sameTeamRoute(
  left: AuthorizedSessionModelTransitionTarget,
  right: AuthorizedSessionModelTransitionTarget,
): boolean {
  return JSON.stringify(readTeamRoute(left)) === JSON.stringify(readTeamRoute(right));
}

function sameAuthorizedTarget(
  left: AuthorizedSessionModelTransitionTarget,
  right: AuthorizedSessionModelTransitionTarget,
): boolean {
  if (!sameSelection(left.selection, right.selection) || !sameTeamRoute(left, right)
    || !areConnectedAccountSessionModelRefsEqual(left.connectedAccountSelection, right.connectedAccountSelection)) return false;
  if (left.selection.providerConnectionId === null) return true;
  return left.runtimeBindingBasis !== null
    && right.runtimeBindingBasis !== null
    && JSON.stringify(left.runtimeBindingBasis)
      === JSON.stringify(right.runtimeBindingBasis);
}

function modelWithoutDisplayText<T extends Readonly<{ name?: string; description?: string }>>(model: T | undefined) {
  if (!model) return undefined;
  const { name: _name, description: _description, ...runtimeFacts } = model;
  return runtimeFacts;
}

function samePublishedActiveFacts(
  left: AuthorizedSessionModelTransitionTarget,
  right: AuthorizedSessionModelTransitionTarget,
  ignoreModelDisplayText = false,
): boolean {
  const project = (target: AuthorizedSessionModelTransitionTarget) => {
    const { providerBinding, sessionBindingMetadata } = target;
    return {
      providerBinding: providerBinding && ignoreModelDisplayText
        ? { ...providerBinding, model: modelWithoutDisplayText(providerBinding.model) }
        : providerBinding,
      sessionBindingMetadata: sessionBindingMetadata && ignoreModelDisplayText
        ? { ...sessionBindingMetadata, model: modelWithoutDisplayText(sessionBindingMetadata.model) }
        : sessionBindingMetadata,
      runtimeBindingBasis: target.runtimeBindingBasis,
      teamCredentialModel: readTeamRoute(target),
    };
  };
  return JSON.stringify(project(left)) === JSON.stringify(project(right));
}

/** The Agent's own default leaves the model to the Agent, so whichever one it then names is the chosen one. */
const leavesModelToAgent = (selection: ProviderBoundModelRef): boolean =>
  selection.providerConnectionId === null && selection.modelId === 'default';

function runtimeModelIdReadbackCanProveTarget(
  current: AuthorizedSessionModelTransitionTarget,
  candidate: AuthorizedSessionModelTransitionTarget,
): boolean {
  if (!sameTeamRoute(current, candidate)
    || !areConnectedAccountSessionModelRefsEqual(current.connectedAccountSelection, candidate.connectedAccountSelection)) return false;
  if (
    current.selection.agentTargetKey !== candidate.selection.agentTargetKey
    || current.selection.providerConnectionId
      !== candidate.selection.providerConnectionId
  ) {
    return false;
  }
  // A model id readback proves which model runs under this binding. The model
  // descriptor (name, option catalog) is a catalog projection that refreshes
  // independently; for the same model its security facts are in the binding
  // fingerprint, which must still match.
  if (
    current.selection.modelId === candidate.selection.modelId
    && current.sessionBindingMetadata?.bindingSecurityFingerprint
      !== candidate.sessionBindingMetadata?.bindingSecurityFingerprint
  ) {
    return false;
  }
  const bindingBasis = (
    target: AuthorizedSessionModelTransitionTarget,
  ): unknown => target.providerBinding === null
    ? null
    : {
        source: target.providerBinding.source
          ?? { kind: 'account_provider_connection', connectionId: target.providerBinding.connectionId },
        materialization: target.providerBinding.materialization,
      };
  const metadataBasis = (
    target: AuthorizedSessionModelTransitionTarget,
  ): unknown => {
    if (target.sessionBindingMetadata === null) return null;
    const {
      model: _model,
      compatibilityFingerprint: _compatibilityFingerprint,
      bindingSecurityFingerprint: _bindingSecurityFingerprint,
      ...modelIndependentMetadata
    } = target.sessionBindingMetadata;
    return modelIndependentMetadata;
  };
  return JSON.stringify({
    providerBinding: bindingBasis(current),
    sessionBindingMetadata: metadataBasis(current),
    runtimeBindingBasis: current.runtimeBindingBasis,
  }) === JSON.stringify({
    providerBinding: bindingBasis(candidate),
    sessionBindingMetadata: metadataBasis(candidate),
    runtimeBindingBasis: candidate.runtimeBindingBasis,
  });
}

function failure(
  status: Exclude<
    Extract<SessionModelTransitionResultV1, { ok: false }>['status'],
    never
  >,
  activeSelection: ProviderBoundModelRef,
  requestedSelection: ProviderBoundModelRef,
  reason?: string,
  failureCause?: SessionRuntimeIssueV1['failureCause'],
): Extract<SessionModelTransitionResultV1, { ok: false }> {
  return {
    ok: false,
    status,
    activeSelection,
    requestedSelection,
    ...(reason ? { reason } : {}),
    ...(failureCause ? { failureCause } : {}),
  };
}

function reconciliationFailure(
  activeSelection: ProviderBoundModelRef | null,
  requestedSelection: ProviderBoundModelRef,
  reason?: string,
  failureCause?: SessionRuntimeIssueV1['failureCause'],
): Extract<
  SessionModelTransitionResultV1,
  { ok: false; status: 'reconciliation_required' }
> {
  return {
    ok: false,
    status: 'reconciliation_required',
    activeSelection,
    requestedSelection,
    ...(reason ? { reason } : {}),
    ...(failureCause ? { failureCause } : {}),
  };
}

/** What a person reads when nothing proves which model runs. Clients that translate read the code. */
export const SESSION_MODEL_UNCONFIRMED_DIAGNOSTIC: AgentRuntimeDiagnosticDataV1 = Object.freeze({
  code: formatSessionModelTransitionFailureCode('reconciliation_required'),
  severity: 'error',
  message: 'Happier couldn’t confirm which model this session is using. Restart the session to settle it.',
});

/** The Home didn't answer and nothing was sent. The prompt loop keeps a message with this status and sends it again by itself. */
function unansweredByHome(failureCause: SessionRuntimeIssueV1['failureCause']): Error {
  return Object.assign(new Error('session_model_home_unanswered'), {
    status: 'preparation_pending' as const, retryable: true as const, ...(failureCause ? { failureCause } : {}),
  });
}

/**
 * The exact running session owns this bounded scheduler. It deliberately keeps
 * only one operation that may have an effect and the latest not-yet-effectful
 * proposal; persisted intent remains the sole durable requested-selection
 * projection.
 */
export function createSessionModelTransitionCoordinator(params: Readonly<{
  runId: string;
  agentTargetKey: string;
  ownerScope?: SessionModelMutationScopeV1;
  initialActiveTarget: AuthorizedSessionModelTransitionTarget;
  initialActiveTargetConfirmed: boolean;
  /** The Agent whose conversation this is, and whether it already had messages when this run began. */
  conversation?: Readonly<{ agentId: AgentId; hasMessages: boolean }>;
  /** Current durable source, distinct from the route still opened until restart. */
  readModelSelectionIntent: () => SessionModelSelection | null;
  /** Whether this start left out an account or a key of the person's own because the Provider replaces it. */
  startLeftAccountOut?: () => boolean;
  /** A foreground runner still holds the environment from the person's terminal. */
  startedInTerminal?: boolean;
  getRuntimeLifetimeSignal?: () => AbortSignal | null | undefined;
  isCurrentRun: () => boolean;
  checkCurrentPublisherAuthority: () => Promise<boolean>;
  authorize: (
    selection: ProviderBoundModelRef,
    callerInputConstraints?: CallerInputConstraintsV1,
  ) => Promise<AuthorizedSessionModelTransitionTarget>;
  publishIntent: (
    selection: SessionModelRef,
    expected?: Readonly<{ selection: ProviderBoundModelRef; updatedAt: number }>,
    requiredBefore?: ProviderBoundModelRef,
  ) => Promise<Readonly<{ accepted: boolean; updatedAt: number; unsaved?: true }>>;
  applyRuntime: (
    target: AuthorizedSessionModelTransitionTarget,
  ) => Promise<SessionModelTransitionApplyResult>;
  publishActive: (
    target: AuthorizedSessionModelTransitionTarget,
    evidence?: 'runtime_apply' | 'runtime_readback' | 'retained' | null,
  ) => Promise<void>;
  revokeActiveSelectionProof: (
    selection: ProviderBoundModelRef,
  ) => Promise<void>;
  fencePromptAdmission: (epochId: string) => Promise<void>;
  clearPromptAdmission: (epochId: string) => Promise<void>;
  transferPromptAdmission: (
    epochId: string,
    opts: Readonly<{
      abortSignal: AbortSignal;
      dispatch: () => Promise<void>;
    }>,
  ) => Promise<
    | Readonly<{ status: 'dispatched'; value: void }>
    | Readonly<{ status: 'cancelled' }>
  >;
  readRuntimeModelId?: () => Promise<string | null> | string | null;
  subscribeRuntimeModelChanges?: (
    handler: (currentModelId?: string | null, committedNativeSelection?: boolean) => void,
  ) => () => void;
}>): Readonly<{
  submit: (
    selection: SessionModelRef,
    context: Readonly<{
      source: Proposal['source'];
      /** Startup echo of the validated launch handoff; other metadata reauthorizes. */
      reuseInitialAdmission?: boolean;
      applyTiming?: 'immediate' | 'next_prompt';
      callerInputConstraints?: CallerInputConstraintsV1;
      runWithActiveSelection?: NonNullable<Proposal['runWithActiveSelection']>;
      restartRuntime?: SessionModelTransitionRestart;
      captureBefore?: boolean;
      expected?: SessionModelMutationExpectedV1;
    }>,
  ) => Promise<SessionModelTransitionResultV1>;
  /**
   * A replacement runtime has opened under this exact already-admitted target.
   * It may refresh non-selection binding facts, but it cannot choose a target.
   */
  admitReplacementTarget: (
    target: AuthorizedSessionModelTransitionTarget,
  ) => Promise<void>;
  readActiveTarget: () => AuthorizedSessionModelTransitionTarget;
  reconcileRuntimeModel: () => Promise<void>;
  readEffectiveModelSelection: () => SessionModelRef;
  isActivePromptModelSelection: (selection: SessionModelRef) => boolean;
  readReplacementTarget: () => AuthorizedSessionModelTransitionTarget;
  readReplacementPersonalModelSelection: () => SessionModelSelection | undefined;
  /** Pending command or Team model intent that needs the next prompt's transition custody. */
  readArmedSelection: () => SessionModelRef | null;
  /** Restore applied intent through this same command queue; callers never guess the active route. */
  unarm: (callerInputConstraints?: CallerInputConstraintsV1) => Promise<SessionModelTransitionResultV1>;
  readAppliedTarget: () => Promise<SessionAppliedModelTransitionTarget>;
  /**
   * The model a child Run inherits: the observed one, or the one this runner was launched with once startup settled
   * without a report. The launched target feeds the child's start only; it is never published as observed.
   */
  readChildStartTarget: (options?: Readonly<{ waitForReady?: boolean; signal?: AbortSignal }>)
    => Promise<SessionAppliedModelTransitionTarget>;
  /** The runtime did everything it does before its first prompt, whether or not it reported a model. */
  markStartupSettled: () => void;
  runWithStableActiveTarget: <T>(
    effect: (
      target: AuthorizedSessionModelTransitionTarget,
      runWithCurrentPublisherPermit: <U>(
        localEffect: () => Promise<U>,
      ) => Promise<
        | Readonly<{ status: 'completed'; value: U }>
        | Readonly<{ status: 'blocked'; failureCause?: SessionRuntimeIssueV1['failureCause'] }>
      >,
    ) => Promise<T>,
  ) => Promise<
    | Readonly<{ status: 'completed'; value: T }>
    | Readonly<{ status: 'blocked'; failureCause?: SessionRuntimeIssueV1['failureCause'] }>
  >;
  dispose: () => Promise<void>;
}> {
  let activeTarget = params.initialActiveTarget;
  let conversationHasMessages = params.conversation?.hasMessages === true;
  const isActivePromptModelSelection = (selection: SessionModelRef): boolean => {
    if (!sameSelection(activeTarget.selection, projectSessionModelTransitionRequestedSelectionV1(selection))) return false;
    if ('source' in selection && selection.source === 'connected_account') {
      return areConnectedAccountSessionModelRefsEqual(selection, activeTarget.connectedAccountSelection);
    }
    const activeTeam = readTeamRoute(activeTarget);
    if ('source' in selection && selection.source === 'team_resource') {
      return activeTeam?.modelId === selection.modelId && sameTeamResourceBinding(selection, activeTeam);
    }
    // An unqualified model operand cannot stand in for an opened Team or Connected Account source.
    return (activeTeam == null || activeTarget.selection.providerConnectionId !== null) && activeTarget.connectedAccountSelection === undefined
      && activeTarget.providerBinding?.source?.kind !== 'connected_account';
  };
  let runtimeReplacement: {
    target: AuthorizedSessionModelTransitionTarget;
    personalSelection?: SessionModelSelection;
  } | null = null;
  let observedAppliedTarget = params.initialActiveTargetConfirmed === false
    ? null : params.initialActiveTarget;
  let current: Proposal | null = null;
  let pending: Proposal | null = null;
  // The current proposal has handed its prompt over: its model is settled, and preparing
  // that prompt may still reopen the Agent.
  let promptHandedOver = false;
  let pumpPromise: Promise<void> | null = null;
  let transitionOrdinal = 0;
  let accepting = true;
  let disposed = false;
  let disposalPromise: Promise<void> | null = null;
  let reconciliationRequired = false;
  let reconciliationActiveSelection: ProviderBoundModelRef | null =
    activeTarget.selection;
  let reconciliationPublicationRefusal: Readonly<{
    reason: string;
    failureCause: SessionRuntimeIssueV1['failureCause'];
  }> | null = null;
  let reconciliationTargets: readonly AuthorizedSessionModelTransitionTarget[] =
    [];
  // The Provider's typed refusal that keeps this configured target unconfirmed:
  // its readback authorization or a later re-authorization was refused.
  // Reported to applied-target readers only; it never fences prompt admission.
  let confirmationRefusal: Readonly<{
    target: AuthorizedSessionModelTransitionTarget;
    failureCause: ActionFailureCauseV1;
  }> | null = null;
  const recordConfirmationRefusal = (
    target: AuthorizedSessionModelTransitionTarget,
    failureCause: SessionRuntimeIssueV1['failureCause'],
  ): void => {
    confirmationRefusal = failureCause?.actionCause ? { target, failureCause: failureCause.actionCause } : null;
  };
  let runtimeObservedDriftModelId: string | null = null;
  let readbackReconciliationRequested = false;
  let activeFenceEpochId: string | null = null;
  let unsubscribeRuntimeModelChanges: (() => void) | null = null;
  let expectedRuntimeEffect: ProviderBoundModelRef | null = null;
  let runtimeObservationRevision = 0;
  let latestRuntimeObservedModelId: string | null = null;
  let latestRuntimeSelectionCommitted = false;
  let stableActiveTargetEffect = false;
  let stableActiveTargetEffectSettled: Promise<void> | null = null;
  let publisherAuthorityUnavailable = false;
  // The Home didn't answer the last save of what runs. The restart or the next report writes what is current by then.
  let activeSaveOwed = false;
  let armedSelection: Readonly<{ ref: SessionModelRef; connectedAccountBinding?: QualifiedConnectedAccountPurposeBindingV1 }> | null = null;
  // An accepted configuration owns dispatch, but only runtime evidence owns
  // Running. Retain its prior materialization basis for model-only readback.
  let awaitingRuntimeConfirmation = params.initialActiveTargetConfirmed === false
    ? { basis: params.initialActiveTarget }
    : null;

  const readReconciliationFailure = (selection: ProviderBoundModelRef) => reconciliationFailure(
    reconciliationActiveSelection,
    selection,
    reconciliationPublicationRefusal?.reason,
    reconciliationPublicationRefusal?.failureCause,
  );

  // Keep the exact proof under the same owner that confirms or withdraws it.
  let publishedActiveProof: Readonly<{
    target: AuthorizedSessionModelTransitionTarget;
    evidence: 'runtime_apply' | 'runtime_readback';
  }> | null = null;
  /** An unanswered save says nothing about the running Agent, so it stops nothing. The Home's refusal still throws. */
  const saveOrOwe = async (save: () => Promise<void>): Promise<boolean> => {
    try {
      await save();
      activeSaveOwed = false;
      return true;
    } catch (error) {
      if (!classifyServerEndpointError(error).retryable) throw error;
      activeSaveOwed = true;
      return false;
    }
  };
  const publishActive = async (
    target: AuthorizedSessionModelTransitionTarget,
    evidence?: Parameters<typeof params.publishActive>[1],
  ): Promise<void> => {
    const proofEvidence = evidence === 'retained' ? publishedActiveProof?.evidence : evidence ?? 'runtime_apply';
    publishedActiveProof = null;
    if (await saveOrOwe(() => evidence === undefined ? params.publishActive(target) : params.publishActive(target, evidence))
      && evidence !== null && proofEvidence) publishedActiveProof = { target, evidence: proofEvidence };
  };
  const revokeActiveSelectionProof = async (selection: ProviderBoundModelRef): Promise<void> => {
    publishedActiveProof = null;
    await saveOrOwe(() => params.revokeActiveSelectionProof(selection));
  };

  const isCurrent = (): boolean =>
    !disposed
    && !publisherAuthorityUnavailable
    && params.isCurrentRun();

  const tryRevokeActiveSelectionProof =
    async (selection = activeTarget.selection): Promise<void> => {
      if (!isCurrent()) return;
      try {
        await revokeActiveSelectionProof(selection);
      } catch {
        // A retiring publisher cannot complete revocation. The current runner's
        // readback will replace its proof under the next publisher claim.
      }
    };

  const readAppliedTargetUnavailableReason = (): SessionAppliedModelTransitionUnavailableReason | null => {
    if (!accepting) return 'not_accepting';
    if (disposed) return 'disposed';
    if (publisherAuthorityUnavailable) return 'publisher_authority_unavailable';
    if (!params.isCurrentRun()) return 'run_not_current';
    if (reconciliationRequired) return 'reconciliation_required';
    if (runtimeObservedDriftModelId !== null) return 'runtime_model_drift';
    if (activeFenceEpochId !== null) return 'prompt_admission_fenced';
    if (current?.effectStarted === true) return 'runtime_effect_in_progress';
    if (observedAppliedTarget === null) return 'runtime_model_unconfirmed';
    return null;
  };

  const unavailableAppliedTarget = (
    reason: SessionAppliedModelTransitionUnavailableReason,
  ): SessionAppliedModelTransitionTarget =>
    reason === 'runtime_model_unconfirmed' && confirmationRefusal?.target === activeTarget
      ? { status: 'unavailable', reason, failureCause: confirmationRefusal.failureCause }
      : { status: 'unavailable', reason };

  const readAppliedTarget = async (): Promise<SessionAppliedModelTransitionTarget> => {
    const reason = readAppliedTargetUnavailableReason();
    if (reason) return unavailableAppliedTarget(reason);
    const target = observedAppliedTarget;
    if (target === null) return unavailableAppliedTarget('runtime_model_unconfirmed');
    const configuredTarget = activeTarget;
    const authorization = await targetAuthorizationStillCurrent(target);
    if (!authorization.current) {
      const reason = readAppliedTargetUnavailableReason();
      if (reason) return unavailableAppliedTarget(reason);
      if (observedAppliedTarget !== target || activeTarget !== configuredTarget) {
        return unavailableAppliedTarget('active_target_changed');
      }
      observedAppliedTarget = null;
      recordConfirmationRefusal(configuredTarget, authorization.failureCause);
      const refusal = unavailableAppliedTarget('runtime_model_unconfirmed');
      if (publishedActiveProof?.target === target) {
        await tryRevokeActiveSelectionProof(target.selection);
      }
      return refusal;
    }
    const result = await runWithCurrentPublisherPermit(async (): Promise<SessionAppliedModelTransitionTarget> => {
      const reason = readAppliedTargetUnavailableReason();
      if (reason) return unavailableAppliedTarget(reason);
      return observedAppliedTarget === target
        ? { status: 'applied', target }
        : { status: 'unavailable', reason: 'active_target_changed' };
    });
    return result.status === 'completed' ? result.value
      : unavailableAppliedTarget(readAppliedTargetUnavailableReason() ?? 'publisher_authority_unavailable');
  };

  let startupSettled = false;
  const stateChangeListeners = new Set<() => void>();
  const notifyStateChange = (): void => { for (const listener of [...stateChangeListeners]) listener(); };
  const waitForStateChange = (signal?: AbortSignal): Promise<void> => new Promise((resolve) => {
    const finish = (): void => {
      stateChangeListeners.delete(finish);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    stateChangeListeners.add(finish);
    signal?.addEventListener('abort', finish, { once: true });
  });
  /** Whether startup, a model change on its own, or the readback of a reported model can still settle the answer. */
  const childStartTargetIsPending = (): boolean => {
    const reason = readAppliedTargetUnavailableReason();
    if (reason === 'runtime_model_unconfirmed') {
      return confirmationRefusal?.target !== activeTarget && (!startupSettled || pumpPromise !== null);
    }
    // A change that carries a prompt ends with that prompt's own hand-over, which a Run of that same turn must not wait for.
    return (!startupSettled || current !== null && !current.runWithActiveSelection)
      && (reason === 'runtime_effect_in_progress' || reason === 'prompt_admission_fenced');
  };
  const readChildStartTarget = async (options?: Readonly<{
    waitForReady?: boolean; signal?: AbortSignal;
  }>): Promise<SessionAppliedModelTransitionTarget> => {
    while (options?.waitForReady && !options.signal?.aborted && childStartTargetIsPending()) {
      await waitForStateChange(options.signal);
    }
    options?.signal?.throwIfAborted();
    let applied = await readAppliedTarget();
    while (applied.status === 'unavailable' && applied.reason === 'active_target_changed') applied = await readAppliedTarget();
    const target = activeTarget;
    // An Agent that moved to another model by itself leaves the person's choice as it was: the child starts with that.
    const movedByItself = (): boolean => runtimeObservedDriftModelId !== null;
    const offersChosenModel = (reason: SessionAppliedModelTransitionUnavailableReason | null): boolean =>
      reason === 'runtime_model_unconfirmed' || reason === 'reconciliation_required' && movedByItself();
    if (applied.status === 'applied' || !offersChosenModel(applied.reason) || applied.failureCause
      || !startupSettled) return applied;
    const hasNoModelToReadBack = (): boolean => latestRuntimeObservedModelId === null || movedByItself();
    // The runtime reported a model that this owner has not read back yet.
    const readReportedModel = async (): Promise<SessionAppliedModelTransitionTarget> => {
      await reconcileRuntimeModel();
      return await readAppliedTarget();
    };
    if (!hasNoModelToReadBack() || !movedByItself() && readNonBlankOpaqueIdentifier(await params.readRuntimeModelId?.()) !== null) return await readReportedModel();
    const authorization = await targetAuthorizationStillCurrent(target);
    if (!authorization.current) {
      if (activeTarget === target) recordConfirmationRefusal(target, authorization.failureCause);
      return unavailableAppliedTarget(readAppliedTargetUnavailableReason() ?? 'active_target_changed');
    }
    const launched = await runWithCurrentPublisherPermit(async (): Promise<SessionAppliedModelTransitionTarget> => {
      const reason = readAppliedTargetUnavailableReason();
      return offersChosenModel(reason) && hasNoModelToReadBack() && activeTarget === target
        ? { status: 'applied', target }
        : unavailableAppliedTarget(reason ?? 'active_target_changed');
    });
    if (launched.status === 'completed' && launched.value.status === 'unavailable' && !hasNoModelToReadBack()) return await readReportedModel();
    return launched.status === 'completed' ? launched.value
      : unavailableAppliedTarget(readAppliedTargetUnavailableReason() ?? 'publisher_authority_unavailable');
  };
  const markStartupSettled = (): void => {
    startupSettled = true;
    notifyStateChange();
  };

  const runWithCurrentPublisherPermit = async <T>(
    localEffect: () => Promise<T>,
  ): Promise<
    | Readonly<{ status: 'completed'; value: T }>
    | Readonly<{ status: 'blocked'; unanswered?: true; failureCause?: SessionRuntimeIssueV1['failureCause'] }>
  > => {
    if (!isCurrent()) return { status: 'blocked' };
    let current: boolean;
    try {
      current = await params.checkCurrentPublisherAuthority();
    } catch (error) {
      // No answer is no refusal: this attempt fails and the next one asks again.
      return { status: 'blocked', unanswered: true, failureCause: projectSessionRuntimeFailureCause(error, 'turn_start') };
    }
    if (!current || !isCurrent()) {
      publisherAuthorityUnavailable = true;
      return { status: 'blocked' };
    }
    return {
      status: 'completed',
      // The exact-current check grants only this immediate local invocation.
      // There is deliberately no intervening await before custody is consumed.
      value: await localEffect(),
    };
  };

  const requireCurrentPublisherPermit = async <T>(
    localEffect: () => Promise<T>,
  ): Promise<T> => {
    const result = await runWithCurrentPublisherPermit(localEffect);
    if (result.status === 'blocked') {
      // Releasing an own hold and saving what runs need no answer first: sending asks again, and the Home checks each save.
      if (result.unanswered) return await localEffect();
      throw Object.assign(new Error('session_publisher_authority_lost'), {
        ...(result.failureCause ? { failureCause: result.failureCause } : {}),
      });
    }
    return result.value;
  };

  const completeSuperseded = (proposal: Proposal): void => {
    proposal.resolve(failure(
      'superseded',
      activeTarget.selection,
      proposal.selection,
    ));
  };

  const replacePending = (proposal: Proposal): void => {
    if (pending) {
      pending.superseded = true;
      completeSuperseded(pending);
    }
    pending = proposal;
  };

  const safelyApply = async (
    target: AuthorizedSessionModelTransitionTarget,
  ): Promise<SessionModelTransitionApplyResult> => {
    try {
      return await params.applyRuntime(target);
    } catch (error) {
      const { reason, failureCause } = projectSessionModelTransitionException(error, 'runtime_apply_failed');
      return {
        status: 'unproven',
        readbackAfterCompletion: true,
        reason,
        failureCause,
      };
    }
  };

  const targetAuthorizationStillCurrent = async (
    target: AuthorizedSessionModelTransitionTarget,
  ): Promise<Readonly<{ current: boolean; failureCause?: SessionRuntimeIssueV1['failureCause'] }>> => {
    if (target.selection.providerConnectionId === null && target.providerBinding === null) return { current: true };
    if (typeof target.revalidateBeforeEffect !== 'function') return { current: false };
    try {
      return { current: await target.revalidateBeforeEffect() };
    } catch (error) {
      return { current: false, failureCause: projectSessionRuntimeFailureCause(error, 'turn_start') };
    }
  };

  const publishConfiguredTarget = async (
    target: AuthorizedSessionModelTransitionTarget,
    basis = awaitingRuntimeConfirmation?.basis ?? activeTarget,
  ): Promise<void> => {
    await publishActive(target, null);
    if (!isCurrent()) throw new Error('session_publisher_authority_lost');
    const authorization = await targetAuthorizationStillCurrent(target);
    if (!authorization.current) {
      throw Object.assign(new Error('provider_authorization_changed_during_publication'), { failureCause: authorization.failureCause });
    }
    if (!isCurrent()) throw new Error('session_publisher_authority_lost');
    activeTarget = target;
    awaitingRuntimeConfirmation = { basis };
    if (observedAppliedTarget && (!runtimeModelIdReadbackCanProveTarget(basis, target)
      || !runtimeModelIdReadbackCanProveTarget(basis, observedAppliedTarget))) {
      observedAppliedTarget = null;
    }
    // Opening again on the model it had leaves a choice waiting for the next message in place.
    if (armedSelection && ('source' in armedSelection.ref && armedSelection.ref.source === 'connected_account'
      ? areConnectedAccountSessionModelRefsEqual(armedSelection.ref, target.connectedAccountSelection)
        && (armedSelection.connectedAccountBinding === undefined
          || sameStrictJsonValue(armedSelection.connectedAccountBinding, target.connectedAccountBinding))
      : sameSelection(projectSessionModelTransitionRequestedSelectionV1(armedSelection.ref), target.selection))) {
      armedSelection = null;
    }
    readbackReconciliationRequested = true;
  };

  const successfulProposalResult = (
    proposal: Proposal,
    status: 'applied' | 'already_active',
  ): SessionModelTransitionResultV1 => awaitingRuntimeConfirmation
    ? { ok: true, status: 'armed', activeSelection: awaitingRuntimeConfirmation.basis.selection,
        requestedSelection: proposal.selection }
    : { ok: true, status, activeSelection: activeTarget.selection };

  const clearActiveFence = async (): Promise<void> => {
    if (!activeFenceEpochId) return;
    const epochId = activeFenceEpochId;
    await requireCurrentPublisherPermit(
      async () => await params.clearPromptAdmission(epochId),
    );
    if (activeFenceEpochId === epochId) {
      activeFenceEpochId = null;
    }
  };

  const clearActiveFenceUnlessPendingSuccessor = async (): Promise<void> => {
    if (
      reconciliationRequired
      || (pending && accepting && isCurrent())
    ) return;
    await clearActiveFence();
  };

  const ensureActiveFence = async (): Promise<void> => {
    if (activeFenceEpochId) return;
    const epochId =
      `model-transition:${params.runId}:${++transitionOrdinal}`;
    await params.fencePromptAdmission(epochId);
    if (isCurrent()) {
      activeFenceEpochId = epochId;
    }
  };

  const settleBeforeRuntimeEffect = async (
    proposal: Proposal,
    result: SessionModelTransitionResultV1,
    unanswered = false,
  ): Promise<void> => {
    const retainFenceForPendingSuccessor =
      proposal.superseded
      && pending !== null
      && accepting
      && isCurrent();
    if (
      activeFenceEpochId
      && !retainFenceForPendingSuccessor
      && isCurrent()
    ) {
      try {
        await clearActiveFence();
      } catch {
        if (!isCurrent()) {
          proposal.resolve(failure(
            'owner_unavailable',
            activeTarget.selection,
            proposal.selection,
          ));
          return;
        }
        reconciliationRequired = true;
        reconciliationActiveSelection = activeTarget.selection;
        reconciliationTargets = [activeTarget];
        proposal.resolve(reconciliationFailure(
          reconciliationActiveSelection,
          proposal.selection,
          'prompt_fence_release_failed',
        ));
        return;
      }
    }
    if (unanswered && proposal.source === 'prompt') proposal.reject(unansweredByHome('failureCause' in result ? result.failureCause : undefined));
    else proposal.resolve(result);
  };

  const settleIfInterruptedBeforeRuntimeEffect = async (
    proposal: Proposal,
  ): Promise<boolean> => {
    if (!isCurrent() || !accepting) {
      await settleBeforeRuntimeEffect(proposal, failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
      ));
      return true;
    }
    if (reconciliationRequired) {
      proposal.resolve(reconciliationFailure(
        reconciliationActiveSelection,
        proposal.selection,
        'runtime_model_drift_observed',
      ));
      return true;
    }
    if (proposal.superseded) {
      await settleBeforeRuntimeEffect(proposal, failure(
        'superseded',
        activeTarget.selection,
        proposal.selection,
      ));
      return true;
    }
    return false;
  };

  const runPromptCustodyAfterSuccessfulTransition = async (
    proposal: Proposal,
    previousModel?: SessionModelRef,
  ): Promise<'not_requested' | 'completed' | 'settled'> => {
    const runWithActiveSelection = proposal.runWithActiveSelection;
    if (!runWithActiveSelection) return 'not_requested';

    // Prompt custody is an irreversible scheduler phase even when the target
    // was already active. A newer setting may become the latest pending
    // proposal, but it cannot replace this prompt between exact selection
    // activation and Provider acceptance.
    proposal.effectStarted = true;
    try {
      await ensureActiveFence();
    } catch (error) {
      proposal.resolve(failure(
        'apply_failed',
        activeTarget.selection,
        proposal.selection,
        projectSessionModelTransitionReason(
          error instanceof Error ? error.message : null,
          'prompt_fence_failed',
        ),
      ));
      return 'settled';
    }
    if (!isCurrent()) {
      proposal.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
      ));
      return 'settled';
    }
    if (reconciliationRequired || runtimeObservedDriftModelId !== null) {
      try {
        await ensureActiveFence();
      } catch {
        reconciliationRequired = true;
      }
      proposal.resolve(reconciliationFailure(
        reconciliationActiveSelection,
        proposal.selection,
        'runtime_model_drift_observed_before_prompt_custody',
      ));
      return 'settled';
    }

    const fenceEpochId = activeFenceEpochId;
    if (!fenceEpochId) {
      reconciliationRequired = true;
      reconciliationActiveSelection = activeTarget.selection;
      reconciliationTargets = [activeTarget];
      proposal.resolve(reconciliationFailure(
        reconciliationActiveSelection,
        proposal.selection,
        'prompt_fence_missing_before_custody_transfer',
      ));
      return 'settled';
    }
    let transferInvoked = false;
    const activeModel = previousModel && readTransitionModelRef(activeTarget);
    const modelChange = previousModel && activeModel && !isDeepStrictEqual(previousModel, activeModel)
      ? { from: previousModel, to: activeModel }
      : undefined;
    try {
      await runWithActiveSelection(async (dispatchOpts) => {
        if (transferInvoked) {
          throw new Error(
            'Prompt custody may consume its transition admission only once',
          );
        }
        try {
          const transfer = await runWithCurrentPublisherPermit(async () => {
            transferInvoked = true;
            promptHandedOver = true;
            conversationHasMessages = true;
            return await params.transferPromptAdmission(
              fenceEpochId,
              dispatchOpts,
            );
          });
          if (transfer.status === 'blocked') {
            if (transfer.unanswered) throw unansweredByHome(transfer.failureCause);
            throw Object.assign(new Error('session_publisher_authority_lost'), {
              ...(transfer.failureCause ? { failureCause: transfer.failureCause } : {}),
            });
          }
          return transfer.value;
        } finally {
          promptHandedOver = false;
          // The transfer owner consumes this exact admission on dispatch
          // success, cancellation, and Provider error.
          if (
            transferInvoked
            && activeFenceEpochId === fenceEpochId
          ) {
            activeFenceEpochId = null;
          }
        }
      }, modelChange);
    } catch (error) {
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return 'settled';
      }
      if (!transferInvoked) {
        try {
          await clearActiveFence();
        } catch {
          reconciliationRequired = true;
          reconciliationActiveSelection = activeTarget.selection;
          reconciliationTargets = [activeTarget];
        }
      }
      proposal.reject(error);
      return 'settled';
    }
    if (!transferInvoked) {
      try {
        await clearActiveFence();
      } catch {
        reconciliationRequired = true;
        reconciliationActiveSelection = activeTarget.selection;
        reconciliationTargets = [activeTarget];
      }
      proposal.reject(new Error(
        'Prompt custody callback did not consume the transition admission',
      ));
      return 'settled';
    }
    if (!isCurrent()) {
      proposal.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
      ));
      return 'settled';
    }
    if (reconciliationRequired || runtimeObservedDriftModelId !== null) {
      try {
        await ensureActiveFence();
      } catch {
        reconciliationRequired = true;
      }
      proposal.resolve(reconciliationFailure(
        reconciliationActiveSelection,
        proposal.selection,
        'runtime_model_drift_observed_during_prompt_custody',
      ));
      return 'settled';
    }
    return 'completed';
  };

  const publishConfirmedAppliedTarget = async (
    proposal: Proposal,
    target: AuthorizedSessionModelTransitionTarget,
    evidence: 'retained' | 'runtime_readback',
    failureCause?: SessionRuntimeIssueV1['failureCause'],
  ): Promise<Readonly<{ recovered: boolean; failureCause?: SessionRuntimeIssueV1['failureCause'] }>> => {
    const settleContradictoryReadback = async (
      reason: string,
    ): Promise<Readonly<{ recovered: boolean; failureCause?: SessionRuntimeIssueV1['failureCause'] }>> => {
      reconciliationRequired = true;
      reconciliationActiveSelection = null;
      reconciliationTargets = [];
      try {
        await ensureActiveFence();
      } catch {
        reconciliationRequired = true;
      }
      proposal.resolve(reconciliationFailure(
        null,
        proposal.selection,
        reason,
        failureCause,
      ));
      return { recovered: true };
    };
    const readbackObservationRevision = runtimeObservationRevision;
    if (evidence === 'runtime_readback') {
      if (!params.readRuntimeModelId) return { recovered: false };
      let modelId: string | null;
      try {
        const rawModelId = await params.readRuntimeModelId();
        modelId = readNonBlankOpaqueIdentifier(rawModelId);
      } catch (error) {
        return { recovered: false, failureCause: projectSessionRuntimeFailureCause(error, 'turn_start') };
      }
      if (modelId !== target.selection.modelId) return { recovered: false };
      if (!runtimeModelIdReadbackCanProveTarget(awaitingRuntimeConfirmation?.basis ?? activeTarget, target)) {
        return { recovered: false };
      }
    }
    if (!isCurrent()) {
      proposal.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
      ));
      return { recovered: true };
    }
    if (
      runtimeObservedDriftModelId !== null
      || reconciliationRequired
      || (
        runtimeObservationRevision !== readbackObservationRevision
        && latestRuntimeObservedModelId !== target.selection.modelId
      )
    ) {
      return await settleContradictoryReadback(
        'runtime_model_drift_observed_during_readback',
      );
    }
    const revalidationObservationRevision = runtimeObservationRevision;
    const authorization = await targetAuthorizationStillCurrent(target);
    if (!authorization.current) {
      return { recovered: false, failureCause: authorization.failureCause };
    }
    if (!isCurrent()) {
      proposal.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
      ));
      return { recovered: true };
    }
    if (
      runtimeObservedDriftModelId !== null
      || reconciliationRequired
      || (
        runtimeObservationRevision !== revalidationObservationRevision
        && latestRuntimeObservedModelId !== target.selection.modelId
      )
    ) {
      return await settleContradictoryReadback(
        'runtime_model_drift_observed_during_readback_revalidation',
      );
    }
    if (evidence === 'retained') {
      if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return { recovered: true };
      proposal.effectStarted = true;
    }
    try {
      await publishActive(target, evidence);
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return { recovered: true };
      }
      if (runtimeObservedDriftModelId !== null || reconciliationRequired) {
        return await settleContradictoryReadback(
          'runtime_model_drift_observed_during_readback_publication',
        );
      }
      const publicationAuthorization = await targetAuthorizationStillCurrent(target);
      if (!publicationAuthorization.current) {
        failureCause = publicationAuthorization.failureCause ?? failureCause;
        return await settleContradictoryReadback(
          'provider_authorization_changed_during_readback_publication',
        );
      }
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return { recovered: true };
      }
      if (runtimeObservedDriftModelId !== null || reconciliationRequired) {
        return await settleContradictoryReadback(
          'runtime_model_drift_observed_during_readback_publication_revalidation',
        );
      }
      const previousModel = proposal.runWithActiveSelection ? readTransitionModelRef(activeTarget) : undefined;
      activeTarget = target;
      observedAppliedTarget = target;
      awaitingRuntimeConfirmation = null;
      armedSelection = null;
      const promptCustody =
        await runPromptCustodyAfterSuccessfulTransition(proposal, previousModel);
      if (promptCustody === 'settled') return { recovered: true };
      if (promptCustody === 'not_requested') {
        await clearActiveFenceUnlessPendingSuccessor();
      }
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return { recovered: true };
      }
      if (runtimeObservedDriftModelId !== null || reconciliationRequired) {
        return await settleContradictoryReadback(
          'runtime_model_drift_observed_during_readback_fence_release',
        );
      }
      proposal.resolve({
        ok: true,
        status: 'applied',
        activeSelection: activeTarget.selection,
      });
      return { recovered: true };
    } catch (error) {
      reconciliationRequired = true;
      reconciliationActiveSelection = target.selection;
      reconciliationTargets = [target];
      reconciliationPublicationRefusal = {
        reason: 'runtime_readback_publication_failed',
        failureCause: projectActiveModelPublicationFailureCause(error) ?? failureCause,
      };
      proposal.resolve(readReconciliationFailure(proposal.selection));
      return { recovered: true };
    }
  };

  const processProposal = async (proposal: Proposal): Promise<void> => {
    if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
    if (reconciliationRequired) {
      proposal.resolve(readReconciliationFailure(proposal.selection));
      return;
    }
    if (proposal.expected) {
      const expected = proposal.expected;
      const scope = params.ownerScope;
      if (expected.owner !== 'active' || !scope || expected.runId !== params.runId
        || expected.scope.serverId !== scope.serverId
        || expected.scope.accountId !== scope.accountId
        || expected.scope.sessionId !== scope.sessionId
        || !sameSelection(expected.selection, activeTarget.selection)) {
        await settleBeforeRuntimeEffect(proposal, failure('superseded', activeTarget.selection, proposal.selection));
        return;
      }
    }
    if (proposal.captureBefore && !params.ownerScope) {
      await settleBeforeRuntimeEffect(proposal, failure('unsupported', activeTarget.selection, proposal.selection, 'exact_model_mutation_scope_unavailable'));
      return;
    }
    if ((proposal.captureBefore || proposal.expected) && observedAppliedTarget === null) {
      await settleBeforeRuntimeEffect(proposal, failure('unsupported', activeTarget.selection,
        proposal.selection, 'exact_model_mutation_requires_confirmed_runtime'));
      return;
    }
    let target: AuthorizedSessionModelTransitionTarget;
    // Preserve explicit V2 source identity through admission. Legacy tuples
    // may retain the already opened Team source, but cannot select a new one.
    const explicitModel = 'source' in proposal.modelRef ? { v: 2 as const, updatedAt: 0, ref: proposal.modelRef } : null;
    const retainedIntent = proposal.source === 'prompt'
      || (proposal.source === 'metadata' && proposal.reuseInitialAdmission === true)
      ? params.readModelSelectionIntent() : null;
    const retainedV2Ref = retainedIntent?.v === 2 ? retainedIntent.ref : null;
    const desiredModel = explicitModel?.ref ?? retainedV2Ref;
    const connectedAccountSelection = desiredModel?.source === 'connected_account' ? desiredModel : null;
    // The durable intent names a purpose. The armed choice also knows the exact account the person picked.
    const connectedAccountBinding = proposal.connectedAccountBinding ?? (isDeepStrictEqual(armedSelection?.ref, connectedAccountSelection)
      ? armedSelection?.connectedAccountBinding : undefined);
    const armProposal = () => ({ ref: proposal.modelRef, connectedAccountBinding });
    const matchesConnectedAccountRoute = (target: AuthorizedSessionModelTransitionTarget) => connectedAccountSelection !== null
      && target.connectedAccountSelection !== undefined
      && areConnectedAccountSessionModelRefsEqual({
        ...target.connectedAccountSelection,
        modelId: connectedAccountSelection.modelId,
        // A single own account can offer compatible models over several gateway endpoints.
        // The daemon validates and materializes the picked endpoint before the next prompt.
        endpointTemplateId: target.connectedAccountBinding?.target.kind === 'account'
          ? connectedAccountSelection.endpointTemplateId : target.connectedAccountSelection.endpointTemplateId,
      }, connectedAccountSelection)
      && (connectedAccountBinding === undefined
        || sameStrictJsonValue(target.connectedAccountBinding, connectedAccountBinding));
    const sameConnectedAccountRoute = matchesConnectedAccountRoute(activeTarget);
    const carriesActiveConnectedAccountSelection = sameConnectedAccountRoute
      && areConnectedAccountSessionModelRefsEqual(activeTarget.connectedAccountSelection, connectedAccountSelection);
    const reopenedConnectedAccountBinding = sameConnectedAccountRoute
      ? carriesActiveConnectedAccountSelection ? undefined : activeTarget.connectedAccountBinding
        : matchesConnectedAccountRoute(params.initialActiveTarget) ? params.initialActiveTarget.connectedAccountBinding : undefined;
    const reopensConnectedAccount = reopenedConnectedAccountBinding !== undefined;
    // A gateway whose pool runs on a shared Team account opened that account, not itself.
    const activeTeam = readTeamRoute(activeTarget);
    // Read before anything closes: a closed Agent no longer says which account it had opened.
    const workingModelRef = readTransitionModelRef(activeTarget, activeTeam ?? null);
    const sharedGatewayId = activeTeam != null ? activeTarget.selection.providerConnectionId : null;
    const staysOnSharedGateway = sharedGatewayId !== null && proposal.selection.providerConnectionId === sharedGatewayId;
    const carriesSharedGateway = staysOnSharedGateway && sameSelection(activeTarget.selection, proposal.selection);
    const requiresConnectedAccountRestart = (connectedAccountSelection !== null && !carriesActiveConnectedAccountSelection && !reopensConnectedAccount)
      || (staysOnSharedGateway && !carriesSharedGateway);
    // The Agent's own sign-in needs a full start when the Provider took custody
    // of the account or the launch omitted its credentials.
    const leavesConnectedAccountForNative = (activeTarget.providerBinding?.source?.kind === 'connected_account'
        || activeTarget.connectedAccountSelection !== undefined || sharedGatewayId !== null
        || (activeTarget.selection.providerConnectionId !== null && params.startLeftAccountOut?.() === true))
      && connectedAccountSelection === null && desiredModel?.source !== 'team_resource'
      && proposal.selection.providerConnectionId === null
      && !sameSelection(activeTarget.selection, proposal.selection);
    if (leavesConversationWithProvider(params.conversation?.agentId, {
      ranOnProvider: activeTarget.selection.providerConnectionId !== null || activeTarget.providerBinding !== null
        || activeTarget.connectedAccountSelection !== undefined,
      hasMessages: conversationHasMessages,
      toOwnSignIn: connectedAccountSelection === null && desiredModel?.source !== 'team_resource'
        && proposal.selection.providerConnectionId === null,
    })) {
      const { status, reason, failureCause } = AGENT_CONVERSATION_STAYS_WITH_PROVIDER_REFUSAL;
      await settleBeforeRuntimeEffect(proposal, failure(status, activeTarget.selection, proposal.selection, reason, failureCause));
      return;
    }
    const canReopenOnOwnSignIn = params.startedInTerminal === true
      && activeTarget.connectedAccountSelection !== undefined && sharedGatewayId === null;
    if ((requiresConnectedAccountRestart || (leavesConnectedAccountForNative && !canReopenOnOwnSignIn)) && proposal.source === 'prompt') {
      await settleBeforeRuntimeEffect(proposal, failure('restart_required', activeTarget.selection,
        proposal.selection, 'provider_binding_changed'));
      return;
    }
    // The reopen prepares the own Provider only when it is told which one the person picked.
    const leavesTeamForProvider = activeTeam != null && desiredModel?.source !== 'team_resource'
      && proposal.selection.providerConnectionId !== null && !staysOnSharedGateway;
    const requiresTeamReopen = explicitModel?.ref.source === 'team_resource'
      && !sameTeamResourceBinding(explicitModel.ref, activeTeam);
    let carriesActiveTeamSelection = false;
    if (proposal.source === 'prompt'
      && proposal.selection.providerConnectionId === null
      && desiredModel?.source === 'team_resource'
      && desiredModel.agentTargetKey === proposal.selection.agentTargetKey
      && desiredModel.modelId === proposal.selection.modelId) {
      if (!explicitModel && (!sameTeamResourceBinding(desiredModel, activeTeam)
        || (!sameSelection(activeTarget.selection, proposal.selection)
          && desiredModel.deliveryMode !== 'brokered'))) {
        // A newly selected Team source is waiting for restart. Its V1 prompt
        // projection cannot authorize either the old source or native execution.
        await settleBeforeRuntimeEffect(proposal, failure('restart_required', activeTarget.selection,
          proposal.selection, 'team_resource_binding_changed'));
        return;
      }
      carriesActiveTeamSelection = sameTeamResourceBinding(desiredModel, activeTeam);
    }
    const carriesRetainedTeamIntent = carriesActiveTeamSelection
      && desiredModel?.source === 'team_resource'
      && retainedV2Ref?.source === 'team_resource'
      && retainedV2Ref.modelId === proposal.selection.modelId
      && sameTeamResourceBinding(retainedV2Ref, activeTeam)
      && resolveRetainedTeamProviderBindingRevisionV1(desiredModel, retainedV2Ref) !== null;
    const carriesRetainedConnectedAccountIntent = (carriesActiveConnectedAccountSelection || reopensConnectedAccount)
      && retainedV2Ref?.source === 'connected_account'
      && areConnectedAccountSessionModelRefsEqual(connectedAccountSelection, retainedV2Ref);
    const carriesRetainedPersonalIntent = retainedIntent !== null
      && (desiredModel === null || desiredModel.source === 'native' || desiredModel.source === 'account_provider_connection')
      && (retainedV2Ref === null || retainedV2Ref.source === 'native' || retainedV2Ref.source === 'account_provider_connection')
      && isActivePromptModelSelection(retainedIntent.ref)
      && sameSelection(projectSessionModelTransitionRequestedSelectionV1(retainedIntent.ref), proposal.selection);
    const promptCarriesDurableIntent = proposal.source === 'prompt'
      && (armedSelection === null || isDeepStrictEqual(armedSelection.ref, proposal.modelRef))
      && (carriesRetainedTeamIntent || carriesRetainedConnectedAccountIntent || carriesRetainedPersonalIntent);
    // The composer can echo the selection already admitted for this runtime on
    // every turn. Prompt custody still owns the effect on that runtime.
    const promptEchoesActiveTarget = proposal.source === 'prompt'
      && (carriesActiveConnectedAccountSelection
        || (carriesActiveTeamSelection && sameSelection(activeTarget.selection, proposal.selection))
        || (promptCarriesDurableIntent
          && carriesRetainedPersonalIntent
          && activeTarget.providerBinding != null
          && activeTarget.runtimeBindingBasis != null
          && (activeTarget.runtimeBindingBasis.deployment.kind === 'managedLocal'
            || isDeepStrictEqual(retainedIntent?.ref, proposal.modelRef))
          && isActivePromptModelSelection(proposal.modelRef)
          && proposal.restartRuntime?.required !== true));
    // Startup metadata echoes the Provider already admitted by the launch
    // handoff. Runtime readback does not make that echo a new admission.
    const carriesOpenedSelection = proposal.reuseInitialAdmission === true
      && proposal.source === 'metadata'
      && activeTarget === params.initialActiveTarget
      && (activeTarget.providerBinding != null
        || (desiredModel?.source === 'team_resource'
          && sameTeamResourceBinding(desiredModel, activeTeam)))
      && sameSelection(activeTarget.selection, proposal.selection)
      && proposal.callerInputConstraints === undefined;
    try {
      if (requiresConnectedAccountRestart || reopensConnectedAccount) {
        target = {
          selection: proposal.selection, policy: 'restart_session', providerBinding: null,
          sessionBindingMetadata: null, runtimeBindingBasis: null, revalidateBeforeEffect: async () => false,
          ...(reopensConnectedAccount && connectedAccountSelection ? {
            connectedAccountSelection, connectedAccountBinding: reopenedConnectedAccountBinding,
          } : {}),
        };
      } else {
        target = promptEchoesActiveTarget || carriesSharedGateway
          || (proposal.source !== 'prompt' && carriesActiveConnectedAccountSelection)
          || carriesOpenedSelection ? activeTarget
          : await params.authorize(proposal.selection, proposal.callerInputConstraints);
      }
      if (leavesConnectedAccountForNative && canReopenOnOwnSignIn) {
        target = { ...target, policy: 'restart_session' };
      }
      if ((carriesActiveTeamSelection && target !== activeTarget)
        || requiresTeamReopen) {
        // The broker materialization is model-bound even when the Agent can
        // otherwise update native models live. Reopen it at this turn boundary.
        target = { ...target, policy: 'restart_session', readAppliedTeamCredentialModel: activeTarget.readAppliedTeamCredentialModel };
      }
    } catch (error) {
      if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
      const { reason, failureCause } = projectSessionModelTransitionException(error, 'model_transition_authorization_failed');
      await settleBeforeRuntimeEffect(proposal, failure(
        'unsupported',
        activeTarget.selection,
        proposal.selection,
        reason,
        failureCause,
      ));
      return;
    }
    if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
    if (!sameSelection(target.selection, proposal.selection)) {
      await settleBeforeRuntimeEffect(proposal, failure(
        'unsupported',
        activeTarget.selection,
        proposal.selection,
        'authorized_selection_mismatch',
      ));
      return;
    }
    if (target.policy === 'unsupported') {
      await settleBeforeRuntimeEffect(proposal, failure(
        'unsupported',
        activeTarget.selection,
        proposal.selection,
      ));
      return;
    }
    if (proposal.captureBefore && target.policy !== 'live') {
      await settleBeforeRuntimeEffect(proposal, failure('unsupported', activeTarget.selection, proposal.selection, 'exact_model_mutation_requires_live_transition'));
      return;
    }
    if (proposal.captureBefore) proposal.capturedBefore = activeTarget.selection;

    // Publish only new intent. Even an active selection needs a write if
    // selecting it cancels a different durable restart proposal.
    if (proposal.source !== 'metadata' && !promptCarriesDurableIntent) {
      // A durable CAS that has started must finish, but it is not the runtime
      // effect boundary. A newer proposal may still supersede this one; the
      // newer CAS runs afterward so accepted intent order remains preserved.
      try {
        const publication = proposal.expected || proposal.capturedBefore
          ? await params.publishIntent(proposal.modelRef,
            proposal.expected ? { selection: proposal.expected.selection, updatedAt: proposal.expected.updatedAt } : undefined,
            proposal.capturedBefore)
          : await params.publishIntent(proposal.modelRef);
        if (!publication.accepted) {
          await settleBeforeRuntimeEffect(proposal, failure(
            'superseded',
            activeTarget.selection,
            proposal.selection,
            'accepted_intent_was_superseded',
          ));
          return;
        }
        proposal.committedIntentUpdatedAt = publication.updatedAt;
        if (publication.unsaved) proposal.intentUnsaved = true;
      } catch (error) {
        if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
        await settleBeforeRuntimeEffect(proposal, failure(
          'apply_failed',
          activeTarget.selection,
          proposal.selection,
          projectSessionModelTransitionReason(
            error instanceof Error ? error.message : null,
            'intent_publication_failed',
          ),
          projectSessionRuntimeFailureCause(error, 'turn_start'),
        ), classifyServerEndpointError(error).retryable);
        return;
      }
    }
    if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
    if (pending && !pending.captureBefore && !pending.expected) {
      proposal.superseded = true;
      await settleBeforeRuntimeEffect(proposal, failure(
        'superseded',
        activeTarget.selection,
        proposal.selection,
        'newer_intent_pending_before_runtime_effect',
      ));
      return;
    }

    const runtimeClosed = params.getRuntimeLifetimeSignal?.()?.aborted === true;
    const sameOpenedTarget = !requiresConnectedAccountRestart
      && !requiresTeamReopen
      && sameAuthorizedTarget(activeTarget, target);
    const retainsOpenedTarget = !runtimeClosed && sameOpenedTarget;
    if (
      proposal.restartRuntime?.required !== true
      && retainsOpenedTarget
      && samePublishedActiveFacts(activeTarget, target)
    ) {
      armedSelection = null;
      const promptCustody =
        await runPromptCustodyAfterSuccessfulTransition(proposal);
      if (promptCustody === 'settled') return;
      if (promptCustody === 'completed') {
        proposal.resolve(successfulProposalResult(proposal, 'already_active'));
        return;
      }
      await settleBeforeRuntimeEffect(proposal, successfulProposalResult(proposal, 'already_active'));
      return;
    }

    if (target.policy === 'restart_session' && !proposal.restartRuntime
      && !reopensConnectedAccount && !(runtimeClosed && sameOpenedTarget)) {
      armedSelection = armProposal();
      // The admitted selection itself needs a restart only when its Provider
      // binding changed after admission (endpoint/credential/re-consent). Name
      // that closed Provider refusal so callers present its restart recovery.
      await settleBeforeRuntimeEffect(proposal, failure(
        'restart_required',
        activeTarget.selection,
        proposal.selection,
        requiresConnectedAccountRestart || sameSelection(activeTarget.selection, proposal.selection) ? 'provider_binding_changed' : undefined,
      ));
      return;
    }

    if (proposal.applyTiming === 'next_prompt' || ((reopensConnectedAccount || runtimeClosed) && !proposal.restartRuntime)
      || (proposal.source === 'metadata' && armedSelection && isDeepStrictEqual(armedSelection.ref, proposal.modelRef))) {
      armedSelection = armProposal();
      await settleBeforeRuntimeEffect(proposal, { ok: true, status: 'armed',
        activeSelection: activeTarget.selection, requestedSelection: proposal.selection });
      return;
    }
    if (armedSelection && !isDeepStrictEqual(armedSelection.ref, proposal.modelRef)) armedSelection = null;

    const previousTarget = activeTarget;
    const previousModel = proposal.runWithActiveSelection ? readTransitionModelRef(previousTarget) : undefined;
    if (!activeFenceEpochId) {
      const epochId =
        `model-transition:${params.runId}:${++transitionOrdinal}`;
      try {
        await params.fencePromptAdmission(epochId);
        activeFenceEpochId = epochId;
      } catch (error) {
        if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
        await settleBeforeRuntimeEffect(proposal, failure(
          'apply_failed',
          activeTarget.selection,
          proposal.selection,
          projectSessionModelTransitionReason(
            error instanceof Error ? error.message : null,
            'prompt_fence_failed',
          ),
        ));
        return;
      }
    }
    if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;

    // Restart-only targets have no materialized binding yet. The replacement
    // factory admits that binding before apply/publication; checking the
    // unopened target here would refuse every changed model before restart.
    if (target.policy !== 'restart_session'
      && (target.selection.providerConnectionId !== null || target.providerBinding !== null)) {
      const authorizationStillCurrent =
        await targetAuthorizationStillCurrent(target);
      if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
      if (!authorizationStillCurrent.current) {
        try {
          await clearActiveFence();
        } catch {
          if (!isCurrent()) {
            proposal.resolve(failure(
              'owner_unavailable',
              activeTarget.selection,
              proposal.selection,
            ));
            return;
          }
          reconciliationRequired = true;
          reconciliationActiveSelection = activeTarget.selection;
          reconciliationTargets = [activeTarget];
          proposal.resolve(reconciliationFailure(
            reconciliationActiveSelection,
            proposal.selection,
            'prompt_fence_release_failed',
          ));
          return;
        }
        if (!isCurrent()) {
          proposal.resolve(failure(
            'owner_unavailable',
            activeTarget.selection,
            proposal.selection,
          ));
          return;
        }
        proposal.resolve(failure(
          'apply_failed',
          activeTarget.selection,
          proposal.selection,
          'provider_authorization_changed_before_effect',
          authorizationStillCurrent.failureCause,
        ));
        return;
      }
    }

    if (await settleIfInterruptedBeforeRuntimeEffect(proposal)) return;
    const restart = proposal.restartRuntime;
    const refreshesOpenedRestartTarget =
      target.policy === 'restart_session' && restart?.required !== true && retainsOpenedTarget;
    const retainsExactProof = refreshesOpenedRestartTarget
      && awaitingRuntimeConfirmation === null
      && observedAppliedTarget === activeTarget
      && samePublishedActiveFacts(activeTarget, target, true);
    const refresh = refreshesOpenedRestartTarget
      ? await runWithCurrentPublisherPermit(async () => {
        if (!retainsExactProof) proposal.effectStarted = true;
        return await publishConfirmedAppliedTarget(proposal, target, retainsExactProof ? 'retained' : 'runtime_readback');
      })
      : null;
    if (refresh?.status === 'completed') {
      if (refresh.value.recovered) return;
      if (retainsExactProof) {
        await settleBeforeRuntimeEffect(proposal, failure(
          'apply_failed',
          activeTarget.selection,
          proposal.selection,
          'provider_authorization_changed_before_effect',
          refresh.value.failureCause,
        ));
        return;
      }
    }

    let forwardEffectObservationRevision = runtimeObservationRevision;
    let confirmationBasis = awaitingRuntimeConfirmation?.basis ?? previousTarget;
    let replacementLifetimeEnded = false;
    // Unproven readback can fall back to a restart. Admit that runtime effect
    // under the current publisher because the readback has awaited its owner.
    const permittedApply = refresh?.status === 'blocked' ? refresh : await runWithCurrentPublisherPermit(async () => {
      // This immediate invocation is the runtime-effect boundary. From this
      // synchronous point onward, the operation must reconcile the effect it
      // may have caused.
      proposal.effectStarted = true;
      forwardEffectObservationRevision = runtimeObservationRevision;
      expectedRuntimeEffect = target.selection;
      let applied: SessionModelTransitionApplyResult = target.policy === 'restart_session' || runtimeClosed || restart?.required === true
        ? { status: 'requires_restart' as const }
        : await safelyApply(target);
      if (applied.status === 'requires_restart' && restart) {
        runtimeReplacement = { target };
        if (reopensConnectedAccount && connectedAccountSelection) {
          runtimeReplacement.personalSelection = {
            v: 2, ref: connectedAccountSelection,
            updatedAt: proposal.committedIntentUpdatedAt ?? retainedIntent?.updatedAt ?? 0,
          };
        } else if (!connectedAccountSelection && (!activeTeam || leavesTeamForProvider) && !requiresTeamReopen) {
          runtimeReplacement.personalSelection = {
            v: 1, ref: target.selection,
            updatedAt: proposal.committedIntentUpdatedAt ?? retainedIntent?.updatedAt ?? 0,
          };
        }
        try {
          await restart.run();
          // Admission supplies the successor's binding. Its model readback belongs to that route.
          if (runtimeReplacement.target !== target) confirmationBasis = runtimeReplacement.target;
          target = runtimeReplacement.target;
          applied = await safelyApply(target);
        } catch (error) {
          const lifetimeEnded = params.getRuntimeLifetimeSignal?.()?.aborted === true;
          const { offersRestart, reason, failureCause } = projectSessionModelTransitionException(error, 'runtime_apply_failed');
          applied = {
            status: 'unproven',
            readbackAfterCompletion: !lifetimeEnded,
            reason, failureCause,
          };
          if (lifetimeEnded) {
            observedAppliedTarget = null;
            awaitingRuntimeConfirmation = null;
            try {
              await revokeActiveSelectionProof(activeTarget.selection);
              // Evidence from the retired runtime cannot prove a live apply or
              // keep later input behind reconciliation. It must reopen first.
              replacementLifetimeEnded = true;
              runtimeObservedDriftModelId = null;
              applied = { ...applied, status: offersRestart ? 'requires_restart' : 'failed' };
            } catch {
              // Keep the model fence when withdrawing old active proof fails;
              // retain the original replacement cause for the failed prompt.
            }
          }
        } finally {
          runtimeReplacement = null;
        }
      }
      return applied;
    });
    if (permittedApply.status === 'blocked') {
      if (permittedApply.unanswered) {
        return await settleBeforeRuntimeEffect(proposal,
          failure('owner_unavailable', activeTarget.selection, proposal.selection, undefined, permittedApply.failureCause), true);
      }
      proposal.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
        undefined,
        permittedApply.failureCause,
      ));
      return;
    }
    const applied = permittedApply.value;
    if (!isCurrent()) {
      proposal.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
      ));
      return;
    }
    if (
      !replacementLifetimeEnded
      && applied.status !== 'applied'
      && applied.status !== 'deferred'
      && applied.status !== 'unproven'
      && runtimeObservationRevision !== forwardEffectObservationRevision
      && latestRuntimeObservedModelId === target.selection.modelId
    ) {
      runtimeObservedDriftModelId = target.selection.modelId;
      reconciliationRequired = true;
      reconciliationActiveSelection = null;
      reconciliationTargets = [target, previousTarget];
      proposal.resolve(reconciliationFailure(
        null,
        proposal.selection,
        'runtime_effect_observed_after_failed_apply',
        applied.failureCause,
      ));
      return;
    }
    if (runtimeObservedDriftModelId !== null) {
      proposal.resolve(reconciliationFailure(
        null,
        proposal.selection,
        'runtime_model_drift_observed_during_transition',
        'failureCause' in applied ? applied.failureCause : undefined,
      ));
      return;
    }
    if (applied.status === 'unproven') {
      const readback = applied.readbackAfterCompletion === true
        ? await publishConfirmedAppliedTarget(proposal, target, 'runtime_readback', applied.failureCause)
        : null;
      if (readback?.recovered) return;
      reconciliationRequired = true;
      reconciliationActiveSelection = null;
      reconciliationTargets = [target];
      proposal.resolve(reconciliationFailure(
        reconciliationActiveSelection,
        proposal.selection,
        applied.reason ?? 'runtime_model_transition_outcome_unproven',
        readback?.failureCause ?? applied.failureCause,
      ));
      return;
    }
    if (applied.status !== 'applied' && applied.status !== 'deferred') {
      if (applied.status === 'requires_restart') armedSelection = armProposal();
      const promptRefused = applied.status !== 'requires_restart' && proposal.source === 'prompt';
      if (replacementLifetimeEnded && activeTeam) {
        // The next reopen returns to the account that worked, until an Agent is open again and names its own.
        const { readAppliedTeamCredentialModel } = activeTarget;
        activeTarget = { ...activeTarget, readAppliedTeamCredentialModel: () => {
          const opened = readAppliedTeamCredentialModel?.();
          return opened === undefined ? activeTeam : opened;
        } };
      }
      // A choice picked before this message was saved then; this message only carries it.
      const refusedIntentUpdatedAt = proposal.committedIntentUpdatedAt
        ?? (promptCarriesDurableIntent ? retainedIntent?.updatedAt : undefined);
      const refusedAnotherChoice = !carriesActiveTeamSelection && !carriesActiveConnectedAccountSelection
        && !isDeepStrictEqual(workingModelRef, proposal.modelRef);
      // A command may instead leave its choice armed for the next message, which then decides.
      const choiceRefused = promptRefused || (applied.status !== 'requires_restart' && proposal.source === 'command'
        && !isDeepStrictEqual(armedSelection?.ref, proposal.modelRef));
      let teamAccountNotRestored = false;
      if (choiceRefused && refusedAnotherChoice && refusedIntentUpdatedAt !== undefined) {
        try {
          // The refusal consumed this choice. Put the model and account that worked
          // back only while this proposal still owns the durable selection.
          const restored = await params.publishIntent(workingModelRef, {
            selection: proposal.selection, updatedAt: refusedIntentUpdatedAt,
          });
          if (restored.accepted) armedSelection = null;
        } catch {
          // The refusal stays the answer; the saved choice remains the refused one until another is picked.
          // The Home gives a Team account in this form only to a new Session, so the answer says how to go on.
          teamAccountNotRestored = 'source' in workingModelRef && workingModelRef.source === 'team_resource'
            && workingModelRef.deliveryMode === 'vendor-native';
        }
      }
      try {
        await clearActiveFenceUnlessPendingSuccessor();
      } catch {
        if (!isCurrent()) {
          proposal.resolve(failure(
            'owner_unavailable',
            activeTarget.selection,
            proposal.selection,
          ));
          return;
        }
        reconciliationRequired = true;
        reconciliationActiveSelection = activeTarget.selection;
        reconciliationTargets = [activeTarget];
        proposal.resolve(reconciliationFailure(
          reconciliationActiveSelection,
          proposal.selection,
          'prompt_fence_release_failed',
          applied.failureCause,
        ));
        return;
      }
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return;
      }
      const result = failure(
        applied.status === 'requires_restart' ? 'restart_required'
          : teamAccountNotRestored ? 'team_account_not_restored' : 'apply_failed',
        activeTarget.selection,
        proposal.selection,
        applied.reason,
        applied.failureCause,
      );
      proposal.resolve(promptRefused ? { ...result, promptInputRejectedBeforeDispatch: true } : result);
      return;
    }

    try {
      if (target.selection.providerConnectionId !== null || target.providerBinding !== null) {
        const authorizationStillCurrent =
          await targetAuthorizationStillCurrent(target);
        if (!isCurrent()) {
          proposal.resolve(failure(
            'owner_unavailable',
            activeTarget.selection,
            proposal.selection,
          ));
          return;
        }
        if (!authorizationStillCurrent.current) {
          throw Object.assign(new Error('provider_authorization_changed_before_publication'), { failureCause: authorizationStillCurrent.failureCause });
        }
      }
      if (runtimeObservedDriftModelId !== null) {
        throw new Error('runtime_model_drift_observed_before_publication');
      }
      if (applied.status === 'deferred') {
        await publishConfiguredTarget(target, confirmationBasis);
      } else {
        await publishActive(target);
      }
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return;
      }
      if (runtimeObservedDriftModelId !== null) {
        throw new Error('runtime_model_drift_observed_during_publication');
      }
      if (applied.status === 'applied') {
        const authorization = await targetAuthorizationStillCurrent(target);
        if (!authorization.current) {
          throw Object.assign(new Error('provider_authorization_changed_during_publication'), { failureCause: authorization.failureCause });
        }
      }
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return;
      }
      if (runtimeObservedDriftModelId !== null) {
        throw new Error(
          'runtime_model_drift_observed_during_publication_revalidation',
        );
      }
      activeTarget = target;
      if (applied.status === 'applied') {
        observedAppliedTarget = target;
        awaitingRuntimeConfirmation = null;
      }
      armedSelection = null;
    } catch (error) {
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return;
      }
      // A failed publication cannot undo the Agent's accepted configuration.
      // Keep its actual applied model; uncertain facts use the existing
      // reconciliation result and prompt fence, never a second runtime switch.
      activeTarget = target;
      if (applied.status === 'applied') {
        observedAppliedTarget = runtimeObservedDriftModelId === null ? target : null;
        awaitingRuntimeConfirmation = null;
      } else {
        awaitingRuntimeConfirmation ??= { basis: confirmationBasis };
      }
      armedSelection = null;
      reconciliationRequired = true;
      reconciliationActiveSelection = runtimeObservedDriftModelId !== null
        ? null
        : observedAppliedTarget?.selection ?? null;
      reconciliationTargets = runtimeObservedDriftModelId !== null ? [] : [target];
      reconciliationPublicationRefusal = {
        reason: projectSessionModelTransitionReason(
          error instanceof Error ? error.message : null,
          'active_fact_publication_failed',
        ),
        failureCause: projectActiveModelPublicationFailureCause(error),
      };
      proposal.resolve(readReconciliationFailure(proposal.selection));
      return;
    }

    if (runtimeObservedDriftModelId !== null) {
      proposal.resolve(reconciliationFailure(
        null,
        proposal.selection,
        'runtime_model_drift_observed_before_fence_release',
      ));
      return;
    }
    const promptCustody =
      await runPromptCustodyAfterSuccessfulTransition(proposal, previousModel);
    if (promptCustody === 'settled') return;
    try {
      if (promptCustody === 'not_requested') {
        await clearActiveFenceUnlessPendingSuccessor();
      }
    } catch {
      if (!isCurrent()) {
        proposal.resolve(failure(
          'owner_unavailable',
          activeTarget.selection,
          proposal.selection,
        ));
        return;
      }
      reconciliationRequired = true;
      reconciliationActiveSelection = activeTarget.selection;
      reconciliationTargets = [activeTarget];
      proposal.resolve(reconciliationFailure(
        reconciliationActiveSelection,
        proposal.selection,
        'prompt_fence_release_failed',
      ));
      return;
    }
    if (reconciliationRequired || runtimeObservedDriftModelId !== null) {
      try {
        await ensureActiveFence();
      } catch {
        reconciliationRequired = true;
      }
      proposal.resolve(reconciliationFailure(
        reconciliationActiveSelection,
        proposal.selection,
        'runtime_model_drift_observed_during_fence_release',
      ));
      return;
    }
    if (!isCurrent()) {
      proposal.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        proposal.selection,
      ));
      return;
    }
    proposal.resolve(successfulProposalResult(proposal, 'applied'));
  };

  const reconcileFromRuntimeReadback = async (): Promise<void> => {
    if ((awaitingRuntimeConfirmation || observedAppliedTarget === null || activeSaveOwed)
      && !reconciliationRequired && params.readRuntimeModelId && isCurrent()) {
      const confirmation = awaitingRuntimeConfirmation;
      const configuredTarget = activeTarget;
      const basis = confirmation?.basis ?? configuredTarget;
      const observationRevision = runtimeObservationRevision;
      let observedModelId: string | null;
      try {
        const raw = await params.readRuntimeModelId();
        observedModelId = readNonBlankOpaqueIdentifier(raw);
      } catch {
        return;
      }
      const observationStillCurrent = (): boolean => isCurrent()
        && !reconciliationRequired
        && activeTarget === configuredTarget
        && awaitingRuntimeConfirmation === confirmation
        && (runtimeObservationRevision === observationRevision
          || latestRuntimeObservedModelId === observedModelId);
      const withdrawReadbackProof = async (failureCause?: SessionRuntimeIssueV1['failureCause']): Promise<void> => {
        if (!observationStillCurrent()) return;
        observedAppliedTarget = null;
        recordConfirmationRefusal(configuredTarget, failureCause);
        if (publishedActiveProof) {
          await tryRevokeActiveSelectionProof(publishedActiveProof.target.selection);
        }
      };
      if (!observationStillCurrent()) return;
      if (!observedModelId) {
        // A closed Agent reports no model. That takes back no confirmed one; the owed save waits for the next report.
        if (!confirmation && observedAppliedTarget) return;
        await withdrawReadbackProof();
        return;
      }
      const observedCommittedNativeSelection = latestRuntimeSelectionCommitted
        && latestRuntimeObservedModelId === observedModelId;
      if (!runtimeModelIdReadbackCanProveTarget(basis, configuredTarget)) return;
      let target: AuthorizedSessionModelTransitionTarget;
      try {
        target = observedModelId === configuredTarget.selection.modelId
          ? configuredTarget
          : await params.authorize({ ...configuredTarget.selection, modelId: observedModelId });
        if (target !== configuredTarget
          && configuredTarget.selection.providerConnectionId === null
          && target.selection.providerConnectionId === null
          && configuredTarget.readAppliedTeamCredentialModel) {
          // Model-only readback observes the current runtime, not a request
          // to replace its credential source with ordinary native auth.
          target = { ...target, readAppliedTeamCredentialModel: configuredTarget.readAppliedTeamCredentialModel };
        }
      } catch (error) {
        await withdrawReadbackProof(projectSessionRuntimeFailureCause(error, 'turn_start'));
        return;
      }
      const readbackAuthorization = async (observedTarget: AuthorizedSessionModelTransitionTarget) => {
        const configured = await targetAuthorizationStillCurrent(configuredTarget);
        return !configured.current || observedTarget === configuredTarget
          ? configured : await targetAuthorizationStillCurrent(observedTarget);
      };
      if (!sameSelection(target.selection, { ...configuredTarget.selection, modelId: observedModelId })
        || !runtimeModelIdReadbackCanProveTarget(basis, target)) return;
      if (observedAppliedTarget && sameAuthorizedTarget(observedAppliedTarget, target)
        && samePublishedActiveFacts(observedAppliedTarget, target)) target = observedAppliedTarget;
      const authorization = await readbackAuthorization(target);
      if (!authorization.current) {
        await withdrawReadbackProof(authorization.failureCause);
        return;
      }
      if (!observationStillCurrent()) return;
      // The same runtime model was already proven and published by this owner, and no other
      // publication has replaced that proof since: the readback changes no active facts.
      const alreadyPublished = publishedActiveProof?.target === target
        && publishedActiveProof.evidence === 'runtime_readback';
      try {
        if (!alreadyPublished) {
          await requireCurrentPublisherPermit(async () => {
            if (observationStillCurrent()) await publishActive(target, 'runtime_readback');
          });
          const publicationAuthorization = await readbackAuthorization(target);
          if (!publicationAuthorization.current) {
            await withdrawReadbackProof(publicationAuthorization.failureCause);
            return;
          }
        }
        if (!observationStillCurrent()) return;
        observedAppliedTarget = target;
        confirmationRefusal = null;
        if (observedCommittedNativeSelection) activeTarget = target;
        if (activeTarget.selection.modelId === observedModelId) awaitingRuntimeConfirmation = null;
      } catch (error) {
        if (!observationStillCurrent()) return;
        observedAppliedTarget = null;
        reconciliationRequired = true;
        reconciliationActiveSelection = target.selection;
        reconciliationTargets = [target];
        reconciliationPublicationRefusal = {
          reason: 'runtime_readback_publication_failed',
          failureCause: projectActiveModelPublicationFailureCause(error),
        };
        try {
          await ensureActiveFence();
        } catch {
          reconciliationRequired = true;
        }
      }
      return;
    }
    if (
      !reconciliationRequired
      || !params.readRuntimeModelId
      || !isCurrent()
    ) {
      return;
    }
    let modelId: string | null;
    try {
      const rawModelId = await params.readRuntimeModelId();
      modelId = readNonBlankOpaqueIdentifier(rawModelId);
    } catch {
      if (runtimeObservedDriftModelId !== null) {
        await tryRevokeActiveSelectionProof();
      }
      return;
    }
    if (!modelId || !isCurrent()) {
      if (runtimeObservedDriftModelId !== null) {
        await tryRevokeActiveSelectionProof();
      }
      return;
    }

    if (runtimeObservedDriftModelId !== null) {
      // Runtime-origin drift is evidence, not permission to switch models.
      // The model catalog keeps reporting the real model; revoke stale exact
      // source proof and retain the existing explicit restart recovery.
      try {
        await ensureActiveFence();
      } catch {
        reconciliationRequired = true;
      }
      await tryRevokeActiveSelectionProof();
      return;
    }

    if (reconciliationTargets.length === 0) return;
    const matchingTargets = reconciliationTargets.filter(
      (candidate) => candidate.selection.modelId === modelId,
    );
    if (matchingTargets.length !== 1) return;
    const target = matchingTargets[0]!;
    if (!runtimeModelIdReadbackCanProveTarget(awaitingRuntimeConfirmation?.basis ?? activeTarget, target)) return;
    if (!(await targetAuthorizationStillCurrent(target)).current) {
      return;
    }
    if (!isCurrent()) return;
    try {
      await publishActive(target);
      if (!isCurrent()) return;
      if (!(await targetAuthorizationStillCurrent(target)).current) {
        reconciliationRequired = true;
        reconciliationActiveSelection = null;
        reconciliationTargets = [];
        return;
      }
      if (!isCurrent()) return;
      activeTarget = target;
      observedAppliedTarget = target;
      awaitingRuntimeConfirmation = null;
      reconciliationActiveSelection = target.selection;
      if (runtimeObservedDriftModelId !== null) {
        reconciliationRequired = true;
        reconciliationTargets = [];
        return;
      }
      reconciliationRequired = false;
      reconciliationTargets = [];
      reconciliationPublicationRefusal = null;
      await clearActiveFence();
      if (!isCurrent()) return;
      if (reconciliationRequired || runtimeObservedDriftModelId !== null) {
        try {
          await ensureActiveFence();
        } catch {
          reconciliationRequired = true;
        }
      }
    } catch {
      reconciliationRequired = true;
      reconciliationActiveSelection = target.selection;
      reconciliationTargets = [target];
    }
  };

  /** A step that throws still answers its proposal. Its sender would wait forever, and the start of a Session with it. */
  const settleThrownProposal = async (proposal: Proposal, error: unknown): Promise<void> => {
    const reason = projectSessionModelTransitionReason(error instanceof Error ? error.message : null, 'runtime_apply_failed');
    const failureCause = projectSessionRuntimeFailureCause(error, 'turn_start');
    if (!proposal.effectStarted) {
      await settleBeforeRuntimeEffect(proposal, failure('apply_failed', activeTarget.selection, proposal.selection, reason, failureCause));
      return;
    }
    reconciliationRequired = true;
    reconciliationActiveSelection = null;
    reconciliationTargets = [activeTarget];
    proposal.resolve(reconciliationFailure(null, proposal.selection, reason, failureCause));
  };

  const pump = async (): Promise<void> => {
    while (pending || readbackReconciliationRequested) {
      if (pending) {
        const proposal = pending;
        pending = null;
        current = proposal;
        try {
          await processProposal(proposal);
        } catch (error) {
          await settleThrownProposal(proposal, error);
        }
        expectedRuntimeEffect = null;
        current = null;
        continue;
      }
      readbackReconciliationRequested = false;
      await reconcileFromRuntimeReadback();
      expectedRuntimeEffect = null;
    }
  };

  const ensurePump = (): void => {
    if (pumpPromise || stableActiveTargetEffect) return;
    pumpPromise = Promise.resolve()
      .then(pump)
      .finally(() => {
        pumpPromise = null;
        if (pending || readbackReconciliationRequested) ensurePump();
        notifyStateChange();
      });
  };

  const readRunningModelId = async (): Promise<string | null> => {
    try {
      return readNonBlankOpaqueIdentifier(await params.readRuntimeModelId?.());
    } catch {
      return null;
    }
  };

  const reconcileRuntimeModel = async (): Promise<void> => {
    if (!accepting || !isCurrent() || !params.readRuntimeModelId) return;
    readbackReconciliationRequested = true;
    ensurePump();
    await pumpPromise;
  };

  const runWithStableActiveTarget = async <T>(
    effect: (
      target: AuthorizedSessionModelTransitionTarget,
      runWithCurrentPublisherPermit: <U>(
        localEffect: () => Promise<U>,
      ) => Promise<
        | Readonly<{ status: 'completed'; value: U }>
        | Readonly<{ status: 'blocked'; failureCause?: SessionRuntimeIssueV1['failureCause'] }>
      >,
    ) => Promise<T>,
  ): Promise<
    | Readonly<{ status: 'completed'; value: T }>
    | Readonly<{ status: 'blocked'; failureCause?: SessionRuntimeIssueV1['failureCause'] }>
  > => {
    if (
      !accepting
      || !isCurrent()
      || reconciliationRequired
      || activeFenceEpochId !== null
      || current !== null
      || pending !== null
      || pumpPromise !== null
      || stableActiveTargetEffect
    ) {
      return { status: 'blocked' };
    }
    stableActiveTargetEffect = true;
    let settleStableEffect!: () => void;
    stableActiveTargetEffectSettled = new Promise<void>((resolve) => {
      settleStableEffect = resolve;
    });
    const target = activeTarget;
    try {
      const result = await runWithCurrentPublisherPermit(async () => await effect(target, runWithCurrentPublisherPermit));
      if (result.status === 'completed') return result;
      return { status: 'blocked', ...(result.failureCause ? { failureCause: result.failureCause } : {}) };
    } finally {
      stableActiveTargetEffect = false;
      settleStableEffect();
      stableActiveTargetEffectSettled = null;
      if (pending || readbackReconciliationRequested) ensurePump();
    }
  };

  const admitReplacementTarget = async (
    target: AuthorizedSessionModelTransitionTarget,
  ): Promise<void> => {
    if (runtimeReplacement && accepting && isCurrent() && !reconciliationRequired && runtimeObservedDriftModelId === null) {
      if (!sameSelection(runtimeReplacement.target.selection, target.selection)) {
        throw new Error('replacement_target_selection_mismatch');
      }
      // The current proposal already admitted this exact selection. Refresh
      // its opened binding facts here; publish once the runtime apply proves it.
      runtimeReplacement.target = target;
      return;
    }
    // Closing the previous runtime starts a readback of its cleared model. It changes no
    // selection, so the successor follows it.
    while (pumpPromise && current === null && pending === null) await pumpPromise;
    if (
      !accepting
      || !isCurrent()
      || reconciliationRequired
      || runtimeObservedDriftModelId !== null
      || (!promptHandedOver && (
        activeFenceEpochId !== null
        || current !== null
        || pending !== null
        || pumpPromise !== null
      ))
      || stableActiveTargetEffect
    ) {
      throw !accepting || !isCurrent()
        ? new Error('replacement_target_admission_unavailable')
        : Object.assign(new Error('replacement_target_admission_unavailable'), { diagnostic: SESSION_MODEL_UNCONFIRMED_DIAGNOSTIC });
    }
    if (!sameSelection(activeTarget.selection, target.selection)) {
      throw new Error('replacement_target_selection_mismatch');
    }
    if (samePublishedActiveFacts(activeTarget, target)) return;

    await requireCurrentPublisherPermit(async () => await publishConfiguredTarget(target));
    if (!isCurrent()) {
      throw new Error('session_publisher_authority_lost');
    }
    activeTarget = target;
  };

  if (params.subscribeRuntimeModelChanges) {
    unsubscribeRuntimeModelChanges = params.subscribeRuntimeModelChanges((rawModelId, selectionCommitted) => {
      if (!accepting || !isCurrent()) return;
      const modelId = readNonBlankOpaqueIdentifier(rawModelId);
      latestRuntimeObservedModelId = modelId;
      latestRuntimeSelectionCommitted = selectionCommitted === true
        && activeTarget.selection.providerConnectionId === null
        && activeTarget.providerBinding === null
        && activeTarget.connectedAccountSelection === undefined
        && readTeamRoute(activeTarget) === null;
      runtimeObservationRevision += 1;
      if (observedAppliedTarget?.selection.modelId !== modelId) observedAppliedTarget = null;
      const matchesReconciliationTarget =
        modelId !== null
        && reconciliationRequired
        && reconciliationTargets.some(
          (candidate) => candidate.selection.modelId === modelId,
        );
      if (
        modelId
        && awaitingRuntimeConfirmation === null
        && modelId !== activeTarget.selection.modelId
        && !latestRuntimeSelectionCommitted
        && modelId !== expectedRuntimeEffect?.modelId
        && !leavesModelToAgent(expectedRuntimeEffect ?? activeTarget.selection)
        && !matchesReconciliationTarget
      ) {
        runtimeObservedDriftModelId = modelId;
        reconciliationRequired = true;
        reconciliationActiveSelection = null;
        reconciliationTargets = [];
        reconciliationPublicationRefusal = null;
      }
      readbackReconciliationRequested = true;
      ensurePump();
    });
  }

  const submit = (
    rawSelection: SessionModelRef,
    context: Readonly<{
      source: Proposal['source'];
      connectedAccountBinding?: QualifiedConnectedAccountPurposeBindingV1;
      reuseInitialAdmission?: boolean;
      applyTiming?: 'immediate' | 'next_prompt';
      callerInputConstraints?: CallerInputConstraintsV1;
      captureBefore?: boolean;
      expected?: SessionModelMutationExpectedV1;
      runWithActiveSelection?: NonNullable<Proposal['runWithActiveSelection']>;
      restartRuntime?: SessionModelTransitionRestart;
    }>,
  ): Promise<HostedSessionModelTransitionResult> => {
    const modelRef = SessionModelRefSchema.parse(rawSelection);
    const selection = projectSessionModelTransitionRequestedSelectionV1(modelRef);
    if (context.applyTiming === 'next_prompt' && (context.captureBefore || context.expected)) {
      return Promise.resolve(failure('unsupported', activeTarget.selection, selection, 'exact_model_mutation_requires_immediate_transition'));
    }
    const grantSelection = !('source' in modelRef) && sameSelection(activeTarget.selection, selection)
      ? activeTarget.connectedAccountSelection ?? modelRef : modelRef;
    if (context.callerInputConstraints && !isModelRefGrantedV1(context.callerInputConstraints, grantSelection)) {
      return Promise.resolve(failure('unsupported', activeTarget.selection, selection, 'model_not_granted'));
    }
    if (selection.agentTargetKey !== params.agentTargetKey) {
      return Promise.resolve(failure(
        'unsupported',
        activeTarget.selection,
        selection,
        'model_selection_agent_target_mismatch',
      ));
    }
    if (
      context.source === 'prompt'
      && typeof context.runWithActiveSelection !== 'function'
    ) {
      return Promise.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        selection,
        'canonical_prompt_custody_unavailable',
      ));
    }
    if (!accepting || !isCurrent()) {
      return Promise.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        selection,
      ));
    }
    if (reconciliationRequired) {
      return Promise.resolve(readReconciliationFailure(selection));
    }
    // Owner-authored intent publication can synchronously echo through the
    // metadata observer before this proposal reaches its effect boundary.
    // Coalesce exact echoes so they cannot supersede their own command.
    const runWithActiveSelection =
      context.source === 'prompt'
        ? context.runWithActiveSelection ?? null
        : null;
    const mayCoalesce = (proposal: Proposal): boolean =>
      context.source === 'metadata'
      || (
        runWithActiveSelection === null
        && proposal.runWithActiveSelection === null
        && proposal.applyTiming === context.applyTiming
        && !context.captureBefore && !context.expected
        && !proposal.captureBefore && !proposal.expected
      );
    if (
      current
      && !current.superseded
      && isDeepStrictEqual(current.modelRef, modelRef)
      && sameSelection(current.selection, selection)
      && mayCoalesce(current)
    ) {
      return current.promise;
    }
    if (
      pending
      && isDeepStrictEqual(pending.modelRef, modelRef)
      && sameSelection(pending.selection, selection)
      && mayCoalesce(pending)
    ) {
      return pending.promise;
    }
    // The Session record still names the active model until a pick is published.
    // Reading it meanwhile (the first message does) is not a newer choice.
    const picking = pending ?? (current?.superseded ? null : current);
    if (context.source === 'metadata' && picking?.source === 'command' && sameSelection(activeTarget.selection, selection)) {
      return picking.promise;
    }
    const conditionalOrCapture = context.captureBefore || context.expected;
    if (conditionalOrCapture && pending) {
      return Promise.resolve(failure('superseded', activeTarget.selection, selection, 'model_mutation_owner_busy'));
    }
    if (current && !current.effectStarted && !conditionalOrCapture) {
      current.superseded = true;
    }

    let resolve!: (result: HostedSessionModelTransitionResult) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<HostedSessionModelTransitionResult>((settle, fail) => {
      resolve = settle;
      reject = fail;
    });
    const proposal: Proposal = {
      modelRef,
      ...(context.connectedAccountBinding ? { connectedAccountBinding: context.connectedAccountBinding } : {}),
      ...(context.callerInputConstraints ? { callerInputConstraints: context.callerInputConstraints } : {}),
      ...(context.captureBefore ? { captureBefore: true } : {}),
      ...(context.expected ? { expected: context.expected } : {}),
      selection,
      source: context.source,
      ...(context.reuseInitialAdmission ? { reuseInitialAdmission: true } : {}),
      ...(context.applyTiming ? { applyTiming: context.applyTiming } : {}),
      runWithActiveSelection,
      ...(context.source === 'prompt' && context.restartRuntime ? { restartRuntime: context.restartRuntime } : {}),
      effectStarted: false,
      superseded: false,
      resolve: (settled) => {
        // A refused choice is put back; the one that runs, or waits for a restart, is still to be saved.
        const result = proposal.source === 'command' && proposal.intentUnsaved && proposal.committedIntentUpdatedAt !== undefined
          && (settled.ok || settled.status === 'restart_required')
          ? { ...settled, unsavedIntent: { ref: proposal.modelRef, updatedAt: proposal.committedIntentUpdatedAt } } : settled;
        if (result.ok && result.status !== 'armed' && proposal.captureBefore && proposal.capturedBefore
          && proposal.committedIntentUpdatedAt !== undefined && params.ownerScope) {
          resolve({ ...result, reversal: { owner: 'active', scope: params.ownerScope, runId: params.runId,
            before: proposal.capturedBefore, applied: result.activeSelection, updatedAt: proposal.committedIntentUpdatedAt } });
        } else resolve(result);
      },
      reject,
      promise,
    };
    replacePending(proposal);
    ensurePump();
    return promise;
  };

  const dispose = (): Promise<void> => {
    if (disposalPromise) return disposalPromise;
    accepting = false;
    notifyStateChange();
    unsubscribeRuntimeModelChanges?.();
    unsubscribeRuntimeModelChanges = null;
    readbackReconciliationRequested = false;
    if (pending) {
      pending.resolve(failure(
        'owner_unavailable',
        activeTarget.selection,
        pending.selection,
      ));
      pending = null;
    }
    disposalPromise = (async () => {
      // The hosting run remains the current owner until every already-started
      // external effect has completed. This serializes retirement with active
      // fact publication so a replacement run cannot become authoritative
      // while an old owner still has a metadata write in flight.
      while (pumpPromise) {
        await pumpPromise;
      }
      while (stableActiveTargetEffectSettled) {
        await stableActiveTargetEffectSettled;
      }
      if (
        activeFenceEpochId
        && !reconciliationRequired
        && isCurrent()
      ) {
        try {
          await clearActiveFence();
        } catch {
          reconciliationRequired = true;
          reconciliationActiveSelection = activeTarget.selection;
        }
      }
      disposed = true;
    })();
    return disposalPromise;
  };

  const readArmedSelection = (): SessionModelRef | null => {
    if (armedSelection) return armedSelection.ref;
    const intent = params.readModelSelectionIntent();
    if (intent?.v !== 2) return null;
    if (intent.ref.source === 'connected_account') {
      return areConnectedAccountSessionModelRefsEqual(intent.ref, activeTarget.connectedAccountSelection) ? null : intent.ref;
    }
    if (intent.ref.source !== 'team_resource') return null;
    const selection = { agentTargetKey: intent.ref.agentTargetKey,
      providerConnectionId: null, modelId: intent.ref.modelId };
    return sameSelection(activeTarget.selection, selection)
      && sameTeamResourceBinding(intent.ref, readTeamRoute(activeTarget)) ? null : selection;
  };

  return Object.freeze({
    submit,
    unarm: async (callerInputConstraints?: CallerInputConstraintsV1) => {
      // A choice waiting for the next message is all there is to take back. The configured model stays,
      // also while its own first message is still unanswered.
      const takesBackArmedChoice = runtimeObservedDriftModelId === null && readArmedSelection() !== null;
      const running = takesBackArmedChoice ? null : await readRunningModelId();
      if (runtimeObservedDriftModelId !== null) {
        // The person accepts the model the Agent changed to. Read it back like the first one after a start.
        await pumpPromise;
        runtimeObservedDriftModelId = null;
        reconciliationRequired = false;
        reconciliationTargets = [];
        reconciliationPublicationRefusal = null;
        observedAppliedTarget = null;
        awaitingRuntimeConfirmation = { basis: activeTarget };
      }
      const applied = takesBackArmedChoice ? activeTarget : awaitingRuntimeConfirmation?.basis ?? activeTarget;
      return await submit(
        applied.connectedAccountSelection
          ?? (running === null || running === applied.selection.modelId ? applied.selection
            : { ...readTransitionModelRef(applied), modelId: running }),
        { source: 'command', ...(callerInputConstraints ? { callerInputConstraints } : {}) },
      );
    },
    admitReplacementTarget,
    readActiveTarget: () => activeTarget,
    reconcileRuntimeModel,
    readEffectiveModelSelection: () => activeTarget.connectedAccountSelection ?? activeTarget.selection,
    isActivePromptModelSelection,
    readReplacementTarget: () => runtimeReplacement?.target ?? activeTarget,
    readReplacementPersonalModelSelection: (): SessionModelSelection | undefined => {
      if (runtimeReplacement) return runtimeReplacement.personalSelection;
      // Recovery reopens the admitted route before the prompt applies its
      // model transition. The durable intent may already name a pending route.
      if (activeTarget.connectedAccountSelection) {
        const intent = params.readModelSelectionIntent();
        return areConnectedAccountSessionModelRefsEqual(activeTarget.connectedAccountSelection, params.initialActiveTarget.connectedAccountSelection)
          && intent?.v === 2 && intent.ref.source === 'connected_account'
          && areConnectedAccountSessionModelRefsEqual(activeTarget.connectedAccountSelection, intent.ref)
          ? undefined : { v: 2, ref: activeTarget.connectedAccountSelection, updatedAt: intent?.updatedAt ?? 0 };
      }
      if (readTeamRoute(activeTarget)) return undefined;
      return { v: 1, ref: activeTarget.selection, updatedAt: params.readModelSelectionIntent()?.updatedAt ?? 0 };
    },
    readArmedSelection,
    readAppliedTarget,
    readChildStartTarget,
    markStartupSettled,
    runWithStableActiveTarget,
    dispose,
  });
}
