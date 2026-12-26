import * as React from 'react';
import { EMPTY_MACHINE_PROCESSES_STATE, machineProcessesStore, EMPTY_SCOPED_MACHINE_PROCESSES_STATE,
    readSessionSummaryAvailability, scopedMachineProcessesFacet, scopedMachineProcessesResourceKey,
    scopedMachineProcessesStore, type ScopedMachineProcessesStoreKey,
    type SessionSummaryLiveTotal, type SessionSummaryReading } from './machineProcessesStore';
import type { MachineProcessesKey, MachineProcessesScopedKey } from './machineProcessesRpc';
import { useMachineDaemonReadTarget, useMachineDaemonRevisionObserver } from '../useMachineDaemonReadTarget';
import { useActiveServerSnapshot } from '@/hooks/server/useActiveServerSnapshot';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { useStorage } from '@/sync/domains/state/storageStore';
import { readServerAccountScopeOwnerLifetime, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { snapshotReferenceSelectionKey } from '@/sync/domains/scope/snapshotReferenceSelectionKey';
import type { ServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';

export function useMachineProcesses(input: Omit<MachineProcessesKey, 'accountId'> & Readonly<{ enabled?: boolean; active?: boolean; online?: boolean | null }>) {
    const target = useMachineDaemonReadTarget({ ...input, observeDaemonStateVersion: false });
    const binding = target.accountBinding;
    const accountId = target.key.expectedAccountId ?? undefined;
    const active = target.enabled && input.active !== false;
    const key = React.useMemo(() => ({ machineId: input.machineId, serverId: target.key.serverId,
        scope: input.scope, view: input.view, accountId, ...(input.detailToken ? { detailToken: input.detailToken } : {}) }),
    [input.machineId, target.key.serverId, input.scope, input.view, input.detailToken, accountId]);
    const subscribe = React.useCallback((listener: () => void) => machineProcessesStore.observe(key, listener), [key]);
    const getSnapshot = React.useCallback(() => accountId ? machineProcessesStore.getState(key) : EMPTY_MACHINE_PROCESSES_STATE, [accountId, key]);
    const state = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    useMachineDaemonRevisionObserver(target.key, React.useCallback(version => {
        machineProcessesStore.daemonStateChanged(key, version);
    }, [key]));
    React.useEffect(() => {
        if (!active || !binding) return;
        const release = machineProcessesStore.demand(key);
        const retirement = binding.onRetire(release);
        return () => { retirement.dispose(); release(); };
    }, [active, binding, key]);
    const { credentialResolution, offline, retry: retryTarget } = target;
    const retry = React.useCallback(() => {
        if (active) machineProcessesStore.retry(key);
        else retryTarget();
    }, [active, key, retryTarget]);
    return React.useMemo(() => {
        const view = { active, paused: !active, retry, accountBinding: binding };
        if (!state.answer && offline) return { ...state, ...view, status: 'unavailable' as const };
        if (!state.answer && credentialResolution !== 'resolving' && credentialResolution !== 'bound') {
            return { ...state, ...view, status: 'error' as const,
                failure: { ok: false as const, reason: 'request_failed' as const, errorCode: credentialResolution } };
        }
        return { ...state, ...view };
    }, [active, binding, credentialResolution, offline, retry, state]);
}

export type SessionResourcesConnection = 'refused' | 'offline' | 'paused' | 'reconnecting' | 'stale' | 'live';

type SessionProcessReadInput = Omit<MachineProcessesScopedKey, 'accountId' | 'selector'> &
    Readonly<{ enabled?: boolean; active?: boolean; online?: boolean | null }>;

function readScopedProcessesAccountKey(binding: ServerCredentialAccountScopeBinding | null) {
    // Independently mounted readers share the credential owner's lifetime. Embed and Demo bindings
    // are already stamped with the revision of the admitted requester.
    return binding?.accountLifetime
        ? snapshotReferenceSelectionKey([binding.accountLifetime])
        : binding?.revision;
}

export function useScopedMachineProcesses(input: SessionProcessReadInput & Readonly<{
    selector: Extract<MachineProcessesScopedKey['selector'], { kind: 'detail' }>;
}>) {
    const target = useMachineDaemonReadTarget({ ...input, observeDaemonStateVersion: false, readWhilePresenceUnknown: true });
    const binding = target.accountBinding;
    const key = React.useMemo((): ScopedMachineProcessesStoreKey => ({ machineId: input.machineId, selector: input.selector,
        serverId: target.key.serverId, accountId: target.key.expectedAccountId ?? undefined, accountScopeKey: readScopedProcessesAccountKey(binding) }),
    [binding, input.machineId, input.selector, target.key.expectedAccountId, target.key.serverId]);
    const resource = scopedMachineProcessesResourceKey(key);
    const withdrawn = useMachineInventoryWithdrawal(resource, target.machineIsKnown);
    const active = target.enabled && input.active !== false && !withdrawn;
    const committed = React.useRef({ resource, key });
    React.useLayoutEffect(() => {
        const previous = committed.current;
        committed.current = { resource, key };
        if (active && previous.resource === resource
            && scopedMachineProcessesFacet(previous.key.selector) !== scopedMachineProcessesFacet(key.selector)) {
            scopedMachineProcessesStore.reconfigure(key);
        }
    }, [active, key, resource]);
    const subscribe = React.useCallback((listener: () => void) => {
        const current = committed.current;
        if (!active || !binding || current.resource !== resource) return () => {};
        const release = scopedMachineProcessesStore.subscribe(current.key, listener);
        const retirement = binding.onRetire(release);
        return () => { retirement.dispose(); release(); };
    }, [active, binding, resource]);
    const read = React.useCallback(() => binding && target.accountMatches ? scopedMachineProcessesStore.getState(key)
        : EMPTY_SCOPED_MACHINE_PROCESSES_STATE, [binding, key, target.accountMatches]);
    const state = React.useSyncExternalStore(subscribe, read, read);
    const facet = scopedMachineProcessesFacet(key.selector);
    const socketStatus = useSessionResourcesHomeSocketStatus(key.serverId);
    const held = React.useRef({ resource, binding, state: EMPTY_SCOPED_MACHINE_PROCESSES_STATE });
    const sameBinding = binding !== null && held.current.binding === binding && held.current.resource === resource;
    const heldState = sameBinding ? held.current.state : EMPTY_SCOPED_MACHINE_PROCESSES_STATE;
    // A new subscription starts empty: the last reading stands in until its first answer, and stays when that read fails.
    const presentedState = React.useMemo(() => {
        if (state === EMPTY_SCOPED_MACHINE_PROCESSES_STATE) return heldState;
        if (state.answer || state.accessRefused || !heldState.answer || !state.failure) return state;
        return heldState.failure === state.failure ? heldState : { ...heldState, failure: state.failure };
    }, [heldState, state]);
    const refused = presentedState.accessRefused === true || withdrawn
        || target.credentialResolution === 'signed_out' || target.credentialResolution === 'bound' && !target.accountMatches;
    React.useLayoutEffect(() => {
        held.current = { resource, binding,
            state: !binding || refused && !presentedState.accessRefused ? EMPTY_SCOPED_MACHINE_PROCESSES_STATE : presentedState };
    }, [binding, presentedState, refused, resource]);
    const reconnecting = socketStatus === 'disconnected' || socketStatus === 'connecting';
    const connection: SessionResourcesConnection = refused ? 'refused'
        : target.presenceOffline ? 'offline' : input.active === false || socketStatus === 'paused' ? 'paused'
        : reconnecting && binding ? 'reconnecting'
        : presentedState.failure || target.offline || socketStatus === 'error' ? 'stale'
        // Back in view, the last reading stands in (As of) until this subscription's first reply.
        : active && presentedState === state ? 'live' : 'paused';
    const answer = refused ? null : presentedState.answer;
    const processPending = key.selector.kind === 'detail' && key.selector.process !== undefined && facet !== presentedState.facet;
    // Keep the Session's totals across facets. A selected process belongs only to its own facet.
    const currentAnswer = React.useMemo(() => processPending && answer?.kind === 'detail' && answer.state === 'live' && answer.process
        ? { ...answer, process: undefined } : answer, [answer, processPending]);
    const { retry: retryTarget } = target;
    const retry = React.useCallback(() => {
        if (active) scopedMachineProcessesStore.invalidate(key);
        else retryTarget();
    }, [active, key, retryTarget]);
    return { ...presentedState, answer: currentAnswer, processPending, active, connection, retry, accountBinding: binding };
}


function useMachineInventoryWithdrawal(resource: string, known: boolean) {
    const seen = React.useRef<{ resource: string; known: boolean } | null>(null);
    const wasKnown = known || (seen.current?.resource === resource && seen.current.known);
    React.useLayoutEffect(() => {
        seen.current = { resource, known: wasKnown };
    }, [resource, wasKnown]);
    return wasKnown && !known;
}

function useSessionResourcesHomeSocketStatus(serverId: string | null | undefined) {
    const activeHome = useActiveServerSnapshot();
    const status = useStorage(function selectSessionResourcesHomeSocketStatus(state) {
        return state.socketStatus;
    });
    return serverId && areServerProfileIdentifiersEquivalent(activeHome.serverId, serverId) ? status : undefined;
}

function useSessionSummaryMachineDisposition(input: Readonly<{
    serverId: string | null | undefined;
    resource: string;
    machineIsKnown: boolean;
    offline: boolean;
    binding: ServerAccountScopeLifetime | null;
}>) {
    const withdrawn = useMachineInventoryWithdrawal(input.resource, input.machineIsKnown);
    const socketStatus = useSessionResourcesHomeSocketStatus(input.serverId);
    const reconnecting = socketStatus === 'connecting' || socketStatus === 'disconnected';
    const available = Boolean(input.binding) && !input.offline && !withdrawn && !reconnecting
        && socketStatus !== 'paused' && socketStatus !== 'error';
    return { available, reconnecting, withdrawn };
}

type SessionSummaryReadInput = SessionProcessReadInput & Readonly<{ sessionId: string }>;

function useSessionSummaryTarget(input: SessionSummaryReadInput) {
    const target = useMachineDaemonReadTarget({ ...input, observeDaemonStateVersion: false, readWhilePresenceUnknown: true });
    const binding = target.accountBinding;
    const key = React.useMemo((): ScopedMachineProcessesStoreKey => ({
        machineId: input.machineId, selector: { kind: 'summary', sessionIds: [input.sessionId] },
        serverId: target.key.serverId, accountId: target.key.expectedAccountId ?? undefined, accountScopeKey: readScopedProcessesAccountKey(binding),
    }), [binding, input.machineId, input.sessionId, target.key.expectedAccountId, target.key.serverId]);
    const { available, reconnecting, withdrawn } = useSessionSummaryMachineDisposition({
        serverId: key.serverId, resource: scopedMachineProcessesResourceKey(key), binding,
        machineIsKnown: target.machineIsKnown, offline: target.offline,
    });
    const active = target.enabled && input.active !== false && !withdrawn;
    return { target, key, binding, active, available, reconnecting, withdrawn };
}

/** About supplies one interest. Table values only observe the host's committed viewport demand. */
export function useMachineSessionSummary(
    input: SessionSummaryReadInput,
    options: Readonly<{
        demand?: boolean;
        sameLiveTotal?: (previous: SessionSummaryLiveTotal, next: SessionSummaryLiveTotal) => boolean;
    }> = {},
) {
    const { demand = true, sameLiveTotal } = options;
    const { target, key, binding, active, available, reconnecting, withdrawn } = useSessionSummaryTarget(input);
    const subscribe = React.useCallback((listener: () => void) => {
        if (!active || !binding) return () => {};
        const release = demand ? scopedMachineProcessesStore.subscribe(key, listener)
            : scopedMachineProcessesStore.observeSessionSummary(key, listener, [input.sessionId]);
        const retirement = binding.onRetire(release);
        return () => { retirement.dispose(); release(); };
    }, [active, binding, demand, input.sessionId, key]);
    const connectionHeld = target.offline || reconnecting;
    const snapshot = React.useMemo(() => {
        let value: Readonly<{
            reading: SessionSummaryReading | undefined;
            observedAtMs: number | undefined;
            failure: ReturnType<typeof scopedMachineProcessesStore.getState>['failure'];
            refused: boolean;
        }> = { reading: undefined, observedAtMs: undefined, failure: undefined, refused: false };
        return () => {
            const observation = active && binding ? scopedMachineProcessesStore.getSessionSummary(key, input.sessionId) : undefined;
            const state = binding ? scopedMachineProcessesStore.getState(key) : EMPTY_SCOPED_MACHINE_PROCESSES_STATE;
            const { failure } = state;
            const refused = state.accessRefused === true;
            const reading = observation?.reading;
            const held = connectionHeld || Boolean(failure);
            const observedAtMs = held ? observation?.observedAtMs : undefined;
            const sameReading = reading === value.reading || (!held && reading?.state === 'live' && value.reading?.state === 'live'
                && sameLiveTotal?.(value.reading.total, reading.total));
            if (!sameReading || observedAtMs !== value.observedAtMs || failure !== value.failure || refused !== value.refused) {
                value = { reading, observedAtMs, failure, refused };
            }
            return value;
        };
    }, [active, binding, connectionHeld, input.sessionId, key, sameLiveTotal]);
    const value = React.useSyncExternalStore(subscribe, snapshot, snapshot);
    const held = React.useRef({ key, reading: value.reading, observedAtMs: value.observedAtMs });
    const refused = value.refused || withdrawn || target.credentialResolution === 'signed_out'
        || target.credentialResolution === 'bound' && !target.accountMatches;
    const sameTarget = held.current.key === key;
    const reading = refused ? undefined
        : binding && connectionHeld && sameTarget ? value.reading ?? held.current.reading : value.reading;
    const isHeld = connectionHeld || Boolean(value.failure);
    let observedAtMs = isHeld && reading?.state === 'live' ? value.observedAtMs : undefined;
    if (isHeld && reading?.state === 'live' && observedAtMs === undefined) {
        // On the transition to offline the active selector is gone, but the entry still has
        // the latest stamp until demand retires. Keep that stamp with the already-held reading.
        const observation = scopedMachineProcessesStore.getSessionSummary(key, input.sessionId);
        if (observation?.reading === reading) observedAtMs = observation.observedAtMs;
        else if (sameTarget && held.current.reading === reading) observedAtMs = held.current.observedAtMs;
    }
    React.useLayoutEffect(() => {
        held.current = { key, reading, observedAtMs };
    }, [key, observedAtMs, reading]);
    const presentedReading: (SessionSummaryReading & { observedAtMs?: number }) | undefined =
        reading?.state === 'live' && observedAtMs !== undefined ? { ...reading, observedAtMs } : reading;
    const availability = readSessionSummaryAvailability({ eligible: active && available, refused, held: isHeld, reading });
    return { reading: presentedReading, failure: value.failure, refused, machineName: target.machineSentenceName,
        offline: target.presenceOffline, held: isHeld, availability,
        binding: binding ? readServerAccountScopeOwnerLifetime(binding) : null };
}

/** A stable viewport host participates in the same union as expanded About. */
export function useMachineSessionSummaryDemand(input: SessionSummaryReadInput): void {
    const { active, available, binding, key } = useSessionSummaryTarget(input);
    React.useLayoutEffect(() => {
        if (!active || !available || !binding) return;
        const release = scopedMachineProcessesStore.subscribe(key);
        const retirement = binding.onRetire(release);
        return () => { retirement.dispose(); release(); };
    }, [active, available, binding, key]);
}
