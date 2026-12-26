import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { isAccountEncryptionCurrentnessHttpRead } from '@/app/auth/accountEncryptionCurrentnessHttpRead';
import { resolveEffectiveAccountEncryptionModeFromAccountRow } from '@/app/encryption/accountEncryptionMode';
import * as deploymentActionIds from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import * as managedIds from '@happier-dev/protocol/machines/managed/actionIdsV1';
import * as sourceActionIds from '@happier-dev/protocol/actions/specs/projectSourcesActionIdsV1';
import { DeploymentApprovalEnvironmentInputV1Schema } from '@happier-dev/protocol/deployments/deploymentApprovalScopeV1';
import { readDeploymentDatabaseReadAccessBindingChildV1, readDeploymentDatabaseReadAccessSetupV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { z } from '@happier-dev/protocol/zodRuntimePolicy';
import { lazyZodSchema } from '@happier-dev/protocol/lazyZodSchema';
import { DeploymentEnvironmentCreateInputV1Schema } from '@happier-dev/protocol/deployments/deploymentEnvironmentCreateV1';
import { DeploymentEnvironmentUpdateInputV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { deploymentPreparationOperationForActionV1, type ExternalActionExecutionAuthorizationBindingV1,
    type DeploymentPreparationAdmissionV1, type ReviewedActionChildHttpProofV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { projectExternalActionDeploymentLinkReplacementV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { managedMachineActionEndpointPathV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import type { Tx } from '@/storage/inTx';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { readProjectSourceOwnerInTx, readProjectSourceCustodyInTx, resolveProjectSourceAccessInTx, resolveProjectSourcesAccessInTx, resolveProjectSourceAudienceScopesInTx, canManageProjectSourceOwnerInTx, canManageProjectSourceOwnersInTx, sourceOwner } from '@/app/projects/sources/projectSourceService';
import { MACHINE_SERVICE_ADOPT_ACTION_ID } from '@happier-dev/protocol/local/services/actionIdsV1';
import { DEPLOYMENT_BACKUP_BINDINGS_CHILD_ROLE_V1, readDeploymentReferenceServiceListEnvironmentIdV1,
    readDeploymentReviewedChildV1, readDeploymentRolloutRecoveryChildV1 } from '@happier-dev/protocol/actions/specs/deploymentPreparationScope';
import { loadDeploymentEnvironmentInTx, lockDeploymentEnvironmentInTx, readCreatedDeploymentEnvironmentIdInTx,
    readCreatedDeploymentEnvironmentIdsInTx,
    type DeploymentEnvironmentRow } from './deploymentEnvironmentService';
import { readDeploymentConfigurationDefaultsAdmission } from './deploymentConfigurationDefaultsAdmission';
import { admitDeploymentMachineInTx, admitDeploymentMachinesInTx, projectDeploymentSourceAdmission, projectDeploymentSourceMachinePlacementFailure, type DeploymentAuthentication } from './deploymentAdmission';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readPreviewCompanionMainInTx } from './previewEnvironmentRelation';
import { deploymentInProgressStates, readAcceptedDeploymentReceiptInTx } from './deploymentAcceptedExecution';
import { readDeploymentAppEnrollmentsForMachinesInTx } from './deploymentAppEnrollment';
import { bindHomeDomainHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainHttpBinding';
import { DeploymentEnvironmentCreateStorageInputV1Schema, DeploymentTargetLinkInputV1Schema,
    DeploymentDeployAdmissionInputV1Schema, DeploymentEnvironmentGetInputV1Schema, DeploymentEnvironmentListInputV1Schema, DeploymentDomainCapturedPlacementsV1Schema,
    DeploymentDomainGetInputV1Schema,
    DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
    DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1,
    DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, hasDeploymentEnvironmentContentPatchV1 } from '@happier-dev/protocol';
import { deploymentOperationForRootActionV1, deploymentChildEffectActionIdForRootV1 } from '@happier-dev/protocol';
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1, DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1,
    DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1, DEPLOYMENT_PUBLISH_PREPARE_ACTION_ID_V1,
    DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1, DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1,
    DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1, DEPLOYMENT_TELEMETRY_BINDINGS_CHILD_ROLE_V1,
    DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1,
    DEPLOYMENT_PREPARATION_READ_ACTION_IDS_V1, isDeploymentDomainAddActionIdV1, isDeploymentDomainRemoveActionIdV1,
    isDeploymentDomainMetadataReadActionIdV1, isDeploymentMembershipActionIdV1,
    isDeploymentReceiptReadActionIdV1,
    type DeploymentDomainMetadataReadActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { createDeploymentCandidatePublicationV1, createDeploymentLinkContentArtifactIdV1,
    createDeploymentDomainContentArtifactIdV1, isDeploymentDomainNativeAdmissionV1,
    createDeploymentEnvironmentContentArtifactIdV1, isDeploymentEnvironmentUpdateNativeAdmissionV1, isDeploymentBackupConfigureNativeAdmissionV1, isDeploymentTelemetryNativeAdmissionV1,
    type DeploymentTelemetryNativeAdmissionV1,
    computeDeploymentEnvironmentUpdateInputDigestV1, computeDeploymentEnvironmentUpdateMetadataDigestV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { ARTIFACT_GET_ACTION_ID_V1 } from '@happier-dev/protocol/artifacts/artifactActionIdsV1';
import { getDeploymentTargetLinkLineageV1 } from '@happier-dev/deployments/contracts/v1';
import {
    DeploymentEnvironmentUpdateStorageInputV1Schema,
    type DeploymentBindingsSetStorageInputV1,
    type DeploymentEnvironmentUpdateStorageInputV1,
} from '@happier-dev/protocol/deployments/deploymentStorageInputsV1';
import type { DeploymentDomainAddAdmissionInputV1 } from '@happier-dev/protocol';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowReadRequestV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { PROJECT_SOURCE_READ_ACTION_ID_V1, PROJECT_SOURCE_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectSourcesActionIdsV1';
import { ProjectSourcesReadInputV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';

import { DeploymentEnvironmentContentCasV1Schema } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import type { ProjectSourceOwnerV1, ProjectSourceV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { readProjectDeploymentDefaultsContentInTx } from '@/app/projects/projectDeploymentDefaultsService';
import { readArtifactAccessGrantsForAdmittedCustodyInTx, readArtifactForCallerInTx,
    type ArtifactFullReadResult, type ArtifactMutationTransactionGuard } from '@/app/artifacts/artifactAccessService';
import { artifactVisibleWhere } from '@/app/artifacts/artifactClassification';
import { artifactAccessFactsSelect } from '@/app/artifacts/artifactGrantStorageAdapter';
import { projectArtifactSourceReadersFromFacts, readReceiptLinkGranteesInTx,
    type ArtifactSourceReader } from '@/app/artifacts/artifactSourceReaders';
import type { ArtifactAccessGrantSetInputV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { deploymentTargetLinkInventoryWhere } from './deploymentTargetLinkReadService';
import { hasCurrentManagedDataTargetLinkInTx, readCurrentManagedDataTargetLinksInTx } from './deploymentTargetLinkService';
import { resolveMachineAdmissionsInTx } from '@/app/machines/machineAccess';
import { projectManagedMachine } from '@/app/machines/managed/managedMachineProjection';
import { redactManagedMachineCredentialReferences, type ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readExternalActionBindingAuthority } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import type { z as Zod } from '@happier-dev/protocol/zodRuntimePolicy';
import { createDeploymentPreparationContentArtifactIdV1, createDeploymentRolloutRecoveryPublicationV1, type DeploymentPreparationContentSlotV1,
    type DeploymentReviewedCandidateV1Schema } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';

function readBodyRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readDeclaredPreparationScope(binding: ExternalActionExecutionAuthorizationBindingV1, child?: ReviewedActionChildHttpProofV1, effectActionId?: string) {
    const action = ActionIdSchema.safeParse(binding.actionId);
    return action.success ? getActionSpec(action.data).deploymentPreparationScope?.(binding, child, effectActionId) : undefined;
}

/** Only the binding root's own `environmentScopedReads` admits an Environment-scoped dependent read. */
export function declaresEnvironmentScopedRead(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string | undefined): boolean {
    if (binding.environmentId === undefined || effectActionId === undefined) return false;
    const admission = binding.deploymentReadAdmission;
    if (admission && 'telemetryComparison' in admission) {
        const query = getActionSpec(deploymentActionIds.DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1);
        return effectActionId === query.id || query.environmentScopedReads?.some(actionId => actionId === effectActionId) === true;
    }
    const action = ActionIdSchema.safeParse(binding.actionId);
    return action.success && getActionSpec(action.data).environmentScopedReads?.some(actionId => actionId === effectActionId) === true;
}

type TemplateAdmission = Extract<DeploymentPreparationAdmissionV1, { operation: 'template' }>;
type SetupDeployment = Extract<DeploymentPreparationAdmissionV1, { operation: 'setup' }>['deployments'][number];
type CreateAdmission = Extract<DeploymentPreparationAdmissionV1, { operation: 'create' }>;
type TargetCheckAdmission = Extract<DeploymentPreparationAdmissionV1, { operation: 'targetCheck' }>;

type AdmittedDeploymentOperandKind = 'environment' | 'source' | 'artifact' | 'deployment' | 'targetLink' | 'domain' | 'machine';

const DEPLOYMENT_TRANSPORT_OPERAND_KEYS = new Set(['serverId', 'requestId', 'requestKey', 'cursor', 'revision', 'expectedRevision',
    'contentHeaderVersion', 'contentBodyVersion', 'actionId', 'installationId']);
const DEPLOYMENT_OPERAND_NAMES: readonly (readonly [AdmittedDeploymentOperandKind, readonly string[]])[] = [
    ['environment', ['environment']], ['source', ['source', 'projectSource', 'project']], ['artifact', ['artifact', 'contentArtifact']],
    ['deployment', ['deployment', 'receipt']], ['targetLink', ['targetLink']], ['domain', ['domain']], ['machine', ['machine', 'machineTargets']],
];

/** Names a signed operand by its key, or by its parent object for a nested `{ id }`. */
function classifyDeploymentOperand(key: string, parent: string): AdmittedDeploymentOperandKind | 'transport' | 'unknown' {
    if (DEPLOYMENT_TRANSPORT_OPERAND_KEYS.has(key)) return 'transport';
    const name = key === 'id' ? parent : key;
    for (const [kind, bases] of DEPLOYMENT_OPERAND_NAMES) {
        for (const base of bases) {
            const capitalized = `${base[0]!.toUpperCase()}${base.slice(1)}`;
            if (name === base || name === `${base}Id` || name === `${base}Ids` || name.endsWith(`${capitalized}Id`)
                || name.endsWith(`${capitalized}Ids`)) return kind;
        }
    }
    return key === 'id' || key.endsWith('Id') || key.endsWith('Ids') ? 'unknown' : 'transport';
}

function collectDeploymentOperands(value: unknown, visit: (kind: ReturnType<typeof classifyDeploymentOperand>, id: string) => void,
    key = '', parent = ''): void {
    if (typeof value === 'string') { visit(classifyDeploymentOperand(key, parent), value); return; }
    if (Array.isArray(value)) { for (const item of value) collectDeploymentOperands(item, visit, key, parent); return; }
    if (value && typeof value === 'object') {
        for (const [childKey, child] of Object.entries(value)) collectDeploymentOperands(child, visit, childKey, key);
    }
}

function readPreviewTemplateInAdmittedSource(environment: Readonly<{
    projectSourceId: string;
    previewTemplateEnvironment: Readonly<{ id: string; projectSourceId: string }> | null;
}>): string | undefined {
    // Preview admission binds its template to this Source. A saved reference
    // cannot expand that admitted Source to another Account's template.
    const template = environment.previewTemplateEnvironment;
    return template?.projectSourceId === environment.projectSourceId ? template.id : undefined;
}

/**
 * A telemetry root reads a Domain only as its reviewed public collector Domain: one the
 * selected collector's enrolled App owns, through its desired private origin on the App's
 * accepted controller bound to that collector. Its readiness stays with the host selector.
 */
async function readTelemetryPublicCollectorDomainInTx(tx: Tx, admission: DeploymentTelemetryNativeAdmissionV1) {
    const reviewed = admission.publicCollectorDomain;
    if (!reviewed || !admission.collector) return null;
    const machine = await tx.machine.findUnique({ where: { id: admission.collector.machineId },
        select: { id: true, deploymentAppDeploymentId: true, revokedAt: true, replacedByMachineId: true } });
    if (!machine) return null;
    const app = (await readDeploymentAppEnrollmentsForMachinesInTx(tx, { machines: [machine] })).get(machine.id);
    if (!app || app.environmentId !== reviewed.environmentId || app.targetLinkId !== reviewed.targetLinkId) return null;
    const domain = await tx.deploymentDomain.findFirst({ where: { id: reviewed.domainId, environmentId: app.environmentId,
        targetLinkId: app.targetLinkId, deletedAt: null }, select: { capturedPlacements: true } });
    const captures = DeploymentDomainCapturedPlacementsV1Schema.safeParse(domain?.capturedPlacements);
    const origin = captures.success ? captures.data.find(({ desired, listener, placement, telemetryCollector }) => desired
        && listener === 'privateOrigin' && placement.domainId === reviewed.domainId && placement.environmentId === app.environmentId
        && placement.targetLinkId === app.targetLinkId && placement.machineId === app.controller.machineId
        && placement.installationId === app.controller.installationId
        && telemetryCollector !== undefined
        && telemetryCollector.machineId === machine.id && telemetryCollector.deploymentId === app.deploymentId) : undefined;
    return origin ? { environmentId: app.environmentId, domainId: reviewed.domainId,
        contentArtifactId: origin.content.contentArtifactId } : null;
}

/**
 * The one admitted deployment scope: every Environment, Source, Artifact and
 * Machine operand the signed root, accepted receipt or validated reviewed
 * reference names, expanded only through rows those Environments own.
 * A selected reference replaces the root scope for that child's reads.
 */
export async function readAdmittedDeploymentScopeInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1,
    acceptedEnvironmentId?: string, readActionId?: string, setupReceiverMachineId?: string, operands?: unknown, preparationEffectRead = false,
    selectedReferenceEnvironmentId?: string,
): Promise<Readonly<{ environmentIds: ReadonlySet<string>; sourceIds: ReadonlySet<string>;
    artifactIds: ReadonlySet<string>; machineIds: ReadonlySet<string>;
    deploymentIds?: ReadonlySet<string>; domainIds?: ReadonlySet<string>;
    receiptTargets?: readonly { environmentId: string; targetLinkId: string }[]; preparationSource?: ProjectSourceV1 }> | null> {
    const seeds = { environment: new Set<string>(), source: new Set<string>(), artifact: new Set<string>(),
        deployment: new Set<string>(), targetLink: new Set<string>(), domain: new Set<string>(), machine: new Set<string>() };
    const preparation = selectedReferenceEnvironmentId === undefined ? binding.deploymentPreparationAdmission : undefined;
    const selectedPreparation = preparation?.operation === 'setup'
        ? {
            ...preparation,
            // Full catalog operands are for child proof issuance. Setup reads retain their narrower operands.
            catalogApps: undefined,
            ...(setupReceiverMachineId === undefined ? {} : {
                catalogSources: preparation.catalogSources?.filter(selected => selected.machineId === setupReceiverMachineId),
                deployments: preparation.deployments.filter(selected => selected.machineId === setupReceiverMachineId),
            }),
        } : preparation?.operation === 'template'
            // Only the root's Environment GET below spends this copied source.
            ? { ...preparation, copyFrom: undefined } : preparation;
    const admissions = selectedReferenceEnvironmentId !== undefined ? [] : [selectedPreparation, binding.deploymentNativeAdmission,
        binding.deploymentReadAdmission, binding.deploymentLinkAdmission, binding.registryAppUpdateAdmission].filter(admission => admission !== undefined);
    if (admissions.length === 0 && binding.environmentId === undefined && acceptedEnvironmentId === undefined
        && selectedReferenceEnvironmentId === undefined) return null;
    const nativeAdmission = binding.deploymentNativeAdmission;
    const telemetry = isDeploymentTelemetryNativeAdmissionV1(nativeAdmission) ? nativeAdmission : undefined;
    // The reviewed public collector Domain names another Environment; it is bound
    // below to the collector's enrolled App and never widens the root to that Environment.
    for (const admission of admissions) collectDeploymentOperands(admission === telemetry
        ? { ...telemetry, publicCollectorDomain: undefined } : admission, (kind, id) => {
        if (kind !== 'transport' && kind !== 'unknown') seeds[kind].add(id);
    });
    if (telemetry && readActionId === deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1 && selectedReferenceEnvironmentId === undefined) {
        const domain = await readTelemetryPublicCollectorDomainInTx(tx, telemetry);
        return { environmentIds: new Set(domain ? [domain.environmentId] : []), sourceIds: new Set(), machineIds: new Set(),
            artifactIds: new Set(domain ? [domain.contentArtifactId] : []), domainIds: new Set(domain ? [domain.domainId] : []) };
    }
    const defaults = readDeploymentConfigurationDefaultsAdmission(binding);
    // A template's children (bindings, link, update) read the Environment mint admitted or this root
    // created, with or without a deploy intent; deploy-only reads gate on the intent at their own arm.
    const resolvedEnvironmentId = selectedReferenceEnvironmentId ?? (preparationEffectRead ? preparation?.operation === 'template'
        ? await readTemplateEnvironmentId(tx, binding, preparation)
        : preparation?.operation === 'create' ? await readPreviewCreateEnvironmentIdInTx(tx, binding, preparation) : null
        : binding.environmentId ?? (preparation?.operation === 'create'
        ? await readPreviewCreateEnvironmentIdInTx(tx, binding, preparation)
        : preparation?.operation === 'template' ? await readTemplateEnvironmentId(tx, binding, preparation) : null));
    if (resolvedEnvironmentId) seeds.environment.add(resolvedEnvironmentId);
    if (defaults?.root === 'environment' && readActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1
        && !await readConfigurationDefaultsEnvironmentInTx(tx, binding)) seeds.environment.clear();
    if (selectedReferenceEnvironmentId === undefined && acceptedEnvironmentId !== undefined) seeds.environment.add(acceptedEnvironmentId);
    if (selectedPreparation?.operation === 'setup' && readActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) {
        const environmentId = operands && typeof operands === 'object' && 'environmentId' in operands ? operands.environmentId : undefined;
        const selected = selectedPreparation.deployments.find(selected => selected.environment.id === environmentId);
        // Mint admitted this signed selection; its later reads are steps of that work, not new admissions.
        if (!selected) seeds.environment.clear();
    }
    const native = binding.deploymentNativeAdmission;
    const backup = native && 'kind' in native && (native.kind === 'backup' || native.kind === 'restore') ? native : undefined;
    const pruneHistory = backup?.kind === 'backup' && backup.deploymentId !== undefined
        && backup.actionId === DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1;
    // Environment identity is already signed; expand owned rows only when the read needs them.
    if (readActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 && !backup) {
        if (preparation?.operation === 'template' || preparation?.operation === 'create') {
            seeds.environment.clear();
            if (resolvedEnvironmentId) seeds.environment.add(resolvedEnvironmentId);
            // The root reads its allocation and only sources named by its admitted input.
            // A storage child spends the allocation alone.
            if (preparation.operation === 'create' && !preparationEffectRead) {
                if (preparation.preview) seeds.environment.add(preparation.preview.templateEnvironmentId);
                if (preparation.copyFrom) seeds.environment.add(preparation.copyFrom.environmentId);
                if (preparation.previewCompanionOfEnvironmentId) seeds.environment.add(preparation.previewCompanionOfEnvironmentId);
            }
            if (preparation.operation === 'template' && preparation.copyFrom && !preparationEffectRead) {
                seeds.environment.add(preparation.copyFrom.environmentId);
            }
        }
        if (preparation?.operation === 'prepare') {
            for (const id of seeds.environment) if (id !== preparation.environment?.id) seeds.environment.delete(id);
        }
        // A deploy-family root over an admitted preview reads the template it was derived from
        // (the daemon's preview admission), as every other read below does.
        const deployFamily = deploymentOperationForRootActionV1(binding.actionId);
        if (selectedReferenceEnvironmentId === undefined && !preparation && (deployFamily === 'deploy' || deployFamily === 'rollback' || deployFamily === 'promote')
            && seeds.environment.size > 0) {
            for (const envIds of portableQueryChunks({ values: [...seeds.environment], bindingsPerValue: 1, fixedBindings: 3 })) {
                const previews = await tx.deploymentEnvironment.findMany({
                    where: { id: { in: [...envIds] }, purpose: 'preview', deletedAt: null },
                    select: {
                        projectSourceId: true,
                        previewTemplateEnvironment: { select: { id: true, projectSourceId: true } },
                    },
                });
                for (const preview of previews) {
                    const templateId = readPreviewTemplateInAdmittedSource(preview);
                    if (templateId) seeds.environment.add(templateId);
                }
            }
        }
        return { environmentIds: seeds.environment, sourceIds: seeds.source, artifactIds: seeds.artifact, machineIds: seeds.machine };
    }
    const readEnvironmentsChunk = (ids: readonly string[]) => tx.deploymentEnvironment.findMany({
        where: { id: { in: [...ids] } },
        select: {
            id: true, projectSourceId: true, contentArtifactId: true, controllerMachineId: true, buildMachineId: true, edgeMachineId: true,
            telemetryMachineId: true, previewTemplateEnvironment: { select: { id: true, projectSourceId: true } }, purpose: true, deletedAt: true,
            targetLinks: { select: { id: true, predecessorTargetLinkId: true, contentArtifactId: true, activeDeploymentId: true, machineId: true, machines: { select: { machineId: true } } } },
            domains: { select: { id: true, contentArtifactId: true,
                ...(backup ? { capturedPlacements: true, state: true, deletedAt: true } : {}) } },
        },
    });
    let environments: Awaited<ReturnType<typeof readEnvironmentsChunk>> = [];
    for (const envIds of portableQueryChunks({ values: [...seeds.environment], bindingsPerValue: 1, fixedBindings: 2 })) {
        environments.push(...await readEnvironmentsChunk(envIds));
    }
    let deploymentIds: Set<string> | undefined;
    let receiptTargets: { environmentId: string; targetLinkId: string }[] | undefined;
    if (backup) {
        const targets = [{ environmentId: backup.environmentId, targetLinkId: backup.targetLinkId }];
        if (backup.kind === 'restore' && backup.source.kind === 'repository' && backup.source.origin) {
            targets.push({ environmentId: backup.source.origin.environmentId, targetLinkId: backup.source.origin.targetLinkId });
        }
        receiptTargets = targets;
        deploymentIds = pruneHistory ? undefined : new Set(backup.deploymentId === undefined ? [] : [backup.deploymentId]);
        environments = environments.filter(environment => {
            const destination = environment.id === backup.environmentId
                ? environment.targetLinks.find(link => link.id === backup.targetLinkId) : undefined;
            if (backup.deploymentId !== undefined && destination?.activeDeploymentId) deploymentIds?.add(destination.activeDeploymentId);
            return targets.some(target => target.environmentId === environment.id
                && environment.targetLinks.some(link => link.id === target.targetLinkId));
        });
        if (pruneHistory) {
            const environment = environments.find(environment => environment.id === backup.environmentId);
            const links = environment?.targetLinks.map(link => ({ id: link.id, environmentId: environment.id,
                predecessorTargetLinkId: link.predecessorTargetLinkId ?? undefined })) ?? [];
            const selected = links.find(link => link.id === backup.targetLinkId);
            receiptTargets = selected ? [...getDeploymentTargetLinkLineageV1(selected, links)]
                .map(targetLinkId => ({ environmentId: backup.environmentId, targetLinkId })) : [];
        }
    }
    const receiptRead = readActionId !== undefined && isDeploymentReceiptReadActionIdV1(readActionId);
    if (preparation?.operation === 'create' && (receiptRead || preparationEffectRead)) {
        const environmentId = await readPreviewCreateEnvironmentIdInTx(tx, binding, preparation);
        environments = environments.filter(environment => environment.id === environmentId);
    }
    if (preparation?.operation === 'template' && (receiptRead || readActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1)) {
        const environmentId = await readTemplateEnvironmentId(tx, binding, preparation);
        environments = environments.filter(environment => environment.id === environmentId);
    }
    const membershipDomainRead = readActionId !== undefined && isDeploymentDomainMetadataReadActionIdV1(readActionId)
        && isDeploymentMembershipActionIdV1(binding.actionId, preparation);
    if (membershipDomainRead) environments = environments.filter(environment => environment.id === resolvedEnvironmentId);
    const environmentIds = new Set(environments.map(environment => environment.id));
    if (membershipDomainRead && readActionId === deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1 && preparation?.operation === 'create'
        && preparation.preview) environmentIds.add(preparation.preview.templateEnvironmentId);
    const sourceIds = new Set(seeds.source);
    const artifactIds = new Set(seeds.artifact);
    const machineIds = new Set(seeds.machine);
    if (pruneHistory && receiptTargets && receiptTargets.length > 0) {
        const requestedArtifactIds = new Set<string>();
        collectDeploymentOperands(operands, (kind, id) => { if (kind === 'artifact') requestedArtifactIds.add(id); });
        if (requestedArtifactIds.size > 0) {
            // Prune opens only demanded history documents, never the entire receipt inventory.
            const targetLinkIds = [...new Set(receiptTargets.map(target => target.targetLinkId))];
            const artifactIdList = [...requestedArtifactIds];
            const linkBudget = Math.max(1, Math.min(targetLinkIds.length, 400));
            for (let offset = 0; offset < targetLinkIds.length; offset += linkBudget) {
                const linkChunk = targetLinkIds.slice(offset, offset + linkBudget);
                for (const artifactChunk of portableQueryChunks({
                    values: artifactIdList,
                    bindingsPerValue: 1,
                    fixedBindings: 1 + linkChunk.length,
                })) {
                    const receipts = await tx.deployment.findMany({ where: { environmentId: backup.environmentId,
                        targetLinkId: { in: linkChunk },
                        contentArtifactId: { in: [...artifactChunk] } },
                        select: { contentArtifactId: true } });
                    for (const receipt of receipts) {
                        if (receipt.contentArtifactId !== null) artifactIds.add(receipt.contentArtifactId);
                    }
                }
            }
        }
    }
    for (const environment of environments) {
        // A preview reads the template Environment it was derived from.
        const previewTemplateId = readPreviewTemplateInAdmittedSource(environment);
        if (selectedReferenceEnvironmentId === undefined && previewTemplateId && !receiptRead && !binding.deploymentReadAdmission && !binding.registryAppUpdateAdmission
            && (readActionId === undefined || readActionId !== DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1
                && (!membershipDomainRead || readActionId === deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1 && environment.purpose === 'preview'
                    && !environment.deletedAt && deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) !== 'teardown')))
            environmentIds.add(previewTemplateId);
        sourceIds.add(environment.projectSourceId);
        if (environment.contentArtifactId !== null) artifactIds.add(environment.contentArtifactId);
        if (environment.controllerMachineId) machineIds.add(environment.controllerMachineId);
        if (environment.buildMachineId) machineIds.add(environment.buildMachineId);
        if (environment.edgeMachineId) machineIds.add(environment.edgeMachineId);
        // The selected collector is this Environment's placement; its telemetry Domain reads it.
        if (environment.telemetryMachineId) machineIds.add(environment.telemetryMachineId);
        for (const link of environment.targetLinks) {
            if (backup && !receiptTargets?.some(target => target.environmentId === environment.id && target.targetLinkId === link.id)) continue;
            if (link.contentArtifactId !== null) artifactIds.add(link.contentArtifactId);
            if (link.machineId) machineIds.add(link.machineId);
            for (const member of link.machines) machineIds.add(member.machineId);
        }
        for (const domain of environment.domains) {
            if (!backup) {
                if (domain.contentArtifactId !== null) artifactIds.add(domain.contentArtifactId);
                continue;
            }
            if (domain.deletedAt || domain.state === 'removing') continue;
            const captures = DeploymentDomainCapturedPlacementsV1Schema.safeParse(domain.capturedPlacements);
            if (!captures.success) continue;
            for (const capture of captures.data) {
                if (!capture.desired || !receiptTargets?.some(target => target.environmentId === capture.placement.environmentId
                    && target.targetLinkId === capture.placement.targetLinkId)) continue;
                artifactIds.add(capture.content.contentArtifactId);
            }
        }
    }
    // A declaring root's Artifact read may open a receipt's content in these Environments; look up only the demanded ids.
    if (readActionId === ARTIFACT_GET_ACTION_ID_V1 && declaresEnvironmentScopedRead(binding, readActionId) && !backup && environments.length > 0) {
        const demanded = new Set<string>();
        collectDeploymentOperands(operands, (kind, id) => { if (kind === 'artifact' && !artifactIds.has(id)) demanded.add(id); });
        const scopedEnvironmentIds = environments.map(environment => environment.id);
        for (const chunk of demanded.size === 0 ? [] : portableQueryChunks({ values: [...demanded], bindingsPerValue: 1,
            fixedBindings: scopedEnvironmentIds.length })) {
            const receipts = await tx.deployment.findMany({ where: { environmentId: { in: scopedEnvironmentIds },
                contentArtifactId: { in: [...chunk] } }, select: { contentArtifactId: true } });
            for (const receipt of receipts) if (receipt.contentArtifactId !== null) artifactIds.add(receipt.contentArtifactId);
        }
    }
    // Teardown consumes captured workload content, not repository Source preparation.
    if (readActionId === PROJECT_SOURCE_READ_ACTION_ID_V1
        && deploymentOperationForRootActionV1(binding.actionId, preparation) === 'teardown') sourceIds.clear();
    if (selectedPreparation?.operation === 'setup' && readActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        // Keep Sources expanded from the admitted deploy Environments alongside catalog app Sources.
        for (const selected of selectedPreparation.catalogSources ?? []) sourceIds.add(selected.source.id);
    }
    if (preparation?.operation === 'create' && readActionId === PROJECT_SOURCE_READ_ACTION_ID_V1 && !preparation.newProject) {
        sourceIds.clear();
        const copiedSourceId = environments.find(environment => environment.id === preparation.copyFrom?.environmentId)?.projectSourceId;
        if (preparation.source) sourceIds.add(preparation.source.id);
        if (copiedSourceId) sourceIds.add(copiedSourceId);
    }
    if (preparation?.operation === 'prepare' && readActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        sourceIds.clear();
        if (preparation.source) sourceIds.add(preparation.source.id);
    }
    let preparationSource: ProjectSourceV1 | undefined;
    const admission = binding.deploymentPreparationAdmission;
    if (preparation?.operation === 'create' && preparation.newProject && readActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        preparationSource = (await readAdmittedCreateDeploymentEnvironmentCustodyInTx(tx, binding))?.source;
        sourceIds.clear();
        if (preparationSource) sourceIds.add(preparationSource.id);
    }
    if (readActionId === PROJECT_SOURCE_READ_ACTION_ID_V1
        && (defaults || admission?.operation === 'template' || admission?.operation === 'catalog')) {
        const source = await (async () => {
            let source: ProjectSourceV1 | undefined;
            if (defaults) {
                const environment = await readConfigurationDefaultsEnvironmentInTx(tx, binding);
                if (!environment) return undefined;
                source = (await readProjectSourceCustodyInTx(tx, environment.projectSourceId))?.source;
            } else if (admission?.operation === 'template') {
                const scope = await readAdmittedTemplateInstantiationScopeInTx(tx, binding, admission);
                if (!scope) return undefined;
                source = scope.source;
                if (!source && admission.newProject && scope.environment) {
                    source = (await readProjectSourceCustodyInTx(tx, scope.environment.projectSourceId))?.source;
                }
            } else if (admission?.operation === 'catalog') {
                if (binding.actionId !== DEPLOYMENT_PUBLISH_PREPARE_ACTION_ID_V1 || admission.machineId !== binding.machineId
                    || admission.installationId !== binding.installationId) return undefined;
                if (admission.source) {
                    const custody = await readProjectSourceCustodyInTx(tx, admission.source.id);
                    if (!custody || custody.source.revision !== admission.source.revision
                        || custody.owner.kind === 'account' && custody.owner.accountId !== binding.accountId) return undefined;
                    source = custody.source;
                } else if (admission.newProject) {
                    const environmentId = await readCreatedDeploymentEnvironmentIdInTx(tx, binding.accountId, admission.newProject.requestKey);
                    const environment = environmentId ? await tx.deploymentEnvironment.findUnique({ where: { id: environmentId }, select: { projectSourceId: true } }) : null;
                    const custody = environment ? await readProjectSourceCustodyInTx(tx, environment.projectSourceId) : null;
                    if (!custody || custody.owner.kind === 'account' && custody.owner.accountId !== binding.accountId) return undefined;
                    source = custody.source;
                } else return undefined;
            }
            if (!source) return undefined;
            return source;
        })();
        preparationSource = source;
        sourceIds.clear();
        if (source) sourceIds.add(source.id);
    }
    return { environmentIds, sourceIds, artifactIds, machineIds,
        ...(deploymentIds ? { deploymentIds } : {}), ...(receiptTargets ? { receiptTargets } : {}),
        ...(preparationSource ? { preparationSource } : {}) };
}

/**
 * Each declared read operand must name a row inside the admitted scope; a read
 * naming none is refused. `null` means the root carries no deployment scope.
 */
export async function isDeploymentReadOperandInAdmittedScopeInTx(tx: Tx,
    binding: Parameters<typeof readAdmittedDeploymentScopeInTx>[1], operands: unknown, acceptedEnvironmentId?: string,
    operandKind?: AdmittedDeploymentOperandKind | 'retainedDomainArtifact', readActionId?: string, setupReceiverMachineId?: string, preparationEffectRead = false,
): Promise<boolean | null> {
    if (operandKind === 'retainedDomainArtifact') {
        return acceptedEnvironmentId !== undefined && typeof operands === 'string'
            && await tx.deploymentDomain.findFirst({ where: { environmentId: acceptedEnvironmentId, contentArtifactId: operands,
                deletedAt: null }, select: { id: true } }) !== null;
    }
    if (readActionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1) {
        const parsed = DeploymentEnvironmentListInputV1Schema.safeParse(operands);
        if (!parsed.success || parsed.data.serverId !== binding.serverIdentityId) return false;
        const { machineId, cursor, limit } = parsed.data;
        const page = { ...(cursor === undefined ? {} : { cursor }), ...(limit === undefined ? {} : { limit }) };
        const admission = binding.deploymentPreparationAdmission;
        const native = binding.deploymentNativeAdmission;
        const update = binding.actionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1
            && isDeploymentEnvironmentUpdateNativeAdmissionV1(native) && native.defaultsFor === undefined ? native : undefined;
        const create = admission?.operation === 'create' && admission.preview ? admission : undefined;
        if (!create && !update) return false;
        if (machineId === undefined) {
            if (!create?.source || !create.preview || parsed.data.previewRepositoryId !== undefined
                && parsed.data.previewRepositoryId !== create.source.id) return false;
            return sameStrictJsonValue(parsed.data, { serverId: binding.serverIdentityId, projectSourceId: create.source.id,
                previewTemplateEnvironmentId: create.preview.templateEnvironmentId,
                ...(parsed.data.previewRepositoryId === undefined ? {} : { previewRepositoryId: parsed.data.previewRepositoryId }),
                ...(parsed.data.previewRepository === undefined ? {} : { previewRepository: parsed.data.previewRepository }),
                previewPullRequestIds: [create.preview.pullRequestId], ...page });
        }
        if (!sameStrictJsonValue(parsed.data, { serverId: binding.serverIdentityId, machineId, ...page })) return false;
        const environmentId = update?.environmentId ?? (create?.preview
            ? await readPreviewCreateEnvironmentIdInTx(tx, binding, create) ?? create.preview.templateEnvironmentId : null);
        if (!environmentId) return false;
        const environment = await tx.deploymentEnvironment.findUnique({ where: { id: environmentId },
            select: { buildMachineId: true, runtimeTargetLinkId: true } });
        if (!environment) return false;
        if ((update?.previewPlacement?.buildMachineId ?? environment.buildMachineId) === machineId) return true;
        const targetLinkId = update?.previewPlacement?.runtimeTargetLinkId ?? environment.runtimeTargetLinkId;
        return targetLinkId !== null && await tx.deploymentTargetLinkMachine.findFirst({
            where: { targetLinkId, targetLink: { environmentId }, machineId, state: 'active' }, select: { machineId: true },
        }) !== null;
    }
    if (binding.actionId === deploymentActionIds.DEPLOYMENT_TARGET_LINK_ACTION_ID_V1 && !binding.deploymentLinkAdmission) return false;
    if (readActionId && binding.serverIdentityId && operands && typeof operands === 'object'
        && 'serverId' in operands && operands.serverId !== binding.serverIdentityId) return false;
    if (operands && typeof operands === 'object' && 'projection' in operands && operands.projection === 'approvalScope'
        && 'environmentId' in operands && operands.environmentId !== binding.environmentId) return false;
    const scope = await readAdmittedDeploymentScopeInTx(tx, binding, acceptedEnvironmentId, readActionId, setupReceiverMachineId, operands, preparationEffectRead);
    if (!scope) return null;
    const owned = { deployment: [] as string[], targetLink: [] as string[], domain: [] as string[] };
    let constrained = false;
    let inScope = true;
    collectDeploymentOperands(operands, (classified, id) => {
        const kind = classified === 'unknown' && operandKind ? operandKind : classified;
        if (kind === 'transport') return;
        constrained = true;
        if (kind === 'unknown') inScope = false;
        else if (kind === 'deployment' || kind === 'targetLink' || kind === 'domain') owned[kind].push(id);
        else if (!({ environment: scope.environmentIds, source: scope.sourceIds, artifact: scope.artifactIds,
            machine: scope.machineIds })[kind].has(id)) inScope = false;
    });
    if (!constrained || !inScope) return false;
    const environmentIds = [...scope.environmentIds];
    // Read admissions can select one receipt or one health target inside an Environment.
    // These restrictions belong here, alongside the shared operand membership decision.
    const read = binding.deploymentReadAdmission;
    if (read && 'environmentId' in read) {
        const deploymentId = 'deploymentId' in read ? read.deploymentId
            : 'databaseTarget' in read && read.databaseTarget.kind === 'deployment_service' ? read.databaseTarget.deploymentId : undefined;
        if (owned.deployment.some(id => read.actionId === deploymentActionIds.DEPLOYMENT_HEALTH_CURRENT_ACTION_ID_V1 || id !== deploymentId)) return false;
        if (readActionId === deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1 && read.actionId === deploymentActionIds.DEPLOYMENT_HEALTH_CURRENT_ACTION_ID_V1) {
            const uniqueDomainIds = [...new Set(owned.domain)];
            let matchedDomains = 0;
            for (const chunk of portableQueryChunks({ values: uniqueDomainIds, bindingsPerValue: 1, fixedBindings: 3 })) {
                matchedDomains += await tx.deploymentDomain.count({ where: { id: { in: [...chunk] },
                    environmentId: read.environmentId, targetLinkId: read.targetLinkId, deletedAt: null } });
            }
            return matchedDomains === uniqueDomainIds.length;
        }
    }
    if (scope.deploymentIds && owned.deployment.some(id => !scope.deploymentIds!.has(id))) return false;
    if (scope.domainIds && owned.domain.some(id => !scope.domainIds!.has(id))) return false;
    const native = binding.deploymentNativeAdmission;
    const restoreCapture = native && 'kind' in native && native.kind === 'restore' && native.source.kind === 'repository'
        ? { id: native.deploymentId, environmentId: native.source.origin?.environmentId ?? native.environmentId } : undefined;
    const uniqueOwnedDeployments = [...new Set(owned.deployment)];
    const uniqueOwnedTargetLinks = [...new Set(owned.targetLink)];
    const uniqueOwnedDomains = [...new Set(owned.domain)];
    const deploymentOrClauses = binding.deploymentNativeAdmission && 'kind' in binding.deploymentNativeAdmission && binding.deploymentNativeAdmission.kind === 'promote'
        ? [
            { environmentId: binding.deploymentNativeAdmission.environmentId },
            { environmentId: binding.deploymentNativeAdmission.sourceEnvironmentId, id: binding.deploymentNativeAdmission.sourceDeploymentId },
        ]
        : scope.receiptTargets
            ? [...scope.receiptTargets, ...(restoreCapture ? [restoreCapture] : [])]
            : undefined;
    const deploymentExtraWhere = deploymentOrClauses ? { OR: deploymentOrClauses } : {};
    const deploymentExtraBindings = deploymentOrClauses ? deploymentOrClauses.length * 2 + 2 : 2;
    const countScopedIds = async (
        ids: readonly string[],
        extraBindings: number,
        counter: (idChunk: readonly string[], envChunk: readonly string[]) => Promise<number>,
    ): Promise<number> => {
        if (ids.length === 0 || environmentIds.length === 0) return 0;
        let total = 0;
        const envBudget = Math.max(1, Math.min(environmentIds.length, 400));
        for (let offset = 0; offset < environmentIds.length; offset += envBudget) {
            const envChunk = environmentIds.slice(offset, offset + envBudget);
            for (const idChunk of portableQueryChunks({
                values: ids,
                bindingsPerValue: 1,
                fixedBindings: envChunk.length + extraBindings,
            })) {
                total += await counter(idChunk, envChunk);
            }
        }
        return total;
    };
    const [deployments, targetLinks, domains] = await Promise.all([
        countScopedIds(uniqueOwnedDeployments, deploymentExtraBindings, (idChunk, envChunk) =>
            tx.deployment.count({ where: { id: { in: [...idChunk] }, environmentId: { in: [...envChunk] }, ...deploymentExtraWhere } })),
        countScopedIds(uniqueOwnedTargetLinks, 2, (idChunk, envChunk) =>
            tx.deploymentTargetLink.count({ where: { id: { in: [...idChunk] }, environmentId: { in: [...envChunk] } } })),
        countScopedIds(uniqueOwnedDomains, 2, (idChunk, envChunk) =>
            tx.deploymentDomain.count({ where: { id: { in: [...idChunk] }, environmentId: { in: [...envChunk] } } })),
    ]);
    return deployments === uniqueOwnedDeployments.length && targetLinks === uniqueOwnedTargetLinks.length
        && domains === uniqueOwnedDomains.length;
}

/** The Project Source read transport, which the generic Account operation binder does not declare. */
export function readDeploymentSourceReadOperands(serverIdentityId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>): Readonly<{ serverId: string; sourceId: string }> | null {
    const url = new URL(proof.path, 'http://home.invalid');
    const match = /^\/v1\/projects\/sources\/([^/?#]+)$/u.exec(url.pathname);
    if (!match || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined || url.hash !== ''
        || url.searchParams.size !== 1 || url.searchParams.get('serverId') !== serverIdentityId) return null;
    try {
        const source = ProjectSourcesReadInputV1Schema.safeParse({ serverId: url.searchParams.get('serverId'), sourceId: decodeURIComponent(match[1]) });
        return source.success && match[1] === encodeURIComponent(source.data.sourceId)
            && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput,
                { serverId: source.data.serverId, id: source.data.sourceId })) ? source.data : null;
    } catch { return null; }
}

/** Decode the existing Environment read transports, then spend the one admitted scope. */
export async function isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
    approvalProjection = false, setupReceiverMachineId?: string, preparationEffectRead = false,
): Promise<boolean> {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const url = new URL(proof.path, 'http://home.invalid');
    const path = /^\/v1\/deployments\/environments\/([^/?#]+)$/u.exec(url.pathname);
    if (!path || url.hash || url.searchParams.size !== (approvalProjection ? 2 : 1)) return false;
    let environmentId: string;
    try { environmentId = decodeURIComponent(path[1]!); } catch { return false; }
    if (path[1] !== encodeURIComponent(environmentId)) return false;
    const parsed = approvalProjection
        ? DeploymentApprovalEnvironmentInputV1Schema.safeParse({ serverId: url.searchParams.get('serverId'), environmentId,
            projection: url.searchParams.get('projection') })
        : DeploymentEnvironmentGetInputV1Schema.safeParse({ serverId: url.searchParams.get('serverId'), environmentId });
    return parsed.success && parsed.data.serverId === binding.serverIdentityId
        && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, parsed.data))
        && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, parsed.data,
            undefined, undefined, DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, setupReceiverMachineId, preparationEffectRead) === true;
}

// Template scope adds only pending captures to the existing public operand grammar.
const templateCreateStorageInputSchema = lazyZodSchema(() => z.safeExtend(DeploymentEnvironmentCreateInputV1Schema, {
    referencedSavedSecretRevisions: DeploymentEnvironmentCreateStorageInputV1Schema.shape.referencedSavedSecretRevisions,
}));
const templateUpdateStorageInputSchema = lazyZodSchema(() => z.safeExtend(DeploymentEnvironmentUpdateInputV1Schema, {
    referencedSavedSecretRevisions: DeploymentEnvironmentUpdateStorageInputV1Schema.shape.referencedSavedSecretRevisions,
}));

/** Move spends its definition admission on the selected workspace, independently of runtime placement. */
export function isDeploymentMoveToRepositoryHttpEffect(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, reviewedChild?: ReviewedActionChildHttpProofV1): boolean {
    return readDeclaredPreparationScope(binding, reviewedChild)?.moveEffects.includes(effectActionId) === true;
}

/** Existing Source, Account-row and Artifact owners retain their mutation and content authority. */
export async function readDeploymentMoveToRepositoryHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
): Promise<boolean | null> {
    if (binding.actionId !== DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1) return null;
    if (!binding.environmentId || !isDeploymentMoveToRepositoryHttpEffect(binding, effectActionId, proof.reviewedChild)) return false;
    const environment = await tx.deploymentEnvironment.findUnique({ where: { id: binding.environmentId },
        select: { projectSourceId: true, contentArtifactId: true } });
    if (!environment) return false;
    const method = proof.method.toUpperCase();
    const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    const serverId = binding.serverIdentityId, environmentId = binding.environmentId;
    if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) {
        return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof);
    }
    if (effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        const input = readDeploymentSourceReadOperands(serverId, proof);
        return input !== null && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, input,
            undefined, undefined, effectActionId) === true;
    }
    if (effectActionId === PROJECT_SOURCE_UPDATE_ACTION_ID_V1) {
        const body = readBodyRecord(proof.body);
        const patch = body ? readBodyRecord(body.patch) : null;
        return method === 'PATCH' && body !== null && patch !== null && body.serverId === serverId
            && body.sourceId === environment.projectSourceId && patch.repository != null
            && Object.keys(patch).every(key => key === 'repository')
            && proof.path === `/v1/projects/sources/${encodeURIComponent(environment.projectSourceId)}`
            && matches({ id: environment.projectSourceId, ...body });
    }
    const candidateId = createDeploymentEnvironmentContentArtifactIdV1({ ...binding, environmentId });
    if (effectActionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1) {
        const input = DeploymentEnvironmentContentCasV1Schema.safeParse(proof.body);
        if (!input.success || input.data.contentArtifactId !== candidateId || input.data.contentHeaderVersion !== 1
            || input.data.contentBodyVersion !== 1) return false;
        return method === 'PATCH' && input.data.serverId === serverId && input.data.environmentId === environmentId
            && proof.path === `/v1/deployments/environments/${encodeURIComponent(environmentId)}`
            && matches(input.data)
            && computeActionInputApprovalDigestV1(effectActionId, input.data) === proof.reviewedChild?.inputDigest;
    }
    if (method === 'GET' && proof.body === undefined) {
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        for (const id of [environment.contentArtifactId, candidateId]) {
            if (id !== null && proof.path === `/v1/artifacts/${encodeURIComponent(id)}`) return matches({ id });
        }
    }
    const publication = await readDeploymentPrivateCandidatePublicationHttpPurpose(tx, environmentId, proof, candidateId,
        DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1);
    if (publication !== null) return publication;
    if (method !== 'POST') return false;
    const allowedKey = (key: unknown) => {
        const record = readBodyRecord(key);
        return record !== null && (record.kind === 'relationship-graph'
            || record.kind === 'workspace-ref' && record.serverId === serverId);
    };
    if (proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) {
        const body = readBodyRecord(proof.body);
        return body !== null && allowedKey(body.key) && matches(body);
    }
    if (proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) {
        const body = readBodyRecord(proof.body);
        return body !== null && Array.isArray(body.kinds) && body.kinds.length > 0
            && body.kinds.every(kind => kind === 'workspace-ref' || kind === 'relationship-graph')
            && (body.serverId === undefined || body.serverId === serverId) && matches(body);
    }
    if (proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/mutate`) {
        const body = readBodyRecord(proof.body);
        return body !== null && Array.isArray(body.mutations) && Array.isArray(body.expectedRefs)
            && body.mutations.every(mutation => {
                const record = readBodyRecord(mutation);
                return record !== null && allowedKey(record.key) && record.content !== null;
            })
            && body.expectedRefs.every(ref => {
                const record = readBodyRecord(ref);
                return record !== null && allowedKey(record.key);
            }) && matches(body);
    }
    return false;
}

/** Publication and native preparation consume the same admitted Environment locator. */
export async function readDeploymentPreparationEnvironmentIdInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, allocatedEnvironmentId?: string,
): Promise<string | null> {
    return binding.deploymentCandidatePublication?.environmentId
        ?? (binding.actionId === deploymentActionIds.DEPLOYMENT_DEPLOY_ACTION_ID_V1 ? binding.environmentId : undefined)
        ?? allocatedEnvironmentId ?? await readTemplateDeploymentEnvironmentIdInTx(tx, binding);
}

/** Consume the signed admitted Machine scope for finite preparation reads. */
export async function isDeploymentPreparationMachineReadHttpPurposeInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, _effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
): Promise<boolean> {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const match = /^\/v1\/machines\/([^/?#]+)$/u.exec(proof.path);
    if (!match) return false;
    let machineId: string;
    try { machineId = decodeURIComponent(match[1]); } catch { return false; }
    if (match[1] !== encodeURIComponent(machineId)
        || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, { id: machineId })) return false;
    const native = binding.deploymentNativeAdmission;
    if (binding.actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1
        && isDeploymentTelemetryNativeAdmissionV1(native) && native.collector === undefined) {
        // E2EE Project defaults are opened by the host before this operand is known.
        // This grants the read purpose; the Machine route retains requester access.
        return true;
    }
    // Mint admitted each signed Machine operand and the Environment's placement.
    // This transport consumes that scope; the Machine route retains requester access.
    return await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, { machineId }) === true;
}

function isNativeDeploymentPreparationRead(method: string, path: string): boolean {
    return method === 'GET'
        || path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`
        || path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`
        || path === '/v1/auth/api-tokens/encryption-access';
}

export type DeploymentRolloutRecoveryScope = NonNullable<ReturnType<typeof createDeploymentRolloutRecoveryPublicationV1>>;

export type DeploymentRolloutRecoveryAdmission = Readonly<{
    scope: DeploymentRolloutRecoveryScope;
    rollout: Readonly<{
        id: string;
        predecessorDeploymentId: string;
        targetLinkId: string;
    }>;
}>;

/** Pure deterministic recovery scope from the signed root + reviewed child (0 SQL). */
export function readDeploymentRolloutRecoveryScope(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    child?: ReviewedActionChildHttpProofV1,
): DeploymentRolloutRecoveryScope | undefined {
    if (effectActionId !== deploymentActionIds.DEPLOYMENT_ROLLBACK_ACTION_ID_V1) return undefined;
    const environmentId = readDeploymentRolloutRecoveryChildV1(binding, child);
    return environmentId ? createDeploymentRolloutRecoveryPublicationV1(binding, environmentId) : undefined;
}

/** Candidate mutation is native preparation, including the explicitly requested template deploy. */
export function isDeploymentCandidatePublicationEffect(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    rolloutRecoveryScope?: DeploymentRolloutRecoveryScope): boolean {
    return readDeclaredPreparationScope(binding)?.candidateEffects.includes(effectActionId) === true
        || effectActionId === deploymentActionIds.DEPLOYMENT_ROLLBACK_ACTION_ID_V1 && rolloutRecoveryScope !== undefined;
}

export async function readFailedDeploymentRolloutForRecoveryInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, child: ReviewedActionChildHttpProofV1 | undefined,
): Promise<DeploymentRolloutRecoveryAdmission | null> {
    const scope = readDeploymentRolloutRecoveryScope(binding, deploymentActionIds.DEPLOYMENT_ROLLBACK_ACTION_ID_V1, child);
    const operation = deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission);
    if (!scope || operation !== 'deploy' && operation !== 'promote') return null;
    const rollout = await tx.deployment.findFirst({ where: { environmentId: scope.environmentId, state: 'failed',
        operation,
        acceptedRequestEnvelopeDigest: binding.requestEnvelopeDigest, requestedByAccountId: binding.accountId,
        acceptedControllerMachineId: binding.machineId, acceptedControllerInstallationId: binding.installationId,
        targetLink: { sourceKind: 'host', targetKind: 'ownServer' }, predecessorDeploymentId: { not: null },
    }, select: { id: true, predecessorDeploymentId: true, targetLinkId: true } });
    return rollout && rollout.predecessorDeploymentId !== null
        ? { rollout: { id: rollout.id, predecessorDeploymentId: rollout.predecessorDeploymentId, targetLinkId: rollout.targetLinkId }, scope }
        : null;
}

/** A new request may read the old candidate only after Home binds its original publication and current pins. */
export async function admitReviewedDeploymentCandidateInTx(tx: Tx, input: Readonly<{
    request: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId' | 'serverIdentityId' | 'machineId' | 'requestId' | 'actionId' | 'target'>;
    installationId: string;
    environmentId: string;
    source: Readonly<{ id: string; revision: number }>;
    original: ExternalActionExecutionAuthorizationBindingV1 | null;
    candidate: Zod.infer<typeof DeploymentReviewedCandidateV1Schema>;
}>) {
    const { request, original, candidate } = input;
    const publication = original?.deploymentCandidatePublication;
    if (!original || !publication || publication.reviewed || !deploymentActionIds.isDeploymentMembershipActionIdV1(request.actionId)
        || !('authentication' in original) || original.authentication.kind !== 'account'
        || original.sessionActionOrigin !== undefined || original.workflowActionOrigin !== undefined
        || readExternalActionBindingAuthority(original) !== 'present_user' || original.requestId === request.requestId
        || original.accountId !== request.accountId || original.serverIdentityId !== request.serverIdentityId
        || original.actionId !== request.actionId || original.machineId !== request.machineId
        || original.installationId !== input.installationId || !sameStrictJsonValue(original.target, request.target)
        || publication.environmentId !== input.environmentId || publication.source.id !== input.source.id
        || publication.contentArtifactId !== candidate.contentArtifactId
        || (publication.environmentContentArtifactId !== undefined) !== (candidate.destinationContent !== undefined)) return null;
    if (publication.source.revision !== input.source.revision) return 'stale' as const;
    const receipt = await tx.artifact.findFirst({ where: { id: candidate.contentArtifactId, accountId: request.accountId,
        kind: DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1, deletedAt: null, headerVersion: candidate.contentHeaderVersion,
        bodyVersion: candidate.contentBodyVersion, deployments: { none: {} } }, select: { id: true } });
    if (!receipt) return 'stale' as const;
    const destination = candidate.destinationContent;
    if (destination) {
        const revision = { contentArtifactId: destination.contentArtifactId,
            contentHeaderVersion: destination.contentHeaderVersion, contentBodyVersion: destination.contentBodyVersion };
        const destinationCurrent = destination.contentArtifactId === publication.environmentContentArtifactId
            ? await tx.artifact.findFirst({ where: { id: destination.contentArtifactId, accountId: request.accountId,
                kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, deletedAt: null, headerVersion: destination.contentHeaderVersion,
                bodyVersion: destination.contentBodyVersion, deploymentEnvironments: { none: {} } }, select: { id: true } })
            // Contributed targets retain the destination's existing definition.
            : await tx.deploymentEnvironment.findFirst({ where: { id: input.environmentId, ...revision }, select: { id: true } });
        if (!destinationCurrent) return 'stale' as const;
    }
    return { ...publication, reviewed: candidate };
}

export function readReviewedDeploymentCandidateArtifactPurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>) {
    const reviewed = binding.deploymentCandidatePublication?.reviewed;
    if (!reviewed || binding.actionId !== effectActionId || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return undefined;
    return [reviewed, reviewed.destinationContent].find(ref => ref
        && proof.path === `/v1/artifacts/${encodeURIComponent(ref.contentArtifactId)}`
        && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, { id: ref.contentArtifactId })));
}

/**
 * 0-SQL pre-route check for candidate publication HTTP requests.
 * The 5 artifact routes backed by `candidateMutationGuard` run `readDeploymentCandidatePublicationHttpPurposeInTx`
 * once inside their own transaction (under the Environment lock); pre-checking here only rejects
 * non-candidate methods/paths or mismatched minted IDs without duplicating the DB queries.
 */
export function isDeploymentCandidateMutationGuardRoute(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    rolloutRecoveryScope?: DeploymentRolloutRecoveryScope,
): 'admit_in_route_guard' | 'check_db' | 'refuse' {
    if (!isDeploymentCandidatePublicationEffect(binding, effectActionId, rolloutRecoveryScope)) return 'refuse';
    const minted = rolloutRecoveryScope ?? binding.deploymentCandidatePublication;
    if (!minted || minted.reviewed) return 'check_db';
    const method = proof.method.toUpperCase();
    const matchesMinted = (id: string) => id === minted.contentArtifactId
        || id === minted.environmentContentArtifactId;
    if (method === 'POST' && proof.path === '/v1/artifacts') {
        const body = readBodyRecord(proof.body);
        if (!body || typeof body.id !== 'string' || !body.id) return 'refuse';
        return matchesMinted(body.id) ? 'admit_in_route_guard' : 'refuse';
    }
    const path = /^\/v1\/artifacts\/([^/?#]+)(?:\/access\/(grants|recipients|key-envelopes))?$/u.exec(proof.path);
    if (!path) return 'refuse';
    let id: string;
    try { id = decodeURIComponent(path[1]!); } catch { return 'refuse'; }
    if (!id || encodeURIComponent(id) !== path[1]) return 'refuse';
    // `/v1/artifacts/read` is the batch read route, never an artifact update.
    if (path[2] === undefined && id === 'read') return 'refuse';
    if (!matchesMinted(id)) return 'refuse';
    if (method === 'POST' && path[2] === undefined) return 'admit_in_route_guard';
    if (method === 'PUT' && path[2] === 'grants') return 'admit_in_route_guard';
    if (method === 'GET' && proof.body === undefined && path[2] === 'recipients') return 'admit_in_route_guard';
    if (method === 'POST' && path[2] === 'key-envelopes') return 'admit_in_route_guard';
    if (method === 'GET' && proof.body === undefined && (path[2] === 'grants' || path[2] === undefined)) return 'check_db';
    return 'refuse';
}

/** Native preparation spends only canonical candidate identities for this signed root. */
export async function isDeploymentCandidatePublicationHttpPurposeInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    rolloutRecovery?: DeploymentRolloutRecoveryAdmission,
): Promise<boolean> {
    return await readDeploymentCandidatePublicationHttpPurposeInTx(tx, binding, effectActionId, proof, { rolloutRecovery }) !== null;
}

/** Pre-deployment receipt candidates inherit their Source audience and Link View grants without persisting ArtifactGrant rows. */
async function readCandidateReceiptSourceReadersInTx(tx: Tx, input: Readonly<{
    artifactId: string;
    custody: Readonly<{ source: ProjectSourceV1; owner: ProjectSourceOwnerV1 }>;
    targetLinkId?: string;
}>): Promise<readonly ArtifactSourceReader[]> {
    const artifact = await tx.artifact.findFirst({
        where: { id: input.artifactId, ...artifactVisibleWhere },
        select: artifactAccessFactsSelect(),
    });
    if (!artifact || artifact.kind !== DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1) return [];
    const [audience = []] = await resolveProjectSourceAudienceScopesInTx(tx, [input.custody.source]);
    const linkGrantees = input.targetLinkId
        ? await readReceiptLinkGranteesInTx(tx, { linkIds: [input.targetLinkId] })
        : null;
    const eligibleAccountIds = new Set<string>();
    for (const reader of audience) {
        if (reader.fullReceiptHistory) eligibleAccountIds.add(reader.accountId);
    }
    if (input.targetLinkId) {
        for (const accountId of linkGrantees?.get(input.targetLinkId) ?? []) {
            eligibleAccountIds.add(accountId);
        }
    }
    if (eligibleAccountIds.size === 0) return [];
    return projectArtifactSourceReadersFromFacts({
        artifact,
        reference: {
            projectSourceId: input.custody.source.id,
            contentArtifactId: input.artifactId,
            expectedStoredKind: DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1,
        },
        admittedSource: input.custody,
        readers: [...eligibleAccountIds].map(accountId => ({ accountId, account: { status: 'active' as const } })),
    });
}

/** Both publication and native review consume the same signed root and Environment allocation. */
export async function readAdmittedDeploymentCandidatePublicationInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1,
) {
    const minted = binding.deploymentCandidatePublication;
    const allocatedCreate = binding.actionId === deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1;
    const environmentId = await readDeploymentPreparationEnvironmentIdInTx(tx, binding);
    if (!environmentId) return null;
    // Root mint admitted this finite preparation. Publication consumes its
    // resource custody, without re-admitting the requester after withdrawal.
    const row = await tx.deploymentEnvironment.findUnique({ where: { id: environmentId } });
    const custody = row ? await readProjectSourceCustodyInTx(tx, row.projectSourceId) : null;
    const preparation = binding.deploymentPreparationAdmission;
    const selectedSource = preparation && 'source' in preparation ? preparation.source : undefined;
    if (!row || !custody
        || row.deletedAt && deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) !== 'teardown'
        || row.controllerMachineId !== binding.machineId
        || minted && row.projectSourceId !== minted.source.id
        || !minted && (preparation?.operation !== 'template' && !allocatedCreate
            || selectedSource !== undefined && row.projectSourceId !== selectedSource.id)) return null;
    const scope = minted ?? createDeploymentCandidatePublicationV1({ ...binding, environmentId,
        source: { id: custody.source.id, revision: custody.source.revision } });
    return { scope, row, custody };
}

async function readDeploymentCandidatePublicationHttpPurposeInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    options?: Readonly<{ includeSourceReaders?: boolean; rolloutRecovery?: DeploymentRolloutRecoveryAdmission }>,
) {
    const recoveryScope = options?.rolloutRecovery?.scope
        ?? readDeploymentRolloutRecoveryScope(binding, effectActionId, proof.reviewedChild);
    if (!isDeploymentCandidatePublicationEffect(binding, effectActionId, recoveryScope)) return null;
    const recovery = recoveryScope
        ? (options?.rolloutRecovery ?? await readFailedDeploymentRolloutForRecoveryInTx(tx, binding, proof.reviewedChild))
        : null;
    if (recoveryScope && !recovery) return null;
    const minted = recovery?.scope ?? binding.deploymentCandidatePublication;
    if (minted?.reviewed) {
        return readReviewedDeploymentCandidateArtifactPurpose(binding, effectActionId, proof) ? { publicationGrants: [] } : null;
    }
    const projected = await readAdmittedDeploymentCandidatePublicationInTx(tx, binding);
    if (!projected) return null;
    const { row, custody } = projected;
    const scope = recovery?.scope ?? projected.scope;
    const preparation = binding.deploymentPreparationAdmission;
    const candidateReceiptTargetLinkId = (
        preparation?.operation === 'template'
            ? (preparation.target.kind === 'existing' ? preparation.target.targetLinkId : undefined)
            : binding.deploymentNativeAdmission?.kind === 'restart'
                ? binding.deploymentNativeAdmission.targetLinkId
                : deploymentOperationForRootActionV1(binding.actionId, preparation) !== 'teardown'
                    && binding.actionId !== deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1
                    ? row.runtimeTargetLinkId ?? undefined
                    : undefined
    );
    const admit = async (artifactId: string, requiredStoredKind: string): Promise<typeof custody & {
        publicationGrants: Pick<ArtifactAccessGrantSetInputV1, 'principal' | 'accessLevel'>[];
        requiredStoredKind: string; sourceReaders?: readonly ArtifactSourceReader[];
    }> => {
        const publicationGrants: Pick<ArtifactAccessGrantSetInputV1, 'principal' | 'accessLevel'>[] = [];
        publicationGrants.push({ principal: custody.owner, accessLevel: 'admin' });
        if (artifactId === scope.contentArtifactId && row.contentArtifactId !== null) {
            const audience = await readArtifactAccessGrantsForAdmittedCustodyInTx(tx, row.contentArtifactId);
            for (const grant of audience) {
                if (!sameStrictJsonValue(grant.principal, custody.owner)) {
                    publicationGrants.push({ principal: grant.principal, accessLevel: 'view' });
                }
            }
        }
        return { ...custody, publicationGrants, requiredStoredKind };
    };
    const withCandidateSourceReaders = async (
        admitted: Awaited<ReturnType<typeof admit>>,
        artifactId: string,
    ) => {
        if (!options?.includeSourceReaders || artifactId !== scope.contentArtifactId) return admitted;
        const sourceReaders = await readCandidateReceiptSourceReadersInTx(tx, {
            artifactId,
            custody,
            targetLinkId: candidateReceiptTargetLinkId,
        });
        return { ...admitted, sourceReaders };
    };
    // Receipt admission consumes preparation authority. Native transitions keep
    // their existing, separate accepted-execution writer after this point.
    if (await tx.deployment.findFirst({ where: { contentArtifactId: scope.contentArtifactId }, select: { id: true } })) return null;
    const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    const method = proof.method.toUpperCase();
    const kindFor = (id: string) => id === scope.contentArtifactId ? DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1
        : id === scope.environmentContentArtifactId ? DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1 : undefined;
    if (method === 'POST' && proof.path === '/v1/artifacts') {
        const body = readBodyRecord(proof.body);
        if (!body || typeof body.id !== 'string') return null;
        const kind = kindFor(body.id);
        if (kind === undefined || body.kind !== undefined && body.kind !== kind
            || body.approvalState !== undefined || body.approvalSessionId !== undefined || !matches(body)) return null;
        return await withCandidateSourceReaders(await admit(body.id, kind), body.id);
    }
    const path = /^\/v1\/artifacts\/([^/?#]+)(?:\/access\/(grants|recipients|key-envelopes))?$/u.exec(proof.path);
    if (!path) return null;
    let id: string;
    try { id = decodeURIComponent(path[1]); } catch { return null; }
    const kind = kindFor(id);
    if (!kind || encodeURIComponent(id) !== path[1]) return null;
    if (id === scope.environmentContentArtifactId && await tx.deploymentEnvironment.findFirst({
        where: { contentArtifactId: id }, select: { id: true },
    })) return null;
    if (method === 'POST' && path[2] === undefined) {
        const body = readBodyRecord(proof.body);
        return body !== null && (body.kind === undefined || body.kind === kind)
            && body.approvalState === undefined && body.approvalSessionId === undefined
            && matches({ id, ...body }) ? await withCandidateSourceReaders(await admit(id, kind), id) : null;
    }
    const admitted = await admit(id, kind);
    if (method === 'GET' && proof.body === undefined
        && (path[2] === 'recipients' || path[2] === 'grants' || path[2] === undefined)) {
        if (!matches({ id })) return null;
        return path[2] === 'recipients' ? await withCandidateSourceReaders(admitted, id) : admitted;
    }
    if (method === 'PUT' && path[2] === 'grants') {
        const body = readBodyRecord(proof.body);
        return body !== null && body.artifactId === id
            && admitted.publicationGrants.some(grant => body.accessLevel === grant.accessLevel
                && sameStrictJsonValue(body.principal, grant.principal))
            && matches({ id, ...body }) ? await withCandidateSourceReaders(admitted, id) : null;
    }
    if (method === 'POST' && path[2] === 'key-envelopes') {
        const body = readBodyRecord(proof.body);
        return body !== null && body.artifactId === id && matches({ id, ...body })
            ? await withCandidateSourceReaders(admitted, id) : null;
    }
    return null;
}

/** Preparation and receipt admission take the same Environment lock before the Artifact parent. */
export function createDeploymentCandidateArtifactMutationGuard(input: Readonly<{
    binding: ExternalActionExecutionAuthorizationBindingV1; effectActionId: string; artifactId: string;
    proof: Readonly<{ method: string; path: string; body?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>;
}>): ArtifactMutationTransactionGuard {
    return {
        async admitInTx(tx, actual) {
            if (actual.actorAccountId !== input.binding.accountId || actual.artifactId !== input.artifactId) return null;
            if (input.proof.method.toUpperCase() !== 'GET') {
                const environmentId = await readDeploymentPreparationEnvironmentIdInTx(tx, input.binding);
                if (environmentId) await lockDeploymentEnvironmentInTx(tx, environmentId);
            }
            const admission = await readDeploymentCandidatePublicationHttpPurposeInTx(tx, input.binding,
                input.effectActionId, input.proof, { includeSourceReaders: true });
            if (!admission || !('requiredStoredKind' in admission)) return null;
            // The signed root already fixes this exact candidate's kind. It is
            // required for admission even when the writer has no query hints.
            return {
                publicationGrants: admission.publicationGrants,
                requiredStoredKind: admission.requiredStoredKind,
                ...(admission.sourceReaders ? { sourceReaders: admission.sourceReaders } : {}),
            };
        },
    };
}

export type DeploymentPreparationAuthorization = Readonly<{ ok: true }>
    | Readonly<{ ok: false; code: 'credential_scope_denied' | 'source_access_denied' | 'source_changed'; placement?: ActionExecuteFailure }>;

const preparationScopeDenied = { ok: false, code: 'credential_scope_denied' } as const;

/** A Source owner that may manage but cannot use the Machine keeps the Machine owner's share remedy. */
async function admitPreparationMachineInTx(tx: Tx, owner: ProjectSourceOwnerV1, machineId: string,
    installationId: string): Promise<DeploymentPreparationAuthorization> {
    const failure = await admitDeploymentMachineInTx(tx, owner, machineId, 'target', installationId);
    if (!failure) return { ok: true };
    const placement = projectDeploymentSourceMachinePlacementFailure(failure);
    return placement ? { ...preparationScopeDenied, placement } : preparationScopeDenied;
}

async function readCreateSource(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: CreateAdmission, authentication: DeploymentAuthentication): Promise<DeploymentPreparationAuthorization> {
    if (deploymentPreparationOperationForActionV1(binding.actionId) !== 'create') return { ok: false, code: 'credential_scope_denied' };
    const source = admission.source ? await resolveProjectSourceAccessInTx(tx, binding.accountId, admission.source.id, authentication) : null;
    const owner = admission.newProject?.owner ?? (source?.ok ? source.owner : null);
    if (!owner) return { ok: false, code: 'credential_scope_denied' };
    if (admission.newProject ? !await canManageProjectSourceOwnerInTx(tx, binding.accountId, owner, authentication)
        : !source?.ok || !source.canManageOwner) return { ok: false, code: 'source_access_denied' };
    const knownSourceAdmission = source?.ok
        ? { projectSourceId: source.source.id, admission: projectDeploymentSourceAdmission(source) }
        : undefined;
    if (admission.copyFrom) {
        const copied = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId,
            admission.copyFrom.environmentId, authentication, undefined, knownSourceAdmission);
        if (!copied.ok || copied.row.deletedAt) return { ok: false, code: 'credential_scope_denied' };
        if (copied.row.revision !== admission.copyFrom.expectedRevision) return { ok: false, code: 'source_changed' };
    }
    if (admission.preview) {
        const template = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId,
            admission.preview.templateEnvironmentId, authentication, undefined, knownSourceAdmission);
        if (!template.ok || !template.admission.canManage || template.row.deletedAt || template.row.purpose !== 'standard'
            || template.row.projectSourceId !== admission.source?.id) return { ok: false, code: 'credential_scope_denied' };
        // A template that moved since the caller read it is the same recoverable conflict as a stale copy source.
        if (template.row.revision !== admission.preview.expectedTemplateRevision
            || template.row.runtimeTargetLinkId !== admission.preview.runtimeTargetLinkId) return { ok: false, code: 'source_changed' };
    }
    if (admission.previewCompanionOfEnvironmentId && (!admission.preview || !admission.source
        || admission.purpose !== 'standard' || admission.protection !== 'nonProduction'
        || !await readPreviewCompanionMainInTx(tx, { projectSourceId: admission.source.id, preview: admission.preview,
            previewCompanionOfEnvironmentId: admission.previewCompanionOfEnvironmentId }))) return { ok: false, code: 'credential_scope_denied' };
    return { ok: true };
}

export interface DeploymentCreateHttpPurpose {
    readonly rootActionId: typeof deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1
        | typeof deploymentActionIds.DEPLOYMENT_TARGET_CHECK_ACTION_ID_V1;
    readonly effectActionId: string;
    readonly child?: Readonly<{ environmentId: string }>;
    readonly source?: ProjectSourceV1;
}

export type DeploymentTargetRetentionHttpPurpose = Readonly<{ kind: 'preparation-read' }>
    | Readonly<{ kind: 'reviewed-child'; requestId: string }>
    | Readonly<{ kind: 'restore-read'; machines: ManagedMachineV1[] }>;

/** Capture Link's readable operands once at issuance, from the canonical Environment admission. */
export async function readDeploymentLinkAdmissionInTx(tx: Tx,
    binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId' | 'serverIdentityId'>,
    environmentId: string, authentication: DeploymentAuthentication,
): Promise<NonNullable<ExternalActionExecutionAuthorizationBindingV1['deploymentLinkAdmission']> | null> {
    const loaded = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId, environmentId, authentication);
    return loaded.ok && !loaded.row.deletedAt && loaded.admission.canManage
        ? { environmentId: loaded.row.id, owner: loaded.admission.owner } : null;
}

/**
 * Adoption's existing-target check opens the runtime own-server links its owner-scoped
 * inventory read returned on this Machine; nothing outside that owner or Machine.
 */
async function isOwnerRuntimeOwnServerLinkContentInTx(tx: Tx, machineId: string, owner: ProjectSourceOwnerV1,
    artifactId: string): Promise<boolean> {
    const member = await tx.deploymentTargetLinkMachine.findFirst({ where: { machineId, state: 'active', targetLink: {
        contentArtifactId: artifactId, role: 'runtime', sourceKind: 'host', targetKind: 'ownServer', deletedAt: null, detachedAt: null,
    } }, select: { targetLink: { select: { id: true, environment: { select: {
        runtimeTargetLinkId: true, projectSourceId: true, deletedAt: true } } } } } });
    const environment = member?.targetLink.environment;
    return Boolean(environment && environment.runtimeTargetLinkId === member.targetLink.id && !environment.deletedAt
        && sameStrictJsonValue(await readProjectSourceOwnerInTx(tx, environment.projectSourceId), owner));
}

/** A target-link inventory read stays inside the one owner its root admitted. */
function isOwnerTargetLinkListHttpPurpose(serverIdentityId: string, owner: ProjectSourceOwnerV1,
    proof: Readonly<{ method: string; body?: unknown; routeInput?: unknown }>,
    target?: TargetCheckAdmission['target']): boolean {
    if (proof.method.toUpperCase() !== 'POST' || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, proof.body)) return false;
    const body = readBodyRecord(proof.body);
    if (!body || body.serverId !== serverIdentityId || !sameStrictJsonValue(body.scope, owner)
        || !Object.keys(body).every(key => key === 'serverId' || key === 'scope' || key === 'selection' || key === 'cursor' || key === 'limit')) return false;
    const selection = readBodyRecord(body.selection);
    const selected = selection ? readBodyRecord(selection.source) : null;
    return target === undefined || selected?.kind === 'plugin' && sameStrictJsonValue(selected.contribution, target);
}

async function isServingReceiptForAdmittedLinkReplacement(tx: Tx,
    admission: NonNullable<ExternalActionExecutionAuthorizationBindingV1['deploymentLinkAdmission']>,
    receipt: { id: string } | { contentArtifactId: string }): Promise<boolean> {
    const replacement = admission.replacement;
    return replacement !== undefined && await tx.deploymentTargetLink.findFirst({ where: {
        id: replacement.replacesLinkId, environmentId: admission.environmentId,
        sourceKind: 'host', role: 'runtime', deletedAt: null, detachedAt: null,
        activeDeployment: { is: { ...receipt, environmentId: admission.environmentId } },
    }, select: { id: true } }) !== null;
}

/** One purpose owner confines Link preparation reads and mutation to its signed admission. */
export async function readDeploymentLinkPreparationHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    isHttpOperation: (actionId: typeof DEPLOYMENT_PREPARATION_READ_ACTION_IDS_V1[number] | DeploymentDomainMetadataReadActionIdV1
        | typeof deploymentActionIds.DEPLOYMENT_TARGET_LINK_ACTION_ID_V1) => boolean,
): Promise<boolean | null> {
    if (binding.actionId !== deploymentActionIds.DEPLOYMENT_TARGET_LINK_ACTION_ID_V1) return null;
    const admission = binding.deploymentLinkAdmission;
    const declaredRead = readDeclaredDeploymentPreparationHttpRead(binding, effectActionId, proof, isHttpOperation);
    if (declaredRead?.actionId === deploymentActionIds.DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1) {
        return admission !== undefined && declaredRead.environmentId === admission.environmentId
            && declaredRead.deploymentId !== undefined
            && await isServingReceiptForAdmittedLinkReplacement(tx, admission, { id: declaredRead.deploymentId });
    }
    const read = await readDeploymentPreparationHttpReadPurpose(tx, binding, declaredRead);
    if (read) {
        return await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, proof.routeInput,
            undefined, undefined, read.actionId) === true;
    }
    if (proof.path === '/v1/deployments/targets/list') {
        return admission !== undefined && effectActionId === binding.actionId
            && isOwnerTargetLinkListHttpPurpose(binding.serverIdentityId, admission.owner, proof);
    }
    const method = proof.method.toUpperCase();
    const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    if (isAccountEncryptionCurrentnessHttpRead(proof)) {
        return admission !== undefined && effectActionId === binding.actionId && proof.reviewedChild === undefined;
    }
    if (proof.path === '/v1/artifacts') {
        const body = readBodyRecord(proof.body);
        return admission !== undefined && effectActionId === binding.actionId && method === 'POST' && body !== null
            && body.id === createDeploymentLinkContentArtifactIdV1({ ...binding, deploymentLinkAdmission: admission })
            && body.kind === DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1
            && body.approvalState === undefined && body.approvalSessionId === undefined && matches(body);
    }
    const artifact = /^\/v1\/artifacts\/([^/?#]+)(?:\/access\/(grants|recipients|key-envelopes))?$/u.exec(proof.path);
    if (artifact) {
        if (!admission || effectActionId !== binding.actionId) return false;
        const id = createDeploymentLinkContentArtifactIdV1({ ...binding, deploymentLinkAdmission: admission });
        if (artifact[1] !== encodeURIComponent(id)) {
            if (method !== 'GET' || proof.body !== undefined || artifact[2] !== undefined) return false;
            let existingId: string;
            try { existingId = decodeURIComponent(artifact[1]); } catch { return false; }
            if (encodeURIComponent(existingId) !== artifact[1] || !matches({ id: existingId })) return false;
            const environmentContent = await tx.deploymentEnvironment.findFirst({ where: {
                id: admission.environmentId, contentArtifactId: existingId, deletedAt: null,
            }, select: { id: true } });
            if (environmentContent) return true;
            if (await isServingReceiptForAdmittedLinkReplacement(tx, admission, { contentArtifactId: existingId })) return true;
            // Inventory comparison opens existing Link content in the admitted owner scope.
            // The Artifact route still owns requester access and Account-mode disclosure.
            if (await tx.deploymentTargetLink.findFirst({ where: {
                ...deploymentTargetLinkInventoryWhere({ scope: admission.owner }), contentArtifactId: existingId,
            }, select: { id: true } }) !== null) return true;
            // An approved replay re-reads the Link content its pre-approval run prepared under the
            // original binding: the requester's own not-yet-linked Link publication in this owner scope.
            if (admission.owner.kind === 'account' && admission.owner.accountId !== binding.accountId) return false;
            return await tx.artifact.findFirst({ where: { id: existingId, accountId: binding.accountId, deletedAt: null,
                kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, deploymentTargetLinks: { none: {} },
                ...(admission.owner.kind === 'team'
                    ? { grants: { some: { teamId: admission.owner.teamId, accessLevel: 'admin' } } } : {}) },
                select: { id: true } }) !== null;
        }
        if (method === 'GET' && proof.body === undefined
            && (artifact[2] === undefined || artifact[2] === 'grants' || artifact[2] === 'recipients')) return matches({ id });
        if (method === 'PUT' && artifact[2] === 'grants') {
            const body = readBodyRecord(proof.body);
            return body !== null && admission.owner.kind === 'team' && body.artifactId === id
                && body.accessLevel === 'admin' && sameStrictJsonValue(body.principal, admission.owner)
                && matches({ id, ...body });
        }
        if (method === 'POST' && artifact[2] === 'key-envelopes') {
            const body = readBodyRecord(proof.body);
            return body !== null && body.artifactId === id && matches({ id, ...body });
        }
        return false;
    }
    // The existing transport owner recognizes and validates the Link POST once.
    if (effectActionId === binding.actionId && isHttpOperation(binding.actionId)) {
        const body = proof.body;
        if (admission === undefined || body === null || typeof body !== 'object'
            || !('environmentId' in body) || body.environmentId !== admission.environmentId) return false;
        try {
            return sameStrictJsonValue(projectExternalActionDeploymentLinkReplacementV1(binding.actionId, body), admission.replacement);
        } catch { return false; }
    }
    return null;
}

/** Opens the exact retained Domain through the signed requester's ordinary Artifact access. */
export async function readDeploymentDomainMaintenanceSourceInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, artifactId: string): Promise<false | null | Extract<ArtifactFullReadResult, { ok: true }>> {
    const admission = binding.deploymentNativeAdmission;
    if (!isDeploymentDomainAddActionIdV1(binding.actionId) || effectActionId !== binding.actionId
        || !isDeploymentDomainNativeAdmissionV1(admission) || admission.actionId !== effectActionId
        || !admission.maintenanceSource) return null;
    const { expectedDomainRevision, targetLinkId, ...content } = admission.maintenanceSource;
    if (artifactId !== content.contentArtifactId) return null;
    const retained = await tx.deploymentDomain.findFirst({ where: {
        id: admission.domainId, environmentId: admission.environmentId, revision: expectedDomainRevision,
        targetLinkId, ...content, deletedAt: null,
        targetLink: { targetKind: 'ownServer' },
        contentArtifact: { kind: DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1, deletedAt: null },
    }, select: { id: true } });
    if (!retained) return false;
    const read = await readArtifactForCallerInTx(tx, { actorAccountId: binding.accountId, artifactId, pinnedContent: content });
    return read.ok ? read : false;
}

/** Authored Domain preparation retains its root Environment and create-only private candidate. */
export async function readDeploymentDomainPreparationHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    admittedEnvironmentId?: string,
    acceptedReceipt = false,
    preparationRead?: Readonly<{ artifact: boolean; environment: boolean }>,
    domainContentRead?: Readonly<{ artifactId: string; environmentId?: string }>,
): Promise<boolean | null> {
    const reviewed = binding.actionId !== effectActionId ? proof.reviewedChild : undefined;
    const admission = reviewed?.deploymentNativeAdmission ?? binding.deploymentNativeAdmission;
    if (deploymentChildEffectActionIdForRootV1(binding.actionId, binding.deploymentPreparationAdmission, effectActionId) !== effectActionId) return null;
    // Membership and teardown-removal reads are confined to retained Domain content of the
    // accepted job's Environment. Writes consume the accepted Domain capture at their existing owners.
    const teardownRemoval = binding.actionId === 'deployments.teardown' && isDeploymentDomainRemoveActionIdV1(effectActionId);
    if (teardownRemoval || isDeploymentDomainAddActionIdV1(effectActionId)
        && isDeploymentMembershipActionIdV1(binding.actionId, binding.deploymentPreparationAdmission)
        && reviewed?.actionId !== effectActionId) {
        return domainContentRead
            ? isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, domainContentRead.artifactId,
                domainContentRead.environmentId, 'retainedDomainArtifact')
            : null;
    }
    if (!isDeploymentDomainAddActionIdV1(effectActionId)) return null;
    if (binding.actionId !== effectActionId && !readDeploymentReviewedChildV1(binding, reviewed, effectActionId)) return false;
    if (!isDeploymentDomainNativeAdmissionV1(admission) || admission.actionId !== effectActionId
        || admission.authoredMetadataDigest === undefined) {
        // Prepared-reference Create children retain their incumbent exact-input
        // admission; an authored rewrite cannot borrow that compatibility path.
        return proof.body && typeof proof.body === 'object' && 'authoredInputDigest' in proof.body ? false : null;
    }
    const id = createDeploymentDomainContentArtifactIdV1({ ...binding, deploymentNativeAdmission: admission,
        ...(reviewed ? { reviewedChild: reviewed } : {}) });
    const publication = await readDeploymentPrivateCandidatePublicationHttpPurpose(tx, admission.environmentId, proof, id,
        DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1);
    if (publication === false) return false;
    const environmentRead = preparationRead?.environment ? readBodyRecord(proof.routeInput) : null;
    if (reviewed && acceptedReceipt && (preparationRead?.artifact
        || environmentRead !== null && environmentRead.serverId === binding.serverIdentityId
            && environmentRead.environmentId === admission.environmentId)) {
        // Deploy may already have succeeded while its reviewed Domain child is
        // preparing. Retain that root's Environment and ordinary requester Artifact
        // access; do not reopen deployment authority or borrow an in-progress slot.
        return await readTemplateDeploymentEnvironmentIdInTx(tx, binding) === admission.environmentId;
    }
    if (publication === null && admittedEnvironmentId === undefined) return null;
    if (reviewed && (!acceptedReceipt
        || await readTemplateDeploymentEnvironmentIdInTx(tx, binding) !== admission.environmentId)) return false;
    // The Domain purpose owner already matched the prepared storage operand.
    // This owner binds that operand and private publication to the root's Environment.
    return publication ?? admittedEnvironmentId === admission.environmentId;
}

/** The reviewed database child can prepare and publish the selected Environment's bindings candidate. */
export async function readDeploymentDatabaseReadAccessBindingHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
): Promise<boolean> {
    const setup = readDeploymentDatabaseReadAccessBindingChildV1(binding, proof.reviewedChild);
    if (!setup) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const { environmentId, targetLinkId } = setup;
    const id = createDeploymentEnvironmentContentArtifactIdV1({ ...binding, environmentId, actionId: DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 });
    const publication = await readDeploymentPrivateCandidatePublicationHttpPurpose(tx, environmentId, proof, id,
        DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1);
    if (publication !== null) return publication;
    if (proof.method.toUpperCase() !== 'POST') return false;
    const base = `/v1/deployments/environments/${encodeURIComponent(environmentId)}`;
    const matches = (input: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, input);
    if (proof.path === `${base}/secret-launch-admission`) {
        const body = readBodyRecord(proof.body);
        if (!body || body.serverId !== binding.serverIdentityId || body.environmentId !== environmentId
            || !matches(body)) return false;
        const materialization = readBodyRecord(body.materialization);
        const preparation = 'kind' in body ? body
            : body.machineId === binding.machineId && body.installationId === binding.installationId
                && materialization?.kind === 'bindings' ? materialization : undefined;
        return preparation !== undefined && preparation.buildMachineId === undefined
            && Array.isArray(preparation.dataRoleTargetLinkIds)
            && preparation.dataRoleTargetLinkIds.includes(targetLinkId);
    }
    if (proof.path !== `${base}/bindings`) return false;
    const body = readBodyRecord(proof.body);
    return body !== null && body.serverId === binding.serverIdentityId && body.environmentId === environmentId
        && body.contentArtifactId === id && body.contentHeaderVersion === 1 && body.contentBodyVersion === 1
        && body.telemetryMachineId === undefined && body.telemetryCapabilities === undefined
        && body.targetLinkContent === undefined && matches(body);
}

/**
 * The same read setup's candidate reads, signed by its admitted root. A writer's Artifact GETs carry the root,
 * not the child's review proof, so a Team-owned Environment's grant preparation reopens the candidate (and reads
 * its grants and recipients) this way. Only reads of that one fixed candidate id are admitted.
 */
export async function readDeploymentDatabaseReadAccessCandidateReadHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
): Promise<boolean> {
    const setup = readDeploymentDatabaseReadAccessSetupV1(binding.deploymentReadAdmission);
    if (!setup?.allowsBindingWrite || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const id = createDeploymentEnvironmentContentArtifactIdV1({ ...binding, environmentId: setup.environmentId,
        actionId: DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 });
    return await readDeploymentPrivateCandidatePublicationHttpPurpose(tx, setup.environmentId, proof, id,
        DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1) === true;
}

/** Environment setup publishes only its reviewed configuration and bindings candidate. */
export async function readDeploymentEnvironmentSetupHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    createdEnvironmentId?: string,
): Promise<boolean | null> {
    const reviewed = binding.actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1
        || binding.actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1 ? undefined : proof.reviewedChild;
    const admission = reviewed?.deploymentNativeAdmission ?? binding.deploymentNativeAdmission;
    if (!isDeploymentBackupConfigureNativeAdmissionV1(admission) && !isDeploymentTelemetryNativeAdmissionV1(admission)) return null;
    const telemetry = isDeploymentTelemetryNativeAdmissionV1(admission);
    if (reviewed && (createdEnvironmentId !== admission.environmentId || reviewed.actionId !== effectActionId)) return false;
    const bindings = effectActionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1;
    // The child's native admission kind selects its one declared bindings role.
    if (bindings && readDeploymentReviewedChildV1(binding, proof.reviewedChild, effectActionId)?.entry.role
        !== (telemetry ? DEPLOYMENT_TELEMETRY_BINDINGS_CHILD_ROLE_V1 : DEPLOYMENT_BACKUP_BINDINGS_CHILD_ROLE_V1)) return false;
    const domainRead = telemetry && effectActionId === deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1;
    if (!bindings && !domainRead && effectActionId !== admission.actionId
        && effectActionId !== deploymentActionIds.DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 && effectActionId !== PROJECT_SOURCE_READ_ACTION_ID_V1) return false;
    const method = proof.method.toUpperCase();
    const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    if (telemetry && admission.publicCollectorDomain && method === 'GET' && proof.body === undefined
        && (domainRead || effectActionId === admission.actionId && proof.path.startsWith('/v1/artifacts/'))) {
        // The reviewed public collector Domain and its bound content are read through the one scope.
        // The Domain-read effect is first bound to its own declared Domain GET transport.
        if (domainRead) {
            const transport = getActionSpec(deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1).serverTransport;
            const read = DeploymentDomainGetInputV1Schema.safeParse(proof.routeInput);
            if (!transport || !read.success || bindHomeDomainHttpRequestV1({ transport,
                inputSchema: DeploymentDomainGetInputV1Schema, input: read.data }).path !== proof.path) return false;
            return await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, read.data,
                undefined, undefined, deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1) === true;
        }
        const [contentArtifactId] = (await readAdmittedDeploymentScopeInTx(tx, binding, undefined,
            deploymentActionIds.DEPLOYMENT_DOMAIN_GET_ACTION_ID_V1))?.artifactIds ?? [];
        if (contentArtifactId && proof.path === `/v1/artifacts/${encodeURIComponent(contentArtifactId)}`) return matches({ id: contentArtifactId });
    }
    if (domainRead) return false;
    const environment = await tx.deploymentEnvironment.findUnique({ where: { id: admission.environmentId },
        select: { id: true, projectSourceId: true, contentArtifactId: true,
            runtimeTargetLink: { select: { contentArtifactId: true } } } });
    if (!environment) return false;
    if (method === 'GET' && proof.body === undefined) {
        if (!bindings && await isDeploymentPreparationMachineReadHttpPurposeInTx(tx,
            { ...binding, deploymentNativeAdmission: admission }, effectActionId, proof)) return true;
        if (await isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx,
            { ...binding, deploymentNativeAdmission: admission }, proof, false, undefined, true)) return true;
        if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) return false;
        if (bindings || effectActionId === admission.actionId) {
            if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
            if (proof.path === '/v1/account/encryption') return matches({});
            if (environment.contentArtifactId !== null && proof.path === `/v1/artifacts/${encodeURIComponent(environment.contentArtifactId)}`) return matches({ id: environment.contentArtifactId });
            // Telemetry setup and its bindings writer open the current runtime Link (equal-Off check or rewrite).
            const runtimeLinkArtifactId = telemetry ? environment.runtimeTargetLink?.contentArtifactId : undefined;
            if (runtimeLinkArtifactId && proof.path === `/v1/artifacts/${encodeURIComponent(runtimeLinkArtifactId)}`)
                return matches({ id: runtimeLinkArtifactId });
        }
        if (!bindings) {
            if (effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
                const source = readDeploymentSourceReadOperands(binding.serverIdentityId, proof);
                return source !== null && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, source,
                    undefined, undefined, effectActionId) === true;
            }
            if (effectActionId !== admission.actionId) return false;
            if (!telemetry) {
                const artifact = readDeploymentPreparationArtifactRoute(proof.path);
                if (artifact && artifact.step === undefined && matches({ id: artifact.artifactId })) {
                    if (admission.managedTargetLinkId) {
                        const selected = await readCurrentManagedDataTargetLinksInTx(tx, { environmentId: environment.id,
                            targetLinkIds: [admission.managedTargetLinkId] });
                        if (selected?.[0]?.contentArtifactId === artifact.artifactId) return true;
                    } else if (admission.intent === 'rekeyAndSave'
                        && await hasCurrentManagedDataTargetLinkInTx(tx, environment.id, artifact.artifactId)) return true;
                }
            }
            if (proof.path === `/v1/projects/${encodeURIComponent(environment.projectSourceId)}/deployment-defaults?serverId=${encodeURIComponent(binding.serverIdentityId)}`)
                return matches({ serverId: binding.serverIdentityId, id: environment.projectSourceId });
            const defaults = await readProjectDeploymentDefaultsContentInTx(tx, binding.accountId, environment.projectSourceId);
            if (defaults.ok && defaults.content && proof.path === `/v1/artifacts/${encodeURIComponent(defaults.content.contentArtifactId)}`)
                return matches({ id: defaults.content.contentArtifactId });
        }
    }
    if (telemetry && !bindings || !telemetry && admission.intent === 'rekeyAndSave' && !bindings) return false;
    const matchesBindingRevision = (revision: number) => revision === admission.expectedRevision
        || !telemetry && admission.intent !== 'rekeyAndSave' && revision === admission.expectedRevision + 1;
    if (!telemetry && admission.intent === 'test' || effectActionId !== admission.actionId && !bindings) return false;
    const id = createDeploymentEnvironmentContentArtifactIdV1({ ...binding, environmentId: admission.environmentId,
        actionId: bindings ? DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 : DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1 });
    // Telemetry bindings on a platform runtime Link also publish that Link's candidate.
    const linkCandidateId = telemetry && bindings ? readDeploymentBindingsCandidateIds(binding, admission.environmentId).link : undefined;
    const publication = linkCandidateId
        ? await readDeploymentBindingsCandidatePublicationHttpPurpose(tx, binding, admission.environmentId, proof)
        : await readDeploymentPrivateCandidatePublicationHttpPurpose(tx, admission.environmentId, proof, id,
            DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1);
    if (publication !== null) return publication;
    if (method !== 'POST') return false;
    const base = `/v1/deployments/environments/${encodeURIComponent(admission.environmentId)}`;
    if (bindings && proof.path === `${base}/secret-launch-admission`) {
        const body = readBodyRecord(proof.body);
        if (!body || body.serverId !== binding.serverIdentityId || body.environmentId !== admission.environmentId
            || !matches(body)) return false;
        if ('kind' in body) {
            return typeof body.expectedRevision === 'number' && matchesBindingRevision(body.expectedRevision)
                && body.buildMachineId === undefined;
        }
        const materialization = readBodyRecord(body.materialization);
        return body.machineId === binding.machineId && body.installationId === binding.installationId
            && materialization !== null && materialization.kind === 'bindings'
            && typeof materialization.expectedRevision === 'number' && matchesBindingRevision(materialization.expectedRevision)
            && materialization.buildMachineId === undefined;
    }
    const body = readBodyRecord(proof.body);
    if (!body || proof.path !== `${base}/${bindings ? 'bindings' : 'backup'}`
        || body.serverId !== binding.serverIdentityId || body.environmentId !== admission.environmentId
        || body.contentArtifactId !== id || body.contentHeaderVersion !== 1 || body.contentBodyVersion !== 1
        || typeof body.expectedRevision !== 'number'
        || !matches(body)) return false;
    const candidate = body.targetLinkContent as DeploymentBindingsSetStorageInputV1['targetLinkContent'];
    const acknowledgement = body.telemetrySyncAcknowledgement;
    if (acknowledgement && (!telemetry || !bindings || !candidate)) return false;
    // The writer verifies the current Workers Link and unchanged artifacts under its Environment lock.
    const activation = telemetry && acknowledgement && body.expectedRevision === admission.expectedRevision + 1;
    return (bindings ? activation || matchesBindingRevision(body.expectedRevision) : body.expectedRevision === admission.expectedRevision)
        && (!telemetry || (activation ? !('telemetryMachineId' in body)
            : 'telemetryMachineId' in body
                && (admission.collector === undefined || body.telemetryMachineId === (admission.collector?.machineId ?? null))))
        && (!telemetry || await isAdmittedBindingsLinkCandidateInTx(tx, binding, candidate, linkCandidateId));
}

/**
 * A bindings write may carry only its own published Link candidate for a Link of the
 * admitted Environment. The bindings writer pins the runtime Link and its current revision.
 */
async function isAdmittedBindingsLinkCandidateInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    candidate: DeploymentBindingsSetStorageInputV1['targetLinkContent'], linkCandidateId: string | undefined): Promise<boolean> {
    if (candidate === undefined) return true;
    return linkCandidateId !== undefined && candidate.contentArtifactId === linkCandidateId
        && candidate.contentHeaderVersion === 1 && candidate.contentBodyVersion === 1
        && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, { targetLinkId: candidate.targetLinkId }) === true;
}


/** First setup spends the existing signed Environment or Domain admission and its Environment's Source custody. */
async function readConfigurationDefaultsEnvironmentInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1) {
    const admission = readDeploymentConfigurationDefaultsAdmission(binding);
    if (!admission) return null;
    const environment = await tx.deploymentEnvironment.findUnique({ where: { id: admission.environmentId },
        select: { id: true, projectSourceId: true, controllerMachineId: true, contentArtifactId: true, deletedAt: true } });
    return environment && !environment.deletedAt && environment.controllerMachineId === binding.machineId ? environment : null;
}

/**
 * Deployment preparation and native work select the workspace references they require.
 * Row keys carry the Home server identity (O-DEPLOY ruling 2026-11-12); the row reader owns Account isolation.
 */
export function isDeploymentWorkspaceListHttpPurpose(serverId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
): boolean {
    if (proof.method.toUpperCase() !== 'POST') return false;
    if (proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) {
        const read = ProjectAccountRowReadRequestV1Schema.safeParse(proof.body);
        return read.success && read.data.key.kind === 'workspace-ref'
            && read.data.key.serverId === serverId && read.data.includeAuthoringSession === undefined
            && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, proof.body));
    }
    if (proof.path !== `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return false;
    const body = readBodyRecord(proof.body);
    return body !== null && body.serverId === serverId
        && Array.isArray(body.kinds) && body.kinds.length === 1 && body.kinds[0] === 'workspace-ref'
        && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, body));
}

/** Preparation reopens only the checkout reference carried in its signed input. */
function isDeploymentWorkspaceReadHttpPurpose(serverId: string,
    workspace: Extract<DeploymentPreparationAdmissionV1, { operation: 'prepare' }>['workspace'],
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
): boolean {
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) return false;
    const body = readBodyRecord(proof.body);
    return body !== null && sameStrictJsonValue(body, {
        key: { ...workspace, serverId },
    }) && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, body));
}

/** Signed authoring publishes one private candidate and retains its reviewed patch and CAS. */
export async function readDeploymentEnvironmentContentPreparationHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    isHttpOperation?: (actionId: string) => boolean,
): Promise<boolean | null> {
    const native = binding.deploymentNativeAdmission;
    if (binding.actionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1
        && isDeploymentEnvironmentUpdateNativeAdmissionV1(native) && native.workerBuilds) {
        if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) {
            return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof);
        }
        if (effectActionId !== binding.actionId) return null;
        const method = proof.method.toUpperCase();
        if (method === 'PATCH') {
            if (native.mode === 'preview') return false;
            const body = readBodyRecord(proof.body) as DeploymentEnvironmentUpdateStorageInputV1 | null;
            return body !== null && body.cloudflareWorkerBuilds !== undefined
                && body.serverId === binding.serverIdentityId
                && proof.path === `/v1/deployments/environments/${encodeURIComponent(native.environmentId)}`
                && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, body))
                && computeDeploymentEnvironmentUpdateInputDigestV1(body) === native.inputDigest;
        }
        if (method !== 'GET' || proof.body !== undefined) return false;
        const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
        if (proof.path === '/v1/account/encryption/currentness') return matches({});
        if (proof.path === `/v1/deployments/environments/${encodeURIComponent(native.environmentId)}?serverId=${encodeURIComponent(binding.serverIdentityId)}`)
            return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof);
        const { targetLinkId, expectedTargetLinkRevision } = native.workerBuilds;
        const artifact = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
        if (!artifact) return false;
        const environment = await tx.deploymentEnvironment.findFirst({ where: {
            id: native.environmentId, revision: native.expectedRevision, runtimeTargetLinkId: targetLinkId, deletedAt: null,
        }, select: { contentArtifactId: true } });
        if (!environment) return false;
        const isSelectedArtifact = (id: string) => artifact[1] === encodeURIComponent(id) && matches({ id });
        if (environment.contentArtifactId !== null && isSelectedArtifact(environment.contentArtifactId)) return true;
        const link = await tx.deploymentTargetLink.findFirst({ where: {
            id: targetLinkId, environmentId: native.environmentId, revision: expectedTargetLinkRevision,
            deletedAt: null, detachedAt: null,
        }, select: { contentArtifactId: true } });
        return link?.contentArtifactId != null && isSelectedArtifact(link.contentArtifactId);
    }
    if (binding.actionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1
        && isDeploymentPreviewPreparationReadEffect(binding, effectActionId)
        && isDeploymentEnvironmentUpdateNativeAdmissionV1(native)) {
        if (effectActionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1) {
            return isHttpOperation?.(effectActionId) === true
                && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, proof.routeInput,
                    undefined, undefined, DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1) === true;
        }
        return isHttpOperation?.(effectActionId) === true
            && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, proof.routeInput,
                undefined, undefined, effectActionId) === true;
    }
    const defaultsAdmission = readDeploymentConfigurationDefaultsAdmission(binding);
    // A Domain root spends only these reads here; its own effects stay with the Domain purpose owner.
    if (defaultsAdmission && (defaultsAdmission.root === 'environment' || effectActionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1)) {
        // Backup choices read the stored definition's workspace, as a backup itself does (J29, #130).
        if (defaultsAdmission.defaultsFor === 'backups' && effectActionId === binding.actionId
            && isDeploymentWorkspaceListHttpPurpose(binding.serverIdentityId, proof)) return true;
        // This read-only variant never borrows update's general Artifact publication purpose.
        if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
        const environment = await readConfigurationDefaultsEnvironmentInTx(tx, binding);
        if (!environment) return false;
        const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
        const environmentPath = `/v1/deployments/environments/${encodeURIComponent(environment.id)}?serverId=${encodeURIComponent(binding.serverIdentityId)}`;
        if (defaultsAdmission.root === 'environment' && (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1
            || effectActionId === binding.actionId && proof.path === environmentPath))
            return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof);
        if (effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1)
            return Boolean(await readDeploymentPreparationSourceHttpPurposeInTx(tx, binding, effectActionId, proof));
        if (effectActionId !== DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1) return false;
        if ((proof.path === '/v1/account/encryption' || proof.path === '/v1/account/encryption/currentness') && matches({})) return true;
        if (proof.path === `/v1/projects/${encodeURIComponent(environment.projectSourceId)}/deployment-defaults?serverId=${encodeURIComponent(binding.serverIdentityId)}`)
            return matches({ serverId: binding.serverIdentityId, id: environment.projectSourceId });
        if (defaultsAdmission.defaultsFor === 'backups') {
            const artifact = readDeploymentPreparationArtifactRoute(proof.path);
            if (artifact && artifact.step === undefined && matches({ id: artifact.artifactId })
                && (artifact.artifactId === environment.contentArtifactId
                    || await hasCurrentManagedDataTargetLinkInTx(tx, environment.id, artifact.artifactId))) return true;
        }
        const defaults = await readProjectDeploymentDefaultsContentInTx(tx, binding.accountId, environment.projectSourceId);
        return defaults.ok && defaults.content !== null
            && proof.path === `/v1/artifacts/${encodeURIComponent(defaults.content.contentArtifactId)}`
            && matches({ id: defaults.content.contentArtifactId });
    }
    if (effectActionId !== binding.actionId) return null;
    if (effectActionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 && binding.environmentId) {
        return readDeploymentBindingsCandidatePublicationHttpPurpose(tx, binding, binding.environmentId, proof);
    }
    const admission = binding.deploymentNativeAdmission;
    if (effectActionId !== DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1) return null;
    const updateBody = proof.method.toUpperCase() === 'PATCH' && /^\/v1\/deployments\/environments\/[^/?#]+$/u.test(proof.path)
        ? readBodyRecord(proof.body) as DeploymentEnvironmentUpdateStorageInputV1 | null : null;
    if (!isDeploymentEnvironmentUpdateNativeAdmissionV1(admission)) {
        if (updateBody && (hasDeploymentEnvironmentContentPatchV1(updateBody.patch)
            || updateBody.authoredInputDigest !== undefined)) return false;
        return null;
    }
    const id = createDeploymentEnvironmentContentArtifactIdV1({ ...binding, environmentId: admission.environmentId });
    if (updateBody) {
        if (proof.path !== `/v1/deployments/environments/${encodeURIComponent(admission.environmentId)}`
            || updateBody.environmentId !== admission.environmentId || updateBody.serverId !== binding.serverIdentityId
            || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, updateBody)) return false;
        return updateBody.authoredInputDigest === undefined
            ? computeDeploymentEnvironmentUpdateInputDigestV1(updateBody) === admission.inputDigest
            : updateBody.authoredInputDigest === admission.inputDigest && updateBody.contentArtifactId === id
                && updateBody.contentHeaderVersion === 1 && updateBody.contentBodyVersion === 1
                && computeDeploymentEnvironmentUpdateMetadataDigestV1(updateBody) === admission.authoredMetadataDigest;
    }
    return readDeploymentPrivateCandidatePublicationHttpPurpose(tx, admission.environmentId, proof, id,
        DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1);
}

/** The deterministic private candidates one bindings write publishes: its Environment and its runtime Link. */
function readDeploymentBindingsCandidateIds(binding: ExternalActionExecutionAuthorizationBindingV1, environmentId: string) {
    // A reviewed bindings child (telemetry) names its candidates as the bindings write it performs.
    const signed = { ...binding, actionId: DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 };
    return { environment: createDeploymentEnvironmentContentArtifactIdV1({ ...signed, environmentId }),
        link: createDeploymentLinkContentArtifactIdV1({ ...signed, deploymentLinkAdmission: { environmentId } }) };
}

async function readDeploymentBindingsCandidatePublicationHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    environmentId: string, proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
): Promise<boolean | null> {
    const ids = readDeploymentBindingsCandidateIds(binding, environmentId);
    const linkPath = `/v1/artifacts/${encodeURIComponent(ids.link)}`;
    const publishesLink = proof.path === '/v1/artifacts'
        ? typeof proof.body === 'object' && proof.body !== null && 'id' in proof.body && proof.body.id === ids.link
        : proof.path === linkPath || proof.path.startsWith(`${linkPath}/access/`);
    return readDeploymentPrivateCandidatePublicationHttpPurpose(tx, environmentId, proof, publishesLink ? ids.link : ids.environment,
        publishesLink ? DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1 : DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1);
}

export async function readDeploymentPrivateCandidatePublicationHttpPurpose(tx: Tx, environmentId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
    id: string, kind: string,
): Promise<boolean | null> {
    const method = proof.method.toUpperCase();
    const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    if (proof.path === '/v1/artifacts') {
        const body = readBodyRecord(proof.body);
        return method === 'POST' && body !== null && body.id === id
            && body.kind === kind
            && body.approvalState === undefined && body.approvalSessionId === undefined && matches(body);
    }
    // Team grant preparation opens the candidate as the original Artifact caller before preparing recipient keys.
    if (method === 'GET' && proof.body === undefined && proof.path === `/v1/artifacts/${encodeURIComponent(id)}`)
        return matches({ id });
    const artifact = /^\/v1\/artifacts\/([^/?#]+)\/access\/(grants|recipients|key-envelopes)$/u.exec(proof.path);
    if (!artifact) return null;
    if (artifact[1] !== encodeURIComponent(id)) return false;
    if (method === 'GET' && proof.body === undefined && (artifact[2] === 'grants' || artifact[2] === 'recipients')) return matches({ id });
    if (method === 'PUT' && artifact[2] === 'grants') {
        const body = readBodyRecord(proof.body);
        if (!body || body.artifactId !== id || body.accessLevel !== 'admin'
            || !matches({ id, ...body })) return false;
        // Only read the admitted Environment's ownership fact; Artifact grants
        // and storage admission retain their existing authority owners.
        const environment = await tx.deploymentEnvironment.findUnique({ where: { id: environmentId }, select: { projectSourceId: true } });
        const owner = environment ? await readProjectSourceOwnerInTx(tx, environment.projectSourceId) : null;
        return owner?.kind === 'team' && sameStrictJsonValue(body.principal, owner);
    }
    if (method === 'POST' && artifact[2] === 'key-envelopes') {
        const body = readBodyRecord(proof.body);
        return body !== null && body.artifactId === id && matches({ id, ...body });
    }
    return false;
}

/** Target enablement borrows only its selected allocation read or exact reviewed retention child. */
export async function readDeploymentTargetRetentionHttpPurpose(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
): Promise<DeploymentTargetRetentionHttpPurpose | null> {
    if (binding.actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1) {
        const native = binding.deploymentNativeAdmission;
        if (native?.kind !== 'restore' || effectActionId !== managedIds.MANAGED_LIST_ACTION_ID_V1 || proof.reviewedChild
            || proof.method.toUpperCase() !== 'POST' || proof.path !== managedMachineActionEndpointPathV1(effectActionId)
            || !sameStrictJsonValue(proof.body, { homeId: binding.serverIdentityId, enrolledMachineId: native.machineId })
            || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, proof.body)) return null;
        const row = await tx.managedMachine.findFirst({ where: { homeId: binding.serverIdentityId, enrolledMachineId: native.machineId } });
        return { kind: 'restore-read', machines: row ? [redactManagedMachineCredentialReferences(projectManagedMachine(row))] : [] };
    }
    if (!readDeclaredPreparationScope(binding)?.targetRetention
        || proof.method.toUpperCase() !== 'POST'
        || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, proof.body)) return null;
    if (effectActionId === managedIds.MANAGED_LIST_ACTION_ID_V1) {
        const body = readBodyRecord(proof.body);
        return !proof.reviewedChild && proof.path === managedMachineActionEndpointPathV1(effectActionId)
            && body !== null && body.homeId === binding.serverIdentityId && typeof body.enrolledMachineId === 'string' && body.enrolledMachineId.length > 0
            && (binding.actionId !== MACHINE_SERVICE_ADOPT_ACTION_ID
                || binding.deploymentPreparationAdmission?.operation === 'create' && body.enrolledMachineId === binding.machineId)
            ? { kind: 'preparation-read' } : null;
    }
    const reviewed = proof.reviewedChild;
    if (effectActionId !== managedIds.MANAGED_RETENTION_UPDATE_ACTION_ID_V1 || !reviewed
        || !readDeploymentReviewedChildV1(binding, reviewed, effectActionId)
        || proof.path !== '/v1/machines/managed/controller/admit-control') return null;
    const body = readBodyRecord(proof.body);
    const controlInput = body ? readBodyRecord(body.input) : null;
    const retention = controlInput ? readBodyRecord(controlInput.retention) : null;
    return body !== null && controlInput !== null && typeof body.requestId === 'string' && body.requestId.length > 0
        && body.action === effectActionId
        && controlInput.homeId === binding.serverIdentityId
        && retention?.kind === 'until-delete'
        && computeActionInputApprovalDigestV1(effectActionId, controlInput) === reviewed.inputDigest
        ? { kind: 'reviewed-child', requestId: body.requestId } : null;
}

/** Preview preparation reads retain the signed root's exact placement and template operands. */
export function isDeploymentPreviewPreparationReadEffect(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string): boolean {
    return readDeclaredPreparationScope(binding)?.previewReads.includes(effectActionId) === true;
}

/** The signed create projection has one finite effect family, shared by HTTP admission and purpose binding. */
export function isDeploymentCreateHttpEffect(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string): boolean {
    return readDeclaredPreparationScope(binding)?.createEffects.includes(effectActionId) === true;
}

/** Spend admitted create authority on exact operands; permissions and source CAS were decided at issuance. */
export async function readDeploymentCreateHttpPurposeInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    isReadOnlyArtifactPurpose?: (proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>) => boolean,
    isNativeHttpPurpose?: (proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
        readActionId?: typeof DEPLOYMENT_PREPARATION_READ_ACTION_IDS_V1[number] | DeploymentDomainMetadataReadActionIdV1) => boolean,
): Promise<DeploymentCreateHttpPurpose | null> {
    const admission = binding.deploymentPreparationAdmission;
    if (!admission || !isDeploymentCreateHttpEffect(binding, effectActionId)) return null;
    if (proof.path === '/v1/deployments/targets/list') {
        if (binding.custodianAccountId !== binding.accountId) return null;
        if (effectActionId !== binding.actionId || admission.operation !== 'create' && admission.operation !== 'targetCheck') return null;
        const owner = await readPreparationSourceOwnerInTx(tx, admission);
        const target = admission.operation === 'targetCheck' ? admission.target : undefined;
        return owner && isOwnerTargetLinkListHttpPurpose(binding.serverIdentityId, owner, proof, target)
            ? { rootActionId: admission.operation === 'targetCheck' ? deploymentActionIds.DEPLOYMENT_TARGET_CHECK_ACTION_ID_V1
                : deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId } : null;
    }
    if (admission.operation !== 'create') return null;
    if (binding.actionId === deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1
        && effectActionId === binding.actionId && admission.mode === 'preview' && admission.workspace
        && isDeploymentWorkspaceReadHttpPurpose(binding.serverIdentityId, admission.workspace, proof)) {
        return { rootActionId: binding.actionId, effectActionId };
    }
    if (effectActionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1) return isNativeHttpPurpose?.(proof) === true
        && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, proof.routeInput,
            undefined, undefined, DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1) === true
        ? { rootActionId: deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId } : null;
    if (await isDeploymentPreparationMachineReadHttpPurposeInTx(tx, binding, effectActionId, proof)) {
        return { rootActionId: deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId };
    }
    const domainEffect = effectActionId === deploymentActionIds.DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1;
    const deployEffect = effectActionId === deploymentActionIds.DEPLOYMENT_DEPLOY_ACTION_ID_V1;
    const receiptRead = isDeploymentReceiptReadActionIdV1(effectActionId);
    const configureEffect = effectActionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1;
    // The declared child plan names the one reviewed child this root runs for this effect.
    const child = readDeploymentReviewedChildV1(binding, proof.reviewedChild, effectActionId);
    const backupBindings = child?.entry.role === DEPLOYMENT_BACKUP_BINDINGS_CHILD_ROLE_V1;
    const adoptBindings = binding.actionId === MACHINE_SERVICE_ADOPT_ACTION_ID
        && effectActionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 && child !== undefined;
    // Duplicate's reviewed data Link names the source data Link it copies; nothing else links under Create.
    const copyDataLink = effectActionId === deploymentActionIds.DEPLOYMENT_TARGET_LINK_ACTION_ID_V1 ? child?.roleOperand : undefined;
    if (effectActionId === deploymentActionIds.DEPLOYMENT_TARGET_LINK_ACTION_ID_V1 && (!copyDataLink || !admission.copyFrom)) return null;
    const childEffect = effectActionId === deploymentActionIds.DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 || configureEffect || domainEffect || deployEffect
        || copyDataLink !== undefined;
    if (domainEffect && !child) return null;
    const environmentId = childEffect || receiptRead || effectActionId === deploymentActionIds.DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 || proof.path.startsWith('/v1/artifacts/')
        ? await readPreviewCreateEnvironmentIdInTx(tx, binding, admission) : null;
    if (childEffect && (admission.mode !== 'apply'
        || !admission.copyFrom && !admission.catalogApp && !admission.preview && !adoptBindings || !environmentId)) return null;
    if (admission.preview && childEffect && !child) return null;
    const admit = (allowed: boolean): DeploymentCreateHttpPurpose | null => allowed
        ? { rootActionId: deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId,
            ...(childEffect && environmentId ? { child: { environmentId } } : {}) } : null;
    if (configureEffect || backupBindings) return admit(await readDeploymentEnvironmentSetupHttpPurpose(
        tx, binding, effectActionId, proof, environmentId!) === true);
    const method = proof.method.toUpperCase();
    const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    const reviewedDeploy = deployEffect && child !== undefined;
    if (deployEffect && proof.reviewedChild && !reviewedDeploy) return null;
    if (receiptRead) return admit(isNativeHttpPurpose?.(proof) === true
        && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, proof.routeInput,
            undefined, undefined, effectActionId) === true);
    if (deployEffect && (proof.path === '/v1/artifacts' || proof.path.startsWith('/v1/artifacts/'))
        && await readDeploymentCandidatePublicationHttpPurposeInTx(tx, binding, effectActionId, proof)) {
        return reviewedDeploy ? admit(true) : { rootActionId: deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId };
    }
    if (deployEffect && !proof.path.startsWith('/v1/artifacts/')) {
        const read = await readDeploymentPreparationHttpReadPurpose(tx, binding,
            readDeclaredDeploymentPreparationHttpRead(binding, effectActionId, proof,
                actionId => isNativeHttpPurpose?.(proof, actionId) === true));
        if (read) {
            const allowed = await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, read, undefined, undefined, read.actionId, undefined, true) === true;
            return allowed ? reviewedDeploy ? admit(true) : { rootActionId: deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId } : null;
        }
        const parsed = DeploymentDeployAdmissionInputV1Schema.safeParse(proof.body);
        if (parsed.success) {
            const { actionOperationId: _operation, approvalProfileId: _approvalProfileId, ...reviewedInput } = parsed.data;
            return admit(isNativeHttpPurpose?.(proof) === true
                && parsed.data.serverId === binding.serverIdentityId
                && parsed.data.environmentId === environmentId
                && reviewedDeploy
                && computeActionInputApprovalDigestV1(effectActionId, reviewedInput) === proof.reviewedChild?.inputDigest);
        }
        // Read-only native preparation precedes the candidate's reviewed digest.
        // Transitions are admitted separately against the accepted receipt.
        return isNativeHttpPurpose?.(proof)
            && isNativeDeploymentPreparationRead(method, proof.path)
            ? reviewedDeploy ? admit(true) : { rootActionId: deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId } : null;
    }
    if (domainEffect && isReadOnlyArtifactPurpose?.(proof)) return admit(true);
    if (effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        const source = readDeploymentSourceReadOperands(binding.serverIdentityId, proof);
        if (admission.newProject) {
            const selected = await readDeploymentPreparationSourceHttpPurposeInTx(tx, binding, effectActionId, proof);
            return selected ? { rootActionId: deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, effectActionId, source: selected.source } : null;
        }
        return admit(source !== null && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, source,
            undefined, undefined, effectActionId) === true);
    }
    if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1)
        return admit(await isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof));
    if (method === 'GET' && proof.body === undefined) {
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return admit(true);
        // The root prepares its captured preview template before allocation;
        // a reviewed storage child reads only the Environment this root creates.
        if (await isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof, false, undefined, childEffect)) return admit(true);
        if (proof.path === '/v1/account/encryption' && matches({})) return admit(true);
        if (!childEffect && admission.source && (proof.path === `/v1/projects/sources/${encodeURIComponent(admission.source.id)}?serverId=${encodeURIComponent(binding.serverIdentityId)}`
            || proof.path === `/v1/projects/${encodeURIComponent(admission.source.id)}/deployment-defaults?serverId=${encodeURIComponent(binding.serverIdentityId)}`)
            && matches({ serverId: binding.serverIdentityId, id: admission.source.id })) return admit(true);
    }
    if (childEffect && method === 'POST') {
        const base = `/v1/deployments/environments/${encodeURIComponent(environmentId!)}`;
        if (domainEffect) {
            const body = readBodyRecord(proof.body) as DeploymentDomainAddAdmissionInputV1 | null;
            if (!body || proof.path !== `${base}/domains` || body.environmentId !== environmentId
                || body.serverId !== binding.serverIdentityId || body.requestId !== binding.requestId
                || !matches(body)) return null;
            // Template selection has no native placements. The ordinary Domain
            // owner derives them; reviewed Artifact refs and revisions remain exact.
            const { actionOperationId: _operation, requestId: _request, placements: _placements, ...reviewedInput } = body;
            return admit(computeActionInputApprovalDigestV1(deploymentActionIds.DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1, reviewedInput)
                === proof.reviewedChild?.inputDigest);
        }
        if (copyDataLink && admission.copyFrom) {
            const parsed = DeploymentTargetLinkInputV1Schema.safeParse(proof.body);
            if (!parsed.success || proof.path !== `${base}/targets` || parsed.data.environmentId !== environmentId
                || parsed.data.serverId !== binding.serverIdentityId || parsed.data.role !== 'data'
                || parsed.data.replacesLinkId !== undefined || !matches(parsed.data)) return null;
            const source = await tx.deploymentTargetLink.findFirst({ where: { id: copyDataLink,
                environmentId: admission.copyFrom.environmentId, role: 'data', deletedAt: null }, select: { id: true } });
            return admit(source !== null);
        }
        if (proof.path === `${base}/bindings`) {
            const body = readBodyRecord(proof.body);
            return admit(body !== null && body.environmentId === environmentId
                && body.serverId === binding.serverIdentityId && matches(body));
        }
        if (proof.path === `${base}/secret-launch-admission`) {
            const body = readBodyRecord(proof.body);
            const materialization = body ? readBodyRecord(body.materialization) : null;
            return admit(body !== null && body.environmentId === environmentId && body.serverId === binding.serverIdentityId
                && ('kind' in body || materialization?.kind === 'bindings') && matches(body));
        }
    }
    if (method === 'POST' && proof.path === '/v1/artifacts') {
        const body = readBodyRecord(proof.body);
        if (await readDeploymentCandidatePublicationHttpPurposeInTx(tx, binding, effectActionId, proof)) return admit(true);
        return admit(body !== null && (body.kind === undefined || body.kind === DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1
            || !childEffect && body.kind === DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1) && body.approvalState === undefined
            && body.approvalSessionId === undefined && matches(body));
    }
    if (method === 'POST' && proof.path === '/v1/deployments/environments') {
        const parsed = DeploymentEnvironmentCreateStorageInputV1Schema.safeParse(proof.body);
        const reviewedCreate = binding.actionId === MACHINE_SERVICE_ADOPT_ACTION_ID
            && effectActionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1 && child !== undefined
            && parsed.success && computeActionInputApprovalDigestV1(effectActionId, parsed.data) === proof.reviewedChild?.inputDigest;
        return admit((binding.actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1 || reviewedCreate)
            && !childEffect && admission.mode === 'apply' && parsed.success && parsed.data.serverId === binding.serverIdentityId
            && parsed.data.projectSourceId === admission.source?.id && sameStrictJsonValue(parsed.data.newProject, admission.newProject)
            && parsed.data.requestKey === admission.requestKey
            && parsed.data.protection === admission.protection && parsed.data.purpose === admission.purpose
            && parsed.data.deployerMode === admission.deployerMode
            && sameStrictJsonValue(parsed.data.copyFrom, admission.copyFrom)
            && sameStrictJsonValue(parsed.data.preview, admission.preview)
            && parsed.data.previewCompanionOfEnvironmentId === admission.previewCompanionOfEnvironmentId
            && (admission.candidate === undefined || Object.entries(admission.candidate)
                .every(([key, value]) => parsed.data[key as keyof typeof parsed.data] === value))
            && sameStrictJsonValue(parsed.data.deployerPrincipals ?? [], admission.deployerPrincipals ?? []) && matches(parsed.data));
    }
    const artifactRoute = readDeploymentPreparationArtifactRoute(proof.path);
    if (!artifactRoute) return null;
    const { artifactId, step } = artifactRoute;
    if (method === 'GET' && proof.body === undefined && (step === undefined || step === 'recipients' || step === 'grants')
        && matches({ id: artifactId })) {
        if (!childEffect && (artifactId === admission.candidate?.contentArtifactId
            // Every Environment-creating root (Create, adoption) owns one create-only candidate id.
            || deploymentPreparationOperationForActionV1(binding.actionId) === 'create'
                && admission.catalogApp === undefined
                && artifactId === createDeploymentPreparationContentArtifactIdV1(binding, 'environment'))) return admit(true);
        if (!childEffect && admission.preview && await tx.deploymentDomain.findFirst({ where: {
            environmentId: admission.preview.templateEnvironmentId, contentArtifactId: artifactId,
        }, select: { id: true } })) return admit(true);
        const selectedEnvironmentIds = [environmentId, ...(!childEffect ? [admission.copyFrom?.environmentId,
            admission.preview?.templateEnvironmentId, admission.previewCompanionOfEnvironmentId] : [])]
            .filter((id): id is string => id !== undefined && id !== null);
        if (selectedEnvironmentIds.length && await tx.deploymentEnvironment.findFirst({ where: { id: { in: selectedEnvironmentIds },
            OR: [{ contentArtifactId: artifactId }, ...(!childEffect || deployEffect
                ? [{ targetLinks: { some: { contentArtifactId: artifactId } } }] : []),
                ...(deployEffect ? [{ deployments: { some: { contentArtifactId: artifactId } } }] : [])] },
            select: { id: true } })) return admit(true);
        if (!childEffect && admission.source && step === undefined && await tx.projectDeploymentDefaults.findFirst({
            where: { projectSourceId: admission.source.id, contentArtifactId: artifactId }, select: { projectSourceId: true },
        })) return admit(true);
        // Only adoption looks for an existing native target (findExistingNativeComposeTargetLinkV1).
        if (binding.actionId === MACHINE_SERVICE_ADOPT_ACTION_ID && effectActionId === binding.actionId && step === undefined) {
            const owner = await readPreparationSourceOwnerInTx(tx, admission);
            if (owner && await isOwnerRuntimeOwnServerLinkContentInTx(tx, binding.machineId, owner, artifactId)) return admit(true);
        }
    }
    if (domainEffect) return null;
    if (await readDeploymentCandidatePublicationHttpPurposeInTx(tx, binding, effectActionId, proof)) return admit(true);
    if (deployEffect) return null;
    if (childEffect && await tx.deploymentEnvironment.findFirst({ where: {
        id: { not: environmentId! }, contentArtifactId: artifactId,
    }, select: { id: true } })) return null;
    return admit(await allowsTeamOwnerArtifactPreparationInTx(tx, binding, admission,
        await readPreparationSourceOwnerInTx(tx, admission), artifactRoute, method, proof, childEffect, environmentId));
}

function readDeploymentPreparationArtifactRoute(path: string): Readonly<{ artifactId: string; step: string | undefined }> | null {
    const match = /^\/v1\/artifacts\/([^/?#]+)(?:\/access\/(grants|recipients|key-envelopes))?$/u.exec(path);
    if (!match) return null;
    let artifactId: string;
    try { artifactId = decodeURIComponent(match[1]); } catch { return null; }
    if (!artifactId || encodeURIComponent(artifactId) !== match[1]) return null;
    return { artifactId, step: match[2] };
}

const PREPARATION_CONTENT_SLOTS: readonly DeploymentPreparationContentSlotV1[] = ['environment', 'runtimeLink', 'templateMetadata'];

// Only this admitted preparation's own outputs: their ids derive from the signed invocation,
// so another preparation, an unrelated Artifact or a Create candidate can never match.
async function isPreparationOutputArtifactIdInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: CreateAdmission | TemplateAdmission, artifactId: string, bindingsChild: boolean,
    templateEnvironmentId: string | null): Promise<boolean> {
    if (bindingsChild) return artifactId === createDeploymentPreparationContentArtifactIdV1(binding, 'bindings');
    if (PREPARATION_CONTENT_SLOTS.some(slot => artifactId === createDeploymentPreparationContentArtifactIdV1(binding, slot))) return true;
    // The Template bindings child shares its candidate (the id its own admission binds) under this root.
    if (admission.operation === 'template') return templateEnvironmentId !== null
        && artifactId === createDeploymentEnvironmentContentArtifactIdV1({ ...binding,
            actionId: DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1, environmentId: templateEnvironmentId });
    if (admission.operation === 'create' && admission.catalogApp
        && artifactId === createDeploymentPreparationContentArtifactIdV1(binding, 'bindings')) return templateEnvironmentId !== null;
    if (admission.operation !== 'create' || !admission.preview) return false;
    const links = await tx.deploymentTargetLink.findMany({ where: { environmentId: admission.preview.templateEnvironmentId },
        select: { id: true } });
    return links.some(link => artifactId === createDeploymentPreparationContentArtifactIdV1(binding, { templateDataTargetLinkId: link.id }));
}

// The Artifact routes still decide grant eligibility, recipient census and key-envelope fencing.
// Established deployment writers may leave the stored kind unset.
async function allowsTeamOwnerArtifactPreparationInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: CreateAdmission | TemplateAdmission, owner: ProjectSourceOwnerV1 | null,
    { artifactId, step }: NonNullable<ReturnType<typeof readDeploymentPreparationArtifactRoute>>,
    method: string, proof: Readonly<{ body?: unknown; routeInput?: unknown }>, bindingsChild = false,
    templateEnvironmentId: string | null = null,
): Promise<boolean> {
    if (owner?.kind !== 'team' || !await isPreparationOutputArtifactIdInTx(tx, binding, admission, artifactId, bindingsChild,
        templateEnvironmentId)) return false;
    const artifact = await tx.artifact.findUnique({ where: { id: artifactId }, select: { kind: true, accountId: true } });
    if (!artifact || artifact.accountId !== binding.accountId
        || artifact.kind !== null && artifact.kind !== DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1
        && artifact.kind !== DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1) return false;
    const matches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    if (method === 'GET' && proof.body === undefined && (step === undefined || step === 'recipients')) return matches({ id: artifactId });
    if (method === 'PUT' && step === 'grants') {
        const body = readBodyRecord(proof.body);
        return body !== null && body.artifactId === artifactId && body.accessLevel === 'admin'
            && sameStrictJsonValue(body.principal, owner) && matches({ id: artifactId, ...body });
    }
    if (method === 'POST' && step === 'key-envelopes') {
        const body = readBodyRecord(proof.body);
        return body !== null && body.artifactId === artifactId && matches({ id: artifactId, ...body });
    }
    return false;
}

/** The optional finite setup carrier admits this one metadata effect, not a managed family. */
export function isSetupDeploymentPreparationReadEffect(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string): boolean {
    return readDeclaredPreparationScope(binding)?.setupReads.includes(effectActionId) === true;
}

/** Setup spends current requester Manage on the exact prepared runtime members in one batched pass. */
async function admitSetupDeploymentEnvironmentsInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    deployments: readonly SetupDeployment[], authentication: DeploymentAuthentication,
): Promise<boolean> {
    if (deployments.length === 0) return true;
    if (deploymentPreparationOperationForActionV1(binding.actionId) !== 'setup') return false;
    if (await readCurrentServerIdentityId(process.env, tx) !== binding.serverIdentityId) return false;
    const uniqueEnvironmentIds = [...new Set(deployments.map(selected => selected.environment.id))];
    const environments = new Map<string, {
        id: string; projectSourceId: string; revision: number; runtimeTargetLinkId: string | null;
        runtimeTargetLink: {
            id: string; environmentId: string; revision: number; sourceKind: string; role: string; targetKind: string;
            deletedAt: Date | null; detachedAt: Date | null;
            machines: Array<{ machineId: string; installationId: string }>;
        } | null;
    }>();
    for (const ids of portableQueryChunks({ values: uniqueEnvironmentIds, bindingsPerValue: 1 })) {
        for (const row of await tx.deploymentEnvironment.findMany({
            where: { id: { in: [...ids] }, deletedAt: null },
            select: {
                id: true, projectSourceId: true, revision: true, runtimeTargetLinkId: true,
                runtimeTargetLink: {
                    select: {
                        id: true, environmentId: true, revision: true, sourceKind: true, role: true, targetKind: true,
                        deletedAt: true, detachedAt: true,
                        machines: { select: { machineId: true, installationId: true } },
                    },
                },
            },
        })) environments.set(row.id, row);
    }
    const matched: Array<{ projectSourceId: string; machineId: string; installationId: string }> = [];
    for (const selected of deployments) {
        const environment = environments.get(selected.environment.id);
        const link = environment?.runtimeTargetLink;
        const member = link?.machines.find(candidate => candidate.machineId === selected.machineId);
        if (!environment || environment.revision !== selected.environment.revision
            || environment.runtimeTargetLinkId !== selected.target.id
            || !link || link.id !== selected.target.id || link.environmentId !== environment.id || link.deletedAt !== null || link.detachedAt !== null
            || link.revision !== selected.target.revision || link.sourceKind !== 'host' || link.role !== 'runtime'
            || link.targetKind !== 'ownServer' || !member) return false;
        matched.push({ projectSourceId: environment.projectSourceId, machineId: member.machineId, installationId: member.installationId });
    }
    const sources = await resolveProjectSourcesAccessInTx(tx, binding.accountId,
        [...new Set(matched.map(item => item.projectSourceId))], authentication, { includeDeleted: true });
    const machinesByOwner = new Map<string, { owner: ProjectSourceOwnerV1; inputs: Array<{ machineId: string; role: 'target'; installationId: string }> }>();
    for (const item of matched) {
        const read = sources.get(item.projectSourceId);
        if (!read?.ok) return false;
        const admission = projectDeploymentSourceAdmission(read);
        if (!admission.canManage) return false;
        const ownerKey = admission.owner.kind === 'account' ? `account:${admission.owner.accountId}` : `team:${admission.owner.teamId}`;
        const bucket = machinesByOwner.get(ownerKey);
        const input = { machineId: item.machineId, role: 'target' as const, installationId: item.installationId };
        if (bucket) bucket.inputs.push(input);
        else machinesByOwner.set(ownerKey, { owner: admission.owner, inputs: [input] });
    }
    for (const { owner, inputs } of machinesByOwner.values()) {
        if (!(await admitDeploymentMachinesInTx(tx, owner, inputs)).ok) return false;
    }
    return true;
}

async function readTemplateEnvironmentId(tx: Tx, binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId'>, admission: TemplateAdmission) {
    return admission.environment.kind === 'existing' ? admission.environment.environmentId
        : readCreatedDeploymentEnvironmentIdInTx(tx, binding.accountId, admission.environment.requestKey);
}

async function readPreparationSourceOwnerInTx(tx: Tx, admission: CreateAdmission | TargetCheckAdmission): Promise<ProjectSourceOwnerV1 | null> {
    if (admission.operation === 'create' && admission.newProject) return admission.newProject.owner;
    return admission.source ? await readProjectSourceOwnerInTx(tx, admission.source.id) : null;
}

async function readPreviewCreateEnvironmentIdInTx(tx: Tx, binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId'>,
    admission: CreateAdmission): Promise<string | null> {
    if (admission.previewCompanionOfEnvironmentId) {
        if (!admission.source) return null;
        const companion = await tx.deploymentEnvironment.findFirst({ where: {
            previewCompanionOfEnvironmentId: admission.previewCompanionOfEnvironmentId,
            deletedAt: null, projectSourceId: admission.source.id, purpose: 'standard',
        }, select: { id: true } });
        return companion?.id ?? null;
    }
    if (!admission.preview || !admission.source) return readCreatedDeploymentEnvironmentIdInTx(tx, binding.accountId, admission.requestKey);
    const rows = await tx.deploymentEnvironment.findMany({ where: { projectSourceId: admission.source.id,
        previewTemplateEnvironmentId: admission.preview.templateEnvironmentId, previewRepositoryId: admission.source.id,
        previewPullRequestId: admission.preview.pullRequestId, previewTargetLinkId: admission.preview.runtimeTargetLinkId,
        deletedAt: null }, select: { id: true } });
    return rows.length === 1 ? rows[0].id : rows.length === 0
        ? readCreatedDeploymentEnvironmentIdInTx(tx, binding.accountId, admission.requestKey) : null;
}

/** Reuse the template's existing/create request relation; never infer it from native operands. */
export async function readTemplateDeploymentEnvironmentIdInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1): Promise<string | null> {
    const admission = binding.deploymentPreparationAdmission;
    if (deploymentOperationForRootActionV1(binding.actionId, admission) !== 'deploy') return null;
    return admission?.operation === 'template' ? readTemplateEnvironmentId(tx, binding, admission)
        : admission?.operation === 'create' ? readPreviewCreateEnvironmentIdInTx(tx, binding, admission) : null;
}

/** The admitted create's allocation is custody, not another requester permission decision. */
export async function readAdmittedCreateDeploymentEnvironmentCustodyInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1) {
    if (binding.actionId !== deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1) return null;
    const environmentId = await readTemplateDeploymentEnvironmentIdInTx(tx, binding);
    if (!environmentId) return null;
    const row = await tx.deploymentEnvironment.findUnique({ where: { id: environmentId } });
    const custody = row ? await readProjectSourceCustodyInTx(tx, row.projectSourceId) : null;
    return row && custody ? { row, ...custody } : null;
}

export async function isTemplateInstantiationAuthorizedInTx(tx: Tx,
    binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId' | 'actionId' | 'machineId' | 'installationId' | 'serverIdentityId'>,
    admission: TemplateAdmission, authentication: DeploymentAuthentication): Promise<boolean> {
    return (await readTemplateInstantiationAuthorizationInTx(tx, binding, admission, authentication)).ok;
}

async function readTemplateInstantiationAuthorizationInTx(tx: Tx,
    binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId' | 'actionId' | 'machineId' | 'installationId' | 'serverIdentityId'>,
    admission: TemplateAdmission, authentication: DeploymentAuthentication): Promise<DeploymentPreparationAuthorization> {
    if (binding.actionId !== DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1
        || admission.environment.kind === 'create' && admission.environment.controllerMachineId !== binding.machineId) return preparationScopeDenied;
    const source = admission.source ? await resolveProjectSourceAccessInTx(tx, binding.accountId, admission.source.id, authentication) : null;
    const owner = admission.newProject?.owner ?? (source?.ok ? source.owner : null);
    if (!owner || (admission.newProject ? !await canManageProjectSourceOwnerInTx(tx, binding.accountId, owner, authentication)
        : !source?.ok || !source.canManageOwner)) return preparationScopeDenied;
    const machine = await admitPreparationMachineInTx(tx, owner, admission.machineId, admission.target.installationId);
    if (!machine.ok) return machine;
    const environmentId = await readTemplateEnvironmentId(tx, binding, admission);
    if (!environmentId) return !admission.copyFrom && admission.environment.kind === 'create' && admission.target.kind === 'new'
        ? { ok: true } : preparationScopeDenied;
    const knownSourceAdmission = source?.ok
        ? { projectSourceId: source.source.id, admission: projectDeploymentSourceAdmission(source) } : undefined;
    const loaded = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId, environmentId, authentication,
        undefined, knownSourceAdmission);
    if (!loaded.ok || !loaded.admission.canManage || !await matchesTemplateEnvironmentScopeInTx(tx, binding, admission, loaded.row)) {
        return preparationScopeDenied;
    }
    if (admission.copyFrom) {
        const copied = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId,
            admission.copyFrom.environmentId, authentication, undefined, knownSourceAdmission);
        if (!copied.ok || !copied.admission.canManage || copied.row.deletedAt || copied.row.id === loaded.row.id
            || copied.row.projectSourceId !== loaded.row.projectSourceId) return preparationScopeDenied;
        if (copied.row.revision !== admission.copyFrom.expectedRevision) return { ok: false, code: 'source_changed' };
    }
    return { ok: true };
}

/** Setup spends current requester Manage on every prepared catalog app in one batched pass. */
async function admitSetupCatalogAppsInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    machineTargets: readonly string[] | undefined, catalogApps: readonly TemplateAdmission[],
    authentication: DeploymentAuthentication,
): Promise<boolean> {
    if (catalogApps.length === 0) return true;
    const allowedTargets = new Set(machineTargets ?? []);
    for (const app of catalogApps) {
        if (app.copyFrom || !allowedTargets.has(app.machineId)) return false;
        if (app.environment.kind === 'create' && app.environment.controllerMachineId !== app.machineId) return false;
    }
    const sourceIds = [...new Set(catalogApps.flatMap(app => app.source ? [app.source.id] : []))];
    const sources = new Map(await resolveProjectSourcesAccessInTx(tx, binding.accountId, sourceIds, authentication));
    const ownerKeyOf = (owner: ProjectSourceOwnerV1) => owner.kind === 'account' ? `account:${owner.accountId}` : `team:${owner.teamId}`;
    const newProjectOwnersByKey = new Map<string, ProjectSourceOwnerV1>();
    const machinesByOwner = new Map<string, { owner: ProjectSourceOwnerV1; inputs: Array<{ machineId: string; role: 'target'; installationId: string }> }>();
    for (const app of catalogApps) {
        const source = app.source ? sources.get(app.source.id) : undefined;
        const owner = app.newProject?.owner ?? (source?.ok ? source.owner : null);
        if (!owner) return false;
        const ownerKey = ownerKeyOf(owner);
        if (app.newProject) {
            if (!newProjectOwnersByKey.has(ownerKey)) newProjectOwnersByKey.set(ownerKey, owner);
        } else if (!source?.ok || !source.canManageOwner) return false;
        const bucket = machinesByOwner.get(ownerKey);
        const input = { machineId: app.machineId, role: 'target' as const, installationId: app.target.installationId };
        if (bucket) bucket.inputs.push(input);
        else machinesByOwner.set(ownerKey, { owner, inputs: [input] });
    }
    if (newProjectOwnersByKey.size > 0
        && !await canManageProjectSourceOwnersInTx(tx, binding.accountId, [...newProjectOwnersByKey.values()], authentication)) {
        return false;
    }
    for (const { owner, inputs } of machinesByOwner.values()) {
        if (!(await admitDeploymentMachinesInTx(tx, owner, inputs)).ok) return false;
    }
    const createRequestKeys = [...new Set(catalogApps.flatMap(app =>
        app.environment.kind === 'create' ? [app.environment.requestKey] : []))];
    const createdEnvironmentIds = createRequestKeys.length > 0
        ? await readCreatedDeploymentEnvironmentIdsInTx(tx, binding.accountId, createRequestKeys)
        : new Map<string, string>();
    const appsWithEnv: Array<{ app: TemplateAdmission; environmentId: string }> = [];
    for (const app of catalogApps) {
        const environmentId = app.environment.kind === 'existing'
            ? app.environment.environmentId
            : createdEnvironmentIds.get(app.environment.requestKey) ?? null;
        if (!environmentId) {
            if (app.environment.kind === 'create' && app.target.kind === 'new') continue;
            return false;
        }
        appsWithEnv.push({ app, environmentId });
    }
    if (appsWithEnv.length === 0) return true;
    if (await readCurrentServerIdentityId(process.env, tx) !== binding.serverIdentityId) return false;
    const uniqueEnvironmentIds = [...new Set(appsWithEnv.map(item => item.environmentId))];
    const environments = new Map<string, {
        id: string; projectSourceId: string; controllerMachineId: string | null; runtimeTargetLinkId: string | null; deletedAt: Date | null;
        runtimeTargetLink: {
            id: string; environmentId: string; sourceKind: string; role: string; targetKind: string;
            deletedAt: Date | null; detachedAt: Date | null;
            machines: Array<{ machineId: string; installationId: string }>;
        } | null;
    }>();
    for (const ids of portableQueryChunks({ values: uniqueEnvironmentIds, bindingsPerValue: 1 })) {
        for (const row of await tx.deploymentEnvironment.findMany({
            where: { id: { in: [...ids] } },
            select: {
                id: true, projectSourceId: true, controllerMachineId: true, runtimeTargetLinkId: true, deletedAt: true,
                runtimeTargetLink: {
                    select: {
                        id: true, environmentId: true, sourceKind: true, role: true, targetKind: true,
                        deletedAt: true, detachedAt: true,
                        machines: { orderBy: { position: 'asc' }, select: { machineId: true, installationId: true } },
                    },
                },
            },
        })) environments.set(row.id, row);
    }
    const missingSourceIds = [...new Set([...environments.values()]
        .map(environment => environment.projectSourceId)
        .filter(projectSourceId => !sources.has(projectSourceId)))];
    if (missingSourceIds.length > 0) {
        for (const [id, read] of await resolveProjectSourcesAccessInTx(tx, binding.accountId, missingSourceIds, authentication)) {
            sources.set(id, read);
        }
    }
    for (const { app, environmentId } of appsWithEnv) {
        const environment = environments.get(environmentId);
        if (!environment || environment.deletedAt || environment.controllerMachineId !== app.machineId
            || app.source && environment.projectSourceId !== app.source.id) return false;
        const sourceRead = sources.get(environment.projectSourceId);
        if (!sourceRead?.ok || !projectDeploymentSourceAdmission(sourceRead).canManage) return false;
        if (app.target.kind === 'existing') {
            const link = environment.runtimeTargetLink;
            if (environment.runtimeTargetLinkId !== app.target.targetLinkId || !link
                || link.id !== app.target.targetLinkId || link.environmentId !== environment.id
                || link.deletedAt !== null || link.detachedAt !== null
                || link.sourceKind !== 'host' || link.role !== 'runtime' || link.targetKind !== 'ownServer'
                || !link.machines.some(member => member.machineId === app.machineId
                    && member.installationId === app.target.installationId)) return false;
        }
    }
    return true;
}

/** The signed root already admitted its requester; later steps retain only its selected relations. */
async function readAdmittedTemplateInstantiationScopeInTx(tx: Tx,
    binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId' | 'actionId' | 'machineId'>,
    admission: TemplateAdmission): Promise<Readonly<{ source: ProjectSourceV1 | undefined; environment: DeploymentEnvironmentRow | null }> | null> {
    if (binding.actionId !== DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1
        || admission.environment.kind === 'create' && admission.environment.controllerMachineId !== binding.machineId) return null;
    let source: ProjectSourceV1 | undefined;
    if (admission.source) {
        const custody = await readProjectSourceCustodyInTx(tx, admission.source.id);
        if (!custody || custody.owner.kind === 'account' && custody.owner.accountId !== binding.accountId) return null;
        source = custody.source;
    } else if (admission.newProject?.owner.kind === 'account' && admission.newProject.owner.accountId !== binding.accountId) return null;
    const environmentId = await readTemplateEnvironmentId(tx, binding, admission);
    if (!environmentId) return admission.environment.kind === 'create' && admission.target.kind === 'new'
        ? { source, environment: null } : null;
    // Mint decided controller and Link placement. A later controller or Link edit
    // carries its own revision CAS, which the admitted effect still has to pass.
    const environment = await tx.deploymentEnvironment.findUnique({ where: { id: environmentId } });
    return environment !== null && !environment.deletedAt
        && (!admission.source || environment.projectSourceId === admission.source.id)
        ? { source, environment } : null;
}

export async function isAdmittedTemplateInstantiationScopeCurrentInTx(tx: Tx,
    binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'accountId' | 'actionId' | 'machineId'>,
    admission: TemplateAdmission): Promise<boolean> {
    return await readAdmittedTemplateInstantiationScopeInTx(tx, binding, admission) !== null;
}

export type DeploymentPreparationSourceRead = Readonly<{ source: ProjectSourceV1; canManage: boolean }>;

/** Exact Source metadata spends the signed preparation's admitted Manage, never a renewed grant. */
export async function readDeploymentPreparationSourceHttpPurposeInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
): Promise<DeploymentPreparationSourceRead | false | null> {
    const admission = binding.deploymentPreparationAdmission;
    const defaults = readDeploymentConfigurationDefaultsAdmission(binding);
    if (effectActionId !== PROJECT_SOURCE_READ_ACTION_ID_V1
        || !defaults && admission?.operation !== 'template' && admission?.operation !== 'catalog'
            && !(admission?.operation === 'create' && admission.newProject)) return null;
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const source = (await readAdmittedDeploymentScopeInTx(tx, binding, undefined, effectActionId))?.preparationSource;
    return source && proof.path === `/v1/projects/sources/${encodeURIComponent(source.id)}?serverId=${encodeURIComponent(binding.serverIdentityId)}`
        && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, { serverId: binding.serverIdentityId, id: source.id }))
        ? { source, canManage: admission?.operation !== 'create' } : false;
}

async function matchesTemplateEnvironmentScopeInTx(tx: Tx,
    binding: Pick<ExternalActionExecutionAuthorizationBindingV1, 'machineId'>,
    admission: TemplateAdmission, environment: DeploymentEnvironmentRow): Promise<boolean> {
    if (environment.deletedAt || environment.controllerMachineId !== binding.machineId
        || admission.source && environment.projectSourceId !== admission.source.id) return false;
    if (admission.target.kind !== 'existing') return true;
    if (environment.runtimeTargetLinkId !== admission.target.targetLinkId) return false;
    const link = await tx.deploymentTargetLink.findFirst({ where: { id: admission.target.targetLinkId, environmentId: environment.id,
        deletedAt: null, detachedAt: null }, include: { machines: { orderBy: { position: 'asc' } } } });
    return Boolean(link && link.sourceKind === 'host' && link.role === 'runtime' && link.targetKind === 'ownServer'
        && link.machines.some(member => member.machineId === admission.machineId && member.installationId === admission.target.installationId));
}

/** References spend only current Source authority; domain routes retain content and row admission. */
export async function isDeploymentPreparationAuthorizedInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: DeploymentPreparationAdmissionV1, authentication: DeploymentAuthentication = {},
): Promise<boolean> {
    return (await readDeploymentPreparationAuthorizationInTx(tx, binding, admission, authentication)).ok;
}

export async function readDeploymentPreparationAuthorizationInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: DeploymentPreparationAdmissionV1, authentication: DeploymentAuthentication = {},
): Promise<DeploymentPreparationAuthorization> {
    if (admission.operation === 'create') return readCreateSource(tx, binding, admission, authentication);
    if (admission.operation === 'template') return readTemplateInstantiationAuthorizationInTx(tx, binding, admission, authentication);
    if (admission.operation === 'catalog') return readCatalogPreparationAuthorizationInTx(tx, binding, admission, authentication);
    return await isOtherDeploymentPreparationAuthorizedInTx(tx, binding, admission, authentication)
        ? { ok: true } : preparationScopeDenied;
}

async function readCatalogPreparationAuthorizationInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: Extract<DeploymentPreparationAdmissionV1, { operation: 'catalog' }>, authentication: DeploymentAuthentication,
): Promise<DeploymentPreparationAuthorization> {
    if (binding.actionId !== deploymentActionIds.DEPLOYMENT_PUBLISH_PREPARE_ACTION_ID_V1 || admission.machineId !== binding.machineId
        || admission.installationId !== binding.installationId) return preparationScopeDenied;
    if (admission.newProject) return await canManageProjectSourceOwnerInTx(tx, binding.accountId, admission.newProject.owner, authentication)
        ? admitPreparationMachineInTx(tx, admission.newProject.owner, admission.machineId, admission.installationId) : preparationScopeDenied;
    if (!admission.source) return preparationScopeDenied;
    const source = await resolveProjectSourceAccessInTx(tx, binding.accountId, admission.source.id, authentication);
    return source.ok && source.canManageOwner && source.source.revision === admission.source.revision
        ? admitPreparationMachineInTx(tx, source.owner, admission.machineId, admission.installationId) : preparationScopeDenied;
}

async function isOtherDeploymentPreparationAuthorizedInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: Exclude<DeploymentPreparationAdmissionV1, { operation: 'create' | 'template' | 'catalog' }>, authentication: DeploymentAuthentication,
): Promise<boolean> {
    if (admission.operation === 'setup') {
        if (deploymentPreparationOperationForActionV1(binding.actionId) !== 'setup') return false;
        const receiverMachineIds = [...new Set([...(admission.machineTargets ?? []),
            ...[...admission.deployments, ...(admission.catalogSources ?? []),
                ...(admission.connectorGrants ?? [])].map(selected => selected.machineId)])];
        if (binding.admittedMachineRole !== undefined && receiverMachineIds.includes(binding.machineId)
            && binding.admittedMachineRole !== 'manage') return false;
        const receivers = await resolveMachineAdmissionsInTx(tx, { actorAccountId: binding.accountId,
            machineIds: receiverMachineIds.filter(machineId => machineId !== binding.machineId || binding.admittedMachineRole === undefined) });
        if ([...receivers.values()].some(receiver => receiver.kind !== 'admitted' || receiver.role !== 'manage')) return false;
        if (!await admitSetupDeploymentEnvironmentsInTx(tx, binding, admission.deployments, authentication)) return false;
        return admitSetupCatalogAppsInTx(tx, binding, admission.machineTargets, admission.catalogApps ?? [], authentication);
    }
    if (deploymentPreparationOperationForActionV1(binding.actionId) !== admission.operation) return false;
    let knownSourceAdmission: Readonly<{ projectSourceId: string; admission: ReturnType<typeof projectDeploymentSourceAdmission> }> | undefined;
    if (admission.source) {
        const source = await resolveProjectSourceAccessInTx(tx, binding.accountId, admission.source.id, authentication);
        if (!source.ok || admission.operation === 'prepare' && source.source.revision !== admission.source.revision) return false;
        knownSourceAdmission = { projectSourceId: admission.source.id, admission: projectDeploymentSourceAdmission(source) };
    }
    if (admission.environment) {
        const loaded = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId,
            admission.environment.id, authentication, undefined, knownSourceAdmission);
        if (!loaded.ok || loaded.row.deletedAt || !admission.source || loaded.row.projectSourceId !== admission.source.id) return false;
    }
    return true;
}

/** Saved references are private Environment content. The host's reviewed child
 * retains the selected operand; Home consumes it without rediscovering bindings
 * or granting the root's accepted-content custody to the referenced Source.
 * This owner decides the read's currentness; ordinary routes retain the
 * requester's access. A signing custodian other than the requester (a Team
 * member's Machine) chose the operand itself, so it may name only Environments
 * its own Account can already read: no requester material crosses to it. */
async function readCurrentDeploymentReferenceInput(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    child: ReviewedActionChildHttpProofV1 | undefined, signerAccountId: string) {
    if (!child?.environmentId || !readDeploymentReviewedChildV1(binding, child, DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1)) return null;
    const input = { serverId: binding.serverIdentityId, environmentId: child.environmentId };
    if (child.inputDigest !== computeActionInputApprovalDigestV1(DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, input)) return null;
    // The signed root is the admission while its Deploy review renders runtime
    // bindings, before Home accepts a receipt; once accepted, the job must still run.
    const receipt = await readAcceptedDeploymentReceiptInTx(tx, binding);
    if (receipt && !deploymentInProgressStates().includes(receipt.state)) return null;
    if (signerAccountId !== binding.accountId && !(await loadDeploymentEnvironmentInTx(tx, signerAccountId,
        binding.serverIdentityId, child.environmentId)).ok) return null;
    return { input, receipt };
}

/** Service inventory is narrower than the reference's metadata and artifact reads. */
export async function readDeploymentReferenceServiceListInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string, child: ReviewedActionChildHttpProofV1 | undefined,
    signerAccountId: string, machineId: string) {
    if (!readDeploymentReferenceServiceListEnvironmentIdV1(binding, effectActionId, child)) return null;
    const reference = await readCurrentDeploymentReferenceInput(tx, binding, child, signerAccountId);
    if (!reference) return null;
    const { environmentId, serverId } = reference.input;
    const environment = await loadDeploymentEnvironmentInTx(tx, binding.accountId, serverId, environmentId);
    if (!environment.ok || environment.row.deletedAt || !environment.row.runtimeTargetLinkId) return null;
    const member = await tx.deploymentTargetLinkMachine.findFirst({ where: { targetLinkId: environment.row.runtimeTargetLinkId,
        machineId, state: 'active', targetLink: { environmentId, role: 'runtime', sourceKind: 'host', targetKind: 'ownServer',
            deletedAt: null, detachedAt: null }, machine: { kind: 'persistent', revokedAt: null, replacedByMachineId: null } },
        select: { installationId: true, machine: { select: { installationId: true, account: { select: { encryptionMode: true } } } } } });
    if (!member || member.machine.installationId !== member.installationId) return null;
    const mode = resolveEffectiveAccountEncryptionModeFromAccountRow(member.machine.account);
    return mode.status === 'ready' ? { machineId, installationId: member.installationId, encryptionMode: mode.mode, receipt: reference.receipt } : null;
}

export async function readDeploymentReferenceHttpPurpose(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    transports: Readonly<{ isEnvironmentRead(): boolean; isCurrentnessRead(): boolean; readArtifactId(): string | null }>,
    signerAccountId: string, referenceReceiverMachineId?: string,
): Promise<boolean | null> {
    const child = proof.reviewedChild;
    if (child?.role === deploymentActionIds.DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1) return null;
    if (child?.role !== deploymentActionIds.DEPLOYMENT_REFERENCE_READ_CHILD_ROLE_V1 && child?.environmentId === undefined) return null;
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    if (readDeploymentReferenceServiceListEnvironmentIdV1(binding, effectActionId, child)) {
        const match = /^\/v1\/machines\/([^/?#]+)$/u.exec(proof.path);
        if (!match) return false;
        let machineId: string;
        try { machineId = decodeURIComponent(match[1]); } catch { return false; }
        return encodeURIComponent(machineId) === match[1]
            && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, { id: machineId }))
            && Boolean(await readDeploymentReferenceServiceListInTx(tx, binding, effectActionId, child, signerAccountId, machineId));
    }
    if (effectActionId !== DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) return false;
    const reference = await readCurrentDeploymentReferenceInput(tx, binding, child, signerAccountId);
    if (!reference) return false;
    const { input } = reference;
    if (transports.isEnvironmentRead()) return sameStrictJsonValue(proof.routeInput, input);
    if (transports.isCurrentnessRead()) return proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, {});
    const artifactId = transports.readArtifactId();
    const scope = await readAdmittedDeploymentScopeInTx(tx, binding, undefined, undefined, undefined, undefined, false, input.environmentId);
    if (!scope) return false;
    if (artifactId) return scope.artifactIds.has(artifactId);
    return [...scope.machineIds, binding.machineId, ...(referenceReceiverMachineId ? [referenceReceiverMachineId] : [])].some(machineId =>
        proof.path === `/v1/machines/${encodeURIComponent(machineId)}`
        && (proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, { id: machineId })));
}

/** Parse a declared transport; this candidate does not establish operand custody. */
export function readDeclaredDeploymentPreparationHttpRead(
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
    isHttpOperation: (actionId: typeof DEPLOYMENT_PREPARATION_READ_ACTION_IDS_V1[number] | DeploymentDomainMetadataReadActionIdV1) => boolean,
): Readonly<{ actionId: typeof DEPLOYMENT_PREPARATION_READ_ACTION_IDS_V1[number] | DeploymentDomainMetadataReadActionIdV1;
    operands: object; environmentId?: string; deploymentId?: string }> | null {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return null;
    const actionId = readDeclaredPreparationScope(binding, undefined, effectActionId)?.httpReads.find(isHttpOperation);
    if (!actionId) return null;
    const read = getActionSpec(actionId).inputSchema.safeParse(proof.routeInput);
    if (!read.success || !read.data || typeof read.data !== 'object' || !('serverId' in read.data)
        || read.data.serverId !== binding.serverIdentityId) return null;
    return { actionId, operands: read.data,
        ...('environmentId' in read.data && typeof read.data.environmentId === 'string' ? { environmentId: read.data.environmentId } : {}),
        ...('deploymentId' in read.data && typeof read.data.deploymentId === 'string' ? { deploymentId: read.data.deploymentId } : {}) };
}

/** Resolve operand custody once, consuming the accepted job's exact identities when available. */
export async function readDeploymentPreparationHttpReadPurpose(
    tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    read: ReturnType<typeof readDeclaredDeploymentPreparationHttpRead>,
    acceptedReceipt?: Pick<NonNullable<Awaited<ReturnType<typeof readAcceptedDeploymentReceiptInTx>>>, 'id' | 'environmentId'>,
): Promise<Readonly<{ actionId: typeof DEPLOYMENT_PREPARATION_READ_ACTION_IDS_V1[number] | DeploymentDomainMetadataReadActionIdV1;
    environmentId?: string; deploymentId?: string }> | null> {
    if (!read) return null;
    const acceptedOperand = acceptedReceipt !== undefined
        && (read.actionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 && read.environmentId === acceptedReceipt.environmentId
            || read.actionId === deploymentActionIds.DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1 && read.deploymentId === acceptedReceipt.id
                && (read.environmentId === undefined || read.environmentId === acceptedReceipt.environmentId));
    if (!acceptedOperand && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, read.operands,
            undefined, undefined, read.actionId) !== true) return null;
    const { operands: _operands, ...purpose } = read;
    return purpose;
}

export async function isDeploymentPreparationHttpPurposeInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown; reviewedChild?: ReviewedActionChildHttpProofV1 }>,
    authentication: DeploymentAuthentication,
    isReadOnlyArtifactPurpose?: (proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>) => boolean,
    isNativeHttpPurpose?: (proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>,
        readActionId?: typeof DEPLOYMENT_PREPARATION_READ_ACTION_IDS_V1[number] | DeploymentDomainMetadataReadActionIdV1) => boolean,
    /** A Setup target that signed the read; it spends only the app operands paired with it. */
    setupReceiverMachineId?: string,
): Promise<boolean> {
    const admission = binding.deploymentPreparationAdmission;
    if (setupReceiverMachineId !== undefined && admission?.operation !== 'setup') return false;
    if (!admission) return false;
    if (admission.operation === 'create' || admission.operation === 'targetCheck') return await readDeploymentCreateHttpPurposeInTx(tx, binding, effectActionId, proof,
        isReadOnlyArtifactPurpose, isNativeHttpPurpose) !== null;
    if ((admission.operation === 'template' || admission.operation === 'catalog') && effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        return Boolean(await readDeploymentPreparationSourceHttpPurposeInTx(tx, binding, effectActionId, proof));
    }
    const routeMatches = (expected: unknown) => proof.routeInput === undefined || sameStrictJsonValue(proof.routeInput, expected);
    const method = proof.method.toUpperCase();
    if (admission.operation === 'setup') {
        if (deploymentPreparationOperationForActionV1(binding.actionId) !== 'setup' || method !== 'GET' || proof.body !== undefined) return false;
        const receiver = setupReceiverMachineId !== undefined;
        if (effectActionId === binding.actionId && proof.path === '/v1/account/encryption/currentness' && routeMatches({})) return true;
        const catalogSources = (admission.catalogSources ?? []).filter(selected => !receiver || selected.machineId === setupReceiverMachineId);
        const deployments = admission.deployments.filter(selected => !receiver || selected.machineId === setupReceiverMachineId);
        if (effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
            const source = readDeploymentSourceReadOperands(binding.serverIdentityId, proof);
            return source !== null && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, source,
                undefined, undefined, effectActionId, setupReceiverMachineId) === true;
        }
        if (effectActionId === binding.actionId || effectActionId === deploymentActionIds.DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) {
            if (catalogSources.some(selected => proof.path
                === `/v1/projects/${encodeURIComponent(selected.source.id)}/deployment-defaults?serverId=${encodeURIComponent(binding.serverIdentityId)}`
                && routeMatches({ serverId: binding.serverIdentityId, id: selected.source.id }))) return true;
        }
        if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 || effectActionId === binding.actionId
            || effectActionId === deploymentActionIds.DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) {
            if (await isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof, false, setupReceiverMachineId)) return true;
            if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) return false;
        }
        if (effectActionId !== binding.actionId || isReadOnlyArtifactPurpose && !isReadOnlyArtifactPurpose(proof)) return false;
        const match = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
        if (!match) return false;
        let artifactId: string;
        try { artifactId = decodeURIComponent(match[1]); } catch { return false; }
        if (encodeURIComponent(artifactId) !== match[1] || !routeMatches({ id: artifactId })) return false;
        const catalogSourceIds = [...new Set(catalogSources.map(selected => selected.source.id))];
        if (catalogSourceIds.length > 0) {
            let matchedSourceId: string | undefined;
            for (const ids of portableQueryChunks({ values: catalogSourceIds, bindingsPerValue: 1, fixedBindings: 1 })) {
                const match = await tx.projectDeploymentDefaults.findFirst({
                    where: { projectSourceId: { in: [...ids] }, contentArtifactId: artifactId, contentHeaderVersion: { not: null }, contentBodyVersion: { not: null } },
                    select: { projectSourceId: true },
                });
                if (match) { matchedSourceId = match.projectSourceId; break; }
            }
            if (matchedSourceId) {
                const defaults = await readProjectDeploymentDefaultsContentInTx(tx, binding.accountId, matchedSourceId);
                if (defaults.ok && defaults.content?.contentArtifactId === artifactId) return true;
            }
        }
        let selected = deployments.find(selected => selected.candidate.contentArtifactId === artifactId);
        if (!selected) {
            // Resolve only owners of this exact Artifact, never an Environment
            // inventory or caller-supplied content relationship.
            const owners = await tx.deploymentEnvironment.findMany({ where: {
                id: { in: deployments.map(selected => selected.environment.id) }, contentArtifactId: artifactId,
            }, select: { id: true } });
            selected = deployments.find(selected => owners.some(owner => owner.id === selected.environment.id));
        }
        if (!selected) return false;
        // Mint admitted this signed selection; a step reads its current content without re-admitting it.
        const environment = await tx.deploymentEnvironment.findFirst({ where: { id: selected.environment.id, deletedAt: null },
            select: { contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } });
        if (!environment) return false;
        const expected = selected.candidate.contentArtifactId === artifactId ? selected.candidate : environment;
        if (expected.contentArtifactId !== artifactId) return false;
        const artifact = await tx.artifact.findUnique({ where: { id: artifactId }, select: { headerVersion: true, bodyVersion: true } });
        return artifact?.headerVersion === expected.contentHeaderVersion && artifact.bodyVersion === expected.contentBodyVersion;
    }
    if (readDeclaredPreparationScope(binding)?.templateDeployEffects.includes(effectActionId)) {
        if (admission.operation !== 'template') return false;
        const environmentId = await readTemplateDeploymentEnvironmentIdInTx(tx, binding);
        if (!environmentId) return false;
        if (await isDeploymentPreparationMachineReadHttpPurposeInTx(tx, binding, effectActionId, proof)) return true;
        // The reviewed deploy child retains its effect while using ordinary
        // preparation read transports. Bind those through the transport owner.
        const read = await readDeploymentPreparationHttpReadPurpose(tx, binding,
            readDeclaredDeploymentPreparationHttpRead(binding, effectActionId, proof,
                actionId => isNativeHttpPurpose?.(proof, actionId) === true));
        if (read) return await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, read, undefined, undefined, read.actionId, undefined, true) === true;
        if (!isNativeHttpPurpose?.(proof)) return false;
        const native = DeploymentDeployAdmissionInputV1Schema.safeParse(proof.body);
        if (!native.success) return isNativeDeploymentPreparationRead(method, proof.path);
        const { actionOperationId: _operation, approvalProfileId: _approvalProfileId, ...reviewedInput } = native.data;
        // The declared effect list is untyped strings; the digest owner takes a catalog ActionId.
        const effect = ActionIdSchema.safeParse(effectActionId);
        return native.data.environmentId === environmentId
            && native.data.requestKey === admission.deploy?.requestKey
            && (admission.target.kind !== 'existing' || native.data.targetLinkId === admission.target.targetLinkId)
            && (!proof.reviewedChild || effect.success
                && computeActionInputApprovalDigestV1(effect.data, reviewedInput) === proof.reviewedChild.inputDigest);
    }
    if (admission.operation !== 'template') {
        if (admission.operation === 'catalog') {
            if (binding.actionId !== deploymentActionIds.DEPLOYMENT_PUBLISH_PREPARE_ACTION_ID_V1 || admission.machineId !== binding.machineId
                || admission.installationId !== binding.installationId) return false;
        } else if (deploymentPreparationOperationForActionV1(binding.actionId) !== admission.operation) return false;
        if (admission.source) {
            const custody = await readProjectSourceCustodyInTx(tx, admission.source.id);
            if (!custody || custody.source.revision !== admission.source.revision
                || admission.operation === 'catalog' && custody.owner.kind === 'account' && custody.owner.accountId !== binding.accountId) return false;
        }
        if ('environment' in admission && admission.environment) {
            const environment = await tx.deploymentEnvironment.findUnique({
                where: { id: admission.environment.id },
                select: { deletedAt: true, projectSourceId: true },
            });
            if (!environment || environment.deletedAt || !admission.source || environment.projectSourceId !== admission.source.id) return false;
        }
    }
    if (admission.operation === 'catalog') {
        if (method !== 'GET' || proof.body !== undefined) return false;
        if (!admission.source) return effectActionId === binding.actionId
            && (proof.path === '/v1/account/encryption' || proof.path === '/v1/account/encryption/currentness') && routeMatches({});
        if (effectActionId !== binding.actionId) return false;
        if ((proof.path === '/v1/account/encryption' || proof.path === '/v1/account/encryption/currentness') && routeMatches({})) return true;
        if (proof.path === `/v1/projects/${encodeURIComponent(admission.source.id)}/deployment-defaults?serverId=${encodeURIComponent(binding.serverIdentityId)}`
            && routeMatches({ serverId: binding.serverIdentityId, id: admission.source.id })) return true;
        if (!/^\/v1\/artifacts\/[^/?#]+$/u.test(proof.path)) return false;
        const defaults = await readProjectDeploymentDefaultsContentInTx(tx, binding.accountId, admission.source.id);
        return defaults.ok && defaults.content !== null
            && proof.path === `/v1/artifacts/${encodeURIComponent(defaults.content.contentArtifactId)}`
            && routeMatches({ id: defaults.content.contentArtifactId })
            && (!isReadOnlyArtifactPurpose || isReadOnlyArtifactPurpose(proof));
    }
    if (admission.operation === 'template') {
        const scope = await readAdmittedTemplateInstantiationScopeInTx(tx, binding, admission);
        if (!scope) return false;
        const environmentId = scope.environment?.id;
        if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1)
            return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof);
        const child = readDeclaredPreparationScope(binding)?.storageEffects.includes(effectActionId) === true;
        if (effectActionId !== binding.actionId && !child) return false;
        if (effectActionId === binding.actionId && admission.workspace
            && isDeploymentWorkspaceReadHttpPurpose(binding.serverIdentityId, admission.workspace, proof)) return true;
        if (effectActionId === binding.actionId && admission.mode === 'apply') {
            const artifactRoute = readDeploymentPreparationArtifactRoute(proof.path);
            if (artifactRoute?.step !== undefined) {
                const owner = admission.newProject?.owner ?? (scope.source ? sourceOwner(scope.source) : null);
                return allowsTeamOwnerArtifactPreparationInTx(tx, binding, admission, owner, artifactRoute, method, proof,
                    false, environmentId ?? null);
            }
        }
        if (method === 'GET' && proof.body === undefined) {
            if (await isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof, false, undefined, true)) return true;
            if (await isDeploymentPreparationMachineReadHttpPurposeInTx(tx, binding, effectActionId, proof)) return true;
            if (effectActionId === binding.actionId && admission.source
                && proof.path === `/v1/projects/${encodeURIComponent(admission.source.id)}/deployment-defaults?serverId=${encodeURIComponent(binding.serverIdentityId)}`
                && routeMatches({ serverId: binding.serverIdentityId, id: admission.source.id })) return true;
            if (proof.path === '/v1/account/encryption' && routeMatches({})) return true;
            return isReadOnlyArtifactPurpose?.(proof) === true;
        }
        if (admission.mode !== 'apply') return false;
        if (effectActionId === binding.actionId && admission.workspace && binding.custodianAccountId === binding.accountId
            && isDeploymentWorkspaceListHttpPurpose(binding.serverIdentityId, proof)) return true;
        if (effectActionId === binding.actionId && method === 'POST' && proof.path === '/v1/artifacts') {
            const body = readBodyRecord(proof.body);
            return body !== null && (body.kind === undefined || body.kind === DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1
                || body.kind === DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1) && body.approvalState === undefined
                && body.approvalSessionId === undefined && routeMatches(body);
        }
        if (effectActionId === deploymentActionIds.DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1) {
            const parsed = templateCreateStorageInputSchema.safeParse(proof.body);
            const selected = admission.environment;
            return selected.kind === 'create' && admission.target.kind === 'new' && method === 'POST'
                && proof.path === '/v1/deployments/environments' && parsed.success && parsed.data.serverId === binding.serverIdentityId
                && parsed.data.projectSourceId === admission.source?.id && sameStrictJsonValue(parsed.data.newProject, admission.newProject)
                && parsed.data.requestKey === selected.requestKey
                && parsed.data.protection === selected.protection && parsed.data.purpose === selected.purpose
                && parsed.data.deployerMode === selected.deployerMode
                && sameStrictJsonValue(parsed.data.deployerPrincipals ?? [], selected.deployerPrincipals ?? [])
                && parsed.data.controllerMachineId === selected.controllerMachineId
                && parsed.data.buildMachineId === (selected.buildMachineId ?? admission.machineId) && parsed.data.firstTargetLink !== undefined
                && sameStrictJsonValue(parsed.data.firstTargetLink.machines, [{ machineId: admission.machineId, installationId: admission.target.installationId }])
                && routeMatches(parsed.data);
        }
        if (!environmentId) return false;
        const path = `/v1/deployments/environments/${encodeURIComponent(environmentId)}`;
        if (effectActionId === deploymentActionIds.DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1) {
            const parsed = templateUpdateStorageInputSchema.safeParse(proof.body);
            return admission.environment.kind === 'existing' && method === 'PATCH' && proof.path === path && parsed.success
                && parsed.data.patch === undefined && parsed.data.environmentId === environmentId && parsed.data.serverId === binding.serverIdentityId
                && parsed.data.expectedRevision === admission.environment.expectedRevision && routeMatches(parsed.data);
        }
        if (effectActionId === deploymentActionIds.DEPLOYMENT_TARGET_LINK_ACTION_ID_V1) {
            const parsed = DeploymentTargetLinkInputV1Schema.safeParse(proof.body);
            return admission.target.kind === 'new' && method === 'POST' && proof.path === `${path}/targets` && parsed.success
                && parsed.data.serverId === binding.serverIdentityId && parsed.data.environmentId === environmentId
                && parsed.data.requestKey === binding.requestId && parsed.data.targetId === 'own-server' && parsed.data.source === undefined
                && parsed.data.role === 'runtime' && parsed.data.replacesLinkId === undefined
                && sameStrictJsonValue(parsed.data.machines, [{ machineId: admission.machineId, installationId: admission.target.installationId }]) && routeMatches(parsed.data);
        }
        if (effectActionId === deploymentActionIds.DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1) {
            // Authored binding changes publish one private candidate under the
            // reviewed bindings child's deterministic id before the bindings CAS.
            const publication = await readDeploymentPrivateCandidatePublicationHttpPurpose(tx, environmentId, proof,
                createDeploymentEnvironmentContentArtifactIdV1({ ...binding, actionId: DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1, environmentId }),
                DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1);
            if (publication !== null) return publication;
            if (method !== 'POST') return false;
            const body = readBodyRecord(proof.body);
            if (!body) return false;
            if (proof.path === `${path}/secret-launch-admission`) {
                const materialization = readBodyRecord(body.materialization);
                return body.serverId === binding.serverIdentityId
                    && body.environmentId === environmentId && ('kind' in body
                        || body.machineId === binding.machineId && body.installationId === binding.installationId
                            && materialization?.kind === 'bindings') && routeMatches(body);
            }
            return proof.path === `${path}/bindings` && body.environmentId === environmentId
                && body.serverId === binding.serverIdentityId && routeMatches(body);
        }
        const body = readBodyRecord(proof.body);
        return effectActionId === binding.actionId && method === 'POST' && proof.path === `${path}/template` && body !== null
            && body.environmentId === environmentId && body.serverId === binding.serverIdentityId && routeMatches(body);
    }
    if (effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        const source = readDeploymentSourceReadOperands(binding.serverIdentityId, proof);
        return source !== null && await isDeploymentReadOperandInAdmittedScopeInTx(tx, binding, source,
            undefined, undefined, effectActionId) === true;
    }
    if (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1)
        return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(tx, binding, proof);
    if (effectActionId !== binding.actionId) return false;
    if (method === 'GET' && proof.body === undefined) {
        if ((proof.path === '/v1/account/encryption' || proof.path === '/v1/account/encryption/currentness')
            && routeMatches({})) return true;
        return false;
    }
    return admission.operation === 'prepare'
        && isDeploymentWorkspaceReadHttpPurpose(binding.serverIdentityId, admission.workspace, proof);
}
