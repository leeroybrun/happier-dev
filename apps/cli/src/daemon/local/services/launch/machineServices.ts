import type { MachineManagedServicesSummaryV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import type { EnvironmentServiceRecoveryRow, EnsureEnvironmentServices, EnvironmentServiceRecoveryScope } from '@/plugins/runtime/invocation/services/environmentServiceRecovery';
import type { MachineServiceUsageV1 } from '@happier-dev/protocol/machines/vitals/machineVitalsHistoryV1';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/actionExecutor';
import { ActionExecuteFailureSchema, projectActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { logger } from '@/ui/logger';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { createHash } from 'node:crypto';
import type { ManagedServiceNativeInstanceV1, ManagedServiceNativeObservationV1 } from '@happier-dev/plugin-sdk/managed-services';
import { MACHINE_SERVICE_ACTION_INPUT_SCHEMAS, MACHINE_SERVICE_ACTION_OUTPUT_SCHEMAS, MachineServiceDiscoveryCandidateV1Schema, MachineServiceAccountingV1Schema, type MachineServiceRowV1, type MachineServiceActionOutput, type MachineServiceDiscoveryCandidateV1, type MachineServicesDiscoveryResultV1, type MachineServiceAccountingV1, type MachineServicesListInputV1, type MachineServicesListResultV1 } from '@happier-dev/protocol/actions/specs/machine/services';
import { MachineServiceWatchV1Schema, MachineServiceWatchesFieldV1, getMachineServiceWatchesV1, readMachineServiceWatchesV1, mutateMachineServiceWatchesV1, machineServiceNativeIdentityKeyV1, type MachineServiceWatchV1, type MachineServiceWatchesV1 } from '@happier-dev/protocol/machines/machineServiceWatchesV1';
import type { MachineMetadataFieldPortV1, MachineMetadataFieldReadV1 } from '@happier-dev/protocol/machines/machineMetadataFieldV1';
import type { PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import type { ProjectManagedServiceHandle } from '@/plugins/runtime/invocation/services/managedServicesOwner';
import type { ProjectNativeAccountingResult } from '@/plugins/runtime/invocation/services/managedProcessSupervisor';
import type { MachineManagedServiceHandle } from '@/plugins/runtime/invocation/services/machineManagedServices';
import type { ResolvedExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { tryAcquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import { preserveUnconfirmedNativeProcess } from '@/plugins/runtime/lifecycle/contributions/targetProjectNativeAdapters';
import { isServerProfileHomeIdentity, resolveServerProfileHomeIdentityId, selectServerProfileHomeIdentityMatches } from '@/server/serverProfiles';
import { createMachineServiceRowProjection, projectMachineServiceName } from './machineServiceRowProjection';
import { createMachineServicePreflightMatcher, projectMachineServicePreflightRow, readMachineServicePreflightNativeMatches } from './machineServicePreflightSelection';
import { isMachineServiceCustodian, selectVisibleMachineProjectServices, type MachineServiceDisclosureRequest } from './machineServiceDisclosure';
import { machineServiceAdmissionFailure } from './machineServiceFailure';
import { watchMachineServices } from './machineServiceWatch';

type Invocation = Parameters<NonNullable<ActionExecutorDeps['machineServiceAction']>>[0] & MachineServiceDisclosureRequest;
type ServiceHandle = ProjectManagedServiceHandle | MachineManagedServiceHandle
    | import('@/plugins/runtime/invocation/services/infrastructureManagedServices').InfrastructureManagedServiceHandle;
type ServiceSelection = Pick<MachineServicesListInputV1, 'environmentId' | 'composeService' | 'preflight'>;
type WatchDiscovery = Readonly<{ registry: ResolvedExecutablePluginRuntimeRegistry; observations: ReadonlyMap<string, ManagedServiceNativeObservationV1> }>;
function matchesServiceSelection(handle: Pick<ServiceHandle, 'kind'> & { environmentId?: string; composeService?: string }, selection: ServiceSelection): boolean {
    return !selection.environmentId || handle.kind === 'environment' && handle.environmentId === selection.environmentId
        && (!selection.composeService || handle.composeService === selection.composeService);
}
const unavailable = (reason: 'admission_unavailable' | 'unavailable' | 'unsupported' | 'denied' | 'cancelled' = 'admission_unavailable') => (
    { kind: 'unavailable' as const, reason }
);
function revision(value: MachineServiceWatchV1 | MachineServiceWatchesV1 | readonly unknown[]): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function sameWatch(left: MachineServiceWatchV1, right: MachineServiceWatchV1): boolean {
    return MachineServiceWatchesFieldV1.equal({ v: 1, watches: [left] }, { v: 1, watches: [right] });
}
/** Projects and adopts through the incumbent registry/capture/supervisor owners.
 * Persisted intent is the only local state source; native observations remain on their handles. */
export function createMachineServicesRuntime(input: Readonly<{
    target: Readonly<{ serverId: string; machineId: string }>;
    onSummary?(summary: MachineManagedServicesSummaryV1): void;
    readMetadata(): MachineMetadataFieldReadV1;
    captureMetadataPort(): MachineMetadataFieldPortV1;
    restoreEnvironmentServices?(owner: ResolvedExecutablePluginRuntimeRegistry['projectManagedServices'], signal: AbortSignal,
        observations: Pick<ResolvedExecutablePluginRuntimeRegistry, 'readHealthAlertSource' | 'currentDomainEdgeObservation' | 'readTelemetryCollectorEndpoint'>,
        environmentId?: string): Promise<void | readonly EnvironmentServiceRecoveryRow[]>;
}>): Readonly<{ execute(request: Invocation): Promise<MachineServiceActionOutput | ActionExecuteFailure>; sampleUsage(): Promise<readonly MachineServiceUsageV1[]>; getSummary(): MachineManagedServicesSummaryV1 | undefined; canReadHistory(serviceId: string, request: MachineServiceDisclosureRequest): Promise<boolean>; reconcile(): Promise<void>; ensureEnvironmentServices: EnsureEnvironmentServices; dispose(): Promise<void> }> {
    let disposed = false;
    const rows = createMachineServiceRowProjection(revision);
    const lifetime = new AbortController();
    const target = Object.freeze({ ...input.target });
    type Intent = Readonly<{ watches: MachineServiceWatchesV1; byId: ReadonlyMap<string, MachineServiceWatchV1> }>;
    let source: unknown = Symbol('unread');
    let admitted: Intent | null = null;
    let reconciled: Intent | null | undefined;
    let registry: ResolvedExecutablePluginRuntimeRegistry | undefined;
    let reconciliation: Promise<void> | undefined;
    const intentListeners = new Set<(intent: Intent | null, initial: boolean) => void>();
    const adoptedHandles = new Map<string, MachineManagedServiceHandle>();
    let summaryOwner: ResolvedExecutablePluginRuntimeRegistry['projectManagedServices'] | undefined;
    let summarySubscription: { dispose(): void } | undefined;
    let summary: MachineManagedServicesSummaryV1 | undefined;
    function observeSummary(owner: ResolvedExecutablePluginRuntimeRegistry['projectManagedServices']) {
        if (!input.onSummary || summaryOwner === owner) return;
        summarySubscription?.dispose();
        summaryOwner = owner;
        // Shared daemonState summary is visible to non-custodian viewers; keep custodian-only infrastructure rows out of it.
        const handles = () => [...owner.listMachineServices(), ...owner.listProjectServices()].filter(handle => {
            const address = handle.kind === 'workspace' ? handle.workspace : handle;
            return address.machineId === target.machineId
                && (address.serverId === target.serverId || handle.homeServerIdentityId === target.serverId)
                && handle.isCurrent() && !handle.retirementSignal.aborted;
        });
        const publish = () => {
            if (disposed) return;
            let running = 0;
            let failing = 0;
            for (const handle of handles()) {
                const row = owner.machineServiceRows.read(handle);
                // Running describes the process, failing describes its existing health verdict.
                if (row.native ? row.native.phase === 'running' : row.state === 'healthy' || row.state === 'unhealthy') running++;
                if (row.health ? !row.health.expectedDown && (row.health.status === 'down' || row.health.status === 'degraded')
                    : row.state === 'unhealthy') failing++;
            }
            if (summary?.running === running && summary.failing === failing) return;
            summary = { running, failing };
            input.onSummary?.(summary);
        };
        summarySubscription = owner.machineServiceRows.subscribe(target.machineId, handles(), change => {
            if (change.handle.kind === 'infrastructure') return;
            if (change.serverId === target.serverId || change.homeServerIdentityId === target.serverId) publish();
        });
        publish();
    }

    const readIntent = () => {
        const metadata = input.readMetadata();
        if (metadata.status !== 'ready') {
            source = Symbol('unread');
            admitted = null;
            return null;
        }
        if (source === metadata.metadata.serviceWatchesV1) return admitted;
        source = metadata.metadata.serviceWatchesV1;
        const watches = readMachineServiceWatchesV1(metadata.metadata);
        if (watches.status !== 'ready') { admitted = null; return null; }
        const byId = new Map(watches.policy.watches.map(watch => {
            const previous = admitted?.byId.get(watch.watchId);
            return [watch.watchId, previous && sameWatch(previous, watch) ? previous : watch] as const;
        }));
        const retained = [...byId.values()];
        const previous = admitted;
        if (previous && retained.length === previous.watches.watches.length
            && retained.every((watch, index) => watch === previous.watches.watches[index])) return previous;
        admitted = { watches: { v: 1, watches: retained }, byId };
        return admitted;
    };
    const watchCurrent = (watch: MachineServiceWatchV1) => {
        const current = !disposed ? readIntent()?.byId.get(watch.watchId) : undefined;
        return current !== undefined && (current === watch || sameWatch(current, watch));
    };
    const exact = (handle: MachineManagedServiceHandle) => handle.serverId === target.serverId && handle.machineId === target.machineId;
    async function reconcileCurrent(serviceId?: string, discovery?: WatchDiscovery): Promise<void> {
        if (disposed) return;
        const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
        if (!lease) return;
        try {
            let intent = readIntent();
            const owner = lease.registry.projectManagedServices;
            const transferred = (watch: MachineServiceWatchV1) => {
                const incumbent = owner.resolveNativeService(watch, target);
                return incumbent !== null && incumbent.authority !== 'machine' && incumbent.handle !== null;
            };
            if (intent?.watches.watches.some(transferred)) {
                // Native custody wins immediately, even while encrypted metadata
                // cannot yet retire the old intent. Unwatch only detaches.
                const retained = intent.watches.watches.filter(watch => !transferred(watch));
                await owner.retireMachineServices({ ...target, retainWatches: retained });
                for (const [id, handle] of adoptedHandles) if (transferred(handle.watch)) adoptedHandles.delete(id);
                const port = input.captureMetadataPort();
                const current = await getMachineServiceWatchesV1(port);
                if (current.status === 'ready') {
                    const watches = current.policy.watches.filter(watch => !transferred(watch));
                    if (watches.length !== current.policy.watches.length) {
                        await mutateMachineServiceWatchesV1({ expectedMetadataVersion: current.metadataVersion,
                            expectedWatches: current.policy, watches: { v: 1, watches } }, port, { signal: lifetime.signal });
                    }
                }
                intent = readIntent();
            }
            const sameRegistry = registry === lease.registry;
            const changed = !sameRegistry || reconciled !== intent;
            const demanded = serviceId ? intent?.byId.get(serviceId) : undefined;
            if (!changed) {
                const handle = demanded ? adoptedHandles.get(demanded.watchId) : undefined;
                if (!demanded || handle && handle.isCurrent() && !handle.retirementSignal.aborted) return;
                // An explicit exact read can recover a retired observation without
                // activating every other saved, unavailable watch.
                adoptedHandles.delete(demanded.watchId);
            }
            if (!sameRegistry) {
                adoptedHandles.clear();
                for (const handle of owner.listMachineServices()) if (exact(handle)) adoptedHandles.set(handle.watch.watchId, handle);
            }
            const watches = changed ? intent?.watches.watches ?? [] : demanded ? [demanded] : [];
            if (changed) {
                await owner.retireMachineServices({ ...target, retainWatches: watches.filter(watch => {
                    const handle = adoptedHandles.get(watch.watchId);
                    return !handle || handle.isCurrent() && !handle.retirementSignal.aborted;
                }) });
                for (const [id, handle] of adoptedHandles) {
                    if (!intent?.byId.has(id) || !handle.isCurrent() || handle.retirementSignal.aborted) adoptedHandles.delete(id);
                }
            }
            for (const watch of watches) {
                if (changed && sameRegistry && reconciled?.byId.get(watch.watchId) === watch && watch.watchId !== serviceId) continue;
                if (!watchCurrent(watch)) continue;
                const handle = adoptedHandles.get(watch.watchId);
                if (handle && sameWatch(handle.watch, watch) && handle.isCurrent() && !handle.retirementSignal.aborted) continue;
                const incumbent = owner.resolveNativeService(watch, target);
                if (incumbent && incumbent.authority !== 'machine') continue;
                const selected = await lease.registry.resolveProjectNativeAdapter(watch.adapter, 'nativeServiceLifecycle');
                if (selected.kind !== 'ready' || !watchCurrent(watch)) continue;
                const captured = selected.lease.captureNativeServiceLifecycle(watch, { machine: target, signal: lifetime.signal });
                if (captured.kind !== 'ready') continue;
                // The semantic owner takes release custody, including failed/pending establishment.
                try {
                    const initialObservation = discovery?.registry === lease.registry
                        ? discovery.observations.get(machineServiceNativeIdentityKeyV1(watch)) : undefined;
                    const established = await owner.superviseMachine({ ...target, watch, lifecycle: captured.lifecycle, signal: lifetime.signal,
                        ...(initialObservation ? { initialObservation } : {}),
                        isCurrent: () => watchCurrent(watch) && selected.lease.isCurrent(), releaseObservation: captured.release,
                        ...(captured.launchServiceExec ? { launchServiceExec: captured.launchServiceExec } : {}) });
                    adoptedHandles.set(watch.watchId, established);
                } catch (error) {
                    preserveUnconfirmedNativeProcess(error);
                    logger.warnLocalFile('[Machine service] Establishment failed', projectActionFailureCauseV1(error, 'machine_service.establish', { allowUnknownErrorCode: false }));
                    // Saved intent stays visible as unknown; no failed or healthy native fact is invented.
                }
            }
            // Ordinary cold reads establish a baseline here. Exact preflight
            // observers already have one before this first lifecycle reconciliation.
            if (changed) for (const listener of intentListeners) listener(intent, reconciled === undefined);
            reconciled = intent;
            registry = lease.registry;
            observeSummary(owner);
        } finally { await lease.release(); }
    }
    async function reconcile(serviceId?: string, discovery?: WatchDiscovery): Promise<void> {
        if (reconciliation) { await reconciliation; return reconcile(serviceId, discovery); }
        const pending = reconcileCurrent(serviceId, discovery);
        reconciliation = pending;
        try { await pending; }
        finally { if (reconciliation === pending) reconciliation = undefined; }
    }
    function reportObservationCleanupFailure(error: unknown) {
        logger.warnLocalFile('[Machine service] Observation cleanup failed',
            projectActionFailureCauseV1(error, 'machine_service.observation.cleanup', { allowUnknownErrorCode: false }));
    }
    async function projectServices(request: MachineServiceDisclosureRequest, serviceId?: string, selection: ServiceSelection = {}): Promise<Readonly<{
        rows: MachineServiceRowV1[]; handles: ServiceHandle[];
    }>> {
        const { environmentId } = selection;
        const matchesPreflight = createMachineServicePreflightMatcher(selection.preflight);
        // Advisory selection consumes retained observations; it never restores an inventory or establishes saved watches.
        const restorationFailures = selection.preflight ? [] : await readEnvironmentServices(environmentId);
        if (!selection.preflight) {
            if (!environmentId) await reconcile(serviceId);
        }
        const intent = environmentId ? null : readIntent();
        if (!environmentId && !intent) throw machineServiceAdmissionFailure('service.metadata.read');
        const selected = serviceId ? intent?.byId.get(serviceId) : undefined;
        const watches = environmentId ? [] : serviceId ? selected ? [selected] : [] : intent!.watches.watches;
        const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
        if (!lease) {
            if (!selection.preflight && intent?.watches.watches.length) return {
                rows: watches.map(watch => rows.unknown(watch, target.machineId)), handles: [],
            };
            throw machineServiceAdmissionFailure('service.registry');
        }
        try {
            const owner = lease.registry.projectManagedServices;
            const handles: ServiceHandle[] = [];
            await owner.restoreProjectServices();
            const failed = restorationFailures.map(row => ({ kind: 'environment' as const,
                serverId: target.serverId, machineId: target.machineId, environmentId: row.environmentId,
                serviceId: row.serviceId, composeService: row.identity?.kind === 'deployment' ? row.identity.composeService : undefined, isCurrent: () => !disposed, retirementSignal: lifetime.signal, row }));
            const readContainerNames = (handle: ServiceHandle): readonly string[] | undefined =>
                'readNativeContainers' in handle
                    ? handle.readNativeContainers?.()?.flatMap(container => container.containerName ? [container.containerName] : [])
                    : undefined;
            // Unavailable rows spend the same disclosure decision as retained
            // handles. A failed source never grants another Account its identity.
            const visible = await selectVisibleMachineProjectServices(target,
                [...owner.listProjectServices(), ...owner.listInfrastructureServices(), ...failed].filter(handle => matchesServiceSelection(handle, selection)
                    && (!selection.preflight || !('row' in handle) && matchesPreflight(owner.machineServiceRows.read(handle), readContainerNames(handle)))),
                request, { serviceId, environmentId });
            const failedRows: MachineServiceRowV1[] = [];
            for (const candidate of visible) {
                if ('row' in candidate) failedRows.push(candidate.row);
                else handles.push(candidate);
            }
            const projectRow = (handle: ServiceHandle) => {
                const row = owner.machineServiceRows.read(handle);
                return selection.preflight
                    ? projectMachineServicePreflightRow(row, selection.preflight, readContainerNames(handle))
                    : row;
            };
            if (environmentId) {
                return { rows: [...handles.map(projectRow), ...failedRows], handles };
            }
            const current = readIntent();
            if (!current) throw machineServiceAdmissionFailure('service.metadata.read');
            const demanded = serviceId ? current.byId.get(serviceId) : undefined;
            const retainedPreflightHandles = selection.preflight ? new Map(owner.listMachineServices()
                .filter(exact).map(handle => [handle.watch.watchId, handle])) : null;
            const watchEntries: Array<Readonly<{ watch: MachineServiceWatchV1; handle?: ServiceHandle; preflightRow: MachineServiceRowV1 | null }>> = [];
            for (const watch of serviceId ? demanded ? [demanded] : [] : current.watches.watches) {
                const candidate = retainedPreflightHandles ? retainedPreflightHandles.get(watch.watchId)
                    : registry === lease.registry ? adoptedHandles.get(watch.watchId) : undefined;
                const handle = candidate && sameWatch(candidate.watch, watch) && candidate.isCurrent()
                    && !candidate.retirementSignal.aborted ? candidate : undefined;
                const preflightRow = selection.preflight ? (handle ? projectRow(handle) : rows.unknown(watch, target.machineId)) : null;
                if (selection.preflight && !matchesPreflight(preflightRow)) continue;
                const incumbent = owner.resolveNativeService(watch, target);
                if (incumbent && incumbent.authority !== 'machine' && incumbent.handle !== null) continue;
                watchEntries.push({ watch, handle, preflightRow });
            }
            const projectedRows = [...handles.map(projectRow), ...failedRows];
            for (const { watch, handle, preflightRow } of watchEntries) {
                projectedRows.push(preflightRow ?? (handle ? projectRow(handle) : rows.unknown(watch, target.machineId)));
                if (handle) handles.push(handle);
            }
            return { rows: projectedRows, handles };
        } finally { await lease.release(); }
    }
    async function discover(registry: ResolvedExecutablePluginRuntimeRegistry, adapters?: readonly PluginContributionIdentityV1[],
        signal?: AbortSignal, observe?: (instance: ManagedServiceNativeInstanceV1, observation: ManagedServiceNativeObservationV1) => void): Promise<Extract<MachineServicesDiscoveryResultV1, { kind: 'snapshot' }>> {
        // Join the same restored Environment ownership used by list/detail before offering watches.
        await ensureEnvironmentServices();
        const references = adapters ?? registry.contributes.activationTargets.flatMap(target =>
            target.manifest.contributes.projectNativeAdapters.filter(declaration => declaration.roles.includes('nativeServiceLifecycle'))
                .map(declaration => ({ pluginId: target.pluginId, localId: declaration.id })));
        const admittedRows = new Map((readIntent()?.watches.watches ?? [])
            .map(watch => [machineServiceNativeIdentityKeyV1(watch), rows.unknown(watch, target.machineId)] as const));
        // Captures own independent invocation lifetimes. Join every release before returning,
        // including cancellation, then assemble results in declaration order.
        const discoveries = await Promise.allSettled(references.map(async reference => {
            const candidates: MachineServiceDiscoveryCandidateV1[] = [];
            const failures: Extract<MachineServicesDiscoveryResultV1, { kind: 'snapshot' }>['failures'] = [];
            signal?.throwIfAborted();
            try {
                const selected = await registry.resolveProjectNativeAdapter(reference, 'nativeServiceLifecycle');
                if (selected.kind !== 'ready') { failures.push({ adapter: reference, code: selected.code }); return { candidates, failures }; }
                const captured = selected.lease.captureNativeServiceLifecycle(null, { machine: target, ...(signal ? { signal } : {}) });
                if (captured.kind !== 'ready') { failures.push({ adapter: reference, code: captured.code }); return { candidates, failures }; }
                try {
                    if (!captured.lifecycle.discover) { failures.push({ adapter: reference, code: 'native_adapter_unsupported' }); return { candidates, failures }; }
                    const result = await captured.lifecycle.discover(target, signal ? { signal } : undefined);
                    if (result.kind !== 'ready' && result.kind !== 'partial') { failures.push({ adapter: reference, code: (result as Extract<typeof result, { code: string }>).code }); return { candidates, failures }; }
                    for (const candidate of result.candidates) {
                        const incumbent = registry.projectManagedServices.resolveNativeService(candidate.instance, target);
                        if (incumbent && incumbent.authority !== 'machine') continue;
                        const admittedRow = admittedRows.get(machineServiceNativeIdentityKeyV1(candidate.instance));
                        observe?.(candidate.instance, candidate.observation);
                        const { phase, readiness, endpoint, displayName, composeServices } = candidate.observation;
                        candidates.push(MachineServiceDiscoveryCandidateV1Schema.parse({
                            candidateId: machineServiceNativeIdentityKeyV1(candidate.instance),
                            revision: revision([machineServiceNativeIdentityKeyV1(candidate.instance), candidate.name]),
                            ...projectMachineServiceName({ name: candidate.name, adapter: candidate.instance.adapter }, admittedRow),
                            ...candidate.instance, observation: { phase, readiness, endpoint,
                                ...(displayName ? { displayName } : {}), ...(composeServices ? { composeServices } : {}) },
                        }));
                    }
                    failures.push(...result.failures.map(failure => ({ adapter: reference, code: failure.code })));
                } finally { await captured.release(); }
            } catch (error) {
                preserveUnconfirmedNativeProcess(error);
                signal?.throwIfAborted();
                logger.warnLocalFile('[Machine service] Discovery failed', projectActionFailureCauseV1(error, 'machine_service.discovery', { allowUnknownErrorCode: false }));
                failures.push({ adapter: reference, code: 'native_adapter_unavailable' });
            }
            return { candidates, failures };
        }));
        const candidates: MachineServiceDiscoveryCandidateV1[] = [];
        const failures: Extract<MachineServicesDiscoveryResultV1, { kind: 'snapshot' }>['failures'] = [];
        for (const discovery of discoveries) {
            if (discovery.status === 'rejected') throw discovery.reason;
            candidates.push(...discovery.value.candidates);
            failures.push(...discovery.value.failures);
        }
        return { kind: 'snapshot', candidates, failures };
    }
    const accountingFailure = (error: unknown, signal?: AbortSignal) => {
        preserveUnconfirmedNativeProcess(error);
        if (!signal?.aborted) logger.warnLocalFile('[Machine service] Accounting failed', projectActionFailureCauseV1(error, 'machine_service.accounting', { allowUnknownErrorCode: false }));
        return unavailable(signal?.aborted ? 'cancelled' : 'unavailable');
    };
    async function accounting(handle: ServiceHandle, signal?: AbortSignal,
        nativeSample?: Promise<ProjectNativeAccountingResult>): Promise<MachineServiceAccountingV1> {
        if (!handle.readAccounting) return unavailable('unsupported');
        try {
            const result = await (nativeSample ?? handle.readAccounting(signal ? { signal } : undefined));
            if (result.kind !== 'sample') return unavailable(result.kind === 'unsupported' ? 'unsupported' : result.kind === 'cancelled' ? 'cancelled' : 'unavailable');
            const samples = result.samples.map(sample => {
                if ('instance' in sample) {
                    if (handle.kind !== 'adopted' || machineServiceNativeIdentityKeyV1(sample.instance) !== machineServiceNativeIdentityKeyV1(handle.instance)) {
                        throw new Error('Native accounting capture mismatch');
                    }
                    return { nativeResourceId: sample.instance.nativeResourceId, cpuPercent: sample.cpuPercent, memoryBytes: sample.memoryBytes };
                }
                return sample;
            });
            return MachineServiceAccountingV1Schema.parse({ kind: 'sample', samples });
        } catch (error) {
            return accountingFailure(error, signal);
        }
    }
    async function execute(request: Invocation): Promise<MachineServiceActionOutput | ActionExecuteFailure> {
        // Adoption is prepared by the daemon's reviewed deployment owner, never this observation runtime.
        if (request.actionId === 'machines.services.adopt') return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
        if (disposed) return machineServiceAdmissionFailure('service.runtime.closed');
        const parsed = MACHINE_SERVICE_ACTION_INPUT_SCHEMAS[request.actionId].safeParse(request.input);
        if (!parsed.success) return unavailable('denied');
        try {
            // One admitted transport/content basis for the entire mutation, including discovery.
            const metadataPort = request.actionId === 'machines.services.watch' || request.actionId === 'machines.services.unwatch'
                ? input.captureMetadataPort() : null;
            if (parsed.data.machineId !== target.machineId || !await isServerProfileHomeIdentity(target.serverId, parsed.data.serverId)) return unavailable('denied');
            request.signal?.throwIfAborted();
            let result: MachineServiceActionOutput;
            if (request.actionId === 'machines.services.list' || request.actionId === 'machines.services.detail') {
                const serviceId = 'serviceId' in parsed.data ? parsed.data.serviceId : undefined;
                const environmentId = 'environmentId' in parsed.data ? parsed.data.environmentId : undefined;
                const composeService = 'composeService' in parsed.data ? parsed.data.composeService : undefined;
                const preflight = 'preflight' in parsed.data ? parsed.data.preflight : undefined;
                const selection = { environmentId, composeService, preflight };
                let projection: Awaited<ReturnType<typeof projectServices>> | undefined;
                let environmentObservationUnavailable: ActionExecuteFailure | undefined;
                const matchesPreflight = createMachineServicePreflightMatcher(preflight);
                const observation = request.actionId === 'machines.services.list' ? request.context.machineServicesListResource?.observation : undefined;
                let nativeMatches: Awaited<ReturnType<typeof readMachineServicePreflightNativeMatches>> | undefined;
                const listSnapshot = (services: MachineServiceRowV1[]): MachineServicesListResultV1 => {
                    if (!preflight) return { kind: 'snapshot', services };
                    const ports = nativeMatches?.ports.filter(port => !services.some(service => service.port === port)) ?? [];
                    const names = nativeMatches?.names.filter(name => !services.some(service => service.name === name
                        || service.native?.displayName === name || service.nativeInstance?.nativeResourceId === name)) ?? [];
                    return { kind: 'snapshot', services, coverage: 'managed_services',
                        ...(ports.length || names.length ? { nativeConflicts: { ports, names } } : {}) };
                };
                let activatePush: (() => void) | undefined;
                if (observation) {
                    const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
                    if (!lease || observation.signal.aborted) { await lease?.release();
                        return machineServiceAdmissionFailure(!lease ? 'service.registry' : 'service.observation.closed'); }
                    try {
                        const owner = lease.registry.projectManagedServices;
                        const homeServerIdentityId = await resolveServerProfileHomeIdentityId(target.serverId);
                        let released = false;
                        let pushActive = false;
                        let pushDirty = false;
                        let pushing = false;
                        let lastFallbackDigest = '';
                        const isClosed = () => disposed || lifetime.signal.aborted || released || observation.signal.aborted;
                        const drainPush = async () => {
                            if (!pushActive || pushing || isClosed() || !observation.emit) return;
                            pushing = true;
                            try {
                                while (pushDirty && !isClosed()) {
                                    pushDirty = false;
                                    if (isClosed()) return;
                                    const next = await projectServices(request, serviceId, selection);
                                    if (isClosed()) return;
                                    projection = next;
                                    await observation.emit(listSnapshot(next.rows), 'pages');
                                }
                            } catch {
                                if (!isClosed() && lastFallbackDigest) observation.invalidate(lastFallbackDigest);
                            } finally {
                                pushing = false;
                            }
                        };
                        const invalidate = (digest: string) => {
                            if (isClosed()) return;
                            if (!observation.emit) {
                                observation.invalidate(digest);
                                return;
                            }
                            lastFallbackDigest = digest;
                            pushDirty = true;
                            if (pushActive) void drainPush();
                        };
                        activatePush = () => {
                            if (isClosed()) return;
                            pushActive = true;
                            if (pushDirty) void drainPush();
                        };
                        const selectedIntentRevision = (intent: Intent | null) => revision(preflight
                            ? (intent?.watches.watches ?? []).filter(watch => matchesPreflight(rows.unknown(watch, target.machineId)))
                            : intent?.watches ?? []);
                        let intentRevision = preflight ? selectedIntentRevision(readIntent()) : null;
                        const intentChanged = (intent: Intent | null, initial: boolean) => {
                            const next = selectedIntentRevision(intent);
                            if (preflight ? next === intentRevision : initial) return;
                            intentRevision = next;
                            invalidate(`sha256:${next}`);
                        };
                        const readContainerNames = (handle: ServiceHandle): readonly string[] | undefined =>
                            'readNativeContainers' in handle
                                ? handle.readNativeContainers?.()?.flatMap(container => container.containerName ? [container.containerName] : [])
                                : undefined;
                        // Demand-time baseline only. Subscribe before the admitted read so creation/retirement cannot fall in a read→watch gap.
                        const includesInfrastructure = !environmentId && await isMachineServiceCustodian(target, request);
                        const initial = [...owner.listMachineServices(), ...owner.listProjectServices(),
                            ...(includesInfrastructure ? owner.listInfrastructureServices() : [])].filter(handle =>
                            (handle.kind === 'workspace' ? handle.workspace.machineId : handle.machineId) === target.machineId
                            && matchesServiceSelection(handle, selection)
                            && (!preflight || matchesPreflight(owner.machineServiceRows.read(handle), readContainerNames(handle))));
                        const selectedPreflightHandles = preflight ? new Set(initial) : null;
                        const subscription = owner.machineServiceRows.subscribe(target.machineId, initial, change => {
                            if (change.handle.kind === 'infrastructure' && !includesInfrastructure) return;
                            const wasSelected = selectedPreflightHandles?.has(change.handle) === true;
                            const selected = matchesServiceSelection(change.handle, selection) && matchesPreflight(change.row, readContainerNames(change.handle));
                            if (selected) selectedPreflightHandles?.add(change.handle);
                            else selectedPreflightHandles?.delete(change.handle);
                            if ((selected || wasSelected)
                                && (target.serverId === change.serverId
                                    || homeServerIdentityId !== null && homeServerIdentityId === change.homeServerIdentityId)) {
                                // Native-only demand has no Environment disclosure to retain.
                                // A new Environment fact requires a fresh observation admission.
                                if (environmentObservationUnavailable && change.handle.kind === 'environment') {
                                    observation.retire();
                                    return;
                                }
                                // The transport needs a digest hint, not another
                                // list snapshot: hash only this producer's change.
                                invalidate(`sha256:${revision([change.handle.serviceId, change.row])}`);
                            }
                        });
                        if (!environmentId) intentListeners.add(intentChanged);
                        let accessSubscription: { dispose(): Promise<void> } | undefined;
                        const dispose = async () => {
                            if (released) return;
                            released = true;
                            observation.signal.removeEventListener('abort', dispose);
                            intentListeners.delete(intentChanged);
                            subscription.dispose();
                            await accessSubscription?.dispose();
                        };
                        observation.signal.addEventListener('abort', dispose, { once: true });
                        observation.accept({ dispose });
                        if (request.observeEnvironmentAccessChanges) {
                            // Subscribe before the initial ACL read. Its initial reset is covered by that read;
                            // subsequent authority changes retire this open disclosure, never grant access.
                            let establishing = true;
                            const access = await request.observeEnvironmentAccessChanges(event => {
                                if (observation.signal.aborted) return;
                                if (event.kind === 'retired' || !establishing && (event.kind === 'reset'
                                    || (environmentId ? event.environmentIds.includes(environmentId)
                                        : projection === undefined
                                            || projection.rows.some(row => row.environmentId !== undefined && event.environmentIds.includes(row.environmentId))
                                            || owner.listProjectServices().some(handle => handle.kind === 'environment'
                                            && handle.machineId === target.machineId && event.environmentIds.includes(handle.environmentId))))) {
                                    observation.retire();
                                }
                            });
                            establishing = false;
                            if ('errorCode' in access) {
                                if (access.errorCode !== 'admission_unavailable' || environmentId) { await dispose(); return access; }
                                environmentObservationUnavailable = access;
                            } else {
                                accessSubscription = access;
                                if (released) await access.dispose();
                            }
                        }
                        if (environmentObservationUnavailable) {
                            // Disclosure still belongs to the canonical projection, including
                            // failed-only Environment rows without a live native handle.
                            projection = await projectServices(request, serviceId, selection);
                            if (projection.rows.some(row => row.environmentId !== undefined)) {
                                await dispose();
                                return environmentObservationUnavailable;
                            }
                        }
                        if (observation.signal.aborted) { await dispose(); return machineServiceAdmissionFailure('service.observation.closed'); }
                    } finally { await lease.release(); }
                }
                projection ??= await projectServices(request, serviceId, selection);
                if (preflight && !environmentId) {
                    // This point-in-time advisory observation is reused by managed-row pushes. Refresh reads it anew.
                    nativeMatches = await readMachineServicePreflightNativeMatches(preflight,
                        AbortSignal.any([lifetime.signal, ...[request.signal, observation?.signal].filter(signal => signal !== undefined)]));
                }
                activatePush?.();
                if (request.actionId === 'machines.services.list') result = listSnapshot(projection.rows);
                else {
                    const service = projection.rows.find(row => row.serviceId === serviceId);
                    const expectedGeneration = 'expectedGeneration' in parsed.data ? parsed.data.expectedGeneration : undefined;
                    if (!service || expectedGeneration && service.generation !== expectedGeneration) return unavailable('unavailable');
                    const handle = projection.handles.find(candidate => candidate.serviceId === serviceId);
                    result = { kind: 'service', service, accounting: handle ? await accounting(handle, request.signal) : unavailable(),
                        ...(handle && handle.readNativeRuntimeFacts
                            ? { runtimeFacts: handle.readNativeRuntimeFacts() } : {}) };
                }
            } else if (request.actionId === 'machines.services.unwatch' && 'watchId' in parsed.data) {
                const port = metadataPort;
                if (!port) return machineServiceAdmissionFailure('service.metadata.port');
                const current = await getMachineServiceWatchesV1(port);
                if (current.status !== 'ready') return machineServiceAdmissionFailure('service.metadata.read');
                const unwatchInput = parsed.data;
                const watch = current.policy.watches.find(watch => watch.watchId === unwatchInput.watchId);
                if (!watch) {
                    await reconcile().catch(reportObservationCleanupFailure);
                    return { kind: 'unchanged', revision: revision(current.policy) };
                }
                if (revision(watch) !== unwatchInput.expectedRevision) return { kind: 'conflict', revision: revision(watch), watch };
                const mutation = await mutateMachineServiceWatchesV1({ expectedMetadataVersion: current.metadataVersion, expectedWatches: current.policy,
                    watches: { v: 1, watches: current.policy.watches.filter(candidate => candidate.watchId !== watch.watchId) } }, port,
                request.signal ? { signal: request.signal } : undefined);
                if (!('policy' in mutation)) return mutation.status === 'cancelled' ? unavailable('cancelled') : machineServiceAdmissionFailure('service.metadata.write');
                result = { kind: mutation.status === 'conflict' ? 'conflict' : mutation.status === 'applied' ? 'applied' : 'unchanged', revision: revision(mutation.policy) };
                await reconcile().catch(reportObservationCleanupFailure);
            } else {
                const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
                if (!lease) return machineServiceAdmissionFailure('service.registry');
                const observations = new Map<string, ManagedServiceNativeObservationV1>();
                try {
                    if (request.actionId === 'machines.services.discovery') result = await discover(lease.registry,
                        'adapter' in parsed.data && parsed.data.adapter ? [parsed.data.adapter] : undefined, request.signal);
                    else if ('candidateId' in parsed.data || 'selection' in parsed.data) {
                        const watched = await watchMachineServices({ selection: parsed.data, target, registry: lease.registry,
                            port: metadataPort, signal: request.signal, revision,
                            discover: adapters => discover(lease.registry, adapters, request.signal,
                                (instance, observation) => observations.set(machineServiceNativeIdentityKeyV1(instance), observation)),
                        });
                        if ('ok' in watched) return watched;
                        result = watched;
                    } else return unavailable('denied');
                } finally { await lease.release().catch(reportObservationCleanupFailure); }
                if (request.actionId === 'machines.services.watch') await reconcile(undefined, { registry: lease.registry, observations }).catch(reportObservationCleanupFailure);
            }
            // Validate without replacing the canonical in-process row identities.
            MACHINE_SERVICE_ACTION_OUTPUT_SCHEMAS[request.actionId].parse(result);
            return result;
        } catch (error) {
            preserveUnconfirmedNativeProcess(error);
            const failure = ActionExecuteFailureSchema.safeParse(error);
            if (failure.success) return failure.data;
            return request.signal?.aborted ? unavailable('cancelled')
                : { ok: false, ...normalizeActionExecutorThrownError(error) };
        }
    }
    async function readEnvironmentServices(environmentId?: string): Promise<readonly EnvironmentServiceRecoveryRow[]> {
        if (!input.restoreEnvironmentServices || disposed) return [];
        const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
        if (!lease) return [];
        try {
            const owner = lease.registry.projectManagedServices;
            return await owner.restoreEnvironmentServices({ ...target, environmentId },
                () => input.restoreEnvironmentServices!(owner, lifetime.signal, lease.registry, environmentId), lifetime.signal);
        } finally { await lease.release(); }
    }
    async function ensureEnvironmentServices(scope?: EnvironmentServiceRecoveryScope): Promise<void> {
        const failures = await readEnvironmentServices(scope?.environmentId);
        const failure = failures.find(row => !scope || row.environmentId === scope.environmentId
            && (!scope.serviceId || row.serviceId === scope.serviceId)
            && (!scope.composeService || row.identity?.kind === 'deployment' && row.identity.composeService === scope.composeService));
        // Selected operations require their own custody; native discovery still
        // requires the complete inventory before classifying unmanaged services.
        if (failure) throw { ok: false, errorCode: failure.failureCause?.errorCode ?? 'service_unavailable',
            error: 'Service restoration is unavailable', failureCause: failure.failureCause };
    }
    // History consumes admitted handles only: no restore, discovery, or second sampling clock.
    async function sampleUsage(): Promise<readonly MachineServiceUsageV1[]> {
        if (disposed) return [];
        const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
        if (!lease) return [];
        try {
            const owner = lease.registry.projectManagedServices;
            const candidates = owner.listProjectServices().flatMap(handle => {
                const authority = handle.kind === 'workspace' ? handle.workspace : handle;
                return authority.machineId === target.machineId ? [{ handle, serverId: authority.serverId }] : [];
            });
            const matches = await selectServerProfileHomeIdentityMatches(candidates.map(candidate => candidate.serverId), target.serverId);
            const projects = candidates.filter(candidate => matches.has(candidate.serverId)).map(candidate => candidate.handle);
            const handles: ServiceHandle[] = [...projects, ...owner.listMachineServices().filter(exact)]
                .filter(handle => handle.isCurrent() && !handle.retirementSignal.aborted);
            const signal = lifetime.signal;
            const prepared = await Promise.allSettled(handles.map(handle => 'captureAccounting' in handle
                ? handle.captureAccounting?.(signal) : undefined));
            const captures = prepared.flatMap(entry => entry.status === 'fulfilled' && entry.value ? [entry.value] : []);
            const batches = captures.length ? (await import('./nativeComposeLifecycle')).readNativeComposeAccountingBatches(captures, signal) : undefined;
            return await Promise.all(handles.map(async (handle, index) => {
                const entry = prepared[index]!;
                const result = entry.status === 'rejected' ? accountingFailure(entry.reason, signal)
                    : entry.value === null ? unavailable('unavailable')
                    : await accounting(handle, signal, entry.value ? batches?.get(entry.value) : undefined);
                const samples = result.kind === 'sample' ? result.samples : [];
                const sumKnown = (values: readonly (number | null)[]) => values.length && values.every(value => value !== null)
                    ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
                return { serviceId: handle.serviceId, cpuPercent: sumKnown(samples.map(sample => sample.cpuPercent)),
                    memoryBytes: sumKnown(samples.map(sample => sample.memoryBytes)) };
            }));
        } finally { await lease.release(); }
    }
    async function canReadHistory(serviceId: string, request: MachineServiceDisclosureRequest): Promise<boolean> {
        if (disposed) return false;
        const projection = await projectServices(request, serviceId);
        return projection.rows.some(row => row.serviceId === serviceId);
    }
    return { execute, reconcile, ensureEnvironmentServices, sampleUsage, getSummary: () => summary, canReadHistory, async dispose() {
        if (disposed) return;
        disposed = true;
        summarySubscription?.dispose();
        lifetime.abort('Machine service observations detached');
        const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
        if (!lease) return;
        try {
            const owner = lease.registry.projectManagedServices;
            const homeServerIdentityId = await resolveServerProfileHomeIdentityId(target.serverId);
            const results = await Promise.allSettled([
                owner.retireMachineServices(target),
                ...owner.listProjectServices().filter(handle => handle.kind === 'environment'
                    && (handle.serverId === target.serverId || homeServerIdentityId !== null && handle.serverId === homeServerIdentityId)
                    && handle.machineId === target.machineId).map(handle => handle.dispose()),
            ]);
            const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
            if (failures.length) throw new AggregateError(failures, 'Failed to detach service observations');
        }
        finally { await lease.release(); }
    } };
}
