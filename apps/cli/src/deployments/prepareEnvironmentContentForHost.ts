import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { storedDeploymentCodeDefinitionV1 } from '@happier-dev/protocol/deployments/storedAppInputV1';
import axios from '@/api/client/credentialAxios';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import { DeploymentEnvironmentGetInputV1Schema, DeploymentEnvironmentGetResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import {
    applyDeploymentServiceDefinitionEditV1,
    omitDeploymentEnvironmentPrivateContentPatchV1,
} from '@happier-dev/protocol/deployments/deploymentEnvironmentContentPatchV1';
import { applyEnvironmentSecretBindingsPatchV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import { applyDeploymentTelemetryFunnelPatchV1 } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import type { ActionExecutorContext, DeploymentActionIdV1, DeploymentEnvironmentCreateInputV1,
    DeploymentEnvironmentUpdateInputV1 } from '@happier-dev/protocol';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { resolveDeploymentStoredDefinitionRevisionV1, applyOwnServerEnvironmentConfigurationPatchV1, reconcileDeploymentRemovedDataServicesV1, type DeploymentEnvironmentDefinitionV1, type DeploymentEnvironmentContentV1 } from '@happier-dev/deployments/contracts/v1';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { StoredCredentials } from '@/persistence';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { bindHomeDomainHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainHttpBinding';
import { admitPreviewEnvironmentForHost, prepareProposedPreviewForkEligibilityForHost,
    readAdmittedPreviewForkEligibilityForHost, refusePreviewForkEligibilityForHost } from './previewAdmissionForHost';
import type { DeploymentEnvironmentListInputV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readDeploymentEnvironmentContentForHost, readDeploymentEnvironmentForHost } from './readEnvironmentForHost';
import { createDeploymentArtifactForHost } from './createArtifactForHost';
import { projectDeploymentException, projectDeploymentFailure, readHomeStorageRefusal } from './deploymentFailure';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { createDeploymentEnvironmentContentArtifactIdV1,
    isDeploymentEnvironmentUpdateNativeAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readHostAdmittedReviewedChildRoleV1, readHostAdmittedReviewedChildV1, readHostReviewedParentV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { MACHINE_SERVICE_ADOPT_ACTION_ID, MACHINE_SERVICE_ADOPT_CREATE_ROLE_V1 } from '@happier-dev/protocol/local/services/actionIdsV1';
import { isAdmittedTelemetryFunnelUpdate } from './deploymentDefinitionAdmission';

type LoadedEnvironment = Extract<import('zod/mini').infer<typeof DeploymentEnvironmentGetResultV1Schema>, { ok: true }>;
export type PreparedEnvironmentBindingContent = Readonly<{
    loaded: LoadedEnvironment;
    currentContent: DeploymentEnvironmentContentV1;
    nextContent: DeploymentEnvironmentContentV1;
}>;

export type DeploymentEnvironmentContentPreparation = Readonly<{
    actionId: 'deployments.environments.create' | 'deployments.environments.update';
    input: DeploymentEnvironmentCreateInputV1 | DeploymentEnvironmentUpdateInputV1;
    context: ActionExecutorContext;
    loaded?: LoadedEnvironment;
}>;
export type DeploymentEnvironmentContentPreparationResult = ActionExecuteFailure | Readonly<{
    input: DeploymentEnvironmentUpdateInputV1;
    authoredInputDigest?: string;
    bindingContent?: PreparedEnvironmentBindingContent;
}> | null;

/** Create/edit and deploy share P41's source policy; storage never parses Compose. */
export function createPrepareEnvironmentContentForHost(host: Readonly<{
    credentials: StoredCredentials;
    accountArtifacts?: ReturnType<typeof createCredentialedAccountArtifactStore>;
    serverHttpBaseUrl: string;
    listEnvironments?(input: DeploymentEnvironmentListInputV1, context: ActionExecutorContext): Promise<unknown>;
    resolveRequestHeaders(context: ActionExecutorContext, actionId: DeploymentActionIdV1,
        request: Readonly<{ method: string; path: string; body?: unknown }>):
        Readonly<Record<string, string>> | null | Promise<Readonly<Record<string, string>> | null>;
}>) {
    const artifacts = host.accountArtifacts ?? createCredentialedAccountArtifactStore(host.credentials);
    return async (request: DeploymentEnvironmentContentPreparation): Promise<DeploymentEnvironmentContentPreparationResult> => {
        try {
            const { admitStoredComposeDefinition, normalizeStoredComposeDefinitionInput } = await import('@/workspaces/projectSetup/nativeComposeSource');
            request.context.signal?.throwIfAborted();
            const open = (id: string, expectedOwner?: ArtifactOwnerV1) => runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => artifacts.read(id, {
                signal: request.context.signal, prepareRecipients: false, includeSharedAudience: false, ...(expectedOwner ? { expectedOwner } : {}),
                allowHostedDeploymentRead: request.context.authority !== 'account_automation',
                authorizationHeaders: async transport => {
                    const headers = await host.resolveRequestHeaders(request.context, request.actionId, transport);
                    if (!headers) throw createActionExecuteFailureError({ ok: false, errorCode: 'action_forbidden', error: 'action_forbidden' });
                    return headers;
                },
            }));
            const readMetadata = async (environmentId: string) => {
                const transport = getActionSpec('deployments.environments.get').serverTransport;
                if (!transport) throw createActionExecuteFailureError({ ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' });
                const wire = bindHomeDomainHttpRequestV1({ transport, inputSchema: DeploymentEnvironmentGetInputV1Schema,
                    input: { serverId: request.context.externalActionExecutionAuthorization?.binding.serverIdentityId
                        ?? request.input.serverId, environmentId } });
                // Composed preparation uses the selected Environment's read Action.
                // A root writer retains its original create/update purpose.
                const admittedRoot = request.context.externalActionExecutionAuthorization?.binding.actionId;
                const metadataActionId = admittedRoot !== undefined && admittedRoot !== request.actionId
                    ? 'deployments.environments.get' : request.actionId;
                const headers = await host.resolveRequestHeaders(request.context, metadataActionId, wire);
                if (!headers) throw createActionExecuteFailureError({ ok: false, errorCode: 'action_forbidden', error: 'action_forbidden' });
                const response = await axios.request<unknown>({ method: wire.method, url: `${host.serverHttpBaseUrl}${wire.path}`,
                    headers, signal: request.context.signal, validateStatus: () => true });
                const storageRefusal = readHomeStorageRefusal(response);
                if (storageRefusal) throw createActionExecuteFailureError(storageRefusal);
                const loaded = DeploymentEnvironmentGetResultV1Schema.parse(response.data);
                if (!loaded.ok) throw createActionExecuteFailureError({ ok: false, errorCode: loaded.error, error: loaded.error });
                return loaded;
            };
            const updateInput = request.actionId === 'deployments.environments.update' && 'environmentId' in request.input
                ? request.input : undefined;
            const loadedUpdate = updateInput ? request.loaded ?? await readMetadata(updateInput.environmentId) : undefined;
            if (updateInput && loadedUpdate && (loadedUpdate.environment.id !== updateInput.environmentId
                || loadedUpdate.environment.revision !== updateInput.expectedRevision))
                return { ok: false, errorCode: 'deployment_conflict', error: 'deployment_conflict' };
            const artifact = await open(request.input.contentArtifactId);
            let candidate = readDeploymentEnvironmentContentForHost(loadedUpdate
                ? { ...request.input, owner: loadedUpdate.environment.owner } : request.input, artifact, request.context);
            if (!candidate.ok) return projectDeploymentFailure(candidate.error, candidate);
            // Create cannot bypass the existing binding and backup update writers,
            // including in E2EE mode where the server cannot inspect these leaves.
            if (request.actionId === 'deployments.environments.create'
                && (candidate.content.bindings.length > 0 || candidate.content.backup !== undefined
                    || candidate.content.ingress !== undefined || candidate.content.eventsPublicKey !== undefined))
                return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
            let confirmedInTemplate: DeploymentEnvironmentContentV1['confirmedSecretRecipients'];
            if (request.actionId === 'deployments.environments.create' && 'purpose' in request.input
                && request.input.purpose === 'preview') {
                const preview = request.input.preview;
                if (!preview) return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                const expectedOwner = candidate.content.previewTemplateOwner;
                const { fork } = await admitPreviewEnvironmentForHost({ content: candidate.content,
                    templateEnvironmentId: preview.templateEnvironmentId, expectedTemplateRevision: preview.expectedTemplateRevision }, {
                    readTemplate: async environmentId => {
                        const template = await readDeploymentEnvironmentForHost({ environmentId, context: request.context,
                            ...(expectedOwner ? { expectedOwner } : {}) }, {
                            open: id => open(id, expectedOwner), assertCurrent: async () => { request.context.signal?.throwIfAborted(); },
                            readMetadata: () => readMetadata(environmentId),
                        });
                        confirmedInTemplate = template.content.confirmedSecretRecipients;
                        return template;
                    },
                });
                if (fork) confirmedInTemplate = undefined;
            }
            // A new Environment only knows the Team computers its template knows.
            if (request.actionId === 'deployments.environments.create' && candidate.content.confirmedSecretRecipients
                && !isDeepStrictEqual(candidate.content.confirmedSecretRecipients, confirmedInTemplate))
                return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
            const storagePatch = updateInput ? omitDeploymentEnvironmentPrivateContentPatchV1(updateInput.patch ?? {}) : undefined;
            const hasPrivatePatch = updateInput !== undefined && !isDeepStrictEqual(updateInput.patch ?? {}, storagePatch);
            let currentContent: DeploymentEnvironmentContentV1 | undefined;
            let previousDefinition: DeploymentEnvironmentDefinitionV1 | undefined;
            const definitionInput = updateInput?.patch?.definition;
            const serviceEditInput = updateInput?.patch?.serviceEdit;
            let preparedContent: Readonly<{ input: DeploymentEnvironmentUpdateInputV1;
                environment: Awaited<ReturnType<typeof readMetadata>>['environment'] }> | undefined;
            if (loadedUpdate && 'environmentId' in request.input) {
                const loaded = loadedUpdate;
                const { contentArtifactId: currentArtifactId } = loaded.environment;
                const currentReference = request.input.contentArtifactId === currentArtifactId
                    && request.input.contentHeaderVersion === loaded.environment.contentHeaderVersion
                    && request.input.contentBodyVersion === loaded.environment.contentBodyVersion;
                const previous = currentReference ? candidate
                    : readDeploymentEnvironmentContentForHost(loaded.environment, currentArtifactId === request.input.contentArtifactId
                        ? artifact : currentArtifactId === null ? null : await open(currentArtifactId), request.context);
                if (!previous.ok) return projectDeploymentFailure(previous.error, previous);
                currentContent = previous.content;
                previousDefinition = previous.content.definition;
                let desiredTemplate = previous.content.template;
                let desiredOwnServer = previous.content.ownServer;
                let desiredPreviewTemplate = previous.content.previewTemplate;
                let desiredTelemetryFunnel = previous.content.telemetryFunnel;
                let desiredSavedHealthWatcherPins = previous.content.savedHealthWatcherPins;
                const watcherPin = request.input.patch?.savedHealthWatcherPin;
                if (watcherPin) {
                    if (!currentReference) return { ok: false, errorCode: 'deployment_conflict', error: 'deployment_conflict' };
                    const pins = desiredSavedHealthWatcherPins ?? [];
                    const existing = pins.find(pin => pin.machineId === watcherPin.machineId && pin.installationId === watcherPin.installationId);
                    if (!isDeepStrictEqual(existing, watcherPin)) {
                        desiredSavedHealthWatcherPins = [...pins.filter(pin => pin !== existing), watcherPin];
                        candidate = { ...candidate, content: { ...candidate.content, savedHealthWatcherPins: desiredSavedHealthWatcherPins } };
                        preparedContent = { input: request.input, environment: loaded.environment };
                    }
                }
                const funnelPatch = request.input.patch?.telemetryFunnel;
                if (funnelPatch) {
                    const updated = currentReference && applyDeploymentTelemetryFunnelPatchV1(desiredTelemetryFunnel, funnelPatch);
                    if (!updated)
                        return { ok: false, errorCode: 'deployment_conflict', error: 'deployment_conflict' };
                    desiredTelemetryFunnel = updated;
                    candidate = { ...candidate, content: { ...candidate.content, telemetryFunnel: desiredTelemetryFunnel } };
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
                const bindingPatch = request.input.patch?.bindings;
                if (bindingPatch?.set.some(binding => binding.source.kind === 'secret' && binding.source.ref === 'person_selects'))
                    return { ok: false, errorCode: 'client_required', error: 'client_required' };
                const desiredBindings = bindingPatch ? applyEnvironmentSecretBindingsPatchV1(previous.content.bindings,
                    bindingPatch, randomUUID, { railpack: definitionInput === undefined
                        && previousDefinition.kind === 'repository' && previousDefinition.railpack !== undefined })
                    : previous.content.bindings;
                if (bindingPatch) {
                    if (!currentReference) return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                    candidate = { ...candidate, content: { ...candidate.content, bindings: desiredBindings } };
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
                const railpack = request.input.patch?.railpack;
                if (railpack !== undefined) {
                    if (!currentReference || definitionInput !== undefined
                        || previousDefinition.kind !== 'repository' || previousDefinition.railpack === undefined)
                        return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                    candidate = { ...candidate, content: { ...candidate.content, definition: { ...previousDefinition, railpack } } };
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
                const ingress = request.input.patch?.ingress;
                const desiredIngress = ingress === undefined ? previous.content.ingress : ingress ?? undefined;
                if (!isDeepStrictEqual(candidate.content.ingress, desiredIngress)) {
                    if (!currentReference || ingress === undefined) return { ok: false, errorCode: 'deployment_invalid',
                        error: 'deployment_invalid (deployment.environment.ingress_content_mismatch)',
                        details: { requiredFact: 'preparedEnvironmentIngress' } };
                    candidate = { ...candidate, content: { ...candidate.content, ingress: desiredIngress } };
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
                if (definitionInput?.from === 'repository' || definitionInput?.from === 'folder') {
                    // Another branch, file or build of the same code; the Environment keeps its kind of Source.
                    if (!currentReference || previousDefinition.kind !== definitionInput.from)
                        return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                    candidate = { ...candidate, content: { ...candidate.content, definition: storedDeploymentCodeDefinitionV1(definitionInput) } };
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
                let resolvedDefinitionInput = definitionInput?.from === 'repository' || definitionInput?.from === 'folder'
                    ? undefined : definitionInput;
                if (serviceEditInput !== undefined) {
                    if (!currentReference || definitionInput !== undefined || previousDefinition.kind !== 'stored') {
                        return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                    }
                    const merged = await applyDeploymentServiceDefinitionEditV1(previousDefinition.document, serviceEditInput);
                    if (!merged.ok) return { ok: false, errorCode: merged.error, error: merged.error, details: { reason: merged.reason } };
                    resolvedDefinitionInput = {
                        from: 'compose',
                        document: merged.document,
                        profiles: previousDefinition.profiles,
                        services: previousDefinition.services,
                        ...(previousDefinition.primaryService ? { primaryService: previousDefinition.primaryService } : {}),
                        ...(previousDefinition.publicFiles ? { publicFiles: previousDefinition.publicFiles } : {}),
                    };
                }
                if (resolvedDefinitionInput !== undefined) {
                    if (!currentReference) return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                    const definition = await normalizeStoredComposeDefinitionInput(resolvedDefinitionInput);
                    const contentRevision = resolveDeploymentStoredDefinitionRevisionV1(previousDefinition, definition);
                    if (contentRevision === null) return { ok: false, errorCode: 'deployment_conflict', error: 'deployment_conflict' };
                    const desiredDefinition = { ...definition, contentRevision };
                    if (!isDeepStrictEqual(candidate.content.definition, desiredDefinition)) {
                        candidate = { ...candidate, content: await reconcileDeploymentRemovedDataServicesV1(candidate.content, desiredDefinition) };
                        desiredTemplate = candidate.content.template;
                        desiredOwnServer = candidate.content.ownServer;
                        preparedContent = { input: request.input, environment: loaded.environment };
                    }
                }
                const desiredBackup = resolvedDefinitionInput === undefined ? previous.content.backup : candidate.content.backup;
                const ownServerPatch = request.input.patch?.ownServer;
                if (ownServerPatch) {
                    desiredOwnServer = applyOwnServerEnvironmentConfigurationPatchV1(desiredOwnServer, ownServerPatch);
                    if (!isDeepStrictEqual(candidate.content.ownServer, desiredOwnServer)) {
                        if (!currentReference) return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                        candidate = { ...candidate, content: { ...candidate.content, ownServer: desiredOwnServer } };
                        preparedContent = { input: request.input, environment: loaded.environment };
                    }
                }
                const retainedDeployments = request.input.patch?.retainPreviousDeployments;
                if (retainedDeployments !== undefined && candidate.content.retainPreviousDeployments !== retainedDeployments) {
                    if (!currentReference) return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                    candidate = { ...candidate, content: { ...candidate.content, retainPreviousDeployments: retainedDeployments } };
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
                const previewTemplate = request.input.patch?.previewTemplate;
                if (previewTemplate !== undefined) {
                    if (!currentReference) return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                    desiredPreviewTemplate = previewTemplate ?? undefined;
                    candidate = { ...candidate, content: { ...candidate.content, previewTemplate: desiredPreviewTemplate } };
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
                if (desiredPreviewTemplate?.enabled && desiredPreviewTemplate.forkPreviews === 'approveEachCommit') {
                    const forkEligibility = readAdmittedPreviewForkEligibilityForHost(request.context, loaded.environment)
                        ?? await prepareProposedPreviewForkEligibilityForHost(request.input, loaded,
                            desiredPreviewTemplate.runtimeTargetLinkId,
                            input => host.listEnvironments ? host.listEnvironments(input, request.context) : Promise.resolve(null));
                    if (forkEligibility.kind !== 'eligible') return refusePreviewForkEligibilityForHost(forkEligibility);
                }
                // This check owns opened content in both Account modes. An E2EE
                // server cannot inspect this private leaf on the client's behalf.
                if (!isDeepStrictEqual(desiredTemplate, candidate.content.template)
                    || !isDeepStrictEqual(desiredOwnServer, candidate.content.ownServer)
                    || !isDeepStrictEqual(desiredPreviewTemplate, candidate.content.previewTemplate)
                    || !isDeepStrictEqual(desiredTelemetryFunnel, candidate.content.telemetryFunnel)
                    || !isDeepStrictEqual(desiredSavedHealthWatcherPins, candidate.content.savedHealthWatcherPins)
                    || !isDeepStrictEqual(previous.content.confirmedSecretRecipients, candidate.content.confirmedSecretRecipients)
                    || !isDeepStrictEqual(previous.content.secretAnchor, candidate.content.secretAnchor)
                    || previous.content.eventsPublicKey !== candidate.content.eventsPublicKey
                    || !isDeepStrictEqual(previous.content.previewProvenance, candidate.content.previewProvenance)
                    || !isDeepStrictEqual(desiredBackup, candidate.content.backup)
                    || !isDeepStrictEqual(desiredBindings, candidate.content.bindings))
                    return { ok: false, errorCode: 'deployment_invalid', error: 'deployment_invalid' };
                // Signed private authoring must publish its invocation's Artifact,
                // including when the selected content is already current.
                if (request.context.externalActionExecutionAuthorization && hasPrivatePatch) {
                    preparedContent = { input: request.input, environment: loaded.environment };
                }
            }
            // Authored source already passed the same admission and revision owners above.
            if (candidate.content.definition.kind === 'stored' && definitionInput === undefined && serviceEditInput === undefined) {
                if (candidate.content.definition.contentRevision !== resolveDeploymentStoredDefinitionRevisionV1(previousDefinition, candidate.content.definition)) {
                    return { ok: false, errorCode: 'deployment_conflict', error: 'deployment_conflict' };
                }
                if (previousDefinition?.kind !== 'stored' || previousDefinition.contentRevision !== candidate.content.definition.contentRevision) {
                    // Adopt admits the captured source before publishing this exact Create input.
                    const admittedAdoption = request.actionId === 'deployments.environments.create'
                        && readHostAdmittedReviewedChildRoleV1(request.context, request.actionId, request.input) === MACHINE_SERVICE_ADOPT_CREATE_ROLE_V1
                        && readHostReviewedParentV1(request.context)?.actionId === MACHINE_SERVICE_ADOPT_ACTION_ID;
                    if (!admittedAdoption) await admitStoredComposeDefinition(candidate.content.definition);
                }
            }
            request.context.signal?.throwIfAborted();
            let preparedInput = hasPrivatePatch ? updateInput : undefined;
            const binding = request.context.externalActionExecutionAuthorization?.binding;
            const child = readHostAdmittedReviewedChildV1(request.context);
            const native = child?.actionId === request.actionId ? child.deploymentNativeAdmission : binding?.deploymentNativeAdmission;
            if (preparedContent) {
                const prepared = preparedContent;
                const content = candidate.content;
                const telemetryFunnelRoot = request.actionId === 'deployments.environments.update'
                    && isAdmittedTelemetryFunnelUpdate(request.context, request.input);
                if (binding && !telemetryFunnelRoot && (binding.actionId !== request.actionId && child?.actionId !== request.actionId
                    || !isDeploymentEnvironmentUpdateNativeAdmissionV1(native)
                    || native.environmentId !== prepared.input.environmentId)) return { ok: false,
                    errorCode: 'action_forbidden', error: 'action_forbidden (deployment.environment.ingress_admission_missing)',
                    details: { requiredFact: 'admittedEnvironmentIngress' } };
                const candidateArtifactId = binding && isDeploymentEnvironmentUpdateNativeAdmissionV1(native)
                    ? createDeploymentEnvironmentContentArtifactIdV1({ ...binding, environmentId: native.environmentId })
                    : binding && telemetryFunnelRoot
                        ? createDeploymentEnvironmentContentArtifactIdV1({
                            ...binding, actionId: 'deployments.environments.update', environmentId: prepared.input.environmentId,
                        })
                        : undefined;
                const created = await runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => createDeploymentArtifactForHost({
                    artifacts, owner: prepared.environment.owner, projectSourceId: prepared.environment.projectSourceId, environmentId: prepared.input.environmentId, publication: 'create',
                    assertCurrent: async () => { request.context.signal?.throwIfAborted(); },
                    content: { ...(candidateArtifactId ? { artifactId: candidateArtifactId } : {}),
                        header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: content.name },
                        body: JSON.stringify(content), signal: request.context.signal,
                        beforeWrite: async () => { request.context.signal?.throwIfAborted(); },
                        authorizationHeaders: async transport => {
                            const headers = await host.resolveRequestHeaders(request.context, request.actionId, transport);
                            if (!headers) throw createActionExecuteFailureError({ ok: false, errorCode: 'action_forbidden', error: 'action_forbidden' });
                            return headers;
                        } },
                }));
                preparedInput = { ...prepared.input, contentArtifactId: created.artifactId,
                    contentHeaderVersion: created.revision.headerVersion, contentBodyVersion: created.revision.bodyVersion };
            }
            if (request.loaded && loadedUpdate && currentContent) preparedInput ??= updateInput;
            if (preparedInput) {
                const { previewWatcher: _watcher, ...storageInput } = preparedInput;
                return { input: { ...storageInput, patch: storagePatch ?? {} },
                    ...(loadedUpdate && currentContent ? { bindingContent: { loaded: loadedUpdate, currentContent, nextContent: candidate.content } } : {}),
                    ...(preparedContent && binding && isDeploymentEnvironmentUpdateNativeAdmissionV1(native)
                        ? { authoredInputDigest: native.inputDigest } : {}) };
            }
            return null;
        } catch (error) {
            return projectDeploymentException(error, { signal: request.context.signal });
        }
    };
}
