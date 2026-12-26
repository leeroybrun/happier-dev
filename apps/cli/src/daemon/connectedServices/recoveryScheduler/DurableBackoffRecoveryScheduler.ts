import { setTimeout, clearTimeout } from 'node:timers';
import { randomUUID } from 'node:crypto';

import { logger } from '@/ui/logger';

import { sanitizeConnectedServiceDiagnosticString } from '../runtimeAuth/sanitizeConnectedServiceDiagnosticString';

type RecoveryStatus = 'waiting' | 'checking' | 'cancelled' | 'exhausted';

export type DurableBackoffRecoveryStore<TIntent> = Readonly<{
  read: (sessionId: string) => unknown | null;
  readAuthoritative?: (sessionId: string) => unknown | null;
  readKeysAuthoritative?: (sessionIds: readonly string[]) => ReadonlyMap<string, unknown>;
  readAll?: () => ReadonlyArray<readonly [string, unknown]>;
  /** The claims of running attempts as they are stored now. */
  readEffectClaims?: () => ReadonlyMap<string, string>;
  write: (sessionId: string, intent: TIntent, expectedCurrent?: TIntent | null) => Promise<void> | void;
  remove?: (sessionId: string) => Promise<void> | void;
  prune?: (predicate: (entry: Readonly<{ sessionId: string; value: unknown }>) => boolean) => Promise<ReadonlyArray<string>> | ReadonlyArray<string>;
  transact?: <TResult>(
    sessionId: string,
    transaction: (current: Readonly<{
      intent: TIntent | null;
      effectClaimToken: string | null;
    }>) => Readonly<{
      intent: TIntent | null;
      effectClaimToken: string | null;
      result: TResult;
    }>,
  ) => Promise<TResult>;
}>;

export type DurableBackoffRecoveryResult<TIntent> =
  | Readonly<{ status: 'pending'; intent: TIntent; wakeResult?: Readonly<{ status: string } & Record<string, unknown>> }>
  | Readonly<{ status: 'success'; intent?: TIntent; wakeResult?: Readonly<{ status: string } & Record<string, unknown>> }>
  | Readonly<{
      status: 'wait';
      nextRetryAtMs?: number | null;
      lastError?: string | null;
      intent?: TIntent;
      wakeResult?: Readonly<{ status: string } & Record<string, unknown>>;
    }>
  | Readonly<{ status: 'terminal'; lastError?: string | null; intent?: TIntent; wakeResult?: Readonly<{ status: string } & Record<string, unknown>> }>
  | Readonly<{ status: 'exhausted'; lastError?: string | null; intent?: TIntent; wakeResult?: Readonly<{ status: string } & Record<string, unknown>> }>
  // The recovery no longer applies (the condition it was armed for was superseded by other
  // progress — e.g. the group already switched off the failing profile). The record is
  // REMOVED, never terminalized: a terminal record would block re-arming the same key on a
  // genuine future failure.
  | Readonly<{ status: 'superseded'; reason?: string | null; wakeResult?: Readonly<{ status: string } & Record<string, unknown>> }>;

export type DurableRecoveryGateResult =
  | Readonly<{ status: 'open' }>
  | Readonly<{ status: 'delayed'; retryAtMs: number; reason: string }>;

type TimerHandle = ReturnType<typeof setTimeout>;
type RecoveryContext<TIntent> = {
  sessionId: string;
  reason: string;
  signal: AbortSignal;
  currentIntent: () => TIntent;
};

type DurableWakePreparation<TIntent> =
  | Readonly<{ status: 'inactive'; intent?: TIntent }>
  | Readonly<{ status: 'cancelled' }>
  | Readonly<{ status: 'already_exhausted' }>
  | Readonly<{ status: 'checking' }>
  | Readonly<{ status: 'delayed'; intent: TIntent; retryAtMs: number; reason: string }>
  | Readonly<{ status: 'exhausted'; intent: TIntent }>
  | Readonly<{ status: 'claimed'; intent: TIntent; effectClaimToken: string }>;

// Node setTimeout treats delays above 2^31-1 ms (~24.8 days) as overflowed and fires
// them immediately. Long durable waits (wait-until-reset intents) must be chunked:
// arm at most this delay and re-arm on each early fire until the real wake time.
const MAX_SAFE_TIMER_DELAY_MS = 2_147_483_647;

function clampPositiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

function sanitizeLastError(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  return sanitizeConnectedServiceDiagnosticString(trimmed);
}

function readErrorMessage(error: unknown): string | null {
  if (error instanceof Error && error.message.trim()) return sanitizeLastError(error.message);
  if (typeof error === 'string' && error.trim()) return sanitizeLastError(error);
  return null;
}

export class DurableBackoffRecoveryScheduler<TIntent> {
  #disposed = false;
  readonly #intentsBySessionId = new Map<string, TIntent>();
  readonly #timersBySessionId = new Map<string | object, TimerHandle>();
  readonly #wakePromisesBySessionId = new Map<string, Promise<Readonly<{ status: string }>>>();
  readonly #activeAttempts = new Map<string, { controller: AbortController; superseded: boolean; intent: TIntent }>();
  readonly #nowMs: () => number;
  readonly #baseBackoffMs: number;
  readonly #maxBackoffMs: number;
  readonly #jitterMs: () => number;
  readonly #store: DurableBackoffRecoveryStore<TIntent> | null;
  readonly #normalizeIntent: (value: unknown) => TIntent | null;
  readonly #isSameIntentVersion: (left: TIntent, right: TIntent) => boolean;
  readonly #getStatus: (intent: TIntent) => RecoveryStatus;
  readonly #getNextRetryAtMs: (intent: TIntent) => number | null;
  readonly #getAttemptCount: (intent: TIntent) => number;
  readonly #getMaxAttempts: (intent: TIntent) => number;
  readonly #terminalRecordRetentionMs: number | null;
  readonly #getTerminalPruneReferenceMs: ((intent: TIntent) => number | null) | null;
  readonly #markChecking: (intent: TIntent, attemptCount: number) => TIntent;
  readonly #markWaiting: (intent: TIntent, input: { nextRetryAtMs: number; lastError: string | null }) => TIntent;
  readonly #markCancelled: (intent: TIntent) => TIntent;
  readonly #markExhausted: (intent: TIntent, input: { lastError: string | null }) => TIntent;
  readonly #recover: (intent: TIntent, context: RecoveryContext<TIntent>) => Promise<DurableBackoffRecoveryResult<TIntent>>;
  readonly #gate: ((input: { sessionId: string; intent: TIntent }) => DurableRecoveryGateResult) | null;
  readonly #onSuccess: ((input: { sessionId: string; intent: TIntent }) => Promise<void> | void) | null;
  readonly #clearOnSuccess: boolean;
  readonly #onDelayed: ((input: { sessionId: string; intent: TIntent; retryAtMs: number; reason: string }) => void) | null;
  readonly #onExhausted: ((input: { sessionId: string; intent: TIntent; lastError: string | null }) => void) | null;
  readonly #onSettled: ((input: { sessionId: string; intent: TIntent }) => void) | null;
  readonly #onSuperseded: ((input: { sessionId: string; intent: TIntent; reason: string | null }) => void) | null;
  readonly #exhaustAfterWait: boolean;
  readonly #honorTimerNotBefore: boolean;
  /** Claims found at startup, left by attempts of the process before this one. */
  readonly #inheritedClaims = new Map<string, string>();

  constructor(deps: Readonly<{
    nowMs: () => number;
    baseBackoffMs?: number;
    maxBackoffMs?: number;
    jitterMs?: () => number;
    store?: DurableBackoffRecoveryStore<TIntent>;
    normalizeIntent: (value: unknown) => TIntent | null;
    isSameIntentVersion?: (left: TIntent, right: TIntent) => boolean;
    getStatus: (intent: TIntent) => RecoveryStatus;
    getNextRetryAtMs: (intent: TIntent) => number | null;
    getAttemptCount: (intent: TIntent) => number;
    getMaxAttempts: (intent: TIntent) => number;
    terminalRecordRetentionMs?: number;
    getTerminalPruneReferenceMs?: (intent: TIntent) => number | null;
    markChecking: (intent: TIntent, attemptCount: number) => TIntent;
    markWaiting: (intent: TIntent, input: { nextRetryAtMs: number; lastError: string | null }) => TIntent;
    markCancelled: (intent: TIntent) => TIntent;
    markExhausted: (intent: TIntent, input: { lastError: string | null }) => TIntent;
    recover: (intent: TIntent, context: RecoveryContext<TIntent>) => Promise<DurableBackoffRecoveryResult<TIntent>>;
    gate?: (input: { sessionId: string; intent: TIntent }) => DurableRecoveryGateResult;
    onSuccess?: (input: { sessionId: string; intent: TIntent }) => Promise<void> | void;
    clearOnSuccess?: boolean;
    onDelayed?: (input: { sessionId: string; intent: TIntent; retryAtMs: number; reason: string }) => void;
    onExhausted?: (input: { sessionId: string; intent: TIntent; lastError: string | null }) => void;
    /** After an attempt went on without proof, or ended for good; the other outcomes have their own callback. */
    onSettled?: (input: { sessionId: string; intent: TIntent }) => void;
    onSuperseded?: (input: { sessionId: string; intent: TIntent; reason: string | null }) => void;
    exhaustAfterWait?: boolean;
    honorTimerNotBefore?: boolean;
  }>) {
    this.#nowMs = deps.nowMs;
    this.#baseBackoffMs = clampPositiveInteger(deps.baseBackoffMs, 1_000);
    this.#maxBackoffMs = Math.max(
      this.#baseBackoffMs,
      clampPositiveInteger(deps.maxBackoffMs, 60_000),
    );
    this.#jitterMs = deps.jitterMs ?? (() => 0);
    this.#store = deps.store ?? null;
    this.#normalizeIntent = deps.normalizeIntent;
    this.#isSameIntentVersion = deps.isSameIntentVersion
      ?? ((left, right) => JSON.stringify(left) === JSON.stringify(right));
    this.#getStatus = deps.getStatus;
    this.#getNextRetryAtMs = deps.getNextRetryAtMs;
    this.#getAttemptCount = deps.getAttemptCount;
    this.#getMaxAttempts = deps.getMaxAttempts;
    this.#terminalRecordRetentionMs = typeof deps.terminalRecordRetentionMs === 'number' && Number.isFinite(deps.terminalRecordRetentionMs)
      ? Math.max(0, Math.trunc(deps.terminalRecordRetentionMs))
      : null;
    this.#getTerminalPruneReferenceMs = deps.getTerminalPruneReferenceMs ?? null;
    this.#markChecking = deps.markChecking;
    this.#markWaiting = deps.markWaiting;
    this.#markCancelled = deps.markCancelled;
    this.#markExhausted = deps.markExhausted;
    this.#recover = deps.recover;
    this.#gate = deps.gate ?? null;
    this.#onSuccess = deps.onSuccess ?? null;
    this.#clearOnSuccess = deps.clearOnSuccess ?? false;
    this.#onDelayed = deps.onDelayed ?? null;
    this.#onExhausted = deps.onExhausted ?? null;
    this.#onSettled = deps.onSettled ?? null;
    this.#onSuperseded = deps.onSuperseded ?? null;
    this.#exhaustAfterWait = deps.exhaustAfterWait ?? true;
    this.#honorTimerNotBefore = deps.honorTimerNotBefore ?? false;
  }

  async upsert(input: Readonly<{ sessionId: string; intent: TIntent }>): Promise<TIntent> {
    await this.#write(input.sessionId, input.intent);
    return input.intent;
  }

  load(input: Readonly<{ sessionId: string; intent: TIntent }>): TIntent {
    this.#supersedeActiveAttempt(input.sessionId);
    this.#intentsBySessionId.set(input.sessionId, input.intent);
    this.#schedule(input.sessionId, input.intent);
    return input.intent;
  }

  async upsertMerged(input: Readonly<{
    sessionId: string;
    intent: TIntent;
    merge: (previous: TIntent | null, next: TIntent) => TIntent;
  }>): Promise<TIntent> {
    return await this.transact({
      sessionId: input.sessionId,
      transaction: (current) => {
        const previous = this.#normalizeIntent(current);
        const merged = input.merge(previous, input.intent);
        // Preserve the transaction input identity for semantic no-ops. This prevents
        // duplicate reports from fencing an already-running recovery, while a genuinely
        // different replacement object still advances the settlement epoch.
        return { intent: previous !== null && merged === previous ? current : merged, result: merged };
      },
    });
  }

  async transact<TResult>(input: Readonly<{
    sessionId: string;
    transaction: (current: TIntent | null, context: Readonly<{ unclaimed: boolean }>) => Readonly<{ intent: TIntent | null; result: TResult }>;
    schedule?: boolean;
    /** Publish progress on the exact running attempt without replacing its claim. */
    updateRunningAttempt?: true;
  }>): Promise<TResult> {
    let previousIntent: TIntent | null = null;
    let nextIntent: TIntent | null = null;
    let changed = true;
    const run = (current: TIntent | null, effectClaimToken: string | null = null) => {
      const next = input.transaction(current, {
        unclaimed: effectClaimToken === null && !this.#wakePromisesBySessionId.has(input.sessionId),
      });
      previousIntent = current;
      nextIntent = next.intent;
      changed = next.intent !== current;
      return next;
    };
    if (!this.#store?.transact) {
      const current = this.read(input.sessionId, { schedule: input.schedule });
      const next = run(current);
      if (!changed) return next.result;
      if (next.intent === null) {
        await this.#remove(input.sessionId);
        this.#clearTimer(input.sessionId);
      } else {
        await this.#write(input.sessionId, next.intent, {
          schedule: input.schedule,
          expectedCurrent: current,
          updateRunningAttempt: input.updateRunningAttempt,
        });
      }
      return next.result;
    }
    const result = await this.#store.transact(input.sessionId, (current) => {
      const next = run(current.intent, current.effectClaimToken);
      return {
        ...next,
        effectClaimToken: current.effectClaimToken,
      };
    });
    if (!changed) return result;
    const durableCurrent = this.#store.readAuthoritative
      ? this.#normalizeIntent(this.#store.readAuthoritative(input.sessionId))
      : nextIntent;
    this.#observeIntentWrite(input.sessionId, durableCurrent,
      input.updateRunningAttempt && nextIntent !== null && durableCurrent !== null
        && this.#isSameIntentVersion(nextIntent, durableCurrent) ? previousIntent : null);
    if (durableCurrent === null) {
      this.#intentsBySessionId.delete(input.sessionId);
      this.#clearTimer(input.sessionId);
    } else {
      this.#intentsBySessionId.set(input.sessionId, durableCurrent);
      if (input.schedule !== false) this.#schedule(input.sessionId, durableCurrent);
    }
    return result;
  }

  read(
    sessionId: string,
    options: Readonly<{ schedule?: boolean }> = {},
  ): TIntent | null {
    const cached = this.#intentsBySessionId.get(sessionId);
    const stored = this.#store?.readAuthoritative
      ? this.#store.readAuthoritative(sessionId)
      : cached ?? this.#store?.read(sessionId) ?? null;
    return this.#observeRead(sessionId, stored, options);
  }

  readSnapshot(
    sessionIds: readonly string[],
    options: Readonly<{ schedule?: boolean }> = {},
  ): (sessionId: string) => TIntent | null {
    const stored = sessionIds.length > 0 ? this.#store?.readKeysAuthoritative?.(sessionIds) : undefined;
    return stored
      ? sessionId => this.#observeRead(sessionId, stored.get(sessionId) ?? null, options)
      : sessionId => this.read(sessionId, options);
  }

  #observeRead(sessionId: string, stored: unknown, options: Readonly<{ schedule?: boolean }>): TIntent | null {
    const normalized = this.#normalizeIntent(stored);
    if (!normalized) {
      this.#intentsBySessionId.delete(sessionId);
      this.#clearTimer(sessionId);
      return null;
    }
    this.#intentsBySessionId.set(sessionId, normalized);
    if (options.schedule !== false) this.#schedule(sessionId, normalized);
    return normalized;
  }

  /** Scheduling a restored record also takes over the attempt that ended with the process before this one. */
  hydrate(options: Readonly<{ schedule?: boolean | ((intent: TIntent) => boolean) }> = {}): ReadonlyArray<TIntent> {
    const { schedule = true } = options;
    const stored = this.#store?.readAll?.() ?? [];
    const claims = schedule === false ? undefined : this.#store?.readEffectClaims?.();
    const hydrated: TIntent[] = [];
    for (const [sessionId, value] of stored) {
      const normalized = this.#normalizeIntent(value);
      if (!normalized) continue;
      this.#intentsBySessionId.set(sessionId, normalized);
      if (typeof schedule === 'function' ? schedule(normalized) : schedule) {
        const claim = claims?.get(sessionId);
        if (claim && !this.#wakePromisesBySessionId.has(sessionId)) this.#inheritedClaims.set(sessionId, claim);
        this.#schedule(sessionId, normalized);
      }
      hydrated.push(normalized);
    }
    return hydrated;
  }

  async cancel(input: Readonly<{
    sessionId: string;
    matches?: (intent: TIntent) => boolean;
    selectIntent?: (current: TIntent | null) => TIntent | null;
  }>): Promise<TIntent | null> {
    const selectIntent = input.selectIntent ?? ((current) => current);
    if (this.#store?.transact) {
      let matched = true;
      const cancelled = await this.#store.transact(input.sessionId, (current) => {
        const intent = selectIntent(this.#normalizeIntent(current.intent));
        if (intent && input.matches && !input.matches(intent)) {
          matched = false;
          return { ...current, result: null };
        }
        const next = intent ? this.#markCancelled(intent) : null;
        return {
          intent: next,
          effectClaimToken: null,
          result: next,
        };
      });
      if (!matched) return null;
      this.#activeAttempts.get(input.sessionId)?.controller.abort();
      if (!cancelled) {
        this.#intentsBySessionId.delete(input.sessionId);
        this.#clearTimer(input.sessionId);
        return null;
      }
      this.#intentsBySessionId.set(input.sessionId, cancelled);
      this.#clearTimer(input.sessionId);
      return cancelled;
    }
    const current = this.read(input.sessionId);
    const intent = selectIntent(current);
    if (!intent || (input.matches && !input.matches(intent))) return null;
    const cancelled = this.#markCancelled(intent);
    await this.#write(input.sessionId, cancelled, { expectedCurrent: current });
    this.#clearTimer(input.sessionId);
    return cancelled;
  }

  async clear(input: Readonly<{ sessionId: string }>): Promise<TIntent | null> {
    const current = this.read(input.sessionId);
    if (!current) return null;
    await this.#remove(input.sessionId);
    this.#clearTimer(input.sessionId);
    return current;
  }

  async pruneTerminalRecords(): Promise<ReadonlyArray<string>> {
    if (this.#terminalRecordRetentionMs === null || !this.#getTerminalPruneReferenceMs) return [];
    const cutoffMs = this.#nowMs() - this.#terminalRecordRetentionMs;
    const shouldPrune = (value: unknown): boolean => {
      const intent = this.#normalizeIntent(value);
      if (!intent) return false;
      const status = this.#getStatus(intent);
      if (status !== 'cancelled' && status !== 'exhausted') return false;
      const referenceMs = this.#getTerminalPruneReferenceMs?.(intent);
      return typeof referenceMs === 'number' && Number.isFinite(referenceMs) && referenceMs <= cutoffMs;
    };
    const prunedSessionIds = this.#store?.prune
      ? await this.#store.prune(({ value }) => shouldPrune(value))
      : await this.#pruneTerminalRecordsWithRemove(shouldPrune);
    for (const sessionId of prunedSessionIds) {
      this.#intentsBySessionId.delete(sessionId);
      this.#clearTimer(sessionId);
    }
    return prunedSessionIds;
  }

  /**
   * Stop all armed timers and short-circuit further scheduling/wakes. Called from the daemon
   * shutdown path so recovery timers cannot fire switch/restart work into a tearing-down daemon.
   * Any optional store is left untouched; caller wiring decides whether those records outlive the
   * process.
   */
  dispose(): void {
    this.#disposed = true;
    for (const { controller } of this.#activeAttempts.values()) controller.abort();
    for (const sessionId of [...this.#timersBySessionId.keys()]) {
      this.#clearTimer(sessionId);
    }
  }

  /** External durable demand borrows this owner's timers without becoming a recovery intent. */
  scheduleDemand(input: Readonly<{ key: object; notBeforeMs: number; wake: () => void }>): void {
    this.#scheduleNotBefore(input.key, input.notBeforeMs, input.wake);
  }

  clearDemand(key: object): void {
    this.#clearTimer(key);
  }

  async wakeMatching(input: Readonly<{
    reason: string;
    matches: (intent: TIntent, sessionId: string) => boolean;
    isSameAttempt: (observed: TIntent, current: TIntent) => boolean;
  }>): Promise<void> {
    if (this.#disposed) return;
    const wakes = [];
    for (const [sessionId, observed] of this.#intentsBySessionId) {
      if (!input.matches(observed, sessionId)) continue;
      wakes.push(this.wake({
        sessionId,
        reason: input.reason,
        expectedCurrent: current => input.isSameAttempt(observed, current) && input.matches(current, sessionId),
      }));
    }
    await Promise.all(wakes);
  }

  async wake(input: Readonly<{ sessionId: string; reason: string; expectedCurrent?: (intent: TIntent) => boolean }>): Promise<Readonly<{ status: string }>> {
    if (this.#disposed) return { status: 'disposed' };
    const existingWake = this.#wakePromisesBySessionId.get(input.sessionId);
    if (existingWake) {
      if (input.expectedCurrent) {
        const current = this.read(input.sessionId);
        if (!current || !input.expectedCurrent(current)) return { status: 'inactive' };
      }
      return await existingWake;
    }
    const wakePromise = this.#performWake(input);
    this.#wakePromisesBySessionId.set(input.sessionId, wakePromise);
    try {
      return await wakePromise;
    } finally {
      if (this.#wakePromisesBySessionId.get(input.sessionId) === wakePromise) {
        this.#wakePromisesBySessionId.delete(input.sessionId);
      }
    }
  }

  /** Resolves once no attempt runs, so a note about the wait never counts as newer work. */
  async waitForRunningAttempt(sessionId: string): Promise<void> {
    await this.#wakePromisesBySessionId.get(sessionId)?.catch(() => undefined);
  }

  async #performWake(input: Readonly<{ sessionId: string; reason: string; expectedCurrent?: (intent: TIntent) => boolean }>): Promise<Readonly<{ status: string }>> {
    const current = this.read(input.sessionId);
    if (!current || (input.expectedCurrent && !input.expectedCurrent(current)) || this.#getStatus(current) === 'cancelled') {
      return { status: 'inactive' };
    }
    if (this.#getStatus(current) === 'exhausted') return { status: 'exhausted' };

    const nowMs = this.#nowMs();
    const nextRetryAtMs = this.#getNextRetryAtMs(current);
    if (this.#honorTimerNotBefore && input.reason === 'timer' && nextRetryAtMs !== null && nowMs < nextRetryAtMs) {
      // The firing timer already removed itself: re-arm for the remaining wait so an
      // early fire (int32 clamp chunking, wall clock moved backward) cannot silently
      // drop the intent's wake-up.
      this.#schedule(input.sessionId, current);
      return { status: 'waiting' };
    }

    const effectClaimToken = randomUUID();
    const durablePreparation = this.#store?.transact
      ? await this.#store.transact<DurableWakePreparation<TIntent>>(input.sessionId, (stored) => {
        const durableIntent = stored.intent === null ? null : this.#normalizeIntent(stored.intent);
        if (!durableIntent) {
          return {
            intent: null,
            effectClaimToken: null,
            result: { status: 'inactive' as const },
          };
        }
        if (input.expectedCurrent && !input.expectedCurrent(durableIntent)) {
          return {
            intent: durableIntent,
            effectClaimToken: stored.effectClaimToken,
            result: { status: 'inactive' as const, intent: durableIntent },
          };
        }
        const durableStatus = this.#getStatus(durableIntent);
        if (durableStatus === 'cancelled' || durableStatus === 'exhausted') {
          return {
            intent: durableIntent,
            effectClaimToken: null,
            result: {
              status: durableStatus === 'cancelled'
                ? 'cancelled' as const
                : 'already_exhausted' as const,
            },
          };
        }
        // A claim has no time-based expiry: a slow live owner may still be at work.
        if (stored.effectClaimToken !== null && stored.effectClaimToken !== this.#inheritedClaims.get(input.sessionId)) {
          return {
            intent: durableIntent,
            effectClaimToken: stored.effectClaimToken,
            result: { status: 'checking' as const },
          };
        }
        const durableGate = this.#gate?.({
          sessionId: input.sessionId,
          intent: durableIntent,
        }) ?? { status: 'open' as const };
        if (durableGate.status === 'delayed') {
          const reason = sanitizeConnectedServiceDiagnosticString(durableGate.reason);
          const delayed = this.#markWaiting(durableIntent, {
            nextRetryAtMs: durableGate.retryAtMs,
            lastError: sanitizeLastError(reason),
          });
          return {
            intent: delayed,
            effectClaimToken: null,
            result: {
              status: 'delayed' as const,
              intent: delayed,
              retryAtMs: durableGate.retryAtMs,
              reason,
            },
          };
        }
        const nextAttemptCount = this.#getAttemptCount(durableIntent) + 1;
        const maxAttempts = this.#getMaxAttempts(durableIntent);
        if (maxAttempts > 0 && this.#getAttemptCount(durableIntent) >= maxAttempts) {
          const exhaustedBase = this.#markChecking(durableIntent, nextAttemptCount);
          const exhausted = this.#markExhausted(exhaustedBase, { lastError: 'max_attempts_exhausted' });
          return {
            intent: exhausted,
            effectClaimToken: null,
            result: { status: 'exhausted' as const, intent: exhausted },
          };
        }
        const checking = this.#markChecking(durableIntent, nextAttemptCount);
        return {
          intent: checking,
          effectClaimToken,
          result: {
            status: 'claimed' as const,
            intent: checking,
            effectClaimToken,
          },
        };
      })
      : null;

    if (durablePreparation) {
      if (durablePreparation.status === 'inactive' || durablePreparation.status === 'cancelled') {
        if (durablePreparation.status === 'inactive' && durablePreparation.intent !== undefined) {
          this.#intentsBySessionId.set(input.sessionId, durablePreparation.intent);
          this.#schedule(input.sessionId, durablePreparation.intent);
        } else {
          this.#intentsBySessionId.delete(input.sessionId);
          this.#clearTimer(input.sessionId);
        }
        return { status: 'inactive' };
      }
      if (durablePreparation.status === 'already_exhausted') {
        this.#clearTimer(input.sessionId);
        return { status: 'exhausted' };
      }
      if (durablePreparation.status === 'checking') {
        this.#inheritedClaims.delete(input.sessionId);
        this.#clearTimer(input.sessionId);
        return { status: 'checking' };
      }
      this.#intentsBySessionId.set(input.sessionId, durablePreparation.intent);
      if (durablePreparation.status === 'delayed') {
        this.#schedule(input.sessionId, durablePreparation.intent);
        this.#onDelayed?.({
          sessionId: input.sessionId,
          intent: durablePreparation.intent,
          retryAtMs: durablePreparation.retryAtMs,
          reason: durablePreparation.reason,
        });
        return { status: 'waiting' };
      }
      if (durablePreparation.status === 'exhausted') {
        this.#clearTimer(input.sessionId);
        this.#onExhausted?.({
          sessionId: input.sessionId,
          intent: durablePreparation.intent,
          lastError: 'max_attempts_exhausted',
        });
        return { status: 'exhausted' };
      }
    }

    let checking: TIntent;
    if (durablePreparation?.status === 'claimed') {
      checking = durablePreparation.intent;
    } else {
      const gate = this.#gate?.({ sessionId: input.sessionId, intent: current }) ?? { status: 'open' as const };
      if (gate.status === 'delayed') {
        const reason = sanitizeConnectedServiceDiagnosticString(gate.reason);
        const delayed = this.#markWaiting(current, {
          nextRetryAtMs: gate.retryAtMs,
          lastError: sanitizeLastError(reason),
        });
        if (!await this.#replaceIfCurrent(input.sessionId, current, delayed)) return { status: 'inactive' };
        this.#onDelayed?.({
          sessionId: input.sessionId,
          intent: delayed,
          retryAtMs: gate.retryAtMs,
          reason,
        });
        return { status: 'waiting' };
      }

      const nextAttemptCount = this.#getAttemptCount(current) + 1;
      const maxAttempts = this.#getMaxAttempts(current);
      if (maxAttempts > 0 && this.#getAttemptCount(current) >= maxAttempts) {
        const exhaustedBase = this.#markChecking(current, nextAttemptCount);
        const exhausted = this.#markExhausted(exhaustedBase, { lastError: 'max_attempts_exhausted' });
        if (!await this.#replaceIfCurrent(input.sessionId, current, exhausted)) return { status: 'inactive' };
        this.#clearTimer(input.sessionId);
        this.#onExhausted?.({
          sessionId: input.sessionId,
          intent: exhausted,
          lastError: 'max_attempts_exhausted',
        });
        return { status: 'exhausted' };
      }

      checking = this.#markChecking(current, nextAttemptCount);
      if (!await this.#replaceIfCurrent(input.sessionId, current, checking)) return { status: 'inactive' };
    }
    this.#inheritedClaims.delete(input.sessionId);
    const nextAttemptCount = this.#getAttemptCount(checking);
    const maxAttempts = this.#getMaxAttempts(checking);

    const attempt = { controller: new AbortController(), superseded: false, intent: checking };
    this.#activeAttempts.set(input.sessionId, attempt);
    if (this.#disposed) attempt.controller.abort();
    let recovery: DurableBackoffRecoveryResult<TIntent>;
    try {
      recovery = await this.#recover(checking, {
        sessionId: input.sessionId,
        reason: input.reason,
        signal: attempt.controller.signal,
        currentIntent: () => attempt.intent,
      }).catch((error: unknown): DurableBackoffRecoveryResult<TIntent> => ({
        status: 'wait',
        lastError: readErrorMessage(error),
      }));
    } finally {
      this.#activeAttempts.delete(input.sessionId);
    }
    checking = attempt.intent;

    if (attempt.controller.signal.aborted || attempt.superseded) {
      if (durablePreparation?.status === 'claimed') {
        await this.#settleDurableClaim(input.sessionId, effectClaimToken, () => undefined);
      }
      return { status: 'inactive' };
    }

    if (recovery.status === 'pending') {
      if (!await this.#replaceIfCurrent(input.sessionId, checking, recovery.intent, effectClaimToken)) return { status: 'inactive' };
      this.#onSettled?.({ sessionId: input.sessionId, intent: recovery.intent });
      return recovery.wakeResult ?? { status: 'pending' };
    }

    if (recovery.status === 'success') {
      const succeeded = recovery.intent ?? checking;
      if (this.#clearOnSuccess && this.#getStatus(succeeded) !== 'cancelled' && this.#getStatus(succeeded) !== 'exhausted') {
        if (!await this.#replaceIfCurrent(input.sessionId, checking, null, effectClaimToken)) return { status: 'inactive' };
        this.#clearTimer(input.sessionId);
        await this.#onSuccess?.({ sessionId: input.sessionId, intent: succeeded });
        return recovery.wakeResult ?? { status: 'succeeded' };
      }
      const cancelled = this.#markCancelled(succeeded);
      if (!await this.#replaceIfCurrent(input.sessionId, checking, cancelled, effectClaimToken)) return { status: 'inactive' };
      this.#clearTimer(input.sessionId);
      await this.#onSuccess?.({ sessionId: input.sessionId, intent: cancelled });
      return recovery.wakeResult ?? { status: 'succeeded' };
    }

    if (recovery.status === 'superseded') {
      if (!await this.#replaceIfCurrent(input.sessionId, checking, null, effectClaimToken)) return { status: 'inactive' };
      this.#clearTimer(input.sessionId);
      this.#onSuperseded?.({
        sessionId: input.sessionId,
        intent: checking,
        reason: sanitizeLastError(recovery.reason),
      });
      return recovery.wakeResult ?? { status: 'superseded' };
    }

    if (recovery.status === 'terminal') {
      const terminal = recovery.intent ?? checking;
      const cancelled = this.#markCancelled(terminal);
      if (!await this.#replaceIfCurrent(input.sessionId, checking, cancelled, effectClaimToken)) return { status: 'inactive' };
      this.#clearTimer(input.sessionId);
      this.#onSettled?.({ sessionId: input.sessionId, intent: cancelled });
      return recovery.wakeResult ?? { status: 'terminal' };
    }

    if (recovery.status === 'exhausted') {
      const lastError = sanitizeLastError(recovery.lastError);
      const exhausted = this.#markExhausted(recovery.intent ?? checking, {
        lastError,
      });
      if (!await this.#replaceIfCurrent(input.sessionId, checking, exhausted, effectClaimToken)) return { status: 'inactive' };
      this.#clearTimer(input.sessionId);
      this.#onExhausted?.({
        sessionId: input.sessionId,
        intent: exhausted,
        lastError,
      });
      return recovery.wakeResult ?? { status: 'exhausted' };
    }

    // Honor an outcome-provided intent's attempt count: recover loops may roll the
    // markChecking increment back for outcomes that must not consume the attempt
    // budget (degraded local outages, durable group-exhausted waits). Exhaustion
    // must respect that rollback, or a durable wait reached AT the ceiling still
    // dead-letters even though the recover loop asked to keep waiting (F0).
    const settledAttemptCount = recovery.intent === undefined
      ? nextAttemptCount
      : this.#getAttemptCount(recovery.intent);
    if (this.#exhaustAfterWait && maxAttempts > 0 && settledAttemptCount >= maxAttempts) {
      const lastError = sanitizeLastError(recovery.lastError);
      const exhausted = this.#markExhausted(recovery.intent ?? checking, {
        lastError,
      });
      if (!await this.#replaceIfCurrent(input.sessionId, checking, exhausted, effectClaimToken)) return { status: 'inactive' };
      this.#clearTimer(input.sessionId);
      this.#onExhausted?.({
        sessionId: input.sessionId,
        intent: exhausted,
        lastError,
      });
      return recovery.wakeResult ?? { status: 'exhausted' };
    }

    const waitBase = recovery.intent ?? checking;
    const retryAtMs = recovery.nextRetryAtMs ?? this.resolveNextRetryAtMs(nextAttemptCount);
    const waiting = this.#markWaiting(waitBase, {
      nextRetryAtMs: retryAtMs,
      lastError: sanitizeLastError(recovery.lastError),
    });
    if (!await this.#replaceIfCurrent(input.sessionId, checking, waiting, effectClaimToken)) return { status: 'inactive' };
    this.#onDelayed?.({
      sessionId: input.sessionId,
      intent: waiting,
      retryAtMs,
      reason: recovery.lastError ?? 'recovery_waiting',
    });
    return recovery.wakeResult ?? { status: 'waiting' };
  }

  async #replaceIfCurrent(
    sessionId: string,
    expected: TIntent,
    replacement: TIntent | null,
    effectClaimToken?: string,
  ): Promise<boolean> {
    if (effectClaimToken && this.#store?.transact) {
      return await this.#settleDurableClaim(sessionId, effectClaimToken, intent => (
        this.#isSameIntentVersion(intent, expected) ? replacement : undefined
      ));
    }
    return await this.transact({
      sessionId,
      transaction: (current) => {
        if (!current || !this.#isSameIntentVersion(current, expected)) {
          return { intent: current, result: false };
        }
        return { intent: replacement, result: true };
      },
    });
  }

  /** The completed executor retires its own claim even if newer work superseded its result. */
  async #settleDurableClaim(
    sessionId: string,
    effectClaimToken: string,
    replace: (current: TIntent) => TIntent | null | undefined,
  ): Promise<boolean> {
    const save = async () => await this.#store?.transact?.<{ applied: boolean; intent: TIntent | null } | null>(sessionId, (current) => {
      if (current.effectClaimToken !== effectClaimToken) return { ...current, result: null };
      const intent = current.intent === null ? null : this.#normalizeIntent(current.intent);
      const replacement = intent === null ? undefined : replace(intent);
      const applied = replacement !== undefined;
      return {
        intent: applied ? replacement : current.intent,
        effectClaimToken: null,
        result: { applied, intent: applied ? replacement : intent },
      };
    });
    let settled: Awaited<ReturnType<typeof save>>;
    for (let failures = 0; ; failures += 1) {
      try {
        settled = await save();
        break;
      } catch (error) {
        if (this.#disposed) throw error;
        logger.warn('[recovery] The result of a recovery could not be saved', { sessionId, error: readErrorMessage(error) });
        // Only the save is repeated: a second check could make the Session go on twice.
        await new Promise<void>(resolve => this.#scheduleNotBefore({}, this.resolveNextRetryAtMs(failures), resolve));
      }
    }
    if (!settled) return false;
    if (settled.intent === null) {
      this.#intentsBySessionId.delete(sessionId);
      this.#clearTimer(sessionId);
    } else {
      this.#intentsBySessionId.set(sessionId, settled.intent);
      this.#schedule(sessionId, settled.intent);
    }
    return settled.applied;
  }

  resolveNextRetryAtMs(attemptCount: number): number {
    const delayMs = Math.min(
      this.#maxBackoffMs,
      this.#baseBackoffMs * (2 ** attemptCount),
    );
    const jitterMs = Math.max(0, Math.floor(this.#jitterMs()));
    return this.#nowMs() + delayMs + jitterMs;
  }

  #supersedeActiveAttempt(sessionId: string): void {
    const attempt = this.#activeAttempts.get(sessionId);
    if (attempt) attempt.superseded = true;
  }

  #observeIntentWrite(sessionId: string, intent: TIntent | null, sameAttemptAs: TIntent | null): void {
    const active = this.#activeAttempts.get(sessionId);
    if (!active) return;
    if (intent !== null && sameAttemptAs !== null && this.#isSameIntentVersion(active.intent, sameAttemptAs)) {
      active.intent = intent;
    } else {
      active.controller.abort();
    }
  }

  async #write(
    sessionId: string,
    intent: TIntent,
    options: Readonly<{ schedule?: boolean; expectedCurrent?: TIntent | null; updateRunningAttempt?: true }> = {},
  ): Promise<void> {
    await this.pruneTerminalRecords();
    const progressOn = options.updateRunningAttempt ? options.expectedCurrent ?? null : null;
    if (progressOn !== null) {
      const current = this.#intentsBySessionId.get(sessionId);
      if (current === undefined || !this.#isSameIntentVersion(current, progressOn)) return;
    }
    this.#observeIntentWrite(sessionId, intent, progressOn);
    this.#intentsBySessionId.set(sessionId, intent);
    await this.#store?.write(sessionId, intent, options.expectedCurrent);
    if (options.schedule !== false) this.#schedule(sessionId, intent);
  }

  async #remove(sessionId: string): Promise<void> {
    this.#activeAttempts.get(sessionId)?.controller.abort();
    this.#intentsBySessionId.delete(sessionId);
    await this.#store?.remove?.(sessionId);
  }

  async #pruneTerminalRecordsWithRemove(
    predicate: (value: unknown) => boolean,
  ): Promise<ReadonlyArray<string>> {
    if (!this.#store?.readAll || !this.#store.remove) return [];
    const prunedSessionIds: string[] = [];
    for (const [sessionId, value] of this.#store.readAll()) {
      if (!predicate(value)) continue;
      await this.#store.remove(sessionId);
      prunedSessionIds.push(sessionId);
    }
    return prunedSessionIds;
  }

  #schedule(sessionId: string, intent: TIntent): void {
    this.#clearTimer(sessionId);
    if (this.#disposed) return;
    if (!this.#awaitsWake(sessionId, intent)) return;
    const nextRetryAtMs = this.#getNextRetryAtMs(intent)
      ?? (this.#getStatus(intent) === 'checking' ? this.#nowMs() : null);
    if (nextRetryAtMs === null || !Number.isFinite(nextRetryAtMs)) return;
    this.#scheduleTimerWake(sessionId, nextRetryAtMs);
  }

  /** An attempt that ended with its process waits for its next try like any other. */
  #awaitsWake(sessionId: string, intent: TIntent): boolean {
    const status = this.#getStatus(intent);
    return status === 'waiting' || (status === 'checking' && this.#inheritedClaims.has(sessionId));
  }

  #scheduleTimerWake(sessionId: string, notBeforeMs: number): void {
    this.#scheduleNotBefore(sessionId, notBeforeMs, () => {
      this.wake({ sessionId, reason: 'timer' }).catch((error: unknown) => {
        if (this.#disposed) return;
        logger.warn('[recovery] A due recovery could not be read or saved', { sessionId, error: readErrorMessage(error) });
        // Nobody awaits a timer, so its failure must end here. The wait goes on, but not at once again.
        const current = this.#intentsBySessionId.get(sessionId);
        if (current && this.#awaitsWake(sessionId, current)) {
          this.#scheduleTimerWake(sessionId, this.resolveNextRetryAtMs(this.#getAttemptCount(current)));
        }
      });
    });
  }

  #scheduleNotBefore(key: string | object, notBeforeMs: number, wake: () => void): void {
    this.#clearTimer(key);
    if (this.#disposed || !Number.isFinite(notBeforeMs)) return;
    const delayMs = Math.min(MAX_SAFE_TIMER_DELAY_MS, Math.max(0, notBeforeMs - this.#nowMs()));
    const timer = setTimeout(() => {
      this.#timersBySessionId.delete(key);
      if (this.#disposed) return;
      if (this.#nowMs() < notBeforeMs) {
        this.#scheduleNotBefore(key, notBeforeMs, wake);
        return;
      }
      wake();
    }, delayMs);
    timer.unref?.();
    this.#timersBySessionId.set(key, timer);
  }

  #clearTimer(sessionId: string | object): void {
    const timer = this.#timersBySessionId.get(sessionId);
    if (!timer) return;
    clearTimeout(timer);
    this.#timersBySessionId.delete(sessionId);
  }
}
