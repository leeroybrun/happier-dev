import type { MachineGuardPolicyV1 } from '@happier-dev/protocol/machines/guard/guardPolicyV1';
import type { MachineGuardActivityEntryV1 } from '@happier-dev/protocol/machines/guard/activityV1';
import type { createProcessOwnershipRuntime } from '../processes/ownership/processOwnershipRuntime';
import { equalProcessStart, processOwnerKey, type HappierProcessRoot } from '../processes/ownership/types';
import { processRef } from '../processes/view/processRef';
import type { LiveWorkInventoryV1 } from '../lifecycle/managedActivity';
import type { TrackedSession } from '../types';
import type { SessionEligibility, SessionEligibilityReason } from './sessionEligibility';
import { readSessionLiveWorkEligibility } from '@/agent/runtime/session/input/sessionLiveWorkEligibility';
import type { MachineGuardLadderV1 } from '@happier-dev/protocol/machines/guard/guardViewV1';
import type { ProcessCensusRow } from '@/processes/census/processCensus';
import { isSustainedV1 } from '@happier-dev/protocol/machines/vitals/isSustainedV1';

export type GuardOwnership = Awaited<ReturnType<ReturnType<typeof createProcessOwnershipRuntime>['readOwners']>>;
export type GuardRung = 'browsers' | 'devServers' | 'idleSessions';
export type GuardConnectionMinute = Readonly<{ t: number; quiet: boolean | null; quietSince?: number }>;
type TargetBase = Readonly<{ root: HappierProcessRoot;
  wayBack?: MachineGuardActivityEntryV1['wayBack'] }>;
/** Facts are projected by the incumbent launch/Service/Session owners, never inferred from names. */
/** `now` is read beside each observation: a Session can settle while the facts are being collected. */
export type IdlePlanningDemand = Readonly<{ now: () => number; afterMs: number }>;
export type GuardTarget = TargetBase & (
  | Readonly<{ kind: 'browser'; label: string; ownerRef: unknown; idle: boolean | null; settledAt?: number }>
  | Readonly<{ kind: 'service'; label: string; ownerRef: unknown; scope?: 'project' | 'session'; workspacePath?: string;
    workspaceIdle?: boolean | null; attribution?: MachineGuardActivityEntryV1['attribution'];
    connectionMinutes?: readonly GuardConnectionMinute[];
    listeners: readonly Readonly<{ establishedConnections: number | null }>[] }>
  | Readonly<{ kind: 'session'; label: string | null; tracked: TrackedSession; eligibility: SessionEligibility
    | Readonly<{ eligible: false; reasons: readonly []; deferredUntil: number }> }>
);
export type GuardCandidate = Readonly<{ kind: GuardTarget['kind']; rung: GuardRung; step: 1 | 2 | 3;
  root: HappierProcessRoot; target: GuardTarget; footprintBytes: number; settledAt: number;
  attribution: MachineGuardActivityEntryV1['attribution'] }>;
/** The daemon's shared cache has its own stop admission and no user-facing rung. */
export type GuardSessionHost = Readonly<{ pid: number; stop(signal: AbortSignal): Promise<boolean> }>;
export type GuardSessionHostCandidate = Readonly<{
  kind: 'session_host'; root: Pick<HappierProcessRoot, 'pid' | 'start'>;
  footprintBytes: number; stop: GuardSessionHost['stop'];
}>;
export type GuardExclusionReason = SessionEligibilityReason['kind'] | 'identity_changed' | 'ownership_unknown'
  | 'not_happier' | 'footprint_unknown' | 'browser_in_use' | 'connections_unknown' | 'visitors'
  | 'unsupported_target' | 'stop_failed' | 'kept_running';
export type GuardLadderPreview = Readonly<{
  steps: readonly Readonly<{ rung: GuardRung; enabled: boolean; status: 'next' | 'skip' | 'off';
    freesAboutBytes: number; candidates: readonly GuardCandidate[] }>[];
  excluded: readonly Readonly<{ target: GuardTarget; reason: GuardExclusionReason; footprintBytes: number | null }>[];
  summary: Readonly<{ candidatesBytes: number; inUseBytes: number; workingBytes: number;
    workingSessions: number; notHappiersBytes: number; leftAloneSessions: number }>;
}>;
export type GuardFacts = Readonly<{ ownership: GuardOwnership; inventory: LiveWorkInventoryV1; targets: readonly GuardTarget[];
  sessionHost?: GuardSessionHost;
  sessionPssByPid?: ReadonlyMap<number, number>;
  /** Machine facts, not the requester's stop-eligible subset or summed process RSS. */
  memoryUsage?: Readonly<{ inUseBytes: number; notHappiersBytes: number | null }> }>;
export type IdleSessionCandidate = Readonly<{
  kind: 'session'; root: HappierProcessRoot; target: Extract<GuardTarget, { kind: 'session' }>;
  settledAt: number; footprintBytes?: number; attribution: MachineGuardActivityEntryV1['attribution'];
}>;
export type IdleSessionDecision = Readonly<{ candidate: IdleSessionCandidate; anchor: number;
  stopAt: number; signature: string }>;

/** Hosted Sessions own their Agent trees while the shared host remains live. */
export function isSharedGuardRoot(ownership: GuardOwnership, root: HappierProcessRoot): boolean {
  const key = processOwnerKey(root.owner);
  return ownership.status === 'ok' && ownership.roots.some(item => item.live && item.pid === root.pid
    && equalProcessStart(item.start, root.start) && processOwnerKey(item.owner) !== key);
}

type LiveRootIndexEntry = Readonly<{ start: HappierProcessRoot['start']; ownerKey: string }>;
const EMPTY_LIVE_ROOTS: readonly LiveRootIndexEntry[] = [];
const EMPTY_INVENTORY_ITEMS: readonly LiveWorkInventoryV1['items'][number][] = [];

export function indexInventoryByOwner(inventory: LiveWorkInventoryV1): Readonly<{
  itemsByOwner: ReadonlyMap<unknown, readonly LiveWorkInventoryV1['items'][number][]>;
  hasUnknownState: boolean;
}> {
  const itemsByOwner = new Map<unknown, LiveWorkInventoryV1['items'][number][]>();
  let hasUnknownState = false;
  for (const item of inventory.items) {
    if (item.state === 'unknown') hasUnknownState = true;
    const bucket = itemsByOwner.get(item.ownerRef);
    if (bucket) bucket.push(item);
    else itemsByOwner.set(item.ownerRef, [item]);
  }
  return { itemsByOwner, hasUnknownState };
}

/** Identity, ownership and optional measured footprint have one projection for both rules. */
function createTargetCustodyReader(ownership: GuardOwnership, sessionPssByPid?: ReadonlyMap<number, number>) {
  const nativeByPid = ownership.status === 'ok' ? new Map(ownership.snapshot.rows.map(row => [row.pid, row])) : null;
  type OwnershipRow = Extract<GuardOwnership, { status: 'ok' }>['rows'][number];
  const ownershipByPid = ownership.status === 'ok' ? new Map<number, OwnershipRow>() : null;
  const rowsByOwnerKey = ownership.status === 'ok' ? new Map<string, OwnershipRow[]>() : null;
  const liveRootCountByOwnerKey = ownership.status === 'ok' ? new Map<string, number>() : null;
  const liveRootsByPid = ownership.status === 'ok' ? new Map<number, LiveRootIndexEntry[]>() : null;
  if (ownership.status === 'ok') {
    for (const row of ownership.rows) {
      ownershipByPid!.set(row.pid, row);
      if (row.owner) {
        const ownerKey = processOwnerKey(row.owner);
        const bucket = rowsByOwnerKey!.get(ownerKey);
        if (bucket) bucket.push(row);
        else rowsByOwnerKey!.set(ownerKey, [row]);
      }
    }
    for (const item of ownership.roots) {
      if (!item.live) continue;
      const ownerKey = processOwnerKey(item.owner);
      liveRootCountByOwnerKey!.set(ownerKey, (liveRootCountByOwnerKey!.get(ownerKey) ?? 0) + 1);
      const pidBucket = liveRootsByPid!.get(item.pid);
      const entry = { start: item.start, ownerKey };
      if (pidBucket) pidBucket.push(entry);
      else liveRootsByPid!.set(item.pid, [entry]);
    }
  }
  return { nativeByPid, read: (target: GuardTarget) => {
    const root = target.root;
    const native = nativeByPid?.get(root.pid);
    const owned = ownershipByPid?.get(root.pid);
    const key = processOwnerKey(root.owner);
    const sameOwnerLiveRootCount = liveRootCountByOwnerKey?.get(key) ?? 0;
    const sharedHost = ownership.status === 'ok' && (liveRootsByPid?.get(root.pid) ?? EMPTY_LIVE_ROOTS)
      .some(item => equalProcessStart(item.start, root.start) && item.ownerKey !== key);
    const ownerRows = rowsByOwnerKey?.get(key);
    const members = ownerRows
      ? (target.kind === 'session' && sameOwnerLiveRootCount <= 1
        ? ownerRows
        : ownerRows.filter(row => row.chain.some(item => item.pid === root.pid)))
      : [];
    let reason: GuardExclusionReason | undefined;
    if (!root.live || !native || !equalProcessStart(root.start, native.start)) reason = 'identity_changed';
    else if (!sharedHost && owned?.level === 'not_happier') reason = 'not_happier';
    else if (!sharedHost && (!owned?.owner || processOwnerKey(owned.owner) !== key || owned.ownerEnded
      || owned.level !== 'proven' && owned.level !== 'likely')
      || members.some(member => member.level !== 'proven' && member.level !== 'likely')) reason = 'ownership_unknown';
    const nativeMembers = members.map(row => {
      const current = nativeByPid?.get(row.pid);
      return current && equalProcessStart(row.start, current.start) ? current : undefined;
    });
    const memories = nativeMembers.map(process => {
      if (!process) return undefined;
      return target.kind === 'session' && sessionPssByPid !== undefined
        ? sessionPssByPid.get(process.pid) : process.memory?.bytes;
    });
    const footprintBytes = memories.length && memories.every((bytes): bytes is number => bytes !== undefined && Number.isFinite(bytes) && bytes >= 0)
      ? memories.reduce((sum, bytes) => sum + bytes, 0) : null;
    return { reason, footprintBytes, nativeMembers };
  } };
}

export type ReadSessionPss = (members: readonly Pick<ProcessCensusRow, 'pid' | 'start'>[]) => Promise<ReadonlyMap<number, number>>;

export async function readGuardSessionPss(ownership: GuardOwnership, targets: readonly GuardTarget[], read: ReadSessionPss) {
  const custody = createTargetCustodyReader(ownership);
  const selected = new Map<number, Pick<ProcessCensusRow, 'pid' | 'start'>>();
  for (const target of targets) {
    if (target.kind !== 'session') continue;
    const { reason, nativeMembers } = custody.read(target);
    if (reason) continue;
    for (const member of nativeMembers) if (member) selected.set(member.pid, member);
  }
  return read([...selected.values()]);
}

/** The idle timer consumes Session eligibility independently of the memory-pressure ladder. */
export function planIdleSessions(input: GuardFacts & Readonly<{ policy: MachineGuardPolicyV1['idleSessions']; now: number;
  keepRunningAnchors: ReadonlyMap<string, number>; blocked?: ReadonlyMap<string, Readonly<{ signature: string }>> }>): Readonly<{
    items: readonly IdleSessionDecision[]; nextAt?: number;
  }> {
  if (!input.policy.enabled) return { items: [] };
  const custody = createTargetCustodyReader(input.ownership, input.sessionPssByPid);
  const { itemsByOwner } = indexInventoryByOwner(input.inventory);
  const policySignature = input.policy.afterMs;
  const items: IdleSessionDecision[] = [];
  let nextAt: number | undefined;
  for (const target of input.targets) {
    if (target.kind !== 'session') continue;
    if ('deferredUntil' in target.eligibility) {
      // If the deadline passed during collection, wake immediately for full facts.
      nextAt = Math.min(nextAt ?? Infinity, target.eligibility.deferredUntil);
      continue;
    }
    if (!target.eligibility.eligible || target.root.owner.kind !== 'session'
      || target.root.owner.sessionId !== target.tracked.happySessionId) continue;
    const facts = custody.read(target);
    const ownerItems = itemsByOwner.get(target.tracked) ?? EMPTY_INVENTORY_ITEMS;
    const activity = readSessionLiveWorkEligibility(ownerItems);
    if (facts.reason || !activity.eligible) continue;
    const settledAt = Math.max(target.eligibility.settledAt, activity.settledAt);
    // Idle time starts no earlier than this daemon accepted the Session's runner: a resumed Session's old transcript is not idle time.
    const anchor = Math.max(settledAt, target.tracked.sessionAcceptedAtMs ?? 0, input.keepRunningAnchors.get(target.tracked.happySessionId!) ?? 0);
    if (!Number.isFinite(anchor) || anchor < 0 || anchor > input.now) continue;
    const stopAt = anchor + input.policy.afterMs;
    const signature = `${guardTargetRef(target)}:${anchor}:${policySignature}`;
    if (input.blocked?.get(target.tracked.happySessionId!)?.signature === signature) continue;
    if (stopAt > input.now) nextAt = Math.min(nextAt ?? Infinity, stopAt);
    items.push({ candidate: { kind: 'session', root: target.root, target, settledAt,
      attribution: ownerItems[0]?.attribution ?? { kind: 'unknown' },
      ...(facts.footprintBytes === null ? {} : { footprintBytes: facts.footprintBytes }) }, anchor, stopAt, signature });
  }
  items.sort((a, b) => a.stopAt - b.stopAt || a.candidate.root.pid - b.candidate.root.pid);
  return { items, ...(nextAt === undefined ? {} : { nextAt }) };
}

/** Read-only ref; any later Action re-admits its own exact target independently. */
export function guardTargetRef(target: Readonly<{ root: Pick<HappierProcessRoot, 'pid' | 'start'> }>): string {
  return processRef(target.root.pid, target.root.start);
}
export function projectGuardLadderV1(ladder: GuardLadderPreview): MachineGuardLadderV1 {
  return { steps: ladder.steps.map(step => ({ ...step, candidates: step.candidates.map(candidate => ({
    ref: guardTargetRef(candidate), processRef: processRef(candidate.root.pid, candidate.root.start),
    kind: candidate.kind, label: candidate.target.label, qualifier: 'idle',
    ...(candidate.target.kind === 'session' && candidate.target.tracked.happySessionId ? { sessionId: candidate.target.tracked.happySessionId } : {}),
    footprintBytes: candidate.footprintBytes, ...(candidate.target.wayBack ? { wayBack: candidate.target.wayBack } : {}),
  })) })), excluded: ladder.excluded.map(item => ({ ref: guardTargetRef(item.target),
    processRef: processRef(item.target.root.pid, item.target.root.start), kind: item.target.kind,
    label: item.target.label, reason: item.reason, footprintBytes: item.footprintBytes })), summary: ladder.summary };
}

/** One ladder supplies both the read preview and the next execution decision. */
export function planGuard(input: GuardFacts & Readonly<{ policy: MachineGuardPolicyV1['memoryGuard']; now: number;
  failedTargets?: ReadonlySet<string>; episodeEntries?: readonly MachineGuardActivityEntryV1[] }>):
  Readonly<{ candidate?: GuardCandidate; next?: GuardCandidate | GuardSessionHostCandidate; ladder: GuardLadderPreview }> {
  const candidates: GuardCandidate[] = [];
  const excluded: Array<GuardLadderPreview['excluded'][number]> = [];
  const ownership = input.ownership;
  const custody = createTargetCustodyReader(ownership, input.sessionPssByPid);
  const { itemsByOwner, hasUnknownState } = indexInventoryByOwner(input.inventory);
  const inventoryUnknown = input.inventory.coverage !== 'complete' || hasUnknownState;
  let workingBytes = 0;
  let workingSessions = 0;
  let leftAloneSessions = 0;
  for (const target of input.targets) {
    const root = target.root;
    const owned = custody.read(target);
    const footprintBytes = owned.footprintBytes;
    let reason: GuardExclusionReason | undefined = target.kind === 'session' && input.episodeEntries?.some(entry =>
      entry.kind === 'kept_running' && entry.subject?.kind === 'session' && entry.subject.sessionId === target.tracked.happySessionId)
      ? 'kept_running' : input.failedTargets?.has(guardTargetRef(target)) ? 'stop_failed' : owned.reason;
    if (!reason && footprintBytes === null) reason = 'footprint_unknown';
    if (!reason && target.kind !== 'session' && (!root.stop || !target.wayBack?.some(action =>
      action.label === (target.kind === 'browser' ? 'reopen' : 'start_again')))) reason = 'unsupported_target';
    let settledAt: number | undefined;
    const ownerRef = target.kind === 'session' ? target.tracked : target.ownerRef;
    const ownerItems = itemsByOwner.get(ownerRef) ?? EMPTY_INVENTORY_ITEMS;
    if (!reason && target.kind !== 'session' && inventoryUnknown) reason = 'activity_unknown';
    if (!reason && target.kind === 'browser') {
      if (root.owner.kind !== 'browser_sidecar') reason = 'unsupported_target';
      else if (target.idle === null || target.settledAt === undefined) reason = 'activity_unknown';
      else if (!target.idle) reason = 'browser_in_use';
      else settledAt = target.settledAt;
    } else if (!reason && target.kind === 'service') {
      if (root.owner.kind !== 'service' || target.scope !== 'project') reason = 'unsupported_target';
      else if (target.workspaceIdle === false) reason = 'working';
      else if (target.workspaceIdle !== true) reason = 'activity_unknown';
      else if (!target.listeners.length || target.listeners.some(listener => listener.establishedConnections === null)) reason = 'connections_unknown';
      else if (target.listeners.some(listener => listener.establishedConnections! > 0)) reason = 'visitors';
      else {
        const quiet = isSustainedV1({ records: target.connectionMinutes ?? [], now: input.now,
          sustainMs: input.policy.sustainMs, holds: record => record.quiet === true });
        const actualSince = target.connectionMinutes?.at(-1)?.quietSince;
        if (!quiet.sustained || actualSince === undefined || !Number.isFinite(actualSince)
          || actualSince < 0 || input.now - actualSince < input.policy.sustainMs) reason = 'connections_unknown';
        else settledAt = actualSince;
      }
    } else if (!reason && target.kind === 'session') {
      if (root.owner.kind !== 'session' || root.owner.sessionId !== target.tracked.happySessionId) reason = 'unsupported_target';
      else if (!target.eligibility.eligible) reason = target.eligibility.reasons[0]?.kind ?? 'activity_unknown';
      else if (target.eligibility.idleOnly) reason = 'unsupported_target';
      else {
        const activity = readSessionLiveWorkEligibility(ownerItems);
        if (!activity.eligible) reason = activity.reasons[0]?.kind ?? 'activity_unknown';
        else settledAt = Math.max(target.eligibility.settledAt, activity.settledAt, target.tracked.sessionAcceptedAtMs ?? 0);
      }
    }
    if (!reason && (settledAt === undefined || !Number.isFinite(settledAt) || settledAt < 0 || settledAt > input.now)) reason = 'activity_unknown';
    if (reason || footprintBytes === null || settledAt === undefined) {
      excluded.push({ target, reason: reason ?? 'activity_unknown', footprintBytes });
      if (reason === 'working' || reason === 'waiting_for_you' || reason === 'subagents_running') {
        workingBytes += footprintBytes ?? 0;
        if (target.kind === 'session') workingSessions += 1;
      }
      if (target.kind === 'session') leftAloneSessions += 1;
      continue;
    }
    candidates.push({ kind: target.kind, rung: target.kind === 'browser' ? 'browsers' : target.kind === 'service' ? 'devServers' : 'idleSessions',
      step: target.kind === 'browser' ? 1 : target.kind === 'service' ? 2 : 3, root, target, footprintBytes, settledAt,
      attribution: target.kind === 'service' ? target.attribution ?? { kind: 'unknown' }
        : ownerItems[0]?.attribution ?? { kind: 'unknown' } });
  }
  candidates.sort((a, b) => a.step - b.step || b.footprintBytes - a.footprintBytes || a.settledAt - b.settledAt || a.root.pid - b.root.pid);
  const candidate = candidates.find(item => input.policy.steps[item.rung]);
  const steps = (['browsers', 'devServers', 'idleSessions'] as const).map(rung => {
    const items = candidates.filter(item => item.rung === rung);
    const enabled = input.policy.steps[rung];
    return { rung, enabled, status: !enabled ? 'off' as const : candidate?.rung === rung ? 'next' as const : 'skip' as const,
      freesAboutBytes: enabled ? items.reduce((sum, item) => sum + item.footprintBytes, 0) : 0, candidates: items };
  });
  // Reclaim a measured, idle host before any user resource. Its stop still
  // requires admission by that same process and a fresh native identity.
  const host = input.sessionHost;
  const hostRow = host && input.policy.enabled ? custody.nativeByPid?.get(host.pid) : undefined;
  const hostBytes = hostRow?.memory?.bytes;
  const sessionHost: GuardSessionHostCandidate | undefined =
    host && hostRow && hostBytes !== undefined && Number.isFinite(hostBytes) && hostBytes > 0
      && !input.failedTargets?.has(guardTargetRef({ root: hostRow }))
      ? { kind: 'session_host', root: hostRow, footprintBytes: hostBytes, stop: host.stop } : undefined;
  return { candidate, next: sessionHost ?? candidate, ladder: { steps, excluded, summary: {
    candidatesBytes: steps.reduce((sum, step) => sum + step.freesAboutBytes, 0), inUseBytes: input.memoryUsage?.inUseBytes ?? 0, workingBytes,
    workingSessions, notHappiersBytes: input.memoryUsage?.notHappiersBytes ?? 0, leftAloneSessions,
  } } };
}
