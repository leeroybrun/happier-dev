import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { isDeepStrictEqual } from 'node:util';
import { DeploymentDomainCapturedPlacementsV1Schema,
    type DeploymentDomainHeaderV1,
    type DeploymentDomainAddAdmissionInputV1, type DeploymentDomainRemoveAdmissionInputV1,
    type DeploymentDomainGetInputV1, type DeploymentDomainListInputV1, type DeploymentDomainPlacementV1,
    type DeploymentDomainTransitionInputV1, type DeploymentDomainPreparedContentInputV1, deploymentDomainObservationProofPayloadV1,
    type DeploymentDomainNetworkExposureV1,
    nativeCaddyDomainRouteIdsV1, verifyNativeCaddyRemovalProofV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import { deploymentDomainIdInUseV1, projectDeploymentFailureRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { DeploymentDomainHeaderV1Schema, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, deploymentChildEffectActionIdForRootV1 } from '@happier-dev/protocol';
import { isDeploymentDomainAddActionIdV1, isDeploymentDomainChildActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import type { Tx } from '@/storage/inTx';
import { getActivePrismaRuntime, getDbProviderFromEnv } from '@/storage/prisma';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { defaultRepeatKeyExpiresAt, fetchRepeatKey, saveRepeatKey } from '@/storage/queue/repeatKey';
import { readTransactionDatabaseTime } from '@/storage/transactionDatabaseTime';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { readProjectSourceCustodyInTx, resolveProjectSourceAudienceInTx, sourceFromRow, sourceOwner } from '@/app/projects/sources/projectSourceService';
import { deploymentFailure, deploymentMachineUnavailable, admitDeploymentMachinesInTx, type DeploymentAuthentication, type DeploymentSourceAdmission } from './deploymentAdmission';
import { projectDeploymentListRow } from './deploymentListProjection';
import { deploymentIntentDigest, loadDeploymentEnvironmentInTx, loadDeploymentEnvironmentCustodyInTx, lockDeploymentEnvironmentInTx,
    type AdmittedDeploymentEnvironment } from './deploymentEnvironmentService';
import { deploymentContentReference, admitDeploymentStoredContentInTx, updateDeploymentStoredContentInTx } from './deploymentStoredContent';
import { DEPLOYMENT_TELEMETRY_ORIGIN_DOMAIN_STATE, publishDeploymentChangesInTx, publishDeploymentTelemetryOriginChangeInTx,
    readDeploymentTelemetryMachineAudiencesInTx } from './deploymentPublication';
import { isDeploymentDomainNativeAdmissionV1, type ExternalActionExecutionAuthorizationBindingV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { DeploymentChildRoutingV1 } from '@happier-dev/protocol/deployments/deploymentChildRoutingV1';
import type { ProjectSourceOwnerV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import type { EnvironmentDomainSecretLaunchAdmissionV1 } from '@happier-dev/protocol/deployments/environmentSecretLaunchAdmissionV1';
import type { DeploymentChildAdmission } from './deploymentChildAuthorization';
import type { VerifiedExternalActionExecutionRequest } from '@/app/auth/externalActionExecutionAuthorization';
import { readDeploymentMembershipAdmissionInTx } from './deploymentMembershipService';
import { readDeploymentAppEnrollmentsForMachinesInTx } from './deploymentAppEnrollment';
import { DeploymentDomainProviderCaptureV1Schema, deploymentDomainProviderObservationProofPayloadV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';

type DeploymentDomainRow = NonNullable<Awaited<ReturnType<Tx['deploymentDomain']['findUnique']>>>;
type AcceptedDeploymentRead = NonNullable<VerifiedExternalActionExecutionRequest['acceptedDeploymentReceipt']>['read'];
type Captures = ReturnType<typeof DeploymentDomainCapturedPlacementsV1Schema.parse>;
type CollectorAudiences = ReadonlyMap<string, readonly string[]>;

async function readChangedDomainOriginCollectorAudiencesInTx(tx: Tx,
    environment: Pick<AdmittedDeploymentEnvironment['row'], 'telemetryEventsEnabled' | 'telemetryMachineId'>,
    previousState: string | undefined, state: string, contentChanged = false,
): Promise<CollectorAudiences | undefined> {
    if (!environment.telemetryEventsEnabled || !environment.telemetryMachineId) return undefined;
    const wasOrigin = previousState === DEPLOYMENT_TELEMETRY_ORIGIN_DOMAIN_STATE;
    const isOrigin = state === DEPLOYMENT_TELEMETRY_ORIGIN_DOMAIN_STATE;
    if (wasOrigin === isOrigin && !(isOrigin && contentChanged)) return undefined;
    return readDeploymentTelemetryMachineAudiencesInTx(tx, [environment.telemetryMachineId]);
}

async function publishDeploymentDomainChangesInTx(tx: Tx, custody: Pick<DeploymentSourceAdmission, 'source'>,
    environmentId: string, revision: number, collectorAudiences: CollectorAudiences | undefined,
    knownSourceAccountIds?: readonly string[],
    activeDeploymentId?: string | null,
): Promise<void> {
    const sourceAccountIds = knownSourceAccountIds ?? await resolveProjectSourceAudienceInTx(tx, [custody.source]);
    await publishDeploymentTelemetryOriginChangeInTx(tx, sourceAccountIds, collectorAudiences);
    await publishDeploymentChangesInTx(tx, custody, environmentId, revision, activeDeploymentId ?? undefined, false, sourceAccountIds);
}

async function readDeploymentDomainCollectorPlacementWithMachineInTx(tx: Tx, machineId: string) {
    const selected = await tx.machine.findFirst({ where: { id: machineId, revokedAt: null, replacedByMachineId: null },
        select: { id: true, installationId: true, installationPublicKey: true, deploymentAppDeploymentId: true, revokedAt: true, replacedByMachineId: true } });
    if (!selected?.installationId) return null;
    const app = (await readDeploymentAppEnrollmentsForMachinesInTx(tx, { machines: [selected] })).get(machineId);
    if (selected.deploymentAppDeploymentId && !app) return null;
    const placement = app ? { ...app.controller, deploymentId: app.deploymentId }
        : { machineId: selected.id, installationId: selected.installationId, deploymentId: undefined };
    return { placement, machine: selected };
}

/** The selected collector's accepted App receipt owns its native placement. */
export async function readDeploymentDomainCollectorPlacementInTx(tx: Tx, machineId: string) {
    return (await readDeploymentDomainCollectorPlacementWithMachineInTx(tx, machineId))?.placement ?? null;
}
function readCaptures(row: Readonly<{ capturedPlacements: unknown }>): Captures | null {
    if (!Array.isArray(row.capturedPlacements) || row.capturedPlacements.length === 0) return null;
    const parsed = DeploymentDomainCapturedPlacementsV1Schema.safeParse(row.capturedPlacements);
    return parsed.success && parsed.data.length > 0 ? parsed.data : null;
}
function readProviderCapture(row: Readonly<{ capturedPlacements: unknown }>) {
    if (!row.capturedPlacements || typeof row.capturedPlacements !== 'object' || Array.isArray(row.capturedPlacements)) return null;
    const parsed = DeploymentDomainProviderCaptureV1Schema.safeParse(row.capturedPlacements);
    return parsed.success ? parsed.data : null;
}

function observedPublicHttps(observation: Readonly<{ publicHttpsVerified?: true; analyticsOrigin?: string }>): boolean {
    return observation.publicHttpsVerified === true || observation.analyticsOrigin !== undefined;
}

/** A verified Domain carries only the installation's serving fact, without its address. */
export function hasDeploymentDomainVerifiedPublicHttps(row: Readonly<{ capturedPlacements: unknown }>): boolean {
    const native = readCaptures(row);
    if (native) return native.some(capture => capture.desired && observedPublicHttps(capture));
    const provider = readProviderCapture(row);
    return provider !== null && observedPublicHttps(provider);
}

/** Compatibility for previously stored Plain Domain addresses. Callers must admit Plain mode first. */
export function readLegacyPlainDeploymentDomainOrigins(row: Readonly<{ capturedPlacements: unknown }>): string[] {
    const native = readCaptures(row);
    if (native) return native.flatMap(capture => capture.desired && capture.analyticsOrigin ? [capture.analyticsOrigin] : []);
    const origin = readProviderCapture(row)?.analyticsOrigin;
    return origin ? [origin] : [];
}
// Direct and edge routes capture a public listener alongside their private origins.
// A retained placement can belong to an older Domain, Environment or Link body.
function usesSharedTunnel(captures: Captures): boolean {
    const publicCaptures = captures.filter(capture => capture.listener === 'public');
    return captures.some(capture => capture.listener === 'privateOrigin'
        && !publicCaptures.some(edge => isDeepStrictEqual(edge.content, capture.content)
            && isDeepStrictEqual(edge.environmentContent, capture.environmentContent)
            && isDeepStrictEqual(edge.targetLinkContent, capture.targetLinkContent)));
}

async function hasRetainedTunnelDomain(tx: Tx, environmentId: string,
    excluded: Readonly<{ id: string } | { targetLinkId: string }>,
): Promise<boolean> {
    const rows = await tx.deploymentDomain.findMany({ where: { environmentId, deletedAt: null, NOT: excluded },
        select: { capturedPlacements: true } });
    return rows.some(row => {
        const captures = readCaptures(row);
        // Unknown native custody cannot establish that its tunnel is safe to retire.
        return captures ? usesSharedTunnel(captures) : !readProviderCapture(row);
    });
}

/** Reference disclosure projects only this Machine's admitted native placements. */
export function projectDeploymentDomainMachineReferences(row: Readonly<{ id: string; environmentId: string; capturedPlacements: unknown }>, machineId: string) {
    return (readCaptures(row) ?? []).filter(capture => capture.placement.machineId === machineId
        && capture.placement.domainId === row.id && capture.placement.environmentId === row.environmentId)
        .map(({ placement }) => ({ environmentId: row.environmentId, targetLinkId: placement.targetLinkId,
            domainId: row.id, machineId, installationId: placement.installationId }));
}
function publicCapture({ installationPublicKey: _key, execution: _execution, networkExposure: _exposure, dnsHealth: _dns,
    routedReplicas: _replicas, analyticsOrigin: _origin, publicHttpsVerified: _verified,
    ...capture }: Captures[number]): DeploymentDomainPlacementV1 { return capture; }

const domainContentReferenceFields = ['content', 'environmentContent', 'targetLinkContent'] as const;
async function readDeploymentDomainContentRowsInTx(tx: Tx, input: Readonly<{
    environmentId: string; artifactId: string; referenceFields: readonly typeof domainContentReferenceFields[number][];
    placement?: Pick<Captures[number]['placement'], 'environmentId' | 'targetLinkId' | 'machineId' | 'installationId'>;
}>) {
    const needles = input.referenceFields.flatMap(field => {
        const reference = { ...(input.placement ? { placement: input.placement } : {}), [field]: { contentArtifactId: input.artifactId } };
        return [JSON.stringify([reference]), ...(input.placement ? [] : [JSON.stringify({ kind: 'provider', ...reference })])];
    });
    const provider = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    let rows: { state: string; capturedPlacements: unknown }[];
    if (provider === 'postgres') rows = await tx.$queryRawUnsafe(
        `SELECT "state", "capturedPlacements" FROM "DeploymentDomain" WHERE "environmentId" = $1 AND "deletedAt" IS NULL AND (${needles.map((_, index) => `"capturedPlacements" @> $${index + 2}::jsonb`).join(' OR ')})`,
        input.environmentId, ...needles);
    else if (provider === 'mysql') rows = await tx.$queryRawUnsafe(
        `SELECT \`state\`, \`capturedPlacements\` FROM \`DeploymentDomain\` WHERE \`environmentId\` = ? AND \`deletedAt\` IS NULL AND (${needles.map(() => 'JSON_CONTAINS(`capturedPlacements`, CAST(? AS JSON))').join(' OR ')})`,
        input.environmentId, ...needles);
    else {
        const placement = Object.entries(input.placement ?? {});
        const placementConditions = placement.map(([key]) => `json_extract(c.value, '$.placement.${key}') = ?`);
        const contentConditions = input.referenceFields.map(field => `json_extract(c.value, '$.${field}.contentArtifactId') = ?`);
        const providerConditions = input.placement ? [] : input.referenceFields.map(field =>
            `json_extract(d."capturedPlacements", '$.${field}.contentArtifactId') = ?`);
        rows = await tx.$queryRawUnsafe(
            `SELECT d."state", d."capturedPlacements" FROM "DeploymentDomain" d WHERE d."environmentId" = ? AND d."deletedAt" IS NULL AND (EXISTS (SELECT 1 FROM json_each(CASE WHEN json_type(d."capturedPlacements") = 'array' THEN d."capturedPlacements" ELSE '[]' END) c WHERE ${[...placementConditions, `(${contentConditions.join(' OR ')})`].join(' AND ')})${providerConditions.length ? ` OR (json_extract(d."capturedPlacements", '$.kind') = 'provider' AND (${providerConditions.join(' OR ')}))` : ''})`,
            input.environmentId, ...placement.map(([, value]) => value), ...input.referenceFields.map(() => input.artifactId),
            ...providerConditions.map(() => input.artifactId));
    }
    return rows.map(row => ({ ...row, capturedPlacements: typeof row.capturedPlacements === 'string'
        ? JSON.parse(row.capturedPlacements) as unknown : row.capturedPlacements }));
}

/** The admitted member opens only its exact captured Domain operand, including retained legs. */
export async function readMemberDeploymentDomainContentInTx(tx: Tx, input: Readonly<{
    environmentId: string; targetLinkId: string; machineId: string; installationId: string; artifactId: string;
}>) {
    const placement = { environmentId: input.environmentId, targetLinkId: input.targetLinkId,
        machineId: input.machineId, installationId: input.installationId };
    const rows = await readDeploymentDomainContentRowsInTx(tx, { ...input, placement, referenceFields: ['content'] });
    for (const row of rows) {
        const capture = readCaptures(row)?.find(item => item.content.contentArtifactId === input.artifactId
            && Object.entries(placement).every(([key, value]) => Reflect.get(item.placement, key) === value));
        if (capture) return capture.content;
    }
    return null;
}
type DomainCaptureInput = Readonly<{ environmentId: string; domainId: string; expectedDomainRevision: number; capture: DeploymentDomainPlacementV1 }>;

async function readCurrentCaptureInTx(tx: Tx, input: DomainCaptureInput) {
    const row = await tx.deploymentDomain.findFirst({
        where: { id: input.domainId, environmentId: input.environmentId, revision: input.expectedDomainRevision, deletedAt: null },
        select: { state: true, capturedPlacements: true },
    });
    const captures = row ? readCaptures(row) : null;
    const capture = captures?.find(item => isDeepStrictEqual(publicCapture(item), input.capture));
    return row && capture && captures ? { row, capture, captures } : null;
}

async function readActiveJobCaptureInTx(tx: Tx, input: DomainCaptureInput & Readonly<{ actionOperationId: string }>) {
    const current = await readCurrentCaptureInTx(tx, input);
    if (!current || current.row.state !== 'pending' && current.row.state !== 'removing'
        || !current.capture.execution || current.capture.placement.actionOperationId !== input.actionOperationId) return null;
    return { ...current, execution: current.capture.execution };
}
export type DeploymentDomainJobAdmission = NonNullable<Awaited<ReturnType<typeof readActiveJobCaptureInTx>>>;

/**
 * Project the accepted job using the controller keys already verified by authentication. The only read is the
 * captured target's current `machine-secret-grant` recipient; a target without one (or replaced since capture) is refused.
 */
export async function projectAcceptedDeploymentDomainSecretLaunchAdmissionInTx(tx: Tx, job: DeploymentDomainJobAdmission,
    controller: Readonly<{ machineId: string; installationId: string; publicKey: Uint8Array; xWingPublicKey: Uint8Array | null }>,
): Promise<EnvironmentDomainSecretLaunchAdmissionV1 | null> {
    if (job.execution.controller.machineId !== controller.machineId
        || job.execution.controller.installationId !== controller.installationId || !controller.xWingPublicKey) return null;
    const { machineId, installationId } = job.capture.placement;
    const target = machineId === controller.machineId && installationId === controller.installationId
        ? { installationId, installationXWingPublicKey: controller.xWingPublicKey }
        : await tx.machine.findFirst({ where: { id: machineId, installationId, revokedAt: null, replacedByMachineId: null },
            select: { installationId: true, installationXWingPublicKey: true } });
    if (!target?.installationXWingPublicKey) return null;
    return { controller: { machineId: controller.machineId, installationId: controller.installationId,
        publicKey: encodeBase64(controller.publicKey, 'base64url'), xWingPublicKey: encodeBase64(controller.xWingPublicKey, 'base64url') },
        target: { machineId, installationId, publicKey: job.capture.installationPublicKey,
            xWingPublicKey: encodeBase64(target.installationXWingPublicKey, 'base64url') },
        actionOperationId: job.capture.placement.actionOperationId };
}

/** Verify reads the current canonical capture after its caller's Source-read admission. */
export async function hasCurrentDeploymentDomainCaptureInTx(tx: Tx,
    input: DomainCaptureInput,
): Promise<boolean> {
    return await readCurrentCaptureInTx(tx, input) !== null;
}

/** Cheap continuation of the exact admitted Domain job, without new Source or Machine admission. */
export async function readAcceptedDeploymentDomainInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    input: Readonly<{ environmentId: string; domainId: string; expectedDomainRevision: number;
        actionOperationId: string; capture: DeploymentDomainPlacementV1 }>,
): Promise<DeploymentDomainJobAdmission | null> {
    if (!isDomainContinuationBinding(binding)) return null;
    const job = await readActiveJobCaptureInTx(tx, input);
    if (!job) return null;
    return matchesAcceptedDeploymentDomainCapture(binding, job.capture) ? job : null;
}

/** Admit only the retained provider route on its captured workload installation. */
export async function hasCurrentTemporaryDeploymentDomainInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    routing: Extract<DeploymentChildRoutingV1, { kind: 'domainTemporary' }>,
): Promise<boolean> {
    if (!isDomainContinuationBinding(binding)) return false;
    const row = await tx.deploymentDomain.findFirst({
        where: { id: routing.input.domainId, environmentId: routing.input.environmentId, revision: routing.expectedDomainRevision, deletedAt: null },
        select: { state: true, capturedPlacements: true },
    });
    const provider = row && readProviderCapture(row);
    if (!provider?.placement.workload || !isDeepStrictEqual(provider.placement, routing.providerPlacement)) return false;
    if (routing.actionId === 'deployments.domains.verify') {
        const native = binding.deploymentNativeAdmission;
        return row?.state !== 'removing' && isDeploymentDomainNativeAdmissionV1(native) && native.actionId === routing.actionId
            && native.environmentId === routing.input.environmentId && native.domainId === routing.input.domainId;
    }
    return row?.state === (routing.actionId === 'deployments.domains.add' ? 'pending' : 'removing')
        && matchesAcceptedDeploymentProviderDomainCapture(binding, provider);
}

/** A transition continues its admitted job: the native capture it observes, or the provider custody it settles. */
export async function isAcceptedDeploymentDomainTransitionInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    input: DeploymentDomainTransitionInputV1,
): Promise<boolean> {
    const observed = input.providerObservation;
    if (!observed) {
        const capture = input.observations[0]?.capture;
        return capture !== undefined && await readAcceptedDeploymentDomainInTx(tx, binding, { environmentId: input.environmentId,
            domainId: input.domainId, expectedDomainRevision: input.expectedDomainRevision,
            actionOperationId: capture.placement.actionOperationId, capture }) !== null;
    }
    if (!isDomainContinuationBinding(binding)) return false;
    const row = await tx.deploymentDomain.findFirst({
        where: { id: input.domainId, environmentId: input.environmentId, revision: input.expectedDomainRevision, deletedAt: null },
        select: { state: true, capturedPlacements: true },
    });
    const provider = row && readProviderCapture(row);
    return provider !== null && (row?.state === 'pending' || row?.state === 'removing')
        && isDeepStrictEqual(provider.placement, observed.placement) && matchesAcceptedDeploymentProviderDomainCapture(binding, provider);
}

function isDomainContinuationBinding(binding: ExternalActionExecutionAuthorizationBindingV1) {
    return binding.target.kind === 'machine' && binding.target.machineId === binding.machineId && Boolean(binding.requestEnvelopeDigest);
}

/** Every provider custody writer stamps the admitting request, its envelope and its controller installation. */
function matchesAcceptedDeploymentProviderDomainCapture(binding: ExternalActionExecutionAuthorizationBindingV1,
    provider: NonNullable<ReturnType<typeof readProviderCapture>>,
) {
    return provider.placement.serverId === binding.serverIdentityId && provider.placement.accountId === binding.accountId
        && provider.placement.requestId === binding.requestId && provider.requestEnvelopeDigest === binding.requestEnvelopeDigest
        && provider.placement.controller.machineId === binding.machineId
        && provider.placement.controller.installationId === binding.installationId;
}

function matchesAcceptedDeploymentDomainCapture(binding: ExternalActionExecutionAuthorizationBindingV1, capture: Captures[number]) {
    const execution = capture.execution;
    return execution !== undefined && capture.placement.requestId === binding.requestId
        && capture.placement.serverId === binding.serverIdentityId && capture.placement.accountId === binding.accountId
        && execution.controller.machineId === binding.machineId && execution.controller.installationId === binding.installationId
        && execution.requestEnvelopeDigest === binding.requestEnvelopeDigest
        && (execution.actionId === binding.actionId
            || isDeploymentDomainChildActionIdV1(execution.actionId)
                && deploymentChildEffectActionIdForRootV1(binding.actionId, binding.deploymentPreparationAdmission, execution.actionId)
                    === execution.actionId);
}

/** The admitted teardown controller reopens only operands held by its still-removing Domain captures. */
export async function readAcceptedDeploymentTeardownDomainContentInTx(tx: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, artifactId: string,
) {
    if (binding.actionId !== 'deployments.teardown' || !binding.environmentId || binding.target.kind !== 'machine'
        || binding.target.machineId !== binding.machineId || !binding.requestEnvelopeDigest) return null;
    const domains = await readDeploymentDomainContentRowsInTx(tx, { environmentId: binding.environmentId,
        artifactId, referenceFields: domainContentReferenceFields });
    for (const domain of domains) {
        if (domain.state !== 'removing') continue;
        const provider = readProviderCapture(domain);
        if (provider && provider.placement.environmentId === binding.environmentId
            && matchesAcceptedDeploymentProviderDomainCapture(binding, provider)) {
            const content = domainContentReferenceFields.map(field => provider[field])
                .find(reference => reference.contentArtifactId === artifactId);
            if (content) return content;
        }
        for (const capture of readCaptures(domain) ?? []) {
            if (capture.placement.environmentId !== binding.environmentId || !matchesAcceptedDeploymentDomainCapture(binding, capture)) continue;
            const content = domainContentReferenceFields.map(field => capture[field])
                .find(reference => reference?.contentArtifactId === artifactId);
            if (content) return content;
        }
    }
    return null;
}

/** The authenticated installed receiver acquires secrets only for its captured, still-active desired Domain job. */
export async function readAcceptedDeploymentDomainSecretDestinationInTx(tx: Tx,
    input: Readonly<{ environmentId: string; domainId: string; expectedDomainRevision: number; actionOperationId: string;
        capture: DeploymentDomainPlacementV1; machineId: string; installationId: string; installationPublicKey: Uint8Array }>,
    admittedJob?: DeploymentDomainJobAdmission,
): Promise<ProjectSourceOwnerV1 | null> {
    const job = admittedJob ?? await readActiveJobCaptureInTx(tx, input);
    if (!job) return null;
    const { capture } = job;
    if (!capture.desired || capture.placement.machineId !== input.machineId || capture.placement.installationId !== input.installationId
        || capture.installationPublicKey !== encodeBase64(input.installationPublicKey, 'base64url')) return null;
    const environment = await tx.deploymentEnvironment.findUnique({ where: { id: input.environmentId }, select: { projectSourceId: true } });
    return environment ? (await readProjectSourceCustodyInTx(tx, environment.projectSourceId))?.owner ?? null : null;
}

export function projectDeploymentDomainHeader(
    row: DeploymentDomainRow,
    precomputed?: Readonly<{ captures: Captures | null }>,
): DeploymentDomainHeaderV1 {
    const hasContent = hasDeploymentArtifactContentV1(row);
    const rawCaptures = !hasContent ? null : precomputed !== undefined ? precomputed.captures : readCaptures(row);
    const provider = hasContent && rawCaptures === null ? readProviderCapture(row) : null;
    const captures = rawCaptures ?? [];
    const desired = row.deletedAt ? [] : captures.filter(capture => capture.desired);
    const replicas = desired.length > 0 && desired.every(capture => capture.routedReplicas !== undefined)
        ? [...new Map(desired.flatMap(capture => capture.routedReplicas!.map(({ containerName }) => {
            const replica = { machineId: capture.placement.machineId, installationId: capture.placement.installationId, containerName };
            return [JSON.stringify([replica.machineId, replica.installationId, containerName]), replica] as const;
        }))).values()] : undefined;
    const first = captures[0];
    const operationAddress = first?.execution && captures.every(capture =>
        capture.execution?.controller.machineId === first.execution!.controller.machineId
        && capture.placement.serverId === first.placement.serverId
        && capture.placement.actionOperationId === first.placement.actionOperationId)
        ? { serverId: first.placement.serverId, machineId: first.execution.controller.machineId,
            operationId: first.placement.actionOperationId } : undefined;
    const dnsHealth = (captures.find(capture => capture.desired && capture.dnsHealth && capture.dnsHealth.status !== 'up')
        ?? captures.find(capture => capture.desired && capture.dnsHealth))?.dnsHealth;
    return {
        v: 1, id: row.id, environmentId: row.environmentId, targetLinkId: row.targetLinkId,
        revision: row.revision, state: row.state as DeploymentDomainHeaderV1['state'], ...deploymentContentReference(row),
        createdByAccountId: row.createdByAccountId,
        placements: captures.map(publicCapture),
        ...(replicas ? { routedReplicas: { source: 'recordedTopology' as const, count: replicas.length, replicas } } : {}),
        ...(provider ? { provider: true as const, providerPlacement: provider.placement,
            operationAddress: { serverId: provider.placement.serverId, machineId: provider.placement.controller.machineId,
                operationId: provider.placement.actionOperationId } } : {}),
        ...(operationAddress ? { operationAddress } : {}),
        ...(dnsHealth !== undefined ? { dnsHealth } : {}),
        networkExposure: captures.map(capture => {
            const observation: DeploymentDomainNetworkExposureV1 = row.deletedAt ? { kind: 'unavailable', reason: 'route_absent' }
                : capture.networkExposure ?? { kind: 'unavailable', reason: 'required_fact_unavailable' };
            return { machineId: capture.placement.machineId,
                installationId: capture.placement.installationId, nativeServer: capture.placement.nativeServer,
                listener: capture.listener, observation: observation.kind === 'unavailable'
                    ? projectDeploymentFailureRecoveryV1({ ...observation, requiredFact: observation.requiredFact ?? 'networkExposure' })
                    : observation };
        }),
        ...(row.observedAt ? { observedAtMs: row.observedAt.getTime() } : {}),
        createdAtMs: row.createdAt.getTime(), updatedAtMs: row.updatedAt.getTime(),
        ...(row.deletedAt ? { deletedAtMs: row.deletedAt.getTime() } : {}),
    };
}

function domainResult(row: DeploymentDomainRow, revision: number) {
    return { ok: true as const, environmentId: row.environmentId, revision, domain: projectDeploymentDomainHeader(row) };
}

/** Exact native destinations for the sole binding/grant writer, never inferred from a grant already issued. */
export async function readDeploymentDomainOperationalDestinationsInTx(tx: Tx,
    input: Readonly<{ environmentId: string; domainIds: readonly string[] }>,
) {
    const domains: { domainId: string; placements: { machineId: string; installationId: string; installationPublicKey: string }[] }[] = [];
    let complete = true;
    for (const ids of portableQueryChunks({ values: [...new Set(input.domainIds)], bindingsPerValue: 1, fixedBindings: 1 })) {
        const rows = await tx.deploymentDomain.findMany({
            where: { id: { in: [...ids] }, environmentId: input.environmentId, deletedAt: null },
            select: { id: true, capturedPlacements: true },
        });
        if (rows.length !== ids.length) complete = false;
        for (const row of rows) {
            const captures = readCaptures(row);
            if (!captures) complete = false;
            const desired = (captures ?? []).filter(capture => capture.desired);
            const destinations = [...new Map(desired.map(capture => [`${capture.placement.machineId}:${capture.placement.installationId}`, capture])).values()];
            domains.push({ domainId: row.id, placements: destinations.map(capture => ({
                machineId: capture.placement.machineId, installationId: capture.placement.installationId,
                installationPublicKey: capture.installationPublicKey,
            })) });
        }
    }
    return { status: complete ? 'complete' as const : 'incomplete' as const, domains };
}

/** Database-side exact Machine selection keeps retained edge custody visible without an Account inventory scan. */
export async function readDeploymentDomainEnvironmentIdsForMachineInTx(tx: Tx,
    input: Readonly<{ machineId: string; afterEnvironmentId?: string; limit: number }>,
): Promise<string[]> {
    const provider = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const needle = JSON.stringify([{ placement: { machineId: input.machineId } }]);
    let rows: { environmentId: string }[];
    if (provider === 'postgres') rows = await tx.$queryRawUnsafe(
        'SELECT DISTINCT "environmentId" FROM "DeploymentDomain" WHERE "deletedAt" IS NULL AND "capturedPlacements" @> $1::jsonb AND "environmentId" > $2 ORDER BY "environmentId" LIMIT $3',
        needle, input.afterEnvironmentId ?? '', input.limit);
    else if (provider === 'mysql') rows = await tx.$queryRawUnsafe(
        'SELECT DISTINCT `environmentId` FROM `DeploymentDomain` WHERE `deletedAt` IS NULL AND JSON_CONTAINS(`capturedPlacements`, CAST(? AS JSON)) AND `environmentId` > ? ORDER BY `environmentId` LIMIT ?',
        needle, input.afterEnvironmentId ?? '', input.limit);
    else rows = await tx.$queryRawUnsafe(
        'SELECT DISTINCT d."environmentId" FROM "DeploymentDomain" d, json_each(CASE WHEN json_type(d."capturedPlacements") = \'array\' THEN d."capturedPlacements" ELSE \'[]\' END) c WHERE d."deletedAt" IS NULL AND json_extract(c.value, \'$.placement.machineId\') = ? AND d."environmentId" > ? ORDER BY d."environmentId" LIMIT ?',
        input.machineId, input.afterEnvironmentId ?? '', input.limit);
    return rows.map(row => row.environmentId);
}

/** Current Source admission exposes references only; Artifact opening retains its own mode-aware owner. */
export async function readDeploymentDomainInTx(tx: Tx, actorAccountId: string, input: DeploymentDomainGetInputV1,
    authentication: DeploymentAuthentication = {},
    acceptedRead?: AcceptedDeploymentRead,
) {
    const loaded = await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication,
        acceptedRead?.environmentId === input.environmentId ? { environmentId: input.environmentId } : undefined);
    if (!loaded.ok) return loaded;
    const row = await tx.deploymentDomain.findFirst({
        where: { id: input.domainId, environmentId: loaded.row.id },
    });
    return row ? domainResult(row, loaded.row.revision) : deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.read', causeKind: 'not_found' });
}

/** The demanded Domain page uses the incumbent Artifact page boundary; cleanup uses the complete inventory below. */
export async function listDeploymentDomainsInTx(tx: Tx, actorAccountId: string, input: DeploymentDomainListInputV1,
    authentication: DeploymentAuthentication = {},
    admittedChild?: DeploymentChildAdmission,
    acceptedRead?: AcceptedDeploymentRead,
) {
    const member = admittedChild?.routing.kind === 'member' ? admittedChild : undefined;
    const row = member ? await tx.deploymentEnvironment.findUnique({ where: { id: input.environmentId }, select: { id: true, revision: true } }) : null;
    const loaded = member ? row ? { ok: true as const, row } : deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.list.environment', causeKind: 'not_found' })
        : await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication,
            acceptedRead?.environmentId === input.environmentId ? { environmentId: input.environmentId } : undefined);
    if (!loaded.ok) return loaded;
    const limit = Math.min(input.limit ?? ARTIFACT_LIST_PAGE_MAX_ITEMS_V1, ARTIFACT_LIST_PAGE_MAX_ITEMS_V1);
    const rows = await tx.deploymentDomain.findMany({ where: { environmentId: loaded.row.id, deletedAt: null,
        ...(input.cursor ? { id: { gt: input.cursor } } : {}) }, orderBy: { id: 'asc' }, take: limit + 1 });
    return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision,
        domains: rows.slice(0, limit).flatMap(row => {
            const projected = projectDeploymentListRow(DeploymentDomainHeaderV1Schema, () => projectDeploymentDomainHeader(row));
            return projected ? [projected] : [];
        }), nextCursor: rows.length > limit ? rows[limit - 1]!.id : null };
}

/** Admit desired Domain content once, capturing every native placement before any effect. */
export async function createDeploymentDomainInTx(tx: Tx, actorAccountId: string, input: DeploymentDomainAddAdmissionInputV1,
    authentication: DeploymentAuthentication = {},
    executionBinding?: ExternalActionExecutionAuthorizationBindingV1,
    admittedEffectActionId?: string,
) {
    if (!hasDeploymentArtifactContentV1(input)) return deploymentFailure('deployment_content_unavailable');
    await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const membership = input.membershipDeploymentId && executionBinding
        ? await readDeploymentMembershipAdmissionInTx(tx, executionBinding, input) : null;
    if (input.membershipDeploymentId && !membership) return deploymentFailure('deployment_access_denied');
    const loaded = membership ? await loadDeploymentEnvironmentCustodyInTx(tx, input)
        : await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    if (!loaded.ok) return loaded;
    if ('admission' in loaded && !loaded.admission.canManage || loaded.row.deletedAt) return deploymentFailure('deployment_access_denied');
    const owner = 'admission' in loaded ? loaded.admission.owner : loaded.owner;
    if (executionBinding && ((admittedEffectActionId ?? executionBinding.actionId) !== 'deployments.domains.add' || executionBinding.accountId !== actorAccountId
        || !membership && executionBinding.machineId !== loaded.row.controllerMachineId || executionBinding.requestId !== input.requestId
        || executionBinding.serverIdentityId !== input.serverId || !executionBinding.requestEnvelopeDigest)) return deploymentFailure('deployment_access_denied');
    const now = await readTransactionDatabaseTime(tx);
    const repeatKey = `deployments.domains.add:${actorAccountId}:${input.environmentId}:${input.requestKey}`;
    const digest = deploymentIntentDigest(input);
    const repeated = await fetchRepeatKey(tx, repeatKey, now);
    const previous = membership ? membership.domain : await tx.deploymentDomain.findUnique({ where: { id: input.domainId } });
    if (repeated) return repeated === digest && previous?.environmentId === loaded.row.id
        ? domainResult(previous, loaded.row.revision) : deploymentFailure('deployment_conflict');
    if (previous?.environmentId === loaded.row.id && !hasDeploymentArtifactContentV1(previous)) {
        return deploymentFailure('deployment_content_unavailable');
    }
    if (loaded.row.revision !== input.expectedRevision || loaded.row.runtimeTargetLinkId !== input.targetLinkId)
        return deploymentFailure('deployment_conflict');
    if (previous && previous.environmentId !== loaded.row.id) {
        const { reason, requiredFact, remedy } = deploymentDomainIdInUseV1;
        return { ok: false as const, errorCode: 'deployment_conflict' as const, error: remedy,
            effectAttempted: false as const,
            details: { environmentId: input.environmentId, domainId: input.domainId, reason, requiredFact } };
    }
    if (previous ? previous.deletedAt || previous.state === 'removing' || previous.revision !== input.expectedDomainRevision
        : input.expectedDomainRevision !== undefined) return deploymentFailure('deployment_conflict');
    const link = membership ? membership.link : await tx.deploymentTargetLink.findFirst({ where: { id: input.targetLinkId, environmentId: loaded.row.id,
        role: 'runtime', deletedAt: null, detachedAt: null }, include: { machines: true } });
    if (!link || link.revision !== input.expectedTargetLinkRevision) {
        return deploymentFailure('deployment_conflict');
    }
    if (!hasDeploymentArtifactContentV1(link) || !hasDeploymentArtifactContentV1(loaded.row)) {
        return deploymentFailure('deployment_content_unavailable');
    }
    if (input.provider === true) {
        const workload = input.temporaryOrigin;
        const previousProvider = previous && readProviderCapture(previous);
        if (membership || previous && (workload || !previousProvider || previousProvider.placement.workload || previous.targetLinkId !== link.id)
            || (workload ? link.sourceKind !== 'host' || link.targetKind !== 'ownServer'
                || !link.machines.some(member => member.state === 'active' && member.machineId === workload.machineId
                    && member.installationId === workload.installationId) : link.sourceKind !== 'plugin'))
            return deploymentFailure('deployment_conflict');
        let admittedController: Readonly<{ id: string; installationId: string; installationPublicKey: Uint8Array | null }> | null = null;
        if (workload) {
            const native = executionBinding?.deploymentNativeAdmission;
            if (executionBinding && (!isDeploymentDomainNativeAdmissionV1(native) || native.temporaryOriginMachineId !== workload.machineId))
                return deploymentFailure('deployment_access_denied');
            const admitted = await admitDeploymentMachinesInTx(tx, owner, [
                { ...workload, role: 'target' },
                ...(loaded.row.controllerMachineId ? [{
                    machineId: loaded.row.controllerMachineId,
                    role: 'controller' as const,
                    ...(executionBinding ? { installationId: executionBinding.installationId } : {}),
                }] : []),
            ]);
            if (!admitted.ok) return admitted;
            if (loaded.row.controllerMachineId) {
                const placement = admitted.placements.get(loaded.row.controllerMachineId);
                if (placement) {
                    admittedController = {
                        id: placement.machineId,
                        installationId: placement.installationId,
                        installationPublicKey: admitted.installationPublicKeys.get(loaded.row.controllerMachineId) ?? null,
                    };
                }
            }
        }
        if (!loaded.row.controllerMachineId) return deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.create.controller', causeKind: 'binding_missing' });
        const contentFailure = await admitDeploymentStoredContentInTx(tx, actorAccountId, owner, input, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1);
        if (contentFailure) return contentFailure;
        const controller = admittedController ?? await tx.machine.findFirst({ where: { id: loaded.row.controllerMachineId,
            revokedAt: null, replacedByMachineId: null }, select: { id: true, installationId: true, installationPublicKey: true } });
        if (!controller?.installationId || !controller.installationPublicKey
            || executionBinding && executionBinding.installationId !== controller.installationId) return deploymentMachineUnavailable(loaded.row.controllerMachineId, 'controller');
        const capturedPlacements = DeploymentDomainProviderCaptureV1Schema.parse({ kind: 'provider',
            placement: { serverId: input.serverId, accountId: actorAccountId, environmentId: input.environmentId,
                targetLinkId: link.id, domainId: input.domainId, controller: { machineId: controller.id,
                    installationId: controller.installationId }, actionOperationId: input.actionOperationId, requestId: input.requestId,
                ...(workload ? { workload } : {}) },
            installationPublicKey: encodeBase64(controller.installationPublicKey, 'base64url'), content: deploymentContentReference(input),
            environmentContent: deploymentContentReference(loaded.row), targetLinkContent: deploymentContentReference(link),
            ...(executionBinding?.requestEnvelopeDigest ? { requestEnvelopeDigest: executionBinding.requestEnvelopeDigest } : {}) });
        const row = previous ? await tx.deploymentDomain.update({ where: { id: previous.id }, data: {
            ...deploymentContentReference(input), capturedPlacements, state: 'pending', revision: { increment: 1 },
        } }) : await tx.deploymentDomain.create({ data: { id: input.domainId, environmentId: loaded.row.id,
            targetLinkId: link.id, state: 'pending', createdByAccountId: actorAccountId,
            ...deploymentContentReference(input), capturedPlacements } });
        await tx.deploymentEnvironment.update({ where: { id: loaded.row.id }, data: { revision: { increment: 1 } }, select: { id: true } });
        await saveRepeatKey(tx, repeatKey, digest, defaultRepeatKeyExpiresAt(now));
        await publishDeploymentDomainChangesInTx(tx, 'admission' in loaded ? loaded.admission : loaded, loaded.row.id, loaded.row.revision + 1,
            await readChangedDomainOriginCollectorAudiencesInTx(tx, loaded.row, previous?.state, row.state), undefined, link.activeDeploymentId);
        return domainResult(row, loaded.row.revision + 1);
    }
    if (link.sourceKind !== 'host' || link.targetKind !== 'ownServer') return deploymentFailure('deployment_conflict');
    if (input.telemetryMachineId && input.telemetryMachineId !== loaded.row.telemetryMachineId)
        return deploymentFailure('deployment_conflict');
    const collectorRead = input.telemetryMachineId
        ? await readDeploymentDomainCollectorPlacementWithMachineInTx(tx, input.telemetryMachineId) : null;
    const collector = collectorRead?.placement ?? null;
    const desiredMembers = input.telemetryMachineId
        ? collector ? [collector] : []
        : membership?.members ?? link.machines;
    if (input.telemetryMachineId && !desiredMembers.length) return deploymentFailure('deployment_conflict');
    if (input.placements.some(item => item.telemetryCollectorDeploymentId !== undefined && (
        item.listener !== 'privateOrigin' || item.machineId !== collector?.machineId
        || item.installationId !== collector.installationId || item.telemetryCollectorDeploymentId !== collector.deploymentId)
        || !desiredMembers.some(member => member.machineId === item.machineId && member.installationId === item.installationId)
        && item.machineId !== loaded.row.edgeMachineId)
        || desiredMembers.some(member => !input.placements.some(item => item.machineId === member.machineId && item.installationId === member.installationId))
        || loaded.row.edgeMachineId && !input.placements.some(item => item.machineId === loaded.row.edgeMachineId)) {
        return deploymentFailure('deployment_conflict');
    }
    const preloadedMachines = collectorRead
        ? new Map([[collectorRead.machine.id, collectorRead.machine]])
        : undefined;
    const placements = membership && !input.telemetryMachineId ? null : await admitDeploymentMachinesInTx(tx, owner,
        [...input.placements.map(item => ({ ...item, role: 'target' as const })),
            ...(input.telemetryMachineId ? [{ machineId: input.telemetryMachineId, role: 'telemetry' as const }] : [])],
        preloadedMachines);
    if (placements && !placements.ok) return placements;
    const contentFailure = membership ? null : await admitDeploymentStoredContentInTx(tx, actorAccountId, owner, input, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1);
    if (contentFailure) return contentFailure;
    const keys = new Map<string, string>();
    if (placements) {
        for (const item of input.placements) {
            const publicKey = placements.installationPublicKeys.get(item.machineId);
            if (publicKey) keys.set(item.machineId, encodeBase64(publicKey, 'base64url'));
        }
    } else {
        for (const ids of portableQueryChunks({ values: [...new Set(input.placements.map(item => item.machineId))], bindingsPerValue: 1 })) {
            const machines = await tx.machine.findMany({ where: { id: { in: [...ids] }, revokedAt: null, replacedByMachineId: null },
                select: { id: true, installationId: true, installationPublicKey: true } });
            for (const machine of machines) if (machine.installationPublicKey && input.placements.some(item =>
                item.machineId === machine.id && item.installationId === machine.installationId)) {
                keys.set(machine.id, encodeBase64(machine.installationPublicKey, 'base64url'));
            }
        }
    }
    if (input.placements.some(item => !keys.has(item.machineId))) return deploymentFailure('deployment_access_denied');
    const oldCaptures = previous ? readCaptures(previous) : [];
    // Legacy unknown custody cannot be overwritten into a false complete list.
    if (!oldCaptures) return deploymentFailure('deployment_conflict');
    const desired: Captures = input.placements.map(item => ({ placement: { serverId: input.serverId, accountId: actorAccountId,
        environmentId: input.environmentId, targetLinkId: input.targetLinkId, domainId: input.domainId,
        machineId: item.machineId, installationId: item.installationId, nativeServer: item.nativeServer,
        actionOperationId: input.actionOperationId, requestId: input.requestId }, listener: item.listener,
        content: deploymentContentReference(input), desired: true, installationPublicKey: keys.get(item.machineId)!,
        dockerEngineId: item.dockerEngineId, environmentContent: deploymentContentReference(loaded.row),
        ...(input.telemetryMachineId && item.telemetryCollectorDeploymentId ? { telemetryCollector: {
            machineId: input.telemetryMachineId, deploymentId: item.telemetryCollectorDeploymentId } } : {}),
        targetLinkContent: deploymentContentReference(link) }));
    const execution: Captures[number]['execution'] = executionBinding ? {
        controller: { machineId: executionBinding.machineId, installationId: executionBinding.installationId },
        requestEnvelopeDigest: executionBinding.requestEnvelopeDigest!, actionId: 'deployments.domains.add',
    } : undefined;
    if (execution) desired.forEach(item => {
        item.execution = !membership && item.listener === 'privateOrigin'
            ? { ...execution, prepareEnvironmentContent: true }
            : execution;
    });
    const sameResource = (left: Captures[number], right: Captures[number]) => left.placement.machineId === right.placement.machineId
        && left.placement.installationId === right.placement.installationId && left.placement.nativeServer === right.placement.nativeServer
        && left.listener === right.listener && left.dockerEngineId === right.dockerEngineId
        && isDeepStrictEqual(left.content, right.content)
        && isDeepStrictEqual(left.environmentContent, right.environmentContent)
        && isDeepStrictEqual(left.targetLinkContent, right.targetLinkContent);
    const retained: Captures = oldCaptures.filter(old => !desired.some(item => sameResource(old, item))).map(old => ({ ...old, desired: false,
        ...(execution ? { execution } : {}),
        placement: { ...old.placement, accountId: actorAccountId, actionOperationId: input.actionOperationId, requestId: input.requestId } }));
    if (!membership && previous?.state === 'active' && retained.length === 0 && desired.length === oldCaptures.length
        && desired.every(item => oldCaptures.some(old => sameResource(item, old)
            && isDeepStrictEqual(item.telemetryCollector, old.telemetryCollector)))) {
        await saveRepeatKey(tx, repeatKey, digest, defaultRepeatKeyExpiresAt(now));
        return domainResult(previous, loaded.row.revision);
    }
    const capturedPlacements = [...retained, ...desired];
    const row = previous ? await tx.deploymentDomain.update({ where: { id: previous.id }, data: {
        targetLinkId: input.targetLinkId, ...deploymentContentReference(input), state: 'pending', capturedPlacements, revision: { increment: 1 },
    } }) : await tx.deploymentDomain.create({ data: { id: input.domainId, environmentId: loaded.row.id,
        targetLinkId: input.targetLinkId, state: 'pending', createdByAccountId: actorAccountId,
        ...deploymentContentReference(input), capturedPlacements } });
    await tx.deploymentEnvironment.update({ where: { id: loaded.row.id }, data: { revision: { increment: 1 } }, select: { id: true } });
    await saveRepeatKey(tx, repeatKey, digest, defaultRepeatKeyExpiresAt(now));
    await publishDeploymentDomainChangesInTx(tx, 'admission' in loaded ? loaded.admission : loaded, loaded.row.id, loaded.row.revision + 1,
        await readChangedDomainOriginCollectorAudiencesInTx(tx, loaded.row, previous?.state, row.state), undefined, link.activeDeploymentId);
    return domainResult(row, loaded.row.revision + 1);
}

/** Removal admission fills missing read operands while retaining historical captured content. */
async function captureDeploymentDomainRemovalContentInTx(tx: Tx, loaded: AdmittedDeploymentEnvironment,
    jobs: readonly Readonly<{ row: DeploymentDomainRow; captures: Captures }>[],
) {
    const targetLinkIds = [...new Set(jobs.flatMap(job => job.captures
        .filter(capture => !capture.targetLinkContent).map(capture => capture.placement.targetLinkId)))];
    const targetContents = new Map<string, NonNullable<Captures[number]['targetLinkContent']>>();
    for (const ids of portableQueryChunks({ values: targetLinkIds, bindingsPerValue: 1, fixedBindings: 1 })) {
        const links = await tx.deploymentTargetLink.findMany({ where: { environmentId: loaded.row.id, id: { in: [...ids] } } });
        for (const link of links.filter(hasDeploymentArtifactContentV1)) {
            targetContents.set(link.id, deploymentContentReference(link));
        }
    }
    const environmentContent = hasDeploymentArtifactContentV1(loaded.row) ? deploymentContentReference(loaded.row) : undefined;
    if (targetLinkIds.some(id => !targetContents.has(id))
        || !environmentContent && jobs.some(job => job.captures.some(capture => !capture.environmentContent))) return null;
    return jobs.map(job => ({ ...job, captures: job.captures.map(capture => ({ ...capture,
        environmentContent: capture.environmentContent ?? environmentContent,
        targetLinkContent: capture.targetLinkContent ?? targetContents.get(capture.placement.targetLinkId)!,
    })) }));
}

function buildRemovingDomainCapturedPlacements(captures: Captures,
    input: Readonly<{ actorAccountId: string; actionOperationId: string; requestId: string; retireSharedTunnel: boolean;
        binding?: ExternalActionExecutionAuthorizationBindingV1 }>,
) {
    const binding = input.binding;
    return captures.map(capture => ({ ...publicCapture(capture), retireSharedTunnel: input.retireSharedTunnel,
        installationPublicKey: capture.installationPublicKey,
        ...(binding ? { execution: { controller: { machineId: binding.machineId, installationId: binding.installationId },
            requestEnvelopeDigest: binding.requestEnvelopeDigest!, actionId: 'deployments.domains.remove' as const } } : {}),
        desired: false, placement: { ...capture.placement, accountId: input.actorAccountId,
            actionOperationId: input.actionOperationId, requestId: input.requestId } }));
}

/** Both removal entry points retain the same captures and installation custody. */
async function markDeploymentDomainRemovingInTx(tx: Tx, row: DeploymentDomainRow, captures: Captures,
    input: Readonly<{ actorAccountId: string; actionOperationId: string; requestId: string; retireSharedTunnel: boolean;
        binding?: ExternalActionExecutionAuthorizationBindingV1 }>,
) {
    return tx.deploymentDomain.update({ where: { id: row.id }, data: { state: 'removing', revision: { increment: 1 },
        capturedPlacements: buildRemovingDomainCapturedPlacements(captures, input) } });
}

async function batchMarkDeploymentDomainsRemovingInTx(
    tx: Tx,
    updates: readonly Readonly<{ id: string; capturedPlacements: unknown }>[],
): Promise<void> {
    if (updates.length === 0) return;
    if (updates.length === 1) {
        const [only] = updates;
        await tx.deploymentDomain.update({
            where: { id: only!.id },
            data: { state: 'removing', revision: { increment: 1 }, capturedPlacements: only!.capturedPlacements as never },
        });
        return;
    }
    const { sql, raw, join } = getActivePrismaRuntime();
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const quote = dialect === 'mysql' ? '`' : '"';
    const identifier = (name: string) => raw(`${quote}${name}${quote}`);
    const now = new Date();
    const jsonValue = (payload: unknown) => {
        const serialized = JSON.stringify(payload);
        if (dialect === 'postgres') return sql`CAST(${serialized} AS jsonb)`;
        if (dialect === 'mysql') return sql`CAST(${serialized} AS JSON)`;
        return sql`${serialized}`;
    };
    for (const chunk of portableQueryChunks({ values: updates, bindingsPerValue: 3, fixedBindings: 2 })) {
        const cases = join(chunk.map(update => sql`WHEN ${update.id} THEN ${jsonValue(update.capturedPlacements)}`), ' ');
        const ids = join(chunk.map(update => sql`${update.id}`));
        const updated = await tx.$executeRaw(sql`
            UPDATE ${identifier('DeploymentDomain')}
            SET ${identifier('state')} = ${'removing'},
                ${identifier('revision')} = ${identifier('revision')} + 1,
                ${identifier('capturedPlacements')} = CASE ${identifier('id')} ${cases} END,
                ${identifier('updatedAt')} = ${now}
            WHERE ${identifier('id')} IN (${ids})
        `);
        if (updated !== chunk.length) throw new Error('Locked deployment domain changed during teardown');
    }
}

/** Teardown's one admission captures the Domains selected by its canonical removal scope. */
export async function prepareDeploymentTeardownDomainsInTx(tx: Tx, actorAccountId: string,
    actionOperationId: string, loaded: AdmittedDeploymentEnvironment,
    binding?: ExternalActionExecutionAuthorizationBindingV1,
    scope: Readonly<{ targetLinkId?: string }> = {},
) {
    const rows = await tx.deploymentDomain.findMany({ where: { environmentId: loaded.row.id, deletedAt: null,
        ...scope }, orderBy: { id: 'asc' } });
    if (rows.length === 0) return { ok: true as const, collectorAudiences: undefined };
    if (!binding?.requestEnvelopeDigest) return deploymentFailure('unsupported_action');
    if (!loaded.admission.canManage) return deploymentFailure('deployment_access_denied');
    const captured = rows.map(row => ({ row, captures: readCaptures(row), provider: readProviderCapture(row) }));
    if (captured.some(job => !job.captures && !job.provider)) return deploymentFailure('deployment_conflict');
    const jobs = await captureDeploymentDomainRemovalContentInTx(tx, loaded,
        captured.flatMap(job => job.captures ? [{ row: job.row, captures: job.captures }] : []));
    if (!jobs) return deploymentFailure('deployment_content_unavailable');
    const updates: Array<{ id: string; capturedPlacements: unknown }> = [];
    const providers = captured.flatMap(job => job.provider ? [{ row: job.row, capture: job.provider }] : []);
    if (providers.length) {
        // Home already admitted this controller. Capture its key once for the retained Domain job.
        const controller = await tx.machine.findUnique({ where: { id: binding.machineId },
            select: { installationId: true, installationPublicKey: true } });
        if (!controller?.installationPublicKey || controller.installationId !== binding.installationId)
            return deploymentMachineUnavailable(binding.machineId, 'controller');
        const controllerPublicKey = encodeBase64(controller.installationPublicKey, 'base64url');
        for (const job of providers) updates.push({
            id: job.row.id,
            capturedPlacements: { ...job.capture,
                installationPublicKey: controllerPublicKey,
                requestEnvelopeDigest: binding.requestEnvelopeDigest, placement: { ...job.capture.placement,
                    accountId: actorAccountId, controller: { machineId: binding.machineId, installationId: binding.installationId },
                    actionOperationId, requestId: binding.requestId } },
        });
    }
    let lastTunnel: (typeof captured)[number] | undefined;
    for (let index = captured.length - 1; index >= 0; index -= 1) {
        const candidate = captured[index];
        if (candidate.captures && usesSharedTunnel(candidate.captures)) {
            lastTunnel = candidate;
            break;
        }
    }
    const retainedTunnel = lastTunnel !== undefined && scope.targetLinkId !== undefined
        && await hasRetainedTunnelDomain(tx, loaded.row.id, { targetLinkId: scope.targetLinkId });
    for (const job of jobs) {
        updates.push({
            id: job.row.id,
            capturedPlacements: buildRemovingDomainCapturedPlacements(job.captures, { actorAccountId, actionOperationId,
                requestId: binding.requestId, retireSharedTunnel: !retainedTunnel && job.row.id === lastTunnel?.row.id, binding }),
        });
    }
    await batchMarkDeploymentDomainsRemovingInTx(tx, updates);
    const previousOrigin = rows.find(row => row.state === DEPLOYMENT_TELEMETRY_ORIGIN_DOMAIN_STATE);
    return { ok: true as const, collectorAudiences: await readChangedDomainOriginCollectorAudiencesInTx(
        tx, loaded.row, previousOrigin?.state, 'removing') };
}

/** Mark exact retained placements removing before the daemon effects; nothing is tombstoned by intent alone. */
export async function removeDeploymentDomainInTx(tx: Tx, actorAccountId: string, input: DeploymentDomainRemoveAdmissionInputV1,
    authentication: DeploymentAuthentication = {},
    executionBinding?: ExternalActionExecutionAuthorizationBindingV1,
) {
    await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const loaded = await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    if (!loaded.ok) return loaded;
    if (!loaded.admission.canManage || loaded.row.deletedAt) return deploymentFailure('deployment_access_denied');
    if (executionBinding && (executionBinding.actionId !== 'deployments.domains.remove' || executionBinding.accountId !== actorAccountId
        || executionBinding.machineId !== loaded.row.controllerMachineId || executionBinding.requestId !== input.requestId
        || executionBinding.serverIdentityId !== input.serverId || !executionBinding.requestEnvelopeDigest)) return deploymentFailure('deployment_access_denied');
    const row = await tx.deploymentDomain.findFirst({
        where: { id: input.domainId, environmentId: loaded.row.id },
        include: { targetLink: { select: { activeDeploymentId: true } } },
    });
    if (!row) return deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.remove.load', causeKind: 'not_found' });
    const now = await readTransactionDatabaseTime(tx);
    const repeatKey = `deployments.domains.remove:${actorAccountId}:${input.environmentId}:${input.requestKey}`;
    const digest = deploymentIntentDigest(input);
    const repeated = await fetchRepeatKey(tx, repeatKey, now);
    if (repeated) return repeated === digest ? domainResult(row, loaded.row.revision) : deploymentFailure('deployment_conflict');
    const provider = readProviderCapture(row);
    if (provider) {
        if (row.deletedAt || row.revision !== input.expectedDomainRevision || loaded.row.revision !== input.expectedRevision)
            return deploymentFailure('deployment_conflict');
        if (!loaded.row.controllerMachineId) return deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.remove.controller', causeKind: 'binding_missing' });
        const controller = await tx.machine.findFirst({ where: { id: loaded.row.controllerMachineId,
            revokedAt: null, replacedByMachineId: null }, select: { id: true, installationId: true, installationPublicKey: true } });
        if (!controller?.installationId || !controller.installationPublicKey
            || executionBinding && executionBinding.installationId !== controller.installationId) return deploymentMachineUnavailable(loaded.row.controllerMachineId, 'controller');
        const changed = await tx.deploymentDomain.update({ where: { id: row.id }, data: { state: 'removing', revision: { increment: 1 },
            capturedPlacements: { ...provider, installationPublicKey: encodeBase64(controller.installationPublicKey, 'base64url'),
                placement: { ...provider.placement, accountId: actorAccountId, controller: {
                    machineId: controller.id, installationId: controller.installationId },
                    actionOperationId: input.actionOperationId, requestId: input.requestId },
                ...(executionBinding?.requestEnvelopeDigest ? { requestEnvelopeDigest: executionBinding.requestEnvelopeDigest } : {}) } } });
        await tx.deploymentEnvironment.update({ where: { id: loaded.row.id }, data: { revision: { increment: 1 } }, select: { id: true } });
        await saveRepeatKey(tx, repeatKey, digest, defaultRepeatKeyExpiresAt(now));
        await publishDeploymentDomainChangesInTx(tx, loaded.admission, loaded.row.id, loaded.row.revision + 1,
            await readChangedDomainOriginCollectorAudiencesInTx(tx, loaded.row, row.state, changed.state), undefined,
            row.targetLinkId === loaded.row.runtimeTargetLinkId ? row.targetLink.activeDeploymentId : undefined);
        return domainResult(changed, loaded.row.revision + 1);
    }
    const captures = readCaptures(row);
    if (!captures || row.deletedAt || row.revision !== input.expectedDomainRevision || loaded.row.revision !== input.expectedRevision) {
        return deploymentFailure('deployment_conflict');
    }
    const jobs = await captureDeploymentDomainRemovalContentInTx(tx, loaded, [{ row, captures }]);
    if (!jobs) return deploymentFailure('deployment_content_unavailable');
    // Plan 21 selects one shared tunnel per Environment. Retained and removing
    // Domains still consume it while they hold a Tunnel placement.
    const retireSharedTunnel = usesSharedTunnel(captures)
        && !await hasRetainedTunnelDomain(tx, loaded.row.id, { id: row.id });
    const changed = await markDeploymentDomainRemovingInTx(tx, row, jobs[0]!.captures, { actorAccountId,
        actionOperationId: input.actionOperationId, requestId: input.requestId, retireSharedTunnel, binding: executionBinding });
    await tx.deploymentEnvironment.update({ where: { id: loaded.row.id }, data: { revision: { increment: 1 } }, select: { id: true } });
    await saveRepeatKey(tx, repeatKey, digest, defaultRepeatKeyExpiresAt(now));
    await publishDeploymentDomainChangesInTx(tx, loaded.admission, loaded.row.id, loaded.row.revision + 1,
        await readChangedDomainOriginCollectorAudiencesInTx(tx, loaded.row, row.state, changed.state), undefined,
        row.targetLinkId === loaded.row.runtimeTargetLinkId ? row.targetLink.activeDeploymentId : undefined);
    return domainResult(changed, loaded.row.revision + 1);
}

/** Both private heads must advance together or roll back. */
export class DeploymentDomainPreparationError extends Error {
    constructor(readonly failure: Exclude<Awaited<ReturnType<typeof updateDeploymentStoredContentInTx>>, { ok: true }>) {
        super(failure.error);
    }
}

/** Commit private vendor provenance and refresh desired operands before the controller dispatches native work. */
export async function prepareDeploymentDomainContentInTx(tx: Tx, actorAccountId: string,
    input: DeploymentDomainPreparedContentInputV1, binding?: ExternalActionExecutionAuthorizationBindingV1,
) {
    const actionId = binding && deploymentChildEffectActionIdForRootV1(binding.actionId, binding.deploymentPreparationAdmission,
        'deployments.domains.add');
    if (!binding || actionId === undefined || !isDeploymentDomainAddActionIdV1(actionId) || binding.accountId !== actorAccountId
        || binding.serverIdentityId !== input.serverId) return deploymentFailure('deployment_access_denied');
    await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const domainRow = isDomainContinuationBinding(binding) ? await tx.deploymentDomain.findFirst({
        where: { id: input.domainId, environmentId: input.environmentId, revision: input.expectedDomainRevision, deletedAt: null },
        include: { environment: { include: { projectSource: true } } },
    }) : null;
    const captures = domainRow ? readCaptures(domainRow) : null;
    const capture = captures?.find(item => isDeepStrictEqual(publicCapture(item), input.capture));
    const execution = capture?.execution;
    if (!domainRow || !captures || !capture || !execution || domainRow.state !== 'pending' || !capture.desired
        || capture.placement.actionOperationId !== input.actionOperationId
        || !matchesAcceptedDeploymentDomainCapture(binding, capture)
        || !isDeepStrictEqual(deploymentContentReference(domainRow), input.capture.content)) {
        return deploymentFailure('deployment_conflict');
    }
    const job = { row: domainRow, capture, captures, execution };
    const environment = domainRow.environment;
    const parsedSource = sourceFromRow(environment.projectSource);
    const custody = parsedSource.success ? { source: parsedSource.data, owner: sourceOwner(parsedSource.data) } : null;
    if (!custody) return deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.content.prepare', causeKind: 'binding_missing' });
    // This is the manager's authority captured at Domain admission. Deploy-only
    // membership reconciliation cannot update the Environment Artifact.
    const environmentReference = deploymentContentReference(environment);
    if (input.environmentContentUpdate) {
        if (!job.execution.prepareEnvironmentContent) return deploymentFailure('deployment_access_denied');
        if (!isDeepStrictEqual(job.capture.environmentContent, environmentReference)) return deploymentFailure('deployment_conflict');
    }
    const accountIds = await resolveProjectSourceAudienceInTx(tx, [custody.source]);
    const updated = await updateDeploymentStoredContentInTx(tx, actorAccountId, custody,
        input.capture.content, input.contentUpdate, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1, [], accountIds);
    if (!updated.ok) return updated;
    let revision = environment.revision;
    let refreshedEnvironmentReference: NonNullable<Captures[number]['environmentContent']> | undefined;
    if (input.environmentContentUpdate) {
        const shared = await updateDeploymentStoredContentInTx(tx, actorAccountId, custody,
            environmentReference, input.environmentContentUpdate, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, [], accountIds);
        if (!shared.ok) throw new DeploymentDomainPreparationError(shared);
        const related = await tx.deploymentEnvironment.update({ where: { id: environment.id },
            data: { ...shared.reference, revision: { increment: 1 } } });
        revision = related.revision;
        refreshedEnvironmentReference = shared.reference;
    }
    const changed = await tx.deploymentDomain.update({ where: { id: job.row.id }, data: {
        ...updated.reference, capturedPlacements: job.captures.map(capture => capture.desired
            && isDeepStrictEqual(capture.content, input.capture.content) ? { ...capture, content: updated.reference,
                ...(refreshedEnvironmentReference && isDeepStrictEqual(capture.environmentContent, environmentReference)
                    ? { environmentContent: refreshedEnvironmentReference } : {}) } : capture),
    } });
    await publishDeploymentChangesInTx(tx, custody, environment.id, revision, undefined, false, accountIds);
    return domainResult(changed, revision);
}

/** Captured installations settle semantic facts; requester departure and current placement edits cannot erase custody. */
export async function transitionDeploymentDomainInTx(tx: Tx, input: DeploymentDomainTransitionInputV1) {
    await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    if (await readCurrentServerIdentityId(process.env, tx) !== input.serverId) return deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.transition.server', causeKind: 'server_mismatch' });
    const row = await tx.deploymentDomain.findFirst({
        where: { id: input.domainId, environmentId: input.environmentId },
        include: {
            environment: { include: { projectSource: true } },
            targetLink: { select: { activeDeploymentId: true } },
        },
    });
    if (!row) return deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.transition.load', causeKind: 'not_found' });
    const environment = row.environment;
    const parsedSource = sourceFromRow(environment.projectSource);
    const custody = parsedSource.success ? { source: parsedSource.data, owner: sourceOwner(parsedSource.data) } : null;
    const provider = readProviderCapture(row);
    if (provider) {
        const observation = input.providerObservation;
        if (!observation || input.observations.length || row.deletedAt || row.revision !== input.expectedDomainRevision)
            return deploymentFailure('deployment_conflict');
        const { proof, ...body } = observation;
        if (!isDeepStrictEqual(body.placement, provider.placement) || !verifyMachineInstallationProof({
            payload: deploymentDomainProviderObservationProofPayloadV1({ expectedDomainRevision: input.expectedDomainRevision, observation: body }),
            proof, publicKey: provider.installationPublicKey })) return deploymentFailure('deployment_access_denied');
        const removed = body.state === 'removed';
        if (removed !== (row.state === 'removing')) return deploymentFailure('deployment_conflict');
        const { analyticsOrigin: legacyOrigin, publicHttpsVerified: previousVerification, ...retainedProvider } = provider;
        const publicHttpsVerified = body.state === 'active' && observedPublicHttps(body);
        const originChanged = publicHttpsVerified !== (previousVerification === true);
        if (!hasDeploymentArtifactContentV1(row)) return deploymentFailure('deployment_content_unavailable');
        let reference = deploymentContentReference(row);
        if (!custody) return deploymentFailure('deployment_unavailable', { phase: 'deployment.domain.transition.source_custody', causeKind: 'binding_missing' });
        const accountIds = body.contentUpdate ? await resolveProjectSourceAudienceInTx(tx, [custody.source]) : undefined;
        const collectorAudiences = await readChangedDomainOriginCollectorAudiencesInTx(
            tx, environment, row.state, body.state, body.contentUpdate !== undefined || originChanged);
        if (body.contentUpdate) {
            const updated = await updateDeploymentStoredContentInTx(tx, provider.placement.accountId, custody,
                reference, body.contentUpdate, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1,
                collectorAudiences ? [...collectorAudiences.values()].flat() : [], accountIds);
            if (!updated.ok) return updated;
            reference = updated.reference;
        }
        if (!removed && row.state === body.state && !body.contentUpdate && !originChanged && legacyOrigin === undefined) return domainResult(row, environment.revision);
        const now = await readTransactionDatabaseTime(tx);
        const changed = await tx.deploymentDomain.update({ where: { id: row.id }, data: {
            state: removed ? 'removing' : body.state, ...(removed ? { deletedAt: now } : {}), observedAt: now,
            ...reference, capturedPlacements: { ...retainedProvider, content: reference,
                ...(publicHttpsVerified ? { publicHttpsVerified: true } : {}) }, revision: { increment: 1 } } });
        await publishDeploymentDomainChangesInTx(tx, custody, environment.id, environment.revision, collectorAudiences, accountIds,
            row.targetLinkId === environment.runtimeTargetLinkId ? row.targetLink.activeDeploymentId : undefined);
        return domainResult(changed, environment.revision);
    }
    if (input.providerObservation) return deploymentFailure('deployment_conflict');
    const captures = readCaptures(row);
    if (!captures || captures.some(capture => !capture.dockerEngineId) || row.deletedAt
        || row.revision !== input.expectedDomainRevision || input.observations.length !== captures.length) {
        return deploymentFailure('deployment_conflict');
    }
    const unused = [...input.observations];
    const observedCaptures: Captures = [];
    for (const capture of captures) {
        const index = unused.findIndex(observation => isDeepStrictEqual(observation.capture, publicCapture(capture)));
        if (index < 0) return deploymentFailure('deployment_access_denied');
        const observation = unused.splice(index, 1)[0]!;
        const { proof, ...body } = observation;
        if (!verifyMachineInstallationProof({ payload: deploymentDomainObservationProofPayloadV1({
            expectedDomainRevision: input.expectedDomainRevision, observation: body }), proof, publicKey: capture.installationPublicKey })) {
            return deploymentFailure('deployment_access_denied');
        }
        if (observation.state === 'removed') {
            if (capture.desired && row.state !== 'removing') return deploymentFailure('deployment_conflict');
            const ids = nativeCaddyDomainRouteIdsV1(row.id, capture.listener);
            if (!observation.removal || !verifyNativeCaddyRemovalProofV1(observation.removal, capture.placement,
                ids.removalIds, decodeBase64(capture.installationPublicKey, 'base64url'))) {
                return deploymentFailure('deployment_access_denied');
            }
        } else if (!capture.desired || row.state === 'removing') return deploymentFailure('deployment_conflict');
        const { networkExposure: _previous, dnsHealth: _previousDns, routedReplicas: _previousReplicas,
            analyticsOrigin: _previousOrigin, publicHttpsVerified: _previousVerification, ...retainedCapture } = capture;
        const routedReplicas = observation.state === 'removed' ? undefined : observation.routedReplicas ?? capture.routedReplicas;
        observedCaptures.push({ ...retainedCapture,
            ...(routedReplicas ? { routedReplicas } : {}),
            ...(observation.state === 'active' && observedPublicHttps(observation) ? { publicHttpsVerified: true } : {}),
            ...(observation.networkExposure ? { networkExposure: observation.networkExposure } : {}),
            ...(observation.dnsHealth ? { dnsHealth: observation.dnsHealth } : {}) });
    }
    const deleted = input.observations.every(observation => observation.state === 'removed');
    if (deleted && row.state !== 'removing') return deploymentFailure('deployment_conflict');
    const state = deleted ? 'removing' : input.observations.some(item => item.state === 'failed') ? 'failed'
        : input.observations.some(item => item.state === 'warning') ? 'warning' : 'active';
    const retained = deleted ? observedCaptures : observedCaptures.filter(item => item.desired);
    // Identical observations are not content changes, freshness writes or publications.
    if (!deleted && state === row.state && isDeepStrictEqual(retained, captures)) return domainResult(row, environment.revision);
    const now = await readTransactionDatabaseTime(tx);
    const changed = await tx.deploymentDomain.update({ where: { id: row.id }, data: { state,
        ...(deleted ? { deletedAt: now } : {}), observedAt: now, capturedPlacements: retained, revision: { increment: 1 } } });
    if (custody) await publishDeploymentDomainChangesInTx(tx, custody, environment.id, environment.revision,
        await readChangedDomainOriginCollectorAudiencesInTx(tx, environment, row.state, state,
            hasDeploymentDomainVerifiedPublicHttps(row) !== hasDeploymentDomainVerifiedPublicHttps(changed)),
        undefined, row.targetLinkId === environment.runtimeTargetLinkId ? row.targetLink.activeDeploymentId : undefined);
    return domainResult(changed, environment.revision);
}

/**
 * The locked cleanup admission reads non-tombstoned Domains in the selected
 * scope, defaulting to the whole Environment including predecessor links. This opens
 * no private content and applies no list-page bound. An empty result is true
 * only for this transaction: Environment revision is not a Domain generation.
 * Every destructive disposal must re-admit here under the same Environment
 * lock; native mutation/removal uses its canonical installed-operation proof.
 */
export async function readDeploymentDomainInventoryInTx(tx: Tx, actorAccountId: string,
    input: Readonly<{ serverId: string; environmentId: string; expectedRevision: number }>,
    authentication: DeploymentAuthentication = {},
    admitted?: Readonly<{ ok: true; row: Readonly<{ id: string; revision: number }> }>,
    scope: Readonly<{ targetLinkId?: string }> = {},
) {
    // Receipt admission/installation-signed settlement already hold this lock
    // and their authority in this transaction; neither needs another census.
    if (!admitted) await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const loaded = admitted ?? await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    if (!loaded.ok) return loaded;
    if (loaded.row.id !== input.environmentId || loaded.row.revision !== input.expectedRevision) return deploymentFailure('deployment_conflict');
    const rows = await tx.deploymentDomain.findMany({
        where: { environmentId: input.environmentId, deletedAt: null, ...scope },
        orderBy: { id: 'asc' },
    });
    const parsed = rows.map(row => ({ row, captures: readCaptures(row) }));
    const domains = parsed.map(({ row, captures }) => projectDeploymentDomainHeader(row, { captures }));
    let allCaptured = true;
    const machineIds = new Set<string>();
    for (const { captures } of parsed) {
        if (captures === null) {
            allCaptured = false;
            break;
        }
        for (const capture of captures) machineIds.add(capture.placement.machineId);
    }
    return { ok: true as const, environmentId: loaded.row.id, environmentRevision: loaded.row.revision,
        domains,
        capturedMachineIds: allCaptured ? [...machineIds] : null };
}
