import * as React from 'react';

import { resolveServerScopedMachine, subscribeServerScopedMachineTargets } from '@/sync/domains/machines/resolveServerScopedMachine';
import { useServerCredentialAccountScopeStates, type ServerCredentialAccountScopeBinding, type ServerCredentialAccountScopeBindingState, type ServerCredentialAccountScopeResolution } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { retryServerCredentialAccountScope } from '@/sync/domains/scope/serverCredentialAccountScope';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { getServerProfilesGeneration, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { storage } from '@/sync/domains/state/storageStore';
import { useMachinePresenceSummary, useMachinePresenceSummaries, type MachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { useHostActivelyViewed } from '@/utils/runtime/useHostActivelyViewed';

export type MachineDaemonReadKey = Readonly<{ machineId: string; serverId: string | null; expectedAccountId: string | null }>;
export type MachineDaemonReadTargetInput = Readonly<{
    machineId: string;
    serverId?: string | null;
    expectedAccountId?: string | null;
    daemonStateVersion?: number | null;
    /** Opt in when the caller uses daemon publications to invalidate its reads. */
    observeDaemonStateVersion?: boolean;
    enabled?: boolean;
    online?: boolean | null;
    /** The exact authenticated request can establish reachability before the roster has answered. */
    readWhilePresenceUnknown?: boolean;
}>;

type MachineDaemonReadIdentity = Readonly<{
    key: MachineDaemonReadKey;
    accountBinding: ServerCredentialAccountScopeBinding | null;
    credentialResolution: ServerCredentialAccountScopeResolution['kind'];
    accountMatches: boolean;
    enabled: boolean;
}>;

/** Recovery owners receive daemon revisions without making the revision a React render input. */
export function useMachineDaemonRevisionObserver(
    key: MachineDaemonReadKey,
    report: (version: number | undefined) => void,
): void {
    const { expectedAccountId, machineId, serverId } = key;
    React.useEffect(() => {
        if (!expectedAccountId || !machineId) return;
        let hasReported = false;
        let lastReported: number | undefined;
        const publish = () => {
            const next = resolveServerScopedMachine(storage.getState(), serverId, machineId)?.daemonStateVersion;
            if (hasReported && next === lastReported) return;
            hasReported = true;
            lastReported = next;
            report(next);
        };
        publish();
        return subscribeServerScopedMachineTargets(storage.getState, [{ serverId, machineId }], publish);
    }, [expectedAccountId, machineId, report, serverId]);
}

/** Mounted and one-shot reads use the same explicit-or-active Home placement. */
export function resolveMachineDaemonReadServerId(serverId: string | null | undefined, activeServerId?: string): string {
    return resolveServerProfileScopeIdForIdentifier(serverId?.trim() || activeServerId || getActiveServerSnapshot().serverId);
}

type IdentityTarget = Readonly<{ machineId: string; serverId: string; expectedAccountId: string | null; enabled: boolean }>;

function readIdentityTarget(input: MachineDaemonReadTargetInput, activeServerId: string): IdentityTarget {
    return { machineId: input.machineId, serverId: resolveMachineDaemonReadServerId(input.serverId, activeServerId),
        expectedAccountId: input.expectedAccountId ?? null, enabled: input.enabled !== false };
}

function projectMachineDaemonReadIdentity(
    input: IdentityTarget,
    state: ServerCredentialAccountScopeBindingState | undefined,
    current: boolean,
): MachineDaemonReadIdentity {
    const binding = state?.binding ?? null;
    const scope = state?.resolution.kind === 'bound' ? state.resolution.scope : null;
    const expectedAccountId = input.expectedAccountId ?? binding?.accountId ?? scope?.accountId ?? null;
    return {
        key: { machineId: input.machineId, serverId: input.serverId || null, expectedAccountId },
        accountBinding: binding, credentialResolution: state?.resolution.kind ?? 'resolving',
        accountMatches: !!scope && scope.accountId === expectedAccountId,
        enabled: current && input.enabled && binding?.accountId === expectedAccountId,
    };
}

/** Resolve the same credential-owned identities for a fleet spanning several Homes. */
export function useMachineDaemonReadIdentities(inputs: readonly MachineDaemonReadTargetInput[]): readonly MachineDaemonReadIdentity[] {
    const activeServerId = getActiveServerSnapshot().serverId;
    const profileGeneration = getServerProfilesGeneration();
    const normalized = React.useMemo(() => {
        void activeServerId;
        void profileGeneration;
        return new WeakMap<MachineDaemonReadTargetInput, Readonly<{ semanticKey: string; target: IdentityTarget }>>();
    }, [activeServerId, profileGeneration]);
    const retainedTargets = React.useRef<{
        byKey: Map<string, IdentityTarget>;
        previousTargets: readonly IdentityTarget[];
    }>({
        byKey: new Map(),
        previousTargets: [],
    });
    const targets = React.useMemo(() => {
        const cache = retainedTargets.current;
        const previousByKey = cache.byKey;
        const nextByKey = new Map<string, IdentityTarget>();
        const nextTargets = inputs.map(input => {
            let entry = normalized.get(input);
            if (entry === undefined) {
                const candidate = readIdentityTarget(input, activeServerId);
                const semanticKey = `${candidate.serverId}\0${candidate.machineId}\0${candidate.expectedAccountId ?? ''}\0${candidate.enabled ? '1' : '0'}`;
                const target = nextByKey.get(semanticKey) ?? previousByKey.get(semanticKey) ?? candidate;
                entry = { semanticKey, target };
                normalized.set(input, entry);
            }
            const target = nextByKey.get(entry.semanticKey) ?? previousByKey.get(entry.semanticKey) ?? entry.target;
            nextByKey.set(entry.semanticKey, target);
            return target;
        });
        cache.byKey = nextByKey;
        const previous = cache.previousTargets;
        if (nextTargets.length === previous.length && nextTargets.every((target, index) => target === previous[index])) {
            return previous;
        }
        cache.previousTargets = nextTargets;
        return nextTargets;
    }, [inputs, activeServerId, normalized]);
    const serverIds = React.useMemo(() => [...new Set(targets.map(input => input.serverId))], [targets]);
    const states = useServerCredentialAccountScopeStates(serverIds);
    const hostViewed = useHostActivelyViewed();
    const presented = useLayoutPresentationActive();
    const viewed = hostViewed && presented;
    const held = React.useRef(new WeakMap<IdentityTarget, Readonly<{
        state: ServerCredentialAccountScopeBindingState | undefined; current: boolean; identity: MachineDaemonReadIdentity;
    }>>());
    const previousProjection = React.useRef<readonly MachineDaemonReadIdentity[]>([]);
    return React.useMemo(() => {
        const currentByBinding = new Map<ServerCredentialAccountScopeBinding, boolean>();
        const projected = targets.map(input => {
            const state = states.get(input.serverId);
            const binding = state?.binding;
            let current = false;
            if (viewed && input.enabled && binding && (input.expectedAccountId === null || binding.accountId === input.expectedAccountId)) {
                current = currentByBinding.get(binding) ?? binding.isCurrent();
                currentByBinding.set(binding, current);
            }
            const previous = held.current.get(input);
            if (previous && previous.state === state && previous.current === current) return previous.identity;
            const identity = projectMachineDaemonReadIdentity(input, state, current);
            held.current.set(input, { state, current, identity });
            return identity;
        });
        const previous = previousProjection.current;
        if (projected.length === previous.length && projected.every((identity, index) => identity === previous[index])) return previous;
        previousProjection.current = projected;
        return projected;
    }, [states, targets, viewed]);
}

export function isMachineDaemonReadUnreachable(reachability: MachinePresenceSummary['reachability']): boolean {
    return reachability === 'unreachable';
}

/**
 * Who a daemon read for one machine is made as, and whether it may run now: the exact Home/Account
 * identity from the existing credential owner (including other Homes), the machine's presence, and
 * whether the app is being looked at. One target for every daemon-backed machine read (storage,
 * guard, processes), so they never disagree about which Account is asking.
 */
export function useMachineDaemonReadTarget(input: MachineDaemonReadTargetInput): Readonly<{
    key: MachineDaemonReadKey;
    enabled: boolean;
    offline: boolean;
    presenceOffline: boolean;
    machineIsKnown: boolean;
    machineName: string | null;
    machineSentenceName: string | null;
    accountBinding: ServerCredentialAccountScopeBinding | null;
    credentialResolution: ServerCredentialAccountScopeResolution['kind'];
    /** Settled identity may retain content during a profile recheck, never across credential mutation. */
    accountMatches: boolean;
    daemonStateVersion: number | null | undefined;
    /** A person's Retry while this target admits no read. A running read is renewed at its own store. */
    retry: () => void;
}> {
    const singleInput = React.useMemo<readonly MachineDaemonReadTargetInput[]>(() => [{
        machineId: input.machineId,
        serverId: input.serverId,
        expectedAccountId: input.expectedAccountId,
        enabled: input.enabled,
    }], [input.enabled, input.expectedAccountId, input.machineId, input.serverId]);
    const identity = useMachineDaemonReadIdentities(singleInput)[0]!;
    const { key, accountBinding: binding } = identity;
    const serverId = key.serverId;
    const presence = useMachinePresenceSummary(serverId, input.machineId);
    const observeDaemonStateVersion = input.observeDaemonStateVersion === true;
    const subscribeVersion = React.useCallback((listener: () => void) => (
        observeDaemonStateVersion
            ? subscribeServerScopedMachineTargets(storage.getState, [{ serverId, machineId: input.machineId }], listener)
            : () => {}
    ), [input.machineId, observeDaemonStateVersion, serverId]);
    const readVersion = React.useCallback(() => (
        observeDaemonStateVersion
            ? resolveServerScopedMachine(storage.getState(), serverId, input.machineId)?.daemonStateVersion
            : undefined
    ), [input.machineId, observeDaemonStateVersion, serverId]);
    const reportedVersion = React.useSyncExternalStore(subscribeVersion, readVersion, readVersion);
    // A failed request stops every reader until the Machine answers again. A person's Retry lets this target ask once more:
    // the answer restores the Machine for all of them, and another failure leaves its cause on the read that asked.
    const unreachable = isMachineDaemonReadUnreachable(presence.reachability);
    const unanswered = unreachable && presence.presenceOnline !== false;
    const [asked, setAsked] = React.useState<MachineDaemonReadKey | null>(null);
    React.useEffect(() => { if (!unanswered) setAsked(null); }, [unanswered]);
    const asking = unanswered && asked === key;
    const { credentialResolution } = identity;
    const retry = React.useCallback(() => {
        if (credentialResolution === 'unavailable') { if (serverId) retryServerCredentialAccountScope(serverId); }
        else if (unanswered) setAsked(key);
    }, [credentialResolution, key, serverId, unanswered]);
    const offline = unreachable && !asking;
    const canRead = asking || presence.reachability === 'reachable' || (!offline && input.readWhilePresenceUnknown === true);
    const enabled = identity.enabled && input.online !== false && input.online !== null && canRead;
    return { key, enabled, machineIsKnown: presence.machineIsKnown === true, machineName: presence.name,
        machineSentenceName: presence.sentenceName ?? null,
        offline, presenceOffline: presence.presenceOnline === false, accountBinding: binding,
        credentialResolution, accountMatches: identity.accountMatches,
        daemonStateVersion: input.daemonStateVersion ?? reportedVersion, retry };
}

export type MachineDaemonReadTargetEntry = Readonly<{ key: MachineDaemonReadKey; enabled: boolean; offline: boolean }>;

/**
 * The same read target for several machines of one Home (an all-machines widget): one credential identity,
 * each machine's own presence. A daemon read stays per machine; this only names the targets together.
 */
export function useMachineDaemonReadTargets(input: Readonly<{ serverId?: string | null; machineIds: readonly string[]; enabled?: boolean }>): readonly MachineDaemonReadTargetEntry[] {
    const identities = useMachineDaemonReadIdentities(input.machineIds.map(machineId => ({ ...input, machineId })));
    const presence = useMachinePresenceSummaries(input.serverId, input.machineIds);
    const presenceKey = JSON.stringify(presence.map(machine => machine.reachability));
    return React.useMemo(() => {
        const reachability = JSON.parse(presenceKey) as Array<typeof presence[number]['reachability']>;
        return identities.map((identity, index) => ({
            key: identity.key,
            enabled: identity.enabled && reachability[index] === 'reachable',
            offline: reachability[index] === 'unreachable',
        }));
    }, [identities, presenceKey]);
}
