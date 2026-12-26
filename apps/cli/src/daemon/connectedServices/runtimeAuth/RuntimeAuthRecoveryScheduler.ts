import { setTimeout, clearTimeout } from 'node:timers';
import { isDeepStrictEqual } from 'node:util';
import { classifyDaemonServerWorkError } from '@/daemon/serverWork';
import type {
  DaemonServerWorkErrorClassification,
  DaemonServerWorkErrorKind,
} from '@/daemon/serverWork/types';
import { CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import { ConnectedServiceCredentialRevisionV1Schema } from '@happier-dev/protocol/connect/connected-service-schemas';
import type { ConnectedServiceCredentialRevisionV1, ConnectedServiceUxDiagnosticV1 } from '@happier-dev/protocol';

import { sameUsageLimitIssueFingerprint } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';

import { buildConnectedServiceUxDiagnostic } from '../diagnostics/connectedServiceUxDiagnostics';
import {
  DurableBackoffRecoveryScheduler,
  type DurableBackoffRecoveryStore,
} from '../recoveryScheduler/DurableBackoffRecoveryScheduler';
import {
  isRecoveredProviderOutcomeProof,
  isTerminalProviderOutcomeProof,
  type ProviderOutcomeProofKind,
} from '../recovery/providerOutcomeProof';
import {
  readRuntimeAuthRecoverySwitchResult,
  resolveRuntimeAuthRecoveryProof,
} from './resolveRuntimeAuthRecoveryOutcome';
import { DEFAULT_USAGE_LIMIT_RECOVERY_BACKOFF_MS, resolveEarliestFutureWaitCandidateMs, resolveRuntimeAuthRecoveryResultDisposition } from './resolveRuntimeAuthRecoveryResultDisposition';
import { sanitizeConnectedServiceDiagnosticString } from './sanitizeConnectedServiceDiagnosticString';
import { sanitizeConnectedServiceRuntimeFailureClassification } from './sanitizeConnectedServiceRuntimeFailureClassification';
import { readRuntimeAuthFailureReportSourceIdentity } from './runtimeAuthFailureReportIdentity';
import type { ConnectedServiceRuntimeFailureClassification } from './types';
import { isRetryableConnectedServiceCredentialApplyFailure, readConnectedServiceAuthGenerationApplyFailure } from './connectedServiceAuthGenerationApplyFailure';
import { ConnectedServiceAuthGroupSwitchLeaseExpiredError } from '../accountGroups/switching/ConnectedServiceAuthGroupSwitchCoordinator';
import { MultiProviderPoolRecoveryV1Schema, type MultiProviderPoolRecoveryV1 } from '@happier-dev/protocol/connect/multiProviderPoolV1';
import {
  buildRuntimeAuthRecoveryKey,
  type RuntimeAuthRecoveryKeyParts,
} from './runtimeAuthRecoveryKey';
import {
  buildRuntimeAuthRecoveryScheduledUxDiagnostic,
  buildRuntimeAuthRecoveryTranscriptEvent,
  type ConnectedServiceRuntimeAuthRecoveryTranscriptEventV1,
} from './projection/connectedServiceRuntimeAuthRecoveryProjection';

type RuntimeAuthRecoveryStatus = 'waiting' | 'checking' | 'resumed_awaiting_proof' | 'cancelled' | 'exhausted' | 'recovered';
type RuntimeAuthRecoveryPhase = 'handler' | 'apply';
export type RuntimeAuthRecoveryTransition = 'working' | 'scheduled' | 'terminal' | 'recovered';

export function buildRuntimeAuthRecoveryAttemptId(reportId: string | undefined): string | undefined {
  return reportId ? `runtime-auth-attempt:${reportId.replace(/^runtime-auth-report:/, '')}` : undefined;
}

export type RuntimeAuthRecoveryPendingVisibleEvent = Readonly<{
  attemptId: string;
  transition: RuntimeAuthRecoveryTransition;
  transcriptEvent: ConnectedServiceRuntimeAuthRecoveryTranscriptEventV1;
}>;

export type RuntimeAuthRecoveryVisibleEventDelivery = RuntimeAuthRecoveryPendingVisibleEvent & Readonly<{
  sessionId: string;
  recoveryIntent: RuntimeAuthRecoveryIntent;
}>;

const RUNTIME_AUTH_RECOVERY_UNPROVEN_PROVIDER_OUTCOME_ERROR = 'recovery_unproven_awaiting_provider_outcome';

export type RuntimeAuthRecoveryIntent = Readonly<{
  v: 1;
  attemptId?: string;
  lastSettledTransition?: RuntimeAuthRecoveryTransition;
  pendingVisibleEvents?: ReadonlyArray<RuntimeAuthRecoveryPendingVisibleEvent>;
  sessionId: string;
  serviceId: string;
  profileId: string | null;
  groupId: string | null;
  resumePromptMode?: 'standard' | 'off' | 'custom';
  status: RuntimeAuthRecoveryStatus;
  armedAtMs: number;
  failurePhase: RuntimeAuthRecoveryPhase;
  failureReason: string;
  classification: ConnectedServiceRuntimeFailureClassification;
  /** cli-v0.2.17's retained journal reader requires this key; it has no counter meaning now. */
  switchesThisTurn: number;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAtMs: number | null;
  lastError: string | null;
  lastErrorClassification: DaemonServerWorkErrorClassification | null;
  pendingTargetProfileId?: string | null;
  pendingTargetGeneration?: number | null;
  pendingTargetCredentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
  terminalAtMs?: number | null;
  terminalReason?: string | null;
  multiProviderPoolRecoveryV1?: MultiProviderPoolRecoveryV1;
  // Observation counts retained for diagnostics, never retry ceilings.
  degradedAttemptCount?: number;
  coalescedReplayCount?: number;
}>;

export type RuntimeAuthRecoveryDiagnostic = Readonly<{
  event:
    | 'runtime_auth_recovery_enqueue'
    | 'runtime_auth_recovery_retry'
    | 'runtime_auth_recovery_success'
    | 'runtime_auth_recovery_terminal'
    | 'runtime_auth_recovery_delayed'
    | 'runtime_auth_recovery_dead_letter'
    | 'runtime_auth_recovery_superseded';
  sessionId: string;
  serviceId?: string | null;
  groupId?: string | null;
  profileId?: string | null;
  failurePhase?: RuntimeAuthRecoveryPhase;
  attemptCount?: number;
  nextRetryAtMs?: number | null;
  reason?: string | null;
  errorClassification?: DaemonServerWorkErrorClassification | null;
  /**
   * The ORIGINAL runtime failure kind (e.g. `usage_limit`) before it is mapped to a
   * `DaemonServerWorkErrorClassification` retry class (`usage_limit` → `rate_limited`). Carried
   * alongside the mapped `errorClassification` so log readers see the real cause: the mapped-only
   * view renamed `usage_limit` to `rate_limited` and misled a live investigation (2026-07-10). The
   * retry class mapping itself is unchanged — this is diagnostics only.
   */
  failureKind?: ConnectedServiceRuntimeFailureClassification['kind'];
  uxDiagnostic?: ConnectedServiceUxDiagnosticV1;
  transcriptEvent?: ConnectedServiceRuntimeAuthRecoveryTranscriptEventV1;
}>;

export type RuntimeAuthRecoveryScheduleResult =
  | Readonly<{
      status: 'scheduled';
      retryable: true;
      nextRetryAtMs: number;
      attemptCount: number;
      maxAttempts: number;
      attemptId?: string;
      transition?: RuntimeAuthRecoveryTransition;
      resumePromptMode?: 'standard' | 'off' | 'custom';
    }>
  | Readonly<{
      status: 'terminal_non_retry';
      retryable: false;
      reason: string;
      errorClassification?: DaemonServerWorkErrorClassification | null;
      attemptId?: string;
      transition?: RuntimeAuthRecoveryTransition;
      resumePromptMode?: 'standard' | 'off' | 'custom';
    }>;

export type RuntimeAuthRecoverySchedulerLike = Readonly<{
  beginClassifiedFailure(input: Readonly<{
    reportId?: string;
    sessionId: string;
    switchesThisTurn?: number;
    classification: ConnectedServiceRuntimeFailureClassification;
    resumePromptMode?: 'standard' | 'off' | 'custom';
    deferToScheduler?: boolean;
  }>): Promise<RuntimeAuthRecoveryScheduleResult>;
  enqueueHandlerFailure(input: Readonly<{
    reportId?: string;
    expectedAttemptId?: string;
    sessionId: string;
    switchesThisTurn?: number;
    classification: ConnectedServiceRuntimeFailureClassification;
    error: unknown;
  }>): Promise<RuntimeAuthRecoveryScheduleResult>;
  enqueueApplyFailure(input: Readonly<{
    reportId?: string;
    expectedAttemptId?: string;
    sessionId: string;
    switchesThisTurn?: number;
    classification: ConnectedServiceRuntimeFailureClassification;
    result: unknown;
  }>): Promise<RuntimeAuthRecoveryScheduleResult>;
  read(sessionId: string): RuntimeAuthRecoveryIntent | null;
  readForSession(sessionId: string): ReadonlyArray<RuntimeAuthRecoveryIntent>;
  classifyDirectSignInRefusal?: (
    sessionId: string,
    classification: ConnectedServiceRuntimeFailureClassification,
  ) => ConnectedServiceRuntimeFailureClassification;
  wake(input: Readonly<{ sessionId: string; reason: 'timer' | 'manual'; attemptId?: string; resumePromptMode?: 'standard' | 'off' | 'custom' }>): Promise<Readonly<{ status: string }>>;
  cancel(input: Readonly<{ sessionId: string }>): Promise<RuntimeAuthRecoveryIntent | null>;
  cancelExact(input: Readonly<{ sessionId: string; attemptId: string }>): Promise<ReadonlyArray<RuntimeAuthRecoveryIntent>>;
  cancelByKey(input: RuntimeAuthRecoveryKeyParts): Promise<RuntimeAuthRecoveryIntent | null>;
  markSucceededByKey(
    input: RuntimeAuthRecoveryKeyParts & Readonly<{ expectedAttemptId?: string }>,
  ): Promise<RuntimeAuthRecoveryIntent | null>;
  markAwaitingProviderOutcomeProofByKey?: (
    input: RuntimeAuthRecoveryKeyParts & Readonly<{ expectedAttemptId?: string; result?: unknown }>,
  ) =>
    Promise<RuntimeAuthRecoveryIntent | null>;
  settleResultByKey?: (
    input: RuntimeAuthRecoveryKeyParts & Readonly<{
      expectedAttemptId?: string;
      result: unknown;
      classificationResetsAtMs: number | null;
      classificationFailureKind: ConnectedServiceRuntimeFailureClassification['kind'];
    }>,
  ) => Promise<RuntimeAuthRecoveryIntent | null>;
  markProviderOutcomeProofByIdentity?: (input: RuntimeAuthRecoveryProofByIdentityInput) =>
    Promise<ReadonlyArray<RuntimeAuthRecoveryIntent>>;
  drainPendingVisibleEvents?: (
    deliver: (delivery: RuntimeAuthRecoveryVisibleEventDelivery) => Promise<void>,
  ) => Promise<number>;
  dispose?: () => void;
}>;

export type RuntimeAuthRecoveryProofByIdentityInput = Readonly<{
  sessionId: string;
  proofKind: ProviderOutcomeProofKind;
  serviceId: string;
  profileId: string | null;
  groupId: string | null;
  groupGeneration?: number | null;
  credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
  observedAtMs?: number;
}>;

const DEFAULT_RUNTIME_AUTH_RECOVERY_BASE_BACKOFF_MS = 1_000;
const DEFAULT_RUNTIME_AUTH_RECOVERY_MAX_BACKOFF_MS = 60_000;
const DEFAULT_RUNTIME_AUTH_RECOVERY_DEGRADED_BACKOFF_MS = 60_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readNonNegativeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : null;
}

function isRuntimeAuthRecoveryStatus(value: unknown): value is RuntimeAuthRecoveryStatus {
  return value === 'waiting'
    || value === 'checking'
    || value === 'resumed_awaiting_proof'
    || value === 'cancelled'
    || value === 'exhausted'
    || value === 'recovered';
}

function isRuntimeAuthRecoveryPhase(value: unknown): value is RuntimeAuthRecoveryPhase {
  return value === 'handler' || value === 'apply';
}

function isServerWorkErrorClassification(value: unknown): value is DaemonServerWorkErrorClassification {
  const record = asRecord(value);
  return Boolean(record)
    && typeof record?.kind === 'string'
    && typeof record?.retryable === 'boolean';
}

export function normalizeRuntimeAuthRecoveryIntent(value: unknown): RuntimeAuthRecoveryIntent | null {
  const record = asRecord(value);
  if (!record || record.v !== 1) return null;
  if (!isRuntimeAuthRecoveryStatus(record.status)) return null;
  if (!isRuntimeAuthRecoveryPhase(record.failurePhase)) return null;
  if (typeof record.attemptCount !== 'number' || !Number.isFinite(record.attemptCount)) return null;
  if (typeof record.maxAttempts !== 'number' || !Number.isFinite(record.maxAttempts)) return null;
  if (record.nextRetryAtMs !== null && typeof record.nextRetryAtMs !== 'number') return null;
  const classification = sanitizeConnectedServiceRuntimeFailureClassification(record.classification);
  if (!classification) return null;
  if (record.lastError !== null && typeof record.lastError !== 'string') return null;
  if (record.lastErrorClassification !== null && !isServerWorkErrorClassification(record.lastErrorClassification)) {
    return null;
  }
  const pendingVisibleEvents = Array.isArray(record.pendingVisibleEvents)
    ? record.pendingVisibleEvents.flatMap((candidate): RuntimeAuthRecoveryPendingVisibleEvent[] => {
        const pending = asRecord(candidate);
        const attemptId = readString(pending?.attemptId);
        const transition = pending?.transition === 'working' || pending?.transition === 'scheduled'
          || pending?.transition === 'terminal' || pending?.transition === 'recovered'
          ? pending.transition
          : null;
        const transcriptEvent = asRecord(pending?.transcriptEvent);
        if (!attemptId || !transition || transcriptEvent?.type !== 'connected-service-runtime-auth-recovery') return [];
        return [{
          attemptId,
          transition,
          transcriptEvent: pending?.transcriptEvent as ConnectedServiceRuntimeAuthRecoveryTranscriptEventV1,
        }];
      })
    : [];
  const pool = MultiProviderPoolRecoveryV1Schema.safeParse(record.multiProviderPoolRecoveryV1);
  return {
    ...(record as unknown as RuntimeAuthRecoveryIntent),
    multiProviderPoolRecoveryV1: pool.success ? pool.data : undefined,
    ...(readString(record.attemptId) ? { attemptId: readString(record.attemptId) as string } : {}),
    ...(record.lastSettledTransition === 'working' || record.lastSettledTransition === 'scheduled' || record.lastSettledTransition === 'terminal' || record.lastSettledTransition === 'recovered'
      ? { lastSettledTransition: record.lastSettledTransition }
      : {}),
    ...(pendingVisibleEvents.length > 0 ? { pendingVisibleEvents } : {}),
    sessionId: readString(record.sessionId) ?? '',
    serviceId: readString(record.serviceId) ?? classification.serviceId,
    profileId: readString(record.profileId) ?? classification.profileId,
    groupId: readString(record.groupId) ?? classification.groupId,
    resumePromptMode: record.resumePromptMode === 'off' || record.resumePromptMode === 'custom'
      ? record.resumePromptMode
      : 'standard',
    classification,
    switchesThisTurn: 0,
    maxAttempts: 0,
    ...(record.status === 'resumed_awaiting_proof' ? { nextRetryAtMs: null } : {}),
    armedAtMs: typeof record.armedAtMs === 'number' && Number.isFinite(record.armedAtMs)
      ? Math.trunc(record.armedAtMs)
      : 0,
    failureReason: readString(record.failureReason) ?? (
      record.failurePhase === 'handler' ? 'handler_transient_failure' : 'apply_transient_failure'
    ),
    pendingTargetProfileId: record.pendingTargetProfileId === undefined || record.pendingTargetProfileId === null
      ? null
      : readString(record.pendingTargetProfileId),
    pendingTargetGeneration: record.pendingTargetGeneration === undefined || record.pendingTargetGeneration === null
      ? null
      : typeof record.pendingTargetGeneration === 'number' && Number.isFinite(record.pendingTargetGeneration)
        ? Math.max(0, Math.trunc(record.pendingTargetGeneration))
        : null,
    pendingTargetCredentialRevision: record.pendingTargetCredentialRevision === undefined
      || record.pendingTargetCredentialRevision === null
      ? null
      : (ConnectedServiceCredentialRevisionV1Schema.safeParse(record.pendingTargetCredentialRevision).data ?? null),
    terminalAtMs: record.terminalAtMs === undefined || record.terminalAtMs === null
      ? null
      : typeof record.terminalAtMs === 'number' && Number.isFinite(record.terminalAtMs)
        ? Math.trunc(record.terminalAtMs)
        : null,
    terminalReason: record.terminalReason === undefined || record.terminalReason === null
      ? null
      : readString(record.terminalReason),
    ...(typeof record.degradedAttemptCount === 'number'
      && Number.isFinite(record.degradedAttemptCount)
      && record.degradedAttemptCount >= 0
      ? { degradedAttemptCount: Math.trunc(record.degradedAttemptCount) }
      : {}),
    ...(typeof record.coalescedReplayCount === 'number'
      && Number.isFinite(record.coalescedReplayCount)
      && record.coalescedReplayCount >= 0
      ? { coalescedReplayCount: Math.trunc(record.coalescedReplayCount) }
      : {}),
  };
}

function clampPositiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

function readErrorMessage(error: unknown): string | null {
  if (error instanceof Error && error.message.trim()) return sanitizeConnectedServiceDiagnosticString(error.message);
  if (typeof error === 'string' && error.trim()) return sanitizeConnectedServiceDiagnosticString(error);
  return null;
}

function isTerminalRuntimeFailureClassification(
  classification: ConnectedServiceRuntimeFailureClassification,
): boolean {
  return classification.kind === 'validation'
    || classification.kind === 'account_disabled'
    || classification.kind === 'permission_denied'
    || classification.kind === 'plan';
}

function readSwitchAttemptResultStatus(result: unknown): string | null {
  const outer = asRecord(result);
  const inner = asRecord(outer?.result);
  return readString(inner?.status) ?? readString(outer?.status);
}

function resolveRuntimeAuthRecoveryDisposition(input: Readonly<{
  result: unknown;
  intent: RuntimeAuthRecoveryIntent;
  nowMs: number;
}>) {
  return resolveRuntimeAuthRecoveryResultDisposition({
    result: input.result,
    classificationFailureKind: input.intent.classification.kind,
    classificationProfileId: input.intent.classification.profileId,
    classificationResetsAtMs: input.intent.classification.resetsAtMs ?? null,
    additionalWaitCandidatesMs: [input.intent.nextRetryAtMs],
    nowMs: input.nowMs,
  });
}

function resolveClassifiedFailureRetryAfterMs(input: Readonly<{
  classification: ConnectedServiceRuntimeFailureClassification;
  nowMs: number;
}>): number | undefined {
  const retryAfterMs = input.classification.retryAfterMs;
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs)) {
    return Math.max(0, Math.trunc(retryAfterMs));
  }
  const resetsAtMs = input.classification.resetsAtMs;
  if (typeof resetsAtMs === 'number' && Number.isFinite(resetsAtMs) && resetsAtMs > input.nowMs) {
    return Math.max(0, Math.trunc(resetsAtMs - input.nowMs));
  }
  return undefined;
}

function mapRuntimeFailureKindToDaemonWorkErrorKind(
  kind: ConnectedServiceRuntimeFailureClassification['kind'],
): DaemonServerWorkErrorKind {
  switch (kind) {
    case 'auth_expired':
    case 'refresh_failed':
    case 'account_changed':
    case 'permission_denied':
    case 'account_disabled':
      return 'auth_failed';
    case 'usage_limit':
    case 'rate_limit':
    case 'temporary_throttle':
      return 'rate_limited';
    case 'dependency_failure':
      return 'dependency_unavailable';
    case 'capacity':
      return 'server_error';
    case 'validation':
      return 'client_error';
    case 'plan':
    case 'unknown':
      return 'protocol_error';
  }
}

// Handler verdict: the replayed recovery no longer applies (e.g. the group already moved
// off the failing profile). The scheduler removes the durable record so the same key can
// re-arm on a genuine future failure — see `DurableBackoffRecoveryResult`'s `superseded`.
function readRuntimeAuthRecoverySupersededReason(result: unknown): string | null {
  const record = asRecord(result);
  if (!record || record.status !== 'recovery_superseded') return null;
  return readString(record.reason) ?? 'recovery_superseded';
}

function isTerminalRecoveryResult(result: unknown): boolean {
  return resolveTerminalRecoveryReason(result) !== null;
}

function isUntargetedProviderOutcomeProofWaitRefresh(input: Readonly<{
  intent: RuntimeAuthRecoveryIntent;
  pendingTarget: RuntimeAuthPendingProofTarget | null;
}>): boolean {
  return input.intent.lastError === RUNTIME_AUTH_RECOVERY_UNPROVEN_PROVIDER_OUTCOME_ERROR
    && input.pendingTarget === null
    && input.intent.pendingTargetProfileId === null
    && input.intent.pendingTargetGeneration === null
    && input.intent.pendingTargetCredentialRevision === null;
}

function resolveTerminalRecoveryReason(result: unknown): string | null {
  const proof = resolveRuntimeAuthRecoveryProof(result);
  if (isTerminalProviderOutcomeProof(proof)) return proof;
  const status = readSwitchAttemptResultStatus(result);
  return status === 'recovery_action_required'
    || status === 'no_eligible_member'
    || status === 'policy_blocked'
    || status === 'invalid_credentials'
    || status === 'account_disabled'
    || status === 'validation_failed'
    || status === 'session_not_found'
    || status === 'switch_coordinator_unavailable'
    || status === 'ignored'
    ? status
    : null;
}

// S2: a degraded daemon-lifecycle / session-endpoint outage is a transient LOCAL condition, not a
// provider failure. It must keep the recovery WAITING (re-driven when the daemon/endpoint is
// healthy again) and must NOT be terminalized as a non-retryable result.
function isDegradedLifecycleRecoveryResult(result: unknown): boolean {
  const record = asRecord(result);
  if (!record) return false;
  return record.status === 'daemon_lifecycle_unavailable'
    || record.status === 'session_endpoint_unavailable';
}

function resolveDegradedReason(result: unknown): string {
  return asRecord(result)?.status === 'daemon_lifecycle_unavailable'
    ? 'recovery_deferred_shutdown'
    : 'session_endpoint_unavailable';
}

// Preserve the distinction between provider attempts and a local endpoint outage;
// neither observation imposes a retry ceiling on the recovery lifecycle.
function buildDegradedRecoveryOutcome(input: Readonly<{
  intent: RuntimeAuthRecoveryIntent;
  reason: string;
  nowMs: number;
  degradedBackoffMs: number;
}>): { status: 'wait'; nextRetryAtMs: number; lastError: string; intent: RuntimeAuthRecoveryIntent } {
  const preTickAttemptCount = Math.max(0, input.intent.attemptCount - 1);
  const degradedAttemptCount = (input.intent.degradedAttemptCount ?? 0) + 1;
  return {
    status: 'wait',
    nextRetryAtMs: input.nowMs + input.degradedBackoffMs,
    lastError: input.reason,
    intent: {
      ...input.intent,
      attemptCount: preTickAttemptCount,
      degradedAttemptCount,
    },
  };
}

function readApplyFailureDiagnostics(result: unknown): Readonly<{
  errorCode: string | null;
  diagnostics: Record<string, unknown> | null;
}> {
  const outer = asRecord(result);
  const inner = asRecord(outer?.result);
  if (inner?.status === 'generation_apply_failed') {
    return {
      errorCode: readString(inner.errorCode),
      diagnostics: asRecord(inner.diagnostics),
    };
  }
  const applyResult = asRecord(inner?.applyResult);
  return {
    errorCode: readString(applyResult?.errorCode),
    diagnostics: asRecord(applyResult?.diagnostics),
  };
}

function readVerificationReason(diagnostics: Record<string, unknown> | null): string | null {
  return readString(asRecord(diagnostics?.verification)?.reason);
}

function isDurableContinuityReconstructionExhausted(diagnostics: Record<string, unknown> | null): boolean {
  const durableContinuity = asRecord(diagnostics?.durableContinuity);
  return diagnostics?.durableContinuityReconstructionExhausted === true
    || diagnostics?.reconstructionExhausted === true
    || durableContinuity?.status === 'exhausted'
    || durableContinuity?.reconstructionExhausted === true;
}

function classifyApplyFailure(result: unknown): Readonly<{
  classification: DaemonServerWorkErrorClassification | null;
  lastError: string;
  failureReason?: string;
  terminalReason?: string | null;
}> | null {
  const failure = readApplyFailureDiagnostics(result);
  if (!failure.errorCode) return null;

  if (isRetryableConnectedServiceCredentialApplyFailure(failure.errorCode)) {
    return { classification: { kind: 'protocol_error', retryable: true }, lastError: failure.errorCode };
  }

  if (
    failure.errorCode === 'post_switch_verification_failed'
    || failure.errorCode === 'provider_account_adoption_mismatch'
  ) {
    const embeddedClassification = asRecord(asRecord(failure.diagnostics?.verification)?.errorClassification)
      ?? asRecord(failure.diagnostics?.errorClassification);
    const classification = isServerWorkErrorClassification(embeddedClassification)
      ? embeddedClassification
      : failure.diagnostics?.retryable === true
        ? ({ kind: 'protocol_error', retryable: true } satisfies DaemonServerWorkErrorClassification)
        : ({ kind: 'protocol_error', retryable: false } satisfies DaemonServerWorkErrorClassification);
    return {
      classification,
      lastError: readVerificationReason(failure.diagnostics) ?? failure.errorCode,
    };
  }

  if (
    failure.errorCode === 'restart_failed'
    && failure.diagnostics?.failurePhase === 'restart'
    && failure.diagnostics.retryable === true
  ) {
    const embeddedClassification = asRecord(failure.diagnostics.errorClassification);
    return {
      classification: isServerWorkErrorClassification(embeddedClassification)
        ? embeddedClassification
        : ({ kind: 'protocol_error', retryable: true } satisfies DaemonServerWorkErrorClassification),
      lastError: 'restart_failed',
    };
  }

  // Incident Jun-11 H-A: a continuity resolution against a MISSING account-settings snapshot
  // (freshly restarted daemon, no spawn/settings hint yet) is an infrastructure gap, not a
  // provider verdict. It must wait-and-retry — the snapshot warms within seconds — never
  // terminalize as a non-retryable apply failure while state sharing is in fact enabled.
  if (failure.errorCode === 'provider_state_sharing_settings_unavailable') {
    return {
      classification: { kind: 'dependency_unavailable', retryable: true } satisfies DaemonServerWorkErrorClassification,
      lastError: failure.errorCode,
    };
  }

  if (failure.errorCode === 'provider_session_state_unavailable_for_resume') {
    const embeddedClassification = asRecord(failure.diagnostics?.errorClassification);
    const classification = isServerWorkErrorClassification(embeddedClassification)
      ? embeddedClassification
      : ({ kind: 'dependency_unavailable', retryable: true } satisfies DaemonServerWorkErrorClassification);
    if (
      failure.diagnostics?.retryable === false
      || classification.retryable === false
      || isDurableContinuityReconstructionExhausted(failure.diagnostics)
    ) {
      return {
        classification: classification.retryable
          ? ({ kind: 'protocol_error', retryable: false } satisfies DaemonServerWorkErrorClassification)
          : classification,
        lastError: failure.errorCode,
        terminalReason: 'provider_session_state_unavailable_after_reconstruction',
      };
    }
    return {
      classification,
      lastError: failure.errorCode,
      failureReason: 'durable_continuity_reconstruction_retrying',
    };
  }

  if (failure.errorCode !== 'hot_apply_failed') {
    return {
      classification: { kind: 'protocol_error', retryable: false } satisfies DaemonServerWorkErrorClassification,
      lastError: failure.errorCode,
    };
  }

  if (failure.diagnostics?.retryable === true) {
    return { classification: { kind: 'dependency_unavailable', retryable: true }, lastError: failure.errorCode };
  }

  const embeddedClassification = failure.diagnostics?.underlyingErrorClassification;
  if (isServerWorkErrorClassification(embeddedClassification)) {
    return {
      classification: embeddedClassification,
      lastError: embeddedClassification.kind,
    };
  }

  const underlyingError = readString(failure.diagnostics?.underlyingError);
  if (!underlyingError) {
    return {
      classification: { kind: 'protocol_error', retryable: false } satisfies DaemonServerWorkErrorClassification,
      lastError: 'hot_apply_failed',
    };
  }
  const classification = classifyDaemonServerWorkError(new Error(underlyingError));
  return {
    classification,
    lastError: classification.kind,
  };
}

function classifyHandlerError(error: unknown): Readonly<{
  classification: DaemonServerWorkErrorClassification;
  degradedReason: string | null;
}> {
  if (error instanceof ConnectedServiceAuthGroupSwitchLeaseExpiredError) {
    return {
      classification: { kind: 'timeout', retryable: true },
      degradedReason: 'connected_service_auth_group_switch_lease_expired',
    };
  }
  const classification = classifyDaemonServerWorkError(error);
  return {
    classification,
    degradedReason: classification.kind === 'network' ? 'session_endpoint_unavailable' : null,
  };
}

function classifyThrownApplyFailure(error: unknown): Readonly<{
  classification: DaemonServerWorkErrorClassification | null;
  lastError: string;
  failureReason: string;
  terminalReason?: string | null;
}> | null {
  const failure = readConnectedServiceAuthGenerationApplyFailure(error);
  if (!failure) return null;
  const result = {
    status: 'switch_attempted',
    result: {
      status: 'generation_apply_failed',
      errorCode: failure.errorCode,
      ...(failure.diagnostics === undefined ? {} : { diagnostics: failure.diagnostics }),
    },
  };
  const classified = classifyApplyFailure(result);
  return {
    classification: classified?.classification ?? ({ kind: 'protocol_error', retryable: false } satisfies DaemonServerWorkErrorClassification),
    lastError: classified?.lastError ?? failure.errorCode,
    failureReason: classified?.failureReason ?? failure.errorCode,
    terminalReason: classified?.terminalReason ?? null,
  };
}

function resolveInitialRetryAtMs(input: Readonly<{
  nowMs: number;
  baseBackoffMs: number;
  jitterMs: number;
  errorClassification: DaemonServerWorkErrorClassification;
}>): number {
  const retryAfterMs = typeof input.errorClassification.retryAfterMs === 'number'
    && Number.isFinite(input.errorClassification.retryAfterMs)
    ? Math.max(0, input.errorClassification.retryAfterMs)
    : 0;
  return input.nowMs + Math.max(input.baseBackoffMs + input.jitterMs, retryAfterMs);
}

function hasSameRuntimeAuthRecoveryKey(
  previous: RuntimeAuthRecoveryIntent,
  next: RuntimeAuthRecoveryIntent,
): boolean {
  if (previous.sessionId !== next.sessionId || previous.serviceId !== next.serviceId) return false;
  if (previous.groupId || next.groupId) return previous.groupId === next.groupId;
  return previous.profileId === next.profileId;
}

// Recovery-identity matching for proof-driven clears: a group-backed identity
// clears the group-keyed intent regardless of the reported profile (the group is
// the recovery subject); a profile-backed identity only clears a profile-keyed
// intent for the same profile.
function matchesRuntimeAuthRecoveryIdentity(
  intent: Pick<RuntimeAuthRecoveryIntent, 'serviceId' | 'groupId' | 'profileId' | 'status' | 'lastError' | 'classification' | 'pendingTargetGeneration' | 'pendingTargetProfileId' | 'pendingTargetCredentialRevision'>,
  identity: Readonly<{
    serviceId: string;
    groupId: string | null;
    profileId: string | null;
    groupGeneration?: number | null;
    credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
  }>,
): boolean {
  if (intent.serviceId !== identity.serviceId) return false;
  const pendingTargetProfileId = intent.pendingTargetProfileId ?? null;
  const pendingTargetGeneration = intent.pendingTargetGeneration ?? null;
  const pendingTargetCredentialRevision = intent.pendingTargetCredentialRevision ?? null;
  const hasPendingTarget = pendingTargetProfileId !== null
    || pendingTargetGeneration !== null
    || pendingTargetCredentialRevision !== null;
  const profileContinuationTarget = intent.groupId === null
    && intent.lastError === 'usage_limit_continuation_awaiting_provider_outcome';
  // Once recovery selects a target, proof must describe that complete target tuple.
  // Older records missing any tuple member stay pending until it is reconstructed.
  if (hasPendingTarget && (
    pendingTargetProfileId === null
    || (!profileContinuationTarget && pendingTargetGeneration === null)
    || pendingTargetCredentialRevision === null
  )) return false;
  const failedCredentialRevision = intent.classification.expectedCredentialRevision ?? null;
  const isRefreshWithoutSwitch = !hasPendingTarget
    && intent.status === 'resumed_awaiting_proof'
    && intent.lastError === RUNTIME_AUTH_RECOVERY_UNPROVEN_PROVIDER_OUTCOME_ERROR;
  if (isRefreshWithoutSwitch) {
    if (
      failedCredentialRevision === null
      || identity.credentialRevision === null
      || identity.credentialRevision === undefined
      || identity.credentialRevision === failedCredentialRevision
    ) return false;
    if (identity.profileId !== intent.profileId) return false;
  } else {
    const expectedCredentialRevision = hasPendingTarget
      ? pendingTargetCredentialRevision
      : failedCredentialRevision;
    if (expectedCredentialRevision !== null && identity.credentialRevision !== expectedCredentialRevision) return false;
  }
  const expectedGeneration = hasPendingTarget
    ? pendingTargetGeneration
    : intent.classification.groupGeneration ?? null;
  if (isRefreshWithoutSwitch) {
    if (
      expectedGeneration === null
      || typeof identity.groupGeneration !== 'number'
      || !Number.isInteger(identity.groupGeneration)
      || identity.groupGeneration < expectedGeneration
    ) return false;
  } else if (expectedGeneration !== null && identity.groupGeneration !== expectedGeneration) {
    return false;
  }
  const expectedProfileId = hasPendingTarget ? pendingTargetProfileId : null;
  if (expectedProfileId !== null && identity.profileId !== expectedProfileId) return false;
  if (identity.groupId) {
    return intent.groupId === identity.groupId;
  }
  return intent.groupId === null && intent.profileId === identity.profileId;
}

function isApplicableRuntimeAuthRecoveryProof(
  intent: RuntimeAuthRecoveryIntent,
  proof: RuntimeAuthRecoveryProofByIdentityInput,
): boolean {
  return matchesRuntimeAuthRecoveryIdentity(intent, proof)
    && typeof proof.observedAtMs === 'number'
    && Number.isFinite(proof.observedAtMs)
    && proof.observedAtMs >= intent.armedAtMs
    && (
      proof.proofKind !== 'quota_probe_fresh'
      || intent.classification.kind === 'usage_limit'
      || intent.classification.kind === 'rate_limit'
    );
}

function isPendingRuntimeAuthRecoveryStatus(status: RuntimeAuthRecoveryStatus): boolean {
  return status === 'waiting'
    || status === 'checking'
    || status === 'resumed_awaiting_proof';
}

function isWaitingRuntimeAuthRecoveryStatus(status: RuntimeAuthRecoveryStatus): boolean {
  return status === 'waiting' || status === 'resumed_awaiting_proof';
}

function resolveEarlierRetryAtMs(
  previous: number | null,
  next: number | null,
): number | null {
  if (previous === null) return next;
  if (next === null) return previous;
  return Math.min(previous, next);
}

function mergePendingVisibleEvents(
  previous: ReadonlyArray<RuntimeAuthRecoveryPendingVisibleEvent> | undefined,
  next: ReadonlyArray<RuntimeAuthRecoveryPendingVisibleEvent> | undefined,
): ReadonlyArray<RuntimeAuthRecoveryPendingVisibleEvent> | undefined {
  const merged = [...(previous ?? [])];
  for (const candidate of next ?? []) {
    const index = merged.findIndex((existing) => existing.attemptId === candidate.attemptId && existing.transition === candidate.transition);
    if (index >= 0) merged[index] = candidate;
    else merged.push(candidate);
  }
  return merged.length > 0 ? merged : undefined;
}

function transitionRank(transition: RuntimeAuthRecoveryTransition | undefined): number {
  if (transition === 'working') return 0;
  if (transition === 'scheduled') return 1;
  if (transition === 'terminal' || transition === 'recovered') return 2;
  return -1;
}

function withRuntimeAuthWaitPresentation(intent: RuntimeAuthRecoveryIntent): RuntimeAuthRecoveryIntent {
  if (!intent.attemptId) return intent;
  const transcriptEvent = buildRuntimeAuthRecoveryTranscriptEvent({
    status: 'retry_scheduled',
    classification: intent.classification,
    uxDiagnostic: buildRuntimeAuthRecoveryScheduledUxDiagnostic({
      classification: intent.classification,
      nextRetryAtMs: intent.nextRetryAtMs,
      reason: intent.lastError,
    }),
    nextRetryAtMs: intent.nextRetryAtMs,
    attempt: intent.attemptCount,
    terminal: false,
    reason: intent.lastError ?? 'awaiting_limit_reset',
  });
  if (!transcriptEvent) return intent;
  return {
    ...intent,
    lastSettledTransition: 'scheduled',
    pendingVisibleEvents: mergePendingVisibleEvents(intent.pendingVisibleEvents, [
      { attemptId: intent.attemptId, transition: 'scheduled', transcriptEvent },
    ]),
  };
}

/** The Session goes on, so the wait it showed has no check left to wait for. Its proof still settles the attempt. */
function endShownWait(intent: RuntimeAuthRecoveryIntent, shown: RuntimeAuthRecoveryIntent): RuntimeAuthRecoveryIntent {
  return shown.lastSettledTransition === 'scheduled' && shown.nextRetryAtMs !== null
    ? withRuntimeAuthWaitPresentation(intent) : intent;
}

/** What a recovery was about, for the history of the Session. Older entries and other faults carry no cause. */
function readRecoveryCause(kind: ConnectedServiceRuntimeFailureClassification['kind']): 'usage_limit_recovery' | 'sign_in_recovery' | null {
  if (kind === 'usage_limit') return 'usage_limit_recovery';
  return mapRuntimeFailureKindToDaemonWorkErrorKind(kind) === 'auth_failed' ? 'sign_in_recovery' : null;
}

function readRecoveredReason(intent: RuntimeAuthRecoveryIntent): string {
  const cause = readRecoveryCause(intent.classification.kind);
  // Only a limit the Session was seen waiting for has an end to tell; otherwise the account change is the news.
  const told = cause === 'usage_limit_recovery' ? intent.lastSettledTransition === 'scheduled' : cause !== null;
  return told ? `${cause}_succeeded` : 'provider_outcome_proven';
}

function buildReconnectRequiredUxDiagnostic(classification: ConnectedServiceRuntimeFailureClassification): ConnectedServiceUxDiagnosticV1 {
  return buildConnectedServiceUxDiagnostic({
    code: CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired,
    failurePhase: 'runtime_auth_recovery', source: 'runtime_auth_recovery',
    serviceId: classification.serviceId, profileId: classification.profileId, groupId: classification.groupId,
    retryable: false,
  });
}

function settleVisibleTransition(
  intent: RuntimeAuthRecoveryIntent,
  transition: Extract<RuntimeAuthRecoveryTransition, 'terminal' | 'recovered'>,
  reason: string,
  nextRetryAtMs?: number,
): RuntimeAuthRecoveryIntent {
  if (!intent.attemptId || transitionRank(transition) <= transitionRank(intent.lastSettledTransition)) return intent;
  const transcriptEvent = buildRuntimeAuthRecoveryTranscriptEvent({
    status: transition === 'recovered' ? 'recovered' : 'cancelled',
    classification: intent.classification,
    attempt: intent.attemptCount,
    nextRetryAtMs,
    terminal: true,
    reason,
    ...(reason === CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired
      ? { uxDiagnostic: buildReconnectRequiredUxDiagnostic(intent.classification) } : {}),
  });
  return {
    ...intent,
    lastSettledTransition: transition,
    ...(transcriptEvent ? {
      pendingVisibleEvents: mergePendingVisibleEvents(intent.pendingVisibleEvents, [{
        attemptId: intent.attemptId,
        transition,
        transcriptEvent,
      }]),
    } : {}),
  };
}

function mergeRuntimeAuthRecoveryIntent(
  previous: RuntimeAuthRecoveryIntent | null,
  next: RuntimeAuthRecoveryIntent,
): RuntimeAuthRecoveryIntent {
  if (!previous || !hasSameRuntimeAuthRecoveryKey(previous, next)) return next;
  if (previous.status === 'recovered' || previous.status === 'cancelled' || previous.status === 'exhausted') {
    if (previous.attemptId === next.attemptId) return previous;
    // Only a fresh in-band provider report owns a new recovery epoch. A later handler/apply
    // failure without the original attempt id is still fallout from the settled attempt and must
    // not revive it merely because its caller omitted the report id.
    return next.lastSettledTransition === 'working'
      || (next.lastSettledTransition === 'scheduled' && next.failureReason === 'source_tuple_superseded')
      ? next : previous;
  }
  if (!isDeepStrictEqual(
    readRuntimeAuthFailureReportSourceIdentity({ ...previous.classification, runtimeIssueFingerprint: undefined }),
    readRuntimeAuthFailureReportSourceIdentity({ ...next.classification, runtimeIssueFingerprint: undefined }),
  )) return next;
  if (next.classification.runtimeIssueFingerprint
    && (!previous.classification.runtimeIssueFingerprint || !sameUsageLimitIssueFingerprint(
      previous.classification.runtimeIssueFingerprint, next.classification.runtimeIssueFingerprint,
    ))) return next;
  const classification = previous.classification.runtimeIssueFingerprint
    && !next.classification.runtimeIssueFingerprint
    && isDeepStrictEqual(
      { ...previous.classification, runtimeIssueFingerprint: undefined },
      { ...next.classification, runtimeIssueFingerprint: undefined },
    )
    ? { ...next.classification, runtimeIssueFingerprint: previous.classification.runtimeIssueFingerprint }
    : next.classification;
  if (previous.status === 'checking') {
    return previous;
  }
  return {
    ...next,
    classification,
    attemptId: previous.attemptId ?? next.attemptId,
    lastSettledTransition: previous.lastSettledTransition ?? next.lastSettledTransition,
    ...(mergePendingVisibleEvents(previous.pendingVisibleEvents, next.pendingVisibleEvents) === undefined
      ? {}
      : { pendingVisibleEvents: mergePendingVisibleEvents(previous.pendingVisibleEvents, next.pendingVisibleEvents) }),
    resumePromptMode: previous.resumePromptMode,
    status: previous.status,
    armedAtMs: previous.armedAtMs,
    attemptCount: previous.attemptCount,
    maxAttempts: 0,
    nextRetryAtMs: resolveEarlierRetryAtMs(previous.nextRetryAtMs, next.nextRetryAtMs),
    // Enqueues carry no pending target; only result settlement replaces this tuple.
    pendingTargetProfileId: previous.pendingTargetProfileId ?? null,
    pendingTargetGeneration: previous.pendingTargetGeneration ?? null,
    pendingTargetCredentialRevision: previous.pendingTargetCredentialRevision ?? null,
    terminalAtMs: next.terminalAtMs ?? null,
    terminalReason: next.terminalReason ?? null,
  };
}

type RuntimeAuthPendingProofTarget = Readonly<{
  activeProfileId: string | null;
  generation: number | null;
  credentialRevision: ConnectedServiceCredentialRevisionV1 | null;
}>;

function readPendingProofTarget(result: unknown): RuntimeAuthPendingProofTarget | null {
  const switchResult = readRuntimeAuthRecoverySwitchResult(result);
  if (!switchResult) return null;
  const status = readString(switchResult.status);
  const activeProfileId = readString(switchResult.activeProfileId);
  if (
    status !== 'switched'
    && status !== 'observed_generation'
    && !(status === 'credential_refreshed' && activeProfileId !== null)
  ) return null;
  return {
    activeProfileId,
    generation: readNonNegativeNumber(switchResult.generation),
    credentialRevision: ConnectedServiceCredentialRevisionV1Schema.safeParse(switchResult.credentialRevision).data ?? null,
  };
}

function isStaleProfileReplayForPendingProofTarget(input: Readonly<{
  intent: RuntimeAuthRecoveryIntent;
  pendingTarget: RuntimeAuthPendingProofTarget | null;
}>): boolean {
  // The pending proof target is matched by PROFILE, deliberately NOT by group generation:
  // sibling sessions thrash the shared group generation between replays (incident
  // 2026-06-12, gen 81→87), so an exact-generation match never holds and the attempt
  // rollback would otherwise count another provider attempt while the Session is
  // waiting for proof of the same target profile. Timer-driven proof replay is absent;
  // explicit manual checks retain this diagnostic distinction.
  const currentTargetProfileId = input.pendingTarget?.activeProfileId ?? null;
  if (!currentTargetProfileId) return false;
  if (input.intent.pendingTargetProfileId !== currentTargetProfileId) return false;
  const failingProfileId = input.intent.classification.profileId;
  return Boolean(failingProfileId && failingProfileId !== currentTargetProfileId);
}

type SupersededPendingProofIntent = Readonly<{
  key: string;
  intent: RuntimeAuthRecoveryIntent;
}>;

export class RuntimeAuthRecoveryScheduler implements RuntimeAuthRecoverySchedulerLike {
  readonly #nowMs: () => number;
  readonly #baseBackoffMs: number;
  readonly #degradedBackoffMs: number;
  readonly #jitterMs: () => number;
  readonly #scheduler: DurableBackoffRecoveryScheduler<RuntimeAuthRecoveryIntent>;
  readonly #recordDiagnostic: ((event: RuntimeAuthRecoveryDiagnostic) => void) | null;
  readonly #recoveryKeysBySessionId = new Map<string, Set<string>>();
  readonly #requestedResumePromptModeByKey = new Map<string, 'standard' | 'off' | 'custom'>();
  #pendingVisibleEventDrainTimer: ReturnType<typeof setTimeout> | null = null;
  #pendingVisibleEventDrainInFlight = false;
  readonly #pendingVisibleEventDrainRequested = new Set<string>();
  #pendingVisibleEventDrainDisposed = false;
  #pendingVisibleEventDeliver: ((delivery: RuntimeAuthRecoveryVisibleEventDelivery) => Promise<void>) | null = null;
  #pendingVisibleEventRetryDelayMs = 2_000;
  #pendingVisibleEventDrainError: ((error: unknown) => void) | null = null;

  constructor(deps: Readonly<{
    nowMs: () => number;
    baseBackoffMs?: number;
    maxBackoffMs?: number;
    jitterMs?: () => number;
    degradedBackoffMs?: number;
    recover: (input: Readonly<{
      sessionId: string;
      switchesThisTurn?: number;
      classification: ConnectedServiceRuntimeFailureClassification;
      resumePromptMode: 'standard' | 'off' | 'custom';
      recoveryInvocationSource: 'scheduler_retry';
      signal: AbortSignal;
      interruptedOriginId?: string;
    }>) => Promise<unknown>;
    continueAfterUsageLimitReset?: (intent: RuntimeAuthRecoveryIntent, context: {
      probeRequired: boolean;
      /** The choice given with the Check now that runs this attempt. */
      requestedResumePromptMode?: 'standard' | 'off' | 'custom';
    }) => Promise<unknown>;
    recordDiagnostic?: (event: RuntimeAuthRecoveryDiagnostic) => void;
    durableStore?: DurableBackoffRecoveryStore<RuntimeAuthRecoveryIntent>;
  }>) {
    this.#nowMs = deps.nowMs;
    this.#baseBackoffMs = clampPositiveInteger(deps.baseBackoffMs, DEFAULT_RUNTIME_AUTH_RECOVERY_BASE_BACKOFF_MS);
    const maxBackoffMs = clampPositiveInteger(deps.maxBackoffMs, DEFAULT_RUNTIME_AUTH_RECOVERY_MAX_BACKOFF_MS);
    this.#degradedBackoffMs = clampPositiveInteger(deps.degradedBackoffMs, DEFAULT_RUNTIME_AUTH_RECOVERY_DEGRADED_BACKOFF_MS);
    this.#jitterMs = deps.jitterMs ?? (() => 0);
    this.#recordDiagnostic = deps.recordDiagnostic ?? null;
    // Only attempts restored before this process's intake lost their in-band owner.
    // Live initial attempts keep their null deadline until the handler settles.
    const restoredInitialAttemptIds = new Set((deps.durableStore?.readAll?.() ?? []).flatMap(([, value]) => {
      const intent = normalizeRuntimeAuthRecoveryIntent(value);
      return intent?.status === 'waiting' && intent.lastSettledTransition === 'working'
        && intent.nextRetryAtMs === null && intent.attemptId ? [intent.attemptId] : [];
    }));
    this.#scheduler = new DurableBackoffRecoveryScheduler<RuntimeAuthRecoveryIntent>({
      nowMs: deps.nowMs,
      baseBackoffMs: this.#baseBackoffMs,
      maxBackoffMs,
      jitterMs: this.#jitterMs,
      store: deps.durableStore,
      normalizeIntent: normalizeRuntimeAuthRecoveryIntent,
      getStatus: (intent) => intent.status === 'resumed_awaiting_proof'
        ? 'waiting'
        : intent.status === 'recovered'
          ? 'cancelled'
          : intent.status,
      getNextRetryAtMs: (intent) => intent.nextRetryAtMs ?? (
        intent.status === 'waiting' && intent.lastSettledTransition === 'working'
          && intent.attemptId && restoredInitialAttemptIds.has(intent.attemptId)
          ? deps.nowMs() : null
      ),
      getAttemptCount: (intent) => intent.attemptCount,
      getMaxAttempts: () => 0,
      markChecking: (intent, attemptCount) => ({
        ...intent,
        status: 'checking',
        attemptCount,
      }),
      markWaiting: (intent, next) => withRuntimeAuthWaitPresentation({
        ...intent,
        status: intent.status === 'resumed_awaiting_proof' ? 'resumed_awaiting_proof' : 'waiting',
        nextRetryAtMs: next.nextRetryAtMs,
        lastError: next.lastError,
      }),
      markCancelled: (intent) => ({
        ...settleVisibleTransition(intent, intent.lastSettledTransition === 'recovered' ? 'recovered' : 'terminal', intent.terminalReason
          ?? `${readRecoveryCause(intent.classification.kind) ?? 'runtime_auth_recovery'}_cancelled`),
        status: intent.lastSettledTransition === 'recovered' ? 'recovered' : 'cancelled',
        nextRetryAtMs: null,
        terminalAtMs: deps.nowMs(),
      }),
      markExhausted: (intent, next) => ({
        ...settleVisibleTransition(intent, 'terminal', next.lastError ?? 'max_attempts_exhausted'),
        status: 'exhausted',
        nextRetryAtMs: null,
        lastError: next.lastError,
        terminalAtMs: deps.nowMs(),
        terminalReason: next.lastError,
      }),
      recover: async (intent, context) => {
        this.#emit({
          event: 'runtime_auth_recovery_retry',
          sessionId: intent.sessionId,
          serviceId: intent.classification.serviceId,
          groupId: intent.classification.groupId,
          profileId: intent.classification.profileId,
          failurePhase: intent.failurePhase,
          attemptCount: intent.attemptCount,
          errorClassification: intent.lastErrorClassification,
          failureKind: intent.classification.kind,
        });
        // One account's wait asks that account whenever it is checked. The failure's own handler
        // compares the exact credential revision, which every token refresh changes.
        const continueAfterReset = intent.classification.kind === 'usage_limit'
          && intent.classification.groupId === null
          && intent.classification.quotaScope === 'account' ? deps.continueAfterUsageLimitReset : undefined;
        const resetAtMs = intent.classification.resetsAtMs ?? null;
        const probeRequired = Boolean(continueAfterReset) && !(resetAtMs !== null && resetAtMs <= this.#nowMs());
        const keepAccountWait = () => ({
          status: 'wait' as const, lastError: intent.lastError,
          nextRetryAtMs: resolveEarliestFutureWaitCandidateMs([intent.nextRetryAtMs, resetAtMs], this.#nowMs())
            ?? this.#nowMs() + DEFAULT_USAGE_LIMIT_RECOVERY_BACKOFF_MS,
          intent: { ...intent, status: 'waiting' as const, attemptCount: Math.max(0, intent.attemptCount - 1) },
        });
        try {
          const continuingAfterReset = Boolean(continueAfterReset);
          const alreadyAwaitingContinuationProof = continuingAfterReset
            && intent.lastError === 'usage_limit_continuation_awaiting_provider_outcome';
          const result = continueAfterReset
            ? alreadyAwaitingContinuationProof
              ? { status: 'continuation_enqueued' }
              : await continueAfterReset(intent, { probeRequired,
                requestedResumePromptMode: this.#requestedResumePromptModeByKey.get(this.#keyForIntent(intent)) })
            : await deps.recover({
                sessionId: intent.sessionId,
                classification: { ...intent.classification, replayedFailureObservedAtMs: intent.armedAtMs },
                resumePromptMode: intent.resumePromptMode === 'off' || intent.resumePromptMode === 'custom'
                  ? intent.resumePromptMode
                  : 'standard',
                recoveryInvocationSource: 'scheduler_retry',
                signal: context.signal,
                interruptedOriginId: intent.attemptId ?? this.#keyForIntent(intent),
              });
          intent = context.currentIntent();
          if (probeRequired && asRecord(result)?.status === 'not_ready') {
            return keepAccountWait();
          }
          if (probeRequired && asRecord(result)?.status === 'reconnect_required') {
            const errorCode = CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired;
            return { status: 'terminal' as const, lastError: errorCode, intent: { ...intent, terminalReason: errorCode },
              wakeResult: { status: 'terminal', errorCode, uxDiagnostic: buildReconnectRequiredUxDiagnostic(intent.classification) } };
          }
          if (asRecord(result)?.status === 'continuation_cancelled') {
            return { status: 'terminal' as const, lastError: 'usage_limit_continuation_cancelled', intent: {
              ...intent, terminalReason: 'usage_limit_continuation_cancelled',
            } };
          }
          const disposition = resolveRuntimeAuthRecoveryDisposition({ result, intent, nowMs: this.#nowMs() });
          if (disposition?.kind === 'provider_outcome_proven') {
            return {
              status: 'success' as const,
              intent: settleVisibleTransition(intent, 'recovered', readRecoveredReason(intent)),
            };
          }
          const supersededReason = readRuntimeAuthRecoverySupersededReason(result);
          if (supersededReason) {
            return { status: 'superseded' as const, reason: supersededReason };
          }
          if (disposition?.kind === 'temporary_retry_handoff') {
            return { status: 'superseded' as const, reason: disposition.status };
          }
          if (disposition?.kind === 'retired') {
            return { status: 'superseded' as const, reason: disposition.reason,
              ...(disposition.multiProviderPoolRecoveryV1 ? { wakeResult: { status: disposition.reason,
                multiProviderPoolRecoveryV1: disposition.multiProviderPoolRecoveryV1 } } : {}),
            };
          }
          if (disposition?.kind === 'durable_wait') {
            return {
              status: 'wait' as const,
              nextRetryAtMs: disposition.nextRetryAtMs,
              lastError: disposition.reason,
              intent: {
                ...intent,
                status: 'waiting',
                attemptCount: Math.max(0, intent.attemptCount - 1),
                nextRetryAtMs: disposition.nextRetryAtMs,
                lastError: disposition.reason,
                terminalReason: null,
              },
            };
          }
          if (disposition?.kind === 'local_completion') {
            const pendingTarget = readPendingProofTarget(result);
            const continuationRevision = continuingAfterReset
              ? ConnectedServiceCredentialRevisionV1Schema.safeParse(asRecord(result)?.credentialRevision).data
                ?? intent.pendingTargetCredentialRevision
              : null;
            const coalescedReplay = isStaleProfileReplayForPendingProofTarget({
              intent,
              pendingTarget,
            });
            const coalescedReplayCount = intent.coalescedReplayCount ?? 0;
            const rollbackAttempt = (alreadyAwaitingContinuationProof && context.reason === 'manual')
              || (!continuingAfterReset && (isUntargetedProviderOutcomeProofWaitRefresh({
              intent,
              pendingTarget,
            }) || coalescedReplay));
            const unprovenOutcomeError = continuingAfterReset
              ? 'usage_limit_continuation_awaiting_provider_outcome'
              : RUNTIME_AUTH_RECOVERY_UNPROVEN_PROVIDER_OUTCOME_ERROR;
            return {
              status: 'pending' as const,
              wakeResult: { status: 'waiting' },
              intent: endShownWait({
                ...intent,
                status: 'resumed_awaiting_proof',
                nextRetryAtMs: null,
                attemptCount: rollbackAttempt ? Math.max(0, intent.attemptCount - 1) : intent.attemptCount,
                lastError: unprovenOutcomeError,
                ...(coalescedReplay ? { coalescedReplayCount: coalescedReplayCount + 1 } : {}),
                ...(continuationRevision
                  ? {
                      pendingTargetProfileId: intent.profileId,
                      pendingTargetGeneration: null,
                      pendingTargetCredentialRevision: continuationRevision,
                    }
                  : pendingTarget
                  ? {
                      pendingTargetProfileId: pendingTarget.activeProfileId,
                      pendingTargetGeneration: pendingTarget.generation,
                      pendingTargetCredentialRevision: pendingTarget.credentialRevision,
                    }
                  : {
                      pendingTargetProfileId: intent.pendingTargetProfileId ?? null,
                      pendingTargetGeneration: intent.pendingTargetGeneration ?? null,
                      pendingTargetCredentialRevision: intent.pendingTargetCredentialRevision ?? null,
                    }),
              }, intent),
            };
          }
          if (disposition?.kind === 'terminal') {
            return {
              status: 'terminal' as const,
              lastError: disposition.reason,
              ...(disposition.multiProviderPoolRecoveryV1 ? { wakeResult: {
                status: disposition.reason === 'multi_provider_pool_exhausted' ? disposition.reason : 'multi_provider_pool_blocked',
                errorCode: disposition.reason, multiProviderPoolRecoveryV1: disposition.multiProviderPoolRecoveryV1,
              } } : {}),
              intent: {
                ...intent,
                lastError: disposition.reason,
                terminalReason: disposition.reason,
                ...(disposition.multiProviderPoolRecoveryV1
                  ? { multiProviderPoolRecoveryV1: disposition.multiProviderPoolRecoveryV1 } : {}),
              },
            };
          }
          if (isTerminalRecoveryResult(result)) {
            const terminalReason = resolveTerminalRecoveryReason(result) ?? 'terminal_recovery_result';
            return {
              status: 'terminal' as const,
              lastError: terminalReason,
              intent: {
                ...intent,
                lastError: terminalReason,
                terminalReason,
              },
            };
          }
          // S2: a degraded daemon-lifecycle / endpoint-unavailable outcome is non-terminal — keep
          // the recovery waiting so a healthy daemon/endpoint re-drives it. Route it onto the
          // local retry path so a local outage is not counted as a provider attempt.
          if (isDegradedLifecycleRecoveryResult(result)) {
            return buildDegradedRecoveryOutcome({
              intent,
              reason: resolveDegradedReason(result),
              nowMs: this.#nowMs(),
              degradedBackoffMs: this.#degradedBackoffMs,
            });
          }
          const applyFailure = classifyApplyFailure(result);
          if (applyFailure?.classification) {
            if (!applyFailure.classification.retryable) {
              const terminalReason = applyFailure.terminalReason ?? applyFailure.lastError;
              return {
                status: 'terminal' as const,
                lastError: terminalReason,
                intent: {
                  ...intent,
                  lastError: applyFailure.lastError,
                  terminalReason,
                },
              };
            }
            return {
              status: 'wait' as const,
              lastError: applyFailure.lastError,
              intent: {
                ...intent,
                failurePhase: 'apply',
                failureReason: readApplyFailureDiagnostics(result).errorCode ?? intent.failureReason,
                lastErrorClassification: applyFailure.classification,
              },
            };
          }
          return { status: 'terminal' as const, lastError: 'non_retryable_recovery_result' };
        } catch (error) {
          intent = context.currentIntent();
          const thrownApplyFailure = classifyThrownApplyFailure(error);
          if (thrownApplyFailure) {
            if (!thrownApplyFailure.classification?.retryable) {
              return { status: 'terminal' as const, lastError: thrownApplyFailure.lastError };
            }
            return {
              status: 'wait' as const,
              lastError: thrownApplyFailure.lastError,
              intent: {
                ...intent,
                failurePhase: 'apply',
                failureReason: thrownApplyFailure.failureReason,
                lastError: thrownApplyFailure.lastError,
                lastErrorClassification: thrownApplyFailure.classification,
              },
            };
          }
          const handlerError = classifyHandlerError(error);
          const errorClassification = handlerError.classification;
          if (!errorClassification.retryable) {
            return { status: 'terminal' as const, lastError: errorClassification.kind };
          }
          if (probeRequired) return keepAccountWait();
          // S2: a connection-level endpoint outage thrown during the recovery fetch
          // (ECONNREFUSED / socket hang up / reset = `network`) is a degraded local condition, not a
          // provider failure. Group lease contention likewise waits for local coordination without
          // spending provider attempts. Both use the existing local retry path. Other
          // timeouts stay on the normal track: a slow-but-reachable endpoint can be recoverable.
          if (handlerError.degradedReason) {
            return buildDegradedRecoveryOutcome({
              intent: {
                ...intent,
                lastError: readErrorMessage(error) ?? errorClassification.kind,
                lastErrorClassification: errorClassification,
              },
              reason: handlerError.degradedReason,
              nowMs: this.#nowMs(),
              degradedBackoffMs: this.#degradedBackoffMs,
            });
          }
          return {
            status: 'wait' as const,
            lastError: readErrorMessage(error) ?? errorClassification.kind,
            intent: {
              ...intent,
              lastErrorClassification: errorClassification,
            },
          };
        }
      },
      clearOnSuccess: false,
      onSuccess: async ({ intent }) => {
        if (!intent.attemptId) {
          const key = this.#keyForIntent(intent);
          await this.#scheduler.clear({ sessionId: key });
          this.#forgetIntent(intent.sessionId, key);
        }
        const recoveredEvent = intent.pendingVisibleEvents?.find((candidate) => candidate.transition === 'recovered');
        this.#emit({
          event: 'runtime_auth_recovery_success',
          sessionId: intent.sessionId,
          serviceId: intent.classification.serviceId,
          groupId: intent.classification.groupId,
          profileId: intent.classification.profileId,
          failurePhase: intent.failurePhase,
          attemptCount: intent.attemptCount,
          failureKind: intent.classification.kind,
          ...(recoveredEvent ? { transcriptEvent: recoveredEvent.transcriptEvent } : {}),
        });
      },
      onSettled: ({ intent }) => this.wakePendingVisibleEventDrain(intent.sessionId),
      onSuperseded: ({ intent, reason }) => {
        this.#forgetIntent(intent.sessionId, this.#keyForIntent(intent));
        this.#emit({
          event: 'runtime_auth_recovery_superseded',
          sessionId: intent.sessionId,
          serviceId: intent.classification.serviceId,
          groupId: intent.classification.groupId,
          profileId: intent.classification.profileId,
          failurePhase: intent.failurePhase,
          attemptCount: intent.attemptCount,
          reason: reason ?? 'recovery_superseded',
        });
      },
      onDelayed: ({ intent, retryAtMs, reason }) => this.#emit({
        event: 'runtime_auth_recovery_delayed',
        sessionId: intent.sessionId,
        serviceId: intent.classification.serviceId,
        groupId: intent.classification.groupId,
        profileId: intent.classification.profileId,
        failurePhase: intent.failurePhase,
        attemptCount: intent.attemptCount,
        nextRetryAtMs: retryAtMs,
        reason,
        errorClassification: intent.lastErrorClassification,
        transcriptEvent: intent.pendingVisibleEvents?.find((event) => event.transition === 'scheduled')?.transcriptEvent,
      }),
      onExhausted: ({ intent, lastError }) => {
        const reason = lastError ?? 'max_attempts_exhausted';
        const uxDiagnostic = buildConnectedServiceUxDiagnostic({
          code: CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.recoveryDeadLettered,
          failurePhase: 'runtime_auth_recovery',
          source: 'runtime_auth_recovery',
          serviceId: intent.classification.serviceId,
          profileId: intent.classification.profileId,
          groupId: intent.classification.groupId,
          retryable: true,
          diagnostics: {
            reason,
            attemptCount: intent.attemptCount,
          },
        });
        const transcriptEvent = buildRuntimeAuthRecoveryTranscriptEvent({
          status: 'dead_lettered',
          classification: intent.classification,
          uxDiagnostic,
          attempt: intent.attemptCount,
          terminal: true,
          reason,
        });
        this.#emit({
          event: 'runtime_auth_recovery_dead_letter',
          sessionId: intent.sessionId,
          serviceId: intent.classification.serviceId,
          groupId: intent.classification.groupId,
          profileId: intent.classification.profileId,
          failurePhase: intent.failurePhase,
          attemptCount: intent.attemptCount,
          reason,
          errorClassification: intent.lastErrorClassification,
          failureKind: intent.classification.kind,
          uxDiagnostic,
          ...(transcriptEvent ? { transcriptEvent } : {}),
        });
      },
  });
  }

  async beginClassifiedFailure(input: Readonly<{
    reportId?: string;
    sessionId: string;
    switchesThisTurn?: number;
    classification: ConnectedServiceRuntimeFailureClassification;
    resumePromptMode?: 'standard' | 'off' | 'custom';
    deferToScheduler?: boolean;
  }>): Promise<RuntimeAuthRecoveryScheduleResult> {
    // The old member's reset does not govern a retry on its proven adopted successor.
    const retryAfterMs = input.deferToScheduler ? undefined : resolveClassifiedFailureRetryAfterMs({
      classification: input.classification,
      nowMs: this.#nowMs(),
    });
    return await this.#enqueue({
      sessionId: input.sessionId,
      classification: input.classification,
      failurePhase: 'handler',
      failureReason: input.deferToScheduler ? 'source_tuple_superseded' : 'classified_failure_reported',
      lastError: input.classification.kind,
      errorClassification: {
        kind: mapRuntimeFailureKindToDaemonWorkErrorKind(input.classification.kind),
        retryable: true,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
      },
      terminalReason: null,
      resumePromptMode: input.resumePromptMode,
      reportId: input.reportId,
      transition: input.deferToScheduler ? 'scheduled' : 'working',
      projectVisibleEvent: input.deferToScheduler === true,
    });
  }

  async enqueueHandlerFailure(input: Readonly<{
    reportId?: string;
    expectedAttemptId?: string;
    sessionId: string;
    switchesThisTurn?: number;
    classification: ConnectedServiceRuntimeFailureClassification;
    error: unknown;
  }>): Promise<RuntimeAuthRecoveryScheduleResult> {
    const thrownApplyFailure = classifyThrownApplyFailure(input.error);
    if (thrownApplyFailure) {
      return await this.#enqueue({
        sessionId: input.sessionId,
        classification: input.classification,
        failurePhase: 'apply',
        failureReason: thrownApplyFailure.failureReason,
        lastError: thrownApplyFailure.lastError,
        errorClassification: thrownApplyFailure.classification,
        terminalReason: thrownApplyFailure.classification?.retryable === true
          ? null
          : thrownApplyFailure.terminalReason ?? 'non_retryable_apply_failure',
        reportId: input.reportId,
        expectedAttemptId: input.expectedAttemptId,
        transition: 'scheduled',
        projectVisibleEvent: true,
      });
    }
    const errorClassification = classifyHandlerError(input.error).classification;
    return await this.#enqueue({
      sessionId: input.sessionId,
      classification: input.classification,
      failurePhase: 'handler',
      lastError: readErrorMessage(input.error) ?? errorClassification.kind,
      errorClassification,
      terminalReason: isTerminalRuntimeFailureClassification(input.classification) || !errorClassification.retryable
        ? 'non_retryable_handler_failure'
        : null,
      reportId: input.reportId,
      expectedAttemptId: input.expectedAttemptId,
      transition: 'scheduled',
      projectVisibleEvent: true,
    });
  }

  async enqueueApplyFailure(input: Readonly<{
    reportId?: string;
    expectedAttemptId?: string;
    sessionId: string;
    switchesThisTurn?: number;
    classification: ConnectedServiceRuntimeFailureClassification;
    result: unknown;
  }>): Promise<RuntimeAuthRecoveryScheduleResult> {
    const applyFailure = classifyApplyFailure(input.result);
    return await this.#enqueue({
      sessionId: input.sessionId,
      classification: input.classification,
      failurePhase: 'apply',
      failureReason: applyFailure?.failureReason
        ?? readApplyFailureDiagnostics(input.result).errorCode
        ?? 'non_retryable_apply_failure',
      lastError: applyFailure?.lastError ?? 'non_retryable_apply_failure',
      errorClassification: applyFailure?.classification ?? null,
      terminalReason: applyFailure?.classification?.retryable === true
        ? null
        : applyFailure?.terminalReason ?? 'non_retryable_apply_failure',
      reportId: input.reportId,
      expectedAttemptId: input.expectedAttemptId,
      transition: 'scheduled',
      projectVisibleEvent: true,
    });
  }

  #buildKey(input: RuntimeAuthRecoveryKeyParts): string {
    return buildRuntimeAuthRecoveryKey(input);
  }

  #keyForIntent(intent: RuntimeAuthRecoveryIntent): string {
    return this.#buildKey({
      sessionId: intent.sessionId,
      serviceId: intent.serviceId,
      profileId: intent.profileId,
      groupId: intent.groupId,
      failingAccessTokenFingerprint: intent.classification.failingAccessTokenFingerprint ?? null,
    });
  }

  #rememberIntent(intent: RuntimeAuthRecoveryIntent): void {
    const key = this.#keyForIntent(intent);
    const keys = this.#recoveryKeysBySessionId.get(intent.sessionId) ?? new Set<string>();
    keys.add(key);
    this.#recoveryKeysBySessionId.set(intent.sessionId, keys);
  }

  #forgetIntent(sessionId: string, key: string): void {
    const keys = this.#recoveryKeysBySessionId.get(sessionId);
    if (keys?.delete(key) && keys.size === 0) this.#recoveryKeysBySessionId.delete(sessionId);
  }

  #readForSession(
    sessionId: string,
    read: (key: string) => RuntimeAuthRecoveryIntent | null = key => this.#scheduler.read(key),
  ): ReadonlyArray<RuntimeAuthRecoveryIntent> {
    const intents: RuntimeAuthRecoveryIntent[] = [];
    for (const key of this.#recoveryKeysBySessionId.get(sessionId) ?? []) {
      const intent = read(key);
      if (!intent || intent.sessionId !== sessionId) continue;
      intents.push(intent);
    }
    if (intents.length > 0) return intents;

    const legacyIntent = read(sessionId);
    return legacyIntent ? [legacyIntent] : [];
  }

  #readSessionSnapshot(sessionIds: readonly string[]): (sessionId: string) => ReadonlyArray<RuntimeAuthRecoveryIntent> {
    const keys = new Set(sessionIds);
    for (const sessionId of sessionIds) {
      for (const key of this.#recoveryKeysBySessionId.get(sessionId) ?? []) keys.add(key);
    }
    const read = this.#scheduler.readSnapshot([...keys], { schedule: false });
    return sessionId => this.#readForSession(sessionId, read);
  }

  /**
   * Stop all armed recovery timers during daemon shutdown. Durable waiting and presentation
   * custody remain stored; dispose never fires recovery work during teardown.
   */
  dispose(): void {
    this.#pendingVisibleEventDrainDisposed = true;
    if (this.#pendingVisibleEventDrainTimer) clearTimeout(this.#pendingVisibleEventDrainTimer);
    this.#pendingVisibleEventDrainTimer = null;
    this.#scheduler.dispose();
  }

  hydratePassive(): ReadonlyArray<RuntimeAuthRecoveryIntent> {
    const intents = this.#scheduler.hydrate({ schedule: false });
    for (const intent of intents) this.#rememberIntent(intent);
    return intents;
  }

  /** Arm durable deadlines after publication; the shared scheduler owns asynchronous execution. */
  hydrate(): ReadonlyArray<RuntimeAuthRecoveryIntent> {
    const intents = this.#scheduler.hydrate();
    for (const intent of intents) this.#rememberIntent(intent);
    return intents;
  }

  async drainPendingVisibleEvents(
    deliver: (delivery: RuntimeAuthRecoveryVisibleEventDelivery) => Promise<void>,
    sessionId?: string,
  ): Promise<number> {
    let delivered = 0;
    const sessionIds = sessionId ? [sessionId] : [...this.#recoveryKeysBySessionId.keys()];
    const intents = sessionIds.flatMap(this.#readSessionSnapshot(sessionIds));
    for (const intent of intents) {
      const recoveryKey = this.#keyForIntent(intent);
      for (const pending of intent.pendingVisibleEvents ?? []) {
        const current = normalizeRuntimeAuthRecoveryIntent(this.#scheduler.read(recoveryKey, { schedule: false })) ?? intent;
        await deliver({ sessionId: intent.sessionId, ...pending, recoveryIntent: current });
        await this.#acknowledgePendingVisibleEvent(recoveryKey, pending);
        delivered += 1;
      }
    }
    return delivered;
  }

  schedulePendingVisibleEventDrain(input: Readonly<{
    deliver: (delivery: RuntimeAuthRecoveryVisibleEventDelivery) => Promise<void>;
    sessionId?: string;
    delayMs?: number;
    retryDelayMs?: number;
    onError?: (error: unknown) => void;
  }>): void {
    if (this.#pendingVisibleEventDrainDisposed) return;
    this.#pendingVisibleEventDeliver = input.deliver;
    this.#pendingVisibleEventRetryDelayMs = typeof input.retryDelayMs === 'number' && Number.isFinite(input.retryDelayMs)
      ? Math.min(60_000, Math.max(0, Math.trunc(input.retryDelayMs)))
      : this.#pendingVisibleEventRetryDelayMs;
    this.#pendingVisibleEventDrainError = input.onError ?? this.#pendingVisibleEventDrainError;
    const sessionIds = input.sessionId ? [input.sessionId] : [...this.#recoveryKeysBySessionId.keys()];
    const read = this.#readSessionSnapshot(sessionIds);
    for (const sessionId of sessionIds) {
      if (read(sessionId).some(intent => intent.pendingVisibleEvents?.length)) {
        this.#pendingVisibleEventDrainRequested.add(sessionId);
      }
    }
    if (this.#pendingVisibleEventDrainRequested.size === 0) return;
    if (this.#pendingVisibleEventDrainTimer || this.#pendingVisibleEventDrainInFlight) return;
    const delayMs = typeof input.delayMs === 'number' && Number.isFinite(input.delayMs)
      ? Math.max(0, Math.trunc(input.delayMs))
      : 2_000;
    this.#pendingVisibleEventDrainTimer = setTimeout(() => {
      this.#pendingVisibleEventDrainTimer = null;
      void this.#runPendingVisibleEventDrain();
    }, delayMs);
    this.#pendingVisibleEventDrainTimer.unref?.();
  }

  /** Existing receiver/reconnect signals request admission, never periodic rediscovery. */
  wakePendingVisibleEventDrain(sessionId?: string): void {
    if (this.#pendingVisibleEventDeliver) {
      this.schedulePendingVisibleEventDrain({ deliver: this.#pendingVisibleEventDeliver, sessionId, delayMs: 0 });
    }
  }

  async #runPendingVisibleEventDrain(): Promise<void> {
    const deliver = this.#pendingVisibleEventDeliver;
    if (!deliver || this.#pendingVisibleEventDrainInFlight) return;
    this.#pendingVisibleEventDrainInFlight = true;
    const sessionIds = Array.from(this.#pendingVisibleEventDrainRequested);
    this.#pendingVisibleEventDrainRequested.clear();
    try {
      for (const sessionId of sessionIds) {
        if (this.#pendingVisibleEventDrainDisposed) break;
        try {
          await this.drainPendingVisibleEvents(deliver, sessionId);
        } catch (error) {
          // Pre-admission misses retain custody until a real wake. Staged delivery
          // and lost ACKs retain their existing outbox/retry ownership.
          const sessionUnavailable = typeof error === 'object' && error !== null
            && 'code' in error && error.code === 'session_unavailable';
          if (!this.#pendingVisibleEventDrainDisposed && !sessionUnavailable) {
            this.#pendingVisibleEventDrainRequested.add(sessionId);
          }
          this.#pendingVisibleEventDrainError?.(error);
        }
      }
    } finally {
      this.#pendingVisibleEventDrainInFlight = false;
    }
    if (!this.#pendingVisibleEventDrainDisposed && this.#pendingVisibleEventDrainRequested.size > 0) {
      // Keep the queued scope: a failed receiver must not poll other parked Sessions.
      const sessionId = this.#pendingVisibleEventDrainRequested.values().next().value;
      this.schedulePendingVisibleEventDrain({ deliver, sessionId, delayMs: this.#pendingVisibleEventRetryDelayMs });
    }
  }

  async #acknowledgePendingVisibleEvent(
    recoveryKey: string,
    pending: RuntimeAuthRecoveryPendingVisibleEvent,
  ): Promise<void> {
    await this.#scheduler.waitForRunningAttempt(recoveryKey);
    await this.#scheduler.transact({
      sessionId: recoveryKey,
      schedule: false,
      transaction: (current) => {
        const intent = normalizeRuntimeAuthRecoveryIntent(current);
        if (!intent) return { intent: null, result: undefined };
        const remaining = intent.pendingVisibleEvents?.filter((candidate) => (
          candidate.attemptId !== pending.attemptId || candidate.transition !== pending.transition
          || !isDeepStrictEqual(candidate.transcriptEvent, pending.transcriptEvent)
        ));
        const { pendingVisibleEvents: _pending, ...rest } = intent;
        return {
          intent: {
            ...rest,
            ...(remaining && remaining.length > 0 ? { pendingVisibleEvents: remaining } : {}),
          },
          result: undefined,
        };
      },
    });
  }

  read(sessionId: string): RuntimeAuthRecoveryIntent | null {
    const intents = this.#readForSession(sessionId);
    return intents.find((intent) => isPendingRuntimeAuthRecoveryStatus(intent.status))
      ?? intents[0]
      ?? null;
  }

  readForSession(sessionId: string): ReadonlyArray<RuntimeAuthRecoveryIntent> {
    return this.#readForSession(sessionId);
  }

  classifyDirectSignInRefusal(
    sessionId: string,
    classification: ConnectedServiceRuntimeFailureClassification,
  ): ConnectedServiceRuntimeFailureClassification {
    if (classification.kind !== 'auth_expired' || classification.groupId !== null || !classification.expectedCredentialRevision) {
      return classification;
    }
    const rejectedRenewal = this.#readForSession(sessionId).find(intent =>
      intent.classification.kind === 'auth_expired'
      && intent.groupId === null
      && intent.serviceId === classification.serviceId
      && isPendingRuntimeAuthRecoveryStatus(intent.status)
      && intent.pendingTargetProfileId === classification.profileId
      && intent.pendingTargetCredentialRevision === classification.expectedCredentialRevision);
    if (!rejectedRenewal) return classification;
    return {
      ...classification,
      kind: 'refresh_failed',
      // Settle against the interrupted attempt's recovery key when the fingerprint changed.
      failingAccessTokenFingerprint: rejectedRenewal.classification.failingAccessTokenFingerprint,
    };
  }

  async recordDirectSignInRenewal(
    attempt: RuntimeAuthRecoveryIntent,
    credentialRevision: ConnectedServiceCredentialRevisionV1,
  ): Promise<void> {
    if (attempt.groupId !== null || !attempt.profileId || attempt.classification.kind !== 'auth_expired') return;
    await this.#scheduler.transact({
      sessionId: this.#keyForIntent(attempt),
      schedule: false,
      updateRunningAttempt: true,
      transaction: current => {
        if (!current || (current.status !== 'waiting' && current.status !== 'checking') || current.attemptId !== attempt.attemptId
          || current.armedAtMs !== attempt.armedAtMs || current.pendingTargetCredentialRevision === credentialRevision) {
          return { intent: current, result: undefined };
        }
        return {
          intent: { ...current, pendingTargetProfileId: current.profileId, pendingTargetCredentialRevision: credentialRevision },
          result: undefined,
        };
      },
    });
  }

  isCurrentUsageLimitContinuation(intent: RuntimeAuthRecoveryIntent): boolean {
    const current = this.readForSession(intent.sessionId).find(candidate => candidate.attemptId === intent.attemptId);
    if (!current || (current.status !== 'checking' && current.status !== 'waiting')
      || current.resumePromptMode !== intent.resumePromptMode) return false;
    const admittedFailure = intent.classification.runtimeIssueFingerprint;
    const currentFailure = current.classification.runtimeIssueFingerprint;
    return !admittedFailure || !currentFailure || sameUsageLimitIssueFingerprint(admittedFailure, currentFailure);
  }

  async wakeMatchingQuotaRecoveries(input: Readonly<{
    fetchedAtMs: number;
    matches: (intent: RuntimeAuthRecoveryIntent) => boolean | Promise<boolean>;
    owns: (sessionId: string) => Promise<boolean>;
  }>): Promise<void> {
    await this.#wakeUsageLimitWaits({
      sessionIds: [...this.#recoveryKeysBySessionId.keys()],
      reason: 'quota_observed',
      eligible: intent => intent.armedAtMs <= input.fetchedAtMs,
      owns: input.owns,
      matches: input.matches,
    });
  }

  /**
   * The Session now runs on another account of its pool, for example because the user switched it.
   * The wait for the failed account is over, so its recovery decides again now.
   */
  async wakeAfterPoolSwitch(input: Readonly<{
    sessionId: string;
    target: Readonly<{ serviceId: string; groupId: string; profileId: string }>;
  }>): Promise<void> {
    await this.#wakeUsageLimitWaits({
      sessionIds: [input.sessionId],
      reason: 'pool_switched',
      eligible: intent => intent.serviceId === input.target.serviceId
        && intent.groupId === input.target.groupId && intent.profileId !== input.target.profileId,
    });
  }

  /**
   * Ends usage-limit waits before their deadline. A person who turned continuing off keeps the wait.
   * Without a deadline the first attempt still runs, so nothing may start it a second time.
   */
  async #wakeUsageLimitWaits(input: Readonly<{
    sessionIds: readonly string[];
    reason: string;
    eligible: (intent: RuntimeAuthRecoveryIntent) => boolean;
    owns?: (sessionId: string) => Promise<boolean>;
    matches?: (intent: RuntimeAuthRecoveryIntent) => boolean | Promise<boolean>;
  }>): Promise<void> {
    const eligible = (intent: RuntimeAuthRecoveryIntent) => intent.status === 'waiting'
      && intent.classification.kind === 'usage_limit' && intent.resumePromptMode !== 'off'
      && intent.nextRetryAtMs !== null && input.eligible(intent);
    const wakes = [];
    const read = this.#readSessionSnapshot(input.sessionIds);
    for (const sessionId of input.sessionIds) {
      const intents = read(sessionId).filter(eligible);
      if (intents.length === 0) continue;
      wakes.push((async () => {
        if (input.owns && !await input.owns(sessionId)) return;
        await Promise.all(intents.map(async intent => {
          if (input.matches && !await input.matches(intent)) return;
          await this.#scheduler.wake({
            sessionId: this.#keyForIntent(intent), reason: input.reason,
            expectedCurrent: current => current.attemptId === intent.attemptId && eligible(current),
          });
        }));
      })());
    }
    await Promise.all(wakes);
  }

  /** A person turns a cancelled limit wait on again. The same attempt goes on, so a Session never has two. */
  async #reopenCancelledUsageLimitWait(sessionId: string, attemptId: string): Promise<void> {
    const cancelled = this.#readForSession(sessionId).find((intent) => intent.attemptId === attemptId && intent.status === 'cancelled');
    if (!cancelled) return;
    await this.#scheduler.transact<void>({
      sessionId: this.#keyForIntent(cancelled), schedule: false,
      transaction: (value) => {
        const current = normalizeRuntimeAuthRecoveryIntent(value);
        if (current?.attemptId !== attemptId || current.status !== 'cancelled' || current.classification.kind !== 'usage_limit') {
          return { intent: value, result: undefined };
        }
        const { pendingVisibleEvents: _cancellation, ...rest } = current;
        return { result: undefined, intent: {
          ...rest, status: 'waiting', lastSettledTransition: 'working', nextRetryAtMs: null, terminalAtMs: null, terminalReason: null,
          // Newer than the cancellation the Home keeps, and still the time of the failure for the pool.
          armedAtMs: current.armedAtMs + 1,
        } };
      },
    });
  }

  async wake(input: Readonly<{
    sessionId: string; reason: 'timer' | 'manual'; attemptId?: string; resumePromptMode?: 'standard' | 'off' | 'custom'; waitAgain?: boolean;
  }>): Promise<Readonly<{ status: string }>> {
    if (input.waitAgain && input.attemptId !== undefined) await this.#reopenCancelledUsageLimitWait(input.sessionId, input.attemptId);
    const intents = this.#readForSession(input.sessionId);
    let intent = input.attemptId !== undefined
      ? intents.find((candidate) => candidate.attemptId === input.attemptId && isPendingRuntimeAuthRecoveryStatus(candidate.status)) ?? null
      : intents.find((candidate) => isPendingRuntimeAuthRecoveryStatus(candidate.status)) ?? intents[0] ?? null;
    if (input.attemptId !== undefined && !intent) return { status: 'inactive' };
    if (intent && input.resumePromptMode !== undefined) {
      const expectedAttemptId = intent.attemptId;
      intent = await this.#scheduler.transact<RuntimeAuthRecoveryIntent | null>({
        sessionId: this.#keyForIntent(intent), schedule: false,
        transaction: (value, context) => {
          const current = normalizeRuntimeAuthRecoveryIntent(value);
          if (!current || current.attemptId !== expectedAttemptId || !isPendingRuntimeAuthRecoveryStatus(current.status)) {
            return { intent: value, result: null };
          }
          if (current.status !== 'waiting' || !context.unclaimed) return { intent: value, result: current };
          const updated = { ...current, resumePromptMode: input.resumePromptMode };
          return { intent: updated, result: updated };
        },
      });
      if (!intent) return { status: 'inactive' };
    }
    const key = intent ? this.#keyForIntent(intent) : input.sessionId;
    if (input.resumePromptMode !== undefined) this.#requestedResumePromptModeByKey.set(key, input.resumePromptMode);
    const result = await this.#scheduler.wake({
      sessionId: key,
      reason: input.reason,
      ...(input.attemptId !== undefined ? {
        expectedCurrent: (current: RuntimeAuthRecoveryIntent) => current.attemptId === input.attemptId,
      } : {}),
    }).finally(() => { if (input.resumePromptMode !== undefined) this.#requestedResumePromptModeByKey.delete(key); });
    if (result.status === 'terminal') {
      const terminal = this.#readForSession(input.sessionId)[0] ?? null;
      this.#emit({
        event: 'runtime_auth_recovery_terminal',
        sessionId: input.sessionId,
        serviceId: terminal?.serviceId,
        groupId: terminal?.groupId,
        profileId: terminal?.profileId,
        failurePhase: terminal?.failurePhase,
        reason: terminal?.terminalReason ?? 'terminal_recovery_result',
        errorClassification: terminal?.lastErrorClassification ?? null,
      });
    }
    return result;
  }

  async cancel(input: Readonly<{ sessionId: string }>): Promise<RuntimeAuthRecoveryIntent | null> {
    const intents = this.#readForSession(input.sessionId);
    let firstCancelled: RuntimeAuthRecoveryIntent | null = null;
    for (const intent of intents) {
      const cancelled = await this.#scheduler.cancel({ sessionId: this.#keyForIntent(intent) });
      firstCancelled ??= cancelled;
    }
    if (firstCancelled) return firstCancelled;
    return await this.#scheduler.cancel(input);
  }

  async cancelExact(input: Readonly<{ sessionId: string; attemptId: string }>): Promise<ReadonlyArray<RuntimeAuthRecoveryIntent>> {
    const matches = this.#readForSession(input.sessionId).filter((intent) => intent.attemptId === input.attemptId);
    const cancelled: RuntimeAuthRecoveryIntent[] = [];
    for (const intent of matches) {
      const result = await this.#scheduler.transact<RuntimeAuthRecoveryIntent | null>({
        sessionId: this.#keyForIntent(intent),
        transaction: (currentValue) => {
          const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
          if (
            !current
            || current.attemptId !== input.attemptId
          ) return { intent: current, result: null };
          const terminalReason = 'usage_limit_recovery_cancelled';
          const terminal = settleVisibleTransition({
            ...current,
            status: 'cancelled',
            nextRetryAtMs: null,
            terminalAtMs: this.#nowMs(),
            terminalReason,
          }, 'terminal', terminalReason);
          return { intent: terminal, result: terminal };
        },
      });
      if (result) cancelled.push(result);
    }
    if (cancelled.length > 0) this.wakePendingVisibleEventDrain(input.sessionId);
    return cancelled;
  }

  async cancelByKey(input: RuntimeAuthRecoveryKeyParts): Promise<RuntimeAuthRecoveryIntent | null> {
    return await this.#scheduler.cancel({ sessionId: this.#buildKey(input) });
  }

  async markSucceededByKey(
    input: RuntimeAuthRecoveryKeyParts & Readonly<{ expectedAttemptId?: string }>,
  ): Promise<RuntimeAuthRecoveryIntent | null> {
    const key = this.#buildKey(input);
    const cleared = await this.#scheduler.transact<RuntimeAuthRecoveryIntent | null>({
      sessionId: key,
      transaction: (currentValue) => {
        const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
        if (
          !current
          || !isPendingRuntimeAuthRecoveryStatus(current.status)
          || (input.expectedAttemptId && current.attemptId !== input.expectedAttemptId)
        ) {
          return { intent: current, result: null };
        }
        if (!current.attemptId) return { intent: null, result: current };
        const recovered = settleVisibleTransition({
          ...current,
          status: 'recovered',
          nextRetryAtMs: null,
          terminalAtMs: this.#nowMs(),
          terminalReason: 'provider_outcome_proven',
        }, 'recovered', readRecoveredReason(current));
        return { intent: recovered, result: recovered };
      },
    });
    if (!cleared) return null;
    if (!cleared.attemptId) this.#forgetIntent(cleared.sessionId, key);
    this.#emit({
      event: 'runtime_auth_recovery_success',
      sessionId: cleared.sessionId,
      serviceId: cleared.serviceId,
      groupId: cleared.groupId,
      profileId: cleared.profileId,
      failurePhase: cleared.failurePhase,
      attemptCount: cleared.attemptCount,
    });
    this.wakePendingVisibleEventDrain(cleared.sessionId);
    return cleared;
  }

  async markAwaitingProviderOutcomeProofByKey(
    input: RuntimeAuthRecoveryKeyParts & Readonly<{
      expectedAttemptId?: string;
      expectedPendingTargetCredentialRevision?: ConnectedServiceCredentialRevisionV1;
      result?: unknown;
    }>,
  ): Promise<RuntimeAuthRecoveryIntent | null> {
    const key = this.#buildKey(input);
    const pendingTarget = readPendingProofTarget(input.result);
    const continuationRevision = asRecord(input.result)?.status === 'continuation_enqueued'
      ? ConnectedServiceCredentialRevisionV1Schema.safeParse(asRecord(input.result)?.credentialRevision).data
      : undefined;
    const awaiting = await this.#scheduler.transact<RuntimeAuthRecoveryIntent | null>({
      sessionId: key,
      transaction: (currentValue) => {
        const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
        if (
          !current
          || !isPendingRuntimeAuthRecoveryStatus(current.status)
          || (input.expectedAttemptId && current.attemptId !== input.expectedAttemptId)
          || (input.expectedPendingTargetCredentialRevision !== undefined && (
            !input.expectedAttemptId
            || current.groupId !== null
            || current.profileId !== input.profileId
            || current.pendingTargetProfileId !== input.profileId
            || current.pendingTargetCredentialRevision !== input.expectedPendingTargetCredentialRevision
            || current.lastError !== 'usage_limit_continuation_awaiting_provider_outcome'
            || !continuationRevision
          ))
        ) {
          return { intent: current, result: null };
        }
        const next = endShownWait({
          ...current,
          status: 'resumed_awaiting_proof',
          nextRetryAtMs: null,
          // This attempt ran outside the timer; the Home keeps the later attempt's facts.
          attemptCount: current.nextRetryAtMs === null ? current.attemptCount : current.attemptCount + 1,
          lastError: input.expectedPendingTargetCredentialRevision !== undefined
            ? current.lastError
            : 'recovery_unproven_awaiting_provider_outcome',
          ...(input.expectedPendingTargetCredentialRevision !== undefined && continuationRevision
            ? { pendingTargetProfileId: input.profileId, pendingTargetGeneration: null,
                pendingTargetCredentialRevision: continuationRevision }
            : pendingTarget
            ? {
                pendingTargetProfileId: pendingTarget.activeProfileId,
                pendingTargetGeneration: pendingTarget.generation,
                pendingTargetCredentialRevision: pendingTarget.credentialRevision,
              }
            : {
                pendingTargetProfileId: current.pendingTargetProfileId ?? input.profileId ?? null,
                pendingTargetGeneration: current.pendingTargetGeneration ?? null,
                pendingTargetCredentialRevision: current.pendingTargetCredentialRevision ?? null,
              }),
        }, current);
        return { intent: next, result: next };
      },
    });
    if (awaiting) {
      this.#rememberIntent(awaiting);
      this.wakePendingVisibleEventDrain(awaiting.sessionId);
    }
    return awaiting;
  }

  async settleResultByKey(
    input: RuntimeAuthRecoveryKeyParts & Readonly<{
      expectedAttemptId?: string;
      result: unknown;
      classificationResetsAtMs: number | null;
      classificationFailureKind: ConnectedServiceRuntimeFailureClassification['kind'];
    }>,
  ): Promise<RuntimeAuthRecoveryIntent | null> {
    const key = this.#buildKey(input);
    const settled = await this.#scheduler.transact<RuntimeAuthRecoveryIntent | 'retired' | null>({
      sessionId: key,
      transaction: (currentValue) => {
        const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
        if (
          !current
          || !isPendingRuntimeAuthRecoveryStatus(current.status)
          || (input.expectedAttemptId && current.attemptId !== input.expectedAttemptId)
        ) {
          return { intent: current, result: null };
        }
        const disposition = resolveRuntimeAuthRecoveryResultDisposition({
          result: input.result,
          classificationFailureKind: input.classificationFailureKind,
          classificationProfileId: current.classification.profileId,
          classificationResetsAtMs: input.classificationResetsAtMs,
          nowMs: this.#nowMs(),
        });
        if (!disposition) return { intent: current, result: null };
        if (disposition.kind === 'retired') return { intent: null, result: 'retired' };
        if (disposition.kind === 'durable_wait') {
          const waiting = withRuntimeAuthWaitPresentation({
            ...current,
            status: 'waiting',
            attemptCount: current.attemptCount + 1,
            nextRetryAtMs: disposition.nextRetryAtMs,
            lastError: disposition.reason,
            terminalAtMs: null,
            terminalReason: null,
          });
          return { intent: waiting, result: waiting };
        }
        if (disposition.kind !== 'terminal') return { intent: current, result: null };
        const terminal = settleVisibleTransition({
          ...current,
          status: 'cancelled',
          nextRetryAtMs: null,
          terminalAtMs: this.#nowMs(),
          terminalReason: disposition.reason,
          lastError: disposition.reason,
          ...(disposition.multiProviderPoolRecoveryV1
            ? { multiProviderPoolRecoveryV1: disposition.multiProviderPoolRecoveryV1 } : {}),
        }, 'terminal', disposition.reason, disposition.nextRetryAtMs);
        return { intent: terminal, result: terminal };
      },
    });
    if (settled === 'retired') {
      this.#forgetIntent(input.sessionId, key);
      return null;
    }
    if (settled) {
      this.#rememberIntent(settled);
      this.#emit({
        event: settled.status === 'waiting' ? 'runtime_auth_recovery_delayed' : 'runtime_auth_recovery_terminal',
        sessionId: settled.sessionId,
        serviceId: settled.classification.serviceId,
        groupId: settled.classification.groupId,
        profileId: settled.classification.profileId,
        failurePhase: settled.failurePhase,
        attemptCount: settled.attemptCount,
        nextRetryAtMs: settled.nextRetryAtMs ?? undefined,
        reason: settled.lastError ?? undefined,
        transcriptEvent: settled.pendingVisibleEvents?.find((event) => event.transition === settled.lastSettledTransition)?.transcriptEvent,
      });
    }
    return settled;
  }

  /**
   * Proof-gated clear keyed by recovery identity (B1 / provider-outcome contract):
   * provider activity (or another recovered proof) reported with a recovery identity
   * clears every matching ACTIVE intent for the session as recovered. Non-recovered
   * proof kinds (intermediate evidence such as `fresh_candidate_selected`) never
   * clear — the closed proof union stays the only success boundary. Cancelled
   * intents stay terminal records. EXHAUSTED dead-letters self-heal on recovered
   * proof: the provider demonstrably working under the same recovery identity is
   * stronger evidence than a stale retry-budget verdict (incident 2026-06-12,
   * cmq8y3nlx: a defect-artifact dead-letter pinned a permanent "retry limit"
   * banner on a healthy account) — the record is removed and a terminal
   * `recovered` resolution is published as the dead-letter row's counterpart.
   */
  async markProviderOutcomeProofByIdentity(
    input: RuntimeAuthRecoveryProofByIdentityInput,
  ): Promise<ReadonlyArray<RuntimeAuthRecoveryIntent>> {
    if (!isRecoveredProviderOutcomeProof(input.proofKind)) return [];
    const matches = this.#readForSession(input.sessionId).filter((intent) => (
      (isPendingRuntimeAuthRecoveryStatus(intent.status) || intent.status === 'exhausted')
      && isApplicableRuntimeAuthRecoveryProof(intent, input)
    ));
    const cleared: RuntimeAuthRecoveryIntent[] = [];
    for (const intent of matches) {
      if (intent.status === 'exhausted') {
        const resolved = await this.#resolveDeadLetterByProviderOutcomeProof(intent, input);
        if (resolved) cleared.push(resolved);
        continue;
      }
      const succeeded = await this.#markSucceededByProviderAnswer(intent,
        (current) => isApplicableRuntimeAuthRecoveryProof(current, input));
      if (succeeded) cleared.push(succeeded);
    }
    return cleared;
  }

  /**
   * After a renewed or replaced sign-in, any answer of the provider shows that the Session works again.
   * A usage limit is different: it needs to know which account answered.
   */
  async markSignInRecoveredByAnswer(
    input: Readonly<{ sessionId: string; observedAtMs: number }>,
  ): Promise<ReadonlyArray<RuntimeAuthRecoveryIntent>> {
    const answers = (intent: RuntimeAuthRecoveryIntent): boolean => intent.status === 'resumed_awaiting_proof'
      && readRecoveryCause(intent.classification.kind) === 'sign_in_recovery'
      && input.observedAtMs >= intent.armedAtMs;
    const recovered: RuntimeAuthRecoveryIntent[] = [];
    for (const intent of this.#readForSession(input.sessionId).filter(answers)) {
      const succeeded = await this.#markSucceededByProviderAnswer(intent, answers);
      if (succeeded) recovered.push(succeeded);
    }
    return recovered;
  }

  async #markSucceededByProviderAnswer(
    intent: RuntimeAuthRecoveryIntent,
    stillApplies: (current: RuntimeAuthRecoveryIntent) => boolean,
  ): Promise<RuntimeAuthRecoveryIntent | null> {
    const key = this.#keyForIntent(intent);
    const recovered = await this.#scheduler.transact<RuntimeAuthRecoveryIntent | null>({
      sessionId: key,
      transaction: (currentValue) => {
        const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
        if (
          !current
          || !isPendingRuntimeAuthRecoveryStatus(current.status)
          || current.attemptId !== intent.attemptId
          || current.armedAtMs !== intent.armedAtMs
          || !stillApplies(current)
        ) {
          return { intent: current, result: null };
        }
        if (!current.attemptId) return { intent: null, result: current };
        const next = settleVisibleTransition({
          ...current,
          status: 'recovered',
          nextRetryAtMs: null,
          terminalAtMs: this.#nowMs(),
          terminalReason: 'provider_outcome_proven',
        }, 'recovered', readRecoveredReason(current));
        return { intent: next, result: next };
      },
    });
    if (!recovered) return null;
    if (!recovered.attemptId) this.#forgetIntent(recovered.sessionId, key);
    this.#emit({
      event: 'runtime_auth_recovery_success',
      sessionId: recovered.sessionId,
      serviceId: recovered.serviceId,
      groupId: recovered.groupId,
      profileId: recovered.profileId,
      failurePhase: recovered.failurePhase,
      attemptCount: recovered.attemptCount,
    });
    this.wakePendingVisibleEventDrain(recovered.sessionId);
    return recovered;
  }

  async #resolveDeadLetterByProviderOutcomeProof(
    intent: RuntimeAuthRecoveryIntent,
    proof: RuntimeAuthRecoveryProofByIdentityInput,
  ): Promise<RuntimeAuthRecoveryIntent | null> {
    const key = this.#keyForIntent(intent);
    const cleared = await this.#scheduler.transact<RuntimeAuthRecoveryIntent | null>({
      sessionId: key,
      transaction: (currentValue) => {
        const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
        if (
          !current
          || current.status !== 'exhausted'
          || current.attemptId !== intent.attemptId
          || current.armedAtMs !== intent.armedAtMs
          || !isApplicableRuntimeAuthRecoveryProof(current, proof)
        ) {
          return { intent: current, result: null };
        }
        return { intent: null, result: current };
      },
    });
    if (!cleared) return null;
    this.#forgetIntent(cleared.sessionId, key);
    const reason = 'dead_letter_resolved_by_provider_outcome_proof';
    const transcriptEvent = buildRuntimeAuthRecoveryTranscriptEvent({
      status: 'recovered',
      classification: cleared.classification,
      attempt: cleared.attemptCount,
      terminal: true,
      reason,
    });
    this.#emit({
      event: 'runtime_auth_recovery_success',
      sessionId: cleared.sessionId,
      serviceId: cleared.serviceId,
      groupId: cleared.groupId,
      profileId: cleared.profileId,
      failurePhase: cleared.failurePhase,
      attemptCount: cleared.attemptCount,
      reason,
      ...(transcriptEvent ? { transcriptEvent } : {}),
    });
    return cleared;
  }

  #readSupersededPendingProofIntents(input: Readonly<{
    sessionId: string;
    serviceId: string;
    profileId: string | null;
    groupId: string | null;
    recoveryKey: string;
  }>): ReadonlyArray<SupersededPendingProofIntent> {
    if (!input.profileId) return [];
    return this.#readForSession(input.sessionId)
      .map((intent): SupersededPendingProofIntent => ({
        key: this.#keyForIntent(intent),
        intent,
      }))
      .filter(({ key, intent }) => key !== input.recoveryKey
        && intent.status === 'resumed_awaiting_proof'
        && intent.serviceId === input.serviceId
        && intent.groupId === input.groupId
        && intent.pendingTargetProfileId === input.profileId);
  }

  async #clearSupersededPendingProofIntents(
    superseded: ReadonlyArray<SupersededPendingProofIntent>,
  ): Promise<void> {
    for (const { key, intent } of superseded) {
      await this.#scheduler.clear({ sessionId: key });
      this.#forgetIntent(intent.sessionId, key);
    }
  }

  async #enqueue(input: Readonly<{
    reportId?: string;
    sessionId: string;
    classification: ConnectedServiceRuntimeFailureClassification;
    failurePhase: RuntimeAuthRecoveryPhase;
    failureReason?: string;
    lastError: string;
    errorClassification: DaemonServerWorkErrorClassification | null;
    terminalReason: string | null;
    resumePromptMode?: 'standard' | 'off' | 'custom';
    transition: RuntimeAuthRecoveryTransition;
    projectVisibleEvent: boolean;
    expectedAttemptId?: string;
  }>): Promise<RuntimeAuthRecoveryScheduleResult> {
    const classification = sanitizeConnectedServiceRuntimeFailureClassification(input.classification);
    if (!classification) {
      this.#emit({
        event: 'runtime_auth_recovery_terminal',
        sessionId: input.sessionId,
        failurePhase: input.failurePhase,
        reason: 'unclassified_runtime_auth_failure',
        errorClassification: input.errorClassification,
      });
      return {
        status: 'terminal_non_retry',
        retryable: false,
        reason: 'unclassified_runtime_auth_failure',
        errorClassification: input.errorClassification,
      };
    }

    if (input.terminalReason) {
      const terminalReason = input.terminalReason;
      let accepted = true;
      if (input.expectedAttemptId) {
        const recoveryKey = this.#buildKey({
          sessionId: input.sessionId,
          serviceId: classification.serviceId,
          profileId: classification.profileId ?? null,
          groupId: classification.groupId ?? null,
          failingAccessTokenFingerprint: classification.failingAccessTokenFingerprint ?? null,
        });
        accepted = await this.#scheduler.transact<boolean>({
          sessionId: recoveryKey,
          transaction: (currentValue) => {
            const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
            if (!current || current.attemptId !== input.expectedAttemptId || transitionRank(current.lastSettledTransition) >= transitionRank('terminal')) {
              return { intent: current, result: false };
            }
            const terminal = settleVisibleTransition({
              ...current,
              status: 'cancelled',
              nextRetryAtMs: null,
              terminalAtMs: this.#nowMs(),
              terminalReason,
              lastError: input.lastError,
              lastErrorClassification: input.errorClassification,
            }, 'terminal', terminalReason);
            return { intent: terminal, result: true };
          },
        });
      }
      if (accepted) this.#emit({
        event: 'runtime_auth_recovery_terminal',
        sessionId: input.sessionId,
        serviceId: classification.serviceId,
        groupId: classification.groupId,
        profileId: classification.profileId,
        failurePhase: input.failurePhase,
        reason: terminalReason,
        errorClassification: input.errorClassification,
        failureKind: classification.kind,
      });
      return {
        status: 'terminal_non_retry',
        retryable: false,
        reason: terminalReason,
        errorClassification: input.errorClassification,
      };
    }

    const nowMs = this.#nowMs();
    const jitterMs = Math.max(0, Math.floor(this.#jitterMs()));
    const profileId = classification.profileId ?? null;
    const groupId = classification.groupId ?? null;
    const recoveryKey = this.#buildKey({
      sessionId: input.sessionId,
      serviceId: classification.serviceId,
      profileId,
      groupId,
      failingAccessTokenFingerprint: classification.failingAccessTokenFingerprint ?? null,
    });
    const supersededPendingProof = this.#readSupersededPendingProofIntents({
      sessionId: input.sessionId,
      serviceId: classification.serviceId,
      profileId,
      groupId,
      recoveryKey,
    });
    const nextRetryAtMs = resolveInitialRetryAtMs({
      nowMs,
      baseBackoffMs: this.#baseBackoffMs,
      jitterMs,
      errorClassification: input.errorClassification ?? { kind: 'protocol_error', retryable: true },
    });
    const attemptId = input.expectedAttemptId
      ?? buildRuntimeAuthRecoveryAttemptId(input.reportId);
    const uxDiagnostic = input.projectVisibleEvent
      ? buildRuntimeAuthRecoveryScheduledUxDiagnostic({
          classification,
          nextRetryAtMs,
          reason: input.failureReason ?? 'runtime_auth_recovery_scheduled',
        })
      : null;
    const transcriptEvent = uxDiagnostic
      ? buildRuntimeAuthRecoveryTranscriptEvent({
          status: 'retry_scheduled',
          classification,
          uxDiagnostic,
          nextRetryAtMs,
          terminal: false,
          reason: input.failureReason ?? 'runtime_auth_recovery_scheduled',
        })
      : null;
    const intent: RuntimeAuthRecoveryIntent = {
      v: 1,
      ...(attemptId ? {
        attemptId,
        lastSettledTransition: input.transition,
      } : {}),
      ...(attemptId && transcriptEvent ? {
        pendingVisibleEvents: [{ attemptId, transition: input.transition, transcriptEvent }],
      } : {}),
      sessionId: input.sessionId,
      serviceId: classification.serviceId,
      profileId,
      groupId,
      resumePromptMode: input.resumePromptMode === 'off' || input.resumePromptMode === 'custom'
        ? input.resumePromptMode
        : 'standard',
      status: 'waiting',
      armedAtMs: nowMs,
      failurePhase: input.failurePhase,
      failureReason: input.failureReason ?? input.terminalReason ?? (
        input.failurePhase === 'handler' ? 'handler_transient_failure' : 'apply_transient_failure'
      ),
      classification,
      attemptCount: 0,
      switchesThisTurn: 0,
      maxAttempts: 0,
      // Ordinary reports retain their initial in-band attempt. Proven adopted successors
      // enter scheduled custody directly so only the guarded retry can continue their work.
      nextRetryAtMs: input.transition === 'working' ? null : nextRetryAtMs,
      lastError: input.lastError,
      lastErrorClassification: input.errorClassification,
      pendingTargetProfileId: null,
      pendingTargetGeneration: null,
      pendingTargetCredentialRevision: null,
      terminalAtMs: null,
      terminalReason: null,
    };
    const settlement: Readonly<{ accepted: boolean; intent: RuntimeAuthRecoveryIntent | null }> = input.expectedAttemptId
      ? await this.#scheduler.transact<Readonly<{ accepted: boolean; intent: RuntimeAuthRecoveryIntent | null }>>({
          sessionId: recoveryKey,
          transaction: (currentValue) => {
            const current = normalizeRuntimeAuthRecoveryIntent(currentValue);
            if (
              !current
              || current.attemptId !== input.expectedAttemptId
              || transitionRank(input.transition) <= transitionRank(current.lastSettledTransition)
            ) {
              return { intent: current, result: { accepted: false as const, intent: current } };
            }
            const merged = mergeRuntimeAuthRecoveryIntent(current, intent);
            const pendingVisibleEvents = mergePendingVisibleEvents(current.pendingVisibleEvents, intent.pendingVisibleEvents);
            const accepted: RuntimeAuthRecoveryIntent = {
              ...merged,
              attemptId: current.attemptId,
              lastSettledTransition: input.transition,
              ...(pendingVisibleEvents ? { pendingVisibleEvents } : {}),
            };
            return { intent: accepted, result: { accepted: true as const, intent: accepted } };
          },
        })
      : {
          accepted: true as const,
          intent: await this.#scheduler.upsertMerged({
            sessionId: recoveryKey,
            intent,
            merge: mergeRuntimeAuthRecoveryIntent,
          }),
        };
    const persistedIntent = settlement.intent;
    if (!persistedIntent) {
      return {
        status: 'terminal_non_retry',
        retryable: false,
        reason: 'runtime_auth_recovery_stale_settlement',
      };
    }
    this.#rememberIntent(persistedIntent);
    if (persistedIntent.status === 'recovered' || persistedIntent.status === 'cancelled' || persistedIntent.status === 'exhausted') {
      return {
        status: 'terminal_non_retry',
        retryable: false,
        reason: `runtime_auth_recovery_${persistedIntent.status}`,
        errorClassification: persistedIntent.lastErrorClassification,
        ...(persistedIntent.attemptId ? { attemptId: persistedIntent.attemptId } : {}),
        ...(persistedIntent.lastSettledTransition ? { transition: persistedIntent.lastSettledTransition } : {}),
        resumePromptMode: persistedIntent.resumePromptMode,
      };
    }
    await this.#clearSupersededPendingProofIntents(supersededPendingProof);
    if (settlement.accepted && input.projectVisibleEvent) this.#emit({
      event: 'runtime_auth_recovery_enqueue',
      sessionId: input.sessionId,
      serviceId: classification.serviceId,
      groupId: classification.groupId,
      profileId: classification.profileId,
      failurePhase: input.failurePhase,
      attemptCount: persistedIntent.attemptCount,
      nextRetryAtMs: persistedIntent.nextRetryAtMs,
      errorClassification: input.errorClassification,
      failureKind: classification.kind,
      ...(uxDiagnostic ? { uxDiagnostic } : {}),
      ...(transcriptEvent ? { transcriptEvent } : {}),
    });
    return {
      status: 'scheduled',
      retryable: true,
      nextRetryAtMs: persistedIntent.nextRetryAtMs ?? nextRetryAtMs,
      attemptCount: persistedIntent.attemptCount,
      maxAttempts: persistedIntent.maxAttempts,
      ...(persistedIntent.attemptId ? { attemptId: persistedIntent.attemptId } : {}),
      ...(persistedIntent.lastSettledTransition ? { transition: persistedIntent.lastSettledTransition } : {}),
      resumePromptMode: persistedIntent.resumePromptMode === 'off' || persistedIntent.resumePromptMode === 'custom'
        ? persistedIntent.resumePromptMode
        : 'standard',
    };
  }

  #emit(event: RuntimeAuthRecoveryDiagnostic): void {
    this.#recordDiagnostic?.(event);
  }
}
