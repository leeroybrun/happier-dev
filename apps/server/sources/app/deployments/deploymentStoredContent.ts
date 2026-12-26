import { hasResourceAccessLevelV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { randomUUID } from 'node:crypto';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1,
    type ArtifactJsonUpdateHttpInputV1, type DeploymentEnvironmentCreateInputV1, type DeploymentPendingDeployV1 } from '@happier-dev/protocol';
import * as privacyKit from 'privacy-kit';
import { withActionFailureCauseDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import { deploymentArtifactReadFailureV1,
    hasDeploymentArtifactContentV1, type DeploymentArtifactReadFailureV1, type RetainedDeploymentArtifactContentReferenceV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { readArtifactForCallerInTx, readArtifactHeadersForCallerInTx, readArtifactsForCallerInTx, type ArtifactForCaller } from '@/app/artifacts/artifactAccessService';
import { resolveProjectSourceAudienceInTx } from '@/app/projects/sources/projectSourceService';
import { createArtifactTx, updateArtifactTx } from '@/app/artifacts/artifactWriteService';
import { decodeArtifactKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { ArtifactHeaderMetadataV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { ArtifactBodyEnvelopeV1StoredSchema } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import { decodePlainArtifactStoredContent, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { readDeploymentTargetLinkArtifactV1, readDeploymentReceiptArtifactV1 } from '@happier-dev/deployment-protocol';
import { readDeploymentEnvironmentArtifactV1, type DeploymentArtifactReadResultV1, type DeploymentArtifactDocumentV1 } from '@happier-dev/deployments';
import { eventRouter, buildUpdateArtifactUpdate } from '@/app/events/eventRouter';
import { randomKeyNaked } from '@/utils/keys/randomKeyNaked';
import { afterTx, type Tx } from '@/storage/inTx';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { deploymentFailure, type DeploymentFailure, type DeploymentSourceAdmission } from './deploymentAdmission';
import type { ProjectSourceOwnerV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';

export type DeploymentContentReference = Pick<DeploymentEnvironmentCreateInputV1, 'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'>;
type AdmittedArtifact = Extract<Awaited<ReturnType<typeof readArtifactForCallerInTx>>, { ok: true }>['artifact'];

async function contentAuthorityFailure(tx: Tx, artifact: AdmittedArtifact, owner: ProjectSourceOwnerV1, expectedStoredKind: string,
    access: 'read' | 'write',
): Promise<DeploymentFailure | null> {
    // A deployer may author a receipt for an Account-owned Environment. Its
    // owning Account retains admin, just as an owning Team does; definitions
    // still require the incumbent owning Account's Artifact.
    const ownsContent = owner.kind === 'account' ? artifact.ownerAccountId === owner.accountId
        || expectedStoredKind === DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1
            && (await tx.artifactGrant.findFirst({ where: { principalKind: 'account', artifactId: artifact.id,
                accountId: owner.accountId, accessLevel: 'admin' }, select: { artifactId: true } }) !== null)
        : await tx.artifactGrant.findFirst({ where: { principalKind: 'team', artifactId: artifact.id, teamId: owner.teamId,
            accessLevel: 'admin', team: { archivedAt: null } }, select: { artifactId: true } }) !== null;
    return projectDeploymentStoredContentAuthority(artifact, owner, expectedStoredKind, access, ownsContent);
}

/** Captured readers use the same custody, visibility, access and kind decision as ordinary reads. */
function projectDeploymentStoredContentAuthority(artifact: AdmittedArtifact, owner: ProjectSourceOwnerV1,
    expectedStoredKind: string, access: 'read' | 'write', ownerControlsContent: boolean,
): DeploymentFailure | null {
    const ownsContent = owner.kind === 'account' ? artifact.ownerAccountId === owner.accountId
        || expectedStoredKind === DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1 && ownerControlsContent : ownerControlsContent;
    if (!ownsContent || artifact.publicAudience !== 'none'
        || (access === 'write' && !hasResourceAccessLevelV1(artifact.access, 'edit'))) return deploymentFailure('deployment_content_unavailable');
    const expected = decodeArtifactKindV1(expectedStoredKind);
    return artifact.kind !== expected.kind || artifact.kindHint !== expected.kindHint
        ? deploymentFailure('deployment_content_unavailable') : null;
}

/** Before receipt admission, review reads one exact candidate's current header without opening its body. */
export async function admitDeploymentCandidateContentInTx(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1,
    artifactId: string, expectedStoredKind: string,
): Promise<DeploymentFailure | null> {
    const read = await readArtifactForCallerInTx(tx, { actorAccountId, artifactId, projection: 'headers' });
    return read.ok ? contentAuthorityFailure(tx, read.artifact, owner, expectedStoredKind, 'read')
        : deploymentFailure('deployment_content_unavailable');
}

/** Bind the existing Artifact head atomically without opening a private body or writing another content store. */
export async function admitDeploymentStoredContentInTx(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1,
    reference: RetainedDeploymentArtifactContentReferenceV1, expectedStoredKind: string, access: 'read' | 'write' = 'write',
    pendingDeploy?: DeploymentPendingDeployV1,
    preserveOwnerMode?: true,
): Promise<DeploymentFailure | null> {
    return (await admitDeploymentStoredContentsInTx(tx, actorAccountId, owner,
        [{ reference, expectedStoredKind, access, pendingDeploy, preserveOwnerMode }]))[0]!;
}

type DeploymentStoredContentInput = Readonly<{ reference: RetainedDeploymentArtifactContentReferenceV1; expectedStoredKind: string;
    access?: 'read' | 'write'; pendingDeploy?: DeploymentPendingDeployV1; preserveOwnerMode?: true }>;

/** One finite parent read admits its exact Artifact heads together, retaining each reference's failure. */
export async function admitDeploymentStoredContentsInTx(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1,
    inputs: readonly DeploymentStoredContentInput[],
): Promise<(DeploymentFailure | null)[]> {
    const ids = [...new Set(inputs.map(input => input.reference).filter(hasDeploymentArtifactContentV1).map(ref => ref.contentArtifactId))];
    const reads = new Map((await readArtifactHeadersForCallerInTx(tx, { actorAccountId, artifactIds: ids }))
        .map(item => [item.artifactId, item.read]));
    return admitDeploymentStoredContentReadsInTx(tx, reads, inputs.map(input => ({ ...input, owner })));
}

/** Deployment custody and revision admission also consume already-opened Artifact page reads. */
export async function admitDeploymentStoredContentReadsInTx(tx: Tx,
    reads: ReadonlyMap<string, { ok: true; artifact: AdmittedArtifact } | { ok: false }>,
    inputs: readonly (DeploymentStoredContentInput & { owner: ProjectSourceOwnerV1 })[],
): Promise<(DeploymentFailure | null)[]> {
    const ownershipKey = (artifactId: string, kind: 'team' | 'account', principalId: string) => JSON.stringify([artifactId, kind, principalId]);
    const teamGrants = new Map<string, { artifactId: string; teamId: string }>();
    const accountGrants = new Map<string, { artifactId: string; accountId: string }>();
    for (const { reference, owner, expectedStoredKind } of inputs) {
        if (!hasDeploymentArtifactContentV1(reference)) continue;
        const artifactId = reference.contentArtifactId;
        const read = reads.get(artifactId);
        if (!read?.ok) continue;
        if (owner.kind === 'team') {
            teamGrants.set(ownershipKey(artifactId, owner.kind, owner.teamId), { artifactId, teamId: owner.teamId });
        } else if (expectedStoredKind === DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1 && read.artifact.ownerAccountId !== owner.accountId) {
            accountGrants.set(ownershipKey(artifactId, owner.kind, owner.accountId), { artifactId, accountId: owner.accountId });
        }
    }
    const ownerControlled = new Set<string>();
    for (const grants of portableQueryChunks({ values: [...teamGrants.values()], bindingsPerValue: 2, fixedBindings: 3 })) {
        const found = await tx.artifactGrant.findMany({ where: { principalKind: 'team', accessLevel: 'admin',
            team: { archivedAt: null }, artifactId: { in: [...new Set(grants.map(grant => grant.artifactId))] },
            teamId: { in: [...new Set(grants.map(grant => grant.teamId))] } }, select: { artifactId: true, teamId: true } });
        for (const grant of found) {
            if (grant.teamId) ownerControlled.add(ownershipKey(grant.artifactId, 'team', grant.teamId));
        }
    }
    for (const grants of portableQueryChunks({ values: [...accountGrants.values()], bindingsPerValue: 2, fixedBindings: 3 })) {
        const found = await tx.artifactGrant.findMany({ where: { principalKind: 'account', accessLevel: 'admin',
            artifactId: { in: [...new Set(grants.map(grant => grant.artifactId))] },
            accountId: { in: [...new Set(grants.map(grant => grant.accountId))] } }, select: { artifactId: true, accountId: true } });
        for (const grant of found) {
            if (grant.accountId) ownerControlled.add(ownershipKey(grant.artifactId, 'account', grant.accountId));
        }
    }
    return inputs.map(({ reference, owner, expectedStoredKind, access = 'write', pendingDeploy, preserveOwnerMode }) => {
        if (!hasDeploymentArtifactContentV1(reference)) return deploymentFailure('deployment_content_unavailable');
        const read = reads.get(reference.contentArtifactId);
        if (!read?.ok) return deploymentFailure('deployment_content_unavailable');
        const authorityFailure = projectDeploymentStoredContentAuthority(read.artifact, owner, expectedStoredKind, access,
            ownerControlled.has(ownershipKey(read.artifact.id, owner.kind, owner.kind === 'team' ? owner.teamId : owner.accountId)));
        if (authorityFailure) return authorityFailure;
        // A Home Artifact from an encrypted Account cannot be supplied as prepared Machine content.
        if (preserveOwnerMode && read.artifact.encryptionMode === 'plain' && read.artifact.ownerEncryptionMode !== 'plain') {
            return deploymentFailure('deployment_content_unavailable');
        }
        if (pendingDeploy && (read.artifact.encryptionMode === 'plain') !== (pendingDeploy.t === 'plain')) {
            return deploymentFailure('deployment_content_unavailable');
        }
        return projectDeploymentStoredContentRevision(read.artifact, reference);
    });
}

export function deploymentContentReference<T extends string | null>(
    input: Omit<DeploymentContentReference, 'contentArtifactId'> & { contentArtifactId: T },
) {
    return { contentArtifactId: input.contentArtifactId, contentHeaderVersion: input.contentHeaderVersion, contentBodyVersion: input.contentBodyVersion };
}

/** Current-head references share one exact revision decision across admission and projection. */
function projectDeploymentStoredContentRevision(artifact: Readonly<{ headerVersion: number; bodyVersion: number }>,
    reference: RetainedDeploymentArtifactContentReferenceV1,
): DeploymentFailure | null {
    return artifact.headerVersion !== reference.contentHeaderVersion || artifact.bodyVersion !== reference.contentBodyVersion
        ? deploymentFailure('deployment_conflict') : null;
}

export type PlainDeploymentContentReadInput<T = unknown> = Readonly<{
    owner: ProjectSourceOwnerV1;
    reference: RetainedDeploymentArtifactContentReferenceV1;
    expectedStoredKind: string;
    access?: 'read' | 'write';
    pendingDeploy?: DeploymentPendingDeployV1;
    preserveOwnerMode?: true;
    open: (reference: DeploymentContentReference, artifact: DeploymentArtifactDocumentV1) => DeploymentArtifactReadResultV1<T>;
}>;

export type PlainDeploymentContentReadResult<T> = Readonly<{ ok: true; content: T | null }> | DeploymentFailure;

/** Batched plain content reads share the canonical Artifact batch reader, custody admission and projection. */
export async function readPlainDeploymentContentsInTx<const TInputs extends readonly PlainDeploymentContentReadInput<any>[]>(
    tx: Tx,
    actorAccountId: string,
    inputs: TInputs,
): Promise<{ [K in keyof TInputs]: TInputs[K] extends PlainDeploymentContentReadInput<infer T> ? PlainDeploymentContentReadResult<T> : never }> {
    if (inputs.length === 0) return [] as never;
    const ids = [...new Set(inputs.map(input => input.reference).filter(hasDeploymentArtifactContentV1).map(ref => ref.contentArtifactId))];
    const reads = await readArtifactsForCallerInTx(tx, actorAccountId, ids);
    const admissions = await admitDeploymentStoredContentReadsInTx(tx, reads, inputs.map(input => ({
        reference: input.reference,
        owner: input.owner,
        expectedStoredKind: input.expectedStoredKind,
        access: input.access ?? 'write',
        preserveOwnerMode: input.preserveOwnerMode,
        ...(input.pendingDeploy === undefined ? {} : { pendingDeploy: input.pendingDeploy }),
    })));
    return inputs.map((input, index) => {
        const failure = admissions[index];
        if (failure) return failure;
        if (!hasDeploymentArtifactContentV1(input.reference)) return deploymentFailure('deployment_content_unavailable');
        const read = reads.get(input.reference.contentArtifactId);
        if (!read?.ok) return deploymentFailure('deployment_content_unavailable');
        return projectPlainDeploymentStoredContent(read.artifact, input.reference, input.open);
    }) as never;
}

/** Plain content is inspectable through the incumbent Artifact envelopes; E2EE stays opaque. */
async function readPlainDeploymentContentInTx<T>(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1,
    reference: RetainedDeploymentArtifactContentReferenceV1, expectedStoredKind: string,
    open: (reference: DeploymentContentReference, artifact: DeploymentArtifactDocumentV1) => DeploymentArtifactReadResultV1<T>,
    preserveOwnerMode?: true,
): Promise<Readonly<{ ok: true; content: T | null }> | DeploymentFailure> {
    return (await readPlainDeploymentContentsInTx(tx, actorAccountId, [
        { owner, reference, expectedStoredKind, access: 'write', open, preserveOwnerMode },
    ]))[0]!;
}

function recordStoredContentFailure(failure: DeploymentArtifactReadFailureV1): DeploymentFailure {
    const phase = failure.failureCause.phase;
    return deploymentFailure(failure.error, { phase, causeKind: 'native_failure',
        error: withActionFailureCauseDiagnostic({}, failure, phase) });
}

/** Exact current-head projection shared by transaction reads and composed SQL captures after custody admission. */
export function projectPlainDeploymentStoredContent<T>(
    artifact: Pick<ArtifactForCaller, 'id' | 'header' | 'body' | 'headerVersion' | 'bodyVersion' | 'encryptionMode'>,
    reference: DeploymentContentReference,
    open: (reference: DeploymentContentReference, artifact: DeploymentArtifactDocumentV1) => DeploymentArtifactReadResultV1<T>,
): Readonly<{ ok: true; content: T | null }> | DeploymentFailure {
    const revisionFailure = projectDeploymentStoredContentRevision(artifact, reference);
    if (revisionFailure) return revisionFailure;
    if (artifact.encryptionMode === 'e2ee') return { ok: true, content: null };
    const header = ArtifactHeaderMetadataV1Schema.safeParse(decodePlainArtifactStoredContent(artifact.header));
    const body = ArtifactBodyEnvelopeV1StoredSchema.safeParse(decodePlainArtifactStoredContent(artifact.body));
    if (!header.success || !body.success) return recordStoredContentFailure(deploymentArtifactReadFailureV1(header.success ? 'body' : 'header'));
    const opened = open(reference, { artifactId: artifact.id,
        revision: { headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion },
        header: header.data, body: body.data.body });
    return opened.ok ? { ok: true, content: opened.content } : recordStoredContentFailure(opened);
}

export function readPlainDeploymentEnvironmentContentInTx(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1,
    reference: RetainedDeploymentArtifactContentReferenceV1, preserveOwnerMode?: true,
) {
    return readPlainDeploymentContentInTx(tx, actorAccountId, owner, reference,
        DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, readDeploymentEnvironmentArtifactV1, preserveOwnerMode);
}
export function plainDeploymentTargetLinkReadInput(owner: ProjectSourceOwnerV1, reference: RetainedDeploymentArtifactContentReferenceV1,
    access: 'read' | 'write' = 'write',
) {
    return { owner, reference, expectedStoredKind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1,
        access, open: readDeploymentTargetLinkArtifactV1 };
}

export async function readPlainDeploymentTargetLinkContentInTx(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1,
    reference: RetainedDeploymentArtifactContentReferenceV1,
) {
    return (await readPlainDeploymentContentsInTx(tx, actorAccountId, [plainDeploymentTargetLinkReadInput(owner, reference)]))[0]!;
}

/** Called only after Home approves the machine-free Environment and its provider operands.
 * Environment and target link content names the Environment it was saved for. */
export async function createHostedDeploymentStoredContentInTx(tx: Tx, ownerAccountId: string,
    kind: typeof DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1 | typeof DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 | typeof DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1,
    content: object, title: string, environmentId?: string,
) {
    const result = await createArtifactTx(tx, {
        actorUserId: ownerAccountId, artifactId: randomUUID(), kind: `v1:other:${kind}`, hostedDeploymentContent: true,
        header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ kind, title,
            ...(environmentId === undefined ? {} : { environmentId }) })),
        body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: JSON.stringify(content) })),
        dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER),
    });
    if (!result.ok) throw new Error('Unable to write the admitted hosted deployment Artifact');
    return { contentArtifactId: result.artifact.id, contentHeaderVersion: result.artifact.headerVersion,
        contentBodyVersion: result.artifact.bodyVersion };
}

/** The Artifact owner writes prepared bytes in the same transaction as the owning record CAS. */
export async function updateDeploymentStoredContentInTx(tx: Tx, actorAccountId: string,
    custody: Pick<DeploymentSourceAdmission, 'owner' | 'source'>,
    reference: RetainedDeploymentArtifactContentReferenceV1, input: ArtifactJsonUpdateHttpInputV1, expectedStoredKind: string,
    otherPublicationAccountIds: readonly string[] = [],
    knownSourceAccountIds?: readonly string[],
    hostedDeploymentContent?: true,
) {
    if (!hasDeploymentArtifactContentV1(reference)) return deploymentFailure('deployment_content_unavailable');
    const failure = await admitDeploymentStoredContentInTx(tx, actorAccountId, custody.owner, reference, expectedStoredKind);
    if (failure) return failure;
    if ((input.kind !== undefined && input.kind !== expectedStoredKind)
        || (input.header === undefined && input.body === undefined)
        || (input.header !== undefined && input.expectedHeaderVersion !== reference.contentHeaderVersion)
        || (input.body !== undefined && input.expectedBodyVersion !== reference.contentBodyVersion)
        || (input.expectedHeaderVersion !== undefined && input.expectedHeaderVersion !== reference.contentHeaderVersion)
        || (input.expectedBodyVersion !== undefined && input.expectedBodyVersion !== reference.contentBodyVersion)) {
        return deploymentFailure('deployment_conflict');
    }
    const result = await updateArtifactTx(tx, {
        hostedDeploymentContent,
        actorUserId: actorAccountId, artifactId: reference.contentArtifactId,
        // The Artifact owner admits both its readers and the surrounding mutation's recipients.
        additionalPublicationAccountIds: [
            ...(knownSourceAccountIds ?? await resolveProjectSourceAudienceInTx(tx, [custody.source])),
            ...otherPublicationAccountIds,
        ],
        expectedRevision: { headerVersion: reference.contentHeaderVersion, bodyVersion: reference.contentBodyVersion },
        // The admitted deployment row fixes the kind even when an opaque writer omits its query hint.
        expectedHeaderVersion: input.expectedHeaderVersion, kind: expectedStoredKind,
        approvalState: input.approvalState, approvalSessionId: input.approvalSessionId,
        ...(input.header === undefined ? {} : { header: { bytes: privacyKit.decodeBase64(input.header), expectedVersion: reference.contentHeaderVersion } }),
        ...(input.body === undefined ? {} : { body: { bytes: privacyKit.decodeBase64(input.body), expectedVersion: reference.contentBodyVersion } }),
        provenance: input.provenance == null ? undefined : privacyKit.decodeBase64(input.provenance),
        provenanceDataEncryptionKey: input.provenanceDataEncryptionKey == null ? undefined : privacyKit.decodeBase64(input.provenanceDataEncryptionKey),
    });
    if (!result.ok) {
        if (result.error === 'quota_exceeded') return result;
        return deploymentFailure(result.error === 'version-mismatch' ? 'deployment_conflict' : 'deployment_content_unavailable');
    }
    afterTx(tx, () => {
        for (const recipient of result.recipientUpdates) {
            eventRouter.emitUpdate({ userId: recipient.accountId,
                payload: buildUpdateArtifactUpdate(reference.contentArtifactId, recipient.cursor.resolveCursor(), randomKeyNaked(12),
                    result.header && input.header !== undefined ? { value: input.header, version: result.header.version } : undefined,
                    result.body && input.body !== undefined ? { value: input.body, version: result.body.version } : undefined, recipient),
                recipientFilter: { type: 'user-scoped-only' } });
        }
    });
    return { ok: true as const, reference: { contentArtifactId: reference.contentArtifactId,
        contentHeaderVersion: result.header?.version ?? reference.contentHeaderVersion,
        contentBodyVersion: result.body?.version ?? reference.contentBodyVersion } };
}

export function readPlainDeploymentReceiptContentInTx(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1, reference: DeploymentContentReference) {
    return readPlainDeploymentContentInTx(tx, actorAccountId, owner, reference,
        DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1, readDeploymentReceiptArtifactV1);
}
