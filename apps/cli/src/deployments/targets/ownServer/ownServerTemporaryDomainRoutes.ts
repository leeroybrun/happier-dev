import {
    inspectTemporaryRelayAccess,
    openTemporaryRelayAccess,
    relayAccessProviderDescriptorsById,
    type TemporaryRelayAccessHandle,
    type TemporaryRelayAccessRoute,
    type TemporaryRelayAccessStopResult,
    type TemporaryRelayAccessUnavailable,
} from '@happier-dev/cli-common/relayAccess';
import { readDeploymentDomainArtifactV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import type { DeploymentArtifactDocumentV1 } from '@happier-dev/deployments';
import type { DeploymentDomainHeaderV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { accessProviderRefsEqualV1 } from '@happier-dev/protocol/plugins/contributions/accessProviderSelection';
import { logger } from '@/ui/logger';
import { configuration } from '@/configuration';
import { readProcessCensus } from '@/processes/census/processCensus';
import { formatProcessOwnerTag, withHostProcessOwnerEnvironment } from '@/processes/ownerTag';
import { terminateProcessTree } from '@/processes/terminate/terminateProcessTree';
import type { DeploymentDomainTemporaryChildRpcV1 } from '@happier-dev/protocol/deployments/deploymentChildRpcV1';
import type { AccessProviderRefV1 } from '@happier-dev/protocol/plugins/contributions/accessProviderSelection';
import type { EnsureEnvironmentServices } from '@/plugins/runtime/invocation/services/environmentServiceRecovery';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import { resolveCloudflaredExecutable } from '@/packagedRuntime/installables/sourceAdapters/cloudflared';
import { readOwnServerTemporaryOriginEndpoint } from './dockerEndpoint';
import { resolveOwnServerDeploymentEnvironmentInstanceIdForHost } from './paths';
import { settleDeploymentCleanup } from '@/deployments/settleDeploymentCleanup';

type NativeHost = Readonly<{
    acquirePluginRuntimeRegistryLease(): Promise<PluginRuntimeRegistryLease>;
    ensureServiceObservations?: EnsureEnvironmentServices;
    signal?: AbortSignal;
}>;
type OriginSelection = Readonly<{
    serverId: string; environmentId: string; machineId: string;
    provider: AccessProviderRefV1; target: { service: string; containerPort: number };
}>;
type OriginResult =
    | Readonly<{ kind: 'ready'; url: string; signal: AbortSignal; dispose(): void }>
    | Readonly<{ kind: 'unavailable'; reason: 'temporary_domain_origin_unavailable' }>;
type DomainOpen = Readonly<{ kind: 'ready'; handle: TemporaryRelayAccessHandle }> | TemporaryRelayAccessUnavailable
    | Extract<OriginResult, { kind: 'unavailable' }>;
type OpenEndpoint = Pick<TemporaryRelayAccessRoute, 'provider' | 'audience' | 'testOnly' | 'url'>;
type DomainStopped = Readonly<{ kind: 'stopped'; reason: TemporaryRelayAccessStopResult['reason'] | 'connector_not_running' | 'address_taken' }>;
type DomainRouteFact = Readonly<{
    serverId: string; environmentId: string; domainId: string; accountId: string;
}> & OpenEndpoint;
type Entry = Readonly<{
    serverId: string; environmentId: string; domainId: string; accountId: string; selection: OriginSelection;
}> & {
    host: NativeHost;
    opening: Promise<DomainOpen>;
    route?: OpenEndpoint;
    stopped?: DomainStopped;
    /** Set for an address that is the person's until they remove it: it is served again there. */
    address?: string;
    /** Its service has to run before it is served again. */
    waiting?: boolean;
    /** Its service was seen running while an attempt was under way. */
    ranMeanwhile?: boolean;
    following?: Readonly<{ dispose(): void }>;
};
export type OwnServerTemporaryDomainResult = Readonly<{ kind: 'ready'; route: OpenEndpoint } | { kind: 'removed' }>
    | DomainStopped | Extract<DomainOpen, { kind: 'unavailable' }> | Readonly<{ kind: 'unavailable'; reason: 'connector_still_running' }>;

const active = new Map<string, Entry>();
/** A restore that already read the Home's list must not bring these back. */
const removed = new Set<string>();
const providerContext = { env: process.env, resolveCloudflared: resolveCloudflaredExecutable };

function readEndpoint({ provider, audience, testOnly, url }: TemporaryRelayAccessRoute): OpenEndpoint {
    return { provider, audience, testOnly, url };
}

/** Local readiness belongs to the installed workload. The caller supplies its admitted requester. */
export function listOwnServerTemporaryDomainRoutesForHost(input: Readonly<{ serverId: string; accountId: string }>): readonly DomainRouteFact[] {
    return [...active.values()].flatMap(entry => entry.route && !entry.stopped && entry.serverId === input.serverId
        && entry.accountId === input.accountId ? [{ ...entry.route, serverId: entry.serverId, environmentId: entry.environmentId,
        domainId: entry.domainId, accountId: entry.accountId }] : []);
}

async function readOrigin(host: NativeHost, input: OriginSelection, signal: AbortSignal): Promise<OriginResult> {
    const unavailable = { kind: 'unavailable', reason: 'temporary_domain_origin_unavailable' } as const;
    const environmentInstanceId = resolveOwnServerDeploymentEnvironmentInstanceIdForHost(input.serverId, input.environmentId);
    const composeService = input.target.service;
    const serviceId = `${environmentInstanceId}/${composeService}`;
    await host.ensureServiceObservations?.({ environmentId: input.environmentId, serviceId, composeService });
    signal.throwIfAborted();
    const lease = await host.acquirePluginRuntimeRegistryLease();
    try {
        const service = lease.registry.projectManagedServices.resolveEnvironmentService(input.serverId, {
            kind: 'deployment', machineId: input.machineId, environmentId: input.environmentId, environmentInstanceId, composeService, serviceId,
        });
        const facts = service?.readNativeRuntimeFacts?.();
        if (!service || facts?.freshness !== 'current' || !facts.configuration) return unavailable;
        const closed = new AbortController();
        const lifetime = AbortSignal.any([closed.signal, service.retirementSignal, ...(host.signal ? [host.signal] : [])]);
        const observation = service.observeHealth(snapshot => {
            if (snapshot.nativePhase === 'stopped') closed.abort();
        });
        let retained = false;
        try {
            const probeSignal = AbortSignal.any([signal, lifetime]);
            if (lifetime.aborted) return unavailable;
            const docker = await service.readNativeDocker?.({ signal: probeSignal });
            if (!docker) return unavailable;
            const endpoint = await readOwnServerTemporaryOriginEndpoint({ docker, ports: facts.configuration.ports,
                containers: service.readNativeContainers?.() ?? [], containerPort: input.target.containerPort,
                platform: process.platform, signal: probeSignal });
            if (endpoint.kind !== 'ready' || lifetime.aborted) return unavailable;
            const literal = endpoint.host === '::1' ? '[::1]' : endpoint.host;
            retained = true;
            return { kind: 'ready', url: `http://${literal}:${endpoint.port}`, signal: lifetime, dispose: () => observation.dispose() };
        } finally {
            if (!retained) observation.dispose();
        }
    } finally {
        await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.temporary_domain.cleanup');
    }
}

export async function inspectOwnServerTemporaryDomainForHost(host: NativeHost, input: OriginSelection, signal: AbortSignal) {
    const origin = await readOrigin(host, input, signal);
    if (origin.kind !== 'ready') return origin;
    try {
        return await inspectTemporaryRelayAccess({ provider: input.provider, originUrl: origin.url, ctx: providerContext, signal });
    } finally {
        origin.dispose();
    }
}

const ownerTag = (domainId: string) =>
    formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir, owner: { kind: 'service', serviceId: `address/${domainId}` } });

/** A daemon that was killed leaves its connector serving the address. False when it could not be ended. */
async function endLeftover(domain: Pick<Entry, 'serverId' | 'environmentId' | 'domainId'>): Promise<boolean> {
    const census = await readProcessCensus({ freshness: 'fresh', fields: ['ownershipEnvironment'] });
    // An address added meanwhile is this daemon's own.
    if (active.has(entryKey(domain))) return true;
    if (census.status !== 'ok') return false;
    const targets = census.rows.filter(row => row.ownerTag === ownerTag(domain.domainId) && row.state !== 'zombie')
        .map(({ pid, start }) => ({ pid, start }));
    return !targets.length || (await terminateProcessTree({ targets, tree: true, rootKind: 'service' })).status === 'complete';
}

async function openRoute(host: NativeHost, domainId: string, input: OriginSelection, signal: AbortSignal, address?: string): Promise<DomainOpen> {
    const origin = await readOrigin(host, input, signal);
    if (origin.kind !== 'ready') return origin;
    let retained = false;
    try {
        const result = await openTemporaryRelayAccess({ provider: input.provider, origin, signal,
            ctx: { ...providerContext, env: withHostProcessOwnerEnvironment(process.env, ownerTag(domainId)) },
            ...(address ? { address } : {}) });
        if (result.kind === 'ready') {
            retained = true;
            void result.handle.settled.then(() => origin.dispose());
        }
        return result;
    } finally {
        if (!retained) origin.dispose();
    }
}

const entryKey = (entry: Pick<Entry, 'serverId' | 'environmentId' | 'domainId'>) =>
    JSON.stringify([entry.serverId, entry.environmentId, entry.domainId]);

/** A Quick Tunnel gets another name each time, so only a Tailscale address can come back. */
const keepsAddress = (provider: AccessProviderRefV1) =>
    accessProviderRefsEqualV1(provider, relayAccessProviderDescriptorsById.tailscaleServe.provider);

const originEnded = (opened: DomainOpen) => opened.kind === 'unavailable'
    && (opened.reason === 'temporary_domain_origin_unavailable' || opened.reason === 'origin_stopped');

function track(entry: Entry, opening: Promise<DomainOpen>) {
    entry.opening = opening;
    entry.route = undefined;
    entry.stopped = undefined;
    entry.waiting = false;
    entry.ranMeanwhile = false;
    void opening.then(async opened => {
        if (opened.kind === 'ready') {
            entry.route = readEndpoint(opened.handle.route);
            if (keepsAddress(entry.selection.provider)) {
                entry.address = entry.route.url;
                if (!entry.following) void follow(entry).catch(error => logger.warnLocalFile('[Deployment] A private address is not followed', {
                    failureCause: projectActionFailureCauseV1(error, 'deployment.temporary_domain.follow', { allowUnknownErrorCode: false }) }));
            }
            const { reason } = await opened.handle.settled;
            entry.stopped = { kind: 'stopped', reason };
            if (reason === 'origin_stopped') reopen(entry);
            return;
        }
        if (!entry.address) return;
        entry.stopped = { kind: 'stopped', reason: opened.reason === 'tailscale_root_slot_conflict' ? 'address_taken'
            : originEnded(opened) ? 'origin_stopped' : 'connector_not_running' };
        if (!originEnded(opened)) return;
        if (entry.ranMeanwhile) reopen(entry);
        else entry.waiting = true;
    }).catch(error => {
        if (!entry.address && active.get(entryKey(entry)) === entry) active.delete(entryKey(entry));
        else logger.warnLocalFile('[Deployment] A private address is not served', {
            failureCause: projectActionFailureCauseV1(error, 'deployment.temporary_domain.reopen', { allowUnknownErrorCode: false }) });
    });
}

/** Its service was already seen by the caller, so no new Home read is needed. */
function reopen(entry: Entry) {
    const { acquirePluginRuntimeRegistryLease, signal } = entry.host;
    if (active.get(entryKey(entry)) !== entry || signal?.aborted) return;
    track(entry, openRoute({ acquirePluginRuntimeRegistryLease, signal }, entry.domainId, entry.selection, signal ?? new AbortController().signal, entry.address)
        .catch((error): DomainOpen => {
            logger.warnLocalFile('[Deployment] The service of a private address could not be read', {
                failureCause: projectActionFailureCauseV1(error, 'deployment.temporary_domain.origin', { allowUnknownErrorCode: false }) });
            return { kind: 'unavailable', reason: 'temporary_domain_origin_unavailable' };
        }));
}

/** The service's own observations say when it runs again: a new version, a rollback, a restart. */
async function follow(entry: Entry) {
    const { environmentId, machineId, target } = entry.selection;
    const lease = await entry.host.acquirePluginRuntimeRegistryLease();
    try {
        entry.following?.dispose();
        entry.following = undefined;
        if (active.get(entryKey(entry)) !== entry) return;
        entry.following = lease.registry.projectManagedServices.machineServiceRows.subscribe(machineId, [], ({ handle, row }) => {
            if (handle.kind !== 'environment' || handle.environmentId !== environmentId || handle.composeService !== target.service) return;
            if (row?.native?.phase !== 'running') {
                if (entry.stopped) entry.waiting = true;
            } else if (entry.waiting) reopen(entry);
            else entry.ranMeanwhile = true;
        });
    } finally {
        await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.temporary_domain.cleanup');
    }
}

/** At daemon start the Home's saved addresses are served again, as soon as their services run. */
export async function restoreOwnServerTemporaryDomainsForHost(host: NativeHost, input: Readonly<{
    serverId: string; environmentId: string; machineId: string; installationId: string;
    domains: AsyncIterable<DeploymentDomainHeaderV1>;
    open(contentArtifactId: string): Promise<DeploymentArtifactDocumentV1 | null>;
}>): Promise<void> {
    const { serverId, environmentId, machineId, installationId } = input;
    for await (const domain of input.domains) {
        const placement = domain.providerPlacement;
        if (placement?.workload?.machineId !== machineId || placement.workload.installationId !== installationId) continue;
        const key = entryKey({ serverId, environmentId, domainId: domain.id });
        const current = active.get(key);
        if (!current && !await endLeftover({ serverId, environmentId, domainId: domain.id }))
            logger.warnLocalFile('[Deployment] The program a killed Happier left serving an address did not end', { domainId: domain.id });
        if (domain.state === 'removing') continue;
        if (current) {
            if (!current.address) continue;
            current.host = host;
            await follow(current);
            if (current.stopped) reopen(current);
            continue;
        }
        const read = readDeploymentDomainArtifactV1(domain, domain.contentArtifactId === null ? null : await input.open(domain.contentArtifactId));
        if (!read.ok) {
            logger.warnLocalFile('[Deployment] A saved address could not be read', { domainId: domain.id, failureCause: read.failureCause });
            continue;
        }
        const { hostname, ingress, target: { service, containerPort } } = read.content;
        if (!hostname || service === undefined || containerPort === undefined || !ingress || !keepsAddress(ingress.provider)) continue;
        const entry: Entry = { serverId, environmentId, domainId: domain.id, accountId: placement.accountId, host,
            selection: { serverId, environmentId, machineId, provider: ingress.provider, target: { service, containerPort } },
            address: `https://${hostname}`, opening: Promise.resolve({ kind: 'unavailable', reason: 'temporary_domain_origin_unavailable' }) };
        if (removed.has(key) || active.has(key)) continue;
        active.set(key, entry);
        await follow(entry);
        reopen(entry);
    }
}

/** Finite Domain Add publishes one route through the selected native provider. */
export async function executeOwnServerTemporaryDomainForHost(host: NativeHost, job: DeploymentDomainTemporaryChildRpcV1,
    signal: AbortSignal): Promise<OwnServerTemporaryDomainResult> {
    const { serverId, environmentId, domainId } = job.input;
    const key = entryKey(job.input);
    let entry = active.get(key);
    if (job.actionId === 'deployments.domains.remove') {
        // First, so that nothing serves it again.
        removed.add(key);
        active.delete(key);
        entry?.following?.dispose();
        const opened = await entry?.opening;
        if (opened?.kind === 'ready') await opened.handle.stop();
        else if (!await endLeftover(job.input)) return { kind: 'unavailable', reason: 'connector_still_running' };
        return { kind: 'removed' };
    }
    if (job.origin && !entry) {
        const selection = { ...job.origin, serverId, environmentId, machineId: job.machineId };
        entry = { serverId, environmentId, domainId, accountId: job.providerPlacement.accountId, host, selection,
            opening: openRoute(host, domainId, selection, signal) };
        active.set(key, entry);
        track(entry, entry.opening);
    }
    if (!entry) return { kind: 'stopped', reason: 'connector_not_running' };
    // Checking an address that is kept also tries it again.
    if (entry.address && entry.stopped) reopen(entry);
    const opened = await entry.opening;
    if (entry.address && opened.kind === 'unavailable') {
        if (opened.reason === 'tailscale_root_slot_conflict') return { kind: 'stopped', reason: 'address_taken' };
        if (originEnded(opened)) return { kind: 'stopped', reason: 'origin_stopped' };
    }
    if (opened.kind !== 'ready') return { kind: 'unavailable', reason: opened.reason,
        ...('approvalUrl' in opened && opened.approvalUrl ? { approvalUrl: opened.approvalUrl } : {}) };
    return entry.stopped ?? { kind: 'ready', route: readEndpoint(opened.handle.route) };
}
