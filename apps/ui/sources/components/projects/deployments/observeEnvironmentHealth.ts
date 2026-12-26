import { deploymentHealthServiceCauseV1, projectDeploymentHealthFactsV1, type DeploymentReadTransportV1,
    type DeploymentEnvironmentHealthFeedV1, type DeploymentEnvironmentHealthMemberV1, type DeploymentHealthObservationV1,
    type DeploymentHealthServicesObservationV1, type DeploymentSavedCheckObservationV1,
    type DeploymentReadScopeV1, type DeploymentReadOptionsV1, type DeploymentReadResultV1 } from '@happier-dev/deployments';
import type { DeploymentEnvironmentHeaderV1, DeploymentTargetLinkHeaderV1 } from '@happier-dev/deployments/contracts/v1';
import { DeploymentHealthCurrentResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { MachineServicesListResultV1Schema } from '@happier-dev/protocol/actions/specs/machine/services';
import { createHealthCheckSourceInstanceIdV1 } from '@happier-dev/protocol/deployments/healthCheckSubjectV1';
import { isRecord } from '@happier-dev/protocol/common/records';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { readServerAccountScopeOwnerLifetime, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { resolveMachinePresence } from '@/sync/domains/machines/reachability/machinePresence';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { readRegisteredStorageState, subscribeRegisteredStorageMachineUpdates } from '@/sync/domains/state/storageStateReaderBridge';
import { retainDeep } from '@/sync/domains/state/structuralSharing';
import { createMachineServiceResourceBinding } from '@/components/machines/resources/useMachineServiceResource';
import { machineServicesListProjection } from '@/components/machines/services/machineServicesListProjection';
import { observeDeploymentSavedChecks, type DeploymentSavedCheckSnapshot } from './observeDeploymentSavedChecks';
import { createDeploymentActions } from './deploymentActions';

type CurrentEdge = ReturnType<typeof DeploymentHealthCurrentResultV1Schema.parse>;
type MachineServicesList = ReturnType<typeof MachineServicesListResultV1Schema.parse>
    & Readonly<{ firstInventoryCount: number | null }>;
type EnvironmentHealthObservation = DeploymentHealthObservationV1 | DeploymentHealthServicesObservationV1;
const currentEdgeProjection = Object.freeze({
    decode(content: Readonly<{ bytes: Uint8Array }>, previous: CurrentEdge | undefined): CurrentEdge {
        const next = DeploymentHealthCurrentResultV1Schema.parse(JSON.parse(new TextDecoder().decode(content.bytes)));
        return previous && sameStrictJsonValue(previous, next) ? previous : next;
    },
});

type EdgeHealthBorrower = Readonly<{ domainIds?: readonly string[]; listener: () => void }>;
const edgeHealthOwners = new WeakMap<ServerAccountScopeLifetime, Map<string, ReturnType<typeof createSharedEdgeHealthOwner>>>();

/** One deployments.health.edge binding per (Account, controller Machine, Environment, runtime link). */
function createSharedEdgeHealthOwner(lifetime: ServerAccountScopeLifetime,
    target: Readonly<{ machineId: string; environmentId: string; targetLinkId: string }>) {
    const borrowers = new Set<EdgeHealthBorrower>();
    let binding: ReturnType<typeof createMachineServiceResourceBinding<CurrentEdge>> | null = null;
    let stop: (() => void) | undefined;
    let domainIdsKey: string | null = null;

    function notify() { for (const borrower of borrowers) borrower.listener(); }
    function syncBinding() {
        if (borrowers.size === 0) {
            stop?.();
            stop = undefined;
            binding = null;
            domainIdsKey = null;
            return;
        }
        const ids = new Set<string>();
        for (const borrower of borrowers) {
            if (borrower.domainIds) for (const id of borrower.domainIds) ids.add(id);
        }
        const domainIds = ids.size > 0 ? [...ids].sort() : undefined;
        const nextKey = JSON.stringify(domainIds ?? null);
        if (binding && domainIdsKey === nextKey) return;
        stop?.();
        domainIdsKey = nextKey;
        binding = createMachineServiceResourceBinding({ accountLifetime: lifetime, reference: {
            hostRead: 'deployments.health.edge', input: { serverId: lifetime.scope.serverId,
                machineId: target.machineId, environmentId: target.environmentId, targetLinkId: target.targetLinkId,
                ...(domainIds ? { domainIds } : {}) },
        }, projection: currentEdgeProjection });
        stop = binding.selection.subscribe(notify, true);
    }

    return {
        getSnapshot: () => binding?.selection.getSnapshot(),
        subscribe(borrower: EdgeHealthBorrower) {
            borrowers.add(borrower);
            syncBinding();
        },
        unsubscribe(borrower: EdgeHealthBorrower) {
            borrowers.delete(borrower);
            syncBinding();
            return borrowers.size === 0;
        },
    };
}

function acquireSharedEdgeHealth(lifetime: ServerAccountScopeLifetime,
    target: Readonly<{ machineId: string; environmentId: string; targetLinkId: string }>) {
    const accountLifetime = readServerAccountScopeOwnerLifetime(lifetime);
    let active = edgeHealthOwners.get(accountLifetime);
    if (!active) {
        active = new Map();
        edgeHealthOwners.set(accountLifetime, active);
    }
    const key = JSON.stringify([target.machineId, target.environmentId, target.targetLinkId]);
    const owner = active.get(key) ?? createSharedEdgeHealthOwner(accountLifetime, target);
    active.set(key, owner);
    const map = active;
    return {
        getSnapshot: owner.getSnapshot,
        subscribe(borrower: EdgeHealthBorrower) {
            let closed = false;
            owner.subscribe(borrower);
            return () => {
                if (closed) return;
                closed = true;
                if (owner.unsubscribe(borrower) && map.get(key) === owner) map.delete(key);
            };
        },
    };
}

/** Domain metadata remains usable while this separate demanded controller read is pending. */
export function domainHealthObserver(lifetime: ServerAccountScopeLifetime,
    readMetadata: (scope: DeploymentReadScopeV1, environmentId: string, options: DeploymentReadOptionsV1) => Promise<DeploymentReadResultV1<Readonly<{
        environment: DeploymentEnvironmentHeaderV1; targetLinks: readonly DeploymentTargetLinkHeaderV1[];
    }>>>): NonNullable<DeploymentReadTransportV1['observeDomainHealth']> {
    return (scope, environmentId, initialItems, publish, options) => {
        if (options.signal.aborted || initialItems.length === 0) return () => {};
        let items = initialItems;
        let closed = false;
        const subscriptions: (() => void)[] = [];
        const unavailable = (reason: string) => {
            if (closed) return;
            const next = retainDeep(items, items.map(item => ({ ...item, healthUnavailableReason: reason })));
            if (next === items) return;
            items = next;
            publish(items);
        };
        const close = () => {
            if (closed) return;
            closed = true;
            options.signal.removeEventListener('abort', close);
            for (const unsubscribe of subscriptions) unsubscribe();
        };
        options.signal.addEventListener('abort', close, { once: true });
        const attach = (result: DeploymentReadResultV1<Readonly<{
            environment: DeploymentEnvironmentHeaderV1;
            runtimeTargetLink: DeploymentTargetLinkHeaderV1 | null;
        }>>) => {
            if (closed) return;
            if (!result.ok) { unavailable(result.failure.code); return; }
            const { environment, runtimeTargetLink: link } = result.value;
            if (!environment.controllerMachineId) { unavailable('machine_unavailable'); return; }
            const itemsByTargetLink = new Map<string, typeof items[number][]>();
            for (const item of items) {
                const list = itemsByTargetLink.get(item.domain.targetLinkId);
                if (list) list.push(item);
                else itemsByTargetLink.set(item.domain.targetLinkId, [item]);
            }
            for (const [targetLinkId, selected] of itemsByTargetLink) {
                const domainIds = selected.map(item => item.domain.id);
                const domainIdSet = new Set(domainIds);
                if (!link || link.targetKind !== 'ownServer' || environment.runtimeTargetLinkId !== targetLinkId || link.id !== targetLinkId) {
                    const next = retainDeep(items, items.map(item => domainIdSet.has(item.domain.id)
                        ? { ...item, health: undefined, healthUnavailableReason: 'coverage_unavailable' } : item));
                    if (next !== items) {
                        items = next;
                        publish(items);
                    }
                    continue;
                }
                const owner = acquireSharedEdgeHealth(lifetime, {
                    machineId: environment.controllerMachineId, environmentId, targetLinkId,
                });
                const update = () => {
                    if (closed) return;
                    const snapshot = owner.getSnapshot();
                    if (!snapshot) return;
                    const value = snapshot.value;
                    const reason = snapshot.error?.code ?? (value && !value.ok ? value.error : null);
                    if (!reason && !value) return;
                    const valid = value?.ok && value.environmentId === environmentId && value.targetLinkId === targetLinkId;
                    const refusals = valid ? new Map(value.domainHealthRefusals?.map(refusal => [refusal.domainId, refusal.reason])) : null;
                    let healthByDomainKey: Map<string, NonNullable<Extract<CurrentEdge, { ok: true }>['domainHealth']>[number]> | null = null;
                    if (valid && value.domainHealth && !reason) {
                        healthByDomainKey = new Map();
                        for (const entry of value.domainHealth) {
                            const key = `${entry.domainId}\0${entry.domainRevision}`;
                            if (!healthByDomainKey.has(key)) healthByDomainKey.set(key, entry);
                        }
                    }
                    const next = retainDeep(items, items.map(item => {
                        if (!domainIdSet.has(item.domain.id)) return item;
                        if (reason) return { ...item, healthUnavailableReason: reason };
                        const row = healthByDomainKey?.get(`${item.domain.id}\0${item.domain.revision}`);
                        return { ...item, health: row?.facts,
                            healthUnavailableReason: row ? row.facts.unavailableReason ?? undefined
                                : refusals?.get(item.domain.id) ?? 'coverage_unavailable' };
                    }));
                    if (next === items) return;
                    items = next;
                    publish(items);
                };
                subscriptions.push(owner.subscribe({ domainIds, listener: update }));
                update();
            }
        };
        if (options.environmentDetail) {
            attach({ ok: true, value: options.environmentDetail });
        } else {
            void readMetadata(scope, environmentId, options).then(result => result.ok ? { ok: true as const, value: {
                environment: result.value.environment,
                runtimeTargetLink: result.value.targetLinks.find(link => link.id === result.value.environment.runtimeTargetLinkId) ?? null,
            } } : result).then(attach).catch(error => {
                unavailable(isRecord(error) && typeof error.code === 'string' ? error.code : 'deployment_read_failed');
            });
        }
        if (options.signal.aborted) close();
        return close;
    };
}

type EnvironmentHealthTarget = Readonly<{
    environment: DeploymentEnvironmentHeaderV1;
    runtimeTargetLink?: DeploymentTargetLinkHeaderV1 | null;
}>;
type HealthPublisher = Parameters<NonNullable<DeploymentReadTransportV1['observeEnvironmentHealth']>>[2];
type HealthBorrower = Readonly<{ collection: boolean; publish: HealthPublisher }>;
const healthObservations = new WeakMap<ServerAccountScopeLifetime, Map<string, ReturnType<typeof createEnvironmentHealthObservation>>>();

type NativeServiceRows = Extract<MachineServicesList, { kind: 'snapshot' }>['services'];
const NO_NATIVE_ROWS: NativeServiceRows = [];
const machineWatches = new WeakMap<ServerAccountScopeLifetime, Map<string, ReturnType<typeof createMachineHealthWatch>>>();

function createMachineHealthWatch(lifetime: ServerAccountScopeLifetime, machineId: string, environmentId?: string) {
    const { selection } = createMachineServiceResourceBinding({ accountLifetime: lifetime, reference: {
        hostRead: 'machines.services.list', input: { serverId: lifetime.scope.serverId, machineId,
            ...(environmentId === undefined ? {} : { environmentId }) },
    }, projection: machineServicesListProjection });
    const listeners = new Map<() => void, string>();
    let stop: (() => void) | undefined;
    let stopPresence: (() => void) | null = null;
    let presence: ReturnType<typeof resolveMachinePresence> = environmentId === undefined ? 'unknown' : 'online';
    let indexedRows: NativeServiceRows | undefined;
    let byEnvironment = new Map<string, NativeServiceRows[number][]>();
    let lastReadAtMs: number | undefined;
    let lastMachineMeta: Readonly<{
        presence: ReturnType<typeof resolveMachinePresence>;
        kind: MachineServicesList['kind'] | undefined;
        reason: string | undefined;
        freshness: string;
        settled: boolean;
        watching: boolean;
        errorCode: string | undefined;
        errorRetryable: boolean | undefined;
    }> | undefined;

    function syncRows(rows: NativeServiceRows) {
        if (rows === indexedRows) return byEnvironment;
        const previous = byEnvironment;
        indexedRows = rows;
        const grouped = new Map<string, NativeServiceRows[number][]>();
        for (const row of rows) {
            if (!row.environmentId) continue;
            const group = grouped.get(row.environmentId);
            if (group) group.push(row);
            else grouped.set(row.environmentId, [row]);
        }
        const next = new Map<string, NativeServiceRows[number][]>();
        for (const [envId, group] of grouped) {
            next.set(envId, retainDeep(previous.get(envId), group));
        }
        byEnvironment = next;
        return previous;
    }

    function notify() {
        const snapshot = selection.getSnapshot();
        const settled = environmentId !== undefined && snapshot.freshness === 'fresh' && snapshot.pending === 'idle';
        // The Resource announces each settled read, even when the admitted bytes match the previous read.
        if (settled && snapshot.value?.kind === 'snapshot' && !lastMachineMeta?.settled) lastReadAtMs = Date.now();
        const rows = presence === 'online' && snapshot.value?.kind === 'snapshot' ? snapshot.value.services : NO_NATIVE_ROWS;
        const previousByEnv = syncRows(rows);
        const nextMeta = retainDeep(lastMachineMeta, {
            presence,
            kind: snapshot.value?.kind,
            reason: snapshot.value?.kind === 'unavailable' ? snapshot.value.reason : undefined,
            freshness: snapshot.freshness,
            settled,
            watching: environmentId !== undefined && snapshot.subscription === 'live',
            errorCode: snapshot.error?.code,
            errorRetryable: snapshot.error?.retryable,
        });
        const metaChanged = nextMeta !== lastMachineMeta;
        lastMachineMeta = nextMeta;
        for (const [listener, targetEnvId] of listeners) {
            if (metaChanged || (byEnvironment.get(targetEnvId) ?? NO_NATIVE_ROWS) !== (previousByEnv.get(targetEnvId) ?? NO_NATIVE_ROWS)) {
                listener();
            }
        }
    }
    function reconcilePresence() {
        const state = readRegisteredStorageState();
        const machine = state && resolveServerScopedMachine(state, lifetime.scope.serverId, machineId);
        const next = lifetime.isCurrent() && machine ? resolveMachinePresence(machine) : 'unknown';
        if (next === presence) return;
        presence = next;
        if (next === 'online') stop = selection.subscribe(notify, true);
        else { stop?.(); stop = undefined; }
        notify();
    }

    return {
        read(id: string) {
            const snapshot = selection.getSnapshot();
            const rows = presence === 'online' && snapshot.value?.kind === 'snapshot' ? snapshot.value.services : NO_NATIVE_ROWS;
            syncRows(rows);
            return { snapshot, rows: byEnvironment.get(id) ?? NO_NATIVE_ROWS, presence,
                finiteReadAtMs: snapshot.value?.kind === 'snapshot' && snapshot.subscription !== 'live' ? lastReadAtMs : undefined };
        },
        refreshFiniteRead() {
            const snapshot = selection.getSnapshot();
            if (lastReadAtMs !== undefined && lastMachineMeta?.settled && !lastMachineMeta.watching
                && snapshot.value?.kind === 'snapshot') {
                void selection.refresh();
            }
        },
        subscribe(targetEnvironmentId: string, listener: () => void) {
            listeners.set(listener, targetEnvironmentId);
            if (listeners.size > 1) return;
            if (environmentId !== undefined) stop = selection.subscribe(notify, true);
            else {
                stopPresence = subscribeRegisteredStorageMachineUpdates((serverId, changedIds) => {
                    if (changedIds.includes(machineId)
                        && areServerProfileIdentifiersEquivalent(serverId, lifetime.scope.serverId)) reconcilePresence();
                });
                reconcilePresence();
            }
        },
        unsubscribe(listener: () => void) {
            listeners.delete(listener);
            if (listeners.size > 0) return false;
            stop?.();
            stop = undefined;
            stopPresence?.();
            stopPresence = null;
            return true;
        },
    };
}

/** The collection attaches once per Machine; only selected detail demands an Environment-scoped read. */
function nativeHealthWatch(lifetime: ServerAccountScopeLifetime, machineId: string, environmentId?: string) {
    if (environmentId !== undefined) return createMachineHealthWatch(lifetime, machineId, environmentId);
    let machines = machineWatches.get(lifetime);
    if (!machines) {
        machines = new Map();
        machineWatches.set(lifetime, machines);
    }
    const active = machines;
    const watch = active.get(machineId) ?? createMachineHealthWatch(lifetime, machineId);
    active.set(machineId, watch);
    return {
        ...watch,
        unsubscribe(listener: () => void) {
            if (watch.unsubscribe(listener)) active.delete(machineId);
        },
    };
}

function createEnvironmentHealthObservation(lifetime: ServerAccountScopeLifetime, environment: DeploymentEnvironmentHeaderV1,
    link: DeploymentTargetLinkHeaderV1 | null, activeMembers: readonly DeploymentTargetLinkHeaderV1['members'][number][]) {
    const needsEdge = link?.targetKind === 'ownServer' && environment.ingress?.kind === 'edgeCaddy';
    const edge = link && needsEdge && environment.controllerMachineId
        ? acquireSharedEdgeHealth(lifetime, { machineId: environment.controllerMachineId,
            environmentId: environment.id, targetLinkId: link.id }) : null;
    const borrowers = new Set<HealthBorrower>();
    let nativeEnvironmentId: string | undefined;
    let bindings: { member: typeof activeMembers[number]; owner: ReturnType<typeof nativeHealthWatch> }[] = [];
    let stopEdge: (() => void) | undefined;
    let savedCheckWatch: ReturnType<typeof observeDeploymentSavedChecks> | undefined;
    let savedChecks: DeploymentSavedCheckSnapshot | undefined;
    let sharedWatch: ReturnType<typeof observeDeploymentSavedChecks> | undefined;
    let sharedChecks: DeploymentSavedCheckSnapshot['shared'];
    let publishedSavedChecks: DeploymentSavedCheckSnapshot | undefined;
    let publishedSharedChecks: DeploymentSavedCheckSnapshot['shared'];
    let nativeObservations: readonly EnvironmentHealthObservation[] = [];
    let platformRead: AbortController | undefined;
    let platformDown = false;
    let feed: DeploymentEnvironmentHealthFeedV1 | undefined;
    let facts: ReturnType<typeof projectDeploymentHealthFactsV1> | undefined;

    function update() {
        if (borrowers.size === 0) return;
        const observations: EnvironmentHealthObservation[] = [];
        const members = bindings.map(({ member, owner }): DeploymentEnvironmentHealthMemberV1 => {
            const { snapshot, rows, presence, finiteReadAtMs } = owner.read(environment.id);
            const value = snapshot.value;
            // A fresh finite read can settle while the Resource still reports its separate watch refusal.
            const currentSnapshot = value?.kind === 'snapshot' && snapshot.freshness === 'fresh';
            // A currently reachable Machine may have replaced the installation the Environment names.
            const matchingRows = rows.flatMap(row => row.deployment?.installationId === member.installationId
                ? [{ row, composeService: row.deployment.service.composeService }] : []);
            const failure = presence !== 'online' ? { code: 'machine_unavailable', retryable: false }
                : !currentSnapshot && snapshot.error ? { code: snapshot.error.code ?? 'deployment_read_failed', retryable: snapshot.error.retryable ?? false }
                : value?.kind === 'unavailable' ? { code: value.reason, retryable: false }
                : matchingRows.length !== rows.length ? { code: 'target_mismatch', retryable: false } : undefined;
            const status = failure ? 'unavailable' : value?.kind === 'snapshot' ? 'ready' : 'loading';
            const current = status === 'ready' && currentSnapshot;
            const services = matchingRows.map(({ row, composeService }) => {
                const health = row.health;
                const cause = current && health
                    ? deploymentHealthServiceCauseV1(member.machineId, { ...health, serviceId: row.serviceId, name: row.name })
                    : undefined;
                return { serviceId: row.serviceId, composeService, ...(cause ? { cause } : {}), name: row.name,
                    state: health?.status ?? 'unknown', observedAt: health?.observedAtMs ?? null,
                    reason: health?.reason ?? (health ? null : 'coverage_unavailable'),
                    ...(health?.expectedDown ? { expectedDown: health.expectedDown } : {}),
                };
            });
            if (link && current) {
                observations.push({ environmentId: environment.id, targetLinkId: link.id, targetLinkRevision: link.revision,
                    machineId: member.machineId, installationId: member.installationId, role: 'runtime',
                    source: { kind: 'native' }, observedAtMs: services.reduce(
                        (latest, service) => Math.max(latest, service.observedAt ?? 0), 0),
                    services: services.map(service => ({ serviceId: service.serviceId, ...(service.name ? { name: service.name } : {}),
                        ...(service.observedAt === null ? {} : { observation: { status: service.state, observedAtMs: service.observedAt,
                            ...(service.reason === null ? {} : { reason: service.reason }),
                            ...(service.expectedDown ? { expectedDown: service.expectedDown } : {}),
                        } }),
                    })),
                });
            } else if (link && presence === 'offline') {
                observations.push({ environmentId: environment.id, targetLinkId: link.id, targetLinkRevision: link.revision,
                    machineId: member.machineId, installationId: member.installationId, role: 'runtime',
                    source: { kind: 'presence' }, status: 'unknown', reason: 'machine_offline', observedAtMs: Date.now(),
                });
            }
            return { machineId: member.machineId, installationId: member.installationId, services, status,
                ...(finiteReadAtMs !== undefined && failure?.code !== 'target_mismatch' ? { finiteReadAtMs } : {}),
                ...(failure ? { failure } : {}) };
        });
        // An app on a platform runs on no computer, so there is nothing to read here and nothing that failed to answer.
        const status = members.length === 0 ? (link && link.targetKind !== 'ownServer' ? 'ready' : 'unavailable') : members.every(member => member.status === 'ready') ? 'ready'
            : members.some(member => member.status === 'loading') ? 'loading'
            : members.some(member => member.status === 'ready') ? 'partial' : 'unavailable';
        const currentEdge = edge?.getSnapshot();
        const edgeResult = currentEdge?.freshness === 'fresh' && !currentEdge.error ? currentEdge.value : undefined;
        const edgeReady = edgeResult?.ok === true && edgeResult.observationUnavailableReason === undefined;
        if (edgeReady && edgeResult.observation) observations.push(edgeResult.observation);
        const nextFeed: DeploymentEnvironmentHealthFeedV1 = {
            environmentId: environment.id, members,
            status: !edge ? status : edgeReady ? (members.length === 0 ? 'ready' : status)
                : status === 'ready' ? 'partial' : edgeResult || currentEdge?.error ? 'unavailable' : 'loading',
        };
        const previous = facts;
        // A read still in flight supplies no edge verdict. Keep the prior aggregate on refresh.
        const awaitingEdge = needsEdge && !edgeResult && !currentEdge?.error
            && (!currentEdge?.value || currentEdge.pending !== 'idle');
        const awaitingRuntime = facts !== undefined && status === 'loading'
            && !(edgeReady && edgeResult.observation?.status === 'down');
        const nativeReady = !awaitingEdge && !awaitingRuntime;
        if (nativeReady) nativeObservations = observations;
        if (savedChecks && (platformDown || !savedChecks.pending)
            && (nativeReady || publishedSavedChecks !== savedChecks || publishedSharedChecks !== sharedChecks)) {
            const sourceInstanceId = createHealthCheckSourceInstanceIdV1({ kind: 'environment', environmentId: environment.id });
            const shared = sharedChecks?.kind === 'ready' ? sharedChecks.value : undefined;
            const observations: DeploymentSavedCheckObservationV1[] = [...savedChecks.observations];
            for (const { automationId, triggerId, checkId, name, retained, enabled } of shared?.items ?? []) {
                if (enabled) observations.push({ environmentId: environment.id, sourceInstanceId,
                    automationId, triggerId, checkId, name: name ?? '', status: retained?.result.status ?? 'unknown' });
            }
            // Settled Resource snapshots replace withdrawn evidence. Reuse only the published shapes.
            facts = retainDeep(facts, projectDeploymentHealthFactsV1({
                environment, targetLink: link, observations: nativeObservations, savedChecks: observations,
                savedChecksUnavailable: savedChecks.resultFailure !== undefined || sharedChecks?.kind === 'failed' || (shared?.unavailable.length ?? 0) > 0,
                platformDown,
            }));
            publishedSavedChecks = savedChecks;
            publishedSharedChecks = sharedChecks;
        }
        const previousFeed = feed;
        feed = retainDeep(feed, facts ? { ...nextFeed, leadingCause: facts.leadingCause } : nextFeed);
        for (const borrower of borrowers) {
            if ((!borrower.collection && (previousFeed !== feed || previous !== facts)) || (borrower.collection && previous !== facts)) {
                borrower.publish(feed, facts?.aggregate);
            }
        }
    }

    /** A platform tells nobody when a version stops, so opening the page asks it once. A failed read says nothing. */
    async function readPlatform() {
        const deploymentId = link?.targetKind !== 'ownServer' ? link?.activeDeploymentId : undefined;
        // Parts of one page share the read that is already running.
        if (!link || !deploymentId || platformRead) return;
        const controller = new AbortController();
        platformRead = controller;
        const result = await createDeploymentActions(lifetime, environment.projectSourceId).readObservation({
            environmentId: environment.id, targetLinkId: link.id, deploymentId, live: true,
        }, { signal: controller.signal }).catch(() => null);
        platformRead = undefined;
        if (controller.signal.aborted || !result?.ok || !result.receipt?.liveState) return;
        platformDown = result.receipt.liveState === 'failed';
        update();
    }

    function syncNative() {
        // Keep the detail read scoped to this Environment. List-only borrowers reuse
        // the existing Machine-wide Resource across all covered rows on that Machine.
        const environmentId = [...borrowers].some(borrower => !borrower.collection) ? environment.id : undefined;
        if (bindings.length === activeMembers.length && nativeEnvironmentId === environmentId) return false;
        for (const { owner } of bindings) owner.unsubscribe(update);
        nativeEnvironmentId = environmentId;
        bindings = activeMembers.map(member => ({ member, owner: nativeHealthWatch(lifetime, member.machineId, environmentId) }));
        for (const { owner } of bindings) owner.subscribe(environment.id, update);
        return true;
    }

    return {
        refreshFiniteReads() {
            if (nativeEnvironmentId !== undefined) for (const { owner } of bindings) owner.refreshFiniteRead();
        },
        subscribe(borrower: HealthBorrower) {
            const first = borrowers.size === 0;
            borrowers.add(borrower);
            if (feed && (!borrower.collection || facts?.aggregate)) borrower.publish(feed, facts?.aggregate);
            const nativeChanged = syncNative();
            if (first) {
                stopEdge = edge?.subscribe({ listener: update });
                sharedWatch = observeDeploymentSavedChecks(lifetime, environment.id, ({ shared }) => {
                    sharedChecks = shared;
                    update();
                }, { definitions: false, shared: 'observe' });
                savedCheckWatch = observeDeploymentSavedChecks(lifetime, environment.id, next => { savedChecks = next; update(); });
            } else if (nativeChanged) update();
            if (!borrower.collection) void readPlatform();
        },
        unsubscribe(borrower: HealthBorrower) {
            borrowers.delete(borrower);
            if (borrowers.size > 0) {
                if (syncNative()) update();
                return false;
            }
            stopEdge?.();
            platformRead?.abort();
            savedCheckWatch?.dispose();
            sharedWatch?.dispose();
            for (const { owner } of bindings) owner.unsubscribe(update);
            return true;
        },
    };
}

export function environmentHealthObservationKey({ environment, runtimeTargetLink: link }: EnvironmentHealthTarget,
    activeMembers = link?.targetKind === 'ownServer' ? link.members.filter(member => member.state === 'active') : []) {
    return JSON.stringify([environment.id, environment.protection, link?.id,
        link && environment.ingress?.kind === 'edgeCaddy'
            ? [environment.controllerMachineId, environment.ingress.edgeMachineId, link.revision] : null,
        activeMembers.map(member => JSON.stringify([member.machineId, member.installationId])).sort(),
        link && link.targetKind !== 'ownServer' ? link.activeDeploymentId : null]);
}

export function refreshRetainedEnvironmentChecks(lifetime: ServerAccountScopeLifetime, key: string) {
    healthObservations.get(readServerAccountScopeOwnerLifetime(lifetime))?.get(key)?.refreshFiniteReads();
}

/** List and detail borrow the same current aggregate for an admitted Environment and runtime basis. */
function subscribeEnvironmentHealth(lifetime: ServerAccountScopeLifetime, target: EnvironmentHealthTarget, borrower: HealthBorrower) {
    const { environment, runtimeTargetLink: link } = target;
    if (!link && environment.runtimeTargetLinkId) {
        // A reader without the named runtime link (a Machine link grant) has no runtime basis to observe here.
        borrower.publish({ environmentId: environment.id, status: 'unavailable', members: [] });
        return () => {};
    }
    const activeMembers = link?.targetKind === 'ownServer' ? link.members.filter(member => member.state === 'active') : [];
    const key = environmentHealthObservationKey(target, activeMembers);
    const accountLifetime = readServerAccountScopeOwnerLifetime(lifetime);
    let observations = healthObservations.get(accountLifetime);
    if (!observations) {
        observations = new Map();
        healthObservations.set(accountLifetime, observations);
    }
    const active = observations;
    let observation = active.get(key);
    if (!observation) {
        observation = createEnvironmentHealthObservation(accountLifetime, environment, link ?? null, activeMembers);
        active.set(key, observation);
    }
    const shared = observation;
    shared.subscribe(borrower);
    return () => { if (shared.unsubscribe(borrower)) active.delete(key); };
}

function observeWhileDemanded(signal: AbortSignal, subscribe: () => () => void): () => void {
    if (signal.aborted) return () => {};
    const stop = subscribe();
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        signal.removeEventListener('abort', close);
        stop();
    };
    if (signal.aborted) close(); else signal.addEventListener('abort', close, { once: true });
    return close;
}

export function environmentHealthObserver(lifetime: ServerAccountScopeLifetime): NonNullable<DeploymentReadTransportV1['observeEnvironmentHealth']> {
    return (_scope, detail, publish, { signal }) => observeWhileDemanded(signal,
        () => subscribeEnvironmentHealth(lifetime, detail, { collection: false, publish }));
}

export function environmentCollectionHealthObserver(lifetime: ServerAccountScopeLifetime): NonNullable<DeploymentReadTransportV1['observeEnvironmentCollectionHealth']> {
    return (_scope, items, publish, { signal }) => observeWhileDemanded(signal, () => {
        const stops = items.flatMap(item => {
            if (!item.runtimeTargetLink?.activeDeploymentId) {
                publish(item.environment.id);
                return [];
            }
            return [subscribeEnvironmentHealth(lifetime, item, {
                collection: true, publish: (feed, aggregate) => publish(feed.environmentId, aggregate, feed.leadingCause),
            })];
        });
        return () => { for (const stop of stops) stop(); };
    });
}
