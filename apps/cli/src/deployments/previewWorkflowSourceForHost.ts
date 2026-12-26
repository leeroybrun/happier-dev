import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { WORKFLOW_RUN_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { refuseDeploymentArtifactRead } from '@/deployments/deploymentFailure';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import type { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { DeploymentEnvironmentGetResultV1Schema, DeploymentEnvironmentListResultV1Schema,
    DeploymentDomainListResultV1Schema, hasDeploymentReceiptContentV1, type DeploymentEnvironmentListInputV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { WorkflowInvocationListResultV1Schema, WorkflowRunGetResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { DeploymentTargetLinkProviderContentV1Schema } from '@happier-dev/protocol/plugins/contributions/deploymentTargetRolesV1';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readDeploymentTargetLinkForHost } from './readTargetLinkForHost';
import type { StoredCredentials } from '@/persistence';
import { sameScmHostingRepositoryIdentity } from '@happier-dev/protocol/scm/hostingRepositoryIdentity';
import type { WorkflowDefinitionV1 } from '@happier-dev/protocol/workflows';
import type { ArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import type { ResolvedContributionRegistry } from '@/plugins/projection/registry/types';
import { readDeploymentEnvironmentForHost } from './readEnvironmentForHost';
import { readDeploymentTargetV1 } from './targets/deploymentTargetCatalog';
import { preparePreviewWatchEndForHost } from './previewEnrollment';
import { recordFailureCause } from '@/diagnostics/recordFailureCause';
import { startsOnlyPreviewDatabase } from './previewDataProvision';
import { openDeploymentReceiptForHost, readDeploymentReceiptHistoryHeadersForHost } from './readReceiptForHost';
import { resolvePreviewWorkflowForHost, type PreviewTemplateRefForHost, type PreviewWorkflowForHostInput } from './previewWorkflowForHost';
import { readPreviewCloseWorkflowForHost } from './previewCloseWorkflowForHost';
import { readPreviewCopyReadinessForHost, readPreviewUnfinishedCreationForHost } from './previewCopyReadinessForHost';
import { preparePreviewNativeDataPlacementsForHost } from './templates/previewCreate';
import { readPreviewDomainForHost } from './previewDomainForHost';
import { readDeploymentDomainInventoryForHost } from './targets/ownServer/domainRouteSelection';

/** Account reads use the same Action transport and Artifact codecs as native preparation. */
export async function resolveDeploymentPreviewWorkflowSourceForHost(input: Pick<PreviewWorkflowForHostInput,
    'templateRef' | 'event' | 'occurrenceKey' | 'sourceEnrollment' | 'readCurrentPullRequest' | 'expectedHeadSha' | 'expectedOwner'> & Readonly<{
    executor: Pick<ReturnType<typeof createActionExecutor>, 'execute'>;
    credentials: StoredCredentials; serverHttpBaseUrl: string;
    contributes: ResolvedContributionRegistry; signal?: AbortSignal;
}>) {
    const context: ActionExecutorContext = { surface: 'cli', authority: 'account_automation',
        actionCaller: { kind: 'host' }, accountMadeRunContentOnly: true, ...(input.signal ? { signal: input.signal } : {}) };
    const artifacts = createCredentialedAccountArtifactStore(input.credentials);
    const open = (artifactId: string, expectedOwner?: ArtifactOwnerV1) => runWithServerHttpBaseUrl(input.serverHttpBaseUrl, () => artifacts.read(artifactId,
        { prepareRecipients: false, includeSharedAudience: false, allowHostedDeploymentRead: false, ...(expectedOwner ? { expectedOwner } : {}), ...(input.signal ? { signal: input.signal } : {}) }));
    const readEnvironment = (reference: PreviewTemplateRefForHost, expectedOwner?: ArtifactOwnerV1) => readDeploymentEnvironmentForHost({ environmentId: reference.environmentId, context,
        ...(expectedOwner ? { expectedOwner } : {}) }, {
        readMetadata: async ({ environmentId }) => {
            const result = await input.executor.execute('deployments.environments.get', { serverId: reference.serverId, environmentId }, context);
            if (!result.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode }), { cause: result });
            const detail = DeploymentEnvironmentGetResultV1Schema.parse(result.result);
            if (!detail.ok) throw createActionExecuteFailureError({ ok: false, errorCode: detail.error, error: detail.error });
            return detail;
        }, open: artifactId => open(artifactId, expectedOwner), assertCurrent: async () => { input.signal?.throwIfAborted(); },
    });
    /** The Home lists candidates; only a child whose own content names this template and pull request is its preview. */
    const readPreviewChild = async (environmentId: string) => {
        const child = await readEnvironment({ serverId: input.templateRef.serverId, environmentId }, input.expectedOwner);
        const provenance = child.content.previewProvenance;
        return provenance?.templateEnvironmentId === input.templateRef.environmentId && provenance.pullRequestId === input.event.id
            && sameScmHostingRepositoryIdentity(provenance.repository, input.event.baseRepository) ? child : null;
    };
    const readFirstPreviewChild = async (candidates: readonly Readonly<{ id: string }>[]) => {
        for (const candidate of candidates) {
            const child = await readPreviewChild(candidate.id);
            // Once previews run elsewhere, the earlier one takes no more commits; it goes when the pull request closes.
            if (child && child.content.previewProvenance?.runtimeTargetLinkId === selectedTemplate?.content.previewTemplate?.runtimeTargetLinkId) return child;
        }
        return null;
    };
    const readEnvironments = async (selection: Omit<DeploymentEnvironmentListInputV1, 'serverId' | 'cursor'>) => {
        type Page = Extract<ReturnType<typeof DeploymentEnvironmentListResultV1Schema.parse>, { ok: true }>;
        const environments: Page['items'] = [];
        const serving: NonNullable<Page['servingDeployments']> = [];
        let complete = true;
        let cursor: string | undefined;
        do {
            const result = await input.executor.execute('deployments.environments.list', { ...selection,
                serverId: input.templateRef.serverId, ...(cursor ? { cursor } : {}) }, context);
            if (!result.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode }), { cause: result });
            const page = DeploymentEnvironmentListResultV1Schema.parse(result.result);
            if (!page.ok) throw createActionExecuteFailureError({ ok: false, errorCode: page.error, error: page.error });
            environments.push(...page.items);
            serving.push(...page.servingDeployments ?? []);
            complete &&= page.coverage === 'complete';
            cursor = page.nextCursor ?? undefined;
        } while (cursor);
        return { environments, serving, complete };
    };
    let activeChildPage: ReturnType<typeof readEnvironments> | undefined;
    const childSelection = { previewRepository: input.event.baseRepository,
        previewPullRequestIds: [input.event.id], previewTemplateEnvironmentId: input.templateRef.environmentId };
    const readActiveChildren = () => activeChildPage ??= readEnvironments({ ...childSelection, projection: 'previewHead' });
    const readChildren = async (includeDeleted = false) => (await (includeDeleted
        ? readEnvironments({ ...childSelection, includeDeleted: true }) : readActiveChildren())).environments;
    /** The app itself, not only its database: it deploys onto finished data, so a preview that serves it has nothing left to copy. */
    const servesApp = (receipt: Awaited<ReturnType<typeof readEnvironments>>['serving'][number], environment: Readonly<{ id: string; runtimeTargetLinkId?: string | null }>) =>
        receipt.environmentId === environment.id && receipt.targetLinkId === environment.runtimeTargetLinkId
        && !startsOnlyPreviewDatabase(receipt);
    const readCompanions = async (environmentId: string) =>
        (await readEnvironments({ previewCompanionOfEnvironmentId: environmentId })).environments;
    let selectedTemplate: Awaited<ReturnType<typeof readEnvironment>> | undefined;
    const readInvocations = async (request: Readonly<{ runId: string; cursor?: string }>) => {
        const result = await input.executor.execute('workflow.run.invocations.list', { ...request, includeContent: true }, context);
        if (!result.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode }), { cause: result });
        return WorkflowInvocationListResultV1Schema.parse(result.result);
    };
    const readCreationRun = async (runId: string) => {
        const result = await input.executor.execute(WORKFLOW_RUN_GET_ACTION_ID_V1, { runId, includeUsage: false }, context);
        if (!result.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode }), { cause: result });
        return WorkflowRunGetResultV1Schema.parse(result.result);
    };
    /** Previews that are off need the watch only until their last open one closes. */
    const readWatchEnd = async (close: WorkflowDefinitionV1) => {
        try {
            const template = await readEnvironment(input.templateRef, input.expectedOwner);
            if (template.content.previewTemplate?.enabled) return undefined;
            const open = await readEnvironments({ previewTemplateEnvironmentId: input.templateRef.environmentId });
            if (!open.complete || open.environments.some(environment => environment.previewPullRequestId !== input.event.id)) return undefined;
            const listed = await input.executor.execute('workflow.trigger.list', { deploymentPreviewEnrollment: input.templateRef }, context);
            if (!listed.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: listed.errorCode, error: listed.errorCode }), { cause: listed });
            return preparePreviewWatchEndForHost(listed.result, close.blocks);
        } catch (error) {
            // Removing the preview comes first; the watch stays and reads on.
            input.signal?.throwIfAborted();
            recordFailureCause(error, 'deployment.preview.watch_end');
            return undefined;
        }
    };
    return resolvePreviewWorkflowForHost({ templateRef: input.templateRef, event: input.event, occurrenceKey: input.occurrenceKey,
        ...(input.expectedHeadSha === undefined ? {} : { expectedHeadSha: input.expectedHeadSha }),
        ...(input.expectedOwner ? { expectedOwner: input.expectedOwner } : {}),
        sourceEnrollment: input.sourceEnrollment, readCurrentPullRequest: input.readCurrentPullRequest,
        readEnvironment: async reference => { selectedTemplate = await readEnvironment(reference, input.expectedOwner); return selectedTemplate; },
        readTargetLink: async ({ targetLinkId }) => {
            const header = selectedTemplate?.targetLinks.find(link => link.id === targetLinkId);
            if (!selectedTemplate || !header) throw createActionExecuteFailureError({ ok: false, errorCode: 'target_mismatch', error: 'target_mismatch' });
            const opened = readDeploymentTargetLinkForHost(header, header.contentArtifactId === null ? null : await open(header.contentArtifactId, input.expectedOwner), context,
                selectedTemplate.environment);
            if (!opened.ok) return refuseDeploymentArtifactRead(opened);
            return { header, provider: DeploymentTargetLinkProviderContentV1Schema.parse(opened.content) };
        },
        readTargetDeclaration: async source => readDeploymentTargetV1(source, input.contributes.deploymentTargets),
        readPreviewDomain: request => readPreviewDomainForHost(request, {
            readMetadata: async operand => {
                const result = await input.executor.execute('deployments.domains.get', operand, context);
                if (!result.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode }), { cause: result });
                return result.result;
            }, open,
        }),
        readNativeDataPlacements: request => preparePreviewNativeDataPlacementsForHost({ ...request, context }, {
            credentials: input.credentials, serverHttpBaseUrl: input.serverHttpBaseUrl,
        }),
        readServingHead: async () => {
            const { environments, serving } = await readActiveChildren();
            const runtimeTargetLinkId = selectedTemplate?.content.previewTemplate?.runtimeTargetLinkId;
            const child = environments.find(environment => environment.previewTargetLinkId === runtimeTargetLinkId);
            const deployment = child && serving.find(receipt => servesApp(receipt, child));
            return deployment?.previewHead?.deployedSha ?? null;
        },
        readExistingPreview: async () => {
            const child = await readFirstPreviewChild(await readChildren());
            if (!child) return null;
            const existing = child.environment;
            const [companion, domains] = await Promise.all([
                readCompanions(existing.id).then(readFirstPreviewChild),
                selectedTemplate?.content.previewTemplate?.domain
                    ? readDeploymentDomainInventoryForHost({ serverId: input.templateRef.serverId,
                        environmentId: existing.id, signal: input.signal, list: async query => {
                            const result = await input.executor.execute('deployments.domains.list', query, context);
                            if (!result.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode }), { cause: result });
                            return DeploymentDomainListResultV1Schema.parse(result.result);
                        } }) : Promise.resolve(undefined),
            ]);
            if (domains && domains.kind !== 'ready') throw createActionExecuteFailureError({ ok: false, errorCode: domains.reason, error: domains.reason });
            const domain = domains?.kind === 'ready' ? domains.domains.find(domain => domain.id === existing.id) : undefined;
            const ready = (await readActiveChildren()).serving.some(receipt => servesApp(receipt, existing)) || await readPreviewCopyReadinessForHost(child, { readInvocations,
                readCreationDefinition: async runId => (await readCreationRun(runId)).definition }, companion);
            const unfinished = ready ? undefined : await readPreviewUnfinishedCreationForHost(child, { readInvocations,
                readCreationState: async runId => (await readCreationRun(runId)).run.state });
            return { environment: existing, bindings: child.content.bindings,
                dataVariables: [child, companion].flatMap(row => row?.content.template?.data ?? []).flatMap(data => Object.values(data.variables ?? {})),
                ...(domain ? { domainRevision: domain.revision } : {}),
                nativeData: ready ? 'ready' : 'incomplete', ...(unfinished ? { unfinished } : {}) };
        },
        readCloseDefinition: async () => {
            const close = await readPreviewCloseWorkflowForHost({
                readEnvironments: () => readChildren(true), readCompanions,
                readEnvironment: async environmentId => {
                    const child = await readPreviewChild(environmentId);
                    return child && { ...child, targetLinks: child.targetLinks.map(targetLink => ({ targetLink })) };
                },
                readInvocations,
                readDatabaseCleanup: async environment => {
                    const receipts = readDeploymentReceiptHistoryHeadersForHost({ environmentId: environment.id, readPage: async cursor => {
                        const result = await input.executor.execute('deployments.receipts.list', { serverId: input.templateRef.serverId,
                            environmentId: environment.id, operation: 'deploy', ...(cursor ? { cursor } : {}) }, context);
                        if (!result.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode }), { cause: result });
                        return result.result;
                    } });
                    for await (const receipt of receipts) {
                        if (receipt.targetLinkId !== environment.runtimeTargetLinkId || !startsOnlyPreviewDatabase(receipt)
                            || !hasDeploymentReceiptContentV1(receipt)) continue;
                        const { content } = await openDeploymentReceiptForHost(receipt, context, {
                            open: artifactId => open(artifactId, input.expectedOwner), assertCurrent: async () => { input.signal?.throwIfAborted(); } });
                        if (content.ownServer?.previewCleanup) return content.ownServer.previewCleanup;
                    }
                    return undefined;
                },
            });
            const watchEnd = close && await readWatchEnd(close);
            return watchEnd ? { ...close, blocks: [...close.blocks, watchEnd] } : close;
        },
    });
}
