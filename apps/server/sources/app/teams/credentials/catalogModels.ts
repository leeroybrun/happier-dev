import { z } from 'zod/mini';
import { TeamCredentialResourceReadInputV1Schema, TeamCredentialResourceEntitledPageV1Schema, type TeamCredentialResourceDiscoverInputV1 } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { admitTeamCredentialSourceModelRowsV1, type TeamCredentialSourceModelProjectionFailureV1 } from '@happier-dev/protocol/rpc/providers';
import { isSharedConnectionRefusalCodeV1 } from '@happier-dev/protocol/providers/sharedConnectionRefusalV1';
import { isTeamCredentialShareProjectionRefusalV1 } from '@happier-dev/protocol/rpc/providers';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import type { Fastify } from '@/app/api/types';
import { readTeamCredentialBrokerPoolCandidateMachineIds } from './brokerPlacementResolver';
import type { TeamCredentialCatalogReadinessProjection } from './brokerReadiness';
import {
    isTeamCredentialModelAllowed,
    projectAdmittedTeamCredentialProviderModels,
    projectTeamCredentialSourceCatalogQuery,
    selectPoolBackedTeamCredentialProviderModels,
    type TeamCredentialSourceModelObservation,
} from './providerModelProjection';
import { readManagedNativeCredentialQualification } from '@/app/machines/managed/credentialDeliveryAdmission';

type CatalogApplication = NonNullable<z.infer<typeof TeamCredentialResourceReadInputV1Schema>['application']>;
type CatalogProjection = TeamCredentialCatalogReadinessProjection & Pick<TeamCredentialResourceDiscoverInputV1, 'brokerModel'>;
type NativeQualificationByMachine = Map<string, ReturnType<typeof readManagedNativeCredentialQualification>>;

/** What one catalog request reads once and shares between its applications. */
type SharedCatalogReads = Readonly<{
    nativeQualificationByMachine: NativeQualificationByMachine;
    projectionByKey: Map<string, Promise<TeamCredentialSourceModelObservation | null>>;
    /** Agents asking with several applications: their connection answers once, with all it offers. */
    multiApplicationAgents: ReadonlySet<string>;
}>;

type ConnectionKeyFailure = 'provider_secret_unavailable' | 'provider_secret_missing';

function readConnectionKeyFailure(failure: TeamCredentialSourceModelProjectionFailureV1): ConnectionKeyFailure | null {
    const code = failure.error?.code;
    return code === 'provider_secret_unavailable' || code === 'provider_secret_missing' ? code : null;
}

function createSharedCatalogReads(applications: readonly CatalogApplication[]): SharedCatalogReads {
    const agents = applications.map(application => application.agentTargetKey);
    return { nativeQualificationByMachine: new Map(), projectionByKey: new Map(),
        multiApplicationAgents: new Set(agents.filter((agent, index) => agents.indexOf(agent) !== index)) };
}

export async function projectTeamCredentialCatalogApplications(
    app: Pick<Fastify, 'forwardRpcForUser'>,
    result: CatalogProjection,
    applications: readonly CatalogApplication[],
) {
    const reads = createSharedCatalogReads(applications);
    return await Promise.all(applications.map(application => {
        // Each application projector owns its mutable rows and refusals.
        const page = { nextCursor: result.page.nextCursor, resources: result.page.resources.map(resource => ({
            ...resource,
            providerModels: [...resource.providerModels],
            ...(result.unavailableNativeResourceIds.has(resource.id) ? {
                deliveryUnavailableReason: 'provider_credential_transport_unavailable' as const,
                recoveryAction: 'choose_another_resource' as const,
            } : {}),
        })) };
        return result.projectionRequests.length > 0
            ? projectTeamCredentialCatalogModels(app, { ...result, page }, application, reads)
            : page;
    }));
}

export async function projectTeamCredentialCatalogModels(
    app: Pick<Fastify, 'forwardRpcForUser'>,
    result: CatalogProjection,
    application: CatalogApplication,
    reads: SharedCatalogReads = createSharedCatalogReads([application]),
) {
    const resourcesById = new Map(result.page.resources.map(resource => [resource.id, resource] as const));
    const { presenceByAccount, poolSnapshots } = result.brokerReadiness;
    type ProjectionFailureReason = TeamCredentialSourceModelProjectionFailureV1['reason'] | 'catalog_empty' | 'provider_model_not_found' | ConnectionKeyFailure;
    type ProjectionFailure = ProjectionFailureReason | NonNullable<TeamCredentialSourceModelProjectionFailureV1['readiness']>;
    const projectionFailuresByResourceId = new Map<string, ProjectionFailure[]>();
    await Promise.all(result.projectionRequests.map(async projectionRequest => {
        const resource = resourcesById.get(projectionRequest.resourceId);
        if (!resource) return;
        const modelId = projectionRequest.deliveryMode === 'brokered' && result.brokerModel?.resourceId === resource.id
            ? result.brokerModel.modelId : undefined;
        if (modelId && !isTeamCredentialModelAllowed(projectionRequest.allowedModelIds, modelId)) return;
        if (projectionRequest.deliveryMode === 'vendor-native') {
            const target = projectionRequest.nativeTarget;
            if (!target) {
                resource.deliveryUnavailableReason = 'provider_credential_transport_unavailable';
                resource.recoveryAction = 'choose_another_resource';
                return;
            }
            let qualified = reads.nativeQualificationByMachine.get(target.machine.id);
            if (!qualified) {
                qualified = readManagedNativeCredentialQualification(app, target);
                reads.nativeQualificationByMachine.set(target.machine.id, qualified);
            }
            const qualification = await qualified;
            if (qualification !== 'supported') {
                const unavailable = qualification === 'unavailable';
                resource.deliveryUnavailableReason = unavailable ? 'provider_catalog_unavailable' : 'provider_credential_transport_unavailable';
                resource.recoveryAction = unavailable ? 'retry' : 'choose_another_resource';
                return;
            }
        }
        const poolSnapshot = projectionRequest.deliveryMode === 'brokered' && projectionRequest.brokerPoolId
            ? await (async () => {
                const snapshot = poolSnapshots.get(`${projectionRequest.custodianAccountId}\u0000${projectionRequest.brokerPoolId}`);
                return snapshot ? { ok: true as const, value: snapshot } : null;
            })()
            : null;
        const machineIds = projectionRequest.deliveryMode === 'vendor-native'
            ? [projectionRequest.nativeTarget!.controller.machineId]
            : projectionRequest.deliveryMode === 'direct'
            ? await (async () => {
                const presence = await presenceByAccount.get(projectionRequest.custodianAccountId)!;
                return presence.state !== 'unavailable' ? [...presence.machineIds] : [];
            })()
            : projectionRequest.brokerMachineId
                ? [projectionRequest.brokerMachineId]
                : poolSnapshot?.ok
                    ? readTeamCredentialBrokerPoolCandidateMachineIds(poolSnapshot.value)
                    : [];
        // A saved connection names each application on its own rows, which the projector below matches exactly.
        // Connected accounts and native sources resolve through the application and are still asked with it.
        const askOnceForAgent = projectionRequest.source.kind === 'provider_connection'
            && projectionRequest.deliveryMode !== 'vendor-native'
            && reads.multiApplicationAgents.has(application.agentTargetKey);
        const sourceQuery = projectTeamCredentialSourceCatalogQuery(projectionRequest.source,
            projectionRequest.deliveryMode === 'brokered' ? { ...projectionRequest, modelId } : undefined);
        const readProjection = async (machineId: string) => {
            const rpcKey = JSON.stringify([projectionRequest.custodianAccountId, machineId,
                projectionRequest.source, askOnceForAgent ? application.agentTargetKey : application,
                projectionRequest.deliveryMode, sourceQuery.connectedPoolShare,
                projectionRequest.deliveryMode === 'vendor-native' ? [projectionRequest.resourceId, projectionRequest.resourceRevision] : null]);
            let rpc = reads.projectionByKey.get(rpcKey);
            if (!rpc) {
                rpc = app.forwardRpcForUser({
                    userId: projectionRequest.custodianAccountId,
                    method: `${machineId}:${RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION}`,
                    params: {
                        machineId,
                        agentTargetKey: application.agentTargetKey,
                        ...(askOnceForAgent ? {} : { application }),
                        sourceCatalog: true,
                        ...(projectionRequest.deliveryMode === 'vendor-native'
                            ? { nativeSource: { resourceId: projectionRequest.resourceId,
                                expectedResourceRevision: projectionRequest.resourceRevision }, refreshPolicy: 'current_only' as const } : {}),
                        ...(poolSnapshot?.ok && !sourceQuery.connectedPoolShare?.modelId ? { refreshPolicy: 'current_only' as const } : {}),
                        ...(projectionRequest.deliveryMode === 'direct' ? { includeDirectMaterialization: true as const } : {}),
                        ...sourceQuery,
                    },
                }).then(outcome => outcome.ok ? admitTeamCredentialSourceModelRowsV1(outcome.result) : null, () => null);
                reads.projectionByKey.set(rpcKey, rpc);
            }
            const observation = await rpc;
            if (!observation) return { machineId, models: [], sourcePresentation: null, failure: 'projection_unavailable' as const };
            const projection = projectAdmittedTeamCredentialProviderModels({
                resourceId: projectionRequest.resourceId,
                teamId: projectionRequest.teamId,
                resourceRevision: projectionRequest.resourceRevision,
                agentTargetKey: application.agentTargetKey,
                application,
                allowedModelIds: modelId ? [modelId] : projectionRequest.allowedModelIds,
                source: projectionRequest.source,
                deliveryMode: projectionRequest.deliveryMode,
                directMaterialReferences: projectionRequest.directMaterialReferences,
            }, observation);
            return {
                machineId,
                models: [...projection.models],
                failure: projection.status === 'unavailable'
                    ? projection.readiness ?? (modelId && projection.error?.code === 'provider_model_not_found' ? 'provider_model_not_found' as const
                        : readConnectionKeyFailure(projection) ?? projection.reason)
                    : null,
                sourcePresentation: projection.status === 'success' ? projection.sourcePresentation ?? null : null,
            };
        };
        const projections: Awaited<ReturnType<typeof readProjection>>[] = [];
        if (projectionRequest.deliveryMode === 'direct') {
            // A custodian can have many online Machines. Preserve the union of
            // their model offers without opening all RPCs for this source at once.
            for (const machineId of machineIds) projections.push(await readProjection(machineId));
        } else {
            projections.push(...await Promise.all(machineIds.map(readProjection)));
        }
        const projectedModels = poolSnapshot?.ok
            ? selectPoolBackedTeamCredentialProviderModels({
                members: poolSnapshot.value.members,
                availableMachineIds: poolSnapshot.value.availableMachineIds,
                candidates: projections.flatMap(({ machineId, models }) => models.map(model => ({ machineId, model }))),
                requestKey: `credential-catalog\u0000${projectionRequest.resourceId}\u0000${projectionRequest.resourceRevision}`,
            })
            : projections.flatMap(projection => projection.models);
        const models = new Map<string, (typeof resource.providerModels)[number]>();
        for (const model of [...resource.providerModels, ...projectedModels]) {
            const key = [model.selection.modelId, model.sourceRevision,
                model.selection.deliveryMode,
                model.application.agentTargetKey, model.application.implementationIdentity.pluginId,
                model.application.implementationIdentity.localId, model.application.endpointTemplateId,
                model.application.protocol].join('\u0000');
            models.set(key, model);
        }
        resource.providerModels = [...models.values()];
        if (projectedModels.length === 0) {
            const reasons: ProjectionFailure[] = projections.length === 0
                ? ['projection_unavailable']
                : projections.map(projection => projection.failure ?? 'catalog_empty');
            const current = projectionFailuresByResourceId.get(resource.id) ?? [];
            projectionFailuresByResourceId.set(resource.id, [...current, ...reasons]);
        }
        const sourcePresentation = projections.find(projection => projection.sourcePresentation !== null)?.sourcePresentation;
        if (sourcePresentation && resource.providerModels.length > 0) resource.sourcePresentation = sourcePresentation;
    }));
    for (const resource of resourcesById.values()) {
        // Live catalog observations never clear a configured allowance or
        // an independently observed structural source/entitlement refusal.
        if (resource.readiness.kind !== 'available'
            && resource.readiness.kind !== 'broker_unavailable'
            && !(resource.readiness.kind === 'source_unavailable'
                && result.projectionRequests.some(request => request.resourceId === resource.id
                    && request.source.kind === 'provider_connection'))) continue;
        const reasons = projectionFailuresByResourceId.get(resource.id);
        if (reasons?.includes('connected_service_credential_reconnect_required')) {
            resource.providerModels = [];
            resource.readiness = { kind: 'source_unavailable', reason: 'connected_service_credential_reconnect_required' };
            resource.recoveryAction = 'source_owner_action';
            continue;
        }
        // Current direct material keeps a row available only when the row can
        // still be presented: an available row with no model rows needs a
        // source presentation, which a failed Provider observation cannot supply.
        if (resource.providerModels.some(model => model.availability === 'available')
            || (resource.mayReceiveDirect && resource.directMaterialState === 'current'
                && (resource.providerModels.length > 0 || resource.sourcePresentation !== null))) {
            resource.readiness = { kind: 'available' };
            resource.recoveryAction = null;
            delete resource.deliveryUnavailableReason;
        } else if (resource.providerModels.length === 0) {
            if (!reasons?.length) continue;
            const limits = reasons.filter(reason => typeof reason !== 'string');
            if (limits.length > 0) {
                const reset = limits.flatMap(limit => limit.resetsAtUtc ? [limit.resetsAtUtc] : []).sort()[0];
                const metric = limits.find(limit => limit.metric !== undefined)?.metric;
                resource.readiness = { kind: 'limit_reached', ...(metric ? { metric } : {}), ...(reset ? { resetsAtUtc: reset } : {}) };
                resource.recoveryAction = 'retry';
                delete resource.deliveryUnavailableReason;
                continue;
            }
            const otherReasons = reasons.filter(reason => typeof reason === 'string');
            const shareRefusal = otherReasons.find(isTeamCredentialShareProjectionRefusalV1);
            if (shareRefusal) {
                resource.readiness = { kind: 'source_unavailable', reason: shareRefusal };
                resource.recoveryAction = shareRefusal === 'share_again_required' ? 'source_owner_action' : 'retry';
                continue;
            }
            const connectionRefusal = otherReasons.find(isSharedConnectionRefusalCodeV1);
            if (connectionRefusal) {
                resource.readiness = { kind: 'source_unavailable', reason: connectionRefusal };
                resource.recoveryAction = 'source_owner_action';
                continue;
            }
            const brokerReasons = otherReasons.filter(reason => reason !== 'connected_service_credential_reconnect_required' && !isSharedConnectionRefusalCodeV1(reason)
                && !isTeamCredentialShareProjectionRefusalV1(reason));
            const reason = brokerReasons.every(candidate => candidate === brokerReasons[0]) ? brokerReasons[0]! : 'projection_unavailable';
            if (reason === 'provider_model_not_found') {
                resource.readiness = { kind: 'broker_unavailable', reason: 'catalog_empty' };
                resource.deliveryUnavailableReason = reason;
                resource.recoveryAction = 'choose_another_resource';
                continue;
            }
            // The computer answered; what it could not open is the connection's key, and that is the cause to name.
            if (reason === 'provider_secret_unavailable' || reason === 'provider_secret_missing') {
                resource.readiness = { kind: 'broker_unavailable', reason: 'projection_unavailable' };
                resource.deliveryUnavailableReason = reason;
                resource.recoveryAction = reason === 'provider_secret_missing' ? 'source_owner_action' : 'retry';
                continue;
            }
            resource.readiness = { kind: 'broker_unavailable', reason };
            resource.recoveryAction = reason === 'not_granted' || reason === 'incompatible'
                ? 'source_owner_action' : 'retry';
        }
    }
    return TeamCredentialResourceEntitledPageV1Schema.parse({
        resources: [...resourcesById.values()],
        nextCursor: result.page.nextCursor,
    });
}
