import { createActionExecuteFailureError, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { projectDeploymentFailure, refuseDeploymentArtifactRead } from '@/deployments/deploymentFailure';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import { DeploymentEnvironmentGetInputV1Schema, DeploymentEnvironmentGetResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readDeploymentEnvironmentArtifactV1, type DeploymentArtifactDocumentV1 } from '@happier-dev/deployments';
import type { DeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/contracts/v1';
import { deploymentBackupPolicyV1 } from '@happier-dev/protocol/deployments/deploymentBackupActionsV1';
import { deploymentBackupTargetOperands, selectDeploymentRuntimeTargetLinkV1 } from '@happier-dev/deployments';
import { deploymentUnavailableError } from './deploymentFailure';
import { requireSavedContentAuthorship } from '@/api/encryption/resourceDataKey';
import type { AccountArtifact } from '@/api/artifacts/accountArtifactStore';
import { sameArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { explainLockedEnvironmentToItsOwner } from './openEnvironmentArtifactForHost';
import type { ArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';

type OpenedEnvironmentArtifact = DeploymentArtifactDocumentV1 & Pick<AccountArtifact, 'authoredBy' | 'encryptionMode'>
    & Partial<Pick<AccountArtifact, 'access'>> & Readonly<{ finishDeviceUpdate?: true }>;
type EnvironmentReference = Parameters<typeof readDeploymentEnvironmentArtifactV1>[0] & Readonly<{
    id?: string;
    environmentId?: string;
    preparedEnvironmentId?: string;
    owner?: DeploymentEnvironmentDetailV1['environment']['owner'];
}>;

/** The content reader checks the bytes returned by this open, including batched and retained reads. */
export function readDeploymentEnvironmentContentForHost(reference: EnvironmentReference, opened: OpenedEnvironmentArtifact | null,
    context: Pick<ActionExecutorContext, 'authority'>) {
    const result = readDeploymentEnvironmentArtifactV1(reference, opened);
    if (result.ok && context.authority === 'account_automation' && reference.owner?.kind !== 'team'
        && opened?.encryptionMode === 'e2ee' && opened.access === 'owner') {
        const selectedId = reference.environmentId ?? reference.preparedEnvironmentId ?? reference.id;
        const bound = selectedId !== undefined && opened.header.environmentId === selectedId;
        requireSavedContentAuthorship(bound ? opened.authoredBy : undefined, 'environment', opened.finishDeviceUpdate);
    }
    return result;
}

/** Environment detail whose private content artifact has been opened and verified non-null. */
export type OpenedDeploymentEnvironmentDetailV1<
    Detail extends Pick<DeploymentEnvironmentDetailV1, 'content'> = DeploymentEnvironmentDetailV1,
> = Omit<Detail, 'content'> & Readonly<{
    content: NonNullable<Detail['content']>;
    /** The opened content is stored unencrypted, so the Home can read and change it. */
    plainContent?: true;
}>;

/** Fail closed when a host path requires private Environment content (e.g. Link-only Guest redacted detail). */
export function requireOpenedDeploymentEnvironmentForHost<
    Detail extends Pick<DeploymentEnvironmentDetailV1, 'content'>,
>(detail: Detail): OpenedDeploymentEnvironmentDetailV1<Detail> {
    if (!detail.content) {
        throw createActionExecuteFailureError({
            ok: false,
            errorCode: 'deployment_content_unavailable',
            error: 'deployment_content_unavailable',
        });
    }
    return { ...detail, content: detail.content };
}

/** One exact selected Environment opener for native preparation and read-only template demand. */
export async function readDeploymentEnvironmentForHost(
    request: Readonly<{
        environmentId: string;
        context: ActionExecutorContext;
        /** Whose Environment the person saved. Nothing is opened when the Home answers another owner. */
        expectedOwner?: ArtifactOwnerV1;
        includeBackupTarget?: true | 'required';
        linkCoordinatesForPlugin?: string;
    }>,
    host: Readonly<{
        readMetadata(request: Readonly<{
            environmentId: string;
            context: ActionExecutorContext;
            linkCoordinatesForPlugin?: string;
        }>): Promise<Extract<import('zod/mini').infer<typeof DeploymentEnvironmentGetResultV1Schema>, { ok: true }>>;
        open(artifactId: string, context: ActionExecutorContext): Promise<OpenedEnvironmentArtifact | null>;
        assertCurrent(context: ActionExecutorContext): Promise<void>;
    }>,
) {
    const detail = await host.readMetadata(request);
    if (detail.environment.id !== request.environmentId || !detail.environment.capabilities.read) {
        throw createActionExecuteFailureError({ ok: false, errorCode: 'deployment_access_denied', error: 'deployment_access_denied' });
    }
    if (request.expectedOwner && !sameArtifactOwnerV1(request.expectedOwner, detail.environment.owner))
        throw createActionExecuteFailureError({ ok: false, errorCode: 'source_unavailable', error: 'source_unavailable' });
    const { contentArtifactId } = detail.environment;
    const opened = contentArtifactId === null ? null : await host.open(contentArtifactId, request.context).catch((error: unknown) => {
        throw explainLockedEnvironmentToItsOwner(error, request.context, detail.environment.owner);
    });
    const content = readDeploymentEnvironmentContentForHost(detail.environment, opened, request.context);
    if (!content.ok) return refuseDeploymentArtifactRead(content);
    await host.assertCurrent(request.context);
    const backup = content.content.backup;
    const backupTarget = request.includeBackupTarget && backup && !('notNeeded' in backup)
        ? deploymentBackupTargetOperands({ environment: detail.environment,
            runtimeTargetLink: selectDeploymentRuntimeTargetLinkV1({ environment: detail.environment,
                targetLinks: detail.targetLinks.map(targetLink => ({ targetLink })) }) }, backup) : null;
    if (request.includeBackupTarget === 'required' && !backupTarget)
        throw deploymentUnavailableError('deployment.environment.read.backup_target', 'binding_missing');
    return { environment: detail.environment, content: content.content, targetLinks: detail.targetLinks,
        ...(opened?.encryptionMode === 'plain' ? { plainContent: true as const } : {}),
        ...(backupTarget && backup && !('notNeeded' in backup) ? {
            backupTarget: { serverId: detail.environment.serverId, ...backupTarget }, backupPolicy: deploymentBackupPolicyV1(backup),
        } : {}),
        ...(detail.savedSecretRevisions === undefined ? {} : { savedSecretRevisions: detail.savedSecretRevisions }),
        ...(detail.secretScope === undefined ? {} : { secretScope: detail.secretScope }),
        ...(detail.targetLinkCoordinates === undefined ? {} : { targetLinkCoordinates: detail.targetLinkCoordinates }),
        ...(detail.controller ? { controller: detail.controller } : {}) };
}

/**
 * Canonical `deployments.environments.get` opener shared by CLI and daemon.
 * Honors `includeBackupTarget`, `includeTelemetryFunnel`, and `linkCoordinatesForPlugin` through one owner.
 */
export async function executeOpenedDeploymentEnvironmentGetForHost(
    input: unknown,
    context: ActionExecutorContext,
    host: Readonly<{
        expectedServerId?: string;
        readMetadata(request: Readonly<{
            serverId: string;
            environmentId: string;
            linkCoordinatesForPlugin?: string;
            context: ActionExecutorContext;
        }>): Promise<Extract<import('zod/mini').infer<typeof DeploymentEnvironmentGetResultV1Schema>, { ok: true }>>;
        open(artifactId: string, context: ActionExecutorContext): Promise<OpenedEnvironmentArtifact | null>;
        assertCurrent(context: ActionExecutorContext): Promise<void>;
    }>,
): Promise<import('zod/mini').infer<typeof DeploymentEnvironmentGetResultV1Schema> | ActionExecuteFailure | null> {
    if (!input || typeof input !== 'object') return null;
    const wantsTelemetryFunnel = 'includeTelemetryFunnel' in input && input.includeTelemetryFunnel === true;
    const wantsBackupTarget = 'includeBackupTarget' in input && input.includeBackupTarget !== undefined;
    if (!wantsBackupTarget && !wantsTelemetryFunnel) return null;
    const selected = DeploymentEnvironmentGetInputV1Schema.safeParse(input);
    if (!selected.success) return projectDeploymentFailure('invalid_parameters');
    if (host.expectedServerId !== undefined && selected.data.serverId !== host.expectedServerId) {
        return projectDeploymentFailure('server_scope_mismatch');
    }
    try {
        const { content, plainContent: _plainContent, ...detail } = await readDeploymentEnvironmentForHost({ ...selected.data, context }, {
            readMetadata: request => host.readMetadata({
                serverId: selected.data.serverId,
                environmentId: request.environmentId,
                ...(request.linkCoordinatesForPlugin === undefined ? {} : { linkCoordinatesForPlugin: request.linkCoordinatesForPlugin }),
                context: request.context,
            }),
            open: host.open,
            assertCurrent: host.assertCurrent,
        });
        return DeploymentEnvironmentGetResultV1Schema.parse({
            ok: true,
            ...detail,
            ...(selected.data.includeTelemetryFunnel ? { telemetryFunnel: content.telemetryFunnel ?? null } : {}),
        });
    } catch (error) {
        const code = context.signal?.aborted
            ? 'cancelled'
            : error instanceof Error && 'code' in error && typeof error.code === 'string'
                ? error.code
                : normalizeActionExecutorThrownError(error).errorCode;
        return projectDeploymentFailure(code, error);
    }
}
