import axios from '@/api/client/credentialAxios';
import { $ZodError } from 'zod/v4/core';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { buildDeploymentTargetLinkInputV1, normalizeDeploymentTargetLinkOriginV1, selectUnlinkedRuntimePredecessorV1 } from '@happier-dev/protocol/deployments/targetLinkInput';
import { createDeploymentLinkContentArtifactIdV1 } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';
import { DeploymentTargetLinksListResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import type { DeploymentTargetLinkInputV1, DeploymentTargetLinkAlreadyLinkedResultV1, DeploymentTargetLinkIntentInputV1, DeploymentTargetLinkProviderIntentInputV1, DeploymentEnvironmentGetResultV1Schema, ActionExecutorContext } from '@happier-dev/protocol';
import { DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 } from '@happier-dev/deployment-protocol';
import { findExistingDeploymentTargetLinkV1 } from '@happier-dev/deployments';
import type { createCredentialedAccountArtifactStore, ArtifactRequestAuthorizationHeaders } from '@/api/artifacts/accountArtifactStore';
import { normalizeServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createDeploymentArtifactForHost } from './createArtifactForHost';
import { readDeploymentTargetLinkForHost } from './readTargetLinkForHost';
import { readDeploymentEnvironmentContentForHost } from './readEnvironmentForHost';
import { environmentSecretMarkV1 } from '@happier-dev/protocol/deployments/environmentSecretAnchorV1';

type LinkIntent = (DeploymentTargetLinkIntentInputV1 & { provider?: never; contentArtifactId?: never })
    | (DeploymentTargetLinkProviderIntentInputV1 & { contentArtifactId?: never })
    | (DeploymentTargetLinkInputV1 & { provider?: never });

type PreparationStep = 'admission' | 'environment_read' | 'provider_links_read' | 'provider_links_compare'
    | 'provider_content_read' | 'provider_content_compare' | 'content_publish' | 'prepared_input';

/** Retain the original refusal for its owner; expose only closed diagnostic facts. */
export class TargetLinkPreparationError extends Error {
    readonly reason: 'invalid_payload' | 'content_unavailable' | 'dependency_failed';
    constructor(readonly step: PreparationStep, cause: unknown) {
        super('target_link_preparation_failed', { cause });
        this.reason = cause instanceof $ZodError ? 'invalid_payload'
            : cause instanceof Error && 'code' in cause && cause.code === 'deployment_content_unavailable'
                ? 'content_unavailable' : 'dependency_failed';
    }
}

type ExistingLinkCandidate = Parameters<typeof findExistingDeploymentTargetLinkV1>[0];
type EnvironmentMetadata = Extract<ReturnType<typeof DeploymentEnvironmentGetResultV1Schema.parse>, { ok: true }>;
type LinkHost = Readonly<{ serverHttpBaseUrl: string; artifacts: ReturnType<typeof createCredentialedAccountArtifactStore>;
    artifactAuthorization(context: ActionExecutorContext): ArtifactRequestAuthorizationHeaders }>;

/** The one saved-Link comparison for a provider tuple, in the Environment owner's scope. */
function readExistingTargetLink(input: ExistingLinkCandidate, owner: EnvironmentMetadata['environment']['owner'],
    context: ActionExecutorContext, host: LinkHost, onStep: (step: PreparationStep) => void) {
    return findExistingDeploymentTargetLinkV1(input, {
        async list(selection, cursor) {
            onStep('provider_links_read');
            const path = '/v1/deployments/targets/list';
            const body = { serverId: input.serverId, scope: owner, selection, ...(cursor ? { cursor } : {}) };
            const response = await axios.request({ method: 'POST', url: `${normalizeServerHttpBaseUrl(host.serverHttpBaseUrl)}${path}`,
                data: body, signal: context.signal, validateStatus: () => true,
                headers: await host.artifactAuthorization(context)({ method: 'POST', path, body }) });
            const page = DeploymentTargetLinksListResultV1Schema.parse(response.data);
            onStep('provider_links_compare');
            return page;
        },
        async artifact(targetLink) {
            onStep('provider_content_read');
            const artifact = await runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => host.artifacts.read(targetLink.contentArtifactId, {
                signal: context.signal, prepareRecipients: false, includeSharedAudience: false,
                authorizationHeaders: host.artifactAuthorization(context) }));
            onStep('provider_content_compare');
            return artifact;
        },
        ...(context.externalActionExecutionAuthorization ? {} : {
            async artifacts(targetLinks) {
                onStep('provider_content_read');
                const artifacts = await runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => host.artifacts.readArtifactContents(
                    targetLinks.map(link => link.contentArtifactId),
                    { signal: context.signal, authorizationHeaders: host.artifactAuthorization(context) },
                ));
                onStep('provider_content_compare');
                return artifacts;
            },
        }),
    });
}

/** An existing-resource Create names its provider identity before any write; the same comparison runs first. */
export async function findExistingTargetLinkForHost(request: Readonly<{ input: ExistingLinkCandidate & { environmentId: string };
    context: ActionExecutorContext }>, host: LinkHost & Readonly<{
        readMetadata(request: Readonly<{ environmentId: string; context: ActionExecutorContext }>): Promise<EnvironmentMetadata>;
        assertCurrent(context: ActionExecutorContext): Promise<void>;
    }>): Promise<DeploymentTargetLinkAlreadyLinkedResultV1 | undefined> {
    let step: PreparationStep = 'admission';
    try {
        await host.assertCurrent(request.context);
        step = 'environment_read';
        const current = await host.readMetadata({ environmentId: request.input.environmentId, context: request.context });
        return await readExistingTargetLink(request.input, current.environment.owner, request.context, host, next => { step = next; });
    } catch (cause) {
        throw new TargetLinkPreparationError(step, cause);
    }
}

/** The admitted link Action authors private content; the existing storage writer owns association/CAS. */
export async function prepareTargetLinkForHost(request: Readonly<{ input: LinkIntent; context: ActionExecutorContext;
        /** In-process Create acknowledgment, never a field accepted from Link input. */
        acknowledgedCreate?: boolean }>,
    host: Readonly<{
        serverHttpBaseUrl: string;
        artifacts: ReturnType<typeof createCredentialedAccountArtifactStore>;
        readMetadata(request: Readonly<{ environmentId: string; context: ActionExecutorContext }>):
            Promise<Extract<ReturnType<typeof DeploymentEnvironmentGetResultV1Schema.parse>, { ok: true }>>;
        assertCurrent(context: ActionExecutorContext): Promise<void>;
        artifactAuthorization(context: ActionExecutorContext): ArtifactRequestAuthorizationHeaders;
    }>,
): Promise<DeploymentTargetLinkInputV1 | DeploymentTargetLinkAlreadyLinkedResultV1> {
    const { context } = request;
    const input: LinkIntent = request.input.provider !== undefined && !request.acknowledgedCreate
        ? { ...request.input, provider: normalizeDeploymentTargetLinkOriginV1(request.input.provider) } : request.input;
    let step: PreparationStep = 'admission';
    try {
        await host.assertCurrent(context);
        step = 'environment_read';
        const current = await host.readMetadata({ environmentId: input.environmentId, context });
        const { runtimeTargetLinkId, owner } = current.environment;
        const replaced = input.role === 'runtime'
            ? current.targetLinks.find(link => link.id === runtimeTargetLinkId) ?? selectUnlinkedRuntimePredecessorV1(current.targetLinks)
            : undefined;
        // The Home moves the guests of the Link this replaces. Carry their entry to the new content item.
        const fromArtifactId = replaced?.contentArtifactId;
        const carryShares = (toArtifactId: string) => fromArtifactId && owner.kind === 'account'
            ? runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => host.artifacts.copyShares({
                fromArtifactId, toArtifactId, environmentId: input.environmentId,
                ownerAccountId: owner.accountId, signal: context.signal,
            }))
            : undefined;
        const provider = input.provider;
        let content = provider ?? {};
        let title = 'title' in input ? input.title ?? '' : '';
        if (input.contentArtifactId !== undefined) {
            step = 'provider_content_read';
            const opened = readDeploymentTargetLinkForHost(input,
                await runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => host.artifacts.read(input.contentArtifactId, {
                    signal: context.signal, prepareRecipients: false, includeSharedAudience: false,
                    allowHostedDeploymentRead: context.authority !== 'account_automation',
                    authorizationHeaders: host.artifactAuthorization(context) })), context,
                { id: input.environmentId, owner: current.environment.owner });
            if (!opened.ok) throw createActionExecuteFailureError({ ok: false, errorCode: opened.error, error: opened.error });
            if (opened.content.providerResourceOrigin === undefined) {
                await carryShares(input.contentArtifactId);
                return input;
            }
            content = normalizeDeploymentTargetLinkOriginV1(opened.content);
            title = opened.title;
        }
        if (input.provider !== undefined) {
            const existing = await readExistingTargetLink(input, current.environment.owner, context, host, next => { step = next; });
            if (existing) return existing;
        }
        let secretMark: string | undefined;
        // A computer needs no mark: its secrets are sealed to it. A link that names only its target id says no source.
        if (input.source?.kind === 'plugin') {
            step = 'environment_read';
            const { contentArtifactId } = current.environment;
            const opened = readDeploymentEnvironmentContentForHost(current.environment, await runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () =>
                contentArtifactId === null ? Promise.resolve(null) : host.artifacts.read(contentArtifactId, { signal: context.signal, prepareRecipients: false, includeSharedAudience: false,
                    allowHostedDeploymentRead: context.authority !== 'account_automation', authorizationHeaders: host.artifactAuthorization(context) })), context);
            if (opened.ok && opened.content.secretAnchor) secretMark = environmentSecretMarkV1(opened.content.secretAnchor, 'target');
        }
        step = 'content_publish';
        const binding = context.externalActionExecutionAuthorization?.binding;
        const admission = binding?.deploymentLinkAdmission;
        if (binding?.actionId === 'deployments.targets.link' && !admission) {
            throw createActionExecuteFailureError({ ok: false, errorCode: 'deployment_content_unavailable', error: 'deployment_content_unavailable' });
        }
        const created = await runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => createDeploymentArtifactForHost({
            artifacts: host.artifacts, owner: current.environment.owner, projectSourceId: current.environment.projectSourceId, environmentId: input.environmentId, ...(secretMark ? { secretMark } : {}), assertCurrent: () => host.assertCurrent(context), publication: 'create',
            content: { ...(binding?.actionId === 'deployments.targets.link' && admission
                    ? { artifactId: createDeploymentLinkContentArtifactIdV1({ ...binding, deploymentLinkAdmission: admission }) } : {}),
        header: { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, title },
                body: JSON.stringify(content), signal: context.signal,
                beforeWrite: () => host.assertCurrent(context), authorizationHeaders: host.artifactAuthorization(context) },
        }));
        await carryShares(created.artifactId);
        step = 'prepared_input';
        return buildDeploymentTargetLinkInputV1(input, created);
    } catch (cause) {
        throw new TargetLinkPreparationError(step, cause);
    }
}
