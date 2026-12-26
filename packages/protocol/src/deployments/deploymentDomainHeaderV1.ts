import { z } from '../zodRuntimePolicy.js';
import { ActionOperationAddressV1Schema } from '../actions/operations/addressV1.js';
import { CanonicalHttpOriginSchema } from '../http/canonicalHttpOrigin.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { DeploymentArtifactContentReferenceV1Schema, hasDeploymentContentUnlessRemovedV1,
    RetainedDeploymentArtifactContentReferenceV1Schema } from './deploymentArtifactContentReferenceV1.js';
import { DeploymentDomainNativeRequiredFactV1Schema } from './deploymentDomainRequiredFactV1.js';
import { DeploymentIdentifierV1Schema as id, DeploymentRevisionV1Schema as revision,
    DeploymentTimestampV1Schema as timestamp } from './deploymentIdentifiersV1.js';
import { HealthCheckResultV1Schema } from './healthCheckV1.js';

export const NativeCaddyRoutePlacementV1Schema = lazyZodSchema(() => z.strictObject({
    serverId: id, accountId: id, environmentId: id, targetLinkId: id, domainId: id,
    machineId: id, installationId: id, actionOperationId: id, requestId: id, nativeServer: id,
}));
export type NativeCaddyRoutePlacement = z.infer<typeof NativeCaddyRoutePlacementV1Schema>;

/** Current desired and unresolved native custody only; removed predecessors are discarded on settlement. */
export const DeploymentDomainPlacementV1Schema = lazyZodSchema(() => z.strictObject({
    placement: NativeCaddyRoutePlacementV1Schema, content: DeploymentArtifactContentReferenceV1Schema, desired: z.boolean(),
    listener: z.enum(['privateOrigin', 'public']), dockerEngineId: z.optional(id),
    /** The selected App enrollment admitted for this collector origin. Earlier captures have no binding. */
    telemetryCollector: z.optional(z.strictObject({ machineId: id, deploymentId: id })),
    /** Decided once by the Domain owner at removal admission for the Environment's shared tunnel. */
    retireSharedTunnel: z.optional(z.boolean()),
    environmentContent: z.optional(DeploymentArtifactContentReferenceV1Schema),
    targetLinkContent: z.optional(DeploymentArtifactContentReferenceV1Schema),
}));
export type DeploymentDomainPlacementV1 = z.infer<typeof DeploymentDomainPlacementV1Schema>;
/** Installation-signed, last-observed facts; no addresses, route material or reachability claim. */
export const DeploymentDomainNetworkExposureV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('ready'), listener: z.enum(['privateOrigin', 'public']),
        listeners: z.array(z.strictObject({ tls: z.boolean(), automaticHttpsDisabled: z.boolean(),
            endpoints: z.array(z.strictObject({ audience: z.enum(['loopback', 'privateNetwork', 'wildcard', 'other']),
                hostPort: z.number().check(z.int(), z.positive()),
                containerPort: z.number().check(z.int(), z.positive()), protocol: z.literal('tcp') })) })),
        localOrigin: z.boolean(), fallback: z.boolean() }),
    z.strictObject({ kind: z.literal('unavailable'), reason: id,
        requiredFact: z.optional(DeploymentDomainNativeRequiredFactV1Schema),
        remedy: z.optional(z.string().check(z.trim(), z.minLength(1))) }),
]));
export type DeploymentDomainNetworkExposureV1 = z.infer<typeof DeploymentDomainNetworkExposureV1Schema>;
/** Semantic DNS facts only: observation clocks must not turn equal verification into a write. */
export const deploymentDomainDnsHealthV1Schema = () => z.pick(HealthCheckResultV1Schema, { status: true, cause: true, evidence: true });
export const deploymentDomainAnalyticsOriginV1Schema = () => z.optional(CanonicalHttpOriginSchema.check(z.startsWith('https://')));

export const DeploymentDomainStateV1Schema = lazyZodSchema(() => z.enum([
    'pending', 'applying', 'active', 'warning', 'failed', 'removing',
]));

/** A provider Domain is controlled here; it has no fabricated Caddy destination. */
const domainInstalledMachine = () => z.strictObject({ machineId: id, installationId: id });
export const DeploymentDomainProviderPlacementV1Schema = lazyZodSchema(() => z.strictObject({
    serverId: id, accountId: id, environmentId: id, targetLinkId: id, domainId: id,
    controller: domainInstalledMachine(), actionOperationId: id, requestId: id,
    workload: z.optional(domainInstalledMachine()),
}));

/** Source-admitted metadata records a reference, not current private-body access. */
export const DeploymentDomainHeaderV1Schema = lazyZodSchema(() => z.strictObject({
    v: z.literal(1), id, environmentId: id, targetLinkId: id, revision,
    state: DeploymentDomainStateV1Schema, ...RetainedDeploymentArtifactContentReferenceV1Schema.shape,
    createdByAccountId: id, observedAtMs: z.optional(timestamp),
    placements: z.optional(z.array(DeploymentDomainPlacementV1Schema)),
    provider: z.optional(z.literal(true)), providerPlacement: z.optional(DeploymentDomainProviderPlacementV1Schema),
    /** Exact admitted controller operation; absent for legacy captures without execution custody. */
    operationAddress: z.optional(ActionOperationAddressV1Schema),
    dnsHealth: z.optional(deploymentDomainDnsHealthV1Schema()),
    analyticsOrigin: deploymentDomainAnalyticsOriginV1Schema(),
    routedReplicas: z.optional(z.strictObject({ source: z.literal('recordedTopology'),
        count: z.number().check(z.int(), z.nonnegative()),
        replicas: z.array(z.strictObject({ machineId: id, installationId: id, containerName: id })),
    })),
    networkExposure: z.optional(z.array(z.strictObject({ machineId: id, installationId: id, nativeServer: id,
        listener: z.enum(['privateOrigin', 'public']), observation: DeploymentDomainNetworkExposureV1Schema }))),
    createdAtMs: timestamp, updatedAtMs: timestamp, deletedAtMs: z.optional(timestamp),
}).check(z.refine(hasDeploymentContentUnlessRemovedV1, { message: 'A live Domain requires content.' })));
export type DeploymentDomainHeaderV1 = z.infer<typeof DeploymentDomainHeaderV1Schema>;
