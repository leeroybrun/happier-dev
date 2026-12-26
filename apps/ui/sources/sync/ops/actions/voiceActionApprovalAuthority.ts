import type { ActionRequiredAuthority } from '@happier-dev/protocol/actions/metadata';
import {
  APPROVAL_REQUEST_DECIDE_ACTION_ID_V1,
  APPROVAL_REQUEST_GET_ACTION_ID_V1,
  APPROVAL_REQUEST_LIST_ACTION_ID_V1,
  SESSION_USER_ACTION_ANSWER_ACTION_ID_V1,
  type ActionId,
} from '@happier-dev/protocol/actions/actionIds';
import { ActionApprovalRequestCreatedResultSchema, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isRecord } from '@happier-dev/protocol/common/records';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';

export type VoiceApprovalGuidance = 'tap_required' | 'spoken_decision';

/** Beside an Action's result while its request is open: who decides it, and what Voice asks aloud. */
export type VoiceApprovalAsk = Readonly<{ voiceApprovalGuidance?: VoiceApprovalGuidance; voiceApprovalQuestion?: string }>;

export type VoiceSpokenTurnOrigin = 'person' | 'synthetic' | 'before_person_input';

export type VoiceSpokenDecisionLedger = Readonly<{
  /** Host-only: advances only when a new person utterance/text turn enters this conversation. */
  beginPersonTurn(): number;
  currentPersonTurnSeq(): number;
  /** Records a request observed by Voice at the current turn; still unanswerable until playback begins. */
  recordRequestObserved(requestKey: string, options?: Readonly<{ created?: boolean }>): void;
  /** Reserves the read-out for host playback, outside ordinary model replies. */
  reserveReadout(requestKey: string): () => void;
  /** Host-only: captures which pending requests exist when a spoken reply starts. */
  snapshotPendingReadout(): ReadonlySet<string>;
  /** Host-only: the spoken reply that reads these out can be heard now. */
  markReadoutBegun(keys?: ReadonlySet<string>): void;
  hasObservedRequest(requestKey: string): boolean;
  heardOnlyAnother(requestKey: string, family: string): boolean;
  canAnswerPresentedRequest: (personTurnSeq: number | undefined) => boolean;
  canDecide(requestKey: string, turnOrigin: VoiceSpokenTurnOrigin | undefined, personTurnSeq: number | undefined): boolean;
  consumeDecision(requestKey: string, turnOrigin: VoiceSpokenTurnOrigin | undefined, personTurnSeq: number | undefined): boolean;
}>;

export function createVoiceSpokenDecisionLedger(): VoiceSpokenDecisionLedger {
  let currentTurnSeq = 0;
  const pendingReadout = new Map<string, 'reply' | (() => void)>();
  const presentedAtTurn = new Map<string, number>();
  /** Read out before a newer request came: a yes now is for the newer one, until this one is asked again. */
  const superseded = new Set<string>();
  const consumedTurns = new Set<number>();
  const supersedeReadOut = () => {
    for (const key of presentedAtTurn.keys()) superseded.add(key);
    presentedAtTurn.clear();
  };

  const hasObservedRequest = (requestKey: string) => pendingReadout.has(requestKey) || presentedAtTurn.has(requestKey) || superseded.has(requestKey);

  const canDecide = (
    requestKey: string,
    turnOrigin: VoiceSpokenTurnOrigin | undefined,
    personTurnSeq: number | undefined,
  ): boolean => {
    if (!requestKey || turnOrigin !== 'person') return false;
    if (typeof personTurnSeq !== 'number' || !Number.isInteger(personTurnSeq) || personTurnSeq <= 0) return false;
    if (personTurnSeq !== currentTurnSeq) return false;
    if (consumedTurns.has(personTurnSeq)) return false;
    if (pendingReadout.has(requestKey)) return false;
    const presentedAt = presentedAtTurn.get(requestKey);
    return presentedAt !== undefined && personTurnSeq > presentedAt;
  };

  return Object.freeze({
    beginPersonTurn() {
      currentTurnSeq += 1;
      return currentTurnSeq;
    },
    currentPersonTurnSeq() {
      return currentTurnSeq;
    },
    recordRequestObserved(requestKey, options) {
      if (!requestKey) return;
      superseded.delete(requestKey);
      // Re-reading an already-presented request in list/get must not reset it;
      // only an unknown request or a newly created one starts as pending read-out.
      if (options?.created) {
        presentedAtTurn.delete(requestKey);
        supersedeReadOut();
        pendingReadout.set(requestKey, 'reply');
      } else if (!presentedAtTurn.has(requestKey) && !pendingReadout.has(requestKey)) {
        pendingReadout.set(requestKey, 'reply');
      }
    },
    reserveReadout(requestKey) {
      presentedAtTurn.delete(requestKey);
      superseded.delete(requestKey);
      const heard = () => {
        if (pendingReadout.get(requestKey) !== heard) return;
        supersedeReadOut();
        presentedAtTurn.set(requestKey, currentTurnSeq);
        pendingReadout.delete(requestKey);
      };
      pendingReadout.set(requestKey, heard);
      return heard;
    },
    snapshotPendingReadout() {
      return new Set([...pendingReadout.keys()].filter(key => pendingReadout.get(key) === 'reply'));
    },
    hasObservedRequest,
    heardOnlyAnother: (requestKey, family) => !presentedAtTurn.has(requestKey) && !superseded.has(requestKey)
      && [...presentedAtTurn.keys(), ...superseded].some(key => key.startsWith(family)),
    markReadoutBegun(keys) {
      if (pendingReadout.size === 0) return;
      const targets = [...(keys ?? pendingReadout.keys())].filter(key => pendingReadout.get(key) === 'reply');
      if (targets.length === 0) return;
      supersedeReadOut();
      for (const key of targets) {
        presentedAtTurn.set(key, currentTurnSeq);
        pendingReadout.delete(key);
      }
    },
    canAnswerPresentedRequest: personTurnSeq => {
      for (const key of presentedAtTurn.keys()) {
        if (canDecide(key, 'person', personTurnSeq)) return true;
      }
      return false;
    },
    canDecide,
    consumeDecision(requestKey, turnOrigin, personTurnSeq) {
      if (!canDecide(requestKey, turnOrigin, personTurnSeq)) {
        // Voice asks it again now, and once that is read out it can be answered.
        if (superseded.delete(requestKey)) pendingReadout.set(requestKey, 'reply');
        return false;
      }
      consumedTurns.add(personTurnSeq!);
      return true;
    },
  });
}

const ownerDecisionLedgers = new WeakMap<object, VoiceSpokenDecisionLedger>();

export function readOrCreateVoiceSpokenDecisionLedger(owner: object): VoiceSpokenDecisionLedger {
  let ledger = ownerDecisionLedgers.get(owner);
  if (!ledger) {
    ledger = createVoiceSpokenDecisionLedger();
    ownerDecisionLedgers.set(owner, ledger);
  }
  return ledger;
}

const activeVoiceDecisionLedgers = new Map<VoiceSpokenDecisionLedger, number>();
let currentLocalVoiceDecisionLedger: VoiceSpokenDecisionLedger | null = null;

export function registerActiveVoiceDecisionLedger(ledger: VoiceSpokenDecisionLedger): () => void {
  activeVoiceDecisionLedgers.set(ledger, (activeVoiceDecisionLedgers.get(ledger) ?? 0) + 1);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const next = (activeVoiceDecisionLedgers.get(ledger) ?? 1) - 1;
    if (next <= 0) activeVoiceDecisionLedgers.delete(ledger);
    else activeVoiceDecisionLedgers.set(ledger, next);
  };
}

/** Starts a fresh decision ledger for a new local Voice conversation and registers it until disposed. */
export function beginLocalVoiceSpokenDecisionLedger(): Readonly<{
  ledger: VoiceSpokenDecisionLedger;
  dispose: () => void;
}> {
  const ledger = createVoiceSpokenDecisionLedger();
  currentLocalVoiceDecisionLedger = ledger;
  const unregister = registerActiveVoiceDecisionLedger(ledger);
  return Object.freeze({
    ledger,
    dispose: () => {
      unregister();
      if (currentLocalVoiceDecisionLedger === ledger) {
        currentLocalVoiceDecisionLedger = null;
      }
    },
  });
}

/** Resolves the active local Voice conversation's ledger (shared across engine, turns, reverse handler, and tools). */
export function readLocalVoiceSpokenDecisionLedger(fallbackOwner?: object): VoiceSpokenDecisionLedger | undefined {
  if (currentLocalVoiceDecisionLedger) return currentLocalVoiceDecisionLedger;
  return fallbackOwner ? readOrCreateVoiceSpokenDecisionLedger(fallbackOwner) : undefined;
}

export function recordActiveVoiceSpokenRequestObserved(requestKey: string, options?: Readonly<{ created?: boolean }>): void {
  if (!requestKey) return;
  for (const ledger of activeVoiceDecisionLedgers.keys()) {
    ledger.recordRequestObserved(requestKey, options);
  }
}

export function reserveActiveVoiceSpokenRequestReadout(requestKey: string): () => void {
  const readouts = [...activeVoiceDecisionLedgers.keys()].map(ledger => ledger.reserveReadout(requestKey));
  return () => { for (const heard of readouts) heard(); };
}

function readTrimmedId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** True for every Voice Action that grants human approval or consent. */
export function isVoiceSpokenDecisionAction(actionId: ActionId, input: unknown): boolean {
  if (actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1
    || actionId === 'session.permission.respond'
    || actionId === 'session.permission.remote.respond'
    || actionId === 'execution.run.permission.respond') {
    return true;
  }
  if (actionId === SESSION_USER_ACTION_ANSWER_ACTION_ID_V1) {
    return readRecord(input).decision === 'approve';
  }
  return false;
}

/** Canonical request key for Voice approvals, permissions, and question answers. */
export function resolveVoiceSpokenDecisionRequestKey(actionId: ActionId, input: unknown): string | null {
  const record = readRecord(input);
  if (actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1) {
    const artifactId = readTrimmedId(record.artifactId);
    return artifactId ? `approval:${artifactId}` : null;
  }
  if (actionId === 'session.permission.respond' || actionId === 'session.permission.remote.respond') {
    const sessionId = readTrimmedId(record.sessionId);
    const requestId = readTrimmedId(record.requestId);
    return sessionId && requestId ? `permission:${sessionId}:${requestId}` : null;
  }
  if (actionId === 'execution.run.permission.respond') {
    const runId = readTrimmedId(record.runId);
    const requestId = readTrimmedId(record.requestId);
    return runId && requestId ? `run_permission:${runId}:${requestId}` : null;
  }
  if (actionId === SESSION_USER_ACTION_ANSWER_ACTION_ID_V1) {
    const sessionId = readTrimmedId(record.sessionId);
    const requestId = readTrimmedId(record.requestId);
    return sessionId && requestId ? `user_action:${sessionId}:${requestId}` : null;
  }
  return null;
}

/** Records newly created or observed open approval/permission requests at the current turn. */
export function recordVoiceSpokenDecisionRequestsFromResult(
  ledger: VoiceSpokenDecisionLedger,
  actionId: ActionId,
  execution: ActionExecuteResult,
): void {
  if (!execution.ok) return;
  const result = readRecord(execution.result);
  if (result.kind === 'approval_request_created') {
    const artifactId = readTrimmedId(result.artifactId);
    if (artifactId) ledger.recordRequestObserved(`approval:${artifactId}`, { created: true });
    return;
  }
  if (actionId === APPROVAL_REQUEST_GET_ACTION_ID_V1) {
    const request = readRecord(result.request);
    const id = readTrimmedId(result.artifactId) || readTrimmedId(request.artifactId) || readTrimmedId(request.id);
    if (id && request.status === 'open') ledger.recordRequestObserved(`approval:${id}`);
    return;
  }
  if (actionId === APPROVAL_REQUEST_LIST_ACTION_ID_V1 && Array.isArray(result.items)) {
    for (const entry of result.items) {
      const request = readRecord(entry);
      const id = readTrimmedId(request.artifactId) || readTrimmedId(request.id);
      if (id && request.status === 'open') ledger.recordRequestObserved(`approval:${id}`);
    }
    return;
  }
  if (actionId === 'session.permission.remote.pending.list' && Array.isArray(result.items)) {
    for (const entry of result.items) {
      const item = readRecord(entry);
      const sessionId = readTrimmedId(item.sessionId);
      const requestId = readTrimmedId(item.requestId) || readTrimmedId(item.id);
      if (sessionId && requestId) ledger.recordRequestObserved(`permission:${sessionId}:${requestId}`);
    }
  }
}

export function readVoiceApprovalGuidance(value: unknown): VoiceApprovalGuidance | undefined {
  return value === 'tap_required' || value === 'spoken_decision' ? value : undefined;
}

/** Takes the ask off a result, so the rest is the Action's own. */
export function splitVoiceApprovalAsk(result: Readonly<Record<string, unknown>>): Readonly<{ ask: VoiceApprovalAsk; body: Record<string, unknown> }> {
  const { voiceApprovalGuidance: rawGuidance, voiceApprovalQuestion: question, ...body } = result;
  const voiceApprovalGuidance = readVoiceApprovalGuidance(rawGuidance);
  return { body, ask: voiceApprovalGuidance ? { voiceApprovalGuidance,
    ...(typeof question === 'string' && question ? { voiceApprovalQuestion: question } : {}) } : {} };
}

/** A deferred approval preserves its receipt and pauses dependent effects. */
export function isVoiceActionApprovalPending(value: unknown): boolean {
  if (ActionApprovalRequestCreatedResultSchema.safeParse(value).success) return true;
  if (!isRecord(value) || value.ok !== true) return false;
  // A tool named directly carries the receipt beside `ok` and its spoken guidance; action_execute nests it.
  const { ok: _ok, ...receipt } = splitVoiceApprovalAsk(value).body;
  return ActionApprovalRequestCreatedResultSchema.safeParse(value.result ?? receipt).success;
}

export function resolveVoiceApprovalGuidance(
  context: Pick<ActionExecutorContext, 'surface' | 'authority'>,
): VoiceApprovalGuidance | undefined {
  if (context.surface !== 'voice') return undefined;
  return context.authority === 'present_user' ? 'spoken_decision' : 'tap_required';
}

/** A live Voice Run can speak for the person only within its admitted ceiling. */
export function mayVoiceApproveBySpokenConsent(
  currentlyAllowed: boolean,
  admittedAuthority: ActionRequiredAuthority | undefined,
): boolean {
  return currentlyAllowed && admittedAuthority === 'present_user';
}

/** Presentation of already-resolved Voice authority, outside the Action's validated domain payload. */
export function projectVoiceApprovalGuidance(
  context: ActionExecutorContext,
  actionId: ActionId,
  execution: ActionExecuteResult,
): ActionExecuteResult & Readonly<{ voiceApprovalGuidance?: VoiceApprovalGuidance }> {
  const guidance = resolveVoiceApprovalGuidance(context);
  if (!guidance || !execution.ok) return execution;
  const result = readRecord(execution.result);
  const pending = result.kind === 'approval_request_created'
    || (actionId === APPROVAL_REQUEST_GET_ACTION_ID_V1 && readRecord(result.request).status === 'open')
    || (actionId === APPROVAL_REQUEST_LIST_ACTION_ID_V1 && Array.isArray(result.items)
      && result.items.some(item => readRecord(item).status === 'open'));
  return pending ? { ...execution, voiceApprovalGuidance: guidance } : execution;
}
