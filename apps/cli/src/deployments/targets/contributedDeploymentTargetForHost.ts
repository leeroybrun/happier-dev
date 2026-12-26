import { randomUUID } from 'node:crypto';
import { settleDeploymentCleanup } from '@/deployments/settleDeploymentCleanup';
import { isPluginErrorData } from '@happier-dev/protocol/plugins/errors';
import { buildDeploymentTeardownInputV1 } from '@happier-dev/protocol/deployments/teardownInput';
import { DeploymentDeployInputV1Schema } from '@happier-dev/protocol/deployments/deploymentDeployIntentV1';
import { DeploymentObservationGetInputV1Schema, DeploymentObservationGetResultV1Schema,
    DeploymentReceiptObserveInputV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentTeardownDetachInputV1Schema, type DeploymentTeardownRequestInputV1 } from '@happier-dev/protocol/deployments/deploymentTeardownRequestV1';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import type { HostReviewedChildInvocationV1, HostReviewedChildrenPlanV1, HostReviewedChildrenPreparationV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { createActionExecuteFailureError, ActionApprovalRequestCreatedResultSchema, isActionOutcomeUnknownErrorCodeV1,
    type ActionExecuteFailure, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { carryActionFailureDiagnostic } from '@happier-dev/protocol/actions/executor/resultProjection';
import { deploymentInProgressStates, isDeploymentSettledV1, DeploymentProviderTeardownContentV1Schema, type DeploymentProviderTeardownContentV1, DeploymentPlatformContentV1Schema, resolveDeploymentSourceMethodV1, type DeploymentPlatformContentV1, type DeploymentContentV1, type DeploymentEnvironmentDetailV1, type DeploymentReceiptDetailV1, type DeploymentReceiptFailureV1 } from '@happier-dev/deployments/contracts/v1';
import { bindPlatformDeploymentReceipt, classifyAcceptedDeploymentObservationFailureV1, readPlatformDeploymentProgress } from '@happier-dev/deployments/platform';
import { readProviderDeploymentCancellationIdV1 } from '@happier-dev/deployments/contracts/v1';
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1, DEPLOYMENT_PROMOTE_ACTION_ID_V1, DEPLOYMENT_ROLLBACK_ACTION_ID_V1,
    DEPLOYMENT_ROOT_ACTION_ROLES_V1, isDeploymentRootActionRoleAdmittedV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { projectDeploymentReviewRevisionV1 } from '@happier-dev/protocol/deployments/deploymentReviewV1';
import { DEPLOYMENT_TEARDOWN_STEPS_V1 } from '@happier-dev/protocol/deployments/deploymentTeardownContentV1';
import { readDeploymentTargetDisplayNameV1, readPlatformResourceName, selectDeploymentTargetRemovalChoicesV1 } from '@happier-dev/deployments';
import type { DeploymentExecutionFailureDetailsV1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { DeploymentTargetFindPreviewInputV1Schema,
    DeploymentTargetRoleCommonInputV1Schema, DeploymentTargetRoleInputSchemasV1,
    DeploymentTargetRoleResultV1Schema, type DeploymentTargetFindPreviewInputV1,
    type DeploymentTargetRuntimeRoleV1 } from '@happier-dev/protocol/plugins/contributions/v2';
import { normalizeStrictJsonValue, sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { resolvePluginLocalizedStringV2Text, type PluginLocalizedStringV2 } from '@happier-dev/protocol/plugins/contributions/publicTypes';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { readResolvedActionContribution } from '@/plugins/projection/registry/actions';
import type { StablePluginEventsBroker } from '@/plugins/runtime/invocation/services/events';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { requireOpenedDeploymentEnvironmentForHost } from '../readEnvironmentForHost';
import { resolveRegistryConnectedAccountActionCredentialPurposeAuthorization } from '@/daemon/connectedServices/purposeBindings/deriveRegistryConnectedAccountPurposeAuthorizations';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import type { StoredCredentials } from '@/persistence';
import type { DaemonDeploymentCandidateRequest, DaemonDeploymentCandidateResult,
    DaemonDeploymentPreparationRequest, DaemonDeploymentPreparationResult } from '../createDaemonDeploymentActionDeps';
import type { DeploymentReceiptDispatchV1 } from '../createCliDeploymentActionDeps';
import type { OwnServerDeploymentTransition, OwnServerDeploymentTargetHostInput } from './ownServer/ownServerDeploymentTarget';
import { readDeploymentSourceIntentForHost } from '../readDeploymentSourceIntentForHost';
import { readDeploymentTargetV1 } from './deploymentTargetCatalog';
import { admitDeploymentTargetRoleForHost, type DeploymentTargetRoleEnvironment } from './admitDeploymentTargetRoleForHost';
import type { TargetLinkEnvironment } from '../readTargetLinkForHost';
import { projectDeploymentException, projectDeploymentFailure as failure, projectDeploymentReceiptFailure,
    readProviderTeardownAbsenceFailure } from '../deploymentFailure';
import { readDeploymentObservationTargetFailure } from '../readObservationForHost';
import { observePlatformDeploymentReceiptOnceForHost, type PlatformDeploymentObservationResult } from '../pendingDeploy';
import { resolveScmHostingRefForHost, type ExecuteScmSourceReadAction } from '@/scm/hostingProviders/resolveRefForHost';
import { DeploymentLogsReadSuccessV1Schema, type DeploymentLogsReadInputV1 } from '@happier-dev/protocol/deployments/deploymentReadsV1';
import { hasDeploymentReceiptContentV1, type DeploymentCancelInputV1, type DeploymentEnvironmentGetResultV1,
    type DeploymentReceiptHeaderV1, type DeploymentReceiptResultV1, type DeploymentTargetLinkHeaderV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentTargetLogsResultV1ProtocolSchema } from '@happier-dev/protocol/plugins/contributions/deploymentTargetRolesV1';
import { configuration } from '@/configuration';
import { resolveOwnServerDeploymentIdentityForHost } from './ownServer/paths';
import { openDeploymentStageLog, readDeploymentStageLogs, type DeploymentStageLogWriter } from './stageLog';

type ContributedReceiptContent = DeploymentPlatformContentV1 | DeploymentProviderTeardownContentV1;
const readContributedReceiptContent = (content: unknown): ContributedReceiptContent => {
    const teardown = DeploymentProviderTeardownContentV1Schema.safeParse(content);
    return teardown.success ? teardown.data : DeploymentPlatformContentV1Schema.parse(content);
};

function classifyContributedObservationFailure(result: ActionExecuteFailure) {
    const authored = isPluginErrorData(result.details) ? result.details : undefined;
    return classifyAcceptedDeploymentObservationFailureV1({
        code: result.errorCode,
        details: authored && 'details' in authored && authored.details !== undefined ? authored.details : result.details,
        retryable: authored?.retryable,
        httpStatus: result.failureCause?.httpStatus,
    });
}

type ContentReference = Pick<ReturnType<typeof DeploymentDeployInputV1Schema.parse>,
    'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'>;
type ScopeRequest = Readonly<{ environmentId: string; targetLinkId: string; context: ActionExecutorContext }>;
type EnvironmentMetadata = Extract<DeploymentEnvironmentGetResultV1, { ok: true }>;
type Role = Exclude<DeploymentTargetRuntimeRoleV1, 'create' | 'inspect' | 'link'>;
type SourceScope = Readonly<{
    common: Pick<ReturnType<typeof DeploymentTargetRoleCommonInputV1Schema.parse>, 'repositoryAccess'>;
    credentials: StoredCredentials;
    gitSource?: import('@happier-dev/deployments/contracts/v1').DeploymentRuntimeTargetV1['gitSource'];
    gitProviders?: readonly string[];
    assertCurrent(): Promise<void>;
}>;
type Host = Readonly<{
    credentials: StoredCredentials; serverId: string; serverHttpBaseUrl: string; machineId: string;
    resolveRequesterIdentity: import('../readDeploymentSourceIntentForHost').DeploymentSourceRequesterIdentityResolver;
    acquirePluginRuntimeRegistryLease?(): Promise<PluginRuntimeRegistryLease>;
    executeSourceReadAction?: ExecuteScmSourceReadAction;
    readEnvironment(request: Readonly<{ environmentId: string; targetLinkId?: string; context: ActionExecutorContext }>,
        metadata?: EnvironmentMetadata): Promise<DeploymentEnvironmentDetailV1>;
    readEnvironmentMetadata(request: Pick<ScopeRequest, 'environmentId' | 'context'>): Promise<EnvironmentMetadata>;
    readTargetLink(link: DeploymentTargetLinkHeaderV1, context: ActionExecutorContext, environment: TargetLinkEnvironment): Promise<DeploymentTargetRoleEnvironment['targetLinks'][number]>;
    readReceipt(request: Readonly<{ environmentId: string; deploymentId: string; context: ActionExecutorContext }>): Promise<DeploymentReceiptDetailV1>;
    readPreparedDeploymentContent(request: Readonly<{ input: ReturnType<typeof DeploymentDeployInputV1Schema.parse>; context: ActionExecutorContext }>):
        Promise<Readonly<{ ok: true; content: DeploymentContentV1 }> | ActionExecuteFailure>;
    assertCurrent(context: ActionExecutorContext): Promise<void>;
    createCandidate(request: Readonly<{ environment: DeploymentEnvironmentDetailV1; content: ContributedReceiptContent;
        context: ActionExecutorContext; targetLinkArtifactId: string; assertCurrent(): Promise<void> }>): Promise<ContentReference>;
    writeTransition(request: Omit<OwnServerDeploymentTransition, 'content'> & Readonly<{ content: ContributedReceiptContent }>):
        ReturnType<OwnServerDeploymentTargetHostInput['writeTransition']>;
}>;
const refuse = (code: string): never => { throw createActionExecuteFailureError({ ok: false, errorCode: code, error: code }); };
const deployRole = (method: 'gitIntegration' | 'upload'): Role => method === 'upload' ? 'uploadDeploy' : 'deploy';

function receiptFailureContent(content: ContributedReceiptContent, result: ActionExecuteFailure,
    fallbackPhase: DeploymentReceiptFailureV1['phase']): ContributedReceiptContent & { failure: DeploymentReceiptFailureV1 } {
    const failure = projectDeploymentReceiptFailure(result, fallbackPhase);
    if (failure.phase !== 'build') return { ...content, failure };
    const settledAtMs = Date.now();
    return { ...content, failure, steps: content.steps.map(step => step.id === 'build' && step.state === 'running'
        ? { ...step, state: 'failed', settledAtMs } : step) };
}

function observedReceiptContent(content: ContributedReceiptContent,
    observation: ReturnType<typeof DeploymentTargetRoleResultV1Schema.parse>): ContributedReceiptContent {
    const uploadProvenance = content.platform.observation.uploadProvenance ?? observation.uploadProvenance;
    const { failure: _previousFailure, ...retained } = content;
    const { failureCause, ...progress } = observation;
    const observed = { ...retained, steps: progress.steps ?? content.steps,
        platform: { ...content.platform, observation: { ...progress,
            ...(uploadProvenance ? { uploadProvenance } : {}) } } };
    if (!failureCause || (progress.state !== 'failed' && progress.state !== 'outcome_unknown')) return observed;
    const code = progress.state === 'failed' ? failureCause.errorCode ?? 'deployment_failed' : 'outcome_unknown';
    return receiptFailureContent(observed, { ok: false, errorCode: code, error: code,
        failureCause, effectAttempted: true }, 'observe');
}

function captureControllerBuildLog(content: ContributedReceiptContent, output: DeploymentStageLogWriter | undefined,
    includeEmpty = false): ContributedReceiptContent {
    return output && (includeEmpty || output.hasOutput)
        ? { ...content, platform: { ...content.platform, stageLogs: [output.provenance] } } : content;
}

/** The deployment factory consumes declared Actions; their existing executor owns placement and policy. */
export const deploymentTeardownDetachPreview = {
    summary: 'Detach this target link and keep any remote resources running. Their data and ongoing costs remain.',
};

export function createContributedDeploymentTargetForHost(host: Host) {
    function readRuntimeDescriptor(link: DeploymentTargetLinkHeaderV1, registry: PluginRuntimeRegistryLease['registry']['contributes']) {
        const descriptor = readDeploymentTargetV1(link.source, registry.deploymentTargets);
        if (!descriptor || descriptor.role !== 'runtime' || descriptor.targetKind !== link.targetKind)
            return refuse('deployment_target_role_unavailable');
        return descriptor;
    }

    function readRoleAction(descriptor: ReturnType<typeof readRuntimeDescriptor>, role: Role | 'link',
        registry: PluginRuntimeRegistryLease['registry']['contributes']) {
        const [group, leaf] = role.split('.');
        // The admitted runtime-role grammar owns which paths are leaves.
        type Reference = typeof descriptor.actions.deploy;
        const value = descriptor.actions[group as keyof typeof descriptor.actions];
        const reference = leaf
            ? (value as Readonly<Record<string, Reference | undefined>> | undefined)?.[leaf]
            : value as Reference | undefined;
        if (!reference || reference.kind !== 'plugin') return refuse('unsupported_action');
        const action = parseQualifiedPluginActionId(reference.actionId);
        if (!action) return refuse('deployment_target_role_unavailable');
        const declaration = readResolvedActionContribution(registry, action);
        const executionTarget = declaration?.admittedTarget?.declaration.execution.target;
        if (executionTarget !== 'account' && executionTarget !== 'daemon') return refuse('deployment_target_role_unavailable');
        return { action, declaration, executionTarget };
    }

    async function prepareVariablesSyncChild(request: Pick<ScopeRequest, 'environmentId' | 'context'>):
        Promise<HostReviewedChildrenPlanV1 | null> {
        // Review can plan from the Home headers. Only the admitted bindings
        // effect may open the private runtime Link for a telemetry write.
        const environment = await host.readEnvironmentMetadata(request);
        const link = environment.targetLinks.find(item => item.id === environment.environment.runtimeTargetLinkId);
        if (link?.source.kind !== 'plugin') return null;
        if (!host.acquirePluginRuntimeRegistryLease) return refuse('unsupported_action');
        const lease = await host.acquirePluginRuntimeRegistryLease();
        try {
            const role = 'variables.sync';
            const registry = lease.registry.contributes;
            const descriptor = readRuntimeDescriptor(link, registry);
            return { children: [{ action: readRoleAction(descriptor, role, registry).action, role }] };
        } finally { await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.contributed_target.cleanup'); }
    }

    async function withRole<T>(request: ScopeRequest, environment: DeploymentTargetRoleEnvironment, role: Role | 'link',
        run: (scope: SourceScope & Readonly<{
            common: ReturnType<typeof DeploymentTargetRoleCommonInputV1Schema.parse> & { targetLinkId: string; expectedTargetLinkRevision: number };
            action: Readonly<{ pluginId: string; localId: string }>;
            generatedDomains: boolean;
            children: HostReviewedChildrenPlanV1['children'];
            credentials: StoredCredentials;
            activeDeploymentId: string | undefined;
            targetTitle: PluginLocalizedStringV2;
            pendingReceiptEvents?: StablePluginEventsBroker;
            statusIntervalMs: number | undefined;
            admit(input: unknown, phase: 'preparation' | 'execution', receipt?: DeploymentReceiptDetailV1): Promise<void>;
        }>) => Promise<T>, absent?: () => T): Promise<T> {
        if (!host.acquirePluginRuntimeRegistryLease) return refuse('unsupported_action');
        const lease = await host.acquirePluginRuntimeRegistryLease();
        try {
            const row = environment.targetLinks.find(item => item.targetLink.id === request.targetLinkId);
            if (!row || row.targetLink.source.kind !== 'plugin') return refuse('target_mismatch');
            const link = row.targetLink;
            const registry = lease.registry.contributes;
            const descriptor = readRuntimeDescriptor(link, registry);
            if (absent && (role === 'cancel' && descriptor.actions.cancel === undefined
                || role === 'findPreview' && descriptor.actions.findPreview === undefined)) return absent();
            const rootActionId = request.context.externalActionExecutionAuthorization?.binding.actionId;
            if (rootActionId && DEPLOYMENT_ROOT_ACTION_ROLES_V1.has(rootActionId)
                && !isDeploymentRootActionRoleAdmittedV1(rootActionId, role)) return refuse('action_forbidden');
            const { action, declaration, executionTarget } = readRoleAction(descriptor, role, registry);
            // A retry can observe the retained receipt instead of sending it again.
            // Both declarations come from this same selected target and registry lease.
            const children: HostReviewedChildrenPlanV1['children'] = [{ action, role },
                ...(role !== 'observe' && role !== 'findPreview' && !role.includes('.') && descriptor.actions.observe
                    ? [{ action: readRoleAction(descriptor, 'observe', registry).action, role: 'observe' }] : [])];
            const principal = row.content?.credentialPrincipal;
            const credentialRef = principal?.kind === 'team' && principal.selection.deliveryMode === 'direct'
                ? principal.selection.disclosedMember
                : principal?.kind === 'team' && principal.selection.deliveryMode === 'brokered'
                    ? { teamId: principal.teamId, selection: principal.selection }
                    : principal?.kind === 'account' && principal.target.kind === 'account' ? principal.target.account : undefined;
            if (!principal || !credentialRef) return refuse('deployment_target_role_unavailable');
            const common = { ...DeploymentTargetRoleCommonInputV1Schema.parse({ v: 1, serverId: host.serverId,
                environmentId: environment.environment.id, expectedRevision: environment.environment.revision,
                credentialRef, credentialPrincipal: principal,
                providerIdentity: row.content?.providerIdentity, providerEnvironment: row.content?.providerEnvironment,
                ...(row.content?.repositoryAccess ? { repositoryAccess: row.content.repositoryAccess } : {}),
                ...(row.content?.preparedNative ? { preparedNative: row.content.preparedNative } : {}) }),
                targetLinkId: link.id, expectedTargetLinkRevision: link.revision };
            const purposeAuthorization = resolveRegistryConnectedAccountActionCredentialPurposeAuthorization({
                registry: lease.registry.contributes, qualifiedActionId: buildQualifiedPluginContributionKey(action),
                fieldPath: 'credentialRef', requireSelect: false });
            const carrier = request.context.externalActionExecutionAuthorization;
            const requester = readRequesterAccountActionContext(carrier);
            // A dispatched root spends its requester context. An agent Session's root carries the Session host's
            // projected same-Account custody instead (projectRequesterAccountActionAuthorization), so this host's
            // own credentials serve it, as headers() does; they never serve another Account or a bare root.
            if (carrier && !requester && (!carrier.requesterAccountProjection
                || readAccountIdFromToken(host.credentials.token) !== carrier.binding.accountId)) return refuse('action_forbidden');
            const credentials = requester?.credentials ?? host.credentials;
            const assertCurrent = () => host.assertCurrent(request.context);
            const admit = async (input: unknown, phase: 'preparation' | 'execution', receipt?: DeploymentReceiptDetailV1) => {
                await admitDeploymentTargetRoleForHost<DeploymentTargetRoleEnvironment>({ ...action, role, phase, input, context: request.context,
                    executionTarget, bindings: declaration?.admittedTarget?.deploymentTargetRoles ?? [],
                    purposeAuthorization }, {
                    serverId: host.serverId, machineId: host.machineId,
                    credentials, serverHttpBaseUrl: host.serverHttpBaseUrl,
                    resolveRequesterIdentity: host.resolveRequesterIdentity,
                    installationId: readInstallationIdentityIfExistsSync()?.installationId,
                    credentialOwnerAccountId: readAccountIdFromToken(credentials.token) ?? refuse('deployment_access_denied'),
                    readEnvironment: read => read.environmentId === environment.environment.id ? Promise.resolve(environment) : host.readEnvironment(read),
                    readReceipt: read => receipt && read.environmentId === receipt.deployment.environmentId
                        && read.deploymentId === receipt.deployment.id ? Promise.resolve(receipt) : host.readReceipt(read),
                    assertCurrent: async () => assertCurrent(),
                });
            };
            await assertCurrent();
            return await run({ common, action, children, credentials, admit, assertCurrent,
                activeDeploymentId: link.activeDeploymentId, targetTitle: descriptor.title,
                generatedDomains: descriptor.generatedDomains === true,
                gitSource: descriptor.gitSource, gitProviders: descriptor.sources?.gitIntegration,
                pendingReceiptEvents: descriptor.statusIntervalMs === undefined ? undefined : lease.registry.stableEventsBroker,
                statusIntervalMs: descriptor.statusIntervalMs,
            });
        } finally { await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.contributed_target.cleanup'); }
    }

    function readSource(request: Omit<Parameters<typeof readDeploymentSourceIntentForHost>[0]['request'], 'retainFolderExport'>, scope: SourceScope,
        sourceMethod: 'gitIntegration' | 'upload') {
        const gitSource = sourceMethod === 'gitIntegration' ? scope.gitSource : undefined;
        return readDeploymentSourceIntentForHost({ request: { ...request, requireWorkspace: sourceMethod === 'upload',
            ...(gitSource ? { gitRepository: { access: scope.common.repositoryAccess } } : {}),
            publishedGitProviders: gitSource?.guarantee === 'exactCommit' && gitSource.requiresPublishedCheckout
                ? scope.gitProviders ?? [] : undefined },
            host: { ...host, credentials: scope.credentials, assertAuthority: scope.assertCurrent,
                resolveRepositoryRef: (repository, ref, context) => resolveScmHostingRefForHost({ repository, ref, context,
                    acquireRuntimeRegistryLease: host.acquirePluginRuntimeRegistryLease,
                    executeSourceReadAction: host.executeSourceReadAction }) } });
    }

    async function prepareCandidate(request: DaemonDeploymentCandidateRequest & { targetLinkId: string },
        environment: DeploymentEnvironmentDetailV1): Promise<DaemonDeploymentCandidateResult> {
        if (request.onFailure !== undefined) return failure('unsupported_action');
        const link = environment.targetLinks.find(row => row.targetLink.id === request.targetLinkId);
        const sourceMethod = resolveDeploymentSourceMethodV1({ explicit: request.sourceMethod, recorded: link?.content?.sourceMethod });
        return withRole(request, environment, deployRole(sourceMethod), async scope => {
            if (!link) return failure('target_mismatch');
            if (link.targetLink.contentArtifactId === null) return failure('deployment_content_unavailable');
            await scope.admit(scope.common, 'preparation');
            const assertCurrent = scope.assertCurrent;
            const source = await readSource({ environment, context: request.context, sourceIntent: request.sourceIntent,
                sha: request.sha }, scope, sourceMethod);
            const content = DeploymentPlatformContentV1Schema.parse({ sourceIntent: source.sourceIntent, sourceMethod,
                machines: [], images: [], machineResults: [], steps: [], platform: {
                    targetLinkRevision: scope.common.expectedTargetLinkRevision,
                    credentialPrincipal: scope.common.credentialPrincipal, providerIdentity: scope.common.providerIdentity,
                    providerEnvironment: scope.common.providerEnvironment,
                    ...(scope.common.repositoryAccess ? { repositoryAccess: scope.common.repositoryAccess } : {}),
                    ...(scope.common.preparedNative ? { preparedNative: scope.common.preparedNative } : {}),
                    observation: { v: 1, state: 'queued', observedAtMs: Date.now() },
                } });
            await source.assertSourceCurrent();
            const reference = await host.createCandidate({ environment, content, context: request.context, targetLinkArtifactId: link.targetLink.contentArtifactId, assertCurrent });
            return { ok: true, content, input: DeploymentDeployInputV1Schema.parse({ serverId: host.serverId,
                environmentId: request.environmentId, targetLinkId: request.targetLinkId,
                expectedRevision: environment.environment.revision, expectedTargetLinkRevision: scope.common.expectedTargetLinkRevision,
                requestKey: request.requestKey ?? randomUUID(), ...(request.whenBusy ? { whenBusy: request.whenBusy } : {}), ...reference }) };
        });
    }

    async function prepareAction(request: Omit<DaemonDeploymentPreparationRequest, 'input'>
        & { input: Exclude<DeploymentReceiptDispatchV1, { actionId: 'deployments.teardown' }>['input'] },
        candidate: DeploymentPlatformContentV1, environment: DeploymentEnvironmentDetailV1,
        sourceAdmitted: boolean, retainedSource?: DeploymentReceiptDetailV1): Promise<DaemonDeploymentPreparationResult> {
        const openedEnvironment = requireOpenedDeploymentEnvironmentForHost(environment);
        if ('onFailure' in request.input && request.input.onFailure !== undefined) return failure('unsupported_action');
        if (request.actionId === DEPLOYMENT_ROLLBACK_ACTION_ID_V1 && 'restoreBackupId' in request.input
            && request.input.restoreBackupId !== undefined) return failure('unsupported_action');
        const role = request.actionId === 'deployments.deploy' ? deployRole(candidate.sourceMethod)
            : request.actionId === 'deployments.rollback' ? 'rollback' : 'promote';
        return withRole({ ...request.input, context: request.context }, openedEnvironment, role, async scope => {
            if (candidate.platform.targetLinkRevision !== request.input.expectedTargetLinkRevision
                || !sameStrictJsonValue(candidate.platform.credentialPrincipal, scope.common.credentialPrincipal)
                || !sameStrictJsonValue(candidate.platform.providerIdentity, scope.common.providerIdentity)
                || !sameStrictJsonValue(candidate.platform.providerEnvironment, scope.common.providerEnvironment)
                || !sameStrictJsonValue(candidate.platform.repositoryAccess, scope.common.repositoryAccess)
                || !sameStrictJsonValue(candidate.platform.preparedNative, scope.common.preparedNative)) return failure('deployment_conflict');
            await scope.admit(scope.common, 'preparation');
            if (request.actionId === 'deployments.deploy'
                && !(candidate.sourceMethod === 'gitIntegration' && scope.gitSource && sourceAdmitted)) {
                if (candidate.sourceIntent.kind === 'repositoryRef') return failure('unsupported_action');
                const source = await readSource({ environment: openedEnvironment, context: request.context, sourceIntent: candidate.sourceIntent,
                    actionId: request.actionId }, scope, candidate.sourceMethod);
                await source.assertSourceCurrent();
            }
            const summary = [request.actionId === 'deployments.deploy' && candidate.sourceIntent.kind === 'repository'
                && openedEnvironment.content.definition.kind === 'repository'
                ? candidate.sourceMethod === 'gitIntegration' && scope.gitSource?.guarantee === 'branchHead'
                    ? 'Deploy the latest commit on the linked branch when the deployment starts.'
                    : `Deploy ${openedEnvironment.content.definition.ref} at ${candidate.sourceIntent.sha.slice(0, 7)}.`
                : undefined, candidate.platform.preparedNative?.reviewNotice].filter(Boolean).join(' ');
            const providerReview = { sourceIntent: candidate.sourceIntent,
                sourceMethod: candidate.sourceMethod, platform: { targetLinkRevision: candidate.platform.targetLinkRevision,
                    credentialPrincipal: candidate.platform.credentialPrincipal, providerIdentity: candidate.platform.providerIdentity,
                    providerEnvironment: candidate.platform.providerEnvironment,
                    ...(candidate.platform.repositoryAccess ? { repositoryAccess: candidate.platform.repositoryAccess } : {}),
                    ...(candidate.platform.preparedNative ? { preparedNative: candidate.platform.preparedNative } : {}) },
                controllerMachineId: openedEnvironment.environment.controllerMachineId };
            const reviewTitle = summary ? { summary } : {};
            if (request.actionId === DEPLOYMENT_ROLLBACK_ACTION_ID_V1 && 'deploymentId' in request.input) {
                const receiptRequest = { environmentId: request.input.environmentId, context: request.context };
                const [selectedOutcome, servingOutcome] = await Promise.allSettled([
                    retainedSource ?? host.readReceipt({ ...receiptRequest, deploymentId: request.input.deploymentId }),
                    scope.activeDeploymentId ? host.readReceipt({ ...receiptRequest, deploymentId: scope.activeDeploymentId }) : null,
                ]);
                if (selectedOutcome.status === 'rejected') throw selectedOutcome.reason;
                if (servingOutcome.status === 'rejected') throw servingOutcome.reason;
                const retained = selectedOutcome.value;
                const serving = servingOutcome.value;
                if (!retained.content.sourceIntent || (serving && !serving.content.sourceIntent)) return failure('deployment_conflict');
                const revision = projectDeploymentReviewRevisionV1(retained.content);
                const servingRevision = serving && projectDeploymentReviewRevisionV1(serving.content);
                const platformName = resolvePluginLocalizedStringV2Text(scope.targetTitle);
                const preview = normalizeStrictJsonValue(!revision || (serving && !servingRevision) ? {
                    summary: `Roll back ${openedEnvironment.content.name} on ${platformName} and keep its data. The deployed source version could not be established.`,
                    providerReview,
                } : { ...reviewTitle, providerReview, platformRollback: {
                    environment: { id: openedEnvironment.environment.id, name: openedEnvironment.content.name },
                    revision,
                    replaces: serving && servingRevision ? { deploymentId: serving.deployment.id, revision: servingRevision } : null,
                    platformName, providerResourceId: scope.common.providerIdentity.providerResourceId,
                    providerEnvironment: scope.common.providerIdentity.providerEnvironment, data: 'keep',
                } });
                return { input: request.input, hostReviewedChildren: { children: scope.children }, preview };
            }
            if (request.actionId === DEPLOYMENT_PROMOTE_ACTION_ID_V1 && 'sourceDeploymentId' in request.input) {
                const source = retainedSource ?? await host.readReceipt({ environmentId: request.input.sourceEnvironmentId,
                    deploymentId: request.input.sourceDeploymentId, context: request.context });
                if (!source.content.sourceIntent) return failure('deployment_conflict');
                const revision = projectDeploymentReviewRevisionV1(source.content);
                if (!revision) return failure('deployment_conflict');
                const preview = normalizeStrictJsonValue({ ...reviewTitle, providerReview, platformPromotion: {
                    environment: { id: openedEnvironment.environment.id, name: openedEnvironment.content.name },
                    revision,
                    platformName: resolvePluginLocalizedStringV2Text(scope.targetTitle), providerResourceId: scope.common.providerIdentity.providerResourceId,
                    providerEnvironment: scope.common.providerIdentity.providerEnvironment,
                } });
                return { input: request.input, hostReviewedChildren: { children: scope.children }, preview };
            }
            return { input: request.input, hostReviewedChildren: { children: scope.children },
                preview: normalizeStrictJsonValue({ ...reviewTitle, ...providerReview }) };
        });
    }

    async function prepareTeardown(request: ScopeRequest & DeploymentTeardownRequestInputV1, environment: DeploymentEnvironmentDetailV1) {
        const row = environment.targetLinks.find(item => item.targetLink.id === request.targetLinkId);
        if (!row) return null;
        const link = row.targetLink;
        const source = link.source;
        if (source.kind !== 'plugin') return null;
        if (!host.acquirePluginRuntimeRegistryLease) return refuse('deployment_target_role_unavailable');
        const lease = await host.acquirePluginRuntimeRegistryLease();
        try {
            const descriptor = readDeploymentTargetV1(source, lease.registry.contributes.deploymentTargets);
            if (!descriptor || descriptor.role !== 'runtime' || descriptor.role !== link.role || descriptor.targetKind !== link.targetKind)
                return refuse('deployment_target_role_unavailable');
            const choices = selectDeploymentTargetRemovalChoicesV1(source, [{
                pluginId: source.contribution.pluginId, targetId: source.contribution.localId,
                ...(descriptor.actions.teardown ? { teardown: true as const } : {}),
            }], row.content?.providerResourceOrigin);
            const removal = request.providerRemoval ?? choices.defaultChoice;
            if (!choices.choices.includes(removal)) return refuse('unsupported_action');
            if (removal === 'delete') {
                return await withRole(request, environment, 'teardown', async scope => {
                    await scope.admit(scope.common, 'preparation');
                    const platform = readDeploymentTargetDisplayNameV1(descriptor);
                    const name = readPlatformResourceName(scope.common) ?? readPlatformResourceName(row.content ?? undefined) ?? platform;
                    const content = DeploymentProviderTeardownContentV1Schema.parse({ machines: [], images: [],
                        machineResults: [], steps: [], teardown: { reason: request.reason,
                            targetLinkRevision: link.revision, machines: [], resources: [], proofs: [] },
                        platform: { targetLinkRevision: link.revision,
                            credentialPrincipal: scope.common.credentialPrincipal, providerIdentity: scope.common.providerIdentity,
                            providerEnvironment: scope.common.providerEnvironment,
                            ...(scope.common.repositoryAccess ? { repositoryAccess: scope.common.repositoryAccess } : {}),
                            ...(scope.common.preparedNative ? { preparedNative: scope.common.preparedNative } : {}),
                            observation: { v: 1, state: 'queued', observedAtMs: Date.now() } } });
                    if (link.contentArtifactId === null) return failure('deployment_content_unavailable');
                    const reference = await host.createCandidate({ environment, content, context: request.context, targetLinkArtifactId: link.contentArtifactId,
                        assertCurrent: scope.assertCurrent });
                    const { providerRemoval: _providerRemoval, mode: _mode, context: _context, ...intent } = request;
                    return { input: buildDeploymentTeardownInputV1(intent, { requestKey: request.requestKey ?? randomUUID(),
                        expectedRevision: environment.environment.revision, targetLinkId: link.id,
                        expectedTargetLinkRevision: link.revision, candidate: reference }),
                        hostReviewedChildren: { children: scope.children }, preview: normalizeStrictJsonValue({
                            summary: 'Delete this linked resource at its provider.',
                            removal: { subject: { kind: 'platformResource', name, platform },
                                environment: requireOpenedDeploymentEnvironmentForHost(environment).content.name, removeEnvironment: request.removeEnvironment === true },
                        }) };
                });
            }
            await host.assertCurrent(request.context);
            if (request.removeEnvironment) {
                const provider = resolvePluginLocalizedStringV2Text(descriptor.title);
                return { ...failure('unsupported_action'), effectAttempted: false,
                    details: { reason: 'environment_removal_unavailable', requiredFact: 'environmentRemoval', provider,
                        remedy: `Use Detach to stop managing this Environment in Happier. Its workload keeps running on ${provider}; stop or delete it in ${provider}.` } };
            }
            return { input: DeploymentTeardownDetachInputV1Schema.parse({ serverId: host.serverId,
                environmentId: environment.environment.id, expectedRevision: environment.environment.revision,
                targetLinkId: link.id, expectedTargetLinkRevision: link.revision, requestKey: request.requestKey ?? randomUUID(),
                reason: request.reason, detachKeepRunning: true }),
                preview: deploymentTeardownDetachPreview };
        } finally { await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.contributed_target.cleanup'); }
    }

    async function prepareTeardownChildren(request: ScopeRequest,
        environment: DeploymentEnvironmentDetailV1): Promise<HostReviewedChildrenPlanV1> {
        return withRole(request, environment, 'teardown', async scope => {
            await scope.admit(scope.common, 'preparation');
            return { children: scope.children };
        });
    }

    async function writeObservation(receipt: DeploymentReceiptDetailV1, content: ContributedReceiptContent,
        observation: ReturnType<typeof DeploymentTargetRoleResultV1Schema.parse>, context: ActionExecutorContext,
        environmentRevision: number,
        controller: NonNullable<DeploymentReceiptDetailV1['deployment']['acceptedExecution']>['controller'],
        options: Readonly<{ providerRefusal?: ActionExecuteFailure; observedTargetLinkRevision?: number | undefined;
            providerEffectAttempted?: true }> = {}) {
        const { providerRefusal, observedTargetLinkRevision, providerEffectAttempted } = options;
        const absenceFailure = receipt.deployment.operation === 'teardown' ? readProviderTeardownAbsenceFailure(observation) : null;
        if (absenceFailure) {
            await host.writeTransition({ environmentId: receipt.deployment.environmentId, deploymentId: receipt.deployment.id,
                receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision, state: 'outcome_unknown',
                content: receiptFailureContent(content, absenceFailure, 'teardown'), context });
            return absenceFailure;
        }
        const observed = providerRefusal
            ? receiptFailureContent(observedReceiptContent(content, observation), providerRefusal, 'observe')
            : observedReceiptContent(content, observation);
        // Observation records provider progress without reclaiming an unknown receipt's released effect slot.
        const state = receipt.deployment.state === 'outcome_unknown' && deploymentInProgressStates().includes(observation.state)
            ? receipt.deployment.state : observation.state;
        // A provider's read timestamp is liveness, not new receipt content.
        if (receipt.deployment.state === state && sameStrictJsonValue(
            { ...content.platform.observation, observedAtMs: 0 }, { ...observed.platform.observation, observedAtMs: 0 })
            && (!(observation.failureCause || providerRefusal) || sameStrictJsonValue(content.failure, observed.failure))) {
            return { ok: true as const, environmentId: receipt.deployment.environmentId, revision: environmentRevision,
                deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state: receipt.deployment.state };
        }
        const written = await host.writeTransition({ environmentId: receipt.deployment.environmentId,
            deploymentId: receipt.deployment.id, receiptHeader: receipt.deployment,
            expectedRevision: receipt.deployment.revision, state,
            ...(receipt.deployment.operation === 'teardown' && observation.state === 'succeeded' ? { teardownProof: {
                targetLinkRevision: content.platform.targetLinkRevision,
                machines: [controller], workloadAbsent: true, retainedProviderResource: false,
                steps: [...DEPLOYMENT_TEARDOWN_STEPS_V1],
            } } : {}),
            content: observed, context,
            ...(observedTargetLinkRevision === undefined ? {} : { observedTargetLinkRevision }) });
        return written.ok || !providerEffectAttempted ? written : {
            ...failure('outcome_unknown'), effectAttempted: true, failureCause: written.failureCause,
        };
    }

    /** Stop claims the existing Home receipt transition before issuing the admitted provider write. */
    async function prepareCancellation(request: Readonly<{
        input: DeploymentCancelInputV1; context: ActionExecutorContext;
        readReceiptHeader(): Promise<DeploymentReceiptHeaderV1>;
        openReceipt(header: DeploymentReceiptHeaderV1): Promise<DeploymentReceiptDetailV1>;
        stop(context: ActionExecutorContext): Promise<Readonly<{ result: DeploymentReceiptResultV1 | ActionExecuteFailure; accepted: boolean }>>;
    }>): Promise<HostReviewedChildrenPreparationV1 | ActionExecuteFailure | null> {
        try {
            const { environmentId, deploymentId, expectedReceiptRevision } = request.input;
            if (request.input.serverId !== host.serverId) return failure('server_scope_mismatch');
            const metadata = await host.readEnvironmentMetadata({ environmentId, context: request.context });
            const link = metadata.targetLinks.find(item => item.id === metadata.environment.runtimeTargetLinkId);
            if (link?.source.kind !== 'plugin') return null;
            const retained = await request.readReceiptHeader();
            const identity = readInstallationIdentityIfExistsSync();
            const controller = retained.acceptedExecution?.controller;
            if (retained.operation !== 'deploy' || retained.targetLinkId !== link.id
                || retained.cancelRequestedAtMs !== undefined || !deploymentInProgressStates().includes(retained.state)
                || retained.revision !== expectedReceiptRevision || controller?.machineId !== host.machineId
                || !identity || controller.installationId !== identity.installationId
                || metadata.environment.controllerMachineId !== host.machineId
                || !hasDeploymentReceiptContentV1(retained)) return null;
            const receipt = await request.openReceipt(retained);
            const content = readContributedReceiptContent(receipt.content);
            const providerDeploymentId = readProviderDeploymentCancellationIdV1(content);
            if (!providerDeploymentId) return null;
            const environment = await host.readEnvironment({ environmentId, targetLinkId: link.id, context: request.context }, metadata);
            return await withRole<HostReviewedChildrenPreparationV1 | null>({ environmentId,
                targetLinkId: link.id, context: request.context }, environment, 'cancel', async scope => {
                // Home advances the exact revision once. Its acknowledgement selects the one caller
                // which may spend the prepared child; a replay returns the committed receipt alone.
                const input = normalizeStrictJsonValue(DeploymentTargetRoleInputSchemasV1.cancel.parse({ ...scope.common,
                    deploymentId, expectedDeploymentRevision: expectedReceiptRevision + 1,
                    actionOperationId: retained.actionOperationId, operation: retained.operation, providerDeploymentId }));
                return { children: [{ action: scope.action, role: 'cancel', input }],
                    executeAdmittedAction: async ({ context }) => {
                        const { result, accepted } = await request.stop(context);
                        if (!result.ok) return 'errorCode' in result ? result : failure(result.error);
                        if (!accepted || !('deploymentRevision' in result) || result.state !== 'outcome_unknown'
                            || result.deploymentRevision !== expectedReceiptRevision + 1) return { ok: true, result };
                        if (!context.hostReviewedChild) return failure('unsupported_action');
                        const outcome = await context.hostReviewedChild.invoke({ action: scope.action, role: 'cancel', input });
                        if (!outcome.ok) return carryActionFailureDiagnostic({ ...outcome, effectAttempted: true }, outcome);
                        const observed = DeploymentTargetRoleResultV1Schema.safeParse(outcome.result);
                        if (!observed.success || observed.data.providerDeploymentId !== providerDeploymentId)
                            return failure('provider_response_invalid');
                        if (!isDeploymentSettledV1(observed.data.state)) return { ok: true, result };
                        const written = await host.writeTransition({ environmentId, deploymentId, context,
                            receiptHeader: retained, expectedRevision: result.deploymentRevision, state: observed.data.state,
                            content: observedReceiptContent(content, observed.data),
                            observedTargetLinkRevision: scope.common.expectedTargetLinkRevision });
                        return written.ok ? { ok: true, result: written } : written;
                    } };
            }, () => null);
        } catch (error) { return projectDeploymentException(error, { signal: request.context.signal }); }
    }

    /** A finite observer spends the retained receipt's controller proof, never another Deploy request. */
    async function invokeObservation(request: Readonly<{
        action: Readonly<{ pluginId: string; localId: string }>;
        input: ReturnType<typeof normalizeStrictJsonValue>;
        receipt: DeploymentReceiptDetailV1;
        content: ContributedReceiptContent;
        environmentRevision: number;
        controller: NonNullable<DeploymentReceiptDetailV1['deployment']['acceptedExecution']>['controller'];
        expectedTargetLinkRevision: number;
        context: ActionExecutorContext;
    }>): Promise<PlatformDeploymentObservationResult> {
        const { action, input, receipt, content, environmentRevision, controller, expectedTargetLinkRevision, context } = request;
        try {
            if (!context.hostReviewedChild) return failure('unsupported_action');
            const result = await context.hostReviewedChild.invoke({ action, role: 'observe', input });
            if (!result.ok) {
                context.signal?.throwIfAborted();
                const disposition = classifyContributedObservationFailure(result);
                if (!deploymentInProgressStates().includes(receipt.deployment.state)
                    || result.effectAttempted === false
                    || result.failureCause?.phase?.startsWith('deployment.target.admission')
                    || disposition.kind === 'retry') return result;
                // The provider already accepted the operation (deploy, rollback, promote, or teardown).
                // A terminal status refusal ends automatic follow and releases Environment occupancy
                // without asserting that the provider operation itself failed.
                const written = await writeObservation(receipt, content, {
                    ...content.platform.observation, state: disposition.state, observedAtMs: Date.now(),
                }, context, environmentRevision, controller, { providerRefusal: { ...result, effectAttempted: true } });
                return written.ok ? { ok: true, result: written } : written;
            }
            const observation = readPlatformDeploymentProgress(result.result);
            if (!observation.success || receipt.deployment.operation !== 'teardown'
                && observation.data.providerDeploymentId !== content.platform.observation.providerDeploymentId)
                return failure('provider_response_invalid');
            const written = await writeObservation(receipt, content, observation.data, context, environmentRevision,
                controller, { observedTargetLinkRevision: receipt.deployment.operation === 'deploy'
                    && receipt.deployment.cancelRequestedAtMs !== undefined ? expectedTargetLinkRevision : undefined });
            return written.ok ? { ok: true, result: written,
                ...(written.state === 'outcome_unknown' && deploymentInProgressStates().includes(observation.data.state)
                    ? { providerStillRunning: true as const } : {}),
            } : written;
        } catch (error) { return projectDeploymentException(error, { signal: context.signal }); }
    }

    /** A finite observer spends the retained receipt's controller proof, never another Deploy request. */
    async function prepareObservation(request: Readonly<{
        input: ReturnType<typeof DeploymentReceiptObserveInputV1Schema.parse>; context: ActionExecutorContext;
    }>): Promise<HostReviewedChildrenPreparationV1 | ActionExecuteFailure> {
        try {
            if (request.input.serverId !== host.serverId) return failure('server_scope_mismatch');
            const receipt = await host.readReceipt({ environmentId: request.input.environmentId,
                deploymentId: request.input.deploymentId, context: request.context });
            const environment = await host.readEnvironment({ environmentId: request.input.environmentId,
                targetLinkId: receipt.deployment.targetLinkId, context: request.context });
            const row = environment.targetLinks.find(item => item.targetLink.id === receipt.deployment.targetLinkId);
            const targetFailure = row && readDeploymentObservationTargetFailure(row.targetLink.targetKind);
            if (targetFailure) return targetFailure;
            if (row?.targetLink.source.kind !== 'plugin') return failure('unsupported_action');
            const content = readContributedReceiptContent(receipt.content);
            const identity = readInstallationIdentityIfExistsSync();
            const accepted = receipt.deployment.acceptedExecution;
            if (!identity || !accepted || accepted.controller.machineId !== host.machineId
                || accepted.controller.installationId !== identity.installationId
                || environment.environment.controllerMachineId !== host.machineId) return failure('machine_unavailable');
            if (receipt.deployment.state !== 'queued' && receipt.deployment.state !== 'running'
                && receipt.deployment.state !== 'outcome_unknown') {
                return { children: [], executeAdmittedAction: async () => ({ ok: true, result: {
                    ok: true, environmentId: environment.environment.id, revision: environment.environment.revision,
                    deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state: receipt.deployment.state,
                } }) };
            }
            // Without a provider id, the platform's answer to the send may have been lost.
            if (receipt.deployment.operation !== 'teardown' && !content.platform.observation.providerDeploymentId) return failure('outcome_unknown');
            return await withRole<HostReviewedChildrenPreparationV1>({ environmentId: request.input.environmentId,
                targetLinkId: receipt.deployment.targetLinkId, context: request.context }, environment, 'observe', async scope => {
                // The provider read follows the retained Receipt. The live Link revision is a separate settlement operand.
                const input = DeploymentTargetRoleInputSchemasV1.observe.parse({ ...scope.common,
                    expectedTargetLinkRevision: content.platform.targetLinkRevision,
                    deploymentId: receipt.deployment.id, expectedDeploymentRevision: receipt.deployment.revision,
                    actionOperationId: receipt.deployment.actionOperationId,
                    operation: receipt.deployment.operation,
                    ...(content.platform.observation.providerDeploymentId
                        ? { providerDeploymentId: content.platform.observation.providerDeploymentId } : {}) });
                const normalizedInput = normalizeStrictJsonValue(input);
                await scope.admit(input, 'execution', receipt);
                return { children: [{ action: scope.action, role: 'observe', input: normalizedInput }],
                    executeAdmittedAction: async ({ context }) => observePlatformDeploymentReceiptOnceForHost({
                        serverId: host.serverId, environmentId: request.input.environmentId, deploymentId: request.input.deploymentId,
                    }, context.signal, () => invokeObservation({
                        action: scope.action, input: normalizedInput, receipt, content,
                        environmentRevision: environment.environment.revision, controller: accepted.controller,
                        expectedTargetLinkRevision: scope.common.expectedTargetLinkRevision, context,
                    })) };
            });
        } catch (error) { return projectDeploymentException(error, { signal: request.context.signal }); }
    }

    /** One platform read of a deployment as it is now. It never settles or rewrites the receipt. */
    async function prepareLiveObservation(request: Readonly<{
        input: ReturnType<typeof DeploymentObservationGetInputV1Schema.parse>; context: ActionExecutorContext;
    }>): Promise<HostReviewedChildrenPreparationV1 | ActionExecuteFailure> {
        const { environmentId, targetLinkId, deploymentId } = request.input;
        if (!deploymentId || request.input.variables) return failure('deployment_invalid');
        if (request.input.serverId !== host.serverId) return failure('server_scope_mismatch');
        const receipt = await host.readReceipt({ environmentId, deploymentId, context: request.context });
        const environment = await host.readEnvironment({ environmentId, targetLinkId, context: request.context });
        const row = environment.targetLinks.find(item => item.targetLink.id === targetLinkId);
        const targetFailure = row && readDeploymentObservationTargetFailure(row.targetLink.targetKind);
        if (targetFailure) return targetFailure;
        if (!row || receipt.deployment.targetLinkId !== targetLinkId) return failure('target_mismatch');
        const { platform } = readContributedReceiptContent(receipt.content);
        const providerDeploymentId = platform.observation.providerDeploymentId;
        if (!providerDeploymentId) return failure('deployment_content_unavailable');
        return await withRole<HostReviewedChildrenPreparationV1>({ environmentId, targetLinkId, context: request.context },
            environment, 'observe', async scope => {
                const input = DeploymentTargetRoleInputSchemasV1.observe.parse({ ...scope.common,
                    expectedTargetLinkRevision: platform.targetLinkRevision, deploymentId,
                    expectedDeploymentRevision: receipt.deployment.revision,
                    actionOperationId: receipt.deployment.actionOperationId,
                    operation: receipt.deployment.operation, providerDeploymentId });
                await scope.admit(input, 'execution', receipt);
                const child = { action: scope.action, role: 'observe', input: normalizeStrictJsonValue(input) };
                return { children: [child], executeAdmittedAction: async ({ context }) => {
                    if (!context.hostReviewedChild) return failure('action_forbidden');
                    const invoked = await context.hostReviewedChild.invoke(child);
                    if (!invoked.ok) return invoked;
                    const observation = readPlatformDeploymentProgress(invoked.result);
                    if (!observation.success || observation.data.providerDeploymentId !== providerDeploymentId) return failure('provider_response_invalid');
                    return { ok: true, result: normalizeStrictJsonValue(DeploymentObservationGetResultV1Schema.parse({
                        ok: true, environment: environment.environment, targetLink: row.targetLink,
                        credentialPrincipal: row.content?.credentialPrincipal,
                        receipt: { deployment: receipt.deployment, providerDeploymentId, liveState: observation.data.state } })) };
                } };
            });
    }

    async function execute(request: DeploymentReceiptDispatchV1, observed: Readonly<{
        environment: EnvironmentMetadata['environment']; link: DeploymentTargetLinkHeaderV1; receipt?: DeploymentReceiptDetailV1;
    }>) {
        let receipt: DeploymentReceiptDetailV1 | undefined;
        let providerInvocationStarted = false;
        let providerEffectObserved = false;
        let transitionAttempted = false;
        let effectContent: ContributedReceiptContent | undefined;
        let ownsReceipt = false;
        let buildOutput: DeploymentStageLogWriter | undefined;
        try {
            const expectsPreparedCandidate = request.actionId === 'deployments.deploy'
                && (observed.receipt ? observed.receipt.deployment.state === 'queued' : request.receipt.state === 'queued');
            const [targetLinkResult, receiptResult, preparedCandidateResult] = await Promise.allSettled([
                host.readTargetLink(observed.link, request.context, { id: request.input.environmentId }),
                observed.receipt !== undefined
                    ? Promise.resolve(observed.receipt)
                    : host.readReceipt({ environmentId: request.input.environmentId,
                        deploymentId: request.receipt.deploymentId, context: request.context }),
                expectsPreparedCandidate
                    ? host.readPreparedDeploymentContent({ input: request.input, context: request.context })
                    : Promise.resolve(undefined),
            ]);
            if (targetLinkResult.status === 'rejected') throw targetLinkResult.reason;
            if (receiptResult.status === 'rejected') throw receiptResult.reason;
            const environment = { environment: observed.environment, targetLinks: [targetLinkResult.value] };
            receipt = receiptResult.value;
            let content = readContributedReceiptContent(receipt.content);
            effectContent = content;
            const accepted = receipt.deployment.acceptedExecution;
            const identity = readInstallationIdentityIfExistsSync();
            if (!accepted || !identity || accepted.controller.machineId !== host.machineId
                || accepted.controller.installationId !== identity.installationId
                || receipt.deployment.actionOperationId !== request.context.operationAcceptance?.operationId
                || receipt.deployment.requestKey !== request.input.requestKey) return failure('target_mismatch');
            ownsReceipt = true;
            let deploymentSource = content.sourceMethod === undefined ? undefined
                : { sourceIntent: content.sourceIntent, sourceMethod: content.sourceMethod };
            let preparedPlatform = content.platform;
            if (request.actionId === 'deployments.deploy' && receipt.deployment.state === 'queued') {
                const candidate = expectsPreparedCandidate
                    ? (preparedCandidateResult.status === 'rejected'
                        ? (() => { throw preparedCandidateResult.reason; })()
                        : preparedCandidateResult.value!)
                    : await host.readPreparedDeploymentContent({ input: request.input, context: request.context });
                if (!candidate.ok) return refuse(candidate.errorCode);
                if (!candidate.content.platform || candidate.content.sourceMethod === undefined) return refuse('deployment_conflict');
                // The shared role admission compares this reviewed operand with
                // the independently opened receipt; neither side comes from the other.
                deploymentSource = { sourceIntent: candidate.content.sourceIntent, sourceMethod: candidate.content.sourceMethod };
                preparedPlatform = candidate.content.platform;
            }
            if (!request.context.hostReviewedChild) return refuse('unsupported_action');
            // A retained running/uncertain operation is observed by its exact provider id, never sent again.
            const role: Role = receipt.deployment.state !== 'queued' ? 'observe'
                : request.actionId === 'deployments.deploy' ? deployRole(deploymentSource?.sourceMethod ?? refuse('deployment_conflict'))
                    : request.actionId === 'deployments.rollback' ? 'rollback'
                        : request.actionId === 'deployments.promote' ? 'promote' : 'teardown';
            if (role === 'observe' && receipt.deployment.operation !== 'teardown' && !content.platform.observation.providerDeploymentId) return failure('outcome_unknown');
            return await withRole({ ...request.input, context: request.context }, environment, role, async scope => {
                const previous = request.actionId === 'deployments.rollback' ? await host.readReceipt({ environmentId: request.input.environmentId,
                    deploymentId: request.input.deploymentId, context: request.context }) : request.actionId === 'deployments.promote'
                    ? await host.readReceipt({ environmentId: request.input.sourceEnvironmentId,
                        deploymentId: request.input.sourceDeploymentId, context: request.context }) : undefined;
                const priorProviderDeploymentId = previous?.content.platform?.observation.providerDeploymentId;
                if ((role === 'rollback' || role === 'promote') && (!previous || !priorProviderDeploymentId)) return failure('deployment_conflict');
                const { repositoryAccess: _currentRepositoryAccess, preparedNative: _currentPreparedNative, ...common } = scope.common;
                const input = DeploymentTargetRoleInputSchemasV1[role].parse(bindPlatformDeploymentReceipt({ ...common,
                    ...(role === 'observe' ? { expectedTargetLinkRevision: content.platform.targetLinkRevision } : {}),
                    ...(preparedPlatform.repositoryAccess ? { repositoryAccess: preparedPlatform.repositoryAccess } : {}),
                    ...(preparedPlatform.preparedNative ? { preparedNative: preparedPlatform.preparedNative } : {}),
                    operation: receipt!.deployment.operation,
                    ...(role === 'teardown' ? { ownedTelemetryDestinations: environment.targetLinks
                        .find(item => item.targetLink.id === request.input.targetLinkId)?.content?.ownedTelemetryDestinations ?? [] } : {}),
                    ...(content.platform.observation.providerDeploymentId ? { providerDeploymentId: content.platform.observation.providerDeploymentId } : {}),
                    ...(role === 'deploy' || role === 'uploadDeploy' ? deploymentSource : {}),
                    ...(role === 'rollback' || role === 'promote' ? { priorDeployment: { environmentId: previous!.deployment.environmentId,
                        deploymentId: previous!.deployment.id, expectedRevision: previous!.deployment.revision,
                        providerDeploymentId: priorProviderDeploymentId } } : {}),
                }, receipt!.deployment));
                await scope.admit(input, 'execution', receipt);
                if (role === 'uploadDeploy') {
                    const placement = await resolveOwnServerDeploymentIdentityForHost({ happierHomeDir: configuration.happyHomeDir,
                        serverId: host.serverId, environmentId: request.input.environmentId });
                    buildOutput = await openDeploymentStageLog({ ...placement, deploymentId: receipt!.deployment.id,
                        machineId: accepted.controller.machineId, installationId: accepted.controller.installationId });
                    await buildOutput.beginStep({ stepId: 'build' });
                }
                providerInvocationStarted = true;
                const recordsWorkerBuild = role === 'uploadDeploy' && observed.link.targetKind === 'cloudflare-workers';
                async function publishUploadPhase(phase: 'source' | 'build') {
                    const current = receipt!;
                    const now = Date.now();
                    const steps: ContributedReceiptContent['steps'] = phase === 'source'
                        ? [{ id: 'source', label: 'Clone', state: 'running', startedAtMs: now },
                            { id: 'build', label: 'Build', state: 'pending' }]
                        : content.steps.map(step => step.id === 'source'
                            ? { ...step, state: 'succeeded', settledAtMs: now }
                            : { ...step, state: 'running', startedAtMs: now });
                    const next = phase === 'build'
                        ? captureControllerBuildLog({ ...content, steps }, buildOutput, true) : { ...content, steps };
                    const written = await host.writeTransition({ environmentId: current.deployment.environmentId,
                        deploymentId: current.deployment.id, receiptHeader: current.deployment,
                        expectedRevision: current.deployment.revision, state: 'running', content: next, context: request.context });
                    if (!written.ok) throw createActionExecuteFailureError(written);
                    content = next;
                    effectContent = next;
                    receipt = { ...current, content: next,
                        deployment: { ...current.deployment, state: written.state, revision: written.deploymentRevision } };
                }
                const result = await request.context.hostReviewedChild!.invoke({ action: scope.action, role,
                    input: normalizeStrictJsonValue(input), ...(buildOutput ? { invocationServices: {
                        deploymentBuildOutput: output => buildOutput!.appendRedacted(output.stream, output.data),
                        ...(recordsWorkerBuild ? { deploymentUploadPhase: publishUploadPhase } : {}),
                    } } : {}) });
                content = captureControllerBuildLog(content, buildOutput);
                effectContent = content;
                if (!result.ok) {
                    if (role === 'observe') {
                        request.context.signal?.throwIfAborted();
                        const disposition = classifyContributedObservationFailure(result);
                        if (result.effectAttempted === false
                            || result.failureCause?.phase?.startsWith('deployment.target.admission')
                            || disposition.kind === 'retry') return result;
                    }
                    const httpStatus = result.failureCause?.httpStatus;
                    const vendorClientRefusal = typeof httpStatus === 'number' && httpStatus >= 400 && httpStatus < 500;
                    const unknown = role === 'observe'
                        || isActionOutcomeUnknownErrorCodeV1(result.errorCode)
                        || (result.effectAttempted === true && !vendorClientRefusal);
                    const failureContent = receiptFailureContent(content, result, result.effectAttempted === false
                        ? 'admission' : role === 'observe' || role === 'teardown' ? role : 'send');
                    providerEffectObserved = unknown;
                    transitionAttempted = true;
                    await host.writeTransition({ environmentId: request.input.environmentId, deploymentId: receipt!.deployment.id,
                        receiptHeader: receipt!.deployment, expectedRevision: receipt!.deployment.revision, state: unknown ? 'outcome_unknown' : 'failed', content: failureContent, context: request.context })
                        .catch(() => undefined);
                    return { ...result, details: {
                        serverId: host.serverId, environmentId: request.input.environmentId,
                        targetLinkId: receipt!.deployment.targetLinkId, deploymentId: receipt!.deployment.id,
                        failure: failureContent.failure,
                    } satisfies DeploymentExecutionFailureDetailsV1 };
                }
                const deferred = ActionApprovalRequestCreatedResultSchema.safeParse(result.result);
                if (deferred.success) return refuse('action_interactive_review_required');
                const observation = readPlatformDeploymentProgress(result.result);
                if (!observation.success || role === 'observe' && receipt!.deployment.operation !== 'teardown'
                    && observation.data.providerDeploymentId !== content.platform.observation.providerDeploymentId) {
                    providerEffectObserved = true;
                    transitionAttempted = true;
                    await host.writeTransition({ environmentId: request.input.environmentId, deploymentId: receipt!.deployment.id,
                        receiptHeader: receipt!.deployment, expectedRevision: receipt!.deployment.revision, state: 'outcome_unknown', content, context: request.context });
                    return failure('outcome_unknown');
                }
                providerEffectObserved = true;
                const observedProgress = observation.data;
                if (recordsWorkerBuild) {
                    const providerSteps = observedProgress.steps ?? [];
                    const recordedSteps = content.steps.filter(step => !providerSteps.some(providerStep => providerStep.id === step.id));
                    observedProgress.steps = [...recordedSteps.map(step =>
                        step.id === 'build' && step.state === 'running' && observedProgress.state === 'succeeded'
                            ? { ...step, state: 'succeeded' as const, settledAtMs: observedProgress.observedAtMs }
                            : step), ...providerSteps];
                }
                effectContent = observedReceiptContent(content, observedProgress);
                transitionAttempted = true;
                const written = await writeObservation(receipt!, content, observedProgress, request.context,
                    environment.environment.revision, accepted.controller, { providerEffectAttempted: true });
                if (request.actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1 && scope.pendingReceiptEvents && written.ok
                    && deploymentInProgressStates().includes(written.state)
                    && request.context.operationAcceptance?.actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1) {
                    const observeAction = scope.children.find(child => child.role === 'observe')?.action;
                    const targetFailure = readDeploymentObservationTargetFailure(observed.link.targetKind);
                    const observePending = (wakeContext: ActionExecutorContext) =>
                        observePlatformDeploymentReceiptOnceForHost(
                            { serverId: host.serverId, environmentId: written.environmentId, deploymentId: written.deploymentId },
                            wakeContext.signal,
                            async () => {
                                try {
                                    if (targetFailure) return targetFailure;
                                    if (!observeAction || typeof observeAction === 'string') return failure('unsupported_action');
                                    const latestReceipt = await host.readReceipt({
                                        environmentId: written.environmentId,
                                        deploymentId: written.deploymentId,
                                        context: wakeContext,
                                    });
                                    if (latestReceipt.deployment.state !== 'queued'
                                        && latestReceipt.deployment.state !== 'running'
                                        && latestReceipt.deployment.state !== 'outcome_unknown') {
                                        return { ok: true, result: {
                                            ok: true, environmentId: written.environmentId, revision: environment.environment.revision,
                                            deploymentId: latestReceipt.deployment.id, deploymentRevision: latestReceipt.deployment.revision,
                                            state: latestReceipt.deployment.state,
                                        } };
                                    }
                                    const latestContent = readContributedReceiptContent(latestReceipt.content);
                                    if (latestReceipt.deployment.operation !== 'teardown'
                                        && !latestContent.platform.observation.providerDeploymentId) return failure('outcome_unknown');
                                    const observeInput = normalizeStrictJsonValue(DeploymentTargetRoleInputSchemasV1.observe.parse({
                                        ...scope.common,
                                        expectedTargetLinkRevision: latestContent.platform.targetLinkRevision,
                                        deploymentId: latestReceipt.deployment.id,
                                        expectedDeploymentRevision: latestReceipt.deployment.revision,
                                        actionOperationId: latestReceipt.deployment.actionOperationId,
                                        operation: latestReceipt.deployment.operation,
                                        ...(latestContent.platform.observation.providerDeploymentId
                                            ? { providerDeploymentId: latestContent.platform.observation.providerDeploymentId } : {}),
                                    }));
                                    return await invokeObservation({
                                        action: observeAction, input: observeInput, receipt: latestReceipt, content: latestContent,
                                        environmentRevision: environment.environment.revision, controller: accepted.controller,
                                        expectedTargetLinkRevision: scope.common.expectedTargetLinkRevision, context: wakeContext,
                                    });
                                } catch (error) { return projectDeploymentException(error, { signal: wakeContext.signal }); }
                            },
                        );
                    return {
                        pendingPlatformReceipt: written,
                        events: scope.pendingReceiptEvents,
                        observePending,
                        statusIntervalMs: scope.statusIntervalMs,
                    };
                }
                return written;
            });
        } catch (error) {
            if (effectContent) effectContent = captureControllerBuildLog(effectContent, buildOutput);
            if (providerEffectObserved) {
                const result = { ...failure('outcome_unknown', error), effectAttempted: true };
                if (!transitionAttempted && receipt && effectContent) {
                    await host.writeTransition({ environmentId: request.input.environmentId, deploymentId: receipt.deployment.id,
                        receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision, state: 'outcome_unknown',
                        content: receiptFailureContent(effectContent, result, 'observe'),
                        context: request.context }).catch(() => undefined);
                }
                return result;
            }
            const result = { ...projectDeploymentException(error, { signal: request.context.signal }),
                ...(!providerInvocationStarted ? { effectAttempted: false } : {}) };
            if (ownsReceipt && receipt && effectContent && !transitionAttempted) {
                await host.writeTransition({ environmentId: request.input.environmentId, deploymentId: receipt.deployment.id,
                    receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision, state: request.context.signal?.aborted ? 'cancelled' : 'failed',
                    content: receiptFailureContent(effectContent, result, providerInvocationStarted ? 'send' : 'admission'),
                    context: request.context }).catch(() => undefined);
            }
            return result;
        } finally {
            await buildOutput?.close();
        }
    }
    /** Select the target's declared reader once; own-server keeps its native reader. */
    async function prepareLogs(request: Readonly<{ input: DeploymentLogsReadInputV1; context: ActionExecutorContext }>,
        observedMetadata?: EnvironmentMetadata):
        Promise<HostReviewedChildrenPreparationV1 | ActionExecuteFailure | null> {
        try {
            const address = request.input;
            if (address.serverId !== host.serverId || address.machineId !== undefined && address.machineId !== host.machineId) return failure('target_mismatch');
            const [receiptResult, metadataResult] = await Promise.allSettled([
                host.readReceipt({ environmentId: address.environmentId, deploymentId: address.deploymentId, context: request.context }),
                observedMetadata !== undefined
                    ? Promise.resolve(observedMetadata)
                    : host.readEnvironmentMetadata({ environmentId: address.environmentId, context: request.context }),
            ]);
            if (receiptResult.status === 'rejected') throw receiptResult.reason;
            const receipt = receiptResult.value;
            const targetLinkId = receipt.deployment.targetLinkId;
            const controller = receipt.deployment.acceptedExecution?.controller;
            if (receipt.deployment.id !== address.deploymentId || receipt.deployment.environmentId !== address.environmentId
                || address.targetLinkId !== undefined && address.targetLinkId !== targetLinkId
                || address.machineId !== undefined && address.machineId !== controller?.machineId
                || address.installationId !== undefined && address.installationId !== controller?.installationId) return failure('target_mismatch');
            if (metadataResult.status === 'rejected') throw metadataResult.reason;
            const metadata = metadataResult.value;
            const link = metadata.targetLinks.find(link => link.id === targetLinkId && link.environmentId === address.environmentId);
            if (!link) return failure('target_mismatch');
            if (link.source.kind !== 'plugin') return null;
            if (address.kind === 'build' && (address.machineId !== undefined || !receipt.content.platform?.observation.providerDeploymentId)
                && receipt.content.platform?.stageLogs?.some(log => (address.machineId === undefined || log.machineId === address.machineId)
                    && (address.installationId === undefined || log.installationId === address.installationId))) {
                const placement = await resolveOwnServerDeploymentIdentityForHost({ happierHomeDir: configuration.happyHomeDir,
                    serverId: host.serverId, environmentId: address.environmentId });
                const identity = readInstallationIdentityIfExistsSync();
                if (!identity) return failure('deployment_log_unavailable');
                return { children: [], executeAdmittedAction: async ({ context }) => {
                    const logs = await readDeploymentStageLogs({ deploymentRoot: placement.deploymentRoot,
                        serverId: placement.homeServerIdentityId, machineId: host.machineId, installationId: identity.installationId },
                    receipt, { ...address, signal: context.signal, observation: context.machineServiceLogsResource?.observation,
                        expectedSourceRevision: context.machineServiceLogsResource?.sourceRevision });
                    return { ok: true, result: DeploymentLogsReadSuccessV1Schema.parse({ ok: true,
                        environmentId: address.environmentId, deploymentId: address.deploymentId, targetLinkId, kind: 'build', logs }) };
                } };
            }
            const role = address.kind === 'build' ? 'logs.build' : 'logs.runtime';
            const environment = { environment: metadata.environment, targetLinks: [await host.readTargetLink(link, request.context, { id: address.environmentId })] };
            return await withRole<HostReviewedChildrenPreparationV1 | ActionExecuteFailure | null>({ environmentId: address.environmentId, targetLinkId,
                context: request.context }, environment, role, async scope => {
                const input = DeploymentTargetRoleInputSchemasV1[role].parse({ ...scope.common,
                    deploymentId: receipt.deployment.id, expectedDeploymentRevision: receipt.deployment.revision,
                    actionOperationId: receipt.deployment.actionOperationId,
                    ...(receipt.content.platform?.observation.providerDeploymentId
                        ? { providerDeploymentId: receipt.content.platform.observation.providerDeploymentId } : {}),
                    ...(address.cursor ? { cursor: address.cursor } : {}),
                    ...(address.kind === 'build' ? { ...(address.ref ? { ref: address.ref } : {}),
                        ...(address.tail ? { tail: address.tail } : {}) } : {
                        ...(address.service ? { service: address.service } : {}),
                        ...(address.follow ? { follow: address.follow } : {}),
                    }) });
                await scope.admit(input, 'execution', receipt);
                return { children: [{ action: scope.action, role, input: normalizeStrictJsonValue(input) }],
                    executeAdmittedAction: async ({ context }) => {
                        if (!context.hostReviewedChild) return failure('unsupported_action');
                        const result = await context.hostReviewedChild.invoke({ action: scope.action, role, input: normalizeStrictJsonValue(input) });
                        if (!result.ok) return result;
                        const logs = context.machineServiceLogsResource?.observation
                            ? { kind: 'page' as const, page: { sourceRevision: input.providerDeploymentId,
                                text: '', nextCursor: null, truncated: true } }
                            : DeploymentTargetLogsResultV1ProtocolSchema.parse(result.result);
                        return { ok: true, result: DeploymentLogsReadSuccessV1Schema.parse({ ok: true,
                            environmentId: address.environmentId, deploymentId: address.deploymentId, targetLinkId,
                            kind: address.kind,
                            ...(address.kind === 'runtime' && address.service ? { service: address.service,
                                machineId: address.machineId, installationId: address.installationId } : {}), logs }) };
                    } };
            });
        } catch (error) {
            const projected = projectDeploymentException(error, { signal: request.context.signal, phase: 'deployment.logs.prepare' });
            return projected.errorCode === 'unsupported_action' ? { ...projected, details: {
                requiredFact: `deploymentTarget.actions.logs.${request.input.kind}`,
                remedy: 'Choose a log kind declared by this deployment target.' } } : projected;
        }
    }
    /** Admit and build the read-only findPreview child for a contributed runtime target without a deployment receipt. */
    async function prepareFindPreview(request: Readonly<{
        environment: DeploymentTargetRoleEnvironment;
        targetLinkId: string;
        repository: DeploymentTargetFindPreviewInputV1['repository'];
        pullRequestNumber?: number;
        headBranch?: string;
        headSha?: string;
        pullRequests?: DeploymentTargetFindPreviewInputV1['pullRequests'];
        context: ActionExecutorContext;
    }>): Promise<Readonly<{ child: HostReviewedChildInvocationV1 }> | null> {
        return await withRole<Readonly<{ child: HostReviewedChildInvocationV1 }> | null>(
            { environmentId: request.environment.environment.id, targetLinkId: request.targetLinkId, context: request.context },
            request.environment,
            'findPreview',
            async scope => {
                const input = DeploymentTargetFindPreviewInputV1Schema.parse({
                    ...scope.common,
                    repository: request.repository,
                    ...(request.pullRequestNumber === undefined ? {} : { pullRequestNumber: request.pullRequestNumber }),
                    ...(request.headBranch === undefined ? {} : { headBranch: request.headBranch }),
                    ...(request.headSha === undefined ? {} : { headSha: request.headSha }),
                    ...(request.pullRequests === undefined ? {} : { pullRequests: request.pullRequests }),
                });
                await scope.admit(input, 'execution');
                return { child: { action: scope.action, role: 'findPreview', input: normalizeStrictJsonValue(input) } };
            },
            () => null,
        );
    }
    return { withTargetRole: withRole, prepareVariablesSyncChild, prepareCandidate, prepareAction, prepareTeardown, prepareTeardownChildren, prepareCancellation, prepareObservation, prepareLiveObservation, prepareLogs, prepareFindPreview, execute };
}
