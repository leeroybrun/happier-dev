import { z } from '../zodRuntimePolicy.js';
import type { ActionFailureCauseV1 } from '../actions/actionExecutionResult.js';
import { DEPLOYMENT_DOMAIN_ARTIFACT_KIND_V1 } from '../artifacts/deploymentArtifactKindsV1.js';
import type { DeploymentAppMachineAssociationV1 } from '../machines/enrollmentV1.js';
import { readDeploymentArtifactContentV1, type RetainedDeploymentArtifactContentReferenceV1, type DeploymentArtifactDocumentV1,
    type DeploymentArtifactReadResultV1 } from './deploymentArtifactContentReferenceV1.js';
import type { DeploymentDomainHeaderV1 } from './deploymentDomainHeaderV1.js';
import { CloudflareTunnelConnectorsPerMachineV1Schema } from './cloudflareTunnelConnectorsV1.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { AccessProviderSelectionV1Schema, type AccessProviderSelectionV1 } from '../plugins/contributions/accessProviderSelection.js';
import { isRecord } from '../common/records.js';
import { MachineCaddyPrivateBindingV1Schema } from '../machines/setup/machineFirewallV1.js';
import { DeploymentDomainHealthCheckV1Schema } from './deploymentDomainHealthCheckV1.js';
import { DeploymentTextV1Schema as text } from './deploymentTextV1.js';
import { DeploymentIdentifierV1Schema, DeploymentRevisionV1Schema } from './deploymentIdentifiersV1.js';
import { DeploymentDomainProviderResultV1Schema, DeploymentDomainProviderZoneV1Schema,
    DeploymentDomainTemporaryProviderObservationV1Schema,
    DeploymentDomainTunnelOwnershipV1Schema } from './deploymentDomainProviderResultV1.js';
export { DeploymentDomainProviderResultV1Schema, type DeploymentDomainProviderResultV1 } from './deploymentDomainProviderResultV1.js';

const path = z.string().check(z.startsWith('/'));

/** Nonsecret Domain values and their provenance captured for an admitted deployment. */
export const DeploymentDomainUrlFactsV1Schema = lazyZodSchema(() => z.strictObject({
    primaryDomainId: z.optional(DeploymentIdentifierV1Schema),
    domains: z.array(z.strictObject({
        domainId: DeploymentIdentifierV1Schema,
        revision: DeploymentRevisionV1Schema,
        url: z.url({ protocol: /^https?$/u }),
    })).check(z.minLength(1)),
}).check(z.refine(({ primaryDomainId, domains }) => {
    const ids = new Set(domains.map(domain => domain.domainId));
    return ids.size === domains.length && (primaryDomainId === undefined || ids.has(primaryDomainId));
})));
export type DeploymentDomainUrlFactsV1 = z.infer<typeof DeploymentDomainUrlFactsV1Schema>;

export const DeploymentDomainNativeTargetV1Schema = lazyZodSchema(() => z.strictObject({
    service: text, kind: z.optional(z.literal('native')),
    containerPort: z.number().check(z.int(), z.minimum(1), z.maximum(65535)),
    path: z.optional(path), redirectTo: z.optional(text),
}));
const domainAuthoredContent = () => ({
    hostname: z.nullable(text),
    addressKind: z.optional(z.enum(['generatedCaddy', 'wildcardChild'])),
    target: z.union([DeploymentDomainNativeTargetV1Schema,
    z.strictObject({ kind: z.literal('telemetry'), service: z.optional(z.never()), containerPort: z.optional(z.never()),
        path: z.optional(z.never()), redirectTo: z.optional(z.never()) }),
    z.strictObject({ kind: z.literal('provider'), zone: z.optional(DeploymentDomainProviderZoneV1Schema), service: z.optional(z.never()), containerPort: z.optional(z.never()),
        path: z.optional(z.never()), redirectTo: z.optional(z.never()) })]),
    providerObservation: z.optional(DeploymentDomainProviderResultV1Schema),
    healthCheck: z.optional(DeploymentDomainHealthCheckV1Schema),
    ingress: z.optional(AccessProviderSelectionV1Schema),
    cloudflarePreparation: z.optional(z.strictObject({
        tunnelId: text,
        tunnelOwnership: z.optional(DeploymentDomainTunnelOwnershipV1Schema),
        owned: z.array(z.strictObject({ hostname: text, path: z.optional(path), expectedService: text })),
        dnsOwnership: z.array(z.strictObject({ hostname: text, recordId: text })),
        connectorsPerMachine: z.optional(CloudflareTunnelConnectorsPerMachineV1Schema),
        connectors: z.optional(z.array(z.strictObject({ machineId: text, installationId: text,
            imageRef: text, version: text, networkName: text, grantRef: text }))),
    })),
    tls: z.optional(z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('managed') }),
        z.strictObject({ kind: z.literal('custom') }),
    ])),
    basicAuth: z.optional(z.strictObject({ username: text })),
    maintenancePage: z.optional(z.boolean()),
});
const supportsMaintenancePage = (content: { target: { kind?: string }; maintenancePage?: boolean }) =>
    content.maintenancePage === undefined || content.target.kind === undefined || content.target.kind === 'native';
type TemporaryWorkloadContent = {
    target: z.output<ReturnType<typeof domainAuthoredContent>['target']>;
    addressKind?: unknown;
    healthCheck?: unknown;
    ingress?: AccessProviderSelectionV1;
    cloudflarePreparation?: unknown;
    tls?: unknown;
    basicAuth?: unknown;
    maintenancePage?: unknown;
};
/** Workload placement is public routing metadata, while service, port and provider choice stay in Domain content. */
export function readDeploymentDomainTemporaryMachineIdV1(content: TemporaryWorkloadContent): string | undefined {
    if (!content.ingress || !('kind' in content.ingress.provider) || content.ingress.credentialRefs.length
        || content.target.kind === 'provider' || content.target.kind === 'telemetry' || content.target.path || content.target.redirectTo
        || content.target.service === undefined || content.target.containerPort === undefined
        || content.addressKind !== undefined || content.healthCheck !== undefined || content.cloudflarePreparation !== undefined
        || content.tls !== undefined || content.basicAuth !== undefined || content.maintenancePage !== undefined) return undefined;
    const config = content.ingress.config;
    if (!isRecord(config) || Object.keys(config).length !== 1) return undefined;
    const machineId = text.safeParse(config.machineId);
    return machineId.success ? machineId.data : undefined;
}
const hasValidDomainHostname = (content: TemporaryWorkloadContent & {
    hostname: string | null;
    providerObservation?: unknown;
}) => content.addressKind !== undefined
    ? content.hostname !== null && (content.target.kind === undefined || content.target.kind === 'native')
    : content.hostname !== null || readDeploymentDomainTemporaryMachineIdV1(content) !== undefined || (
    content.target.kind === 'provider' && !content.target.zone && !content.providerObservation
    && !content.healthCheck && !content.ingress && !content.cloudflarePreparation && !content.tls && !content.basicAuth
);

export const DeploymentDomainAuthoredContentV1Schema = lazyZodSchema(() =>
    z.strictObject(domainAuthoredContent()).check(z.refine(content => hasValidDomainHostname(content), { message: 'Only a provider-assigned Domain can await its hostname.' }),
        z.refine(supportsMaintenancePage, { message: 'Maintenance pages require a native service Domain.' })));

/** Settlement is kept only in the protected Artifact body. */
const DeploymentDomainPrivatePlacementBindingV1Schema = lazyZodSchema(() => z.strictObject({
    machineId: text, installationId: text, dockerEngineId: text, nativeServer: text,
    binding: MachineCaddyPrivateBindingV1Schema,
}).check(z.refine(({ binding }) => binding.exposure.exposure === 'privateNetwork',
    { message: 'A saved private placement requires a private network binding.' })));
export const DeploymentDomainContentV1Schema = lazyZodSchema(() => z.strictObject({
    ...domainAuthoredContent(),
    privatePlacementBindings: z.optional(z.array(DeploymentDomainPrivatePlacementBindingV1Schema)),
    temporaryProviderObservation: z.optional(DeploymentDomainTemporaryProviderObservationV1Schema),
}).check(z.refine(content => hasValidDomainHostname(content), { message: 'Only a provider-assigned Domain can await its hostname.' }),
    z.refine(supportsMaintenancePage, { message: 'Maintenance pages require a native service Domain.' }),
    z.refine(content => content.privatePlacementBindings === undefined
        || content.target.kind !== 'provider' && content.hostname !== null && content.temporaryProviderObservation === undefined,
    { message: 'Provider Domains have no native private placements.' }),
    z.refine(content => content.temporaryProviderObservation === undefined
        || content.hostname !== null && content.providerObservation !== undefined
            && readDeploymentDomainTemporaryMachineIdV1(content) !== undefined),
    z.refine(content => {
        const bindings = content.privatePlacementBindings ?? [];
        const placements = bindings.map(({ machineId, installationId, dockerEngineId, nativeServer }) =>
            JSON.stringify([machineId, installationId, dockerEngineId, nativeServer]));
        return new Set(placements).size === placements.length;
    }, { message: 'A placement can hold only one settled private binding.' })));
export type DeploymentDomainContentV1 = z.infer<typeof DeploymentDomainContentV1Schema>;

/** Syntax only: DNS resolution and native routing retain their own observations. */
export function readDeploymentDomainHostnameV1(value: unknown): string | null {
    const parsed = text.safeParse(value);
    if (!parsed.success) return null;
    try {
        const hostname = parsed.data;
        if (/[\s/%\\?#@:]/u.test(hostname) || hostname.includes('*')) return null;
        const address = new URL(`https://${hostname}`);
        if (address.port || address.username || address.password || address.pathname !== '/' || address.search || address.hash) return null;
        // The URL parser canonicalizes IDNs and IPv4 but also accepts punctuation that a DNS label cannot contain.
        const normalized = address.hostname.replace(/\.$/, '');
        return normalized.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))
            ? normalized : null;
    } catch { return null; }
}

/** A Domain's address as a URL's host. Only a temporary provider can assign an HTTPS port; every other name carries none. */
export function readDeploymentDomainAddressV1(content: TemporaryWorkloadContent & { hostname: string | null }): string | null {
    const assigned = /^([^:]+):([1-9]\d{0,4})$/u.exec(content.hostname ?? '');
    if (!assigned || readDeploymentDomainTemporaryMachineIdV1(content) === undefined) return readDeploymentDomainHostnameV1(content.hostname);
    const hostname = readDeploymentDomainHostnameV1(assigned[1]);
    return hostname && Number(assigned[2]) <= 65_535 ? `${hostname}:${assigned[2]}` : null;
}

/** The configured ingress address remains the address even when that route redirects. */
export function readDeploymentDomainServingUrlV1(content: unknown): string | null {
    const parsed = DeploymentDomainContentV1Schema.safeParse(content);
    if (!parsed.success) return null;
    try {
        const host = readDeploymentDomainAddressV1(parsed.data);
        if (!host) return null;
        const address = new URL(`https://${host}`);
        address.pathname = parsed.data.target.path ?? '/';
        return address.href;
    } catch { return null; }
}

export function readDeploymentDomainArtifactV1(reference: RetainedDeploymentArtifactContentReferenceV1, artifact: DeploymentArtifactDocumentV1 | null):
    DeploymentArtifactReadResultV1<DeploymentDomainContentV1> {
    return readDeploymentArtifactContentV1(reference, artifact, DEPLOYMENT_DOMAIN_ARTIFACT_KIND_V1, DeploymentDomainContentV1Schema);
}

/** An installation consumes only its own saved connector. */
export function readDeploymentDomainCloudflareConnectorV1(content: DeploymentDomainContentV1,
    target: Readonly<{ machineId: string; installationId: string }>) {
    const prepared = content.cloudflarePreparation;
    const connector = prepared?.connectors?.find(item => item.machineId === target.machineId && item.installationId === target.installationId);
    return prepared && connector ? { prepared, connector } : undefined;
}

/** A prepared tunnel can serve public HTTPS through a private Caddy listener. */
export function hasPublicTelemetryCollectorIngressV1(content: DeploymentDomainContentV1,
    origin: Readonly<{ machineId: string; installationId: string }>, hasPublicListener: boolean): boolean {
    return hasPublicListener || readDeploymentDomainCloudflareConnectorV1(content, origin)?.prepared.owned
        .some(route => route.hostname === content.hostname) === true;
}

export type PublicTelemetryCollectorDomainInputV1 = Readonly<{
    serverId: string; environmentId: string; targetLinkId: string; domainId: string;
    collector: Pick<DeploymentAppMachineAssociationV1, 'deploymentId' | 'controller'> & Readonly<{ machineId: string }>;
    domain: DeploymentDomainHeaderV1 | null;
    open(artifactId: string, signal?: AbortSignal): Promise<DeploymentArtifactDocumentV1 | null>;
    signal?: AbortSignal;
}>;

export type PublicTelemetryCollectorDomainResultV1 = Readonly<{ kind: 'ready'; endpoint: string }>
    | Readonly<{ kind: 'unavailable'; reason: string;
        state?: DeploymentDomainHeaderV1['state'] | 'unbound' | 'private_only';
        failureCause?: ActionFailureCauseV1 }>;

/** Use an already admitted Domain row and open its exact collector capture at the caller's existing Artifact boundary. */
export async function selectPublicTelemetryCollectorDomainV1(input: PublicTelemetryCollectorDomainInputV1):
    Promise<PublicTelemetryCollectorDomainResultV1> {
    const { domain, serverId, environmentId, targetLinkId, domainId, collector, signal } = input;
    signal?.throwIfAborted();
    if (!domain) return { kind: 'unavailable', reason: 'deployment_unavailable' };
    if (domain.id !== domainId || domain.environmentId !== environmentId || domain.targetLinkId !== targetLinkId)
        return { kind: 'unavailable', reason: 'target_mismatch' };
    if (domain.deletedAtMs !== undefined) return { kind: 'unavailable', reason: 'deployment_unavailable' };
    if (domain.state !== 'active' && domain.state !== 'warning')
        return { kind: 'unavailable', reason: 'collector_route_unavailable', state: domain.state };
    const placements = domain.placements?.filter(({ desired, placement }) => desired && placement.serverId === serverId
        && placement.environmentId === environmentId && placement.domainId === domainId && placement.targetLinkId === targetLinkId) ?? [];
    const origin = placements.find(({ listener, placement }) => listener === 'privateOrigin'
        && placement.machineId === collector.controller.machineId && placement.installationId === collector.controller.installationId);
    if (!origin) return { kind: 'unavailable', reason: 'target_mismatch' };
    const publicListener = placements.find(({ listener }) => listener === 'public');
    if (domain.state === 'warning') {
        const exposure = (capture: typeof origin) => domain.networkExposure?.find(item =>
            item.listener === capture.listener && item.nativeServer === capture.placement.nativeServer
            && item.machineId === capture.placement.machineId && item.installationId === capture.placement.installationId)?.observation;
        const privateExposure = exposure(origin);
        const publicExposure = publicListener && exposure(publicListener);
        if (privateExposure?.kind !== 'unavailable' || privateExposure.reason !== 'private_scope_unenforceable'
            || publicExposure?.kind !== 'ready' || publicExposure.listener !== 'public' || !publicExposure.localOrigin
            || domain.dnsHealth?.status !== 'up')
            return { kind: 'unavailable', reason: 'collector_route_unavailable', state: domain.state };
    }
    if (!origin.telemetryCollector) return { kind: 'unavailable', reason: 'collector_route_unavailable', state: 'unbound' };
    if (origin.telemetryCollector.machineId !== collector.machineId || origin.telemetryCollector.deploymentId !== collector.deploymentId)
        return { kind: 'unavailable', reason: 'target_mismatch' };
    signal?.throwIfAborted();
    const opened = readDeploymentDomainArtifactV1(origin.content, await input.open(origin.content.contentArtifactId, signal));
    if (!opened.ok) return { kind: 'unavailable', reason: opened.error, failureCause: opened.failureCause };
    const content = opened.content;
    if (content.target.kind !== 'telemetry') return { kind: 'unavailable', reason: 'target_mismatch' };
    if (!hasPublicTelemetryCollectorIngressV1(content, origin.placement, publicListener !== undefined))
        return { kind: 'unavailable', reason: 'collector_route_unavailable', state: 'private_only' };
    const endpoint = readDeploymentDomainServingUrlV1(content);
    return endpoint ? { kind: 'ready', endpoint } : { kind: 'unavailable', reason: 'deployment_content_unavailable' };
}
