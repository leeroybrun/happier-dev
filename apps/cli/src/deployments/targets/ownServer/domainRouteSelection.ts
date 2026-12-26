import type { MachineDeploymentDomainReferenceV1 } from '@happier-dev/protocol/machines/machineDeploymentDomainReferenceV1';
import { ActionExecuteFailureSchema, createActionExecuteFailureError, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readDeploymentDomainServingUrlV1, readDeploymentDomainTemporaryMachineIdV1, selectPublicTelemetryCollectorDomainV1,
    type DeploymentDomainUrlFactsV1, type PublicTelemetryCollectorDomainInputV1, type PublicTelemetryCollectorDomainResultV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import type { NativeCaddyObservationResult } from '@happier-dev/cli-common/machineSetup';
import { getTemporaryRelayAccessOffer, readCloudflareNamedControllerSelection, type TemporaryRelayAccessOffer } from '@happier-dev/cli-common/relayAccess';
import { accessProviderRefsEqualV1, type MachinePrivateNetworkObservationV1 } from '@happier-dev/protocol/plugins/contributions/accessProviders';
import type { DeploymentIngressV1, DeploymentDomainAddInputV1, DeploymentDomainHeaderV1,
    DeploymentDomainListInputV1, DeploymentDomainListResultV1Schema, DeploymentDomainTopologyV1,
    DeploymentDomainGetInputV1, DeploymentDomainMutationResultV1,
    DeploymentActionFailureV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentDomainMachineTopologyV1Schema, type DeploymentDomainMachineTopologyV1, type DeploymentDomainContentV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import { DeploymentDomainChildRpcV1Schema, type DeploymentDomainChildRpcV1 } from '@happier-dev/protocol/deployments/deploymentChildRpcV1';
import { CLOUDFLARE_TUNNEL_CONNECTOR_LIMIT, DEFAULT_CLOUDFLARE_TUNNEL_CONNECTORS_PER_MACHINE } from '@happier-dev/protocol/deployments/cloudflareTunnelConnectorsV1';
import { isDeploymentDomainAttachedV1, readDeploymentDomainArtifactV1, type DeploymentArtifactDocumentV1 } from '@happier-dev/deployments';
import { refuseDeploymentArtifactRead } from '../../deploymentFailure';
import type { EnvironmentVariableBindingV1 } from '@happier-dev/protocol/deployments/storedAppInputV1';
import type { createNativeCaddyRoutes, NativeCaddyStartFirstLeg } from '@/machines/reachability/nativeCaddyRoutes';
import { caddyPublicHttpServerId, type CaddyDomainRouteInput } from './caddyRouteMaterialization';
import type { Machine } from '@/api/types';

type ResolvedDomainIngress = Readonly<{ status: 'ready'; ingress?: DeploymentIngressV1;
    selection: ReturnType<typeof readCloudflareNamedControllerSelection>;
    temporary?: TemporaryRelayAccessOffer & Readonly<{ machineId: string }> }>
    | Readonly<{ status: 'unavailable'; reason: 'required_fact_unavailable';
        details: Readonly<{ requiredFact: 'cloudflare_selection_required' | 'temporaryDomainWorkload'; remedy: string }> }>;

/** Environment topology never supplies the private named controller or credentials.
 * Tunnel Add resolves a full selection before admission; native placement decides
 * whether absent topology is unambiguous. Accepted native work consumes the result. */
export function resolveDomainIngress(domain: DeploymentDomainContentV1, ingress?: DeploymentIngressV1,
    requireSelection = false): ResolvedDomainIngress {
    const temporary = domain.ingress && getTemporaryRelayAccessOffer(domain.ingress.provider);
    if (temporary) {
        const machineId = readDeploymentDomainTemporaryMachineIdV1(domain);
        if (!machineId)
            return { status: 'unavailable', reason: 'required_fact_unavailable', details: {
                requiredFact: 'temporaryDomainWorkload', remedy: 'Choose the Machine serving the Environment service and port.',
            } };
        return { status: 'ready', selection: null, temporary: { ...temporary, machineId } };
    }
    if (domain.hostname === null && readDeploymentDomainTemporaryMachineIdV1(domain)) return {
        status: 'unavailable', reason: 'required_fact_unavailable', details: {
            requiredFact: 'temporaryDomainWorkload', remedy: 'Choose an available temporary access provider.',
        },
    };
    const selection = readCloudflareNamedControllerSelection(domain.ingress);
    if (requireSelection && !selection && ingress?.kind === 'cloudflareTunnel') return {
        status: 'unavailable', reason: 'required_fact_unavailable', details: {
            requiredFact: 'cloudflare_selection_required',
            remedy: 'Choose a named Cloudflare tunnel and zone, then add the Domain again.',
        },
    };
    return { status: 'ready', ingress: selection && ingress?.kind !== 'cloudflareTunnel' ? { kind: 'cloudflareTunnel' } : ingress, selection };
}

export type DomainCaddyMemberObservation = Readonly<{
    machineId: string; state: 'active' | 'joining'; caddy: NativeCaddyObservationResult;
}>;
type DomainMemberIdentity = Readonly<{ machineId: string; installationId: string }>;

/** Ordinary Domains follow active membership; an admitted membership child
 * consumes its exact desired installations, including healthy joining members. */
export function selectDomainIngressMembers<T extends DomainMemberIdentity & Readonly<{ state: 'active' | 'joining' }>>(
    members: readonly T[], membershipMachines?: readonly DomainMemberIdentity[],
): Array<T & Readonly<{ state: 'active' }>> {
    return members.filter(member => membershipMachines
        ? membershipMachines.some(desired => desired.machineId === member.machineId && desired.installationId === member.installationId)
        : member.state === 'active').map(member => ({ ...member, state: 'active' as const }));
}

/** A retained serving installation can still be marked joining after a failed
 * rollout. Its incumbent receipt, rather than the next placement's flag, owns
 * whether it already runs a release. Membership children keep their exact set. */
export async function readDomainIngressMembersForHost(
    link: import('@happier-dev/deployments/contracts/v1').DeploymentTargetLinkHeaderV1,
    membershipMachines: readonly DomainMemberIdentity[] | undefined,
    context: import('@happier-dev/protocol').ActionExecutorContext,
    readReceipt: import('./ownServerDeploymentTarget').OwnServerDeploymentTargetHostInput['readReceipt'],
) {
    if (membershipMachines || !link.activeDeploymentId || !link.members.some(member => member.state === 'joining'))
        return selectDomainIngressMembers(link.members, membershipMachines);
    const receipt = await readReceipt({ environmentId: link.environmentId, deploymentId: link.activeDeploymentId, context });
    const serving = link.members.filter(member => member.state === 'active' || receipt.content.machineResults.some(row =>
        row.machineId === member.machineId && row.installationId === member.installationId && row.currentDeploymentId !== undefined));
    return selectDomainIngressMembers(link.members, serving);
}

/** The admitted root names removed members; the remaining set also owns ingress. */
export function selectDomainMembershipMachines(members: readonly DomainMemberIdentity[], drainingMachines?: readonly string[]): DomainMemberIdentity[] {
    const draining = new Set(drainingMachines);
    return members.filter(member => !draining.has(member.machineId)).map(({ machineId, installationId }) => ({ machineId, installationId }));
}
// The recovery owner (protocol deploymentFailureRecoveryV1) states this fact's one remedy, Deploy.
export const activeDomainMembersDetails = { requiredFact: 'activeDomainMembers' } as const;
export type DomainRouteSelectionUnavailable = Readonly<{
    status: 'unavailable'; machineIds: readonly string[];
}> & (Readonly<{ reason: 'required_fact_unavailable'; details: Readonly<{ requiredFact: string; remedy?: string }> }>
    | Readonly<{ reason: 'private_scope_unenforceable'; details?: never }>);
/** Public ingress is independent of workload membership and private listeners. */
export function selectDomainPublicCaddyServer(input: Pick<DomainCaddyMemberObservation, 'machineId' | 'caddy'>):
    Readonly<{ status: 'ready'; nativeServer: string }> | DomainRouteSelectionUnavailable {
    if (input.caddy.status !== 'ready') return { status: 'unavailable', reason: 'required_fact_unavailable',
        machineIds: [input.machineId], details: { requiredFact: 'publicCaddyObservation' } };
    const servers = input.caddy.servers.filter(server => server.tls && server.endpoints.length > 0);
    if (servers.length !== 1) return { status: 'unavailable', reason: 'required_fact_unavailable',
        machineIds: [input.machineId], details: { requiredFact: 'publicCaddyListener' } };
    return { status: 'ready', nativeServer: servers[0]!.serverId };
}
type InstalledCaddyMember = DomainCaddyMemberObservation & Readonly<{ installationId: string; dockerEngineId: string }>;
type Placement = NonNullable<DeploymentDomainAddInputV1['placements']>[number];
export type DomainCaddyPlacementsSelection = Readonly<{ status: 'ready'; placements: readonly Placement[];
    tunnelOrigin?: NonNullable<DeploymentDomainTopologyV1['tunnelOrigin']> }>
    | DomainRouteSelectionUnavailable;

/** Derive native placement before admission from the observed listener roles.
 * A public HTTP redirect is not the private app listener. No new mode default
 * is chosen here for a multi-Machine Environment. */
export function selectDomainCaddyPlacements(input: Readonly<{
    ingress?: DeploymentIngressV1; members: readonly InstalledCaddyMember[];
    edge?: Readonly<{ machineId: string; installationId: string; dockerEngineId: string; caddy: NativeCaddyObservationResult }>;
}>): DomainCaddyPlacementsSelection {
    const members = selectDomainIngressMembers(input.members);
    if (!members.length || !input.ingress && members.length > 1) return { status: 'unavailable',
        reason: 'required_fact_unavailable', machineIds: members.map(member => member.machineId),
        details: members.length ? { requiredFact: 'domain_ingress_required',
            remedy: 'No ingress is recorded for this multi-Machine Environment. Choose the Domain ingress before adding it.' }
            : activeDomainMembersDetails };
    const placements: Placement[] = [];
    const tunnelIngress = input.ingress?.kind === 'cloudflareTunnel' ? input.ingress : undefined;
    const tunnelMachineIds = tunnelIngress ? members.map(member => member.machineId) : undefined;
    const connectorsPerMachine = tunnelIngress?.connectorsPerMachine ?? DEFAULT_CLOUDFLARE_TUNNEL_CONNECTORS_PER_MACHINE;
    if (tunnelMachineIds && connectorsPerMachine * new Set(members.map(member => member.dockerEngineId)).size > CLOUDFLARE_TUNNEL_CONNECTOR_LIMIT) {
        return { status: 'unavailable', reason: 'required_fact_unavailable', machineIds: tunnelMachineIds,
            details: { requiredFact: 'cloudflareTunnelConnectorLimit' } };
    }
    const tunnelMembers: Array<{ machineId: string; installationId: string; containerId: string; nativeServer: string;
        origins: NonNullable<Extract<NativeCaddyObservationResult, { status: 'ready' }>['containerOrigins']> }> = [];
    for (const member of members) {
        if (member.caddy.status !== 'ready') return { status: 'unavailable', reason: 'required_fact_unavailable',
            machineIds: tunnelMachineIds ?? [member.machineId], details: { requiredFact: 'memberCaddyObservation' } };
        const redirects = new Set(member.caddy.servers.filter(server => server.tls).map(server => caddyPublicHttpServerId(server.serverId)));
        const origins = member.caddy.servers.filter(server => !server.tls && server.automaticHttpsDisabled && !redirects.has(server.serverId));
        if (origins.length !== 1) return { status: 'unavailable', reason: 'required_fact_unavailable',
            machineIds: tunnelMachineIds ?? [member.machineId], details: { requiredFact: 'privateCaddyListener' } };
        const nativeServer = origins[0]!.serverId;
        placements.push({ machineId: member.machineId, installationId: member.installationId, dockerEngineId: member.dockerEngineId,
            nativeServer, listener: 'privateOrigin' });
        if (tunnelMachineIds) tunnelMembers.push({ machineId: member.machineId, installationId: member.installationId,
            containerId: member.caddy.containerId, nativeServer,
            origins: (member.caddy.containerOrigins ?? []).filter(origin => origin.serverId === nativeServer) });
    }
    let tunnelOrigin: NonNullable<DeploymentDomainTopologyV1['tunnelOrigin']> | undefined;
    if (tunnelMachineIds) {
        for (const candidate of tunnelMembers[0]?.origins ?? []) {
            const selected = tunnelMembers.flatMap(member => {
                const origin = member.origins.find(origin => origin.service === candidate.service);
                return origin ? [{ machineId: member.machineId, installationId: member.installationId,
                    containerId: member.containerId, networkName: origin.networkName, nativeServer: member.nativeServer }] : [];
            });
            if (selected.length === members.length) {
                tunnelOrigin = { service: candidate.service, connectorsPerMachine, members: selected };
                break;
            }
        }
        if (!tunnelOrigin) return { status: 'unavailable', reason: 'required_fact_unavailable', machineIds: tunnelMachineIds,
            details: { requiredFact: 'sharedTunnelOrigin' } };
    }
    let publicHost: Readonly<{ machineId: string; installationId: string; dockerEngineId: string; caddy: NativeCaddyObservationResult }> | undefined;
    if (input.ingress?.kind === 'edgeCaddy') {
        const edgeMachineId = input.ingress.edgeMachineId;
        publicHost = input.edge?.machineId === edgeMachineId ? input.edge : members.find(member => member.machineId === edgeMachineId);
    } else if (input.ingress === undefined) publicHost = members[0];
    if (input.ingress?.kind === 'edgeCaddy' && !publicHost) return { status: 'unavailable', reason: 'required_fact_unavailable',
        machineIds: [input.ingress.edgeMachineId], details: { requiredFact: 'edgeCaddyMachine' } };
    if (publicHost) {
        const selected = selectDomainPublicCaddyServer(publicHost);
        if (selected.status !== 'ready') return selected;
        placements.push({ machineId: publicHost.machineId, installationId: publicHost.installationId, dockerEngineId: publicHost.dockerEngineId,
            nativeServer: selected.nativeServer, listener: 'public' });
    }
    return { status: 'ready', placements, ...(tunnelOrigin ? { tunnelOrigin } : {}) };
}

export type DomainCaddyStartFirstLegsResult = Readonly<{ kind: 'ready'; legs: readonly NativeCaddyStartFirstLeg[] }>
    | Readonly<{ kind: 'unavailable' | 'conflict' | 'unknown' | 'cancelled'; reason: string; domainIds: readonly string[] }>;
type DomainContentReference = Pick<DeploymentDomainHeaderV1, 'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'>;

type DomainArtifactReader = Readonly<{
    open(artifactId: string, signal?: AbortSignal): Promise<DeploymentArtifactDocumentV1 | null>;
    openMany?(artifactIds: readonly string[], signal?: AbortSignal): Promise<readonly PromiseSettledResult<DeploymentArtifactDocumentV1 | null>[]>;
}>;
type DomainInventoryInput = DomainArtifactReader & Readonly<{
    serverId: string; environmentId: string; targetLinkId: string;
    list(request: DeploymentDomainListInputV1, signal?: AbortSignal): Promise<ReturnType<typeof DeploymentDomainListResultV1Schema.parse>>;
    signal?: AbortSignal;
}>;

export async function readDeploymentDomainInventoryForHost(input: Pick<DomainInventoryInput, 'serverId' | 'environmentId' | 'list' | 'signal'>): Promise<Readonly<{ kind: 'ready'; domains: readonly DeploymentDomainHeaderV1[] }>
    | Exclude<DomainCaddyStartFirstLegsResult, { kind: 'ready' }>> {
    const domains: DeploymentDomainHeaderV1[] = [];
    let cursor: string | undefined;
    let revision: number | undefined;
    do {
        input.signal?.throwIfAborted();
        const page = await input.list({ serverId: input.serverId, environmentId: input.environmentId,
            ...(cursor === undefined ? {} : { cursor }) }, input.signal);
        if (!page.ok) return { kind: 'unavailable', reason: page.error, domainIds: [] };
        // Desired Domain additions/edits/removal intents advance this existing
        // Environment revision. Mixed pages cannot certify a complete leg set.
        if (revision !== undefined && page.revision !== revision) return { kind: 'unavailable', reason: 'deployment_conflict', domainIds: [] };
        revision = page.revision;
        domains.push(...page.domains);
        cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return { kind: 'ready', domains };
}

async function createDomainContentReader(input: DomainInventoryInput, references: readonly DomainContentReference[]) {
    const ids = [...new Set(references.flatMap(reference => reference.contentArtifactId ?? []))];
    input.signal?.throwIfAborted();
    const batch = ids.length && input.openMany ? await input.openMany(ids, input.signal) : undefined;
    const documents = new Map(ids.flatMap((id, index) => batch?.[index] ? [[id, batch[index]] as const] : []));
    const content = new Map<string, ReturnType<typeof readDeploymentDomainArtifactV1>>();
    return async (reference: DomainContentReference) => {
        input.signal?.throwIfAborted();
        const id = reference.contentArtifactId;
        if (id === null) return readDeploymentDomainArtifactV1(reference, null);
        const key = JSON.stringify([id, reference.contentHeaderVersion, reference.contentBodyVersion]);
        const retained = content.get(key);
        if (retained) return retained;
        const document = documents.get(id);
        if (document?.status === 'rejected') throw document.reason;
        const opened = readDeploymentDomainArtifactV1(reference, document ? document.value : await input.open(id, input.signal));
        content.set(key, opened);
        return opened;
    };
}

/** Read the Domains selected by the bindings once, on the Environment's exact runtime link. */
export async function readDeploymentDomainUrlFactsForHost(input: DomainInventoryInput & Readonly<{
    sources: readonly EnvironmentVariableBindingV1['source'][];
    primaryService?: string;
    get(request: DeploymentDomainGetInputV1): Promise<DeploymentDomainMutationResultV1>;
}>): Promise<DeploymentDomainUrlFactsV1 | undefined> {
    const refuse = (errorCode: string): never => {
        throw createActionExecuteFailureError({ ok: false, errorCode, error: errorCode });
    };
    const exactIds = new Set<string>();
    let needsPrimary = false;
    for (const source of input.sources) {
        if (source.kind !== 'deploymentFact') continue;
        if (source.fact === 'domainUrl') exactIds.add(source.domainId);
        if (source.fact === 'primaryUrl') needsPrimary = true;
    }
    if (!needsPrimary && exactIds.size === 0) return undefined;
    if (needsPrimary && !input.primaryService) return refuse('reference_unavailable');

    const candidates = needsPrimary ? await (async () => {
        const inventory = await readDeploymentDomainInventoryForHost(input);
        return inventory.kind === 'ready' ? inventory.domains : refuse(inventory.reason);
    })() : await Promise.all([...exactIds].map(async domainId => {
        const row = await input.get({ serverId: input.serverId, environmentId: input.environmentId, domainId });
        if (!row.ok) return refuse(row.error);
        if (row.domain.id !== domainId) return refuse('reference_unavailable');
        return row.domain;
    }));
    const relevant = candidates.filter(domain => domain.environmentId === input.environmentId
        && isDeploymentDomainAttachedV1(domain, { runtimeTargetLinkId: input.targetLinkId })
        && domain.deletedAtMs === undefined && domain.state !== 'removing');
    const relevantIds = new Set(relevant.map(domain => domain.id));
    if ([...exactIds].some(id => !relevantIds.has(id))) return refuse('reference_unavailable');
    const read = await createDomainContentReader(input, relevant);
    const domains: DeploymentDomainUrlFactsV1['domains'] = [];
    let primaryDomainId: string | undefined;
    const openedDomains = await Promise.all(relevant.map(async domain => ({ domain, opened: await read(domain) })));
    for (const { domain, opened } of openedDomains) {
        if (!opened.ok) return refuseDeploymentArtifactRead(opened);
        const explicit = exactIds.has(domain.id);
        const target = opened.content.target;
        const primary = needsPrimary && (target.kind === undefined || target.kind === 'native') && target.service === input.primaryService;
        if (!explicit && !primary) continue;
        const url = readDeploymentDomainServingUrlV1(opened.content) ?? refuse('reference_unavailable');
        if (primary) {
            if (primaryDomainId !== undefined) return refuse('reference_unavailable');
            primaryDomainId = domain.id;
        }
        domains.push({ domainId: domain.id, revision: domain.revision, url });
    }
    if (needsPrimary && primaryDomainId === undefined) return refuse('reference_unavailable');
    return { domains, ...(primaryDomainId === undefined ? {} : { primaryDomainId }) };
}

export type TelemetryCollectorDomainEndpoint = PublicTelemetryCollectorDomainResultV1 & Readonly<{
    viaHost?: true;
    failure?: DeploymentActionFailureV1 | ActionExecuteFailure;
}>;

export type TelemetryCollectorPlacement = Readonly<{ kind: 'ready'; machineId: string; installationId: string;
    deploymentId?: string; app?: NonNullable<DeploymentDomainMachineTopologyV1['telemetryApp']> }>
    | Readonly<{ kind: 'unavailable'; reason: string }>;

/** Machine's receipt association owns placement; its opened metadata supplies
 * private native service identity. Neither fact is inferred from a Domain. */
export function readTelemetryCollectorPlacementForHost(machine: Pick<Machine, 'id' | 'installationId' | 'deploymentApp'>
    & Readonly<{ metadata: Pick<NonNullable<Machine['metadata']>, 'deploymentApp'> | null }>): TelemetryCollectorPlacement {
    if (!machine.deploymentApp) return machine.installationId ? { kind: 'ready', machineId: machine.id,
        installationId: machine.installationId } : { kind: 'unavailable', reason: 'target_mismatch' };
    const binding = machine.metadata?.deploymentApp;
    if (!binding) return { kind: 'unavailable', reason: machine.metadata === null
        ? 'machine_content_key_unavailable' : 'collector_route_unavailable' };
    return { kind: 'ready', ...machine.deploymentApp.controller, deploymentId: machine.deploymentApp.deploymentId,
        app: { environmentId: machine.deploymentApp.environmentId, ...binding } };
}

type PrivateCollectorDomainInput = DomainInventoryInput & Readonly<{
    kind?: 'privateOrigin';
    collectorMachineId: string;
    /** Expected telemetry collector binding on the Domain capture (matches selectPublicTelemetryCollectorDomainV1). */
    collector: Readonly<{ machineId: string; deploymentId?: string }>;
    observerMachineId?: string;
    observerNetworks: readonly MachinePrivateNetworkObservationV1[];
    deployment: Readonly<{ id: string; actionOperationId: string }>;
    sendChild(job: DeploymentDomainChildRpcV1): Promise<unknown>;
}>;

export type PublicCollectorDomainInput = Omit<PublicTelemetryCollectorDomainInputV1, 'domain'> & Readonly<{
    kind: 'publicHttps';
    get(request: DeploymentDomainGetInputV1, signal?: AbortSignal): Promise<DeploymentDomainMutationResultV1 | ActionExecuteFailure>;
}>;

/** Native callers observe their private origin. Platforms consume an exact settled public Domain capture. */
export async function readTelemetryCollectorDomainForHost(input: PrivateCollectorDomainInput | PublicCollectorDomainInput):
    Promise<TelemetryCollectorDomainEndpoint> {
    if (input.kind === 'publicHttps') {
        const { serverId, environmentId, domainId, signal } = input;
        signal?.throwIfAborted();
        const result = await input.get({ serverId, environmentId, domainId }, signal);
        if (!result.ok) return { kind: 'unavailable', reason: 'errorCode' in result ? result.errorCode : result.error, failure: result };
        return selectPublicTelemetryCollectorDomainV1({ ...input, domain: result.domain });
    }
    const inventory = await readDeploymentDomainInventoryForHost(input);
    if (inventory.kind !== 'ready') return { kind: 'unavailable', reason: inventory.reason };
    const candidates = inventory.domains.flatMap(domain => domain.deletedAtMs !== undefined || domain.state === 'removing' ? []
        : [{ domain, captures: (domain.placements ?? []).filter(capture => {
            const placement = capture.placement;
            if (!capture.desired || capture.listener !== 'privateOrigin' || placement.machineId !== input.collectorMachineId
                || placement.environmentId !== input.environmentId || placement.targetLinkId !== input.targetLinkId) return false;
            return input.collector.deploymentId !== undefined
                ? capture.telemetryCollector?.machineId === input.collector.machineId
                    && capture.telemetryCollector.deploymentId === input.collector.deploymentId
                : capture.telemetryCollector === undefined;
        }) }]);
    const readContent = await createDomainContentReader(input, candidates.flatMap(({ captures }) => captures.map(capture => capture.content)));
    for (const { domain, captures } of candidates) {
        for (const capture of captures) {
            const placement = capture.placement;
            const opened = await readContent(capture.content);
            if (!opened.ok) return { kind: 'unavailable', reason: opened.error };
            if (opened.content.target.kind !== 'telemetry') continue;
            const response = await input.sendChild(DeploymentDomainChildRpcV1Schema.parse({ v: 1, kind: 'domain',
                actionId: 'deployments.domains.verify', machineId: placement.machineId, installationId: placement.installationId,
                input: { serverId: input.serverId, environmentId: domain.environmentId, domainId: domain.id },
                expectedDomainRevision: domain.revision, capture, observeTopology: { environmentId: input.environmentId,
                    deploymentId: input.deployment.id, actionOperationId: input.deployment.actionOperationId } }));
            const observed = DeploymentDomainMachineTopologyV1Schema.safeParse(response);
            if (!observed.success) {
                const refusal = ActionExecuteFailureSchema.safeParse(response);
                return { kind: 'unavailable', reason: refusal.success ? refusal.data.errorCode : 'collector_route_unavailable' };
            }
            const topology = observed.data;
            if (topology.machineId !== placement.machineId || topology.installationId !== placement.installationId
                || topology.dockerEngineId !== capture.dockerEngineId) return { kind: 'unavailable', reason: 'target_mismatch' };
            const selected = selectPrivateCaddyOriginNetwork({ observerNetworks: input.observerNetworks,
                members: [{ machineId: topology.machineId, state: 'active', caddy: topology.caddy }] });
            if (selected.status !== 'ready') return { kind: 'unavailable', reason: selected.reason };
            const parsedEndpoint = new URL(`http://${selected.origins[0].endpoints[0]}`);
            const endpointHost = parsedEndpoint.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
            const sameHost = topology.machineId === input.observerMachineId
                || selected.network.addresses.some(address => address.replace(/^\[|\]$/gu, '').toLowerCase() === endpointHost);
            return sameHost ? { kind: 'ready', endpoint: parsedEndpoint.origin, viaHost: true }
                : { kind: 'ready', endpoint: parsedEndpoint.origin };
        }
    }
    return { kind: 'unavailable', reason: 'collector_route_unavailable' };
}

/** Exact retained Domain subjects whose declared backend is interrupted by this operation. */
export async function readExpectedDownDomainReferencesForHost(input: DomainInventoryInput & Readonly<{
    affectedServices: readonly string[];
}>): Promise<readonly MachineDeploymentDomainReferenceV1[] | null> {
    const inventory = await readDeploymentDomainInventoryForHost(input);
    if (inventory.kind !== 'ready') return null;
    const candidates = inventory.domains.flatMap(domain => domain.deletedAtMs !== undefined || domain.state === 'removing' ? []
        : [{ domain, captures: (domain.placements ?? []).filter(capture => capture.desired
            && capture.placement.targetLinkId === input.targetLinkId) }]);
    const readContent = await createDomainContentReader(input, candidates.flatMap(({ captures }) => captures.map(capture => capture.content)));
    const affected = new Set(input.affectedServices);
    const references: MachineDeploymentDomainReferenceV1[] = [];
    for (const { domain, captures } of candidates) {
        const placements = new Set<string>();
        for (const capture of captures) {
            const opened = await readContent(capture.content);
            if (!opened.ok) return null;
            const service = opened.content.target.service;
            if (service === undefined || !affected.has(service)) continue;
            const identity = JSON.stringify([capture.placement.machineId, capture.placement.installationId]);
            if (placements.has(identity)) continue;
            placements.add(identity);
            references.push({ environmentId: input.environmentId, targetLinkId: input.targetLinkId, domainId: domain.id,
                machineId: capture.placement.machineId, installationId: capture.placement.installationId });
        }
    }
    return references;
}


/** One finite read of the Environment's complete Domain custody. Only the native
 * owner classifies installed replica routes; edge private-origin proxies remain
 * unchanged while local replicas switch. Missing custody never means no routes. */
export async function readDomainCaddyStartFirstLegs(input: DomainInventoryInput & Readonly<{
    machineId: string; installationId: string; dockerEngineId: string; affectedServices: readonly string[];
    routes: Pick<ReturnType<typeof createNativeCaddyRoutes>, 'readStartFirstLeg'>;
}>): Promise<DomainCaddyStartFirstLegsResult> {
    const inventory = await readDeploymentDomainInventoryForHost(input);
    if (inventory.kind !== 'ready') return inventory;
    // A provider's address (Tailscale, Quick Tunnel) has no Caddy route to switch.
    const candidates = inventory.domains.filter(domain => domain.deletedAtMs === undefined && !domain.provider).map(domain => ({
        domain,
        captures: domain.placements?.length
            ? domain.placements.filter(capture => capture.placement.machineId === input.machineId) : undefined,
    }));
    const readContent = await createDomainContentReader(input, candidates.flatMap(({ domain, captures }) =>
        captures ? captures.map(capture => capture.content) : [domain]));
    const affected = new Set(input.affectedServices);
    const pendingLegs: Array<Readonly<{
        domainId: string;
        request: Parameters<typeof input.routes.readStartFirstLeg>[0];
    }>> = [];
    for (const { domain, captures } of candidates) {
        if (!captures) {
            const opened = await readContent(domain);
            if (!opened.ok) return { kind: 'unavailable', reason: opened.error, domainIds: [domain.id] };
            const service = opened.content.target.service;
            if (service !== undefined && affected.has(service)) return { kind: 'unavailable', reason: 'native_route_unavailable', domainIds: [domain.id] };
            continue;
        }
        for (const capture of captures) {
            const placement = capture.placement;
            const opened = await readContent(capture.content);
            if (!opened.ok) return { kind: 'unavailable', reason: opened.error, domainIds: [domain.id] };
            const { hostname, target: { service } } = opened.content;
            if (hostname === null || service === undefined || !affected.has(service)) continue;
            if (!capture.desired || domain.state === 'removing' || placement.targetLinkId !== input.targetLinkId
                || placement.installationId !== input.installationId || capture.dockerEngineId !== input.dockerEngineId) {
                return { kind: 'unavailable', reason: 'native_route_unavailable', domainIds: [domain.id] };
            }
            pendingLegs.push({
                domainId: domain.id,
                request: { placement,
                    route: { domainId: domain.id, domain: { ...opened.content, hostname }, listener: capture.listener,
                        ...(opened.content.basicAuth ? { basicAuth: [{ username: opened.content.basicAuth.username }] } : {}),
                        ...(capture.listener === 'public' ? { publicTls: opened.content.tls ?? { kind: 'managed' as const } } : {}) },
                    ...(input.signal ? { signal: input.signal } : {}) },
            });
        }
    }
    const observedLegs = await Promise.all(pendingLegs.map(item => input.routes.readStartFirstLeg(item.request)));
    const legs: NativeCaddyStartFirstLeg[] = [];
    for (let i = 0; i < pendingLegs.length; i++) {
        const observed = observedLegs[i]!;
        const domainId = pendingLegs[i]!.domainId;
        if (observed.kind === 'ready') legs.push(observed.leg);
        else if (observed.kind !== 'unchanged') return 'reason' in observed ? { ...observed, domainIds: [domainId] }
            : { kind: 'unavailable', reason: 'native_route_unavailable', domainIds: [domainId] };
    }
    return { kind: 'ready', legs };
}
export type DomainPrivateOrigin = Readonly<{ machineId: string; endpoints: readonly [string, ...string[]] }>;
export type DomainPrivateOriginsSelection = Readonly<{
    status: 'ready'; network: MachinePrivateNetworkObservationV1; sourceRanges: readonly string[];
    origins: readonly [DomainPrivateOrigin, ...DomainPrivateOrigin[]];
}> | DomainRouteSelectionUnavailable;

/** P21 selects a shared native network; P20 supplies its actual published
 * listeners. No public/loopback address, implicit port or inferred range. */
export function selectPrivateCaddyOriginNetwork(input: Readonly<{
    observerNetworks: readonly MachinePrivateNetworkObservationV1[];
    members: readonly DomainCaddyMemberObservation[];
}>): DomainPrivateOriginsSelection {
    const members = input.members.filter(member => member.state === 'active');
    const unavailable = members.filter(member => member.caddy.status !== 'ready').map(member => member.machineId);
    if (!members.length || unavailable.length) return { status: 'unavailable', reason: 'required_fact_unavailable', machineIds: unavailable,
        details: members.length ? { requiredFact: 'memberCaddyObservation' } : activeDomainMembersDetails };
    for (const network of input.observerNetworks) {
        if (network.state !== 'ready' || !network.networkIdentity || !network.interfaceName || !network.sourceRanges.length) continue;
        const origins: DomainPrivateOrigin[] = [];
        for (const member of members) {
            if (member.caddy.status !== 'ready') continue;
            const endpoints = [...new Set((member.caddy.privateOrigins ?? []).filter(origin =>
                origin.network.networkIdentity === network.networkIdentity
                && accessProviderRefsEqualV1(origin.network.provider, network.provider)).map(origin => origin.endpoint))];
            if (endpoints[0] !== undefined) origins.push({ machineId: member.machineId, endpoints: [endpoints[0], ...endpoints.slice(1)] });
        }
        if (origins.length === members.length) return { status: 'ready', network, sourceRanges: network.sourceRanges,
            origins: [origins[0]!, ...origins.slice(1)] };
    }
    return { status: 'unavailable', reason: 'private_scope_unenforceable', machineIds: members.map(member => member.machineId) };
}

export type EdgeCaddyDomainRouteSelection = Readonly<{
    status: 'ready'; machineId: string; nativeServer: string; route: CaddyDomainRouteInput;
}> | DomainRouteSelectionUnavailable;

/** The selected edge routes to per-Machine Caddies; each local Caddy retains
 * sole ownership of its complete replica list. This selects no ingress mode. */
export function selectEdgeCaddyDomainRoute(input: Readonly<{
    ingress: Extract<DeploymentIngressV1, { kind: 'edgeCaddy' }>;
    domainId: string; domain: CaddyDomainRouteInput['domain'];
    edge: Readonly<{ machineId: string; caddy: NativeCaddyObservationResult; privateNetworks: readonly MachinePrivateNetworkObservationV1[] }>;
    members: readonly DomainCaddyMemberObservation[];
    basicAuth?: CaddyDomainRouteInput['basicAuth']; publicTls?: CaddyDomainRouteInput['publicTls'];
}>): EdgeCaddyDomainRouteSelection {
    if (input.edge.machineId !== input.ingress.edgeMachineId || input.edge.caddy.status !== 'ready') {
        return { status: 'unavailable', reason: 'required_fact_unavailable', machineIds: [input.ingress.edgeMachineId],
            details: { requiredFact: input.edge.machineId === input.ingress.edgeMachineId ? 'publicCaddyObservation' : 'edgeCaddyMachine' } };
    }
    const publicServer = selectDomainPublicCaddyServer(input.edge);
    if (publicServer.status !== 'ready') return publicServer;
    const selected = selectPrivateCaddyOriginNetwork({ observerNetworks: input.edge.privateNetworks, members: input.members });
    if (selected.status !== 'ready') return selected;
    const [first, ...others] = selected.origins;
    return { status: 'ready', machineId: input.edge.machineId, nativeServer: publicServer.nativeServer,
        route: { domainId: input.domainId, domain: input.domain, listener: 'public', privateSourceRanges: [],
            upstreams: { kind: 'privateOrigins', endpoints: [first.endpoints[0], ...first.endpoints.slice(1), ...others.flatMap(origin => origin.endpoints)] },
            ...(input.basicAuth ? { basicAuth: input.basicAuth } : {}),
            ...(input.publicTls ? { publicTls: input.publicTls } : {}) } };
}
